// Відповіді демонів на апарати загону (ADR-0379 п. 11–14; EARS 1–10, 16): «Око збиває» «Жайвора», «Літуни не зводять»
// «Крота» в бою, Погляд Розриву заклинача і його зняття пострілом. Місця, де «Крота» зводять, — ще й mole.test.ts.
import { describe, expect, it } from 'vitest';
import {
  DEMON_ANSWERS_IN_PLAY,
  RIFLE,
  RIFT_TRAP_ID,
  SKYLARK_AP,
  SKYLARK_RANGE,
  SKYLARK_VISION,
  calculateHitChance,
  createGame,
  endTurn,
  launchSkylark,
  makeUnit,
  mulberry32,
  noteRifts,
  openRiftSight,
  riftSightAt,
  seenEnemies,
  shootBarrel,
  shootRiftSight,
  shootSkylark,
  shotBonus,
  sideSees,
  type GameEvent,
  type GameMap,
  type GameState,
  type RNG,
  type ShotMode,
  type StatefulRng,
  type Unit,
  type Vec2,
} from './combat';
import { aiStep } from './ai';
import { DemoSteps, autoBattle, botTurn } from './ai-bot';
import { EYE_BEAM, makeEnemy } from './enemies';
import { createGeoGame } from './geo';
import type { IncidentType } from './incidents';
import { createIncidentMission, makeGenerator, makeSoldier } from './mission';
import { RuleError } from './rules';

const at = (x: number, y: number): Vec2 => ({ x, y });
const field = (extra: Partial<GameMap> = {}, blocked: string[] = []): GameMap => ({
  width: 40,
  height: 40,
  blocked: new Set(blocked),
  ...extra,
});
const op = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, hp: 20, maxHp: 20, ...init });
const foe = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, hp: 20, maxHp: 20, ...init });
const battle = (units: Unit[], map = field(), rng: RNG = mulberry32(7), answers = true): GameState =>
  createGame({ map, units, rng, startingSide: 'player', items: { p0: { medkit: false, grenade: false, skylark: true } }, answers });
const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
const rngOf = (s: GameState): number => (s.rng as StatefulRng).state;
const snap = (s: GameState): string => JSON.stringify([s.units, s.items, s.skylarks, s.traps, s.log, s.turn, rngOf(s)]);
const types = (s: GameState): string[] => s.log.map((e) => e.type);
type Shot = Extract<GameEvent, { type: 'barrel_shot' }>;
const shots = (s: GameState): Shot[] => s.log.filter((e): e is Shot => e.type === 'barrel_shot');
const signs = (s: GameState): Vec2[] => s.log.flatMap((e) => (e.type === 'rift_sight' ? [e.pos] : []));
const hits: RNG = () => 0;
const misses: RNG = () => 0.99;
const AIM = EYE_BEAM.modes.aimed.apCost;

it('ADR-0379 п. 14 (в): з п90.4 відповіді ввімкнено в кожному бою; без них — лише з опцією', () => {
  expect(DEMON_ANSWERS_IN_PLAY).toBe(true);
  expect(createGame({ map: field(), units: [op('p0', at(1, 1))] }).answers).toBe(true);
  expect('answers' in createGame({ map: field(), units: [op('p0', at(1, 1))], answers: false })).toBe(false);
});

