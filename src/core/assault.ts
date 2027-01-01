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

import {
  RIFLE,
  createGame,
  isImpassable,
  isInside,
  makeUnit,
  mulberry32,
  type GameMap,
  type Unit,
  type UnitItems,
  type UnitRole,
  type BattleDoctrine,
  type GameState,
  type Vec2,
} from './combat';
import {
  NO_WEAPON,
  SQUAD_SPAWN,
  connectedMap,
  extraEnemies,
  flankCoverFor,
  layRiftTraps,
  placeSquad,
  reachable,
  squadZone,
  textSeed,
  withOverflow,
  overflowCells,
  waveRule,
  DEFENSE_WAVE,
  DEFENSE_WAVES_AFTER,
  type Mission,
} from './mission';
import { ASSAULT_BROOD, applyBroods, broodOfRule } from './broods';
import { BASE_KINDS, ENEMY_MIX_SALT, enemyMix, kindsForThreat, limitPool, makeEnemies, makeEnemy, type EnemyKind } from './enemies';
import { DEFAULT_PRESET, campaignScore, bonusEnemies, type DifficultyPreset } from './campaign';
import { heartOpen } from './second-goal';
import { LAST_STAND_TURNS, LAST_STAND_WAVES, lastStandOpen, siegeEnemies } from './siege';
import { geoDay } from './geo';
import { addStock, type ItemId } from './workshop';
import type { ForgeWeaponId, WeaponModId } from './weapons';
import { postTurrets } from './base';
import { baseAssaultMap } from './base-map';
import type { Party } from './save';

export const ASSAULT_ENEMIES = 4; // ворогів у штурмі (ADR-0153 п. 16)
const ASSAULT_MONEY_LOSS = 0.3; // частка кредитів, втрачена в програному штурмі
// Турелі (кандидати ADR-0156 п. 3): гвинтівка, 12 HP, 10 AP, точність 0,6. п25.5: місце — з мапи бази
// (BASE_GATE_TURRETS, двері постів), HP турелі поста — з postTurrets (I — 12, II — 16).
export const TURRET_HP = 12;
const GATE_PROJECT = 'gate-key'; // «Ключ брами» відкриває браму і турелі
export const GATE_MAP = 24; // мапа фіналу 24 × 24 (рішення власника «А»)
export const GATE_ENEMIES = 6;
const GATE_GOLEM_LIMIT = 2;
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
// п29.7 (ADR-0241; рішення власника «Слабший, супровід 5»): з Вартовим — 5 ворогів супроводу (+ надбавка).
// п30.6 (ADR-0251; рішення власника «Супровід 7, поразка +20»): супровід 7 — баланс другої мети ≈ 95 / 85 / 70 %.
// п32.5 (ADR-0264; рішення власника «Схвалюю 6/8/8 і тексти»): супровід за пресетом — HEART_ESCORT; «норма» — 8.
// п37.5 (Т.382; рішення власника «Пакет · схвалюю»): 6 / 9 / 10 — баланс після сильнішого бота Фази 37.
// п73.5 (Т.696, ADR-0343): 6 / 10 / 11 — бот із «Рунником» вигравав «Серце» у 95 і 80 % партій; тепер 90,5 і 66,9 %.
// п87.2 (Т.824, ADR-0375; рішення власника «+2 і +2»): 6 / 12 / 13 — «Серце» беруть 84,1 і 66,3 % (середнє двох ботів,
// зі штурмовиком із «Громом» і з «Гейзером»; ціль 85 / 70 ± 5).
// п88.2 (Т.829, ADR-0376; рішення власника «Супровід +1 і +1»): 6 / 13 / 14 — «Гейзер» дістав постріл і дозор «Гарта»;
// «Серце» беруть 87,1 і 65,3 %.
// п90.4 (Т.842, ADR-0380; рішення власника «14: лише «Серце» нижче»): числа ті самі — з відповідями демонів «Серце»
// беруть 85,0 і 62,9 %; з 13 на «складному» — 73,7 %, але легшають «Зрада» й «Облога».
export const HEART_ENEMIES = 13;
export const HEART_ESCORT: Readonly<Record<DifficultyPreset, number>> = { легкий: 6, норма: HEART_ENEMIES, складний: 14 };
export function heartEscort(preset: DifficultyPreset = DEFAULT_PRESET): number {
  return HEART_ESCORT[preset];
}
// Клітинки супроводу понад вісім клітинок зони (п32.5, ADR-0264): кільця Чебишева навколо GATE_ZONE_CENTER від
// другого (перше — зона 3 × 3), у кільці — рядками згори вниз, зліва направо; прохідні, вільні (taken), досяжні з
// висадки. Без RNG; до восьми ворогів — порожньо (склад і мапа — як до п32.5).
// п33.2: тіло — спільне `overflowCells` (mission.ts).
export function heartOverflowCells(map: GameMap, count: number, taken: readonly Vec2[]): Vec2[] {
  return overflowCells(map, GATE_ZONE_CENTER, SQUAD_SPAWN[0], count, taken);
}

