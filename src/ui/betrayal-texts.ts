// src/ui/betrayal-texts.ts (п36.7, ADR-0270; рішення власника 07.12.2026 кнопкою «Тексти як є · схвалюю»): голови
// районів у текстах «Зради в місті» — відмінки й рід (зрадник / зрадниця), рядки «Мети кампанії» й екрана перемоги.
// Тексти — дослівно з переліку на картці п36.7; рід і відмінок — за головою, якого стосується рядок.
// п55.3а (Т.528, ADR-0301 п. 9): рядки — у словнику `names` (`src/ui/i18n/<мова>/names.ts`) за ідентифікатором району.

import type { RegionId } from '../core/regions';
import { t } from './i18n';
import { NAMES_UK } from './i18n/uk/names';

/** Голова району, називний («бригадир Остап»). */
export const headNom = (id: RegionId): string => t(`head.${id}`);
/** Ім'я голови (перелік підозрюваних і кнопки звинувачення). */
export const headShort = (id: RegionId): string => t(`headShort.${id}`);
/** Знахідний («Зрадника, бригадира Остапа, викрито»). */
export const headAcc = (id: RegionId): string => t(`headAcc.${id}`);
const FEMALE: readonly RegionId[] = ['north', 'south'];

/** «зрадник» / «зрадниця» за родом голови. */
export function traitorWord(id: RegionId): string {
  return FEMALE.includes(id) ? t('traitor.f') : t('traitor.m');
}
/** Українською — для журналу (п55.4): він ще не перекладений, тож рядок не змішує мови в `?lang=en`. */
export function traitorWordUk(id: RegionId): string {
  return FEMALE.includes(id) ? NAMES_UK['traitor.f'] : NAMES_UK['traitor.m'];
}
/** Знахідний: «Зрадника» / «Зрадницю» (з великої — початок речення). */
export function traitorAcc(id: RegionId): string {
  return FEMALE.includes(id) ? t('traitorAcc.f') : t('traitorAcc.m');
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export { cap };
