// п28.6 (ADR-0233): день і ніч — сила дня за хвилиною гри, відтінок мапи й поля, межі спільні з музикою п28.5.
import { describe, expect, it } from 'vitest';
import { battleDayLevel, DAY_FROM, DAY_TO, dayLevel, DISTRICT_DAY, isDay, paintDaylight, TWILIGHT } from './daylight';
import { TICK_MINUTES } from '../core/geo';
import { DAY_FROM as MUSIC_DAY_FROM, DAY_TO as MUSIC_DAY_TO, geoThemeIndex } from './music';

const hm = (h: number, m = 0): number => h * 60 + m;

describe('п28.6: день і ніч за хвилиною гри', () => {
  it('день — 06:00–20:00, ті самі межі, що в музики п28.5; «Ранок над затокою» — рівно вдень', () => {
    expect([DAY_FROM, DAY_TO]).toEqual([MUSIC_DAY_FROM, MUSIC_DAY_TO]);
    for (let m = 0; m < 3 * 1440; m += 15) expect(isDay(m), String(m)).toBe(geoThemeIndex(m) === 1);
    expect(isDay(hm(5, 59))).toBe(false);
    expect(isDay(hm(6))).toBe(true);
    expect(isDay(hm(19, 59))).toBe(true);
    expect(isDay(hm(20))).toBe(false);
    expect(isDay(-60)).toBe(false); // 23:00 попередньої доби
  });
  it('сила: уночі 0, з 07:00 до 19:00 — 1, світанок і смеркання — плавно за годину (без стрибка — без миготіння)', () => {
    expect(dayLevel(hm(3))).toBe(0);
    expect(dayLevel(hm(6))).toBe(0);
    expect(dayLevel(hm(6, 30))).toBeCloseTo(0.5, 9);
    expect(dayLevel(hm(7))).toBe(1);
    expect(dayLevel(hm(13) + 1440 * 5)).toBe(1);
    expect(dayLevel(hm(19, 30))).toBeCloseTo(0.5, 9);
    expect(dayLevel(hm(20))).toBe(0);
    // за тік гри (TICK_MINUTES = 30) сила міняється не більше ніж на 30 / TWILIGHT — світанок за два тіки, без стрибка 0 → 1
    for (let m = 0; m < 1440; m += TICK_MINUTES)
      expect(Math.abs(dayLevel(m + TICK_MINUTES) - dayLevel(m))).toBeLessThanOrEqual(TICK_MINUTES / TWILIGHT + 1e-9);
    expect(TICK_MINUTES / TWILIGHT).toBeLessThan(1);
  });
  it('поле бою: година старту місії; «Нетрі» тьмяніші; без району (штурм бази, Брама, «Серце») — як уночі', () => {
    expect(battleDayLevel({ minute: hm(12), region: 'west' })).toBe(1);
    expect(battleDayLevel({ minute: hm(12), region: 'south' })).toBe(DISTRICT_DAY.south);
    expect(DISTRICT_DAY.south).toBeLessThan(1);
    expect(battleDayLevel({ minute: hm(23), region: 'west' })).toBe(0);
    expect(battleDayLevel({ minute: hm(12) })).toBe(0);
  });
});

describe('п28.6: малювальник відтінку', () => {
  const rec = (): { ctx: CanvasRenderingContext2D; ops: string[] } => {
    const ops: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...a: unknown[]) =>
            ops.push(String(p) + '(' + a.join(',') + ')'),
        set: (_t, p, v) => (ops.push(String(p) + '=' + String(v)), true),
      }
    ) as unknown as CanvasRenderingContext2D;
    return { ctx, ops };
  };
  it('сила 0 (ніч) — жодного виклику канви: кадр як на main', () => {
    const r = rec();
    paintDaylight(r.ctx, 0, 0, 960, 960, 0);
    expect(r.ops).toEqual([]);
  });
  it('вдень — висвітлення «screen» і тепле «soft-light» на весь прямокутник, режим накладання повертає restore', () => {
    const r = rec();
    paintDaylight(r.ctx, 0, 0, 960, 640, 1);
    expect(r.ops[0]).toBe('save()');
    expect(r.ops).toContain('globalCompositeOperation=screen');
    expect(r.ops).toContain('globalCompositeOperation=soft-light');
    expect(r.ops.filter((o) => o === 'fillRect(0,0,960,640)')).toHaveLength(2);
    expect(r.ops[r.ops.length - 1]).toBe('restore()');
  });
});
