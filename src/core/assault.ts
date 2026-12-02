// src/core/assault.ts
// п18.4 (ADR-0153 п. 16–17, ADR-0156): бої кампанії без зонда — штурм бази «Рубіж» і фінальна
// місія «Брама Розриву». ADR-0002: чисте ядро без DOM; ADR-0003: сід бойовища — FNV-1a рядка
// (textSeed), geo.rng не викликається, склад ворогів — окремим генератором від сіду бою.
//
// Штурм: поріг загрози 60 / 75 / 90 спрацьовує в campaignTick (assaultPending); бій — на
// мапі бази за планом (п25.5, base-map.ts: вороги — із шахти ліфта згори, загін — у кінці коридору
// найглибшого поверху), 4 вороги за загрозою, турелі (нерухомі юніти загону, поза ростером):
// дві після «Ключа брами» — біля загону, турелі «Оборонних постів» — у дверях постів (postTurrets). Евакуації немає (рішення власника «А»);
// бій триває, поки живий хоч один боєць чи турель. Програний штурм — подія assault_lost
// (+10 загрози через threatDelta), −30 % кредитів і половина кожного предмета складу
// (округлення вниз); виграний — трофеї (викликач, awardTrophies), загроза без змін.
// Без боєготових штурм програно без бою.
//
// Брама: відкрита завершенням «Ключа брами», з хвилини gateReadyAt; мапа 24 × 24, загін 3
// (рішення власника «А»), 6 ворогів — по одному кожного типу і ще два з доступних за
// загрозою (голем ≤ 2), зона ворогів — протилежний кут. Перемога — «перемога» партії
// з рахунком і подією campaign_victory; поразка чи евакуація — gate_lost (+10) і повтор
// через добу (1440 хв).

import { RIFLE, createGame, makeUnit, mulberry32, type Unit, type UnitItems, type UnitRole, type Vec2 } from './combat';
import { connectedMap, extraEnemies, flankCoverFor, placeSquad, squadZone, textSeed, type Mission } from './mission';
import { ASSAULT_BROOD, applyBroods, broodOfRule } from './broods';
import { BASE_KINDS, ENEMY_MIX_SALT, enemyMix, kindsForThreat, limitPool, makeEnemies, type EnemyKind } from './enemies';
import { campaignScore } from './campaign';
import { heartOpen } from './second-goal';
import { geoDay } from './geo';
import type { ItemId } from './workshop';
import { postTurrets } from './base';
import { baseAssaultMap } from './base-map';
import type { Party } from './save';

export const ASSAULT_ENEMIES = 4; // ворогів у штурмі (ADR-0153 п. 16)
export const ASSAULT_MONEY_LOSS = 0.3; // частка кредитів, втрачена в програному штурмі
// Турелі (кандидати ADR-0156 п. 3): гвинтівка, 12 HP, 10 AP, точність 0,6. п25.5: місце — з мапи бази
// (BASE_GATE_TURRETS, двері постів), HP турелі поста — з postTurrets (I — 12, II — 16).
export const TURRET_HP = 12;
export const GATE_PROJECT = 'gate-key'; // «Ключ брами» відкриває браму і турелі
export const GATE_MAP = 24; // мапа фіналу 24 × 24 (рішення власника «А»)
export const GATE_ENEMIES = 6;
export const GATE_GOLEM_LIMIT = 2;
export const GATE_RETRY_MINUTES = 1440; // повтор фіналу через добу
export const GATE_ZONE_CENTER: Vec2 = { x: 21, y: 21 };
export const GATE_SPAWN: Vec2[] = [
  { x: 21, y: 21 },
  { x: 20, y: 21 },
  { x: 21, y: 20 },
  { x: 20, y: 20 },
  { x: 22, y: 21 },
  { x: 21, y: 22 },
];
// п22.4 (ADR-0186): надбавка фіналу — у чистій зоні 3 × 3 навколо GATE_ZONE_CENTER.
export const GATE_EXTRA_CELLS: Vec2[] = [
  { x: 22, y: 22 },
  { x: 22, y: 20 },
];

// п27.4 (ADR-0223): «Серце Розриву» — 7 ворогів (рішення власника «7 ворогів і чемпіон»; Брама — 6).
export const HEART_ENEMIES = 7;

export interface CampaignBattleOptions {
  squad: Unit[]; // боєготові оперативники (до 5 — squadSize, п22.4)
  items?: Record<string, UnitItems>;
  roles?: Record<string, UnitRole>;
}

// «Ключ брами» завершено — турелі на базі і брама на геосцені.
export function gateKeyDone(party: Pick<Party, 'research'>): boolean {
  return party.research.completed.includes(GATE_PROJECT);
}

