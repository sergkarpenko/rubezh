// src/core/beyond.ts
// п30.7 (ADR-0252; ADR-0246 п. 17): бій вилазки третьої мети «по той бік» — свій генератор мапи за сідом і склад.
// Мапа 20 × 20: два розломи від краю до краю (вертикальний і горизонтальний, шар `water` — непрохідна, але прозора для
// огляду й вогню безодня, ADR-0194) з двома місточками кожен, кристали-стіни купками; чисті 3 × 3 навколо висадки
// (2, 2) і зони ворогів (17, 17); досяжність усіх клітинок обох зон з (2, 2), далі — низькі перешкоди Фази 20.
// Склад (рішення власника «Усі чинні типи»): увесь бестіарій ENEMY_ORDER, хоч яка загроза міста — по одному базових
// типів, решта за сідом (gateMix, як Брама); виводок «змішаний», чемпіон — як у місії. Евакуації немає (зони висадки
// в бою немає — кнопка прихована), рішення власника «Як в ADR». Сід — FNV-1a('вилазка:' + номер + ':' + хвилина).
// п30.8 (ADR-0253): фінал третьої мети «джерело Голосу» — та сама мапа за сідом FNV-1a('джерело:' + хвилина), Аватар
// Голосу в центрі зони ворогів, FINALE_ESCORT супровідників з усього бестіарію на решті клітинок зони, «Хвиля Голосу».
// ADR-0002: чисте ядро; ADR-0003: окремі генератори від сіду.

import { createGame, mulberry32, type GameMap, type RNG, type Vec2 } from './combat';
import {
  MAP_SEED_ATTEMPTS,
  extraEnemies,
  flankCoverFor,
  keepClear,
  layRiftTraps,
  lowObstacles,
  placeSquad,
  reachable,
  squadZone,
  textSeed,
  withOverflow,
  type Mission,
} from './mission';
import { zoneCells } from './district-map';
import {
  AVATAR_ID,
  BLINKER_IN_PLAY,
  ENEMY_KINDS,
  ENEMY_ORDER,
  VOICE_DAMAGE,
  VOICE_EVERY,
  WEAVER_IN_PLAY,
  makeEnemies,
  makeEnemy,
  type EnemyKind,
} from './enemies';

import { applyBroods } from './broods';
import { gateMix, type CampaignBattleOptions } from './assault';
import { bonusEnemies } from './campaign';
import { SORTIE_ENEMIES, finaleEscort, finaleOpen, sortieOpen } from './third-goal';
import type { Party } from './save';

// п63.2 (ADR-0323 п. 12; supersedes ADR-0252 п. 2 частково): бестіарій «того боку» — увесь ENEMY_ORDER, хоч яка загроза,
// крім «Мерехтуна», що лише із загрози 36 (on — BLINKER_IN_PLAY). Нижче 36 перелік — як до п63.2, тож склад той самий.
// п70.2 (ADR-0333 п. 13): «Ткач» — так само лише зі свого порога (24; weaver — WEAVER_IN_PLAY).
export function beyondKinds(threat: number, blinker = BLINKER_IN_PLAY, weaver = WEAVER_IN_PLAY): readonly EnemyKind[] {
  const on: Partial<Record<EnemyKind, boolean>> = { blinker, weaver };
  return ENEMY_ORDER.filter((kind) => on[kind] === undefined || (on[kind] && ENEMY_KINDS[kind].fromThreat <= threat));
}

export const BEYOND_SIZE = 20;
export const BEYOND_SQUAD_CENTER: Vec2 = { x: 2, y: 2 };
export const BEYOND_ENEMY_CENTER: Vec2 = { x: 17, y: 17 };
// Зона ворогів — 3 × 3 навколо BEYOND_ENEMY_CENTER (центр першим): третя вилазка — 7 + 1 за п'ятого бійця, вісім клітинок із дев'яти.
export const BEYOND_SPAWN: readonly Vec2[] = [
  { x: 17, y: 17 },
  { x: 16, y: 17 },
  { x: 17, y: 16 },
  { x: 16, y: 16 },
  { x: 18, y: 17 },
  { x: 17, y: 18 },
  { x: 18, y: 18 },
  { x: 16, y: 18 },
  { x: 18, y: 16 },
];
const CRYSTALS: readonly [number, number] = [8, 11]; // купок кристалів (від–до), у купці 1–3 клітинки

