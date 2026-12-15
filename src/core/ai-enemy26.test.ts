// п26.2 (ADR-0213 п. 9–12, ADR-0214; EARS 1–3 Фази 26): ШІ ворога не лізе під дозор, обходить з флангу,
// відступає пораненим; запобіжник очікування. Лише в бою з `cover`; без нього — як до п26.2.
import { describe, expect, it } from 'vitest';
import {
  RIFLE,
  coverOf,
  createGame,
  endTurn,
  makeUnit,
  mulberry32,
  setOverwatch,
  type GameMap,
  type GameState,
  type Unit,
  type Vec2,
} from './combat';
import { makeEnemy } from './enemies';
import { cheapestShotAp, overwatchZone, pathAvoiding, pathToward } from './ai-utils';
import { AI_WAIT_LIMIT, EYE_KEEP_DISTANCE, HOUND_DIVE_HP, RETREAT_ALLY_RANGE, RETREAT_HP, aiStep } from './ai';
import { autoBattle } from './ai-bot';
import { createGeoGame } from './geo';
import { REGION_IDS } from './regions';
import { createIncidentMission, makeSoldier } from './mission';
import { sideSees } from './combat';

const k = (p: Vec2): string => p.x + ',' + p.y;
const mapOf = (walls: Vec2[], low: Vec2[] = [], w = 20, h = 12): GameMap => ({
  width: w,
  height: h,
  blocked: new Set(walls.map(k)),
  low: new Set(low.map(k)),
});
const game = (map: GameMap, units: Unit[], cover = true): GameState =>
  createGame({ map, units, rng: mulberry32(7), startingSide: 'alien', cover });
const soldier = (id: string, pos: Vec2, hp = 10): Unit => {
  const u = makeUnit({ id, side: 'player', pos, weapon: { ...RIFLE } });
  u.hp = hp;
  u.maxHp = 10;
  return u;
};
const unit = (st: GameState, id: string): Unit => st.units.find((u) => u.id === id)!;
// Спостерігач: ворог без AP біля бійця — сторона бачить бійця, хоч ходець і далі огляду 12 (сам не діє).
const spotter = (pos: Vec2): Unit => {
  const u = makeEnemy('demon', 'z9', 9, pos);
  u.ap = 0;
  u.maxAp = 0;
  return u;
};
// Хід ворогів до кінця (як aliensTurn, без патруля) і кінець ходу.
const aliens = (st: GameState): void => {
  let guard = 0;
  while (guard++ < 60 && aiStep(st));
  endTurn(st);
};
// Хід загону: бійці з `watch` стають у дозор, далі — кінець ходу.
const players = (st: GameState, watch: string[]): void => {
  for (const id of watch) if (unit(st, id).alive) setOverwatch(st, id);
  endTurn(st);
};
const moves = (st: GameState, id: string): number => st.log.filter((e) => e.type === 'move' && e.unitId === id).length;
const shots = (st: GameState, id: string): number => st.log.filter((e) => e.type === 'shot' && e.shooterId === id).length;

describe('overwatchZone і pathAvoiding', () => {
  it('зона — клітинки в дальності зброї дозорця з лінією вогню; без дозорців — null', () => {
    const s = soldier('s1', { x: 2, y: 5 });
    const d = makeEnemy('demon', 'a1', 0, { x: 18, y: 5 });
    const st = game(mapOf([{ x: 5, y: 5 }]), [s, d]);
    expect(overwatchZone(st, d, [s])).toBeNull();
    s.overwatch = true;
    const zone = overwatchZone(st, d, [s])!;
    expect(zone({ x: 14, y: 5 })).toBe(false); // за стіною (5, 5) — без лінії вогню
    expect(zone({ x: 14, y: 2 })).toBe(true); // 12 клітинок, лінія чиста
    expect(zone({ x: 15, y: 2 })).toBe(false); // 13 > дальності 12
    expect(overwatchZone(st, d, [])).toBeNull(); // дозорця не видно — ШІ про нього не знає (ADR-0006)
  });

  it('шлях в обхід зони — найкоротший серед клітинок поза нею; ціль у зоні — null; юніт у цілі — []', () => {
    const d = makeEnemy('demon', 'a1', 0, { x: 1, y: 1 });
    const st = game(mapOf([]), [d]);
    const avoid = (p: Vec2): boolean => p.x === 2 && p.y <= 3;
    const path = pathAvoiding(st, d, [{ x: 3, y: 1 }], avoid)!;
    expect(path.some(avoid)).toBe(false);
    expect(path[path.length - 1]).toEqual({ x: 3, y: 1 });
    expect(path.length).toBe(8); // униз до y = 4, через x = 2 і вгору: 3 + 2 + 3
    expect(pathAvoiding(st, d, [{ x: 2, y: 1 }], avoid)).toBeNull();
    expect(pathAvoiding(st, d, [{ x: 1, y: 1 }], avoid)).toEqual([]);
  });
});

