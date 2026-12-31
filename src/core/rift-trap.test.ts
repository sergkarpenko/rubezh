// «Пастка Розриву» (ADR-0368 п. 26–34, 48; EARS 6, 8, 10–16): що її зводить, зупинка руху, хто її помічає, шлях в обхід,
// постріл і чужий вибух, розкладка для десяти видів наступу. Міна «Кріт» — mole.test.ts.
import { describe, expect, it } from 'vitest';
import {
  RIFLE,
  RIFT_TRAP_ID,
  RIFT_TRAP_SIGHT,
  SKYLARK_VISION,
  calculateHitChance,
  createGame,
  distance,
  endTurn,
  isImpassable,
  launchMole,
  launchSkylark,
  makeUnit,
  moveUnit,
  mulberry32,
  shootBarrel,
  shootTrap,
  shotBonus,
  throwGrenade,
  type GameEvent,
  type GameMap,
  type GameState,
  type ShotMode,
  type StatefulRng,
  type Trap,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { aiStep } from './ai';
import { completeGate, createAssault, createGateMission, createHeartMission } from './assault';
import { createFinaleMission, createSortieMission } from './beyond';
import { makeEnemy } from './enemies';
import { INCIDENT_TYPES, createIncidents, type IncidentType } from './incidents';
import { useBlink } from './loot';
import { findPath, reachableCells } from './map';
import {
  RIFT_TRAPS,
  RIFT_TRAP_GAP,
  RIFT_TRAP_SQUAD_GAP,
  SPAWN_CELLS,
  createIncidentMission,
  createMission,
  createRiteMission,
  createRitualMission,
  createSealMission,
  createStormMission,
  layRiftTraps,
  makeCivilian,
  makeGenerator,
  makeSoldier,
  makeTechnomancer,
  reachable,
} from './mission';
import { REGION_IDS } from './regions';
import { RuleError } from './rules';
import { createParty, type Party } from './save';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, completeSortie, enterThirdGoal } from './third-goal';
import { campaignTick } from './campaign';
import { WEAPONS } from './weapons';

const at = (x: number, y: number): Vec2 => ({ x, y });
const field = (extra: Partial<GameMap> = {}, blocked: string[] = []): GameMap => ({
  width: 20,
  height: 20,
  blocked: new Set(blocked),
  ...extra,
});
const op = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, hp: 20, maxHp: 20, ...init });
const foe = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, hp: 20, maxHp: 20, ...init });
const trap = (pos: Vec2, seen = false): Trap => ({ kind: 'rift', pos, side: 'alien', by: RIFT_TRAP_ID, ...(seen ? { seen: true } : {}) });
const kit = (more: Partial<UnitItems>): UnitItems => ({ medkit: false, grenade: false, ...more });
const battle = (units: Unit[], traps: Trap[], map = field(), p0: Partial<UnitItems> = {}, seed = 7): GameState => {
  const s = createGame({ map, units, rng: mulberry32(seed), startingSide: 'player', items: { p0: kit(p0) } });
  s.traps = traps;
  return s;
};
const rngOf = (s: GameState): number => (s.rng as StatefulRng).state;
const snap = (s: GameState): string => JSON.stringify([s.units, s.items, s.traps, s.log, s.turn, s.activeSide, rngOf(s)]);
const types = (s: GameState): string[] => s.log.map((e) => e.type);
const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
type Blast = Extract<GameEvent, { type: 'grenade' }>;
const blasts = (s: GameState): Blast[] => s.log.filter((e): e is Blast => e.type === 'grenade');
const seenAt = (s: GameState): (Vec2 | string)[] => s.log.flatMap((e) => (e.type === 'trap_seen' ? [e.unitId ?? 'Жайвір', e.pos] : []));
const far = foe('z', at(18, 18));

