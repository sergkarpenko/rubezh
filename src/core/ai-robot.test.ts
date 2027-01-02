// src/core/ai-robot.test.ts — п91.4 (Т.850; ADR-0381 п. 32, 34, EARS 18, 20; ADR-0382): бот і «Авто» ведуть «Борсука».
// Склад і взяття в бій — party-bot-robot.test.ts; правила самого робота — robot.test.ts.
import { describe, expect, it } from 'vitest';
import { createGame, endTurn, makeUnit, moveUnit, type GameEvent, type GameMap, type GameState, type Unit, type Vec2 } from './combat';
import {
  autoBattle,
  botTurn,
  DemoSteps,
  DRY_TURNS,
  ESCORT_JAM_TURNS,
  scoutEnemyTurn,
  STUCK_TURNS,
  type EvacPolicy,
  type HoldMode,
} from './ai-bot';
import { createGeoGame } from './geo';
import type { IncidentType } from './incidents';
import { createIncidentMission, makeSoldier } from './mission';
import { makeRobot } from './robot';

const at = (x: number, y: number): Vec2 => ({ x, y });
const own = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, hp: 16, maxHp: 16, ...init });
const foe = (pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id: 'a1', side: 'alien', pos, hp: 16, maxHp: 16, ...init });
const map = (width: number, height: number, blocked: string[] = [], extra: Partial<GameMap> = {}): GameMap => ({
  width,
  height,
  blocked: new Set(blocked),
  ...extra,
});
type Setup = Partial<Parameters<typeof createGame>[0]> & { units: Unit[] };
const battle = (setup: Setup): GameState => createGame({ map: map(40, 40), rng: () => 0.999, ...setup });
const unit = (st: GameState, id: string): Unit => st.units.find((u) => u.id === id)!;
const robotOf = (st: GameState): Unit => unit(st, 'robot');
const turn = (st: GameState, hold: HoldMode = 'cover', evac?: EvacPolicy): GameEvent[] => {
  const from = st.log.length;
  botTurn(st, evac, hold, true);
  return st.log.slice(from);
};
// свій хід бота і порожній хід ворога
const round = (st: GameState, hold: HoldMode = 'cover'): void => {
  turn(st, hold);
  endTurn(st);
};
const rounds = (st: GameState, n: number, hold: HoldMode = 'cover'): void => Array.from({ length: n }).forEach(() => round(st, hold));
// стільки своїх ходів поспіль у бою нічого не діється
const quiet = (st: GameState, turns: number): void => {
  for (let i = 0; i <= turns; i++) st.log.push({ type: 'turn', turn: i + 2, side: 'player' });
};
const col = (x: number, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => x + ',' + (from + i));
const row = (y: number, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => from + i + ',' + y);

