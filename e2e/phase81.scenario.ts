// e2e/phase81.scenario.ts — п81.5 (Т.776; ADR-0365 п. 17–18, EARS 2–7, 9): гейти Фази 81 «Без прокруток 2», яких не
// дав жоден крок п81.2–п81.4. Таблиці меж — ADR-0365 п. 17 дослівно: прокрутка, px; три числа — uk / en / de.
// Решту EARS тримають: 2 (вікна ADR-0364) — phase80, phone-gates, base-heads; 3 («Ангар» під карткою) — ще acceptance;
// 4 — map-menu, main.ui.test («Наступний крок»); 5, 6 — full-battle, acceptance (штурм 5 + 4); 7, 8 — phase79, acceptance
// п25.4; 9 (стовпчики) — album, phase71; 10 — phase76. Гейта немає: EARS 1 (ядро не змінено) — диф фази, а не тест;
// EARS 11 (ніщо не гортається більше, ніж на `main`) — разовий вимір двох збірок (числа — в описах PR п81.2–п81.4),
// гейт двох збірок у CI не зробити; його трьом мовам відповідають мови таблиць нижче; EARS 12 — аудит PR.
import { expect, test, type Page } from '@playwright/test';
import { CAMPAIGN_POLICY, simulateParty } from '../src/core/party-bot';
import { enterBetrayal } from '../src/core/betrayal';
import { createParty, deserializeParty, serializeParty } from '../src/core/save';
import { enterSiege } from '../src/core/siege';
import { watchErrors, type Lang } from './lang-gates';
import { LANGS, loadSave, openGame, stateSave, STATES, type Raw } from './mid-campaign';

const touchWindow = (width: number, height: number) => ({ viewport: { width, height }, hasTouch: true, isMobile: true });

// Число клітинки для мови: одне — те саме трьома мовами, три — uk / en / de
type Cell = number | readonly [uk: number, en: number, de: number];
const at = (cell: Cell, lang: Lang): number => (typeof cell === 'number' ? cell : cell[LANGS.indexOf(lang)]!);

const click = (page: Page, id: string): Promise<void> =>
  page.evaluate((i) => (document.getElementById(i) as HTMLButtonElement).click(), id);

// --- EARS 2, таблиця 1: картина бази -------------------------------------------------------------------------------

// pan — гортання вбік; down — «Вузол» униз [12s, 7n] на вікнах, яких немає в phase80 (там ADR-0364 п. 19): 12n — не
// більше за клітинку 7n, 7s — за клітинку 12s (різниця станів — вибір навичок пілотам, а не кількість бійців)
const BASE_WINDOWS: readonly { width: number; height: number; pan: number; down?: readonly [number, number] }[] = [
  { width: 320, height: 568, pan: 55 },
  { width: 360, height: 800, pan: 15, down: [50, 172] },
  { width: 375, height: 667, pan: 0 },
  { width: 390, height: 844, pan: 0 },
  { width: 412, height: 915, pan: 0, down: [0, 16] },
  { width: 440, height: 956, pan: 0 },
  { width: 568, height: 320, pan: 0 },
  { width: 667, height: 375, pan: 0 },
  { width: 800, height: 360, pan: 0, down: [437, 505] },
  { width: 844, height: 390, pan: 0 },
  { width: 956, height: 440, pan: 0 },
];

