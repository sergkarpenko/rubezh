// п24.4 (ADR-0203, ADR-0200 п. 13; EARS 5 Фази 24; рішення власника «А. Сенсорна сітка на «Мапі»», «А. Компактна
// липка», «А. До 1100 px»): геосцена на дотику — смуга вкладок унизу «Мапа · Загін · Вузол» (до п28.3 — і «Журнал»).
// Шар відображення (ADR-0037), ядро не зачіпається. Компоновка діє, коли вказівник грубий і вікно не ширше
// за 1100 px (`GEO_TABS_QUERY`: телефон в обох орієнтаціях, iPad 11″ у портреті) і партія не в бою: тоді на
// `body` — клас `geo-tabbed` і `data-geo-tab` з активною вкладкою, а CSS (src/styles/) лишає видимими лише
// панелі з `data-gt` цієї вкладки. Панелі лишаються в DOM (рендери renderAll — без змін, як у status-tabs.ts до п28.2);
// з мишею і на ширших вікнах — нічого з цього (клас не стоїть, смуги не видно), компоновка — як на `main`.
// «Наступний крок» у компоновці вкладок — рядком у шапці (`#next-step-slot`), бо заголовок «Геосцени» є лише
// на «Мапі»; поза нею — назад у `#geo-head`. Активна вкладка — localStorage поза сейвом (ADR-0026), помилки
// сховища — тихо (патерн status-tabs.ts до п28.2).
// п28.3 (ADR-0228 п. 10, EARS 5; рішення власника Т.280 «Значок скрізь», Т.282 «А. У шапці»): смуга — «Мапа · Загін ·
// Вузол», вкладки «Журнал» немає: журнал — з п39.3 пункт «Меню» (до того — значок у шапці поруч із «Наступним кроком»; src/ui/log-badge.ts); збережена
// вкладка 'log' (до п28.3) читається як «Мапа». Тап по вкладці закриває розгорнутий журнал (onTab).
// п85.2 (ADR-0373): вкладки гортає і змах пальцем убік — `swipe` каже розпізнавачу (src/ui/swipe.ts), звідки він береться,
// що їде за пальцем і яку кнопку смуги він натискає.

import { el } from './dom';
import { createIcon, type IconName } from './icons';
import { t } from './i18n';
import type { SwipeDir, SwipeStage, SwipeSurface } from './swipe';

export type GeoTabId = 'map' | 'squad' | 'base';

// Медіазапит компоновки вкладок (рішення власника «А. До 1100 px»; ADR-0200 п. 9 — «на дотику»).
export const GEO_TABS_QUERY = '(pointer: coarse) and (max-width: 1100px)';

// Ключ активної вкладки поза сейвом (формат rubezh.settings.*, прецедент П12.3, status-tabs.ts до п28.2).
export const GEO_TAB_KEY = 'rubezh.settings.geo-tab';

// Вкладки в порядку смуги (рішення власника п. 5 ADR-0200; п28.3 — без «Журналу»); іконки — з набору вкладок (tab-icons.ts).
// п55.3а (Т.528): підпис — словник `geo` (`geoTab.<id>`), мовою інтерфейсу на момент створення смуги.
export const GEO_TABS: ReadonlyArray<{ id: GeoTabId; icon: IconName }> = [
  { id: 'map', icon: 'geo' },
  { id: 'squad', icon: 'squad' },
  { id: 'base', icon: 'base' },
];

export const DEFAULT_GEO_TAB: GeoTabId = 'map';

// п34.4 (Т.353, ADR-0267 П1; рішення власника «Б»): в альбомі телефона (до 500 px заввишки, index.html) смуга — стовпчик
// праворуч під шапкою, а не рядок унизу. Скільки смуга забирає знизу вікна: рядок — свою висоту, стовпчик (вищий,
// ніж широкий) — 0; смуги не видно (поза компоновкою вкладок) — 0
export function tabsBottom(nav: Element | null): number {
  if (nav === null) return 0;
  const r = nav.getBoundingClientRect();
  return r.width > 0 && r.height > r.width ? 0 : r.height;
}

