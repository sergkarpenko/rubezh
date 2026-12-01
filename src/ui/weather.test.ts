// п27.6 (ADR-0220 п. 16, ADR-0225): погода поля бою за районом — чисті функції частинок і малювальник ambient-шару.
import { describe, expect, it } from 'vitest';
import type { TerrainCell } from '../core/render-core';
import {
  AMBIENT_MAX_EFFECTS,
  DOWNPOUR_DROPS,
  districtWeather,
  neonLevel,
  paintBattleAmbient,
  RAIN_DROPS,
  rainDrop,
  WEATHER_EMITTERS,
  weatherEmitters,
  type AmbientBattleScene,
  type Weather,
} from './ambient';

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

const grid = (n: number, wall: (x: number, y: number) => boolean, visible: (x: number) => boolean = () => true): TerrainCell[] => {
  const out: TerrainCell[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out.push({ x, y, blocked: wall(x, y), visible: visible(x) });
  return out;
};
const scene = (cells: TerrainCell[], weather?: Weather): AmbientBattleScene => ({
  cell: 48,
  cw: 480,
  ch: 480,
  cells,
  units: [],
  ...(weather ? { weather } : {}),
});

describe('п27.6: погода за районом', () => {
  it('Порт — дощ, Нетрі — злива, Промзона — іскри й пара, Шпилі — неон; без району (штурм, Брама) — без погоди', () => {
    expect(districtWeather('west')).toBe('rain');
    expect(districtWeather('south')).toBe('downpour');
    expect(districtWeather('east')).toBe('sparks');
    expect(districtWeather('north')).toBe('neon');
    expect(districtWeather(undefined)).toBeUndefined();
  });
  it('крапля — чиста функція (i, t): та сама на тому самому кадрі, падає з часом, у межах висоти з запасом', () => {
    for (let i = 0; i < 50; i++) {
      const a = rainDrop(i, 1234, 480, 480);
      expect(rainDrop(i, 1234, 480, 480)).toEqual(a);
      expect(a.y2 - a.y1).toBeCloseTo(14, 9);
      expect(a.y1).toBeGreaterThanOrEqual(-28);
      expect(a.y2).toBeLessThan(480 + 14); // нижче краю канва обрізає
    }
    const a = rainDrop(3, 0, 480, 480);
    const b = rainDrop(3, 10, 480, 480);
    expect(b.y1).toBeGreaterThan(a.y1); // за 10 мс — нижче
    expect(b.x1).toBeLessThan(a.x1); // нахил вітру
  });
  it('джерела іскор і неону — лише видимі клітинки (туман не розкривається), не більше WEATHER_EMITTERS', () => {
    const cells = grid(
      10,
      (x, y) => (x + y) % 3 === 0,
      (x) => x < 5
    );
    for (const w of ['neon', 'sparks'] as const) {
      const em = weatherEmitters(cells, w);
      expect(em.length).toBe(WEATHER_EMITTERS);
      expect(em.every((c) => c.visible && c.x < 5)).toBe(true);
    }
    const withBarrel = grid(6, () => false);
    withBarrel[7] = { ...withBarrel[7], feature: 'barrel' };
    expect(weatherEmitters(withBarrel, 'sparks').map((c) => c.feature)).toEqual(['barrel']); // бочка — джерело іскор
    expect(weatherEmitters(withBarrel, 'neon')).toEqual([]); // неон — лише на стінах
  });
  it('неон: яскравість 0..1, детермінована; є провали мерехтіння за період', () => {
    const c = { x: 4, y: 2 };
    const lv = Array.from({ length: 320 }, (_, k) => neonLevel(c, k * 10));
    expect(lv.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(lv.some((v) => v === 0.15)).toBe(true);
    expect(neonLevel(c, 777)).toBe(neonLevel(c, 777));
  });
});

describe('п27.6: малювальник погоди в ambient-шарі', () => {
  it('без поля weather — потік викликів як до п27.6 (той самий кадр)', () => {
    const cells = grid(4, (x) => x === 0);
    const a = mockCtx();
    const b = mockCtx();
    paintBattleAmbient(a.ctx, scene(cells), 500);
    paintBattleAmbient(b.ctx, { ...scene(cells), weather: undefined }, 500);
    expect(a.ops).toEqual(b.ops);
    expect(a.ops.some((o) => o.startsWith('moveTo') && o !== 'moveTo()')).toBe(true);
  });
  it('дощ: одна лінія на краплю (Порт — RAIN_DROPS, Нетрі — DOWNPOUR_DROPS), один штрих на кадр', () => {
    const cells = grid(4, () => false);
    for (const [w, n] of [
      ['rain', RAIN_DROPS],
      ['downpour', DOWNPOUR_DROPS],
    ] as const) {
      const m = mockCtx();
      paintBattleAmbient(m.ctx, scene(cells, w), 900);
      expect(m.ops.filter((o) => o.startsWith('lineTo')).length).toBe(n);
      expect(m.ops.filter((o) => o === 'stroke()').length).toBe(1);
    }
  });
  it('неон і іскри малюються на джерелах; погода займає один ефект із бюджету', () => {
    const cells = grid(6, (x, y) => x === 2 && y < 4);
    const neon = mockCtx();
    paintBattleAmbient(neon.ctx, scene(cells, 'neon'), 100);
    expect(neon.ops.filter((o) => o.startsWith('strokeRect')).length).toBe(4);
    const sparks = mockCtx();
    paintBattleAmbient(sparks.ctx, scene(cells, 'sparks'), 100);
    expect(sparks.ops.filter((o) => o.startsWith('arc')).length).toBe(8); // по дві хмарки пари на джерело
    // бюджет: стіни + погода + поранені — не більше AMBIENT_MAX_EFFECTS
    const hurt = [0, 1, 2, 3, 4].map((x) => ({ at: { x, y: 5 }, hp: 1, maxHp: 10 }));
    const m = mockCtx();
    paintBattleAmbient(m.ctx, { ...scene(cells, 'rain'), units: hurt }, 100);
    expect(m.ops.filter((o) => o.startsWith('fillRect')).length).toBe(AMBIENT_MAX_EFFECTS - 2);
  });
});
