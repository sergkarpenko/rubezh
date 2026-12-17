// п58.3 (Т.570, ADR-0307 п. 3, 8, 9; рішення власника «Радиш · схвалюю фазу», варіант А): журнал у бою — висувна панель
// знизу поверх поля з ручкою вгорі. Вікна без колонки журналу (усе, крім ≥ 1280 px і 8:5, COLUMN_QUERY) у бою
// переносять `#journal` у `#battle-stage`: панель — на ширину поля, нижній край — нижній край поля, висота — від
// найменшої (≈ ⅓ вікна, не більше половини поля) до всього поля (над полем — смуга загону або верх панелі бою), тож
// тулбар і смугу загону вона не перекриває за жодної висоти. Висота (частка між найменшою і найбільшою) і стан
// «відкрита / схована» — localStorage налаштувань пристрою (BATTLE_LOG_KEY), не сейв; перший бій — відкрита на
// найменшій. Відкриває й ховає кнопка «Журнал» у стрічці бою (`#btn-blog`), «✕» на панелі, пункт «Журнал» «Меню»
// і клавіша L. Від 1280 px і 8:5 — колонка праворуч, як до п58.3 (CSS `responsive.css`).
// Фільтр «Бій» (EARS 8): старт бою вмикає його за будь-якої компоновки, кінець бою повертає фільтр, що був до бою.
// Шар відображення (ADR-0037): ядро не зачіпається.

import { el } from './dom';
import { t } from './i18n';
import { journalIcon } from './journal-icon';
import type { LogFilter } from './journal';

export const BATTLE_LOG_KEY = 'rubezh.settings.battleLog';
// та сама умова, що колонка журналу в бою (`responsive.css`, Т.32)
export const COLUMN_QUERY = '(min-width: 1280px) and (min-height: 520px) and (min-aspect-ratio: 8/5)';
// найменша висота: третина вікна, але не менше за 140 px і не більше за половину поля
const MIN_SHARE = 1 / 3;
const MIN_PX = 140;
const KEY_STEP = 0.1; // стрілка на ручці — десята частина ходу

export interface BattleLogState {
  open: boolean;
  frac: number; // 0 — найменша висота, 1 — усе поле
}

// Межі висоти панелі за висотою вікна й поля (px).
export function panelRange(viewH: number, fieldH: number): { min: number; max: number } {
  const max = Math.max(0, fieldH);
  const min = Math.min(Math.max(viewH * MIN_SHARE, MIN_PX), max / 2);
  return { min, max };
}

export function panelHeight(frac: number, viewH: number, fieldH: number): number {
  const r = panelRange(viewH, fieldH);
  return Math.round(r.min + clamp01(frac) * (r.max - r.min));
}

// Частка за висотою (перетягування ручки).
export function fracOf(height: number, viewH: number, fieldH: number): number {
  const r = panelRange(viewH, fieldH);
  return r.max > r.min ? clamp01((height - r.min) / (r.max - r.min)) : 0;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

// Збережений стан; немає чи зіпсований — відкрита на найменшій висоті (ADR-0307 п. 8).
export function parseState(raw: string | null): BattleLogState {
  const def = { open: true, frac: 0 };
  if (raw === null) return def;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return def;
    const o = v as { open?: unknown; frac?: unknown };
    return { open: typeof o.open === 'boolean' ? o.open : true, frac: typeof o.frac === 'number' ? clamp01(o.frac) : 0 };
  } catch {
    return def;
  }
}

export interface BattleLogStore {
  read(): string | null;
  write(v: string): void;
}

export interface BattleLogDeps {
  filter(): LogFilter;
  setFilter(f: LogFilter): void;
  column?: () => boolean; // тести підставляють своє (jsdom без matchMedia — панель)
  store?: BattleLogStore;
  onOpen?: () => void; // панель відкрито — main оновлює число нових
}

export interface BattleLog {
  panel(): boolean; // у бою діє висувна панель (не колонка)
  open(): boolean;
  setOpen(open: boolean): void;
  toggle(): void;
  sync(inBattle: boolean): void; // після renderAll і зміни медіазапиту
  place(): void; // перерахувати місце (зміна розміру поля)
}

const browserStore: BattleLogStore = {
  read: () => localStorage.getItem(BATTLE_LOG_KEY),
  write: (v) => localStorage.setItem(BATTLE_LOG_KEY, v),
};