describe('EARS 1: не лізе під дозор — обхід, очікування, ліміт', () => {
  // Відкрита мапа: демон за 16 клітинок від бійця з дальністю 12 — будь-який підхід на постріл — у зоні.
  const setup = (cover = true): GameState =>
    game(mapOf([]), [soldier('s1', { x: 2, y: 5 }), makeEnemy('demon', 'a1', 0, { x: 18, y: 5 }), spotter({ x: 0, y: 5 })], cover);

  it('боєць у дозорі: демон стає на межі зони й чекає AI_WAIT_LIMIT своїх ходів, далі йде, як до п26.2', () => {
    const st = setup();
    unit(st, 's1').overwatch = true;
    aliens(st); // хід 1: підходить до межі зони (13 клітинок), реакційного пострілу немає
    expect(unit(st, 'a1').pos.x).toBe(15);
    expect(st.log.some((e) => e.type === 'shot')).toBe(false);
    for (let t = 1; t <= AI_WAIT_LIMIT; t++) {
      players(st, ['s1']);
      aliens(st); // чекає: не рухається, сам стає в дозор
      expect(unit(st, 'a1').pos.x).toBe(15);
      expect(unit(st, 'a1').aiWait?.count).toBe(t);
      expect(st.log.some((e) => e.type === 'shot')).toBe(false);
    }
    players(st, ['s1']);
    aliens(st); // ліміт вичерпано — іде під дозор, як до п26.2: реакційний постріл бійця
    expect(unit(st, 'a1').pos.x).toBeLessThan(15);
    expect(shots(st, 's1')).toBeGreaterThan(0);
  });

  it('є шлях поза зоною (за стіною) — демон іде ним, а не жадібним через отвір під дозором', () => {
    // Стіна x = 6, y = 0..8 з отвором (6, 5) на лінії бійця (2, 5): демон з (12, 2) бійця сам не бачить (стіна),
    // жадібний шлях — через отвір, у зоні дозору; за стіною клітинки без лінії вогню бійця — підхід ними.
    const walls = Array.from({ length: 9 }, (_, y) => ({ x: 6, y })).filter((p) => p.y !== 5);
    const st = game(mapOf(walls), [soldier('s1', { x: 2, y: 5 }), makeEnemy('demon', 'a1', 0, { x: 12, y: 2 }), spotter({ x: 0, y: 5 })]);
    unit(st, 's1').overwatch = true;
    const me = unit(st, 'a1');
    const zone = overwatchZone(st, me, [unit(st, 's1')])!;
    expect(pathToward(st, me, unit(st, 's1'))!.some(zone)).toBe(true); // жадібний — під дозор
    aiStep(st);
    const path = st.log.filter((e) => e.type === 'move' && e.unitId === 'a1').map((e) => (e.type === 'move' ? e.to : e));
    expect(path.length).toBeGreaterThan(0);
    expect(path.some((p) => zone(p as Vec2))).toBe(false);
    expect(shots(st, 's1')).toBe(0);
  });

  it('очікування: спершу найближча клітинка з кращим укриттям поза зоною, потім дозор; ворог сам у дозорі', () => {
    // Боєць зі снайперкою (дальність 18) у дозорі: зона — клітинки до огляду 12 (далі стороні загону не видно),
    // а влучити він може й далі — тож від нього є укриття. Демон на межі зони (15, 5) без укриття; найближча
    // клітинка з кращим — (15, 7) за низькою перешкодою (14, 7).
    const sniper = soldier('s1', { x: 2, y: 5 });
    sniper.weapon = { ...sniper.weapon, range: 18 };
    const st = game(mapOf([], [{ x: 14, y: 7 }]), [sniper, makeEnemy('demon', 'a1', 0, { x: 15, y: 5 }), spotter({ x: 0, y: 5 })]);
    sniper.overwatch = true;
    aiStep(st);
    const me = unit(st, 'a1');
    expect(me.pos).toEqual({ x: 15, y: 7 });
    expect(me.aiWait?.count).toBe(1);
    expect(shots(st, 's1')).toBe(0);
    aiStep(st);
    expect(me.overwatch).toBe(true);
  });

  it('дозорець далі огляду: клітинка в дальності зброї, але не видна стороні дозорця — поза зоною', () => {
    const sniper = soldier('s1', { x: 0, y: 5 });
    sniper.weapon = { ...sniper.weapon, range: 18 };
    sniper.overwatch = true;
    const d = makeEnemy('demon', 'a1', 0, { x: 19, y: 5 });
    const st = game(mapOf([]), [sniper, d]);
    const zone = overwatchZone(st, d, [sniper])!;
    expect(zone({ x: 12, y: 5 })).toBe(true); // 12 — у межах огляду
    expect(zone({ x: 15, y: 5 })).toBe(false); // 15 ≤ 18, але далі огляду 12 і стороні загону не видно
    st.units.push(soldier('s2', { x: 10, y: 7 })); // тепер клітинку видно стороні — у зоні (не на лінії вогню)
    expect(zone({ x: 15, y: 5 })).toBe(true);
  });
  it('без `cover` і без дозору — як до п26.2: демон іде просто до цілі', () => {
    const plain = setup(false);
    unit(plain, 's1').overwatch = true;
    aliens(plain);
    expect(unit(plain, 'a1').pos.x).toBeLessThan(15); // під дозор, як на main
    expect(shots(plain, 's1')).toBeGreaterThan(0);
  });

  it('гончак: під дозор лише до цілі з HP ≤ HOUND_DIVE_HP, інакше стоїть', () => {
    const run = (hp: number): GameState => {
      const st = game(mapOf([]), [
        soldier('s1', { x: 2, y: 5 }, hp),
        makeEnemy('hound', 'a1', 0, { x: 18, y: 5 }),
        spotter({ x: 0, y: 5 }),
      ]);
      unit(st, 's1').overwatch = true;
      aiStep(st);
      return st;
    };
    expect(moves(run(10), 'a1')).toBe(0);
    expect(run(10).units[1].aiWait?.count).toBe(1);
    // ліміт: два свої ходи стоїть, на третій — до цілі під дозор, як до п26.2
    const st = run(10);
    for (let t = 2; t <= AI_WAIT_LIMIT + 1; t++) {
      endTurn(st);
      players(st, ['s1']);
      aiStep(st);
      if (t <= AI_WAIT_LIMIT) expect(moves(st, 'a1')).toBe(0);
    }
    expect(moves(st, 'a1')).toBeGreaterThan(0);
    const dive = run(Math.floor(10 * HOUND_DIVE_HP));
    expect(moves(dive, 'a1')).toBeGreaterThan(0);
    expect(shots(dive, 's1')).toBeGreaterThan(0); // реакційний постріл
  });
});

