// src/core/ai.ts
// Ітерація 3.5: прості ШІ-вороги для тактичного шару.
// ADR-0002: Чисте ядро логіки без DOM/Canvas
// ADR-0003: Детермінізм через ін'єктований RNG
// ADR-0005: Заступа (overwatch) — один постріл зі штрафом
// ADR-0006: Туман війни — лише рельєф
//
// 5.1.5: patrol-режим — якщо цілей не видно і задано зону патруля,
// прибульці наступають до неї (замість пасивного дозору); без patrol
// поведінка 3.5 без змін (BattleWidget 3.6 покладається саме на це).
// Жадібна поведінка: найближчий видимий ворог → постріл; якщо не можна — рух у бік цілі;
// якщо цілей не видно — дозор. ШІ не «читерить»: діє лише за visibleEnemies (туман війни).
// Один виклик aiStep = одна атомарна дія одного прибульця (постріл / рух / дозор) —
// зручно для покрокової анімації у віджеті. false = дій більше немає, хід можна завершувати.
//
// Фаза 2 (П6): спільні примітиви (bestShootMode, nearestEnemy, pathToward,
// bestPathToNeighbors) винесено в ai-utils.ts — ними користується і демо-бот
// гравця (src/bot.ts), дублювання логіки немає.
//
// п17.3 (ADR-0149 п. 6, п. 13; EARS 6): `aiStep` диспетчеризує за `Unit.kind`.
// Без `kind` (демон) — чинна гілка байт-у-байт. Гончак — до найслабшого видимого,
// удар впритул, дозору не тримає; голем — як демон, але рух лишає AP на постріл;
// око — відхід, якщо найближчий видимий ближче за EYE_KEEP_DISTANCE, прицільний
// постріл до 16, інакше рух на позицію пострілу. Цілі — лише видимі стороні (туман).
//
// п20.3 (ADR-0167; EARS 5 Фази 20): у бою з `state.cover` демон, голем і око обирають клітинку
// ходу з укриттям від видимих оперативників (`coverStep`, `coverRank` в ai-utils.ts), далі —
// правила типу; гончак і патруль — без змін; без `cover` — байт-у-байт як до п20.3.
//
// п26.2 (ADR-0213 п. 9–12, ADR-0214; EARS 1–3 Фази 26) — лише в бою з `state.cover` (усі бої місій,
// штурму й Брами): ворог не лізе під дозор видимих бійців (шлях поза зоною реакційного пострілу, немає —
// чекає в укритті й сам стає в дозор, гончак — стоїть, не довше AI_WAIT_LIMIT своїх ходів поспіль, далі —
// як до п26.2); демон і око обходять з флангу (клітинка, з якої ціль без укриття); поранений ворог без
// вбивчого пострілу й без своїх поруч відступає в укриття поза оглядом бійців — раз за бій. Без дозорців,
// без флангу й без поранених рішення ті самі, що до п26.2.
//
// п29.2 (ADR-0236; ADR-0235 п. 10–11, EARS 2–3): трутні рою — спільна ціль (найближчий видимий до першого
// трутня), кожен іде в свій бік від цілі (сектор за порядком у зграї) і стріляє раз за хід; дозору й
// укриття не уникають, не відступають. Підривник — до найближчого видимого бійця на клітинку поруч по стороні
// й вибухає (`detonate`); дозору не тримає й не уникає, не відступає, по бочках не стріляє.

import {
  BOMB_AP_COST,
  CAST_AP_COST,
  CAST_RANGE,
  WEB_CAST_AP,
  WEB_RANGE,
  canWeb,
  castWeb,
  webCells,
  OVERWATCH_AP_COST,
  castMend,
  castWard,
  mendedThisTurn,
  wardActive,
  barrelChainZone,
  calculateHitChance,
  coverOf,
  detonate,
  distance,
  hasLineOfSight,
  inView,
  isImpassable,
  isInside,
  unitAt,
  MOVE_AP_PER_CELL,
  moveUnit,
  resolveAttack,
  setOverwatch,
  shootBarrel,
  shootSkylark,
  openRiftSight,
  sideSees,
  SKYLARK_AP,
  SKYLARK_RANGE,
  isBlocked,
  shotBonus,
  springTrap,
  weaponHasMode,
  type GameState,
  type ShotMode,
  type Unit,
  type Vec2,
} from './combat';
import { findPath, visibleEnemies } from './map';
import { BLINK_AP, BLINK_RANGE, isBoss } from './enemies';
import { objectiveOf } from './objective';
import {
  COVER_SCORE,
  bestPathToNeighbors,
  bestShootMode,
  better,
  cheapestShotAp,
  coverRank,
  coverStep,
  firedThisTurn,
  movedThisTurn,
  nearestEnemy,
  overwatchZone,
  pathAvoiding,
  pathToward,
  reachable,
  type Reach,
} from './ai-utils';

// Око тримається щонайменше на цій відстані (Чебишев) від найближчого видимого оперативника (ADR-0149 п. 6).
export const EYE_KEEP_DISTANCE = 6;

// п26.2 (ADR-0214): числа нового ШІ (кандидати ADR-0213 п. 9, п. 11; рішення власника — у ADR-0214).
export const AI_WAIT_LIMIT = 2; // свої ходи поспіль без шляху поза дозором, далі — як до п26.2
export const HOUND_DIVE_HP = 0.5; // гончак іде під дозор лише до цілі з HP ≤ частки maxHp
export const RETREAT_HP = 0.5; // поранений — HP ≤ частки maxHp
export const RETREAT_ALLY_RANGE = 3; // свій ворог ближче (Чебишев) — відступу немає, а відступ закінчено

