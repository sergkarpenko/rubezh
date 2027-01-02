// src/core/ai-bot.ts — демо-бот гравця для бою (пR.3, ADR-0038; П6.16).
// Чиста логіка рішень і покроковий драйвер демо-бою: жодного DOM/Canvas
// (ADR-0002) — паузи і анімації між діями вставляє шар відображення
// (src/ui/demo.ts). UI-інтеграція бота — не тут: модуль лише виконує дії ядра.
// П11.4 (ADR-0058): бот синхронізований з витратниками — лікування при
// пораненні (гель), граната при скупченні ворогів (grenadeTarget);
// без предметів логіка байт-у-байт незмінна (критерій 1 П11.4).
// п16.3 (ADR-0147 п. 12): дії ролей — допомога медика першою, точний постріл
// снайпера замість звичайного, ривок штурмовика, коли AP не вистачає на чергу;
// без ролей (state.roles немає) логіка байт-у-байт незмінна.
// п20.3 (ADR-0167): у бою з `state.cover` рух солдата до видимої цілі — з укриттям (`coverStep`,
// як у ШІ ворогів); ривок — за найкращим режимом самої зброї (`bestModeAp`); без `cover` — байт-у-байт.
//
// Дзеркало ШІ прибульців 3.5 (src/core/ai.ts): найближча видима ціль → постріл
// (auto > aimed > snap за очікуваним пошкодженням); не можна — рух у бік цілі;
// цілей не видно — рух до зони НЛО (без резерву на дозор: демо має досягти
// швидкого контакту). Спільні примітиви — у src/core/ai-utils.ts (Фаза 2, П6),
// дублювання з ai.ts усунуто. Використовує лише публічне API ядра; туман
// війни чесний (visibleEnemies). Логіка перевірена в пісочниці: 12/12 боїв
// завершуються, детерміновано.

import {
  endTurn,
  hiddenFrom,
  moveUnit,
  resolveAttack,
  throwGrenade,
  useMedkit,
  evacuate,
  plantBlock,
  plantCharge,
  pickShard,
  shardBlock,
  shardCell,
  castRoleWard,
  fieldAid,
  preciseShot,
  roleActionBlock,
  setOverwatch,
  useDash,
  useStim,
  stimBlock,
  launchShell,
  steamJet,
  jetCells,
  shellsLeft,
  throwSmoke,
  useJammer,
  launchSkylark,
  launchMole,
  shootTrap,
  knownTrapAt,
  riftSightAt,
  shootRiftSight,
  doubtfulRifts,
  pendingRiftSpots,
  webHolds,
  sideSees,
  JAM_AP_COST,
  JAM_KINDS,
  JAM_RADIUS,
  MOLE_AP,
  MOLE_RANGE,
  SKYLARK_AP,
  SKYLARK_RANGE,
  SKYLARK_VISION,
  SMOKE_AP_COST,
  SMOKE_RANGE,
  grenadeZone,
  isBlocked,
  isImpassable,
  isInside,
  wardenShielded,
  beamCells,
  OVERWATCH_AP_COST,
  MOVE_AP_PER_CELL,
  EVAC_AP_COST,
  CAST_RANGE,
  GRENADE_RANGE,
  HEAL_AP_COST,
  GRENADE_AP_COST,
  distance,
  blastChainZone,
  hasLineOfSight,
  hasTerrainLine,
  inViewRange,
  isFighter,
  weaponHasMode,
  type GameState,
  type Unit,
  type Vec2,
  type Weapon,
} from './combat';
import { addVisibleCells, findPath, knownUnitAt, openCells, sideVisibleCells, visibleEnemies, type SeenCells } from './map';
import {
  MODE_PRIORITY,
  better,
  bestPathToNeighbors,
  bestShootMode,
  cheapestShotAp,
  coverRank,
  coverStep,
  movedThisTurn,
  nearestEnemy,
  reachable,
} from './ai-utils';
import { aiStep } from './ai';
import { throwWeb } from './loot';
import { objectiveOf, objectiveWaves, type ObjectiveKind } from './objective';
import { ALIEN_SPAWN, RIFT_TRAP_KINDS, RIFT_TRAP_SQUAD_GAP, SQUAD_SPAWN, missionOutcome } from './mission';

// п53.10 (Т.512; звіт архітектури 14.12, п. 5): боєць бота без видимого ворога — за метою бою, таблицею замість
// розкиданих порівнянь `kind`: 'guard' — дозор на місці і без «Позиції», без патруля («Оборона», п29.4); 'convoy' —
// супровід цивільних: без маршруту розвідки й дозору «Позиції» в місії («Порятунок», «Ескорт», п26.3, п29.4);
// 'seek' — як у зачистці. Новий режим без рядка таблиці не компілюється.
type QuietRole = 'guard' | 'convoy' | 'seek';
const QUIET_ROLE: Record<ObjectiveKind, QuietRole> = {
  rescue: 'convoy',
  escort: 'convoy',
  defense: 'guard',
  anchor: 'seek',
  hold: 'seek',
  nest: 'seek',
  sabotage: 'seek',
  courier: 'seek',
  voice: 'seek',
  shard: 'seek', // п63.2 (ADR-0323 п. 20): до уламка (enemyZone), носій — до зони висадки (shardStep)
  relay: 'seek', // п70.2 (ADR-0333 п. 20): до зони, у ній — дозор (relayStep); шляху немає — як у зачистці
};

// п32.4 (ADR-0263, 277 (д)): шлях бота загону — з туманом, як у гравця (ADR-0081): юніт поза видимими клітинками
// загону (і невидимий привид) шляху не закриває, а рух зупиняється перед ним (`moveUnit` зі `stopAtUnit`).
// Лінива перевірка (Т.338, аудит CI PR #684): шлях питає туман лише про клітинки з юнітами, тож замість усіх
// видимих клітинок (`sideVisibleCells`, дорого на кожну дію) — `sideSees` за запитом, з пам'яттю на одну дію;
// правило те саме (combat.ts: `sideSees` — те саме, що `sideVisibleCells`).
function fog(state: GameState): SeenCells {
  const memo = new Map<string, boolean>();
  return {
    has(k: string): boolean {
      let v = memo.get(k);
      if (v === undefined) {
        const [x, y] = k.split(',').map(Number);
        v = sideSees(state, 'player', { x, y });
        memo.set(k, v);
      }
      return v;
    },
  };
}

// Хід бота шляхом з туманом: true — юніт зробив хоч крок; false — перший крок закрив невідомий юніт: ходу немає,
// викликач ставить дозор (holdStep) чи закінчує дії бійця на півхід (привида розкриває сусідство, ADR-0237 п. 4).
function botMove(state: GameState, u: Unit, path: Vec2[]): boolean {
  const ap = u.ap;
  moveUnit(state, u.id, path, true);
  return u.ap !== ap;
}

// Т.76 (П15.5, ADR-0075): політика евакуації бота. Порожня політика
// (жодне поле не задане) і її відсутність — бот не евакуює: бої байт-у-байт
// як до Т.76. Умови читають лише те, що бачить гравець (живі на полі,
// видимі вороги, HP свого солдата) — туман війни чесний (ADR-0006).
export interface EvacPolicy {
  // Солдат із hp ≤ частки maxHp (0 < частка < 1) відступає сам; решта б'ється.
  woundedAtOrBelow?: number;
  // Живих солдатів на полі ≤ N → відступають усі.
  lastStanding?: number;
  // Видимих ворогів більше, ніж живих солдатів на полі → відступають усі.
  outnumbered?: boolean;
}

// ADR-0381 п. 32: «Борсука» бот веде як бійця; решта машин загону (турель поста) стоїть на місці.
const immobile = (u: Unit): boolean => u.turret === true && !u.robot;

// Робот іде до зони висадки й виходить: на полі немає бійців або в «Диверсії» пішов відлік.
function robotLeaves(state: GameState, u: Unit): boolean {
  if (!u.robot) return false;
  return objectiveOf(state, 'sabotage')?.blastTurn !== undefined || !state.units.some((x) => x.alive && isFighter(x));
}

// Чи відступає солдат за політикою (порядок умов фіксований, без RNG).
function retreating(state: GameState, u: Unit, evac: EvacPolicy): boolean {
  const w = evac.woundedAtOrBelow;
  if (w !== undefined && !u.robot && u.hp <= u.maxHp * w) return true; // ADR-0381 п. 32: робот пораненим не відступає
  // п23.8 (ADR-0199; 228 (б)): цивільні «Порятунку» — не бійці, якір — не загроза (не стріляє); робот — теж не боєць
  const alive = state.units.filter((x) => x.side === 'player' && x.alive && !x.civilian && !x.objective && !x.robot).length; // п29.4
  if (evac.lastStanding !== undefined && alive <= evac.lastStanding) return true;
  if (evac.outnumbered && visibleEnemies(state, 'player').filter((e) => !e.anchor).length > alive) return true;
  return false;
}

// Крок відступу: у зоні висадки — евакуація (2 AP); не в зоні — рух до
// найближчої вільної клітинки зони (рівна довжина — перша за порядком зони).
// true — дія виконана; false — у зоні, але AP замало (чекати наступного ходу);
// null — до зони шляху немає (солдат б'ється як звичайно); перекрила помічена пастка — `trapStep`.
function retreatStep(state: GameState, u: Unit): boolean | null {
  const zone = state.evacZone ?? [];
  if (zone.some((c) => c.x === u.pos.x && c.y === u.pos.y)) {
    if (u.ap < EVAC_AP_COST) return false;
    evacuate(state, u.id);
    return true;
  }
  let best: Vec2[] | null = null;
  const seen = fog(state);
  for (const c of zone) {
    const p = findPath(state, u.pos, c, undefined, seen);
    if (p && p.length > 0 && (best === null || p.length < best.length)) best = p;
  }
  if (!best) return trapStep(state, u, zone, seen);
  return botMove(state, u, best.slice(0, u.ap));
}

// Одна жадібна дія солдата: true — дія виконана (виконана дія завжди витрачає AP).
// П11.4 (ADR-0058/0038): синхронізація з витратниками — лікування при пораненні
// (гель, собі), граната при скупченні ворогів (≥2 у зоні вибуху і жодного
// союзника — бот не платить дружнім вогнем). Рішення без RNG, порядок фіксований.
// Т.76: з політикою евакуації — відступ після гелю (лікування першим).
// п18.6 (ADR-0158): тримати позицію в дозорі — ворога не видно або пострілу немає: не йти назустріч,
// а стати в дозор (3 AP); уже в дозорі чи AP замало — кінець дій. Ворог сам іде до зони висадки
// (patrol aiStep), тож бій не стоїть. Без hold — логіка байт-у-байт як до п18.6.
function holdStep(state: GameState, u: Unit): boolean {
  if (u.overwatch || u.ap < OVERWATCH_AP_COST) return false;
  setOverwatch(state, u.id);
  return true;
}

// п20.6 (ADR-0170; ADR-0165 EARS 10): дозор з укриттям — тримати позицію, але спершу перейти в досяжну
// клітинку з кращим рангом укриття від видимих ворогів (coverRank), лишивши AP на дозор; рівний ранг —
// коротший шлях, далі порядок обходу. Лише в бою з `state.cover`, лише раз за півхід (movedThisTurn) і
// лише коли клітинка краща за поточну; інакше — звичайний дозор (holdStep).
// Режим 'cover' — для бота партії; true — дозор з місця, як до п20.6.
export type HoldMode = boolean | 'cover';

function holdCoverStep(state: GameState, u: Unit, enemies: Unit[], tactics: BotTactics = {}): Vec2[] | null {
  if (!state.cover || u.overwatch || movedThisTurn(state, u)) return null;
  const budget = Math.floor((u.ap - OVERWATCH_AP_COST) / MOVE_AP_PER_CELL); // ≤ 0 — reachable порожній
  // п37.4 (`tactics.beamDodge`): спершу клітинка поза спільним променем боса з напарником, далі — укриття
  const safe = beamSafety(state, u, enemies, tactics);
  const lead = (c: Vec2): number[] => (safe ? [safe(c) ? 1 : 0] : []);
  let best: Vec2[] | null = null;
  let bestKey = [...lead(u.pos), coverRank(state, u, u.pos, enemies), 0];
  for (const r of reachable(state, u.pos, budget, undefined, fog(state))) {
    const k = [...lead(r.pos), coverRank(state, u, r.pos, enemies), -r.path.length];
    if (better(k, bestKey)) {
      best = r.path;
      bestKey = k;
    }
  }
  return best;
}

function holdWithCover(state: GameState, u: Unit, enemies: Unit[], hold: HoldMode, tactics: BotTactics = {}): boolean {
  if (hold === 'cover') {
    const path = holdCoverStep(state, u, enemies, tactics);
    if (path && botMove(state, u, path)) return true;
  }
  return holdStep(state, u);
}

// AP найкращого режиму зброї за MODE_PRIORITY серед її режимів (ADR-0165 п. 12).
export function bestModeAp(w: Weapon): number {
  const mode = MODE_PRIORITY.find((m) => weaponHasMode(w, m)) ?? 'auto';
  return w.modes[mode].apCost;
}

// п23.5 (ADR-0196, ADR-0192 п. 16): цивільний «Порятунку» — до зони евакуації найкоротшим шляхом
// (до найближчої вільної клітинки зони; рівна довжина — порядок зони) і евакуація в зоні; шляху
// немає — чекає. Укриття на шляху — кандидат п23.8.
function civilianStep(state: GameState, u: Unit): boolean {
  const escort = objectiveOf(state, 'escort');
  if (escort?.id === u.id) return escortStep(state, u, escort.zone);
  const r = retreatStep(state, u);
  return r === true;
}

