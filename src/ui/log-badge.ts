// Т.268 (ADR-0219; зауваження власника з iPad 01.12.2026, рішення «Т.268 — iPad, значок на дотику»): журнал на дотику
// без смуги вкладок (iPad в альбомі — компоновка десктопа) — значок із лічильником нових записів у заголовку
// «Геосцени» замість смуги під мапою; тап відкриває журнал з фільтрами у вільному місці під мапою (мапу не накриває),
// «✕» закриває.
// Перемикач «Місто · База» на цій компоновці — у тому ж заголовку, після значка: не стрибає між кутами картини
// і не накриває ні мапу, ні картину бази. З мишею і в бою — як на `main` (клас не стоїть). У смузі вкладок
// (`geo-tabbed`) той самий лічильник — на кнопці «Журнал». Шар відображення (ADR-0037), ядро не зачіпається.

import { el } from './dom';
import { createIcon } from './icons';
import type { GeoTabId } from './geo-tabs';

// Дотик, вікно ширше за компоновку вкладок (GEO_TABS_QUERY — до 1100 px) і досить високе для розкладки без прокрутки
// сторінки (index.html, «Т.31»: від 900 × 520) — там журнал був смугою під мапою.
export const LOG_BADGE_QUERY = '(pointer: coarse) and (min-width: 1101px) and (min-height: 520px)';

// Лічильник на значку: понад 99 — «99+».
export function badgeText(n: number): string {
  return n > 99 ? '99+' : String(n);
}

export interface LogBadgeMedia {
  readonly matches: boolean;
  addEventListener?(type: 'change', cb: () => void): void;
}

export interface LogBadgeDeps {
  unread(): number; // записи після останнього прочитання (Journal.unread)
  markRead(): void;
  tabbed(): boolean; // діє смуга вкладок (GeoTabs.on)
  activeTab(): GeoTabId;
  // лічильник на кнопці «Журнал» смуги вкладок (GeoTabs.setAttention з власним підписом)
  setTabCount(count: number): void;
  media?: LogBadgeMedia | null; // тести підставляють свій об'єкт; без matchMedia (jsdom) — значка немає
}

export interface LogBadge {
  on(): boolean; // компоновка зі значком діє зараз
  open(): boolean; // журнал розгорнуто
  setOpen(open: boolean): void;
  toggle(): void;
  sync(inBattle?: boolean): void; // після renderAll, зміни вкладки чи медіазапиту і нового запису журналу
}

function browserMedia(): LogBadgeMedia | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(LOG_BADGE_QUERY) : null;
}

export function createLogBadge(deps: LogBadgeDeps): LogBadge {
  const media = deps.media === undefined ? browserMedia() : deps.media;
  const badge = el<HTMLButtonElement>('log-badge');
  const count = el('log-badge-count');
  const journal = el('journal');
  const expand = el<HTMLButtonElement>('btn-log-expand');
  let inBattle = false;
  let badged = false;

  const isOpen = (): boolean => journal.classList.contains('expanded');

  const expandTitle = expand.title;
  function label(): void {
    const open = isOpen();
    // на значку — «✕» (рішення власника: закриття — ✕); з мишею — як на `main`
    expand.textContent = open ? (badged ? '✕' : 'Згорнути') : 'Розгорнути';
    if (badged && open) {
      expand.setAttribute('aria-label', 'Закрити журнал');
      expand.title = 'Закрити журнал';
    } else {
      expand.removeAttribute('aria-label');
      expand.title = expandTitle;
    }
    expand.setAttribute('aria-expanded', String(open));
    badge.setAttribute('aria-expanded', String(open));
  }

  // журнал перед очима: з мишею і в бою — завжди (смуга), на значку — розгорнутий, у смузі вкладок — вкладка «Журнал»
  function visible(): boolean {
    if (inBattle) return true;
    if (badged) return isOpen();
    if (deps.tabbed()) return deps.activeTab() === 'log';
    return true;
  }

  // перемикач «Місто · База» — у заголовку «Геосцени» після значка (притиснутий праворуч — не зсувається з шириною
  // лічильника, аудит PR #587); «Наступний крок» — останнім у DOM, як на екрані (порядок Tab); інакше — у куті сцени
  function placeView(): void {
    const view = el('geo-view');
    const head = el('geo-head');
    const stage = el('geo-stage');
    if (badged) {
      if (view.previousElementSibling !== badge) badge.after(view);
      const step = document.getElementById('next-step');
      if (step !== null && step.parentElement === head && head.lastElementChild !== step) head.appendChild(step);
    } else if (view.parentElement !== stage) stage.prepend(view);
  }

  function sync(battle: boolean = inBattle): void {
    inBattle = battle;
    const was = badged;
    badged = (media?.matches ?? false) && !inBattle;
    document.body.classList.toggle('log-badged', badged);
    // зміна компоновки (поворот, бій) — журнал, розгорнутий значком, згортається: поза значком він — смуга
    if (was && !badged && isOpen()) journal.classList.remove('expanded');
    placeView();
    if (visible()) deps.markRead();
    const n = deps.unread();
    count.textContent = badgeText(n);
    count.classList.toggle('hidden', n === 0);
    badge.title = n > 0 ? 'Журнал: нових записів — ' + n : 'Журнал';
    badge.setAttribute('aria-label', badge.title);
    deps.setTabCount(n);
    label();
  }

  function setOpen(open: boolean): void {
    const fromJournal = journal.contains(document.activeElement);
    journal.classList.toggle('expanded', open);
    sync();
    // закрито «✕» на значку — фокус на значок, а не на сховану кнопку (аудит PR #587)
    if (!open && badged && fromJournal) badge.focus({ preventScroll: true });
  }

  if (badge.querySelector('svg') === null) badge.prepend(createIcon('all', 'btn-icon')); // іконка вкладки «Журнал»
  badge.onclick = () => setOpen(!isOpen());
  expand.onclick = () => setOpen(!isOpen()); // «Розгорнути» / «Згорнути» (Т.31) і «✕» значка — одна кнопка
  media?.addEventListener?.('change', () => sync());
  sync(false);
  return { on: () => badged, open: isOpen, setOpen, toggle: () => setOpen(!isOpen()), sync };
}