const int = (rng: RNG, n: number): number => Math.floor(rng() * n);
const k = (x: number, y: number): string => x + ',' + y;

// Розлом від краю до краю: крок уздовж осі, зсув упоперек ±1 (межі 4..15), ширина 1–2; два місточки по 2 клітинки —
// по одному в кожній половині, тож обидві зони сполучені через перехрестя розломів.
function rift(rng: RNG, vertical: boolean, out: Set<string>): void {
  let across = 6 + int(rng, 8);
  const b1 = 2 + int(rng, 6);
  const b2 = 11 + int(rng, 6);
  for (let along = 0; along < BEYOND_SIZE; along++) {
    const bridge = (along >= b1 && along <= b1 + 1) || (along >= b2 && along <= b2 + 1);
    const wide = rng() < 0.4; // кидок і на місточку — споживання RNG не залежить від місточків
    if (!bridge) {
      out.add(vertical ? k(across, along) : k(along, across));
      if (wide) out.add(vertical ? k(across + 1, along) : k(along, across + 1));
    }
    across = Math.max(4, Math.min(15, across + int(rng, 3) - 1));
  }
}

function crystals(rng: RNG, out: Set<string>): void {
  const n = CRYSTALS[0] + int(rng, CRYSTALS[1] - CRYSTALS[0] + 1);
  for (let i = 0; i < n; i++) {
    const x = int(rng, BEYOND_SIZE);
    const y = int(rng, BEYOND_SIZE);
    out.add(k(x, y));
    const extra = int(rng, 3);
    for (let j = 0; j < extra; j++) {
      const d = int(rng, 4);
      out.add(k(x + (d === 0 ? 1 : d === 1 ? -1 : 0), y + (d === 2 ? 1 : d === 3 ? -1 : 0)));
    }
  }
}

/** Мапа «того боку» за сідом; до MAP_SEED_ATTEMPTS спроб, як districtMap. */
export function beyondMap(seed: number): GameMap {
  const clear = zoneCells([BEYOND_SQUAD_CENTER, BEYOND_ENEMY_CENTER]);
  const targets = [...squadZone(5).slice(1), ...BEYOND_SPAWN];
  const keep = keepClear([BEYOND_SQUAD_CENTER, BEYOND_ENEMY_CENTER], BEYOND_SPAWN);
  const inside = (c: string): boolean => {
    const [x, y] = c.split(',').map(Number);
    return x >= 0 && y >= 0 && x < BEYOND_SIZE && y < BEYOND_SIZE && !clear.has(c);
  };
  for (let i = 0; i < MAP_SEED_ATTEMPTS; i++) {
    const rng = mulberry32(seed + i);
    const water = new Set<string>();
    rift(rng, true, water);
    rift(rng, false, water);
    const rocks = new Set<string>();
    crystals(rng, rocks);
    const w = new Set([...water].filter(inside));
    const blocked = new Set([...rocks].filter((c) => inside(c) && !w.has(c)));
    const base: GameMap = { width: BEYOND_SIZE, height: BEYOND_SIZE, blocked, water: w };
    if (!reachable(base, BEYOND_SQUAD_CENTER, targets)) continue;
    for (let j = 0; j < 8; j++) {
      const low = new Set([...lowObstacles(base, seed + i + j * 0x9e37, keep)].filter((c) => !w.has(c)));
      const withLow: GameMap = { ...base, low };
      if (reachable(withLow, BEYOND_SQUAD_CENTER, targets)) return withLow;
    }
    return base;
  }
  throw new Error('Не вдалося згенерувати зв’язну мапу «того боку»');
}

