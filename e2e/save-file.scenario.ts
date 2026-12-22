// e2e/save-file.scenario.ts
// п56.7 (Т.556, ADR-0303 п. 9, 11, 20): гейти сейва файлом і #962 у справжньому браузері —
// - експорт слота — завантаження rubezh-<слот>-<доба>.json з рядком слота (Chromium без «Поділитися» файлами);
// - імпорт у порожній слот пише рядок файла як є; у непорожній — лише після «Імпорт» у питанні; не сейв — помилка, слот той самий;
//   з імпортованого слота партія завантажується;
// - рядок слота на 320 × 568 трьома мовами: «Експорт» та «Імпорт» — в одному рядку разом, кнопки не виходять за вікно;
// - #962: назви районів у «Як грати» → «Місто» не обрізані й плитка не вища (320 × 568, 375 × 667, 834 × 1194) трьома мовами.
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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
  await page.goto(`./?lang=${lang}`);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

// ім'я файла — з атрибута download: Chromium без UTF-8 у локалі ОС (LANG порожній) зберігає кириличне ім'я як «download»
async function recordNames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      document.documentElement.dataset.e2eDownload = this.download;
      click.call(this);
    };
  });
}

const lastName = (page: Page): Promise<string | null> => page.locator('html').getAttribute('data-e2e-download');

async function openSave(page: Page): Promise<void> {
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-save').click();
  await expect(page.locator('#save-dialog')).toBeVisible();
}

const slot = (page: Page, n: number | string): Promise<string | null> =>
  page.evaluate((k) => localStorage.getItem('rubezh.save.' + k), String(n));

async function importFile(page: Page, n: number, name: string, text: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#btn-import-' + n).click();
  await (await chooser).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}

test.describe('п56.7: сейв файлом', () => {
  test.use({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });

  test('експорт → імпорт: файл, питання, помилка, завантаження', async ({ page }) => {
    const errors = watchErrors(page);
    await recordNames(page);
    await newGame(page, 'uk');
    await openSave(page);
    await expect(page.locator('#btn-export-1')).toBeDisabled();
    await page.locator('#btn-save-1').click();
    const saved = (await slot(page, 1))!;

    const dl = page.waitForEvent('download');
    await page.locator('#btn-export-1').click();
    const file = await dl;
    expect(await lastName(page)).toBe('rubezh-1-Д1.json');
    const text = await readFile((await file.path())!, 'utf8');
    expect(text).toBe(saved);

    // порожній слот — одразу, рядок файла як є
    await importFile(page, 2, 'rubezh-1-Д1.json', text);
    await expect(page.locator('#save-note')).toHaveText('Збережено: слот 2.');
    expect(await slot(page, 2)).toBe(saved);

    // не сейв — помилка, слот без змін
    await importFile(page, 2, 'notes.json', '{"hello":1}');
    await expect(page.locator('#save-note')).toHaveText('✗ Це не файл збереження «Рубежа».');
    expect(await slot(page, 2)).toBe(saved);

    // непорожній слот — питання; «Скасувати» — без змін, «Імпорт» — замінює
    await page.locator('#btn-save-3').click();
    const other = (await slot(page, 3))!;
    const edited = text.replace(/"savedAt":"[^"]*"/, '"savedAt":"2026-12-16T00:00:00.000Z"');
    expect(edited).not.toBe(text);
    await importFile(page, 3, 'x.json', edited);
    await expect(page.locator('#save-import-ask')).toHaveText('Замінити слот 3 партією з файла?');
    await expect(page.locator('#btn-import-no')).toBeFocused();
    await page.locator('#btn-import-no').click();
    expect(await slot(page, 3)).toBe(other);
    await importFile(page, 3, 'x.json', edited);
    await page.locator('#btn-import-yes').click();
    await expect(page.locator('#save-note')).toHaveText('Збережено: слот 3.');
    expect(await slot(page, 3)).toBe(edited);

    // імпортований слот завантажується
    await page.locator('#btn-load-2').click();
    await expect(page.locator('#save-dialog')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("«Авто» — лише «Експорт»; ім'я файла англійською", async ({ page }) => {
    await recordNames(page);
    await newGame(page, 'en');
    await openSave(page);
    await expect(page.locator('#btn-import-auto')).toHaveCount(0);
    await page.locator('#btn-save-1').click();
    const dl = page.waitForEvent('download');
    await page.locator('#btn-export-1').click();
    expect((await dl).suggestedFilename()).toBe('rubezh-1-D1.json');
    expect(await lastName(page)).toBe('rubezh-1-D1.json');
  });
});

for (const lang of ['uk', 'en', 'de'] as const) {
  test.describe(`п56.7: рядок слота на 320 × 568 — ${lang}`, () => {
    test.use({ viewport: { width: 320, height: 568 } });

    test('кнопки слота — в один ряд, у межах вікна', async ({ page }) => {
      await newGame(page, lang);
      await openSave(page);
      await page.locator('#btn-save-1').click();
      const rows = await page.locator('#save-panel .save-row').evaluateAll((rs) =>
        rs.map((r) => {
          const box = r.closest('.panel')!.getBoundingClientRect();
          // п71.2 (ADR-0335 п. 2): недоступні кнопки приховано — міряти видимі; усі кнопки слота — в один ряд
          const btns = [...r.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => ({ id: b.id, r: b.getBoundingClientRect() }));
          const out = btns.filter((b) => b.r.left < box.left || b.r.right > box.right || b.r.right > innerWidth).map((b) => b.id);
          return {
            out,
            n: btns.length,
            together: btns.every((b) => Math.abs(b.r.top + b.r.bottom - btns[0]!.r.top - btns[0]!.r.bottom) < 2),
          };
        })
      );
      expect(rows.map((r) => r.n)).toEqual([5, 2, 2, 3]); // зайнятий, два порожні, «Авто»
      for (const r of rows) {
        expect(r.out).toEqual([]);
        expect(r.together).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    });
  });
}

for (const vp of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 834, height: 1194 },
]) {
  for (const lang of ['uk', 'en', 'de'] as const) {
    test(`#962: назви районів не обрізано — ${lang}, ${vp.width} × ${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await page.goto(`./?lang=${lang}`);
      if (!(await page.locator('#btn-help-close').isVisible())) await page.locator('#btn-start-help').click();
      await page.locator('#btn-help-tab-city').click();
      const tiles = await page.locator('#help-screen .help-district').evaluateAll((ts) =>
        ts.map((t) => ({
          text: t.textContent,
          clipped: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1,
          h: Math.round(t.getBoundingClientRect().height),
        }))
      );
      expect(tiles.length).toBe(4);
      expect(tiles.filter((t) => t.clipped).map((t) => t.text)).toEqual([]);
      // два рядки — у тій самій висоті 26 px + рамка: «Як грати» не вищає (запас гейта висоти німецькою — 2 px)
      expect(tiles.map((t) => t.h)).toEqual([28, 28, 28, 28]);
    });
  }
}