// Один крок ШІ прибульців. Викликати в циклі, поки не поверне false.
// 5.1.5: patrol? — зона висадки гравця (загін у місії); без patrol — 3.5 без змін.
export function aiStep(state: GameState, patrol?: Vec2[]): boolean {
  if (state.activeSide !== 'alien') return false;
  const enemies = visibleEnemies(state, 'alien');
  for (const u of state.units) {
    if (!u.alive || u.side !== 'alien' || u.ap <= 0 || u.anchor) continue; // п23.5: якір не діє
    if (u.courier) {
      if (courierStep(state, u)) return true; // п51.2 (ADR-0291): кур'єр лише біжить до розлому
      continue;
    }
    // п26.4 (ADR-0216; ADR-0213 п. 15): засідник до контакту тримає дозор на місці (гончак — стоїть)
    if (u.ambush) {
      if (enemies.length > 0) u.ambush = false;
      else if (u.kind !== 'hound' && u.kind !== 'bomber' && u.kind !== 'caster' && watchStep(state, u))
        return true; // п29.2: підривник — стоїть; п29.3: заклинач — теж
      else continue;
    }
    // п26.4 (ADR-0213 п. 16): постріл по бочці, у хресті якої ≥ 2 видимих бійців і жодного свого
    // п29.2: підривник по бочках не стріляє, трутень — лише раз за хід (аудит PR #611)
    // п29.3: заклинач не стріляє
    // ADR-0379 п. 11, 13: після гілки засідника, раніше за решту рішень Ока й заклинача
    if (answerStep(state, u, enemies, patrol)) return true;
    const mayBarrel = u.kind !== 'hound' && u.kind !== 'bomber' && u.kind !== 'caster' && !(u.kind === 'swarm' && firedThisTurn(state, u));
    if (mayBarrel && barrelStep(state, u, enemies)) return true;
    const acted =
      u.kind === 'queen'
        ? queenStep(state, u, enemies)
        : u.kind === 'caster'
          ? casterStep(state, u, enemies, patrol)
          : u.kind === 'bomber'
            ? bomberStep(state, u, enemies, patrol)
            : u.kind === 'swarm'
              ? swarmStep(state, u, enemies, patrol)
              : u.kind === 'hound'
                ? houndStep(state, u, enemies, patrol)
                : u.kind === 'golem' || u.kind === 'warden' || u.kind === 'avatar' // п29.5 (ADR-0239), п30.8: боси — як голем
                  ? golemStep(state, u, enemies, patrol)
                  : u.kind === 'eye'
                    ? eyeStep(state, u, enemies, patrol)
                    : u.kind === 'blinker' // п63.2 (ADR-0323 п. 2): стрибок у фланг, далі — як демон
                      ? blinkStep(state, u, enemies) || demonStep(state, u, enemies, patrol)
                      : u.kind === 'weaver' // п70.2 (ADR-0333 п. 9): тенета, далі — як демон
                        ? webStep(state, u, enemies) || demonStep(state, u, enemies, patrol)
                        : demonStep(state, u, enemies, patrol);
    if (acted) return true;
  }
  return false;
}

// п26.4 (ADR-0216; ADR-0213 п. 16): бочка «Промзони» в межах дальності, огляду й лінії вогню, у хресті вибуху якої
// не менше BARREL_MIN_FOES видимих бійців і жодного свого живого юніта; режим — з найбільшим шансом серії
// (1 − (1 − p)^постріли) серед доступних за AP; рівність — порядок snap, aimed, auto. Найкраща бочка — більше бійців.
const BARREL_MIN_FOES = 2;
function barrelStep(state: GameState, u: Unit, enemies: Unit[]): boolean {
  const barrels = state.map.barrels;
  if (!barrels || barrels.size === 0 || enemies.length < BARREL_MIN_FOES) return false;
  let best: { pos: Vec2; foes: number; mode: ShotMode } | null = null;
  for (const b of barrels) {
    const [x, y] = b.split(',').map(Number);
    const pos = { x, y };
    if (distance(u.pos, pos) > u.weapon.range || !inView(state, u, pos) || !hasLineOfSight(state, u.pos, pos, u.side)) continue;
    const zone = barrelChainZone(state.map, pos); // п26.6 (252 (д)): з ланцюгом — свої в хресті другої бочки теж
    const inZone = (p: Vec2): boolean => zone.some((c) => c.x === p.x && c.y === p.y);
    if (state.units.some((a) => a.alive && a.side === u.side && inZone(a.pos))) continue;
    const foes = enemies.filter((e) => inZone(e.pos)).length;
    if (foes < BARREL_MIN_FOES || (best !== null && foes <= best.foes)) continue;
    const mode = cellShotMode(state, u);
    if (mode !== null) best = { pos, foes, mode };
  }
  if (best === null) return false;
  shootBarrel(state, u.id, best.pos, best.mode);
  return true;
}

// Режим пострілу по клітинці (бочці, «Жайвору»): найбільший шанс серії серед доступних за AP; рівність — порядок snap, aimed,
// auto. null — AP немає на жоден.
function cellShotMode(state: GameState, u: Unit): ShotMode | null {
  let mode: ShotMode | null = null;
  let p = -1;
  for (const m of ['snap', 'aimed', 'auto'] as const) {
    const prof = u.weapon.modes[m];
    if (!weaponHasMode(u.weapon, m) || u.ap < prof.apCost) continue;
    const pm = 1 - Math.pow(1 - calculateHitChance(u, m, undefined, undefined, shotBonus(state, u)), prof.shots);
    if (pm > p) {
      p = pm;
      mode = m;
    }
  }
  return mode;
}

// --- ADR-0379 (Фаза 90): відповіді демонів на апарати загону ---

// Обидві — лише поки сторона демонів не бачить жодного юніта загону; побачила — Око й заклинач діють, як досі.
function answerStep(state: GameState, u: Unit, enemies: Unit[], patrol: Vec2[] = []): boolean {
  if (!state.answers || enemies.length > 0) return false;
  if (u.kind === 'eye') return larkStep(state, u);
  return u.kind === 'caster' && sightStep(state, u, patrol);
}

// п. 11 «Око збиває»: перший «Жайвір» загону, клітинку якого бачить сторона демонів, у дальності променя й на лінії огляду Ока.
function larkStep(state: GameState, u: Unit): boolean {
  const lark = state.skylarks?.find(
    (l) =>
      l.side !== u.side &&
      distance(u.pos, l.pos) <= u.weapon.range &&
      hasLineOfSight(state, u.pos, l.pos, u.side) &&
      sideSees(state, u.side, l.pos)
  );
  const mode = lark ? cellShotMode(state, u) : null;
  if (!lark || !mode) return false;
  shootSkylark(state, u.id, lark, mode);
  return true;
}