// п29.4 (ADR-0238): техномант «Ескорту» — найкоротшим шляхом до вільної клітинки точки евакуації (рівна довжина —
// порядок зони), але не відриваючись від загону: іде до найдальшої клітинки шляху, від якої до найближчого живого
// бійця не більше ESCORT_RANGE (клітинка точки — завжди можна); такої немає — чекає. #1151: у заторі без видимого
// ворога (`convoyJammed`) — і без бійця поруч. #1360: на точці — стоїть: решту AP він витрачав на дорогу до іншої її
// клітинки, а коли сусідні зайняли бійці — обходом, геть із точки, і бій стояв до ліміту півходів.
function escortStep(state: GameState, u: Unit, zone: Vec2[]): boolean {
  if (zone.some((z) => z.x === u.pos.x && z.y === u.pos.y)) return false;
  let best: Vec2[] | null = null;
  const seen = fog(state);
  for (const c of zone) {
    if (knownUnitAt(state, u.pos, c, seen)) continue;
    const p = findPath(state, u.pos, c, undefined, seen);
    if (p && p.length > 0 && (best === null || p.length < best.length)) best = p;
  }
  if (!best) return false;
  const fighters = state.units.filter((x) => x.side === 'player' && x.alive && !x.civilian && !x.objective);
  const path = best.slice(0, u.ap);
  const inZone = (c: Vec2) => zone.some((z) => z.x === c.x && z.y === c.y);
  const alone = visibleEnemies(state, 'player').length === 0 && convoyJammed(state, u.id);
  const near = (c: Vec2) => alone || fighters.some((f) => distance(f.pos, c) <= ESCORT_RANGE);
  let n = path.length;
  while (n > 0 && !inZone(path[n - 1]) && !near(path[n - 1])) n--;
  if (n === 0) return false;
  return botMove(state, u, path.slice(0, n));
}

// #1353: боєць, що має відступити, стоїть на незакладеному заряді, а ворога не видно, — спершу закладає. Інакше він
// приходив на заряд без AP, наступним ходом відступав — і так по колу до ліміту півходів.
function planting(state: GameState, u: Unit): boolean {
  const why = plantBlock(state, u);
  return (why === null || why === 'ap') && visibleEnemies(state, 'player').length === 0;
}

// п33.4 (ADR-0265 п. 5): крок бійця в «Диверсії». true/false — як у soldierStep; null — звичайна логіка бою
// (ворог у полі зору до останнього заряду; до зони висадки чи до вільного заряду шляху немає).
// Т.493 (`tactics.ritualRush`): у фіналі «Зірвати ритуал» ворог у полі зору не зупиняє шлях до кола; хід до кола не
// вдався (botMove — false) — боєць цей крок не стріляє (рідко; probe ADR-0292 виміряно з такою поведінкою).
function sabotageStep(state: GameState, u: Unit, contact: boolean, tactics: BotTactics = {}): boolean | null {
  const s = objectiveOf(state, 'sabotage');
  if (!s) return null;
  const why = plantBlock(state, u);
  if (why === null) {
    plantCharge(state, u.id);
    return true;
  }
  if (s.blastTurn !== undefined) return retreatStep(state, u);
  if (why === 'ap') return false; // на заряді, AP замало — закладе наступного ходу
  if (contact && !(tactics.ritualRush && s.ritual !== undefined)) return null;
  const seen = fog(state);
  let best: Vec2[] | null = null;
  // п53.3: цикл, а не forEach — присвоєння в колбеку tsc не бачить, і `best` для нього лишався б null
  for (const [i, c] of s.charges.entries()) {
    if (s.planted[i] || knownUnitAt(state, u.pos, c, seen)) continue;
    const p = findPath(state, u.pos, c, undefined, seen);
    if (p && p.length > 0 && (best === null || p.length < best.length)) best = p;
  }
  if (best === null)
    return trapStep(
      state,
      u,
      s.charges.filter((_, i) => !s.planted[i]),
      seen
    );
  return botMove(state, u, best.slice(0, u.ap));
}

// п63.2 (ADR-0323 п. 20): крок бійця в «Уламку Розриву». Стоїть на уламку — підбирає; носій (і з ворогом у полі зору) —
// найкоротшим шляхом до вільної клітинки зони висадки; без носія й без видимого ворога — до уламка. true/false — як у
// soldierStep; null — звичайна логіка бою (ворог у полі зору; шляху немає). Політику уточнює probe п63.5.
function shardStep(state: GameState, u: Unit, contact: boolean): boolean | null {
  const s = objectiveOf(state, 'shard');
  if (!s) return null;
  const why = shardBlock(state, u);
  if (why === null) {
    pickShard(state, u.id);
    return true;
  }
  if (why === 'ap') return false; // на уламку, AP замало — підбере наступного ходу
  const carrying = s.carrier === u.id;
  // аудит PR #1066: носій уже на зоні — бій виграно (missionOutcome між півходами), далі не ходить
  if (carrying && s.zone.some((z) => z.x === u.pos.x && z.y === u.pos.y)) return false;
  const seen = fog(state);
  if (!carrying && (why === 'none' || contact)) return null; // уламок несе інший — б'ється, як звичайно
  const goals = carrying ? s.zone : [shardCell(state) ?? s.pos];
  let best: Vec2[] | null = null;
  for (const c of goals) {
    if (knownUnitAt(state, u.pos, c, seen)) continue;
    const p = findPath(state, u.pos, c, undefined, seen);
    if (p && p.length > 0 && (best === null || p.length < best.length)) best = p;
  }
  if (best === null) return null;
  return botMove(state, u, best.slice(0, u.ap));
}

// п70.2 (ADR-0333 п. 20): крок бійця в «Ретрансляторі» без видимого ворога. Поки в зоні немає іншого бійця — до зони (спершу
// центр, zone[0]: з нього видно й невидимого привида на будь-якій її клітинці), там дозор; решта — поруч (не далі
// RELAY_NEAR від зони), теж дозор. null — звичайна логіка бою (ворог у полі зору; шляху немає). Політику уточнює п70.5.
const RELAY_NEAR = 2;
function relayStep(state: GameState, u: Unit): boolean | null {
  const r = objectiveOf(state, 'relay');
  if (!r) return null;
  const center = r.zone[0];
  const at = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;
  const inZone = (c: Vec2) => r.zone.some((z) => at(z, c));
  if (at(u.pos, center)) return holdStep(state, u);
  const mates = state.units.filter((x) => x !== u && x.alive && x.side === 'player' && !x.robot); // ADR-0381 п. 32: робот зони не тримає
  const seen = fog(state);
  // тримає зону один: із зони — на центр, коли він вільний; ззовні — лише поки в зоні нікого зі своїх
  if (inZone(u.pos) ? !mates.some((m) => at(m.pos, center)) : !mates.some((m) => inZone(m.pos))) {
    const path = findPath(state, u.pos, center, undefined, seen);
    if (path && path.length > 0) return botMove(state, u, path.slice(0, u.ap)) || holdStep(state, u);
  }
  if (r.zone.some((z) => distance(z, u.pos) <= RELAY_NEAR)) return holdStep(state, u);
  const step = bestPathToNeighbors(state, u, r.zone, u.ap, seen);
  if (step === null || step.length === 0) return null;
  return botMove(state, u, step) || holdStep(state, u);
}

// ADR-0381 п. 32 (К13): у «Ретрансляторі» без видимого ворога робот сходить із зони й дороги бійців до її центру — на
// найближчу вільну клітинку поза ними — і стоїть там у дозорі: зони він не тримає, а бійців до центру не пускає. Вийти йому
// нікуди (бійці стали в дозор на входах) — боєць поза зоною сходить із дороги й дає вийти; ADR-0382 п. 1: не лише той, що
// впритул (#1429). null — звичайна логіка бійця.
function relayClear(state: GameState, u: Unit): boolean | null {
  const r = objectiveOf(state, 'relay');
  const robot = r && state.units.find((x) => x.robot && x.alive);
  if (!robot) return null;
  const key = (c: Vec2) => c.x + ',' + c.y;
  const seen = fog(state);
  const zone = r.zone.map(key);
  const fighters = state.units.filter((x) => x.alive && isFighter(x));
  const lane = new Set([...zone, ...civilianLane(state, fighters, [r.zone[0]], seen)]);
  const off = (x: Unit) => reachable(state, x.pos, state.map.width * state.map.height, undefined, seen).find((c) => !lane.has(key(c.pos)));
  const go = (path: Vec2[] = []) => path.length > 0 && botMove(state, u, path.slice(0, Math.floor(u.ap / MOVE_AP_PER_CELL)));
  const inLane = lane.has(key(robot.pos));
  if (u === robot) return (inLane && go(off(u)?.path)) || holdStep(state, u);
  if (!inLane || zone.includes(key(u.pos))) return null;
  if (off(robot) !== undefined) return movedThisTurn(state, u) ? holdStep(state, u) : null; // щойно дав вийти — назад не йде
  return go(off(u)?.path) ? true : null;
}

// п23.5: ціль бійця — у «Якорі» якір першим, якщо його видно і є постріл; інакше найближчий видимий.
// п29.5 (ADR-0239): у «Гнізді» так само матка першою; Вартовий під щитом — спершу вузол щита з пострілом, а сам
// Вартовий ціллю не стає, поки видно іншого ворога.
// п37.4 (`tactics.bomberFirst`): після якоря й матки — найближчий підривник із пострілом (рівність — порядок юнітів).
// п51.5 (`tactics.courierHunt`, ADR-0291): після якоря й матки, перед підривником — видимий кур'єр, і без пострілу
// (боєць іде до нього; підійти нікуди — `courierFallback`).
function pickTarget(state: GameState, u: Unit, enemies: Unit[], tactics: BotTactics = {}): Unit {
  const anchor = objectiveOf(state, 'anchor');
  const a = anchor ? enemies.find((e) => e.id === anchor.id) : undefined;
  if (a && bestShootMode(state, u, a)) return a;
  const nest = objectiveOf(state, 'nest');
  const q = nest ? enemies.find((e) => e.id === nest.id) : undefined;
  if (q && bestShootMode(state, u, q)) return q;
  const courier = objectiveOf(state, 'courier');
  if (tactics.courierHunt && courier) {
    const k = enemies.find((e) => e.id === courier.id);
    if (k) return k;
  }
  if (tactics.bomberFirst) {
    const bombers = enemies.filter((e) => e.kind === 'bomber' && bestShootMode(state, u, e));
    if (bombers.length > 0) return nearestEnemy(u, bombers);
  }
  if (enemies.some((e) => wardenShielded(state, e))) {
    const node = enemies.find((e) => e.node && bestShootMode(state, u, e));
    if (node) return node;
    const rest = enemies.filter((e) => !wardenShielded(state, e));
    if (rest.length > 0) return nearestEnemy(u, rest);
  }
  return nearestEnemy(u, enemies);
}

// п23.5: куди йде боєць, поки ворога не видно: «Порятунок» — до живих цивільних на полі, далі ніж
// ESCORT_RANGE, а поруч з ними — попереду, до зони висадки (прикриття шляху; стояти біля цивільного —
// закрити йому прохід у тісному провулку); «Якір» — до якоря (state.enemyZone), брама — свій кут,
// інакше — зона ворогів.
const ESCORT_RANGE = 4;
function seekZone(state: GameState, u: Unit): Vec2[] {
  const hunt = bossHunt(state); // п29.5 (ADR-0239): Вартовий на другій стадії — до вузлів щита чи до нього
  if (hunt.length > 0) return hunt;
  // п29.4 (ADR-0238): «Ескорт» — до техноманта, далі ніж ESCORT_RANGE, поруч із ним — попереду, до точки евакуації
  const esc = objectiveOf(state, 'escort');
  const t = esc ? state.units.find((x) => x.id === esc.id && x.alive) : undefined;
  if (t && distance(u.pos, t.pos) > ESCORT_RANGE) return [t.pos];
  if (objectiveOf(state, 'rescue')) {
    const civ = state.units.filter((x) => x.civilian && x.alive);
    if (civ.length > 0) {
      if (distance(u.pos, nearestEnemy(u, civ).pos) > ESCORT_RANGE) return civ.map((x) => x.pos);
      return state.evacZone ?? SQUAD_SPAWN;
    }
  }
  return state.enemyZone ?? ALIEN_SPAWN;
}

// Клітинки найкоротших шляхів цивільних до точки евакуації, якщо бійців (рухомих, разом із роботом) не рахувати («x,y»).
function civilianLane(state: GameState, civ: Unit[], zone: Vec2[], seen: SeenCells): Set<string> {
  const key = (c: Vec2) => c.x + ',' + c.y;
  const fighters = new Set(
    state.units.filter((x) => x.alive && x.side === 'player' && !x.civilian && !x.objective && !immobile(x)).map((x) => key(x.pos))
  );
  const mask = { has: (k: string) => !fighters.has(k) && seen.has(k) };
  const lane = new Set<string>();
  for (const c of civ) {
    let best: Vec2[] | null = null;
    for (const z of zone) {
      const p = findPath(state, c.pos, z, undefined, mask);
      if (p && p.length > 0 && (best === null || p.length < best.length)) best = p;
    }
    for (const q of best ?? []) lane.add(key(q));
  }
  return lane;
}