describe('«Пастка Розриву»: спрацювання (EARS 8, 10, 16)', () => {
  it('крок бійця: пастки немає, вибух — хрест 3–5 одним кидком усім, і демонам; рух перервано, AP лишились', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = battle(
        [op('p0', at(2, 2)), op('p1', at(4, 3)), foe('a0', at(5, 2)), foe('a1', at(6, 2))],
        [trap(at(4, 2))],
        field(),
        {},
        seed
      );
      const dice = mulberry32(seed);
      moveUnit(s, 'p0', [at(3, 2), at(4, 2), at(4, 1), at(5, 1)]);
      const dmg = 3 + Math.floor(dice() * 3);
      expect([unit(s, 'p0').pos, unit(s, 'p0').ap]).toEqual([at(4, 2), 8]);
      expect(['p0', 'p1', 'a0', 'a1'].map((id) => unit(s, id).hp)).toEqual([20 - dmg, 20 - dmg, 20 - dmg, 20]);
      expect(types(s)).toEqual(['move', 'move', 'grenade']);
      expect(blasts(s)[0]).toEqual({
        type: 'grenade',
        unitId: RIFT_TRAP_ID,
        center: at(4, 2),
        hits: ['p0', 'p1', 'a0'].map((unitId) => ({ unitId, damage: dmg })),
        trap: true,
      });
      expect([s.traps, rngOf(s)]).toEqual([undefined, dice.state]);
      moveUnit(s, 'p0', [at(4, 1)]); // той самий хід — далі новим наказом
      expect(unit(s, 'p0').pos).toEqual(at(4, 1));
    }
  });

  it('цивільний і техномант ескорту — теж; «Стрибок» бійця — теж, і до помічання', () => {
    const civ = makeCivilian(0);
    const tech = makeTechnomancer();
    for (const u of [civ, tech]) {
      u.pos = at(2, 2);
      const s = battle([u, op('p1', at(9, 9)), foe('z', at(18, 18))], [trap(at(3, 2)), trap(at(3, 4))]);
      moveUnit(s, u.id, [at(3, 2), at(4, 2)]);
      expect([u.pos, blasts(s).length]).toEqual([at(3, 2), 1]);
    }
    const s = battle([op('p0', at(2, 2)), foe('z', at(18, 18))], [trap(at(5, 2)), trap(at(5, 4))], field(), { loot: 'blink' });
    useBlink(s, 'p0', at(5, 2));
    expect(types(s)).toEqual(['blink', 'grenade', 'trap_seen']);
    expect(s.traps).toEqual([trap(at(5, 4), true)]);
    const near = battle([op('p0', at(2, 2)), op('p1', at(9, 9)), foe('z', at(18, 18))], [trap(at(9, 11))], field(), { loot: 'blink' });
    useBlink(near, 'p0', at(5, 2)); // помічає лише той, хто стрибнув
    expect([types(near), near.traps]).toEqual([['blink'], [trap(at(9, 11))]]);
  });

  it('вибух — до дозору демонів по цьому кроку; загиблого дозор не чіпає', () => {
    const scene = (hp: number): GameState => {
      const s = battle([op('p0', at(2, 2), { hp }), foe('a0', at(8, 2))], [trap(at(3, 2))]);
      unit(s, 'a0').overwatch = true;
      moveUnit(s, 'p0', [at(3, 2), at(4, 2)]);
      return s;
    };
    const alive = scene(20);
    expect(types(alive)).toEqual(['move', 'grenade', 'overwatch', 'shot'].filter((t) => types(alive).includes(t)));
    expect(types(alive).indexOf('grenade')).toBeLessThan(types(alive).indexOf('shot'));
    expect(types(alive)).toContain('shot');
    expect(unit(alive, 'p0').pos).toEqual(at(3, 2));
    const dead = scene(1);
    expect(types(dead)).toEqual(['move', 'death', 'grenade']);
    expect(unit(dead, 'a0').overwatch).toBe(true);
  });

  it('убивство — нікому: ні демонам, ні загонові; подія смерті — з id пастки', () => {
    const s = battle([op('p0', at(2, 2)), op('p1', at(3, 3), { hp: 1 }), foe('a0', at(4, 2), { hp: 1 })], [trap(at(3, 2))]);
    moveUnit(s, 'p0', [at(3, 2)]);
    expect(s.log.filter((e) => e.type === 'death')).toEqual([
      { type: 'death', unitId: 'p1', killerId: RIFT_TRAP_ID },
      { type: 'death', unitId: 'a0', killerId: RIFT_TRAP_ID },
    ]);
    expect(s.units.map((u) => u.kills)).toEqual([0, 0, 0]);
  });

  it('«Щит» і «Оберіг» поглинають; бочка й підривник — ланцюгом; привида вибух не розкриває', () => {
    const ghost = makeEnemy('shadow', 'g', 0, at(3, 1));
    ghost.hp = ghost.maxHp = 20;
    const bomber = makeEnemy('bomber', 'b', 0, at(4, 2));
    bomber.hp = 1;
    const s = battle(
      [op('p0', at(2, 2)), op('p1', at(2, 2 + 5)), ghost, bomber],
      [trap(at(3, 2))],
      field({ low: new Set(['3,3']), barrels: new Set(['3,3']) }),
      { shield: true }
    );
    moveUnit(s, 'p0', [at(3, 2)]);
    expect(blasts(s).map((b) => [b.trap, b.barrel, b.bomb])).toEqual([
      [true, undefined, undefined],
      [undefined, undefined, true],
      [undefined, true, undefined],
    ]);
    expect(blasts(s)[0].hits.find((h) => h.unitId === 'p0')?.damage).toBe(0);
    expect(s.map.barrels?.size).toBe(0);
    expect(unit(s, 'g').hp).toBeLessThan(20);
    expect(unit(s, 'g').revealed).toBeUndefined();
    const w = battle([op('p0', at(2, 2), { ward: 9 }), far], [trap(at(3, 2))]);
    moveUnit(w, 'p0', [at(3, 2)]);
    expect([unit(w, 'p0').hp, types(w)]).toEqual([20, ['move', 'ward_hit', 'grenade']]);
  });

  it('демони ходять по пастках вільно, і ШІ їх не враховує: хід той самий, що й без них, RNG — теж', () => {
    const scene = (traps: Trap[]): GameState => {
      const s = battle([op('p0', at(2, 2)), foe('a0', at(12, 2)), makeEnemy('hound', 'h', 0, at(12, 4))], traps);
      s.cover = true;
      endTurn(s);
      for (let i = 0; i < 40 && s.activeSide === 'alien'; i++) if (!aiStep(s)) break;
      return s;
    };
    const row: Trap[] = [];
    for (let x = 4; x < 12; x++) for (let y = 0; y < 8; y++) row.push(trap(at(x, y), (x + y) % 2 === 0)); // і помічені
    const [bare, laid] = [scene([]), scene(row)];
    const walked = laid.log.filter((e) => e.type === 'move' && e.to.x < 12 && e.to.x > 3);
    expect(walked.length).toBeGreaterThan(0);
    expect(laid.log.filter((e) => e.type !== 'trap_seen')).toEqual(bare.log);
    expect([laid.units, rngOf(laid), laid.traps?.length]).toEqual([bare.units, rngOf(bare), row.length]);
  });

  it('на одній клітинці з «Кротом»: під бійцем вибухає пастка й знищує міну, під демоном — міна й мовчки знімає непомічену', () => {
    const scene = (): GameState => {
      const s = battle([op('p0', at(2, 2)), foe('a0', at(6, 2))], [trap(at(4, 2))], field(), { mole: true });
      launchMole(s, 'p0', at(4, 2));
      expect(s.traps?.map((t) => t.kind)).toEqual(['rift', 'mole']);
      s.log.length = 0;
      return s;
    };
    const own = scene();
    moveUnit(own, 'p0', [at(3, 2), at(4, 2)]);
    expect([types(own), own.traps]).toEqual([['move', 'move', 'grenade', 'mole_lost'], undefined]);
    expect(blasts(own)[0].trap).toBe(true);
    const theirs = scene();
    endTurn(theirs);
    theirs.log.length = 0;
    delete theirs.traps![0].seen; // початок ходу загону міг би її помітити — тут важлива непомічена
    moveUnit(theirs, 'a0', [at(5, 2), at(4, 2), at(4, 3)]);
    expect([types(theirs), theirs.traps]).toEqual([['move', 'move', 'grenade', 'move'], undefined]);
    expect(blasts(theirs)[0].mine).toBe(true);
  });
});

