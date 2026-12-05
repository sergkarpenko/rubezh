// п31.2 (ADR-0261 п. 2): палітра канви за темою — «Неон + латунь» байт у байт як до п31.2, «Світанок» і «Латунь
// і пара» — свої кольори ліній, підсвіток, туману й тла; рендер поля бою й мапи бере кольори з обраної теми.
import { afterEach, describe, expect, it } from 'vitest';
import { CANVAS_PALETTES, type CanvasPalette } from './core/canvas-palette';
import { FOG_EDGE, GEO_CELL_A, GEO_CELL_B, GEO_GRID_COLOR, GRID_COLOR, NIGHT_BG, terrainShade, type TerrainCell } from './core/render-core';
import {
  DARK_FOG,
  REACH_FILL,
  REACH_OUTLINE,
  SENSOR_FRAME,
  canvasPalette,
  drawGeoTerrain,
  drawNightTerrain,
  drawAnimFrame,
  drawReachZone,
  initMetroMap,
  initMetroTiles,
  drawSensorFrame,
  setCanvasTheme,
} from './render';
import { drawRegionsLayer, trustColor } from './ui/regions-panel';
import { paintBattleAmbient, paintGeoAmbient } from './ui/ambient';
import { makeGeoPulseAnim } from './core/render-core';
import { createParty } from './core/save';

type Op = { set: string; v: unknown } | { m: string; args: unknown[] };
function seqCtx(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) =>
        typeof p === 'string'
          ? (...args: unknown[]): void => {
              ops.push({ m: p, args });
            }
          : undefined,
      set: (_t, p, v) => {
        ops.push({ set: String(p), v });
        return true;
      },
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}
const styles = (ops: Op[]): unknown[] =>
  ops.flatMap((o) => ('set' in o && (o.set === 'fillStyle' || o.set === 'strokeStyle') ? [o.v] : []));

// поле 3 × 1: видима клітинка, туман біля неї, туман далі — межа зору, край туману, тони терену
const cells: TerrainCell[] = [
  { x: 0, y: 0, blocked: false, visible: true },
  { x: 1, y: 0, blocked: false, visible: false },
  { x: 2, y: 0, blocked: true, visible: false },
];

afterEach(() => setCanvasTheme('neon'));