describe('робот у ході загону (п. 32)', () => {
  it('ходить першим, хоч стоїть у списку останнім, — і в бота, і в «Авто»', () => {
    const make = (): GameState => battle({ units: [own('s1', at(1, 1)), own('s2', at(1, 2)), foe(at(39, 39)), makeRobot(at(1, 3))] });
    const order = (log: GameEvent[]): string[] => [...new Set(log.flatMap((e) => (e.type === 'move' ? [e.unitId] : [])))];
    expect(order(turn(make(), false))).toEqual(['robot', 's1', 's2']);
    const st = make();
    const auto = new DemoSteps(240, false);
    while (st.activeSide === 'player') auto.step(st);
    expect(order(st.log)).toEqual(['robot', 's1', 's2']);
  });

  it('медик лікує бійця, а ушкодженого робота поруч — ні', () => {
    const st = battle({
      units: [own('s1', at(5, 5)), own('s2', at(5, 6), { hp: 9 }), makeRobot(at(6, 5)), foe(at(39, 39))],
      roles: { s1: { role: 'medic', used: false } },
    });
    robotOf(st).hp = 1;
    turn(st);
    expect(robotOf(st).hp).toBe(1);
    expect(unit(st, 's2').hp).toBeGreaterThan(9);
  });

  it('пораненим не відступає; бійців на полі лічать без нього', () => {
    const make = (): GameState => {
      const st = battle({
        units: [own('s1', at(1, 1)), own('s2', at(2, 1)), makeRobot(at(3, 1)), foe(at(39, 39))],
        evacZone: [at(1, 1), at(2, 1), at(3, 1)],
      });
      unit(st, 's1').hp = robotOf(st).hp = 2;
      return st;
    };
    const hurt = make();
    turn(hurt, 'cover', { woundedAtOrBelow: 0.5 });
    expect([hurt.evacuated!.map((u) => u.id), hurt.robotOut]).toEqual([['s1'], undefined]);
    const last = make();
    turn(last, 'cover', { lastStanding: 2 });
    expect(last.evacuated!.map((u) => u.id)).toEqual(['s1', 's2']);
  });

  it('без бійців на полі чи з відліком «Диверсії» — до зони висадки й геть; інакше б’ється далі', () => {
    const make = (init: Setup['units']): GameState =>
      battle({ units: [...init, makeRobot(at(6, 1)), foe(at(6, 9))], evacZone: [at(1, 1)], map: map(20, 20) });
    const alone = make([]);
    turn(alone);
    turn((endTurn(alone), alone));
    expect(alone.robotOut?.id).toBe('robot');

    const blast = (turnOf?: number): GameState => {
      const st = make([own('s1', at(18, 18))]);
      st.objective = { kind: 'sabotage', charges: [], armedAt: 1, blastTurn: turnOf } as unknown as GameState['objective'];
      rounds(st, 2);
      return st;
    };
    expect([blast(9).robotOut?.id, blast().robotOut]).toEqual(['robot', undefined]);
  });
});

describe('«Ретранслятор» (п. 32, ADR-0382 п. 1)', () => {
  // глухий прохід угору (x = 5, y 5–12); зона — його кінець, центр — у самому куті
  const shaft = [...row(4, 0, 11), ...col(4, 5, 12), ...col(6, 5, 12)];
  const relay = (units: Unit[], blocked = shaft): GameState => {
    const st = battle({ units: [...units, foe(at(39, 39))], map: map(40, 40, blocked), evacZone: [at(20, 20)] });
    st.objective = { kind: 'relay', zone: [at(5, 5), at(5, 6), at(5, 7)], held: 0, need: 3, waves: [] };
    return st;
  };
  const way = (st: GameState): boolean => robotOf(st).pos.x === 5 && robotOf(st).pos.y <= 12;

  it('робот сходить із зони й із дороги бійців до неї і стоїть у дозорі', () => {
    const st = relay([own('s1', at(20, 20)), makeRobot(at(5, 7))]);
    turn(st);
    expect(way(st)).toBe(false);
    expect(robotOf(st).overwatch).toBe(true);
    const aside = relay([own('s1', at(20, 20)), makeRobot(at(30, 5))]);
    turn(aside);
    expect([robotOf(aside).pos, robotOf(aside).overwatch]).toEqual([at(30, 5), true]);
  });

  it.each([
    ['упритул', 8, 7],
    ['за дві клітинки', 9, 7],
    ['далі', 11, 5],
  ])('замкнений у зоні: боєць у проході %s від робота дає вийти, далі сам стає на центр — і ціль виконано (#1429)', (_, y, ry) => {
    const st = relay([own('s1', at(5, y)), makeRobot(at(5, ry))]);
    turn(st);
    expect(unit(st, 's1').pos.y).toBeGreaterThan(y);
    expect(autoBattle(st, 40, undefined, 'cover', true).outcome).toBe('перемога');
    expect(unit(st, 's1').pos).toEqual(at(5, 5));
  });

  it('робот на волі чи не на дорозі, боєць у самій зоні — нікому нічого звільняти', () => {
    const free = relay([own('s1', at(5, 9)), makeRobot(at(20, 20))]);
    turn(free);
    expect(unit(free, 's1').pos).toEqual(at(5, 5));
    const held = relay([own('s1', at(5, 7)), makeRobot(at(5, 5))]);
    turn(held);
    expect(unit(held, 's1').pos).toEqual(at(5, 7));
  });

  it('робот зони не тримає: стоїть у ній (хід уже витратив) — боєць однаково йде на центр', () => {
    const st = relay([own('s1', at(8, 8)), makeRobot(at(5, 7))], []);
    robotOf(st).ap = 0;
    turn(st);
    expect(unit(st, 's1').pos).toEqual(at(5, 5));
  });
});