describe('«Око збиває» (EARS 3, 4)', () => {
  // p0 далеко в кутку; «Жайвір» — за 9 клітинок від нього, Око — за 10 від апарата
  const scene = (eye = at(20, 10), more: Unit[] = [], rng: RNG = hits, map = field(), answers = true): GameState => {
    const s = battle([op('p0', at(1, 1)), makeEnemy('eye', 'a0', 0, eye), ...more], map, rng, answers);
    launchSkylark(s, 'p0', at(10, 10));
    endTurn(s);
    return s;
  };

  it('демони загону не бачать — прицільний по апарату: AP, шанс і кидки — як по бочці; влучання прибирає його з оглядом', () => {
    const got = { hit: 0, miss: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const s = scene(at(20, 10), [], mulberry32(seed));
      expect(sideSees(s, 'player', at(14, 14))).toBe(true);
      const n = s.log.length;
      const dice = mulberry32(seed);
      const hit = dice() < calculateHitChance(unit(s, 'a0'), 'aimed', undefined, undefined, shotBonus(s, unit(s, 'a0')));
      expect(aiStep(s, [at(2, 2)])).toBe(true);
      const shot = { type: 'barrel_shot', shooterId: 'a0', pos: at(10, 10), mode: 'aimed', hit, lark: true };
      expect(s.log.slice(n)).toEqual([shot, ...(hit ? [{ type: 'skylark_end', pos: at(10, 10), shot: true }] : [])]);
      expect([unit(s, 'a0').ap, rngOf(s)]).toEqual([unit(s, 'a0').maxAp - AIM, dice.state]);
      expect('skylarks' in s).toBe(!hit);
      expect(sideSees(s, 'player', at(14, 14))).toBe(!hit);
      expect(s.items!.p0.skylark).toBe(false); // предмет не повертається
      got[hit ? 'hit' : 'miss']++;
    }
    expect([got.hit > 0, got.miss > 0]).toEqual([true, true]);
  });

  it('промах — стріляє ще, доки є AP на режим; далі — чинні рішення', () => {
    const s = scene(at(20, 10), [], misses);
    while (aiStep(s, [at(2, 2)]));
    const eye = unit(s, 'a0');
    expect(shots(s)).toHaveLength(Math.floor(eye.maxAp / AIM));
    expect(s.skylarks).toHaveLength(1);
    expect(types(s)).not.toContain('skylark_end');
    // рівно AP на режим — стріляє, на одне менше — ні
    for (const [ap, n] of [
      [AIM, 1],
      [AIM - 1, 0],
    ]) {
      const t = scene();
      unit(t, 'a0').ap = ap;
      aiStep(t);
      expect(shots(t)).toHaveLength(n);
    }
  });

  it('хтось із демонів бачить бійця — Око по апарату не стріляє, бій іде, як без відповідей', () => {
    const run = (answers: boolean): string => {
      const s = scene(at(20, 10), [foe('a1', at(2, 12), { ap: 0, maxAp: 0 })], mulberry32(3), field(), answers);
      while (aiStep(s, [at(2, 2)]));
      expect(shots(s)).toEqual([]);
      return snap(s);
    };
    expect(run(true)).toBe(run(false));
  });

  it('бачать лише генератор — теж «бачать загін»: по апарату не стріляє', () => {
    const s = battle([op('p0', at(2, 2)), makeEnemy('eye', 'a0', 0, at(20, 10)), makeGenerator(at(20, 18))], field(), hits);
    launchSkylark(s, 'p0', at(10, 10));
    endTurn(s);
    while (aiStep(s, [at(2, 2)]));
    expect(shots(s)).toEqual([]);
  });

  it('дальність променя — 16 і лише коли клітинку апарата бачить сторона демонів; стіна й дим закривають', () => {
    const fires = (s: GameState): boolean => {
      aiStep(s);
      return shots(s).length > 0;
    };
    const spotter = foe('a1', at(12, 20), { ap: 0, maxAp: 0 }); // бачить (10, 10), але не p0
    expect(EYE_BEAM.range).toBe(16);
    expect(fires(scene(at(26, 10), [{ ...spotter }]))).toBe(true);
    expect(fires(scene(at(27, 10), [{ ...spotter }]))).toBe(false);
    expect(fires(scene(at(26, 10)))).toBe(false); // далі за огляд, а інших глядачів немає
    expect(fires(scene(at(22, 10)))).toBe(true); // рівно огляд
    const wall = field({}, ['15,9', '15,10', '15,11']);
    expect(fires(scene(at(20, 10), [], hits, wall))).toBe(false);
    expect(fires(scene(at(20, 10), [{ ...spotter }], hits, wall))).toBe(false); // бачить інший, а в Ока лінії немає
    const smoked = scene();
    smoked.smoke = [{ cells: [at(10, 10)], left: 2, side: 'player' }];
    expect(fires(smoked)).toBe(false);
  });

  it('апаратів кілька — перший у полі стану, до якого є постріл; сусідній висить далі', () => {
    const s = scene();
    s.skylarks = [at(39, 39), at(12, 12), at(10, 10)].map((pos, i) => ({ pos, side: 'player', by: 'p' + i, left: 2 }));
    aiStep(s);
    expect(shots(s).map((e) => e.pos)).toEqual([at(12, 12)]);
    expect(s.skylarks?.map((l) => l.pos)).toEqual([at(39, 39), at(10, 10)]);
  });

  it('засідник до контакту чекає; інші вороги по апарату не стріляють; знак своєї сторони — не ціль', () => {
    const ambush = scene();
    unit(ambush, 'a0').ambush = true;
    while (aiStep(ambush));
    expect(shots(ambush)).toEqual([]);
    for (const kind of ['demon', 'golem', 'swarm', 'shadow', 'weaver', 'blinker', 'cultist'] as const) {
      const s = battle([op('p0', at(2, 2)), makeEnemy(kind, 'a0', 0, at(13, 10))], field({ vision: 5 }), hits);
      launchSkylark(s, 'p0', at(10, 10));
      endTurn(s);
      while (aiStep(s));
      expect([kind, shots(s).length, s.skylarks?.length]).toEqual([kind, 0, 1]);
    }
    const own = scene();
    own.skylarks = [{ pos: at(12, 10), side: 'alien', by: 'x', left: 2 }];
    aiStep(own);
    expect(shots(own)).toEqual([]);
    expect(() => shootSkylark(own, 'a0', own.skylarks![0], 'aimed')).toThrow(RuleError);
  });

  it('збитий апарат: ворог, якого показував лише він, лінії вже не закриває — справжню ⚑ видно одразу', () => {
    // «Нетрі», огляд 5: p0 бачить підсвічену (12, 10), та її закриває демон (8, 10), якого показує лише «Жайвір»
    const map = field({ vision: 5, lit: new Set(['12,10']) }, ['10,12']);
    const s = battle([op('p0', at(2, 10)), makeEnemy('eye', 'a0', 0, at(20, 14)), foe('a1', at(8, 10))], map, hits);
    const wave = { count: 1, warnAfter: 9, turns: 0, cells: [at(12, 10)], fake: at(38, 38), done: false };
    launchSkylark(s, 'p0', at(8, 14));
    expect(seenEnemies(s, 'player').map((u) => u.id)).toEqual(['a1']);
    endTurn(s);
    s.objective = { kind: 'hold', waves: [wave] } as unknown as GameState['objective'];
    noteRifts(s);
    expect(types(s)).not.toContain('rift_known');
    shootSkylark(s, 'a0', s.skylarks![0], 'aimed');
    expect(types(s).slice(-3)).toEqual(['barrel_shot', 'skylark_end', 'rift_known']);
  });
});