export interface GeoTabStore {
  read(): string | null;
  write(v: string): void;
}

// Мінімум від MediaQueryList: тести підставляють свій об'єкт; без matchMedia (jsdom) — компоновки немає.
export interface GeoTabsMedia {
  readonly matches: boolean;
  addEventListener?(type: 'change', cb: () => void): void;
}

export interface GeoTabsDeps {
  store?: GeoTabStore;
  media?: GeoTabsMedia | null;
  // п25.3 (ADR-0209, аудит PR #576): після зміни вкладки чи компоновки (поворот iPad — зміна медіазапиту) —
  // картина бази переходить між панеллю мапи і вкладкою «Вузол» без renderAll
  onChange?(): void;
  // п28.3: тап по кнопці смуги — до перемикання (розгорнутий значком журнал закривається, ADR-0228 п. 10)
  onTab?(): void;
  // п85.2 (ADR-0373 п. 16, 23): коли змах вкладок не гортає (вікна, журнал) і що він закриває разом із
  // перемиканням (картка району, меню мапи — тап по смузі закриває їх на `pointerdown`)
  swipeBlocked?(): boolean;
  onSwipe?(): void;
}

export interface GeoTabs {
  active(): GeoTabId;
  on(): boolean; // компоновка вкладок діє зараз (дотик, вузьке вікно, не бій)
  set(id: GeoTabId): void; // перемкнути й запам'ятати (вигляд міняється, лише коли on())
  // відкрити вкладку, де лежить вузол (атрибут data-gt найближчої панелі); поза компоновкою — нічого
  reveal(node: Element | null): void;
  // лічильник на кнопці (0 — немає), як у status-tabs.ts до п28.2; підпис — «Доступні дії: N»; title — інший початок
  // підпису: він — і підказка кнопки, і назва числа для читача екрана (ADR-0364 п. 12)
  setAttention(id: GeoTabId, count: number, title?: string): void;
  relang(): void; // п55.7: підписи вкладок мовою інтерфейсу
  swipe(target: Element): SwipeSurface | null; // п85.2: поверхня змаху під пальцем; null — змаху тут немає
  sync(inBattle: boolean): void; // стан компоновки після renderAll (бій ↔ геосцена) і зміни медіазапиту
}

const browserStore: GeoTabStore = {
  read: () => localStorage.getItem(GEO_TAB_KEY),
  write: (v) => localStorage.setItem(GEO_TAB_KEY, v),
};

function browserMedia(): GeoTabsMedia | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(GEO_TABS_QUERY) : null;
}

function readStored(store: GeoTabStore): GeoTabId | null {
  let v: string | null = null;
  try {
    v = store.read();
  } catch {
    return null;
  }
  return GEO_TABS.some((tab) => tab.id === v) ? (v as GeoTabId) : null;
}

// Видимі панелі вкладки, що зараз на екрані
const panelsOf = (id: GeoTabId): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>(`#layout [data-gt='${id}']`)].filter((p) => p.getClientRects().length > 0);

// Картка приміщення на весь екран (малі телефони й телефон боком, base-view.css) — вкладок під нею змах не гортає
function roomCardFull(): boolean {
  const card = document.getElementById('bv-card');
  return card !== null && card.getClientRects().length > 0 && getComputedStyle(card).position === 'fixed';
}