describe('«Ескорт» і затор (п. 32, 34 (б))', () => {
  const escort = (turns: number, units: Unit[], blocked: string[] = []): GameState => {
    const tech = own('tech', at(2, 10), { civilian: true });
    const st = battle({ units: [...units, tech, foe(at(39, 39))], map: map(40, 40, blocked) });
    st.objective = { kind: 'escort', id: 'tech', zone: [at(20, 10)] };
    st.enemyZone = [at(20, 10)];
    quiet(st, turns);
    tech.ap = 0;
    return st;
  };
  const gap = (st: GameState, id: string): number => Math.abs(unit(st, id).pos.y - 10);

  it('затор у бою з роботом: робот відходить від дороги на 3 клітинки, боєць — на 2, і стоять у дозорі', () => {
    const st = escort(ESCORT_JAM_TURNS, [own('s1', at(10, 9)), makeRobot(at(11, 11))]);
    turn(st);
    expect([gap(st, 'robot'), gap(st, 's1')]).toEqual([3, 2]);
    expect([robotOf(st).overwatch, unit(st, 's1').overwatch]).toEqual([true, true]);
    const out = escort(ESCORT_JAM_TURNS, [own('s1', at(10, 9))]); // робот уже вийшов — бій усе одно з ним
    out.robotOut = makeRobot(at(0, 0));
    turn(out);
    expect(gap(out, 's1')).toBe(2);
    const plain = escort(ESCORT_JAM_TURNS, [own('s1', at(10, 9))]); // без робота — як було: досить зійти з самої дороги
    turn(plain);
    expect(gap(plain, 's1')).toBe(1);
  });

  it('відійти на 3 нікуди — робот відходить на 2', () => {
    const box = [...row(7, 1, 21), ...row(13, 1, 21), ...col(1, 7, 13), ...col(21, 7, 13), '2,8', '2,12'];
    const st = escort(ESCORT_JAM_TURNS, [makeRobot(at(10, 11)), own('s1', at(30, 5))], box);
    turn(st);
    expect(gap(st, 'robot')).toBe(2);
  });

  // прохід завширшки в клітинку, одна ніша: відійти далі, ніж на 1, нікуди (аудит PR #1433)
  it.each([
    ['боєць', [own('s1', at(9, 10))]],
    ['робот', [makeRobot(at(9, 10)), own('s1', at(1, 10))]],
  ])('%s у вузькому проході сходить хоча б у нішу поруч — і «Ескорт» виконано', (_, units) => {
    const box = [...row(9, 0, 21).filter((k) => k !== '12,9'), '11,8', '12,8', '13,8', ...row(11, 0, 21), '0,10', '21,10'];
    const st = escort(0, units, box);
    st.robotOut = units.length === 1 ? makeRobot(at(0, 0)) : undefined;
    expect(autoBattle(st, 60, undefined, 'cover', true).outcome).toBe('перемога');
  });

  it('«Уламок»: затор — як без робота, досить зійти з самої дороги', () => {
    const st = escort(ESCORT_JAM_TURNS, [own('s1', at(10, 9)), makeRobot(at(5, 30))]);
    st.objective = { kind: 'shard', pos: at(2, 10), zone: [at(20, 10)], carrier: 'tech' };
    turn(st);
    expect(gap(st, 's1')).toBe(1);
  });

  it('без затору: до виходу ближче за 4 клітинки робот не підходить — стоїть у дозорі; далі — їде, боєць — теж', () => {
    const run = (units: Unit[]): GameState => {
      const st = escort(0, units);
      unit(st, 'tech').pos = at(19, 12);
      turn(st);
      return st;
    };
    const near = run([makeRobot(at(17, 11))]);
    expect([robotOf(near).pos, robotOf(near).overwatch]).toEqual([at(17, 11), true]);
    expect(unit(run([own('s1', at(17, 11))]), 's1').pos).not.toEqual(at(17, 11));
  });

  it('робот, що вже за 4 клітинки від виходу, стереже звідти — і коли техномант далеко позаду', () => {
    const st = escort(0, [makeRobot(at(16, 10)), own('s1', at(1, 1))]);
    turn(st);
    expect([robotOf(st).pos, robotOf(st).overwatch]).toEqual([at(16, 10), true]);
  });

  it.each([
    ['«Ескорт»', 'escort', 'cover'],
    ['«Уламок», дорогою розвідки', 'shard', false],
    ['«Уламок», патрулем', 'shard', 'cover'],
  ] as const)('здалеку робот під’їжджає на 4 клітинки й ближче не йде: %s', (_, kind, hold) => {
    const st = escort(0, [makeRobot(at(13, 10)), own('s1', at(1, 1))], [...row(9, 12, 21), ...row(11, 12, 21), '12,10', '21,10']);
    unit(st, 'tech').pos = at(14, 8);
    if (kind === 'shard') st.objective = { kind, pos: at(2, 10), zone: [at(20, 10)], carrier: 'tech' };
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      unit(st, 'tech').pos = at(14, 8);
      unit(st, 's1').pos = at(1, 1);
      robotOf(st).pos = at(13, 10);
      round(st, hold);
      seen.push(robotOf(st).pos.x);
    }
    expect(Math.max(...seen)).toBe(16);
  });

  // вихід за рогом: пошук після тиші веде робота до клітинок, яких загін не бачив, — повз ту саму межу
  it('«Уламок», пошук після тиші: теж не ближче за 4 клітинки', () => {
    const box = [...row(9, 12, 21), ...row(11, 12, 19), ...col(19, 12, 15), ...col(21, 10, 15), '12,10', '20,15'];
    const st = escort(0, [makeRobot(at(15, 10)), own('s1', at(1, 1))], box);
    st.objective = { kind: 'shard', pos: at(2, 10), zone: [at(20, 14)], carrier: 'tech' };
    for (let i = 0; i < STUCK_TURNS + 6; i++) {
      Object.assign(unit(st, 'tech'), { pos: at(2, 10), ap: 0 });
      unit(st, 's1').pos = at(1, 1);
      robotOf(st).pos = at(15, 10);
      round(st);
      expect(robotOf(st).pos.y).toBe(10);
    }
    expect(robotOf(st).pos).toEqual(at(20, 10));
  });
});