describe('«Пастка Розриву»: хто й коли її помічає (EARS 11, 12)', () => {
  it('кінець руху — за 2 клітинки; за 3 і посеред руху — ні; подія раз, позначка — до кінця бою', () => {
    const cells = [at(4, 4), at(9, 2), at(12, 2)]; // повз першу — на бігу, другу видно з кінця, третю — ні
    const s = battle(
      [op('p0', at(2, 2)), foe('z', at(18, 18))],
      cells.map((c) => trap(c))
    );
    const path = [3, 4, 5, 6, 7].map((x) => at(x, 2));
    moveUnit(s, 'p0', path);
    expect(seenAt(s)).toEqual(['p0', at(9, 2)]);
    expect(types(s)).toEqual([...path.map(() => 'move'), 'trap_seen']);
    expect(s.traps?.map((t) => t.seen)).toEqual([undefined, true, undefined]);
    moveUnit(s, 'p0', [at(6, 2)]); // відійшов на 3 — позначка лишилась; перша тепер за 2 по діагоналі
    expect(seenAt(s)).toEqual(['p0', at(9, 2), 'p0', at(4, 4)]);
    expect(s.traps?.map((t) => t.seen)).toEqual([true, true, undefined]);
    for (let i = 0; i < 4; i++) endTurn(s);
    expect(seenAt(s)).toHaveLength(4);
    expect(RIFT_TRAP_SIGHT).toBe(2);
  });

  it('рух, що нікуди не привів, і чужий рух нічого не помічають; помічає той, хто рухався', () => {
    const s = battle([op('p0', at(2, 2)), op('p1', at(10, 10)), foe('z', at(18, 18))], [trap(at(4, 2)), trap(at(10, 12))]);
    moveUnit(s, 'p0', []);
    expect(seenAt(s)).toEqual([]);
    moveUnit(s, 'p0', [at(2, 3)]);
    expect(seenAt(s)).toEqual(['p0', at(4, 2)]);
  });

  it('початок ходу загону — кожен, хто стоїть, першим за порядком юнітів; у хід ворогів — ніхто', () => {
    const s = battle([op('p0', at(2, 2)), op('p1', at(4, 2)), foe('z', at(18, 18))], [trap(at(3, 4)), trap(at(6, 2)), trap(at(7, 2))]);
    endTurn(s);
    expect(seenAt(s)).toEqual([]);
    endTurn(s);
    expect(seenAt(s)).toEqual(['p0', at(3, 4), 'p1', at(6, 2)]);
    expect(types(s)).toEqual(['turn', 'turn', 'trap_seen', 'trap_seen']);
  });

  it('демони й апарат чужої сторони пасток не «помічають»: ні у свій хід, ні на початку ходу загону', () => {
    const s = battle([op('p0', at(12, 12)), foe('a0', at(3, 2))], [trap(at(4, 2))]);
    s.skylarks = [{ pos: at(4, 3), side: 'alien', by: 'a0', left: 9 }];
    endTurn(s);
    moveUnit(s, 'a0', [at(3, 3)]);
    endTurn(s);
    expect([types(s), s.traps]).toEqual([['turn', 'move', 'turn'], [trap(at(4, 2))]]);
  });

  it('лише з лінією огляду й лише юніт з оглядом: стіна й дим закривають, генератор не помічає, цивільний — так, загиблий — ні', () => {
    const start = (units: Unit[], map = field(), smoke = false): (Vec2 | string)[] => {
      const s = battle([...units, foe('z', at(18, 18))], [trap(at(4, 2))], map);
      if (smoke) s.smoke = [{ cells: [at(3, 2)], left: 9, side: 'player' }];
      endTurn(s);
      endTurn(s);
      return seenAt(s);
    };
    expect(start([op('p0', at(2, 2))])).toEqual(['p0', at(4, 2)]);
    expect(start([op('p0', at(2, 2))], field({}, ['3,2']))).toEqual([]);
    expect(start([op('p0', at(2, 2))], field(), true)).toEqual([]);
    expect(start([makeGenerator(at(3, 2)), op('p0', at(12, 12))])).toEqual([]);
    expect(start([op('p0', at(3, 2), { hp: 0, alive: false }), op('p1', at(12, 12))])).toEqual([]);
    const civ = makeCivilian(0);
    civ.pos = at(3, 3);
    expect(start([civ])).toEqual([civ.id, at(4, 2)]);
  });

  it('«Жайвір»: за 4 клітинки з лінією огляду — у мить запуску й на початку ходу загону; за 5 — ні, і під ліхтарем', () => {
    const lit = field({ vision: 3, lit: new Set(['15,8']) });
    const s = battle([op('p0', at(2, 8)), foe('z', at(18, 18))], [trap(at(14, 8)), trap(at(15, 8)), trap(at(10, 11))], lit, {
      skylark: true,
    });
    s.map = { ...s.map, blocked: new Set(['10,10']) };
    launchSkylark(s, 'p0', at(10, 8));
    expect(types(s)).toEqual(['skylark', 'trap_seen']);
    expect(seenAt(s)).toEqual(['Жайвір', at(14, 8)]);
    expect(s.log[1]).toEqual({ type: 'trap_seen', pos: at(14, 8) });
    s.map = { ...s.map, blocked: new Set() };
    moveUnit(s, 'p0', [at(2, 9)]); // рух бійця апаратові огляду не оновлює
    endTurn(s);
    expect(seenAt(s)).toHaveLength(2);
    endTurn(s);
    expect(seenAt(s).slice(2)).toEqual(['Жайвір', at(10, 11)]);
    expect(SKYLARK_VISION).toBe(4);
    s.traps!.push(trap(at(9, 8)));
    endTurn(s);
    endTurn(s); // апарат згас на початку цього ходу
    expect(types(s).slice(-2)).toEqual(['skylark_end', 'turn']);
    expect(s.traps?.at(-1)?.seen).toBeUndefined();
  });

  it('невидимий демон на лінії огляду «Жайвора» не заступає пастки, видимий — заступає', () => {
    const launch = (init: Partial<Unit>): (Vec2 | string)[] => {
      const g = Object.assign(makeEnemy('shadow', 'g', 0, at(10, 2)), init);
      const s = battle([op('p0', at(2, 2)), g], [trap(at(12, 2))], field(), { skylark: true });
      launchSkylark(s, 'p0', at(8, 2));
      return seenAt(s);
    };
    expect(launch({})).toEqual(['Жайвір', at(12, 2)]);
    expect(launch({ revealed: true })).toEqual([]);
  });

  it('у мить запуску дивиться лише новий апарат; помітили й боєць, і апарат — подія з іменем бійця', () => {
    const s = battle([op('p0', at(2, 2)), op('p1', at(3, 2)), foe('z', at(18, 18))], [], field(), { skylark: true });
    s.items!.p1 = kit({ skylark: true });
    launchSkylark(s, 'p0', at(8, 2));
    s.traps = [trap(at(8, 4)), trap(at(4, 3))];
    launchSkylark(s, 'p1', at(3, 12));
    expect(seenAt(s)).toEqual([]);
    s.skylarks!.push({ pos: at(4, 4), side: 'player', by: 'p0', left: 2 });
    endTurn(s);
    endTurn(s);
    expect(seenAt(s)).toEqual(['Жайвір', at(8, 4), 'p0', at(4, 3)]);
  });

  it('непомічена до спрацювання: бій до вибуху — той самий, що й без неї (журнал, RNG, шлях, зона руху)', () => {
    const run = (traps: Trap[]): [GameState, string] => {
      const s = battle([op('p0', at(2, 2)), op('p1', at(2, 4)), foe('a0', at(13, 3))], traps, field(), { grenade: true });
      const path = findPath(s, at(2, 2), at(9, 2))!;
      const zone = [...reachableCells(s, at(2, 2), 10)];
      throwGrenade(s, 'p0', at(6, 4));
      moveUnit(s, 'p1', [at(3, 4)]);
      endTurn(s);
      for (let i = 0; i < 40; i++) if (!aiStep(s)) break;
      endTurn(s);
      return [s, JSON.stringify([path, zone, s.log, s.units, rngOf(s)])];
    };
    const [bare, a] = run([]);
    const [laid, b] = run([trap(at(7, 2)), trap(at(6, 4)), trap(at(9, 8))]); // друга — під гранатою: знято мовчки
    expect(b).toBe(a);
    expect(laid.traps?.map((t) => t.pos)).toEqual([at(7, 2), at(9, 8)]);
    expect(bare.log.length).toBeGreaterThan(5);
  });
});