// ADR-0373 (вибір власника «А. Сусідня поруч»): панелі сусідньої вкладки на час жесту — поза потоком (`#layout` тоді
// position: relative, touch.css) на місцях, які матимуть після перемикання, коли сторінка стане з верху; розкладка
// чинної вкладки не рухається. `measure` — поки сусідня на місці чинної (розмір мапи міряється лише на її вкладці)
function sideStage(from: GeoTabId, to: GeoTabId | undefined, dir: SwipeDir, measure: () => void): SwipeStage {
  const width = window.innerWidth;
  const cur = panelsOf(from);
  const next: { p: HTMLElement; was: string | null }[] = [];
  if (to !== undefined) {
    const y = window.scrollY;
    document.body.dataset.geoTab = to;
    measure();
    const spots = panelsOf(to).map((p) => {
      const r = p.getBoundingClientRect();
      return { p, left: r.left, top: r.top + window.scrollY, w: r.width, h: r.height, display: getComputedStyle(p).display };
    });
    document.body.dataset.geoTab = from;
    if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' }); // коротша вкладка підтягнула сторінку (Chromium повертає сам)
    for (const { p, left, top, w, h, display } of spots) {
      if (top >= window.innerHeight) continue;
      next.push({ p, was: p.getAttribute('style') });
      p.style.setProperty('display', display, 'important'); // правило вкладок ховає панель теж з !important
      Object.assign(p.style, { position: 'absolute', margin: '0', boxSizing: 'border-box', overflow: 'hidden', left: '0', top: '0' });
      p.style.width = w + 'px';
      p.style.height = Math.min(h, window.innerHeight - top) + 'px';
      const r = p.getBoundingClientRect();
      p.style.left = left - r.left + 'px';
      p.style.top = top - r.top + 'px';
    }
  }
  return {
    width,
    put(d) {
      for (const p of cur) p.style.transform = `translateX(${d}px)`;
      for (const { p } of next) p.style.transform = `translateX(${d + dir * width}px)`;
    },
    end() {
      for (const p of cur) p.style.transform = '';
      for (const { p, was } of next) {
        if (was === null) p.removeAttribute('style');
        else p.setAttribute('style', was);
      }
    },
  };
}

