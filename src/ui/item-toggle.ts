// п45.2 (Т.443, ADR-0285; рішення власника «М1 · як радиш · фаза»): «видати/зняти» — плитка-перемикач М1,
// однакова у «Спорядженні перед вильотом» і ростері «Загону». Лише картинка; видано — рамка кольору дії і «✓»
// (aria-pressed="true"), на складі — «×N» у куті; натиск видає або знімає. Назва предмета, дія і «на складі N» —
// у aria-label (слова «+ видати» / «− зняти» з кнопки п44.4 переходять сюди); підказку (title) задає місце виклику.
// Чисті функції розмітки: правила видачі (equipItem / unequipItem ядра) — у місці виклику.
import type { LootItemId } from '../core/workshop';
import { attr, itemIconHtml, type ItemIconId } from './item-icon';
import { t } from './i18n';
import { itemText } from './core-names';

export interface ItemTile {
  item: ItemIconId | LootItemId;
  on: boolean; // предмет при бійцеві
  stock: number; // на складі
  px: number; // сторона картинки, CSS px
  avail?: boolean; // ADR-0362: «Спорядити» цього місця покладе річ сюди — бурштинова рамка
}

// Підпис для читача екрана: назва, стан і дія — «Граната — при бійцеві, зняти на склад» / «Граната — видати, на складі 2»
export function itemTileLabel(tile: Pick<ItemTile, 'item' | 'on' | 'stock'>): string {
  return itemText(tile.item) + (tile.on ? t('tile.on') : t('tile.off', { n: tile.stock }));
}

// Вміст плитки: картинка (без власного підпису — підпис у aria-label кнопки), «✓» видано чи «×N» на складі
export function itemTileInner(tile: ItemTile): string {
  return (
    itemIconHtml(tile.item, tile.px, 'itm-icon', true) +
    (tile.on
      ? '<span class="itm-mark" aria-hidden="true">✓</span>'
      : tile.stock > 0
        ? '<span class="itm-n" aria-hidden="true">×' + tile.stock + '</span>'
        : '')
  );
}

// Кнопка-плитка цілком (вікно перед вильотом будує розмітку рядком)
export function itemTileHtml(id: string, tile: ItemTile, title: string): string {
  return (
    '<button type="button" id="' +
    id +
    '" class="itm-tile' +
    (tile.avail === true ? ' gear-avail' : '') +
    '" aria-pressed="' +
    tile.on +
    '" aria-label="' +
    attr(itemTileLabel(tile)) +
    '" title="' +
    attr(title) +
    '">' +
    itemTileInner(tile) +
    '</button>'
  );
}
