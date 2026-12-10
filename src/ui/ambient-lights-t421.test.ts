// @vitest-environment jsdom
// п42.5 (Т.421, ADR-0281 — «Анімації Gemini»): вогні нічного міста (три кадри світла Gemini тієї самої
// картини, що по черзі проступають) і межа району з довірою < 70, що «дихає». Чисті функції рівнів —
// детерміновані від t (ADR-0003); малювальники — під тумблером «Анімація», «менше руху» і rAF (ADR-0073,
// ADR-0124): вимкнено — 0 Canvas-викликів, картина мапи як є.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  GEO_LIGHTS_PERIODS_MS,
  REGION_BREATH_MS,
  createAmbient,
  geoLightsLevels,
  paintGeoLightsAmbient,
  paintRegionBreathAmbient,
  regionBreathAlpha,
  type AmbientStore,
} from './ambient';
import { initGeoLights, initGeoMap, isGeoLightsReady } from '../render';

function mockCtx(): { ctx: CanvasRenderingContext2D; ops: string[] } {
  const ops: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_t, p) =>
        (...args: unknown[]) => {
          ops.push(String(p) + '(' + args.map(String).join(',') + ')');
          return undefined;
        },
      set: (_t, p, v) => {
        ops.push('set:' + String(p) + '=' + String(v));
        return true;
      },
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const memStore = (v: string | null = null): AmbientStore => {
  let s = v;
  return { read: () => s, write: (x) => void (s = x) };
};

const deps = (over: { hasRaf?: boolean; reduced?: boolean; store?: AmbientStore } = {}) => ({
  hasRaf: () => over.hasRaf ?? true,
  reducedMotion: () => over.reduced ?? false,
  schedule: () => 1,
  cancel: () => undefined,
  now: () => 1000,
  visible: () => true,
  active: () => true,
  repaint: () => undefined,
  store: over.store ?? memStore(),
});

const draws = (ops: string[]): string[] => ops.filter((o) => o.startsWith('drawImage('));

const stub = { width: 1120, height: 630 } as unknown as CanvasImageSource;

beforeAll(() => {
  initGeoMap((_url, onLoad) => onLoad(stub));
  // кадри «завантажено» (у jsdom картинки не декодуються — заглушка з розмірами ассета)
  initGeoLights((_url, onLoad) => onLoad(stub));
});

