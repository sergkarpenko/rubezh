// e2e/swipe.scenario.ts — п85.2 (Т.811; ADR-0373): змах пальцем убік гортає вкладки «Мапа · Загін · Вузол». Жести — дотиком
// через CDP на 440 × 956 і 834 × 1194 (рух униз, картка приміщення на весь екран, «менше руху» — 375 × 667), пізня партія:
// - EARS 1, 5, 17: туди й назад — вкладка, пам'ять, верх сторінки; сусідня поруч під час руху; прокрутки вбік немає ні під
//   час, ні після (клас `overflow-x: clip` тоді вже знято), стилів на панелях не лишається;
// - EARS 4, 6: край відскакує, коротка тяга повертається; EARS 9 і 10: смуга 24 px і другий палець змаху не дають;
// - EARS 7: змах, що почався на бюсті, картці бійця чи кнопці «Операцій», її не натискає;
// - EARS 8: рух униз гортає сторінку, вкладка та сама; EARS 11: картка району (змах із мапи й із самої картки), меню мапи,
//   картка приміщення; EARS 13: вікна OVERLAY_IDS і журнал; EARS 15: «менше руху»; EARS 16: два змахи без паузи;
// - EARS 19: по картці навчання — нічого, повз неї — перемикає; кожен блок із власною прокруткою має `touch-action`.
// п85.3 (Т.812): решта вікон плану — 320 × 568, 360 × 800, 375 × 667, 568 × 320, 956 × 440 (телефон боком — EARS 3) і
//   1080 × 810; 1194 × 834 — вкладок немає; EARS 12 — картина бази на 320 і 360 px; EARS 13 — бій; EARS 15 — «Анімація»
//   руху не вимикає; EARS 17 — висота сторінки, як після тапу; EARS 19 — навчання після змаху там само, де після тапу.
// Вікно висадки — e2e/swipe-loadout.scenario.ts; межі часу й кута — src/ui/swipe.test.ts. Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { OVERLAY_IDS } from '../src/ui/overlays';
import { finger, middle, nothing, openTab, still, tab, type Point } from './finger';
import { watchErrors } from './lang-gates';
import { openGame, stateSave } from './mid-campaign';

// сторінка: на скільки гортається вбік, скільки прокручено, чи лишились на панелях стилі жесту
const look = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const styles = [...document.querySelectorAll('#layout [data-gt]')].map((p) => p.getAttribute('style') ?? '').join('');
    return { side: d.scrollWidth - d.clientWidth, x: scrollX, y: Math.round(scrollY), styles };
  });
const CLEAN = { side: 0, x: 0, y: 0, styles: '' };