// Картина бази: гортання вбік, 12 місць (стовпці й поверхи) і «Док». Ціль — видима в кадрі частина (верх дирижабля
// кадр обрізає), не менша за 44 px і не накрита; без гортання вбік місце видно цілком, із ним — спершу прокручується
const basePicture = (page: Page) =>
  page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>('#base-view .bv-scroll')!;
    const pan = getComputedStyle(sc).overflowX === 'auto' ? sc.scrollWidth - sc.clientWidth : 0;
    const places = [...document.querySelectorAll<HTMLElement>('#base-view [id^="bv-place-"]'), document.getElementById('bv-dock')!];
    const cols = new Set<number>();
    const rows = new Set<number>();
    const bad: string[] = [];
    // спільна частина прямокутника цілі, кадру картини й вікна
    const seen = (e: Element): { left: number; right: number; top: number; bottom: number } => {
      const r = e.getBoundingClientRect();
      const s = sc.getBoundingClientRect();
      return {
        left: Math.max(r.left, s.left, 0),
        right: Math.min(r.right, s.right, innerWidth),
        top: Math.max(r.top, s.top),
        bottom: Math.min(r.bottom, s.bottom),
      };
    };
    for (const e of places) {
      scrollTo(0, 0);
      sc.scrollLeft = 0;
      if (pan > 0) e.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const before = seen(e);
      scrollTo(0, (before.top + before.bottom) / 2 + scrollY - innerHeight / 2);
      const v = seen(e);
      const w = v.right - v.left;
      const h = v.bottom - v.top;
      if (e.id !== 'bv-dock') {
        const r = e.getBoundingClientRect();
        cols.add(Math.round(r.left + sc.scrollLeft));
        rows.add(Math.round(r.top + scrollY));
        if (w < r.width - 1) bad.push(`${e.id}: не в кадрі (${Math.round(w)} з ${Math.round(r.width)})`);
      }
      const hit = document.elementFromPoint(v.left + w / 2, v.top + h / 2);
      if (Math.min(w, h) < 43.9) bad.push(`${e.id}: ціль ${Math.round(w)} × ${Math.round(h)}`);
      else if (hit === null || !e.contains(hit)) bad.push(`${e.id}: накрита`);
    }
    sc.scrollLeft = 0;
    scrollTo(0, 0);
    return { pan, places: places.length - 1, cols: cols.size, rows: rows.size, bad };
  });

for (const win of BASE_WINDOWS) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п81.5: картина бази — ${key}`, () => {
    test.use(touchWindow(win.width, win.height));

    test(`п81.5: 12 місць 4 × 3 і «Док» — цілі 44 px, гортання за таблицею 1 — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      for (const lang of LANGS) {
        await openGame(page, stateSave('12s'), lang);
        for (const state of win.down ? STATES : (['12s'] as const)) {
          await loadSave(page, stateSave(state));
          await click(page, 'geo-tab-base');
          const label = `${key} ${lang} ${state}`;
          if (win.down) {
            const down = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
            const limit = win.down[state === '12s' || state === '7s' ? 0 : 1];
            expect.soft(down, `${label}: «Вузол» униз`).toBeLessThanOrEqual(limit);
          }
          const m = await basePicture(page);
          expect.soft(m.pan, `${label}: картина вбік`).toBeLessThanOrEqual(win.pan);
          expect([m.places, m.cols, m.rows], `${label}: місця, стовпці, поверхи`).toEqual([12, 4, 3]);
          expect(m.bad, `${label}: місця й «Док»`).toEqual([]);
        }
        // кожне з 12 місць відкриває свою картку (дія бази) — тапом, як гравець; від мови не залежить
        for (let i = 0; i < 12 && lang === 'uk'; i++) {
          await page.locator('#bv-place-' + i).tap();
          await expect(page.locator('#bv-card .bv-card-head .meta'), `${key}: картка місця ${i + 1}`).toContainText(`місце ${i + 1} ·`);
          await page.locator('#bv-close').tap();
          await expect(page.locator('#bv-card')).toBeHidden();
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- EARS 3, таблиця 2: сторінка під відкритою карткою приміщення --------------------------------------------------

// Стани таблиці: пізня партія (12s, 7n), нова (сід 42) і «some» — нова з дослідженнями й кількома речами на складі;
// ще 12s із приміщеннями, яких у партії бота немає, — щоб картку мав кожен вид (BUILD_KINDS)
const moreRooms = (): string =>
  stateSave('12s', (raw) => {
    for (const [place, kind] of [
      [2, 'boiler'],
      [3, 'sensor'],
      [5, 'generator'],
    ] as const)
      raw.state.base.places[place] = { kind, level: 1 };
  });
function newSave(edit: boolean): string {
  const raw = JSON.parse(serializeParty(createParty(42), '')) as Raw;
  if (edit) {
    const s = raw.state;
    s.econ.money = 5000;
    s.research.completed = ['armor', 'mg', 'launcher', 'sniper', 'shotgun', 'jet', 'weapon-mods'];
    for (const id of ['launcher', 'medkit', 'optics', 'grenade']) s.workshop.store[id] = 2;
    for (const id of ['armor', 'scope', 'cloak', 'sniper']) s.workshop.store[id] = 1;
    s.workshop.store.skylark = 2; // ADR-0366 EARS 16
    s.workshop.store.mole = 2; // ADR-0368 EARS 26
    for (const [i, u] of (s.roster.soldiers as { id: string }[]).entries())
      if (i > 1) s.workshop.equipped[u.id] = { ...(s.workshop.equipped[u.id] ?? {}), weapon: i % 2 ? 'mg' : 'sniper' };
  }
  return JSON.stringify(raw);
}

// «Кузня» — за вкладками (rc-fgrp-0…4: «Спорядження», «Зброя», «Модулі», «Перехоплювач», «Здобич»), «Лабораторія», решта
const CARD_LIMITS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  '360x800': { 'rc-fgrp-0': 143, 'rc-fgrp-1': 159, 'rc-fgrp-2': 33, 'rc-fgrp-3': 156, 'rc-fgrp-4': 161, lab: 21 },
  '390x844': { 'rc-fgrp-0': 48, 'rc-fgrp-1': 64, 'rc-fgrp-2': 0, 'rc-fgrp-3': 40, 'rc-fgrp-4': 82, lab: 0 },
  '440x956': { 'rc-fgrp-0': 0, 'rc-fgrp-1': 0, 'rc-fgrp-2': 0, 'rc-fgrp-3': 0, 'rc-fgrp-4': 0, lab: 0 },
};

interface CardSample {
  card: string; // вкладка «Кузні», 'lab' чи місце
  page: number;
  inner: number;
  hangar: boolean;
  small: string[];
}

// Кожне з 12 місць, кожна вкладка картки й кожна плитка по черзі: прокрутка сторінки й картки, «Ангар», малі кнопки
const roomCards = (page: Page): Promise<CardSample[]> =>
  page.evaluate(() => {
    const de = document.documentElement;
    const card = (): HTMLElement => document.getElementById('bv-card')!;
    const ids = (sel: string): string[] => [...card().querySelectorAll(sel)].map((e) => e.id);
    const tap = (id: string): void => (document.getElementById(id) as HTMLButtonElement).click();
    const out: CardSample[] = [];
    const sample = (name: string): void => {
      const c = card();
      const oy = getComputedStyle(c).overflowY;
      out.push({
        card: name,
        page: de.scrollHeight - de.clientHeight,
        inner: oy === 'auto' || oy === 'scroll' ? c.scrollHeight - c.clientHeight : 0,
        hangar: document.getElementById('hangar-panel')!.checkVisibility(),
        small: [...c.querySelectorAll('button')]
          .filter((b) => b.checkVisibility() && Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height) < 43.9)
          .map((b) => b.id || b.className),
      });
    };
    for (let i = 0; i < 12; i++) {
      tap('bv-place-' + i);
      const room = card().dataset.room;
      const tabs = ids('.rc-ftabs > button, [id^="rc-grp-"]');
      for (const tab of tabs.length > 0 ? tabs : ['']) {
        if (tab !== '') tap(tab);
        const name = tab.startsWith('rc-fgrp-') ? tab : (room ?? `місце ${i}`);
        sample(name);
        for (const tile of ids('.rc-tile')) {
          if (document.getElementById(tile) === null) continue;
          tap(tile);
          sample(name);
        }
      }
      tap('bv-close');
    }
    return out;
  });

