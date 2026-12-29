// e2e/swipe-loadout.scenario.ts — п85.3 (Т.812; ADR-0373): змах пальцем убік гортає бійців у вікні «Спорядження перед
// вильотом». Жести — дотиком через CDP, пізня партія, загін з п'яти:
// - дев'ять вікон плану: EARS 2, 5 — наступний і попередній по колу, сусід поруч під час руху; EARS 17 — прокрутки вбік
//   немає, вікно й межа прокрутки картки ті самі; EARS 8 — палець униз гортає картку; ряд бюстів гортається сам; кожен
//   блок із власною прокруткою має `touch-action`;
// - 440 × 956 і 1194 × 834: EARS 7 — змах з кожної кнопки вікна її не натискає; тло, заголовок, смуга брифінгу;
//   EARS 6, 9, 10, 16 — поріг 28 % картки, край, другий палець, два змахи без паузи; EARS 14 — плитки вибору, один боєць;
//   EARS 13 — під профілем бійця змаху немає; EARS 15 — «менше руху»; EARS 18 — миша; EARS 10 — збільшена сторінка.
// Кут, утримання 0,5 с і швидкість поштовху — src/ui/swipe.test.ts: у навантаженому CI час жесту не певний. Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { finger, middle, nothing, still, type Finger, type Point } from './finger';
import { watchErrors } from './lang-gates';
import { openGame, stateSave } from './mid-campaign';

// Вікно висадки зонда; повертає номери бійців загону в порядку карток
async function openLoadout(page: Page): Promise<string[]> {
  await page.evaluate(() => document.querySelector<HTMLElement>('[id^="btn-mission-"]')!.click());
  await expect(page.locator('.lo-card.on')).toBeVisible();
  const ids = await page.locator('.lo-card').evaluateAll((c) => c.map((e) => (e as HTMLElement).dataset.unit!));
  expect(ids.length).toBe(5);
  return ids;
}
const shown = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.querySelector<HTMLElement>('.lo-card.on')?.dataset.unit);
// вікно: рамка, стрілки й кнопки на місці, прокрутки, залишки стилів жесту
const look = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const c = document.querySelector('.lo-cards')!;
    const box = [...document.querySelectorAll('#loadout-dialog :is(.screen-dialog, .lo-arrow, .lo-actions, .lo-cards)')].map((e) => {
      const r = e.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map(Math.round).join(' ');
    });
    // порожній `style=""` Chromium лишає, коли стиль ставлять і знімають між двома кадрами
    const styles = document.querySelectorAll(':is(.lo-card, .lo-sheet)[style]:not([style=""])').length;
    const flow = getComputedStyle(c).overflowX;
    return { box, side: d.scrollWidth - d.clientWidth, x: c.scrollLeft, flow, room: c.scrollHeight - c.clientHeight, styles };
  });
const width = (page: Page, sel: string): Promise<number> =>
  page.evaluate((sel) => document.querySelector(sel)!.getBoundingClientRect().width, sel);
const left = (page: Page, sel: string): Promise<number> =>
  page.evaluate((sel) => document.querySelector(sel)!.getBoundingClientRect().left, sel);
async function turned(page: Page, id: string | undefined, label: string): Promise<void> {
  await expect.poll(() => shown(page), { message: label }).toBe(id);
  await still(page);
}
// змаху немає: ні руху, ні іншого бійця
async function same(page: Page, f: Finger, from: Point, dx: number, label: string): Promise<void> {
  const was = await shown(page);
  await nothing(page, f, from, dx, label);
  expect(await shown(page), label).toBe(was);
}