// п29.5 (ADR-0239; рішення власника «Понад сім, вузли»): «Вартовий Серця» — понад HEART_ENEMIES (+ надбавку), на
// дев'ятій клітинці чистої зони 3 × 3 (склад — на інших; п30.6: 7 + 1 за п'ятого — усі вісім, зону заповнено; п32.5: понад вісім — `heartOverflowCells`; зграї — кільце `swarmCells`); два вузли щита — HP 8, нерухомі, на мапі з початку.
export const WARDEN_ID = 'warden';
export const WARDEN_CELL: Vec2 = { x: 20, y: 22 };
export const NODE_HP = 8;
// Бажані клітинки вузлів — посередині двох сторін дальнього кута; справжня — найближча вільна (nodeCell).
export const NODE_WANT: readonly Vec2[] = [
  { x: 21, y: 11 },
  { x: 11, y: 21 },
];

export function makeNode(i: number, pos: Vec2): Unit {
  const u = makeUnit({
    id: 'node' + (i + 1),
    side: 'alien',
    name: 'Вузол щита ' + (i + 1),
    pos: { ...pos },
    hp: NODE_HP,
    maxHp: NODE_HP,
    firingAccuracy: 0,
    weapon: NO_WEAPON,
  });
  u.anchor = true; // як якір: не ходить, не стріляє, не бачить, не трофей
  u.node = true;
  return u;
}

// Клітинка вузла: найближча до want (кільця Чебишева, у кільці — рядками згори вниз, зліва направо) — у межах мапи,
// прохідна, не зайнята (taken), досяжна з висадки, і з нею як із перешкодою зона ворогів лишається досяжною.
export function nodeCell(map: GameMap, want: Vec2, taken: readonly Vec2[]): Vec2 {
  const busy = (c: Vec2): boolean => taken.some((t) => t.x === c.x && t.y === c.y);
  for (let r = 0; r < map.width; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const c = { x: want.x + dx, y: want.y + dy };
        if (!isInside(map, c) || isImpassable(map, c) || busy(c)) continue;
        if (!reachable(map, SQUAD_SPAWN[0], [c])) continue;
        const blocked = new Set(map.blocked);
        blocked.add(c.x + ',' + c.y);
        if (reachable({ ...map, blocked }, SQUAD_SPAWN[0], [GATE_ZONE_CENTER])) return c;
      }
  throw new Error('Немає клітинки для вузла щита');
}

export interface CampaignBattleOptions {
  squad: Unit[]; // боєготові оперативники (до 5 — squadSize, п22.4)
  items?: Record<string, UnitItems>;
  roles?: Record<string, UnitRole>;
  doctrine?: BattleDoctrine; // п30.3 (ADR-0248): доктрина загону (deployDoctrine)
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
  const state = baseBattle(party, opts, seed);
  const aliens = state.units.filter((u) => u.side === 'alien').length;
  return { briefing: { probeId: 'база', kind: 'збирач', aliens, minute: party.geo.minute, op: 'штурм' }, state };
}

// п40.3 (ADR-0277 п. 6; рішення власника «Як радиш · схвалюю»): «Остання оборона» облоги — бій штурму бази (та сама
// мапа, турелі й склад з надбавками) і LAST_STAND_WAVES хвилі по DEFENSE_WAVE ворогів після DEFENSE_WAVES_AFTER ходів
// ворогів (механізм хвиль «Оборони»; розрив — на краю мапи бази, досяжний із шахти); тримати LAST_STAND_TURNS ходів
// ворогів, поки живий хоч один боєць чи турель (мета «hold», missionOutcome). Без евакуації. Наслідки — completeLastStand.
export function createLastStand(party: Party, opts: CampaignBattleOptions): Mission {
  if (!lastStandOpen(party)) throw new Error('«Остання оборона» зараз недоступна');
  const seed = textSeed('остання оборона:' + party.geo.minute);
  const state = baseBattle(party, opts, seed);
  const aliens = state.units.filter((u) => u.side === 'alien').length;
  const brood = broodOfRule(ASSAULT_BROOD, seed);
  const waves = DEFENSE_WAVES_AFTER.slice(0, LAST_STAND_WAVES).map((after, i) =>
    waveRule(state, seed, brood, party.campaign.threat, DEFENSE_WAVE, aliens + i * DEFENSE_WAVE, after, (LAST_STAND_SALT + i) >>> 0)
  );
  state.objective = { kind: 'hold', turns: LAST_STAND_TURNS, waves };
  return { briefing: { probeId: 'база', kind: 'збирач', aliens, minute: party.geo.minute, op: 'остання оборона' }, state };
}
const LAST_STAND_SALT = 0x5a17_e0d3;

