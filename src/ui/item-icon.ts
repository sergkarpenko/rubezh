// п44.2 (ADR-0284; рішення власника «Як радиш · фаза»): мальовані картинки предметів «Кузні» й рецептів казана
// (Gemini через Chrome власника, стиль С1 — 3/4, прозоре тло; аркуш assets/item-icons.png, клітинка 96 × 96,
// порядок — ITEM_ICON_IDS; конвертер — scripts/assets/convert_items_t436.py).
// Чисті функції: id → HTML з CSS-спрайтом; назва — у title (підказка) і aria-label, або aria-hidden поруч із назвою.
import { isLootItem, type ItemId, type LootItemId } from '../core/workshop';
import { itemText } from './core-names';
import { lootFlaskHtml } from './loot-icon';
import itemIconsUrl from '../../assets/item-icons.png';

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
export type ItemIconId = (typeof ITEM_ICON_IDS)[number];

// п75.4: виріб зі здобичі — значок кодом (loot-icon.ts), клітинки аркуша до п75.5 не має
export function hasItemIcon(id: string): id is ItemIconId | LootItemId {
  return isLootItem(id) || (ITEM_ICON_IDS as readonly string[]).includes(id);
}

// п45.2 (аудит PR #831): спільне екранування атрибута — і для плитки «видати/зняти» (item-toggle.ts)
export const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Картинка size × size CSS px. decorative — поруч уже є назва: без підпису, aria-hidden;
// 'label' (п44.4) — картинка замість слова на кнопці зі своєю підказкою: назва лише в aria-label, без title,
// щоб наведення на картинку показувало підказку кнопки (ефект предмета), а не саму назву.
export function itemIconHtml(id: ItemIconId | LootItemId, size: number, cls = 'itm-icon', decorative: boolean | 'label' = false): string {
  const name = attr(itemText(id));
  return (
    '<span class="' +
    cls +
    '" data-item="' +
    id +
    (decorative === true
      ? '" aria-hidden="true'
      : '" role="img" aria-label="' + name + (decorative === 'label' ? '' : '" title="' + name)) +
    '" style="width:' +
    size +
    'px;height:' +
    size +
    (isLootItem(id)
      ? 'px">' + lootFlaskHtml(id)
      : 'px;background-image:url(' +
        itemIconsUrl +
        ');background-size:' +
        size * ITEM_ICON_IDS.length +
        'px ' +
        size +
        'px;background-position:' +
        -ITEM_ICON_IDS.indexOf(id) * size +
        'px 0">') +
    '</span>'
  );
}