// п. 13 «Погляд Розриву»: раз за бій — над клітинкою поля (не стіною) не далі SKYLARK_RANGE, найближчою до найближчої клітинки
// цілі наступу (patrol); рівність — порядок рядків. Без цілі наступу — ні. Без RNG.
function sightStep(state: GameState, u: Unit, patrol: Vec2[]): boolean {
  if (u.sightOpened || u.ap < SKYLARK_AP || patrol.length === 0) return false;
  const goal = patrol.reduce((b, c) => (distance(u.pos, c) < distance(u.pos, b) ? c : b));
  let best = u.pos;
  let bestD = Infinity;
  // ADR-0320: межа — квадрат (2·SKYLARK_RANGE + 1)² клітинок
  for (let y = u.pos.y - SKYLARK_RANGE; y <= u.pos.y + SKYLARK_RANGE; y++)
    for (let x = u.pos.x - SKYLARK_RANGE; x <= u.pos.x + SKYLARK_RANGE; x++) {
      const c = { x, y };
      if (!isInside(state.map, c) || isBlocked(state.map, c) || distance(c, goal) >= bestD) continue;
      best = c;
      bestD = distance(c, goal);
    }
  openRiftSight(state, u.id, best);
  return true;
}

// Нікого не видно: патруль до зони висадки (якщо задано), потім дозор (watch).
function patrolStep(state: GameState, u: Unit, patrol: Vec2[] | undefined, watch: boolean): boolean {
  if (patrol) {
    // Цілі шляху — сусіди patrol-клітинок: самі клітини зони висадки зайняті
    // загоном, і findPath у зайняту клітину шляху не дає (v1 через це завжди
    // завершувалась дозором — зовні це виглядало як «ШІ не реагує»).
    // Резерв OVERWATCH_AP_COST — після прибуття прибулець одразу стає в дозор
    // (гончак дозору не тримає — іде без резерву).
    const step = bestPathToNeighbors(state, u, patrol, watch ? u.ap - OVERWATCH_AP_COST : u.ap);
    if (step) {
      moveUnit(state, u.id, step);
      return true;
    }
  }
  return watch && watchStep(state, u);
}

// Дозор як останній варіант.
function watchStep(state: GameState, u: Unit): boolean {
  if (!u.overwatch && u.ap >= OVERWATCH_AP_COST) {
    setOverwatch(state, u.id);
    return true;
  }
  return false;
}

// --- п26.2 (ADR-0214): дозор, очікування, фланг, відступ ---

// Зона дозору, яку ворог обходить цього кроку: лише в бою з укриттям і лише коли видно бійця в дозорі.
function avoidZone(state: GameState, u: Unit, enemies: Unit[]): ((p: Vec2) => boolean) | null {
  if (!state.cover) return null;
  return overwatchZone(state, u, enemies);
}

// Чи ворог ще може чекати: рахує свої ходи поспіль, у які він чекав (перший виклик за хід — +1,
// хід без очікування між ними — лічильник з 1). false — ліміт вичерпано: діє, як до п26.2.
function mayWait(state: GameState, u: Unit): boolean {
  const w = u.aiWait;
  if (!w || w.turn !== state.turn) u.aiWait = { turn: state.turn, count: w && w.turn === state.turn - 1 ? w.count + 1 : 1 };
  return (u.aiWait?.count ?? 0) <= AI_WAIT_LIMIT;
}

// Очікування демона, голема й ока (рішення власника «Укриття, потім дозор»): раз за півхід — у найближчу
// досяжну клітинку поза зоною з кращим, ніж у клітинки юніта, укриттям (далі — кращий ранг), лишивши AP
// на дозор; далі — дозор на місці.
function waitStep(state: GameState, u: Unit, enemies: Unit[], zone: (p: Vec2) => boolean): boolean {
  if (!movedThisTurn(state, u)) {
    const here = coverRank(state, u, u.pos, enemies);
    let best: Reach | null = null;
    let bestKey: number[] = [];
    for (const r of reachable(state, u.pos, u.ap - OVERWATCH_AP_COST, zone)) {
      const rank = coverRank(state, u, r.pos, enemies);
      if (rank <= here) continue;
      const k = [-r.path.length, rank];
      if (best === null || better(k, bestKey)) {
        best = r;
        bestKey = k;
      }
    }
    if (best !== null) {
      moveUnit(state, u.id, best.path);
      return true;
    }
  }
  return watchStep(state, u);
}

// Підхід до цілі в обхід зони дозору: мета — клітинка поза зоною (досяжна в обхід неї), з якої
// можна вистрілити в ціль, далі — ближча до цілі, далі — коротший шлях; лише ближча до цілі, ніж
// клітинка юніта. Шлях до мети, обрізаний до budget, — жадібний шлях `coverStep` з тією ж зоною.
// keep — умова типу (око — не ближче за EYE_KEEP_DISTANCE). Підходу немає — null.
function safeApproach(
  state: GameState,
  u: Unit,
  target: Unit,
  enemies: Unit[],
  zone: (p: Vec2) => boolean,
  budget: number,
  keep?: (p: Vec2) => boolean
): Vec2[] | null {
  if (budget <= 0) return null;
  const here = distance(u.pos, target.pos);
  let best: Reach | null = null;
  let bestKey: number[] = [];
  for (const r of reachable(state, u.pos, state.map.width * state.map.height, zone)) {
    const d = distance(r.pos, target.pos);
    if (d >= here || (keep && !keep(r.pos))) continue;
    const fire = d <= u.weapon.range && hasLineOfSight(state, r.pos, target.pos, u.side, u.pos) ? 1 : 0;
    const k = [fire, -d, -r.path.length];
    if (best === null || better(k, bestKey)) {
      best = r;
      bestKey = k;
    }
  }
  if (best === null) return null;
  return coverStep(state, u, target, enemies, best.path.slice(0, budget), budget, keep, zone);
}

