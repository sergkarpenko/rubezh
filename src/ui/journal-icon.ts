// п52.4 (Т.498, ADR-0293): значки категорій журналу — аркуш Gemini assets/journal-icons.png (320 × 64, клітинки
// 64 × 64 у порядку JOURNAL_ICON_IDS; конвертер — scripts/assets/convert_journal_icons_t498.py). Ті самі значки —
// у записах журналу (категорія запису) і на вкладках-фільтрах (#log-tabs, «Усе» — лише там); у темах — той самий
// атлас, колір категорії дає кільце кодом (index.html). Декоративні (aria-hidden): назва — у тексті вкладки й запису.
import journalIconsUrl from '../../assets/journal-icons.png';

export const JOURNAL_ICON_IDS = ['all', 'geo', 'econ', 'battle', 'base'] as const;
export type JournalIconId = (typeof JOURNAL_ICON_IDS)[number];

// п65.2 (Т.632, ADR-0325, журнал А): значок запису — 28 px (до п65.2 — 20 px), вкладки-фільтра — 24 px (до — 18 px).
// Атлас 64 × 64 не перемальовано: 28 px на 2× — 56 px з 64.
export const JOURNAL_ENTRY_ICON_PX = 28;
export const JOURNAL_TAB_ICON_PX = 24;

export function isJournalIconId(key: string): key is JournalIconId {
  return (JOURNAL_ICON_IDS as readonly string[]).includes(key);
}

// Значок size × size CSS px: span з клітинкою атласу фоном (без тексту — textContent запису й вкладки не змінюється).
export function journalIcon(id: JournalIconId, size: number, cls: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.dataset.cell = id; // не data-icon: його читає decorateIcons (tab-icons.ts) і додає svg
  s.setAttribute('aria-hidden', 'true');
  s.style.width = size + 'px';
  s.style.height = size + 'px';
  s.style.backgroundImage = 'url(' + journalIconsUrl + ')';
  s.style.backgroundSize = size * JOURNAL_ICON_IDS.length + 'px ' + size + 'px';
  s.style.backgroundPosition = -JOURNAL_ICON_IDS.indexOf(id) * size + 'px 0';
  return s;
}