/** Бій наступної вилазки. Не змінює ні geo, ні стан кампанії. */
export function createSortieMission(party: Party, opts: CampaignBattleOptions): Mission {
  if (!sortieOpen(party)) throw new Error('Вилазка «по той бік» зараз недоступна');
  const n = (party.campaign.third?.sorties ?? 0) + 1;
  const seed = textSeed('вилазка:' + n + ':' + party.geo.minute);
  const map = beyondMap(seed);
  placeSquad(opts.squad);
  const count = SORTIE_ENEMIES[n - 1] + extraEnemies(opts.squad.length) + bonusEnemies(party);
  const aliens = makeEnemies(
    gateMix(beyondKinds(party.campaign.threat), seed, count),
    withOverflow(
      map,
      BEYOND_SPAWN,
      count,
      BEYOND_SPAWN[0],
      opts.squad[0].pos,
      opts.squad.map((u) => u.pos)
    ), // п33.2
    seed,
    { map, from: opts.squad[0].pos, avoid: opts.squad.map((u) => u.pos) }
  );
  applyBroods(aliens, seed, { brood: 'mixed', threat: party.campaign.threat, champion: true });
  const state = createGame({
    map,
    units: [...opts.squad, ...aliens],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    doctrine: opts.doctrine,
    enemyZone: BEYOND_SPAWN.slice(0, 3),
    cover: true,
    flankCover: flankCoverFor(party.campaign.preset),
  });
  layRiftTraps(state, seed);
  return { briefing: { probeId: 'вилазка', kind: 'збирач', op: 'вилазка', aliens: aliens.length, minute: party.geo.minute }, state };
}

/** п30.8 (ADR-0253): бій фіналу «джерело Голосу». Не змінює ні geo, ні стан кампанії. */
export function createFinaleMission(party: Party, opts: CampaignBattleOptions): Mission {
  if (!finaleOpen(party)) throw new Error('Фінал «джерело Голосу» зараз недоступний');
  const seed = textSeed('джерело:' + party.geo.minute);
  const map = beyondMap(seed);
  placeSquad(opts.squad);
  const count = finaleEscort(party.campaign.preset) + extraEnemies(opts.squad.length) + bonusEnemies(party); // п37.5: за пресетом
  const bossCell = BEYOND_SPAWN[0];
  const aliens = makeEnemies(
    gateMix(beyondKinds(party.campaign.threat), seed, count),
    // finaleEscort (+1 за п'ятого) — на клітинках зони, крім центру (до восьми); п33.2: понад вісім — кільця
    withOverflow(map, BEYOND_SPAWN.slice(1), count, bossCell, opts.squad[0].pos, [...opts.squad.map((u) => u.pos), bossCell]),
    seed,
    { map, from: opts.squad[0].pos, avoid: [...opts.squad.map((u) => u.pos), bossCell] } // центр зони — Аватарові (і трутні його не беруть)
  );
  applyBroods(aliens, seed, { brood: 'mixed', threat: party.campaign.threat, champion: true });
  // Аватар — після виводків і чемпіона (бос чемпіоном не стає, як Вартовий), без кидків RNG
  const avatar = makeEnemy('avatar', AVATAR_ID, 0, bossCell, seed);
  const state = createGame({
    map,
    units: [...opts.squad, ...aliens, avatar],
    rng: mulberry32(seed),
    items: opts.items,
    roles: opts.roles,
    doctrine: opts.doctrine,
    enemyZone: BEYOND_SPAWN.slice(0, 3),
    cover: true,
    flankCover: flankCoverFor(party.campaign.preset),
  });
  state.objective = { kind: 'voice', id: AVATAR_ID, every: VOICE_EVERY, damage: VOICE_DAMAGE, turns: 0 };
  layRiftTraps(state, seed);
  return {
    briefing: { probeId: 'джерело', kind: 'збирач', op: 'джерело', aliens: aliens.length + 1, minute: party.geo.minute },
    state,
  };
}