for (const win of [
  { width: 440, height: 956, mobile: true },
  { width: 834, height: 1194, mobile: false },
]) {
  test.describe(`п85.2: змах гортає вкладки — ${win.width} × ${win.height}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: true, isMobile: win.mobile });
    const right: Point = [win.width * 0.75, win.height * 0.6];
    const left: Point = [win.width * 0.25, win.height * 0.6];

    test('туди й назад, сусідня поруч, край, поріг, смуга краю, другий палець', async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), 'uk');
      const f = await finger(page);
      const roster = page.locator('section.panel[data-gt="squad"]');

      // під час жесту: чинна зсунута за пальцем, сусідня — рівно на ширину екрана далі, на тій висоті, де стане
      const during: { map: number; squad: number; top: number; side: number }[] = [];
      await f.swipe(right, -150, 3, async () => {
        during.push(
          await page.evaluate(() => {
            const box = (sel: string): DOMRect => document.querySelector(sel)!.getBoundingClientRect();
            const s = box('section.panel[data-gt="squad"]');
            const d = document.documentElement;
            return { map: box('#geo-panel').left, squad: s.left, top: s.top, side: d.scrollWidth - d.clientWidth };
          })
        );
      });
      await expect.poll(() => tab(page), { message: '«Мапа» → «Загін»' }).toBe('squad');
      await still(page);
      expect(await look(page)).toEqual(CLEAN);
      const at = (await roster.boundingBox())!;
      const [seen] = during;
      expect(seen!.side, 'під час руху сторінка вбік не гортається').toBe(0);
      expect(Math.abs(seen!.map - (at.x - 150)), 'чинна їде за пальцем').toBeLessThanOrEqual(1);
      expect(Math.abs(seen!.squad - (at.x - 150 + win.width)), 'сусідня поруч').toBeLessThanOrEqual(1);
      expect(Math.abs(seen!.top - at.y), 'сусідня на своєму місці').toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => localStorage.getItem('rubezh.settings.geo-tab'))).toBe('squad');
      await expect(page.locator('#geo-tab-squad')).toHaveAttribute('aria-pressed', 'true');

      await f.swipe(right, -150);
      await expect.poll(() => tab(page), { message: '«Загін» → «Вузол»' }).toBe('base');
      await still(page);
      expect(await look(page)).toEqual(CLEAN);
      // край: панель тягнеться на чверть руху й повертається
      let edge = 0;
      const rest = (await page.locator('#base-panel').boundingBox())!.x;
      await f.swipe(right, -160, 3, async () => {
        edge = (await page.locator('#base-panel').boundingBox())!.x - rest;
      });
      expect(Math.abs(edge + 40), 'за «Вузлом» — чверть руху').toBeLessThanOrEqual(1);
      await still(page);
      expect([await tab(page), await look(page)]).toEqual(['base', CLEAN]);
      await f.swipe(left, 150);
      await expect.poll(() => tab(page), { message: '«Вузол» → «Загін»' }).toBe('squad');
      await still(page);

      // коротка повільна тяга: пальця відпущено, коли він уже спинився
      await f.swipe(right, -60, 2, () => page.waitForTimeout(150));
      await still(page);
      expect([await tab(page), await look(page)], '60 px без поштовху').toEqual(['squad', CLEAN]);
      // смуга 24 px біля країв
      await nothing(page, f, [20, left[1]], 200, 'лівий край');
      await nothing(page, f, [win.width - 20, left[1]], -200, 'правий край');
      // другий палець (відстань між ними стала — це не щипок)
      const [rx, ry] = right;
      await f.touch('touchStart', right);
      await f.touch('touchMove', [rx - 100, ry]);
      await f.touch('touchStart', [rx - 100, ry], [rx - 100, ry + 100]);
      await f.touch('touchMove', [rx - 200, ry], [rx - 200, ry + 100]);
      await f.touch('touchEnd');
      await still(page);
      expect([await tab(page), (await look(page)).styles], 'другий палець — без змаху').toEqual(['squad', '']);

      // два змахи без паузи — дві вкладки: новий дотик завершує рух
      await f.swipe(left, 150);
      await f.swipe(right, -150);
      await f.swipe(right, -150);
      await expect.poll(() => tab(page), { message: '«Загін» → «Мапа» → «Загін» → «Вузол»' }).toBe('base');
      await still(page);
      expect(await look(page)).toEqual(CLEAN);
      expect(errors).toEqual([]);
    });

    test('з кнопок, мапи й карток: кнопку не натиснуто, картку району й меню закрито', async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), 'uk');
      const f = await finger(page);
      await page.evaluate(() => {
        const w = window as unknown as { __clicks: string[] };
        w.__clicks = [];
        addEventListener('click', (e) => e.isTrusted && w.__clicks.push((e.target as Element).outerHTML.slice(0, 80)), true);
      });
      const swipeFrom = async (sel: string, to: string): Promise<void> => {
        const [x, y] = await middle(page, sel);
        await f.swipe([x, y], x > win.width / 2 ? -130 : 130);
        await expect.poll(() => tab(page), { message: `змах із ${sel}` }).toBe(to);
        await still(page);
      };
      const buttons = await page.evaluate(() => {
        const out = [...document.querySelectorAll<HTMLElement>('#roster-grid button')].slice(0, 2);
        return out.map((b) => '#' + b.id);
      });
      expect(buttons).toHaveLength(2);
      for (const sel of buttons) {
        await openTab(page, 'squad');
        const [x] = await middle(page, sel);
        await swipeFrom(sel, x > win.width / 2 ? 'base' : 'map');
      }
      await openTab(page, 'map');
      const [ox, oy] = await middle(page, '[id^="btn-mission-"]');
      await f.swipe([Math.max(ox, 180), oy], -130);
      await expect.poll(() => tab(page), { message: 'змах із кнопки «Запустити місію»' }).toBe('squad');
      await still(page);
      await expect(page.locator('#loadout-dialog')).toBeHidden();
      expect(await page.evaluate(() => (window as unknown as { __clicks: string[] }).__clicks), 'натиснуто пальцем').toEqual([]);

      // картка району: змах із мапи поруч і з самої картки (на телефоні вона — дитина body)
      const card = page.locator('#region-card');
      for (const from of ['#geo', '#region-card']) {
        await openTab(page, 'map');
        await page.evaluate(() => document.querySelector<HTMLElement>('#region-keys .region-key')!.click());
        await expect(card).toBeVisible();
        const [x, y] =
          from === '#geo'
            ? await page.evaluate(() => {
                const r = document.getElementById('geo')!.getBoundingClientRect();
                return [r.right - 40, r.bottom - 20] as const;
              })
            : await middle(page, from);
        await f.swipe([Math.max(x, 170), y], -130);
        await expect.poll(() => tab(page), { message: `картку району відкрито, змах із ${from}` }).toBe('squad');
        await still(page);
        await expect(card).toBeHidden();
        await openTab(page, 'map');
        await expect(card, 'і після повернення').toBeHidden();
      }
      // меню мапи: тап по збитому зонду сейва
      const menu = page.locator('#map-menu');
      const probe = await page.evaluate(() => {
        const r = document.getElementById('geo')!.getBoundingClientRect();
        const [x, y] = [2, 3];
        return [r.left + ((x + 0.5) * r.width) / 16, r.top + ((y + 0.5) * r.height) / 9] as const;
      });
      await page.touchscreen.tap(probe[0], probe[1]);
      await expect(menu).toBeVisible();
      const [mx, my] = await middle(page, '#map-menu');
      await f.swipe([Math.max(mx, 170), my], -130);
      await expect.poll(() => tab(page), { message: 'змах із меню мапи' }).toBe('squad');
      await still(page);
      await expect(menu).toBeHidden();

      // картка приміщення поруч зі смугою (не на весь екран) — перемикає
      await openTab(page, 'base');
      await page.evaluate(() => document.getElementById('bv-place-1')!.click());
      await expect(page.locator('#bv-card')).toBeVisible();
      await f.swipe(await middle(page, '#bv-card'), 150);
      await expect.poll(() => tab(page), { message: 'змах із картки приміщення' }).toBe('squad');
      await still(page);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('п85.2: мапи ще не відкривали — 844 × 390', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('збережена вкладка «Загін»: мапа під час руху тієї самої величини й висоти, що й після', async ({ page }) => {
    await page.addInitScript((save) => {
      for (const [k, v] of [
        ['settings.tutorial', 'off'],
        ['settings.story', 'off'],
        ['settings.geo-tab', 'squad'],
        ['save.1', save],
      ])
        localStorage.setItem('rubezh.' + k!, v!);
    }, stateSave('12s'));
    await page.goto('./');
    const help = page.locator('#btn-help-close');
    if (await help.isVisible()) await help.tap();
    await page.locator('#btn-start-continue').tap();
    await expect(page.locator('body')).toHaveAttribute('data-geo-tab', 'squad');
    const geo = (): Promise<number[]> =>
      page.evaluate(() => {
        const r = document.getElementById('geo')!.getBoundingClientRect();
        return [r.top, r.width, r.height].map(Math.round);
      });
    const f = await finger(page);
    let during: number[] = [];
    await f.swipe([250, 250], 150, 3, async () => {
      during = await geo();
    });
    await expect.poll(() => tab(page)).toBe('map');
    await still(page);
    expect(during[1]).toBeGreaterThan(100);
    expect(during).toEqual(await geo());
  });
});

test.describe('п85.2: де змаху немає — 440 × 956', () => {
  test.use({ viewport: { width: 440, height: 956 }, hasTouch: true, isMobile: true });

  test('вікна поверх вкладок і журнал змаху не пускають; блоки з прокруткою мають touch-action', async ({ page }) => {
    await openGame(page, stateSave('12s'), 'uk');
    const f = await finger(page);
    await openTab(page, 'squad');
    for (const id of OVERLAY_IDS) {
      await page.evaluate((id) => document.getElementById(id)!.classList.remove('hidden'), id);
      await nothing(page, f, [330, 560], -150, id);
      await page.evaluate((id) => document.getElementById(id)!.classList.add('hidden'), id);
    }
    await page.evaluate(() => document.getElementById('btn-log')!.click());
    await expect(page.locator('body')).toHaveClass(/log-modal/);
    await nothing(page, f, [330, 560], -150, 'журнал');
    await page.evaluate(() => document.getElementById('btn-log-expand')!.click());
    await expect(page.locator('body')).not.toHaveClass(/log-modal/);
    await f.swipe([330, 560], -150);
    await expect.poll(() => tab(page), { message: 'без вікон — перемикає' }).toBe('base');
    // `touch-action` предка не діє на блок, що гортається сам: у кожного — власне правило
    for (const id of ['map', 'squad', 'base']) {
      await openTab(page, id);
      const bare = await page.evaluate(() =>
        [document.documentElement, document.body, ...document.querySelectorAll('#layout, #layout *')]
          .filter((e) => {
            const s = getComputedStyle(e);
            const own = e.matches('html, body, #layout') || /auto|scroll/.test(s.overflowX + s.overflowY);
            return own && e.getClientRects().length > 0 && s.touchAction !== 'pan-y pinch-zoom';
          })
          .map((e) => e.id || e.className || e.tagName)
      );
      expect(bare, id).toEqual([]);
    }
    // щипок збільшує сторінку: там палець гортає її вбік, як на `main`, а вкладки — ні
    await openTab(page, 'squad');
    await f.touch('touchStart', [170, 450], [220, 450]);
    for (let i = 1; i <= 8; i++) await f.touch('touchMove', [170 - i * 10, 450], [220 + i * 10, 450]);
    await f.touch('touchEnd');
    await expect.poll(() => page.evaluate(() => visualViewport!.scale), { message: 'щипок' }).toBeGreaterThan(1.5);
    await expect(page.locator('body')).toHaveClass(/page-zoomed/);
    const from = await page.evaluate(() => visualViewport!.offsetLeft);
    await f.swipe([330, 560], -150);
    await expect
      .poll(() => page.evaluate(() => visualViewport!.offsetLeft), { message: 'сторінку гортає палець' })
      .toBeGreaterThan(from + 20);
    await still(page);
    expect(await tab(page), 'збільшена сторінка').toBe('squad');
  });

  test('картка навчання: змах по ній — нічого, повз неї — вкладка', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.story', 'off'));
    await page.goto('./');
    const help = page.locator('#btn-help-close');
    if (await help.isVisible()) await help.tap();
    await page.locator('#btn-start-new').tap();
    await page.locator('#btn-new-game-start').tap();
    const card = page.locator('#tut-card');
    await expect(card).toBeVisible();
    const f = await finger(page);
    const box = (await card.boundingBox())!;
    await nothing(page, f, [330, box.y + box.height / 2], -150, 'по картці');
    await f.swipe([330, box.y > 400 ? 300 : 760], -150);
    await expect.poll(() => tab(page), { message: 'повз картку' }).toBe('squad');
  });
});

test.describe('п85.2: рух униз і «менше руху» — 375 × 667', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('палець униз гортає сторінку; картка приміщення на весь екран вкладки не міняє; «менше руху» — без зсуву', async ({ page }) => {
    await openGame(page, stateSave('12s'), 'uk');
    const f = await finger(page);
    // з прокрученого донизу «Вузла» коротка тяга до коротшого «Загону» й назад — сторінка там, де була
    await openTab(page, 'squad');
    const short = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    await openTab(page, 'base');
    await page.evaluate(() => scrollTo(0, 9999));
    const { y } = await look(page);
    expect(y, '«Вузол» довший за «Загін»').toBeGreaterThan(short);
    let pulled = y;
    await f.swipe([120, 400], 60, 2, async () => {
      pulled = (await look(page)).y;
      await page.waitForTimeout(150);
    });
    await still(page);
    expect([await tab(page), pulled, (await look(page)).y], 'прокрутка під час тяги й після').toEqual(['base', y, y]);
    await openTab(page, 'squad');
    await f.swipe([200, 500], -20, -150);
    await expect.poll(() => page.evaluate(() => scrollY), { message: 'сторінка гортається пальцем' }).toBeGreaterThan(50);
    await still(page);
    expect(await tab(page)).toBe('squad');
    await openTab(page, 'base');
    await page.evaluate(() => document.getElementById('bv-place-1')!.click());
    await expect(page.locator('#bv-card')).toHaveCSS('position', 'fixed');
    await nothing(page, f, [100, 400], 150, 'картка на весь екран');
    await page.evaluate(() => document.getElementById('bv-close')!.click());

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openTab(page, 'squad');
    let styles = 'не міряно';
    await f.swipe([300, 450], -150, 3, async () => {
      styles = (await look(page)).styles;
    });
    expect(styles, '«менше руху» — панелі на місці').toBe('');
    expect(await tab(page), 'перемкнуто одразу').toBe('base');
  });
});

// Решта вікон плану фази. y — звідки палець: під шапкою й над смугою вкладок; боком смуга — стовпчик праворуч
for (const [width, height] of [
  [320, 568],
  [360, 800],
  [375, 667],
  [568, 320],
  [956, 440],
  [1080, 810],
] as const) {
  test.describe(`п85.3: змах гортає вкладки — ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: Math.min(width, height) < 500 });

    test('туди й назад: сусідня поруч, вкладка й висота сторінки — як після тапу', async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), 'uk');
      const nav = (await page.locator('#geo-tabs').boundingBox())!;
      expect(nav.height > nav.width, 'смуга стовпчиком — лише телефон боком').toBe(height < 500);
      const f = await finger(page);
      const tall = (): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);
      const high: Record<string, number> = {};
      for (const id of ['map', 'squad', 'base']) {
        await openTab(page, id);
        high[id] = await tall();
      }
      await openTab(page, 'map');
      const dx = Math.min(150, width * 0.4);
      const panel = { map: '#geo-panel', squad: 'section.panel[data-gt="squad"]', base: '#base-panel' };
      const y = height * 0.62;
      for (const [from, to] of [
        ['map', 'squad'],
        ['squad', 'base'],
        ['base', 'squad'],
        ['squad', 'map'],
      ] as const) {
        const dir = (from === 'map' || to === 'base' ? 1 : -1) as 1 | -1;
        // картина бази на 320 і 360 px спершу гортається сама — ставимо її до краю в бік змаху
        await page.evaluate(() => document.querySelector('.bv-scroll')?.scrollTo(0, 0));
        const seen = { next: NaN, side: NaN };
        await f.swipe([width * (dir === 1 ? 0.7 : 0.3), y], -dir * dx, 3, async () => {
          seen.next = (await page.locator(panel[to]).boundingBox())!.x;
          seen.side = (await look(page)).side;
        });
        await expect.poll(() => tab(page), { message: `${from} → ${to}` }).toBe(to);
        await still(page);
        expect(await look(page), `${from} → ${to}`).toEqual(CLEAN);
        expect(await tall(), `висота «${to}»`).toBe(high[to]);
        expect(seen.side, 'під час руху сторінка вбік не гортається').toBe(0);
        const at = (await page.locator(panel[to]).boundingBox())!.x;
        expect(Math.abs(seen.next - (at + dir * (width - dx))), `${to} поруч`).toBeLessThanOrEqual(1);
      }
      expect(errors).toEqual([]);
    });
  });
}

