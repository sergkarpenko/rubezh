// П14.6 (ADR-0072/0066), Т.123 (ADR-0114): іконки вкладок — векторні, з
// src/ui/icons.ts (до Т.123 — піксель-матриці 12 × 12 на канві). Оформлює
// існуючі кнопки фільтрів журналу (#log-tabs, data-filter; п28.2 — вкладок колонки «Загін · Вузол» немає): svg ставиться перед текстом — DOM-контракти П11.6
// (id, класи, dataset, textContent) не змінюються. Малюється один раз при
// створенні (idle → 0 перерисовок, ADR-0029), без RNG (ADR-0003).

import { ICONS, createIcon, setIconText, type IconName } from './icons';
import { JOURNAL_TAB_ICON_PX, isJournalIconId, journalIcon } from './journal-icon';

// Оформити кнопки вкладок (idempotent: повторний виклик не дублює іконки).
// #log-tabs — статична розмітка index.html; п52.4 (Т.498, ADR-0293): значок — клітинка атласу Gemini за data-filter
// («Вузол» — база = вузол «Рубіж», термінологія ADR-0064), до п52.4 — векторна іконка.
export function decorateTabButtons(): void {
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('#log-tabs button'))) {
    const key = btn.dataset.filter ?? '';
    if (!isJournalIconId(key) || btn.querySelector('.tab-ic') !== null) continue;
    btn.insertBefore(journalIcon(key, JOURNAL_TAB_ICON_PX, 'tab-ic'), btn.firstChild); // текст лишається після іконки
  }
}

// Т.128 (ADR-0117): іконки заголовків панелей і кнопок за атрибутом data-icon (index.html, вікно «Меню»):
// svg перед текстом, раз (idempotent); кнопкам, чий підпис рендер міняє, іконку ставить сам рендер (setIconText).
export function decorateIcons(root: ParentNode = document): void {
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-icon]'))) {
    const name = node.dataset.icon as IconName;
    if (!(name in ICONS) || node.querySelector(':scope > svg') !== null) continue;
    if (node.tagName === 'BUTTON') setIconText(node, name, node.textContent);
    else node.insertBefore(createIcon(name, 'h-icon'), node.firstChild);
  }
}

// Т.577 (ADR-0311): кнопки-значки без підпису за атрибутом data-glyph (шапка, «Журнал» і «Усе поле» в бою): svg
// першим дочірнім, раз (idempotent); назва — у aria-label і title (src/ui/relang.ts), інший вміст кнопки лишається
// (число нових на значку журналу).
export function decorateGlyphs(root: ParentNode = document): void {
  for (const btn of Array.from(root.querySelectorAll<HTMLElement>('[data-glyph]'))) {
    const name = btn.dataset.glyph as IconName;
    if (!(name in ICONS) || btn.querySelector(':scope > svg.btn-glyph') !== null) continue;
    btn.prepend(createIcon(name, 'btn-glyph'));
  }
}
