// src/core/mission.ts
// Ітерація 5.0: зв'язок шарів — тактична місія з приземленого виявленого НЛО.
// ADR-0002: Чисте ядро логіки без DOM/Canvas
// ADR-0008: Ростер загону — персистентність між місіями
// ADR-0009: Онлайн-прев'ю через GitHub Pages
//
// Чиста логіка: геосцена (geo.ts) → тактичний бій (combat.ts), і назад:
// результат місії застосовується до геосцени. Жодних залежностей від DOM/Canvas.
//
// Дизайн (MVP):
// - Місію можна запустити лише з приземленого виявленого НЛО (missionTargets).
// - Час геосцени не тікає, поки триває бій: місія — «вирваний» тактичний раунд.
// - Бойовище детерміноване: сід місії = FNV-1a(probeId + ':' + geo.minute).
//   geo.rng не витягається → траєкторія геосцени не залежить від запуску місії.
// - Мапа: makeTestMap, але з гарантією зв'язності (зони висадки (2,2) і НЛО (17,2)
//   завжди чисті, проте генератор не гарантує зв'язності): missionMap перебирає
//   сіди seed+0..N, доки всі точки висадки і НЛО не стануть досяжними з зони
//   висадки — інакше місію фізично неможливо виграти. Перший сід, що підійшов,
//   детермінований для даної місії.
// - Розвідник → 2 прибульці, збирач → 3 (баланс підбере ітерація 6); п17.2 (ADR-0149):
//   склад за загрозою кампанії (п18.3) — enemyMix(kindsForThreat(threat)), загроза < 8 — лише демони.
// - Перемога = усі прибульці мертві → НЛО зникає з геосцени («зачищено»).
// - Поразка = увесь загін мертвий → НЛО лишається до кінця вікна; загін
//   втрачено (перма-смерть). П15.2 (ADR-0075): третій результат «евакуйовано» —
//   живих на полі немає й ≥1 евакуйований: НЛО лишається (як при поразці),
//   премія не нараховується, врятовані — уцілілі (контур applyMissionResult).
// - Загін передається ззовні; персистентний ростер між місіями — модуль
//   squad.ts (ітерація 5.2, ADR 0008). За замовчуванням — 3 нових солдати
//   (для точкових тестів без ростеру).

import {
  RIFLE,
  RIFT_TRAP_ID,
  VISION_RANGE,
  coverOf,
  createGame,
  distance,
  getUnit,
  hasTerrainLine,
  inViewRange,
  isFighter,
  isImpassable,
  isInside,
  makeUnit,
  mulberry32,
  sideSees,
  unitAt,
  type GameMap,
  type RNG,
  type GameState,
  type SabotageRule,
  type ReinforceRule,
  type Unit,
  type UnitItems,
  type UnitRole,
  type BattleDoctrine,
  type Vec2,
  type Weapon,
} from './combat';
import { landRobot } from './robot';
import { findPath, makeTestMap, openCells, reachableCells } from './map';
import { missionTargets, type GeoState, type Probe, type ProbeKind } from './geo';
import {
  GOLEM_LIMIT,
  SOLO_KINDS,
  SWARM_SIZE,
  cultMix,
  enemyMix,
  shardMix,
  kindsForThreat,
  makeEnemies,
  makeEnemy,
  swarmCells,
} from './enemies';
import { applyBroods, missionBrood, type BroodId } from './broods';
import { regionOf, type RegionId } from './regions';
import type { IncidentReward, IncidentsState, IncidentType } from './incidents';
import { districtRelief, zoneCells } from './district-map';
import { AMBUSH_MAX, MISSION_CORNERS, missionLanding, mirrorZone, type Landing } from './landing';
import type { DifficultyPreset } from './campaign';
import { objectiveWaves, type ObjectiveKind, type ObjectiveOf } from './objective';

// п26.4: висадка за сідом — модуль landing.ts (його підміняють UI-тести сторінки, main.ui.test.ts)
export { missionLanding, mirrorZone };

export const MISSION_MAP_W = 20;
export const MISSION_MAP_H = 20;
// Зони висадки і НЛО збігаються з «чистими» зонами makeTestMap (3×3 навколо (2,2) і (17,2)).
export const SQUAD_SPAWN: Vec2[] = [
  { x: 2, y: 2 },
  { x: 3, y: 2 },
  { x: 2, y: 3 },
];
export const ALIEN_SPAWN: Vec2[] = [
  { x: 17, y: 2 },
  { x: 16, y: 2 },
  { x: 17, y: 3 },
];

export const ALIENS_PER_KIND: Record<ProbeKind, number> = { розвідник: 2, збирач: 3 };

// п22.4 (ADR-0186): загін до п'яти — зона висадки = перші n клітинок SPAWN_CELLS (не менше
// трьох SQUAD_SPAWN). Четверта й п'ята — у тій самій чистій зоні 3 × 3 навколо (2, 2), яку
// makeTestMap звільняє, а keepClear береже від низьких перешкод: вони завжди досяжні з (2, 2),
// тож connectedMap перевіряє ті самі цілі і мапи тих самих сідів не міняються; (3, 3) і (3, 1)
// не беремо — там стояли турелі штурму до п25.5 (тепер штурм — на мапі бази, base-map.ts).
export const SPAWN_CELLS: readonly Vec2[] = [...SQUAD_SPAWN, { x: 1, y: 2 }, { x: 2, y: 1 }];
// Надбавка ворогів (рішення власника «А. За бійців у загоні», «Усюди»; п22.8 — «Б. +1 лише за
// п'ятого»); клітинки — у чистій зоні 3 × 3 навколо (17, 2) після ALIEN_SPAWN.
export const ALIEN_EXTRA_CELLS: readonly Vec2[] = [
  { x: 16, y: 3 },
  { x: 18, y: 2 },
  { x: 18, y: 3 },
];

// Зона висадки й евакуації загону з n бійців: n ≤ 3 — SQUAD_SPAWN (як до п22.4).
export function squadZone(n: number): Vec2[] {
  return SPAWN_CELLS.slice(0, Math.max(SQUAD_SPAWN.length, n)).map((c) => ({ ...c }));
}

// Скільки ворогів додає загін з n бійців (0 для чотирьох і менше).
// п22.8 (ADR-0190, рішення власника «Б. +1 лише за п'ятого»): четвертий боєць — без надбавки,
// п'ятий — +1 (до п22.8 — +1 за кожного понад трьох). EXTRA_ENEMY_FROM — номер бійця, з якого надбавка.
export const EXTRA_ENEMY_FROM = SQUAD_SPAWN.length + 2;
export function extraEnemies(n: number): number {
  return Math.max(0, n - EXTRA_ENEMY_FROM + 1);
}

// п33.2 (ADR-0265 п. 3): клітинки ворогів понад зону появи — кільця Чебишева навколо `center` від другого (перше —
// зона 3 × 3), у кільці — рядками згори вниз, зліва направо; прохідні, вільні (`taken`), досяжні з `from`. Без RNG.
// Узагальнення `heartOverflowCells` (п32.5, assault.ts) для будь-якого бою.
export function overflowCells(map: GameMap, center: Vec2, from: Vec2, count: number, taken: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  const busy = (c: Vec2): boolean => [...taken, ...out].some((t) => t.x === c.x && t.y === c.y);
  for (let r = 2; r < Math.max(map.width, map.height) && out.length < count; r++)
    for (let dy = -r; dy <= r && out.length < count; dy++)
      for (let dx = -r; dx <= r && out.length < count; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const c = { x: center.x + dx, y: center.y + dy };
        if (isInside(map, c) && !isImpassable(map, c) && !busy(c) && reachable(map, from, [c])) out.push(c);
      }
  return out;
}

// п33.2: зона появи ворогів, доповнена `overflowCells`, коли ворогів (n) більше за її клітинки; інакше — зона як є
// (склад і мапа щабля 0 — байт-у-байт).
export function withOverflow(map: GameMap, zone: readonly Vec2[], n: number, center: Vec2, from: Vec2, avoid: readonly Vec2[]): Vec2[] {
  if (n <= zone.length) return [...zone];
  const over = overflowCells(map, center, from, n - zone.length, [...zone, ...avoid]);
  if (over.length < n - zone.length) throw new Error('Немає клітинок для ' + n + ' ворогів'); // аудит п33.2: збій — явний
  return [...zone, ...over];
}

// Висадити загін: перевірки і позиції — спільні для місії, штурму й фіналу (assault.ts).
// п26.4 (ADR-0216): cells — клітинки висадки місії зонда (кут за сідом); без них — SPAWN_CELLS, як досі.
export function placeSquad(squad: Unit[], cells: readonly Vec2[] = SPAWN_CELLS): void {
  if (squad.length === 0) throw new Error('Загін не може бути порожнім');
  if (squad.length > SPAWN_CELLS.length) throw new Error('Максимум ' + SPAWN_CELLS.length + ' оперативників у зоні висадки');
  for (const u of squad) {
    if (u.side !== 'player') throw new Error('У загоні можуть бути лише оперативники гравця: ' + u.id);
  }
  squad.forEach((u, i) => {
    u.pos = { ...cells[i] };
  });
}

// Детермінований сід місії (FNV-1a) з ідентифікатора НЛО та хвилини запуску.
// Один і той самий хід гри → та сама мапа і той самий бойовий RNG.
// Т.218: id зонда в коді — `probeN` (до Т.218 — `ufoN`); сід бойовища рахується зі старого вигляду
// id, тож місії тих самих партій — ті самі (фіксовані сіди, сейви — байт у байт).
export function missionSeed(geo: GeoState, probeId: string): number {
  return textSeed(probeId.replace(/^probe(?=\d)/, 'ufo') + ':' + geo.minute);
}

// FNV-1a рядка — сід бойовища (п18.4: штурм і брама беруть свій рядок, ADR-0156).
export function textSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// BFS (4 напрямки): чи досяжні всі клітинки targets з from по вільних клітинках (п25.5 — і мапа бази, base-map.ts).
export function reachable(map: GameMap, from: Vec2, targets: Vec2[]): boolean {
  const seen = openCells(map, from);
  return targets.every((t) => seen.has(t.x + ',' + t.y));
}

export const MAP_SEED_ATTEMPTS = 50;

