// src/render.aim.test.ts
// п21.6 (ADR-0180): кадри пострілу вгору / вниз атласа бійців — вибір кадру (стовпці 5 і 6) за
// крутим кутом до цілі, якір дула кадру й віддача вздовж кадру; вигляди без кадрів (гончак, турель) —
// бічний кадр і промінь з центру бійця, як у Т.218 (ADR-0171). Т.226 (ADR-0184): кадри голема й ока.
// Т.704 (ADR-0347): кут до цілі кроками по 22,5° і пози з units-aim.webp. Атлас — мок, завантажений синхронно.
// Т.709 (ADR-0349): рівно вгору й рівно вниз — кадри зі спини й обличчям з units-poses.webp.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ATLAS_AIM_COL,
  ATLAS_FRAME,
  ATLAS_POSE_COL,
  ATLAS_ROW,
  MUZZLE_AIM,
  MUZZLE_ANCHOR,
  drawAnimFrame,
  drawUnitSprite,
  hasAimFrames,
  initPixelSprites,
  initUnitAtlas,
  muzzlePoint,
  turretMuzzle,
  type MakeOffscreen,
  type UnitSpriteView,
} from './render';
import { TRACER_MS, UNIT_DRAW, UNIT_TORSO_DY, animT, makeTracerAnim, recoilPx, tracerShare, unitFrameOrigin } from './core/render-core';
import { AIM_FRAME, AIM_PAD, AIM_ROWS, aimStep, initUnitAim } from './unit-aim';
import aimJson from '../scripts/assets/aim-t704-report.json';
import posesJson from '../scripts/assets/poses-t709-report.json';
import operative from '../scripts/assets/operative-t714-report.json';
import report from '../scripts/assets/aim-t224-report.json';
import p63 from '../scripts/assets/p63-t617-report.json';
import p70 from '../scripts/assets/p70-t669-report.json';

const aimReport: Record<string, { row: number; ready: boolean; muzzle: number[][]; tilt: number[] }> = aimJson;
type PoseView = { muzzle: number[]; tilt: number | null; head: number; box: number[] };
const posesReport: Record<string, { row: number; stand: number; back: PoseView; front: PoseView }> = posesJson;
// моки завантаження: лише аркуш довернутих поз (аркуш спини й обличчя ще вантажиться) або обидва
const onlyAim =
  (aim: CanvasImageSource) =>
  (url: string, onLoad: (img: CanvasImageSource) => void): void => {
    if (!url.includes('units-poses')) onLoad(aim);
  };

type Call = { m: string; args: unknown[] };
const atlasImg = { width: 672, height: 480 } as unknown as CanvasImageSource;
const make: MakeOffscreen = (w, h) =>
  ({ width: w, height: h, getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }) }) as never;

function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) => (typeof p === 'string' ? (...args: unknown[]) => void calls.push({ m: p, args }) : undefined),
      set: () => true,
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

// джерело кадру атласа: [стовпець, ряд] і місце на полі [x, y]
const atlasCell = (calls: Call[]): { col: number; row: number; x: number; y: number } => {
  const d = calls.find((c) => c.m === 'drawImage' && c.args[0] === atlasImg)!.args as number[];
  return { col: d[1]! / ATLAS_FRAME, row: d[2]! / ATLAS_FRAME, x: d[5]!, y: d[6]! };
};

const ctxCalls = (v: Partial<UnitSpriteView>): Call[] => {
  const c = ctxRec();
  drawUnitSprite(c.ctx, view(v));
  return c.calls;
};

const view = (over: Partial<UnitSpriteView>): UnitSpriteView => ({
  side: 'player',
  cx: 120,
  cy: 120,
  r: 8,
  hp: 10,
  maxHp: 10,
  selected: false,
  overwatch: false,
  ring: '#00e5ff',
  pose: 'fire',
  ...over,
});

beforeEach(() => {
  initPixelSprites(make);
  initUnitAtlas((_url, onLoad) => onLoad(atlasImg));
});