describe('EARS 2: фланг — демон і око; голем — як до п26.2', () => {
  // Боєць за низькою перешкодою зі сходу: з (11, 1) (45°, 6 клітинок) ціль у пів-укритті, з (10, 0) — ні.
  const T: Vec2 = { x: 5, y: 7 };
  const setup = (kind: 'demon' | 'golem' | 'eye', cover = true): GameState =>
    game(mapOf([], [{ x: 6, y: 7 }]), [soldier('s1', T), makeEnemy(kind, 'a1', 0, { x: 11, y: 1 })], cover);

  for (const kind of ['demon', 'eye'] as const) {
    it(kind + ': ціль в укритті — спершу хід на клітинку, з якої ціль без укриття, із запасом AP на постріл', () => {
      const st = setup(kind);
      const me = unit(st, 'a1');
      expect(coverOf(st.map, T, me.pos)).toBe('half');
      aiStep(st);
      expect(moves(st, 'a1')).toBeGreaterThan(0);
      expect(coverOf(st.map, T, me.pos)).toBe('none');
      expect(me.ap).toBeGreaterThanOrEqual(cheapestShotAp(me.weapon));
      if (kind === 'eye') expect(Math.max(Math.abs(me.pos.x - T.x), Math.abs(me.pos.y - T.y))).toBeGreaterThanOrEqual(EYE_KEEP_DISTANCE);
      aiStep(st);
      expect(shots(st, 'a1')).toBeGreaterThan(0);
    });
  }

  // п26.6 (ADR-0218): «легкий» і «норма» — фланг лише на клітинку з власним укриттям від бійців
  it('flankCover: на відкритій мапі клітинки флангу без власного укриття — постріл з місця; з укриттям — фланг', () => {
    const open = game(mapOf([], [{ x: 6, y: 7 }]), [soldier('s1', T), makeEnemy('demon', 'a1', 0, { x: 11, y: 1 })]);
    open.flankCover = true;
    aiStep(open);
    expect(moves(open, 'a1')).toBe(0);
    expect(shots(open, 'a1')).toBeGreaterThan(0);
    // низька перешкода (9, 3) дає клітинці (9, 2) пів-укриття від бійця — фланг туди
    const sheltered = game(
      mapOf(
        [],
        [
          { x: 6, y: 7 },
          { x: 9, y: 3 },
        ]
      ),
      [soldier('s1', T), makeEnemy('demon', 'a1', 0, { x: 11, y: 1 })]
    );
    sheltered.flankCover = true;
    aiStep(sheltered);
    const me = unit(sheltered, 'a1');
    expect(me.pos).toEqual({ x: 9, y: 2 });
    expect(coverOf(sheltered.map, me.pos, T)).toBe('half');
    expect(coverOf(sheltered.map, T, me.pos)).toBe('none');
  });

  // аудит PR #586 (А1): «в укритті» — ранг coverRank ≥ пів-укриття або клітинка поза пострілом видимих бійців
  // (дальність і лінія вогню); око (дальність 16) заходить з флангу на відкриту клітинку далі за «Гарт» (12)
  it('flankCover: клітинка поза дальністю бійця — теж фланг (око)', () => {
    const map = mapOf([], [{ x: 11, y: 10 }], 30, 30);
    const st = game(map, [soldier('s1', { x: 10, y: 10 }), makeEnemy('eye', 'a1', 0, { x: 18, y: 18 })]);
    st.flankCover = true;
    aiStep(st);
    const me = unit(st, 'a1');
    expect(moves(st, 'a1')).toBeGreaterThan(0);
    expect(coverOf(st.map, { x: 10, y: 10 }, me.pos)).toBe('none');
    expect(Math.max(Math.abs(me.pos.x - 10), Math.abs(me.pos.y - 10))).toBeGreaterThan(RIFLE.range);
  });

  it('голем і бій без `cover` — постріл з місця по цілі в укритті', () => {
    for (const st of [setup('golem'), setup('demon', false)]) {
      aiStep(st);
      expect(moves(st, 'a1')).toBe(0);
      expect(shots(st, 'a1')).toBeGreaterThan(0);
    }
  });
});