describe('шлях гравця (EARS 13)', () => {
  const corridor = field(
    {},
    [...Array(20).keys()].flatMap((x) => (x === 5 ? [] : [x + ',3']))
  ); // стіна y = 3 з проходом у (5, 3)

  it('через помічену — в обхід, через непомічену — навпростець; у саму помічену — веде', () => {
    const s = battle([op('p0', at(2, 2)), far], [trap(at(4, 2))]);
    const go = (to: Vec2): Vec2[] | null => findPath(s, at(2, 2), to);
    expect(go(at(6, 2))).toHaveLength(4);
    expect(go(at(6, 2))).toContainEqual(at(4, 2));
    s.traps![0].seen = true;
    expect(go(at(6, 2))).toHaveLength(6);
    expect(go(at(6, 2))).not.toContainEqual(at(4, 2));
    expect(go(at(4, 2))).toEqual([at(3, 2), at(4, 2)]);
  });

  it('єдиний прохід під поміченою: далі шляху немає, на неї — є; зона руху — те саме, що findPath', () => {
    const s = battle([op('p0', at(5, 1)), far], [trap(at(5, 3), true)], corridor);
    expect(findPath(s, at(5, 1), at(5, 5))).toBeNull();
    expect(findPath(s, at(5, 1), at(5, 3))).toHaveLength(2);
    const zone = reachableCells(s, at(5, 1), 6);
    expect([zone.has('5,3'), zone.has('5,4')]).toEqual([true, false]);
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 20; x++) {
        const p = findPath(s, at(5, 1), at(x, y));
        expect(zone.has(x + ',' + y), x + ',' + y).toBe(p !== null && p.length > 0 && p.length <= 6);
      }
    delete s.traps![0].seen;
    expect(findPath(s, at(5, 1), at(5, 5))).toHaveLength(4);
    expect(reachableCells(s, at(5, 1), 6).has('5,4')).toBe(true);
  });

  it('демонам помічені пастки й «Кроти» шляху не міняють; гадана дорога без юніта на старті — теж', () => {
    const s = battle([op('p0', at(2, 9)), foe('a0', at(5, 5))], [trap(at(5, 3), true)], corridor);
    s.traps!.push({ kind: 'mole', pos: at(5, 4), side: 'player', by: 'p0' });
    expect(findPath(s, at(5, 5), at(5, 1))).toHaveLength(4);
    expect(findPath(s, at(5, 6), at(5, 1))).toHaveLength(7); // повз демона на (5, 5)
  });
});