describe('п21.6, Т.704: кут до цілі і вигляди з кадрами', () => {
  it('Т.704: aimStep — кроки по 22,5° незалежно від боку; та сама клітинка — 0', () => {
    const o = { x: 10, y: 10 };
    const step = (dx: number, dy: number): number => aimStep(o, { x: 10 + dx, y: 10 + dy });
    expect([step(0, -3), step(1, -3), step(3, -3), step(5, -2), step(5, -1), step(5, 0)]).toEqual([4, 3, 2, 1, 1, 0]);
    expect([step(0, 3), step(-1, 3), step(-3, 3), step(-5, 2), step(-5, 0), step(0, 0)]).toEqual([-4, -3, -2, -1, 0, 0]);
    expect(step(9, -1)).toBe(0); // ≈ 6° — ще вбік
  });
  it('кадри є в оперативника, демона, голема й ока (Т.226); гончак (удар упритул) — без них', () => {
    expect(hasAimFrames('player')).toBe(true);
    expect(hasAimFrames('alien')).toBe(true);
    expect(hasAimFrames('alien', 'demon')).toBe(true);
    expect(hasAimFrames('alien', 'golem')).toBe(true);
    expect(hasAimFrames('alien', 'eye')).toBe(true);
    expect(hasAimFrames('alien', 'hound')).toBe(false);
  });
  it('якорі MUZZLE_AIM — зі звіту конвертера; гончак — без якоря', () => {
    expect(MUZZLE_AIM.player).toEqual({ up: report.soldier!.up.muzzle, down: report.soldier!.down.muzzle });
    expect(MUZZLE_AIM.alien).toEqual({ up: report.demon!.up.muzzle, down: report.demon!.down.muzzle });
    expect(MUZZLE_AIM.golem).toEqual({ up: report.golem!.up.muzzle, down: report.golem!.down.muzzle });
    expect(MUZZLE_AIM.eye).toEqual({ up: report.eye!.up.muzzle, down: report.eye!.down.muzzle });
    expect(MUZZLE_AIM.hound).toBeUndefined();
    // п63.4 (Т.617, аудит PR #1068): Мерехтун — якорі зі звіту `p63-t617-report.json`
    expect(MUZZLE_AIM.blinker).toEqual({ up: p63.blinker.aim.up.muzzle, down: p63.blinker.aim.down.muzzle });
    expect(MUZZLE_ANCHOR.blinker).toEqual(p63.blinker.muzzle);
    // п70.4 (Т.669): Ткач — якорі зі звіту `p70-t669-report.json`
    expect(MUZZLE_AIM.weaver).toEqual({ up: p70.weaver.aim.up.muzzle, down: p70.weaver.aim.down.muzzle });
    expect(MUZZLE_ANCHOR.weaver).toEqual(p70.weaver.muzzle);
    // голем у «стій» тримає гармату перед собою — дуло кадру попереду колонки ступнів на чверть ширини «стій» (Т.226, FRONT_FROM_FEET конвертера)
    const golemFront = Math.round(report.golem!.anchorX - (report.golem!.idleBox[2]! - report.golem!.idleBox[0]!) / 4);
    expect(MUZZLE_AIM.golem!.up.x).toBeLessThan(golemFront);
    expect(MUZZLE_AIM.golem!.down.x).toBeLessThan(golemFront);
    expect(MUZZLE_AIM.eye!.up.x).toBeLessThan(report.eye!.idleBox[0]!);
    expect(MUZZLE_AIM.eye!.down.x).toBeLessThan(report.eye!.idleBox[0]!);
    // дуло — за переднім краєм «стій» у бік погляду (аудит PR #543: якір на носку чобота лежав під корпусом)
    expect(MUZZLE_AIM.player!.up.x).toBeGreaterThan(report.soldier!.idleBox[2]!);
    expect(MUZZLE_AIM.alien!.up.x).toBeLessThan(report.demon!.idleBox[0]!);
    // п31.5 (Т.330; 214 (б), 218 (б)): ствол «униз» майже вертикальний — дуло попереду колонки ступнів і в нижній чверті «стій»
    // (STEEP_DOWN конвертера)
    for (const [k, r, f] of [
      ['player', report.soldier!, 1],
      ['alien', report.demon!, -1],
    ] as const) {
      expect(f * MUZZLE_AIM[k]!.down.x).toBeGreaterThan(f * r.anchorX);
      expect(MUZZLE_AIM[k]!.down.y).toBeGreaterThanOrEqual(r.idleBox[3]! - Math.floor((r.idleBox[3]! - r.idleBox[1]!) / 4));
    }
    // ствол угору — вище, униз — нижче за бічний якір того самого вигляду
    for (const k of ['player', 'alien', 'golem', 'eye'] as const) {
      expect(MUZZLE_AIM[k]!.up.y).toBeLessThan(MUZZLE_ANCHOR[k].y);
      expect(MUZZLE_AIM[k]!.down.y).toBeGreaterThan(MUZZLE_ANCHOR[k].y);
    }
  });
});

describe('п21.6: кадр бійця на полі', () => {
  it('поза «вогонь» з aim — стовпці 5 / 6 свого ряду; без aim — бічний кадр 3', () => {
    const r = (v: Partial<UnitSpriteView>): ReturnType<typeof atlasCell> => {
      const c = ctxRec();
      drawUnitSprite(c.ctx, view(v));
      return atlasCell(c.calls);
    };
    expect(r({ aim: 4 })).toMatchObject({ col: ATLAS_AIM_COL.up, row: 0 });
    expect(r({ aim: -4 })).toMatchObject({ col: ATLAS_AIM_COL.down, row: 0 });
    expect(r({ side: 'alien', aim: 4 })).toMatchObject({ col: 5, row: ATLAS_ROW.demon });
    expect(r({ side: 'alien', kind: 'demon', aim: -4 })).toMatchObject({ col: 6, row: ATLAS_ROW.demon });
    expect(r({ side: 'alien', kind: 'golem', aim: 4 })).toMatchObject({ col: 5, row: ATLAS_ROW.golem });
    expect(r({ side: 'alien', kind: 'eye', aim: -4 })).toMatchObject({ col: 6, row: ATLAS_ROW.eye });
    expect(r({})).toMatchObject({ col: ATLAS_POSE_COL.fire, row: 0 });
  });
  it('вигляд без кадрів і не «вогонь» — aim не діє', () => {
    const r = (v: Partial<UnitSpriteView>): number => {
      const c = ctxRec();
      drawUnitSprite(c.ctx, view(v));
      return atlasCell(c.calls).col;
    };
    expect(r({ side: 'alien', kind: 'hound', aim: 4 })).toBe(ATLAS_POSE_COL.fire);
    expect(r({ side: 'alien', kind: 'hound', aim: -4 })).toBe(ATLAS_POSE_COL.fire);
    expect(r({ pose: undefined, aim: 4 })).toBe(ATLAS_POSE_COL.idle);
    expect(r({ pose: 'death', aim: 4 })).toBe(ATLAS_POSE_COL.death);
  });
  it('віддача кадру угору — фігура осідає вниз, униз — підскакує; бічна — назад від погляду', () => {
    const o = unitFrameOrigin(120, 120);
    const at = (v: Partial<UnitSpriteView>): { x: number; y: number } => {
      const c = ctxRec();
      drawUnitSprite(c.ctx, view(v));
      const a = atlasCell(c.calls);
      return { x: a.x, y: a.y };
    };
    expect(at({ aim: 4, recoil: 3 })).toEqual({ x: o.x, y: o.y + 3 });
    expect(at({ aim: -4, recoil: 3 })).toEqual({ x: o.x, y: o.y - 3 });
    expect(at({ recoil: 3 })).toEqual({ x: o.x - 3, y: o.y });
    expect(at({ side: 'alien', recoil: 3 })).toEqual({ x: o.x + 3, y: o.y });
  });
});