// #1151: «Ескорт» без видимого ворога — бійці замикали вузький прохід техномантові (або той не мав бійця поруч) і бій
// стояв до ліміту півходів. Затор — ESCORT_JAM_TURNS повних своїх ходів поспіль без вогню і без кроку техноманта (за
// журналом бою): бійці на його шляху сходять з нього, решта стоїть у дозорі, а техномант іде сам, без бійця поруч
// (`escortStep`); перший його крок затор знімає. Лише тоді: супровід «Порятунку» (rescueStandoff) у кожному бою
// «Ескорту» давав 34,8 % перемог голих боїв проти 56,2 %.
// #1360: так само — носій уламка («Уламок»). І CONVOY_QUIET_TURNS ходів без вогню — затор, хоч би той, кого ведуть, і
// ходив: у вузьких проходах загін щоходу закривав то одну дорогу, то іншу, і техномант ходив між ними; такий затор
// знімає лише вогонь. У партіях бота довшої тиші в боях, що доходять кінця, немає (docs/steps/T.804.md).
// #1369: і цивільний «Порятунку», що стоїть, коли бій завмер (`stalled`): боєць, що сходив з його шляху далі за
// ESCORT_RANGE від нього, того ж ходу вертався тим самим шляхом і щоходу спинявся в єдиному проході. Удвічі довша тиша —
// затор, хоч би цивільний і ходив (між двома дорогами, як техномант).
export const ESCORT_JAM_TURNS = 3;
export const CONVOY_QUIET_TURNS = 8;
const JAM_ENDS: readonly string[] = ['shot', 'grenade', 'jet', 'barrel_shot', 'voice_wave']; // вогонь будь-якої сторони
// Скільки своїх ходів поспіль у бою немає вогню (з id — ще й кроку цього юніта).
function quietTurns(state: GameState, id?: string): number {
  let turns = 0;
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i];
    if (JAM_ENDS.includes(e.type) || (e.type === 'move' && e.unitId === id)) return turns;
    if (e.type === 'turn' && e.side === 'player') turns++;
  }
  return turns;
}
// Бій завмер: понад STALL_TURNS своїх ходів поспіль без вогню. У боях, що доходять кінця, бот, який тримає позицію чи веде
// цивільних, такої тиші не бачить: найдовша — 9 ходів (≈ 48 000 боїв партій бота).
export const STALL_TURNS = 10;
function stalled(state: GameState): boolean {
  return quietTurns(state) > STALL_TURNS;
}
function convoyJammed(state: GameState, id: string): boolean {
  return quietTurns(state, id) > ESCORT_JAM_TURNS || quietTurns(state) > CONVOY_QUIET_TURNS;
}

// Кого веде загін і куди: цивільні «Порятунку» поза точкою евакуації, техномант «Ескорту» чи носій уламка.
function convoyOf(state: GameState): { vips: Unit[]; zone: Vec2[] } {
  const rescue = objectiveOf(state, 'rescue');
  const o = objectiveOf(state, 'escort') ?? objectiveOf(state, 'shard');
  const zone = (rescue ? state.evacZone : o?.zone) ?? [];
  const id = o?.kind === 'escort' ? o.id : o?.carrier;
  const led = (x: Unit) => (rescue ? x.civilian === true && !zone.some((z) => distance(z, x.pos) === 0) : x.id === id);
  return { vips: state.units.filter((x) => x.alive && led(x)), zone };
}

// Крок бійця в заторі «Порятунку», «Ескорту» чи «Уламка»; null — затору немає, це сам носій або зійти зі шляху нікуди
// (звичайна логіка).
function convoyUnjam(state: GameState, u: Unit): boolean | null {
  const { vips, zone } = convoyOf(state);
  const jammed = (v: Unit) =>
    objectiveOf(state, 'rescue')
      ? (stalled(state) && quietTurns(state, v.id) > ESCORT_JAM_TURNS) || quietTurns(state) > 2 * STALL_TURNS
      : convoyJammed(state, v.id);
  if (vips.includes(u) || !vips.some(jammed)) return null;
  const seen = fog(state);
  const lane = civilianLane(state, vips, zone, seen);
  // дороги немає й без бійців: помічену пастку на ній чи на дорозі до того, кого ведуть, знімають; не пастка — звичайна логіка
  if (lane.size === 0) return trapStep(state, u, zone, seen) ?? trapStep(state, u, beside(vips.map((v) => v.pos)), seen);
  // скільки клітинок від шляху звільнити: 1 — лише сам шлях. ADR-0381 п. 32, 34 (б): в «Ескорті» й «Порятунку», куди взято
  // робота, — і сусідні (затиснутому на шляху бійцеві нікуди було зійти), а сам робот відходить на 3; нікуди — хоч би з шляху
  const road = [...lane].map((k) => k.split(',').map(Number));
  const clear = (p: Vec2, gap: number) => road.every(([x, y]) => Math.abs(x - p.x) + Math.abs(y - p.y) >= gap);
  const wide = !objectiveOf(state, 'shard') && (state.robotOut !== undefined || state.units.some((x) => x.robot));
  for (const gap of wide ? (u.robot ? [3, 2, 1] : [2, 1]) : [1]) {
    if (clear(u.pos, gap)) return holdStep(state, u);
    // найближча клітинка поза шляхом; далі, ніж за хід (довгий прохід), — у її бік
    for (const r of reachable(state, u.pos, state.map.width * state.map.height, undefined, seen)) {
      if (clear(r.pos, gap)) return botMove(state, u, r.path.slice(0, Math.floor(u.ap / MOVE_AP_PER_CELL))) || holdStep(state, u);
    }
  }
  return null;
}

// ADR-0381 п. 32: в «Ескорті» й «Уламку» без видимого ворога робот не підходить до зони виходу ближче за ESCORT_RANGE — стереже
// звідти, щоб не зайняти її тому, кого ведуть. Зона, від якої робот тримається; порожня — в інших боях і поки нікого не ведуть.
function keepOff(state: GameState, u: Unit): Vec2[] {
  if (!u.robot || objectiveOf(state, 'rescue')) return [];
  const { vips, zone } = convoyOf(state);
  return vips.length > 0 ? zone : [];
}
const robotStandoff = (state: GameState, u: Unit): boolean | null =>
  keepOff(state, u).some((z) => distance(z, u.pos) <= ESCORT_RANGE) ? holdStep(state, u) : null;

// Хід без видимого ворога; робот спиняється перед клітинкою, ближчою до зони виходу за ESCORT_RANGE.
function seekMove(state: GameState, u: Unit, path: Vec2[]): boolean {
  const zone = keepOff(state, u);
  const end = path.findIndex((c) => zone.some((z) => distance(z, c) < ESCORT_RANGE));
  return botMove(state, u, end < 0 ? path : path.slice(0, end));
}

// п37.2 (ADR-0273, 251 (б)): «Порятунок» без видимого ворога — супровід веде бійця до сусідів точки евакуації, а
// сусідами в ній є і її ж клітинки: бійці ставали на клітинки точки чи замикали вузький прохід до неї, і цивільний
// лишався без шляху до кінця бою (межа півходів). Тепер, поки на полі є цивільні, шлях цивільного — найкоротший до
// клітинки точки, якщо бійців (рухомих) не рахувати:
// - боєць на клітинці точки чи на шляху цивільного переходить на найближчу досяжну клітинку поза ними (обхід
//   reachable, порядок +x, -x, +y, -y);
// - біля цивільного (не далі ESCORT_RANGE) — попереду нього до точки (як до п37.2), але в обхід точки й шляху
//   цивільного, не ближче за RESCUE_STANDOFF до точки, не далі ESCORT_RANGE від цивільного і з AP на дозор; далі — дозор.
// null — звичайна логіка (не «Порятунок», цивільних немає, боєць далеко чи перейти нікуди).
export const RESCUE_STANDOFF = 2; // п37.2: ближче до точки евакуації боєць у «Порятунку» без ворога не підходить
function rescueStandoff(state: GameState, u: Unit): boolean | null {
  const zone = state.evacZone;
  if (!objectiveOf(state, 'rescue') || !zone || zone.length === 0) return null;
  const civ = state.units.filter((x) => x.civilian && x.alive);
  if (civ.length === 0) return null;
  const seen = fog(state);
  const key = (c: Vec2) => c.x + ',' + c.y;
  const inZone = (c: Vec2) => zone.some((z) => z.x === c.x && z.y === c.y);
  const lane = civilianLane(
    state,
    civ.filter((c) => !inZone(c.pos)),
    zone,
    seen
  );
  const inWay = (c: Vec2) => inZone(c) || lane.has(key(c));
  if (inWay(u.pos)) {
    for (const r of reachable(state, u.pos, Math.floor(u.ap / MOVE_AP_PER_CELL), undefined, seen)) {
      if (!inWay(r.pos)) return botMove(state, u, r.path) || holdStep(state, u);
    }
    return null;
  }
  if (distance(u.pos, nearestEnemy(u, civ).pos) > ESCORT_RANGE) return null;
  // попереду цивільного, до точки (як до п37.2), але в обхід точки й шляху цивільного і не ближче за RESCUE_STANDOFF
  const toZone = (c: Vec2) => Math.min(...zone.map((z) => distance(z, c)));
  if (toZone(u.pos) <= RESCUE_STANDOFF) return holdStep(state, u);
  let best: { pos: Vec2; path: Vec2[] } | null = null;
  const budget = Math.floor((u.ap - OVERWATCH_AP_COST) / MOVE_AP_PER_CELL); // AP на дозор лишити
  for (const r of reachable(state, u.pos, budget, inWay, seen)) {
    if (!civ.some((c) => distance(r.pos, c.pos) <= ESCORT_RANGE)) continue; // не відриватися від цивільного
    if (toZone(r.pos) >= RESCUE_STANDOFF && toZone(r.pos) < toZone(best?.pos ?? u.pos)) best = r;
  }
  return (best !== null && botMove(state, u, best.path)) || holdStep(state, u);
}

// п32.4 (ADR-0263, правило 7, 279 (г)): бот шукає Вартового лише за видимим — пам'ять загону на бій (поза станом
// бою, WeakMap за `state`, як розвідка «Авто»): клітинка, де загін востаннє бачив Вартового. Забуває, коли Вартовий
// загинув або його клітинку видно, а його на ній — ні (пішов). Ніколи не бачили — клітинки немає. Вузли щита —
// нерухомі цілі місії (як зона ворогів): правило 7 їх не стосується, бот знає їх, як до п32.4.
const bossMemos = new WeakMap<GameState, Map<string, Vec2>>();
function bossSeen(state: GameState): Map<string, Vec2> {
  let m = bossMemos.get(state);
  if (!m) {
    m = new Map();
    bossMemos.set(state, m);
  }
  const visible = visibleEnemies(state, 'player').filter((e) => e.kind === 'warden');
  for (const e of visible) m.set(e.id, { ...e.pos });
  const seen = visible.length === m.size ? null : fog(state); // усіх пам'ятних видно — туман не потрібен
  for (const [id, pos] of m) {
    const u = state.units.find((x) => x.id === id);
    if (!u || !u.alive) m.delete(id);
    else if (seen && !visible.includes(u) && seen.has(pos.x + ',' + pos.y)) m.delete(id);
  }
  return m;
}

// Відомі клітинки юнітів, що відповідають умові (порядок масиву юнітів — детермінізм).
function knownCells(state: GameState, pick: (u: Unit) => boolean): Vec2[] {
  const m = bossSeen(state);
  const out: Vec2[] = [];
  for (const u of state.units) {
    const pos = m.get(u.id);
    if (pos && pick(u)) out.push(pos);
  }
  return out;
}

// п29.5 (ADR-0239): клітинки живих вузлів щита, коли живий Вартовий уже під щитом (друга стадія); інакше — порожньо.
// Тоді загін не тримає позицію: щит знімають лише вузли, а вони не рухаються.
function shieldNodes(state: GameState): Vec2[] {
  if (!state.units.some((w) => wardenShielded(state, w))) return [];
  return state.units.filter((n) => n.node && n.alive).map((n) => n.pos);
}

// Куди йде загін без «Позиції», коли Вартовий на другій стадії: під щитом — до вузлів; вузли знищено — до самого
// Вартового (аудит PR #614: загін біля вузлів і Вартовий у дозорі біля висадки стояли до ліміту півходів).
// п32.4 (правило 7): до Вартового — лише туди, де загін його бачив; не бачив — звичайний пошук (seekZone).
function bossHunt(state: GameState): Vec2[] {
  const nodes = shieldNodes(state);
  if (nodes.length > 0) return nodes;
  return knownCells(state, (w) => w.kind === 'warden' && w.alive && w.raged === true);
}

// п26.3 (ADR-0215; ADR-0213 п. 12–13, EARS 4): розвідка «Авто» — вихід з тупика «розминулись» і патруль
// «Позиції». Пам'ять загону на бій — поза станом бою (WeakMap за `state`): остання відома позиція ворога
// (`lastSeen`), свої ходи поспіль без контакту (`quiet`), поточна ланка маршруту (`leg`). Лише з `scout`
// (драйвер «Авто» `DemoSteps`); п37.2 (ADR-0273, 252 (а)): і бот партії з полем політики `scout` (CAMPAIGN_POLICY);
// без нього — байт-у-байт як до п26.3.
export const PATROL_QUIET_TURNS = 3; // кандидат ADR-0213 п. 12: патруль «Позиції» після 3 своїх ходів без контакту
const ARRIVE_DIST = 2; // ланку маршруту пройдено — боєць не далі 2 клітинок від її клітинки
// ADR-0377 п. 5–6: два виходи бою, що стоїть, — коли міра більша за STUCK_TURNS своїх ходів. «Тиша» (`quiet`) — пошук:
// боєць іде туди, де загін у цьому бою ще не був оглядом (`seen`). «Марний вогонь» (`futile`) — зближення: загін стріляє, а
// жоден ворог не гине й не слабшає (його лікує заклинач). У боях, що доходять кінця, обидві міри майже ніколи не більші за
// 12 (чотири бої зі 152 082, docs/steps/T.833.md), тож звичайного бою поріг не чіпає.
export const STUCK_TURNS = 12;
// ADR-0382 п. 2: загін стріляє, ворог слабшає по краплі (вогонь дозору крізь захист голема), але за стільки своїх ходів із
// вогнем ніхто не загинув, — теж «марний вогонь»: бій не вклався б у ліміт півходів.
export const DRY_TURNS = 24;
interface ScoutMemo {
  lastSeen: Vec2 | null;
  quiet: number;
  contact: boolean;
  leg: number;
  seen: Set<string>;
  futile: number;
  dry: number; // свої ходи з вогнем загону, відколи загинув ворог
  mute: number; // ADR-0381 п. 34 (а): свої ходи поспіль, коли ворога видно, а вогню й утрат немає (поки живий робот)
  lowest: Map<string, number>; // найменше здоров'я кожного ворога в цьому бою
  logAt: number; // докуди журнал бою вже полічено
}
const scoutMemos = new WeakMap<GameState, ScoutMemo>();
function scoutMemo(state: GameState): ScoutMemo {
  let m = scoutMemos.get(state);
  if (!m) {
    m = { lastSeen: null, quiet: 0, contact: false, leg: 0, seen: new Set(), futile: 0, dry: 0, mute: 0, lowest: new Map(), logAt: 0 };
    scoutMemos.set(state, m);
  }
  return m;
}

