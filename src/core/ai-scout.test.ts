// src/core/ai-scout.test.ts — п26.3 (ADR-0215; ADR-0213 п. 12–13, EARS 4): розвідка «Авто» —
// вихід з тупика «розминулись» без «Позиції» і патруль «Позиції» після тихих ходів; бот партії
// (без scout) — як до п26.3.

import { describe, expect, it } from 'vitest';
import { createGame, distance, endTurn, makeUnit, OVERWATCH_AP_COST, type GameEvent, type GameState, type Unit, type Vec2 } from './combat';
import { makeTurret } from './assault';
import { autoBattle, botTurn, DemoSteps, PATROL_QUIET_TURNS, STUCK_TURNS, type HoldMode } from './ai-bot';
import { makeEnemy } from './enemies';
import { WEAPONS } from './weapons';
import { createGeoGame } from './geo';
import { REGION_IDS } from './regions';
import { createIncidentMission, makeSoldier } from './mission';
import type { IncidentsState } from './incidents';

const open = { width: 20, height: 20, blocked: new Set<string>() };
// ворог за оглядом (12): відстань 19 — бійця не видно жодній стороні
const far = (): Unit[] => [
  makeUnit({ id: 's1', side: 'player', pos: { x: 19, y: 19 } }),
  makeUnit({ id: 'a1', side: 'alien', pos: { x: 0, y: 0 } }),
];
const game = (extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState =>
  createGame({ map: open, units: far(), enemyZone: [{ x: 0, y: 0 }], evacZone: [{ x: 19, y: 19 }], ...extra });

// Свій хід бота і порожній хід ворога (ворог стоїть — його ШІ тут не перевіряємо).
function round(st: GameState, hold: HoldMode, scout: boolean): void {
  botTurn(st, undefined, hold, scout);
  endTurn(st);
}
const moves = (st: GameState): number => st.log.filter((e) => e.type === 'move' && e.unitId === 's1').length;

describe('п26.3: патруль «Позиції» (кандидат ADR-0213 п. 12 — 3 своїх ходи без контакту)', () => {
  it('перші 3 ходи — дозор на місці; 4-й — хід до зони ворогів з AP на дозор, далі дозор', () => {
    const st = game();
    for (let i = 0; i < PATROL_QUIET_TURNS; i++) round(st, 'cover', true);
    expect(moves(st)).toBe(0);
    expect(st.log.filter((e) => e.type === 'overwatch').length).toBe(PATROL_QUIET_TURNS);
    const before = { ...st.units[0].pos };
    botTurn(st, undefined, 'cover', true);
    const s1 = st.units[0];
    expect(moves(st)).toBeGreaterThan(0); // подія move — на кожну клітинку шляху
    expect(s1.pos.x + s1.pos.y).toBeLessThan(before.x + before.y); // ближче до (0, 0)
    expect(s1.overwatch).toBe(true); // AP на дозор лишено
    expect(s1.ap).toBeLessThan(OVERWATCH_AP_COST + 1);
  });

  it('без розвідки (бот партії) — дозор на місці щоходу, як до п26.3', () => {
    const st = game();
    for (let i = 0; i < 6; i++) round(st, 'cover', false);
    expect(moves(st)).toBe(0);
    expect(st.units[0].pos).toEqual({ x: 19, y: 19 });
  });

  it('штурм бази (homeZone) — патруля немає: дозор на місці й після 6 тихих ходів', () => {
    const st = game({ homeZone: [{ x: 19, y: 19 }] });
    for (let i = 0; i < 6; i++) round(st, 'cover', true);
    expect(moves(st)).toBe(0);
  });

  it('штурм з вимкненою «Позицією» — «Авто» як у місії: хід до зони ворогів', () => {
    const st = game({ homeZone: [{ x: 19, y: 19 }] });
    round(st, false, true);
    expect(moves(st)).toBeGreaterThan(0);
    const old = game({ homeZone: [{ x: 19, y: 19 }] });
    round(old, false, false); // бот партії у штурмі — дозор на місці (ADR-0212 п. 1)
    expect(moves(old)).toBe(0);
  });
});

describe('п26.3: вихід з тупика «розминулись» без «Позиції»', () => {
  it('дійшов до зони ворогів і нікого не бачить — до зони висадки (без розвідки — лишається там)', () => {
    const near = (): Unit[] => [
      makeUnit({ id: 's1', side: 'player', pos: { x: 1, y: 1 } }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 19, y: 19 } }),
    ];
    const zones = { enemyZone: [{ x: 0, y: 0 }], evacZone: [{ x: 19, y: 18 }] };
    const st = createGame({ map: open, units: near(), ...zones });
    round(st, false, true);
    expect(st.units[0].pos.x + st.units[0].pos.y).toBeGreaterThan(2); // пішов від зони ворогів до зони висадки
    const old = createGame({ map: open, units: near(), ...zones });
    round(old, false, false);
    expect(old.units[0].pos.x + old.units[0].pos.y).toBeLessThanOrEqual(2); // як на main: кружляє біля зони ворогів
  });
});