// Турель бази: юніт сторони загону з прапорцем turret (рух ядро відхиляє).
export function makeTurret(i: number, pos: Vec2, hp = TURRET_HP): Unit {
  return makeUnit({
    id: 't' + (i + 1),
    side: 'player',
    name: 'Турель ' + (i + 1),
    pos: { ...pos },
    hp,
    maxHp: hp,
    firingAccuracy: 0.6,
    weapon: RIFLE,
    turret: true,
  });
}

// Бій штурму (п25.5, ADR-0211): мапа бази за планом (сід — номер штурму і хвилина — лише для низьких
// перешкод), 4 вороги за загрозою на вході з шахти, загін — у зоні найглибшого поверху; турелі —
// спершу «Ключа брами» (t1, t2), далі постів у межах MAX_BASE_TURRETS; без зони евакуації.
export function createAssault(party: Party, opts: CampaignBattleOptions): Mission {
  if (!party.campaign.assaultPending) throw new Error('Штурму бази зараз немає');
  const seed = textSeed('штурм:' + (party.campaign.assaults ?? 0) + ':' + party.geo.minute);
  const layout = baseAssaultMap(party.base, seed);
  placeSquad(opts.squad); // перевірки складу загону — спільні
  opts.squad.forEach((u, i) => {
    u.pos = { ...layout.squad[i] };
  });
  const gateTurrets = gateKeyDone(party) ? layout.gateTurrets.map((p, i) => makeTurret(i, p)) : [];
  const postHp = postTurrets(party.base, gateTurrets.length);
  const turrets = [...gateTurrets, ...postHp.map((hp, j) => makeTurret(gateTurrets.length + j, layout.posts[j].pos, hp))];
  const n = ASSAULT_ENEMIES + extraEnemies(opts.squad.length); // п22.4, п22.8: +1 лише за п'ятого
  const aliens = makeEnemies(enemyMix(kindsForThreat(party.campaign.threat), n, seed), layout.entry, seed, layout.map, [
    ...layout.squad,
    ...turrets.map((t) => t.pos),
  ]); // п29.2: зграя — поруч зі своїм місцем
  applyBroods(aliens, seed, { brood: broodOfRule(ASSAULT_BROOD, seed), threat: party.campaign.threat, champion: false }); // п22.6 (ADR-0188)
  const state = createGame({
    map: layout.map,
    units: [...opts.squad, ...turrets, ...aliens],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    enemyZone: layout.entry, // зона ворогів — шахта; п25.6 (ADR-0212): бот загону в штурмі до неї не йде — дозор на місці (homeZone)
    homeZone: layout.squad.slice(0, opts.squad.length), // зона загону: рамки поля; патруль ворогів — до живих захисників (alienPatrol)
    cover: true, // п20.2 (ADR-0165 п. 10)
    flankCover: flankCoverFor(party.campaign.preset), // п26.6 (ADR-0218)
  });
  return { briefing: { probeId: 'база', kind: 'збирач', aliens: aliens.length, minute: party.geo.minute, op: 'штурм' }, state };
}

// Наслідки штурму. Перемога — подія assault_won; поразка — assault_lost з утраченими
// кредитами (+10 загрози), −30 % кредитів і половина складу. Трофеї й ростер — викликач.
export function completeAssault(party: Party, outcome: 'перемога' | 'поразка'): number {
  if (!party.campaign.assaultPending) throw new Error('Штурму бази зараз немає');
  party.campaign.assaultPending = false;
  const minute = party.geo.minute;
  if (outcome === 'перемога') {
    party.geo.log.push({ type: 'assault_won', minute });
    return 0;
  }
  const money = Math.floor(party.econ.money * ASSAULT_MONEY_LOSS);
  party.econ.money -= money;
  if (money > 0) party.econ.log.push({ type: 'spend', amount: money });
  const store = party.workshop.store;
  const lost: Partial<Record<ItemId, number>> = {};
  for (const id of Object.keys(store) as ItemId[]) {
    const n = Math.floor(store[id] / 2); // і «Пробивний заряд»
    if (n === 0) continue;
    store[id] -= n;
    lost[id] = n;
  }
  if (Object.keys(lost).length > 0) party.workshop.log.push({ type: 'store_lost', lost }); // облік складу (property-тест)
  party.geo.log.push({ type: 'assault_lost', money, minute });
  return money;
}

// Брама доступна: «Ключ брами» завершено, партія триває, минула пауза після поразки.
export function gateOpen(party: Pick<Party, 'research' | 'campaign' | 'geo'>): boolean {
  // п27.4 (ADR-0223): у другій меті Брами вже немає — фінал другої мети «Серце Розриву»
  const c = party.campaign;
  return c.status === 'триває' && c.second === undefined && gateKeyDone(party) && party.geo.minute >= (c.gateReadyAt ?? 0);
}