describe('постріл по пастці й чужий вибух (EARS 6, 14)', () => {
  const scene = (seed = 7, init: Partial<Unit> = {}): GameState =>
    battle([op('p0', at(2, 2), init), op('p1', at(2, 9)), foe('z', at(18, 18))], [trap(at(6, 2), true)], field(), {}, seed);

  it('AP режиму, шанс і кидки — як по бочці; влучання знімає без вибуху, промах — лишає', () => {
    const got = { hit: 0, miss: 0 };
    for (const mode of ['snap', 'aimed', 'auto'] as ShotMode[])
      for (let seed = 1; seed <= 8; seed++) {
        const s = scene(seed);
        const twin = battle([op('p0', at(2, 2)), far], [], field({ low: new Set(['6,2']), barrels: new Set(['6,2']) }), {}, seed);
        const { hit } = shootTrap(s, 'p0', at(6, 2), mode);
        const dice = mulberry32(seed);
        const chance = calculateHitChance(unit(s, 'p0'), mode);
        let shots = 1;
        while (dice() >= chance && shots < RIFLE.modes[mode].shots) shots++;
        const fired = s.log.filter((e) => e.type === 'barrel_shot');
        expect(fired).toHaveLength(shots);
        expect(shootBarrel(twin, 'p0', at(6, 2), mode).hit).toBe(hit);
        expect(fired).toEqual(twin.log.filter((e) => e.type === 'barrel_shot').map((e) => ({ ...e, trap: true })));
        expect(twin.log.some((e) => 'trap' in e)).toBe(false);
        expect([unit(s, 'p0').ap, unit(s, 'p0').hp]).toEqual([10 - RIFLE.modes[mode].apCost, 20]);
        expect([rngOf(s), blasts(s)]).toEqual([dice.state, []]);
        expect(s.log.slice(shots)).toEqual(hit ? [{ type: 'trap_cleared', pos: at(6, 2) }] : []);
        expect(s.traps).toEqual(hit ? undefined : [trap(at(6, 2), true)]);
        got[hit ? 'hit' : 'miss']++;
      }
    expect([got.hit > 0, got.miss > 0]).toEqual([true, true]);
  });

  it('відмови — з причиною й без зміни стану: немає (і непомічена, і своя міна), далеко, лінія, AP, режим, видимий ворог', () => {
    const refuse = (s: GameState, pos: Vec2, text: string | RegExp, mode: ShotMode = 'snap', id = 'p0'): void => {
      const before = snap(s);
      expect(() => shootTrap(s, id, pos, mode)).toThrow(text);
      expect(snap(s)).toBe(before);
    };
    const s = scene();
    refuse(s, at(7, 2), /^Тут немає пастки$/);
    expect(() => shootTrap(s, 'p0', at(7, 2), 'snap')).toThrow(RuleError);
    s.traps!.push(trap(at(5, 5)), { kind: 'mole', pos: at(4, 4), side: 'player', by: 'p0' }, trap(at(18, 2), true), trap(at(2, 6), true));
    refuse(s, at(5, 5), /^Тут немає пастки$/);
    refuse(s, at(4, 4), /^Тут немає пастки$/);
    refuse(s, at(18, 2), /^Пастка поза дальністю зброї$/);
    s.map = { ...s.map, blocked: new Set(['2,4']) };
    refuse(s, at(2, 6), 'Немає лінії вогню');
    unit(s, 'p0').ap = 0;
    refuse(s, at(6, 2), 'Недостатньо очок дій');
    unit(s, 'p0').ap = 10;
    unit(s, 'p0').weapon = WEAPONS.sniper; // лише «прицільний»
    refuse(s, at(6, 2), 'не має режиму');
    const on = scene();
    on.units.push(foe('a0', at(6, 2)));
    refuse(on, at(6, 2), 'На пастці видимий ворог');
    const civ = makeCivilian(0);
    on.units.push(civ);
    refuse(on, at(6, 2), 'Цивільний', 'snap', civ.id);
    const gen = makeGenerator(at(9, 9));
    on.units.push(gen);
    refuse(on, at(6, 2), new RuleError('fire.generator').message, 'snap', gen.id);
  });

  it('балкон, «Приціл» і доктрина додають до шансу, як у пострілі по бочці', () => {
    const hits = (bonus: (s: GameState) => void): number => {
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const s = scene(seed, { firingAccuracy: 0.2 });
        bonus(s);
        const chance = calculateHitChance(unit(s, 'p0'), 'snap', undefined, undefined, shotBonus(s, unit(s, 'p0')));
        const want = mulberry32(seed)() < chance;
        expect(shootTrap(s, 'p0', at(6, 2), 'snap').hit).toBe(want);
        if (want) n++;
      }
      return n;
    };
    const plain = hits(() => {});
    expect(hits((s) => void (s.map = { ...s.map, balconies: new Set(['2,2']) }))).toBeGreaterThan(plain);
    expect(hits((s) => void (unit(s, 'p0').weapon = { ...RIFLE, accBonus: 0.3 }))).toBeGreaterThan(plain);
    expect(hits((s) => void (s.doctrine = { acc: { p0: 0.3 } } as GameState['doctrine']))).toBeGreaterThan(plain);
  });

  it('рівно на дальності зброї й рівно за свої AP — можна', () => {
    const s = scene();
    s.traps = [trap(at(2 + RIFLE.range, 2), true)];
    unit(s, 'p0').ap = RIFLE.modes.snap.apCost;
    shootTrap(s, 'p0', at(2 + RIFLE.range, 2), 'snap');
    expect(unit(s, 'p0').ap).toBe(0);
  });

  it('невидимого на пастці постріл не видає; «Плащ тіні» спадає, як від пострілу; міна під пасткою лишається', () => {
    const s = scene(1, { cloak: true, firingAccuracy: 9 });
    s.units.push(makeEnemy('shadow', 'g', 0, at(6, 2)));
    s.traps!.push({ kind: 'mole', pos: at(6, 2), side: 'player', by: 'p1' });
    for (let i = 0; i < 9 && s.traps!.length > 1; i++) {
      unit(s, 'p0').ap = 10;
      shootTrap(s, 'p0', at(6, 2), 'snap');
    }
    expect(s.traps?.map((t) => t.kind)).toEqual(['mole']);
    expect([unit(s, 'p0').revealed, unit(s, 'g').revealed]).toEqual([true, undefined]);
  });

  it('чужий вибух знімає без вибуху: помічену — з подією, непомічену — мовчки; інша пастка — теж', () => {
    const s = battle([op('p0', at(2, 2)), far], [trap(at(6, 2), true), trap(at(6, 4)), trap(at(7, 4))], field(), { grenade: true });
    throwGrenade(s, 'p0', at(6, 3));
    expect(s.traps).toEqual([trap(at(7, 4))]);
    expect([types(s), blasts(s).length]).toEqual([['grenade', 'trap_cleared'], 1]);
    expect(s.log.at(-1)).toEqual({ type: 'trap_cleared', pos: at(6, 2) });
    const chain = battle([op('p0', at(2, 2)), far], [trap(at(3, 2)), trap(at(4, 2), true), trap(at(3, 3))]);
    moveUnit(chain, 'p0', [at(3, 2)]);
    expect([types(chain), blasts(chain).length, chain.traps]).toEqual([['move', 'grenade', 'trap_cleared'], 1, undefined]);
  });
});