// Кінець свого півходу: контакту не було — ще один тихий хід; був — лічильник з нуля.
function scoutTurnEnd(state: GameState): void {
  const m = scoutMemos.get(state);
  if (!m) return;
  const contact = m.contact;
  m.quiet = contact ? 0 : m.quiet + 1;
  m.contact = false;
  addVisibleCells(state, 'player', m.seen);
  futileTurnEnd(state, m, contact);
}

// Марний вогонь (ADR-0377 «Контекст» п. 7) — лічба наприкінці свого ходу за подіями від попередньої лічби: загинув ворог — 0;
// інакше хтось із ворогів став слабшим, ніж будь-коли в цьому бою, — з нуля, і хід із вогнем загону (зокрема дозором у хід
// ворогів) додає 1. Спрацювання міни, постріл по пастці чи Погляду Розриву — не вогонь по ворогу.
function futileTurnEnd(state: GameState, m: ScoutMemo, contact: boolean): void {
  const of = (id: string, side: Unit['side']): boolean => state.units.some((x) => x.id === id && x.side === side);
  const events = state.log.slice(m.logAt);
  m.logAt = state.log.length;
  const fired = events.some((e) => {
    if (e.type === 'shot') return of(e.shooterId, 'player');
    if (e.type === 'barrel_shot') return !e.trap && !e.sight && of(e.shooterId, 'player');
    if (e.type === 'grenade') return !e.mine && of(e.unitId, 'player');
    return e.type === 'jet' && of(e.unitId, 'player');
  });
  const foes = state.units.filter((x) => x.side === 'alien' && x.alive);
  const weaker = foes.some((x) => x.hp < (m.lowest.get(x.id) ?? x.maxHp));
  for (const x of foes) m.lowest.set(x.id, Math.min(x.hp, m.lowest.get(x.id) ?? x.maxHp));
  const killed = events.some((e) => e.type === 'death' && of(e.unitId, 'alien'));
  if (killed || weaker) m.futile = 0;
  if (fired && !killed) m.futile++;
  if (killed) m.dry = 0;
  else if (fired) m.dry++;
  const still = contact && !weaker && !events.some((e) => e.type === 'death' || JAM_ENDS.includes(e.type));
  m.mute = still && state.units.some((x) => x.robot && x.alive) ? m.mute + 1 : 0;
}
// Вогонь марний: зближення, а без видимого ворога — пошук.
const pressing = (m: ScoutMemo): boolean => m.futile > STUCK_TURNS || m.dry > DRY_TURNS;

// ADR-0381 п. 34 (а), «німа тиша»: загін бачить ворога (хоч би й очима робота), а стріляти нікому, — до цілі справжнім шляхом:
// робот — упритул (і звільняє прохід), бійці — на клітинку поруч чи в колі двох клітинок від неї. Хто дістає пострілом або вже
// ходив, — null (звичайна логіка).
function muteStep(state: GameState, u: Unit, target: Unit, spare: number): boolean | null {
  if (movedThisTurn(state, u) || distance(u.pos, target.pos) <= (u.robot ? 1 : ESCORT_RANGE) || bestShootMode(state, u, target))
    return null;
  const budget = u.robot ? u.ap : Math.max(spare, 1);
  const near = neighbors4(target.pos);
  const path =
    bestPathToNeighbors(state, u, [target.pos], budget, fog(state)) ??
    bestPathToNeighbors(state, u, [target.pos, ...near, ...near.flatMap(neighbors4)], budget, fog(state));
  return path !== null && botMove(state, u, path) ? true : null;
}

// ADR-0382 п. 3: бій стоїть, а до видимої цілі немає дороги (ворог у кишені за стіною, #1426), — до найближчої клітинки,
// звідки її дістане постріл. false — дорога є, постріл можливий і звідси чи такої клітинки немає.
function aimStep(state: GameState, u: Unit, target: Unit, seen: SeenCells): boolean {
  const aims = (c: Vec2) => distance(c, target.pos) <= u.weapon.range && hasLineOfSight(state, c, target.pos, u.side, u.pos);
  if (aims(u.pos) || bestPathToNeighbors(state, u, [target.pos], 1, seen) !== null) return false;
  const spot = reachable(state, u.pos, state.map.width * state.map.height, undefined, seen).find((r) => aims(r.pos));
  return spot !== undefined && botMove(state, u, spot.path.slice(0, u.ap));
}

// Обмін вогнем загону з ворогом: ворог і свій боєць (null — інша подія чи когось із них уже немає в бою).
function firefight(state: GameState, e: GameState['log'][number]): { enemy: Unit; own: Unit } | null {
  if (e.type !== 'shot') return null;
  const pair = [state.units.find((x) => x.id === e.shooterId), state.units.find((x) => x.id === e.targetId)];
  const enemy = pair.find((x) => x?.side === 'alien');
  const own = pair.find((x) => x?.side === 'player');
  return enemy && own ? { enemy, own } : null;
}

// «Авто» увімкнули знову після «Стоп»: перестрілка в ходах, які гравець провів сам (журнал від останньої лічби), — теж контакт
// (ADR-0377 п. 5): тиша й маршрут — з нуля. Тиші вже немає — контакт полічено, маршруту не чіпати.
function scoutResume(state: GameState): void {
  const m = scoutMemos.get(state);
  if (!m || m.quiet === 0 || !state.log.slice(m.logAt).some((e) => firefight(state, e))) return;
  m.quiet = 0;
  m.leg = 0;
}

// Пошук (ADR-0377 п. 5): до найближчої досяжної клітинки, якої загін у цьому бою ще не бачив, — з «Позицією» лишаючи AP на
// дозор. Усе досяжне бачено — розчистити помічену пастку, що закриває єдиний прохід до небаченого (`trapStep`), а немає такої —
// перелік починається знову з того, що видно зараз. null — іти нікуди (звичайна логіка). Де стоїть ворог, бот не знає:
// туман чесний.
function searchStep(state: GameState, u: Unit, m: ScoutMemo, hold: HoldMode): boolean | null {
  const budget = hold ? Math.floor((u.ap - OVERWATCH_AP_COST) / MOVE_AP_PER_CELL) : u.ap;
  if (u.overwatch || budget <= 0) return holdStep(state, u);
  const cells = reachable(state, u.pos, state.map.width * state.map.height, undefined, fog(state));
  const unseen = () => cells.find((r) => !m.seen.has(r.pos.x + ',' + r.pos.y));
  let goal = unseen();
  if (!goal) {
    const far = [...openCells(state.map, u.pos)].filter((c) => !m.seen.has(c)).map((c) => c.split(',').map(Number));
    const cleared = trapStep(
      state,
      u,
      far.map(([x, y]) => ({ x, y })),
      fog(state)
    );
    if (cleared !== null) return cleared;
    m.seen = sideVisibleCells(state, 'player');
    goal = unseen();
  }
  return goal ? seekMove(state, u, goal.path.slice(0, budget)) || holdStep(state, u) : null;
}

// п37.2 (ADR-0273, 251 (в)): хід ворогів теж контакт — обмін вогнем дозору чи постріл ворога по загону (події
// `shot` з `from` у журналі бою) скидає тихі ходи й маршрут, а `lastSeen` — клітинка того ворога після його ходу
// (де стоїть, якщо загін її бачить, чи де впав), інакше — клітинка свого бійця з обміну вогнем. Лише читає стан бою.
export function scoutEnemyTurn(state: GameState, from: number): void {
  const m = scoutMemo(state);
  for (let i = from; i < state.log.length; i++) {
    const fight = firefight(state, state.log[i]);
    if (!fight) continue;
    const { enemy, own } = fight;
    m.contact = true;
    m.quiet = 0;
    m.leg = 0;
    // аудит PR #731: клітинка ворога — лише якщо загін її бачить (бот шукає лише за видимим, ADR-0263 п. 7); ворог
    // поза оглядом чи прихований — клітинка свого бійця з обміну вогнем (там був бій)
    const seen = enemy.alive && sideSees(state, 'player', enemy.pos) && !hiddenFrom(state, enemy, 'player');
    m.lastSeen = { ...(seen || !enemy.alive ? enemy.pos : own.pos) };
  }
}

// Маршрут розвідки: без «Позиції» — зона ворогів (як на `main`), далі зона висадки, далі остання відома
// позиція ворога; патруль «Позиції» — остання відома позиція, далі зона ворогів, далі зона висадки; по колу.
function scoutRoute(state: GameState, u: Unit, m: ScoutMemo, patrol: boolean): Vec2[][] {
  const enemyZone = seekZone(state, u);
  const landing = state.evacZone ?? state.homeZone ?? SQUAD_SPAWN; // штурм — зона загону бази, не кут біля шахти
  const seen = m.lastSeen ? [[m.lastSeen]] : [];
  return patrol ? [...seen, enemyZone, landing] : [enemyZone, landing, ...seen];
}

// #1360: до ланки не веде жодна дорога, хоч би на полі не було ні юнітів, ні помічених пасток, — напарник чи пастка тут ні
// до чого. Так буває з останньою відомою позицією ворога, що стояв посеред води (дрон): загін чекав до ліміту півходів.
function deadEnd(state: GameState, u: Unit, cells: Vec2[]): boolean {
  const bare: GameState = { ...state, units: [u] };
  delete bare.traps;
  return bestPathToNeighbors(bare, u, cells, 1) === null;
}

// Клітинки поточної ланки; боєць уже біля них — наступна ланка (один перехід за дію).
function scoutTarget(state: GameState, u: Unit, m: ScoutMemo, patrol: boolean): Vec2[] {
  const route = scoutRoute(state, u, m, patrol);
  const near = (cells: Vec2[]) => cells.some((c) => distance(u.pos, c) <= ARRIVE_DIST);
  if (near(route[m.leg % route.length])) m.leg++;
  return route[m.leg % route.length];
}

// Куди веде маршрут розвідки і шлях туди в межах budget (null — зараз не пройти); ланку без дороги пропускає.
function scoutLeg(state: GameState, u: Unit, m: ScoutMemo, patrol: boolean, budget: number) {
  const go = () => {
    const to = scoutTarget(state, u, m, patrol);
    return { to, step: bestPathToNeighbors(state, u, to, budget, fog(state)) };
  };
  const leg = go();
  if (leg.step !== null || !deadEnd(state, u, leg.to)) return leg;
  m.leg++;
  return go();
}

// п37.3 (ADR-0273, 285 (г), (е)): тактика бота партії понад «Авто» гравця — поля політики `tactics` (`CAMPAIGN_POLICY`).
// «Авто» гравця (`DemoSteps`) їх не передає: бій гравця байт-у-байт як до п37.3. Немає поля — як до п37.3.
export interface BotTactics {
  // Шашка не лише собі під ноги: хмара на клітинку, що вкриває найбільше поранених своїх під обстрілом (`smokeCenter`);
  // поранений у хмарі своєї сторони з неї не виходить (`hunkered`), хоч би й шашку кинув напарник.
  smokeAllies?: boolean;
  // п37.4 (281 (а)): видно боса з променем (Вартовий, Аватар) — хід і дозор з укриттям обирають клітинку, де боєць не
  // стоїть на одній лінії променя з напарником (`beamSafety`); безпечної немає — вибір як без прапора.
  beamDodge?: boolean;
  // п37.4 (281 (а)): підривник із пострілом — ціль першою (після якоря й матки), поки не дійшов до загону.
  bomberFirst?: boolean;
  // п51.5 (ADR-0291): «Кур'єр Розриву» — видимий кур'єр ціль першою (і без пострілу — до нього), інакше як без прапора.
  courierHunt?: boolean;
  // Т.493 (ADR-0292): фінал «Зірвати ритуал» (`sabotage.ritual`) — боєць іде до незруйнованого кола й з ворогом у полі
  // зору (вороги на перемогу не впливають, ліміт — ходи); шляху до кола немає — бій як без прапора. «Диверсія» — як була.
  ritualRush?: boolean;
  // п63.5 (Т.618): «Якір» з дозором — ціль бійця якір (найближчий видимий ворог, `pickTarget`) без пострілу: хід до нього з
  // укриттям, а не дозор на місці (якір нерухомий, і бій стояв до ліміту півходів — 2,5–6 % голих боїв з політикою
  // кампанії); ходу немає — дозор, як без прапора; інша ціль — як без прапора.
  anchorPush?: boolean;
}

