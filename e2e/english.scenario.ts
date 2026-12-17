// e2e/english.scenario.ts — гейти англійської на п'яти вікнах (п55.8, Т.533, ADR-0301): 1366 × 768, 834 × 1194, 375 × 667,
// 320 × 568, 568 × 320. Той самий прохід (старт, «Як грати» по вкладках, налаштування, сценарії, нова гра, геосцена по
// вкладках, «Меню», спорядження, бій) іде українською й англійською; для англійської:
// (1) у видимому тексті й атрибутах (title, aria-label, alt, placeholder) кирилиці немає — крім елементів з lang="uk"
//     (назва мови «Українська» в перемикачі);
// (2) нічого, чого немає в українській, не виходить за край вікна чи свого контейнера (текст не обрізано понад українську);
// (3) вікон і блоків із вертикальною прокруткою не більше, ніж в українській;
// (4) перемикач мови на старті й у «Налаштуваннях» працює без перезапуску, вибір переживає перезавантаження;
// (5) мова змінюється посеред партії (геосцена → спорядження → бій): партія (місії, журнал, цифри шапки) та сама, спорядження й бій відкриваються. Текст на полотні (canvas) не міряється — лише DOM; обрізання — по ширині.
// Гру не змінює; вади гри — Issue, не правка тут.
import { expect, test } from '@playwright/test';
import { expectNotWorse, flow, helpers, measure, watchErrors, WINDOWS, type Run } from './lang-gates';

for (const win of WINDOWS) {
  const label = `${win.width} × ${win.height}`;
  test.describe(`англійська — ${label}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.mobile, viewport: { width: win.width, height: win.height } });
    test.setTimeout(480_000); // два проходи від старту до бою

    test(`прохід англійською не гірший за український — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await helpers(page, win).noTutorial();
      const uk = await flow(page, win, 'uk', null);
      const en = await flow(page, win, 'en', null);
      expectNotWorse(label, uk, en);
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    test(`перемикач мови на старті й у «Налаштуваннях» — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { tap } = helpers(page, win);
      await helpers(page, win).noTutorial();
      await page.goto('./?lang=uk');
      await tap('#btn-help-close');
      await expect(page.locator('#btn-start-lang-en')).toBeVisible();
      // п56.5: німецьку пропонують і без `?lang=de`; Т.575 (ADR-0309 п. 3): прапорці трьох мов, поточна — натиснута
      const flags = page.locator('.start-version .start-flag');
      await expect(flags).toHaveCount(3);
      expect(await flags.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Українська', 'English', 'Deutsch']);
      await expect(page.locator('#btn-start-lang-uk')).toHaveAttribute('aria-pressed', 'true');
      const ukStart = await page.locator('#btn-start-new').innerText();
      await tap('#btn-start-lang-en'); // «English» на старті
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const enStart = await page.locator('#btn-start-new').innerText();
      expect(enStart, 'напис «Нова гра» змінився').not.toBe(ukStart);
      expect((await measure(page)).cyrillic, 'кирилиця на старті англійською').toEqual([]);
      // вибір переживає перезавантаження без ?lang= (мова браузера тут — українська)
      await page.goto('./');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      if (await page.locator('#btn-help-close').isVisible()) await tap('#btn-help-close');
      await tap('#btn-start-settings');
      await expect(page.locator('#settings-lang-en')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#settings-lang-uk')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#settings-lang-de')).toHaveAttribute('aria-pressed', 'false');
      await tap('#settings-lang-uk'); // назад — з налаштувань
      await expect(page.locator('html')).toHaveAttribute('lang', 'uk');
      await expect(page.locator('#settings-lang-uk')).toHaveAttribute('aria-pressed', 'true');
      await tap('#settings-close');
      await expect(page.locator('#btn-start-lang-uk'), 'прапорець на старті — українська після повернення').toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    // п56.2 (Т.551, ADR-0303 п. 5, 13): перемикач — три мови: на старті дві інші посиланнями в одному рядку (Т.575 — прапорці трьох мов), у
    // «Налаштуваннях» три кнопки в один ряд без виходу за край; п56.5 — вибір німецької переживає перезавантаження
    test(`три мови з ?lang=de — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { tap } = helpers(page, win);
      await helpers(page, win).noTutorial();
      await page.goto('./?lang=de');
      if (await page.locator('#btn-help-close').isVisible()) await tap('#btn-help-close');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.locator('#btn-start-new')).toHaveText('Neues Spiel');
      const flags = page.locator('.start-version .start-flag');
      await expect(page.locator('#btn-start-lang-de')).toHaveAttribute('aria-pressed', 'true');
      const tops = await flags.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(tops).size, 'прапорці мов — в одному рядку').toBe(1);
      await tap('#btn-start-lang-en'); // «English»
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('#btn-start-lang-en')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#btn-start-lang-de')).toHaveAttribute('aria-pressed', 'false');
      await tap('#btn-start-settings');
      const buttons = page.locator('#settings-lang button');
      await expect(buttons).toHaveText(['Українська', 'English', 'Deutsch']);
      const rowTops = await buttons.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(rowTops).size, 'кнопки мов — в одному ряду').toBe(1);
      await tap('#settings-lang-de');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.locator('#settings-lang-de')).toHaveAttribute('aria-pressed', 'true');
      // ряд мов і кнопки тем (найдовша — «Dämmerung», ADR-0303 п. 14) не ширші за вікно «Налаштувань»
      const fit = await page.evaluate(() => {
        const panel = document.querySelector('#settings-dialog .panel')!.getBoundingClientRect();
        const row = document.getElementById('settings-lang')!;
        const cut = [...document.querySelectorAll('#settings-theme button')].filter((e) => e.scrollWidth > e.clientWidth);
        return { rowOut: row.getBoundingClientRect().right > panel.right + 0.5 || row.scrollWidth > row.clientWidth, cut: cut.length };
      });
      expect(fit, 'ряд мов у межах вікна, назви тем не обрізано').toEqual({ rowOut: false, cut: 0 });
      await expect(page.locator('#settings-close')).toHaveText('Schließen');
      expect((await measure(page)).cyrillic, 'кирилиця німецькою — лише назви мов з lang="uk"').toEqual([]);
      await page.goto('./'); // вибір з «Налаштувань» — без ?lang= (мова браузера тут — українська)
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    test(`мова посеред партії без перезапуску — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await helpers(page, win).noTutorial();
      const uk = await flow(page, win, 'uk', null);
      const mid = await flow(page, win, 'uk', 'en');
      // до перемикання — та сама українська; після — англійська: екрани «settings switched», «loadout», «battle»
      const after = ['settings switched', 'loadout', 'battle'];
      const sub = (r: Run): Run => Object.fromEntries(after.map((k) => [k, r[k]!]));
      const ukSub = sub({ ...uk, 'settings switched': uk['settings in game']! });
      expectNotWorse(label + ' (посеред партії)', ukSub, sub(mid));
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });
  });
}
