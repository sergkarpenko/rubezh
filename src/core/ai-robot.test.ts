// src/core/ai-robot.test.ts — п91.4 (Т.850; ADR-0381 п. 32, 34; ADR-0382; EARS 18, 19, 23): бот і «Авто» ведуть «Борсука».
// Склад і взяття в бій — party-bot-robot.test.ts; правила самого робота — robot.test.ts.
import { describe, expect, it } from 'vitest';
import { createGame, endTurn, makeUnit, type GameEvent, type GameMap, type GameState, type Unit, type Vec2 } from './combat';
import { autoBattle, botTurn, DemoSteps, DRY_TURNS, ESCORT_JAM_TURNS, STUCK_TURNS, type EvacPolicy, type HoldMode } from './ai-bot';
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
    ['упритул', 8],
    ['за дві клітинки', 9],
    ['далі', 11],
  ])('замкнений у зоні: боєць у проході %s дає вийти, далі сам стає на центр — і ціль виконано (#1429)', (_, y) => {
    const st = relay([own('s1', at(5, y)), makeRobot(at(5, 5))]);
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

  it('без затору: до виходу ближче за 4 клітинки робот не підходить — стоїть у дозорі; далі — їде, боєць — теж', () => {
    const run = (units: Unit[]): GameState => {
      const st = escort(0, units);
      unit(st, 'tech').pos = at(19, 12);
      turn(st);
      return st;
    };
    const near = run([makeRobot(at(17, 11))]);
    expect([robotOf(near).pos, robotOf(near).overwatch]).toEqual([at(17, 11), true]);
    expect(robotOf(run([makeRobot(at(15, 11))])).pos).not.toEqual(at(15, 11));
    expect(unit(run([own('s1', at(17, 11))]), 's1').pos).not.toEqual(at(17, 11));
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

  // ціль у глухій кишені, єдину клітинку поруч із нею зайняв робот без пострілу: до самої цілі бійцеві дороги немає
  it('«німа тиша»: ворога видно очима робота, а стріляти нікому — з 14-го ходу боєць іде до неї, скільки є дороги', () => {
    const walls = [...row(4, 11, 15), ...row(6, 11, 15), ...col(15, 4, 6)];
    const robot = makeRobot(at(13, 5));
    robot.weapon = { ...robot.weapon, range: 0 };
    const st = battle({ units: [own('s1', at(3, 11)), robot, foe(at(14, 5))], map: map(24, 14, walls) });
    rounds(st, STUCK_TURNS + 1);
    expect(unit(st, 's1').pos).toEqual(at(3, 11));
    rounds(st, 2);
    expect(unit(st, 's1').pos).toEqual(at(10, 6));
  });
});

describe('«Авто» гравця — той самий бій, що й бота, і він закінчується (EARS 19, 23)', () => {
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
