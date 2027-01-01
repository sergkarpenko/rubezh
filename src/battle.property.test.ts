// src/battle.property.test.ts
// Т.15 (ADR-0085): property-тести бою. Звичайний тест перевіряє один приклад,
// property-тест — твердження, що має виконуватись на будь-якому бойовищі і за
// будь-якої послідовності дій; бойовища й дії генерує fast-check. Сід фіксований
// (ADR-0003): той самий код дає той самий результат на кожному запуску. Якщо
// твердження порушено, fast-check стискає приклад до найкоротшого і друкує його.

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { HEAVY_WEAPONS, WEAPONS, WEAPON_IDS, weaponWith } from './core/weapons';
import { BOSS_KINDS, ENEMY_ORDER, makeEnemy } from './core/enemies';
import { makeNode } from './core/assault';
import {
  createGame,
  hiddenFrom,
  DASH_AP_BONUS,
  RIFT_TRAP_ID,
  STIM_AP_BONUS,
  endTurn,
  evacuate,
  castRoleWard,
  fieldAid,
  hasLineOfSight,
  seenEnemies,
  sightBlockers,
  isImpassable,
  isInside,
  makeUnit,
  moveUnit,
  mulberry32,
  preciseShot,
  resolveAttack,
  setOverwatch,
  shootTrap,
  shootRiftSight,
  throwGrenade,
  launchShell,
  launchMole,
  launchSkylark,
  steamJet,
  throwSmoke,
  useJammer,
  smokeCells,
  JAM_KINDS,
  SKYLARK_TURNS,
  SMOKE_TURNS,
  unitAt,
  useDash,
  useStim,
  useMedkit,
  weaponHasMode,
  distance,
  PRECISE_DAMAGE_MULT,
  type BattleRole,
  type GameEvent,
  type GameState,
  type ShotMode,
  type StatefulRng,
  type Unit,
  type Vec2,
} from './core/combat';
import { computeVisibleCells, findPath, sideVisibleCells } from './core/map';
import { aiStep } from './core/ai';
import { ROBOT_ID, landRobot } from './core/robot';
import { botTurn } from './core/ai-bot';
import { RuleError } from './core/rules';