// Фланг (ADR-0213 п. 10): досяжна з запасом AP на найдешевший постріл клітинка (в обхід зони дозору),
// з якої ціль у дальності, на лінії вогню і без укриття; найкраща — з кращим власним укриттям, далі —
// коротший шлях. Лише раз за півхід; ціль і так без укриття від клітинки юніта — null. п26.6 (ADR-0218):
// з `state.flankCover` («легкий» і «норма») клітинка без власного укриття від видимих бійців — не фланг.
function flankStep(
  state: GameState,
  u: Unit,
  target: Unit,
  enemies: Unit[],
  zone: ((p: Vec2) => boolean) | null,
  keep?: (p: Vec2) => boolean
): Vec2[] | null {
  if (!state.cover || movedThisTurn(state, u)) return null;
  const exposed = (p: Vec2): boolean =>
    distance(p, target.pos) <= u.weapon.range &&
    hasLineOfSight(state, p, target.pos, u.side, u.pos) &&
    coverOf(state.map, target.pos, p) === 'none';
  if (exposed(u.pos)) return null;
  let best: Reach | null = null;
  let bestKey: number[] = [];
  for (const r of reachable(state, u.pos, u.ap - cheapestShotAp(u.weapon), zone ?? undefined)) {
    if ((keep && !keep(r.pos)) || !exposed(r.pos)) continue;
    const k = [coverRank(state, u, r.pos, enemies), -r.path.length];
    if (state.flankCover && k[0] === COVER_SCORE.none) continue; // п26.6 (ADR-0218): лише з власного укриття
    if (best === null || better(k, bestKey)) {
      best = r;
      bestKey = k;
    }
  }
  return best === null ? null : best.path;
}

// Відступ пораненим (ADR-0213 п. 11): ворог, крім чемпіона й якоря, з HP ≤ RETREAT_HP·maxHp і без
// своїх ближче за RETREAT_ALLY_RANGE — постріл, що може вбити видиму ціль, якщо є; інакше відхід на
// досяжну клітинку поза оглядом видимих бійців (в обхід зони дозору; ключ — ранг укриття від видимих
// бійців, далі — найдальша від найближчого бійця, далі — коротший шлях). Сховався — чекає (дозор, гончак —
// стоїть) не довше AI_WAIT_LIMIT своїх ходів поспіль (хід відступу не рахується). Відступ — раз за бій
// (рішення власника «Один відступ»): свій поруч, ліміт очікування, ворога знову видно бійцям у наступний
// хід чи немає куди відійти — відступ закінчено. null — діє за правилами типу.
function retreatStep(state: GameState, u: Unit, enemies: Unit[]): boolean | null {
  if (!state.cover || u.champion || isBoss(u) || u.retreat === 'done') return null; // п29.5: боси не відступають
  const end = (): null => {
    if (u.retreat === 'on') u.retreat = 'done';
    return null;
  };
  const allyNear = state.units.some(
    (a) => a !== u && a.alive && a.side === u.side && !a.anchor && distance(a.pos, u.pos) <= RETREAT_ALLY_RANGE
  );
  if (allyNear) return end();
  if (u.retreat !== 'on' && (enemies.length === 0 || u.hp > u.maxHp * RETREAT_HP)) return null;
  for (const t of enemies) {
    const mode = bestShootMode(state, u, t);
    if (mode && t.hp <= u.weapon.damage[1] + (u.dmgBonus ?? 0) - (t.armor ?? 0)) {
      resolveAttack(state, u.id, t.id, mode);
      return true;
    }
  }
  // п26.4: огляд мапи; п29.4 (аудит PR #613): генератор не спостерігач
  const seen = (p: Vec2): boolean =>
    enemies.some((e) => !e.objective && inView(state, e, p) && hasLineOfSight(state, e.pos, p, e.side, u.pos));
  const hide = (): boolean => (u.kind === 'hound' ? false : watchStep(state, u));
  if (u.retreat === 'on') {
    if (movedThisTurn(state, u)) return hide(); // хід відступу в ліміт очікування не рахується
    if (seen(u.pos)) return end(); // знайшли — друга схованка за бій не йде, б'ється, як звичайно
    return mayWait(state, u) ? hide() : end();
  }
  if (movedThisTurn(state, u)) return null;
  const zone = overwatchZone(state, u, enemies);
  let best: Reach | null = null;
  let bestKey: number[] = [];
  for (const r of reachable(state, u.pos, u.ap, zone ?? undefined)) {
    if (seen(r.pos)) continue;
    const k = [coverRank(state, u, r.pos, enemies), minDistance(r.pos, enemies), -r.path.length];
    if (best === null || better(k, bestKey)) {
      best = r;
      bestKey = k;
    }
  }
  if (best === null) return end();
  moveUnit(state, u.id, best.path);
  u.retreat = 'on';
  return true;
}

// Демон (і юніт без `kind`) — чинна поведінка 3.5 / 5.1.5; п26.2 — відступ, фланг, обхід дозору.
function demonStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  const back = retreatStep(state, u, enemies);
  if (back !== null) return back;
  if (enemies.length === 0) return patrolStep(state, u, patrol, true);

  // Найближчий видимий ворог (Чебишев).
  const target = nearestEnemy(u, enemies);
  const zone = avoidZone(state, u, enemies);

  // 1) п26.2 — фланг: досяжна клітинка, з якої ціль без укриття (і перед пострілом, і замість руху).
  const fl = flankStep(state, u, target, enemies, zone);
  if (fl) {
    moveUnit(state, u.id, fl);
    return true; // наступний aiStep стріляє з флангу
  }

  // 2) постріл, якщо можливо.
  const mode = bestShootMode(state, u, target);
  if (mode) {
    resolveAttack(state, u.id, target.id, mode);
    return true;
  }

  // 3) рух у бік цілі; п20.3 — з укриттям (coverStep; без `cover` — жадібний шлях);
  // п26.2 — з дозорцями в обхід зони, немає — очікування (не довше AI_WAIT_LIMIT ходів).
  if (zone && !movedThisTurn(state, u)) {
    const safe = safeApproach(state, u, target, enemies, zone, u.ap);
    if (safe) {
      moveUnit(state, u.id, safe);
      return true;
    }
    if (mayWait(state, u)) return waitStep(state, u, enemies, zone);
  }
  const step = coverStep(state, u, target, enemies, pathToward(state, u, target), u.ap);
  if (step) {
    moveUnit(state, u.id, step);
    return true; // наступний aiStep спробує вистрілити з нової позиції
  }

  // 4) ні руху, ні пострілу — дозор як останній варіант.
  return watchStep(state, u);
}

