// src/ui/betrayal-texts.ts (п36.7, ADR-0270; рішення власника 07.12.2026 кнопкою «Тексти як є · схвалюю»): голови
// районів у текстах «Зради в місті» — відмінки й рід (зрадник / зрадниця), рядки «Мети кампанії» й екрана перемоги.
// Тексти — дослівно з переліку на картці п36.7; рід і відмінок — за головою, якого стосується рядок.

import type { RegionId } from '../core/regions';

/** Голова району, називний («бригадир Остап»). */
export const HEAD_NOM: Record<RegionId, string> = {
  west: 'боцман Гнат',
  north: 'радниця Ілона',
  east: 'бригадир Остап',
  south: 'стара Ганна',
};
/** Ім'я голови (перелік підозрюваних і кнопки звинувачення). */
export const HEAD_SHORT: Record<RegionId, string> = { west: 'Гнат', north: 'Ілона', east: 'Остап', south: 'Ганна' };
/** «Слід знімає підозру з …» — з прийменником. */
export const HEAD_FROM: Record<RegionId, string> = {
  west: 'з боцмана Гната',
  north: 'з радниці Ілони',
  east: 'з бригадира Остапа',
  south: 'зі старої Ганни',
};
/** Знахідний («Зрадника, бригадира Остапа, викрито»). */
export const HEAD_ACC: Record<RegionId, string> = {
  west: 'боцмана Гната',
  north: 'радницю Ілону',
  east: 'бригадира Остапа',
  south: 'стару Ганну',
};
const FEMALE: readonly RegionId[] = ['north', 'south'];

/** «зрадник» / «зрадниця» за родом голови. */
export function traitorWord(id: RegionId): string {
  return FEMALE.includes(id) ? 'зрадниця' : 'зрадник';
}
/** Знахідний: «Зрадника» / «Зрадницю» (з великої — початок речення). */
export function traitorAcc(id: RegionId): string {
  return FEMALE.includes(id) ? 'Зрадницю' : 'Зрадника';
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export { cap };
