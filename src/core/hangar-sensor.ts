// #1109 (хвіст напрямку А аналізу перехоплювачів 20.12.2026): що дає ангар перехоплювачу — нові клітинки мапи
// сенсора ангара (SENSOR_RANGE) поза радаром вузла й сенсорами інших ангарів з машиною. Правило п23.8 (ADR-0199)
// для бота (sensorGain у party-bot.ts) і підказка гравцеві в замовленні, перебазуванні й картці «Ангара» — одне.
import { SENSOR_RANGE, chebyshevWrap, sensorRange, type GeoState } from './geo';
import { hangarPos, hangarSensors, type Fighter } from './intercept';
import { REGION_GRID_H, REGION_GRID_W, type RegionId } from './regions';

/** Нові клітинки сенсора ангара region за радара вузла radar і машин fighters (без тієї, що перебазовується). */
export function hangarSensorGain(
  fighters: readonly Pick<Fighter, 'region' | 'system'>[],
  geo: GeoState,
  radar: number,
  region: RegionId,
  range: number = SENSOR_RANGE // п67.3 (аудит PR #1118): радіус ангара для машини зі щоглою — MAST_SENSOR_RANGE
): number {
  const sensors = hangarSensors({ fighters }, geo);
  const h = hangarPos(region, geo);
  let gain = 0;
  for (let y = 0; y < REGION_GRID_H; y++)
    for (let x = 0; x < REGION_GRID_W; x++) {
      const c = { x, y };
      if (chebyshevWrap(h, c) > range || chebyshevWrap(geo.base, c) <= radar) continue;
      if (sensors.some((s) => chebyshevWrap(s, c) <= sensorRange(s))) continue; // п67.2: щогла інших машин — її радіус
      gain += 1;
    }
  return gain;
}

/** Зона ангара: власна, якщо його сенсор бачить щось поза радаром вузла, інакше — зона радара вузла ('node'). */
export function hangarZone(geo: GeoState, radar: number, region: RegionId): RegionId | 'node' {
  return hangarSensorGain([], geo, radar, region) > 0 ? region : 'node';
}

/**
 * Машина — «резерв»: у її зоні вже стоїть машина з меншим id (друга в тому самому ангарі чи друга в радарі вузла —
 * «Шпилі» й «Нетрі» за радара вузла 4+). Перша машина зони — не резерв, навіть без нового огляду.
 */
export function fighterReserve(fighters: readonly Pick<Fighter, 'id' | 'region'>[], geo: GeoState, radar: number, id: number): boolean {
  const f = fighters.find((g) => g.id === id);
  if (f === undefined) return false;
  const zone = hangarZone(geo, radar, f.region);
  return fighters.some((g) => g.id < id && hangarZone(geo, radar, g.region) === zone);
}
