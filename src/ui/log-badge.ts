// Т.575 (ADR-0309) змінив це: значок #btn-log у шапці перед «Меню», пункт і крапку прибрано; нижче — історія.
// п39.3 (Т.393, ADR-0276 п. 3; рішення власника «Рамка Gemini · схвалюю» 08.12.2026): журнал відкривається пунктом
// «Журнал» у «Меню» під «Як грати» (#btn-menu-log, розмітка — src/ui/screens.ts) з числом нових записів; на кнопці «Меню»
// у шапці — крапка (клас `menu-news`), поки є нові. Значка в заголовку «Геосцени» (Т.268) і в шапці смуги вкладок (п28.3)
// більше немає. Що лишилось від значка: компоновки (класи body.log-badged, body.log-head), розгорнутий журнал з фільтрами
// на місці «Операцій» (на смузі вкладок — на весь екран) і «✕», що його закриває; у бою пункт розгортає журнал-смугу.
// Т.414 (ADR-0280): розгорнутий журнал поза боєм — модальне вікно поверх гри (body.log-modal, тло #log-backdrop) за будь-якої
// компоновки; «на місці «Операцій»» і «на весь екран між шапкою і смугою» нижче — історія до Т.414.
// Історія до п39.3:
// Т.268 (ADR-0219; зауваження власника з iPad 01.12.2026, рішення «Т.268 — iPad, значок на дотику»): журнал на дотику
// без смуги вкладок (iPad в альбомі — компоновка десктопа) — значок із лічильником нових записів у заголовку
// «Геосцени» замість смуги під мапою; тап відкриває журнал з фільтрами (до п28.2 — у вільному місці під мапою, з п28.2 — на місці «Операцій»),
// «✕» закриває.
// Перемикач «Місто · База» на цій компоновці — у тому ж заголовку, після значка: не стрибає між кутами картини
// і не накриває ні мапу, ні картину бази. З мишею і в бою — як на `main` (клас не стоїть). До п28.3 у смузі вкладок
// (`geo-tabbed`) той самий лічильник був на кнопці «Журнал». Шар відображення (ADR-0037), ядро не зачіпається.
// п28.2 (ADR-0228 п. 8; рішення власника Т.280 «А. Операції під мапою», Т.281 «А. На місці «Операцій»»): значок — за
// будь-якого вказівника, поза смугою вкладок (до п28.3) і поза боєм (до п28.2 — лише дотик ширше за 1100 px, LOG_BADGE_QUERY);
// під мапою тепер панель «Операції», а розгорнутий журнал — вікном на її місці.
// п28.3 (ADR-0228 п. 10, ADR-0230; рішення власника Т.280 «Значок скрізь», Т.282 «А. У шапці»): і на смузі вкладок
// дотику (`geo-tabbed`, телефон і iPad у портреті) — значок у липкій шапці праворуч від «Наступного кроку» (`#next-step-slot`),
// видно на кожній вкладці; тап — журнал з фільтрами на весь екран між шапкою і смугою, «✕» чи тап по вкладці — назад.
// Поради немає (повітряний бій, банкрутство, кінець кампанії — `next-step.ts`) — значок у ряду кнопок шапки (аудит PR #604):
// окремий рядок лише зі значком забрав би 44 px у мапи на телефоні саме в повітряному бою.
// Вкладки «Журнал» більше немає; поза боєм значок — завжди (`log-badged`), у бою — смуга, як на `main`.

// Т.575 (ADR-0309 п. 1–2; Supersedes ADR-0276 п. 3 і ADR-0307 п. 3): журнал — окремою кнопкою-значком у шапці перед
// «Меню» (`#btn-log`, значок «Усе» аркуша журналу) з числом нових записів у куті; пункту «Журнал» у «Меню» і крапки
// на «Меню» більше немає. Вікно журналу — те саме модальне вікно Т.414 і в бою (висувну панель п58.3 прибрано); у бою
// на ≥ 1280 px і 8:5 журнал ще й колонкою праворуч, як до п58.3.

import { el } from './dom';
import { t } from './i18n';
import { journalIcon } from './journal-icon';

// Лічильник нових записів: понад 99 — «99+».
export function badgeText(n: number): string {
  return n > 99 ? '99+' : String(n);
}