// п20.2 (ADR-0165 п. 3, 11; ADR-0166): низькі перешкоди мапи місії — другий прохід RNG
// після стін (окремий генератор від сіду мапи, стіни не зсуваються): клітинка поруч зі
// стіною (8 сусідів) — з імовірністю LOW_NEAR_WALL, решта — LOW_FAR (разом ≈ 5 % клітинок).
// Чисті зони висадки, НЛО, турелей і clear, клітинки зони ворогів — без перешкод.
export const LOW_NEAR_WALL = 0.08;
export const LOW_FAR = 0.04;
const LOW_SALT = 0x5eed_10a7;
const LOW_ATTEMPTS = 8;

export function lowObstacles(map: GameMap, seed: number, keep: ReadonlySet<string>): Set<string> {
  const rng = mulberry32((seed ^ LOW_SALT) >>> 0);
  const low = new Set<string>();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const k2 = x + ',' + y;
      let nearWall = false;
      for (let dy = -1; dy <= 1 && !nearWall; dy++)
        for (let dx = -1; dx <= 1; dx++) if ((dx !== 0 || dy !== 0) && map.blocked.has(x + dx + ',' + (y + dy))) nearWall = true;
      const roll = rng(); // один кидок на клітинку — споживання RNG не залежить від мапи
      if (map.blocked.has(k2) || keep.has(k2)) continue;
      if (roll < (nearWall ? LOW_NEAR_WALL : LOW_FAR)) low.add(k2);
    }
  }
  return low;
}

// Клітинки без низьких перешкод: 3 × 3 навколо кожного центру і клітинки зони ворогів.
export function keepClear(centers: readonly Vec2[], zone: readonly Vec2[]): Set<string> {
  const keep = new Set<string>();
  for (const c of centers) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) keep.add(c.x + dx + ',' + (c.y + dy));
  for (const c of zone) keep.add(c.x + ',' + c.y);
  return keep;
}

// Бойовище місії: makeTestMap зі зв'язністю — усі точки висадки і НЛО
// досяжні з першої точки висадки (інакше місію неможливо виграти).
// п18.4 (ADR-0156): розмір, зона ворогів і додаткова чиста зона (3 × 3 навколо clear) —
// параметрами для штурму бази і брами; типові — звичайна місія байт-у-байт.
export function connectedMap(
  seed: number,
  width = MISSION_MAP_W,
  height = MISSION_MAP_H,
  enemyZone: readonly Vec2[] = ALIEN_SPAWN,
  clear?: Vec2
): GameMap {
  for (let i = 0; i < MAP_SEED_ATTEMPTS; i++) {
    let map = makeTestMap(seed + i, width, height);
    if (clear) {
      const blocked = new Set(map.blocked);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) blocked.delete(clear.x + dx + ',' + (clear.y + dy));
      map = { ...map, blocked };
    }
    const targets = [...SQUAD_SPAWN.slice(1), ...enemyZone];
    if (!reachable(map, SQUAD_SPAWN[0], targets)) continue;
    // п20.2: низькі перешкоди не мають розривати зв'язність — інакше інший набір, потім без них
    const keep = keepClear([{ x: 2, y: 2 }, { x: 17, y: 2 }, ...(clear ? [clear] : [])], enemyZone);
    for (let j = 0; j < LOW_ATTEMPTS; j++) {
      const withLow: GameMap = { ...map, low: lowObstacles(map, seed + i + j * 0x9e37, keep) };
      if (reachable(withLow, SQUAD_SPAWN[0], targets)) return withLow;
    }
    return map;
  }
  throw new Error('Не вдалося згенерувати зв’язне бойовище для місії');
}

// п23.3 (ADR-0192 п. 11, п. 14; ADR-0194): чиста зона цивільних «Порятунку» — 3 × 3 навколо
// протилежного від висадки кута; дві клітинки цивільних (кандидат п23.5) досяжні з висадки.
export const CIVILIAN_CENTER: Vec2 = { x: 17, y: 17 };
export const CIVILIAN_SPAWN: readonly Vec2[] = [
  { x: 17, y: 17 },
  { x: 16, y: 17 },
];

// п23.3: бойовище місії зонда (і з п23.4 — інциденту) за районом — рельєф виду району
// (district-map.ts), чисті 3 × 3 навколо висадки, ворогів і цивільних, досяжність висадки,
// ворогів і цивільних з першої клітинки висадки (до MAP_SEED_ATTEMPTS сідів, як connectedMap);
// далі — низькі перешкоди Фази 20 тим самим другим проходом, що не рве зв'язність.
// Сід мапи — сід місії. Штурм бази і Брама — connectedMap без змін.
// п26.4 (ADR-0216; ADR-0213 п. 15): corners — мапа місії зонда: чисті всі чотири кути 3 × 3 (MISSION_CORNERS)
// і досяжні всі їхні клітинки з (2, 2); без нього — мапа інциденту, як до п26.4. Особливості району
// (бочки, темрява, балкони — `withFeatures`) — на обох, окремим генератором після рельєфу.
export function districtMap(region: RegionId, seed: number, corners = false): GameMap {
  const centers: Vec2[] = corners ? [...MISSION_CORNERS] : [{ x: 2, y: 2 }, { x: 17, y: 2 }, CIVILIAN_CENTER];
  const clear = zoneCells(centers);
  const targets = corners ? [...clear].map(cellOf) : [...SQUAD_SPAWN.slice(1), ...ALIEN_SPAWN, ...CIVILIAN_SPAWN];
  const done = (m: GameMap): GameMap => withFeatures(region, m, seed, clear, targets);
  const keep = keepClear(centers, ALIEN_SPAWN);
  for (let i = 0; i < MAP_SEED_ATTEMPTS; i++) {
    const relief = districtRelief(region, mulberry32(seed + i), MISSION_MAP_W, MISSION_MAP_H, clear);
    const drop = (s: Set<string>): Set<string> => new Set([...s].filter((c) => !clear.has(c)));
    const blocked = drop(relief.blocked);
    const water = drop(relief.water);
    const own = new Set([...drop(relief.low)].filter((c) => !blocked.has(c) && !water.has(c)));
    const base: GameMap = { width: MISSION_MAP_W, height: MISSION_MAP_H, blocked, ...(water.size > 0 ? { water } : {}) };
    if (!reachable({ ...base, low: own }, SQUAD_SPAWN[0], targets)) continue;
    for (let j = 0; j < LOW_ATTEMPTS; j++) {
      const extra = [...lowObstacles(base, seed + i + j * 0x9e37, keep)].filter((c) => !water.has(c));
      const withLow: GameMap = { ...base, low: new Set([...own, ...extra]) };
      if (reachable(withLow, SQUAD_SPAWN[0], targets)) return done(withLow);
    }
    return done({ ...base, low: own });
  }
  throw new Error('Не вдалося згенерувати зв’язне бойовище району ' + region);
}

const cellOf = (c: string): Vec2 => {
  const [x, y] = c.split(',').map(Number);
  return { x, y };
};
const int = (rng: RNG, n: number): number => Math.floor(rng() * n);

// п26.4 (ADR-0216; ADR-0213 п. 16–18, кандидати): особливості мапи району.
export const BARRELS: readonly [number, number] = [2, 3]; // «Промзона»: бочок на мапі (від–до)
export const DARK_VISION = 8; // «Нетрі»: огляд обох сторін
export const LANTERNS: readonly [number, number] = [3, 4]; // «Нетрі»: ліхтарів (кожен світить на 3 × 3)
export const BALCONIES: readonly [number, number] = [2, 4]; // «Шпилі»: балконів
const FEATURE_SALT = 0x0f3a_7c21;
const FEATURE_ATTEMPTS = 40;

// Особливості району на готовій мапі: клітинки — відкриті (не стіна, не низька, не вода) поза чистими
// зонами; бочка ще й не рве досяжність цілей (вона — низька перешкода). «Порт» — без змін.
function withFeatures(region: RegionId, map: GameMap, seed: number, clear: ReadonlySet<string>, targets: Vec2[]): GameMap {
  if (region === 'west') return map;
  const rng = mulberry32((seed ^ FEATURE_SALT) >>> 0);
  const open: string[] = [];
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) {
      const c = x + ',' + y;
      if (!clear.has(c) && !map.blocked.has(c) && !map.low?.has(c) && !map.water?.has(c)) open.push(c);
    }
  const span = ([lo, hi]: readonly [number, number]): number => lo + int(rng, hi - lo + 1);
  const picks = (n: number, ok: (c: string, chosen: Set<string>) => boolean): Set<string> => {
    const chosen = new Set<string>();
    for (let a = 0; a < FEATURE_ATTEMPTS && chosen.size < n && open.length > 0; a++) {
      const c = open[int(rng, open.length)];
      if (!chosen.has(c) && ok(c, chosen)) chosen.add(c);
    }
    return chosen;
  };
  if (region === 'east') {
    const barrels = picks(span(BARRELS), (c, chosen) => {
      const low = new Set([...(map.low ?? []), ...chosen, c]);
      return reachable({ ...map, low }, SQUAD_SPAWN[0], targets);
    });
    return { ...map, low: new Set([...(map.low ?? []), ...barrels]), barrels };
  }
  if (region === 'south') {
    const lamps = picks(span(LANTERNS), () => true);
    const lit = new Set<string>();
    for (const c of lamps) {
      const p = cellOf(c);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) if (isInside(map, { x: p.x + dx, y: p.y + dy })) lit.add(p.x + dx + ',' + (p.y + dy));
    }
    return { ...map, vision: DARK_VISION, lit, lamps }; // п26.5: lamps — для малювання ліхтарів
  }
  const balconies = picks(span(BALCONIES), () => true);
  return { ...map, balconies };
}