// Голі бої, що на `main` стояли до межі 240 півходів (таблиця ADR-0214 «Контекст»): сід 11 без дозору,
// сід 122 у дозорі з укриттям; загроза 0, зачистка (якір прибрано), загін із трьох.
function naked(seed: number, kind: 'зачистка' | 'порятунок' = 'зачистка') {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [
      {
        id: 'i' + seed,
        type: kind === 'порятунок' ? 'порятунок' : 'якір',
        region: REGION_IDS[seed % 4],
        pos: { x: 0, y: 0 },
        spawnedAt: 0,
        expiresAt: 720,
      },
    ],
    nextId: seed + 1,
    day: 1,
  };
  const squad = Array.from({ length: 3 }, (_, i) => makeSoldier('s' + (i + 1), 'Боєць ' + (i + 1)));
  const m = createIncidentMission(geo, incidents, 'i' + seed, { squad, threat: 0 });
  if (kind === 'зачистка') {
    m.state.units = m.state.units.filter((u) => !u.anchor);
    delete m.state.objective;
    delete m.state.enemyZone;
  }
  return m.state;
}

describe('п26.3: голі бої тупиків main — «Авто» (DemoSteps) доводить до результату', () => {
  for (const [seed, hold] of [
    [11, false],
    [122, 'cover'],
  ] as const) {
    it(`сід ${seed}, «Позиція» ${hold ? 'увімкнена' : 'вимкнена'}`, () => {
      expect(autoBattle(naked(seed), 240, undefined, hold).outcome).toBe('триває'); // бот без розвідки — тупик, як на main
      const st = naked(seed);
      const drv = new DemoSteps(240, hold);
      for (let r = drv.step(st); !r.over; r = drv.step(st));
      expect(drv.halfTurnsDone).toBeLessThan(240);
      expect(['перемога', 'поразка']).toContain(autoBattle(naked(seed), 240, undefined, hold, true).outcome);
    });
  }
});

describe('п26.3 (аудит PR #583): «Порятунок» з «Позицією» — супровід цивільних, а не дозор у зоні евакуації', () => {
  // п37.2 (ADR-0273, 251 (б)): бійці більше не займають точку евакуації — і бот без розвідки з дозором доводить бій до кінця
  it('сід 1, загроза 0: бот партії з дозором і «Авто» з «Позицією» — результат до межі (до п37.2 бот — тупик)', () => {
    expect(autoBattle(naked(1, 'порятунок'), 240, undefined, 'cover').halfTurns).toBeLessThan(240);
    const st = naked(1, 'порятунок');
    const drv = new DemoSteps(240, 'cover');
    for (let r = drv.step(st); !r.over; r = drv.step(st));
    expect(drv.halfTurnsDone).toBeLessThan(240);
  });
});

describe("п26.3: DemoSteps з «Позицією» = autoBattle(…, 'cover', true) байт-у-байт", () => {
  for (const seed of [3, 122]) {
    it(`сід ${seed}`, () => {
      const a = naked(seed);
      const b = naked(seed);
      const res = autoBattle(a, 240, undefined, 'cover', true);
      const drv = new DemoSteps(240, 'cover');
      for (let r = drv.step(b); !r.over; r = drv.step(b));
      expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
      expect(drv.halfTurnsDone).toBe(res.halfTurns);
    });
  }
});

// ADR-0377 (#1376, #1398, #1402): два виходи бою, що стоїть, — понад STUCK_TURNS своїх ходів.
const at = (x: number, y: number): Vec2 => ({ x, y });
const own = (id: string, pos: Vec2, extra: Partial<Parameters<typeof makeUnit>[0]> = {}): Unit =>
  makeUnit({ id, side: 'player', pos, hp: 16, maxHp: 16, ...extra });