export interface LogBadgeDeps {
  unread(): number; // записи після останнього прочитання (Journal.unread)
  markRead(): void;
  tabbed(): boolean; // діє смуга вкладок (GeoTabs.on): «Місто · База» не в заголовку (до Т.414 — і журнал на весь екран, п28.3)
  // п28.2: дотик — заголовок Т.268 («Місто · База» у заголовку «Геосцени»); миша — перемикач у куті сцени;
  // тести підставляють своє, без matchMedia (jsdom) — миша
  coarse?: () => boolean;
  // Т.422 (#792): журнал відкрито будь-яким шляхом (клавіша L, значок у шапці, «Журнал (L)» плашки) — main
  // ховає плашку зупинки (src/ui/stop-banner.ts), щоб вона не лишалась під вікном журналу
  onOpen?: () => void;
  // Т.575: у бою журнал перед очима колонкою праворуч (≥ 1280 px і 8:5, src/ui/battle-log.ts); типово — ні
  column?: () => boolean;
}

export interface LogBadge {
  on(): boolean; // компоновка поза боєм: журнал схований, відкривається вікном (кнопка в шапці, L)
  open(): boolean; // журнал розгорнуто
  setOpen(open: boolean): void;
  toggle(): void;
  sync(inBattle?: boolean): void; // після renderAll, зміни вкладки чи медіазапиту і нового запису журналу
}

const COARSE = '(pointer: coarse)';

// елемент видно: у документі, без display: none у себе й предків (checkVisibility; старий Safari — getClientRects)
function shown(e: HTMLElement): boolean {
  if (!e.isConnected) return false;
  if (typeof e.checkVisibility === 'function') return e.checkVisibility();
  return !e.closest('.hidden') && getComputedStyle(e).display !== 'none';
}