describe('бій, що стоїть (п. 34 (а), ADR-0382 п. 2–3)', () => {
  it('вогонь дозору ранить ворога по краплі, але за 24 свої ходи з вогнем ніхто не загинув — зближення', () => {
    const st = battle({ units: [own('s1', at(2, 5)), foe(at(9, 5), { hp: 99, maxHp: 99 })], map: map(24, 11), cover: true });
    let n = 0;
    for (; n < 60 && unit(st, 's1').pos.x === 2; n++) {
      round(st);
      unit(st, 'a1').hp -= 1;
    }
    expect(n).toBe(DRY_TURNS + 2);
    // загинув хтось із ворогів — лічба з нуля
    const again = battle({ units: [own('s1', at(2, 5)), foe(at(9, 5), { hp: 99, maxHp: 99 })], map: map(24, 11), cover: true });
    again.units.push(Object.assign(foe(at(20, 9)), { id: 'a2', alive: false, hp: 0 }));
    for (let i = 0; i < DRY_TURNS + 4; i++) {
      if (i === 10) again.log.push({ type: 'death', unitId: 'a2' } as GameEvent);
      round(again);
      unit(again, 'a1').hp -= 1;
    }
    expect(unit(again, 's1').pos).toEqual(at(2, 5));
  });

  const blind = (u: Unit): Unit => Object.assign(u, { weapon: { ...u.weapon, range: 0 } });
  it('і коли ворога не видно: 24 ходи перестрілки без загибелі — пошук замість дозору', () => {
    const st = battle({ units: [own('s1', at(2, 5)), foe(at(12, 5), { hp: 99, maxHp: 99 })], map: map(24, 11, col(7, 0, 9)) });
    let n = 0;
    for (; n < 40 && unit(st, 's1').pos.x === 2; n++) {
      st.log.push({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'auto', hit: true, damage: 1, from: at(2, 5) } as GameEvent);
      unit(st, 'a1').hp -= 1;
      scoutEnemyTurn(st, st.log.length - 1); // перестрілка — контакт: тиші немає
      round(st);
    }
    expect(n).toBe(DRY_TURNS + 2);
  });

  // ворог на острівці: дороги до нього немає, s1 стріляє лише на 4 клітинки
  const island = (units: Unit[]): GameState => {
    const ring = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => 10 + dx + ',' + (5 + dy))).filter((k) => k !== '10,5');
    const st = battle({ units: [...units, foe(at(10, 5), { hp: 99, maxHp: 99 })], map: map(24, 14, [], { water: new Set(ring) }) });
    unit(st, 's1').weapon = { ...unit(st, 's1').weapon, range: 4 };
    return st;
  };
  it('марний вогонь напарника, а до цілі немає дороги: боєць іде туди, звідки її дістане постріл (ADR-0382 п. 3)', () => {
    const st = island([own('s1', at(10, 12)), own('s2', at(2, 5))]);
    rounds(st, STUCK_TURNS + 1);
    expect(unit(st, 's1').pos).toEqual(at(10, 12));
    rounds(st, 1);
    expect(unit(st, 's1').pos).toEqual(at(10, 9));
  });

  it('боєць, який цього ходу вже ходив, туди не йде — дозор', () => {
    const make = (): GameState => {
      const st = island([own('s1', at(10, 12))]);
      quiet(st, STUCK_TURNS);
      return st;
    };
    const moved = make();
    moveUnit(moved, 's1', [at(10, 13)]);
    turn(moved);
    expect(unit(moved, 's1').pos).toEqual(at(10, 13));
    const fresh = make();
    turn(fresh);
    expect(unit(fresh, 's1').pos).toEqual(at(10, 9));
  });

  // ціль у глухій кишені, єдину клітинку поруч із нею зайняв `plug`: до самої цілі дороги немає, стріляти нікому
  const walls = [...row(4, 11, 15), ...row(6, 11, 15), ...col(15, 4, 6)];
  const pocket = (plug: Unit, walker: Unit): GameState =>
    battle({ units: [walker, blind(plug), foe(at(14, 5), { hp: 99, maxHp: 99 })], map: map(24, 14, walls) });
  // на якому ході `id` зрушив; `before` — до кожного ходу
  const firstMove = (st: GameState, id: string, before: (n: number) => void = () => {}): number => {
    const from = { ...unit(st, id).pos };
    for (let n = 1; n <= 40; n++) {
      before(n);
      round(st);
      if (unit(st, id).pos.x !== from.x || unit(st, id).pos.y !== from.y) return n;
    }
    return 0;
  };

  it('«німа тиша»: ворога видно очима робота, а стріляти нікому — з 14-го ходу боєць іде до неї, скільки є дороги', () => {
    const st = pocket(makeRobot(at(13, 5)), own('s1', at(3, 11)));
    expect(firstMove(st, 's1')).toBe(STUCK_TURNS + 2);
    rounds(st, 1);
    expect(unit(st, 's1').pos).toEqual(at(10, 6));
    // робота в бою немає — і правила немає: боєць стоїть
    expect(firstMove(pocket(own('s2', at(13, 5)), own('s1', at(3, 11))), 's1')).toBe(0);
  });

  it('«німа тиша»: робот підходить, скільки є дороги, — ближче за 4 клітинки, на яких спиняється боєць', () => {
    const st = pocket(own('s1', at(13, 5)), blind(makeRobot(at(3, 11))));
    expect(firstMove(st, 'robot')).toBe(STUCK_TURNS + 2);
    rounds(st, 3);
    expect(robotOf(st).pos).toEqual(at(11, 5));
  });

  it.each<[string, (st: GameState, n: number) => void]>([
    ['вогонь', (st) => st.log.push({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'auto', hit: false, damage: 0 } as GameEvent)],
    ['загибель', (st) => st.log.push({ type: 'death', unitId: 's9' } as GameEvent)],
    ['слабший ворог', (st) => void (unit(st, 'a1').hp -= 1)],
  ])('«німу тишу» починає спочатку %s', (_, event) => {
    const st = pocket(makeRobot(at(13, 5)), own('s1', at(3, 11)));
    expect(firstMove(st, 's1', (n) => n === 8 && event(st, n))).toBe(STUCK_TURNS + 2 + 8);
  });

  it('ходи, коли ворога не видно, «німою тишею» не лічаться', () => {
    const st = pocket(makeRobot(at(13, 5)), own('s1', at(3, 11)));
    for (let i = 0; i < 8; i++) {
      unit(st, 'a1').pos = at(23, 13);
      round(st);
      unit(st, 's1').pos = at(3, 11); // патрулював — назад
      robotOf(st).pos = at(13, 5);
    }
    unit(st, 'a1').pos = at(14, 5);
    expect(firstMove(st, 's1')).toBe(STUCK_TURNS + 2);
  });

  it('після «німої тиші» боєць, що вже дістає ціль, спершу підходить, а не стріляє з місця', () => {
    const st = pocket(makeRobot(at(13, 5)), own('s1', at(3, 11)));
    rounds(st, STUCK_TURNS + 1);
    (st.map.blocked as Set<string>).delete('14,4');
    unit(st, 's1').pos = at(14, 0);
    robotOf(st).ap = 0; // лінії вогню не заступить
    const first = turn(st).find((e) => (e.type === 'move' && e.unitId === 's1') || (e.type === 'shot' && e.shooterId === 's1'));
    expect(first?.type).toBe('move');
  });

  it('дорога до цілі вільна — робот за хід стає поруч із нею', () => {
    const st = pocket(own('s1', at(3, 3)), blind(makeRobot(at(3, 11))));
    rounds(st, STUCK_TURNS + 1);
    robotOf(st).pos = at(5, 5);
    turn(st);
    expect(robotOf(st).pos).toEqual(at(13, 5));
  });
});

