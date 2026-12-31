// п75.4 (Т.723, ADR-0352 п. 18, 19, 22): вироби картки «Тактика» в бою — клітинки «Стрибка» й «Жайвора» (ADR-0366 п. 18),
// прев'ю бонусу шкоди й місце самої картки. Правила — у ядрі (src/core/loot.ts); тут — лише те, що бачить гравець.
import {
  FUSE_DAMAGE,
  MOLE_RANGE,
  SKYLARK_RANGE,
  SKYLARK_VISION,
  VENOM_DAMAGE,
  distance,
  hasTerrainLine,
  hiddenFrom,
  isBlocked,
  isImpassable,
  isInside,
  knownTrapAt,
  seenEnemies,
  type GameState,
  type Unit,
  type Vec2,
} from '../core/combat';
import { BLINK_RANGE } from '../core/enemies';
import { computeVisibleCells } from '../core/map';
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

// Чому «Жайвора» туди не запустити — порядок відмов `launchSkylark` ядра; туман запуску не заважає. null — можна.
export function skylarkBlock(st: GameState, sel: Unit, to: Vec2): string | null {
  if (!isInside(st.map, to)) return ruleUiText({ code: 'skylark.outside', params: {} });
  if (distance(sel.pos, to) > SKYLARK_RANGE) return ruleUiText({ code: 'skylark.range', params: { n: SKYLARK_RANGE } });
  return isBlocked(st.map, to) ? ruleUiText({ code: 'skylark.wall', params: {} }) : null;
}

// Чому «Крота» туди не пустити (ADR-0368 п. 17) — порядок відмов `launchMole` ядра; ворога, якого загін не бачить, ні відмова,
// ні підсвітка не видають. null — можна.
export function moleBlock(st: GameState, sel: Unit, to: Vec2): string | null {
  const on = (p: { pos: Vec2 }): boolean => p.pos.x === to.x && p.pos.y === to.y;
  if (!isInside(st.map, to)) return ruleUiText({ code: 'mole.outside', params: {} });
  if (distance(sel.pos, to) > MOLE_RANGE) return ruleUiText({ code: 'mole.range', params: { n: MOLE_RANGE } });
  if (!hasTerrainLine(st, sel.pos, to)) return ruleUiText({ code: 'mole.los', params: {} });
  const taken =
    isImpassable(st.map, to) ||
    st.units.some((u) => u.alive && u.side === sel.side && on(u)) ||
    seenEnemies(st, sel.side).some(on) ||
    knownTrapAt(st, sel.side, to) !== undefined ||
    (st.traps ?? []).some((x) => x.side === sel.side && on(x));
  return taken ? ruleUiText({ code: 'mole.cell', params: {} }) : null;
}

function cellsWhere(st: GameState, block: (to: Vec2) => string | null): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < st.map.height; y++) for (let x = 0; x < st.map.width; x++) if (block({ x, y }) === null) out.add(x + ',' + y);
  return out;
}
export const skylarkCells = (st: GameState, sel: Unit): Set<string> => cellsWhere(st, (to) => skylarkBlock(st, sel, to));
export const moleCells = (st: GameState, sel: Unit): Set<string> => cellsWhere(st, (to) => moleBlock(st, sel, to));

// Клітинки, які «Жайвір» бачить (чи побачить) над pos, — тим самим правилом, що й туман сторони
export const skylarkZone = (st: GameState, pos: Vec2): Set<string> => computeVisibleCells(st, pos, 'player', SKYLARK_VISION);

// ADR-0379 п. 13: клітинки, які демони бачать через Погляд Розриву над pos, — правилом їхнього туману. Демона, якого загін
// не бачить, тінь у зоні не видає (ADR-0006): клітинки за ним показано, ніби його немає
export function riftSightZone(st: GameState, pos: Vec2): Set<string> {
  const seen = new Set(seenEnemies(st, 'player'));
  const units = st.units.filter((u) => u.side === 'player' || seen.has(u));
  return computeVisibleCells({ ...st, units }, pos, 'alien', SKYLARK_VISION);
}

// Прев'ю бонусу: «Отрута рою» — до першого влучного пострілу, «Вибухова суміш» — до першого вибуху; вжито чи немає — ''.
export function lootNote(st: GameState, sel: Unit | undefined, id: 'venom' | 'fuse'): string {
  const it = sel === undefined ? undefined : st.items?.[sel.id];
  if (it?.loot !== id || it.lootUsed === true) return '';
  return t('in.lootBonus', { item: itemText(id), n: id === 'venom' ? VENOM_DAMAGE : FUSE_DAMAGE });
}

// Місце картки «Тактика»: біля своєї плитки (стовпчик — праворуч, ряд — під нею, на весь екран — над нею), але цілком у
// видимій частині — вікна (#1231) й панелі бою, що обрізає все за своїм краєм (#1330): стовпчик біля краю — картка
// ліворуч від тулбара, ряд — зсунута вліво. Ширша за видиму частину — кнопки переносяться у другий ряд (ADR-0366 п. 17).
const CARD_GAP = 6;
export function placeTactics(card: HTMLElement, tile: HTMLElement, bar: HTMLElement): void {
  const column = bar.offsetHeight >= bar.offsetWidth;
  const full = document.body.classList.contains('battle-full'); // ADR-0346: дії внизу вікна — картка над плиткою
  const panel = bar.closest('.panel')?.getBoundingClientRect();
  const left = Math.max(0, panel?.left ?? 0) + CARD_GAP;
  const right = Math.min(document.documentElement.clientWidth, panel?.right ?? Infinity) - CARD_GAP;
  card.style.maxWidth = right - left + 'px';
  card.style.top =
    (column ? tile.offsetTop : full ? tile.offsetTop - card.offsetHeight - CARD_GAP : tile.offsetTop + tile.offsetHeight + CARD_GAP) + 'px';
  card.style.left = column ? '' : tile.offsetLeft + 'px';
  const over = card.getBoundingClientRect().right - right;
  if (over > 0) card.style.left = (column ? -card.offsetWidth - CARD_GAP : tile.offsetLeft - over) + 'px';
}