describe('п42.5: рівні кадрів вогнів і «дихання» межі', () => {
  it('рівні в межах 0..1, детерміновані; кадр усього міста не гасне нижче 0,2', () => {
    for (let t = 0; t < 60000; t += 37) {
      const l = geoLightsLevels(t);
      expect(l).toEqual(geoLightsLevels(t));
      expect(l[0]).toBeGreaterThanOrEqual(0.2 - 1e-9);
      for (const a of l) {
        expect(a).toBeGreaterThanOrEqual(-1e-9);
        expect(a).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it('кадри справді змінюються: за період кожен рівень проходить більшу частину діапазону', () => {
    GEO_LIGHTS_PERIODS_MS.forEach((p, i) => {
      const vals = Array.from({ length: 40 }, (_, k) => geoLightsLevels((k * p) / 40)[i]);
      expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.75);
    });
    // набори вікон 2 і 3 — у протифазі на старті
    const [, a, b] = geoLightsLevels(0);
    expect(a).toBeCloseTo(0.5, 9);
    expect(b).toBeCloseTo(0.5, 9);
    const q = geoLightsLevels(GEO_LIGHTS_PERIODS_MS[1] / 4);
    expect(q[1]).toBeCloseTo(1, 9);
  });

  it('межа дихає між 0,2 і 0,75 з періодом REGION_BREATH_MS', () => {
    expect(regionBreathAlpha(0)).toBeCloseTo(0.475, 9);
    expect(regionBreathAlpha(REGION_BREATH_MS / 4)).toBeCloseTo(0.75, 9);
    expect(regionBreathAlpha((3 * REGION_BREATH_MS) / 4)).toBeCloseTo(0.2, 9);
    expect(regionBreathAlpha(REGION_BREATH_MS * 7)).toBeCloseTo(regionBreathAlpha(0), 9);
  });
});

describe('п42.5: малювання вогнів і межі', () => {
  it('ніч: три кадри накладанням «lighter» з альфою рівнів, cover на всю канву', () => {
    expect(isGeoLightsReady()).toBe(true);
    const m = mockCtx();
    const t = GEO_LIGHTS_PERIODS_MS[1] / 4; // набір 2 — повний
    paintGeoLightsAmbient(m.ctx, { cw: 768, ch: 432, day: 0 }, t);
    expect(m.ops).toContain('set:globalCompositeOperation=lighter');
    expect(draws(m.ops).length).toBe(3);
    expect(draws(m.ops)[0]).toContain(',0,0,768,432)');
    const alphas = m.ops.filter((o) => o.startsWith('set:globalAlpha=')).map((o) => Number(o.split('=')[1]));
    expect(alphas[1]).toBeCloseTo(1, 9);
    expect(m.ops[m.ops.length - 1]).toBe('restore()');
  });

  it('удень вогні гаснуть: повний день — 0 викликів, сутінки — рівні × (1 − день)', () => {
    const day = mockCtx();
    paintGeoLightsAmbient(day.ctx, { cw: 768, ch: 432, day: 1 }, 1234);
    expect(day.ops).toEqual([]);
    const dusk = mockCtx();
    const t = GEO_LIGHTS_PERIODS_MS[1] / 4;
    paintGeoLightsAmbient(dusk.ctx, { cw: 768, ch: 432, day: 0.5 }, t);
    const alphas = dusk.ops.filter((o) => o.startsWith('set:globalAlpha=')).map((o) => Number(o.split('=')[1]));
    expect(alphas[1]).toBeCloseTo(0.5, 9);
  });

  it('без картини мапи (фолбек двома тонами) вогні не малюються — лягли б не на свої місця', () => {
    initGeoMap(() => undefined); // картина «не завантажилась»
    try {
      const m = mockCtx();
      paintGeoLightsAmbient(m.ctx, { cw: 768, ch: 432, day: 0 }, 1000);
      expect(draws(m.ops)).toEqual([]);
    } finally {
      initGeoMap((_url, onLoad) => onLoad(stub));
    }
  });

  it('межа: прямокутник району на 2 px усередині, колір довіри; порожній перелік — 0 викликів', () => {
    const m = mockCtx();
    paintRegionBreathAmbient(m.ctx, 48, [{ x0: 0, y0: 0, x1: 3, y1: 4, color: '#ff6b6b' }], REGION_BREATH_MS / 4);
    expect(m.ops).toContain('set:globalAlpha=0.75');
    expect(m.ops).toContain('set:strokeStyle=#ff6b6b');
    expect(m.ops).toContain('strokeRect(2,2,188,236)');
    const none = mockCtx();
    paintRegionBreathAmbient(none.ctx, 48, [], 0);
    expect(none.ops).toEqual([]);
  });
});

describe('п42.5: гейти «Анімації», «менше руху» і rAF — картина без переходу', () => {
  const edge = [{ x0: 0, y0: 0, x1: 3, y1: 4, color: '#ff6b6b' }];
  it('увімкнено — малює; тумблер вимкнено, «менше руху» чи без rAF — 0 Canvas-викликів', () => {
    const on = mockCtx();
    const amb = createAmbient(deps());
    amb.paintGeoLights(on.ctx, { cw: 768, ch: 432, day: 0 });
    amb.paintRegionBreath(on.ctx, 48, edge);
    expect(draws(on.ops).length).toBe(3);
    expect(on.ops.some((o) => o.startsWith('strokeRect('))).toBe(true);
    for (const off of [
      createAmbient(deps({ store: memStore('0') })),
      createAmbient(deps({ reduced: true })),
      createAmbient(deps({ hasRaf: false })),
    ]) {
      const m = mockCtx();
      off.paintGeoLights(m.ctx, { cw: 768, ch: 432, day: 0 });
      off.paintRegionBreath(m.ctx, 48, edge);
      expect(m.ops).toEqual([]);
    }
  });
});
