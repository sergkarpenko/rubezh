// e2e/base-growth.scenario.ts
// п66.5 (Т.642, ADR-0327, критерії приймання): гейти розвитку бази на вікнах дотику 320 × 568, 375 × 667, 568 × 320,
// 834 × 1194 і мовах uk / en / de; збудоване приміщення — і мишею на 1366 × 768 —
// (1) вільне місце: вісім плиток (з «Тиром» і «Ефірним генератором») з мініатюрою атласа (у кожного виду своя
//     клітинка), ціною й ефектом, плитки не менші за 44 px, без прокрутки вбік (на 568 × 320 — і вниз);
// (2) збудоване приміщення: шапка-картина, драбина рівнів (рівень III — «Казарма»; «Тир» і «Генератор» — I · II),
//     поточний рівень — клас cur, наступний — next з пунктирною рамкою, «Покращити» з ціною і «Знести» не менші
//     за 44 px, без прокрутки вбік; на найвищому рівні «Покращити» немає; широка картка «Алхімічної» II — шапка-картина
//     і «Покращити» до III з ціною (драбини в широкій картці немає, п66.3).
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
async function openBase(page: Page, lang: string, edit: (s: Raw['state']) => void, touch = true): Promise<void> {
  const press = (sel: string) => (touch ? page.locator(sel).tap() : page.locator(sel).click());
  await page.addInitScript((l) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.lang', l);
  }, lang);
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await press('#btn-help-close');
  await press('#btn-start-new');
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill('42');
  await press('#btn-new-game-start');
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
  await press(touch ? '#geo-tab-base' : '#geo-view-base');
}

