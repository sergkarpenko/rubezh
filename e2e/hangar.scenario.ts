// e2e/hangar.scenario.ts
// п39.2 (Т.392, ADR-0276 п. 1–2; варіант Б, рішення власника «Як на макеті · схвалюю»): середня колонка — «Ангар».
// Стан — нова партія (сід за замовчуванням), зонд у повітрі, три перехоплювачі (сейв правиться між «Зберегти» і
// «Завантажити», як у e2e/album.scenario.ts): №1 з модулем, №2 пошкоджений, №3 боєготовий. Гейти на вікнах кроку:
// - 1366 × 768 і 1024 × 768 з мишею: «Мета кампанії» — смугою над мапою, «Ангар» — середня колонка (на 1024 — над
//   «Фінансами» в одній колонці), «Райони» — під «Фінансами» (п42.2, ADR-0281: «Фінанси» прибрано — «Ангар» над
//   «Районами», під ними «Ростер»); сторінка не гортається, усі три картки «Ангара» на 1366 —
//   у виді без прокрутки колонки (до п39.2 «Перехоплювачі» починались на ≈ 650 px);
// - 834 × 1194, 375 × 667 і 568 × 320 пальцем (смуга вкладок): на «Мапі» — «Мета», мапа, «Операції», «Ангар» (в альбомі
//   до 500 px заввишки «Мета» — під мапою, мапа вся у виді, як до п39.2); «Райони» — у «Загоні» під «Фінансами» (п42.2: першими); на iPad
//   картки — сіткою в один ряд; без прокрутки вбік;
// - картка: картинка, смуга HP на чотири поділки, стан; «✦ Перехопити» з картки піднімає саме цей перехоплювач;
//   посилання «+ новий перехоплювач — у «Кузні»» відкриває картку «Кузні» з кнопками замовлення.
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// Нова партія, тіки до зонда в повітрі (≤ 200), три перехоплювачі сейвом
async function hangarParty(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  for (let i = 0; i < 200 && (await page.locator('#ops .op-air').count()) === 0; i++)
    await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
  await expect(page.locator('#ops .op-air'), 'зонд у повітрі за 200 тіків').toHaveCount(1);
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = JSON.parse(text) as { state: Record<string, any> };
  const f0 = raw.state.intercept.fighters[0];
  f0.gunModule = true;
  raw.state.intercept.fighters = [
    f0,
    { ...f0, id: 2, region: 'east', hp: 2, gunModule: false },
    { ...f0, id: 3, region: 'south', gunModule: false },
  ];
  raw.state.workshop.store['gun-module'] = 1;
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
  await expect(page.locator('#fighter .fighter-card')).toHaveCount(3);
}

async function expectCards(page: Page): Promise<void> {
  await expect(page.locator('#fighter .fc-title')).toHaveText(['№1 · Шпилі', '№2 · Промзона', '№3 · Нетрі']);
  await expect(page.locator('#fighter .fc-state')).toHaveText(['боєготовий · модуль ✓', 'пошкоджений', 'боєготовий']);
  expect(
    await page.locator('#fighter .fc-hp').evaluateAll((hs) => hs.map((h) => h.querySelectorAll('s.on').length + '/' + h.children.length))
  ).toEqual(['4/4', '2/4', '4/4']);
  // п39.5: картинка — кадр Gemini з аркуша fighter-cards, 48 × 48; пошкоджений (№2) — друга клітинка
  const pics = await page.locator('#fighter .fc-pic').evaluateAll((is) =>
    is.map((i) => {
      const r = i.getBoundingClientRect();
      const cs = getComputedStyle(i);
      return { w: r.width, h: r.height, bg: cs.backgroundImage, pos: cs.backgroundPosition };
    })
  );
  for (const pic of pics) {
    expect(pic.w).toBe(48);
    expect(pic.h).toBe(48);
    expect(pic.bg).toMatch(/fighter-cards/);
  }
  expect(pics.map((p) => p.pos)).toEqual(['0px 0px', '-48px 0px', '0px 0px']);
  await expect(page.locator('#fighter-card-2 #btn-repair-2')).toHaveText('Ремонт (50)');
  await expect(page.locator('#fighter-card-1 #btn-gun-remove')).toHaveText('Зняти модуль');
  await expect(page.locator('#fighter-card-3 #btn-gun-install-3')).toHaveText('Модуль');
  await expect(page.locator('#btn-assign-1')).toHaveText('⇄');
  await expect(page.locator('#btn-hangar-chase-1')).toHaveText('✦ Перехопити');
  await expect(page.locator('#btn-hangar-chase-2')).toHaveCount(0); // пошкоджений — спершу ремонт
  await expect(page.locator('#btn-hangar-forge')).toHaveText('+ новий перехоплювач — у «Кузні» (є 3 з 3)');
}

const rect = (page: Page, sel: string) =>
  page.locator(sel).evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  });

