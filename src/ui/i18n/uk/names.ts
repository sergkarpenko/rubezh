// п55.3а (Т.528, ADR-0301 п. 9–10): назви, які ядро віддає ідентифікатором, — райони (називний і місцевий відмінок),
// голови районів у текстах «Зради в місті» (відмінки й рід), трофей «чемпіон» (типи ворогів — `catalog.ts`, п55.3в).
// Рядки — дослівно літерали, які вони замінили (ADR-0301 п. 13); тип ключів задає цей файл (`en/names.ts` —
// `Dict<typeof NAMES_UK>`).

import type { Entry } from '../../i18n';

export const NAMES_UK = {
  'region.west': 'Порт',
  'region.north': 'Шпилі',
  'region.east': 'Промзона',
  'region.south': 'Нетрі',
  'regionIn.west': 'Порту',
  'regionIn.north': 'Шпилях',
  'regionIn.east': 'Промзоні',
  'regionIn.south': 'Нетрях',
  'head.west': 'боцман Гнат',
  'head.north': 'радниця Ілона',
  'head.east': 'бригадир Остап',
  'head.south': 'стара Ганна',
  'headShort.west': 'Гнат',
  'headShort.north': 'Ілона',
  'headShort.east': 'Остап',
  'headShort.south': 'Ганна',
  'headFrom.west': 'з боцмана Гната',
  'headFrom.north': 'з радниці Ілони',
  'headFrom.east': 'з бригадира Остапа',
  'headFrom.south': 'зі старої Ганни',
  'headAcc.west': 'боцмана Гната',
  'headAcc.north': 'радницю Ілону',
  'headAcc.east': 'бригадира Остапа',
  'headAcc.south': 'стару Ганну',
  'traitor.m': 'зрадник',
  'traitor.f': 'зрадниця',
  'traitorAcc.m': 'Зрадника',
  'traitorAcc.f': 'Зрадницю',
  'trophy.champion': 'чемпіон',
} as const satisfies Readonly<Record<string, Entry>>;