for (const [win, limits] of Object.entries(CARD_LIMITS)) {
  const [width, height] = win.split('x').map(Number) as [number, number];
  const key = `${width} × ${height}`;
  test.describe(`п81.5: картка приміщення — ${key}`, () => {
    test.use(touchWindow(width, height));

    test(`п81.5: під карткою кожного приміщення «Ангара» немає, сторінка за таблицею 2 — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const saves = { '12s': stateSave('12s'), '7n': stateSave('7n'), new: newSave(false), some: newSave(true), rooms: moreRooms() };
      for (const lang of LANGS) {
        await openGame(page, saves['12s'], lang);
        for (const [state, save] of Object.entries(saves)) {
          await loadSave(page, save);
          await click(page, 'geo-tab-base');
          const samples = await roomCards(page);
          await expect(page.locator('#hangar-panel'), `${key} ${lang} ${state}: «Ангар» після «✕»`).toBeVisible();
          // замір не порожній: пізня партія відкриває всі вкладки «Кузні» й «Лабораторію»
          if (state === '12s') {
            const seen = new Set(samples.map((s) => s.card));
            for (const card of Object.keys(limits)) expect(seen, `${key} ${lang}: картку ${card} виміряно`).toContain(card);
          }
          const worst: Record<string, number> = {};
          for (const s of samples) worst[s.card] = Math.max(worst[s.card] ?? 0, s.page);
          for (const [card, over] of Object.entries(worst))
            expect.soft(over, `${key} ${lang} ${state}, ${card}: прокрутка сторінки`).toBeLessThanOrEqual(limits[card] ?? 0);
          expect(
            samples.filter((s) => s.hangar).map((s) => s.card),
            `${key} ${lang} ${state}: «Ангар» під карткою`
          ).toEqual([]);
          expect(Math.max(...samples.map((s) => s.inner)), `${key} ${lang} ${state}: прокрутка в картці`).toBeLessThanOrEqual(1);
          expect([...new Set(samples.flatMap((s) => s.small))], `${key} ${lang} ${state}: кнопки картки ≥ 44 px`).toEqual([]);
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- EARS 5, 6, таблиця 3: бій у портреті --------------------------------------------------------------------------

// Місія зонда зі стану 12s: 5 бійців, 14 плиток дій. null — малий телефон: типово на весь екран, сторінка не гортається.
// 320 × 568, 375 × 667, 440 × 800, 440 × 830 і 834 × 1194 тієї ж таблиці тримає full-battle (сценарій «Нові істоти»).
// Число — вище вікно: типово звичайний вигляд, плиток за краєм немає, сторінка — не більша
const BATTLE: readonly { width: number; height: number; page: Cell | null }[] = [
  { width: 390, height: 664, page: null },
  { width: 360, height: 780, page: null },
  { width: 360, height: 800, page: null },
  { width: 390, height: 800, page: null },
  { width: 412, height: 800, page: null },
  // ADR-0368 п. 53 (#1318): поріг 830 px — і ці вікна на весь екран
  { width: 375, height: 812, page: null },
  { width: 360, height: 820, page: null },
  { width: 390, height: 820, page: null },
  { width: 440, height: 830, page: null },
  { width: 390, height: 844, page: 29 },
  { width: 393, height: 852, page: 24 },
  { width: 412, height: 915, page: 16 },
  { width: 430, height: 932, page: 16 },
  { width: 440, height: 956, page: 16 },
];

test.describe('п81.5: бій у портреті', () => {
  test.use(touchWindow(390, 664));

  for (const lang of LANGS) {
    test(`п81.5: типовий вигляд, кнопки у вікні, сторінка за таблицею 3 — ${lang}`, async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), lang);
      for (const win of BATTLE) {
        const label = `${win.width} × ${win.height} ${lang}`;
        await page.setViewportSize({ width: win.width, height: win.height });
        await openGame(page, stateSave('12s'), lang);
        await page.locator('[id^="btn-mission-"]').first().dispatchEvent('click');
        await page.locator('#btn-deploy').click();
        await expect(page.locator('#battle-panel')).toBeVisible();
        const m = await page.evaluate(() => {
          const all = [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card, #btoolbar button, #bctx > *, #bfit')].filter((e) =>
            e.checkVisibility()
          );
          const de = document.documentElement;
          // не накрита: середина елемента — він сам; вимкнену плитку телефона дотик не ловить — ловить смуга дій під нею
          const covered = (e: HTMLElement): boolean => {
            const r = e.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !(e.contains(top) || (e.matches(':disabled') && top?.id === 'btoolbar'));
          };
          return {
            full: document.body.classList.contains('battle-full'),
            tiles: all.filter((e) => e.matches('#btoolbar button')).length,
            squad: all.filter((e) => e.matches('.sq-card')).length,
            outside: all
              .filter((e) => {
                const r = e.getBoundingClientRect();
                return r.left < 0 || r.top < -0.5 || r.right > innerWidth || r.bottom > innerHeight + 0.5;
              })
              .map((e) => e.id || e.className),
            covered: all.filter(covered).map((e) => e.id || e.className),
            small: all
              .filter((e) => e.matches('button') && Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height) < 43.9)
              .map((e) => e.id),
            page: de.scrollHeight - de.clientHeight,
          };
        });
        expect([m.squad, m.tiles], `${label}: бійці й плитки дій`).toEqual([5, 14]);
        expect(m.full, `${label}: вигляд на весь екран`).toBe(win.page === null);
        expect(m.outside, `${label}: за вікном`).toEqual([]);
        expect(m.covered, `${label}: накриті`).toEqual([]);
        expect(m.small, `${label}: цілі менші за 44 px`).toEqual([]);
        expect.soft(m.page, `${label}: сторінка`).toBeLessThanOrEqual(win.page === null ? 0 : at(win.page, lang));
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  }
});

// --- EARS 7, таблиця 5: «Кузня» з повним складом, трьома видами й «some» -------------------------------------------

// Межа прокрутки картки за вкладками [Спорядження, Зброя, Модулі, Перехоплювач, Здобич]; стан без рядка — усі нулі.
// Вікна з мишею, крім 1194 × 834 (дотик) і 320 × 568 (дотик, картка на весь екран)
const NONE: readonly Cell[] = [0, 0, 0, 0, 0];
type ForgeState = '12s' | 'bot' | 'some';
const PHONE_FORGE: readonly Cell[] = [[23, 0, 59], [39, 39, 75], 0, 0, [0, 0, 12]];
const FORGE: Readonly<Record<string, Partial<Record<ForgeState, readonly Cell[]>>>> = {
  '1024x768': { '12s': [1, [1, 1, 17], 0, 29, 0], some: [0, [0, 0, 10], 0, 0, 0] },
  '1280x800': {
    '12s': [17, [17, 17, 33], [1, 1, 17], 45, 16],
    bot: [0, [10, 10, 11], 0, 0, [8, 8, 22]],
    some: [0, [10, 10, 26], 0, 0, [8, 8, 22]],
  },
  '1280x600': {
    '12s': [8, [8, 8, 24], [0, 0, 7], 31, 5],
    bot: [0, [8, 8, 9], 0, 0, [5, 5, 19]],
    some: [0, [8, 8, 24], 0, 0, [5, 5, 19]],
  },
  '1366x768': {},
  '1366x657': {},
  '1440x760': {},
  '1194x834': {},
  '320x568': { '12s': PHONE_FORGE, bot: PHONE_FORGE, some: PHONE_FORGE },
};
const FORGE_TOUCH = ['1194x834', '320x568'];

// bot — склад пізньої партії бота як є (сід 7, «норма»): три види речей по дві
const forgeSaves = (): Readonly<Record<ForgeState, string>> => ({
  '12s': stateSave('12s'),
  bot: stateSave('12s', (raw) => {
    const store = raw.state.workshop.store;
    for (const id of Object.keys(store)) store[id] = ['shotgun', 'jet', 'light-armor'].includes(id) ? 2 : 0;
  }),
  some: newSave(true),
});

for (const [win, limits] of Object.entries(FORGE)) {
  const [width, height] = win.split('x').map(Number) as [number, number];
  const touch = FORGE_TOUCH.includes(win);
  const key = `${width} × ${height}`;
  test.describe(`п81.5: «Кузня» — ${key}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width < 500 });

    test(`п81.5: кожна плитка кожної вкладки — прокрутка картки за таблицею 5 — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const saves = forgeSaves();
      for (const lang of LANGS) {
        await openGame(page, saves['12s'], lang);
        for (const [state, save] of Object.entries(saves) as [ForgeState, string][]) {
          await loadSave(page, save);
          await page.evaluate(() => {
            const tab = document.getElementById('geo-tab-base')!;
            (tab.checkVisibility() ? tab : document.getElementById('geo-view-base')!).click();
            document.getElementById('bv-place-1')!.click();
          });
          await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
          const tabs = await page.evaluate(() => {
            const card = document.getElementById('bv-card')!;
            const ids = (sel: string): string[] => [...card.querySelectorAll(sel)].map((e) => e.id);
            const extra = (e: Element): number => (/auto|scroll/.test(getComputedStyle(e).overflowY) ? e.scrollHeight - e.clientHeight : 0);
            // картка на екрані планшета не гортається сама — зайва висота гортає колонку чи сторінку (аудит PR #1324)
            const scroll = (): number => {
              let over = extra(card);
              if (getComputedStyle(card).position === 'fixed') return over;
              for (let e = card.parentElement; e !== null && e !== document.body; e = e.parentElement) over = Math.max(over, extra(e));
              return Math.max(over, document.documentElement.scrollHeight - document.documentElement.clientHeight);
            };
            return ids('.rc-ftabs > button').map((tab) => {
              document.getElementById(tab)!.click();
              const tiles = ids('.rc-tile');
              let over = 0;
              for (const tile of tiles) {
                document.getElementById(tile)!.click();
                over = Math.max(over, scroll());
              }
              return { tab, tiles: tiles.length, over };
            });
          });
          expect(
            tabs.map((t) => t.tab),
            `${key}: п'ять вкладок`
          ).toEqual([0, 1, 2, 3, 4].map((i) => 'rc-fgrp-' + i));
          if (state === '12s') expect(Math.min(...tabs.map((t) => t.tiles)), `${key}: плитки є`).toBeGreaterThan(0);
          for (const [i, t] of tabs.entries())
            expect
              .soft(t.over, `${key} ${lang} ${state}, ${t.tab}: прокрутка картки`)
              .toBeLessThanOrEqual(at((limits[state] ?? NONE)[i]!, lang));
          await click(page, 'bv-close');
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- EARS 9, таблиця 4: вікна телефона боком -----------------------------------------------------------------------

const ENDS = ['won1', 'won2', 'won3', 'betrayal', 'siege', 'lost'] as const;
type End = (typeof ENDS)[number];
const endRoot = (end: End) => (end === 'lost' ? '#campaign-defeat' : '#campaign-victory');

// П'ять перемог і поразка — стани екранів кінця, як у phase71. Партії бота — раз на воркер (кілька секунд)
let ends: Readonly<Record<End, string>> | undefined;
const endSaves = (): Readonly<Record<End, string>> => (ends ??= makeEndSaves());
function makeEndSaves(): Readonly<Record<End, string>> {
  const base = serializeParty(createParty(42, 'норма'));
  const first = deserializeParty(base);
  first.campaign.status = 'перемога';
  const lost = deserializeParty(base);
  Object.assign(lost.campaign, { status: 'поразка', threat: 100, defeatDay: 1 });
  const two = createParty(2, 'легкий');
  simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, start: two });
  const three = createParty(2, 'легкий');
  simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: three });
  const won3 = serializeParty(three);
  const score = three.campaign.third!.score!;
  // «Зрада» й «Облога»: стан готує ядро входом, фінал дописано (перевірка сейва його приймає)
  const b = deserializeParty(won3);
  enterBetrayal(b);
  const bs = b.campaign.betrayal!;
  Object.assign(bs, { suspects: [bs.traitor], clues: 2, victoryDay: bs.day + 5, score: { ...score } });
  b.campaign.status = 'перемога';
  const g = deserializeParty(won3);
  enterSiege(g);
  const gs = g.campaign.siege!;
  Object.assign(gs, { victoryDay: gs.day + 10, stormDay: gs.day + 10, assaults: 2, score: { ...score } });
  delete gs.storm;
  g.campaign.status = 'перемога';
  return {
    won1: serializeParty(first),
    won2: serializeParty(two),
    won3,
    betrayal: serializeParty(b),
    siege: serializeParty(g),
    lost: serializeParty(lost),
  };
}