describe('Погляд Розриву: відкриття (EARS 7, 8)', () => {
  const ZONE = [at(1, 1), at(2, 1), at(1, 2)];
  const scene = (pos = at(30, 30), more: Unit[] = [], map = field(), answers = true): GameState => {
    const s = battle([op('p0', at(2, 2)), makeEnemy('caster', 'c0', 0, pos), ...more], map, mulberry32(7), answers);
    endTurn(s);
    return s;
  };

  it('3 AP, відлік 2, клітинка за 10 до цілі наступу — найближча, серед рівних перша рядками; RNG не витягає; раз за бій', () => {
    const s = scene();
    const [rng, n] = [rngOf(s), s.log.length];
    expect(aiStep(s, ZONE)).toBe(true);
    expect(s.log.slice(n)).toEqual([{ type: 'rift_sight', unitId: 'c0', pos: at(20, 20) }]);
    expect(s.skylarks).toEqual([{ pos: at(20, 20), side: 'alien', by: 'c0', left: 2 }]);
    expect([unit(s, 'c0').ap, rngOf(s)]).toEqual([unit(s, 'c0').maxAp - SKYLARK_AP, rng]);
    for (let i = 0; i < 8; i++) {
      while (aiStep(s, ZONE));
      endTurn(s);
    }
    expect(signs(s)).toHaveLength(1);
    // рівні: до (2, 1) від рядка 21 — однаково далеко з кожної клітинки x ≤ 21: перша — ліва
    const row = scene(at(8, 31));
    aiStep(row, ZONE);
    expect(signs(row)).toEqual([at(0, 21)]);
  });

  it('ціль ближча за 10 — рівно над нею, хоч би там стояв юніт; кілька клітинок цілі — найближча до заклинача', () => {
    const s = scene(at(20, 20), [foe('a1', at(16, 16), { ap: 0, maxAp: 0 })]);
    aiStep(s, [at(39, 0), at(16, 16), at(24, 24)]);
    expect(signs(s)).toEqual([at(16, 16)]); // (16, 16) і (24, 24) — однаково далеко: перша в переліку
  });

  it('стіна й клітинка поза полем — не місце знака: береться наступна за відстанню', () => {
    const s = scene(at(30, 30), [], field({}, ['20,20']));
    aiStep(s, [at(20, 20)]);
    expect(signs(s)).toEqual([at(21, 20)]); // сусідні (19…21, 19) і (19, 20) — за 11 від заклинача
  });

  it('немає знака: видно юніта загону, немає цілі наступу, бракує AP, засідник до контакту, інший вид ворога', () => {
    const none = (s: GameState, patrol?: Vec2[]): void => {
      while (aiStep(s, patrol));
      expect(signs(s)).toEqual([]);
    };
    none(scene(at(30, 30), [foe('a1', at(2, 9), { ap: 0, maxAp: 0 })]), ZONE);
    none(scene());
    none(scene(), []);
    const poor = scene();
    unit(poor, 'c0').ap = SKYLARK_AP - 1;
    none(poor, ZONE);
    unit(poor, 'c0').ap = SKYLARK_AP;
    aiStep(poor, ZONE);
    expect(signs(poor)).toHaveLength(1);
    const ambush = scene();
    unit(ambush, 'c0').ambush = true;
    none(ambush, ZONE);
    none(battle([op('p0', at(2, 2)), makeEnemy('weaver', 'w0', 0, at(30, 30))]), ZONE);
  });

  it('знак — раніше за чари: поранений свій поруч, а спершу — знак', () => {
    const s = scene(at(30, 30), [foe('a1', at(31, 30), { hp: 5, ap: 0, maxAp: 0 })]);
    aiStep(s, ZONE);
    aiStep(s, ZONE);
    expect(types(s).slice(-2)).toEqual(['rift_sight', 'mend']);
  });

  it('показує демонам загін: квадрат радіуса 4 з лінією огляду; за ним і за стіною — ні; дим закриває', () => {
    const s = scene();
    s.units.push(op('p1', at(24, 16)), op('p2', at(25, 20)), op('p3', at(16, 20)));
    s.map = { ...s.map, vision: 3, blocked: new Set(['18,19', '18,20', '18,21']) };
    expect(seenEnemies(s, 'alien')).toEqual([]);
    openRiftSight(s, 'c0', at(20, 20));
    expect(SKYLARK_VISION).toBe(4);
    expect(seenEnemies(s, 'alien').map((u) => u.id)).toEqual(['p1']);
    expect(sideSees(s, 'player', at(20, 21))).toBe(false); // гравцеві знак огляду не дає (p2 — за 5 із vision 3)
    s.smoke = [{ cells: [at(24, 16)], left: 2, side: 'player' }];
    expect(seenEnemies(s, 'alien')).toEqual([]);
  });

  it('відлік: хід відкриття й наступний хід демонів; зникає на початку третього; смерть заклинача знака не знімає', () => {
    const s = scene();
    aiStep(s, ZONE);
    Object.assign(unit(s, 'c0'), { alive: false, hp: 0 });
    const left: (number | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      left.push(s.skylarks?.[0].left);
      endTurn(s);
    }
    expect(left).toEqual([2, 2, 1, 1]);
    expect('skylarks' in s).toBe(false);
    expect(s.log.slice(-2)).toEqual([
      { type: 'rift_sight_end', pos: at(20, 20) },
      { type: 'turn', turn: 3, side: 'alien' },
    ]);
  });

  it('відмови правила — без зміни стану', () => {
    const s = scene(at(30, 30), [foe('a1', at(33, 33))], field({}, ['25,25']));
    const refuse = (id: string, pos: Vec2): void => {
      const before = snap(s);
      expect(() => openRiftSight(s, id, pos)).toThrow('Погляду Розриву тут не відкрити');
      expect(snap(s)).toBe(before);
    };
    refuse('a1', at(30, 30));
    refuse('c0', at(25, 25));
    refuse('c0', at(40, 30));
    refuse('c0', at(30 - SKYLARK_RANGE - 1, 30));
    unit(s, 'c0').ap = 2;
    refuse('c0', at(30, 30));
    unit(s, 'c0').ap = 10;
    openRiftSight(s, 'c0', at(30, 30));
    refuse('c0', at(30, 30));
  });
});