// Спільне тіло штурму бази й «Останньої оборони»: загін — у зоні найглибшого поверху, турелі, вороги з шахти.
function baseBattle(party: Party, opts: CampaignBattleOptions, seed: number): GameState {
  const layout = baseAssaultMap(party.base, seed);
  placeSquad(opts.squad); // перевірки складу загону — спільні
  opts.squad.forEach((u, i) => {
    u.pos = { ...layout.squad[i] };
  });
  const gateTurrets = gateKeyDone(party) ? layout.gateTurrets.map((p, i) => makeTurret(i, p)) : [];
  const postHp = postTurrets(party.base, gateTurrets.length);
  const turrets = [...gateTurrets, ...postHp.map((hp, j) => makeTurret(gateTurrets.length + j, layout.posts[j].pos, hp))];
  // п40.2 (ADR-0277 п. 4): під час облоги — і надбавка облоги (+1 за 2 доби)
  const n = ASSAULT_ENEMIES + extraEnemies(opts.squad.length) + bonusEnemies(party) + siegeEnemies(party.campaign, geoDay(party.geo)); // п22.4, п22.8
  const avoid = [...layout.squad, ...turrets.map((t) => t.pos)];
  const entry = withOverflow(layout.map, layout.entry, n, layout.entry[0], layout.squad[0], avoid); // п33.2: понад вхід
  const field = { map: layout.map, from: layout.squad[0], avoid }; // п29.2: зграя — поруч зі своїм місцем
  const aliens = makeEnemies(enemyMix(kindsForThreat(party.campaign.threat), n, seed), entry, seed, field);
  applyBroods(aliens, seed, { brood: broodOfRule(ASSAULT_BROOD, seed), threat: party.campaign.threat, champion: false }); // п22.6 (ADR-0188)
  return createGame({
    map: layout.map,
    units: [...opts.squad, ...turrets, ...aliens],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    doctrine: opts.doctrine, // п30.3 (ADR-0248)
    enemyZone: layout.entry, // зона ворогів — шахта; п25.6 (ADR-0212): бот загону в штурмі до неї не йде — дозор на місці (homeZone)
    homeZone: layout.squad.slice(0, opts.squad.length), // зона загону: рамки поля; патруль ворогів — до живих захисників (alienPatrol)
    cover: true, // п20.2 (ADR-0165 п. 10)
    flankCover: flankCoverFor(party.campaign.preset), // п26.6 (ADR-0218)
  });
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
  // п29.8 (ADR-0242; аудит PR #617): половина зброї з модулем — так само, за кожною парою «зброя — модуль»
  const modded: Partial<Record<ForgeWeaponId, Partial<Record<WeaponModId, number>>>> = {};
  for (const [w, per] of Object.entries(party.workshop.modded ?? {}) as [ForgeWeaponId, Partial<Record<WeaponModId, number>>][]) {
    for (const [m, have] of Object.entries(per) as [WeaponModId, number][]) {
      const n = Math.floor(have / 2);
      if (n === 0) continue;
      addStock(party.workshop, w, m, -n);
      (modded[w] ??= {})[m] = n;
    }
  }
  const hasModded = Object.keys(modded).length > 0;
  if (Object.keys(lost).length > 0 || hasModded) party.workshop.log.push({ type: 'store_lost', lost, ...(hasModded ? { modded } : {}) }); // облік складу (property-тест)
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
  // ADR-0320 (Т.602): межа — n без базових, відома до входу
  Array.from({ length: n - kinds.length }).forEach(() => {
    const pool = limitPool(avail, kinds, GATE_GOLEM_LIMIT);
    kinds.push(pool[Math.floor(rng() * pool.length)]);
  });
  return kinds;
}