// Засідка (ADR-0213 п. 15): половина складу (не менше 1, не більше AMBUSH_MAX), не гончаки, з кінця переліку,
// стає в дозор на клітинках з укриттям від кута загону, без лінії огляду з жодної клітинки зони загону,
// найближчих до середини шляху між кутами (рівність — менший y, далі x). Клітинок немає — засідки немає.
function placeAmbush(state: GameState, aliens: Unit[], landing: Landing, squadCells: readonly Vec2[]): void {
  const path = findPath(state, landing.squad, landing.enemy, 4000, new Set());
  if (path === null || path.length === 0) return;
  const mid = path[Math.floor(path.length / 2)];
  const range = state.map.vision ?? VISION_RANGE;
  const zones = zoneCells([landing.squad, landing.enemy]);
  const cells: Vec2[] = [];
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      const c = { x, y };
      if (isImpassable(state.map, c) || unitAt(state, c) || zones.has(x + ',' + y)) continue;
      if (coverOf(state.map, c, landing.squad) === 'none') continue;
      if (squadCells.some((z) => inViewRange(state, z, range, c) && hasTerrainLine(state, z, c))) continue;
      cells.push(c);
    }
  cells.sort((a, b) => distance(a, mid) - distance(b, mid) || a.y - b.y || a.x - b.x);
  const n = Math.min(AMBUSH_MAX, Math.max(1, Math.floor(aliens.length / 2)));
  // п29.2: підривник дозору не тримає; п29.3: заклинач у засідці стоїть без дозору (аудит PR #612: дозором стріляв)
  const who = aliens.filter((u) => u.kind !== 'hound' && u.kind !== 'bomber').slice(-n);
  // #1397: трутневі випала клітинка без шляху з висадки — засідка вся лише на досяжних: у дозорі його не видно, дійти до
  // нього не можна, і бій стояв до ліміту півходів
  const open = openCells(state.map, landing.squad);
  const isOpen = (c: Vec2): boolean => open.has(c.x + ',' + c.y);
  const spots = who.some((u, i) => u.kind === 'swarm' && i < cells.length && !isOpen(cells[i])) ? cells.filter(isOpen) : cells;
  who.forEach((u, i) => {
    if (i >= spots.length) return;
    u.pos = { ...spots[i] };
    u.ambush = true;
    u.overwatch = u.kind !== 'caster';
  });
}

// п26.4 (ADR-0216; ADR-0213 п. 14, кандидати): підкріплення місії зонда — з загрози REINFORCE_THREAT
// один ворог, з REINFORCE_THREAT_2 — два; ⚑ після REINFORCE_WARN_AFTER-го ходу ворогів.
export const REINFORCE_THREAT = 20;
export const REINFORCE_THREAT_2 = 40;
export const REINFORCE_WARN_AFTER = 3;
const REINFORCE_SALT = 0x6b2e_93d1;
export function reinforceCount(threat: number): number {
  return threat >= REINFORCE_THREAT_2 ? 2 : threat >= REINFORCE_THREAT ? 1 : 0;
}

// Хвиля: клітинка розриву — вільна прохідна клітинка краю мапи, досяжна з зони ворогів і поза оглядом
// загону в мить вибору (усі вороги хвилі — на одну клітинку; зайнята — найближча вільна клітинка краю, combat.ts); тип —
// з `kindsForThreat` тим самим генератором, голем — не більше GOLEM_LIMIT на всю місію; виводок місії, без чемпіона.
// п29.4 (ADR-0238): тіло правила хвилі — спільне для підкріплення зонда і хвиль «Оборони» (свій `warnAfter`,
// своя сіль генератора, `aliens` — номер першого id хвилі мінус 1).
function reinforceRule(state: GameState, seed: number, region: RegionId, threat: number, count: number, aliens: number): void {
  state.reinforce = waveRule(state, seed, missionBrood(region, seed), threat, count, aliens, REINFORCE_WARN_AFTER, REINFORCE_SALT);
}

// п40.3 (ADR-0277 п. 6): виводок — параметром (на мапі бази району немає: «Остання оборона», assault.ts)
// п84.2 (ADR-0371 п. 19–20, 32): twin — «Заслін»: розрив може відкритись і там, куди дивиться лише «Жайвір», а поруч із ним
// `pick` ставить хибну клітинку — своїм генератором, не ближче TWIN_GAPS до справжньої (перша відстань, за якої така є).
// ADR-0372 п. 1: загін «Засліну» бачить увесь край — розрив на найдальшій від нього клітинці, без хибної: інакше хвиля
// чекала б далі, і на відкритій мапі бій без жодного ворога вигравався б сам.
export function waveRule(
  state: GameState,
  seed: number,
  brood: BroodId,
  threat: number,
  count: number,
  aliens: number,
  warnAfter: number,
  salt: number,
  twin = false
): ReinforceRule {
  const rng = mulberry32((seed ^ salt) >>> 0);
  const fakeRng = mulberry32((seed ^ salt ^ TWIN_SALT) >>> 0);
  const from = state.enemyZone?.[0] ?? ALIEN_SPAWN[0];
  const rule: ReinforceRule = {
    count,
    warnAfter,
    turns: 0,
    done: false,
    ...(twin ? { twin: true as const } : {}),
    pick: (st, n) => {
      const eyes: GameState = twin ? { ...st, skylarks: undefined } : st;
      const free = (hidden: boolean): Vec2[] => {
        const cells: Vec2[] = [];
        for (let y = 0; y < st.map.height; y++)
          for (let x = 0; x < st.map.width; x++) {
            const c = { x, y };
            if (x !== 0 && y !== 0 && x !== st.map.width - 1 && y !== st.map.height - 1) continue;
            if (isImpassable(st.map, c) || unitAt(st, c) || (hidden && sideSees(eyes, 'player', c)) || !reachable(st.map, from, [c]))
              continue;
            cells.push(c);
          }
        return cells;
      };
      const unseen = free(true);
      const edge = twin && unseen.length === 0 ? farthest(st, free(false)) : unseen;
      if (edge.length === 0) return [];
      const rift = edge[int(rng, edge.length)];
      if (twin && unseen.length > 0) {
        const far = TWIN_GAPS.map((gap) => edge.filter((c) => distance(c, rift) >= gap)).find((cells) => cells.length > 0);
        if (far) rule.fake = { ...far[int(fakeRng, far.length)] };
      }
      return Array.from({ length: n }, () => ({ ...rift }));
    },
    make: (k, pos) => {
      const golems = state.units.filter((u) => u.kind === 'golem').length;
      // п29.2 (ADR-0236 п. 7): зграя в хвилю не йде (одне місце — один юніт поруч із розривом)
      // п29.3 (ADR-0237 п. 8): привид і заклинач у хвилю теж не йдуть (по одному на бій — зі складу місії)
      // п63.2 (ADR-0323 п. 11): Мерехтун — так само (SOLO_KINDS)
      const pool = kindsForThreat(threat).filter(
        (kd) => kd !== 'swarm' && !SOLO_KINDS.includes(kd) && (kd !== 'golem' || golems < GOLEM_LIMIT)
      );
      const kind = pool[int(rng, pool.length)];
      const index = state.units.filter((u) => u.side === 'alien' && (u.kind ?? 'demon') === kind).length;
      const u = makeEnemy(kind, 'a' + (aliens + k + 1), index, pos, seed);
      applyBroods([u], seed + k + 1, { brood, threat: 0, champion: false });
      return u;
    },
  };
  return rule;
}
const TWIN_GAPS: readonly number[] = [8, 3];
const TWIN_SALT = 0x9e37_79b9;

// Ті з клітинок, від яких найближчий живий боєць найдалі.
function farthest(state: GameState, cells: readonly Vec2[]): Vec2[] {
  const squad = state.units.filter((u) => u.side === 'player' && u.alive && !u.objective);
  const gap = (c: Vec2): number => Math.min(...squad.map((u) => distance(u.pos, c)));
  const most = Math.max(...cells.map(gap));
  return cells.filter((c) => gap(c) === most);
}

// Стандартний солдат «Рубіжа» (10 HP, 10 AP, точність 0.6, «АР-14 Гарт»).
export function makeSoldier(id: string, name: string): Unit {
  return makeUnit({ id, side: 'player', name, pos: { x: 0, y: 0 }, firingAccuracy: 0.6, weapon: RIFLE });
}

// п18.4 (ADR-0156): бій кампанії без зонда — штурм бази або фінал «Брама Розриву»;
// без поля — звичайна місія з зонда.
// п27.4 (ADR-0223): 'печать' — місія закриття Розриву в районі, 'серце' — фінал другої мети.
// п30.7 (ADR-0252): 'вилазка' — бій третьої мети «по той бік» (beyond.ts).
// п30.8 (ADR-0253): 'джерело' — фінал третьої мети «джерело Голосу» (beyond.ts).
// п36.7 (ADR-0270 п. 3, 6): 'обряд' — місія «Обряду» «Зради в місті», 'ритуал' — її фінал «Зірвати ритуал».
// п40.3 (ADR-0277 п. 3, 6): 'штурм району' — «Оборона» облоги в районі, 'остання оборона' — фінал облоги на мапі бази.
export type MissionOp =
  'штурм' | 'брама' | 'печать' | 'серце' | 'вилазка' | 'джерело' | 'обряд' | 'ритуал' | 'штурм району' | 'остання оборона';

export interface MissionBriefing {
  probeId: string; // п18.4: у штурмі й брамі — 'база' / 'брама' (зонда немає)
  kind: ProbeKind; // п18.4: у штурмі й брамі — не має значення (премії немає)
  op?: MissionOp;
  // п23.4 (ADR-0195): місія інциденту — probeId несе id інциденту, kind — 'збирач' (склад, премії зонда немає).
  incident?: IncidentType;
  // п30.4 (ADR-0249): нагорода, обрана гравцем на старті місії інциденту (без поля — «премія», як досі); ставить UI.
  reward?: IncidentReward;
  // п23.7 (ADR-0198): район бойовища (вид тайлів і підлоги); у штурмі й брамі — немає (мапа бази й Брами).
  region?: RegionId;
  aliens: number; // прибульців на бойовищі
  minute: number; // хвилина геосцени на момент запуску
  reinforce?: number; // п26.4 (ADR-0216): ворогів у хвилі підкріплення (без поля — без підкріплення)
}

export interface Mission {
  briefing: MissionBriefing;
  state: GameState; // тактичний бій у термінах combat.ts
}

