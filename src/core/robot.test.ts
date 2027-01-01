// «Борсук» (ADR-0381 п. 14–31, 37; EARS 1, 2, 5–17, 24): місце на полі, дії, мети, вихід, підсумок бою, склад після нього.
// Виріб «Кузні» з увімкненим перемикачем — robot-forge.test.ts; випадкові бої з роботом — src/battle.property.test.ts.
import { describe, expect, it } from 'vitest';
import {
  EVAC_AP_COST,
  OVERWATCH_ACC_PENALTY,
  PLANT_AP_COST,
  RIFLE,
  RIFT_TRAP_ID,
  RIFT_TRAP_SIGHT,
  WEB_AP,
  calculateHitChance,
  castRoleWard,
  createGame,
  endTurn,
  evacuate,
  fieldAid,
  hasLineOfSight,
  hiddenFrom,
  isFighter,
  launchMole,
  launchSkylark,
  makeUnit,
  moveUnit,
  mulberry32,
  pickShard,
  plantBlock,
  plantCharge,
  preciseShot,
  resolveAttack,
  setOverwatch,
  shardBlock,
  sideSees,
  throwGrenade,
  unitAt,
  useDash,
  useJammer,
  useMedkit,
  useStim,
  type GameMap,
  type GameState,
  type RNG,
  type StatefulRng,
  type Unit,
  type Vec2,
} from './combat';
import { aiStep } from './ai';
import { completeGate, createAssault, createGateMission, createHeartMission, createLastStand, makeTurret } from './assault';
import { createFinaleMission, createSortieMission } from './beyond';
import { campaignTick } from './campaign';
import { makeEnemy } from './enemies';
import { createGeoGame, type GeoState } from './geo';
import { INCIDENT_TYPES, type IncidentType } from './incidents';
import {
  createIncidentMission,
  createMission,
  createRiteMission,
  createRitualMission,
  createSealMission,
  createStormMission,
  makeCivilian,
  makeSoldier,
  missionOutcome,
  type Mission,
  type MissionOutcome,
  type RobotMissionOptions,
} from './mission';
import { objectiveOf } from './objective';
import { REGION_IDS } from './regions';
import { ROBOT_IN_PLAY, landRobot, makeRobot, robotFate, settleRobot, takeRobot } from './robot';
import { RuleError } from './rules';
import { createParty, type Party } from './save';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { enterSiege } from './siege';
import { applyMissionResult, createRoster } from './squad';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import { createWorkshop } from './workshop';

const at = (x: number, y: number): Vec2 => ({ x, y });
const field = (blocked: string[] = [], extra: Partial<GameMap> = {}): GameMap => ({
  width: 30,
  height: 30,
  blocked: new Set(blocked),
  ...extra,
});
const op = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, hp: 20, maxHp: 20, ...init });
const foe = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, hp: 20, maxHp: 20, ...init });
const battle = (units: Unit[], opts: Partial<Parameters<typeof createGame>[0]> = {}): GameState =>
  createGame({ map: field(), units, rng: mulberry32(7), startingSide: 'player', ...opts });
const robotOf = (s: GameState): Unit => s.units.find((u) => u.robot)!;
const rngOf = (s: GameState): number => (s.rng as StatefulRng).state;
// увесь стан бою рядком — і множини клітинок мапи
const plain = (s: GameState): string => JSON.stringify(s, (_, v: unknown) => (v instanceof Set ? [...v] : v));
const kill = (us: Unit[]): void => us.forEach((u) => Object.assign(u, { alive: false, hp: 0 }));
const code = (act: () => unknown): string => {
  try {
    act();
  } catch (e) {
    return e instanceof RuleError ? e.code : 'не відмова: ' + String(e);
  }
  return 'прийнято';
};
const NAMES = ['Іван', 'Олена', 'Тарас', 'Ліна', 'Марко'];
const crew = (n: number): Unit[] => NAMES.slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));