export function createLogBadge(deps: LogBadgeDeps): LogBadge {
  const coarseMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(COARSE) : null;
  const coarse = deps.coarse ?? (() => coarseMedia?.matches ?? false);
  const journal = el('journal');
  const expand = el<HTMLButtonElement>('btn-log-expand');
  const button = el<HTMLButtonElement>('btn-log');
  button.prepend(journalIcon('all', 22, 'tab-ic'));
  let opener: HTMLElement | null = null; // кнопка, що відкрила вікно (фокус повертається на неї)
  let inBattle = false;
  let badged = false; // поза боєм (CSS-компоновки геосцени body.log-badged)
  let inHead = false; // badged && дотик поза смугою: «Місто · База» — у заголовку «Геосцени» (Т.268)
  let inSlot = false; // п28.3: смуга вкладок (Т.414: журнал — вікно поверх гри, як і без смуги)

  const isOpen = (): boolean => journal.classList.contains('expanded');

  // п55.7 (Т.532): підписи — мовою інтерфейсу на мить синхронізації (перемикання мови — `sync()`)
  function label(): void {
    const open = isOpen();
    // відкрите вікно — «✕» (рішення власника Т.268: закриття — ✕); Т.575 — і в бою (вікно)
    expand.textContent = open ? '✕' : t('shell.expand');
    if (open) {
      expand.setAttribute('aria-label', t('shell.closeJournal'));
      expand.title = t('shell.closeJournal');
    } else {
      expand.removeAttribute('aria-label');
      expand.title = t('shell.expandTitle');
    }
    expand.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-expanded', String(open));
    document.getElementById('btn-blog')?.setAttribute('aria-expanded', String(open)); // «Журнал» стрічки бою
  }

  // журнал перед очима: відкрите вікно, а в бою — і колонка праворуч
  function visible(): boolean {
    return isOpen() || (inBattle && (deps.column?.() ?? false));
  }

  // перемикач «Місто · База»: на дотику поза смугою — у заголовку «Геосцени» після назви, притиснутий праворуч
  // (CSS body.log-head), «Наступний крок» — останнім у DOM, як на екрані (порядок Tab); інакше — у куті сцени, а
  // «Наступний крок» — одразу після «Геосцена»
  function placeView(): void {
    const view = el('geo-view');
    const head = el('geo-head');
    const step = document.getElementById('next-step');
    if (inHead) {
      const title = head.querySelector('h2');
      if (title !== null && title.nextElementSibling !== view) title.after(view);
      if (step !== null && step.parentElement === head && head.lastElementChild !== step) head.appendChild(step);
      return;
    }
    if (view.parentElement !== el('geo-stage')) el('geo-stage').prepend(view);
  }

  // Т.575 (ADR-0309 п. 1): число нових — у куті кнопки журналу в шапці; підказка й назва для зчитувача — з числом
  function count(n: number): void {
    const num = el('btn-log-count');
    num.textContent = badgeText(n);
    num.classList.toggle('hidden', n === 0);
    button.title = n > 0 ? t('shell.logNews', { n }) : t('shell.journal');
    button.setAttribute('aria-label', button.title);
  }

  function sync(battle: boolean = inBattle): void {
    const wasBattle = inBattle;
    inBattle = battle;
    badged = !inBattle; // п28.3: і на смузі вкладок (до п28.3 — вкладка «Журнал»)
    document.body.classList.toggle('log-badged', badged);
    inSlot = badged && deps.tabbed(); // зміну смуги (поворот, ширина) приносить onChange смуги вкладок
    inHead = badged && !inSlot && coarse();
    document.body.classList.toggle('log-head', inHead);
    // початок чи кінець бою закриває вікно журналу: геосцена не успадковує вікна, відкритого в бою, і навпаки
    // Т.414: вікно журналу поверх гри однакове на смузі вкладок і без неї — поворот його не згортає
    if (isOpen() && wasBattle !== inBattle) {
      const fromJournal = journal.contains(document.activeElement);
      journal.classList.remove('expanded');
      opener = null;
      // аудит PR #999: фокус зі схованого вікна — на значок журналу, а не на <body>
      if (fromJournal) button.focus({ preventScroll: true });
    }
    // Т.414 (ADR-0280), Т.575 (ADR-0309 п. 2): розгорнутий журнал — модальне вікно поверх гри (тло — #log-backdrop),
    // і в бою
    const modal = isOpen();
    document.body.classList.toggle('log-modal', modal);
    // аудит PR #790: вікно журналу — діалог для зчитувача, як сюжетна картка; поза вікном (колонка бою, схований) — ні
    if (modal) {
      journal.setAttribute('role', 'dialog');
      journal.setAttribute('aria-modal', 'true');
      journal.setAttribute('aria-labelledby', 'journal-title');
    } else if (journal.getAttribute('role') === 'dialog') {
      journal.removeAttribute('role');
      journal.removeAttribute('aria-modal');
      journal.removeAttribute('aria-labelledby');
    }
    placeView();
    if (visible()) deps.markRead();
    count(deps.unread());
    label();
  }

  function setOpen(open: boolean): void {
    const active = document.activeElement;
    const fromJournal = journal.contains(active);
    if (open && !isOpen()) opener = active instanceof HTMLElement && active !== document.body && !fromJournal ? active : null;
    journal.classList.toggle('expanded', open);
    sync();
    if (open) deps.onOpen?.();
    // відкрито — фокус на «✕»; закрито з вікна — на кнопку, що відкривала (значок у шапці, «Журнал» стрічки бою),
    // якщо її видно, інакше — на значок у шапці, а не на сховану кнопку (аудит PR #587)
    if (open) expand.focus({ preventScroll: true });
    if (!open && fromJournal) {
      // аудит PR #999: кнопка в схованому предку (плашка зупинки ховається з відкриттям журналу) — не ціль фокуса
      const back = opener !== null && shown(opener) ? opener : button;
      back.focus({ preventScroll: true });
    }
    if (!open) opener = null;
  }

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: старий Safari (iOS < 14) не має addEventListener у MediaQueryList
  coarseMedia?.addEventListener?.('change', () => sync());
  expand.onclick = () => setOpen(!isOpen()); // «Розгорнути» (Т.31) і «✕» — одна кнопка
  button.onclick = () => setOpen(!isOpen()); // Т.575: значок журналу в шапці
  // Т.414: тап по тлу повз вікно журналу закриває його, як «✕»
  const backdrop = document.getElementById('log-backdrop');
  if (backdrop !== null) backdrop.onclick = () => setOpen(false);
  sync(false);
  return { on: () => badged, open: isOpen, setOpen, toggle: () => setOpen(!isOpen()), sync };
}