// Гончак (ADR-0149 п. 13): ціль — найменше HP серед видимих, рівність — найближчий
// (далі — порядок юнітів); удар, якщо впритул; інакше рух до клітинки впритул
// (8 сусідів — Чебишев 1) на всі AP; дійшов і лишилось ≥ 3 AP — наступний крок б'є.
// Недосяжна ціль — наступна за тим самим порядком. Дозору не тримає.
// п26.2: з дозорцями — до цілі в обхід зони дозору, під дозор — лише до цілі з HP ≤ HOUND_DIVE_HP·maxHp;
// жодної такої цілі — стоїть (не довше AI_WAIT_LIMIT своїх ходів поспіль), далі — як до п26.2.
function houndStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  const back = retreatStep(state, u, enemies);
  if (back !== null) return back;
  if (enemies.length === 0) return patrolStep(state, u, patrol, false);
  const order = [...enemies].sort((a, b) => a.hp - b.hp || distance(u.pos, a.pos) - distance(u.pos, b.pos));
  const zone = avoidZone(state, u, enemies);
  if (zone) {
    for (const t of order) {
      const mode = bestShootMode(state, u, t);
      if (mode) {
        resolveAttack(state, u.id, t.id, mode);
        return true;
      }
      if (distance(u.pos, t.pos) <= 1) return false;
      const path = t.hp <= t.maxHp * HOUND_DIVE_HP ? pathAdjacent(state, u.pos, t.pos) : pathAvoiding(state, u, neighbors8(t.pos), zone);
      if (path === null || path.length === 0) continue;
      moveUnit(state, u.id, path.slice(0, u.ap));
      return true;
    }
    if (!movedThisTurn(state, u) && mayWait(state, u)) return false;
  }
  for (const t of order) {
    const mode = bestShootMode(state, u, t);
    if (mode) {
      resolveAttack(state, u.id, t.id, mode);
      return true;
    }
    if (distance(u.pos, t.pos) <= 1) return false; // уже впритул до своєї цілі, AP на удар немає — чекає
    const path = pathAdjacent(state, u.pos, t.pos);
    if (path === null) continue;
    moveUnit(state, u.id, path.slice(0, u.ap)); // аудит PR #508: окремого резерву немає — шлях до цілі коротший за AP
    return true;
  }
  return false;
}

// п63.2 (ADR-0323 п. 2, 9–10, 19): стрибок Мерехтуна — раз на свій хід, за BLINK_AP, лише коли видно бійця (туман
// чесний), Мерехтун не поранений (поранений — відступ демона) і лишається AP на найдешевший постріл. Ціль — найближчий
// видимий боєць; стрибок — лише якщо з клітинки юніта ціль ще не відкрита (у дальності, на лінії вогню й без укриття).
// Клітинка — у межах BLINK_RANGE (Чебишев) крізь стіни й юнітів: у межах мапи, прохідна, вільна, з неї ціль відкрита
// (з `state.flankCover` — лише з власним укриттям від видимих бійців, як фланг ADR-0218); найкраща — краще власне
// укриття, далі — ближча до Мерехтуна, далі — порядок рядків. Перенесення — не рух: дозор не стріляє (ADR-0323 п. 9),
// подія `blink` (звідки й куди) — для туману й анімації. RNG не викликається.
function blinkedThisTurn(state: GameState, u: Unit): boolean {
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i];
    if (e.type === 'turn') return false;
    if (e.type === 'blink' && e.unitId === u.id) return true;
  }
  return false;
}

function blinkStep(state: GameState, u: Unit, enemies: Unit[]): boolean {
  if (enemies.length === 0 || u.retreat === 'on' || u.hp <= u.maxHp * RETREAT_HP) return false;
  if (u.ap < BLINK_AP + cheapestShotAp(u.weapon) || blinkedThisTurn(state, u)) return false;
  const target = nearestEnemy(u, enemies);
  const exposed = (p: Vec2): boolean =>
    distance(p, target.pos) <= u.weapon.range &&
    hasLineOfSight(state, p, target.pos, u.side, u.pos) &&
    coverOf(state.map, target.pos, p) === 'none';
  if (exposed(u.pos)) return false;
  let best: Vec2 | null = null;
  let bestKey: number[] = [];
  // ADR-0320: межа — квадрат (2·BLINK_RANGE + 1)² клітинок
  for (let dy = -BLINK_RANGE; dy <= BLINK_RANGE; dy++)
    for (let dx = -BLINK_RANGE; dx <= BLINK_RANGE; dx++) {
      const c = { x: u.pos.x + dx, y: u.pos.y + dy };
      if ((dx === 0 && dy === 0) || !isInside(state.map, c) || isImpassable(state.map, c) || unitAt(state, c)) continue;
      if (!exposed(c)) continue;
      const k = [coverRank(state, u, c, enemies), -distance(u.pos, c)];
      if (state.flankCover && k[0] === COVER_SCORE.none) continue;
      if (best === null || better(k, bestKey)) {
        best = c;
        bestKey = k;
      }
    }
  if (best === null) return false;
  const from = { ...u.pos };
  u.pos = best;
  u.ap -= BLINK_AP;
  u.overwatch = false;
  state.log.push({ type: 'blink', unitId: u.id, from, to: { ...best } });
  springTrap(state, u); // ADR-0368 п. 20
  return true;
}

// п70.2 (ADR-0333 п. 9): тенета Ткача — коли попередніх його тенет немає; центр у WEB_RANGE з лінією вогню, що накриває
// найбільше видимих бійців (не цивільних і не генератора); рівність — порядок рядків. Нікого не накрити — без кидка. Без RNG.
function webStep(state: GameState, u: Unit, enemies: Unit[]): boolean {
  if (u.ap < WEB_CAST_AP || (state.webs ?? []).some((w) => w.by === u.id)) return false;
  const targets = enemies.filter((e) => !e.civilian && !e.objective);
  if (targets.length === 0) return false;
  let best: Vec2 | null = null;
  let most = 0;
  // ADR-0320: межа — квадрат (2·WEB_RANGE + 1)² клітинок
  for (let y = u.pos.y - WEB_RANGE; y <= u.pos.y + WEB_RANGE; y++)
    for (let x = u.pos.x - WEB_RANGE; x <= u.pos.x + WEB_RANGE; x++) {
      const c = { x, y };
      const near = targets.filter((e) => distance(e.pos, c) <= 1);
      if (near.length <= most || !canWeb(state, u, c)) continue;
      const cells = webCells(state.map, c);
      const n = near.filter((e) => cells.some((w) => w.x === e.pos.x && w.y === e.pos.y)).length;
      if (n <= most) continue;
      best = c;
      most = n;
    }
  if (best === null) return false;
  castWeb(state, u.id, best);
  return true;
}