describe('EARS 3: відступ пораненим — раз за бій', () => {
  const setup = (opts: { hp?: number; ally?: boolean; champion?: boolean; target?: number; cover?: boolean } = {}): GameState => {
    const d = makeEnemy('demon', 'a1', 0, { x: 10, y: 5 });
    d.hp = opts.hp ?? Math.floor(d.maxHp * RETREAT_HP);
    if (opts.champion) d.champion = true;
    const units = [soldier('s1', { x: 2, y: 5 }, opts.target ?? 10), d];
    if (opts.ally) units.push(makeEnemy('demon', 'a2', 1, { x: 10, y: 5 + RETREAT_ALLY_RANGE }));
    return game(mapOf([]), units, opts.cover ?? true);
  };

  it('поранений без своїх поруч — відхід поза огляд бійця; сховався — дозор, далі відступ закінчено', () => {
    const st = setup();
    const me = unit(st, 'a1');
    aliens(st); // відхід і дозор у схованці — цей хід у ліміт не рахується
    expect(me.retreat).toBe('on');
    expect(me.aiWait).toBeUndefined();
    expect(sideSees(st, 'player', me.pos)).toBe(false);
    expect(shots(st, 'a1')).toBe(0);
    const at = { ...me.pos };
    for (let t = 1; t <= AI_WAIT_LIMIT; t++) {
      players(st, []);
      aliens(st);
      expect(me.pos).toEqual(at); // ховається, без патруля
      expect(me.retreat).toBe('on');
    }
    players(st, []);
    aliens(st);
    expect(me.retreat).toBe('done'); // ліміт — далі як до п26.2 (патруля немає — дозор)
  });

  it('раз за бій: сховався, а в наступний хід його знову видно — відступ закінчено, другої схованки немає', () => {
    const st = setup();
    const me = unit(st, 'a1');
    aliens(st);
    expect(me.retreat).toBe('on');
    players(st, []);
    unit(st, 's1').pos = { x: me.pos.x - 3, y: me.pos.y }; // боєць підійшов — ворога видно
    const at = { ...me.pos };
    aiStep(st);
    expect(me.retreat).toBe('done');
    expect(me.pos).toEqual(at); // не ховається вдруге — стріляє
    expect(shots(st, 'a1')).toBeGreaterThan(0);
  });

  it('свій ворог у межах RETREAT_ALLY_RANGE, чемпіон, вбивчий постріл, HP понад половину, бій без `cover` — постріл, без відступу', () => {
    const cases = [
      setup({ ally: true }),
      setup({ champion: true }),
      setup({ target: 4 }),
      setup({ hp: Math.floor(10 * RETREAT_HP) + 1 }),
      setup({ cover: false }),
    ];
    for (const st of cases) {
      aiStep(st);
      expect(unit(st, 'a1').retreat ?? null).toBeNull();
      expect(shots(st, 'a1')).toBeGreaterThan(0);
    }
  });
});