// Розміри кнопок і плиток картки, прокрутка вбік, вихід за вікно
async function measure(page: Page, sel: string) {
  return page.locator('#bv-card').evaluate((card, s) => {
    const r = (e: Element) => e.getBoundingClientRect();
    return {
      overflowX: card.scrollWidth - card.clientWidth,
      overflowY: card.scrollHeight - card.clientHeight,
      pageX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      right: r(card).right,
      vw: document.documentElement.clientWidth,
      els: [...card.querySelectorAll<HTMLElement>(s)].map((e) => ({
        id: e.id,
        w: r(e).width,
        h: r(e).height,
        left: r(e).left,
        right: r(e).right,
        pic: ((q) =>
          q === null
            ? null
            : { w: r(q).width, h: r(q).height, img: getComputedStyle(q).backgroundImage, pos: getComputedStyle(q).backgroundPosition })(
          e.querySelector('.bv-tile-pic')
        ),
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

// Збудовані приміщення: місце, вид, рівнів на драбині (0 — широка картка без драбини), поточний рівень, чи є «Покращити»
const BUILT = [
  [2, 'barracks', 3, 2, true],
  [3, 'range', 2, 1, true],
  [4, 'generator', 2, 2, false],
  [5, 'alchemy', 0, 2, true],
] as const;

function editBuilt(s: Raw['state']): void {
  s.econ.money = 5000;
  s.base.places[2] = { kind: 'barracks', level: 2 };
  s.base.places[3] = { kind: 'range', level: 1 };
  s.base.places[4] = { kind: 'generator', level: 2 };
  s.base.places[5] = { kind: 'alchemy', level: 2 };
}

// Картки збудованих приміщень: шапка, драбина, «Покращити» з ціною, кнопки ≥ 44 px на дотику, без прокрутки вбік
async function checkBuilt(page: Page, label: string, touch: boolean): Promise<void> {
  for (const [place, kind, steps, cur, up] of BUILT) {
    const what = `${label}, ${kind}`;
    await (touch ? page.locator('#bv-place-' + place).tap() : page.locator('#bv-place-' + place).click());
    const card = page.locator('#bv-card');
    await expect(card).toBeVisible();
    await expect(card.locator('.bv-card-head.pic .bv-head-pic > i.head'), `${what}: шапка-картина`).toHaveCount(1);
    const lis = card.locator('.bv-ladder > li');
    await expect(lis, `${what}: драбина`).toHaveCount(steps);
    if (steps > 0) {
      await expect(lis.nth(cur - 1), `${what}: поточний рівень`).toHaveClass(/\bcur\b/);
      if (cur < steps) {
        await expect(lis.nth(cur), `${what}: наступний рівень`).toHaveClass(/\bnext\b/);
        expect(await lis.nth(cur).evaluate((li) => getComputedStyle(li).borderTopStyle), `${what}: пунктир`).toBe('dashed');
      }
      for (let i = 0; i < steps; i++) await expect(lis.nth(i).locator('b'), `${what}: число рівня ${i + 1}`).toHaveText(/\d/);
    }
    await expect(card.locator('#bv-upgrade'), `${what}: «Покращити»`).toHaveCount(up ? 1 : 0);
    if (up) {
      await expect(card.locator('#bv-upgrade')).toBeEnabled();
      await expect(card.locator('#bv-upgrade'), `${what}: ціна рівня`).toHaveText(/\d{3}/);
    }
    const m = await measure(page, touch ? '#bv-upgrade, #bv-demolish, #bv-close' : '#bv-upgrade, #bv-demolish');
    expect(m.els.length, `${what}: кнопки`).toBe((up ? 1 : 0) + 1 + (touch ? 1 : 0));
    for (const e of m.els) {
      if (touch) {
        // виняток (п45.3, ADR-0285): у широкій картці альбому телефона «Покращити» — 32 px у два рядки з причиною поруч;
        // 44 px дає прокрутку «Лабораторії» з обраним техномантом на 10 px (album.scenario.ts) — хвіст поза п66.5
        const min = steps === 0 && e.id === 'bv-upgrade' && (await page.evaluate(() => innerHeight)) <= 500 ? 32 : 44;
        expect(e.w, `${what}, ${e.id}: ширина`).toBeGreaterThanOrEqual(44);
        expect(e.h, `${what}, ${e.id}: висота`).toBeGreaterThanOrEqual(min);
      }
      expect(e.left, `${what}, ${e.id}: у вікні зліва`).toBeGreaterThanOrEqual(-0.5);
      expect(e.right, `${what}, ${e.id}: у вікні справа`).toBeLessThanOrEqual(m.vw + 0.5);
    }
    expect(m.overflowX, `${what}: прокрутка вбік у картці`).toBeLessThanOrEqual(0);
    expect(m.pageX, `${what}: прокрутка вбік сторінки`).toBeLessThanOrEqual(0);
    await (touch ? page.locator('#bv-close').tap() : page.locator('#bv-close').click());
  }
}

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
          expect(e.pic!.w, `${label}, ${e.id}: мініатюра`).toBeGreaterThan(0);
          expect(e.pic!.h, `${label}, ${e.id}: мініатюра`).toBeGreaterThan(0);
          expect(e.pic!.img, `${label}, ${e.id}: атлас мініатюр`).toMatch(/url\(/);
          expect(e.text, `${label}, ${e.id}: ціна`).toMatch(/\d/);
          expect(e.sub.trim(), `${label}, ${e.id}: ефект`).not.toBe('');
          expect(e.left, `${label}, ${e.id}: у вікні зліва`).toBeGreaterThanOrEqual(-0.5);
          expect(e.right, `${label}, ${e.id}: у вікні справа`).toBeLessThanOrEqual(m.vw + 0.5);
        }
        // у кожного виду своя клітинка атласа — не риштування для нових видів
        expect(new Set(m.els.map((e) => e.pic!.pos)).size, `${label}: клітинки мініатюр`).toBe(KINDS.length);
        expect(m.overflowX, `${label}: прокрутка вбік у картці`).toBeLessThanOrEqual(0);
        expect(m.pageX, `${label}: прокрутка вбік сторінки`).toBeLessThanOrEqual(0);
        expect(m.right, `${label}: картка у вікні`).toBeLessThanOrEqual(m.vw + 0.5);
        if (w === 568) expect(m.overflowY, `${label}: плитки без прокрутки (ADR-0327 п. 3)`).toBeLessThanOrEqual(0);
        expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
      });

      test(`приміщення — шапка, драбина рівнів, «Покращити» і «Знести» ≥ 44 px — ${label}`, async ({ page }) => {
        const errors = watchErrors(page);
        await openBase(page, lang, editBuilt);
        await checkBuilt(page, label, true);
        expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
      });
    });
  }
}

// EARS ADR-0327: картка збудованого приміщення — і мишею на 1366 × 768
for (const lang of ['uk', 'en', 'de']) {
  const label = `1366 × 768 ${lang}`;
  test.describe(`п66.5: розвиток бази мишею — ${label}`, () => {
    test.use({ viewport: { width: 1366, height: 768 } });
    test(`приміщення — шапка, драбина рівнів, «Покращити» з ціною — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await openBase(page, lang, editBuilt, false);
      await checkBuilt(page, label, false);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });
  });
}