// п51.2 (ADR-0291): кур'єр «Кур'єра Розриву» — не атакує, не стає в дозор, не відступає; щохід ворогів іде на всі AP
// найкоротшим шляхом до найближчої вільної клітинки розлому (рівність — порядок клітинок зони). Уже в зоні чи шляху
// немає (усі клітинки зайняті чи відрізані) — стоїть. Шлях знає всі юніти (як шлях гончака до цілі).
function courierStep(state: GameState, u: Unit): boolean {
  const zone = objectiveOf(state, 'courier')?.zone ?? [];
  if (zone.some((c) => c.x === u.pos.x && c.y === u.pos.y)) return false;
  let best: Vec2[] | null = null;
  for (const c of zone) {
    const p = findPath(state, u.pos, c);
    if (p !== null && p.length > 0 && (best === null || p.length < best.length)) best = p;
  }
  if (best === null) return false;
  moveUnit(state, u.id, best.slice(0, Math.floor(u.ap / MOVE_AP_PER_CELL)));
  return true;
}

// --- п29.2 (ADR-0236 п. 2–3): рій і підривник ---

// Трутень стоїть за SWARM_RING клітинок від цілі у своєму секторі: напрям від цілі до першого трутня зграї,
// повернутий на SWARM_SECTORS[k] восьмих кола (k — порядок трутня серед живих трутнів; далі — k · 3).
export const SWARM_RING = 3;
export const SWARM_SECTORS: readonly number[] = [0, 3, 5];
const DIRS8: readonly Vec2[] = [
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
];

// Клітинка сектора трутня k навколо цілі (може бути поза мапою чи в стіні — це орієнтир, а не ціль шляху).
export function swarmSpot(target: Vec2, lead: Vec2, k: number): Vec2 {
  const dx = Math.sign(lead.x - target.x);
  const dy = Math.sign(lead.y - target.y);
  const base = Math.max(
    0,
    DIRS8.findIndex((d) => d.x === dx && d.y === dy)
  );
  const d = DIRS8[(base + (k < SWARM_SECTORS.length ? SWARM_SECTORS[k] : k * 3)) % DIRS8.length];
  return { x: target.x + d.x * SWARM_RING, y: target.y + d.y * SWARM_RING };
}

// Трутень (EARS 2): нікого не видно — патруль і дозор, як демон. Інакше: ціль зграї; ще не ходив — досяжна за AP
// без пострілу клітинка, з якої ціль у дальності й на лінії вогню, найближча до свого сектора (рівність — коротший
// шлях, далі порядок обходу), якщо вона ближча до сектора, ніж поточна (або з поточної не вистрілити); такої
// немає — рух до цілі. Далі — один постріл за хід: по цілі, інакше по найближчому видимому, кого дістає; ні — дозор.
function swarmStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  if (enemies.length === 0) return patrolStep(state, u, patrol, true);
  if (firedThisTurn(state, u)) return false;
  const pack = state.units.filter((a) => a.alive && a.side === u.side && a.kind === 'swarm');
  const target = nearestEnemy(pack[0], enemies);
  const shotAp = u.weapon.modes.snap.apCost;
  if (!movedThisTurn(state, u) && u.ap > shotAp) {
    const spot = swarmSpot(target.pos, pack[0].pos, pack.indexOf(u));
    const canShoot = (p: Vec2): boolean => distance(p, target.pos) <= u.weapon.range && hasLineOfSight(state, p, target.pos, u.side);
    let best: { path: Vec2[]; d: number } | null = canShoot(u.pos) ? { path: [], d: distance(u.pos, spot) } : null;
    for (const r of reachable(state, u.pos, u.ap - shotAp)) {
      if (!canShoot(r.pos)) continue;
      const d = distance(r.pos, spot);
      if (best === null || d < best.d || (d === best.d && r.path.length < best.path.length)) best = { path: r.path, d };
    }
    const step = best !== null ? best.path : bestPathToNeighbors(state, u, [target.pos], u.ap - shotAp);
    if (step !== null && step.length > 0) {
      moveUnit(state, u.id, step);
      return true;
    }
  }
  for (const t of [target, ...enemies.filter((e) => e !== target).sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos))]) {
    const mode = bestShootMode(state, u, t);
    if (mode) {
      resolveAttack(state, u.id, t.id, mode);
      return true;
    }
  }
  return watchStep(state, u);
}

// Підривник (EARS 3): нікого не видно — патруль без дозору. Поруч по стороні клітинки видимий юніт загону і є
// BOMB_AP_COST — вибух. Інакше — до найближчого видимого (рівність — порядок юнітів), на клітинку поруч по стороні
// (найкоротший шлях, `bestPathToNeighbors`), лишаючи BOMB_AP_COST на вибух; недосяжний — наступний.
function bomberStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  if (enemies.length === 0) return patrolStep(state, u, patrol, false);
  const side1 = (p: Vec2): boolean => Math.abs(p.x - u.pos.x) + Math.abs(p.y - u.pos.y) === 1;
  if (u.ap >= BOMB_AP_COST && enemies.some((e) => side1(e.pos))) {
    detonate(state, u.id);
    return true;
  }
  const order = [...enemies].sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos));
  for (const t of order) {
    const path = bestPathToNeighbors(state, u, [t.pos], u.ap - BOMB_AP_COST);
    if (path === null) continue;
    moveUnit(state, u.id, path);
    return true;
  }
  return false;
}

// --- п29.3 (ADR-0237 п. 7; ADR-0235 п. 13, EARS 5): заклинач (привид ходить, як демон — `demonStep`) ---

