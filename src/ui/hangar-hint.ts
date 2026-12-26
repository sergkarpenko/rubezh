// #1109 (хвіст напрямку А аналізу перехоплювачів): підказка, що дає ангар машині — «сенсор +N» (нові клітинки мапи
// поза радаром вузла й іншими ангарами) або «резерв» (огляду не додає: підміняє машину в ремонті, летить на другу погоню).
// Число — те саме правило, що бот бере для ангара нової машини (sensorGain, п23.8).
import { radarRange } from '../core/research';
import { sensorRadar } from '../core/base';
import { fighterReserve, hangarSensorGain, hangarZone } from '../core/hangar-sensor';
import { chebyshevWrap } from '../core/geo';
import { MAST_SENSOR_RANGE, hangarPos, pilotLevel } from '../core/intercept';
import { REGION_GRID_H, REGION_GRID_W } from '../core/regions';
import type { Fighter } from '../core/intercept';
import type { RegionId } from '../core/regions';
import type { Party } from '../core/save';
import type { FighterItemId } from '../core/workshop';
import { t } from './i18n';

function nodeRadar(party: Party): number {
  return sensorRadar(radarRange(party.research, party.campaign.regions), party.base);
}

/**
 * Підпис і підказка ангара region для машини, якої ще немає (замовлення), чи для тієї, що перебазовується (moving — її id):
 * нові клітинки — «сенсор +N»; без них, коли в зоні вже є машина, — «резерв»; інакше (перша машина в радарі вузла) — null.
 */
export function hangarGain(party: Party, region: RegionId, moving?: number): { text: string; title: string } | null {
  // аудит PR #1113: машини в черзі «Кузні» вже займають свій ангар — новий підпис рахує й їх (id черги не потрібен)
  const queued = party.workshop.queue.flatMap((o) => (o.id === 'interceptor' && o.region !== undefined ? [{ region: o.region }] : []));
  const fighters = [...party.intercept.fighters.filter((f) => f.id !== moving), ...queued];
  const radar = nodeRadar(party);
  // аудит PR #1118: машина зі щоглою, що перебазовується, бачить з нового ангара радіусом 3
  const mast = moving !== undefined && party.intercept.fighters.some((f) => f.id === moving && f.system === 'mast');
  const n = hangarSensorGain(fighters, party.geo, radar, region, mast ? MAST_SENSOR_RANGE : undefined);
  if (n > 0) return { text: t('hangar.gain', { n }), title: t('hangar.gainTitle', { n }) };
  const zone = hangarZone(party.geo, radar, region);
  if (!fighters.some((f) => hangarZone(party.geo, radar, f.region) === zone)) return null;
  return { text: t('hangar.reserve'), title: t('hangar.reserveTitle') };
}

/** Машина f — резерв: у її зоні (ангар з сенсором чи радар вузла) вже є машина з меншим id. */
export function isReserve(party: Party, f: Pick<Fighter, 'id'>): boolean {
  return fighterReserve(party.intercept.fighters, party.geo, nodeRadar(party), f.id);
}

/**
 * п67.3 (ADR-0329, друга картка п. 2): «Сенсорна щогла» в ангарі region нічого не додає — кожна клітинка її радіуса
 * вже в радарі вузла («Шпилі» — сам вузол, «Південний» — за радара 4+).
 */
export function mastUseless(party: Party, region: RegionId): boolean {
  const radar = nodeRadar(party);
  const h = hangarPos(region, party.geo);
  for (let y = 0; y < REGION_GRID_H; y++)
    for (let x = 0; x < REGION_GRID_W; x++) {
      const c = { x, y };
      if (chebyshevWrap(h, c) <= MAST_SENSOR_RANGE && chebyshevWrap(party.geo.base, c) > radar) return false;
    }
  return true;
}

// Слоти модулів машини в порядку значків картки: гарматний, бронеплити, «система» (щогла чи форсаж)
export const MODULE_SLOTS: readonly (readonly FighterItemId[])[] = [['gun-module'], ['armor-plates'], ['sensor-mast', 'afterburner']];

/** Чи вільний на машині слот цього модуля. */
export function moduleSlotFree(f: Fighter, id: FighterItemId): boolean {
  if (id === 'gun-module') return f.gunModule !== true;
  return id === 'armor-plates' ? f.armorPlates !== true : f.system === undefined;
}

/** Звання, для якого пілот ще не обрав навички (по порядку: спершу ★); null — усе обрано. */
export function pendingRank({ pilot }: Pick<Fighter, 'pilot'>): number | null {
  const rank = (pilot.skills?.length ?? 0) + 1;
  return rank > pilotLevel(pilot) ? null : rank;
}

/** Скільки дій чекає на машині: вільні слоти, модуль до яких є на складі, і пілот без обраної навички (ADR-0362 п. 10). */
export function fighterPending(f: Fighter, { store }: Party['workshop']): number {
  const slots = MODULE_SLOTS.filter((ids) => ids.some((id) => moduleSlotFree(f, id) && store[id] > 0)).length;
  return slots + (pendingRank(f) === null ? 0 : 1);
}

/** Число на заголовку «Ангара» й на вкладці «Вузол» (ADR-0362 п. 10, ADR-0364 п. 12). */
export const hangarPending = ({ intercept, workshop }: Party): number =>
  intercept.fighters.reduce((n, f) => n + fighterPending(f, workshop), 0);