export interface CreateMissionOptions {
  squad?: Unit[]; // свій загін (максимум 5 — SPAWN_CELLS, п22.4)
  items?: Record<string, UnitItems>; // П11.4 (ADR-0058): витратники загону в бою (deployConsumables)
  roles?: Record<string, UnitRole>; // п16.3 (ADR-0147 п. 11): ролі загону в бою (deployRoles, squad.ts)
  doctrine?: BattleDoctrine; // п30.3 (ADR-0248): доктрина загону в бою (deployDoctrine, doctrine.ts)
  // п18.3 (ADR-0153 п. 14): загроза кампанії — склад ворогів; без поля — 0 (лише демони).
  // Виклики застосунку, бота, дзеркала e2e і probe передають campaign.threat.
  threat?: number;
  // п26.6 (ADR-0218): пресет партії — фланг ворога (flankCoverFor); без поля — як до п26.6 («складний»).
  preset?: DifficultyPreset;
  // п33.2 (ADR-0265 п. 3): ворогів понад склад за щабель «Нової гри+»; п33.3 (п. 4) — і за «Тримати місто»
  // (bonusEnemies партії); без поля — 0.
  ngEnemies?: number;
}

// ADR-0381 п. 17: «Борсук» їде лише на місії зонда й інциденти — інші фабрики боїв цього поля не мають.
export interface RobotMissionOptions extends CreateMissionOptions {
  robot?: boolean;
}

// п26.6 (ADR-0218; ADR-0213 п. 21, рішення власника — п. 1 ADR-0218): на «легкому» й «нормі» ворог обходить
// з флангу лише на клітинку з власним укриттям від бійців (GameState.flankCover); «складний» — фланг п26.2.
export const FLANK_COVER_PRESETS: readonly DifficultyPreset[] = ['легкий', 'норма'];
export function flankCoverFor(preset?: DifficultyPreset): boolean {
  return preset !== undefined && FLANK_COVER_PRESETS.includes(preset);
}

// Пошук цілі місії з валідацією: лише приземлений виявлений НЛО.
function findTarget(geo: GeoState, probeId: string): Probe {
  const probe = missionTargets(geo).find((u) => u.id === probeId);
  if (!probe) throw new Error('Місію можна запустити лише з приземленого виявленого зонду Розриву: ' + probeId);
  return probe;
}

// Створити тактичну місію з НЛО. Не змінює geo: геосцена «заморожена» на час бою.
export function createMission(geo: GeoState, probeId: string, opts: RobotMissionOptions = {}): Mission {
  const probe = findTarget(geo, probeId);
  const seed = missionSeed(geo, probeId);
  const region = regionOf(probe.pos);
  const { state, aliens } = districtBattle(region, seed, ALIENS_PER_KIND[probe.kind], opts, true);
  // п26.4 (ADR-0216; ADR-0213 п. 14): підкріплення — лише місія зонда (не інцидент, штурм, Брама)
  const reinforce = reinforceCount(opts.threat ?? 0);
  if (reinforce > 0) reinforceRule(state, seed, region, opts.threat ?? 0, reinforce, aliens);
  const briefing: MissionBriefing = { probeId: probe.id, kind: probe.kind, region, aliens, minute: geo.minute };
  if (reinforce > 0) briefing.reinforce = reinforce;
  if (opts.robot) landRobot(state);
  return { briefing, state };
}

// п23.4 (ADR-0192 п. 13, ADR-0195): ворогів у місії інциденту — як у збирача (кандидат), склад — за
// загрозою, виводок — за районом інциденту; до п23.5 місія — зачистка, як місія зонда.
export const INCIDENT_ALIENS = ALIENS_PER_KIND['збирач'];

// п23.5 (ADR-0192 п. 14–15, ADR-0196): числа «Порятунку» і «Якоря»; п23.8 (ADR-0199) — якір HP 12, решта без змін.
export const CIVILIANS = CIVILIAN_SPAWN.length; // 2 цивільних
export const CIVILIAN_HP = 6;
export const RESCUE_NEED = Math.ceil(CIVILIANS / 2); // перемога — евакуйовано не менше половини
export const ANCHOR_HP = 12; // п23.8 (ADR-0199, рішення власника «Якір HP 12»): було 16
export const ANCHOR_ARMOR = 1;
export const ANCHOR_EVERY = 3; // демон кожні 3 ходи ворогів
export const ANCHOR_MAX = 2; // не більше двох за бій
// Якір — у протилежному від висадки куті, у чистій зоні цивільних (досяжна з висадки, ADR-0194):
// сусідні клітинки для підкріплення в межах зони вільні від рельєфу.
export const ANCHOR_POS: Vec2 = { ...CIVILIAN_CENTER };
const ANCHOR_SALT = 0xa2c4_07f1;

// Без зброї: жодного режиму (`only: []`) — бот і ШІ пострілу не бачать, ядро відхиляє (`civilian`).
export const NO_WEAPON: Weapon = {
  name: 'Без зброї',
  damage: [0, 0],
  range: 0,
  modes: {
    snap: { apCost: 99, accuracyMod: 0, shots: 0 },
    aimed: { apCost: 99, accuracyMod: 0, shots: 0 },
    auto: { apCost: 99, accuracyMod: 0, shots: 0 },
  },
  only: [],
};

// Цивільний «Порятунку»: сторона загону, HP 6, огляд і AP як у бійця, без зброї і витратників.
export function makeCivilian(i: number): Unit {
  const u = makeUnit({
    id: 'c' + (i + 1),
    side: 'player',
    name: 'Цивільний ' + (i + 1),
    pos: { ...CIVILIAN_SPAWN[i] },
    hp: CIVILIAN_HP,
    maxHp: CIVILIAN_HP,
    firingAccuracy: 0,
    weapon: NO_WEAPON,
  });
  u.civilian = true;
  return u;
}

// Якір Розриву: сторона ворогів, HP 12 (п23.8; було 16), броня 1, нерухомий, не стріляє, огляду не має.
export function makeAnchor(): Unit {
  const u = makeUnit({
    id: 'anchor',
    side: 'alien',
    name: 'Якір Розриву',
    pos: { ...ANCHOR_POS },
    hp: ANCHOR_HP,
    maxHp: ANCHOR_HP,
    firingAccuracy: 0,
    weapon: NO_WEAPON,
  });
  u.armor = ANCHOR_ARMOR;
  u.anchor = true;
  return u;
}

// п23.4: місія інциденту — кнопкою з геосцени, без перехоплювача; мапа — вид району інциденту,
// сід — FNV-1a(id інциденту + ':' + хвилина запуску). Не змінює ні geo, ні стан інцидентів.
// п23.5 (ADR-0196): «Порятунок» — два цивільних у куті (17, 17), перемога — евакуйовано RESCUE_NEED;
// «Якір» — якір у тому самому куті, підкріплення — демон того ж виводку кожні ANCHOR_EVERY ходів
// ворогів (окремий генератор від сіду місії), перемога — якір знищено. Склад і бойовий RNG — як до п23.5.
export function createIncidentMission(
  geo: GeoState,
  incidents: IncidentsState,
  incidentId: string,
  opts: RobotMissionOptions = {}
): Mission {
  const inc = incidents.list.find((i) => i.id === incidentId);
  if (!inc) throw new Error('Місію можна запустити лише з активного інциденту: ' + incidentId);
  const seed = textSeed(incidentId + ':' + geo.minute);
  // п33.4 (ADR-0265 п. 5): «Диверсія» — мапа з чотирма чистими кутами (заряди в трьох), кути загону й ворогів — як досі
  const mix = inc.type === 'уламок' ? 'shard' : 'threat'; // п63.2 (ADR-0323 п. 5): гарантований Мерехтун
  const { state, aliens } = districtBattle(inc.region, seed, INCIDENT_ALIENS, opts, false, inc.type === 'диверсія', mix);
  if (inc.type === 'порятунок') {
    state.units.push(...CIVILIAN_SPAWN.map((_, i) => makeCivilian(i)));
    state.objective = { kind: 'rescue', need: RESCUE_NEED };
  } else if (inc.type === 'оборона') addDefense(state, inc.region, seed, aliens, opts.threat ?? 0);
  else if (inc.type === 'ескорт') addEscort(state);
  else if (inc.type === 'гніздо') addNest(state, inc.region, seed, aliens);
  else if (inc.type === 'диверсія') addSabotage(state);
  else if (inc.type === "кур'єр") addCourier(state, seed);
  else if (inc.type === 'уламок') addShard(state);
  else if (inc.type === 'ретранслятор') addRelay(state, inc.region, seed, aliens, opts.threat ?? 0);
  else if (inc.type === 'заслін') addCordon(state, inc.region, seed, opts);
  else addAnchor(state, inc.region, seed, aliens);
  if (RIFT_TRAP_KINDS.includes(state.objective!.kind)) layRiftTraps(state, seed);
  if (opts.robot) landRobot(state); // після пасток: їх клітинки — не для нього, а їх самих робот не зсуває
  // п29.5: матка — понад склад місії; п51.2: кур'єр теж; п84.2 (ADR-0371 п. 47): у «Заслоні» — вороги всіх хвиль
  const coming = inc.type === 'заслін' ? objectiveWaves(state).reduce((n, w) => n + w.count, 0) : aliens;
  const shown = inc.type === 'гніздо' || inc.type === "кур'єр" ? aliens + 1 : coming;
  return {
    briefing: { probeId: inc.id, kind: 'збирач', incident: inc.type, region: inc.region, aliens: shown, minute: geo.minute },
    state,
  };
}

// п29.4 (ADR-0238; рішення власника «Як в ADR»): числа «Оборони». Генератор — у чистій зоні висадки, на першій із
// GENERATOR_CELLS, що не рве досяжності цілей мапи з (2, 2); хвилі — по DEFENSE_WAVE ворогів після 2-го і 4-го ходу
// ворогів (⚑ — у кінці того ходу, поява — на початку наступного), склад місії на старті — перша хвиля.
export const GENERATOR_HP = 20;
export const GENERATOR_ARMOR = 1;
export const DEFENSE_TURNS = 8; // перемога — генератор цілий після 8-го ходу ворогів
export const DEFENSE_WAVE = 2;
export const DEFENSE_WAVES_AFTER: readonly number[] = [2, 4];
export const GENERATOR_CELLS: readonly Vec2[] = [
  { x: 3, y: 3 },
  { x: 1, y: 3 },
  { x: 3, y: 1 },
  { x: 1, y: 1 },
];
const DEFENSE_SALT = 0x3d9e_51b7;

