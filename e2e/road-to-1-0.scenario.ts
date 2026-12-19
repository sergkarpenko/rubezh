// e2e/road-to-1-0.scenario.ts
// п64.5 (Т.628, ADR-0324 п. 4): наскрізні гейти Фази 64 перед 1.0.0. Гру не змінює; вада — Issue «гра».
// - нова партія → перша місія → бій → перезавантаження → завантаження сейва з перемогою → екран перемоги: усі дев'ять
//   поєднань трьох мов (uk, en, de) і трьох тем (neon, dawn, brass); «менше руху» й звук вимкнено — на кожному;
//   у en і de кирилиці на екранах немає; помилок сторінки немає;
// - сейв з пошкодженим полем оперативника: «Завантажити» — відмова рядком журналу (клас lose), без помилки сторінки
//   і з партією, що лишилась (К6, ADR-0324 п. 3, #1074).
import { expect, test, type Page } from '@playwright/test';

const LANGS = ['uk', 'en', 'de'] as const;
const THEMES = ['neon', 'dawn', 'brass'] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  return errors;
}

async function clearCards(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    if (await page.locator('#tut-card').isVisible()) await page.locator('#btn-tut-ok').click();
    else if (await page.locator('#story-card').isVisible()) await page.locator('#story-card .story-pick').first().click();
    else return;
  }
}

async function newGame(page: Page, lang: string, theme: string): Promise<void> {
  await page.addInitScript((th) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.settings.theme', th);
  }, theme);
  await page.goto(`./?lang=${lang}`);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill('42');
  await page.locator('input[name="new-game-preset"][value="норма"]').check();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo')).toBeVisible();
  await clearCards(page);
}

async function saveSlot1(page: Page): Promise<string> {
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-save').click();
  await expect(page.locator('#save-dialog')).toBeVisible();
  await page.locator('#btn-save-1').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rubezh.save.1'))).not.toBeNull();
  return (await page.evaluate(() => localStorage.getItem('rubezh.save.1')))!;
}

for (const lang of LANGS) {
  for (const theme of THEMES) {
    test.describe(`шлях до 1.0.0 — ${lang}, ${theme}`, () => {
      test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
      test.setTimeout(240_000);
      test.use({ actionTimeout: 15_000 });

      test(`нова партія → бій → перемога — ${lang}, ${theme}`, async ({ page }) => {
        const errors = watchErrors(page);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await newGame(page, lang, theme);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
        for (let i = 0; i < 200 && !(await page.locator('#ops button.mission').first().isVisible()); i++) {
          await clearCards(page);
          if (await page.locator('#ops button.mission').first().isVisible()) break;
          await page.locator('#btn-tick').tap();
        }
        await clearCards(page);
        const good = await saveSlot1(page);
        await page.locator('#btn-save-close').click();
        await page.locator('#ops button.mission').first().tap();
        await page.locator('#btn-deploy').tap();
        await expect(page.locator('#battle')).toBeVisible();
        // перемога — правкою сейву, як у acceptance (Т.61): з бою — перезапуск, «Продовжити» бере найсвіжіший сейв — слот 1 із перемогою
        const won = JSON.parse(good) as { state: { campaign: { status: string } } };
        won.state.campaign.status = 'перемога';
        await page.evaluate((s) => localStorage.setItem('rubezh.save.1', s), JSON.stringify(won));
        await page.reload();
        await page
          .locator('#btn-help-close')
          .click({ timeout: 1500 })
          .catch(() => undefined);
        await page.locator('#btn-start-continue').click();
        await expect(page.locator('#campaign-victory')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.dataset.theme), 'тема після перезапуску').toBe(theme);
        for (const id of ['btn-continue', 'btn-play-again', 'btn-victory-exit'])
          await expect(page.locator('#' + id), `#${id} у вікні`).toBeInViewport({ ratio: 1 });
        if (lang !== 'uk') {
          const cyr = await page.evaluate(() =>
            [...document.querySelectorAll('#campaign-victory *')].map((e) => e.textContent ?? '').filter((t) => /[\u0400-\u04FF]/.test(t))
          );
          expect(cyr, 'кирилиця на екрані перемоги').toEqual([]);
        }
        expect(errors, 'помилок сторінки немає').toEqual([]);
      });
    });
  }
}

test.describe('пошкоджений сейв оперативника — відмова без помилки', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  test('відмова рядком журналу, партія лишається', async ({ page }) => {
    const errors = watchErrors(page);
    await newGame(page, 'uk', 'neon');
    const good = await saveSlot1(page);
    const bad = JSON.parse(good) as { state: { roster: { soldiers: { ap: unknown }[] } } };
    bad.state.roster.soldiers[0]!.ap = 'x'; // #1074: поле оперативника іншого типу

    await page.evaluate((s) => localStorage.setItem('rubezh.save.1', s), JSON.stringify(bad));
    const lost = (): Promise<number> => page.locator('#log > li.lose').count();
    const before = await lost();
    const state = (): Promise<string> =>
      page
        .locator('#topbar')
        .innerText()
        .then((t) =>
          t
            .split('\n')
            .filter((l) => /^(Д\d|Баланс)/.test(l))
            .join('|')
        );
    const clock = await state();
    await page.locator('#btn-load-1').click();
    await expect.poll(lost, 'відмова — новий рядок lose у журналі').toBe(before + 1);
    expect(await state(), 'партія лишилась тією самою').toBe(clock);
    await expect(page.locator('#geo')).toBeVisible();
    expect(
      errors.filter((e) => !/rubezh|Error|завантаж/i.test(e)),
      'помилок сторінки немає'
    ).toEqual([]);
  });
});