describe('п21.6: точка дула і трасер на крутому куті', () => {
  it('muzzlePoint з aim — якір кадру в масштабі поля, дзеркало по x, віддача вздовж кадру', () => {
    const o = unitFrameOrigin(120, 120);
    const sc = (v: number): number => Math.round((v * UNIT_DRAW) / ATLAS_FRAME);
    const up = MUZZLE_AIM.player!.up;
    expect(muzzlePoint('player', false, 120, 120, 0, undefined, 4)).toEqual({ x: o.x + sc(up.x), y: o.y + sc(up.y) });
    expect(muzzlePoint('player', true, 120, 120, 0, undefined, 4)).toEqual({ x: o.x + sc(ATLAS_FRAME - up.x), y: o.y + sc(up.y) });
    expect(muzzlePoint('player', false, 120, 120, 3, undefined, 4).y).toBe(o.y + sc(up.y) + 3);
    const dn = MUZZLE_AIM.alien!.down;
    expect(muzzlePoint('alien', false, 120, 120, 3, 'demon', -4)).toEqual({ x: o.x + sc(dn.x), y: o.y + sc(dn.y) - 3 });
    // Т.226: голем — якір свого кадру «угору» і віддача вздовж кадру (фігура осідає)
    const gu = MUZZLE_AIM.golem!.up;
    expect(muzzlePoint('alien', false, 120, 120, 3, 'golem', 4)).toEqual({ x: o.x + sc(gu.x), y: o.y + sc(gu.y) + 3 });
    // гончак без кадрів — бічний якір і бічна віддача, як без aim (аудит PR #543: з віддачею 3 px)
    expect(muzzlePoint('alien', false, 120, 120, 3, 'hound', 4)).toEqual(muzzlePoint('alien', false, 120, 120, 3, 'hound'));
  });
  it('оперативник стріляє круто вгору — промінь з дула кадру «угору» і зі спалахом (не з центру)', () => {
    const a = makeTracerAnim('player', { x: 2, y: 5 }, { x: 2, y: 1 }, false);
    a.start = 0;
    const c = ctxRec();
    drawAnimFrame(c.ctx, a, TRACER_MS * 0.05, 48, 8, 480, 480, { side: 'player', flip: false });
    const rec = recoilPx(animT(a, TRACER_MS * 0.05), tracerShare(a)); // віддача кадру «угору» — униз
    expect(rec).toBeGreaterThan(0);
    const want = muzzlePoint('player', false, 2 * 48 + 24, 5 * 48 + 24, rec, undefined, 4);
    const mv = c.calls.find((x) => x.m === 'moveTo')!.args as number[];
    expect(mv[0]).toBeCloseTo(want.x, 0);
    expect(mv[1]).toBeCloseTo(want.y, 0);
    expect(c.calls.filter((x) => x.m === 'arc').length).toBeGreaterThan(0);
  });
  it('демон стріляє круто вниз (дзеркальний) — з дула кадру «униз»', () => {
    const a = makeTracerAnim('alien', { x: 4, y: 2 }, { x: 5, y: 8 }, false);
    a.start = 0;
    a.calm = true; // без віддачі — точка стала
    const c = ctxRec();
    drawAnimFrame(c.ctx, a, TRACER_MS * 0.05, 48, 8, 480, 480, { side: 'alien', flip: true, kind: 'demon' });
    const want = muzzlePoint('alien', true, 4 * 48 + 24, 2 * 48 + 24, 0, 'demon', -4);
    expect(c.calls.find((x) => x.m === 'moveTo')!.args).toEqual([want.x, want.y]);
  });
  it('око стріляє круто вгору (дзеркальне) — з кінця променя кадру «угору» (Т.226)', () => {
    const a = makeTracerAnim('alien', { x: 2, y: 5 }, { x: 2, y: 1 }, false);
    a.start = 0;
    a.calm = true;
    const c = ctxRec();
    drawAnimFrame(c.ctx, a, TRACER_MS * 0.05, 48, 8, 480, 480, { side: 'alien', flip: true, kind: 'eye' });
    const want = muzzlePoint('alien', true, 2 * 48 + 24, 5 * 48 + 24, 0, 'eye', 4);
    expect(c.calls.find((x) => x.m === 'moveTo')!.args).toEqual([want.x, want.y]);
  });
  it('гончак (без кадрів) на крутому куті — з центру клітинки, без спалаху дула (ADR-0171)', () => {
    const a = makeTracerAnim('alien', { x: 2, y: 5 }, { x: 2, y: 1 }, false);
    a.start = 0;
    const c = ctxRec();
    drawAnimFrame(c.ctx, a, TRACER_MS * 0.05, 48, 8, 480, 480, { side: 'alien', flip: false, kind: 'hound' });
    // п43.5 (Т.430): з корпусу стрільця — UNIT_TORSO_DY над центром клітинки
    expect(c.calls.find((x) => x.m === 'moveTo')!.args).toEqual([2 * 48 + 24, 5 * 48 + 24 - UNIT_TORSO_DY]);
    expect(c.calls.filter((x) => x.m === 'arc')).toHaveLength(0);
  });
});