// п37.4 (281 (а), `tactics.beamDodge`): чи клітинка c безпечна від променя для бійця u — жоден видимий бос із променем
// не зачепить на c когось зі своїх, стріляючи в c, і не зачепить c, стріляючи в напарника (`beamCells` — від боса через
// ціль до дальності його зброї). null — прапора немає або боса з променем не видно (вибір як до п37.4).
const BEAM_KINDS: readonly string[] = ['warden', 'avatar'];
function beamSafety(state: GameState, u: Unit, enemies: Unit[], tactics: BotTactics): ((c: Vec2) => boolean) | null {
  if (!tactics.beamDodge) return null;
  const bosses = enemies.filter((e) => e.kind !== undefined && BEAM_KINDS.includes(e.kind) && e.alive);
  if (bosses.length === 0) return null;
  const mates = state.units.filter((x) => x !== u && x.alive && x.side === u.side && !x.objective);
  const onLine = (cells: Vec2[], c: Vec2) => cells.some((q) => q.x === c.x && q.y === c.y);
  // лінії променя в напарників від кожного боса — від клітинки-кандидата не залежать (аудит PR п37.4, Д4)
  const lines = bosses.map((b) =>
    mates.filter((m) => distance(b.pos, m.pos) <= b.weapon.range).map((m) => beamCells(state, b.pos, m.pos, b.weapon.range))
  );
  return (c) =>
    bosses.every((b, i) => {
      if (distance(b.pos, c) > b.weapon.range) return true;
      const mine = beamCells(state, b.pos, c, b.weapon.range);
      if (mates.some((m) => onLine(mine, m.pos))) return false;
      return !lines[i].some((cells) => onLine(cells, c));
    });
}

// Хід з укриттям до цілі (`coverStep`); з `beamDodge` — лише клітинки поза спільним променем, а немає жодної такої —
// той самий вибір без прапора (аудит PR п37.4, С1: `coverStep` з `keep` без кандидатів віддає жадібний шлях без укриття).
function beamCoverStep(
  state: GameState,
  u: Unit,
  target: Unit,
  enemies: Unit[],
  seen: SeenCells,
  tactics: BotTactics,
  budget = u.ap
): Vec2[] | null {
  const greedy = bestPathToNeighbors(state, u, [target.pos], budget, seen);
  const safe = beamSafety(state, u, enemies, tactics);
  if (safe) {
    const step = coverStep(state, u, target, enemies, greedy, budget, safe, undefined, seen);
    if (step !== greedy) return step; // знайдено безпечну клітинку з укриттям (чи null — ходити не можна)
  }
  return coverStep(state, u, target, enemies, greedy, budget, undefined, undefined, seen);
}

// п37.4 (281 (а), ADR-0273: «Авто» гравця): «Ескорт» з «Позицією» — дозор лише бійцеві попереду техноманта (ближче до
// точки евакуації і не далі ESCORT_RANGE від нього); решта йде з укриттям, як без «Позиції»: раніше загін стояв, а
// техномант без бійця поруч далі не йшов (голі бої 24,5 % перемог проти 56,0 % без «Позиції», docs/reports/p37.4-bot.md). Не «Ескорт» — true.
function escortHold(state: GameState, u: Unit): boolean {
  const e = objectiveOf(state, 'escort');
  const t = e ? state.units.find((x) => x.id === e.id && x.alive) : undefined;
  if (!e || !t) return true;
  const toZone = (c: Vec2) => Math.min(...e.zone.map((z) => distance(c, z)));
  return distance(u.pos, t.pos) <= ESCORT_RANGE && toZone(u.pos) < toZone(t.pos);
}

// Видно ворога без пострілу: з дозором бота (`hold`) — тримати позицію (escortHold), крім цілі-якоря з
// `tactics.anchorPush` (п63.5): якір не ходить і сам не прийде, тож дозор на місці тримав бій до ліміту півходів.
// #1367: і крім бою, що завмер (`stalled`): загін чекав, що ворог підійде, а той не мав дороги чи сам стояв у дозорі.
// Загін іде до нього з укриттям, як без «Позиції»; перший вогонь повертає дозор.
function holdsPosition(state: GameState, u: Unit, target: Unit, hold: HoldMode, tactics: BotTactics): boolean {
  return hold !== false && escortHold(state, u) && !holdLifted(state, target, hold, tactics);
}
// Дозор бота знято заради ходу до якоря (`anchorPush`) чи до ворога в бою, що завмер; ходу немає — викликач ставить
// дозор, як без прапора.
function holdLifted(state: GameState, target: Unit, hold: HoldMode, tactics: BotTactics): boolean {
  return hold !== false && ((tactics.anchorPush === true && target.anchor === true) || stalled(state));
}

// п75.3 (ADR-0352 п. 11): центр «Тенет» бійця — у межах кидка гранати, сітка накриває найбільше видимих ворогів, яких
// вона тримає (`webHolds`) і які ще не в тенетах загону; менше двох чи виробу немає — null. Рівність — порядок рядків.
// Без RNG.
function webReady(state: GameState, u: Unit, enemies: Unit[]): Vec2 | null {
  const items = state.items?.[u.id];
  if (items?.loot !== 'web' || items.lootUsed) return null;
  const held = (state.webs ?? []).filter((w) => w.side === 'player').flatMap((w) => w.cells);
  const on = (e: Unit, cells: readonly Vec2[]): boolean => cells.some((c) => c.x === e.pos.x && c.y === e.pos.y);
  const targets = enemies.filter((e) => webHolds(e) && !on(e, held));
  let best: Vec2 | null = null;
  let most = 1;
  // ADR-0320: межа — квадрат (2·GRENADE_RANGE + 1)² клітинок
  for (let y = u.pos.y - GRENADE_RANGE; y <= u.pos.y + GRENADE_RANGE; y++)
    for (let x = u.pos.x - GRENADE_RANGE; x <= u.pos.x + GRENADE_RANGE; x++) {
      const c = { x, y };
      const near = targets.filter((e) => distance(e.pos, c) <= 1).length;
      if (near <= most || !isInside(state.map, c) || !hasTerrainLine(state, u.pos, c)) continue;
      best = c;
      most = near;
    }
  return best;
}

// п82.5 (ADR-0366 п. 16): «Жайвір» бота й «Авто» — поруч із розвідкою ADR-0273. Запуск — коли загін не бачить жодного
// ворога й над полем немає його апарата, на дорогу ворога: найкоротший шлях від зони ворогів до місця, куди вони йдуть,
// поки нікого не бачать (`alienPatrol`). Клітинки дороги, яких загін не бачить, важать тим більше, чим ближче вони до
// місця, де ворог має бути цього ходу (LARK_PACE клітинок за хід, розкид LARK_SPREAD); ще 1 важить кожна невидима
// клітинка поруч з останньою відомою позицією ворога. Нижче LARK_MIN — не запускати. Загін знає лише свою пам'ять, мапу
// й зону ворогів — як `seekZone`. Числа — вимір на боях кампанії (docs/steps/T.784.md).
export const LARK_PACE = 4;
export const LARK_SPREAD = 6;
export const LARK_MIN = 4;
const LARK_NEAR = 2; // клітинки довкола останньої відомої позиції
// Бої з метою, де апарат допомагає; без мети (зонд, «Обряд», Брама, «Серце», вилазки) — теж. В «Обороні» показаний ворог
// виманював загін від генератора (загиблих 0,66 → 1,03 за бій), в «Ескорті», «Якорі» (і печатях) та решті апарат рідко
// когось показував.
const LARK_KINDS: readonly ObjectiveKind[] = ['rescue', 'voice'];
// п83.5 (ADR-0368 п. 31): а де загін іде до мети дорогою з «Пастками Розриву» (`RIFT_TRAP_KINDS`; про них каже брифінг), апарат
// показує пастки цієї дороги — загін з апаратом зводив у середньому вдвічі менше пасток (docs/steps/T.793.md).

// Невидимі клітинки, де може бути ворог, з вагою; порядок сталий (дорога, далі останній контакт) — детермінізм без RNG.
function larkCells(state: GameState): { pos: Vec2; weight: number }[] {
  const from = (state.enemyZone ?? ALIEN_SPAWN)[0];
  const road = [from, ...(findPath(state, from, alienPatrol(state)[0], undefined, { has: () => false }) ?? [])];
  const at = Math.min((state.turn - 1) * LARK_PACE, road.length - 1);
  const out = road.map((pos, i) => ({ pos, weight: Math.exp(-(((i - at) / LARK_SPREAD) ** 2)) }));
  const last = scoutMemos.get(state)?.lastSeen;
  if (last)
    for (let dx = -LARK_NEAR; dx <= LARK_NEAR; dx++)
      for (let dy = -LARK_NEAR; dy <= LARK_NEAR; dy++) out.push({ pos: { x: last.x + dx, y: last.y + dy }, weight: 1 });
  const seen = fog(state);
  return out.filter(({ pos }) => isInside(state.map, pos) && !isBlocked(state.map, pos) && !seen.has(pos.x + ',' + pos.y));
}

// п83.5: клітинки дороги бійця до мети (заряди, що лишились, чи зона ворогів), де можуть лежати пастки (`layRiftTraps`).
function larkRoad(state: GameState, u: Unit): { pos: Vec2; weight: number }[] {
  const s = objectiveOf(state, 'sabotage');
  const goals = s ? s.charges.filter((_, i) => !s.planted[i]) : [(state.enemyZone ?? ALIEN_SPAWN)[0]];
  const road = shortest(goals.map((g) => findPath(state, u.pos, g, undefined, { has: () => false }))) ?? [];
  return road.filter((pos) => distance(u.pos, pos) >= RIFT_TRAP_SQUAD_GAP).map((pos) => ({ pos, weight: 1 }));
}

// п84.4 (ADR-0371 п. 26, EARS 25): «Заслін» — апарат туди, звідки видно найбільше клітинок ⚑ зі знаком «?»: побачена одна
// розкриває обидві. Апарат має кожен, а пар за бій не більше трьох, тож бот пускає його щоразу — хоч би ворога вже видно
// чи попередній апарат ще висить.
function larkRift(state: GameState, rifts: readonly Vec2[], carriers: readonly Unit[]): { unit: Unit; pos: Vec2 } | null {
  let best: { unit: Unit; pos: Vec2 } | null = null;
  let most = 0;
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      const pos = { x, y };
      const unit = isBlocked(state.map, pos) ? undefined : carriers.find((u) => distance(u.pos, pos) <= SKYLARK_RANGE);
      if (!unit) continue;
      const opens = rifts.filter((c) => inViewRange(state, pos, SKYLARK_VISION, c) && hasLineOfSight(state, pos, c, 'player')).length;
      if (opens <= most) continue;
      best = { unit, pos };
      most = opens;
    }
  return best;
}

// Клітинка запуску й хто запускає: найбільша вага клітинок, які відкриє апарат; рівність — порядок `larkCells`, боєць —
// перший за порядком юнітів, хто дістає. null — запускати нікому чи нема куди.
export function larkSpot(state: GameState): { unit: Unit; pos: Vec2 } | null {
  const carriers = state.units.filter((u) => u.side === 'player' && u.alive && u.ap >= SKYLARK_AP && state.items?.[u.id]?.skylark);
  if (carriers.length === 0) return null;
  const rifts = doubtfulRifts(state);
  if (rifts.length > 0) return larkRift(state, rifts, carriers);
  if (visibleEnemies(state, 'player').length > 0) return null;
  const kind = state.objective?.kind;
  const road = kind !== undefined && RIFT_TRAP_KINDS.includes(kind);
  if (state.homeZone || (kind !== undefined && !road && !LARK_KINDS.includes(kind))) return null;
  if ((state.skylarks ?? []).some((s) => s.side === 'player')) return null;
  const cells = road ? larkRoad(state, carriers[0]) : larkCells(state);
  let best: { unit: Unit; pos: Vec2 } | null = null;
  let most = LARK_MIN;
  for (const { pos } of cells) {
    const unit = carriers.find((u) => distance(u.pos, pos) <= SKYLARK_RANGE);
    if (!unit) continue;
    const opens = cells.filter((c) => inViewRange(state, pos, SKYLARK_VISION, c.pos) && hasLineOfSight(state, pos, c.pos, 'player'));
    const sum = opens.reduce((a, c) => a + c.weight, 0);
    if (sum <= most) continue;
    best = { unit, pos };
    most = sum;
  }
  return best;
}

// --- п83.5 (ADR-0368 п. 32, 36, 39): «Кріт» і «Пастки Розриву» в бота й «Авто» ---

