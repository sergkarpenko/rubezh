// src/render.palette.test.ts
// Тести модуля (ADR-0299): злито з render.p31-2 (тепер render.palette), render.p38-3.

// Шапка колишнього render.p31-2:
// п31.2 (ADR-0261 п. 2): палітра канви за темою — «Неон + латунь» байт у байт як до п31.2, «Світанок» і «Латунь
// і пара» — свої кольори ліній, підсвіток, туману й тла; рендер поля бою й мапи бере кольори з обраної теми.

import { afterEach, describe, expect, it } from 'vitest';
import { CANVAS_PALETTES, type CanvasPalette, type ThemeId } from './core/canvas-palette';
import {
  FOG_EDGE,
  GEO_CELL_A,
  GEO_CELL_B,
  GEO_GRID_COLOR,
  GRID_COLOR,
  NIGHT_BG,
  terrainShade,
  type TerrainCell,
  makeGeoPulseAnim,
  GEO_ICON_CELL,
  GEO_TRAIL_MS,
  TRACER_MS,
  makeDeathAnim,
  makeGeoTrailAnim,
  makeRoleAnim,
  makeTracerAnim,
} from './core/render-core';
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
  COVER_SHIELD_COLOR,
  drawBaseSprite,
  drawCoverShield,
  drawGeoBaseSprite,
  drawHangarSprite,
  drawRoleFrame,
  drawUnitSprite,
  initGeoIcons,
  initPixelSprites,
  type MakeOffscreen,
} from './render';
import { drawRegionsLayer, trustColor } from './ui/regions-panel';
import { paintBattleAmbient, paintGeoAmbient } from './ui/ambient';
import { createParty } from './core/save';

