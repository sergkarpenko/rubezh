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

// Смуга під сторінкою встановленої гри (знімок власника 26.12): WebKit фарбує її тлом body — сторінка там не малює.
// Chromium смуги не має, тож гейт звіряє колір: на титулі тло body — як нижній рядок картини, у кожній темі; під вікном
// і в партії — колір теми. Без зони рядка стану (браузер) переходу на картині немає
test('смуга внизу встановленої гри: на титулі — колір низу картини, а не теми', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1210, height: 802 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('./');
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.tap();
  const body = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const fade = (): Promise<{ height: number; bottom: string }> =>
    page.evaluate(() => {
      const s = getComputedStyle(document.getElementById('start-screen')!, '::after');
      return { height: parseFloat(s.height), bottom: s.backgroundImage };
    });
  expect((await fade()).height, 'у браузері переходу немає').toBe(0);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 32, topMax: 32 } });
  await expect.poll(async () => (await fade()).height).toBe(96);
  for (const theme of ['neon', 'noon', 'lagoon']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const color = await body();
    expect(color, theme).toBe('rgb(12, 21, 29)');
    expect((await fade()).bottom, 'картина закінчується тим самим кольором').toContain(`${color})`);
    for (const [button, dialog] of [
      ['#btn-start-settings', '#settings-dialog'],
      ['#btn-start-help', '#help-screen'],
      ['#btn-start-new', '#new-game-dialog'],
      ['#btn-start-scenarios', '#scenario-dialog'],
    ] as const) {
      await page.locator(button).tap();
      await expect(page.locator(dialog)).toBeVisible();
      expect(await body(), `${theme}, ${dialog}: під вікном — колір теми`).not.toBe(color);
      await page.keyboard.press('Escape');
      await expect(page.locator(dialog)).toBeHidden();
      expect(await body(), `${theme}, ${dialog} закрито`).toBe(color);
    }
  }
  await page.locator('#btn-start-scenarios').tap();
  await page.locator('.scenario-item[data-scenario="kinds"]').tap();
  await expect(page.locator('#start-screen')).toBeHidden();
  expect(await body(), 'у партії — колір теми').not.toBe('rgb(12, 21, 29)');
  await ctx.close();
});

// #1056 (рішення власника «А», 18.12): у бою на iPad і комп'ютері в шапці лише назва, «Журнал», «Меню» і «?» — кнопок
// часу й чипів немає. #1089 (рішення власника «В», 19.12): на телефоні в портреті шапки в бою немає — «Журнал», «Меню»
// і «?» у стрічці бою; у низькому альбомі шапка лишається (прокручується за край), але в ній лише назва, «Меню» і «?»
for (const [w, h, mode] of [
  [1194, 834, 'compact'],
  [834, 1194, 'compact'],
  [1366, 768, 'compact'],
  [600, 900, 'compact'],
  [390, 844, 'none'],
  [375, 667, 'none'],
  [844, 390, 'album'],
  [568, 320, 'album'],
  [1024, 480, 'album'], // низьке вікно — як альбом телефона (ті самі медіазапити, ADR-0313)
] as const) {
  test(`#1056, #1089: шапка в бою — ${w} × ${h}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const inset = w === 834 ? 24 : w === 390 ? 47 : w === 375 ? 20 : 0; // 375: iPhone SE — вузька зона з повітрям (#1083)
    if (inset > 0) {
      // і в бою встановленої гри: верх панелі бою — під рядком стану (iPad: після прокрутки — під липкою шапкою)
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset, topMax: inset } });
    }
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): тут — звичайний вигляд
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
    });
    await page.goto('./');
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-scenarios').tap();
    await page.locator('.scenario-item[data-scenario="kinds"]').tap();
    await page.locator('#ops button.mission').first().dispatchEvent('click');
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#battle-panel')).toBeVisible();
    const shown: Record<typeof mode, string[]> = {
      compact: ['#topbar h1', '#btn-log', '#btn-menu', '#btn-help'],
      none: ['#btn-blog', '#btn-bmenu', '#btn-bhelp'],
      album: ['#topbar h1', '#btn-menu', '#btn-help', '#btn-blog'],
    };
    const all = ['#topbar', '#topbar h1', '#topbar .chips', '#btn-tick', '#btn-event', '#btn-day', '#btn-log', '#btn-menu', '#btn-help'];
    for (const id of [...all, '#btn-blog', '#btn-bmenu', '#btn-bhelp']) {
      const on = shown[mode].includes(id) || (id === '#topbar' && mode !== 'none');
      if (on) await expect(page.locator(id), id).toBeVisible();
      else await expect(page.locator(id), id).toBeHidden();
    }
    if (mode === 'none') {
      // «Меню» і «?» стрічки бою відкривають ті самі вікна, що й кнопки шапки
      await page.locator('#btn-bmenu').tap();
      await expect(page.locator('#game-menu')).toBeVisible();
      await page.locator('#btn-menu-close').tap();
      await page.locator('#btn-bhelp').tap();
      await expect(page.locator('#help-screen')).toBeVisible();
      await page.locator('#btn-help-close').tap();
    }
    if (inset > 0) {
      const m = await page.evaluate(() => ({
        bar: document.getElementById('topbar')!.getBoundingClientRect(),
        panel: document.getElementById('battle-panel')!.getBoundingClientRect().top,
        strip: parseFloat(getComputedStyle(document.body, '::after').height) || 0,
      }));
      if (w === 834) expect(m.bar.top, 'рамка шапки — під рядком стану з повітрям 16 px (#1083)').toBeCloseTo(40, 0);
      expect(m.panel, 'панель бою — не під шапкою (iPad) і не під рядком стану (iPhone)').toBeGreaterThanOrEqual(
        w === 834 ? m.bar.bottom - 1 : m.strip
      );
    }
    await ctx.close();
  });
}
