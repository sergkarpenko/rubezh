// п28.6 (ADR-0233; ADR-0228 п. 14, рішення власника «День і ніч» і «Лише вигляд і звук»): день і ніч гри — лише вигляд.
// Вдень мапа міста й поле бою світліші: відтінок кодом поверх намальованої канви (нових аркушів немає), уночі — як на
// `main`. Сила — чиста функція від хвилини гри: світанок і смеркання — по годині плавного переходу, тож зміна дня й ночі
// не миготить і не потребує анімації (тумблер «Анімація» і «менше руху» її не стосуються). Правил, огляду (зокрема темряви
// «Нетрів») і бота шар не чіпає: туман малюється поверх відтінку, як і раніше.

import type { RegionId } from '../core/regions';

/** День гри — 06:00–20:00 (п28.5 ADR-0232 бере ті самі межі для «Ранку над затокою»). */
export const DAY_FROM = 6 * 60;
export const DAY_TO = 20 * 60;
/** Хвилин світанку й смеркання: сила відтінку росте від DAY_FROM і спадає до DAY_TO (у питанні власникові — «плавно по годині»). */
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

/**
 * Відтінок дня (сила 1,0 — рішення власника 2 ADR-0233): `lift` — висвітлення тіней (накладання «screen» холодним
 * небом), `warm` — тепле денне світло («soft-light»). Нетрі між високими стінами мають власну частку (`DISTRICT_DAY`).
 */
export const DAY_LIFT = { rgb: '96,118,150', alpha: 0.42 };
export const DAY_WARM = { rgb: '255,232,196', alpha: 0.22 };

/** Частка денного світла за районом бою (рішення власника 3 ADR-0233): у «Нетрях» між стінами — тьмяніше. */
export const DISTRICT_DAY: Readonly<Partial<Record<RegionId, number>>> = { south: 0.6 };

/** Намалювати денний відтінок на прямокутнику канви з силою `k` (0 — нічого не малює). */
export function paintDaylight(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k: number): void {
  if (k <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = 'rgba(' + DAY_LIFT.rgb + ',' + (DAY_LIFT.alpha * k).toFixed(3) + ')';
  ctx.fillRect(x, y, w, h);
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = 'rgba(' + DAY_WARM.rgb + ',' + (DAY_WARM.alpha * k).toFixed(3) + ')';
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

/** Сила дня на полі бою: година старту місії й частка району (без району — штурм бази чи Брама — як нічна мапа). */
export function battleDayLevel(briefing: { readonly minute: number; readonly region?: RegionId }): number {
  if (briefing.region === undefined) return 0;
  return dayLevel(briefing.minute) * (DISTRICT_DAY[briefing.region] ?? 1);
}