export function createGeoTabs(deps: GeoTabsDeps = {}): GeoTabs {
  const store = deps.store ?? browserStore;
  const media = deps.media === undefined ? browserMedia() : deps.media;
  const nav = el('geo-tabs');
  nav.replaceChildren();
  const buttons = new Map<GeoTabId, HTMLButtonElement>();
  const labels = new Map<GeoTabId, HTMLElement>();
  for (const tab of GEO_TABS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'geo-tab-' + tab.id;
    b.dataset.gt = tab.id;
    b.appendChild(createIcon(tab.icon, 'tab-icon'));
    const label = document.createElement('span');
    label.textContent = t(`geoTab.${tab.id}`);
    b.appendChild(label);
    labels.set(tab.id, label);
    // перемикання пальцем — новий екран з початку (вкладка коротка, шапка липка)
    b.onclick = () => {
      deps.onTab?.();
      set(tab.id);
      if (tabbed) toTop();
    };
    nav.appendChild(b);
    buttons.set(tab.id, b);
  }

  // ADR-0364 п. 13: у портреті телефона чип «Боєготові» — значком вкладки «Загін» замість слова (touch.css)
  document.querySelector('#ready-chip .chip-ic')?.replaceChildren(createIcon('squad', 'chip-svg'));

  let current = readStored(store) ?? DEFAULT_GEO_TAB;
  let tabbed = false;
  let inBattle = false;

  function toTop(): void {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: jsdom тестів реалізує scrollTo лише заглушкою з помилкою в консолі; тести підміняють його
    window.scrollTo?.({ top: 0, behavior: 'instant' });
  }

  // мапа вся між липкою шапкою і смугою (аудит PR #568): висота, що лишається під верхом канви над смугою, —
  // змінна --gt-map-h (CSS бере ширину мапи за нею); міряється лише тоді, коли «Мапа» на екрані
  function fitMap(): void {
    if (!tabbed) return;
    // п34.4: стовпчик смуги в альбомі — від низу липкої шапки (її висота міняється з «Наступним кроком»; #1056: низ,
    // бо над шапкою ще поле рядка стану)
    const bar = document.getElementById('topbar');
    if (bar !== null) document.body.style.setProperty('--gt-top', Math.ceil(bar.getBoundingClientRect().bottom) + 'px');
    const geo = document.getElementById('geo');
    if (geo === null) return;
    const r = geo.getBoundingClientRect();
    if (r.height === 0) return;
    const room = window.innerHeight - (r.top + window.scrollY) - tabsBottom(nav) - 8;
    document.body.style.setProperty('--gt-map-h', Math.max(80, Math.floor(room)) + 'px');
  }

  function set(id: GeoTabId): void {
    current = id;
    document.body.dataset.geoTab = id;
    for (const [tid, b] of buttons) {
      b.classList.toggle('active', tid === id);
      b.setAttribute('aria-pressed', String(tid === id));
    }
    try {
      store.write(id);
    } catch {
      /* тихо: вибір живе лише в сесії */
    }
    fitMap();
    deps.onChange?.();
  }

  // «Наступний крок» — у шапці, поки діє компоновка вкладок (п28.3: першим, значок журналу — після нього); інакше — у
  // заголовку «Геосцени» (Т.80), як на `main`
  function placeNextStep(): void {
    const step = el('next-step');
    const home = tabbed ? el('next-step-slot') : el('geo-head');
    if (step.parentElement === home) return;
    if (tabbed) home.prepend(step);
    else home.appendChild(step);
  }

  function sync(battle: boolean): void {
    inBattle = battle;
    tabbed = (media?.matches ?? false) && !inBattle;
    document.body.classList.toggle('geo-tabbed', tabbed);
    placeNextStep();
    fitMap();
    deps.onChange?.();
  }

  function reveal(node: Element | null): void {
    if (!tabbed || node === null) return;
    const id = node.closest<HTMLElement>('[data-gt]')?.dataset.gt;
    if (id === undefined || !GEO_TABS.some((tab) => tab.id === id) || id === current) return;
    set(id as GeoTabId);
    toTop(); // як тап по кнопці смуги: нова вкладка з початку (далі виклик сам прокручує до кнопки)
  }

  function swipe(target: Element): SwipeSurface | null {
    if (!tabbed || document.getElementById('layout')?.classList.contains('hidden') !== false) return null;
    // порожнє місце під панелями — сама сторінка; на телефоні картка району й меню мапи — діти `body` (placeFloat)
    const page = target === document.body || target === document.documentElement;
    if (!page && target.closest('#layout, #region-card, #map-menu') === null) return null;
    if (deps.swipeBlocked?.() === true || roomCardFull()) return null;
    const from = current;
    const near = (dir: SwipeDir): GeoTabId | undefined => GEO_TABS[GEO_TABS.findIndex((tab) => tab.id === from) + dir]?.id;
    return {
      size: window.innerWidth,
      scroller: target.closest<HTMLElement>('.bv-scroll'),
      go(dir) {
        const id = near(dir);
        if (id === undefined) return null;
        return () => {
          deps.onSwipe?.();
          buttons.get(id)!.click();
        };
      },
      stage: (dir) => sideStage(from, near(dir), dir, fitMap),
    };
  }

  const attention = new Map<GeoTabId, number>();
  function setAttention(id: GeoTabId, count: number, title?: string): void {
    if ((attention.get(id) ?? 0) === count) return;
    attention.set(id, count);
    const b = buttons.get(id)!;
    let badge = b.querySelector<HTMLElement>('.tab-badge');
    if (count <= 0) {
      badge?.remove();
      b.classList.remove('attention');
      b.removeAttribute('title');
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'tab-badge';
      b.appendChild(badge);
    }
    badge.textContent = count > 99 ? '99+' : String(count); // Т.268: як значок журналу (badgeText)
    b.classList.add('attention');
    b.title = (title ?? t('geoTab.attention')) + count;
    if (title !== undefined) {
      badge.setAttribute('role', 'img');
      badge.setAttribute('aria-label', b.title);
    }
  }

  media?.addEventListener?.('change', () => sync(inBattle));
  if (typeof window !== 'undefined') window.addEventListener('resize', fitMap);
  // п34.4 (аудит PR): висота шапки міняється з «Наступним кроком» після sync — стовпчик смуги й мапа йдуть за нею
  const topbar = document.getElementById('topbar');
  if (topbar !== null && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => fitMap()).observe(topbar);
  set(current);
  // п55.7 (Т.532): мову перемкнено — підписи вкладок наново, підказки значків — з наступним setAttention
  function relang(): void {
    for (const [id, label] of labels) label.textContent = t(`geoTab.${id}`);
    attention.clear();
  }
  return { active: () => current, on: () => tabbed, set, reveal, setAttention, swipe, sync, relang };
}