// --- Розкладка ---

function fought(stage: 'gate' | 'heart' | 'sortie' | 'finale', minute: number): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  if (stage !== 'gate') {
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
  }
  if (stage === 'sortie' || stage === 'finale') {
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
  }
  if (stage === 'finale') for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
  p.geo.minute = minute;
  return p;
}
const crew = (n: number): Unit[] => [...Array(n).keys()].map((i) => makeSoldier('s' + (i + 1), 'Боєць ' + i));
const incident = (type: IncidentType) => (k: number, n: number) => {
  const p = createParty(k);
  const list = [
    { id: 'incident' + k, type, region: REGION_IDS[k % REGION_IDS.length], pos: at(0, 0), spawnedAt: 0, expiresAt: 720 },
  ] as Parameters<typeof createIncidentMission>[1]['list'];
  return createIncidentMission(p.geo, { ...createIncidents(), list }, 'incident' + k, { squad: crew(n), threat: k % 60 }).state;
};
const region = (k: number) => REGION_IDS[k % REGION_IDS.length];
const geoAt = (k: number) => Object.assign(createParty(k).geo, { minute: 600 + k * 37 });
const ATTACKS: Record<string, (k: number, n: number) => GameState> = {
  'Якір Розриву': incident('якір'),
  'Гніздо Розриву': incident('гніздо'),
  Диверсія: incident('диверсія'),
  печать: (k, n) => createSealMission(geoAt(k), region(k), { squad: crew(n), threat: k % 60 }).state,
  вилазка: (k, n) => createSortieMission(fought('sortie', 9000 + k * 37), { squad: crew(n) }).state,
  'Серце Розриву': (k, n) => createHeartMission(fought('heart', 9000 + k * 37), { squad: crew(n) }).state,
  'Брама Розриву': (k, n) => createGateMission(fought('gate', 9000 + k * 37), { squad: crew(n) }).state,
  'джерело Голосу': (k, n) => createFinaleMission(fought('finale', 9000 + k * 37), { squad: crew(n) }).state,
  Обряд: (k, n) => createRiteMission(geoAt(k), region(k), { squad: crew(n) }).state,
  'Зірвати ритуал': (k, n) => createRitualMission(geoAt(k), region(k), 6, { squad: crew(n) }).state,
};