test.describe('п39.2: «Ангар» з мишею', () => {
  test('п39.2: 1366 × 768 і 1024 × 768 — смуга «Мети», «Ангар», «Райони» над «Ростером», без прокрутки', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await hangarParty(page);
    await expectCards(page);
    for (const [w, h] of [
      [1366, 768],
      [1024, 768],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      const label = w + ' × ' + h;
      const goal = await rect(page, '#goal-panel');
      const geo = await rect(page, '#geo-panel');
      const hangar = await rect(page, '#hangar-panel');
      // п42.2 (ADR-0281): панель «Фінанси» прибрано — права колонка починається з «Районів», під ними «Ростер»
      const regions = await rect(page, '#regions-panel');
      const roster = await rect(page, 'section.panel:has(#roster)');
      expect(goal.bottom, label + ': «Мета» — над мапою').toBeLessThanOrEqual(geo.top);
      expect(goal.height, label + ': смуга «Мети» — не вища за 100 px').toBeLessThanOrEqual(100);
      expect(roster.top, label + ': «Ростер» — під «Районами»').toBeGreaterThanOrEqual(regions.bottom);
      expect(Math.abs(regions.left - roster.left), label + ': «Райони» — у колонці «Ростера»').toBeLessThanOrEqual(1);
      expect(hangar.left, label + ': «Ангар» — праворуч від мапи').toBeGreaterThanOrEqual(geo.right);
      if (w === 1366) {
        expect(regions.left, label + ': права колонка — праворуч від «Ангара»').toBeGreaterThanOrEqual(hangar.right);
        // усі картки й посилання — у виді без прокрутки колонки
        const last = await rect(page, '#btn-hangar-forge');
        expect(last.bottom, label + ': посилання в «Кузню» у виді').toBeLessThanOrEqual(h);
        expect(await page.locator('#mid').evaluate((m) => m.scrollHeight - m.clientHeight), label + ': колонка без прокрутки').toBe(0);
      } else {
        expect(regions.top, label + ': «Ангар» — над «Районами» (одна колонка)').toBeGreaterThanOrEqual(hangar.bottom);
      }
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), label + ': сторінка не гортається').toBe(0);
    }
    // смуга «Мети»: згорнута — ланцюжок і «Бракує»; клік — усі рядки
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(page.locator('#campaign-goal .goal-next')).toBeHidden();
    await expect(page.locator('#campaign-goal .goal-chain')).toBeVisible();
    await page.locator('#goal-panel').click();
    await expect(page.locator('#campaign-goal .goal-next')).toBeVisible();
    await expect(page.locator('#campaign-goal .goal-assaults')).toBeVisible();
    await page.locator('#goal-panel').click();
    await expect(page.locator('#campaign-goal .goal-next')).toBeHidden();
    // посилання в «Кузню» — картина бази з карткою «Кузні»
    await page.locator('#btn-hangar-forge').click();
    await expect(page.locator('#geo-view-base')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[id^="btn-order-interceptor-"]').first()).toBeVisible();
    await page.locator('#geo-view-city').click();
    // «✦ Перехопити» з картки №3 — погоня саме №3; у погоні картина бази схована — посилання вимкнене
    await page.locator('#btn-hangar-chase-3').click();
    await expect(page.locator('#fighter-card-3 .fc-state')).toHaveText(/^погоня: №\d+$/);
    await expect(page.locator('#btn-hangar-chase-1')).toHaveCount(0); // на зонд — один
    await expect(page.locator('#btn-hangar-forge')).toBeDisabled();
    expect(errors).toEqual([]);
  });
});

for (const win of [
  { width: 834, height: 1194, isMobile: false },
  { width: 375, height: 667, isMobile: true },
  { width: 568, height: 320, isMobile: true },
] as const) {
  test.describe('п39.2: «Ангар» пальцем ' + win.width + ' × ' + win.height, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });
    test(`п39.2: вкладки «Мапа» і «Загін» — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const label = win.width + ' × ' + win.height;
      await hangarParty(page);
      await expect(page.locator('body')).toHaveClass(/geo-tabbed/);
      await page.locator('#geo-tab-map').tap();
      await expectCards(page);
      const goal = await rect(page, '#goal-panel');
      const geo = await rect(page, '#geo-panel');
      const ops = await rect(page, '#ops-panel');
      const hangar = await rect(page, '#hangar-panel');
      if (win.height > 500) expect(goal.bottom, label + ': «Мета» — над мапою').toBeLessThanOrEqual(geo.top);
      else {
        // в альбомі до 500 px заввишки «Мета» — під мапою, мапа вся у виді між шапкою і смугою (як до п39.2)
        expect(goal.top, label + ': «Мета» — під мапою').toBeGreaterThanOrEqual(geo.bottom);
        const map = await rect(page, '#geo');
        const head = await rect(page, '#topbar');
        expect(map.top, label + ': мапа — під шапкою').toBeGreaterThanOrEqual(head.bottom - 1);
        expect(map.bottom, label + ': мапа — у виді').toBeLessThanOrEqual(win.height);
      }
      expect(ops.top, label + ': «Операції» — під мапою').toBeGreaterThanOrEqual(geo.bottom);
      expect(hangar.top, label + ': «Ангар» — під «Операціями»').toBeGreaterThanOrEqual(ops.bottom);
      const cards = await page.locator('#fighter .fighter-card').evaluateAll((cs) => cs.map((c) => c.getBoundingClientRect().top));
      if (win.width >= 800) expect(new Set(cards.map(Math.round)).size, label + ': картки — в один ряд').toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), label + ': без прокрутки вбік').toBe(0);
      await page.locator('#geo-tab-squad').tap();
      const vis = await page.evaluate(() =>
        [...document.querySelectorAll('#layout section.panel')]
          .filter((p) => (p as HTMLElement).checkVisibility({ checkVisibilityCSS: true }))
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((p) => (p.querySelector('h2')?.textContent ?? '').trim())
      );
      expect(vis, label + ': «Загін»').toEqual(['Райони', 'Ростер загону']); // п42.2: «Фінанси» прибрано
      // посилання в «Кузню» — вкладка «Вузол» з карткою «Кузні»
      await page.locator('#geo-tab-map').tap();
      await page.locator('#btn-hangar-forge').tap();
      await expect(page.locator('body')).toHaveAttribute('data-geo-tab', 'base');
      await expect(page.locator('[id^="btn-order-interceptor-"]').first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}