describe('Погляд Розриву: зняття пострілом (EARS 9)', () => {
  const SIGN = at(8, 2);
  const scene = (rng: RNG = hits, units: Unit[] = [], map = field()): GameState => {
    const s = battle([op('p0', at(2, 2)), ...units, foe('z', at(38, 38))], map, rng);
    s.skylarks = [{ pos: SIGN, side: 'alien', by: 'c0', left: 2 }];
    return s;
  };

  it('AP режиму, шанс і кидки — як по бочці; влучання прибирає знак разом з оглядом, промах — лишає', () => {
    const got = { hit: 0, miss: 0 };
    for (const mode of ['snap', 'aimed', 'auto'] as ShotMode[])
      for (let seed = 1; seed <= 8; seed++) {
        const s = scene(mulberry32(seed));
        expect(sideSees(s, 'alien', at(8, 6))).toBe(true);
        const twin = battle([op('p0', at(2, 2))], field({ low: new Set(['8,2']), barrels: new Set(['8,2']) }), mulberry32(seed));
        const { hit } = shootRiftSight(s, 'p0', SIGN, mode);
        expect(shootBarrel(twin, 'p0', SIGN, mode).hit).toBe(hit);
        const fired = twin.log.filter((e) => e.type === 'barrel_shot').map((e) => ({ ...e, sight: true }));
        expect(s.log).toEqual([...fired, ...(hit ? [{ type: 'rift_sight_end', pos: SIGN, shot: true }] : [])]);
        expect(unit(s, 'p0').ap).toBe(10 - RIFLE.modes[mode].apCost);
        expect(sideSees(s, 'alien', at(8, 6))).toBe(!hit);
        expect('skylarks' in s).toBe(!hit);
        got[hit ? 'hit' : 'miss']++;
      }
    expect([got.hit > 0, got.miss > 0]).toEqual([true, true]);
  });

  it('два знаки над однією клітинкою зникають разом, знак на іншій і «Жайвір» над тією самою — лишаються', () => {
    const s = scene();
    const lark = { pos: SIGN, side: 'player' as const, by: 'p0', left: 1 };
    const other = { pos: at(9, 9), side: 'alien' as const, by: 'c2', left: 1 };
    s.skylarks!.push(lark, { pos: SIGN, side: 'alien', by: 'c1', left: 1 }, other);
    shootRiftSight(s, 'p0', SIGN, 'snap');
    expect(s.skylarks).toEqual([lark, other]);
    expect(types(s)).toEqual(['barrel_shot', 'rift_sight_end', 'rift_sight_end']);
  });

  it('порядок цілі: видимий ворог, бочка, помічена пастка — а тоді знак; невидимий і непомічене знака не заступають', () => {
    expect(riftSightAt(scene(), SIGN)).toBe(true);
    expect(riftSightAt(scene(), at(8, 3))).toBe(false);
    expect(riftSightAt(scene(hits, [foe('a1', SIGN)]), SIGN)).toBe(false);
    expect(riftSightAt(scene(hits, [makeEnemy('shadow', 'g', 0, SIGN)]), SIGN)).toBe(true); // привида не видає
    expect(riftSightAt(scene(hits, [], field({ low: new Set(['8,2']), barrels: new Set(['8,2']) })), SIGN)).toBe(false);
    const trapped = scene();
    trapped.traps = [{ kind: 'rift', pos: SIGN, side: 'alien', by: RIFT_TRAP_ID }];
    expect(riftSightAt(trapped, SIGN)).toBe(true);
    trapped.traps[0].seen = true;
    expect(riftSightAt(trapped, SIGN)).toBe(false);
    const lark = scene();
    lark.skylarks![0].side = 'player';
    expect(riftSightAt(lark, SIGN)).toBe(false);
  });

  it('над юнітом загону й над самим стрільцем — не знімається, доки той не зійде', () => {
    expect(riftSightAt(scene(hits, [op('p1', SIGN)]), SIGN)).toBe(false);
    const s = scene();
    unit(s, 'p0').pos = { ...SIGN };
    expect(() => shootRiftSight(s, 'p0', SIGN, 'snap')).toThrow('Тут немає знака');
    unit(s, 'p0').pos = at(8, 3);
    expect(shootRiftSight(s, 'p0', SIGN, 'snap').hit).toBe(true);
  });

  it('відмови — з причиною й без зміни стану: немає знака, далеко, лінія, AP; демон знака не збиває', () => {
    const refuse = (s: GameState, pos: Vec2, text: string, id = 'p0'): void => {
      const before = snap(s);
      expect(() => shootRiftSight(s, id, pos, 'snap')).toThrow(text);
      expect(snap(s)).toBe(before);
    };
    const s = scene();
    refuse(s, at(8, 3), 'Тут немає знака');
    s.skylarks!.push({ pos: at(2 + RIFLE.range + 1, 2), side: 'alien', by: 'c1', left: 2 });
    refuse(s, at(2 + RIFLE.range + 1, 2), 'Знак поза дальністю зброї');
    unit(s, 'p0').ap = RIFLE.modes.snap.apCost - 1;
    refuse(s, SIGN, 'Недостатньо очок дій');
    refuse(scene(hits, [], field({}, ['5,2'])), SIGN, 'Немає лінії вогню');
    endTurn(s);
    unit(s, 'z').pos = at(8, 5);
    refuse(s, SIGN, 'Тут немає знака', 'z');
  });

  it('«Плащ тіні» спадає, як від пострілу; ворог, якого знак показував демонам, далі — невидимий їм', () => {
    const s = scene(hits, [op('p1', at(8, 6))]);
    unit(s, 'p0').cloak = true;
    expect(seenEnemies(s, 'alien').map((u) => u.id)).toEqual(['p1']);
    shootRiftSight(s, 'p0', SIGN, 'snap');
    expect(unit(s, 'p0').revealed).toBe(true);
    expect(seenEnemies(s, 'alien')).toEqual([]);
  });
});