for (const [w, h] of [
  [320, 568],
  [360, 800],
  [375, 667],
  [440, 956],
  [568, 320],
  [956, 440],
  [834, 1194],
  [1080, 810],
  [1194, 834],
] as const) {
  test.describe(`п85.3: змах гортає бійців — ${w} × ${h}`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: Math.min(w, h) < 500 });

    test('по колу в обидва боки, сусід поруч, вікно не рухається; картка — вниз, ряд бюстів — сам', async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), 'uk');
      const ids = await openLoadout(page);
      const f = await finger(page);
      const rest = await look(page);
      expect([rest.side, rest.x, rest.styles, rest.flow]).toEqual([0, 0, 0, 'auto']);
      const [cx, cy] = await middle(page, '.lo-cards');
      const home = await left(page, '.lo-card.on');
      const step = (await width(page, '.lo-cards')) + 6; // сусід — за 6 px від картки
      const dx = Math.min(130, w * 0.4);

      for (const [dir, to] of [
        [1, 1],
        [1, 2],
        [-1, 1],
        [-1, 0],
        [-1, 4],
        [1, 0],
      ] as const) {
        let cur = NaN;
        let next = NaN;
        let mid = rest;
        await f.swipe([cx + (dir * dx) / 2, cy], -dir * dx, 3, async () => {
          cur = await left(page, '.lo-card.on');
          next = await left(page, `.lo-card[data-unit="${ids[to]!}"]`);
          mid = await look(page);
          await expect(page.locator(`.lo-card[data-unit="${ids[to]!}"]`), 'сусіда видно').toBeVisible();
        });
        const label = `${dir === 1 ? 'ліворуч' : 'праворуч'} → боєць ${to + 1}`;
        await turned(page, ids[to], label);
        expect(Math.abs(cur - (home - dir * dx)), `${label}: картка за пальцем`).toBeLessThanOrEqual(1);
        expect(Math.abs(next - cur - dir * step), `${label}: сусід поруч`).toBeLessThanOrEqual(1);
        expect(mid, `${label}, під час руху`).toEqual({ ...rest, styles: 2, flow: 'hidden' });
        expect(await look(page), label).toEqual(rest);
      }

      // після змаху фокус і прокрутка — як після стрілки: до кнопки, якої торкались раніше, вікно не гортає
      const settle = (): Promise<unknown> =>
        page.evaluate(() => {
          const c = document.querySelector('.lo-cards')!;
          const out = [document.activeElement?.id, Math.round(c.scrollTop)];
          c.scrollTop = 0;
          return out;
        });
      const touchBelt = (): Promise<void> =>
        page.evaluate(() => {
          const tiles = document.querySelectorAll<HTMLElement>('.lo-card.on .lo-items button');
          tiles[tiles.length - 1]!.focus();
          document.querySelector('.lo-cards')!.scrollTop = 0;
        });
      await touchBelt();
      const [ax, ay] = await middle(page, '#btn-lo-next');
      await page.touchscreen.tap(ax, ay);
      await turned(page, ids[1], 'тап по стрілці');
      const tapped = await settle();
      expect(tapped).toEqual(['btn-lo-next', 0]);
      await touchBelt();
      await f.swipe([cx + dx / 2, cy], -dx);
      await turned(page, ids[2], 'змах після торкання пояса');
      expect(await settle(), 'фокус і прокрутка після змаху').toEqual(tapped);
      // палець униз — картка гортається (де вона вища за вікно), боєць той самий
      expect(rest.room > 0, 'картку гортають 320 × 568, 375 × 667 і телефон боком').toBe(h < 700);
      if (rest.room > 0) {
        await f.swipe([cx, cy + 25], 3, -60);
        await expect
          .poll(() => page.evaluate(() => document.querySelector('.lo-cards')!.scrollTop), { message: 'картка вниз' })
          .toBeGreaterThan(0);
        expect(await shown(page)).toBe(ids[2]);
      }
      // ряд бюстів гортається сам — на 568 × 320 вбік — і бійця не міняє
      const row = page.locator('.lo-pickrow');
      const room = await row.evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(room > 0, 'ряд бюстів довший за вікно').toBe(w === 568);
      await same(page, f, await middle(page, '.lo-pickrow'), -100, 'змах по ряду бюстів');
      if (room > 0) await expect.poll(() => row.evaluate((e) => e.scrollLeft), { message: 'ряд бюстів убік' }).toBeGreaterThan(20);

      // `touch-action` предка не діє на блок, що гортається сам: у кожного — власне правило, у ряду бюстів — типове
      await page.evaluate(() => document.querySelector<HTMLElement>('.lo-card.on [data-zone="weapon"]')!.click());
      await expect(page.locator('.lo-sheet')).toBeVisible();
      const rules = await page.evaluate(() =>
        [...document.querySelectorAll('#loadout-dialog, #loadout-dialog *')]
          .filter((e) => {
            const s = getComputedStyle(e);
            return e.getClientRects().length > 0 && (e.matches('.screen-dialog') || /auto|scroll/.test(s.overflowX + s.overflowY));
          })
          .map((e) => `${e.id || e.classList.item(e.classList.length - 1)!}: ${getComputedStyle(e).touchAction}`)
      );
      expect(rules).toEqual([
        'loadout-dialog: pan-y pinch-zoom',
        'screen-dialog: pan-y pinch-zoom',
        'lo-pickrow: auto',
        'lo-cards: pan-y pinch-zoom',
        'lo-sheet: pan-y pinch-zoom',
      ]);
      expect(errors).toEqual([]);
    });
  });
}