describe('render.palette: render.p31-2', () => {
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

    it('решта тем — кожен колір палітри свій (не неон), форма запису та сама', () => {
      const n = CANVAS_PALETTES.neon;
      for (const id of ['dawn', 'brass', 'noon', 'lagoon', 'garden'] as const) {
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
      for (const id of ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden'] as const) {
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
        { cell: 48, cells: [{ x: 0, y: 0, blocked: true, visible: true }], units: [] } as unknown as Parameters<
          typeof paintBattleAmbient
        >[1],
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
});

// п38.3 (ADR-0275, рішення 3; беклог 270 (а)): шість знаків бою й мапи в акценті теми — трасер і пунктир ролі бійця,
// число HP бійця, щит укриття, сенсор турелі, вогні ангара, вежа вузла. «Неон + латунь» — кольори байт у байт як до
// п38.3; «Світанок» і «Латунь і пара» — кольори генератора тем п28.4 (родина ціану), ті самі, що рамка вибору й радар п31.2.
describe('render.palette: render.p38-3', () => {
  type Rec = { m: string; args: unknown[] } | { p: string; v: unknown };
  function rec(): { ctx: CanvasRenderingContext2D; ops: Rec[] } {
    const ops: Rec[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, p) =>
          typeof p === 'string'
            ? p === 'createLinearGradient' || p === 'createRadialGradient'
              ? (): { addColorStop: () => void } => ({ addColorStop: () => {} })
              : (...args: unknown[]): void => {
                  ops.push({ m: p, args });
                }
            : undefined,
        set: (_t, p, v) => {
          ops.push({ p: String(p), v });
          return true;
        },
      }
    );
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
  }
  const styles = (ops: Rec[]): unknown[] =>
    ops.flatMap((o) => ('p' in o && (o.p === 'fillStyle' || o.p === 'strokeStyle' || o.p === 'shadowColor') ? [o.v] : []));

  const THEMES: readonly ThemeId[] = ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden'];
  afterEach(() => {
    setCanvasTheme('neon');
    initGeoIcons(() => {});
  });

  describe('п38.3: знаки бою й мапи в акценті теми', () => {
    it('«Неон + латунь» — кольори знаків як до п38.3 (байт у байт)', () => {
      const n = CANVAS_PALETTES.neon;
      expect([n.tracer, n.hpNum, n.coverShield, n.turretSensor, n.hangarLight, n.hangarEdge]).toEqual([
        '#00e5ff',
        '#9adfff',
        '#7fd8ff',
        '#00e5ff',
        '#00e5ff',
        'rgba(154,223,255,0.55)',
      ]);
      expect([n.nodeBeacon, n.nodeEdge, n.nodeFill, n.nodeWall]).toEqual(['#00e5ff', '#66d9ff', '#123c5e', '#0a1a2e']);
      expect(COVER_SHIELD_COLOR).toBe(n.coverShield);
    });

    it('теми: яскраві знаки — тим самим кольором, що радар і рамка вибору теми (генератор п28.4)', () => {
      for (const id of THEMES) {
        const p = CANVAS_PALETTES[id];
        expect([p.tracer, p.turretSensor, p.hangarLight, p.nodeBeacon], id).toEqual([p.radar, p.radar, p.radar, p.radar]);
        expect(p.hpNum, id).toBe(p.selectRing);
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(p.selectRing.slice(i, i + 2), 16));
        expect(p.hangarEdge, id).toBe('rgba(' + r + ',' + g + ',' + b + ',0.55)');
      }
    });

    it('трасер своїх і пунктир ролі — колір трасера теми; ворожий трасер — як був', () => {
      for (const id of THEMES) {
        setCanvasTheme(id);
        const t = CANVAS_PALETTES[id].tracer;
        const a = makeTracerAnim('player', { x: 1, y: 1 }, { x: 3, y: 1 }, false);
        a.start = 0;
        const s = rec();
        drawAnimFrame(s.ctx, a, TRACER_MS / 2, 48, 8);
        expect(styles(s.ops), id).toContain(t);
        const e = makeTracerAnim('alien', { x: 1, y: 1 }, { x: 3, y: 1 }, false);
        e.start = 0;
        const se = rec();
        drawAnimFrame(se.ctx, e, TRACER_MS / 2, 48, 8);
        expect(styles(se.ops), id).toContain('#ff2e88');
        expect(styles(se.ops), id).not.toContain(t);
        const d = rec();
        drawRoleFrame(d.ctx, makeRoleAnim('dash', { x: 2, y: 2 }), 0.5, 48);
        expect(styles(d.ops), id).toContain(t);
      }
    });

    it('поза рішенням: хвіст перехоплювача й пил смерті свого — ціан «Рубіжу» в усіх темах (аудит PR #742)', () => {
      initPixelSprites((width, height) => ({ width, height, getContext: () => rec().ctx }));
      for (const id of THEMES) {
        setCanvasTheme(id);
        const g = makeGeoTrailAnim([
          { x: 0, y: 2 },
          { x: 1, y: 2 },
        ]);
        g.start = 0;
        const s = rec();
        drawAnimFrame(s.ctx, g, GEO_TRAIL_MS / 2, 48, 0, 768, 384);
        expect(styles(s.ops), id).toContain('#00e5ff');
        const d = makeDeathAnim({ id: 'a', side: 'player', pos: { x: 2, y: 2 }, maxHp: 10 } as Parameters<typeof makeDeathAnim>[0]);
        d.start = 0;
        const sd = rec();
        drawAnimFrame(sd.ctx, d, d.dur / 2, 48, 0, 480, 480);
        expect(styles(sd.ops), id).toContain('#00e5ff');
        if (id !== 'neon') expect([...styles(s.ops), ...styles(sd.ops)], id).not.toContain(CANVAS_PALETTES[id].tracer);
      }
    });

    it('щит укриття, сенсор турелі й число HP бійця — кольори теми', () => {
      for (const id of THEMES) {
        setCanvasTheme(id);
        const p = CANVAS_PALETTES[id];
        const s = rec();
        drawCoverShield(s.ctx, 100, 100, 'half');
        expect(
          styles(s.ops).filter((v) => v === p.coverShield),
          id
        ).toHaveLength(2); // заливка і контур
        const u = rec();
        drawUnitSprite(u.ctx, {
          side: 'player',
          cx: 100,
          cy: 100,
          r: 8,
          hp: 7,
          maxHp: 12,
          selected: false,
          overwatch: false,
          ring: '#9aa1ab',
          turret: true,
        } as Parameters<typeof drawUnitSprite>[1]);
        expect(styles(u.ops), id).toContain(p.turretSensor);
        expect(styles(u.ops), id).toContain(p.hpNum);
      }
    });

    it('ангар і вежа вузла без аркуша значків — кольори теми', () => {
      const pixels: string[] = [];
      const make: MakeOffscreen = (width, height) => ({
        width,
        height,
        getContext: () =>
          new Proxy(
            {},
            {
              get: () => (): void => {},
              set: (_t, p, v) => {
                if (p === 'fillStyle') pixels.push(String(v));
                return true;
              },
            }
          ) as CanvasRenderingContext2D,
      });
      initPixelSprites(make);
      for (const id of THEMES) {
        setCanvasTheme(id);
        const p = CANVAS_PALETTES[id];
        const h = rec();
        drawHangarSprite(h.ctx, { cx: 100, cy: 100 });
        expect(styles(h.ops), id).toEqual(expect.arrayContaining([p.hangarLight, p.hangarEdge]));
        pixels.length = 0;
        drawBaseSprite(rec().ctx, { cx: 22, cy: 22, size: 44 });
        expect(new Set(pixels), id).toEqual(new Set([p.nodeBeacon, p.nodeEdge, p.nodeFill, p.nodeWall]));
        pixels.length = 0;
        drawBaseSprite(rec().ctx, { cx: 22, cy: 22, size: 44 }); // растр — з кешу, вдруге не малюється
        expect(pixels, id).toEqual([]);
      }
    });

    it('значок вузла з аркуша: у темі — свій файл кільця (96 × 96), у неоні — клітинка аркуша', () => {
      const imgs: Record<string, object> = {};
      initGeoIcons((url, onLoad) => {
        imgs[url] = { url };
        onLoad(imgs[url] as CanvasImageSource);
      });
      const urls = Object.keys(imgs);
      expect(urls).toHaveLength(6); // аркуш і п'ять тем, крім чинної
      const sheet = imgs[urls.find((u) => u.includes('geo-icons'))!];
      const node = (id: ThemeId): unknown[] => {
        setCanvasTheme(id);
        const r = rec();
        drawGeoBaseSprite(r.ctx, { cx: 408, cy: 216, size: 48 });
        const d = r.ops.filter((o) => 'm' in o && o.m === 'drawImage');
        expect(d, id).toHaveLength(1);
        return (d[0] as { args: unknown[] }).args;
      };
      expect(node('neon').slice(0, 2)).toEqual([sheet, 3 * GEO_ICON_CELL]);
      for (const id of ['dawn', 'brass', 'noon', 'lagoon', 'garden'] as const) {
        const a = node(id);
        expect(a[0]).toBe(imgs[urls.find((u) => u.includes('geo-node-' + id))!]);
        expect(a.slice(1)).toEqual([0, 0, GEO_ICON_CELL, GEO_ICON_CELL, 384, 192, 48, 48]);
      }
    });
  });
});
