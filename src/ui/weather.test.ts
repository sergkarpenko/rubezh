// п27.6 (ADR-0220 п. 16, ADR-0225): погода поля бою за районом — чисті функції частинок і малювальник ambient-шару;
// п28.6 (ADR-0233): погода місії за сідом (ясно, туман, дощ, злива) і риси району поверх неї.
import { describe, expect, it } from 'vitest';
import type { TerrainCell } from '../core/render-core';
import {
  AMBIENT_MAX_EFFECTS,
  DOWNPOUR_DROPS,
  districtFeature,
  FOG_BANDS,
  fogBand,
  missionSky,
  neonLevel,
  paintBattleAmbient,
  RAIN_DROPS,
  rainDrop,
  SKIES,
  SKY_WEIGHTS,
  WEATHER_EMITTERS,
  weatherEmitters,
  type AmbientBattleScene,
  type DistrictFeature,
  type Sky,
} from './ambient';
import { REGION_IDS } from '../core/regions';

function mockCtx(): { ctx: CanvasRenderingContext2D; ops: string[] } {
  const ops: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_t, p) =>
        (...args: unknown[]) => {
          ops.push(String(p) + '(' + args.map(String).join(',') + ')');
          return p === 'createRadialGradient' ? { addColorStop: () => {} } : undefined; // п28.6: пасма туману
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
const scene = (cells: TerrainCell[], sky?: Sky, feature?: DistrictFeature): AmbientBattleScene => ({
  cell: 48,
  cw: 480,
  ch: 480,
  cells,
  units: [],
  ...(sky ? { sky } : {}),
  ...(feature ? { feature } : {}),
});

describe('п28.6: погода місії за сідом і риси району', () => {
  it('риса району: Промзона — іскри й пара, Шпилі — неон; Порт, Нетрі й без району — без рис', () => {
    expect(districtFeature('east')).toBe('sparks');
    expect(districtFeature('north')).toBe('neon');
    expect(districtFeature('west')).toBeUndefined();
    expect(districtFeature('south')).toBeUndefined();
    expect(districtFeature(undefined)).toBeUndefined();
  });
  it('без району (штурм бази, Брама, «Серце») — без погоди; той самий брифінг — та сама погода', () => {
    expect(missionSky({ probeId: 'база', minute: 600 })).toBeUndefined();
    const b = { probeId: 'зонд-3', minute: 4321, region: 'south' as const };
    expect(missionSky(b)).toBe(missionSky({ ...b }));
  });
  it('ваги району — сто відсотків; частки на 4000 стартах — у межах ±4 п. від ваг, усі чотири погоди трапляються', () => {
    for (const r of REGION_IDS) {
      expect(SKY_WEIGHTS[r].reduce((a, b) => a + b, 0)).toBe(100);
      const n: Record<Sky, number> = { clear: 0, fog: 0, rain: 0, downpour: 0 };
      for (let i = 0; i < 4000; i++) n[missionSky({ probeId: 'зонд-' + (i % 37), minute: i * 17, region: r })!]++;
      SKIES.forEach((k, j) => expect(Math.abs((n[k] / 4000) * 100 - SKY_WEIGHTS[r][j]), r + ' ' + k).toBeLessThan(4));
    }
  });
  it('Нетрі дощовіші, Шпилі ясніші (рішення власника)', () => {
    const wet = (r: 'south' | 'north'): number => SKY_WEIGHTS[r][2] + SKY_WEIGHTS[r][3];
    expect(wet('south')).toBeGreaterThan(wet('north'));
    expect(SKY_WEIGHTS.north[0]).toBe(Math.max(...REGION_IDS.map((r) => SKY_WEIGHTS[r][0])));
  });
  it('пасмо туману — чиста функція (i, t), пливе праворуч; у межах висоти поля', () => {
    for (let i = 0; i < FOG_BANDS; i++) {
      const a = fogBand(i, 5000, 480, 480);
      expect(fogBand(i, 5000, 480, 480)).toEqual(a);
      expect(a.y).toBeGreaterThan(0);
      expect(a.y).toBeLessThan(480);
      expect(a.ry).toBeLessThan(a.rx);
    }
    const a = fogBand(2, 0, 480, 480);
    const b = fogBand(2, 1000, 480, 480);
    expect(b.x).toBeGreaterThan(a.x);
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
      20,
      (x, y) => (x + y) % 2 === 0,
      (x) => x < 10
    );
    for (const w of ['neon', 'sparks'] as const) {
      const em = weatherEmitters(cells, w);
      expect(em.length).toBeLessThanOrEqual(WEATHER_EMITTERS);
      expect(em.length).toBeGreaterThan(5);
      expect(em.every((c) => c.visible && c.blocked && c.x < 10)).toBe(true);
    }
    // неон — дві третини стін, іскри — п'ята частина (за хешем клітинки)
    const walls = grid(20, () => true);
    const share = (w: DistrictFeature): number => walls.filter((c) => weatherEmitters([c], w).length === 1).length / walls.length;
    expect(share('neon')).toBeGreaterThan(0.55);
    expect(share('sparks')).toBeLessThan(0.3);
    expect(weatherEmitters(walls, 'neon')).toHaveLength(WEATHER_EMITTERS); // бюджет кадру
  });
  it('набір джерел сталий: відкрита стіна з туману не забирає вивіску в стіни, яку видно й далі (аудит PR #595)', () => {
    const wall = (x: number, y: number): boolean => (7 * x + 3 * y) % 5 === 0;
    const key = (c: TerrainCell): string => c.x + ',' + c.y;
    for (const w of ['neon', 'sparks'] as const) {
      // поле 10 × 10 — у межах бюджету WEATHER_EMITTERS (понад нього кадр обрізає перелік — у мапах районів джерел менше)
      const near = new Set(
        weatherEmitters(
          grid(10, wall, (x) => x < 4),
          w
        ).map(key)
      );
      const far = new Set(
        weatherEmitters(
          grid(10, wall, (x) => x < 7),
          w
        ).map(key)
      );
      expect(far.size).toBeLessThan(WEATHER_EMITTERS);
      expect(near.size).toBeGreaterThan(0);
      for (const k of near) expect(far.has(k), w + ' ' + k).toBe(true);
    }
  });
  it('бочки — джерела іскор першими, раніше за стіни; неон — лише на стінах', () => {
    const cells = grid(20, () => true);
    cells[399] = { ...cells[399], blocked: false, feature: 'barrel' };
    expect(weatherEmitters(cells, 'sparks')[0].feature).toBe('barrel');
    expect(weatherEmitters(cells, 'neon').some((c) => c.feature === 'barrel')).toBe(false);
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
  it('без погоди й рис (штурм, Брама) і в ясну погоду Порту — потік викликів як без погоди (той самий кадр)', () => {
    const cells = grid(4, (x) => x === 0);
    const a = mockCtx();
    const b = mockCtx();
    paintBattleAmbient(a.ctx, scene(cells), 500);
    paintBattleAmbient(b.ctx, scene(cells, 'clear'), 500);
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
  it('неон і іскри малюються на джерелах; погода — поза бюджетом: поранених світиться стільки ж, як без неї', () => {
    const cells = grid(6, (x, y) => x === 2 && y < 6);
    const neonN = weatherEmitters(cells, 'neon').length;
    const sparksN = weatherEmitters(cells, 'sparks').length;
    expect(neonN).toBeGreaterThan(0);
    expect(sparksN).toBeGreaterThan(0);
    const neon = mockCtx();
    paintBattleAmbient(neon.ctx, scene(cells, 'clear', 'neon'), 100);
    expect(neon.ops.filter((o) => o.startsWith('strokeRect')).length).toBe(neonN);
    const sparks = mockCtx();
    paintBattleAmbient(sparks.ctx, scene(cells, 'clear', 'sparks'), 100);
    expect(sparks.ops.filter((o) => o.startsWith('arc')).length).toBe(2 * sparksN); // по дві хмарки пари на джерело
    // бюджет: стіни + поранені — AMBIENT_MAX_EFFECTS, погода не забирає місця підсвітці HP
    const hurt = [0, 1, 3, 4, 5].map((x) => ({ at: { x, y: 5 }, hp: 1, maxHp: 10 }));
    const m = mockCtx();
    paintBattleAmbient(m.ctx, { ...scene(cells, 'rain'), units: hurt }, 100);
    expect(m.ops.filter((o) => o.startsWith('fillRect')).length).toBe(AMBIENT_MAX_EFFECTS - 1);
  });
  it('туман: серпанок на все поле і FOG_BANDS пасом; риса району — поверх погоди (іскри видно й крізь дощ)', () => {
    const cells = grid(6, (x, y) => x === 2 && y < 6);
    const fog = mockCtx();
    paintBattleAmbient(fog.ctx, scene(cells, 'fog'), 300);
    expect(fog.ops.filter((o) => o === 'fillRect(0,0,480,480)').length).toBe(1);
    expect(fog.ops.filter((o) => o.startsWith('createRadialGradient')).length).toBe(FOG_BANDS);
    // аудит PR #607: туман погоди — під кліпом видимих клітинок; клітинки туману війни (x ≥ 3) не висвітлює
    const half = grid(
      6,
      () => false,
      (x) => x < 3
    );
    const part = mockCtx();
    paintBattleAmbient(part.ctx, scene(half, 'fog'), 300);
    const rects = part.ops.filter((o) => o.startsWith('rect('));
    expect(rects).toHaveLength(18);
    expect(rects.every((o) => Number(o.slice(5).split(',')[0]) < 3 * 48)).toBe(true);
    expect(part.ops.indexOf('clip()')).toBeLessThan(part.ops.indexOf('fillRect(0,0,480,480)'));
    const blind = mockCtx();
    paintBattleAmbient(
      blind.ctx,
      scene(
        grid(
          6,
          () => false,
          () => false
        ),
        'fog'
      ),
      300
    );
    expect(blind.ops.some((o) => o.startsWith('createRadialGradient') || o === 'clip()')).toBe(false);
    const both = mockCtx();
    paintBattleAmbient(both.ctx, scene(cells, 'rain', 'sparks'), 100);
    const firstArc = both.ops.findIndex((o) => o.startsWith('arc'));
    const lastLine = both.ops.map((o) => o.startsWith('lineTo')).lastIndexOf(true);
    const dry = mockCtx();
    paintBattleAmbient(dry.ctx, scene(cells, undefined, 'sparks'), 100);
    const lines = (ops: string[]): number => ops.filter((o) => o.startsWith('lineTo')).length;
    expect(lines(both.ops)).toBe(lines(dry.ops) + RAIN_DROPS); // пульс стін + краплі
    expect(firstArc).toBeGreaterThan(lastLine);
  });
});