for (const [w, h] of [
  [440, 956],
  [1194, 834],
] as const) {
  test.describe(`п85.3: правила змаху у вікні висадки — ${w} × ${h}`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 500 });

    test('з кожної кнопки, тла, заголовка й смуги брифінгу: гортає, а кнопку не натискає', async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), 'uk');
      const ids = await openLoadout(page);
      const f = await finger(page);
      await page.evaluate(() => {
        const log: string[] = [];
        (window as unknown as { __clicks: string[] }).__clicks = log;
        addEventListener('click', (e) => e.isTrusted && log.push((e.target as Element).outerHTML.slice(0, 80)), true);
      });
      // кнопки картки — за місцем у ній: id в кожного бійця свої
      const spots = await page.evaluate(() => {
        const card = [...document.querySelectorAll('.lo-card.on button')].map((_, i) => ['.lo-card.on button', i] as const);
        const rest = [
          '#btn-lo-prev',
          '#btn-lo-next',
          '#btn-deploy',
          '#btn-deploy-cancel',
          '.gear-squad',
          '#loadout-title',
          '.lo-brief',
          '.lo-figure',
        ];
        return [...card, ...rest.map((sel) => [sel, 0] as const)];
      });
      expect(spots.length, 'око, броня, здобич, зброя, модуль, пояс, бюст, «Спорядити» і решта вікна').toBeGreaterThan(20);
      let at = 0;
      let done = 0;
      for (const [sel, i] of spots) {
        const r = await page.evaluate(
          ([sel, i]) => {
            const e = [...document.querySelectorAll(sel)].filter((x) => getComputedStyle(x).visibility === 'visible')[i];
            const b = e?.getBoundingClientRect();
            return b === undefined ? null : ([b.left + b.width / 2, b.top + b.height / 2] as const);
          },
          [sel, i] as const
        );
        if (r === null) continue; // у цього бійця речей менше
        const dir = r[0] > w / 2 ? 1 : -1;
        at = (at + dir + 5) % 5;
        await f.swipe(r, -dir * 110);
        await turned(page, ids[at], `змах із ${sel} № ${i + 1}`);
        done++;
      }
      expect(done, 'місць, з яких вели змах').toBeGreaterThanOrEqual(18);
      // тло навколо вікна
      at = (at + 4) % 5;
      await f.swipe([w * 0.3, h - 12], 110);
      await turned(page, ids[at], 'змах із тла');
      expect(await page.evaluate(() => (window as unknown as { __clicks: string[] }).__clicks), 'натиснуто пальцем').toEqual([]);
      await expect(page.locator('#profile-dialog')).toBeHidden();
      expect(errors).toEqual([]);
    });

    test('поріг, край, другий палець, два змахи без паузи, плитки вибору, один боєць', async ({ page }) => {
      await openGame(page, stateSave('12s'), 'uk');
      const ids = await openLoadout(page);
      const f = await finger(page);
      const rest = await look(page);
      const [cx, cy] = await middle(page, '.lo-cards');
      const near = Math.min(90, (await width(page, '.lo-cards')) * 0.28); // 440 × 956 — 83 px, ширше — 90
      const slow = (): Promise<void> => page.waitForTimeout(150); // палець спинився: уже не поштовх
      await f.swipe([cx + 45, cy], -(near - 4), 2, slow);
      await still(page);
      expect([await shown(page), await look(page)], 'коротша тяга повертається').toEqual([ids[0], rest]);
      await f.swipe([cx + 45, cy], -(near + 1), 2, slow);
      await turned(page, ids[1], 'поріг');
      await f.swipe([cx - 45, cy], 120);
      await turned(page, ids[0], 'назад');

      await same(page, f, [20, cy], 150, 'лівий край');
      await same(page, f, [w - 20, cy], -150, 'правий край');
      // другий палець (відстань між ними стала — це не щипок)
      await f.touch('touchStart', [cx + 60, cy]);
      await f.touch('touchMove', [cx - 40, cy]);
      await f.touch('touchStart', [cx - 40, cy], [cx - 40, cy + 60]);
      await f.touch('touchMove', [cx - 90, cy], [cx - 90, cy + 60]);
      await f.touch('touchEnd');
      await still(page);
      expect([await shown(page), await look(page)], 'другий палець').toEqual([ids[0], rest]);

      // два змахи без паузи: дотик другого завершує рух першого одразу, і вікно перемальовується під пальцем
      await f.swipe([cx + 60, cy], -120);
      await f.touch('touchStart', [cx + 60, cy]);
      const [first, cls] = await page.evaluate(() => [
        document.querySelector<HTMLElement>('.lo-card.on')!.dataset.unit,
        document.documentElement.className,
      ]);
      expect(first, 'новий дотик завершує рух').toBe(ids[1]);
      expect(cls).not.toContain('swipe-run');
      for (const dx of [40, 80, 120]) await f.touch('touchMove', [cx + 60 - dx, cy]);
      await f.touch('touchEnd');
      await turned(page, ids[2], 'два змахи — два бійці');
      expect(await look(page)).toEqual(rest);

      // плитки вибору їдуть з карткою й не виходять за її край; коротка тяга їх лишає, новий боєць — закриває
      const sheet = page.locator('.lo-sheet');
      await page.evaluate(() => document.querySelector<HTMLElement>('.lo-card.on [data-zone="weapon"]')!.click());
      await expect(sheet).toBeVisible();
      const from = await middle(page, '.lo-sheet');
      const sat = await left(page, '.lo-sheet');
      const edge = await left(page, '.lo-cards');
      let seen: { left: number; cut: string } | undefined;
      await f.swipe(from, -(near - 10), 2, async () => {
        seen = await sheet.evaluate((e) => ({ left: e.getBoundingClientRect().left, cut: (e as HTMLElement).style.clipPath }));
        await slow();
      });
      await still(page);
      expect(Math.abs(seen!.left - (sat - near + 10)), 'плитки за пальцем').toBeLessThanOrEqual(1);
      const cut = Number(/ (-?[\d.]+)px\)$/.exec(seen!.cut)?.[1]);
      expect(Math.abs(seen!.left + cut - edge), 'обрізано по краю картки').toBeLessThanOrEqual(1);
      await expect(sheet, 'коротка тяга плиток не закриває').toBeVisible();
      await f.swipe(from, -120);
      await turned(page, ids[3], 'змах із плиток вибору');
      await expect(sheet).toHaveCount(0);

      // один боєць — змаху немає, стрілки вимкнено
      while ((await page.locator('.lo-pick[aria-pressed="true"]').count()) > 1)
        await page.evaluate(() => document.querySelector<HTMLElement>('.lo-pick[aria-current]')!.click());
      await expect(page.locator('#btn-lo-next')).toBeDisabled();
      await same(page, f, [cx + 60, cy], -120, 'один боєць');
    });

    test('під профілем бійця й мишею — нічого; «менше руху» — без зсуву; збільшена сторінка — гортається сама', async ({ page }) => {
      await openGame(page, stateSave('12s'), 'uk');
      const ids = await openLoadout(page);
      const f = await finger(page);
      const [cx, cy] = await middle(page, '.lo-cards');
      await page.evaluate(() => document.querySelector<HTMLElement>('.lo-card.on .lo-face')!.click());
      await expect(page.locator('#profile-dialog')).toBeVisible();
      await same(page, f, [cx + 60, cy], -120, 'профіль бійця зверху');
      await page.evaluate(() => document.getElementById('btn-profile-close')!.click());
      await expect(page.locator('#profile-dialog')).toBeHidden();

      await page.mouse.move(cx + 60, cy);
      await page.mouse.down();
      await page.mouse.move(cx - 80, cy, { steps: 6 });
      await expect(page.locator('html')).not.toHaveClass(/swipe-run/);
      await page.mouse.up();
      expect(await shown(page), 'миша').toBe(ids[0]);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      let styles = -1;
      await f.swipe([cx + 60, cy], -120, 3, async () => {
        styles = (await look(page)).styles;
      });
      expect(styles, '«менше руху» — картка на місці').toBe(0);
      expect(await shown(page), 'перемкнуто одразу').toBe(ids[1]);
      await page.emulateMedia({ reducedMotion: 'no-preference' });

      if (w > 500) return; // щипок збільшує сторінку лише в мобільному вікні Chromium
      await f.touch('touchStart', [cx - 25, cy], [cx + 25, cy]);
      for (let i = 1; i <= 8; i++) await f.touch('touchMove', [cx - 25 - i * 10, cy], [cx + 25 + i * 10, cy]);
      await f.touch('touchEnd');
      await expect(page.locator('body')).toHaveClass(/page-zoomed/);
      const was = await page.evaluate(() => visualViewport!.offsetLeft);
      await f.swipe([cx + 60, cy], -120);
      await expect
        .poll(() => page.evaluate(() => visualViewport!.offsetLeft), { message: 'сторінку гортає палець' })
        .toBeGreaterThan(was + 20);
      await still(page);
      expect(await shown(page), 'збільшена сторінка').toBe(ids[1]);
    });
  });
}