export function createBattleLog(deps: BattleLogDeps): BattleLog {
  const store = deps.store ?? browserStore;
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(COLUMN_QUERY) : null;
  const column = deps.column ?? (() => media?.matches ?? false);
  const journal = el('journal');
  const home = journal.parentElement!;
  const homeNext = journal.nextSibling;
  const stage = el('battle-stage');
  const field = el<HTMLCanvasElement>('battle');
  const grip = el('blog-grip');
  const close = el<HTMLButtonElement>('blog-close');
  const btn = el<HTMLButtonElement>('btn-blog');
  let state = readState();
  let inBattle = false;
  let panel = false;
  let before: LogFilter | null = null; // фільтр до бою
  let lang = ''; // підпис кнопки, з яким її збудовано (аудит PR #994: не перебудовувати щокадру)

  function readState(): BattleLogState {
    try {
      return parseState(store.read());
    } catch {
      return parseState(null);
    }
  }
  function save(): void {
    try {
      store.write(JSON.stringify(state));
    } catch {
      // приватний режим Safari — стан лише до перезапуску
    }
  }

  function geometry(): { top: number; left: number; width: number; height: number; fieldH: number } {
    const s = stage.getBoundingClientRect();
    const f = field.getBoundingClientRect();
    const height = panelHeight(state.frac, window.innerHeight, f.height);
    return { top: f.bottom - s.top - height, left: f.left - s.left, width: f.width, height, fieldH: f.height };
  }

  function place(): void {
    if (!panel || !state.open) return;
    const g = geometry();
    journal.style.top = g.top + 'px';
    journal.style.left = g.left + 'px';
    journal.style.width = g.width + 'px';
    journal.style.height = g.height + 'px';
    grip.setAttribute('aria-valuenow', String(Math.round(state.frac * 100)));
  }

  function label(): void {
    // значок «Усе» журналу і підпис; у низькому альбомі телефона підпис схований (CSS) — назва лишається для зчитувача
    if (lang !== t('shell.journal')) {
      lang = t('shell.journal');
      const txt = document.createElement('span');
      txt.className = 'blog-txt';
      txt.textContent = lang;
      btn.replaceChildren(journalIcon('all', 18, 'tab-ic'), txt);
    }
    btn.setAttribute('aria-expanded', String(panel && state.open));
    close.textContent = '✕';
    close.title = t('shell.closeJournal');
    close.setAttribute('aria-label', t('shell.closeJournal'));
    grip.setAttribute('aria-label', t('shell.logHeight'));
    grip.title = t('shell.logHeight');
  }

  // фокус у панелі, що ховається чи переїжджає, — на кнопку «Журнал» (аудит PR #994), а не на <body>
  function keepFocus(): void {
    if (panel && journal.contains(document.activeElement)) btn.focus({ preventScroll: true });
  }

  function render(): void {
    if (!state.open) keepFocus();
    document.body.classList.toggle('blog-panel', panel);
    journal.classList.toggle('blog-open', panel && state.open);
    // аудит PR #994: панель — область з назвою для зчитувача (заголовок у ній схований); вікно поза боєм — діалог log-badge
    if (panel) {
      journal.setAttribute('role', 'region');
      journal.setAttribute('aria-labelledby', 'journal-title');
    } else if (journal.getAttribute('role') === 'region') {
      journal.removeAttribute('role');
      journal.removeAttribute('aria-labelledby');
    }
    if (panel) {
      if (journal.parentElement !== stage) stage.insertBefore(journal, el('btoolbar'));
      journal.classList.remove('expanded'); // «Розгорнути» смуги в панелі немає
      place();
    } else {
      for (const p of ['top', 'left', 'width', 'height'] as const) journal.style[p] = '';
      if (journal.parentElement !== home) home.insertBefore(journal, homeNext);
    }
    label();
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
    panel = battle && !column();
    render();
  }

  function setOpen(open: boolean): void {
    state = { ...state, open };
    save();
    render();
    if (!open || !panel) return;
    // сторінка бою на телефоні прокручується: відкрита панель — у вікні (низ поля міг бути за краєм)
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- jsdom тестів не має scrollIntoView
    journal.scrollIntoView?.({ block: 'nearest' });
    deps.onOpen?.();
  }

  // ручка: перетягування з захопленням вказівника; висота — від нижнього краю поля до вказівника
  let drag: { y: number; h: number } | null = null;
  grip.addEventListener('pointerdown', (ev) => {
    if (!panel || ev.button !== 0) return; // лише основна кнопка (аудит PR #994)
    ev.preventDefault();
    grip.setPointerCapture(ev.pointerId);
    drag = { y: ev.clientY, h: geometry().height };
    journal.classList.add('blog-drag');
  });
  grip.addEventListener('pointermove', (ev) => {
    if (drag === null) return;
    const f = field.getBoundingClientRect();
    state = { ...state, frac: fracOf(drag.h + drag.y - ev.clientY, window.innerHeight, f.height) };
    place();
  });
  const end = (): void => {
    if (drag === null) return;
    drag = null;
    journal.classList.remove('blog-drag');
    save();
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('keydown', (ev) => {
    const step = { ArrowUp: KEY_STEP, ArrowDown: -KEY_STEP, Home: -1, End: 1 }[ev.key];
    if (step === undefined) return;
    ev.preventDefault();
    state = { ...state, frac: clamp01(state.frac + step) };
    save();
    place();
  });
  close.onclick = () => setOpen(false); // фокус — на «Журнал» (keepFocus)
  btn.onclick = () => setOpen(!state.open);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- старий Safari (iOS < 14) не має addEventListener у MediaQueryList
  media?.addEventListener?.('change', () => sync(inBattle));
  // розмір поля і сцени (сцена ширшає чи вужчає — поле зсувається всередині неї)
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => place());
    ro.observe(field);
    ro.observe(stage);
    ro.observe(el('btoolbar')); // ширший тулбар зсуває поле в центрованій сцені iPad (аудит PR #994)
  }
  window.addEventListener('resize', () => place());

  return {
    panel: () => panel,
    open: () => panel && state.open,
    setOpen,
    toggle: () => setOpen(!state.open),
    sync,
    place,
  };
}
