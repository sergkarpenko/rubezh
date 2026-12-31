// п83.5 (ADR-0368 п. 39, EARS 24): бот загону й «Авто» пускають «Крота» — коли й куди. Пастки Розриву — ai-trap.test.ts.
import { describe, expect, it } from 'vitest';
import {
  MOLE_AP,
  MOLE_RANGE,
  createGame,
  distance,
  hasTerrainLine,
  makeUnit,
  mulberry32,
  sideSees,
  type GameMap,
  type GameState,
  type ReinforceRule,
  type Unit,
  type UnitItems,
  type Vec2,
  type Weapon,
} from './combat';
import { DemoSteps, LARK_PACE, MOLE_SPREAD, autoBattle, botTurn, moleSpot } from './ai-bot';
import { createGeoGame } from './geo';
import { createMission, makeCivilian, makeGenerator, makeSoldier } from './mission';
import type { ObjectiveKind } from './objective';
import { WEAPONS } from './weapons';

const at = (x: number, y: number): Vec2 => ({ x, y });
const kit = (more: Partial<UnitItems> = { mole: true }): UnitItems => ({ medkit: false, grenade: false, ...more });
// «Шквал» б'є на 6 клітинок: далі ворога видно, а стріляти нема по кому.
const op = (id: string, pos: Vec2, more: Partial<Unit> = {}): Unit =>
  makeUnit({ id, side: 'player', pos, hp: 20, maxHp: 20, weapon: { ...WEAPONS.shotgun }, ...more });