// Заклинач не стріляє. Свої — живі юніти його сторони, крім нього і якоря. Порядок дій за хід:
// 1) лікування (раз на хід) свого в CAST_RANGE з найбільшою нестачею HP (рівність — порядок юнітів);
// 2) бійців видно і «Оберіг» не стоїть — «Оберіг» свому в CAST_RANGE без «Оберегу», найближчому до бійців;
// 3) один рух за хід (`casterSpot`): позаду своїх, у межах чар від «переднього» свого, поза оглядом бійців.
// Своїх немає — `casterAlone`. Свої є, а бійців не видно — стоїть.
function casterStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  const allies = state.units.filter((a) => a !== u && a.alive && a.side === u.side && !a.anchor);
  if (allies.length === 0) return casterAlone(state, u, enemies, patrol);
  const inRange = allies.filter((a) => distance(a.pos, u.pos) <= CAST_RANGE);
  if (u.ap >= CAST_AP_COST && !mendedThisTurn(state, u.id)) {
    let best: Unit | null = null;
    for (const a of inRange) if (a.hp < a.maxHp && (best === null || a.maxHp - a.hp > best.maxHp - best.hp)) best = a;
    if (best !== null) {
      castMend(state, u.id, best.id);
      return true;
    }
  }
  if (u.ap >= CAST_AP_COST && enemies.length > 0 && !wardActive(state, u.id)) {
    let best: Unit | null = null;
    for (const a of inRange)
      if ((a.ward ?? 0) === 0 && (best === null || minDistance(a.pos, enemies) < minDistance(best.pos, enemies))) best = a;
    if (best !== null) {
      castWard(state, u.id, best.id);
      return true;
    }
  }
  if (movedThisTurn(state, u) || enemies.length === 0) return false;
  const path = casterSpot(state, u, allies, enemies);
  if (path === null || path.length === 0) return false;
  moveUnit(state, u.id, path);
  return true;
}

// Заклинач лишився сам (рішення власника: відступає, правило ADR-0214): бійців видно — раз за бій відхід поза їхній
// огляд (`casterSpot`), там чекає не довше AI_WAIT_LIMIT своїх ходів; далі (і коли відходити не було від кого) — іде
// до видимих бійців чи до зони висадки (patrol) без дозору, щоб бій не стояв без кінця.
function casterAlone(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  if (movedThisTurn(state, u)) return false;
  if (u.retreat === undefined && enemies.length > 0) {
    const path = casterSpot(state, u, [], enemies);
    u.retreat = 'on';
    if (path !== null && path.length > 0) {
      moveUnit(state, u.id, path);
      return true;
    }
  }
  if (u.retreat === 'on' && mayWait(state, u)) return false;
  u.retreat = 'done';
  const goal = enemies.length > 0 ? enemies.map((e) => e.pos) : patrol;
  const step = goal === undefined ? null : bestPathToNeighbors(state, u, goal, u.ap);
  if (step === null || step.length === 0) return false;
  moveUnit(state, u.id, step);
  return true;
}

// Шлях на клітинку заклинача. Ключ вибору (лексикографічно): у межах CAST_RANGE − 1 від «переднього» свого
// (найближчого до бійців; своїх немає — не враховується), поза оглядом видимих бійців, ранг укриття, далі від
// бійців, коротший шлях. Резерв AP — на одну дію чар; зона дозору бійців — в обхід (як відступ).
function casterSpot(state: GameState, u: Unit, allies: Unit[], enemies: Unit[]): Vec2[] | null {
  const front = allies.length === 0 ? null : allies.reduce((b, a) => (minDistance(a.pos, enemies) < minDistance(b.pos, enemies) ? a : b));
  const seen = (p: Vec2): boolean =>
    enemies.some((e) => !e.objective && inView(state, e, p) && hasLineOfSight(state, e.pos, p, e.side, u.pos)); // п29.4: не генератор
  const key = (p: Vec2, len: number): number[] => [
    front === null || distance(p, front.pos) <= CAST_RANGE - 1 ? 1 : 0,
    seen(p) ? 0 : 1,
    coverRank(state, u, p, enemies),
    minDistance(p, enemies),
    -len,
  ];
  let best: Reach | null = null;
  let bestKey = key(u.pos, 0);
  for (const r of reachable(state, u.pos, Math.max(0, u.ap - CAST_AP_COST), overwatchZone(state, u, enemies) ?? undefined)) {
    const k = key(r.pos, r.path.length);
    if (better(k, bestKey)) {
      best = r;
      bestKey = k;
    }
  }
  return best === null ? null : best.path;
}

// Вісім сусідніх клітинок (Чебишев 1) у порядку pathAdjacent.
function neighbors8(pos: Vec2): Vec2[] {
  const out: Vec2[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx !== 0 || dy !== 0) out.push({ x: pos.x + dx, y: pos.y + dy });
  return out;
}

// Найкоротший шлях до клітинки впритул (Чебишев 1) до pos; порядок сусідів фіксований.
function pathAdjacent(state: GameState, from: Vec2, pos: Vec2): Vec2[] | null {
  let best: Vec2[] | null = null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const p = findPath(state, from, { x: pos.x + dx, y: pos.y + dy });
      if (p && p.length > 0 && (best === null || p.length < best.length)) best = p;
    }
  }
  return best;
}

// Голем (ADR-0149 п. 13): як демон, але рух лишає AP на найдешевший постріл; п26.2 — відступ і обхід
// дозору (флангу голем не шукає — рішення власника ADR-0213 п. 1).
function golemStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  const back = retreatStep(state, u, enemies);
  if (back !== null) return back;
  if (enemies.length === 0) return patrolStep(state, u, patrol, true);
  const target = nearestEnemy(u, enemies);
  const mode = bestShootMode(state, u, target);
  if (mode) {
    resolveAttack(state, u.id, target.id, mode);
    return true;
  }
  const budget = u.ap - cheapestShotAp(u.weapon);
  const zone = avoidZone(state, u, enemies);
  if (zone && !movedThisTurn(state, u)) {
    const safe = safeApproach(state, u, target, enemies, zone, budget);
    if (safe) {
      moveUnit(state, u.id, safe);
      return true;
    }
    if (mayWait(state, u)) return waitStep(state, u, enemies, zone);
  }
  const step = coverStep(state, u, target, enemies, bestPathToNeighbors(state, u, [target.pos], budget), budget);
  if (step) {
    moveUnit(state, u.id, step);
    return true;
  }
  return watchStep(state, u);
}

// п29.5 (ADR-0239; рішення власника «Матка в лігві»): матка нерухома — стріляє в найближчого, кого може вразити
// звідси; нікого — дозор. Зграю кличе правило бою (`NestRule`, кінець ходу ворогів), а не крок ШІ.
function queenStep(state: GameState, u: Unit, enemies: Unit[]): boolean {
  const byDist = [...enemies].sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos));
  for (const t of byDist) {
    const mode = bestShootMode(state, u, t);
    if (mode) {
      resolveAttack(state, u.id, t.id, mode);
      return true;
    }
  }
  return watchStep(state, u);
}