// Генератор «Оборони» (HP 20) і «Засліну» (свої HP): сторона загону, броня 1, нерухомий, не стріляє, огляду не має.
export function makeGenerator(pos: Vec2, hp = GENERATOR_HP): Unit {
  const u = makeUnit({
    id: 'gen',
    side: 'player',
    name: 'Генератор',
    pos: { ...pos },
    hp,
    maxHp: hp,
    firingAccuracy: 0,
    weapon: NO_WEAPON,
  });
  u.armor = GENERATOR_ARMOR;
  u.objective = true;
  return u;
}

// Клітинка генератора: перша з GENERATOR_CELLS, вільна від юнітів, із якою (як із перешкодою) висадка, вороги
// й дальній кут лишаються досяжними з (2, 2). Мапа інциденту береже чисту зону 3 × 3 навколо (2, 2) (ADR-0194).
export function generatorCell(state: GameState): Vec2 {
  const targets = [...SQUAD_SPAWN.slice(1), ...ALIEN_SPAWN, ...CIVILIAN_SPAWN];
  for (const c of GENERATOR_CELLS) {
    if (unitAt(state, c)) continue;
    const blocked = new Set(state.map.blocked);
    blocked.add(c.x + ',' + c.y);
    if (reachable({ ...state.map, blocked }, SQUAD_SPAWN[0], targets)) return { ...c };
  }
  throw new Error('Немає клітинки для генератора');
}

function addDefense(state: GameState, region: RegionId, seed: number, aliens: number, threat: number): void {
  const gen = makeGenerator(generatorCell(state));
  state.units.push(gen);
  const waves = DEFENSE_WAVES_AFTER.map((after, i) =>
    waveRule(state, seed, missionBrood(region, seed), threat, DEFENSE_WAVE, aliens + i * DEFENSE_WAVE, after, (DEFENSE_SALT + i) >>> 0)
  );
  state.objective = { kind: 'defense', id: gen.id, turns: DEFENSE_TURNS, waves };
}

// п29.4 (ADR-0238; рішення власника «Як цивільний»): «Ескорт» — беззбройний техномант (HP і AP цивільного), стартує
// в чистій зоні висадки на (3, 3) (поза SPAWN_CELLS загону до п'яти), точка евакуації — чиста зона 3 × 3 дальнього
// кута (CIVILIAN_CENTER, ADR-0194): усі її клітинки прохідні й досяжні з висадки. Це не техномант штату бази.
export const ESCORT_START: Vec2 = { x: 3, y: 3 };
export function escortZone(): Vec2[] {
  const cells: Vec2[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cells.push({ x: CIVILIAN_CENTER.x + dx, y: CIVILIAN_CENTER.y + dy });
  return cells;
}

export const TECH_ID = 'tech'; // п29.6: фігура техноманта на полі (unitFigure, render-core.ts)
export function makeTechnomancer(): Unit {
  const u = makeUnit({
    id: TECH_ID, // не `t<N>` — так кільце турелі (fighterLook, аудит PR #613)
    side: 'player',
    name: 'Техномант',
    pos: { ...ESCORT_START },
    hp: CIVILIAN_HP,
    maxHp: CIVILIAN_HP,
    firingAccuracy: 0,
    weapon: NO_WEAPON,
  });
  u.civilian = true;
  return u;
}

function addEscort(state: GameState): void {
  const t = makeTechnomancer();
  state.units.push(t);
  state.objective = { kind: 'escort', id: t.id, zone: escortZone() };
  state.enemyZone = escortZone(); // бот загону, поки ворога не видно й техномант поруч, іде до точки евакуації
}

// п29.5 (ADR-0239; рішення власника «Матка в лігві»): «Гніздо» — лігво в дальньому куті (CIVILIAN_CENTER, чиста зона
// 3 × 3, досяжна з висадки): матка (HP 40, броня 1, нерухома) у центрі, склад місії — охорона поруч (ті самі юніти,
// лише клітинки — кільцями навколо матки, без кидків RNG). Матка кличе зграю з SWARM_SIZE трутнів кожен NEST_EVERY-й
// хід ворогів, на другій стадії — щоходу; живих трутнів не більше NEST_CAP. Перемога — матку вбито.
export const NEST_EVERY = 3;
export const NEST_CAP = 6;
export const LAIR_POS: Vec2 = { ...CIVILIAN_CENTER };
export const QUEEN_ID = 'queen';

function addNest(state: GameState, region: RegionId, seed: number, aliens: number): void {
  const guard = state.units.filter((u) => u.side === 'alien');
  const cells = swarmCells(state.map, LAIR_POS, [LAIR_POS], guard.length);
  guard.forEach((u, i) => {
    if (i < cells.length) u.pos = { ...cells[i] };
  });
  const queen = makeEnemy('queen', QUEEN_ID, 0, LAIR_POS, seed);
  state.units.push(queen);
  const brood = missionBrood(region, seed);
  const drones = guard.filter((u) => u.kind === 'swarm').length;
  state.objective = {
    kind: 'nest',
    id: QUEEN_ID,
    every: NEST_EVERY,
    size: SWARM_SIZE,
    cap: NEST_CAP,
    turns: 0,
    called: 0,
    pick: (st, count) =>
      swarmCells(
        st.map,
        queen.pos,
        st.units.filter((u) => u.alive).map((u) => u.pos),
        count
      ),
    make: (k, pos) => {
      const u = makeEnemy('swarm', 'a' + (aliens + k + 1), drones + k, pos, seed);
      applyBroods([u], seed + k + 1, { brood, threat: 0, champion: false });
      return u;
    },
  };
  state.enemyZone = [{ ...LAIR_POS }]; // бот загону, поки ворога не видно, іде до лігва
}

// п33.4 (ADR-0265 п. 5; рішення власника «Як радиш, схвалюю»): «Диверсія» — три точки зарядів у центрах кутів мапи
// (MISSION_CORNERS), крім кута загону (SQUAD_SPAWN[0]), зокрема в куті ворогів; без кидків RNG. Після третього заряду
// до вибуху SABOTAGE_FUSE ходів загону (кандидат п33.6).
export const SABOTAGE_FUSE = 5;
export function sabotageCharges(): Vec2[] {
  const home = SQUAD_SPAWN[0];
  return MISSION_CORNERS.filter((c) => c.x !== home.x || c.y !== home.y).map((c) => ({ ...c }));
}

function addSabotage(state: GameState): void {
  const charges = sabotageCharges();
  state.objective = { kind: 'sabotage', charges, planted: charges.map(() => false), fuse: SABOTAGE_FUSE };
}

// п51.2 (ADR-0291; рішення власника «Кур'єр Розриву · фаза»): «Кур'єр Розриву» — гончак-кур'єр стартує на дальньому
// (верхньому) краї чистої зони ворогів (COURIER_STARTS, перша вільна; без кидків RNG) і щохід ворогів біжить найкоротшим
// шляхом до розлому — чистої зони 3 × 3 протилежного кута (CIVILIAN_CENTER, досяжна з висадки, як точка «Ескорту»).
// Профіль гончака перекрито: HP, броня, без зброї; AP — за довжиною найкоротшого шляху до розлому на цій мапі (без
// юнітів): round(довжина / COURIER_TURNS), тож без перешкод-юнітів кур'єр доходить за ≈ COURIER_TURNS ходів ворогів (5–7;
// шлях на мапах районів — від 15 до ≈ 50 клітинок, сталі 3 AP дали б 5–16 ходів). Охорона — звичайний склад інциденту.
// Числа — кандидати ADR-0291 («≈ 6 ходів»), підбирає probe п51.5.
export const COURIER_HP = 12;
export const COURIER_ARMOR = 1;
export const COURIER_TURNS = 6;
export const COURIER_ID = 'courier';
export const COURIER_STARTS: readonly Vec2[] = [
  { x: 17, y: 1 },
  { x: 18, y: 1 },
  { x: 16, y: 1 },
];
export function riftZone(): Vec2[] {
  return escortZone();
}

function makeCourier(pos: Vec2, index: number, seed: number, ap: number): Unit {
  const u = makeEnemy('hound', COURIER_ID, index, pos, seed);
  u.hp = COURIER_HP;
  u.maxHp = COURIER_HP;
  u.ap = ap;
  u.maxAp = ap;
  u.armor = COURIER_ARMOR;
  u.firingAccuracy = 0;
  u.weapon = NO_WEAPON;
  u.courier = true;
  return u;
}

// AP кур'єра: найкоротший шлях від pos до клітинки зони на мапі без юнітів (обхід у ширину, як reachable), поділений на
// COURIER_TURNS (з округленням, не менше 1). Зона розлому й кут ворогів досяжні з висадки (districtMap) — шлях є завжди.
export function courierAp(map: GameMap, pos: Vec2, zone: readonly Vec2[]): number {
  const goal = new Set(zone.map((c) => c.x + ',' + c.y));
  const dist = new Map<string, number>([[pos.x + ',' + pos.y, 0]]);
  const queue: Vec2[] = [pos];
  while (queue.length > 0) {
    const p = queue.shift()!;
    const d = dist.get(p.x + ',' + p.y)!;
    if (goal.has(p.x + ',' + p.y)) return Math.max(1, Math.round(d / COURIER_TURNS));
    for (const n of [
      { x: p.x + 1, y: p.y },
      { x: p.x - 1, y: p.y },
      { x: p.x, y: p.y + 1 },
      { x: p.x, y: p.y - 1 },
    ]) {
      const k2 = n.x + ',' + n.y;
      if (!isInside(map, n) || isImpassable(map, n) || dist.has(k2)) continue;
      dist.set(k2, d + 1);
      queue.push(n);
    }
  }
  throw new Error("Розлом недосяжний для кур'єра");
}

function addCourier(state: GameState, seed: number): void {
  const taken = state.units.filter((u) => u.alive).map((u) => u.pos);
  const free = COURIER_STARTS.find((c) => !taken.some((t) => t.x === c.x && t.y === c.y));
  const pos = free ?? overflowCells(state.map, ALIEN_SPAWN[0], SQUAD_SPAWN[0], 1, taken).at(0); // аудит: досяжна з висадки
  if (pos === undefined) throw new Error("Немає клітинки для кур'єра");
  const hounds = state.units.filter((u) => u.side === 'alien' && u.kind === 'hound').length;
  const zone = riftZone();
  state.units.push(makeCourier(pos, hounds, seed, courierAp(state.map, pos, zone)));
  state.objective = { kind: 'courier', id: COURIER_ID, zone };
  state.enemyZone = zone.map((c) => ({ ...c })); // бот загону, поки ворога не видно, іде до розлому (політика — п51.5)
}

// п63.2 (ADR-0323 п. 5, 14–15; рішення власника «Як радиш · фаза»): «Уламок Розриву» — уламок посеред мапи: найближча до
// центру (SHARD_CENTER) прохідна вільна клітинка, досяжна з висадки (кільцями Чебишева, у кільці — рядками згори вниз,
// зліва направо; без кидків RNG). Зона доставки — зона висадки загону (evacZone). Склад — shardMix (districtBattle).
export const SHARD_CENTER: Vec2 = { x: 10, y: 10 };
function shardStart(state: GameState): Vec2 {
  const { map } = state;
  const ok = (c: Vec2): boolean =>
    isInside(map, c) && !isImpassable(map, c) && unitAt(state, c) === undefined && reachable(map, SQUAD_SPAWN[0], [c]);
  if (ok(SHARD_CENTER)) return { ...SHARD_CENTER };
  // ADR-0320: межа — розмір мапи (кільце r охоплює всю мапу не пізніше max(width, height))
  for (let r = 1; r <= Math.max(map.width, map.height); r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const c = { x: SHARD_CENTER.x + dx, y: SHARD_CENTER.y + dy };
        if (ok(c)) return c;
      }
  throw new Error('Немає клітинки для уламка');
}

function addShard(state: GameState): void {
  const pos = shardStart(state);
  const zone = (state.evacZone ?? []).map((c) => ({ ...c }));
  state.objective = { kind: 'shard', pos, zone };
  state.enemyZone = [{ ...pos }]; // бот загону, поки ворога не видно, іде до уламка (політика — п63.5)
}

// п70.2 (ADR-0333 п. 5, 14–15, 17; рішення власника «Як радиш · фаза»): «Ретранслятор» — зона 3 × 3 навколо клітинки за
// правилом уламка (shardStart): центр першим, далі прохідні й досяжні з висадки сусіди; без кидків RNG. Утримати
// RELAY_NEED ходів ворогів поспіль; після RELAY_WAVE_AFTER-го ходу ворогів — ⚑, на початку наступного — RELAY_WAVE ворог
// (waveRule: без Ткача й інших SOLO_KINDS). Зону ворогів задано до хвилі: waveRule читає її в мить створення.
export const RELAY_NEED = 3;
export const RELAY_WAVE = 1;
export const RELAY_WAVE_AFTER = 2;
const RELAY_SALT = 0x5c71_0e2b;
function addRelay(state: GameState, region: RegionId, seed: number, aliens: number, threat: number): void {
  const center = shardStart(state);
  const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: center.x + dx, y: center.y + dy })));
  const open = (c: Vec2): boolean => isInside(state.map, c) && !isImpassable(state.map, c) && reachable(state.map, SQUAD_SPAWN[0], [c]);
  const zone = [center, ...around.filter((c) => (c.x !== center.x || c.y !== center.y) && open(c))];
  state.enemyZone = zone.map((c) => ({ ...c }));
  const wave = waveRule(state, seed, missionBrood(region, seed), threat, RELAY_WAVE, aliens, RELAY_WAVE_AFTER, RELAY_SALT);
  state.objective = { kind: 'relay', zone, held: 0, need: RELAY_NEED, waves: [wave] };
}

