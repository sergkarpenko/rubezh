// e2e/safe-top.scenario.ts
// Встановлена гра на iOS (маніфест display standalone, рядок стану black-translucent): вміст сторінки йде під рядок
// стану (iPad) чи виріз і Dynamic Island (iPhone), тож шапка гри стоїть нижче на env(safe-area-inset-top) — полем
// зовні (#1056: рамка шапки не заходить під рядок стану). Безпечну зону задає CDP Emulation.setSafeAreaInsetsOverride
// (лише Chromium); гейт: шапка й перший чип чи кнопка — нижче за зону, а висота шапки та сама, що без зони.
import { expect, test, type Page } from '@playwright/test';
import { createParty, serializeParty } from '../src/core/save';

const SAVE = serializeParty(createParty(7, 'норма'));

async function openGeo(
  page: Page,
  top: number
): Promise<{ topbar: number; barTop: number; control: number; controls: number; strip: number }> {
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
    return {
      topbar: bar.getBoundingClientRect().height,
      barTop: bar.getBoundingClientRect().top,
      control: Math.min(...tops),
      controls: tops.length,
      strip: parseFloat(getComputedStyle(document.body, '::after').height) || 0,
    };
  });
}

// останній випадок — без смуги вкладок (pointer: fine, до 900 px): базове правило layout.css, як шапка в бою на телефоні
for (const [name, width, height, inset, touch] of [
  ['iPad Pro 11″ в альбомі', 1194, 834, 24, true],
  ['iPad Pro 11″ у портреті', 834, 1194, 24, true],
  ['iPhone у портреті', 440, 956, 62, true],
  ['вузьке вікно без смуги вкладок', 800, 900, 62, false],
] as const) {
  test(`шапка під рядком стану: ${name}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const plain = await openGeo(await ctx.newPage(), 0);
    const safe = await openGeo(await ctx.newPage(), inset);
    await ctx.close();
    expect(safe.controls, 'видимі чипи чи кнопки шапки').toBeGreaterThan(0);
    expect(safe.control, 'перший чип чи кнопка шапки — нижче за рядок стану').toBeGreaterThanOrEqual(inset);
    // #1083: вузька зона (iPad, 24 px) — до 16 px повітря під розмиттям рядка стану, рамка не нижче 40 px; зона iPhone — як є
    expect(safe.barTop, 'рамка шапки — під рядком стану (#1056, #1083)').toBeCloseTo(
      inset > 0 ? Math.max(inset, Math.min(inset + 16, 40)) : 0,
      0
    );
    expect(safe.strip, 'смуга над шапкою — до самої рамки (#1083)').toBeCloseTo(safe.barTop, 0);
    expect(plain.barTop, 'без зони шапка — від верху').toBeCloseTo(0, 0);
    expect(safe.topbar, 'висота шапки — та сама, що без зони').toBeCloseTo(plain.topbar, 0);
  });
}

// #1056 (рішення власника «А», 18.12): у бою на iPad і комп'ютері в шапці лише назва, «Журнал», «Меню» і «?» — кнопок
// часу й чипів немає; на телефоні шапка в бою та сама (прокручується за край, battle-phone.css)
for (const [w, h, compact] of [
  [1194, 834, true],
  [834, 1194, true],
  [1366, 768, true],
  [600, 900, true],
  [390, 844, false],
  [844, 390, false],
  [1024, 480, false],
] as const) {
  test(`#1056: шапка в бою — ${w} × ${h}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    if (w === 834) {
      // і в бою встановленої гри: верх панелі бою після прокрутки — під липкою шапкою, а не під нею (battle-view.ts)
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 24, topMax: 24 } });
    }
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
    });
    await page.goto('./');
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-scenarios').tap();
    await page.locator('.scenario-item[data-scenario="kinds"]').tap();
    await page.locator('#ops button.mission').first().dispatchEvent('click');
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#battle-panel')).toBeVisible();
    for (const id of ['#btn-log', '#btn-menu', '#btn-help']) await expect(page.locator(id), id).toBeVisible();
    for (const id of ['#topbar .chips', '#btn-tick', '#btn-event', '#btn-day']) {
      if (compact) await expect(page.locator(id), id).toBeHidden();
      else await expect(page.locator(id), id).toBeVisible();
    }
    if (compact) await expect(page.locator('#topbar h1')).toBeVisible();
    if (w === 834) {
      const m = await page.evaluate(() => ({
        bar: document.getElementById('topbar')!.getBoundingClientRect(),
        panel: document.getElementById('battle-panel')!.getBoundingClientRect().top,
      }));
      expect(m.bar.top, 'рамка шапки — під рядком стану з повітрям 16 px (#1083)').toBeCloseTo(40, 0);
      expect(m.panel, 'панель бою — не під шапкою').toBeGreaterThanOrEqual(m.bar.bottom - 1);
    }
    await ctx.close();
  });
}