describe('ADR-0377 п. 5: пошук — тиша понад 12 своїх ходів', () => {
  // Два зали; маршрут розвідки (зона ворогів — зона висадки) весь у верхньому, засідник — у нижньому, вхід туди — справа.
  const W = 16;
  const wall = Array.from({ length: W - 1 }, (_, x) => x + ',4');
  const halls = { width: W, height: 9, blocked: new Set(wall) };
  const ambusher = (): Unit => {
    const a = makeEnemy('demon', 'a1', 0, at(1, 7));
    a.ambush = true;
    a.overwatch = true;
    return a;
  };
  const hall = (extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState =>
    createGame({
      map: halls,
      units: [own('s1', at(1, 1)), ambusher()],
      enemyZone: [at(13, 1)],
      evacZone: [at(1, 1)],
      cover: true,
      rng: () => 0, // кожен постріл — влучання
      ...extra,
    });
  const lower = (st: GameState): boolean => st.units[0].pos.y > 4;
  const rounds = (st: GameState, n: number, hold: HoldMode): void => Array.from({ length: n }).forEach(() => round(st, hold, true));

  for (const hold of ['cover', false] as const)
    it(`засідник осторонь маршруту, «Позиція» ${hold ? 'увімкнена' : 'вимкнена'}: загін знаходить його й бій закінчується`, () => {
      const st = hall();
      const early = hall();
      rounds(early, STUCK_TURNS + 1, hold);
      expect(lower(early)).toBe(false); // до порога — лише маршрут
      const r = autoBattle(st, 240, undefined, hold, true);
      expect(r.outcome).toBe('перемога');
      expect(r.halfTurns).toBeLessThan(60);
      const drv = new DemoSteps(240, hold); // «Авто» гравця — той самий бій
      const demo = hall();
      for (let i = drv.step(demo); !i.over; i = drv.step(demo));
      expect(JSON.stringify(demo.log)).toBe(JSON.stringify(st.log));
    });

  it('штурм бази з «Позицією»: 13 тихих ходів — дозор на місці, з 14-го — пошук із AP на дозор', () => {
    const st = hall({ homeZone: [at(1, 1)] });
    rounds(st, STUCK_TURNS + 1, 'cover');
    expect(st.units[0].pos).toEqual(at(1, 1));
    expect(st.log.some((e) => e.type === 'move' && e.unitId === 's1')).toBe(false);
    botTurn(st, undefined, 'cover', true);
    expect(st.units[0].pos).not.toEqual(at(1, 1));
    expect(st.units[0].overwatch).toBe(true);
    const done = hall({ homeZone: [at(1, 1)] });
    expect(autoBattle(done, 240, undefined, 'cover', true).outcome).toBe('перемога');
    const old = hall({ homeZone: [at(1, 1)] });
    expect(autoBattle(old, 240, undefined, 'cover').outcome).toBe('триває'); // без розвідки пам'яті немає — стоїть, як стояв
  });

  it('без «Позиції» пошук іде на всі AP — далі, ніж із нею', () => {
    const steps = (hold: HoldMode): number => {
      const st = hall({ homeZone: [at(1, 1)] });
      rounds(st, STUCK_TURNS + 1, 'cover');
      const from = st.log.length;
      botTurn(st, undefined, hold, true);
      return st.log.slice(from).filter((e) => e.type === 'move' && e.unitId === 's1').length;
    };
    expect(steps('cover')).toBeGreaterThan(0);
    expect(steps(false)).toBe(steps('cover') + OVERWATCH_AP_COST);
  });

  it('усе досяжне вже бачено — перелік починається знову: загін обходить обидва зали далі', () => {
    // засідник у кишені без шляху й лінії огляду — знайти його не можна
    const pocket = ['0,5', '1,5', '2,5', '0,8', '2,6', '2,7', '2,8', '0,6', '0,7', '1,8'];
    const st = hall({ map: { ...halls, blocked: new Set([...wall, ...pocket]) } });
    const visits: boolean[] = [];
    for (let i = 0; i < 90; i++) {
      round(st, 'cover', true);
      if (visits.at(-1) !== lower(st)) visits.push(lower(st));
    }
    expect(visits.filter((v) => v).length).toBeGreaterThan(1); // у нижньому залі — не раз
  });

  // «Оборона» — загін стереже; «Ескорт» — веде (техномант уже на точці); Вартовий на другій стадії — своя логіка (ADR-0239)
  it.each([
    ['«Оборона»', (st: GameState) => void (st.objective = { kind: 'defense', id: 'v', turns: 99, waves: [] })],
    ['«Ескорт»', (st: GameState) => void (st.objective = { kind: 'escort', id: 'v', zone: [at(13, 1)] })],
    [
      'Вартовий на другій стадії',
      (st: GameState) => void st.units.push(Object.assign(makeEnemy('warden', 'w', 0, at(1, 8)), { raged: true })),
    ],
    [
      'вузли щита, до яких немає шляху',
      (st: GameState) => {
        st.map = { ...st.map, blocked: new Set([...wall, '0,7', '1,8']) };
        st.units.push(Object.assign(makeEnemy('demon', 'n', 0, at(0, 8)), { node: true }));
        st.units.push(Object.assign(makeEnemy('warden', 'w', 0, at(8, 8)), { raged: true }));
      },
    ],
  ])('пошуку немає: %s', (_, set) => {
    const vip = own('v', at(13, 1), { hp: 12 });
    vip.objective = true;
    const st = hall({ units: [own('s1', at(1, 1)), vip, ambusher()] });
    set(st);
    for (let i = 0; i < STUCK_TURNS + 8; i++) {
      round(st, 'cover', true);
      expect(lower(st)).toBe(false);
    }
  });

  it('помічена пастка в єдиному проході до небаченого — розчищає пострілом, а не ходить по колу', () => {
    // верхній зал довший за огляд з будь-якої клітинки: без розчищення «ще не бачене» в ньому є завжди
    const long = 30;
    const rock = Array.from({ length: long - 1 }, (_, x) => x + ',4');
    const st = hall({ map: { width: long, height: 9, blocked: new Set(rock) }, enemyZone: [at(long - 3, 1)] });
    st.traps = [{ kind: 'rift', pos: at(long - 1, 4), side: 'alien', by: 'rift', seen: true }];
    const r = autoBattle(st, 240, undefined, 'cover', true);
    expect(st.log.some((e) => e.type === 'barrel_shot' && e.trap === true)).toBe(true);
    expect(r.outcome).toBe('перемога');
    expect(r.halfTurns).toBeLessThan(100);
  });

  // «Стоп», ходи гравця, знову «Авто» (новий драйвер): перестрілка в них — контакт, тиша з нуля — і коли до порога ще не дійшло
  it.each<[string, number, number, object[]]>([
    ['перестрілка після 13 тихих ходів', STUCK_TURNS + 1, STUCK_TURNS + 1, [{ type: 'shot', shooterId: 'a1', targetId: 's1' }]],
    ['перестрілка після 11', STUCK_TURNS - 1, STUCK_TURNS + 1, [{ type: 'shot', shooterId: 's1', targetId: 'a1' }]],
    ['контакту не було після 13', STUCK_TURNS + 1, 0, [{ type: 'shot', shooterId: 's1', targetId: 's1' }]],
  ])('ходи гравця після «Стоп»: %s (%i) — ще %i ходів дозору', (_, before, wait, events) => {
    const st = hall({ homeZone: [at(1, 1)] });
    rounds(st, before, 'cover');
    endTurn(st);
    st.log.push(...(events as GameEvent[]));
    endTurn(st);
    const auto = new DemoSteps(240, 'cover');
    for (let n = 0; n < 2 * wait;) if (!auto.step(st).acted) n++;
    expect(st.units[0].pos).toEqual(at(1, 1));
    for (let n = 0; n < 1;) if (!auto.step(st).acted) n++;
    expect(st.units[0].pos).not.toEqual(at(1, 1));
  });

  // «Нетрі»: дозорця в темряві загін не бачить і під вогнем; постріл посеред свого ходу пошуку не спиняє
  it('постріл невидимого дозорця у свій хід — загін шукає далі', () => {
    const lit = new Set(Array.from({ length: 6 * 9 }, (_, i) => 9 + (i % 6) + ',' + Math.floor(i / 6)));
    const watcher = makeEnemy('demon', 'a1', 0, at(24, 7));
    watcher.ambush = true;
    watcher.overwatch = true;
    const st = hall({
      map: { width: 26, height: 9, blocked: new Set(), vision: 8, lit },
      units: [own('s1', at(1, 1)), own('s2', at(1, 2)), watcher],
      homeZone: [at(1, 1)],
      rng: () => 0.999,
    });
    rounds(st, STUCK_TURNS + 1, 'cover');
    const turns = Array.from({ length: 3 }, () => {
      const from = st.log.length;
      watcher.overwatch = true; // порожній хід ворога дозору не поновлює
      round(st, 'cover', true);
      return st.log.slice(from);
    });
    expect(turns[1].concat(turns[2]).some((e) => e.type === 'shot' && e.shooterId === 'a1')).toBe(true);
    for (const t of turns) expect(t.some((e) => e.type === 'move')).toBe(true);
  });

  it('турель не шукає', () => {
    const st = hall({ units: [makeTurret(0, at(1, 1)), ambusher()], homeZone: [at(1, 1)] });
    rounds(st, STUCK_TURNS + 4, 'cover');
    expect(st.units[0].pos).toEqual(at(1, 1));
  });
});

describe('ADR-0377 п. 6: зближення — марний вогонь понад 12 своїх ходів', () => {
  const field = { width: 24, height: 11, blocked: new Set<string>() };
  // s1 дістає голема, а заклинач стоїть за ним; промахи — кожен постріл загону марний. Вороги не ходять (round).
  const duel = (roll: () => number, extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState =>
    createGame({
      map: field,
      units: [own('s1', at(2, 5)), makeEnemy('golem', 'a1', 0, at(9, 5)), makeEnemy('caster', 'a2', 0, at(11, 7))],
      cover: true,
      rng: roll,
      ...extra,
    });
  const MISS = 0.999;
  const rounds = (st: GameState, n: number, hold: HoldMode = 'cover'): void =>
    Array.from({ length: n }).forEach(() => round(st, hold, true));
  const targets = (st: GameState, from: number): string[] =>
    st.log.slice(from).flatMap((e) => (e.type === 'shot' && e.shooterId === 's1' ? [e.targetId] : []));

  it('13 марних ходів — стріляє в найближчого з місця; 14-го — підходить до заклинача, лишивши AP на постріл, і стріляє в нього', () => {
    const st = duel(() => MISS);
    rounds(st, STUCK_TURNS + 1);
    expect(st.units[0].pos).toEqual(at(2, 5));
    expect(new Set(targets(st, 0))).toEqual(new Set(['a1']));
    const from = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(distance(st.units[0].pos, at(11, 7))).toBeLessThan(9);
    expect(new Set(targets(st, from))).toEqual(new Set(['a2']));
    expect(st.log.slice(from).findIndex((e) => e.type === 'move')).toBeLessThan(st.log.slice(from).findIndex((e) => e.type === 'shot'));
  });

  it('без розвідки — як було: стоїть і стріляє в найближчого', () => {
    const st = duel(() => MISS);
    for (let i = 0; i < STUCK_TURNS + 4; i++) round(st, 'cover', false);
    expect(st.units[0].pos).toEqual(at(2, 5));
  });

  // Лічба марного вогню: act — після шостого свого ходу; далі — на котрому ході загін зрушив. Хід зі смертю ворога дає 0, з раною — 1.
  it.each<[string, number, (st: GameState) => unknown]>([
    ['ворог загинув', 1 + STUCK_TURNS + 1 + 1, (st) => st.log.push({ type: 'death', unitId: 'a3' } as GameEvent)],
    ['ворог став слабшим, ніж будь-коли', STUCK_TURNS + 1 + 1, (st) => (st.units[1].hp -= 1)],
    ['загинув боєць загону', STUCK_TURNS + 1 + 1 - 6, (st) => st.log.push({ type: 'death', unitId: 's9' } as GameEvent)],
  ])('%s — зближення на %i-му ході після того', (_, turn, act) => {
    const gone = (u: Unit): Unit => Object.assign(u, { alive: false, hp: 0 });
    const st = duel(() => MISS);
    st.units.push(gone(makeEnemy('demon', 'a3', 0, at(23, 10))), gone(own('s9', at(0, 0))));
    rounds(st, 6);
    act(st);
    let n = 0;
    for (; n < 40 && st.units[0].pos.x === 2; n++) round(st, 'cover', true);
    expect(n).toBe(turn);
  });

  it.each<[string, true | undefined, number]>([
    ['по знаку — не марний вогонь', true, STUCK_TURNS + 1 + 1],
    ['по бочці — марний', undefined, STUCK_TURNS + 1 + 1 - 6],
  ])('шість ходів лише з пострілом %s', (_, sight, turn) => {
    const st = duel(() => MISS);
    for (let i = 0; i < 6; i++) {
      st.log.push({ type: 'barrel_shot', shooterId: 's1', pos: at(5, 5), mode: 'snap', hit: false, ...(sight && { sight }) });
      st.units[0].ap = 1; // на постріл по голему бракує
      round(st, 'cover', true);
    }
    let n = 0;
    for (; n < 40 && st.units[0].pos.x === 2; n++) round(st, 'cover', true);
    expect(n).toBe(turn);
  });

  it('два заклиначі — ціль — ближчий, хоч у списку він другий', () => {
    const st = duel(() => MISS);
    st.units.splice(2, 0, makeEnemy('caster', 'a3', 1, at(13, 2)));
    rounds(st, STUCK_TURNS + 1);
    const from = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(new Set(targets(st, from))).toEqual(new Set(['a2']));
  });

  it('пострілу ще немає — підходить до заклинача, а не до голема, якого дістає', () => {
    const st = duel(() => MISS, {
      units: [
        own('s1', at(2, 5), { weapon: WEAPONS.shotgun }),
        makeEnemy('golem', 'a1', 0, at(8, 10)),
        makeEnemy('caster', 'a2', 0, at(10, 0)),
      ],
    });
    rounds(st, STUCK_TURNS + 1);
    expect(new Set(targets(st, 0))).toEqual(new Set(['a1']));
    const from = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(distance(st.units[0].pos, at(10, 0))).toBeLessThan(8);
    expect(targets(st, from)).not.toContain('a1');
  });

  // Заклинача бачить лише напарник (s2): s1 не мовчить, хоч голема дістає
  it.each<[string, string[]]>([
    ['до заклинача немає шляху (у проході — голем) — ціль — голем', ['9,5']],
    ['шлях довгий, пострілу по заклиначу після підходу немає — підійшов і стріляє в голема', ['9,5', '9,10']],
  ])('%s', (_, doors) => {
    const wall = Array.from({ length: 11 }, (__, y) => '9,' + y).filter((c) => !doors.includes(c));
    const st = duel(() => MISS, {
      map: { ...field, blocked: new Set(wall) },
      units: [
        own('s1', at(2, 5)),
        own('s2', at(23, 9), { weapon: WEAPONS.shotgun }),
        makeEnemy('golem', 'a1', 0, at(9, 5)),
        makeEnemy('caster', 'a2', 0, at(14, 8)),
      ],
    });
    rounds(st, STUCK_TURNS + 1);
    expect(st.units[0].pos).toEqual(at(2, 5));
    const from = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(st.units[0].pos.x).toBeGreaterThan(2);
    expect(new Set(targets(st, from))).toEqual(new Set(['a1']));
  });

  it('дозору «Позиції» немає: підійшов, пострілу ще немає — не стає в дозор', () => {
    const gun = { weapon: WEAPONS.shotgun };
    const st = duel(() => MISS, { units: [own('s1', at(2, 5), gun), own('s2', at(11, 0), gun), makeEnemy('golem', 'a1', 0, at(20, 5))] });
    for (let i = 0; i <= STUCK_TURNS; i++) {
      botTurn(st, undefined, 'cover', true);
      expect(st.units[0].overwatch).toBe(true);
      st.log.push({ type: 'shot', shooterId: 's1', targetId: 'a1' } as GameEvent);
      endTurn(st);
    }
    round(st, 'cover', true); // лічить подію останнього ходу
    expect(st.units[0].pos).toEqual(at(2, 5));
    botTurn(st, undefined, 'cover', true);
    expect(st.units[0].pos.x).toBeGreaterThan(2);
    expect(st.units[0].overwatch).toBe(false);
  });

  it('поранений, що пережидає в димі, із хмари не виходить', () => {
    const st = duel(() => MISS, { units: [own('s1', at(2, 5), { hp: 6 }), own('s2', at(2, 9)), makeEnemy('golem', 'a1', 0, at(9, 5))] });
    st.items = { s1: { medkit: false, grenade: false, smoke: false } };
    st.smoke = [{ side: 'player', cells: [at(1, 5), at(2, 5), at(3, 5)], left: 99 }];
    rounds(st, STUCK_TURNS + 2);
    expect(st.units[0].pos).toEqual(at(2, 5));
    expect(st.units[1].pos.x).toBeGreaterThan(2); // а здоровий напарник уже зближується
  });

  it('вилікуваний ворог і рана, не глибша за давню, — той самий марний вогонь', () => {
    const st = duel(() => MISS);
    const golem = st.units[1];
    golem.hp -= 3; // поранено до першої лічби
    rounds(st, 1);
    golem.hp = golem.maxHp;
    rounds(st, 6);
    golem.hp -= 3;
    rounds(st, STUCK_TURNS + 1 - 7);
    botTurn(st, undefined, 'cover', true);
    expect(st.units[0].pos.x).toBeGreaterThan(2);
  });

  // Ворога видно, пострілу немає: «Позиція» тримає дозор, а подія журналу щоходу — вогонь загону чи ні.
  it.each<[string, boolean, object]>([
    ['граната', true, { type: 'grenade', unitId: 's1' }],
    ['струмінь', true, { type: 'jet', unitId: 's1' }],
    ['постріл по бочці', true, { type: 'barrel_shot', shooterId: 's1' }],
    ['постріл бійця', true, { type: 'shot', shooterId: 's1' }],
    ['спрацювала міна', false, { type: 'grenade', unitId: 's1', mine: true }],
    ['постріл по пастці', false, { type: 'barrel_shot', shooterId: 's1', trap: true }],
    ['граната ворога', false, { type: 'grenade', unitId: 'a1' }],
    ['ворог стріляв по бочці', false, { type: 'barrel_shot', shooterId: 'a1' }],
  ])('вогонь загону: %s — %s', (_, fire, event) => {
    const st = duel(() => MISS, { units: [own('s1', at(2, 5), { weapon: WEAPONS.shotgun }), makeEnemy('golem', 'a1', 0, at(14, 5))] });
    for (let i = 0; i <= STUCK_TURNS; i++) {
      round(st, 'cover', true);
      st.log.push(event as GameEvent);
    }
    expect(st.units[0].pos).toEqual(at(2, 5));
    round(st, 'cover', true); // лічить подію останнього ходу
    round(st, 'cover', true);
    expect(st.units[0].pos.x > 2).toBe(fire);
  });

  it('заклинача не видно — ціль і підхід до звичайної цілі; турель стріляє, як стріляла', () => {
    const st = duel(() => MISS, {
      units: [
        own('s1', at(2, 5)),
        makeTurret(0, at(9, 10)),
        makeEnemy('golem', 'a1', 0, at(9, 5)),
        makeEnemy('caster', 'a2', 0, at(23, 10)),
      ],
    });
    rounds(st, STUCK_TURNS + 1);
    const from = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(st.units[0].pos.x).toBeGreaterThan(2);
    expect(new Set(targets(st, from))).toEqual(new Set(['a1']));
    expect(st.units[1].pos).toEqual(at(9, 10));
    expect(st.log.slice(from).some((e) => e.type === 'shot' && e.shooterId !== 's1' && e.targetId === 'a1')).toBe(true);
  });

  it('уже впритул до цілі — спершу постріл, а не хід навколо неї', () => {
    const st = duel(() => MISS, { units: [own('s1', at(2, 5)), makeEnemy('golem', 'a1', 0, at(3, 5))] });
    rounds(st, STUCK_TURNS + 1);
    const from = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(st.log[from]).toMatchObject({ type: 'shot', shooterId: 's1', targetId: 'a1' });
  });

  it('ворога у свій хід не видно — пошук одразу, не чекаючи порога тиші; «Оборона» — дозор, як був', () => {
    const run = (guard: boolean): Vec2 => {
      const st = duel(() => MISS, { homeZone: [at(2, 5)] }); // без порога тиші штурм тримав би дозор на місці
      if (guard) {
        st.units.push(Object.assign(own('v', at(1, 9)), { objective: true }));
        st.objective = { kind: 'defense', id: 'v', turns: 99, waves: [] };
      }
      rounds(st, STUCK_TURNS + 1);
      st.units = st.units.filter((u) => u.side === 'player'); // вороги зникли з огляду
      st.units.push(makeEnemy('golem', 'a1', 0, at(23, 0)));
      botTurn(st, undefined, 'cover', true);
      return st.units[0].pos;
    };
    expect(run(false)).not.toEqual(at(2, 5));
    expect(run(true)).toEqual(at(2, 5));
  });
});