// п84.2 (ADR-0371 п. 17–22, 35–36; вибір власника 29.12.2026): «Заслін» — генератор «Оборони» в центрі мапи, квадрат 5 × 5
// довкола нього вільний, загін — на восьми клітинках поруч, вони ж — зона евакуації. Ворогів на старті немає: три хвилі з двома
// ⚑ (waveRule, twin), додаткові вороги за розмір загону й «НГ+» — у першій. Кожен боєць має «Крота» й «Жайвора» від місії.
// Мета й кінець бою — `defense`. Без кидків бойового RNG.
// Хвилі й HP генератора — ADR-0372 п. 3 (вибір власника): з 3 + 2 + 2 і HP 20 загиблих за бій було менше, ніж у боях, які
// «Заслін» замінює.
export const CORDON_WAVES: readonly number[] = [3, 2, 3];
export const CORDON_WAVES_AFTER: readonly number[] = [1, 3, 5];
export const CORDON_GENERATOR_HP = 25;
const CORDON_CLEAR = 2; // клітинок від генератора (Чебишев) без рельєфу
const CORDON_SALT = 0x84a1_0c37;
const CORDON_LANDING: readonly Vec2[] = [
  { x: 9, y: 9 },
  { x: 11, y: 11 },
  { x: 11, y: 9 },
  { x: 9, y: 11 },
  { x: 10, y: 9 },
  { x: 10, y: 11 },
  { x: 9, y: 10 },
  { x: 11, y: 10 },
];

// Мапа без стін, низьких перешкод, води, бочок і балконів у квадраті довкола SHARD_CENTER.
function clearCenter(map: GameMap): GameMap {
  const cut = (cells: ReadonlySet<string>): ReadonlySet<string> =>
    new Set(
      [...cells].filter((k) => {
        const [x, y] = k.split(',').map(Number);
        return distance({ x, y }, SHARD_CENTER) > CORDON_CLEAR;
      })
    );
  const { low, water, barrels, balconies } = map;
  return {
    ...map,
    blocked: cut(map.blocked),
    ...(low ? { low: cut(low) } : {}),
    ...(water ? { water: cut(water) } : {}),
    ...(barrels ? { barrels: cut(barrels) } : {}),
    ...(balconies ? { balconies: cut(balconies) } : {}),
  };
}

function addCordon(state: GameState, region: RegionId, seed: number, opts: CreateMissionOptions): void {
  const squad = state.units.filter((u) => u.side === 'player');
  squad.forEach((u, i) => {
    u.pos = { ...CORDON_LANDING[i] };
  });
  const gen = makeGenerator(SHARD_CENTER, CORDON_GENERATOR_HP);
  state.map = clearCenter(state.map);
  state.units = [...squad, gen];
  state.evacZone = CORDON_LANDING.map((c) => ({ ...c }));
  let sent = 0;
  const waves = CORDON_WAVES.map((size, i) => {
    const count = i === 0 ? size + extraEnemies(squad.length) + (opts.ngEnemies ?? 0) : size;
    const after = CORDON_WAVES_AFTER[i];
    const wave = waveRule(state, seed, missionBrood(region, seed), opts.threat ?? 0, count, sent, after, (CORDON_SALT + i) >>> 0, true);
    sent += count;
    return wave;
  });
  state.objective = { kind: 'defense', id: gen.id, turns: DEFENSE_TURNS, waves };
  const items = { ...state.items };
  for (const u of squad) items[u.id] = { ...(items[u.id] ?? { medkit: false, grenade: false }), mole: true, skylark: true, issued: true };
  state.items = items;
}

// п27.4 (ADR-0223): якір у бою — спільний для інциденту «Якір» і печаті другої мети (той самий бій «Якоря»).
function addAnchor(state: GameState, region: RegionId, seed: number, aliens: number): void {
  state.units.push(makeAnchor());
  const brood = missionBrood(region, seed);
  const demons = state.units.filter((u) => u.side === 'alien' && !u.anchor && u.kind === undefined).length;
  state.objective = {
    kind: 'anchor',
    id: 'anchor',
    every: ANCHOR_EVERY,
    max: ANCHOR_MAX,
    turns: 0,
    called: 0,
    rng: mulberry32((seed ^ ANCHOR_SALT) >>> 0),
    make: (k, pos) => {
      const u = makeEnemy('demon', 'a' + (aliens + k + 1), demons + k, pos, seed);
      applyBroods([u], seed + k + 1, { brood, threat: 0, champion: false });
      return u;
    },
  };
  state.enemyZone = [{ ...ANCHOR_POS }]; // бот загону, поки ворога не видно, іде до якоря
}

// п27.4 (ADR-0223; ADR-0220 п. 13): печать другої мети — бій «Якоря» на мапі району без вікна часу;
// сід — FNV-1a('печать:' + район + ':' + хвилина запуску). Не змінює ні geo, ні стан кампанії.
export function createSealMission(geo: GeoState, region: RegionId, opts: CreateMissionOptions = {}): Mission {
  const seed = textSeed('печать:' + region + ':' + geo.minute);
  const { state, aliens } = districtBattle(region, seed, INCIDENT_ALIENS, opts);
  addAnchor(state, region, seed, aliens);
  layRiftTraps(state, seed);
  return { briefing: { probeId: 'печать', kind: 'збирач', op: 'печать', incident: 'якір', region, aliens, minute: geo.minute }, state };
}

// п36.7 (ADR-0270 п. 3; рішення власника «Як радиш, схвалюю»): «Обряд» «Зради в місті» — бій на мапі району обряду,
// склад — культисти з приборканими істотами (cultMix), стільки ж ворогів, скільки в інциденті; перемога — зачистка, як
// у місії зонда. Сід — FNV-1a('обряд:' + район + ':' + хвилина запуску). Не змінює ні geo, ні стан «Зради».
export function createRiteMission(geo: GeoState, region: RegionId, opts: CreateMissionOptions = {}): Mission {
  const seed = textSeed('обряд:' + region + ':' + geo.minute);
  const { state, aliens } = districtBattle(region, seed, INCIDENT_ALIENS, opts, false, false, 'cult');
  layRiftTraps(state, seed);
  return { briefing: { probeId: 'обряд', kind: 'збирач', op: 'обряд', region, aliens, minute: geo.minute }, state };
}