describe('Погляд Розриву: бот і «Авто» знімають (EARS 11)', () => {
  const SIGN = at(12, 5);
  const sign = (pos: Vec2, by = 'c0') => ({ pos, side: 'alien' as const, by, left: 2 });
  // p0 у (2, 5), ворог — у дальньому кутку: з оглядом 9 його не видно; зона ворогів — праворуч унизу
  const scene = (units: Unit[] = [], rng: RNG = hits, blocked: string[] = [], lit = [sign(SIGN)]): GameState => {
    const s = battle([op('p0', at(2, 5)), ...units, foe('z', at(38, 38))], field({ vision: 9 }, blocked), rng);
    s.items = {};
    s.enemyZone = [at(30, 5)];
    if (lit.length > 0) s.skylarks = lit;
    return s;
  };
  const AUTO = RIFLE.modes.auto.apCost;

  it('ворога не видно — спершу постріл по знаку, далі хід, як без знака; режим — як по пастці', () => {
    const s = scene();
    botTurn(s);
    expect(types(s).slice(0, 3)).toEqual(['barrel_shot', 'rift_sight_end', 'move']);
    expect(shots(s)).toEqual([{ type: 'barrel_shot', shooterId: 'p0', pos: SIGN, mode: 'auto', hit: true, sight: true }]);
    expect('skylarks' in s).toBe(false);
    const bare = scene([], hits, [], []);
    unit(bare, 'p0').ap -= AUTO;
    botTurn(bare);
    expect(s.log.slice(2)).toEqual(bare.log);
  });

  it('промах — стріляє ще, доки є AP на режим; знак лишається', () => {
    const s = scene([], misses);
    botTurn(s);
    expect([shots(s).length, types(s).includes('move'), s.skylarks?.length]).toEqual([3 * Math.floor(10 / AUTO), true, 1]);
  });

  it('перший знак, який дістає звідси: далекий, за стіною й над своїм — ні, і підходити заради знака не йде', () => {
    const far = sign(at(2 + RIFLE.range + 1, 5), 'c1');
    const walled = sign(at(2, 9), 'c2');
    const over = sign(at(4, 5), 'c3');
    const near = sign(at(2, 1), 'c4');
    const all = scene([op('p1', at(4, 5), { ap: 0 })], hits, ['2,7'], [far, walled, over, near, sign(SIGN)]);
    unit(all, 'p1').ap = 0;
    unit(all, 'p0').ap = AUTO;
    botTurn(all);
    expect(shots(all).map((e) => e.pos)).toEqual([near.pos]);
    const s = scene(
      [],
      hits,
      ['2,7'],
      [
        { ...far, left: 2 },
        { ...walled, left: 2 },
      ]
    );
    unit(s, 'p0').ap = 1; // один крок: далі знак міг би стати досяжним
    botTurn(s);
    const bare = scene([], hits, ['2,7'], []);
    unit(bare, 'p0').ap = 1;
    botTurn(bare);
    expect(s.log).toEqual(bare.log);
  });

  it('ворога видно — ціль він, а не знак, хоч би пострілу по ньому й не було', () => {
    const seen = foe('a1', at(8, 5));
    const s = scene([seen]);
    botTurn(s);
    expect([shots(s), types(s)[0], s.skylarks?.length]).toEqual([[], 'shot', 1]);
    // бачить лише p1, а p0 до нього пострілу не має
    const t = scene([op('p1', at(2, 20)), foe('a1', at(2, 27), { hp: 99, maxHp: 99 })]);
    botTurn(t);
    expect([shots(t), t.skylarks?.length]).toEqual([[], 1]);
  });

  it('«Жайвір» — як і досі, першим; мета бою (заряд «Диверсії») — після знака; турель теж стріляє', () => {
    const s = scene();
    s.items = { p0: { medkit: false, grenade: false, skylark: true } };
    Object.assign(s, { enemyZone: [at(20, 5)], landing: [at(2, 5)], turn: 3 }); // ворог має бути вже близько — `larkCells`
    botTurn(s);
    expect(types(s).slice(0, 3)).toEqual(['skylark', 'barrel_shot', 'rift_sight_end']);
    const mined = scene();
    mined.objective = { kind: 'sabotage', charges: [at(2, 5)], planted: [false], fuse: 5 };
    botTurn(mined);
    expect(types(mined).slice(0, 3)).toEqual(['barrel_shot', 'rift_sight_end', 'charge_planted']);
    const post = scene([op('t', at(2, 2), { turret: true })]);
    unit(post, 'p0').ap = 0;
    botTurn(post);
    expect(shots(post).map((e) => e.shooterId)).toEqual(['t']);
  });

  it('поранений спершу лікується, а з політикою відходу — відходить; знак — потім', () => {
    const heal = scene();
    Object.assign(unit(heal, 'p0'), { hp: 5 });
    heal.items = { p0: { medkit: true, grenade: false } };
    botTurn(heal);
    expect(types(heal).slice(0, 2)).toEqual(['heal', 'barrel_shot']);
    const back = scene();
    Object.assign(unit(back, 'p0'), { hp: 5 });
    back.evacZone = [at(2, 30)];
    botTurn(back, { woundedAtOrBelow: 0.5 });
    expect([shots(back), types(back)[0]]).toEqual([[], 'move']);
  });

  it('хто біжить навперейми з лічильником, не спиняється: «Ритуал», відлік «Диверсії»; носій уламка — ні, решта загону — так', () => {
    for (const [rule, first] of [
      [{ charges: [at(9, 9)], planted: [true], fuse: 5, blastTurn: 6 }, 'move'],
      [{ charges: [at(9, 9)], planted: [false], fuse: 0, ritual: 4 }, 'move'],
      [{ charges: [at(2, 5), at(9, 9)], planted: [false, false], fuse: 0, ritual: 4 }, 'charge_planted'], // уже на колі — руйнує
    ] as const) {
      const run = scene();
      run.evacZone = [at(2, 30)];
      run.objective = { kind: 'sabotage', ...rule, charges: [...rule.charges], planted: [...rule.planted] };
      botTurn(run);
      expect([shots(run), types(run)[0], run.skylarks?.length]).toEqual([[], first, 1]);
    }
    const calm = scene(); // «Диверсія» до останнього заряду ліміту не має — знак знімає
    calm.objective = { kind: 'sabotage', charges: [at(9, 9)], planted: [false], fuse: 5 };
    botTurn(calm);
    expect(types(calm)[0]).toBe('barrel_shot');
    const carry = scene([op('p1', at(2, 3))]);
    carry.objective = { kind: 'shard', pos: at(2, 5), zone: [at(2, 30)], carrier: 'p0' };
    botTurn(carry);
    expect([shots(carry).map((e) => e.shooterId), types(carry)[0]]).toEqual([['p1'], 'move']);
  });
});

