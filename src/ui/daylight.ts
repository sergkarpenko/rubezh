// п28.6 (ADR-0233; ADR-0228 п. 14, рішення власника «День і ніч» і «Лише вигляд і звук»): день і ніч гри — лише вигляд.
// Т.702 (ADR-0344): удень мапа міста й поле бою району — власні денні картини (dayArt у src/render-theme.ts), уночі —
// нічні. Тут — сила дня, чиста функція від хвилини гри: світанок і смеркання — по годині плавного переходу, тож зміна
// дня й ночі не миготить і не потребує анімації (тумблер «Анімація» і «менше руху» її не стосуються). Правил, огляду
// (зокрема темряви «Нетрів») і бота день не чіпає.

import type { RegionId } from '../core/regions';

/** День гри — 06:00–20:00 (п28.5 ADR-0232 бере ті самі межі для «Ранку над затокою»). */
export const DAY_FROM = 6 * 60;
export const DAY_TO = 20 * 60;
/** Хвилин світанку й смеркання: сила дня росте від DAY_FROM і спадає до DAY_TO (у питанні власникові — «плавно по годині»). */
export const TWILIGHT = 60;

const dayMinute = (minute: number): number => ((minute % 1440) + 1440) % 1440;

/** День гри за хвилиною (`geo.minute` чи хвилина старту місії). */
export function isDay(minute: number): boolean {
  const m = dayMinute(minute);
  return m >= DAY_FROM && m < DAY_TO;
}

/** Сила дня 0..1: уночі 0, з 07:00 до 19:00 — 1, між ними — лінійно. */
export function dayLevel(minute: number): number {
  const m = dayMinute(minute);
  if (m < DAY_FROM || m >= DAY_TO) return 0;
  return Math.min(1, (m - DAY_FROM) / TWILIGHT, (DAY_TO - m) / TWILIGHT);
}

/** Сила дня на полі бою: година старту місії (без району — штурм бази чи Брама — як нічна мапа). */
export function battleDayLevel(briefing: { readonly minute: number; readonly region?: RegionId }): number {
  return briefing.region === undefined ? 0 : dayLevel(briefing.minute);
}