const foe = (id: string, pos: Vec2, more: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, hp: 20, maxHp: 20, ...more });
const field = (extra: Partial<GameMap> = {}, blocked: string[] = []): GameMap => ({
  width: 20,
  height: 20,
  blocked: new Set(blocked),
  ...extra,
});
function battle(units: Unit[], extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState {
  return createGame({ map: field(), units, rng: mulberry32(7), startingSide: 'player', items: { s1: kit() }, ...extra });
}
const spot = (s: GameState, id = 's1'): Vec2 | null =>
  moleSpot(
    s,
    s.units.find((u) => u.id === id)!,
    s.units.filter((u) => u.side === 'alien' && u.alive)
  );
const moles = (s: GameState): Vec2[] => s.log.flatMap((e) => (e.type === 'mole' ? [e.pos] : []));
const rift = (...cells: Vec2[]): ReinforceRule =>
  ({ count: cells.length, warnAfter: 1, turns: 1, cells, done: false }) as unknown as ReinforceRule;

describe('«Кріт» бота: коли', () => {
  it('стріляти нема по кому — міна на дорогу ворога, 4 AP, далі решта ходу; є по кому — постріл, і міна лишається', () => {
    const s = battle([op('s1', at(2, 2)), foe('a1', at(9, 2))]);
    botTurn(s);
    expect(s.log.filter((e) => 'unitId' in e)[0]).toMatchObject({ type: 'mole', unitId: 's1', pos: at(8, 2) });
    expect(s.items!.s1.mole).toBe(false);
    expect(s.traps).toEqual([{ kind: 'mole', pos: at(8, 2), side: 'player', by: 's1' }]);

    const near = battle([op('s1', at(2, 2)), foe('a1', at(8, 2))]);
    expect(spot(near)).toBeNull();
    botTurn(near);
    expect(moles(near)).toEqual([]);
    expect(near.log.some((e) => e.type === 'shot')).toBe(true);
    near.units[0].ap = MOLE_AP; // на постріл уже замало — можна
    near.units[0].weapon.modes = { snap: { ...near.units[0].weapon.modes.snap, apCost: MOLE_AP + 1 } } as never;
    expect(spot(near)).not.toBeNull();
  });

  it('предмета немає, він уже пущений чи AP менше за 4 — нічого; рівно 4 — пуск', () => {
    const s = battle([op('s1', at(2, 2)), op('s2', at(2, 3)), foe('a1', at(9, 2))]);
    expect(spot(s, 's2')).toBeNull();
    s.units[0].ap = MOLE_AP;
    expect(spot(s)).toEqual(at(8, 2));
    s.units[0].ap = MOLE_AP - 1;
    expect(spot(s)).toBeNull();
    s.units[0].ap = 10;
    s.items!.s1.mole = false;
    expect(spot(s)).toBeNull();
    delete s.items;
    expect(spot(s)).toBeNull();
  });

  it('«Гейзер»: пострілу крізь дим немає, а струмінь дістає — не міна; з «Гартом» на тому самому місці — міна', () => {
    const spotWith = (weapon: Weapon): Vec2 | null => {
      const s = battle([op('s1', at(2, 2), { weapon }), op('s2', at(5, 7)), foe('a1', at(5, 2))]);
      s.smoke = [{ cells: [at(3, 2)], left: 3, side: 'player' }];
      return spot(s);
    };
    expect(spotWith(WEAPONS.rifle)).toEqual(at(4, 2));
    expect(spotWith(WEAPONS.jet)).toBeNull();
  });

  it('нерухомі — якір, вузол щита, Матка — дороги не мають: міни на них бот не витрачає', () => {
    for (const more of [{ anchor: true }, { node: true }, { kind: 'queen' as const }]) {
      const s = battle([op('s1', at(2, 2)), foe('a1', at(9, 2), more)]);
      s.objective = { kind: 'anchor' } as GameState['objective'];
      expect(spot(s), JSON.stringify(more)).toBeNull();
      s.units.push(foe('a2', at(9, 6)));
      expect(spot(s), JSON.stringify(more)).not.toBeNull();
    }
  });

  it('нікого не видно — на дорогу із зони ворогів лише там, де загін не йде до мети: бій без мети, «Оборона», «Остання оборона», Аватар', () => {
    const allowed: ObjectiveKind[] = ['defense', 'hold', 'voice'];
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
    const quiet = (kind?: ObjectiveKind, wave = false): Vec2 | null => {
      const s = battle([op('s1', at(2, 2)), foe('a1', at(17, 17), { alive: false })], { enemyZone: [at(9, 2)] });
      if (kind) s.objective = { kind, zone: [at(2, 2)], waves: [] } as unknown as GameState['objective'];
      if (wave) s.reinforce = rift(at(5, 0));
      return spot(s);
    };
    expect(quiet()).toEqual(at(8, 2)); // клітинка зони — за 7, поза дальністю
    for (const kind of Object.keys(kinds) as ObjectiveKind[]) {
      expect(quiet(kind) !== null, kind).toBe(allowed.includes(kind));
      expect(quiet(kind, true), kind).toEqual(at(5, 0)); // ⚑ видно всім — там міна доречна в будь-якій місії
    }
  });
});

describe('«Кріт» бота: куди', () => {
  it('⚑ — на саму клітинку розриву; клітинки, спільні для двох доріг, важать разом', () => {
    const s = battle([op('s1', at(2, 2))]);
    s.reinforce = rift(at(5, 0));
    expect(spot(s)).toEqual(at(5, 0));
    // дороги двох ворогів сходяться в проході ящиків (огляду не закривають): (7, 2) — третя клітинка обох, (8, 1) — перша однієї
    const low = new Set([...Array(20).keys()].flatMap((y) => (y === 2 ? [] : ['6,' + y])));
    const two = battle([op('s1', at(2, 2)), foe('a1', at(9, 1)), foe('a2', at(9, 3))], { map: field({ low }) });
    expect(spot(two)).toEqual(at(7, 2));
    two.units.pop();
    expect(spot(two)).toEqual(at(8, 1));
    // рівна вага — дорога першого за порядком юнітів
    expect(spot(battle([op('s1', at(10, 10)), foe('a1', at(17, 10)), foe('a2', at(3, 10))]))).toEqual(at(16, 10));
    expect(MOLE_SPREAD).toBe(6); // число виміру — docs/steps/T.793.md
  });

  it('нікого не видно — де ворог має бути цього ходу: щоходу на 4 клітинки ближче', () => {
    const wall = [...Array(17).keys()].map((y) => '6,' + y); // прохід — рядки 17–19
    const pos = [1, 2, 4, 5].map((turn) => {
      const s = battle([op('s1', at(3, 17)), foe('a1', at(19, 0), { alive: false })], { map: field({}, wall), enemyZone: [at(17, 17)] });
      s.turn = turn;
      return spot(s);
    });
    // дорога — рядком 17: до 9-ї клітинки (дальність) міна чекає в найдальшій досяжній, далі — попереду ворога
    expect(pos).toEqual([at(9, 17), at(9, 17), at(5, 17), null]);
    expect(LARK_PACE).toBe(4);
  });

  it('«Оборона» й «Ретранслятор» — дорога до генератора й зони, а не до бійця', () => {
    const near = { weapon: { ...WEAPONS.rifle, range: 3 } }; // стріляти нема по кому
    const gen = makeGenerator(at(10, 16));
    const s = battle([op('s1', at(15, 10), near), gen, foe('a1', at(10, 10))]);
    expect(spot(s)).toEqual(at(11, 10));
    s.objective = { kind: 'defense', id: gen.id, waves: [] } as unknown as GameState['objective'];
    expect(spot(s)).toEqual(at(10, 11));
    const r = battle([op('s1', at(15, 10), near), foe('a1', at(10, 10))]);
    r.objective = { kind: 'relay', zone: [at(10, 16)], waves: [] } as unknown as GameState['objective'];
    expect(spot(r)).toEqual(at(10, 11));
  });

  it('у вибуху немає своїх, і ланцюгом бочок теж; дальність 6 з лінією; під ворогом і впритул до своєї чи поміченої — ні', () => {
    const s = battle([op('s1', at(2, 2)), foe('a1', at(9, 2))]);
    expect(distance(s.units[0].pos, spot(s)!)).toBe(MOLE_RANGE);
    const pair = battle([op('s1', at(4, 2)), op('s2', at(8, 3)), foe('a1', at(12, 2))]);
    expect(spot(pair)).toEqual(at(10, 2)); // дорога — до s2; (9, 2) і (8, 2) — його хрест, (11, 2) — за 7
    pair.units[0].pos = at(2, 2);
    expect(spot(pair)).toBeNull(); // краще нічого, ніж під своїм
    pair.units[1].alive = false; // загиблий ні дороги, ні міни не займає
    pair.units[2].pos = at(9, 3);
    expect(spot(pair)).toEqual(at(8, 3));
    // бочки (8, 3)…(8, 5): вибух на (8, 2) доходить ланцюгом до s2; без середньої — ні
    const chain = (...barrels: string[]): Vec2 | null =>
      spot(
        battle([op('s1', at(5, 2), { weapon: { ...WEAPONS.rifle, range: 3 } }), op('s2', at(8, 6)), foe('a1', at(9, 2))], {
          map: field({ barrels: new Set(barrels) }),
        })
      );
    expect(chain('8,3', '8,5')).toEqual(at(8, 2));
    expect(chain('8,3', '8,4', '8,5')).toEqual(at(7, 2));

    // цивільний і генератор — теж свої
    for (const guest of [makeCivilian(0), makeGenerator(at(0, 0))]) {
      const s = battle([op('s1', at(2, 2)), foe('a1', at(9, 2))]);
      s.units.push(Object.assign(guest, { pos: at(8, 1) }));
      expect(spot(s), guest.id).toBeNull();
    }

    const mined = battle([op('s1', at(2, 2)), foe('a1', at(9, 2))]);
    mined.traps = [{ kind: 'mole', pos: at(8, 2), side: 'player', by: 's2' }];
    expect(spot(mined)).toEqual(at(6, 2));
    mined.traps = [{ kind: 'rift', pos: at(8, 3), side: 'alien', by: 'rift-trap' }]; // непоміченої бот не знає
    expect(spot(mined)).toEqual(at(8, 2));
    mined.traps[0].seen = true;
    expect(spot(mined)).toEqual(at(6, 2));
    const wall = battle([op('s1', at(2, 2)), foe('a1', at(9, 2))], { map: field({}, ['5,2']) });
    const open = spot(wall)!; // (8, 2) — на дальності, але за стіною
    expect(open).not.toEqual(at(8, 2));
    expect(hasTerrainLine(wall, at(2, 2), open)).toBe(true);
  });

  it('туман: невидимого ворога на ⚑ бот не знає — міна на саму ⚑, як і без нього', () => {
    const s = battle([op('s1', at(5, 5)), foe('g', at(5, 0))], { map: field({ vision: 4 }) });
    s.reinforce = rift(at(5, 0));
    expect(sideSees(s, 'player', at(5, 0))).toBe(false);
    expect(moleSpot(s, s.units[0], [])).toEqual(at(5, 0));
  });

  it('штурм бази: нікого не видно — теж на дорогу із зони ворогів', () => {
    const s = battle([op('s1', at(2, 2))], { enemyZone: [at(9, 2)], homeZone: [at(2, 2)] });
    expect(spot(s)).toEqual(at(8, 2));
  });

  it('дороги немає — нічого й без помилки', () => {
    const wall = [...Array(20).keys()].map((y) => '6,' + y);
    const s = battle([op('s1', at(2, 2)), foe('a1', at(12, 2))], { map: field({}, wall) });
    expect(spot(s)).toBeNull();
    expect(() => botTurn(s)).not.toThrow();
  });
});

describe('«Кріт» в «Авто» (EARS 24)', () => {
  const fight = (seed: number): GameState => {
    const geo = createGeoGame({ seed, spawnChance: 0 });
    geo.minute = seed * 30;
    const zone = { pos: at(3, 3), target: at(3, 3) };
    geo.probes.push({ id: 'u1', kind: 'збирач', ...zone, detected: true, status: 'приземлився', landedTicksLeft: 16 });
    const squad = ['s1', 's2', 's3', 's4'].map((id) => makeSoldier(id, id));
    const st = createMission(geo, 'u1', { squad, threat: 30 }).state;
    st.items = Object.fromEntries(squad.map((u) => [u.id, kit()]));
    return st;
  };

  it('покроковий драйвер — той самий журнал, що й авто-бій, з «Позицією» і без; міни лягають і спрацьовують', () => {
    for (const hold of [false, 'cover'] as const) {
      let laid = 0;
      let sprung = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const a = fight(seed);
        const drv = new DemoSteps(240, hold);
        while (!drv.step(a).over);
        const b = fight(seed);
        autoBattle(b, 240, undefined, hold, true);
        expect(a.log).toEqual(b.log);
        laid += moles(a).length;
        sprung += a.log.filter((e) => e.type === 'grenade' && e.mine).length;
      }
      expect(laid, String(hold)).toBeGreaterThan(0);
      expect(sprung, String(hold)).toBeGreaterThan(0);
    }
  });
});