// Куди пустити «Крота» — коли бійцеві стріляти нема по кому: на дорогу до загону (в «Обороні» й «Ретрансляторі» — до того,
// що він тримає) від кожного видимого ворога, що ходить, і від кожного розриву ⚑, з самою його клітинкою. Не видно нікого —
// на дорогу із зони ворогів, від місця, де ворог має бути цього ходу; але не там, де загін сам іде до мети: AP потрібні на
// дорогу. Клітинка важить тим більше, чим раніше на неї стануть, а спільна для кількох доріг — їхню суму. У вибуху, з
// ланцюгом бочок, немає своїх; міни — не впритул одна до одної: чужий вибух нищить міну. Загін знає лише видимих ворогів,
// ⚑ і зону ворогів (туман чесний, ADR-0081). Без RNG; рівність — порядок доріг. Числа — вимір, docs/steps/T.793.md.
// п84.4 (ADR-0371, EARS 25): «Заслін» — лише від розриву, який загін уже знає: доки ⚑ два чи жодного, хвиля йде звідки завгодно.
export const MOLE_SPREAD = 6;
const MOLE_QUIET: readonly ObjectiveKind[] = ['defense', 'hold', 'voice']; // і бій без мети
export function moleSpot(state: GameState, u: Unit, enemies: Unit[]): Vec2 | null {
  if (!state.items?.[u.id]?.mole || u.ap < MOLE_AP) return null;
  if (enemies.some((e) => bestShootMode(state, u, e)) || jetDirection(state, u, enemies)) return null;
  const walkers = enemies.filter((e) => !e.anchor && !e.node && e.kind !== 'queen');
  const doubt = doubtfulRifts(state);
  const rifts = pendingRiftSpots(state, 'player').filter((c) => !doubt.some((d) => distance(d, c) === 0));
  const from = [...walkers.map((e) => e.pos), ...rifts];
  const kind = state.objective?.kind;
  const blind = from.length === 0;
  const cordon = objectiveWaves(state).some((w) => w.twin);
  if (blind && (cordon || (kind !== undefined && !MOLE_QUIET.includes(kind)))) return null;
  if (blind) from.push((state.enemyZone ?? ALIEN_SPAWN)[0]);
  const own = state.units.filter((x) => x.alive && x.side === u.side);
  const post = kind === 'defense' || kind === 'relay' ? alienPatrol(state)[0] : null;
  const mines = (state.traps ?? []).filter((t) => t.side === u.side || t.seen);
  const fits = (c: Vec2): boolean => {
    if (distance(u.pos, c) > MOLE_RANGE || !hasTerrainLine(state, u.pos, c) || isImpassable(state.map, c)) return false;
    if (enemies.some((e) => distance(e.pos, c) === 0) || mines.some((t) => distance(t.pos, c) <= 1)) return false;
    const zone = blastChainZone(state.map, c);
    return !own.some((x) => zone.some((z) => distance(z, x.pos) === 0));
  };
  const spots = new Map<string, { pos: Vec2; weight: number }>();
  for (const pos of from) {
    const goal = post ?? nearestEnemy({ pos }, own).pos;
    const road = [pos, ...(findPath(state, pos, goal, undefined, { has: () => false }) ?? [])];
    const at = blind ? Math.min((state.turn - 1) * LARK_PACE, road.length - 1) : 0;
    road.slice(at).forEach((c, i) => {
      if (!fits(c)) return;
      const spot = spots.get(c.x + ',' + c.y) ?? { pos: c, weight: 0 };
      spot.weight += Math.exp(-i / MOLE_SPREAD);
      spots.set(c.x + ',' + c.y, spot);
    });
  }
  let best: { pos: Vec2; weight: number } | null = null;
  for (const s of spots.values()) if (best === null || s.weight > best.weight) best = s;
  return best && { ...best.pos };
}

// Найкоротший із шляхів (рівність — перший); жодного — null.
function shortest(paths: readonly (Vec2[] | null)[]): Vec2[] | null {
  let best: Vec2[] | null = null;
  for (const p of paths) if (p && (best === null || p.length < best.length)) best = p;
  return best;
}

function beside(cells: readonly Vec2[]): Vec2[] {
  return cells.flatMap(neighbors4);
}

// Мапа без помічених пасток, а з own = false — і без решти загону: свій у вузькому проході відійде.
function bareOf(state: GameState, u: Unit, own: boolean): GameState {
  const bare: GameState = { ...state, units: own ? state.units : state.units.filter((x) => x === u || x.side !== u.side) };
  delete bare.traps;
  return bare;
}

// Вільна частина дороги до пастки pos: до неї самої чи до свого, що стоїть на дорозі.
function freeRoad(state: GameState, u: Unit, road: readonly Vec2[], pos: Vec2): Vec2[] {
  const stop = road.findIndex(
    (c) => distance(c, pos) === 0 || state.units.some((x) => x.alive && x.side === u.side && distance(x.pos, c) === 0)
  );
  return road.slice(0, stop < 0 ? road.length : stop);
}

// За скільки кроків вільної дороги u має по пастці pos лінію й дальність: 0 — уже звідси; −1 — ніде.
function trapAim(state: GameState, u: Unit, pos: Vec2, free: readonly Vec2[]): number {
  return [u.pos, ...free].findIndex((c) => distance(c, pos) <= u.weapon.range && hasLineOfSight(state, c, pos, u.side, u.pos));
}

// п. 32, EARS 13: до клітинок goals немає шляху лише через помічену пастку (і на самій клітинці goals теж) — перша на
// найкоротшому шляху без пасток. Боєць стріляє по ній; пострілу звідси немає — підходить вільною частиною
// шляху, поки не буде; бракує лише AP — чекає в дозорі до свого ходу. Беззбройний (цивільний) — чекає на того зі своїх,
// крім турелі, хто дістане пострілом звідки стоїть чи підійшовши — в обхід решти загону чи, якщо обходу немає, крізь неї;
// немає такого (і коли сам закрив йому вузький прохід) — іде на пастку: інакше бій стояв би до ліміту півходів. null — шлях є
// або закрито його не пасткою.
function trapStep(state: GameState, u: Unit, goals: readonly Vec2[], seen: SeenCells): boolean | null {
  const trapped = (c: Vec2): boolean => knownTrapAt(state, u.side, c) !== undefined;
  if (!state.traps?.some((t) => trapped(t.pos))) return null;
  if (goals.some((g) => !trapped(g) && findPath(state, u.pos, g, undefined, seen))) return null;
  const to = (own: boolean): Vec2[] | null => shortest(goals.map((g) => findPath(bareOf(state, u, own), u.pos, g, undefined, seen)));
  const road = to(true) ?? to(false) ?? [];
  const pos = road.find(trapped);
  if (!pos) return null;
  const mode = bestShootMode(state, u, { pos });
  if (mode) {
    shootTrap(state, u.id, pos, mode);
    return true;
  }
  const free = freeRoad(state, u, road, pos);
  const armed = (x: Unit): boolean => cheapestShotAp(x.weapon) < Infinity;
  if (armed(u)) {
    const near = trapAim(state, u, pos, free);
    return botMove(state, u, free.slice(0, near < 0 ? undefined : near).slice(0, u.ap)) || holdStep(state, u);
  }
  const helps = (x: Unit): boolean =>
    [true, false].some((own) => {
      const way = findPath(bareOf(state, x, own), x.pos, pos, undefined, seen);
      return way !== null && trapAim(state, x, pos, freeRoad(state, x, way, pos)) >= 0;
    });
  if (state.units.some((x) => x.alive && x.side === u.side && !x.turret && armed(x) && helps(x))) return false;
  if (free.length === road.indexOf(pos)) free.push(pos);
  return botMove(state, u, free.slice(0, u.ap));
}

// Те саме на дорозі до видимої цілі — коли боєць цього ходу ще не ходив (`coverStep`: далі він однаково не йде).
function trapToTarget(state: GameState, u: Unit, target: Unit, seen: SeenCells): boolean | null {
  return movedThisTurn(state, u) ? null : trapStep(state, u, neighbors4(target.pos), seen);
}

// ADR-0379 п. 14 (ґ), EARS 11: постріл по Погляду Розриву — перший знак у полі стану, який боєць дістає звідси; підходити до
// знака він не йде. Режим — як по «Пастці Розриву» (`trapStep`). Хто біжить навперейми з лічильником чи до зони висадки, заради
// знака не спиняється: «Зірвати ритуал» (ліміт ходів), загін після останнього заряду «Диверсії» (хто не встиг — гине), носій уламка.
function sightShot(state: GameState, u: Unit): boolean {
  const s = objectiveOf(state, 'sabotage');
  if (s && (s.ritual !== undefined || s.blastTurn !== undefined)) return false;
  if (objectiveOf(state, 'shard')?.carrier === u.id) return false;
  for (const sign of state.skylarks ?? []) {
    const mode = riftSightAt(state, sign.pos) ? bestShootMode(state, u, sign) : null;
    if (!mode) continue;
    shootRiftSight(state, u.id, sign.pos, mode);
    return true;
  }
  return false;
}

// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
function soldierStep(
  state: GameState,
  u: Unit,
  evac?: EvacPolicy,
  hold: HoldMode = false,
  scout = false,
  tactics: BotTactics = {}
): boolean {
  if (!u.alive || u.ap <= 0) return false;
  if (u.objective) return false; // п29.4 (ADR-0238): генератор не діє
  if (u.civilian) return civilianStep(state, u);
  const aid = aidTarget(state, u);
  if (aid) {
    fieldAid(state, u.id, aid.id);
    return true;
  }
  const items = state.items?.[u.id];
  if (items?.medkit && u.hp < u.maxHp && u.ap >= HEAL_AP_COST) {
    useMedkit(state, u.id, u.id);
    return true;
  }
  if (evac && retreating(state, u, evac) && !planting(state, u)) {
    const r = retreatStep(state, u);
    if (r !== null) return r;
  }
  const enemies = visibleEnemies(state, 'player');
  if (enemies.some((e) => e.kind === 'warden')) bossSeen(state); // п32.4: запам'ятати, де видно Вартового
  const memo = scout ? scoutMemo(state) : null;
  if (memo && enemies.length > 0) {
    memo.contact = true;
    memo.quiet = 0;
    memo.leg = 0;
    memo.lastSeen = { ...pickTarget(state, u, enemies, tactics).pos };
  }
  // п82.5: «Жайвір» — перед рухом і дозором, щоб показаного ворога бачив уже весь загін; запускає той, хто дістає
  const lark = larkSpot(state);
  if (lark) {
    launchSkylark(state, lark.unit.id, lark.pos);
    return true;
  }
  // ADR-0379, EARS 11: знак демонів — коли видимого ворога немає; до ходу й мети бою, щоб загін рушав уже не на очах
  if (enemies.length === 0 && sightShot(state, u)) return true;
  // п33.4 (ADR-0265 п. 5): «Диверсія» — закласти заряд, на якому стоїш; після останнього — до зони висадки й евакуація
  // (і з ворогом у полі зору: відлік іде); до того без видимого ворога — до найближчого незакладеного заряду.
  if (objectiveOf(state, 'sabotage') && !u.turret) {
    const r = sabotageStep(state, u, enemies.length > 0, tactics);
    if (r !== null) return r;
  }
  if (objectiveOf(state, 'shard') && !u.turret) {
    const r = shardStep(state, u, enemies.length > 0);
    if (r !== null) return r;
  }
  if (robotLeaves(state, u)) {
    const r = retreatStep(state, u);
    if (r !== null) return r;
  }
  if (enemies.length === 0) {
    const r = relayClear(state, u) ?? (u.turret || hunkered(state, u, tactics) ? null : relayStep(state, u));
    if (r !== null) return r;
  }
  const warded = wardTarget(state, u, enemies);
  if (warded) {
    castRoleWard(state, u.id, warded.id);
    return true;
  }
  if (items?.grenade && u.ap >= GRENADE_AP_COST && enemies.length > 0) {
    const center = grenadeTarget(state, u, enemies);
    if (center) {
      throwGrenade(state, u.id, center);
      return true;
    }
  }
  // п75.3 (ADR-0352 п. 11): «Тенета» — після гранати, коли в сітку потрапляє щонайменше двоє; «Стрибка» «Авто» не вживає
  const net = u.ap >= GRENADE_AP_COST ? webReady(state, u, enemies) : null;
  if (net) {
    throwWeb(state, u.id, net);
    return true;
  }
  // п29.11 (ADR-0245): глушник, шашка й снаряд «Грому» — після гранати; без предмета чи зброї бій байт-у-байт як до п29.11.
  if (items?.jammer && u.ap >= JAM_AP_COST && jamTargets(u, enemies) > 0) {
    useJammer(state, u.id);
    return true;
  }
  if (items?.smoke && u.ap >= SMOKE_AP_COST) {
    const center = tactics.smokeAllies ? smokeCenter(state, u, enemies) : smokeWanted(state, u, enemies) ? u.pos : null;
    if (center) {
      throwSmoke(state, u.id, center);
      return true;
    }
  }
  if (u.weapon.launcher && shellsLeft(u) > 0 && u.ap >= u.weapon.launcher.apCost && enemies.length > 0) {
    const center = shellTarget(state, u, enemies);
    if (center) {
      launchShell(state, u.id, center);
      return true;
    }
  }
  const mole = moleSpot(state, u, enemies); // п83.5: «Кріт» — після всієї зброї, коли стріляти нема по кому
  if (mole) {
    launchMole(state, u.id, mole);
    return true;
  }
  if (enemies.length === 0) {
    // п29.11: поранений у своїй хмарі шашки лишається в ній (дозор, коли є з чого), а не йде шукати ворога
    if (hunkered(state, u, tactics)) return holdStep(state, u);
    if (immobile(u)) return false; // п18.4 (ADR-0156): турель нерухома — чекає ворога
    const unjam = convoyUnjam(state, u); // #1151, #1360
    if (unjam !== null) return unjam;
    const standoff = rescueStandoff(state, u); // п37.2 (251 (б)): клітинки евакуації — цивільним
    if (standoff !== null) return standoff;
    const aside = robotStandoff(state, u);
    if (aside !== null) return aside;
    // п25.6 (ADR-0212; рішення власника «Тримати позицію в дозорі»): у штурмі бази (зона загону `homeZone`)
    // боєць без видимого ворога не йде до шахти ліфта, а стає в дозор на місці — як із `hold`.
    // п26.3 (ADR-0215): з розвідкою штурм тримає дозор лише з «Позицією» (вимкнена — «Авто» як у місії);
    // у «Порятунку» без видимого ворога — супровід цивільних і з «Позицією» (дозор у зоні висадки, вона ж
    // зона евакуації, лишав цивільних без шляху — аудит PR #583).
    // п29.4 (ADR-0238): в «Обороні» — дозор біля генератора і без «Позиції» (ворог прийде сам); у «Ескорті» —
    // супровід техноманта, як у «Порятунку».
    const hunt = bossHunt(state).length > 0; // п29.5: до вузлів щита чи Вартового — і з «Позицією»
    // п32.4 (правило 7; аудит PR #684): Вартовий на другій стадії (подію видно гравцеві), а де він — загін не знає:
    // не дозор, а пошук маршрутом розвідки (зона ворогів → зона висадки → по колу) — і з «Позицією», і без розвідки.
    const blind = !hunt && state.units.some((w) => w.kind === 'warden' && w.alive && w.raged === true);
    const kind = state.objective?.kind;
    const role = kind === undefined ? 'seek' : QUIET_ROLE[kind]; // п53.10 (Т.512)
    // ADR-0377 п. 5–6: бій стоїть — шукати, і з «Позицією», і в штурмі бази; без видимого ворога й після марного вогню
    if (memo && role === 'seek' && !hunt && !blind && (memo.quiet > STUCK_TURNS || pressing(memo))) {
      const found = searchStep(state, u, memo, hold);
      if (found !== null) return found;
    }
    if (!hunt && !blind && (role === 'guard' || (memo ? hold && role !== 'convoy' : hold || state.homeZone))) {
      // Патруль «Позиції»: у місії (не в штурмі) після PATROL_QUIET_TURNS своїх ходів без контакту — хід
      // маршрутом, лишивши AP на дозор; далі — дозор (holdStep).
      if (memo && !state.homeZone && role !== 'guard' && memo.quiet >= PATROL_QUIET_TURNS && !u.overwatch) {
        const budget = Math.floor((u.ap - OVERWATCH_AP_COST) / MOVE_AP_PER_CELL);
        const { to, step } = scoutLeg(state, u, memo, true, budget);
        if (step && seekMove(state, u, step)) return true;
        const freed = step ? null : trapStep(state, u, beside(to), fog(state));
        if (freed !== null) return freed;
      }
      return holdStep(state, u);
    }
    // Рух до зони НЛО (дзеркало patrolStep, але без резерву на дозор:
    // демо має досягти швидкого контакту). п18.4: у брамі зона ворогів — своя (state.enemyZone).
    // п26.3: з розвідкою (крім «Порятунку») — маршрут виходу з тупика (scoutTarget); перша ланка — та сама зона.
    const route = memo ?? (blind ? scoutMemo(state) : null);
    const seek = () => {
      const to = seekZone(state, u);
      return { to, step: bestPathToNeighbors(state, u, to, u.ap, fog(state)) };
    };
    const { to, step } = route && role !== 'convoy' && !hunt ? scoutLeg(state, u, route, false, u.ap) : seek();
    if (step === null) return trapStep(state, u, beside(to), fog(state)) ?? false;
    return seekMove(state, u, step) || holdStep(state, u);
  }
  // ADR-0377 п. 6: вогонь марний — зближення: спершу заклинач, що лікує, підхід до цілі перед пострілом, без дозору «Позиції».
  // Заклинач — ціль, лише коли по ньому є постріл чи до нього ще можна підійти цього ходу: інакше боєць мовчав би, хоч дістає голема
  const mute = memo !== null && memo.mute > STUCK_TURNS;
  const press = memo !== null && (pressing(memo) || mute) && !immobile(u);
  const walks = press && !movedThisTurn(state, u) && !hunkered(state, u, tactics);
  const spare = u.ap - bestModeAp(u.weapon);
  const casters = enemies.filter(
    (e) =>
      press &&
      e.kind === 'caster' &&
      (bestShootMode(state, u, e) !== null || (walks && bestPathToNeighbors(state, u, [e.pos], spare, fog(state)) !== null))
  );
  const target = casters.length > 0 ? nearestEnemy(u, casters) : pickTarget(state, u, enemies, tactics);
  // п29.5 (ADR-0239): ціль — лише Вартовий під щитом (вузла з пострілом немає): не стріляти даремно — до вузла
  if (wardenShielded(state, target)) {
    const step = bestPathToNeighbors(state, u, shieldNodes(state), u.ap, fog(state));
    if (step && botMove(state, u, step)) return true;
    return immobile(u) ? false : (trapStep(state, u, beside(shieldNodes(state)), fog(state)) ?? holdStep(state, u));
  }
  const closer = mute ? muteStep(state, u, target, spare) : null;
  if (closer !== null) return closer;
  if (walks && distance(u.pos, target.pos) > 1) {
    const path = beamCoverStep(state, u, target, enemies, fog(state), tactics, spare);
    if (path && botMove(state, u, path)) return true;
  }
  // ADR-0376 п. 9: «Гейзер» — струмінь, коли ворог на лінії без своїх і AP вистачає; інакше — як боєць із «Гартом»
  const jet = u.weapon.jet;
  const jetDir = jet && u.ap >= jet.apCost ? jetDirection(state, u, enemies) : null;
  if (jetDir) {
    steamJet(state, u.id, jetDir);
    return true;
  }
  const mode = bestShootMode(state, u, target);
  if (mode && roleActionBlock(state, u.id, 'sniper') === null) {
    preciseShot(state, u.id, target.id); // дальність і лінія — ті самі, що в bestShootMode
    return true;
  }
  // Ривок: ворога видно, а на чергу AP бракує — +4 AP, далі звичайний вибір
  // п20.3 (ADR-0165 п. 12, ADR-0167 п. 6): «черга» — найкращий режим самої зброї (зброя з `only`
  // без черги — її найкращий режим); зброя з усіма трьома — auto, як до п20.3.
  // Аудит PR #530: з укриттям солдат, що вже ходив цього півходу, далі не йде (coverStep → null) —
  // ривок без пострілу був би даремний; без `cover` — як до п20.3.
  if (
    u.ap < bestModeAp(u.weapon) &&
    roleActionBlock(state, u.id, 'assault') === null &&
    !(state.cover && !mode && movedThisTurn(state, u))
  ) {
    useDash(state, u.id);
    return true;
  }
  // п22.8 (ADR-0190): «Стимулятор» (і «Еліксир») — так само, як «Ривок»: ворога видно, а на найкращий
  // режим зброї AP бракує; після ривка — теж. Без витратника бій байт-у-байт як до п22.8.
  if (u.ap < bestModeAp(u.weapon) && stimBlock(state, u.id) === undefined && !(state.cover && !mode && movedThisTurn(state, u))) {
    useStim(state, u.id);
    return true;
  }
  if (mode) {
    resolveAttack(state, u.id, target.id, mode);
    return true;
  }
  if (immobile(u)) return false; // п18.4: турель не підходить до цілі
  if (hunkered(state, u, tactics)) return holdStep(state, u); // п29.11 (аудит PR): і коли ворога бачить напарник — з хмари не виходить
  if (!press && holdsPosition(state, u, target, hold, tactics)) return holdWithCover(state, u, enemies, hold, tactics);
  // п20.3 (ADR-0167 п. 5): авто-бій і бот загону — хід з укриттям, як у ШІ ворогів.
  const seen = fog(state);
  const step = beamCoverStep(state, u, target, enemies, seen, tactics);
  const freed = step === null ? trapToTarget(state, u, target, seen) : null;
  if (freed !== null) return freed;
  if (step === null && (press || stalled(state)) && !movedThisTurn(state, u) && aimStep(state, u, target, seen)) return true;
  if (step === null)
    return holdLifted(state, target, hold, tactics)
      ? holdWithCover(state, u, enemies, hold, tactics)
      : courierFallback(state, u, target, enemies, tactics);
  return botMove(state, u, step) || holdStep(state, u);
}

// п51.5 (аудит PR #889): ціль — кур'єр без пострілу (`courierHunt`), а підійти до нього цього ходу нікуди — вогонь по
// іншому видимому ворогу з пострілом (вибір — як без кур'єра), а не кінець ходу. Інакше — false, як до п51.5.
function courierFallback(state: GameState, u: Unit, target: Unit, enemies: Unit[], tactics: BotTactics): boolean {
  if (!tactics.courierHunt || target.id !== objectiveOf(state, 'courier')?.id) return false;
  const rest = enemies.filter((e) => e.id !== target.id);
  if (rest.length === 0) return false;
  const alt = pickTarget(state, u, rest, tactics);
  const mode = bestShootMode(state, u, alt);
  if (!mode) return false;
  resolveAttack(state, u.id, alt.id, mode);
  return true;
}

// п16.3: ціль «Польової допомоги» для бота — медик із невикористаною дією,
// поранений свій на відстані ≤1 (зокрема сам медик): найбільша нестача HP,
// рівність — порядок масиву юнітів (детермінізм). null — допомога не потрібна. Робота не лікує (ADR-0381 п. 28).
function aidTarget(state: GameState, u: Unit): Unit | null {
  if (roleActionBlock(state, u.id, 'medic') !== null) return null;
  let best: Unit | null = null;
  for (const t of state.units) {
    if (!t.alive || t.objective || t.robot || t.side !== u.side || t.hp >= t.maxHp || distance(u.pos, t.pos) > 1) continue;
    if (best === null || t.maxHp - t.hp > best.maxHp - best.hp) best = t;
  }
  return best;
}

// п73.2 (ADR-0340 п. 10): ціль «Оберегу» для бота й «Авто» — рунник із доступною дією, ворога видно: свій у радіусі без
// «Оберегу» (зокрема сам рунник), найближчий до видимого ворога; рівність — порядок масиву юнітів. Цивільних, генератор
// і турелі бот не прикриває. null — прикривати нікого чи нічим.
function wardTarget(state: GameState, u: Unit, enemies: Unit[]): Unit | null {
  if (enemies.length === 0 || roleActionBlock(state, u.id, 'runesmith') !== null) return null;
  let best: Unit | null = null;
  let bestDist = Infinity;
  for (const t of state.units) {
    if (!t.alive || t.side !== u.side || t.civilian || t.objective || t.turret) continue;
    if ((t.ward ?? 0) > 0 || distance(u.pos, t.pos) > CAST_RANGE) continue;
    const d = Math.min(...enemies.map((e) => distance(t.pos, e.pos)));
    if (d < bestDist) {
      best = t;
      bestDist = d;
    }
  }
  return best;
}

// Кращий епіцентр гранати для бота (П11.4, ADR-0058): позиція видимого ворога,
// у зоні вибуху (епіцентр + хрест) — ≥2 ворогів і жодного союзника
// (friendly fire — свідома тактична ціна гравця, бот її не платить);
// в дальності кидка і з чистою лінією від кидача. Перший за порядком
// масиву при рівності — детермінізм (ADR-0003, без RNG). null — кидок
// не вигідний.
function grenadeTarget(state: GameState, u: Unit, enemies: Unit[]): Vec2 | null {
  for (const e of enemies) {
    if (distance(u.pos, e.pos) > GRENADE_RANGE) continue;
    if (!hasTerrainLine(state, u.pos, e.pos)) continue; // п17.4: лінія кидка — лише рельєф, як у throwGrenade
    const zone = blastChainZone(state.map, e.pos); // Т.319 (#643): з ланцюгом бочок — як barrelStep (ai.ts)
    const inZone = (p: Vec2) => zone.some((c) => c.x === p.x && c.y === p.y);
    const foes = enemies.filter((x) => x.alive && inZone(x.pos)).length;
    const allies = state.units.filter((x) => x.alive && x.side === u.side && inZone(x.pos)).length;
    if (foes >= 2 && allies === 0) return { ...e.pos };
  }
  return null;
}

// --- п29.11 (ADR-0245; ADR-0235 п. 23): бот загону з новим спорядженням ---

// Глушник: видимі живі голем і трутні рою в радіусі глушника, ще не заглушені (бот знає лише видимих).
function jamTargets(u: Unit, enemies: Unit[]): number {
  return enemies.filter((e) => e.kind !== undefined && JAM_KINDS.includes(e.kind) && !e.jammed && distance(u.pos, e.pos) <= JAM_RADIUS)
    .length;
}

// п37.4 (380 (д)): з хмари своєї сторони поранений таки виходить — у «Порятунку» з клітинки точки евакуації, поки на
// полі є цивільні (клітинка — їм), і в «Ескорті», коли техномант далі ESCORT_RANGE (без видимого ворога `seekZone` веде
// до нього; інакше той без бійця поруч не йде до точки).
function smokeLeave(state: GameState, u: Unit): boolean {
  const zone = state.evacZone;
  if (
    objectiveOf(state, 'rescue') &&
    zone?.some((z) => z.x === u.pos.x && z.y === u.pos.y) &&
    state.units.some((x) => x.civilian && x.alive)
  )
    return true;
  const esc = objectiveOf(state, 'escort');
  const t = esc ? state.units.find((x) => x.id === esc.id && x.alive) : undefined;
  return t !== undefined && distance(u.pos, t.pos) > ESCORT_RANGE; // як seekZone: далі ESCORT_RANGE — до техноманта (аудит, С2)
}

// Поранений, що вже кинув свою шашку (`smoke === false`) і стоїть у хмарі, — з неї не виходить (стріляє, коли є постріл).
// п37.3 (`tactics.smokeAllies`): і в хмарі шашки своєї сторони, хоч би хто її кинув.
function hunkered(state: GameState, u: Unit, tactics: BotTactics = {}): boolean {
  if (!(u.hp * 2 <= u.maxHp)) return false;
  if (tactics.smokeAllies) return inSmoke(state, u.pos, u.side) && !smokeLeave(state, u);
  return state.items?.[u.id]?.smoke === false && inSmoke(state, u.pos);
}

function inSmoke(state: GameState, pos: Vec2, side?: Unit['side']): boolean {
  return (state.smoke ?? []).some((c) => (side === undefined || c.side === side) && c.cells.some((p) => p.x === pos.x && p.y === pos.y));
}

