// п67.5 (ADR-0329 п. 6; друга картка п67.1): модулі слота «система» в боті кампанії. Щогла — машині ангара, де
// радіус 3 сенсора бачить більше клітинок, ніж радіус 2, поза радаром вузла й сенсорами інших ангарів (окрема міра,
// не sensorGain: той для вже зайнятого ангара дає 0); одна щогла на ангар. Форсаж — решті машин. Замовлення —
// у workshopOrders після гармати й плит, установлення — зі складу на машину в ангарі без модуля (як гармата).
import { sensorRadar } from './base';
import { hangarSensorGain } from './hangar-sensor';
import { atBase, MAST_SENSOR_RANGE, type Fighter, type FighterSystem } from './intercept';
import { radarRange } from './research';
import type { Party } from './save';
import { installSystem, type SystemItemId } from './workshop';
import { SENSOR_RANGE } from './geo';

type BotParty = Pick<Party, 'campaign' | 'intercept' | 'geo' | 'research' | 'base' | 'workshop'>;

const ITEM_OF: Readonly<Record<FighterSystem, SystemItemId>> = { mast: 'sensor-mast', afterburner: 'afterburner' };

/** Нові клітинки, які щогла дає ангару машини f: радіус 3 мінус радіус 2, поза радаром і сенсорами інших ангарів. */
export function mastGain(party: Omit<BotParty, 'workshop'>, f: Pick<Fighter, 'region'>): number {
  const radar = sensorRadar(radarRange(party.research, party.campaign.regions), party.base);
  const others = party.intercept.fighters.filter((g) => g.region !== f.region);
  const wide = hangarSensorGain(others, party.geo, radar, f.region, MAST_SENSOR_RANGE);
  return wide - hangarSensorGain(others, party.geo, radar, f.region, SENSOR_RANGE);
}

/** Модуль, який бот хоче на машині id: щогла — першій машині ангара з mastGain > 0 (чи вже зі щоглою), інакше форсаж. */
export function botSystem(party: Omit<BotParty, 'workshop'>, id: number): FighterSystem {
  const fighters = party.intercept.fighters;
  const f = fighters.find((g) => g.id === id);
  if (f === undefined) return 'afterburner';
  if (f.system !== undefined) return f.system;
  // щогла в ангарі вже стоїть чи дістанеться машині з меншим id без модуля (mastGain ангара в них той самий)
  const mastTaken = fighters.some(
    (g) => g.region === f.region && g.id !== id && (g.system === 'mast' || (g.id < id && g.system === undefined))
  );
  return !mastTaken && mastGain(party, f) > 0 ? 'mast' : 'afterburner';
}

/** Скільки ще замовити модуля item: машини без модуля, яким бот хоче саме його, мінус склад і черга. */
export function systemDeficit(party: BotParty, item: SystemItemId): number {
  const lacking = party.intercept.fighters.filter((f) => f.system === undefined && ITEM_OF[botSystem(party, f.id)] === item).length;
  const supply = party.workshop.store[item] + party.workshop.queue.filter((o) => o.id === item).length;
  return Math.max(0, lacking - supply);
}

/**
 * Модуль зі складу — на машину в ангарі (статус «на базі») з порожнім слотом. Обмеження (аудит PR #1120): якщо за 32 тіки
 * виробництва вибір машини змінився (радар чи щогла сусіднього ангара), замовлений модуль лишається на складі — до 80 кр.
 */
export function installBotSystems(party: BotParty): void {
  if (party.workshop.store['sensor-mast'] <= 0 && party.workshop.store.afterburner <= 0) return; // без обходу сітки щотіку
  for (const f of party.intercept.fighters) {
    if (f.system !== undefined || !atBase(f)) continue;
    const item = ITEM_OF[botSystem(party, f.id)];
    if (party.workshop.store[item] > 0) installSystem(party.workshop, party.intercept, item, f.id);
  }
}