// Гейт ADR-0213 п. 12 (п26.2): голі бої бота загону в дозорі з укриттям (режим бота партії) проти нового
// ШІ — 600 сідів × загроза 0 / 30 / 60, межа 240 півходів. Тупик «розминулись» (загін тримає дозор, а
// ворог стоїть у зоні висадки поза оглядом) — один бій (сід 122, загроза 0); вихід з нього — п26.3.
describe('голі бої з новим ШІ: тупиків до межі 240 півходів — не більше одного', () => {
  it('600 сідів × загроза 0 / 30 / 60, бот загону в дозорі з укриттям', () => {
    const stuck: string[] = [];
    for (const threat of [0, 30, 60]) {
      for (let seed = 1; seed <= 600; seed++) {
        const geo = createGeoGame({ seed });
        geo.minute = seed * 30;
        const region = REGION_IDS[seed % 4];
        const incidents = {
          list: [{ id: 'i' + seed, type: 'якір' as const, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
          nextId: seed + 1,
          day: 1,
        };
        const squad = [1, 2, 3].map((i) => makeSoldier('s' + i, 'Боєць ' + i));
        const m = createIncidentMission(geo, incidents, 'i' + seed, { squad, threat });
        m.state.units = m.state.units.filter((u) => !u.anchor); // зачистка: мапа й склад місії району
        delete m.state.objective;
        delete m.state.enemyZone;
        if (autoBattle(m.state, 240, undefined, 'cover').outcome === 'триває') stuck.push(threat + '/' + seed);
      }
    }
    expect(stuck).toEqual(['0/122']);
  }, 120_000);
});
