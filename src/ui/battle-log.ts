// Т.575 (ADR-0309 п. 2; Supersedes ADR-0307 п. 3, 8, 9): журнал у бою — те саме модальне вікно поверх гри, що й поза
// боєм (src/ui/log-badge.ts); висувної панелі п58.3 з ручкою більше немає. Вікна без колонки журналу (усе, крім
// ≥ 1280 px і 8:5, COLUMN_QUERY) у бою журналу не показують, доки гравець не відкриє вікно кнопкою «Журнал» у стрічці
// бою (`#btn-blog`), значком журналу в шапці чи клавішею L. Від 1280 px і 8:5 — колонка праворуч, як до п58.3 (CSS
// `responsive.css`), а вікно відкривається поверх неї тими самими кнопками.
// Фільтр «Бій» (ADR-0307 EARS 8): старт бою вмикає його за будь-якої компоновки, кінець бою повертає фільтр, що був до бою.
// Шар відображення (ADR-0037): ядро не зачіпається.

import { el } from './dom';
import { t } from './i18n';
import { journalIcon } from './journal-icon';
import type { LogFilter } from './journal';

// та сама умова, що колонка журналу в бою (`responsive.css`, Т.32)
const COLUMN_QUERY = '(min-width: 1280px) and (min-height: 520px) and (min-aspect-ratio: 8/5)';

export interface BattleLogDeps {
  filter(): LogFilter;
  setFilter(f: LogFilter): void;
  column?: () => boolean; // тести підставляють своє (jsdom без matchMedia — без колонки)
  toggle(): void; // відкрити чи закрити вікно журналу (log-badge)
  onLayout?: () => void; // зміна медіазапиту колонки — main синхронізує вікно журналу
}

export interface BattleLog {
  column(): boolean; // у бою журнал видно колонкою праворуч
  sync(inBattle: boolean): void; // після renderAll і зміни медіазапиту
}

export function createBattleLog(deps: BattleLogDeps): BattleLog {
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(COLUMN_QUERY) : null;
  const column = deps.column ?? (() => media?.matches ?? false);
  const btn = el<HTMLButtonElement>('btn-blog');
  let inBattle = false;
  let before: LogFilter | null = null; // фільтр до бою
  let lang = ''; // підпис кнопки, з яким її збудовано (аудит PR #994: не перебудовувати щокадру)

  function label(): void {
    // значок «Усе» журналу і підпис; у низькому альбомі телефона підпис схований (CSS) — назва лишається для зчитувача
    if (lang !== t('shell.journal')) {
      lang = t('shell.journal');
      const txt = document.createElement('span');
      txt.className = 'blog-txt';
      txt.textContent = lang;
      btn.replaceChildren(journalIcon('all', 18, 'tab-ic'), txt);
    }
    // aria-expanded кнопки ставить log-badge (стан вікна журналу)
  }

  function sync(battle: boolean): void {
    if (battle && !inBattle) {
      before = deps.filter();
      deps.setFilter('battle');
    } else if (!battle && inBattle && before !== null) {
      deps.setFilter(before);
      before = null;
    }
    inBattle = battle;
    document.body.classList.toggle('blog-btn', battle && !column()); // кнопка «Журнал» стрічки бою (journal.css)
    label();
  }

  btn.onclick = () => deps.toggle();
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- старий Safari (iOS < 14) не має addEventListener у MediaQueryList
  media?.addEventListener?.('change', () => {
    sync(inBattle);
    deps.onLayout?.();
  });

  return { column, sync };
}
