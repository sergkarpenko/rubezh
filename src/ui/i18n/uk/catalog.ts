// п55.3в (Т.537, ADR-0301 п. 9–10): назви, які ядро віддає ідентифікатором, — предмети «Кузні» й казана, зброя,
// протоколи «Лабораторії», типи ворогів, спеціалізації техномантів, звання й розвилки кар'єри. Українські рядки
// беруться з каталогів ядра (не копіюються): текст той самий байт у байт (ADR-0301 п. 13), а ключ —
// `<ділянка>.<ідентифікатор>`; `en/catalog.ts` перелічує кожен ключ (`Dict<typeof CATALOG_UK>`).

import { WORKSHOP_CATALOG, type ItemId } from '../../../core/workshop';
import { WEAPONS, type WeaponId } from '../../../core/weapons';
import { PROJECT_CATALOG, SPEC_NAMES, type ProjectId, type ScientistSpec } from '../../../core/research';
import { ENEMY_KINDS, type EnemyKind } from '../../../core/enemies';
import { BRANCH_NAMES, RANK_NAMES, type CareerBranch } from '../../../core/career';

// `{ id: назва }` → `{ 'префікс.id': назва }` з точним типом ключів (кожен ідентифікатор — свій ключ)
function keyed<P extends string, K extends string>(prefix: P, names: Readonly<Record<K, string>>): Readonly<Record<`${P}.${K}`, string>> {
  return Object.fromEntries(Object.entries<string>(names).map(([id, name]) => [prefix + '.' + id, name])) as Record<`${P}.${K}`, string>;
}
const nameOf = <K extends string>(rec: Readonly<Record<K, { readonly name: string }>>): Readonly<Record<K, string>> =>
  Object.fromEntries(Object.entries<{ readonly name: string }>(rec).map(([id, d]) => [id, d.name])) as Record<K, string>;

export const CATALOG_UK = {
  ...keyed('item', nameOf<ItemId>(WORKSHOP_CATALOG)),
  ...keyed('weapon', nameOf<WeaponId>(WEAPONS)),
  ...keyed('project', nameOf<ProjectId>(PROJECT_CATALOG)),
  ...keyed('enemy', nameOf<EnemyKind>(ENEMY_KINDS)),
  ...keyed('spec', SPEC_NAMES as Readonly<Record<ScientistSpec, string>>),
  ...keyed('rank', { '0': RANK_NAMES[0], '1': RANK_NAMES[1], '2': RANK_NAMES[2], '3': RANK_NAMES[3] }),
  ...keyed('branch', BRANCH_NAMES as Readonly<Record<CareerBranch, string>>),
  'order.interceptor': 'Перехоплювач', // `orderName` ядра
  'trophy.lack': 'Бракує трофеїв: {list}', // `missingTrophies` ядра
  'trophy.count': '{name} {n} з {max}',
};
