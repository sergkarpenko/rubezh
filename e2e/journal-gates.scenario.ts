// e2e/journal-gates.scenario.ts
// п65.4 (Т.634, ADR-0325): гейти журналу п65.2 (Т.632) на типових вікнах і мовах uk / en / de — фільтри в один рядок
// без обрізаних підписів, на дотику ≥ 44 px, значки 24 / 28 px, шрифт запису 13 px, поле запису 6 px, роздільник
// доби 8 / 8 px; в альбомі телефона (540–599 px) фільтри — у рядку назви; без прокрутки вбік.
// Те саме для «Кузні» (Т.633, Т.636): ціна на кожній плитці (закриті — «🔒 N …»), одна «Замовити» на вкладці — обраного
// виробу, у вкладці «Перехоплювач» — широка плитка перехоплювача з ціною
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

async function newGame(page: Page, lang: string): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto(lang === 'uk' ? './' : './?lang=' + lang);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more summary').click();
  await page.locator('#new-game-seed').fill('42'); // детермінізм (ADR-0003): склад журналу не залежить від випадкового сіду
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

const WINDOWS = [
  { width: 320, height: 568, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 1024, height: 768, touch: false },
] as const;

for (const win of WINDOWS) {
  for (const lang of ['uk', 'en', 'de']) {
    const label = `${win.width} × ${win.height} ${lang}`;
    test.describe(`Т.634: журнал — ${label}`, () => {
      test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

      test(`фільтри в один рядок, значки, поля записів — ${label}`, async ({ page }) => {
        const errors = watchErrors(page);
        await newGame(page, lang);
        // 100 тіків (до Д3 02:00): записи кількох діб, роздільник групи
        for (let i = 0; i < 100; i++) await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
        await (win.touch ? page.locator('#btn-log').tap() : page.locator('#btn-log').click());
        await expect(page.locator('#journal')).toHaveClass(/expanded/);
        const m = await page.evaluate(() => {
          const box = (el: Element) => el.getBoundingClientRect();
          const tabs = [...document.querySelectorAll<HTMLElement>('#log-tabs button')];
          const log = document.getElementById('log')!;
          const entries = [...log.querySelectorAll<HTMLElement>('li:not([style*="none"])')];
          const head = entries.find((li) => li.hasAttribute('data-head'));
          const plain = entries.find((li) => !li.hasAttribute('data-head'));
          const icon = (li: Element | undefined) => (li?.querySelector('.j-ic-img') ? box(li.querySelector('.j-ic-img')!).width : 0);
          const jr = box(document.getElementById('journal')!);
          return {
            tabs: tabs.map((b) => ({
              top: Math.round(box(b).top),
              w: box(b).width,
              h: box(b).height,
              ic: box(b.querySelector('.tab-ic')!).width,
              // підпис не обрізано: вміст не ширший за кнопку (без overflow: hidden scrollWidth = clientWidth + виступ)
              clip: b.scrollWidth - b.clientWidth,
              right: box(b).right,
              left: box(b).left,
            })),
            tabsTop: box(document.getElementById('log-tabs')!).top,
            titleBottom: box(document.querySelector('#journal h2')!).bottom,
            logTop: box(log).top,
            font: getComputedStyle(log).fontSize,
            entryCount: entries.length,
            padTop: plain ? getComputedStyle(plain).paddingTop : '',
            icon: icon(plain),
            head: head ? [getComputedStyle(head, '::before').marginTop, getComputedStyle(head, '::before').marginBottom] : [],
            docX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            logX: log.scrollWidth - log.clientWidth,
            jl: jr.left,
            jrt: jr.right,
            vw: document.documentElement.clientWidth,
          };
        });
        expect(new Set(m.tabs.map((t) => t.top)).size, `${label}: п’ять фільтрів — в один рядок`).toBe(1);
        expect(m.tabs.length).toBe(5);
        for (const t of m.tabs) {
          expect(t.ic, `${label}: значок фільтра 24 px`).toBe(24);
          expect(t.clip, `${label}: підпис фільтра не обрізано`).toBeLessThanOrEqual(0);
          expect(t.left, `${label}: фільтр у межах вікна`).toBeGreaterThanOrEqual(-0.5);
          expect(t.right, `${label}: фільтр у межах вікна`).toBeLessThanOrEqual(m.vw + 0.5);
          if (win.touch) {
            expect(t.h, `${label}: фільтр на дотику ≥ 44 px заввишки`).toBeGreaterThanOrEqual(44);
            expect(t.w, `${label}: фільтр на дотику ≥ 44 px завширшки`).toBeGreaterThanOrEqual(44);
          }
        }
        expect(m.font, `${label}: шрифт записів 13 px`).toBe('13px');
        expect(m.entryCount, `${label}: записи є`).toBeGreaterThan(0);
        expect(m.padTop, `${label}: поле запису 6 px`).toBe('6px');
        expect(m.icon, `${label}: значок запису 28 px`).toBe(28);
        expect(m.head, `${label}: роздільник доби є, поле 8 / 8 px`).toEqual(['8px', '8px']);
        expect(m.jl, `${label}: журнал у межах вікна ліворуч`).toBeGreaterThanOrEqual(-0.5);
        expect(m.jrt, `${label}: журнал у межах вікна праворуч`).toBeLessThanOrEqual(m.vw + 0.5);
        expect(m.docX, `${label}: прокрутка вбік`).toBeLessThanOrEqual(0);
        expect(m.logX, `${label}: прокрутка вбік у стрічці`).toBeLessThanOrEqual(0);
        if (win.width === 568) {
          // 540–599 px в альбомі: фільтри — у рядку назви й «✕», стрічка нижче
          expect(m.tabsTop, `${label}: фільтри в рядку назви`).toBeLessThan(m.titleBottom);
        } else if (win.width < 540) {
          expect(m.tabsTop, `${label}: фільтри окремим рядком під назвою`).toBeGreaterThanOrEqual(m.titleBottom - 1);
        }
        expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
      });
    });
  }
}