// Відстань від pos до найближчого з видимих ворогів (Чебишев).
function minDistance(pos: Vec2, enemies: Unit[]): number {
  return Math.min(...enemies.map((e) => distance(pos, e.pos)));
}

// Чи може юніт з клітинки pos вистрілити хоч в одного видимого ворога (дальність і лінія).
// п17.4: лінія — із закривачами сторони, без власної клітинки юніта (він піде з неї).
function canShootFrom(state: GameState, u: Unit, pos: Vec2, enemies: Unit[]): boolean {
  return enemies.some((e) => distance(pos, e.pos) <= u.weapon.range && hasLineOfSight(state, pos, e.pos, u.side, u.pos));
}

// Око (ADR-0149 п. 13): найближчий видимий ближче за EYE_KEEP_DISTANCE і є відхід
// із запасом AP на прицільний постріл — відхід; інакше прицільний постріл (найближча
// ціль, яку можна вразити); інакше рух на позицію пострілу (не ближче за EYE_KEEP_DISTANCE),
// а якщо такої цього ходу немає — до цілі, зупиняючись перед EYE_KEEP_DISTANCE.
// п26.2: відступ пораненим — перед відходом; з дозорцями — відхід, позиція пострілу й підхід в обхід
// зони дозору, немає — очікування (`waitStep`), після ліміту — як до п26.2; фланг — перед пострілом.
function eyeStep(state: GameState, u: Unit, enemies: Unit[], patrol?: Vec2[]): boolean {
  const back = retreatStep(state, u, enemies);
  if (back !== null) return back;
  if (enemies.length === 0) return patrolStep(state, u, patrol, true);
  const zone = avoidZone(state, u, enemies);
  if (zone) {
    const r = eyeMoves(state, u, enemies, zone);
    if (r !== null) return r;
    if (movedThisTurn(state, u)) return watchStep(state, u);
    if (mayWait(state, u)) return waitStep(state, u, enemies, zone);
  }
  return eyeMoves(state, u, enemies, null) ?? watchStep(state, u);
}

// Дії ока; zone — клітинки, через які око не йде. null — ні пострілу, ні руху (викликач — дозор чи очікування).
function eyeMoves(state: GameState, u: Unit, enemies: Unit[], zone: ((p: Vec2) => boolean) | null): boolean | null {
  const avoid = zone ?? undefined;
  const shot = cheapestShotAp(u.weapon);
  const here = minDistance(u.pos, enemies);
  const keep = (d: number): number => Math.min(d, EYE_KEEP_DISTANCE);
  const cov = (p: Vec2): number[] => (state.cover ? [coverRank(state, u, p, enemies)] : []);
  const far = (p: Vec2): boolean => minDistance(p, enemies) >= EYE_KEEP_DISTANCE;

  // 1) відхід: більша відстань до найближчого (до EYE_KEEP_DISTANCE), далі — позиція
  // з пострілом, далі — ще більша відстань, далі — коротший шлях.
  if (here < EYE_KEEP_DISTANCE && u.ap - shot > 0) {
    let best: Reach | null = null;
    let bestKey: number[] = [];
    for (const r of reachable(state, u.pos, u.ap - shot, avoid)) {
      const d = minDistance(r.pos, enemies);
      if (d <= here) continue;
      // п20.3 (ADR-0167 п. 4): з укриттям — ранг укриття першим ключем.
      const k = [...cov(r.pos), keep(d), canShootFrom(state, u, r.pos, enemies) ? 1 : 0, d, -r.path.length];
      if (best === null || better(k, bestKey)) {
        best = r;
        bestKey = k;
      }
    }
    if (best !== null) {
      moveUnit(state, u.id, best.path);
      return true;
    }
  }

  // 2) прицільний постріл — найближча ціль, яку можна вразити; п26.2 — спершу фланг до неї.
  const byDistance = [...enemies].sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos));
  for (const t of byDistance) {
    const mode = bestShootMode(state, u, t);
    if (mode) {
      const fl = flankStep(state, u, t, enemies, zone, far);
      if (fl) {
        moveUnit(state, u.id, fl);
        return true;
      }
      resolveAttack(state, u.id, t.id, mode);
      return true;
    }
  }

  // 3) позиція пострілу цього ходу: п26.2 — спершу фланг до найближчої цілі; (п20.3 — краще укриття,)
  // найкоротший шлях, далі — більша відстань.
  const nearest = nearestEnemy(u, enemies);
  const fl = flankStep(state, u, nearest, enemies, zone, far);
  if (fl) {
    moveUnit(state, u.id, fl);
    return true;
  }
  let pos: Reach | null = null;
  let posKey: number[] = [];
  for (const r of reachable(state, u.pos, u.ap - shot, avoid)) {
    const d = minDistance(r.pos, enemies);
    if (d < EYE_KEEP_DISTANCE || !canShootFrom(state, u, r.pos, enemies)) continue;
    const k = [...cov(r.pos), -r.path.length, d];
    if (pos === null || better(k, posKey)) {
      pos = r;
      posKey = k;
    }
  }
  if (pos !== null) {
    moveUnit(state, u.id, pos.path);
    return true;
  }

  // Уже на позиції пострілу, але AP на постріл немає, — не підходить, а дозор.
  if (here >= EYE_KEEP_DISTANCE && canShootFrom(state, u, u.pos, enemies)) return watchStep(state, u);

  // 4) рух до найближчої цілі на всі AP, але не ближче за EYE_KEEP_DISTANCE.
  if (zone) {
    const safe = safeApproach(state, u, nearest, enemies, zone, u.ap, far);
    if (!safe || safe.length === 0) return null;
    moveUnit(state, u.id, safe);
    return true;
  }
  const toward = pathToward(state, u, nearest) ?? [];
  const cut = toward.findIndex((p) => minDistance(p, enemies) < EYE_KEEP_DISTANCE);
  const greedy = cut < 0 ? toward : toward.slice(0, cut);
  // п20.3: з укриттям — та сама межа EYE_KEEP_DISTANCE як умова типу.
  const step = coverStep(state, u, nearest, enemies, greedy, u.ap, far) ?? [];
  if (step.length > 0) {
    moveUnit(state, u.id, step);
    return true;
  }
  return null;
}