// п37.3 (ADR-0273, 285 (е)): епіцентр шашки бота партії — клітинка в дальності кидка з лінією рельєфу (як `throwSmoke`),
// чий хрест вкриває найбільше своїх поранених (HP ≤ половини) поза хмарою, від яких видимий ворог не впритул (лінію огляду не
// перевіряємо, як `smokeWanted`);
// рівність — хмара й на кидачеві, далі менше ворогів у хмарі (огляд у хмарі — лише впритул і для них), далі порядок
// перебору (поранені в порядку масиву, їхня клітинка, потім +x, -x, +y, -y). null — вкривати нікого.
function smokeCenter(state: GameState, u: Unit, enemies: Unit[]): Vec2 | null {
  const exposed = state.units.filter(
    (a) =>
      a.alive &&
      a.side === u.side &&
      !a.objective &&
      a.hp * 2 <= a.maxHp &&
      !inSmoke(state, a.pos) &&
      enemies.some((e) => distance(a.pos, e.pos) > 1)
  );
  if (exposed.length === 0) return null;
  let best: Vec2 | null = null;
  let bestKey: number[] = [];
  for (const a of exposed) {
    for (const c of [a.pos, ...neighbors4(a.pos)]) {
      if (!isInside(state.map, c) || isBlocked(state.map, c)) continue;
      if (distance(u.pos, c) > SMOKE_RANGE || !hasTerrainLine(state, u.pos, c)) continue;
      const zone = grenadeZone(c);
      const inZone = (p: Vec2) => zone.some((z) => z.x === p.x && z.y === p.y);
      const key = [
        exposed.filter((x) => inZone(x.pos)).length,
        exposed.includes(u) && inZone(u.pos) ? 1 : 0,
        -enemies.filter((e) => inZone(e.pos)).length,
      ];
      if (best === null || better(key, bestKey)) {
        best = { ...c };
        bestKey = key;
      }
    }
  }
  return best;
}

function neighbors4(p: Vec2): Vec2[] {
  return [
    { x: p.x + 1, y: p.y },
    { x: p.x - 1, y: p.y },
    { x: p.x, y: p.y + 1 },
    { x: p.x, y: p.y - 1 },
  ];
}

// Шашка: поранений (HP ≤ половини), ворога видно не впритул, а сам ще не в хмарі — хмара на власну клітинку
// (огляд у хмарі — лише впритул, ADR-0243): пострілу з дальньої дистанції він більше не підставляється.
function smokeWanted(state: GameState, u: Unit, enemies: Unit[]): boolean {
  return u.hp * 2 <= u.maxHp && !inSmoke(state, u.pos) && enemies.some((e) => distance(u.pos, e.pos) > 1);
}

// Снаряд «Грому»: епіцентр — клітинка видимого ворога в дальності снаряда з лінією рельєфу, де в хресті найбільше
// видимих ворогів і жодного свого (як граната бота, але й по одному: снарядів три на бій, вибух не промахується і
// броню не рахує). Рівність — порядок масиву (детермінізм). null — пострілу снарядом немає.
function shellTarget(state: GameState, u: Unit, enemies: Unit[]): Vec2 | null {
  const l = u.weapon.launcher;
  if (!l) return null;
  let best: Vec2 | null = null;
  let bestFoes = 0;
  for (const e of enemies) {
    if (distance(u.pos, e.pos) > l.range || !hasTerrainLine(state, u.pos, e.pos) || !sideSees(state, u.side, e.pos)) continue;
    const zone = blastChainZone(state.map, e.pos); // Т.319 (#643): з ланцюгом бочок
    const inZone = (p: Vec2) => zone.some((c) => c.x === p.x && c.y === p.y);
    if (state.units.some((x) => x.alive && x.side === u.side && inZone(x.pos))) continue;
    const foes = enemies.filter((x) => x.alive && inZone(x.pos)).length;
    if (foes > bestFoes) {
      best = { ...e.pos };
      bestFoes = foes;
    }
  }
  return best;
}

const JET_DIRS: readonly Vec2[] = [
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
];

// Напрямок струменя «Гейзера»: найбільше видимих ворогів на клітинках струменя і жодного свого; null — нікого чи інша зброя.
export function jetDirection(state: GameState, u: Unit, enemies: Unit[]): Vec2 | null {
  const { jet } = u.weapon;
  if (!jet) return null;
  let best: Vec2 | null = null;
  let bestFoes = 0;
  for (const d of JET_DIRS) {
    const cells = jetCells(state, u.pos, d, jet.range);
    const on = (p: Vec2) => cells.some((c) => c.x === p.x && c.y === p.y);
    if (state.units.some((x) => x.alive && x.side === u.side && x.id !== u.id && on(x.pos))) continue;
    const foes = enemies.filter((x) => x.alive && on(x.pos)).length;
    if (foes > bestFoes) {
      best = d;
      bestFoes = foes;
    }
  }
  return best;
}

// ADR-0381 п. 32: робот ходить першим — і йде попереду, і після виходу останнього бійця в тому самому півході вже не стріляє.
function turnOrder(state: GameState): Unit[] {
  const own = state.units.filter((x) => x.side === 'player' && x.alive);
  return [...own.filter((x) => x.robot), ...own.filter((x) => !x.robot)];
}

// Хід гравця ботами: кожен живий солдат діє, доки є AP; потім кінець ходу.
// Повертає кількість дій. Викликати лише в хід гравця.
// Т.76: evac — політика евакуації (без неї бот не евакуює). Евакуйований
// зникає з units, але лишається в знімку циклу, і AP у нього ще є (евакуація
// знімає лише 2) — повторну дію зупиняє перевірка state.units.includes(u).
// п18.6: hold — тримати позицію в дозорі (holdStep), для бота партії.
// п26.3: scout — розвідка «Авто» (вихід з тупика, патруль «Позиції»); без неї — як до п26.3.
export function botTurn(state: GameState, evac?: EvacPolicy, hold: HoldMode = false, scout = false, tactics: BotTactics = {}): number {
  if (state.activeSide !== 'player') throw new Error('botTurn: зараз не хід гравця');
  let actions = 0;
  for (const u of turnOrder(state)) {
    let guard = 0;
    while (u.alive && u.ap > 0 && guard++ < 60 && state.units.includes(u) && soldierStep(state, u, evac, hold, scout, tactics)) actions++;
  }
  if (scout) scoutTurnEnd(state);
  endTurn(state);
  return actions;
}

// п25.5 (ADR-0211): куди йдуть демони, поки нікого не видно. Місія — зона висадки (5.1.5); штурм на мапі
// бази (state.homeZone) — до найближчого живого захисника, бійця чи турелі: база їм відома, а турель
// «Оборонного поста» далеко від загону інакше лишала б бій без кінця.
export function alienPatrol(state: GameState): Vec2[] {
  // п29.4 (ADR-0238): в «Обороні» вороги, поки нікого не видно, ідуть до генератора
  const defense = objectiveOf(state, 'defense');
  const gen = defense ? state.units.find((u) => u.id === defense.id && u.alive) : undefined;
  if (gen) return [gen.pos];
  const relay = objectiveOf(state, 'relay'); // п70.2 (ADR-0333 п. 14): у «Ретрансляторі» — до зони
  if (relay) return relay.zone;
  if (!state.homeZone) return state.landing ?? SQUAD_SPAWN; // п26.4: місія зонда — кут висадки за сідом
  const defenders = state.units.filter((u) => u.alive && u.side === 'player').map((u) => u.pos);
  return defenders.length > 0 ? defenders : state.homeZone;
}

// Хід прибульців: цикл aiStep (patrol — alienPatrol: зона висадки, як у MissionBattle 5.1.5; у штурмі — живі захисники)
// до завершення, потім кінець ходу. Повертає кількість дій.
export function aliensTurn(state: GameState): number {
  if (state.activeSide !== 'alien') throw new Error('aliensTurn: зараз не хід демонів Розриву');
  let actions = 0;
  let guard = 0;
  while (guard++ < 60 && aiStep(state, alienPatrol(state))) actions++;
  endTurn(state);
  return actions;
}

// Авто-бій до перемоги/поразки (для демо-прев'ю). Повертає результат і кількість півходів.
export function autoBattle(
  state: GameState,
  maxHalfTurns = 240,
  evac?: EvacPolicy,
  hold: HoldMode = false,
  scout = false,
  tactics: BotTactics = {} // п37.3: тактика бота партії
): { outcome: ReturnType<typeof missionOutcome>; halfTurns: number } {
  let halfTurns = 0;
  while (missionOutcome(state) === 'триває' && halfTurns < maxHalfTurns) {
    if (state.activeSide === 'player') botTurn(state, evac, hold, scout, tactics);
    else {
      const from = state.log.length;
      aliensTurn(state);
      if (scout) scoutEnemyTurn(state, from);
    }
    halfTurns++;
  }
  return { outcome: missionOutcome(state), halfTurns };
}

// П6.16: покроковий драйвер демо-бою — ті самі дії ядра, що й autoBattle,
// але по одній за виклик; паузи і анімації між діями вставляє викликаюч
// (src/ui/demo.ts). Послідовність викликів ядра ідентична autoBattle (розгортка
// циклів botTurn/aliensTurn) — лог бою байт-у-байт той самий (детермінізм,
// ADR-0003). Ядро не змінюється — це логіка демо-бота над публічним API (ADR-0002).
export interface DemoStepResult {
  acted: boolean; // true — виконано рівно одну дію ботів
  over: boolean; // true — авто-бій завершено (результат або ліміт півходів)
}

// #1073 (ADR-0324 п. 4): «Авто» гравця з «Позицією» в «Якорі» (інцидент і печать другої мети — той самий бій) і «Гнізді» —
// як бот партії: ціль-якір без пострілу — хід до неї з укриттям (`anchorPush`; ходу немає — дозор), у «Гнізді» — без
// дозору (бот партії там іде без нього, Т.618): дозор на місці проти нерухомого якоря чи матки в лігві тримав бій до
// ліміту півходів. Лише ці бої: вузли щита «Серця» теж `anchor`, але там «Авто» — як було (аудит PR #1082); решта
// тактик бота партії — не «Авто».
const DEMO_ANCHOR: BotTactics = { anchorPush: true };
function demoTactics(state: GameState): BotTactics {
  return objectiveOf(state, 'anchor') ? DEMO_ANCHOR : {};
}
function demoHold(state: GameState, hold: HoldMode): HoldMode {
  return objectiveOf(state, 'nest') ? false : hold;
}

export class DemoSteps {
  // Юніти півходу гравця фіксуються ОДИН раз на початку півходу — як у botTurn
  // (filter в botTurn обчислюється до циклу; живість перевіряється щоразу).
  private snapshot: Unit[] = [];
  private idx = 0; // позиція в snapshot поточного півходу
  private guard = 0; // спроби поточного юніта/півходу (ліміт 60, як у botTurn/aliensTurn)
  private halfTurns = 0;
  private inTurn = false;
  private over = false;
  private logFrom = 0; // п37.2: початок півходу в журналі бою — контакт у хід ворогів (scoutEnemyTurn)

  // п26.3 (ADR-0215): режим плитки «Позиція» (false — вимкнена, 'cover' — дозор з укриттям); UI міняє його
  // посеред бою — діє з наступної дії. Драйвер «Авто» завжди з розвідкою (scout): дорівнює
  // autoBattle(state, max, undefined, hold, true), крім «Якоря» й «Гнізда» з «Позицією» (#1073: demoTactics, demoHold).
  hold: HoldMode;

  constructor(
    private readonly maxHalfTurns = 240,
    hold: HoldMode = false
  ) {
    this.hold = hold;
  }

  get halfTurnsDone(): number {
    return this.halfTurns;
  }

  // Одна дія авто-бою. Викликати до over === true; після over — без дій.
  step(state: GameState): DemoStepResult {
    if (this.over) return { acted: false, over: true };
    if (!this.inTurn) {
      // autoBattle перевіряє результат ПЕРЕД кожним півходом — так само тут:
      // середині півходу вихід не даємо (розгортка циклу, байт-у-байт).
      if (missionOutcome(state) !== 'триває' || this.halfTurns >= this.maxHalfTurns) {
        this.over = true;
        return { acted: false, over: true };
      }
      if (this.halfTurns === 0) scoutResume(state);
      this.inTurn = true;
      this.logFrom = state.log.length;
      this.idx = 0;
      this.guard = 0;
      this.snapshot = state.activeSide === 'player' ? turnOrder(state) : [];
    }
    if (state.activeSide === 'player') {
      while (this.idx < this.snapshot.length) {
        const u = this.snapshot[this.idx];
        // Той самий порядок умов, що в while botTurn: живий → є AP → ліміт → на полі → дія
        // аудит PR #583: евакуйований зникає з units — як у botTurn, повторної дії немає (раніше — «Невідомий юніт»)
        const ok = u.alive && u.ap > 0 && this.guard++ < 60 && state.units.includes(u);
        if (ok && soldierStep(state, u, undefined, demoHold(state, this.hold), true, demoTactics(state))) {
          return { acted: true, over: false };
        }
        this.idx++;
        this.guard = 0;
      }
    } else {
      if (this.guard++ < 60 && aiStep(state, alienPatrol(state))) {
        return { acted: true, over: false };
      }
    }
    const enemyTurn = state.activeSide !== 'player';
    if (!enemyTurn) scoutTurnEnd(state); // як botTurn з розвідкою
    endTurn(state); // півхід вичерпано — дзеркало кінцівки botTurn/aliensTurn
    if (enemyTurn) scoutEnemyTurn(state, this.logFrom); // як autoBattle з розвідкою
    this.halfTurns++;
    this.inTurn = false;
    this.snapshot = [];
    this.idx = 0;
    this.guard = 0;
    return { acted: false, over: false };
  }
}
