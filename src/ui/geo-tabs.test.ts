// @vitest-environment jsdom
// п24.4 (ADR-0203, ADR-0200 п. 13; EARS 5 Фази 24): смуга вкладок геосцени на дотику — розподіл панелей у
// розмітці index.html (рішення власника «А. Сенсорна сітка на «Мапі»»), правила CSS вкладок і порядку «Мапи»,
// компоновка лише на дотику до 1100 px і не в бою, «Наступний крок» у шапці, відкриття вкладки за кнопкою дії,
// лічильник дій, персист вкладки поза сейвом і контракт «тихо» на зламаному сховищі. Розмітка — з реального
// index.html (дрейф ловиться тут); CSS jsdom не розкладає, тож правила звіряються текстом.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { CSS } from '../styles/styles';
import {
  createGeoTabs,
  DEFAULT_GEO_TAB,
  GEO_TAB_KEY,
  GEO_TABS,
  GEO_TABS_QUERY,
  tabsBottom,
  type GeoTabStore,
  type GeoTabs,
  type GeoTabsMedia,
} from './geo-tabs';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

// керований медіазапит: matches і слухачі change
function fakeMedia(matches: boolean): GeoTabsMedia & { set(v: boolean): void } {
  const fns: (() => void)[] = [];
  const m = {
    matches,
    addEventListener: (_t: 'change', cb: () => void) => fns.push(cb),
    set(v: boolean) {
      m.matches = v;
      for (const f of fns) f();
    },
  };
  return m;
}

const memStore = (init: string | null = null): GeoTabStore & { value: string | null } => {
  const s = {
    value: init,
    read: () => s.value,
    write: (v: string) => {
      s.value = v;
    },
  };
  return s;
};

// заголовки панелей вкладки (текст h2 без іконок) у порядку розмітки
const panelsOf = (tab: string): string[] =>
  Array.from(document.querySelectorAll<HTMLElement>(`#layout section.panel[data-gt="${tab}"]`)).map((p) =>
    (p.querySelector('h2')?.textContent ?? '').trim()
  );

beforeEach(() => {
  document.body.innerHTML = BODY;
  document.body.className = '';
  delete document.body.dataset.geoTab;
});

describe('п24.4: розмітка — панелі геосцени розподілені по вкладках смуги', () => {
  it('кожна панель #layout (крім бою) — рівно в одній вкладці; «Мапа» — мапа й «Операції», «Вузол» — «База» й «Ангар»', () => {
    const all = Array.from(document.querySelectorAll<HTMLElement>('#layout section.panel'));
    const untagged = all.filter((p) => p.dataset.gt === undefined).map((p) => p.id);
    expect(untagged).toEqual(['battle-panel']); // у бою смуги немає
    // п28.2 (ADR-0228 п. 7): «Інциденти» і «Сенсорна сітка» стали панеллю «Операції» під мапою
    // п39.2 (ADR-0276 п. 1): «Мета кампанії» — смугою над мапою, «Ангар» — у «Вузлі» (ADR-0364 п. 9), «Райони» — у «Загоні» (п42.3: картка тапом по мапі)
    expect(panelsOf('map')).toEqual(['Мета кампанії', 'Геосцена', 'Операції']);
    expect(panelsOf('squad')).toEqual(['Ростер загону']); // п42.2 (ADR-0281): «Фінанси» прибрано; п42.3 — «Райони» на мапі
    expect(panelsOf('base')).toEqual(['Ангар', 'База']); // порядок розмітки, на екрані «Ангар» — під «Базою» (order: 4); п25.3: картина бази; п25.4 — «Дослідження» і «Кузня» стали картками на ній
    expect(panelsOf('log')).toEqual(['Журнал']);
    // кнопки дії «Наступного кроку» — у своїх вкладках
    expect($('ops').closest<HTMLElement>('[data-gt]')!.dataset.gt).toBe('map');
    expect($('btn-hire').closest<HTMLElement>('[data-gt]')!.dataset.gt).toBe('squad');
    expect($('base-slot').closest<HTMLElement>('[data-gt]')!.dataset.gt).toBe('base'); // п25.4: картки «Кузні» й «Лабораторії»
    // п28.2 (ADR-0228 п. 9): вкладок колонки «Загін · Вузол» немає
    expect(document.querySelector('#status-tabs, [data-tab]')).toBeNull();
  });

  it('смуга і місце «Наступного кроку» в шапці; viewport-fit=cover для безпечної зони', () => {
    expect($('geo-tabs').tagName).toBe('NAV');
    expect($('geo-tabs').parentElement).toBe(document.body); // поза #layout: fixed унизу вікна
    expect($('next-step-slot').parentElement!.id).toBe('topbar');
    expect($('next-step').parentElement!.id).toBe('geo-head'); // до createGeoTabs — як на `main`
    expect(htmlRaw).toContain('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />');
  });
});

