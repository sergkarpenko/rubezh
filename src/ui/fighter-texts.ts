// п55.3б (Т.536, ADR-0301 п. 9): перехоплювач словами — стан, дистанція бою й місце на базі мовою інтерфейсу. Ядро
// віддає кириличні ідентифікатори формату сейва (`FighterStatus`, `InterceptChoice`); ключ словника — латиницею.

import type { Fighter, FighterStatus, InterceptChoice } from '../core/intercept';
import type { RegionId } from '../core/regions';
import { t } from './i18n';
import { regionName } from './text';

const STATUS_SLUG = { 'на базі': 'base', погоня: 'chase', бій: 'fight', ремонт: 'repair' } as const satisfies Record<FighterStatus, string>;
const RANGE_SLUG = { далека: 'far', середня: 'mid', впритул: 'close', відступ: 'retreat' } as const satisfies Record<
  InterceptChoice,
  string
>;

export const fighterStatus = (s: FighterStatus): string => t(`fighter.status.${STATUS_SLUG[s]}`);
export const rangeName = (c: InterceptChoice): string => t(`range.${RANGE_SLUG[c]}`);

/** Де стоїть перехоплювач (як `baseWhere` ядра): «Шпилі» — «у вузлі «Рубіж»», решта — «в ангарі «Промзона»». */
export const fighterWhere = (region: RegionId): string =>
  region === 'north' ? t('where.node') : t('where.hangar', { region: regionName(region) });

// п19.4: id кнопок картки перехоплювача — у першого (id 1) без суфікса (як до п19.4: порада
// «Наступний крок», тести), в інших — «-<id>».
export function fighterBtnId(base: string, f: Pick<Fighter, 'id'>): string {
  return f.id === 1 ? base : base + '-' + f.id;
}