// п38.4 (Т.388, ADR-0275 п. 5; беклог 382 (а)): число ворогів Брами й «Серця» — одна функція для бою й рядка
// «Операцій» (рядок не додавав надбавку за п'ятого бійця, у Брами — й «Нову гру+»). squad — бійців у загоні.
export function gateEnemyCount(party: Party, squad: number): number {
  return GATE_ENEMIES + extraEnemies(squad) + bonusEnemies(party); // п22.4, п22.8: +1 лише за п'ятого
}
export function heartEnemyCount(party: Party, squad: number): number {
  return heartEscort(party.campaign.preset) + extraEnemies(squad) + bonusEnemies(party); // п32.5: за пресетом
}

// Бій фіналу: мапа 24 × 24 із зоною ворогів у протилежному куті, евакуація — як у місії.
export function createGateMission(party: Party, opts: CampaignBattleOptions): Mission {
  if (!gateOpen(party)) throw new Error('Брама Розриву зараз недоступна');
  const seed = textSeed('брама:' + party.geo.minute);
  const map = connectedMap(seed, GATE_MAP, GATE_MAP, GATE_SPAWN, GATE_ZONE_CENTER);
  placeSquad(opts.squad);
  const n = gateEnemyCount(party, opts.squad.length);
  const aliens = makeEnemies(
    gateMix(kindsForThreat(party.campaign.threat), seed, n),
    withOverflow(
      map,
      [...GATE_SPAWN, ...GATE_EXTRA_CELLS],
      n,
      GATE_ZONE_CENTER,
      SQUAD_SPAWN[0],
      opts.squad.map((u) => u.pos)
    ), // п33.2
    seed,
    { map, from: opts.squad[0].pos, avoid: opts.squad.map((u) => u.pos) }
  );
  applyBroods(aliens, seed, { brood: 'mixed', threat: party.campaign.threat, champion: false }); // п22.6 (ADR-0188): кожен — свого виводку
  const state = createGame({
    map,
    units: [...opts.squad, ...aliens],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    doctrine: opts.doctrine, // п30.3 (ADR-0248)
    evacZone: squadZone(opts.squad.length), // п22.4: зона — за розміром загону
    enemyZone: GATE_SPAWN,
    cover: true, // п20.2 (ADR-0165 п. 10)
    flankCover: flankCoverFor(party.campaign.preset), // п26.6 (ADR-0218)
  });
  layRiftTraps(state, seed);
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
// сід — FNV-1a('серце:' + хвилина). п29.5 (ADR-0239): плюс «Вартовий Серця» і два вузли щита.
export function createHeartMission(party: Party, opts: CampaignBattleOptions): Mission {
  if (!heartOpen(party)) throw new Error('«Серце Розриву» зараз недоступне');
  const seed = textSeed('серце:' + party.geo.minute);
  const map = connectedMap(seed, GATE_MAP, GATE_MAP, GATE_SPAWN, GATE_ZONE_CENTER);
  placeSquad(opts.squad);
  const n = heartEnemyCount(party, opts.squad.length);
  const zone = [...GATE_SPAWN, ...GATE_EXTRA_CELLS];
  const over = heartOverflowCells(map, n - zone.length, [...zone, WARDEN_CELL, ...opts.squad.map((u) => u.pos)]);
  const aliens = makeEnemies(
    gateMix(kindsForThreat(party.campaign.threat), seed, n),
    [...zone, ...over],
    seed,
    { map, from: opts.squad[0].pos, avoid: [...opts.squad.map((u) => u.pos), WARDEN_CELL] } // п29.5: дев'ята клітинка зони — Вартовому (і трутні її не беруть)
  ); // п30.6 (ADR-0251): вісім клітинок зони; п32.5 (ADR-0264): решта — heartOverflowCells
  applyBroods(aliens, seed, { brood: 'mixed', threat: party.campaign.threat, champion: true });
  // п29.5 (ADR-0239): Вартовий і вузли — після виводків і чемпіона (бос чемпіоном не стає), без кидків RNG
  const warden = makeEnemy('warden', WARDEN_ID, 0, WARDEN_CELL, seed);
  const taken = [...opts.squad, ...aliens, warden].map((u) => u.pos);
  const nodes = NODE_WANT.map((want, i) => {
    const n = makeNode(i, nodeCell(map, want, taken));
    taken.push(n.pos);
    return n;
  });
  const state = createGame({
    map,
    units: [...opts.squad, ...aliens, warden, ...nodes],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    doctrine: opts.doctrine, // п30.3 (ADR-0248)
    evacZone: squadZone(opts.squad.length),
    enemyZone: GATE_SPAWN,
    cover: true,
    flankCover: flankCoverFor(party.campaign.preset),
  });
  layRiftTraps(state, seed);
  return { briefing: { probeId: 'серце', kind: 'збирач', aliens: aliens.length + 1, minute: party.geo.minute, op: 'серце' }, state };
}