describe('у бою: «Авто» проти демонів із відповідями (EARS 1, 2, 10, 16)', () => {
  const fight = (type: IncidentType, seed: number, answers = true, kit = true, play = true): { s: GameState; outcome: string } => {
    const geo = createGeoGame({ seed });
    geo.minute = seed * 30;
    const list = [{ id: 'i' + seed, type, region: 'west' as const, pos: at(0, 0), spawnedAt: 0, expiresAt: 720 }];
    const squad = ['s1', 's2', 's3', 's4'].map((id) => makeSoldier(id, id));
    const { state: s } = createIncidentMission(geo, { list, nextId: seed + 1, day: 1 }, 'i' + seed, { squad, threat: 60 });
    const device = kit ? { skylark: true, mole: true } : {}; // «Заслін» видає їх сам — без kit забрати
    s.items = Object.fromEntries(squad.map((u) => [u.id, { medkit: false, grenade: false, ...device }]));
    if (!answers) delete s.answers;
    return { s, outcome: play ? autoBattle(s, 240, undefined, true, true).outcome : 'триває' };
  };

  it('Око збиває «Жайвора» («Заслін») і заклинач відкриває знак (три інші місії) — бої доходять кінця, той самий бій — двічі', () => {
    const FIGHTS: [IncidentType, number, 'lark' | 'sight'][] = [
      ['заслін', 16, 'lark'],
      ['заслін', 22, 'lark'],
      ['якір', 9, 'sight'],
      ['порятунок', 19, 'sight'],
      ['оборона', 27, 'sight'],
    ];
    let cleared = 0;
    for (const [type, seed, what] of FIGHTS) {
      const { s, outcome } = fight(type, seed);
      const down = s.log.filter((e) => e.type === 'skylark_end' && e.shot).length;
      const n = { lark: down, sight: signs(s).length };
      expect([type, seed, n[what] > 0, outcome !== 'триває']).toEqual([type, seed, true, true]);
      expect(fight(type, seed).s.log).toEqual(s.log);
      cleared += s.log.filter((e) => e.type === 'rift_sight_end' && e.shot).length;
      const auto = fight(type, seed, true, true, false).s; // «Авто» гравця — той самий бій, що в бота
      for (const steps = new DemoSteps(240, true); !steps.step(auto).over;);
      if (type !== 'якір') expect(auto.log).toEqual(s.log); // у «Якорі» «Авто» ще й іде до якоря (`demoTactics`)
      const off = fight(type, seed, false).s;
      expect([shots(off).filter((e) => e.lark), signs(off)]).toEqual([[], []]);
    }
    expect(cleared).toBeGreaterThan(0);
  }, 30_000); // 20 боїв: під покриттям у CI довше за 5 с

  it('увімкнено, та без умови (ні «Жайвора», ні «Крота», ні заклинача) — той самий бій байт у байт', () => {
    for (const [type, seed] of [
      ['заслін', 16],
      ['заслін', 22],
      ['якір', 1],
      ['порятунок', 1],
    ] as [IncidentType, number][]) {
      const bare = fight(type, seed, false, false).s;
      expect(bare.units.some((u) => u.kind === 'caster')).toBe(false);
      expect(snap(fight(type, seed, true, false).s)).toBe(snap(bare));
    }
  });
});
