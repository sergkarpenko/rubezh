// e2e/base-growth.scenario.ts
// п66.5 (Т.642, ADR-0327, критерії приймання): гейти розвитку бази на вікнах дотику 320 × 568, 375 × 667, 568 × 320,
// 834 × 1194 і мовах uk / en / de —
// (1) вільне місце: вісім плиток (з «Тиром» і «Ефірним генератором») з мініатюрою, ціною й ефектом, плитки
//     не менші за 44 px, без прокрутки вбік;
// (2) збудоване приміщення: шапка-картина, драбина рівнів (рівень III — «Казарма»; «Тир» і «Генератор» — I · II),
//     поточний рівень підсвічено, наступний — пунктиром, «Покращити» і «Знести» не менші за 44 px, без прокрутки вбік;
//     на найвищому рівні «Покращити» немає.
import { expect, test, type Page } from '@playwright/test';

type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// Нова партія (сід 42 — детермінізм, ADR-0003), план бази й кредити — правкою сейва між «Зберегти» і «Завантажити»
async function openBase(page: Page, lang: string, edit: (s: Raw['state']) => void): Promise<void> {
  await page.addInitScript((l) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.lang', l);
  }, lang);
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.tap();
  await page.locator('#btn-start-new').tap();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill('42');
  await page.locator('#btn-new-game-start').tap();
  await expect(page.locator('#geo-panel')).toBeVisible();
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  edit(raw.state);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
  await page.locator('#geo-tab-base').tap();
}

// Розміри кнопок і плиток картки, прокрутка вбік, вихід за вікно
async function measure(page: Page, sel: string) {
  return page.locator('#bv-card').evaluate((card, s) => {
    const r = (e: Element) => e.getBoundingClientRect();
    return {
      overflowX: card.scrollWidth - card.clientWidth,
      right: r(card).right,
      vw: document.documentElement.clientWidth,
      els: [...card.querySelectorAll<HTMLElement>(s)].map((e) => ({
        id: e.id,
        w: r(e).width,
        h: r(e).height,
        left: r(e).left,
        right: r(e).right,
        pic: e.querySelector('.bv-tile-pic')
          ? [r(e.querySelector('.bv-tile-pic')!).width, r(e.querySelector('.bv-tile-pic')!).height]
          : null,
        text: e.querySelector('.bv-btn-t')?.textContent ?? '',
        sub: e.querySelector('.bv-btn-s')?.textContent ?? '',
      })),
    };
  }, sel);
}

const WINDOWS = [
  [320, 568],
  [375, 667],
  [568, 320],
  [834, 1194],
] as const;

const KINDS = ['boiler', 'alchemy', 'infirmary', 'barracks', 'sensor', 'post', 'range', 'generator'] as const;

for (const [w, h] of WINDOWS) {
  for (const lang of ['uk', 'en', 'de']) {
    const label = `${w} × ${h} ${lang}`;
    test.describe(`п66.5: розвиток бази — ${label}`, () => {
      test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });

      test(`вільне місце — вісім плиток з мініатюрою й ціною, ≥ 44 px — ${label}`, async ({ page }) => {
        const errors = watchErrors(page);
        await openBase(page, lang, (s) => (s.econ.money = 5000));
        await page.locator('#bv-place-2').tap();
        await expect(page.locator('#bv-card .bv-tiles')).toBeVisible();
        const m = await measure(page, '.bv-tiles > .bv-tile');
        expect(m.els.map((e) => e.id)).toEqual(KINDS.map((k) => 'bv-build-' + k));
        for (const e of m.els) {
          expect(e.w, `${label}, ${e.id}: ширина`).toBeGreaterThanOrEqual(44);
          expect(e.h, `${label}, ${e.id}: висота`).toBeGreaterThanOrEqual(44);
          expect(e.pic, `${label}, ${e.id}: мініатюра`).not.toBeNull();
          expect(e.pic![0], `${label}, ${e.id}: мініатюра`).toBeGreaterThan(0);
          expect(e.pic![1], `${label}, ${e.id}: мініатюра`).toBeGreaterThan(0);
          expect(e.text, `${label}, ${e.id}: ціна`).toMatch(/\d/);
          expect(e.sub.trim(), `${label}, ${e.id}: ефект`).not.toBe('');
          expect(e.left, `${label}, ${e.id}: у вікні зліва`).toBeGreaterThanOrEqual(-0.5);
          expect(e.right, `${label}, ${e.id}: у вікні справа`).toBeLessThanOrEqual(m.vw + 0.5);
        }
        expect(m.overflowX, `${label}: прокрутка вбік`).toBeLessThanOrEqual(0);
        expect(m.right, `${label}: картка у вікні`).toBeLessThanOrEqual(m.vw + 0.5);
        expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
      });

      test(`приміщення — шапка, драбина рівнів, «Покращити» і «Знести» ≥ 44 px — ${label}`, async ({ page }) => {
        const errors = watchErrors(page);
        await openBase(page, lang, (s) => {
          s.econ.money = 5000;
          s.base.places[2] = { kind: 'barracks', level: 2 };
          s.base.places[3] = { kind: 'range', level: 1 };
          s.base.places[4] = { kind: 'generator', level: 2 };
        });
        for (const [place, kind, steps, cur, up] of [
          [2, 'barracks', 3, 2, true],
          [3, 'range', 2, 1, true],
          [4, 'generator', 2, 2, false],
        ] as const) {
          const what = `${label}, ${kind}`;
          await page.locator('#bv-place-' + place).tap();
          const card = page.locator('#bv-card');
          await expect(card).toBeVisible();
          await expect(card.locator('.bv-card-head.pic .bv-head-pic > i.head'), `${what}: шапка-картина`).toHaveCount(1);
          const lis = card.locator('.bv-ladder > li');
          await expect(lis, `${what}: драбина`).toHaveCount(steps);
          await expect(lis.nth(cur - 1), `${what}: поточний рівень`).toHaveClass(/\bcur\b/);
          if (cur < steps) await expect(lis.nth(cur), `${what}: наступний рівень`).toHaveClass(/\bnext\b/);
          for (let i = 0; i < steps; i++) await expect(lis.nth(i).locator('b'), `${what}: число рівня ${i + 1}`).toHaveText(/\d/);
          await expect(card.locator('#bv-upgrade'), `${what}: «Покращити»`).toHaveCount(up ? 1 : 0);
          if (up) await expect(card.locator('#bv-upgrade')).toBeEnabled();
          const m = await measure(page, '#bv-upgrade, #bv-demolish, #bv-close');
          expect(m.els.length, `${what}: кнопки`).toBe(up ? 3 : 2);
          for (const e of m.els) {
            expect(e.w, `${what}, ${e.id}: ширина`).toBeGreaterThanOrEqual(44);
            expect(e.h, `${what}, ${e.id}: висота`).toBeGreaterThanOrEqual(44);
            expect(e.right, `${what}, ${e.id}: у вікні`).toBeLessThanOrEqual(m.vw + 0.5);
          }
          expect(m.overflowX, `${what}: прокрутка вбік`).toBeLessThanOrEqual(0);
          await page.locator('#bv-close').tap();
        }
        expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
      });
    });
  }
}
