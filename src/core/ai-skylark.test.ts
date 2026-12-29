// п82.5 (ADR-0366 п. 16, EARS 17): бот загону й «Авто» запускають «Жайвора» — коли й куди.
import { describe, expect, it } from 'vitest';
import {
  JAM_AP_COST,
  SKYLARK_AP,
  SKYLARK_RANGE,
  createGame,
  makeUnit,
  sideSees,
  type GameState,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { DemoSteps, LARK_MIN, LARK_PACE, LARK_SPREAD, autoBattle, botTurn, larkSpot, scoutEnemyTurn } from './ai-bot';
import { createGeoGame } from './geo';
import { findPath } from './map';
import { createMission, makeSoldier } from './mission';
import type { ObjectiveKind } from './objective';

const at = (x: number, y: number): Vec2 => ({ x, y });
const lark = (): UnitItems => ({ medkit: false, grenade: false, skylark: true });
// Стіна x = 6 з проходом унизу (y 17–19): дорога ворога від (17, 2) до висадки (2, 2) — рядком 2, униз уздовж стіни,
// проходом і вгору. Боєць s1 у висадці, s2 ближче до стіни; ворога за стіною не видно.
const WALL = new Set(Array.from({ length: 17 }, (_, y) => '6,' + y));
const HOME = at(2, 2);
const ENEMY = at(17, 2);
function scene(have: Record<string, UnitItems> = { s1: lark() }, extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState {
  const units: Unit[] = [
    makeUnit({ id: 's1', side: 'player', pos: { ...HOME } }),
    makeUnit({ id: 's2', side: 'player', pos: at(5, 9) }),
    makeUnit({ id: 'a1', side: 'alien', pos: { ...ENEMY } }),
  ];
  return createGame({ map: { width: 20, height: 20, blocked: WALL }, units, enemyZone: [ENEMY], items: have, ...extra });
}
const road = (st: GameState): Vec2[] => [ENEMY, ...(findPath(st, ENEMY, HOME, undefined, { has: () => false }) ?? [])];
const index = (st: GameState, pos: Vec2 | undefined): number => road(st).findIndex((c) => c.x === pos?.x && c.y === pos?.y);
const launches = (st: GameState): Vec2[] => st.log.flatMap((e) => (e.type === 'skylark' ? [e.pos] : []));

describe('«Жайвір» бота: коли', () => {
  it('загін нікого не бачить — запуск перший у ході, 3 AP, далі решта дій; поки апарат висить — другого немає', () => {
    const st = scene({ s1: lark(), s2: lark() });
    botTurn(st, undefined, 'cover', true);
    const own = st.log.filter((e) => 'unitId' in e);
    expect(own[0]).toMatchObject({ type: 'skylark', unitId: 's2' }); // s1 до клітинки не дістає
    expect(launches(st)).toHaveLength(1);
    expect(st.items).toMatchObject({ s1: { skylark: true }, s2: { skylark: false } });
    expect(st.skylarks).toHaveLength(1);
    expect(larkSpot(st)).toBeNull();
    delete st.skylarks;
    st.units[0].ap = 10;
    st.turn = 3;
    expect(larkSpot(st)?.unit.id).toBe('s1');
  });

  it('апарат ворога запуску не заважає', () => {
    const st = scene();
    st.turn = 4;
    st.skylarks = [{ pos: at(1, 19), side: 'alien', by: 'a1', left: 2 }];
    expect(larkSpot(st)).not.toBeNull();
  });

  it('ворога видно — не запускає, хоч дорога й невидима', () => {
    const st = scene();
    st.units.push(makeUnit({ id: 'a2', side: 'alien', pos: at(2, 8) }));
    botTurn(st, undefined, 'cover', true);
    expect(launches(st)).toEqual([]);
  });

  it('предмета немає, він уже запущений, AP замало чи боєць загинув — нікому', () => {
    const spot = (change: (st: GameState) => void): unknown => {
      const st = scene();
      st.turn = 4;
      change(st);
      return larkSpot(st);
    };
    expect(spot(() => undefined)).not.toBeNull();
    expect(spot((st) => (st.units[0].ap = SKYLARK_AP))).not.toBeNull();
    expect(spot((st) => (st.units[0].ap = SKYLARK_AP - 1))).toBeNull();
    expect(spot((st) => (st.units[0].alive = false))).toBeNull();
    expect(spot((st) => (st.items!.s1.skylark = false))).toBeNull();
    expect(spot((st) => delete st.items)).toBeNull();
  });

  it('бій з метою: «Порятунок» і «Голос» — над дорогою ворога, «Якір», гніздо й «Диверсія» — над дорогою до мети; решта й штурм бази — ні', () => {
    const allowed: ObjectiveKind[] = ['rescue', 'nest', 'voice', 'anchor', 'sabotage']; // п83.5 — ai-trap.test.ts
    const kinds: Record<ObjectiveKind, true> = {
      rescue: true,
      escort: true,
      defense: true,
      anchor: true,
      hold: true,
      nest: true,
      sabotage: true,
      courier: true,
      voice: true,
      shard: true,
      relay: true,
    };
    for (const kind of Object.keys(kinds) as ObjectiveKind[]) {
      const st = scene();
      st.turn = 4;
      st.objective = { kind, charges: [ENEMY], planted: [false], waves: [] } as unknown as GameState['objective'];
      expect(larkSpot(st) !== null, kind).toBe(allowed.includes(kind));
    }
    const base = scene({ s1: lark() }, { homeZone: [HOME] });
    base.turn = 4;
    expect(larkSpot(base)).toBeNull();
  });
});

describe('«Жайвір» бота: куди', () => {
  it('на дорогу ворога — де він має бути цього ходу; у межах дальності, на невидиму клітинку; видиму дорогу — не шукає', () => {
    const at4 = [1, 4, 6, 7, 8].map((turn) => {
      const st = scene({ s1: lark(), s2: lark() });
      st.turn = turn;
      const spot = larkSpot(st);
      if (spot) {
        expect(sideSees(st, 'player', spot.pos)).toBe(false);
        expect(Math.max(Math.abs(spot.unit.pos.x - spot.pos.x), Math.abs(spot.unit.pos.y - spot.pos.y))).toBeLessThanOrEqual(SKYLARK_RANGE);
      }
      return index(st, spot?.pos);
    });
    // хід 1 — біля зони ворогів, далі — уздовж дороги; на 8-й ворог мав уже ввійти в поле зору
    expect(at4).toEqual([4, 14, 20, 23, -1]);
    expect([LARK_PACE, LARK_SPREAD, LARK_MIN]).toEqual([4, 6, 4]); // числа виміру — docs/steps/T.784.md
  });

  it('останній контакт поза оглядом — туди, хоч дорога вже нічого не обіцяє', () => {
    const st = scene();
    st.turn = 12;
    st.units[0].pos = at(2, 8);
    expect(larkSpot(st)).toBeNull();
    // обмін вогнем у хід ворогів: ворога не видно, тож пам'ять — клітинка свого бійця з обміну
    st.units[1].pos = at(10, 14);
    st.units[2].pos = at(17, 1);
    st.log.push({ type: 'shot', shooterId: 'a1', targetId: 's2', hit: true, damage: 1, killed: false } as never);
    scoutEnemyTurn(st, st.log.length - 1);
    st.units[1].alive = false;
    expect(larkSpot(st)?.pos).toEqual(at(8, 13)); // звідти видно весь квадрат 5 × 5 довкола (10, 14) і найбільше дороги
  });

  it('дороги немає (зону замуровано) — без помилки й без запуску', () => {
    const st = scene();
    st.map = { ...st.map, blocked: new Set([...WALL, ...['6,17', '6,18', '6,19']]) };
    st.turn = 4;
    expect(larkSpot(st)).toBeNull();
  });

  it('глушник бійця AP на запуск не забирає: ворога не видно — глушити нікого', () => {
    const st = scene({ s1: { ...lark(), jammer: true } });
    st.turn = 4;
    st.units[0].ap = Math.max(JAM_AP_COST, SKYLARK_AP);
    botTurn(st, undefined, 'cover', true);
    expect(st.items!.s1).toMatchObject({ jammer: true, skylark: false });
  });
});

describe('«Жайвір» в «Авто» (EARS 17)', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6];
  const battle = (seed: number): GameState => {
    const geo = createGeoGame({ seed, spawnChance: 0 });
    geo.minute = seed * 30;
    const zone = { pos: at(3, 3), target: at(3, 3) };
    geo.probes.push({ id: 'u1', kind: 'збирач', ...zone, detected: true, status: 'приземлився', landedTicksLeft: 16 });
    const squad = ['s1', 's2', 's3', 's4'].map((id) => makeSoldier(id, id));
    const st = createMission(geo, 'u1', { squad, threat: 30 }).state;
    st.items = Object.fromEntries(squad.map((u) => [u.id, lark()]));
    return st;
  };

  it('покроковий драйвер — той самий журнал, що й авто-бій з розвідкою, з «Позицією» і без; над полем — не більше одного', () => {
    for (const hold of [false, 'cover'] as const) {
      let flown = 0;
      for (const seed of SEEDS) {
        const a = battle(seed);
        const drv = new DemoSteps(240, hold);
        let most = 0;
        while (!drv.step(a).over) most = Math.max(most, a.skylarks?.length ?? 0);
        const b = battle(seed);
        autoBattle(b, 240, undefined, hold, true);
        expect(a.log).toEqual(b.log);
        expect(most).toBeLessThanOrEqual(1);
        flown += launches(a).length;
      }
      expect(flown, String(hold)).toBeGreaterThan(0);
    }
  });
});