// Т.704 (ADR-0347): пози, довернуті до цілі, — аркуш units-aim.webp
describe('Т.704: довернуті пози', () => {
  const poses = { poses: true } as unknown as CanvasImageSource;
  const calls = (v: Partial<UnitSpriteView>): { img: unknown; sx: number; sy: number; size: number; x: number; w: number }[] => {
    const c = ctxRec();
    drawUnitSprite(c.ctx, view(v));
    return c.calls
      .filter((q) => q.m === 'drawImage')
      .map((q) => q.args as [unknown, ...number[]])
      .map(([img, sx, sy, size, , x, , w]) => ({ img, sx: sx!, sy: sy!, size: size!, x: x!, w: w! }));
  };
  beforeEach(() => initUnitAim(onlyAim(poses)));
  afterEach(() => initUnitAim(() => undefined));

  it('ряди й точки дула — зі звіту конвертера; ствол угору вищий за бічний, униз — нижчий', () => {
    const keys = Object.keys(AIM_ROWS) as (keyof typeof AIM_ROWS)[];
    expect(keys.sort()).toEqual(Object.keys(aimReport).sort());
    for (const k of keys) {
      const { row, ready, muzzle } = aimReport[k]!;
      const p = posesReport[k];
      expect(AIM_ROWS[k], k).toEqual({ row, ready, muzzle, ...(p && { poses: { back: p.back.muzzle, front: p.front.muzzle } }) });
      expect(muzzle, k).toHaveLength(9);
      expect(muzzle[4], k).toEqual([MUZZLE_ANCHOR[k].x, MUZZLE_ANCHOR[k].y]);
      if (k !== 'queen') expect(muzzle[8]![1], k).toBeLessThan(muzzle[4]![1]!);
      if (k !== 'swarm') expect(muzzle[0]![1], k).toBeGreaterThan(muzzle[4]![1]!);
    }
  });
  it('нахил ствола росте з кроком; боєць по діагоналі — у межах 3° від цілі, вгору — не менше 65° в усіх, крім матки й Вартового', () => {
    for (const [k, r] of Object.entries(aimReport)) {
      for (let i = 1; i < 9; i++) expect(r.tilt[i], k).toBeGreaterThanOrEqual(r.tilt[i - 1]!);
      if (k !== 'queen') expect(r.tilt[8], k).toBeGreaterThanOrEqual(k === 'warden' ? 50 : 65);
    }
    expect(Math.abs(aimReport.player!.tilt[2]! + 45)).toBeLessThanOrEqual(3);
    expect(Math.abs(aimReport.player!.tilt[6]! - 45)).toBeLessThanOrEqual(3);
  });
  it('постріл — стовпець крок + 4, стоячи — ще + 9; кадр 128 з полем 16 — той самий масштаб, що в атласа', () => {
    const [f] = calls({ aim: 2 });
    expect(f).toMatchObject({ img: poses, sx: 6 * AIM_FRAME, sy: 0, size: AIM_FRAME });
    expect(f!.w).toBeCloseTo((AIM_FRAME * UNIT_DRAW) / ATLAS_FRAME);
    expect(f!.x).toBeCloseTo(unitFrameOrigin(120, 120).x - (AIM_PAD * UNIT_DRAW) / ATLAS_FRAME);
    expect(calls({ aim: -4, pose: undefined })[0]).toMatchObject({ img: poses, sx: 9 * AIM_FRAME, sy: 0 });
    expect(calls({ side: 'alien', kind: 'weaver', aim: 4 })[0]).toMatchObject({ img: poses, sx: 8 * AIM_FRAME, sy: 12 * AIM_FRAME });
  });
  it('кадр атласа — ціль збоку, хода, смерть, без зброї в руках стоячи, гончак, цивільний', () => {
    const atlas: Partial<UnitSpriteView>[] = [
      { aim: 0 },
      { aim: 3, pose: undefined, step: 1 },
      { aim: 3, pose: 'death' },
      { aim: 3, pose: undefined, side: 'alien', kind: 'warden' },
      { aim: 3, side: 'alien', kind: 'hound' },
      { aim: 3, pose: undefined, figure: 'civilian' },
    ];
    for (const v of atlas) expect(calls(v)[0]?.img, JSON.stringify(v)).toBe(atlasImg);
  });
  it('ключі поз — ті самі вигляди, що мають кадри пострілу під кутом; без аркуша діагональ — кадр атласа', () => {
    expect(Object.keys(AIM_ROWS).sort()).toEqual(Object.keys(MUZZLE_AIM).sort());
    initUnitAim(() => undefined);
    expect(calls({ aim: 2 })[0]).toMatchObject({ img: atlasImg, sx: ATLAS_AIM_COL.up * ATLAS_FRAME });
    expect(calls({ aim: -2 })[0]).toMatchObject({ img: atlasImg, sx: ATLAS_AIM_COL.down * ATLAS_FRAME });
    expect(calls({ aim: 1 })[0]).toMatchObject({ img: atlasImg, sx: ATLAS_POSE_COL.fire * ATLAS_FRAME });
  });
  it('Вартовий без пози «наготові» стріляє з дула довернутого кадру', () => {
    const o = unitFrameOrigin(120, 120);
    const [mx, my] = aimReport.warden!.muzzle[7]!;
    const sc = (v: number): number => Math.round((v * UNIT_DRAW) / ATLAS_FRAME);
    expect(muzzlePoint('alien', false, 120, 120, 0, 'warden', 3)).toEqual({ x: o.x + sc(mx!), y: o.y + sc(my!) });
  });
  it('дуло — з довернутого кадру, дзеркало по x; віддача вздовж ствола', () => {
    const o = unitFrameOrigin(120, 120);
    const sc = (v: number): number => Math.round((v * UNIT_DRAW) / ATLAS_FRAME);
    const [mx, my] = aimReport.player!.muzzle[6]!;
    expect(muzzlePoint('player', false, 120, 120, 0, undefined, 2)).toEqual({ x: o.x + sc(mx!), y: o.y + sc(my!) });
    expect(muzzlePoint('player', true, 120, 120, 0, undefined, 2).x).toBe(o.x + sc(ATLAS_FRAME - mx!));
    expect(muzzlePoint('player', false, 120, 120, 3, undefined, 2)).toEqual({ x: o.x + sc(mx!) - 2, y: o.y + sc(my!) + 2 });
  });
  it('число HP — ліворуч, коли зброю піднято праворуч: під знаком дозору чи наміру; двом намірам — на місці', () => {
    const hp = (v: Partial<UnitSpriteView>): { left: boolean; y: number } => {
      const c = ctxRec();
      drawUnitSprite(c.ctx, view({ pose: undefined, ...v }));
      const [, x, y] = c.calls.find((q) => q.m === 'fillText')!.args as [string, number, number];
      return { left: x < 120, y };
    };
    const right = { left: false, y: 99 };
    const alien = { aim: 2, side: 'alien', flip: true } as const;
    expect(hp({ aim: 0 })).toEqual(right);
    expect(hp({ aim: 1 })).toEqual(right);
    expect(hp({ aim: 2 })).toEqual({ left: true, y: 99 });
    expect(hp({ aim: 2, overwatch: true })).toEqual({ left: true, y: 117 });
    expect(hp({ aim: 2, flip: true, overwatch: true })).toEqual(right);
    expect(hp({ aim: -4 })).toEqual(right);
    expect(hp(alien)).toEqual({ left: true, y: 99 });
    expect(hp({ ...alien, intent: ['watch'] })).toEqual({ left: true, y: 117 });
    expect(hp({ ...alien, intent: ['retreat', 'watch'] })).toEqual(right);
    expect(hp({ ...alien, kind: 'warden' })).toEqual(right);
    expect(hp({ aim: 2, figure: 'civilian' })).toEqual(right);
    // ствол турелі довший — уже з першого кроку; загибла ствола не піднімає
    expect(hp({ aim: 1, turret: true })).toEqual({ left: true, y: 99 });
    expect(hp({ aim: 2, turret: true, hp: 0 })).toEqual(right);
    expect(hp({ aim: 2, hp: 0 })).toEqual({ left: true, y: 99 }); // загиблий до кадру смерті стоїть, як стояв
    initUnitAim(() => undefined); // аркуша ще немає — зброя стоячи не піднята
    expect(hp({ aim: 2 })).toEqual(right);
  });
  it('«Оберіг» вирівнювання не міняє: число HP — у своїй плашці, його число — після нього', () => {
    const drawn: string[] = [];
    const state: Record<string, unknown> = { textAlign: 'left', globalAlpha: 1 };
    const ctx = new Proxy(state, {
      get: (t, p) =>
        typeof p === 'string' && p in t ? t[p] : (...args: unknown[]) => void (p === 'fillText' && drawn.push(`${args[0]} ${t.textAlign}`)),
      set: (t, p, v) => ((t[p as string] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    drawUnitSprite(ctx, view({ pose: undefined, ward: 3 }));
    expect(drawn).toEqual(['10 left', '◈3 left']);
    drawUnitSprite(ctx, view({ ward: 3 })); // у пострілі числа HP немає, а стан однаково чистий
    expect(state.textAlign).toBe('left');
  });
  it('турель: дуло повертається навколо кріплення ствола, довжина та сама; збоку — точка, як була', () => {
    expect(turretMuzzle(false, 120, 120)).toEqual({ x: 146, y: 114 });
    const up = turretMuzzle(false, 120, 120, 0, 4);
    const down = turretMuzzle(false, 120, 120, 0, -4);
    expect(up.x).toBe(down.x);
    expect(up.y).toBeLessThan(114);
    expect(down.y).toBeGreaterThan(114);
    const r = turretMuzzle(false, 120, 120, 0, 2);
    const l = turretMuzzle(true, 120, 120, 0, 2);
    expect(Math.abs(r.x - 120 - (120 - l.x))).toBeLessThanOrEqual(1);
    expect(turretMuzzle(false, 120, 120, 3, 4).y).toBe(up.y + 3);
  });
});

// Т.709 (п74.2, ADR-0349): спина й обличчя — аркуш units-poses.webp, лише кроки 4 і −4
describe('Т.709: зі спини й обличчям', () => {
  const aim = { aim: true } as unknown as CanvasImageSource;
  const poses = { poses: true } as unknown as CanvasImageSource;
  const both = (url: string, onLoad: (img: CanvasImageSource) => void): void => onLoad(url.includes('units-poses') ? poses : aim);
  const draws = (v: Partial<UnitSpriteView>): unknown[][] => {
    const c = ctxRec();
    drawUnitSprite(c.ctx, view(v));
    return c.calls.filter((q) => q.m === 'drawImage').map((q) => q.args);
  };
  const src = (v: Partial<UnitSpriteView>): unknown[] => draws(v)[0]!.slice(0, 5);
  const cellOf = (col: number, row: number): unknown[] => [poses, col * AIM_FRAME, row * AIM_FRAME, AIM_FRAME, AIM_FRAME];
  beforeEach(() => initUnitAim(both));
  afterEach(() => initUnitAim(() => undefined));

  it('угорі — спина, внизу — обличчя; «постріл» — сусідній стовпець; ряд вигляду', () => {
    const demon = { side: 'alien', kind: 'demon' } as const;
    expect(src({ aim: 4, pose: undefined })).toEqual(cellOf(0, 0));
    expect(src({ aim: 4 })).toEqual(cellOf(1, 0));
    expect(src({ aim: -4, pose: undefined })).toEqual(cellOf(2, 0));
    expect(src({ aim: -4 })).toEqual(cellOf(3, 0));
    expect(src({ ...demon, aim: 4 })).toEqual(cellOf(1, 1));
    expect(src({ ...demon, aim: -4, pose: undefined })).toEqual(cellOf(2, 1));
  });
  it('решта кроків, хода, смерть і вигляди без малюнків — кадри, як до ADR-0349', () => {
    for (const s of [-3, -2, -1, 1, 2, 3] as const) expect(src({ aim: s })[0], `крок ${s}`).toBe(aim);
    expect(src({ aim: 0 })[0]).toBe(atlasImg);
    expect(src({ aim: 4, pose: undefined, step: 1 })[0]).toBe(atlasImg);
    expect(src({ aim: 4, pose: 'death' })[0]).toBe(atlasImg);
    expect(src({ aim: 4, side: 'alien', kind: 'eye' })[0]).toBe(aim);
    expect(src({ aim: 4, side: 'alien', kind: 'hound' })[0]).toBe(atlasImg);
    expect(src({ aim: 4, pose: undefined, figure: 'civilian' })[0]).toBe(atlasImg);
  });
  it('аркуш ще вантажиться — довернутий кадр і його дуло; є лише він — спина вже з нього', () => {
    const shot = (): { x: number; y: number } => muzzlePoint('player', false, 120, 120, 0, undefined, 4);
    const posed = shot();
    initUnitAim(onlyAim(aim));
    expect(src({ aim: 4 })).toEqual([aim, 8 * AIM_FRAME, 0, AIM_FRAME, AIM_FRAME]);
    expect(shot()).not.toEqual(posed);
    initUnitAim((url, onLoad) => {
      if (url.includes('units-poses')) onLoad(poses);
    });
    expect(src({ aim: 4 })).toEqual(cellOf(1, 0));
    expect(shot()).toEqual(posed);
    expect(src({ aim: 3 })[0]).toBe(atlasImg);
  });
  it('промінь — з дула кадру, дзеркало по x; віддача — рівно вниз чи вгору', () => {
    const o = unitFrameOrigin(120, 120);
    const sc = (v: number): number => Math.round((v * UNIT_DRAW) / ATLAS_FRAME);
    const [bx, by] = posesReport.player!.back.muzzle;
    const [fx, fy] = posesReport.alien!.front.muzzle;
    expect(muzzlePoint('player', false, 120, 120, 0, undefined, 4)).toEqual({ x: o.x + sc(bx!), y: o.y + sc(by!) });
    expect(muzzlePoint('player', true, 120, 120, 0, undefined, 4).x).toBe(o.x + sc(ATLAS_FRAME - bx!));
    expect(muzzlePoint('player', false, 120, 120, 3, undefined, 4)).toEqual({ x: o.x + sc(bx!), y: o.y + sc(by!) + 3 });
    expect(muzzlePoint('alien', false, 120, 120, 3, 'demon', -4)).toEqual({ x: o.x + sc(fx!), y: o.y + sc(fy!) - 3 });
  });
  it('дихання, спалах і відсмик влучання, прозорість привида — і на нових кадрах', () => {
    const lit = draws({ aim: 4, pose: undefined, flash: 0.5 });
    expect(lit).toHaveLength(2); // кадр і він же у «lighter»
    expect(lit[1]).toEqual(lit[0]);
    const c = ctxRec();
    drawUnitSprite(c.ctx, view({ aim: -4, pose: undefined, breath: 1 }));
    expect(c.calls.filter((q) => q.m === 'scale')).toHaveLength(1);
    const s = ctxRec();
    drawUnitSprite(s.ctx, view({ aim: 4, pose: undefined, shift: { dx: 3, dy: -2 } }));
    expect(s.calls.find((q) => q.m === 'translate')!.args).toEqual([3, -2]);
    const alphas = (sheet: typeof both): unknown[] => {
      initUnitAim(sheet);
      const state: Record<string, unknown> = { globalAlpha: 1 };
      const seen: unknown[] = [];
      const ctx = new Proxy(state, {
        get: (t, p) =>
          typeof p === 'string' && p in t ? t[p] : (...args: unknown[]) => void (p === 'drawImage' && seen.push([args[0], t.globalAlpha])),
        set: (t, p, v) => ((t[p as string] = v), true),
      }) as unknown as CanvasRenderingContext2D;
      drawUnitSprite(ctx, view({ side: 'alien', kind: 'shadow', aim: 4, pose: undefined }));
      return seen;
    };
    const [[, faded]] = alphas(onlyAim(aim)) as [[unknown, number]];
    expect(alphas(both)).toEqual([[poses, faded]]);
    expect(faded).toBeLessThan(1);
  });
  it('матка, Вартовий і Аватар з малюнками стоять по-новому лише на кроках 4 і −4, і число HP тоді не накриває зброї', () => {
    const rows = AIM_ROWS as Record<string, { poses?: unknown }>;
    const hpLeft = (v: Partial<UnitSpriteView>): boolean => {
      const c = ctxRec();
      drawUnitSprite(c.ctx, view({ pose: undefined, ...v }));
      return (c.calls.find((q) => q.m === 'fillText')!.args[1] as number) < 120;
    };
    for (const kind of ['queen', 'warden', 'avatar'] as const) {
      const boss = { side: 'alien', kind, flip: true, pose: undefined } as const;
      const was = rows[kind]!.poses;
      try {
        delete rows[kind]!.poses; // без малюнків — бічний кадр, число праворуч
        expect(src({ ...boss, aim: 4 })[0], kind).toBe(atlasImg);
        expect(hpLeft({ ...boss, aim: 4 }), kind).toBe(false);
        rows[kind]!.poses = { back: [1, 1], front: [1, 1] };
        expect(src({ ...boss, aim: 4 }), kind).toEqual(cellOf(0, AIM_ROWS[kind]!.row));
        expect(src({ ...boss, aim: -4 }), kind).toEqual(cellOf(2, AIM_ROWS[kind]!.row));
        expect(src({ ...boss, aim: 3 })[0], kind).toBe(atlasImg);
        expect(hpLeft({ ...boss, aim: 4 }), kind).toBe(true);
        expect(hpLeft({ ...boss, aim: 4, flip: false }), kind).toBe(false);
        expect(hpLeft({ ...boss, aim: 3 }), kind).toBe(false);
        expect(hpLeft({ ...boss, aim: -4 }), kind).toBe(false);
      } finally {
        if (was === undefined) delete rows[kind]!.poses;
        else rows[kind]!.poses = was;
      }
    }
  });
  it('звіт конвертера: ряд — той самий, що в AIM_ROWS; зріст і ступні — як у кадру «стій»; ствол — до 15° від вертикалі', () => {
    // вигляди з малюнками — усі 11 з ADR-0349 п. 2
    const looks = ['player', 'alien', 'golem', 'shadow', 'caster', 'queen', 'warden', 'avatar', 'cultist', 'blinker', 'weaver'];
    expect(Object.keys(posesReport)).toEqual(looks);
    for (const [k, r] of Object.entries(posesReport)) {
      expect(r.row, k).toBe(AIM_ROWS[k as keyof typeof AIM_ROWS]!.row);
      // null — круглий спалах, без напрямку; обличчям — допуск ADR-0349 п. 11
      for (const v of [r.back, r.front]) if (v.tilt !== null) expect(v.tilt, k).toBeLessThanOrEqual(15);
      for (const v of [r.back, r.front]) expect(Math.abs(v.head - r.stand), k).toBeLessThanOrEqual(1); // маківка — як у «стій»
      expect(r.back.muzzle[1], k).toBeLessThan(r.front.muzzle[1]!);
      expect([r.back.box[3], r.front.box[3]], k).toEqual([93, 93]); // перший рядок під ногами — ATLAS_FEET_ROW
    }
    // зброя — з рідного боку вигляду: оперативник праворуч від середини фігури, ворог ліворуч; промінь Вартового й Аватара —
    // з грудей, посередині
    const mid = (v: PoseView): number => (v.box[0]! + v.box[2]!) / 2;
    for (const [k, r] of Object.entries(posesReport))
      for (const v of [r.back, r.front]) {
        if (k === 'warden' || k === 'avatar') expect(Math.abs(v.muzzle[0]! - mid(v)), k).toBeLessThanOrEqual(2);
        else expect(Math.sign(v.muzzle[0]! - mid(v)), k).toBe(k === 'player' ? 1 : -1);
      }
  });
});

// Т.714 (п74.7, ADR-0350): оперативник навприсядки — аркуш operative-poses.webp
describe('Т.714: навприсядки в укритті', () => {
  const low = { low: true } as unknown as CanvasImageSource;
  const aim = { aim: true } as unknown as CanvasImageSource;
  const poses = { poses: true } as unknown as CanvasImageSource;
  const all = (url: string, onLoad: (img: CanvasImageSource) => void): void =>
    onLoad(url.includes('operative-poses') ? low : url.includes('units-poses') ? poses : aim);
  const src = (v: Partial<UnitSpriteView>): unknown[] => {
    const c = ctxRec();
    drawUnitSprite(c.ctx, view({ pose: undefined, crouch: true, ...v }));
    return c.calls.find((q) => q.m === 'drawImage')!.args;
  };
  const cellOf = (col: number): unknown[] => [low, col * AIM_FRAME, 0, AIM_FRAME, AIM_FRAME];
  beforeEach(() => initUnitAim(all));
  afterEach(() => initUnitAim(() => undefined));

  it('рівно вгорі — спина, рівно внизу — обличчя, решта кроків і без цілі — бік', () => {
    expect(src({ aim: 4 }).slice(0, 5)).toEqual(cellOf(1));
    expect(src({ aim: -4 }).slice(0, 5)).toEqual(cellOf(2));
    for (const s of [-3, -2, -1, 0, 1, 2, 3, undefined] as const) expect(src({ aim: s }).slice(0, 5), `крок ${s}`).toEqual(cellOf(0));
  });
  it('постріл, хода й смерть — чинні кадри; ворог, цивільний і боєць поза укриттям не присідають', () => {
    expect(src({ aim: 4, pose: 'fire' })[0]).toBe(poses);
    expect(src({ aim: 2, pose: 'fire' })[0]).toBe(aim);
    expect(src({ aim: 4, pose: 'death' })[0]).toBe(atlasImg);
    expect(src({ aim: 4, step: 1 })[0]).toBe(atlasImg);
    expect(src({ aim: 4, side: 'alien', kind: 'demon' })[0]).toBe(poses);
    expect(src({ aim: 4, figure: 'civilian' })[0]).toBe(atlasImg);
    expect(src({ aim: 4, crouch: false })[0]).toBe(poses);
  });
  it('кадр лягає на місце кадру «стій»; аркуш ще вантажиться — боєць стоїть, як до Т.714', () => {
    const k = UNIT_DRAW / ATLAS_FRAME;
    const o = unitFrameOrigin(120, 120);
    expect(src({}).slice(5)).toEqual([o.x - AIM_PAD * k, o.y - AIM_PAD * k, AIM_FRAME * k, AIM_FRAME * k]);
    initUnitAim((url, onLoad) => {
      if (!url.includes('operative-poses')) all(url, onLoad);
    });
    expect(src({ aim: 4 })[0]).toBe(poses);
    expect(src({ aim: 0 })[0]).toBe(atlasImg);
  });
  it('число HP: боком навприсядки — праворуч, ствол нижчий; спиною й обличчям ствол угорі праворуч — ліворуч', () => {
    const plate = (v: Partial<UnitSpriteView>): number =>
      ctxCalls({ pose: undefined, aim: 4, ...v }).find((c) => c.m === 'fillText' && c.args[0] === '10')!.args[1] as number;
    for (const aim of [undefined, -3, 0, 2, 3] as const) expect(plate({ crouch: true, aim }), `крок ${aim}`).toBeGreaterThan(120);
    for (const aim of [4, -4] as const) {
      expect(plate({ crouch: true, aim }), `крок ${aim}`).toBeLessThan(120);
      expect(plate({ crouch: true, aim, flip: true }), `крок ${aim}, дзеркало`).toBeGreaterThan(120);
    }
  });
  it('звіт конвертера: ступні — на рядку «стій», боєць нижчий за себе стоячи, але не лежить', () => {
    const [, top, , bottom] = operative.stand;
    for (const k of ['side', 'back', 'front'] as const) {
      const [, t, , b] = operative[k].box;
      expect(Math.abs(b! - bottom!), k).toBeLessThanOrEqual(1);
      const share = (b! - t!) / (bottom! - top!);
      expect(share, k).toBeGreaterThan(0.5);
      expect(share, k).toBeLessThan(0.85);
    }
  });
});

// Т.715 (п74.8, ADR-0351): кидок гранати чи шашки — ряди 1 («замах») і 2 («кинув») того самого аркуша
describe('Т.715: кидок гранати', () => {
  const own = { own: true } as unknown as CanvasImageSource;
  const other = { other: true } as unknown as CanvasImageSource;
  const all = (url: string, onLoad: (img: CanvasImageSource) => void): void => onLoad(url.includes('operative-poses') ? own : other);
  const src = (v: Partial<UnitSpriteView>): unknown[] => {
    const c = ctxRec();
    drawUnitSprite(c.ctx, view({ pose: undefined, toss: 'windup', ...v }));
    return c.calls.find((q) => q.m === 'drawImage')!.args;
  };
  beforeEach(() => initUnitAim(all));
  afterEach(() => initUnitAim(() => undefined));

  it('ціль не далі 34° від вертикалі (кроки ±3 і ±4) — спина чи обличчя, решта — бік; замах — ряд 1, «кинув» — ряд 2', () => {
    for (const [toss, row] of [
      ['windup', 1],
      ['release', 2],
    ] as const)
      for (const [aim, col] of [
        [4, 1],
        [3, 1],
        [2, 0],
        [1, 0],
        [0, 0],
        [undefined, 0],
        [-1, 0],
        [-2, 0],
        [-3, 2],
        [-4, 2],
      ] as const)
        expect(src({ toss, aim }).slice(0, 5), `${toss}, крок ${aim}`).toEqual([
          own,
          col * AIM_FRAME,
          row * AIM_FRAME,
          AIM_FRAME,
          AIM_FRAME,
        ]);
  });
  it('кидок важить більше за «навприсядки»; хода, смерть, ворог, цивільний — свої кадри; без аркуша боєць стоїть', () => {
    expect(src({ crouch: true, aim: 0 })[2]).toBe(AIM_FRAME);
    expect(src({ aim: 0, step: 1 })[0]).toBe(atlasImg);
    expect(src({ aim: 0, pose: 'death' })[0]).toBe(atlasImg);
    expect(src({ aim: 0, side: 'alien', kind: 'demon' })[0]).toBe(atlasImg);
    expect(src({ aim: 0, figure: 'civilian' })[0]).toBe(atlasImg);
    initUnitAim(() => undefined);
    expect(src({ aim: 0 })[0]).toBe(atlasImg);
    const hpX = ctxCalls({ pose: undefined, toss: 'release', aim: 0 }).find((c) => c.m === 'fillText' && c.args[0] === '10')!.args[1];
    expect(hpX, 'і число HP — на своєму місці').toBeGreaterThan(120);
  });
  it('число HP — навпроти руки: замахом боком рука позаду, в решті кадрів — попереду', () => {
    const right = (v: Partial<UnitSpriteView>): boolean =>
      (ctxCalls({ pose: undefined, ...v }).find((c) => c.m === 'fillText' && c.args[0] === '10')!.args[1] as number) > 120;
    for (const aim of [0, 2, -2, 3, 4, -3, -4] as const)
      for (const toss of ['windup', 'release'] as const) {
        const behind = toss === 'windup' && Math.abs(aim) < 3;
        expect(right({ toss, aim }), `${toss}, крок ${aim}`).toBe(behind);
        expect(right({ toss, aim, flip: true }), `${toss}, крок ${aim}, дзеркало`).toBe(!behind);
      }
  });
  it('звіт конвертера: ступні — на рядку «стій», боєць на зріст — як стоячи', () => {
    const [, top, , bottom] = operative.stand;
    for (const k of ['throw-side', 'throw-back', 'throw-front'] as const)
      for (const toss of ['windup', 'release'] as const) {
        const [, t, , b] = operative[k][toss];
        expect(Math.abs(b! - bottom!), `${k} ${toss}`).toBeLessThanOrEqual(1);
        if (k !== 'throw-back' || toss === 'windup') expect(Math.abs(t! - top!), `${k} ${toss}`).toBeLessThanOrEqual(3);
      }
    expect(operative['throw-back'].release[1]).toBeLessThan(top! - 4); // рука вгорі над шоломом
  });
});
