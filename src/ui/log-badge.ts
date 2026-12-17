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

import { el } from './dom';
import { t } from './i18n';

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
  // Т.422 (#792): журнал відкрито будь-яким шляхом (клавіша L, пункт «Журнал» у «Меню», «Журнал (L)» плашки) — main
  // ховає плашку зупинки (src/ui/stop-banner.ts), щоб вона не лишалась під вікном журналу
  onOpen?: () => void;
  // п58.3 (ADR-0307 п. 3): у бою журнал перед очима, лише коли висувна панель відкрита (чи це колонка); типово — так
  battleShown?: () => boolean;
}

export interface LogBadge {
  on(): boolean; // компоновка поза боєм: журнал схований, розгортається з «Меню»
  open(): boolean; // журнал розгорнуто
  setOpen(open: boolean): void;
  toggle(): void;
  sync(inBattle?: boolean): void; // після renderAll, зміни вкладки чи медіазапиту і нового запису журналу
}

const COARSE = '(pointer: coarse)';

export function createLogBadge(deps: LogBadgeDeps): LogBadge {
  const coarseMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(COARSE) : null;
  const coarse = deps.coarse ?? (() => coarseMedia?.matches ?? false);
  const journal = el('journal');
  const expand = el<HTMLButtonElement>('btn-log-expand');
  const menu = el<HTMLButtonElement>('btn-menu');
  let inBattle = false;
  let badged = false;
  let inHead = false; // badged && дотик поза смугою: «Місто · База» — у заголовку «Геосцени» (Т.268)
  let inSlot = false; // п28.3: смуга вкладок (Т.414: журнал — вікно поверх гри, як і без смуги)

  const isOpen = (): boolean => journal.classList.contains('expanded');

  // п55.7 (Т.532): підписи — мовою інтерфейсу на мить синхронізації (перемикання мови — `sync()`)
  function label(): void {
    const open = isOpen();
    // поза боєм — «✕» (рішення власника Т.268: закриття — ✕); у бою — як на `main`
    expand.textContent = open ? (badged ? '✕' : t('shell.collapse')) : t('shell.expand');
    if (badged && open) {
      expand.setAttribute('aria-label', t('shell.closeJournal'));
      expand.title = t('shell.closeJournal');
    } else {
      expand.removeAttribute('aria-label');
      expand.title = t('shell.expandTitle');
    }
    expand.setAttribute('aria-expanded', String(open));
  }

  // журнал перед очима: у бою — завжди (смуга), поза боєм — розгорнутий з «Меню»
  function visible(): boolean {
    return inBattle ? (deps.battleShown?.() ?? true) : isOpen();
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

  // п39.3: число нових — на пункті «Журнал» у «Меню», крапка — на кнопці «Меню» (і в бою: журнал-смуга їх читає)
  function count(n: number): void {
    const item = document.getElementById('btn-menu-log');
    const num = document.getElementById('btn-menu-log-count');
    if (num !== null) {
      num.textContent = badgeText(n);
      num.classList.toggle('hidden', n === 0);
    }
    if (item !== null) {
      item.title = n > 0 ? t('shell.logNews', { n }) : t('shell.journal');
      item.setAttribute('aria-label', item.title);
    }
    menu.classList.toggle('menu-news', n > 0);
    // п40.3 (ADR-0277 п. 9, хвіст 393 (а)): крапку на «Меню» чує й зчитувач
    if (n > 0) menu.setAttribute('aria-label', t('shell.menuNews'));
    else menu.removeAttribute('aria-label');
  }

  function sync(battle: boolean = inBattle): void {
    inBattle = battle;
    const was = badged;
    badged = !inBattle; // п28.3: і на смузі вкладок (до п28.3 — вкладка «Журнал»)
    document.body.classList.toggle('log-badged', badged);
    inSlot = badged && deps.tabbed(); // зміну смуги (поворот, ширина) приносить onChange смуги вкладок
    inHead = badged && !inSlot && coarse();
    document.body.classList.toggle('log-head', inHead);
    // зміна компоновки (поворот, бій) — розгорнутий журнал згортається: у бою він — смуга; п28.3 — і перехід
    // між смугою вкладок і компоновкою десктопа (на весь екран ↔ на місці «Операцій»); п39.3 — і кінець бою: журнал-смугу,
    // розгорнуту з «Меню» в бою, геосцена не успадковує
    // Т.414: вікно журналу поверх гри однакове на смузі вкладок і без неї — поворот його вже не згортає
    if (isOpen() && was !== badged) journal.classList.remove('expanded');
    // Т.414 (ADR-0280): поза боєм розгорнутий журнал — модальне вікно поверх гри (тло — #log-backdrop)
    const modal = badged && isOpen();
    document.body.classList.toggle('log-modal', modal);
    // аудит PR #790: вікно журналу — діалог для зчитувача, як сюжетна картка; поза вікном (смуга бою, схований) — ні
    if (modal) {
      journal.setAttribute('role', 'dialog');
      journal.setAttribute('aria-modal', 'true');
      journal.setAttribute('aria-labelledby', 'journal-title');
    } else if (journal.getAttribute('role') === 'dialog') {
      // п58.3: роль «region» панелі бою ставить і знімає src/ui/battle-log.ts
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
    const fromJournal = journal.contains(document.activeElement);
    journal.classList.toggle('expanded', open);
    sync();
    if (open) deps.onOpen?.();
    // п39.3: відкрито з «Меню» — фокус на «✕» (вікно меню вже закрите); закрито «✕» — на «Меню», звідки відкривали,
    // а не на сховану кнопку (аудит PR #587)
    if (open) expand.focus({ preventScroll: true });
    if (!open && badged && fromJournal) menu.focus({ preventScroll: true });
  }

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: старий Safari (iOS < 14) не має addEventListener у MediaQueryList
  coarseMedia?.addEventListener?.('change', () => sync());
  expand.onclick = () => setOpen(!isOpen()); // «Розгорнути» / «Згорнути» (Т.31) і «✕» — одна кнопка
  // Т.414: тап по тлу повз вікно журналу закриває його, як «✕»
  const backdrop = document.getElementById('log-backdrop');
  if (backdrop !== null) backdrop.onclick = () => setOpen(false);
  sync(false);
  return { on: () => badged, open: isOpen, setOpen, toggle: () => setOpen(!isOpen()), sync };
}