describe('розкладка для десяти видів наступу (EARS 15)', () => {
  it('решта місій пасток не має: оборона, супровід, порятунок, кур’єр, «Уламок», «Ретранслятор», «Заслін», зонди, штурми', () => {
    const none: IncidentType[] = INCIDENT_TYPES.filter((t) => !['якір', 'гніздо', 'диверсія'].includes(t));
    expect(none).toHaveLength(7); // п84.2 (ADR-0371): «Заслін»
    for (let k = 0; k < 6; k++) {
      for (const type of none) expect(incident(type)(k, 4).traps, type).toBeUndefined();
      const p = createParty(k);
      p.campaign.assaultPending = true;
      expect(createAssault(p, { squad: crew(4) }).state.traps).toBeUndefined();
      expect(createStormMission(geoAt(k), region(k), { squad: crew(4) }).state.traps).toBeUndefined();
      const geo = geoAt(k);
      const zone = { pos: at(3, 3), target: at(3, 3) };
      geo.probes.push({ id: 'u1', kind: 'збирач', ...zone, detected: true, status: 'приземлився', landedTicksLeft: 16 });
      expect(createMission(geo, 'u1', { squad: crew(4) }).state.traps).toBeUndefined();
    }
  });

  it.each(Object.keys(ATTACKS))('%s: три пастки в межах п. 30; мапа, склад і RNG — як були', (name) => {
    const spread = new Set<string>();
    for (let k = 0; k < 40; k++) {
      const n = 3 + (k % 3);
      const s = ATTACKS[name](k, n);
      const laid = s.traps; // п83.5: розклала сама місія, після складу, мапи й мети
      delete s.traps;
      const before = JSON.stringify([s.units, [...s.map.blocked], [...(s.map.low ?? [])], s.log, rngOf(s)]);
      layRiftTraps(s, 1000 + k);
      expect(JSON.stringify([s.units, [...s.map.blocked], [...(s.map.low ?? [])], s.log, rngOf(s)])).toBe(before);
      expect(s.traps).toHaveLength(RIFT_TRAPS);
      s.traps = laid;
      const cells = (s.traps ?? []).map((t) => t.pos);
      const why = name + ' ' + k + ' ' + JSON.stringify(cells);
      expect(s.traps, why).toEqual(cells.map((c) => trap(c)));
      expect(cells, why).toHaveLength(RIFT_TRAPS);
      const o = s.objective;
      const goals = o?.kind === 'sabotage' ? o.charges : [(s.enemyZone ?? [at(17, 2)])[0]];
      const squad = s.units.filter((u) => u.side === 'player');
      expect(squad).toHaveLength(n);
      cells.forEach((c, i) => {
        spread.add(c.x + ',' + c.y);
        expect(isImpassable(s.map, c), why).toBe(false);
        expect(c.x >= 0 && c.y >= 0 && c.x < s.map.width && c.y < s.map.height, why).toBe(true);
        expect(
          s.units.some((u) => u.pos.x === c.x && u.pos.y === c.y),
          why
        ).toBe(false);
        expect(
          [...SPAWN_CELLS, ...(s.evacZone ?? [])].some((z) => z.x === c.x && z.y === c.y),
          why
        ).toBe(false);
        expect(Math.min(...squad.map((u) => distance(u.pos, c))), why).toBeGreaterThanOrEqual(RIFT_TRAP_SQUAD_GAP);
        expect(Math.min(...[...goals, ...cells.slice(0, i)].map((p) => distance(p, c))), why).toBeGreaterThanOrEqual(RIFT_TRAP_GAP);
        expect(reachable(s.map, squad[0].pos, [c]), why).toBe(true);
      });
      expect(ATTACKS[name](k, n).traps, 'той самий сід — ті самі пастки').toEqual(laid);
    }
    expect(spread.size, 'різні сіди — різні клітинки').toBeGreaterThan(30);
    expect([RIFT_TRAPS, RIFT_TRAP_SQUAD_GAP, RIFT_TRAP_GAP]).toEqual([3, 5, 2]);
  });

  it('«Диверсія» й ритуал — по пастці на дорогу до кожної точки; наявних записів розкладка не стирає', () => {
    for (const name of ['Диверсія', 'Зірвати ритуал'])
      for (let k = 0; k < 10; k++) {
        const s = ATTACKS[name](k, 3);
        const mole: Trap = { kind: 'mole', pos: at(3, 3), side: 'player', by: 's1' };
        s.traps = [mole]; // без розкладених місією
        layRiftTraps(s, k);
        const o = s.objective;
        const goals = o?.kind === 'sabotage' ? o.charges : [];
        expect(goals).toHaveLength(3);
        expect(s.traps[0]).toBe(mole);
        s.traps.slice(1).forEach((t, i) => {
          const road = findPath({ ...s, traps: undefined }, s.units[0].pos, goals[i], 4000, new Set())!;
          expect(Math.min(...road.map((c) => distance(c, t.pos))), name + ' ' + k).toBeLessThanOrEqual(1);
        });
      }
  });

  it('клітинки — рівно смуга в одну клітинку між 30 % і 92 % дороги, без зони висадки й відступів', () => {
    const got = (width: number, goalX: number, evac: Vec2[]): string[] => {
      const seen = new Set<string>();
      for (let seed = 0; seed < 500; seed++) {
        const s = createGame({
          map: { ...field(), width, height: 5 }, // рядки 0 і 4 — поза смугою; менша мапа — швидший тест
          units: [op('p0', at(2, 2))],
          rng: mulberry32(1),
          enemyZone: [at(goalX, 2)],
          evacZone: evac,
        });
        layRiftTraps(s, seed);
        for (const t of s.traps ?? []) seen.add(t.pos.x + ',' + t.pos.y);
      }
      return [...seen].sort();
    };
    const lane = (from: number, to: number): string[] =>
      [1, 2, 3].flatMap((y) => Array.from({ length: to - from + 1 }, (_, i) => from + i + ',' + y));
    // дорога x = 3…62 (60 клітинок): частки 18…55 — x = 21…58, смуга — 20…59
    expect(got(70, 62, [at(30, 2), at(31, 3)])).toEqual(
      lane(20, 59)
        .filter((c) => c !== '30,2' && c !== '31,3')
        .sort()
    );
    // дорога x = 3…17: межі дають відступи — рівно 5 від загону й рівно 2 від мети
    expect(got(20, 17, [])).toEqual(lane(7, 15).sort());
    expect(got(20, 7, [])).toEqual([]); // місця немає — і поля `traps` немає
    const tight = createGame({ map: field(), units: [op('p0', at(2, 2))], rng: mulberry32(1), enemyZone: [at(7, 2)] });
    layRiftTraps(tight, 1);
    expect('traps' in tight).toBe(false);
  });

  it('без загону на полі — нічого', () => {
    const s = createGame({ map: field(), units: [foe('a0', at(17, 2))], rng: mulberry32(1) });
    layRiftTraps(s, 1);
    expect(s.traps).toBeUndefined();
  });
});