describe('«Авто» гравця — той самий бій, що й бота, і він закінчується (EARS 18)', () => {
  // без «Якоря» й «Гнізда»: там «Авто» веде бій своєю тактикою (#1073)
  const TYPES: IncidentType[] = ['порятунок', 'ескорт', 'диверсія', 'уламок', 'ретранслятор', 'заслін', 'оборона'];
  it.each(TYPES)('%s', (type) => {
    const make = (): GameState => {
      const geo = createGeoGame({ seed: 7 });
      geo.minute = 210;
      const list = [{ id: 'i7', type, region: 'west' as const, pos: at(0, 0), spawnedAt: 0, expiresAt: 720 }];
      const squad = ['Іван', 'Олена', 'Тарас', 'Ліна'].map((name, i) => makeSoldier('s' + i, name));
      return createIncidentMission(geo, { list, nextId: 8, day: 1 }, 'i7', { squad, threat: 40, robot: true }).state;
    };
    const [a, b] = [make(), make()];
    expect(a.units.filter((u) => u.robot)).toHaveLength(1);
    expect(autoBattle(a, 240, undefined, 'cover', true).halfTurns).toBeLessThan(240);
    const auto = new DemoSteps(240, 'cover');
    for (let r = auto.step(b); !r.over; r = auto.step(b));
    expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
  });
});
