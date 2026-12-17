// e2e/geo-anim.scenario.ts — п59.4 (Т.583; ADR-0314 п. 5, 7, 16, 20; EARS 6, 7, 8а): виліт загону кадром після
// «Висадити загін» на місії з мапи — кадр не довше 1000 мс, тап — одразу бій; тумблер «Анімація» вимкнено чи «менше
// руху» — бій одразу. «Док» на картині бази — мапа з «Ангаром». Тап по вузлу й меню ангара — e2e/map-menu.scenario.ts.
// Партія — нова, сід 42, «норма»; зонд приземлюється тіками. В інших сценаріях кадру немає (navigator.webdriver), тут —
// ключ `rubezh.e2e.sortie`.
import { expect, test, type Page } from '@playwright/test';

async function newParty(page: Page, ambientOff = false): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((off) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    if (off) localStorage.setItem('rubezh.settings.ambient', '0');
    localStorage.setItem('rubezh.e2e.sortie', '1'); // кадр вильоту в e2e вимкнено (чек не довшає) — тут увімкнути
  }, ambientOff);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo')).toBeVisible();
  return errors;
}

// Тіки до приземлення першого зонда — кнопка «Запустити місію» в «Операціях»; відкрити «Спорядження»
async function toLoadout(page: Page): Promise<void> {
  const found = await page.evaluate(() => {
    for (let i = 0; i < 600; i++) {
      if (document.querySelector('[id^="btn-mission-"]') !== null) return true;
      (document.getElementById('btn-tick') as HTMLButtonElement).click();
    }
    return document.querySelector('[id^="btn-mission-"]') !== null;
  });
  expect(found, 'зонд приземлився за 600 тіків').toBe(true);
  await page.locator('[id^="btn-mission-"]').first().click();
  await expect(page.locator('#btn-deploy')).toBeVisible();
}

test.describe('п59.4: виліт загону', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('кадр вильоту — шар пропуску ≤ 1000 мс, потім бій сам; тап — одразу бій', async ({ page }) => {
    const errors = await newParty(page);
    await toLoadout(page);
    const t0 = await page.evaluate(() => performance.now());
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#sortie-skip'), 'кадр вильоту грає').toBeAttached();
    await expect(page.locator('#battle-panel')).toBeHidden();
    await expect(page.locator('#sortie-skip')).toBeHidden({ timeout: 3000 });
    await expect(page.locator('#battle-panel')).toBeVisible();
    const t1 = await page.evaluate(() => performance.now());
    expect(t1 - t0, 'бій — не пізніше ніж за ≈ 1 с (з запасом на кроки тесту)').toBeLessThan(2500);
    expect(errors).toEqual([]);
  });

  test('тап по шару — одразу бій', async ({ page }) => {
    const errors = await newParty(page);
    await toLoadout(page);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#sortie-skip')).toBeAttached();
    await page.mouse.click(400, 400);
    await expect(page.locator('#sortie-skip')).toHaveCount(0);
    await expect(page.locator('#battle-panel')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('тумблер «Анімація» вимкнено — бій одразу, без кадру', async ({ page }) => {
    const errors = await newParty(page, true);
    await toLoadout(page);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    expect(await page.locator('#sortie-skip').count()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('«менше руху» — бій одразу, без кадру', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await newParty(page);
    await toLoadout(page);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    expect(await page.locator('#sortie-skip').count()).toBe(0);
    expect(errors).toEqual([]);
  });
});

test('п59.4: «Док» на картині бази — мапа з «Ангаром»', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = await newParty(page);
  await page.locator('#geo-view-base').click();
  await page.locator('#bv-dock').click();
  await expect(page.locator('#geo-view-city')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#geo')).toBeVisible();
  await expect(page.locator('#hangar-panel')).toBeInViewport();
  expect(errors).toEqual([]);
});