// п40.3 (ADR-0277 п. 3): «Штурм району» облоги — місія «Оборона» в районі штурму (генератор, дві хвилі, DEFENSE_TURNS
// ходів); склад — як в інциденту, надбавки (щабель НГ+ і облога) — opts.ngEnemies від викликача. Брифінг несе
// incident 'оборона' (погода, сцена, рядки «Оборони»), наслідки — за op (siege.ts completeStorm).
export function createStormMission(geo: GeoState, region: RegionId, opts: CreateMissionOptions = {}): Mission {
  const seed = textSeed('штурм району:' + region + ':' + geo.minute);
  const { state, aliens } = districtBattle(region, seed, INCIDENT_ALIENS, opts);
  addDefense(state, region, seed, aliens, opts.threat ?? 0);
  return {
    briefing: { probeId: 'штурм району', kind: 'збирач', op: 'штурм району', incident: 'оборона', region, aliens, minute: geo.minute },
    state,
  };
}

// п36.7 (ADR-0270 п. 6): фінал «Зірвати ритуал» — у районі зрадника, мапа з чотирма чистими кутами (як «Диверсія»),
// три ритуальні кола — точки зарядів «Диверсії» (sabotageCharges: центри кутів, крім кута загону; без кидків RNG).
// Боєць руйнує коло дією на його клітинці (plantCharge); евакуації немає (зони евакуації немає); ліміт —
// betrayalFinaleTurns(пресет) ходів загону (betrayal.ts; передає виклик). Склад — культ, як в «Обряді».
// п37.5 (Т.382; рішення власника «Пакет · схвалюю»): культистів фіналу — INCIDENT_ALIENS + RITUAL_EXTRA за пресетом
// (+1 на «нормі» й «складному»); без пресета — без надбавки, як flankCoverFor.
// Т.493 (ADR-0292; «Пакет · схвалюю»): на «складному» +2 (з 4 ходами — 67,9 %).
export const RITUAL_EXTRA: Readonly<Record<DifficultyPreset, number>> = { легкий: 0, норма: 1, складний: 2 };
export function ritualEnemies(preset?: DifficultyPreset): number {
  return INCIDENT_ALIENS + (preset === undefined ? 0 : RITUAL_EXTRA[preset]);
}
export function createRitualMission(geo: GeoState, region: RegionId, turns: number, opts: CreateMissionOptions = {}): Mission {
  const seed = textSeed('ритуал:' + region + ':' + geo.minute);
  const { state, aliens } = districtBattle(region, seed, ritualEnemies(opts.preset), opts, false, true, 'cult');
  const circles = sabotageCharges();
  state.objective = { kind: 'sabotage', charges: circles, planted: circles.map(() => false), fuse: 0, ritual: turns };
  delete state.evacZone;
  layRiftTraps(state, seed);
  return { briefing: { probeId: 'ритуал', kind: 'збирач', op: 'ритуал', region, aliens, minute: geo.minute }, state };
}