const RUN = { seed: 20261111, numRuns: 150 };
const ROLES: BattleRole[] = ['medic', 'sniper', 'assault'];
const key = (p: Vec2): string => p.x + ',' + p.y;
const DIRS8: Vec2[] = [
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
];
// #649: нижні межі лічильників покриття (виміряно на сіді RUN; половина виміру)
const SHELLS_MIN = 75;
const JETS_MIN = 100;
const SHIELDS_MIN = 60;
const WARDS_MIN = 130; // п73.2: виміряно 265
const WARD_HITS_MIN = 13; // виміряно 27
const MOLES_MIN = 80; // ADR-0368: виміряно 167
const MINES_MIN = 34; // виміряно 68
const MOLES_LOST_MIN = 6; // виміряно 12
// виміряно 234 / 545 / 89 / 94 / 101; hidden — непомічені, яких зняв чужий вибух
const RIFTS_MIN = { trap: 117, trap_seen: 270, trap_cleared: 44, hidden: 47, shot: 50 };
// ADR-0379: виміряно 7 / 4 / 24 / 6 / 3; over — «Кротів» під трутнем чи Оком наприкінці бою
const ROBOT_MIN = { move: 450, shot: 22, hit: 18, death: 9, out: 9 }; // ADR-0381: виміряно 907, 44, 36, 18, 19
const ANSWERS_MIN = { lark: 3, down: 2, sight: 12, cleared: 3, over: 1 };
const DIRS: Vec2[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

// --- Генератори ---

// Бойовище: поле 5×5…9×9, стіни, 4–6 юнітів почергово двох сторін, у кожного
// гель і граната; зона евакуації — стартові клітинки оперативників.
// п16.3: оперативники мають ролі по черзі — медик, снайпер, штурмовик.
const arenaArb = fc.record({
  w: fc.integer({ min: 5, max: 9 }),
  h: fc.integer({ min: 5, max: 9 }),
  walls: fc.array(fc.nat(80), { maxLength: 24 }),
  spots: fc.array(fc.nat(80), { minLength: 4, maxLength: 6 }),
  seed: fc.nat(),
  // п20.2 (ADR-0166): низькі перешкоди — клітинки поза юнітами і стінами; укриття — у половині арен (сід парний)
  low: fc.array(fc.nat(80), { maxLength: 8 }),
});
type Arena = typeof arenaArb extends fc.Arbitrary<infer T> ? T : never;
// п17.2: стартові позиції юнітів бою (ключ — масив юнітів з build) — відтворення позицій за журналом
const start = new WeakMap<object, Map<string, Vec2>>();
const startOf = new WeakMap<GameState, Map<string, Vec2>>();
// ADR-0368: «Пастки Розриву» арени на старті — оракулові, бо зняту непомічену журнал не називає
const riftsOf = new WeakMap<GameState, Vec2[]>();

function build(a: Arena, roles: readonly BattleRole[] = ROLES): GameState {
  const n = a.w * a.h;
  const at = (c: number): Vec2 => ({ x: c % a.w, y: Math.floor(c / a.w) });
  const taken = new Set<number>();
  let first = 0;
  const units = a.spots.map((spot, i) => {
    // п16.3: другий оперативник — часто поруч із першим (медиком), щоб
    // «Польова допомога» сусідові траплялась у згенерованих боях
    let c = i === 2 && spot % 2 === 0 ? (first + 1) % n : spot % n;
    while (taken.has(c)) c = (c + 1) % n;
    taken.add(c);
    if (i === 0) first = c;
    const side = i % 2 === 0 ? 'player' : 'alien';
    // п20.4 (ADR-0168): зброя оперативника з «Кузні» — за номером клітинки (spot < 11 — «Гарт»: приклади лишаються)
    // п29.8 (ADR-0242): spot ≥ 50 — «Грім» / «Гейзер» (від 65 — з модулем: «Грім» — магазин, ствол чи приціл, «Гейзер» —
    // ствол); 11–49 — як до п29.8
    const heavy = HEAVY_WEAPONS[spot % 2];
    const mods = heavy === 'launcher' ? (['mag', 'long-barrel', 'scope'] as const) : (['long-barrel'] as const);
    const weapon =
      spot >= 50
        ? weaponWith(heavy, spot >= 65 ? mods[Math.floor(spot / 2) % mods.length] : undefined)
        : WEAPONS[spot < 11 ? 'rifle' : WEAPON_IDS[spot % WEAPON_IDS.length]];
    if (side === 'player') return makeUnit({ id: side[0] + i, side, pos: at(c), hp: 10 - (i % 3), weapon });
    // п17.2 (ADR-0149): вороги всіх типів (п29.2 — і трутні з підривниками) — тип з номера клітинки (spot < 7 — демон: приклади Т.18 лишаються з демоном)
    // п29.5 (аудит PR #614): і боси (матка, Вартовий) — після восьми типів
    // п63.2 (ADR-0323): «Мерехтун» — після босів, щоб номери клітинок босів (арена з Вартовим) не зсунулись
    const kinds = [...ENEMY_ORDER.filter((k) => k !== 'blinker' && k !== 'weaver'), ...BOSS_KINDS, 'blinker' as const, 'weaver' as const];
    const e = makeEnemy(kinds[Math.floor(spot / 7) % kinds.length], side[0] + i, 0, at(c));
    // Т.299 (279 ж): Вартовий — трохи вище половини HP, щоб друга стадія і щит траплялись у коротких боях
    e.hp = e.kind === 'warden' ? Math.floor(e.maxHp / 2) + 1 + (i % 3) : e.maxHp - (i % 3);
    return e;
  });
  // Т.299 (279 ж): з Вартовим — вузол щита (ADR-0239) на вільній клітинці від номера сіду: інваріант щита не вакуальний
  if (units.some((u) => u.kind === 'warden')) {
    let c = a.seed % n;
    while (taken.has(c)) c = (c + 1) % n;
    taken.add(c);
    units.push(makeNode(0, at(c)));
  }
  start.set(units, new Map(units.map((u) => [u.id, { ...u.pos }])));
  const blocked = new Set(
    a.walls
      .map((c) => c % n)
      .filter((c) => !taken.has(c))
      .map((c) => key(at(c)))
  );
  const low = new Set(
    a.low
      .map((c) => c % n)
      .filter((c) => !taken.has(c))
      .map((c) => key(at(c)))
      .filter((k) => !blocked.has(k))
  );
  const state = createGame({
    map: { width: a.w, height: a.h, blocked, low },
    cover: a.seed % 2 === 0,
    units,
    rng: mulberry32(a.seed),
    // п18.6 (кандидат 185 а): «Пробивний заряд» у кожного — подія charge і шкода без броні в генераторі
    // п22.5 (ADR-0187): «Стимулятор» у кожного, «Щит» — у кожного другого (поглинуте влучання — шкода 0)
    // п29.9 (ADR-0243): «Димова шашка» і «Глушник» — у кожного
    items: Object.fromEntries(
      units.map((u, i) => [
        u.id,
        {
          medkit: true,
          grenade: true,
          charge: true,
          stim: true,
          shield: i % 2 === 0,
          smoke: true,
          jammer: true,
          skylark: true,
          mole: true,
        },
      ])
    ),
    evacZone: units.filter((u) => u.side === 'player').map((u) => u.pos),
    roles: Object.fromEntries(
      units.filter((u) => u.side === 'player').map((u, i) => [u.id, { role: roles[i % roles.length], used: false }])
    ),
  });
  startOf.set(state, start.get(units)!);
  return state;
}

// Дія: тип і «сирі» числа; яке з них потрібне — вирішує тип. Малий індекс бере
// живого юніта сторони, що ходить (ціль — живого ворога), більший — будь-якого,
// тож серед дій є й недозволені: чужий хід, мертвий, вогонь по своїх, поза полем.
const actArb = fc.record({
  t: fc.constantFrom(
    'step',
    'go',
    'shoot',
    'watch',
    'grenade',
    'heal',
    'evac',
    'end',
    'bot',
    'dash',
    'precise',
    'aid',
    'stim',
    'launch', // п29.8: снаряд «Грому»
    'jet', // п29.8: струмінь «Гейзера» (напрямок — x, y по модулю 3 мінус 1)
    'smoke', // п29.9: «Димова шашка»
    'jam', // п29.9: «Глушник»
    'skylark', // ADR-0366: «Жайвір»
    'mole' // ADR-0368: «Кріт»
  ),
  u: fc.nat(5),
  v: fc.nat(5),
  x: fc.integer({ min: -1, max: 9 }),
  y: fc.integer({ min: -1, max: 9 }),
  m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
});
type RawAct = typeof actArb extends fc.Arbitrary<infer T> ? T : never;
type Act = Omit<RawAct, 't'> & { t: RawAct['t'] | 'ward' | 'trap' | 'sight' }; // п73.2: «Оберіг» — лише в арені з рунником; п83.3: постріл по пастці; п90.2: по знаку

// --- Оракули ---

// Довжина найкоротшого шляху пошуком у ширину — незалежна від A* перевірка. ADR-0368 п. 32: крізь помічену чужу пастку
// дороги немає — лише в саму її клітинку.
function bfs(s: GameState, start: Vec2, goal: Vec2, known: (u: Unit) => boolean = () => true): number | null {
  const free = (p: Vec2): boolean => {
    const u = unitAt(s, p);
    return isInside(s.map, p) && !isImpassable(s.map, p) && !(u !== undefined && known(u));
  };
  const side = unitAt(s, start)?.side;
  const trapped = new Set(s.traps?.filter((t) => t.seen && t.side !== side).map((t) => key(t.pos)));
  if (key(start) === key(goal)) return 0;
  if (!free(goal)) return null;
  const dist = new Map([[key(start), 0]]);
  const queue = [start];
  for (let p = queue.shift(); p !== undefined; p = queue.shift()) {
    for (const d of DIRS) {
      const n = { x: p.x + d.x, y: p.y + d.y };
      if (dist.has(key(n)) || !free(n) || (trapped.has(key(n)) && key(n) !== key(goal))) continue;
      dist.set(key(n), dist.get(key(p))! + 1);
      if (key(n) === key(goal)) return dist.get(key(n))!;
      queue.push(n);
    }
  }
  return null;
}

// ADR-0381 п. 24: робот, що вийшов, — поза `evacuated`, а склад юнітів бою той самий
const all = (s: GameState): Unit[] => [...s.units, ...(s.evacuated ?? []), ...(s.robotOut ? [s.robotOut] : [])];
const snap = (s: GameState): string =>
  JSON.stringify([
    s.units,
    s.evacuated,
    s.robotOut,
    s.turn,
    s.activeSide,
    s.items,
    s.skylarks,
    s.traps,
    s.roles,
    s.log,
    (s.rng as StatefulRng).state,
  ]);

// Що в стані бою порушено (порожній список — усе гаразд).
function broken(s: GameState, ids: string): string[] {
  const bad: string[] = [];
  const cells = new Set<string>();
  for (const u of s.units) {
    if (!isInside(s.map, u.pos) || isImpassable(s.map, u.pos)) bad.push(u.id + ': поза полем, у стіні чи низькій перешкоді'); // п20.2
    if (u.hp < 0 || u.hp > u.maxHp || u.alive !== u.hp > 0) bad.push(u.id + ': hp ' + u.hp + ', alive ' + u.alive);
    // п16.3: «Ривок» дає AP понад максимум — лише штурмовикові і лише в хід ривка
    // (подія dash цього юніта після початку останнього ходу його сторони: AP відновлює
    // лише endTurn на початку свого ходу, тож у хід демонів надлишок лишається)
    const lastTurn = s.log.reduce((last, e, i) => (e.type === 'turn' && e.side === u.side ? i : last), -1);
    // загиблий після ривка зберігає AP, з якими загинув
    const dashed = s.log.some((e, i) => (i > lastTurn || !u.alive) && e.type === 'dash' && e.unitId === u.id);
    // п22.5: «Стимулятор» — так само, у свій хід
    const stimmed = s.log.some((e, i) => (i > lastTurn || !u.alive) && e.type === 'stim' && e.unitId === u.id);
    if (u.ap < 0 || u.ap > u.maxAp + (dashed ? DASH_AP_BONUS : 0) + (stimmed ? STIM_AP_BONUS : 0)) bad.push(u.id + ': ap ' + u.ap);
    if (u.alive && cells.has(key(u.pos))) bad.push('двоє живих у клітинці ' + key(u.pos));
    if (u.alive) cells.add(key(u.pos));
  }
  if ((s.evacuated ?? []).some((u) => u.side !== 'player' || !u.alive)) bad.push('евакуйовано не живого оперативника');
  const sideOf = new Map(all(s).map((u) => [u.id, u.side]));
  if ([...sideOf.keys()].sort().join() !== ids) bad.push('склад юнітів змінився: ' + [...sideOf.keys()].join());
  const deaths = s.log.filter((e) => e.type === 'death');
  const dead = all(s).filter((u) => !u.alive);
  if (deaths.length !== dead.length || new Set(deaths.map((e) => e.unitId)).size !== dead.length)
    bad.push('журнал смертей не збігається з полем');
  for (const side of ['player', 'alien']) {
    const kills = all(s).reduce((sum, u) => sum + (u.side === side ? u.kills : 0), 0);
    // ADR-0368 п. 24: міна евакуйованого вбиває, а вбивство не зараховується нікому
    const left = (e: GameEvent): boolean =>
      e.type === 'death' && s.log.slice(0, s.log.indexOf(e)).some((x) => x.type === 'evac_unit' && x.unitId === e.killerId);
    const scored = deaths.filter((e) => sideOf.get(e.killerId) === side && sideOf.get(e.unitId) !== side && !left(e)).length;
    if (kills !== scored) bad.push('лічильник убивств ' + side + ': ' + kills + ', у журналі ' + scored);
  }
  // п16.3: дія ролі — раз за бій: прапорець «використано» ⇔ рівно одна подія ролі юніта
  for (const [id, r] of Object.entries(s.roles ?? {})) {
    const n = s.log.filter(
      (e) =>
        ((e.type === 'dash' || e.type === 'field_aid' || e.type === 'ward') && e.unitId === id) ||
        (e.type === 'precise_shot' && e.shooterId === id)
    ).length;
    if (n !== (r.used ? 1 : 0)) bad.push(id + ': дія ролі ' + n + ' разів, used ' + r.used);
  }
  // п73.2 (ADR-0340 п. 3), п29.3: залишок «Оберегу» — поставлене мінус поглинуте; ставить — лише свій
  for (const u of all(s)) {
    const left = s.log.reduce(
      (n, e) => n + (e.type === 'ward' && e.targetId === u.id ? e.amount : e.type === 'ward_hit' && e.unitId === u.id ? -e.absorbed : 0),
      0
    );
    if (left !== (u.ward ?? 0) || (u.ward !== undefined) !== (u.wardBy !== undefined))
      bad.push(u.id + ': «Оберіг» ' + u.ward + ', за журналом ' + left);
    if (u.wardBy !== undefined && sideOf.get(u.wardBy) !== u.side) bad.push(u.id + ': «Оберіг» чужої сторони');
  }
  // п17.2 (ADR-0149, «Наслідки»): позиції — відтворенням журналу від старту; кожен постріл —
  // режимом своєї зброї і в межах її дальності (гончак — не далі 1 клітинки); влучання — не
  // менше 1 шкоди і в межах [max(1, ⌊мін × m⌋ − броня), max(1, ⌊макс × m⌋ − броня)], де m — множник
  // «Точного пострілу», якщо перед подією стоїть precise_shot того самого стрільця (аудит PR #507)
  const pos = new Map(startOf.get(s) ?? []);
  const byId = new Map(all(s).map((u) => [u.id, u]));
  // п18.6 (кандидат 185 а, ADR-0154): заряд — не більше однієї події charge на юніта, лише по цілі з бронею,
  // подія ⇔ заряд витрачено; постріли тієї самої атаки після charge (рівно черга режиму першого пострілу,
  // смерть цілі обриває) — без броні; наступна атака впритул за нею — вже з бронею
  let pierce: { shooterId: string; targetId: string; left?: number } | null = null;
  for (const u of all(s)) {
    const n = s.log.filter((e) => e.type === 'charge' && e.shooterId === u.id).length;
    if (n > 1 || (n === 1) !== (s.items?.[u.id]?.charge === false))
      bad.push(u.id + ': подій charge ' + n + ', заряд ' + s.items?.[u.id]?.charge);
  }
  // п22.5 (ADR-0187): «Стимулятор» і «Щит» — не більше однієї події на юніта; подія — витратник витрачено;
  // витрачено — лише з подією («Стимулятор» — у кожного, «Щит» — у парних; у непарних його немає зі старту)
  const order = [...(startOf.get(s)?.keys() ?? [])]; // порядок юнітів арени: «Щит» — у парних
  for (const u of all(s)) {
    for (const k of ['stim', 'shield', 'smoke', 'jammer', 'skylark', 'mole'] as const) {
      const ev = k === 'jammer' ? 'jam' : k; // п29.9: шашка й глушник — у кожного, як «Стимулятор»
      const n = s.log.filter((e) => e.type === ev && e.unitId === u.id).length;
      if (
        n > 1 ||
        (n === 1 && s.items?.[u.id]?.[k] !== false) ||
        (n === 0 && s.items?.[u.id]?.[k] === false && (k !== 'shield' || order.indexOf(u.id) % 2 === 0))
      )
        bad.push(u.id + ': подій ' + k + ' ' + n + ', предмет ' + s.items?.[u.id]?.[k]);
    }
  }
  // п29.9 (ADR-0243): хмари — кинуті й не розвіяні; кожна — 1..SMOKE_TURNS ходів, до п'яти клітинок без стін і країв
  const thrown = s.log.filter((e) => e.type === 'smoke').length - s.log.filter((e) => e.type === 'smoke_end').length;
  if ((s.smoke?.length ?? 0) !== thrown) bad.push('хмар ' + (s.smoke?.length ?? 0) + ', кинуто й не розвіяно ' + thrown);
  for (const c of s.smoke ?? [])
    if (c.left < 1 || c.left > SMOKE_TURNS || c.cells.length > 5 || c.cells.some((p) => !isInside(s.map, p) || s.map.blocked.has(key(p))))
      bad.push('хмара ' + JSON.stringify(c));
  if (s.smoke?.length === 0) bad.push('порожній перелік хмар');
  // ADR-0366 п. 12: «Жайвори» — запущені й не згаслі; кожен — 1..SKYLARK_TURNS ходів, над клітинкою поля без стіни
  // ADR-0379 п. 13: і знаки демонів (запис сторони демонів гасне подією rift_sight_end)
  const ups = ['skylark', 'rift_sight'];
  const ends = ['skylark_end', 'rift_sight_end'];
  const up = s.log.filter((e) => ups.includes(e.type)).length - s.log.filter((e) => ends.includes(e.type)).length;
  if ((s.skylarks?.length ?? 0) !== up) bad.push('«Жайворів» ' + (s.skylarks?.length ?? 0) + ', запущено й не згасло ' + up);
  for (const k of s.skylarks ?? [])
    if (k.left < 1 || k.left > SKYLARK_TURNS || !isInside(s.map, k.pos) || s.map.blocked.has(key(k.pos)) || sideOf.get(k.by) !== k.side)
      bad.push('«Жайвір» ' + JSON.stringify(k));
  if (s.skylarks?.length === 0) bad.push('порожній перелік «Жайворів»');
  // ADR-0368 п. 16–21: міни — пущені, що не вибухнули й не знищені; кожна — на прохідній клітинці, не під живим ворогом
  // того, хто пустив (там вона вже вибухнула б), і не дві своєї сторони на клітинці
  const count = (hit: (e: GameEvent) => boolean): number => s.log.filter(hit).length;
  const laid = count((e) => e.type === 'mole') - count((e) => e.type === 'mole_lost' || (e.type === 'grenade' && e.mine === true));
  const moles = (s.traps ?? []).filter((t) => t.kind === 'mole').length;
  if (moles !== laid) bad.push('мін ' + moles + ', за журналом ' + laid);
  if (new Set(s.traps?.map((m) => m.side + key(m.pos))).size !== (s.traps?.length ?? 0)) bad.push('дві міни сторони на клітинці');
  for (const m of s.traps ?? []) {
    const on = unitAt(s, m.pos);
    if (
      !isInside(s.map, m.pos) ||
      isImpassable(s.map, m.pos) ||
      (m.kind === 'rift' ? 'alien' : sideOf.get(m.by)) !== m.side ||
      (on !== undefined && on.side !== m.side && !(s.answers && m.kind === 'mole' && (on.kind === 'swarm' || on.kind === 'eye'))) // ADR-0379 п. 12
    )
      bad.push('міна ' + JSON.stringify(m));
  }
  if (s.traps?.length === 0) bad.push('порожній перелік мін');
  // ADR-0368 п. 27, 31, 33: «Пастка Розриву» зникає лише від вибуху в її хресті чи пострілу; зниклу помічену журнал назвав
  // (спрацювала чи знято), помічена на полі — рівно з однією подією помічання, непоміченої журнал не називає
  for (const c of riftsOf.get(s) ?? []) {
    const here = (p: Vec2): boolean => key(p) === key(c);
    const t = s.traps?.find((x) => x.kind === 'rift' && here(x.pos));
    const sprung = count((e) => e.type === 'grenade' && e.trap === true && here(e.center));
    const [seen, cleared] = [count((e) => e.type === 'trap_seen' && here(e.pos)), count((e) => e.type === 'trap_cleared' && here(e.pos))];
    const near = s.log.some((e) => e.type === 'grenade' && Math.abs(e.center.x - c.x) + Math.abs(e.center.y - c.y) <= 1);
    const ok = t
      ? sprung + cleared === 0 && seen === (t.seen ? 1 : 0)
      : sprung + cleared <= 1 && seen <= 1 && cleared <= seen && (seen === 0 || sprung + cleared === 1) && (near || cleared === 1);
    if (!ok) bad.push('пастка ' + JSON.stringify([c, t, sprung, seen, cleared, near]));
  }
  // п29.9: заглушені — лише голем і трутні сторони, що не ходить, і лише ті, кого називала подія jam
  for (const u of all(s)) {
    if (u.jammed && (u.side === s.activeSide || u.kind === undefined || !JAM_KINDS.includes(u.kind)))
      bad.push(u.id + ': заглушений ' + u.kind + ' у хід своєї сторони');
    const jams = s.log.filter((e) => e.type === 'jam' && e.targets.includes(u.id)).length;
    if (s.log.filter((e) => e.type === 'jammed' && e.unitId === u.id).length > jams) bad.push(u.id + ': пропуск ходу без глушника');
    if (u.jammed && jams === 0) bad.push(u.id + ': позначка без глушника');
  }
  // п29.8 (ADR-0242): снарядів «Грому» не більше боєзапасу зброї; лічильник ⇔ події снаряда юніта
  for (const u of all(s)) {
    const n = s.log.filter((e) => e.type === 'grenade' && e.shell === true && e.unitId === u.id).length;
    if (n !== (u.shells ?? 0) || n > (u.weapon.launcher?.ammo ?? 0)) bad.push(u.id + ': снарядів ' + n + ', лічильник ' + u.shells);
  }
  const byIdAll = new Map(all(s).map((u) => [u.id, u]));
  // п29.5 (аудит PR #614): друга стадія боса — не більше одного разу на юніт
  const staged = s.log.flatMap((e) => (e.type === 'boss_stage' ? [e.unitId] : []));
  if (new Set(staged).size !== staged.length) bad.push('друга стадія двічі: ' + staged.join(','));
  // Т.299 (279 ж, ADR-0239): щит Вартового — лише після його другої стадії і поки живий хоч один вузол щита
  const stagedAt = (id: string, i: number): boolean => s.log.some((e, k) => k < i && e.type === 'boss_stage' && e.unitId === id);
  const nodesAt = (i: number): boolean =>
    all(s).some((u) => u.node === true && !s.log.some((e, k) => k < i && e.type === 'death' && e.unitId === u.id));
  for (const [i, e] of s.log.entries())
    if (e.type === 'boss_shield' && (byIdAll.get(e.unitId)?.kind !== 'warden' || !stagedAt(e.unitId, i) || !nodesAt(i)))
      bad.push(e.unitId + ': щит без другої стадії чи без живого вузла (подія ' + i + ')');
  for (const [i, e] of s.log.entries()) {
    if (e.type === 'move' || e.type === 'blink') pos.set(e.unitId, e.to); // стрибок Мерехтуна — теж зміна клітинки
    // п29.8: струмінь — від клітинки «Гейзера» по прямій, не довше струменя (`jet.range`); уражені — лише на його клітинках
    if (e.type === 'jet') {
      const from = pos.get(e.unitId)!;
      const d = { x: Math.sign(e.cells[0].x - from.x), y: Math.sign(e.cells[0].y - from.y) };
      const line = e.cells.every((c, k) => c.x === from.x + d.x * (k + 1) && c.y === from.y + d.y * (k + 1));
      const reach = byId.get(e.unitId)!.weapon.jet!.range;
      if (!line || e.cells.length > reach) bad.push(e.unitId + ': струмінь не по лінії ' + JSON.stringify(e.cells));
      // аудит PR #617: жодна клітинка — не стіна; коротший за свою довжину — далі стіна, край мапи чи стик двох стін по діагоналі
      const wall = (c: Vec2): boolean => !isInside(s.map, c) || s.map.blocked.has(key(c));
      if (e.cells.some(wall)) bad.push(e.unitId + ': струмінь у стіні');
      const last = e.cells[e.cells.length - 1];
      const next = { x: last.x + d.x, y: last.y + d.y };
      const corner = d.x !== 0 && d.y !== 0 && wall({ x: next.x, y: last.y }) && wall({ x: last.x, y: next.y });
      if (e.cells.length < reach && !wall(next) && !corner) bad.push(e.unitId + ': струмінь обірвався без стіни');
      if (e.hits.some((h) => !e.cells.some((c) => key(c) === key(pos.get(h.unitId)!)))) bad.push(e.unitId + ': струмінь поза клітинками');
    }
    if (e.type === 'charge') {
      if (!((byId.get(e.targetId)!.armor ?? 0) > 0)) bad.push(e.shooterId + ': заряд по цілі без броні');
      pierce = { shooterId: e.shooterId, targetId: e.targetId };
      continue;
    }
    // п29.3: «Оберіг» (ward_hit) і розкриття привида (unveil) — теж між зарядом і пострілом
    if (
      e.type !== 'shot' &&
      e.type !== 'death' &&
      e.type !== 'shield' &&
      e.type !== 'ward_hit' &&
      e.type !== 'unveil' &&
      e.type !== 'boss_shield' && // п29.5: щит Вартового — перед подією шкоди,
      e.type !== 'boss_stage' // друга стадія — між пострілами черги
    )
      pierce = null;
    if (e.type !== 'shot') continue;
    const sh = byId.get(e.shooterId)!;
    const tg = byId.get(e.targetId)!;
    if (sh.kind === 'caster') bad.push(sh.id + ': заклинач стріляє'); // п29.3 (аудит PR #612): і з дозору
    if (!weaponHasMode(sh.weapon, e.mode)) bad.push(sh.id + ': режим ' + e.mode + ' не зброї «' + sh.weapon.name + '»');
    if (distance(pos.get(sh.id)!, pos.get(tg.id)!) > sh.weapon.range) bad.push(sh.id + ': постріл далі дальності ' + sh.weapon.range);
    if (pierce !== null && pierce.left === undefined) pierce.left = sh.weapon.modes[e.mode].shots;
    const pierced = pierce !== null && pierce.shooterId === sh.id && pierce.targetId === tg.id && (pierce.left ?? 0) > 0;
    if (pierce !== null) pierce.left = (pierce.left ?? 0) - 1;
    if (!e.hit) continue;
    // precise_shot стоїть перед shot; при вбивстві між ними — death; п18.6: між ними може бути charge
    // п22.5: між ними — і «Щит» цілі (тоді шкода 0)
    let j = i - 1;
    let shielded = false;
    let warded = 0; // п29.3 (ADR-0237 п. 5): «Оберіг» поглинув частину шкоди
    while (
      s.log[j]?.type === 'death' ||
      s.log[j]?.type === 'charge' ||
      s.log[j]?.type === 'shield' ||
      s.log[j]?.type === 'ward_hit' ||
      s.log[j]?.type === 'unveil' ||
      s.log[j]?.type === 'boss_shield'
    ) {
      const x = s.log[j];
      if ((x.type === 'shield' || x.type === 'boss_shield') && x.unitId === tg.id) shielded = true; // п29.5: щит Вартового — шкода 0
      if (x.type === 'ward_hit' && x.unitId === tg.id) warded += x.absorbed;
      j--;
    }
    const prev = s.log[j];
    // Т.299 (279 ж): влучання у Вартового другої стадії, поки живий вузол, — лише через щит (шкода 0)
    if (!shielded && tg.kind === 'warden' && stagedAt(tg.id, j + 1) && nodesAt(j + 1))
      bad.push(tg.id + ': влучання без щита на другій стадії з живим вузлом');
    if (shielded) {
      if (e.damage !== 0) bad.push(tg.id + ': щит, а шкода ' + e.damage);
      continue;
    }
    const m = prev !== undefined && prev.type === 'precise_shot' && prev.shooterId === sh.id ? PRECISE_DAMAGE_MULT : 1;
    const armor = pierced ? 0 : (tg.armor ?? 0);
    const lo = Math.max(1, Math.floor(sh.weapon.damage[0] * m) - armor);
    const hi = Math.max(1, Math.floor(sh.weapon.damage[1] * m) - armor);
    if (e.damage + warded < lo || e.damage + warded > hi)
      bad.push(tg.id + ': шкода ' + e.damage + ' поза ' + lo + '–' + hi + ' (броня ' + armor + ')');
  }
  return bad;
}

// Виконати дію. «go» і «bot» відмовляти не мають права: шлях від findPath у межах
// AP рух приймає завжди, боти не роблять недозволених ходів. Решта дій або
// виконується, або відмовляє, нічого не змінивши — ні стан, ні позицію rng.
function act(s: GameState, a: Act, check: boolean): void {
  const pick = (first: Unit[], i: number): Unit => (i < first.length ? first[i] : s.units[i % s.units.length]);
  const u = pick(
    s.units.filter((x) => x.alive && x.side === s.activeSide),
    a.u
  );
  const v = pick(
    s.units.filter((x) => x.alive && x.side !== u.side),
    a.v
  );
  const cell = { x: a.x, y: a.y };
  // п29.8: снаряд і струмінь — частіше від бійця з такою зброєю (живий, своєї черги), інакше — від u (відмова)
  const holder = (has: (w: Unit['weapon']) => boolean): Unit | undefined =>
    a.v % 2 === 0 ? s.units.find((x) => x.alive && x.side === s.activeSide && has(x.weapon)) : undefined;
  if (a.t === 'bot') {
    if (s.activeSide === 'alien')
      aiStep(s, s.answers ? s.evacZone : undefined); // ADR-0379: знак — лише з ціллю наступу
    else botTurn(s, undefined, a.v % 2 === 1); // п18.6 (ADR-0158): непарне v — бот тримає позицію в дозорі
    return;
  }
  if (a.t === 'go') {
    if (!u.alive || u.side !== s.activeSide || u.kind === 'queen' || u.anchor === true) return; // п29.5: матка нерухома; Т.299: вузол щита — теж
    const goal = { x: (a.x + s.map.width) % s.map.width, y: (a.y + s.map.height) % s.map.height };
    const path = findPath(s, u.pos, goal);
    if (check) expect(path?.length ?? null, 'A* проти пошуку в ширину').toBe(bfs(s, u.pos, goal));
    if (path) moveUnit(s, u.id, path.slice(0, u.ap));
    return;
  }
  const before = check ? snap(s) : '';
  try {
    if (a.t === 'step') moveUnit(s, u.id, [{ x: u.pos.x + DIRS[a.v % 4].x, y: u.pos.y + DIRS[a.v % 4].y }]);
    else if (a.t === 'shoot') resolveAttack(s, u.id, v.id, a.m);
    else if (a.t === 'watch') setOverwatch(s, u.id);
    else if (a.t === 'grenade') throwGrenade(s, u.id, cell);
    else if (a.t === 'launch') launchShell(s, (holder((w) => w.launcher !== undefined) ?? u).id, cell);
    else if (a.t === 'jet')
      steamJet(s, (holder((w) => w.jet !== undefined) ?? u).id, { x: (((a.x % 3) + 3) % 3) - 1, y: (((a.y % 3) + 3) % 3) - 1 });
    else if (a.t === 'smoke') throwSmoke(s, u.id, cell);
    else if (a.t === 'jam') useJammer(s, u.id);
    else if (a.t === 'skylark') launchSkylark(s, u.id, cell);
    else if (a.t === 'mole') launchMole(s, u.id, cell);
    else if (a.t === 'trap') shootTrap(s, u.id, cell, a.m);
    else if (a.t === 'sight') shootRiftSight(s, u.id, cell, a.m);
    else if (a.t === 'heal') useMedkit(s, u.id, a.v % 2 === 0 ? u.id : v.id);
    else if (a.t === 'evac') evacuate(s, u.id);
    else if (a.t === 'dash') useDash(s, u.id);
    else if (a.t === 'stim')
      useStim(s, u.id); // п22.5
    else if (a.t === 'precise') preciseShot(s, u.id, v.id);
    else if (a.t === 'aid')
      fieldAid(
        s,
        u.id,
        pick(
          s.units.filter((x) => x.alive && x.side === u.side),
          a.v
        ).id
      );
    else if (a.t === 'ward')
      castRoleWard(
        s,
        u.id,
        pick(
          s.units.filter((x) => x.alive && x.side === u.side),
          a.v
        ).id
      );
    else endTurn(s);
  } catch (e) {
    if ((e as Error).constructor !== Error && !(e instanceof RuleError)) throw e; // TypeError тощо — дефект, а не відмова (RuleError — відмова, п55.4в)
    if (check) expect(snap(s), 'відмова змінила стан: ' + a.t).toBe(before);
  }
}

function play(
  arena: Arena,
  acts: Act[],
  check: boolean,
  roles?: readonly BattleRole[],
  aim: (s: GameState, a: Act) => Act = (_, a) => a,
  prepare: (s: GameState) => void = () => undefined
): GameState {
  const s = build(arena, roles);
  prepare(s);
  const ids = all(s)
    .map((u) => u.id)
    .sort()
    .join();
  for (const raw of acts) {
    const a = aim(s, raw);
    act(s, a, check);
    if (check) expect(broken(s, ids), 'після дії ' + JSON.stringify(a)).toEqual([]);
  }
  return s;
}

// ADR-0368: дії арени з мінами — «Кріт» летить на клітинку поруч із ворогом, «go» — на чужу міну (коли вони є)
function towardMines(s: GameState, a: Act): Act {
  const cells: Vec2[] = [];
  if (a.t === 'go') cells.push(...(s.traps ?? []).filter((m) => m.side !== s.activeSide).map((m) => m.pos));
  if (a.t === 'mole' || (a.t === 'skylark' && s.answers))
    for (const f of s.units)
      if (f.alive && f.side !== s.activeSide) for (const d of DIRS) cells.push({ x: f.pos.x + d.x, y: f.pos.y + d.y });
  if (a.t === 'trap') cells.push(...(s.traps ?? []).filter((m) => m.seen).map((m) => m.pos));
  if (a.t === 'sight') cells.push(...(s.skylarks ?? []).filter((l) => l.side === 'alien').map((l) => l.pos));
  return cells.length === 0 ? a : { ...a, ...cells[(a.x * 9 + a.y) % cells.length] };
}

// ADR-0368: до шести «Пасток Розриву» на вільних прохідних клітинках арени (за сідом)
function layRifts(s: GameState): void {
  const cells: Vec2[] = [];
  for (let y = 0; y < s.map.height; y++)
    for (let x = 0; x < s.map.width; x++) if (!isImpassable(s.map, { x, y }) && !unitAt(s, { x, y })) cells.push({ x, y });
  const rng = mulberry32((s.rng as StatefulRng).state ^ 0x51f7);
  const spots = Array.from({ length: 6 }, () => cells.splice(Math.floor(rng() * cells.length), 1)).flat();
  if (spots.length === 0) return;
  riftsOf.set(s, spots);
  s.traps = spots.map((pos) => ({ kind: 'rift', pos, side: 'alien', by: RIFT_TRAP_ID }));
}

// ADR-0381 п. 19: робот — останнім на найближчій вільній клітинці; де такої немає, арена грає без нього. Ушкоджений зі старту:
// гине й у короткому бою, а «Польову допомогу» відмовлено саме роботові, а не цілому юнітові.
const HURT_ROBOT_HP = 5;
function addRobot(s: GameState): void {
  try {
    landRobot(s);
  } catch {
    return;
  }
  const robot = s.units.at(-1)!;
  robot.hp = HURT_ROBOT_HP;
  startOf.set(s, new Map([...startOf.get(s)!, [robot.id, { ...robot.pos }]]));
}
// Кожна друга дія ходу загону — робота: він останній серед живих своєї сторони. Бот загону робота ще не веде (ADR-0381 п. 32) —
// «bot» тут лише за ворогів; частина ходів робота — до зони висадки.
function byRobot(s: GameState, raw: Act): Act {
  const a: Act = raw.t === 'bot' && s.activeSide === 'player' ? { ...raw, t: 'go' } : raw;
  const own = s.units.filter((u) => u.alive && u.side === s.activeSide);
  const robot = own.at(-1);
  if (a.u % 2 === 0 || !robot?.robot) return a;
  const mine: Act = { ...a, u: own.length - 1 };
  if (a.v > 1) return mine;
  const zone = s.evacZone!;
  return zone.some((c) => key(c) === key(robot.pos)) ? { ...mine, t: 'evac' } : { ...mine, t: 'go', ...zone[a.x % zone.length] };
}

describe('property: бій на випадковому бойовищі', () => {
  it('жодна послідовність дій не ламає стан бою; відмова нічого не змінює; та сама послідовність дає той самий бій', async () => {
    await fc.assert(
      fc.property(arenaArb, fc.array(actArb, { maxLength: 60, size: 'max' }), (arena, acts) => {
        const first = play(arena, acts, true);
        expect(snap(play(arena, acts, false))).toBe(snap(first)); // детермінізм, ADR-0003
      }),
      RUN
    );
  });

  it('findPath: шлях складається з дозволених кроків, веде до цілі і найкоротший; невидимий юніт його не змінює (ADR-0081)', async () => {
    await fc.assert(
      fc.property(arenaArb, fc.nat(80), (arena, goalCell) => {
        const s = build(arena);
        const start = s.units[0].pos;
        const goal = { x: goalCell % arena.w, y: Math.floor(goalCell / arena.w) % arena.h };
        const seen = computeVisibleCells(s, start, s.units[0].side);
        // п29.3 (ADR-0237 п. 4): невидимий привид іншої сторони планувальнику не відомий
        const known = (u: Unit): boolean => seen.has(key(u.pos)) && !hiddenFrom(s, u, s.units[0].side);
        const path = findPath(s, start, goal, 2000, seen);
        expect(path?.length ?? null).toBe(bfs(s, start, goal, known));
        let prev = start;
        for (const step of path ?? []) {
          expect(Math.abs(step.x - prev.x) + Math.abs(step.y - prev.y)).toBe(1);
          expect(isInside(s.map, step) && !isImpassable(s.map, step)).toBe(true);
          prev = step;
        }
        if (path && path.length > 0) expect(prev).toEqual(goal);
        // без невидимих юнітів на полі шлях той самий: планувальник про них не знає
        const cleared = { ...s, units: s.units.filter(known) };
        expect(findPath(cleared, start, goal)).toEqual(path);
      }),
      RUN
    );
  });

  it('туман: спостерігач бачить свою клітинку; прибрана стіна огляду не зменшує; лінія вогню однакова в обидва боки', async () => {
    await fc.assert(
      fc.property(arenaArb, fc.nat(80), (arena, n) => {
        const s = build(arena);
        const from = s.units[0].pos;
        const seen = computeVisibleCells(s, from, s.units[0].side);
        expect(seen.has(key(from))).toBe(true);
        // п17.4: монотонність за рельєфом — лише з глядачем на полі: прибрана стіна може відкрити
        // ворога, а він закриває клітинки за собою (ADR-0151)
        const walls = [...s.map.blocked];
        const alone = { ...s, units: [s.units[0]] };
        const opened = { ...alone, map: { ...s.map, blocked: new Set(walls.filter((_, i) => i !== n % (walls.length || 1))) } };
        const wider = computeVisibleCells(opened, from, s.units[0].side);
        const base = computeVisibleCells(alone, from, s.units[0].side);
        expect([...base].filter((c) => !wider.has(c))).toEqual([]);
        // п20.2 (ADR-0165 п. 3): низькі перешкоди огляду не закривають — без них видно те саме
        expect(computeVisibleCells({ ...alone, map: { ...s.map, low: undefined } }, from, s.units[0].side)).toEqual(base);
        // Т.18 (ADR-0087): хто бачить клітинку, того з неї видно — для кожної пари клітинок поля
        const cells: Vec2[] = [];
        for (let x = 0; x < s.map.width; x++) for (let y = 0; y < s.map.height; y++) cells.push({ x, y });
        const oneWay = cells.flatMap((a) =>
          cells.filter((b) => hasLineOfSight(s, a, b, 'player') !== hasLineOfSight(s, b, a, 'player')).map((b) => key(a) + '→' + key(b))
        );
        expect(oneWay).toEqual([]);
        for (const c of cells) expect(computeVisibleCells(s, c, s.units[0].side).has(key(from))).toBe(seen.has(key(c)));
      }),
      RUN
    );
  }, 30_000); // Т.299: з вузлом щита в генераторі під покриттям у CI — понад типові 5 с (локально ≈ 1,5 с)

  // п29.9 (ADR-0243): хмара «Димової шашки» огляд лише забирає (з глядачем на полі — монотонно), лінія з нею
  // симетрична, а клітинку в хмарі видно лише впритул.
  it('хмара: огляд лише меншає, лінія симетрична, клітинку в хмарі видно лише впритул', async () => {
    await fc.assert(
      fc.property(arenaArb, fc.nat(80), (arena, n) => {
        const s = build(arena);
        const alone = { ...s, units: [s.units[0]] };
        const from = s.units[0].pos;
        const base = computeVisibleCells(alone, from, s.units[0].side);
        const center = { x: n % arena.w, y: Math.floor(n / arena.w) % arena.h };
        const cells = [center, { x: center.x + 1, y: center.y }, { x: center.x, y: center.y + 1 }].filter(
          (c) => isInside(s.map, c) && !s.map.blocked.has(key(c))
        );
        const smoky = { ...alone, smoke: [{ cells, left: SMOKE_TURNS, side: 'player' as const }] };
        const less = computeVisibleCells(smoky, from, s.units[0].side);
        expect([...less].filter((c) => !base.has(c))).toEqual([]);
        for (const c of cells) if (distance(c, from) > 1) expect(less.has(key(c)), 'клітинка в хмарі видна здалеку ' + key(c)).toBe(false);
        expect(smokeCells(smoky)?.size ?? 0).toBe(new Set(cells.map(key)).size);
        const all2: Vec2[] = [];
        for (let x = 0; x < s.map.width; x++) for (let y = 0; y < s.map.height; y++) all2.push({ x, y });
        const oneWay = all2.flatMap((a) =>
          all2
            .filter((b) => hasLineOfSight(smoky, a, b, 'player') !== hasLineOfSight(smoky, b, a, 'player'))
            .map((b) => key(a) + '→' + key(b))
        );
        expect(oneWay).toEqual([]);
      }),
      RUN
    );
  });

  // п17.4 (ADR-0151): туман сторони не залежить від юнітів, яких вона не бачить (ADR-0081), а кожен
  // видимий їй ворог закриває огляд усім її юнітам; невидимих стороні юнітів прибирають по одному.
  it('туман із блокуванням: невидимий стороні юніт не змінює її туману; видимий ворог — закривач', async () => {
    await fc.assert(
      fc.property(arenaArb, (arena) => {
        const s = build(arena);
        for (const side of ['player', 'alien'] as const) {
          const vis = [...sideVisibleCells(s, side)].sort();
          const seen = seenEnemies(s, side).map((u) => u.id);
          const blockers = sightBlockers(s, side);
          for (const u of s.units) if (u.alive && (u.side === side || seen.includes(u.id))) expect(blockers.has(key(u.pos))).toBe(true);
          for (const e of seenEnemies(s, side)) expect(vis).toContain(key(e.pos));
          for (const e of s.units) {
            if (!e.alive || e.side === side || seen.includes(e.id)) continue;
            expect(blockers.has(key(e.pos))).toBe(false);
            const without = { ...s, units: s.units.filter((u) => u !== e) };
            expect([...sideVisibleCells(without, side)].sort()).toEqual(vis);
            expect(seenEnemies(without, side).map((u) => u.id)).toEqual(seen);
          }
        }
      }),
      RUN
    );
  });

  // #649 (282 (г)): у загальному property успішних снарядів ≈ 12 і струменів ≈ 28 на 150 боїв — тут у кожного оперативника
  // «Грім» чи «Гейзер», а дія пробує всі клітинки (напрямки), поки хоч одна не пройде: успіх — інваріанти `broken`, невдала спроба
  // не змінює стан; лічильники — запобіжник від того, що генератор перестане доходити до снарядів і струменів
  it('арена з «Громом» і «Гейзером» у кожного: снаряди й струмені трапляються часто, інваріанти і відмова — як у загальному property', async () => {
    let shells = 0;
    let jets = 0;
    const heavyAct = fc.record({
      t: fc.constantFrom('launch', 'jet', 'launch', 'jet', 'go', 'end', 'bot', 'shoot'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.nat(80),
      y: fc.nat(80),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    await fc.assert(
      fc.property(arenaArb, fc.array(heavyAct, { maxLength: 40, size: 'max' }), (arena, acts) => {
        const s = build(arena);
        let n = 0;
        for (const u of s.units) {
          if (u.side !== 'player') continue;
          const mods = n % 2 === 0 ? (['mag', 'long-barrel', 'scope'] as const) : (['long-barrel'] as const);
          u.weapon = weaponWith(HEAVY_WEAPONS[n % 2], mods[Math.floor((n + arena.seed) / 2) % mods.length]);
          n++;
        }
        const ids = all(s)
          .map((u) => u.id)
          .sort()
          .join();
        for (const a of acts) {
          if (a.t === 'launch' || a.t === 'jet') {
            const who = s.units.find((x) => x.alive && x.side === s.activeSide && (a.t === 'launch' ? x.weapon.launcher : x.weapon.jet));
            if (who !== undefined) {
              const cells = s.map.width * s.map.height;
              const tries = a.t === 'launch' ? cells : 8;
              for (let k = 0; k < tries; k++) {
                const before = snap(s);
                try {
                  if (a.t === 'launch') {
                    const c = (a.x + k) % cells;
                    launchShell(s, who.id, { x: c % s.map.width, y: Math.floor(c / s.map.width) });
                    shells++;
                  } else {
                    const d = DIRS8[(a.x + k) % 8];
                    steamJet(s, who.id, d);
                    jets++;
                  }
                  break; // успіх — одна дія за хід
                } catch (e) {
                  if ((e as Error).constructor !== Error && !(e instanceof RuleError)) throw e;
                  expect(snap(s), 'відмова змінила стан: ' + a.t).toBe(before);
                }
              }
            }
          } else {
            act(s, { ...a, x: a.x % 9, y: a.y % 9 }, true);
          }
          expect(broken(s, ids), 'після дії ' + JSON.stringify(a)).toEqual([]);
        }
      }),
      RUN
    );
    expect(shells, 'успішних снарядів «Грому» на 150 боях').toBeGreaterThanOrEqual(SHELLS_MIN);
    expect(jets, 'успішних струменів «Гейзера» на 150 боях').toBeGreaterThanOrEqual(JETS_MIN);
  });

  // #649 (286 (в)): щит Вартового — 3 бої зі 150 у загальному property; тут Вартовий у кожному бою (спот 63–69 на місці
  // ворога), боти й постріли — до 80 дій — оракул `broken` (влучання без щита на другій стадії з живим вузлом, щит — шкода 0)
  // працює не вакуально: подій `boss_shield` має бути помітно
  it('арена з Вартовим у кожному бою: щит спрацьовує часто, оракул щита не порушено', async () => {
    let shields = 0;
    const wardenArena = arenaArb.map((a) => ({ ...a, spots: a.spots.map((sp, i) => (i === 1 ? 63 + (sp % 7) : sp)) }));
    const botAct = fc.record({
      t: fc.constantFrom('bot', 'bot', 'bot', 'end', 'go', 'shoot'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.integer({ min: 0, max: 9 }),
      y: fc.integer({ min: 0, max: 9 }),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    await fc.assert(
      fc.property(wardenArena, fc.array(botAct, { minLength: 20, maxLength: 80, size: 'max' }), (arena, acts) => {
        const s = play(arena, acts as Act[], true);
        expect(
          all(s).some((u) => u.kind === 'warden'),
          'Вартовий у бою'
        ).toBe(true);
        shields += s.log.filter((e) => e.type === 'boss_shield').length;
      }),
      RUN
    );
    expect(shields, 'подій щита Вартового на 150 боях').toBeGreaterThanOrEqual(SHIELDS_MIN);
  });

  // п73.2 (ADR-0340 п. 3, аудит PR #1195): рунник — в окремій арені (загальний property — з трьома ролями, як був): кожен
  // оперативник ставить «Оберіг», оракул «залишок = поставлене − поглинуте» працює не вакуально
  it('арена з рунниками: «Оберіг» ставиться й поглинає, оракул залишку не порушено; той самий бій — двічі', async () => {
    let wards = 0;
    let absorbed = 0;
    const wardAct = fc.record({
      t: fc.constantFrom<Act['t']>('ward', 'ward', 'bot', 'end', 'go', 'shoot', 'grenade', 'jet', 'evac'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.integer({ min: 0, max: 9 }),
      y: fc.integer({ min: 0, max: 9 }),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    await fc.assert(
      fc.property(arenaArb, fc.array(wardAct, { minLength: 10, maxLength: 50, size: 'max' }), (arena, acts) => {
        const s = play(arena, acts, true, ['runesmith']);
        expect(snap(play(arena, acts, false, ['runesmith']))).toBe(snap(s));
        const own = new Set(all(s).flatMap((u) => (u.side === 'player' ? [u.id] : [])));
        wards += s.log.filter((e) => e.type === 'ward' && own.has(e.unitId)).length;
        absorbed += s.log.filter((e) => e.type === 'ward_hit' && own.has(e.unitId)).length;
      }),
      RUN
    );
    expect(wards, '«Оберегів» рунників на 150 боях').toBeGreaterThanOrEqual(WARDS_MIN);
    expect(absorbed, 'влучань в «Оберіг» рунника на 150 боях').toBeGreaterThanOrEqual(WARD_HITS_MIN);
  });

  // ADR-0368: у загальному property міна трапляється рідко — тут її пускають і ходять часто (з повтором: той самий бій двічі)
  it('арена з мінами: міни вибухають, гинуть від чужих вибухів і лежать; інваріанти не порушено; той самий бій — двічі', async () => {
    const n = { mole: 0, mine: 0, mole_lost: 0 };
    const mineAct = fc.record({
      t: fc.constantFrom<Act['t']>('mole', 'mole', 'go', 'go', 'go', 'bot', 'end', 'grenade', 'evac'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.integer({ min: 0, max: 8 }),
      y: fc.integer({ min: 0, max: 8 }),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    await fc.assert(
      fc.property(arenaArb, fc.array(mineAct, { minLength: 10, maxLength: 50, size: 'max' }), (arena, acts) => {
        const s = play(arena, acts, true, ROLES, towardMines);
        expect(snap(play(arena, acts, false, ROLES, towardMines))).toBe(snap(s));
        for (const e of s.log) {
          if (e.type === 'mole' || e.type === 'mole_lost') n[e.type]++;
          if (e.type === 'grenade' && e.mine) n.mine++;
        }
      }),
      RUN
    );
    expect([n.mole >= MOLES_MIN, n.mine >= MINES_MIN, n.mole_lost >= MOLES_LOST_MIN], JSON.stringify(n)).toEqual([true, true, true]);
  });

  // ADR-0368 (п83.3): шість «Пасток Розриву» в кожній арені — кроки, постріли, гранати, міни, «Жайвір» і боти серед них
  it('арена з пастками: спрацьовують, помічені, зняті пострілом і вибухом; інваріанти не порушено; той самий бій — двічі', async () => {
    const n = { trap: 0, trap_seen: 0, trap_cleared: 0, hidden: 0, shot: 0 };
    const riftAct = fc.record({
      t: fc.constantFrom<Act['t']>('go', 'go', 'go', 'trap', 'trap', 'step', 'bot', 'end', 'end', 'grenade', 'mole', 'skylark'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.integer({ min: 0, max: 8 }),
      y: fc.integer({ min: 0, max: 8 }),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    await fc.assert(
      fc.property(arenaArb, fc.array(riftAct, { minLength: 10, maxLength: 50, size: 'max' }), (arena, acts) => {
        const s = play(arena, acts, true, ROLES, towardMines, layRifts);
        expect(snap(play(arena, acts, false, ROLES, towardMines, layRifts))).toBe(snap(s));
        const named = new Set<string>();
        for (const e of s.log) {
          if (e.type === 'trap_seen' || e.type === 'trap_cleared') n[e.type]++;
          if (e.type === 'grenade' && e.trap) n.trap++;
          if (e.type === 'barrel_shot' && e.trap) n.shot++;
          if (e.type === 'trap_cleared') named.add(key(e.pos));
          if (e.type === 'grenade' && e.trap) named.add(key(e.center));
        }
        const left = new Set(s.traps?.map((t) => key(t.pos)));
        n.hidden += (riftsOf.get(s) ?? []).filter((c) => !left.has(key(c)) && !named.has(key(c))).length;
      }),
      RUN
    );
    expect(
      Object.entries(RIFTS_MIN).filter(([k, min]) => n[k as keyof typeof n] < min),
      JSON.stringify(n)
    ).toEqual([]);
  });

  // ADR-0379: вороги — лише Око, трутень і заклинач, відповіді ввімкнено, огляд 2 — щоб демони часто не бачили загону
  it('арена з відповідями демонів: апарати збито, знаки відкрито й знято, літун стоїть на міні; той самий бій — двічі', async () => {
    const n = { lark: 0, down: 0, sight: 0, cleared: 0, over: 0 };
    const answerAct = fc.record({
      t: fc.constantFrom<Act['t']>('bot', 'bot', 'bot', 'end', 'skylark', 'skylark', 'sight', 'mole', 'go'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.integer({ min: 0, max: 8 }),
      y: fc.integer({ min: 0, max: 8 }),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    const kinds = [3, 4, 7]; // місця Ока, трутня й заклинача в переліку типів `build` (сім клітинок на тип)
    const answerArena = arenaArb.map((a) => ({ ...a, spots: a.spots.map((p, i) => (i % 2 === 1 ? kinds[p % 3] * 7 + (p % 7) : p)) }));
    const on = (s: GameState): void => {
      s.answers = true;
      s.map = { ...s.map, vision: 2 };
    };
    await fc.assert(
      fc.property(answerArena, fc.array(answerAct, { minLength: 10, maxLength: 50, size: 'max' }), (arena, acts) => {
        const s = play(arena, acts, true, ROLES, towardMines, on);
        expect(snap(play(arena, acts, false, ROLES, towardMines, on))).toBe(snap(s));
        const opened = s.log.flatMap((e) => (e.type === 'rift_sight' ? [e.unitId] : []));
        expect(new Set(opened).size, 'знак — раз на заклинача за бій').toBe(opened.length);
        n.sight += opened.length;
        for (const e of s.log) {
          if (e.type === 'barrel_shot' && e.lark) n.lark++;
          if (e.type === 'skylark_end' && e.shot) n.down++;
          if (e.type === 'rift_sight_end' && e.shot) n.cleared++;
        }
        n.over += (s.traps ?? []).filter((t) => t.side === 'player' && unitAt(s, t.pos)?.side === 'alien').length;
      }),
      RUN
    );
    expect(
      Object.entries(ANSWERS_MIN).filter(([k, min]) => n[k as keyof typeof n] < min),
      JSON.stringify(n)
    ).toEqual([]);
  });

  it('арена з роботом: їздить, стріляє, гине й виходить; його не лікують і серед евакуйованих не лічать; той самий бій — двічі', async () => {
    const n = { move: 0, shot: 0, hit: 0, death: 0, out: 0 };
    const robotAct = fc.record({
      t: fc.constantFrom<Act['t']>('go', 'go', 'go', 'shoot', 'watch', 'evac', 'aid', 'ward', 'grenade', 'end', 'end', 'bot'),
      u: fc.nat(5),
      v: fc.nat(5),
      x: fc.integer({ min: 0, max: 8 }),
      y: fc.integer({ min: 0, max: 8 }),
      m: fc.constantFrom<ShotMode>('auto', 'snap', 'aimed'),
    });
    const roles: readonly BattleRole[] = ['medic', 'runesmith'];
    await fc.assert(
      fc.property(arenaArb, fc.array(robotAct, { minLength: 10, maxLength: 50, size: 'max' }), (arena, acts) => {
        const s = play(arena, acts, true, roles, byRobot, addRobot);
        expect(snap(play(arena, acts, false, roles, byRobot, addRobot))).toBe(snap(s));
        expect(s.evacuated?.some((u) => u.robot) ?? false, 'робот серед евакуйованих').toBe(false);
        for (const e of s.log) {
          if (e.type === 'move' && e.unitId === ROBOT_ID) n.move++;
          if (e.type === 'shot' && e.shooterId === ROBOT_ID) n.shot++;
          if (e.type === 'shot' && e.targetId === ROBOT_ID && e.hit) n.hit++;
          if (e.type === 'death' && e.unitId === ROBOT_ID) n.death++;
          if ((e.type === 'field_aid' || e.type === 'ward') && e.targetId === ROBOT_ID) throw new Error('робота лікують');
        }
        if (s.robotOut) n.out++;
        // HP лише меншає: робота ніщо не лагодить
        const taken = s.log.reduce((sum, e) => sum + (e.type === 'shot' && e.targetId === ROBOT_ID ? e.damage : 0), 0);
        const robot = all(s).find((u) => u.robot);
        if (robot) expect(robot.hp).toBeLessThanOrEqual(Math.max(0, HURT_ROBOT_HP - taken));
      }),
      RUN
    );
    expect(
      Object.entries(ROBOT_MIN).filter(([k, min]) => n[k as keyof typeof n] < min),
      JSON.stringify(n)
    ).toEqual([]);
  });

  // Т.18 (ADR-0087): найменший приклад знахідки Т.15. Лінія (2,0)→(0,1) проходить
  // через стіну (1,0), лінія (0,1)→(2,0) — повз неї. Лінія вогню чиста, якщо чиста
  // хоч в один бік, тож стріляють обидва.
  it('лінія вогню чиста, якщо чиста хоч в один бік: оперативник і демон стріляють одне в одного', () => {
    const s = build({ w: 5, h: 5, walls: [1], spots: [2, 5], seed: 0, low: [] }); // стіна (1,0), p0 у (2,0), a1 у (0,1)
    expect(hasLineOfSight(s, s.units[1].pos, s.units[0].pos, 'alien')).toBe(true);
    expect(hasLineOfSight(s, s.units[0].pos, s.units[1].pos, 'player')).toBe(true);
    expect(resolveAttack(s, 'p0', 'a1', 'snap').shots).toHaveLength(1);
    endTurn(s);
    expect(resolveAttack(s, 'a1', 'p0', 'snap').shots).toHaveLength(1);
  });
});
