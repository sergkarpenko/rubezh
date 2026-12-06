// src/render.p31-5.test.ts
// п31.5 (Т.330, ADR-0261 п. 6): нові аркуші Gemini Фази 31 — якір і зруйнований якір з аркуша фігур місій, значки
// інцидентів на мапі, варіанти стіни «того боку»; без аркушів — кодом, як раніше.
import { afterEach, describe, expect, it } from 'vitest';
import { INCIDENT_TYPES } from './core/incidents';
import { cellHash } from './core/render-core';
import {
  BEYOND_WALL_COLS,
  INCIDENT_COLORS,
  INCIDENT_ICON,
  INCIDENT_SHEET_TYPES,
  MISSION_OBJECT_COL,
  beyondWallCol,
  beyondWallMassCols,
  drawIncidentSprite,
  drawUnitSprite,
  initIncidentIcons,
  initMissionObjects,
} from './render';

type Call = { m: string; args: unknown[] };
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
const OBJ = { tag: 'objects' } as unknown as CanvasImageSource;
const ICONS = { tag: 'incidents' } as unknown as CanvasImageSource;
const drawn = (calls: Call[], img: unknown): unknown[][] =>
  calls.filter((c) => c.m === 'drawImage' && c.args[0] === img).map((c) => c.args);

afterEach(() => {
  initMissionObjects(() => undefined);
  initIncidentIcons(() => undefined);
});

describe('п31.5: якір Розриву з аркуша фігур місій', () => {
  const anchor = (hp: number) => ({
    side: 'alien' as const,
    figure: 'anchor' as const,
    cx: 100,
    cy: 100,
    r: 8,
    hp,
    maxHp: 16,
    selected: false,
    overwatch: false,
  });

  it('живий — стовпець anchor, знищений — anchorBroken; без аркуша — вир кодом (еліпси)', () => {
    expect(MISSION_OBJECT_COL).toMatchObject({ anchor: 4, anchorBroken: 5 });
    initMissionObjects((_u, onLoad) => onLoad(OBJ));
    const live = ctxRec();
    drawUnitSprite(live.ctx, anchor(16));
    expect(drawn(live.calls, OBJ).map((a) => a[1])).toEqual([MISSION_OBJECT_COL.anchor * 96]);
    const dead = ctxRec();
    drawUnitSprite(dead.ctx, anchor(0));
    expect(drawn(dead.calls, OBJ).map((a) => a[1])).toEqual([MISSION_OBJECT_COL.anchorBroken * 96]);
    initMissionObjects(() => undefined);
    const code = ctxRec();
    drawUnitSprite(code.ctx, anchor(16));
    expect(code.calls.filter((c) => c.m === 'drawImage')).toEqual([]);
    expect(code.calls.filter((c) => c.m === 'ellipse').length).toBeGreaterThanOrEqual(2);
  });
});

describe('п31.5: значки інцидентів на мапі', () => {
  const sprite = (type: (typeof INCIDENT_TYPES)[number], share = 0.5) => ({ cx: 100, cy: 100, size: 48, type, share });

  it('з аркушем — клітинка за INCIDENT_TYPES по центру і дуга вікна кольору типу; ромба кодом немає', () => {
    initIncidentIcons((_u, onLoad) => onLoad(ICONS));
    INCIDENT_TYPES.slice(0, INCIDENT_SHEET_TYPES).forEach((t, i) => {
      const r = ctxRec();
      drawIncidentSprite(r.ctx, sprite(t));
      const d = drawn(r.calls, ICONS);
      expect(d).toHaveLength(1);
      expect(d[0].slice(1, 5)).toEqual([i * INCIDENT_ICON, 0, INCIDENT_ICON, INCIDENT_ICON]);
      const [, , , , , x, y, w, h] = d[0] as number[];
      expect(x + w / 2).toBeCloseTo(100);
      expect(y + h / 2).toBeCloseTo(100);
      expect(w).toBe(h);
      expect(r.calls.filter((c) => c.m === 'moveTo')).toEqual([]);
      expect(r.calls.filter((c) => c.m === 'arc')).toHaveLength(1);
    });
    expect(Object.keys(INCIDENT_COLORS)).toEqual([...INCIDENT_TYPES]);
  });

  it('п33.4: «Диверсії» на аркуші немає — з аркушем ромб кодом', () => {
    expect(INCIDENT_SHEET_TYPES).toBe(5);
    initIncidentIcons((_u, onLoad) => onLoad(ICONS));
    const r = ctxRec();
    drawIncidentSprite(r.ctx, sprite('диверсія'));
    expect(drawn(r.calls, ICONS)).toEqual([]);
    expect(r.calls.filter((c) => c.m === 'moveTo').length).toBeGreaterThan(0);
  });

  it('без аркуша — ромб кодом, як раніше; дуги немає, коли вікно скінчилось', () => {
    const r = ctxRec();
    drawIncidentSprite(r.ctx, sprite('якір', 0));
    expect(r.calls.filter((c) => c.m === 'drawImage')).toEqual([]);
    expect(r.calls.filter((c) => c.m === 'moveTo').length).toBeGreaterThan(0);
    expect(r.calls.filter((c) => c.m === 'arc')).toEqual([]);
  });
});

describe('п31.5: варіанти стіни «того боку»', () => {
  it('варіант — за cellHash серед чотирьох стовпців (чинна стіна і три нові); на полі трапляються всі', () => {
    expect(BEYOND_WALL_COLS).toEqual([0, 5, 6, 7]);
    const seen = new Set<number>();
    for (let x = 0; x < 12; x++)
      for (let y = 0; y < 12; y++) {
        const c = beyondWallCol(x, y);
        expect(c).toBe(BEYOND_WALL_COLS[cellHash(x, y) % 4]);
        seen.add(c);
      }
    expect([...seen].sort()).toEqual([0, 5, 6, 7]);
  });
});

describe('п31.5 (аудит PR #676): варіант стіни — один на суцільну масу', () => {
  it('маса (з діагоналями) бере варіант першої клітинки в порядку рядків; окремі маси — свої', () => {
    const walls = new Set(['3,1', '4,1', '5,2', '5,3', '9,9']);
    const m = beyondWallMassCols(walls);
    for (const k of ['3,1', '4,1', '5,2', '5,3']) expect(m.get(k)).toBe(beyondWallCol(3, 1));
    expect(m.get('9,9')).toBe(beyondWallCol(9, 9));
    expect(m.size).toBe(5);
  });
});