// Межа прокрутки екранів кінця; вікна й екрана без числа — нуль
const END_LIMITS: Readonly<Record<string, Partial<Record<End, Cell>>>> = {
  '568x320': { won3: [0, 0, 10], betrayal: [1, 0, 10], siege: [29, 10, 10] },
  '667x375': {},
  '800x360': {},
  '844x390': {},
  '956x440': {},
};

// Прокрутка вікна: найбільша серед нього й прокручуваних блоків; ще — чи стовпчики поруч і малі кнопки
const dialogState = (page: Page, root: string, left = '', right = '') =>
  page.locator(root).evaluate(
    (d, sel) => {
      const all = [d, ...d.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY));
      const buttons = [...d.querySelectorAll('button, summary')].filter((b) => b.checkVisibility());
      const box = (s: string): DOMRect => d.querySelector(s)!.getBoundingClientRect();
      return {
        over: Math.max(0, ...all.map((e) => e.scrollHeight - e.clientHeight)),
        side: d.scrollWidth - d.clientWidth,
        between: sel.left === '' ? 1 : box(sel.right).left - box(sel.left).right,
        buttons: buttons.length,
        small: buttons
          .filter((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height) < 43.9)
          .map((b) => b.id || b.className),
      };
    },
    { left, right }
  );

