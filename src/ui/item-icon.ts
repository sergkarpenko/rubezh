// п44.2 (ADR-0284; рішення власника «Як радиш · фаза»): мальовані картинки предметів «Кузні» й рецептів казана
// (Gemini через Chrome власника, стиль С1 — 3/4, прозоре тло; аркуш assets/item-icons.png, клітинка 96 × 96,
// порядок — ITEM_ICON_IDS; конвертер — scripts/assets/convert_items_t436.py).
// Чисті функції: id → HTML з CSS-спрайтом; назва — у title (підказка) і aria-label, або aria-hidden поруч із назвою.
import { robotIconHtml } from './robot-icon';
import { LOOT_IDS, isLootItem, type ItemId, type LootItemId } from '../core/workshop';
import { itemText } from './core-names';
import itemIconsUrl from '../../assets/item-icons.png';
import lootIconsUrl from '../../assets/loot-icons.webp';
import moleIconUrl from '../../assets/mole-icon.webp';
import skylarkIconUrl from '../../assets/skylark-icon.webp';

// Предмети з власною картинкою: 8 спорядження, 3 модулі, 4 рецепти, 2 модулі слота «система» (п67.4, Т.652; конвертер —
// scripts/assets/convert_p67_t652.py); зброя — weapon-icon.ts.
export const ITEM_ICON_IDS = [
  'medkit',
  'grenade',
  'optics',
  'armor',
  'light-armor',
  'gun-module',
  'breach-charge',
  'jammer',
  'scope',
  'mag',
  'long-barrel',
  'stim',
  'shield',
  'elixir',
  'smoke',
  'sensor-mast',
  'afterburner',
] as const satisfies readonly ItemId[];
// ADR-0366 п. 21, ADR-0368 п. 45: «Жайвір» і «Кріт» — свої файли з однієї клітинки (конвертери — scripts/assets/
// convert_p82_t783.py і convert_p83_t794.py); менші за 4 КБ, тож Vite вписує їх у код як data: — окремого запиту й запису
// в кеші PWA немає
const OWN_FILE = { skylark: skylarkIconUrl, mole: moleIconUrl } as const;
// ADR-0381 п. 35–36: «Борсука» до малюнка Gemini малює код (robot-icon.ts)
export type ItemIconId = (typeof ITEM_ICON_IDS)[number] | keyof typeof OWN_FILE | 'robot';

// п75.5 (Т.724, ADR-0355): вироби зі здобичі — окремий аркуш loot-icons.webp зі своєю палітрою, порядок — LOOT_IDS
// (конвертер — scripts/assets/convert_p75_t724.py)
export function hasItemIcon(id: string): id is ItemIconId | LootItemId {
  return id === 'robot' || isLootItem(id) || id === 'skylark' || id === 'mole' || (ITEM_ICON_IDS as readonly string[]).includes(id);
}

// п45.2 (аудит PR #831): спільне екранування атрибута — і для плитки «видати/зняти» (item-toggle.ts)
export const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Картинка size × size CSS px. decorative — поруч уже є назва: без підпису, aria-hidden;
// 'label' (п44.4) — картинка замість слова на кнопці зі своєю підказкою: назва лише в aria-label, без title,
// щоб наведення на картинку показувало підказку кнопки (ефект предмета), а не саму назву.
export function itemIconHtml(id: ItemIconId | LootItemId, size: number, cls = 'itm-icon', decorative: boolean | 'label' = false): string {
  const name = attr(itemText(id));
  const loot = isLootItem(id);
  const aria =
    decorative === true ? '" aria-hidden="true' : '" role="img" aria-label="' + name + (decorative === 'label' ? '' : '" title="' + name);
  if (id === 'robot') return '<span class="' + cls + ' itm-code" data-item="robot' + aria + '">' + robotIconHtml(size) + '</span>';
  const [url, cells, cell] = loot
    ? [lootIconsUrl, LOOT_IDS.length, LOOT_IDS.indexOf(id)]
    : id === 'skylark' || id === 'mole'
      ? [OWN_FILE[id], 1, 0]
      : [itemIconsUrl, ITEM_ICON_IDS.length, ITEM_ICON_IDS.indexOf(id)];
  return (
    '<span class="' +
    cls +
    '" data-item="' +
    id +
    (loot ? '" data-loot="' : '') +
    aria +
    '" style="width:' +
    size +
    'px;height:' +
    size +
    'px;background-image:url(' +
    url +
    ');background-size:' +
    size * cells +
    'px ' +
    size +
    'px;background-position:' +
    (cell === 0 ? 0 : -cell * size) +
    'px 0"></span>'
  );
}