// Склад фіналу: по одному кожного типу, далі ще два з доступних (голем ≤ 2) — окремий генератор.
// п22.4: n — з надбавкою за загін (типово GATE_ENEMIES — склад як до п22.4).
// п29.2 (ADR-0236 п. 6; ADR-0235 п. 9): «по одному кожного» — чотири типи Фази 17 (BASE_KINDS); нові типи —
// лише серед решти з avail, тобто зі свого порога загрози; зграя трутнів — не більше SWARM_LIMIT.
export function gateMix(avail: readonly EnemyKind[], seed: number, n = GATE_ENEMIES): EnemyKind[] {
  const kinds: EnemyKind[] = [...BASE_KINDS];
  const rng = mulberry32((seed ^ ENEMY_MIX_SALT) >>> 0);
  while (kinds.length < n) {
    const pool = limitPool(avail, kinds, GATE_GOLEM_LIMIT);
    kinds.push(pool[Math.floor(rng() * pool.length)]);
  }
  return kinds;
}

// Бій фіналу: мапа 24 × 24 із зоною ворогів у протилежному куті, евакуація — як у місії.
export function createGateMission(party: Party, opts: CampaignBattleOptions): Mission {
  if (!gateOpen(party)) throw new Error('Брама Розриву зараз недоступна');
  const seed = textSeed('брама:' + party.geo.minute);
  const map = connectedMap(seed, GATE_MAP, GATE_MAP, GATE_SPAWN, GATE_ZONE_CENTER);
  placeSquad(opts.squad);
  const n = GATE_ENEMIES + extraEnemies(opts.squad.length); // п22.4, п22.8: +1 лише за п'ятого
  const aliens = makeEnemies(
    gateMix(kindsForThreat(party.campaign.threat), seed, n),
    [...GATE_SPAWN, ...GATE_EXTRA_CELLS],
    seed,
    map,
    opts.squad.map((u) => u.pos)
  );
  applyBroods(aliens, seed, { brood: 'mixed', threat: party.campaign.threat, champion: false }); // п22.6 (ADR-0188): кожен — свого виводку
  const state = createGame({
    map,
    units: [...opts.squad, ...aliens],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    evacZone: squadZone(opts.squad.length), // п22.4: зона — за розміром загону
    enemyZone: GATE_SPAWN,
    cover: true, // п20.2 (ADR-0165 п. 10)
    flankCover: flankCoverFor(party.campaign.preset), // п26.6 (ADR-0218)
  });
  return { briefing: { probeId: 'брама', kind: 'збирач', aliens: aliens.length, minute: party.geo.minute, op: 'брама' }, state };
}

// Наслідки фіналу: перемога — «перемога» партії (рахунок один раз, campaign_victory);
// поразка чи евакуація — gate_lost (+10 загрози) і брама знову через добу.
export function completeGate(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  const c = party.campaign;
  const minute = party.geo.minute;
  if (outcome !== 'перемога') {
    c.gateReadyAt = minute + GATE_RETRY_MINUTES;
    party.geo.log.push({ type: 'gate_lost', minute });
    return;
  }
  const score = campaignScore(party.geo, party.roster, party.econ);
  c.status = 'перемога';
  c.score = score;
  c.victoryDay = geoDay(party.geo);
  party.geo.log.push({ type: 'campaign_victory', day: c.victoryDay, score: score.total, minute });
}

// п27.4 (ADR-0223; ADR-0220 п. 13): фінал другої мети «Серце Розриву» — бій за правилами Брами (мапа 24 × 24,
// зона ворогів у протилежному куті, евакуація), сильніший склад (рішення власника «7 ворогів і чемпіон»): HEART_ENEMIES
// (+ надбавка за загін), чемпіон — як у місії: з загрози 40 (CHAMPION_THREAT), з імовірністю CHAMPION_CHANCE 0,5;
// сід — FNV-1a('серце:' + хвилина).
export function createHeartMission(party: Party, opts: CampaignBattleOptions): Mission {
  if (!heartOpen(party)) throw new Error('«Серце Розриву» зараз недоступне');
  const seed = textSeed('серце:' + party.geo.minute);
  const map = connectedMap(seed, GATE_MAP, GATE_MAP, GATE_SPAWN, GATE_ZONE_CENTER);
  placeSquad(opts.squad);
  const n = HEART_ENEMIES + extraEnemies(opts.squad.length);
  const aliens = makeEnemies(
    gateMix(kindsForThreat(party.campaign.threat), seed, n),
    [...GATE_SPAWN, ...GATE_EXTRA_CELLS],
    seed,
    map,
    opts.squad.map((u) => u.pos)
  ); // 7 + 1 за п'ятого — вісім клітинок зони
  applyBroods(aliens, seed, { brood: 'mixed', threat: party.campaign.threat, champion: true });
  const state = createGame({
    map,
    units: [...opts.squad, ...aliens],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    evacZone: squadZone(opts.squad.length),
    enemyZone: GATE_SPAWN,
    cover: true,
    flankCover: flankCoverFor(party.campaign.preset),
  });
  return { briefing: { probeId: 'серце', kind: 'збирач', aliens: aliens.length, minute: party.geo.minute, op: 'серце' }, state };
}
