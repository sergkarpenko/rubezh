// п59.4 (Т.583; ADR-0314 п. 5, 6, 13, 20): кадри геосцени — політ перехоплювача з хвостом, трасери й промахів, спалах
// збиття, посадка зонда, виліт загону; спокійні копії («менше руху») і вимкнена «Анімація» (quietFx) — без руху.
import { describe, expect, it } from 'vitest';
import {
  AnimEngine,
  GEO_SORTIE_MS,
  makeGeoScanAnim,
  calmAnim,
  geoEase,
  geoFlyer,
  geoHeading,
  lastFlightHeading,
  geoPathPoint,
  makeGeoFxAnim,
  makeGeoSortieAnim,
  makeGeoTrailAnim,
  pendingFlyHeadings,
  pendingFlyStarts,
  quietFx,
  type Anim,
} from '../core/render-core';
import { drawAnimFrame } from '../render-fx';
import { addFighter } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import type { GeoEvent } from '../core/geo';
import { geoEventAnims, missionCell, staleGeoAnims } from './geo-anims';

const CELL = 48;
const started = (a: Anim): Anim => ({ ...a, start: 0 });

type Call = { m: string; args: unknown[] };
function mockCtx(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const rec =
    (m: string) =>
    (...args: unknown[]): void => {
      calls.push({ m, args });
    };
  const ctx = {
    beginPath: rec('beginPath'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    arc: rec('arc'),
    ellipse: rec('ellipse'),
    fill: rec('fill'),
    stroke: rec('stroke'),
    setLineDash: rec('setLineDash'),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('п59.4: політ перехоплювача', () => {
  const pts = [
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 4, y: 2 },
  ];

  it('старт польоту — остання точка хвоста, що збігається з початком першого кроку; немає — з початку хвоста', () => {
    expect(makeGeoTrailAnim(pts, { fighter: 2, from: { x: 2, y: 1 } }).fly).toEqual({ fighter: 2, from: 1 });
    expect(makeGeoTrailAnim(pts, { fighter: 1, from: { x: 9, y: 9 } }).fly).toEqual({ fighter: 1, from: 0 });
    expect(makeGeoTrailAnim(pts).fly).toBeUndefined(); // без машини — лише хвіст, як до п59.4
  });

  it('значок летить точками від старту до кінця плавно (розгін і гальмування); машина — та, що в полі fighter', () => {
    const a = started(makeGeoTrailAnim(pts, { fighter: 2, from: { x: 2, y: 1 } }));
    const at0 = geoFlyer(a, 0, CELL)!;
    expect(at0.fighter).toBe(2);
    expect([at0.cx, at0.cy]).toEqual([2.5 * CELL, 1.5 * CELL]);
    const end = geoFlyer(a, a.dur, CELL)!;
    expect([end.cx, end.cy]).toEqual([4.5 * CELL, 2.5 * CELL]);
    const mid = geoFlyer(a, a.dur / 2, CELL)!;
    expect(mid.cx).toBeGreaterThan(at0.cx);
    expect(mid.cx).toBeLessThan(end.cx);
    expect(geoEase(0.1)).toBeLessThan(0.1); // розгін
    expect(geoEase(0.9)).toBeGreaterThan(0.9); // гальмування
  });

  it('#1050: значок летить носом за відрізком, на якому він зараз; у кінці — за останнім; без руху — без кута', () => {
    const a = started(makeGeoTrailAnim(pts, { fighter: 2, from: { x: 1, y: 1 } }));
    expect(geoFlyer(a, 0, CELL)!.angle).toBeCloseTo(Math.PI / 2); // праворуч
    expect(geoFlyer(a, a.dur, CELL)!.angle).toBeCloseTo((3 * Math.PI) / 4); // праворуч-униз
    expect(
      geoHeading(
        [
          { x: 3, y: 3 },
          { x: 3, y: 2 },
        ],
        0.5
      )
    ).toBeCloseTo(0); // угору
    expect(
      geoHeading(
        [
          { x: 3, y: 3 },
          { x: 2, y: 3 },
        ],
        1
      )
    ).toBeCloseTo(-Math.PI / 2); // ліворуч
    expect(
      geoHeading(
        [
          { x: 3, y: 3 },
          { x: 3, y: 4 },
          { x: 3, y: 4 },
        ],
        1
      )
    ).toBeCloseTo(Math.PI); // стоянка — попередній рух
    expect(geoHeading([{ x: 3, y: 3 }], 1)).toBeUndefined();
    expect(
      geoHeading(
        [
          { x: 3, y: 3 },
          { x: 3, y: 3 },
          { x: 4, y: 3 },
        ],
        0
      )
    ).toBeCloseTo(Math.PI / 2); // стоянка на старті — наступний рух
    expect(
      geoHeading(
        [
          { x: 3, y: 3 },
          { x: 3, y: 3 },
        ],
        0
      )
    ).toBeUndefined();
    expect(geoFlyer(started(makeGeoSortieAnim({ x: 1, y: 1 }, { x: 1, y: 1 })), 0, CELL)!.angle).toBeUndefined();
  });

  it('#1050: у погоні між тіками — носом за останнім своїм рухом у журналі (з одним перехоплювачем поле fighter порожнє)', () => {
    const log = [
      { type: 'intercept_move', from: { x: 1, y: 1 }, to: { x: 1, y: 2 }, fighter: 1 },
      { type: 'intercept_move', from: { x: 5, y: 5 }, to: { x: 4, y: 5 }, fighter: 2 },
    ] as unknown as GeoEvent[];
    expect(lastFlightHeading(log, 1, false)).toBeCloseTo(Math.PI);
    expect(lastFlightHeading(log, 2, false)).toBeCloseTo(-Math.PI / 2);
    expect(lastFlightHeading(log, 3, false)).toBeUndefined();
    const solo = [{ type: 'intercept_move', from: { x: 1, y: 1 }, to: { x: 2, y: 1 } }] as unknown as GeoEvent[];
    expect(lastFlightHeading(solo, 7, true)).toBeCloseTo(Math.PI / 2);
    expect(lastFlightHeading(solo, 7, false)).toBeUndefined();
  });

  it('«менше руху» (calmAnim) і вимкнена «Анімація» (quietFx) — значок одразу в кінці; хвіст без польоту — не кадр значка', () => {
    const a = makeGeoTrailAnim(pts, { fighter: 1, from: { x: 1, y: 1 } });
    for (const still of [calmAnim(a), quietFx(a)]) {
      const f = geoFlyer(started(still), 0, CELL)!;
      expect([f.cx, f.cy]).toEqual([4.5 * CELL, 2.5 * CELL]);
    }
    expect(geoFlyer(started(makeGeoTrailAnim(pts)), 0, CELL)).toBeNull();
    expect(quietFx(makeGeoTrailAnim(pts))).toEqual(makeGeoTrailAnim(pts)); // хвіст без польоту — як був
  });

  it('хвіст у польоті тягнеться до значка: на середині кадру — менше вершин, ніж у кінці', () => {
    const a = started(makeGeoTrailAnim(pts, { fighter: 1, from: { x: 1, y: 1 } }));
    const count = (now: number): number => {
      const m = mockCtx();
      drawAnimFrame(m.ctx, a, now, CELL, 0, 768, 432);
      return m.calls.filter((c) => c.m === 'lineTo').length;
    };
    expect(count(a.dur * 0.3)).toBeLessThan(count(a.dur));
  });

  it('geoPathPoint — центр клітинки, проміжна точка — між сусідніми', () => {
    expect(geoPathPoint([{ x: 0, y: 0 }], 0.5, CELL)).toEqual({ cx: 24, cy: 24 });
    expect(geoPathPoint(pts.slice(0, 2), 0.5, CELL)).toEqual({ cx: 1.5 * CELL + CELL / 2, cy: 1.5 * CELL });
  });
});

describe('п59.4: виліт загону', () => {
  it('кадр не довший за 1000 мс (EARS 6); значок — від вузла до місця посадки, без машини', () => {
    const a = started(makeGeoSortieAnim({ x: 8, y: 4 }, { x: 2, y: 2 }));
    expect(a.dur).toBe(GEO_SORTIE_MS);
    expect(GEO_SORTIE_MS).toBeLessThanOrEqual(1000);
    const s = geoFlyer(a, 0, CELL)!;
    expect(s.fighter).toBeUndefined();
    expect([s.cx, s.cy]).toEqual([8.5 * CELL, 4.5 * CELL]);
    const e = geoFlyer(a, a.dur, CELL)!;
    expect([e.cx, e.cy]).toEqual([2.5 * CELL, 2.5 * CELL]);
    const m = mockCtx();
    drawAnimFrame(m.ctx, a, a.dur / 2, CELL, 0);
    expect(m.calls.filter((c) => c.m === 'stroke')).toHaveLength(2); // пунктир маршруту і слід
  });

  it('клітинка посадки — лише місії з мапи (зонд, інцидент, «Обряд», «Штурм району»)', () => {
    const p = createParty(42);
    p.geo.probes.push({ id: 'u9', pos: { x: 3, y: 2 } } as Party['geo']['probes'][number]);
    expect(missionCell(p, { kind: 'probe', probeId: 'u9' })).toEqual({ x: 3, y: 2 });
    expect(missionCell(p, { kind: 'probe', probeId: 'немає' })).toBeUndefined();
    p.campaign.incidents.list = [{ id: 'incident1', pos: { x: 5, y: 5 } } as Party['campaign']['incidents']['list'][number]];
    expect(missionCell(p, { kind: 'incident', incidentId: 'incident1' })).toEqual({ x: 5, y: 5 });
    for (const kind of ['gate', 'heart', 'sortie', 'finale', 'ritual', 'last-stand', 'rite', 'storm'] as const)
      expect(missionCell(p, { kind }), kind).toBeUndefined(); // без «Обряду» й штурму — нема куди летіти
  });
});

describe('п59.4: події геосцени → кадри', () => {
  it('збиття зонда — спалах на місці; посадка — кільця лише виявленого зонда (туман, ADR-0006)', () => {
    const p = createParty(42);
    p.geo.probes.push({ id: 'u1', pos: { x: 1, y: 1 }, detected: true } as Party['geo']['probes'][number]);
    p.geo.probes.push({ id: 'u2', pos: { x: 2, y: 2 }, detected: false } as Party['geo']['probes'][number]);
    const ev = (e: unknown): GeoEvent => e as GeoEvent;
    expect(geoEventAnims(p, ev({ type: 'probe_shot_down', probeId: 'u1', pos: { x: 1, y: 1 }, minute: 0 }), [])).toEqual([
      makeGeoFxAnim('downed', { x: 1, y: 1 }),
    ]);
    expect(geoEventAnims(p, ev({ type: 'probe_landed', probeId: 'u1', pos: { x: 1, y: 1 }, minute: 0 }), [])).toEqual([
      makeGeoFxAnim('landed', { x: 1, y: 1 }),
    ]);
    expect(geoEventAnims(p, ev({ type: 'probe_landed', probeId: 'u2', pos: { x: 2, y: 2 }, minute: 0 }), [])).toEqual([]);
  });

  it('раунд бою — трасери обох сторін, і промахи (без спалаху влучання); відступ — без кадрів', () => {
    const p = createParty(42);
    p.geo.probes.push({ id: 'u1', pos: { x: 6, y: 3 }, detected: true } as Party['geo']['probes'][number]);
    p.intercept.activeProbeId = 'u1';
    const round = (over: object): GeoEvent =>
      ({
        type: 'intercept_round',
        round: 1,
        choice: 'середня',
        fighterHit: false,
        fighterDamage: 0,
        probeHit: true,
        probeDamage: 1,
        minute: 0,
        ...over,
      }) as GeoEvent;
    const anims = geoEventAnims(p, round({}), []);
    expect(anims.map((a) => (a.kind === 'tracer' ? [a.side, a.hit] : a.kind))).toEqual([
      ['player', false],
      ['alien', true],
    ]);
    expect(geoEventAnims(p, round({ choice: 'відступ' }), [])).toEqual([]);
  });

  it('крок перехоплювача — хвіст з польотом його машини; дубль у черзі — без кадру; крок не останньої машини — без кадру', () => {
    const p = createParty(42);
    const m1 = { type: 'intercept_move', from: { x: 8, y: 4 }, to: { x: 7, y: 4 }, minute: 1 } as GeoEvent;
    const m2 = { type: 'intercept_move', from: { x: 7, y: 4 }, to: { x: 6, y: 4 }, minute: 1 } as GeoEvent;
    p.geo.log.push(m1, m2);
    const [a] = geoEventAnims(p, m1, []);
    expect(a.kind === 'gtrail' && a.fly).toEqual({ fighter: p.intercept.fighters[0].id, from: 0 });
    expect(geoEventAnims(p, m2, [a])).toEqual([]);
    // дві машини: подія має поле fighter; хвіст — машини, що рухалась останньою
    addFighter(p.intercept, p.geo, 'east');
    const f1 = { ...m1, fighter: 1, minute: 2 } as GeoEvent;
    const f2 = { ...m2, fighter: 2, minute: 2 } as GeoEvent;
    p.geo.log.push(f1, f2);
    expect(geoEventAnims(p, f1, [])).toEqual([]);
    const [b] = geoEventAnims(p, f2, []);
    expect(b.kind === 'gtrail' && b.fly?.fighter).toBe(2);
  });

  it('спокійна копія спалаху — кільце на місці без іскор; quietFx — так само', () => {
    const a = started(makeGeoFxAnim('downed', { x: 2, y: 2 }));
    const arcs = (x: Anim): number => {
      const m = mockCtx();
      drawAnimFrame(m.ctx, x, 100, CELL, 0);
      return m.calls.filter((c) => c.m === 'arc').length;
    };
    expect(arcs(a)).toBe(9); // кільце + 8 іскор
    expect(arcs(started(calmAnim(a)))).toBe(1);
    expect(arcs(started(quietFx(a)))).toBe(1);
    const land = mockCtx();
    drawAnimFrame(land.ctx, started(makeGeoFxAnim('landed', { x: 2, y: 2 })), 100, CELL, 0);
    expect(land.calls.filter((c) => c.m === 'ellipse')).toHaveLength(2); // два кільця посадки
  });
});

describe('п59.4: політ у черзі', () => {
  it('машина, чий політ чекає в черзі, — на старті польоту; активний кадр не рахується', () => {
    const pts = [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ];
    const fly = makeGeoTrailAnim(pts, { fighter: 1, from: { x: 2, y: 1 } });
    expect(pendingFlyStarts([makeGeoFxAnim('downed', { x: 0, y: 0 }), fly])).toEqual(new Map([[1, { x: 2, y: 1 }]]));
    expect(pendingFlyStarts([fly])).toEqual(new Map());
    // #1050: кут на старті — за першим відрізком кадру; другий кадр тієї ж машини не перебиває перший
    const back = makeGeoTrailAnim(
      [
        { x: 4, y: 2 },
        { x: 3, y: 2 },
      ],
      { fighter: 1, from: { x: 4, y: 2 } }
    );
    const heads = pendingFlyHeadings([makeGeoFxAnim('downed', { x: 0, y: 0 }), fly, back]);
    expect(heads.size).toBe(1);
    expect(heads.get(1)).toBeCloseTo(Math.PI / 2);
  });
});

describe('#1015: політ за станом, без повтору після повернення', () => {
  const ev = (e: unknown): GeoEvent => e as GeoEvent;

  it('повернення в ангар — дорога додому від останньої точки погоні; давнішу погоню не бере', () => {
    const p = createParty(42);
    const home = { x: 8, y: 4 };
    const old = ev({ type: 'intercept_move', from: { x: 1, y: 1 }, to: { x: 2, y: 2 }, minute: 1 });
    const back0 = ev({ type: 'fighter_returned', pos: home, minute: 2 });
    p.geo.log.push(old, back0);
    expect(geoEventAnims(p, back0, [])[0]).toMatchObject({ kind: 'gtrail', points: [{ x: 2, y: 2 }, home] });
    const engage = ev({ type: 'intercept_engage', probeId: 'u1', pos: { x: 5, y: 1 }, minute: 3 });
    const back1 = ev({ type: 'fighter_returned', pos: home, minute: 4 });
    p.geo.log.push(engage, back1);
    const [a] = geoEventAnims(p, back1, []);
    expect(a).toMatchObject({ kind: 'gtrail', points: [{ x: 5, y: 1 }, home], fly: { fighter: p.intercept.fighters[0].id, from: 0 } });
    const back2 = ev({ type: 'fighter_returned', pos: home, minute: 5 }); // без погоні після попереднього повернення
    p.geo.log.push(back2);
    expect(geoEventAnims(p, back2, [])).toEqual([]);
  });

  it('дорога додому через шов мапи — найкоротшим шляхом (світ замкнений по X); дві машини — кожна свою', () => {
    const p = createParty(42);
    const home = p.geo.base;
    const nearSeam = { x: home.x + 8 < 16 ? home.x + 9 : home.x - 9, y: home.y };
    const m = ev({ type: 'intercept_move', from: nearSeam, to: nearSeam, minute: 1 });
    const back = ev({ type: 'fighter_returned', pos: home, minute: 2 });
    p.geo.log.push(m, back);
    const [a] = geoEventAnims(p, back, []);
    const start = a.kind === 'gtrail' ? a.points[0] : undefined;
    expect(Math.abs(start!.x - home.x)).toBeLessThanOrEqual(8);
    addFighter(p.intercept, p.geo, 'east');
    const m1 = ev({ type: 'intercept_move', from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, minute: 3, fighter: 1 });
    const m2 = ev({ type: 'intercept_move', from: { x: 5, y: 5 }, to: { x: 6, y: 5 }, minute: 3, fighter: 2 });
    const b1 = ev({ type: 'fighter_returned', pos: home, minute: 4, fighter: 1 });
    p.geo.log.push(m1, m2, b1);
    expect(geoEventAnims(p, b1, [])[0]).toMatchObject({ points: [{ x: 2, y: 1 }, home], fly: { fighter: 1 } });
    const stale = staleGeoAnims(p, b1)!;
    const own = makeGeoTrailAnim(
      [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
      { fighter: 1, from: { x: 1, y: 1 } }
    );
    const other = makeGeoTrailAnim(
      [
        { x: 5, y: 5 },
        { x: 6, y: 5 },
      ],
      { fighter: 2, from: { x: 5, y: 5 } }
    );
    expect([own, other].filter((x) => !stale(x))).toEqual([other]);
  });

  it('крок машини знімає скан-радар з черги; повернення — політ цієї машини, що ще чекає', () => {
    const p = createParty(42);
    const id = p.intercept.fighters[0].id;
    const fly = makeGeoTrailAnim(
      [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
      { fighter: id, from: { x: 1, y: 1 } }
    );
    const other = makeGeoTrailAnim(
      [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
      { fighter: id + 1, from: { x: 1, y: 1 } }
    );
    const scan = makeGeoScanAnim(0, 0, 10);
    const move = staleGeoAnims(p, ev({ type: 'intercept_move', from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, minute: 1 }))!;
    expect([scan, fly].filter((a) => !move(a))).toEqual([fly]);
    const back = staleGeoAnims(p, ev({ type: 'fighter_returned', pos: { x: 8, y: 4 }, minute: 2 }))!;
    expect([scan, fly, other].filter((a) => !back(a))).toEqual([scan, other]);
    expect(staleGeoAnims(p, ev({ type: 'day', day: 2, minute: 3 }))).toBeNull();
  });

  it('AnimEngine.drop — прибирає й активний кадр; наступний стартує на своєму кадрі', () => {
    const frames: ((now: number) => void)[] = [];
    const e = new AnimEngine({ schedule: (cb) => frames.push(cb), cancel: () => undefined, draw: () => undefined });
    const scan = makeGeoScanAnim(0, 0, 10);
    const fx = makeGeoFxAnim('downed', { x: 1, y: 1 });
    e.push(scan, fx);
    frames.shift()!(0);
    expect(e.active()).toBe(scan);
    e.drop((a) => a.kind === 'gscan');
    expect(e.active()).toBe(fx);
    frames.shift()!(100);
    expect(fx.start).toBe(100);
  });
});
