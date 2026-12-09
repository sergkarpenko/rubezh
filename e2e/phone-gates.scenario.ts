// e2e/phone-gates.scenario.ts — хвости гейтів малих вікон (ADR-0278):
// #761 (беклог 355 (а)): шапка портрета до 479 px (П2 ADR-0267, п34.5) — і без рядка поради, і на вікнах 458–479 px
// завширшки: «Меню» і «?» під кнопками часу в межах шапки, ціль дотику 44 px, чип доби схований, шапка не вища за 180 px.
// #769 (беклог 239 (в)): смуга вкладок «Як грати» на тій самій висоті на кожній вкладці (п24.7, ADR-0206) — і на вікнах
// телефона й iPad (досі — лише 1366 × 768 у acceptance). Гру не змінює.
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Шапка портрета (виміри й перевірки — як у п34.6, e2e/acceptance.scenario.ts, SMALL_PHONE_WINDOWS): рамки «Меню», «?», кнопок часу й шапки; advice=false — рядок поради схований (повітряний бій,
// кінець кампанії), як його ховає гра (#next-step.hidden).
async function header(page: Page, advice: boolean) {
  return page.evaluate((advice) => {
    const step = document.getElementById('next-step')!;
    const was = step.classList.contains('hidden');
    step.classList.toggle('hidden', !advice);
    const r = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
    const box = (id: string) => {
      const b = r(id);
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height };
    };
    const head = r('topbar');
    const out = {
      head: head.height,
      headBottom: head.bottom,
      vw: window.innerWidth,
      progress: getComputedStyle(document.getElementById('campaign-progress')!).display,
      slot: getComputedStyle(document.getElementById('next-step-slot')!).display,
      tickBottom: Math.max(r('btn-tick').bottom, r('btn-event').bottom, r('btn-day').bottom),
      menu: box('btn-menu'),
      help: box('btn-help'),
    };
    step.classList.toggle('hidden', was);
    return out;
  }, advice);
}

for (const [w, h] of [
  [320, 568],
  [458, 800],
  [479, 800],
] as const) {
  test.describe(`#761: шапка портрета — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });

    test(`#761: «Меню» і «?» під кнопками часу — з порадою і без — ${w} × ${h}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
      await page.goto('./');
      await page.locator('#btn-help-close').tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#btn-new-game-start').tap();
      await expect(page.locator('#geo-tabs')).toBeVisible();
      await expect(page.locator('#next-step')).toBeVisible();
      for (const advice of [true, false]) {
        const label = `${w} × ${h}, ${advice ? 'з порадою' : 'без поради'}`;
        const m = await header(page, advice);
        expect(m.slot === 'none', `${label}: рядок поради ${advice ? 'видно' : 'схований'}`).toBe(!advice);
        expect(m.head, `${label}: шапка не вища за 180 px`).toBeLessThanOrEqual(180);
        expect(m.progress, `${label}: чип доби схований`).toBe('none');
        for (const [name, b] of [
          ['«Меню»', m.menu],
          ['«?»', m.help],
        ] as const) {
          expect(b.top, `${label}: ${name} під кнопками часу`).toBeGreaterThanOrEqual(m.tickBottom - 1);
          expect(b.bottom, `${label}: ${name} у межах шапки`).toBeLessThanOrEqual(m.headBottom + 0.5);
          expect(b.left, `${label}: ${name} за лівим краєм`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${label}: ${name} за правим краєм`).toBeLessThanOrEqual(m.vw);
          expect(Math.min(b.w, b.h), `${label}: ${name} — ціль дотику 44 px`).toBeGreaterThanOrEqual(44);
        }
        expect(m.menu.top, `${label}: «Меню» і «?» в одному рядку`).toBeCloseTo(m.help.top, 0);
      }
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// Вікна телефона й iPad — ті самі, що в наборах дотику й малих вікон acceptance (TOUCH_WINDOWS, SMALL_PHONE_WINDOWS).
const HELP_WINDOWS: readonly { width: number; height: number; isMobile: boolean }[] = [
  { width: 834, height: 1194, isMobile: false },
  { width: 1194, height: 834, isMobile: false },
  { width: 440, height: 956, isMobile: true },
  { width: 956, height: 440, isMobile: true },
  { width: 390, height: 844, isMobile: true },
  { width: 844, height: 390, isMobile: true },
  { width: 375, height: 667, isMobile: true },
  { width: 320, height: 568, isMobile: true },
  { width: 568, height: 320, isMobile: true },
];
for (const win of HELP_WINDOWS) {
  test.describe(`#769: «Як грати» — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });

    test(`#769: смуга вкладок «Як грати» на одній висоті — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('./');
      await expect(page.locator('#help-screen .help-box')).toBeVisible();
      const ids = await page.locator('#help-screen .help-tabs [id^="btn-help-tab-"]').evaluateAll((b) => b.map((x) => x.id));
      expect(ids.length, 'вкладок «Як грати»').toBe(7);
      const tops: number[] = [];
      for (const id of ids) {
        await page.locator('#' + id).tap();
        tops.push(
          await page.evaluate(() => {
            document.getElementById('help-screen')!.scrollTop = 0; // аудит: прокрутка від tap не зсуває вимір
            return Math.round(document.querySelector('#help-screen .help-tabs')!.getBoundingClientRect().top);
          })
        );
      }
      expect(new Set(tops).size, `смуга вкладок «Як грати» стрибає: ${tops.join(' / ')} px`).toBe(1);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}