// Спільне тіло місії зонда й інциденту: мапа району, загін у зоні висадки, склад і виводок.
// п26.4 (ADR-0216; ADR-0213 п. 15): probe — місія зонда: мапа з чотирма чистими кутами, кути загону й
// ворогів і засідка за сідом (`missionLanding`); інцидент — кути (2, 2) і (17, 2), як до п26.4.
function districtBattle(
  region: RegionId,
  seed: number,
  baseAliens: number,
  opts: CreateMissionOptions,
  probe = false,
  corners = probe, // п33.4: «Диверсія» — чотири чисті кути без висадки за сідом
  // п36.7 (ADR-0270 п. 3): 'cult' — склад культу (cultMix) замість складу за загрозою;
  // п63.2 (ADR-0323 п. 5): 'shard' — склад «Уламка» (shardMix: за загрозою, останнє місце — Мерехтун)
  mix: 'threat' | 'cult' | 'shard' = 'threat'
): { state: GameState; aliens: number } {
  const map = districtMap(region, seed, corners); // п23.3 (ADR-0194): вид мапи — за районом
  const rng = mulberry32(seed);
  const landing = probe ? missionLanding(seed) : null;
  const toSquad = (cells: readonly Vec2[]): Vec2[] => (landing ? mirrorZone(cells, SQUAD_SPAWN[0], landing.squad) : [...cells]);
  const toEnemy = (cells: readonly Vec2[]): Vec2[] => (landing ? mirrorZone(cells, ALIEN_SPAWN[0], landing.enemy) : [...cells]);

  const squad = opts.squad ?? [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена'), makeSoldier('s3', 'Тарас')];
  placeSquad(squad, toSquad(SPAWN_CELLS));

  // п17.2 (ADR-0149 п. 8, 12): склад окремим генератором від сіду місії — бойовий RNG
  // не зсувається; п18.3 (ADR-0153 п. 14): доступні типи — за загрозою, а не за добою.
  // П12.6 (ADR-0064): «демон Розриву», не «прибулець».
  // п22.4 (ADR-0186): надбавка за великий загін (п22.8 — +1 лише за п'ятого); загін до чотирьох — склад байт-у-байт.
  // п29.2 (ADR-0236 п. 2): місце зграї — SWARM_SIZE трутнів поруч, тож юнітів може бути більше за n.
  const n = baseAliens + extraEnemies(squad.length) + (opts.ngEnemies ?? 0); // п33.2: щабель НГ+
  const zone = toEnemy([...ALIEN_SPAWN, ...ALIEN_EXTRA_CELLS]);
  const aliens: Unit[] = makeEnemies(
    mix === 'cult'
      ? cultMix(n, seed)
      : mix === 'shard'
        ? shardMix(opts.threat ?? 0, n, seed)
        : enemyMix(kindsForThreat(opts.threat ?? 0), n, seed),
    withOverflow(
      map,
      zone,
      n,
      toEnemy(ALIEN_SPAWN)[0],
      squad[0].pos,
      squad.map((u) => u.pos)
    ),
    seed,
    { map, from: squad[0].pos, avoid: squad.map((u) => u.pos) }
  );
  // п22.6 (ADR-0188): виводок — за районом посадки, чемпіон — з порогу загрози; окремий генератор.
  applyBroods(aliens, seed, { brood: missionBrood(region, seed), threat: opts.threat ?? 0, champion: true });

  const state = createGame({
    map,
    units: [...squad, ...aliens],
    rng,
    items: opts.items,
    evacZone: toSquad(squadZone(squad.length)), // п22.4: зона — за розміром загону
    roles: opts.roles,
    doctrine: opts.doctrine, // п30.3
    cover: true, // п20.2 (ADR-0165 п. 10): укриття в шансі — бої місій
    ...(flankCoverFor(opts.preset) ? { flankCover: true } : {}), // п26.6 (ADR-0218)
    ...(landing ? { enemyZone: toEnemy(ALIEN_SPAWN) } : {}),
  });
  if (landing) {
    state.landing = toSquad(SQUAD_SPAWN); // патруль ворогів — до кута загону
    if (landing.ambush) placeAmbush(state, aliens, landing, toSquad(squadZone(squad.length)));
  }
  return { state, aliens: aliens.length }; // п29.2: юнітів, а не місць складу — id підкріплення й якоря далі
}

// ADR-0368 п. 29–30: «Пастки Розриву» наступального бою — на підходах від загону до мети: заряди
// «Диверсії» й кола ритуалу (по черзі), в інших боях — зона ворогів. Клітинка — у смузі в RIFT_TRAP_LANE обабіч дороги, між
// частками RIFT_TRAP_STRETCH її довжини: прохідна, досяжна, без юніта, не в зоні висадки, не ближче RIFT_TRAP_SQUAD_GAP
// до юнітів загону й RIFT_TRAP_GAP до мети та іншої пастки. Генератор — свій, від сіду місії: мапи, складу й бойового RNG
// розкладка не чіпає. Кличе наприкінці кожна з десяти місій наступу (assault.ts і beyond.ts — теж).
export const RIFT_TRAPS = 3;
export const RIFT_TRAP_SQUAD_GAP = 5;
export const RIFT_TRAP_GAP = 2;
const RIFT_TRAP_LANE = 1;
const RIFT_TRAP_STRETCH: readonly [number, number] = [0.3, 0.92];
const RIFT_TRAP_SALT = 0x83a1_5eed;
// п. 29: мети, до яких загін іде сам — «Якір» і печать, «Гніздо», «Диверсія» й ритуал
export const RIFT_TRAP_KINDS: readonly ObjectiveKind[] = ['anchor', 'nest', 'sabotage'];
export function layRiftTraps(state: GameState, seed: number, count = RIFT_TRAPS): void {
  const squad = state.units.filter((u) => u.alive && u.side === 'player');
  if (squad.length === 0) return;
  const o = state.objective;
  const goals = o?.kind === 'sabotage' ? o.charges : [(state.enemyZone ?? ALIEN_SPAWN)[0]];
  const roads = goals.map((goal) => {
    const road = findPath(state, squad[0].pos, goal, 4000, new Set()) ?? []; // юніти дороги не закривають
    return road.slice(Math.floor(road.length * RIFT_TRAP_STRETCH[0]), Math.ceil(road.length * RIFT_TRAP_STRETCH[1]));
  });
  const rng = mulberry32((seed ^ RIFT_TRAP_SALT) >>> 0);
  const laid: Vec2[] = [];
  const open = reachableCells(state, squad[0].pos, state.map.width * state.map.height, new Set()); // юніти не заважають
  const free = (c: Vec2): boolean =>
    open.has(c.x + ',' + c.y) &&
    !unitAt(state, c) &&
    !state.evacZone?.some((z) => z.x === c.x && z.y === c.y) &&
    squad.every((u) => distance(u.pos, c) >= RIFT_TRAP_SQUAD_GAP) &&
    [...goals, ...laid].every((p) => distance(p, c) >= RIFT_TRAP_GAP);
  for (let i = 0; i < count; i++) {
    const cells: Vec2[] = [];
    for (let y = 0; y < state.map.height; y++)
      for (let x = 0; x < state.map.width; x++) {
        const c = { x, y };
        if (roads[i % roads.length].some((r) => distance(r, c) <= RIFT_TRAP_LANE) && free(c)) cells.push(c);
      }
    if (cells.length > 0) laid.push(cells[int(rng, cells.length)]);
  }
  if (laid.length === 0) return;
  state.traps = [...(state.traps ?? []), ...laid.map((pos) => ({ kind: 'rift' as const, pos, side: 'alien' as const, by: RIFT_TRAP_ID }))];
}

export type MissionOutcome = 'триває' | 'перемога' | 'поразка' | 'евакуйовано';

// Стан місії за бойовим станом. Порядок перевірок фіксований (детермінізм):
// 1) перемога першою (рішення власника №5, П15.1: часткова евакуація +
//    останній солдат знищує всіх прибульців → ПЕРЕМОГА; евакуйовані — уцілілі);
// 2) живих на полі немає → розрізняємо за списком evacuated (евакуйований
//    вилучений з units, тож «порожнє» поле — ще не поразка): ≥1 евакуйований
//    = «евакуйовано», інакше — чинна «поразка» 5.0 без змін (EARS 3/4).
// п23.5 (ADR-0196): «Якір» — перемога, коли якір знищено (вороги, що лишились, — не важливі);
// «Порятунок» — місія триває, поки на полі є живі цивільні і живі бійці; далі: бійців на полі немає і
// жодного не евакуйовано (загін загинув) — поразка; евакуйовано не менше need цивільних (мета «rescue») —
// перемога (бійці на полі евакуюються самі); інакше «евакуйовано», якщо бійців на полі немає, або
// «поразка» (зокрема з живими бійцями на полі).
// п29.4 (ADR-0238): «Оборона» і «Ескорт» — свої правила (defenseOutcome, escortOutcome).
// п29.5 (ADR-0239): «Гніздо» — перемога, коли матку вбито; у решті боїв вузли щита «Серця» живими лишатись можуть.
export function missionOutcome(state: GameState): MissionOutcome {
  const o = state.objective;
  switch (o?.kind) {
    case 'rescue':
      return rescueOutcome(state, o.need);
    case 'defense':
      return defenseOutcome(state, o);
    case 'hold':
      return holdOutcome(state, o);
    case 'escort':
      return escortOutcome(state, o);
    case 'sabotage':
      return sabotageOutcome(state, o);
    case 'courier':
      return courierOutcome(state, o);
    case 'shard':
      return shardOutcome(state, o);
    case 'relay':
      return relayOutcome(state, o);
    case 'anchor':
    case 'nest': // п29.5 (ADR-0239): матку вбито — охорона не важлива
      if (!getUnit(state, o.id).alive) return 'перемога';
      break;
    case 'voice':
    case undefined:
      if (!state.units.some((u) => u.side === 'alien' && u.alive && !u.node)) return 'перемога'; // п29.5: вузли не потрібні
  }
  // ADR-0381 п. 22: робот бою не тримає (турелі бази — тримають)
  const held = state.units.some((u) => u.side === 'player' && u.alive && !u.robot);
  if (!held) return (state.evacuated?.length ?? 0) > 0 ? 'евакуйовано' : 'поразка';
  return 'триває';
}

// п29.4: бійці загону на полі — без цивільних, техноманта «Ескорту», генератора й робота (`isFighter`)
function fightersOnField(state: GameState): number {
  return state.units.filter((u) => u.alive && isFighter(u)).length;
}
function squadGone(state: GameState): MissionOutcome {
  return (state.evacuated ?? []).some((u) => !u.civilian) ? 'евакуйовано' : 'поразка';
}

// п29.4 (ADR-0238): «Оборона» — генератор знищено → поразка; бійців на полі немає → «евакуйовано», якщо хтось вийшов
// (для інциденту — як пропущений, −15), інакше поразка; генератор цілий після `turns` ходів ворогів (state.turn —
// номер ходу загону) або всі хвилі з'явились і ворогів на полі немає → перемога.
function defenseOutcome(state: GameState, d: ObjectiveOf<'defense'>): MissionOutcome {
  if (!getUnit(state, d.id).alive) return 'поразка';
  if (fightersOnField(state) === 0) return squadGone(state);
  if (state.turn > d.turns) return 'перемога';
  const wavesDone = d.waves.every((w) => w.done);
  if (wavesDone && !state.units.some((u) => u.side === 'alien' && u.alive)) return 'перемога';
  return 'триває';
}

// п40.3 (ADR-0277 п. 6): «Остання оборона» — на полі немає ні бійців, ні турелей → поразка (евакуації немає); минуло
// `turns` ходів ворогів (state.turn — номер ходу загону) або всі хвилі з'явились і ворогів на полі немає → перемога.
function holdOutcome(state: GameState, h: ObjectiveOf<'hold'>): MissionOutcome {
  if (!state.units.some((u) => u.side === 'player' && u.alive)) return 'поразка';
  if (state.turn > h.turns) return 'перемога';
  const wavesDone = h.waves.every((w) => w.done);
  if (wavesDone && !state.units.some((u) => u.side === 'alien' && u.alive)) return 'перемога';
  return 'триває';
}

// п29.4 (ADR-0238): «Ескорт» — техномант загинув → поразка; стоїть у точці евакуації живим → перемога; бійців на
// полі немає → «евакуйовано» чи поразка, як в «Обороні». Ворогів на полі немає — бій триває, поки техномант не дійде.
function escortOutcome(state: GameState, e: { id: string; zone: Vec2[] }): MissionOutcome {
  const t = getUnit(state, e.id);
  if (!t.alive) return 'поразка';
  if (e.zone.some((c) => c.x === t.pos.x && c.y === t.pos.y)) return 'перемога';
  if (fightersOnField(state) === 0) return squadGone(state);
  return 'триває';
}

// п51.2 (ADR-0291): «Кур'єр Розриву» — кур'єра вбито → перемога (охорона не важлива); стоїть на клітинці розлому живим →
// поразка (утік); бійців на полі немає → «евакуйовано» чи поразка, як в «Ескорті».
function courierOutcome(state: GameState, c: { id: string; zone: Vec2[] }): MissionOutcome {
  const k = getUnit(state, c.id);
  if (!k.alive) return 'перемога';
  if (c.zone.some((z) => z.x === k.pos.x && z.y === k.pos.y)) return 'поразка';
  if (fightersOnField(state) === 0) return squadGone(state);
  return 'триває';
}

// п63.2 (ADR-0323 п. 15): «Уламок Розриву» — носій живим на клітинці зони висадки (чи евакуйований з уламком) → перемога,
// хоч би вороги лишились; усі вороги вбиті — бій триває, поки уламок не донесено (як «Ескорт»); бійців на полі немає →
// «евакуйовано» чи поразка, як в «Ескорті».
function shardOutcome(state: GameState, s: ObjectiveOf<'shard'>): MissionOutcome {
  const c = s.carrier === undefined ? undefined : state.units.find((u) => u.id === s.carrier);
  if (c?.alive && s.zone.some((z) => z.x === c.pos.x && z.y === c.pos.y)) return 'перемога';
  if (s.carrier !== undefined && (state.evacuated ?? []).some((u) => u.id === s.carrier)) return 'перемога';
  if (fightersOnField(state) === 0) return squadGone(state);
  return 'триває';
}

// п70.2 (ADR-0333 п. 15): «Ретранслятор» — рахунок need → перемога, хоч би вороги лишились; усі вороги вбиті — бій триває;
// бійців на полі немає → «евакуйовано» чи поразка, як в «Ескорті».
function relayOutcome(state: GameState, r: ObjectiveOf<'relay'>): MissionOutcome {
  if (r.held >= r.need) return 'перемога';
  if (fightersOnField(state) === 0) return squadGone(state);
  return 'триває';
}

// п33.4 (ADR-0265 п. 5): «Диверсія» — бій триває, поки на полі є бійці (вороги не важливі). Коли бійців немає:
// усі заряди закладено і хоч один боєць евакуювався після останнього заряду — перемога; інакше — «евакуйовано»
// (хтось вийшов — як пропущений інцидент) чи поразка (загін загинув, зокрема у вибуху).
function sabotageOutcome(state: GameState, s: SabotageRule): MissionOutcome {
  if (s.ritual !== undefined) return ritualOutcome(state, s, s.ritual);
  if (fightersOnField(state) > 0) return 'триває';
  const armedAt = s.armedAt;
  if (armedAt !== undefined && (state.evacuated ?? []).slice(armedAt).some((u) => !u.civilian)) return 'перемога';
  return squadGone(state);
}

// п36.7 (ADR-0270 п. 6): фінал «Зірвати ритуал» — усі кола зруйновано → перемога (вороги не важливі); бійців на полі
// немає (евакуації немає — загинули) чи минуло `limit` ходів загону (state.turn — номер ходу загону) → поразка.
function ritualOutcome(state: GameState, s: SabotageRule, limit: number): MissionOutcome {
  if (s.planted.every((p) => p)) return 'перемога';
  if (fightersOnField(state) === 0 || state.turn > limit) return 'поразка';
  return 'триває';
}

function rescueOutcome(state: GameState, need: number): MissionOutcome {
  const squadOut = fightersOnField(state) === 0;
  if (!squadOut && state.units.some((u) => u.alive && u.civilian)) return 'триває';
  const evac = state.evacuated ?? [];
  const squadSaved = evac.some((u) => !u.civilian);
  // аудит PR #560 (критерій 6): загін загинув — поразка, навіть якщо поріг цивільних уже виконано
  if (squadOut && !squadSaved) return 'поразка';
  if (evac.filter((u) => u.civilian).length >= need) return 'перемога';
  return squadOut ? 'евакуйовано' : 'поразка';
}

// Застосувати завершену місію до геосцени (викликати один раз після бою).
// Перемога: НЛО зникає (зачищено). Поразка: НЛО лишається, вікно триває.
// П15.2 (ADR-0075) «евакуйовано»: НЛО лишається приземленим (вікно посадки
// тікає чинною логікою geo.ts), премія не нараховується (creditMissionBonus
// не викликається), місію можна повторити новим загоном (missionTargets
// без змін); подія mission_evacuated у журнал партії.
export function completeMission(geo: GeoState, probeId: string, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  const probe = geo.probes.find((u) => u.id === probeId);
  if (!probe) throw new Error('Невідомий зонд Розриву: ' + probeId);
  if (outcome === 'перемога') {
    geo.probes = geo.probes.filter((u) => u.id !== probeId);
    geo.log.push({ type: 'mission_won', probeId, minute: geo.minute });
  } else if (outcome === 'евакуйовано') {
    geo.log.push({ type: 'mission_evacuated', probeId, minute: geo.minute });
  } else {
    geo.log.push({ type: 'mission_lost', probeId, minute: geo.minute });
  }
}
