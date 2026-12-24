// п75.4 (Т.723, ADR-0352 п. 18, 19, 22): вироби зі здобичі в бою — клітинки «Стрибка», прев'ю бонусу шкоди й місце картки
// «Тактика». Правила — у ядрі (src/core/loot.ts); тут — лише те, що бачить гравець.
import {
  FUSE_DAMAGE,
  VENOM_DAMAGE,
  distance,
  hiddenFrom,
  isImpassable,
  isInside,
  type GameState,
  type Unit,
  type Vec2,
} from '../core/combat';
import { BLINK_RANGE } from '../core/enemies';
import { itemText } from './core-names';
import { t } from './i18n';
import { ruleUiText } from './rule-text';

// Чому у клітинку не стрибнути — порядок відмов `useBlink` ядра, але за видимим гравцеві: невидимий привид клітинку не
// вирізає (підсвітка його не видає; у спробу ядро відповість «зайнята»). null — можна.
export function blinkBlock(st: GameState, sel: Unit, to: Vec2, vis: ReadonlySet<string>): string | null {
  if (distance(sel.pos, to) > BLINK_RANGE) return ruleUiText({ code: 'blink.range', params: { n: BLINK_RANGE } });
  if (!vis.has(to.x + ',' + to.y)) return ruleUiText({ code: 'blink.unseen', params: {} });
  if (isImpassable(st.map, to)) return ruleUiText({ code: 'blink.blocked', params: {} });
  const taken = st.units.some((u) => u.alive && u.pos.x === to.x && u.pos.y === to.y && !hiddenFrom(st, u, 'player'));
  return taken ? ruleUiText({ code: 'blink.occupied', params: {} }) : null;
}

// Клітинки, куди боєць може стрибнути (ключі «x,y») — для підсвітки зведеного «Стрибка».
export function blinkCells(st: GameState, sel: Unit, vis: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (let y = sel.pos.y - BLINK_RANGE; y <= sel.pos.y + BLINK_RANGE; y++)
    for (let x = sel.pos.x - BLINK_RANGE; x <= sel.pos.x + BLINK_RANGE; x++)
      if (isInside(st.map, { x, y }) && blinkBlock(st, sel, { x, y }, vis) === null) out.add(x + ',' + y);
  return out;
}

// Прев'ю бонусу: «Отрута рою» — до першого влучного пострілу, «Вибухова суміш» — до першого вибуху; вжито чи немає — ''.
export function lootNote(st: GameState, sel: Unit | undefined, id: 'venom' | 'fuse'): string {
  const it = sel === undefined ? undefined : st.items?.[sel.id];
  if (it?.loot !== id || it.lootUsed === true) return '';
  return t('in.lootBonus', { item: itemText(id), n: id === 'venom' ? VENOM_DAMAGE : FUSE_DAMAGE });
}

// Місце картки «Тактика»: біля своєї плитки (стовпчик — праворуч, ряд — під нею, на весь екран — над нею), але в межах
// вікна (#1231): стовпчик біля правого краю — картка ліворуч від тулбара, ряд — зсунута вліво.
const CARD_GAP = 6;
export function placeTactics(card: HTMLElement, tile: HTMLElement, bar: HTMLElement): void {
  const column = bar.offsetHeight >= bar.offsetWidth;
  const full = document.body.classList.contains('battle-full'); // ADR-0346: дії внизу вікна — картка над плиткою
  card.style.top =
    (column ? tile.offsetTop : full ? tile.offsetTop - card.offsetHeight - CARD_GAP : tile.offsetTop + tile.offsetHeight + CARD_GAP) + 'px';
  card.style.left = column ? '' : tile.offsetLeft + 'px';
  const over = card.getBoundingClientRect().right + CARD_GAP - document.documentElement.clientWidth;
  if (over > 0) card.style.left = (column ? -card.offsetWidth - CARD_GAP : tile.offsetLeft - over) + 'px';
}