describe('п24.4: правила CSS смуги вкладок (src/styles/)', () => {
  it('для кожної вкладки — правило «сховати панелі інших вкладок» і «показати сховану вкладкою колонки»', () => {
    for (const t of GEO_TABS) {
      expect(CSS).toContain(`body.geo-tabbed[data-geo-tab='${t.id}'] #layout [data-gt]:not([data-gt='${t.id}'])`);
      expect(CSS).toContain(`body.geo-tabbed[data-geo-tab='${t.id}'] #status .panel[data-gt='${t.id}'].hidden`);
    }
  });
  it('порядок «Мапи» (п39.2): «Мета» → мапа → «Операції»; в альбомі до 500 px — «Мета» під мапою; «Ангар» — після «Бази» на «Вузлі»', () => {
    const order = (sel: string): number => {
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp('body\\.geo-tabbed ' + esc + ' \\{\\s*order: (\\d+);').exec(CSS);
      return m === null ? NaN : Number(m[1]);
    };
    const seq = ['#goal-panel', '#geo-panel', '#ops-panel', 'section.panel:has(> #fighter)'].map(order);
    expect(seq).toEqual([0, 1, 2, 4]);
    expect(order('#base-panel')).toBeNaN(); // без свого order — 0, перед «Ангаром»
    expect(CSS).toMatch(/@media \(max-height: 500px\) \{\s*body\.geo-tabbed #goal-panel \{\s*order: 2;/);
  });
  it('усе під класом body.geo-tabbed: без класу смуги й слоту не видно (з мишею — як на `main`)', () => {
    expect(CSS).toMatch(/#next-step-slot,\s*#geo-tabs \{\s*display: none;/);
    expect(GEO_TABS_QUERY).toBe('(pointer: coarse) and (max-width: 1100px)');
  });
});

describe('п24.4: createGeoTabs — компоновка, вкладки, «Наступний крок»', () => {
  it('п28.3: три кнопки «Мапа · Загін · Вузол» з іконками (вкладки «Журнал» немає); типово «Мапа»', () => {
    const tabs = createGeoTabs({ store: memStore(), media: fakeMedia(false) });
    const btns = Array.from($('geo-tabs').querySelectorAll('button'));
    expect(btns.map((b) => b.id)).toEqual(['geo-tab-map', 'geo-tab-squad', 'geo-tab-base']);
    expect(btns.map((b) => b.textContent)).toEqual(['Мапа', 'Загін', 'Вузол']);
    for (const b of btns) expect(b.querySelector('svg.tab-icon')).not.toBeNull();
    expect(tabs.active()).toBe(DEFAULT_GEO_TAB);
    expect(document.body.dataset.geoTab).toBe('map');
    expect(btns.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    createGeoTabs({ store: memStore(), media: fakeMedia(false) }); // повторне створення не дублює кнопки
    // ADR-0364 п. 13: значок «Загону» в чипі «Боєготові» — один; тексту чипа не міняє
    expect($('ready-chip').querySelectorAll('.chip-ic > svg')).toHaveLength(1);
    expect($('ready-chip').textContent!.trim()).toBe('Боєготові: —');
    expect($('geo-tabs').querySelectorAll('button')).toHaveLength(3);
  });

  it('п28.3: тап по вкладці — спершу onTab (журнал закривається), далі перемикання', () => {
    const seen: string[] = [];
    const tabs = createGeoTabs({ store: memStore(), media: fakeMedia(true), onTab: () => seen.push('tab:' + tabs.active()) });
    tabs.sync(false);
    $('geo-tab-squad').click();
    expect(seen).toEqual(['tab:map']);
    expect(tabs.active()).toBe('squad');
  });

  it('дотик і вузьке вікно, не бій — клас geo-tabbed і «Наступний крок» у шапці; бій — назад, як на `main`', () => {
    const tabs = createGeoTabs({ store: memStore(), media: fakeMedia(true) });
    expect(tabs.on()).toBe(false); // до першого renderAll — без компоновки (стартовий екран)
    tabs.sync(false);
    expect(tabs.on()).toBe(true);
    expect(document.body.classList.contains('geo-tabbed')).toBe(true);
    expect($('next-step').parentElement!.id).toBe('next-step-slot');
    tabs.sync(true); // бій
    expect(tabs.on()).toBe(false);
    expect(document.body.classList.contains('geo-tabbed')).toBe(false);
    expect($('next-step').parentElement!.id).toBe('geo-head');
    // кнопка лишається тим самим вузлом (обробник кліку, id) — переноситься, а не копіюється
    expect(document.querySelectorAll('#next-step')).toHaveLength(1);
  });

  it('миша чи широке вікно (медіазапит не збігся) і jsdom без matchMedia — компоновки немає', () => {
    const a = createGeoTabs({ store: memStore(), media: fakeMedia(false) });
    a.sync(false);
    expect(document.body.classList.contains('geo-tabbed')).toBe(false);
    expect($('next-step').parentElement!.id).toBe('geo-head');
    const b = createGeoTabs({ store: memStore(), media: null });
    b.sync(false);
    expect(b.on()).toBe(false);
  });

  it('зміна медіазапиту (поворот, інший вказівник) — компоновка перемикається з тим самим станом бою', () => {
    const media = fakeMedia(false);
    const tabs = createGeoTabs({ store: memStore(), media });
    tabs.sync(false);
    media.set(true);
    expect(tabs.on()).toBe(true);
    expect($('next-step').parentElement!.id).toBe('next-step-slot');
    tabs.sync(true);
    media.set(false);
    media.set(true); // у бою поворот компоновку не вмикає
    expect(tabs.on()).toBe(false);
    media.set(false);
    tabs.sync(false);
    expect($('next-step').parentElement!.id).toBe('geo-head');
  });

  it('п25.3 (аудит PR #576): onChange — після зміни медіазапиту і вкладки, із уже новою компоновкою', () => {
    const media = fakeMedia(false);
    const seen: boolean[] = [];
    let tabs: GeoTabs | null = null;
    tabs = createGeoTabs({ store: memStore(), media, onChange: () => seen.push(tabs?.on() ?? false) });
    seen.length = 0;
    tabs.sync(false);
    media.set(true); // поворот iPad: компоновка вкладок — уже на виклику
    $('geo-tab-base').click();
    media.set(false);
    expect(seen).toEqual([false, true, true, false]);
  });

  it('клік по вкладці — активна кнопка, data-geo-tab, запис у сховище; у компоновці — прокрутка на початок', () => {
    const store = memStore();
    const scroll = vi.fn();
    vi.stubGlobal('scrollTo', scroll);
    try {
      const tabs = createGeoTabs({ store, media: fakeMedia(true) });
      $('geo-tab-base').click();
      expect(scroll).not.toHaveBeenCalled(); // компоновка ще не діє
      tabs.sync(false);
      $('geo-tab-squad').click();
      expect(tabs.active()).toBe('squad');
      expect(document.body.dataset.geoTab).toBe('squad');
      expect($('geo-tab-squad').classList.contains('active')).toBe(true);
      expect($('geo-tab-map').classList.contains('active')).toBe(false);
      expect(store.value).toBe('squad');
      expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    } finally {
      vi.stubGlobal('scrollTo', undefined);
    }
  });

  it('збережена вкладка відновлюється; чуже значення — «Мапа»; зламане сховище — тихо', () => {
    expect(createGeoTabs({ store: memStore('base'), media: null }).active()).toBe('base');
    expect(createGeoTabs({ store: memStore('log'), media: null }).active()).toBe('map'); // п28.3: «Журнал» до п28.3 — «Мапа»
    expect(createGeoTabs({ store: memStore('system'), media: null }).active()).toBe('map');
    const boom = (): never => {
      throw new Error('storage blocked');
    };
    const tabs = createGeoTabs({ store: { read: boom, write: boom }, media: null });
    expect(tabs.active()).toBe('map');
    expect(() => tabs.set('base')).not.toThrow();
    expect(tabs.active()).toBe('base');
    expect(GEO_TAB_KEY).toBe('rubezh.settings.geo-tab'); // поза сейвом (ADR-0026)
  });

  it('reveal: у компоновці відкриває вкладку панелі з вузлом; поза нею чи без вкладки — нічого', () => {
    const tabs = createGeoTabs({ store: memStore(), media: fakeMedia(true) });
    tabs.reveal($('btn-hire')); // компоновка ще не діє
    expect(tabs.active()).toBe('map');
    tabs.sync(false);
    tabs.reveal($('btn-hire'));
    expect(tabs.active()).toBe('squad');
    tabs.reveal($('base-slot')); // п25.4: картки приміщень — на картині у «Вузлі»
    expect(tabs.active()).toBe('base');
    tabs.reveal($('ops'));
    expect(tabs.active()).toBe('map');
    tabs.set('squad');
    tabs.reveal($('btn-event')); // кнопка шапки — на кожній вкладці
    tabs.reveal(null);
    tabs.reveal($('log')); // п28.3: журнал (data-gt='log') — не вкладка смуги
    expect(tabs.active()).toBe('squad');
  });

  it('мапа між шапкою і смугою: --gt-map-h — висота від верху канви до смуги (мінус 8 px), лише коли «Мапа» видна', () => {
    const tabs = createGeoTabs({ store: memStore(), media: fakeMedia(true) });
    const geo = $('geo');
    const rect = (top: number, height: number): DOMRect =>
      ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;
    geo.getBoundingClientRect = () => rect(300, 0); // вкладка без мапи — не міряти
    $('geo-tabs').getBoundingClientRect = () => rect(0, 65);
    tabs.sync(false);
    expect(document.body.style.getPropertyValue('--gt-map-h')).toBe('');
    geo.getBoundingClientRect = () => rect(300, 180);
    tabs.sync(false);
    expect(document.body.style.getPropertyValue('--gt-map-h')).toBe(window.innerHeight - 300 - 65 - 8 + 'px');
    geo.getBoundingClientRect = () => rect(window.innerHeight - 40, 180); // місця немає — не менше 80 px
    window.dispatchEvent(new Event('resize'));
    expect(document.body.style.getPropertyValue('--gt-map-h')).toBe('80px');
    document.body.style.removeProperty('--gt-map-h');
  });

  it('лічильник дій на кнопці — бейдж і підказка; 0 прибирає', () => {
    const tabs = createGeoTabs({ store: memStore(), media: null });
    tabs.setAttention('map', 2);
    const b = $('geo-tab-map');
    expect(b.querySelector('.tab-badge')!.textContent).toBe('2');
    expect(b.classList.contains('attention')).toBe(true);
    expect(b.title).toBe('Доступні дії: 2');
    tabs.setAttention('map', 2); // те саме число — DOM не чіпається
    expect(b.querySelectorAll('.tab-badge')).toHaveLength(1);
    tabs.setAttention('map', 0);
    expect(b.querySelector('.tab-badge')).toBeNull();
    expect(b.classList.contains('attention')).toBe(false);
    expect(b.hasAttribute('title')).toBe(false);
    expect(b.textContent).toBe('Мапа');
  });

  it('Т.268: лічильник зі своїм підписом і «99+» понад 99', () => {
    const tabs = createGeoTabs({ store: memStore(), media: null });
    tabs.setAttention('map', 3, 'Доступні дії: ');
    const b = $('geo-tab-map');
    expect(b.querySelector('.tab-badge')!.textContent).toBe('3');
    expect(b.title).toBe('Доступні дії: 3');
    expect(b.querySelector('.tab-badge')!.getAttribute('aria-label')).toBe('Доступні дії: 3');
    tabs.setAttention('map', 140);
    expect(b.querySelector('.tab-badge')!.textContent).toBe('99+');
  });
});

// п34.4 (Т.353, ADR-0267 П1): скільки смуга забирає знизу вікна — рядок унизу свою висоту, стовпчик праворуч — 0
describe('tabsBottom', () => {
  const nav = (width: number, height: number): Element => {
    const e = document.createElement('nav');
    e.getBoundingClientRect = () => ({ width, height, top: 0, bottom: height, left: 0, right: width, x: 0, y: 0, toJSON: () => ({}) });
    return e;
  };
  it('рядок унизу (ширший, ніж високий) — його висота', () => {
    expect(tabsBottom(nav(844, 64))).toBe(64);
  });
  it('стовпчик праворуч (вищий, ніж широкий) — 0', () => {
    expect(tabsBottom(nav(84, 208))).toBe(0);
  });
  it('смуги немає чи не видно — 0', () => {
    expect(tabsBottom(null)).toBe(0);
    expect(tabsBottom(nav(0, 0))).toBe(0);
  });
});