for (const [width, height] of [
  [320, 568],
  [360, 800],
] as const) {
  test.describe(`п85.3: картина бази, ширша за екран, — ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test('змах спершу гортає картину, від її краю — перемикає вкладку', async ({ page }) => {
      await openGame(page, stateSave('12s'), 'uk');
      await openTab(page, 'base');
      const f = await finger(page);
      const picture = (): Promise<{ left: number; room: number }> =>
        page.evaluate(() => {
          const e = document.querySelector('.bv-scroll')!;
          return { left: Math.round(e.scrollLeft), room: e.scrollWidth - e.clientWidth };
        });
      const [cx, cy] = await middle(page, '.bv-scroll');
      const { room } = await picture();
      expect(room, 'картина ширша за екран').toBeGreaterThan(10);
      await page.evaluate(() => document.querySelector('.bv-scroll')!.scrollTo(0, 0));
      // ліворуч — картина до правого краю, панель на місці, вкладка та сама
      await nothing(page, f, [cx + 55, cy], -110, 'картина гортається, панель — ні');
      expect(await picture()).toEqual({ left: room, room });
      await nothing(page, f, [cx - 55, cy], 110, 'і назад');
      expect((await picture()).left).toBe(0);
      expect(await tab(page)).toBe('base');
      // картина вже біля лівого краю: змах праворуч — попередня вкладка
      await f.swipe([cx - 55, cy], 110);
      await expect.poll(() => tab(page), { message: 'від краю картини' }).toBe('squad');
      await still(page);
      expect(await look(page)).toEqual(CLEAN);
    });
  });
}

test.describe('п85.3: iPad боком, ширший за 1100 px, — 1194 × 834', () => {
  test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true });

  test('вкладок немає — змах не робить нічого', async ({ page }) => {
    await openGame(page, stateSave('12s'), 'uk');
    await expect(page.locator('#geo-tabs')).toBeHidden();
    const f = await finger(page);
    for (const y of [300, 500, 700]) await nothing(page, f, [800, y], -200, `y ${y}`);
    expect(await look(page)).toEqual(CLEAN);
  });
});

test.describe('п85.3: бій, «Анімація», навчання — 440 × 956', () => {
  test.use({ viewport: { width: 440, height: 956 }, hasTouch: true, isMobile: true });

  test('перемикач «Анімація» гри руху панелей не вимикає; у бою змах вкладок не міняє', async ({ page }) => {
    await openGame(page, stateSave('12s'), 'uk', { 'rubezh.settings.ambient': '0' });
    const f = await finger(page);
    let moved = 0;
    await f.swipe([330, 560], -150, 3, async () => {
      moved = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('#geo-panel')!).transform).e);
    });
    expect(moved).toBe(-150);
    await expect.poll(() => tab(page)).toBe('squad');
    await still(page);
    await openTab(page, 'map');
    await page.evaluate(() => document.querySelector<HTMLElement>('[id^="btn-mission-"]')!.click());
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#battle')).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/geo-tabbed/);
    for (const y of [300, 500]) await nothing(page, f, [330, y], -150, `бій, y ${y}`);
    expect(await page.evaluate(() => [document.documentElement, document.body].map((e) => getComputedStyle(e).touchAction))).toEqual([
      'auto',
      'auto',
    ]);
  });

  test('навчання після змаху — там само, де після тапу по смузі', async ({ page }) => {
    const card = page.locator('#tut-card');
    const start = async (): Promise<void> => {
      await page.goto('./');
      await page.evaluate(() => {
        localStorage.clear();
        localStorage.setItem('rubezh.settings.story', 'off');
      });
      await page.reload();
      const help = page.locator('#btn-help-close');
      if (await help.isVisible()) await help.tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#btn-new-game-start').tap();
      await expect(card).toBeVisible();
    };
    const now = async (): Promise<unknown> => [await card.isVisible(), await card.innerText(), await card.boundingBox()];
    await start();
    await page.locator('#geo-tab-squad').tap();
    await expect.poll(() => tab(page)).toBe('squad');
    const tapped = await now();
    await start();
    const box = (await card.boundingBox())!;
    await (await finger(page)).swipe([330, box.y > 400 ? 300 : 760], -150);
    await expect.poll(() => tab(page)).toBe('squad');
    await still(page);
    expect(await now()).toEqual(tapped);
  });
});