for (const [win, limits] of Object.entries(END_LIMITS)) {
  const [width, height] = win.split('x').map(Number) as [number, number];
  const key = `${width} × ${height}`;
  test.describe(`п81.5: вікна боком — ${key}`, () => {
    test.use(touchWindow(width, height));

    test(`п81.5: «Налаштування», «Нова партія», «Збереження» — без прокрутки — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      for (const lang of LANGS) {
        const check = async (root: string, left: string, right: string): Promise<void> => {
          await expect(page.locator(root)).toBeVisible();
          const m = await dialogState(page, root, left, right);
          const label = `${key} ${lang} ${root}`;
          expect(m.buttons, `${label}: кнопки є`).toBeGreaterThan(0);
          expect.soft(m.over, `${label}: прокрутка`).toBe(0);
          expect.soft(m.side, `${label}: прокрутка вбік`).toBe(0);
          expect.soft(m.between, `${label}: два стовпчики`).toBeGreaterThan(0);
          expect.soft(m.small, `${label}: цілі менші за 44 px`).toEqual([]);
        };
        await openGame(page, stateSave('12s'), lang);
        await click(page, 'btn-menu');
        await click(page, 'btn-menu-settings');
        await check('#settings-dialog', '[data-section="lang"]', '[data-section="sound"]');
        await click(page, 'settings-close');
        await click(page, 'btn-menu');
        await click(page, 'btn-menu-save');
        await click(page, 'btn-save-1'); // слот із датою запису — рядок вищий, ніж у сейва, покладеного в сховище
        await check('#save-dialog', '.save-row:nth-child(1)', '.save-row:nth-child(2)');
        await page.reload();
        await page.locator('#btn-start-new').tap();
        await check('#new-game-dialog', '', '');
        await page.locator('#new-game-more summary').tap();
        await check('#new-game-dialog', '#new-game-preset', '#new-game-more');
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });

    test(`п81.5: п'ять перемог і поразка — прокрутка за таблицею 4 — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const saves = endSaves();
      for (const lang of LANGS)
        for (const end of ENDS) {
          await openGame(page, saves[end], lang, {}, endRoot(end));
          const m = await dialogState(page, endRoot(end));
          const label = `${key} ${lang} ${end}`;
          expect(m.buttons, `${label}: кнопки є`).toBeGreaterThan(0);
          expect.soft(m.over, `${label}: прокрутка`).toBeLessThanOrEqual(at(limits[end] ?? 0, lang));
          expect.soft(m.side, `${label}: прокрутка вбік`).toBe(0);
          expect.soft(m.small, `${label}: цілі менші за 44 px`).toEqual([]);
        }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// EARS 9, порядок обходу клавіатурою («Налаштування» — album): Tab іде за розміткою й проходить кожну кнопку
const tabOrder = async (page: Page, root: string): Promise<void> => {
  const total = await page.locator(root).evaluate((d) => {
    const buttons = [...d.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.checkVisibility() && !b.disabled);
    return buttons.length;
  });
  const seen: number[] = [];
  const buttons = new Set<number>();
  for (let i = 0; i < total * 3; i++) {
    await page.keyboard.press('Tab');
    const [index, button] = await page.evaluate((r) => {
      const e = document.activeElement!;
      return [[...document.querySelector(r)!.querySelectorAll('*')].indexOf(e), e.matches('button')] as const;
    }, root);
    if (index < 0) continue;
    if (seen.includes(index)) break;
    seen.push(index);
    if (button) buttons.add(index);
  }
  expect(buttons.size, `${root}: Tab проходить кожну кнопку`).toBe(total);
  // по колу в порядку розмітки: назад — щонайбільше один раз (з кінця на початок)
  const back = seen.filter((v, i) => v < seen[(i + seen.length - 1) % seen.length]!).length;
  expect(back, `${root}: порядок обходу — як у розмітці (${seen.join(', ')})`).toBeLessThanOrEqual(1);
};

test.describe('п81.5: обхід клавіатурою боком', () => {
  test.use(touchWindow(667, 375));

  test('п81.5: «Нова партія», «Збереження» й екрани кінця — Tab за порядком розмітки', async ({ page }) => {
    const errors = watchErrors(page);
    const saves = endSaves();
    await openGame(page, stateSave('12s'), 'uk');
    await click(page, 'btn-menu');
    await click(page, 'btn-menu-save');
    await tabOrder(page, '#save-dialog');
    await page.reload();
    await page.locator('#btn-start-new').tap();
    await page.locator('#new-game-more summary').tap();
    await tabOrder(page, '#new-game-dialog');
    for (const end of ['won3', 'lost'] as const) {
      await openGame(page, saves[end], 'uk', {}, endRoot(end));
      await tabOrder(page, endRoot(end));
    }
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});
