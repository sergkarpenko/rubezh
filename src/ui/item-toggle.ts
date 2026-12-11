// п45.2 (Т.443, ADR-0285; рішення власника «М1 · як радиш · фаза»): «видати/зняти» — плитка-перемикач М1,
// однакова у «Спорядженні перед вильотом» і ростері «Загону». Лише картинка; видано — рамка кольору дії і «✓»
// (aria-pressed="true"), на складі — «×N» у куті; натиск видає або знімає. Назва предмета, дія і «на складі N» —
// у aria-label (слова «+ видати» / «− зняти» з кнопки п44.4 переходять сюди); підказку (title) задає місце виклику.
// Чисті функції розмітки: правила видачі (equipItem / unequipItem ядра) — у місці виклику.
import { itemName } from '../core/workshop';
import { itemIconHtml, type ItemIconId } from './item-icon';

export interface ItemTile {
  item: ItemIconId;
  on: boolean; // предмет при бійцеві
  stock: number; // на складі
  px: number; // сторона картинки, CSS px
}

// Підпис для читача екрана: назва, стан і дія — «Граната — при бійцеві, зняти на склад» / «Граната — видати, на складі 2»
export function itemTileLabel(t: Pick<ItemTile, 'item' | 'on' | 'stock'>): string {
  return itemName(t.item) + (t.on ? ' — при бійцеві, зняти на склад' : ' — видати, на складі ' + t.stock);
}

// Вміст плитки: картинка (без власного підпису — підпис у aria-label кнопки), «✓» видано чи «×N» на складі
export function itemTileInner(t: ItemTile): string {
  return (
    itemIconHtml(t.item, t.px, 'itm-icon', true) +
    (t.on
      ? '<span class="itm-mark" aria-hidden="true">✓</span>'
      : t.stock > 0
        ? '<span class="itm-n" aria-hidden="true">×' + t.stock + '</span>'
        : '')
  );
}

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Кнопка-плитка цілком (вікно перед вильотом будує розмітку рядком)
export function itemTileHtml(id: string, t: ItemTile, title: string): string {
  return (
    '<button type="button" id="' +
    id +
    '" class="itm-tile" aria-pressed="' +
    t.on +
    '" aria-label="' +
    attr(itemTileLabel(t)) +
    '" title="' +
    attr(title) +
    '">' +
    itemTileInner(t) +
    '</button>'
  );
}
