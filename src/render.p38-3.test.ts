// п38.3 (ADR-0275, рішення 3; беклог 270 (а)): шість знаків бою й мапи в акценті теми — трасер і пунктир ролі бійця,
// число HP бійця, щит укриття, сенсор турелі, вогні ангара, вежа вузла. «Неон + латунь» — кольори байт у байт як до
// п38.3; «Світанок» і «Латунь і пара» — кольори генератора тем п28.4 (родина ціану), ті самі, що рамка вибору й радар п31.2.
import { afterEach, describe, expect, it } from 'vitest';
import { CANVAS_PALETTES, type ThemeId } from './core/canvas-palette';
import { GEO_ICON_CELL, GEO_TRAIL_MS, TRACER_MS, makeDeathAnim, makeGeoTrailAnim, makeRoleAnim, makeTracerAnim } from './core/render-core';
import {
  COVER_SHIELD_COLOR,
  drawAnimFrame,
  drawBaseSprite,
  drawCoverShield,
  drawGeoBaseSprite,
  drawHangarSprite,
  drawRoleFrame,
  drawUnitSprite,
  initGeoIcons,
  initPixelSprites,
  setCanvasTheme,
  type MakeOffscreen,
} from './render';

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

const THEMES: readonly ThemeId[] = ['neon', 'dawn', 'brass'];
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
    expect(urls).toHaveLength(3);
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
    for (const id of ['dawn', 'brass'] as const) {
      const a = node(id);
      expect(a[0]).toBe(imgs[urls.find((u) => u.includes('geo-node-' + id))!]);
      expect(a.slice(1)).toEqual([0, 0, GEO_ICON_CELL, GEO_ICON_CELL, 384, 192, 48, 48]);
    }
  });
});
