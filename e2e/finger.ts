// Палець для гейтів змаху (Т.811, Т.812; ADR-0373): дотик через CDP, стан жесту й «нічого не сталось» — спільне для
// e2e/swipe.scenario.ts (вкладки) і e2e/swipe-loadout.scenario.ts (вікно висадки).
// Палець веде без пауз: утримання 0,5 с у навантаженому CI спрацювало б хибно.
import { expect, type Page } from '@playwright/test';

export type Point = readonly [x: number, y: number];

export interface Finger {
  touch(type: 'touchStart' | 'touchMove' | 'touchEnd', ...pts: Point[]): Promise<void>;
  // від точки на (dx, dy) за вісім рухів; hold — подивитись на сторінку, поки палець ще на екрані
  swipe(from: Point, dx: number, dy?: number, hold?: () => Promise<void>): Promise<void>;
}

export async function finger(page: Page): Promise<Finger> {
  const cdp = await page.context().newCDPSession(page);
  const touch: Finger['touch'] = async (type, ...pts) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  };
  return {
    touch,
    async swipe([x, y], dx, dy = 3, hold) {
      await touch('touchStart', [x, y]);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [x + (dx * i) / 8, y + (dy * i) / 8]);
      await hold?.();
      await touch('touchEnd');
    },
  };
}

export const tab = (page: Page): Promise<string | undefined> => page.evaluate(() => document.body.dataset.geoTab);
export const openTab = (page: Page, id: string): Promise<void> =>
  page.evaluate((id) => {
    document.getElementById('geo-tab-' + id)!.click();
    scrollTo(0, 0);
  }, id);
// рух скінчився: клас знято (його ставить упізнаний змах)
export const still = (page: Page): Promise<void> => expect(page.locator('html')).not.toHaveClass(/swipe-run/);
// змаху немає: клас дивимось, поки палець ще на екрані, — перемикання видно лише за 0,2 с після відпускання
export async function nothing(page: Page, f: Finger, from: Point, dx: number, label: string): Promise<void> {
  const was = await tab(page);
  let cls = 'не міряно';
  await f.swipe(from, dx, 3, async () => {
    cls = await page.evaluate(() => document.documentElement.className);
  });
  expect(cls, label).not.toMatch(/swipe-run|не міряно/);
  expect(await tab(page), label).toBe(was);
}
export const middle = (page: Page, sel: string): Promise<Point> =>
  page.evaluate((sel) => {
    const r = document.querySelector(sel)!.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2] as const;
  }, sel);