function probeGeo(seed: number): GeoState {
  const g = createGeoGame({ seed, spawnChance: 0 });
  const here = { pos: { ...g.base }, target: { ...g.base } };
  g.probes.push({ id: 'u1', kind: 'збирач', ...here, detected: true, status: 'приземлився', landedTicksLeft: 16 });
  return g;
}
const probe = (seed: number, opts: RobotMissionOptions): Mission => createMission(probeGeo(seed), 'u1', opts);
function incident(type: IncidentType, seed: number, opts: RobotMissionOptions): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const list = [{ id: 'i' + seed, type, region: 'west' as const, pos: at(0, 0), spawnedAt: 0, expiresAt: 720 }];
  return createIncidentMission(geo, { list, nextId: seed + 1, day: 1 }, 'i' + seed, { threat: 60, ...opts });
}
const MAKE: [string, (seed: number, opts: RobotMissionOptions) => Mission][] = [
  ['зонд', probe],
  ...INCIDENT_TYPES.map((t): [string, (seed: number, opts: RobotMissionOptions) => Mission] => [t, (seed, o) => incident(t, seed, o)]),
];

// Незалежний від ядра пошук клітинки старту: відстані від першого бійця хвилями; серед рівних — у порядку обходу
function nearest(s: GameState, from: Vec2): Vec2 | undefined {
  const seen = new Set([from.x + ',' + from.y]);
  for (let queue = [from]; queue.length > 0;) {
    const c = queue.shift()!;
    const trap = (s.traps ?? []).some((t) => t.pos.x === c.x && t.pos.y === c.y);
    if (!trap && !s.units.some((u) => u.alive && !u.robot && u.pos.x === c.x && u.pos.y === c.y)) return c;
    for (const n of [at(c.x + 1, c.y), at(c.x - 1, c.y), at(c.x, c.y + 1), at(c.x, c.y - 1)]) {
      const k = n.x + ',' + n.y;
      const wall = s.map.blocked.has(k) || s.map.low?.has(k) === true;
      if (n.x < 0 || n.y < 0 || n.x >= s.map.width || n.y >= s.map.height || wall || seen.has(k)) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return undefined;
}

describe('старт: місія зонда й усі інциденти (EARS 1, 6, 7, 8)', () => {
  it('робот — останній юніт на найближчій вільній клітинці; решта бою, пастки й випадок — ті самі, що без нього', () => {
    for (const [name, make] of MAKE)
      for (const [seed, n] of [
        [1, 5], // тут робот, поставлений до «Пасток Розриву», зсунув би їх
        [3, 3],
        [4, 4],
        [5, 5],
      ]) {
        const bare = make(seed, { squad: crew(n) });
        expect(plain(make(seed, { squad: crew(n), robot: false }).state), name).toBe(plain(bare.state));
        const { state, briefing } = make(seed, { squad: crew(n), robot: true });
        const robot = state.units.at(-1)!;
        expect(robot, name).toEqual(makeRobot(nearest(state, state.units.find(isFighter)!.pos)!));
        expect(briefing).toEqual(bare.briefing);
        expect(rngOf(state)).toBe(rngOf(bare.state));
        expect(plain({ ...state, units: state.units.slice(0, -1) })).toBe(plain(bare.state));
      }
  });

  it('12 HP, 10 AP, «Гарт», точність 0,6 — турель поста I на колесах', () => {
    const u = makeRobot(at(3, 4));
    expect(u).toMatchObject({ name: 'Борсук', side: 'player', hp: 12, maxHp: 12, ap: 10, maxAp: 10, firingAccuracy: 0.6, weapon: RIFLE });
    expect(u).toMatchObject({ turret: true, robot: true, pos: at(3, 4) });
    expect(isFighter(u)).toBe(false);
  });

  it('пошук — крізь клітинки юнітів, порядок +x, −x, +y, −y; повз пастки; стіни спиняють', () => {
    const stand = (units: Unit[], blocked: string[] = [], traps: Vec2[] = []): Vec2 => {
      const s = battle(units, { map: field(blocked) });
      if (traps.length > 0) s.traps = traps.map((pos) => ({ kind: 'rift', pos, side: 'alien', by: RIFT_TRAP_ID }));
      landRobot(s);
      return robotOf(s).pos;
    };
    const p0 = op('p0', at(5, 5));
    expect(stand([p0])).toEqual(at(6, 5));
    expect(stand([p0], ['6,5'])).toEqual(at(4, 5));
    expect(stand([p0], ['6,5', '4,5'])).toEqual(at(5, 6));
    expect(stand([p0], ['6,5', '4,5', '5,6'])).toEqual(at(5, 4));
    expect(stand([p0], [], [at(6, 5)])).toEqual(at(4, 5));
    // коридор: за двома бійцями — перша вільна
    expect(stand([p0, op('p1', at(6, 5)), op('p2', at(7, 5))], ['4,5', '5,4', '5,6', '6,4', '6,6', '7,4', '7,6'])).toEqual(at(8, 5));
    // відлік — від першого бійця, не від машини чи цивільного
    expect(stand([makeTurret(0, at(20, 20)), Object.assign(makeCivilian(0), { pos: at(10, 10) }), p0])).toEqual(at(6, 5));
    expect(() => stand([p0], ['6,5', '4,5', '5,6', '5,4'])).toThrow('Немає клітинки для робота');
  });

  it('бої кампанії й на базі робота не беруть, хоч би прапорець їм і передали', () => {
    const opts: RobotMissionOptions & { squad: Unit[] } = { squad: crew(4), robot: true };
    const gate = (): Party => {
      const p = createParty(42);
      p.research.completed.push('gate-key');
      p.geo.minute = 600;
      p.campaign.threat = 30;
      return p;
    };
    const heart = (): Party => {
      const p = gate();
      completeGate(p, 'перемога');
      enterSecondGoal(p);
      for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
      campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
      p.geo.minute = 6000;
      return p;
    };
    const beyond = (sorties: number): Party => {
      const p = heart();
      completeHeart(p, 'перемога');
      enterThirdGoal(p);
      for (let i = 0; i < sorties; i++) completeSortie(p, 'перемога', 3);
      p.geo.minute += 300;
      return p;
    };
    const siege = beyond(SORTIES);
    completeFinale(siege, 'перемога', 5);
    enterSiege(siege);
    siege.campaign.siege!.finaleReadyAt = siege.geo.minute;
    const assault = createParty(7);
    assault.campaign.assaultPending = true;
    const g = probeGeo(9);
    const battles: Mission[] = [
      createSealMission(g, 'east', opts),
      createRiteMission(g, 'east', opts),
      createStormMission(g, 'south', opts),
      createRitualMission(g, 'west', 6, opts),
      createAssault(assault, opts),
      createGateMission(gate(), opts),
      createHeartMission(heart(), opts),
      createSortieMission(beyond(1), opts),
      createFinaleMission(beyond(SORTIES), opts),
      createLastStand(siege, opts),
    ];
    for (const m of battles) expect(m.state.units.some((u) => u.robot)).toBe(false);
  });
});

describe('дії робота (EARS 8, 11, 24)', () => {
  const scene = (units: Unit[] = [], opts: Partial<Parameters<typeof createGame>[0]> = {}): GameState =>
    battle([op('p0', at(2, 2)), makeRobot(at(5, 5)), ...units], opts);

  it('їздить за вартістю клітинок бійця; турель поста — нерухома, як і була', () => {
    const s = scene([makeTurret(0, at(9, 9))]);
    moveUnit(s, 'robot', [at(6, 5), at(7, 5)]);
    expect(robotOf(s)).toMatchObject({ pos: at(7, 5), ap: 8 });
    expect(code(() => moveUnit(s, 't1', [at(9, 10)]))).toBe('move.turret');
  });

  it('стріляє й стереже, як турель: пільга доктрини «Дозор» на нього не діє', () => {
    const aim =
      (roll: number): RNG =>
      () =>
        roll;
    const s = scene([foe('a0', at(9, 5))]);
    s.rng = aim(0);
    resolveAttack(s, 'robot', 'a0', 'snap');
    expect(s.log.at(-1)).toMatchObject({ type: 'shot', shooterId: 'robot', hit: true });
    expect(robotOf(s).ap).toBe(10 - RIFLE.modes.snap.apCost);
    // між шансом зі штрафом 0,7 і шансом без штрафу: машина хибить, боєць із пільгою — влучає
    const chance = calculateHitChance(makeRobot(at(0, 0)), 'snap');
    const between = (chance * OVERWATCH_ACC_PENALTY + chance) / 2;
    const watch = (u: Unit): boolean => {
      const g = battle([u, foe('a0', at(9, 5))], { doctrine: { overwatch: 1 }, rng: aim(between) });
      setOverwatch(g, u.id);
      endTurn(g);
      moveUnit(g, 'a0', [at(9, 6)]);
      const shot = g.log.find((e) => e.type === 'shot');
      return shot?.type === 'shot' && shot.hit;
    };
    expect(watch(makeRobot(at(5, 5)))).toBe(false);
    expect(watch(op('p1', at(5, 5), { firingAccuracy: 0.6, weapon: RIFLE }))).toBe(true);
  });

  it('витратників, апаратів і дій ролей у нього немає: відмова, стан той самий', () => {
    const s = scene([foe('a0', at(9, 5))], { items: {}, roles: {} });
    const before = JSON.stringify([s.units, s.log]);
    const acts: (() => unknown)[] = [
      () => useMedkit(s, 'robot', 'p0'),
      () => throwGrenade(s, 'robot', at(8, 5)),
      () => useStim(s, 'robot'),
      () => useJammer(s, 'robot'),
      () => launchSkylark(s, 'robot', at(7, 5)),
      () => launchMole(s, 'robot', at(7, 5)),
      () => useDash(s, 'robot'),
      () => preciseShot(s, 'robot', 'a0'),
      () => fieldAid(s, 'robot', 'p0'),
      () => castRoleWard(s, 'robot', 'p0'),
    ];
    for (const act of acts) expect(act).toThrow();
    expect(JSON.stringify([s.units, s.log])).toBe(before);
  });

  it('вихід — із клітинки зони за 2 AP; серед евакуйованих бійців його немає', () => {
    const s = scene([], { evacZone: [at(5, 5)] });
    const robot = robotOf(s);
    evacuate(s, 'robot');
    expect(s.robotOut).toBe(robot);
    expect(robot.ap).toBe(10 - EVAC_AP_COST);
    expect(s.units).not.toContain(robot);
    expect(s.evacuated).toEqual([]);
    expect(s.log.at(-1)).toEqual({ type: 'evac_unit', unitId: 'robot' });
    const away = scene([], { evacZone: [at(1, 1)] });
    expect(() => evacuate(away, 'robot')).toThrow();
  });

  it('займає клітинку, закриває собою огляд і вогонь; знищений — ні', () => {
    const s = battle([op('p0', at(2, 5)), makeRobot(at(5, 5)), foe('a0', at(9, 5))]);
    expect([hasLineOfSight(s, at(2, 5), at(9, 5), 'player'), hasLineOfSight(s, at(9, 5), at(2, 5), 'alien')]).toEqual([false, false]);
    expect(() => resolveAttack(s, 'p0', 'a0', 'snap')).toThrow();
    kill([robotOf(s)]);
    expect(hasLineOfSight(s, at(2, 5), at(9, 5), 'player')).toBe(true);
    expect(() => resolveAttack(s, 'p0', 'a0', 'snap')).not.toThrow();
    const near = battle([op('p0', at(4, 5)), makeRobot(at(5, 5))]);
    expect(() => moveUnit(near, 'p0', [at(5, 5)])).toThrow();
    kill([robotOf(near)]);
    moveUnit(near, 'p0', [at(5, 5)]);
    expect(near.units[0].pos).toEqual(at(5, 5));
  });
});

describe('лікування й «Оберіг» роботові відмовлені (EARS 15)', () => {
  it('гель, «Польова допомога», «Оберіг»: відмова з кодом, предмет, дія ролі й AP лишаються', () => {
    const s = battle([op('p0', at(4, 5)), op('p1', at(5, 4)), op('p2', at(5, 6)), makeRobot(at(5, 5))], {
      items: { p0: { medkit: true, grenade: false } },
      roles: { p1: { role: 'medic', used: false }, p2: { role: 'runesmith', used: false } },
    });
    robotOf(s).hp = 3;
    const before = JSON.stringify([s.units, s.items, s.roles, s.log]);
    expect(code(() => useMedkit(s, 'p0', 'robot'))).toBe('heal.robot');
    expect(code(() => fieldAid(s, 'p1', 'robot'))).toBe('robot.noEffect');
    expect(code(() => castRoleWard(s, 'p2', 'robot'))).toBe('robot.noEffect');
    expect(JSON.stringify([s.units, s.items, s.roles, s.log])).toBe(before);
  });
});

describe('огляд, привид і пастки (EARS 14)', () => {
  it('дає загонові огляд і викриває привида впритул', () => {
    const shade = makeEnemy('shadow', 'a0', 0, at(21, 20));
    const s = battle([op('p0', at(1, 1)), makeRobot(at(20, 20)), shade]);
    expect(sideSees(s, 'player', at(20, 25))).toBe(true);
    expect(hiddenFrom(s, shade, 'player')).toBe(false);
    kill([robotOf(s)]);
    expect(sideSees(s, 'player', at(20, 25))).toBe(false);
    expect(hiddenFrom(s, shade, 'player')).toBe(true);
  });

  it('«Пастку Розриву» помічає за 2 клітинки й зводить, ставши на неї', () => {
    const trap = (pos: Vec2): GameState => {
      const s = battle([op('p0', at(1, 1)), makeRobot(at(10, 10))]);
      s.traps = [{ kind: 'rift', pos, side: 'alien', by: RIFT_TRAP_ID }];
      return s;
    };
    const far = trap(at(11 + RIFT_TRAP_SIGHT, 10));
    expect(far.traps![0].seen).toBeUndefined();
    moveUnit(far, 'robot', [at(11, 10)]);
    expect(far.log.at(-1)).toEqual({ type: 'trap_seen', pos: at(13, 10), unitId: 'robot' });
    const near = trap(at(11, 10));
    moveUnit(near, 'robot', [at(11, 10), at(12, 10)]);
    expect('traps' in near).toBe(false);
    expect(near.log.some((e) => e.type === 'grenade' && e.trap === true)).toBe(true);
    expect(robotOf(near)).toMatchObject({ pos: at(11, 10) }); // пастка спиняє, як бійця
    expect(robotOf(near).hp).toBeLessThan(12);
  });

  it('«Крота» загону не зводить', () => {
    const s = battle([op('p0', at(8, 10)), makeRobot(at(10, 10))], { items: { p0: { medkit: false, grenade: false, mole: true } } });
    launchMole(s, 'p0', at(11, 10));
    moveUnit(s, 'robot', [at(11, 10), at(12, 10)]);
    expect(s.traps).toHaveLength(1);
    expect(robotOf(s)).toMatchObject({ pos: at(12, 10), hp: 12 });
  });
});

describe('демони — як із бійцем (EARS 16)', () => {
  it('стріляють по роботові так само, як по бійцеві на його місці', () => {
    const run = (target: Unit): unknown[] => {
      const s = battle([target, op('p9', at(1, 28)), foe('a0', at(12, 5), { weapon: RIFLE, firingAccuracy: 0.6 })], {
        startingSide: 'alien',
      });
      for (let i = 0; i < 20 && s.activeSide === 'alien' && aiStep(s); i++);
      return s.log.map((e) => JSON.stringify(e).replaceAll(target.id + '"', 'ціль"'));
    };
    const shots = run(makeRobot(at(5, 5)));
    expect(shots.some((e) => String(e).includes('"shot"'))).toBe(true);
    expect(shots).toEqual(run(op('p0', at(5, 5), { hp: 12, maxHp: 12, ap: 10, maxAp: 10, firingAccuracy: 0.6, weapon: RIFLE })));
  });

  it('поки демони бачать робота, Око не стріляє по «Жайвору», а заклинач не відкриває Погляд Розриву', () => {
    const answers = (kind: 'eye' | 'caster', robot: Vec2): string[] => {
      const s = battle([op('p0', at(1, 1)), makeRobot(robot), makeEnemy(kind, 'a0', 0, at(25, 25))], {
        answers: true,
        items: { p0: { medkit: false, grenade: false, skylark: true } },
      });
      if (kind === 'eye') s.skylarks = [{ pos: at(25, 14), side: 'player', by: 'p0', left: 3 }];
      endTurn(s);
      for (let i = 0; i < 20 && aiStep(s, [at(2, 2)]); i++);
      return s.log.flatMap((e) => (e.type === 'rift_sight' || (e.type === 'barrel_shot' && e.lark) ? [e.type] : []));
    };
    expect(answers('eye', at(1, 5))).toContain('barrel_shot');
    expect(answers('eye', at(20, 25))).toEqual([]);
    expect(answers('caster', at(1, 5))).toEqual(['rift_sight']);
    expect(answers('caster', at(20, 25))).toEqual([]);
  });
});

describe('мети бою робот не виконує (EARS 10, 13)', () => {
  const REFUSAL = 'robot.goal';
  // живих ворогів прибрано: правила мет, а не бій
  const quiet = (type: IncidentType): GameState => {
    const s = incident(type, 5, { squad: crew(4), robot: true }).state;
    s.units = s.units.filter((u) => u.side === 'player');
    return s;
  };

  it('заряд «Диверсії» й уламок — відмова; бійцеві на тій самій клітинці можна', () => {
    const s = quiet('диверсія');
    const c = objectiveOf(s, 'sabotage')!.charges[0];
    robotOf(s).pos = { ...c };
    expect([plantBlock(s, robotOf(s)), code(() => plantCharge(s, 'robot'))]).toEqual(['none', REFUSAL]);
    robotOf(s).pos = at(0, 0);
    Object.assign(s.units[0], { pos: { ...c }, ap: PLANT_AP_COST });
    expect(plantBlock(s, s.units[0])).toBeNull();

    const t = quiet('уламок');
    const shard = objectiveOf(t, 'shard')!;
    robotOf(t).pos = { ...shard.pos };
    expect([shardBlock(t, robotOf(t)), code(() => pickShard(t, 'robot'))]).toEqual(['none', REFUSAL]);
    robotOf(t).pos = at(0, 0);
    t.units[0].pos = { ...shard.pos };
    expect(shardBlock(t, t.units[0])).toBeNull();
    // у бою без такої мети відмова — та сама, що бійцеві
    const other = quiet('якір');
    expect([code(() => plantCharge(other, 'robot')), code(() => pickShard(other, 'robot'))]).toEqual(['plant.none', 'shard.none']);
  });

  it('зону «Ретранслятора» тримає лише боєць', () => {
    const held = (robot: boolean): number => {
      const s = quiet('ретранслятор');
      const relay = objectiveOf(s, 'relay')!;
      s.units.forEach((u, i) => (u.pos = at(i, 0)));
      (robot ? robotOf(s) : s.units[0]).pos = { ...relay.zone[0] };
      endTurn(s);
      endTurn(s);
      return relay.held;
    };
    expect([held(true), held(false)]).toEqual([0, 1]);
  });

  it('вибух «Диверсії» нищить робота поза зоною висадки, у зоні — ні', () => {
    for (const inside of [false, true]) {
      const s = quiet('диверсія');
      const zone = s.evacZone!;
      s.units.forEach((u) => (u.pos = { ...zone[0] }));
      if (!inside) robotOf(s).pos = at(10, 10);
      objectiveOf(s, 'sabotage')!.blastTurn = s.turn + 1;
      endTurn(s);
      endTurn(s);
      expect(s.log.find((e) => e.type === 'blast')).toEqual({ type: 'blast', killed: inside ? [] : ['robot'] });
      expect(robotOf(s).alive).toBe(inside);
    }
  });

  it('у тенетах Ткача на початку ходу загону втрачає AP, як боєць', () => {
    const s = battle([op('p0', at(2, 2)), makeRobot(at(5, 5)), foe('a0', at(25, 25))]);
    s.webs = [{ cells: [at(5, 5), at(2, 2)], left: 2, by: 'a0' }];
    endTurn(s);
    endTurn(s);
    expect(robotOf(s).ap).toBe(10 - WEB_AP);
    expect(s.log.flatMap((e) => (e.type === 'web_caught' ? [e.unitId] : []))).toEqual(['p0', 'robot']);
  });
});

describe('бій без бійців — як без робота (EARS 9)', () => {
  // бійці: загинули всі чи перший вийшов, решта загинула; робот: стоїть, знищений, вийшов
  const ending = (
    make: (typeof MAKE)[number][1],
    robot: 'немає' | 'стоїть' | 'знищено' | 'вийшов',
    out: boolean,
    late: boolean
  ): MissionOutcome => {
    const s = make(5, { squad: crew(3), robot: robot !== 'немає' }).state;
    const fighters = s.units.filter(isFighter);
    if (out) {
      fighters[0].pos = { ...s.evacZone![0] };
      const sabotage = objectiveOf(s, 'sabotage');
      if (late && sabotage) sabotage.armedAt = 0; // заряди закладено до виходу
      evacuate(s, fighters[0].id);
    }
    if (robot === 'вийшов') {
      robotOf(s).pos = { ...s.evacZone![1] };
      kill(s.units.filter((u) => u !== robotOf(s) && unitAt(s, s.evacZone![1]) === u));
      evacuate(s, 'robot');
      const sabotage = objectiveOf(s, 'sabotage');
      if (late && !out && sabotage) sabotage.armedAt = 0;
    }
    if (robot === 'знищено') kill([robotOf(s)]);
    kill(s.units.filter(isFighter));
    return missionOutcome(s);
  };

  it('місія зонда й усі інциденти: підсумок той самий, чи робот стоїть, знищений, чи вийшов', () => {
    const seen = new Set<MissionOutcome>();
    for (const [name, make] of MAKE)
      for (const out of [false, true])
        for (const late of name === 'диверсія' ? [false, true] : [false]) {
          const bare = ending(make, 'немає', out, late);
          seen.add(bare);
          expect(bare, name).not.toBe('триває');
          for (const robot of ['стоїть', 'знищено', 'вийшов'] as const)
            expect(ending(make, robot, out, late), [name, robot, out, late].join()).toBe(bare);
          if (!out) expect(bare, name).toBe('поразка');
        }
    expect([...seen].sort()).toEqual(['евакуйовано', 'перемога', 'поразка']);
  });

  it('поки є боєць, бій триває; турель бази, як і досі, бій тримає сама', () => {
    const last = battle([op('p0', at(2, 2)), makeRobot(at(5, 5)), foe('a0', at(25, 25))]);
    expect(missionOutcome(last)).toBe('триває');
    expect(missionOutcome(battle([makeTurret(0, at(5, 5)), foe('a0', at(25, 25))]))).toBe('триває');
    kill([last.units[0]]);
    expect(missionOutcome(last)).toBe('поразка');
  });
});

describe('склад і ростер після бою (EARS 5, 12, 15, 17)', () => {
  const ENDS = ['перемога', 'поразка', 'евакуйовано'] as const;

  it('робота беруть зі складу по одному; порожній склад — помилка без зміни', () => {
    const w = createWorkshop();
    expect(() => takeRobot(w)).toThrow('Робота немає на складі');
    expect(w.store.robot).toBe(0);
    w.store.robot = 2;
    takeRobot(w);
    expect(w.store.robot).toBe(1);
  });

  it('перемога вертає живого з поля; відступ і поразка — лише того, що вийшов; знищений утрачений', () => {
    const fate = (how: 'стоїть' | 'знищено' | 'вийшов' | 'немає'): (string | undefined)[] => {
      const s = battle([op('p0', at(2, 2)), ...(how === 'немає' ? [] : [makeRobot(at(5, 5))])], { evacZone: [at(5, 5)] });
      if (how === 'знищено') kill([robotOf(s)]);
      if (how === 'вийшов') evacuate(s, 'robot');
      return ENDS.map((end) => {
        const w = createWorkshop();
        const got = settleRobot(w, s, end);
        expect(got).toBe(robotFate(s, end));
        expect(w.store.robot).toBe(got === 'stock' ? 1 : 0);
        expect(w.log).toEqual(got === 'lost' ? [{ type: 'robot_lost' }] : []);
        return got;
      });
    };
    expect(fate('стоїть')).toEqual(['stock', 'lost', 'lost']);
    expect(fate('знищено')).toEqual(['lost', 'lost', 'lost']);
    expect(fate('вийшов')).toEqual(['stock', 'stock', 'stock']);
    expect(fate('немає')).toEqual([undefined, undefined, undefined]);
  });

  it('розрахунок ростеру робота не бачить: ні втрат, ні досвіду за його вбивства, ні лікарні', () => {
    for (const how of ['стоїть', 'знищено', 'вийшов'] as const) {
      const result = (withRobot: boolean): unknown => {
        const roster = createRoster();
        const squad = roster.soldiers.slice(0, 3);
        const s = probe(5, { squad, robot: withRobot }).state;
        kill([s.units[1]]);
        if (withRobot) {
          Object.assign(robotOf(s), { kills: 4, hp: 2 });
          if (how === 'знищено') kill([robotOf(s)]);
          if (how === 'вийшов') {
            robotOf(s).pos = { ...s.evacZone!.find((c) => !unitAt(s, c))! };
            evacuate(s, 'robot');
          }
        }
        return [applyMissionResult(roster, s), roster];
      };
      expect(result(true), how).toEqual(result(false));
    }
  });
});

it('п. 37: перемикач вимкнено — до кроку бота й балансу робот у гру не входить', () => {
  expect(ROBOT_IN_PLAY).toBe(false);
});