// ціна плитки — шаблон `lab.cr` мови: «N кр.» / «N cr.» / «N Cr.»
const CR = { uk: '\\d+ кр\\.', en: '\\d+ cr\\.', de: '\\d+ Cr\\.' } as const;

const FORGE_WINDOWS = [
  { width: 375, height: 667, touch: true, lang: 'uk' },
  { width: 568, height: 320, touch: true, lang: 'de' },
  { width: 1366, height: 768, touch: false, lang: 'en' },
] as const;

for (const win of FORGE_WINDOWS) {
  const label = `${win.width} × ${win.height} ${win.lang}`;
  test.describe(`Т.634: «Кузня» — ${label}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`ціни на плитках і одна «Замовити» на вкладці — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page, win.lang);
      const tap = async (sel: string): Promise<void> => void (await (win.touch ? page.locator(sel).tap() : page.locator(sel).click()));
      const baseTab = page.locator('#geo-tab-base');
      await ((await baseTab.isVisible()) ? baseTab : page.locator('#geo-view-base')).click();
      await tap('#bv-place-1');
      const card = page.locator('#bv-card');
      await expect(card).toHaveAttribute('data-room', 'forge');
      let lockedAll = 0;
      for (const g of [0, 1, 2, 3]) {
        await tap('#rc-fgrp-' + g);
        const m = await card.evaluate((c, cr) => {
          const shown = (e: Element): boolean => e.getClientRects().length > 0;
          const tiles = [...c.querySelectorAll<HTMLElement>('.rc-tiles > .rc-tile')].filter(shown);
          return {
            tiles: tiles.length,
            noPrice: tiles.filter((t) => !new RegExp(cr).test(t.querySelector('.rc-s')?.textContent ?? '')).length,
            locked: tiles.filter((t) => t.classList.contains('lock')).map((t) => t.querySelector('.rc-s')!.textContent ?? ''),
            order: [...c.querySelectorAll<HTMLElement>('button.research')].filter(shown).map((b) => b.id),
            wide: tiles.filter((t) => t.classList.contains('wide')).length,
          };
        }, CR[win.lang]);
        const what = `${label}, вкладка ${g}`;
        expect(m.tiles, `${what}: плитки є`).toBeGreaterThan(0);
        expect(m.noPrice, `${what}: ціна — на кожній плитці`).toBe(0);
        for (const text of m.locked) expect(text, `${what}: закрита плитка — «🔒 N …»`).toMatch(/^🔒 \d+/);
        lockedAll += m.locked.length;
        expect(m.order.length, `${what}: одна «Замовити» — обраного виробу: ${m.order.join(', ')}`).toBe(1);
        if (g === 3) {
          expect(m.order, `${what}: «Замовити» перехоплювача`).toEqual(['btn-order-interceptor']);
          expect(m.wide, `${what}: широка плитка перехоплювача`).toBe(1);
        } else expect(m.order[0], `${what}: «Замовити» виробу, не перехоплювача`).not.toBe('btn-order-interceptor');
      }
      expect(lockedAll, `${label}: на першій добі є закриті плитки з ціною`).toBeGreaterThan(0);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}
