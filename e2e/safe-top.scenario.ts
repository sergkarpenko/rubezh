// e2e/safe-top.scenario.ts
// Встановлена гра на iOS (маніфест display standalone, рядок стану black-translucent): вміст сторінки йде під рядок
// стану (iPad) чи виріз і Dynamic Island (iPhone), тож шапка гри має поле env(safe-area-inset-top). Безпечну зону
// задає CDP Emulation.setSafeAreaInsetsOverride (лише Chromium); гейт: перший чип чи кнопка шапки — нижче за зону,
// а без зони (звичайний браузер) шапка не зростає.
import { expect, test, type Page } from '@playwright/test';
import { createParty, serializeParty } from '../src/core/save';

const SAVE = serializeParty(createParty(7, 'норма'));

async function openGeo(page: Page, top: number): Promise<{ topbar: number; control: number }> {
  if (top > 0) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top } });
  }
  await page.addInitScript((s) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.save.1', s);
  }, SAVE);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#topbar')).toBeVisible();
  return page.evaluate(() => {
    const bar = document.getElementById('topbar')!;
    const tops = [...bar.querySelectorAll<HTMLElement>('button, .chip')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => e.getBoundingClientRect().top);
    return { topbar: bar.getBoundingClientRect().height, control: Math.min(...tops) };
  });
}

for (const [name, width, height, inset] of [
  ['iPad Pro 11″ в альбомі', 1194, 834, 24],
  ['iPad Pro 11″ у портреті', 834, 1194, 24],
  ['iPhone у портреті', 440, 956, 62],
] as const) {
  test(`шапка під рядком стану: ${name}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const plain = await openGeo(await ctx.newPage(), 0);
    const safe = await openGeo(await ctx.newPage(), inset);
    await ctx.close();
    expect(safe.control, 'перший чип чи кнопка шапки — нижче за рядок стану').toBeGreaterThanOrEqual(inset);
    expect(safe.topbar - plain.topbar, 'шапка вища рівно на зону').toBeCloseTo(inset, 0);
  });
}