describe('п31.2: палітра канви за темою', () => {
  it('«Неон + латунь» — кольори як до п31.2 (байт у байт)', () => {
    const n = CANVAS_PALETTES.neon;
    expect(n.bg).toBe('#060a14');
    expect([n.bg, n.grid, n.fogEdge, n.geoCellA, n.geoCellB, n.geoGrid]).toEqual([
      NIGHT_BG,
      GRID_COLOR,
      FOG_EDGE,
      GEO_CELL_A,
      GEO_CELL_B,
      GEO_GRID_COLOR,
    ]);
    expect(n.terrainOpen).toEqual(['#0b1220', '#0d1424', '#0a1120', '#0c1322']);
    expect(n.terrainBlocked).toEqual(['#2b3a55', '#30405e', '#27354e', '#2e3d5a']);
    expect(n.terrainOpenFog).toEqual(['#05080f', '#060a12', '#04070d', '#050911']);
    expect(n.terrainBlockedFog).toEqual(['#1a2233', '#1d2537', '#182030', '#1c2435']);
    expect([n.tileFog, n.fogHatch, n.fogBorder, n.darkFog, n.fogTint]).toEqual([
      'rgba(5,8,15,0.55)',
      'rgba(150,170,190,0.16)',
      'rgba(125,215,255,0.6)',
      DARK_FOG,
      null,
    ]);
    expect([n.zone, n.reachFill, n.reachOutline, n.selectRing, n.owFlash, n.radar]).toEqual([
      'rgba(110,168,255,0.5)',
      REACH_FILL,
      REACH_OUTLINE,
      '#9adfff',
      '#ffb347',
      '#00e5ff',
    ]);
    expect(n.wallPulse).toBe('0,229,255');
    expect([n.radarFrame, n.sensorFrame, n.sweepEdge, n.sweepTrail]).toEqual([
      'rgba(0,229,255,0.25)',
      SENSOR_FRAME,
      'rgba(0,229,255,0.3)',
      'rgba(0,229,255,0.05)',
    ]);
    expect([n.trustHigh, n.trustMid, n.regionOut, n.regionLabelBg, n.regionOutFill, n.regionBorder]).toEqual([
      '#00e5ff',
      '#ffb454',
      '#7d8794',
      'rgba(8, 12, 20, 0.7)',
      'rgba(5, 8, 14, 0.55)',
      'rgba(255, 180, 84, 0.45)',
    ]);
  });

  it('«Світанок» і «Латунь і пара» — кожен колір палітри свій (не неон), форма запису та сама', () => {
    const n = CANVAS_PALETTES.neon;
    for (const id of ['dawn', 'brass'] as const) {
      const p = CANVAS_PALETTES[id];
      for (const k of Object.keys(n) as (keyof CanvasPalette)[]) {
        expect(p[k], id + '.' + k).not.toEqual(n[k]);
        const v = p[k];
        if (typeof v === 'string' && k !== 'wallPulse')
          expect(v.startsWith('#') ? /^#[0-9a-f]{6}$/.test(v) : /^rgba\(/.test(v), id + '.' + k).toBe(true);
      }
    }
  });

  it('без теми — неон; setCanvasTheme ставить палітру теми', () => {
    expect(canvasPalette()).toBe(CANVAS_PALETTES.neon);
    setCanvasTheme('brass');
    expect(canvasPalette()).toBe(CANVAS_PALETTES.brass);
  });

  it('поле бою у фолбеку: тло, тони терену, сітка, край туману, межа зору — кольори теми', () => {
    for (const id of ['neon', 'dawn', 'brass'] as const) {
      setCanvasTheme(id);
      const p = CANVAS_PALETTES[id];
      const s = seqCtx();
      drawNightTerrain(s.ctx, 144, 48, cells, 48, 1, undefined, true);
      const st = styles(s.ops);
      expect(st[0]).toBe(p.bg);
      expect(st).toContain(terrainShade(0, 0, false, true, p));
      expect(st).toContain(terrainShade(2, 0, true, false, p));
      for (const c of [p.grid, p.darkFog, p.fogEdge, p.fogBorder]) expect(st, id).toContain(c);
    }
  });

  it('зона ходу, мапа геосцени й рамка сенсора — кольори теми', () => {
    setCanvasTheme('dawn');
    const p = CANVAS_PALETTES.dawn;
    const s = seqCtx();
    drawReachZone(s.ctx, new Set(['1,0']), { x: 0, y: 0 }, 48);
    drawGeoTerrain(s.ctx, 96, 48, 48);
    drawSensorFrame(s.ctx, { x: 1, y: 0 }, 1, 48, 48);
    const st = styles(s.ops);
    for (const c of [p.reachFill, p.reachOutline, p.bg, p.geoGrid, p.sensorFrame]) expect(st).toContain(c);
    expect(st.some((c) => c === p.geoCellA || c === p.geoCellB)).toBe(true);
  });

  it('з картиною підлоги: туман — знебарвлення, відтінок теми накладанням color, приглушення й штрих теми; неон — без відтінку', () => {
    initMetroMap((_u, onLoad) => onLoad({ width: 1024, height: 1024 } as unknown as CanvasImageSource));
    initMetroTiles((_u, onLoad) => onLoad({ width: 192, height: 48 } as unknown as CanvasImageSource));
    try {
      for (const id of ['neon', 'dawn'] as const) {
        setCanvasTheme(id);
        const p = CANVAS_PALETTES[id];
        const s = seqCtx();
        drawNightTerrain(s.ctx, 144, 48, cells, 48);
        const sets = s.ops.flatMap((o) => ('set' in o ? [o.v] : []));
        const grey = sets.indexOf('#808080');
        const tint = sets.indexOf('color');
        const fog = sets.indexOf(p.tileFog);
        expect(grey).toBeGreaterThan(-1);
        expect(fog).toBeGreaterThan(grey);
        expect(sets).toContain(p.fogHatch);
        if (p.fogTint === null) expect(tint).toBe(-1);
        else {
          expect(tint).toBeGreaterThan(grey);
          expect(sets[tint + 1]).toBe(p.fogTint);
          expect(fog).toBeGreaterThan(tint);
        }
      }
    } finally {
      initMetroMap(() => {});
      initMetroTiles(() => {});
    }
  });

  it('мапа: межі, плашки й назви районів, імпульс радара, розгортка — кольори теми; поле: пульс стін', () => {
    setCanvasTheme('dawn');
    const p = CANVAS_PALETTES.dawn;
    const s = seqCtx();
    drawRegionsLayer(s.ctx, createParty(42), 48);
    drawAnimFrame(s.ctx, { ...makeGeoPulseAnim(10, 10, 40), start: 0 }, 100, 48, 8);
    paintGeoAmbient(s.ctx, { cell: 48, cw: 768, ch: 432, base: { x: 8, y: 4 } }, 0);
    paintBattleAmbient(
      s.ctx,
      { cell: 48, cells: [{ x: 0, y: 0, blocked: true, visible: true }], units: [] } as unknown as Parameters<typeof paintBattleAmbient>[1],
      0
    );
    const st = styles(s.ops);
    for (const c of [p.regionBorder, p.regionLabelBg, p.trustHigh, p.radar, p.sweepEdge, p.sweepTrail]) expect(st).toContain(c);
    expect(st.some((c) => typeof c === 'string' && c.startsWith('rgba(' + p.wallPulse + ','))).toBe(true);
    expect(st.some((c) => typeof c === 'string' && c.includes('0,229,255'))).toBe(false);
  });

  it('колір довіри на мапі: висока й середня — з палітри, низька — червона в усіх темах', () => {
    const p = CANVAS_PALETTES.brass;
    expect([100, 70, 69, 40, 39].map((t) => trustColor(t, p))).toEqual([p.trustHigh, p.trustHigh, p.trustMid, p.trustMid, '#ff6b6b']);
  });
});
