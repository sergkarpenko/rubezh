// e2e/hangar.scenario.ts
// п39.2 (Т.392, ADR-0276 п. 1–2; варіант Б, рішення власника «Як на макеті · схвалюю»): середня колонка — «Ангар».
// Стан — нова партія (сід за замовчуванням), зонд у повітрі, три перехоплювачі (сейв правиться між «Зберегти» і
// «Завантажити», як у e2e/album.scenario.ts): №1 з модулем, №2 пошкоджений, №3 боєготовий. Гейти на вікнах кроку:
// - 1366 × 768 і 1024 × 768 з мишею: «Мета кампанії» — смугою над мапою, «Ангар» — середня колонка (на 1024 — над
//   «Фінансами» в одній колонці), праворуч «Ростер» (п42.2–п42.3, ADR-0281: «Фінанси» й
//   «Райони» прибрано — «Райони» картка тапом по мапі); сторінка не гортається, усі три картки «Ангара» на 1366 —
//   у виді без прокрутки колонки (до п39.2 «Перехоплювачі» починались на ≈ 650 px);
// - 834 × 1194, 375 × 667, 568 × 320 і 320 × 568 пальцем (смуга вкладок): на «Мапі» — «Мета», мапа, «Операції» (в альбомі
//   до 500 px заввишки «Мета» — під мапою, мапа вся у виді, як до п39.2); «Ангар» — на «Вузлі» під «Базою» (ADR-0364 п. 9); у «Загоні» — «Ростер» (п42.3: «Райони» — картка на мапі); на iPad
//   картки — сіткою в один ряд, на телефоні — плитки машин і картка обраної; без прокрутки вбік;
// - картка: картинка, смуга HP на чотири поділки, стан; «✦ Перехопити» з картки піднімає саме цей перехоплювач;
//   #1047: порожній слот «Кузні» (лише коли ангар не повний) відкриває картку «Кузні» з кнопками замовлення.
import { expect, test, type Page } from '@playwright/test';
import { showFighter } from './hangar-tab';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// Нова партія, тіки до зонда в повітрі (≤ 200), три перехоплювачі сейвом (#1047: count — менше, щоб був порожній слот)
// п67.5: lang — мова гри (як у base-growth.scenario.ts), store — склад модулів понад гарматний і плити
async function hangarParty(
  page: Page,
  count = 3,
  systems: readonly (string | undefined)[] = [],
  opts: { lang?: string; store?: Readonly<Record<string, number>> } = {}
): Promise<void> {
  await page.addInitScript((lang) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    if (lang !== undefined) localStorage.setItem('rubezh.settings.lang', lang);
  }, opts.lang);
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
  ]
    .slice(0, count)
    .map((f, i) => (systems[i] === undefined ? f : { ...f, system: systems[i] }));
  raw.state.workshop.store['gun-module'] = 1;
  raw.state.workshop.store['armor-plates'] = 1; // п59.3: кнопка «Плити» в кожній картці; на пошкодженій №2 — з причиною
  Object.assign(raw.state.workshop.store, opts.store);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
  await expect(page.locator('#fighter .fighter-card')).toHaveCount(count);
}

async function expectCards(page: Page): Promise<void> {
  // #1109: №3 — друга машина в радарі вузла (після №1 у «Шпилях») — позначка «резерв» з поясненням у підказці
  await expect(page.locator('#fighter .fc-title')).toHaveText(['№1 · Шпилі', '№2 · Промзона', '№3 · Нетрі резерв']);
  await expect(page.locator('#fighter .fc-reserve')).toHaveCount(1);
  await expect(page.locator('#fighter-card-3 .fc-reserve')).toHaveAttribute('title', /^Резерв: у цій зоні вже є машина/);
  await expect(page.locator('#fighter .fc-state')).toHaveText(['боєготовий', 'пошкоджений', 'боєготовий']);
  await expect(page.locator('#fighter #btn-gun-remove.on')).toBeVisible(); // п59.3: модуль — значком, не словом
  // п59.3 (Т.582, ADR-0314 п. 1, 8, 18): пілот у кожній картці — бюст, позивний і зірки, «збито N / M»; нова партія — Курсанти
  await expect(page.locator('#fighter .fc-rank')).toHaveText(Array(3).fill('Курсант · збито 0 / 3'));
  await expect(page.locator('#fighter .fc-stars')).toHaveText(Array(3).fill('☆☆☆'));
  await expect(page.locator('#fighter .fc-call')).toHaveText(Array(3).fill(/^«\S+» ☆☆☆$/));
  expect(
    await page.locator('#fighter .fc-hp').evaluateAll((hs) => hs.map((h) => h.querySelectorAll('s.on').length + '/' + h.children.length))
  ).toEqual(['4/4', '2/4', '4/4']);
  // п39.5: картинка — кадр Gemini з аркуша fighter-cards, 48 × 48; пошкоджений (№2) — друга клітинка
  // (де плитки — картка кожної машини по черзі, ADR-0364 п. 10)
  const pics: { w: number; h: number; bg: string; pos: string }[] = [];
  for (const n of [1, 2, 3]) {
    await showFighter(page, n);
    pics.push(
      await page.locator(`#fighter-card-${n} .fc-pic`).evaluate((i) => {
        const r = i.getBoundingClientRect();
        const cs = getComputedStyle(i);
        return { w: r.width, h: r.height, bg: cs.backgroundImage, pos: cs.backgroundPosition };
      })
    );
  }
  await showFighter(page, 1);
  for (const pic of pics) {
    expect(pic.w).toBe(48);
    expect(pic.h).toBe(48);
    expect(pic.bg).toMatch(/fighter-cards/);
  }
  expect(pics.map((p) => p.pos)).toEqual(['0px 0px', '-48px 0px', '0px 0px']);
  await expect(page.locator('#fighter-card-2 #btn-repair-2')).toHaveText('Ремонт (50)');
  // п59.3: модулі — кнопками-значками; підпис — у aria-label
  await expect(page.locator('#fighter-card-1 #btn-gun-remove')).toHaveAttribute('aria-label', 'Зняти модуль');
  await expect(page.locator('#fighter-card-3 #btn-gun-install-3')).toHaveAttribute('aria-label', 'Встановити модуль (+2 пошк.)');
  await expect(page.locator('#fighter-card-2 #btn-plates-install-2')).toBeDisabled(); // пошкоджена — спершу ремонт (ADR-0315)
  await expect(page.locator('#btn-assign-1 svg.btn-icon')).toHaveCount(1); // #1057: значок «rebase» замість «⇄»
  await expect(page.locator('#btn-assign-1')).toHaveAttribute('aria-label', /^Призначити: перебазувати/);
  await expect(page.locator('#btn-hangar-chase-1')).toHaveText('✦ Перехопити');
  await expect(page.locator('#btn-hangar-chase-2')).toHaveCount(0); // пошкоджений — спершу ремонт
  await expect(page.locator('#btn-hangar-forge')).toHaveCount(0); // #1047: ангар повний — порожнього слота немає
}

// п59.3 (Т.582, ADR-0314 «Наслідки»: картка вища ≈ на 70 px): картка №1 (модуль — значком) не вища за виміряне + 2 px;
// рядок пілота — у межах картки (позивний і «збито N / M» не вилазять за край).
const CARD_H: Record<string, number> = {
  '1366x768': 187,
  '1024x768': 187,
  '834x1194': 212,
  '375x667': 212,
  '568x320': 212,
  '320x568': 212,
};
async function expectPilotFits(page: Page, label: string, gate: number): Promise<void> {
  const m = await page.locator('#fighter-card-1').evaluate((c) => {
    const r = c.getBoundingClientRect();
    const p = c.querySelector('.fc-pilot')!.getBoundingClientRect();
    const rank = c.querySelector('.fc-rank')!;
    const over = [...c.querySelectorAll<HTMLElement>('.fc-call, .fc-rank')].some((e) => e.scrollWidth > e.clientWidth + 1);
    const oneLine = rank.getBoundingClientRect().height < 1.5 * parseFloat(getComputedStyle(rank).lineHeight);
    return { h: Math.round(r.height), inside: p.left >= r.left && p.right <= r.right + 0.5, over, oneLine };
  });
  expect(m.h, label + ': висота картки з пілотом').toBeLessThanOrEqual(gate);
  expect(m.inside, label + ': рядок пілота — у межах картки').toBe(true);
  expect(m.over, label + ': позивний і «збито» — без обрізання').toBe(false);
  expect(m.oneLine, label + ': «Курсант · збито 0 / 3» — одним рядком').toBe(true);
}

const rect = (page: Page, sel: string) =>
  page.locator(sel).evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  });

test.describe('п39.2: «Ангар» з мишею', () => {
  test('п39.2: 1366 × 768 і 1024 × 768 — смуга «Мети», «Ангар», «Ростер» (п42.3: без «Районів»), без прокрутки', async ({ page }) => {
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
      // п42.2 (ADR-0281): панель «Фінанси» прибрано; п42.3 — «Райони» теж (картка тапом по мапі): права колонка — «Ростер»
      const roster = await rect(page, 'section.panel:has(#roster)');
      expect(goal.bottom, label + ': «Мета» — над мапою').toBeLessThanOrEqual(geo.top);
      expect(goal.height, label + ': смуга «Мети» — не вища за 100 px').toBeLessThanOrEqual(100);
      expect(hangar.left, label + ': «Ангар» — праворуч від мапи').toBeGreaterThanOrEqual(geo.right);
      expect(await page.locator('#regions-panel').count(), label + ': панелі «Райони» немає').toBe(0);
      if (w === 1366) {
        expect(roster.left, label + ': права колонка — праворуч від «Ангара»').toBeGreaterThanOrEqual(hangar.right);
        // усі картки — у виді без прокрутки колонки (#1047: при 3 з 3 слота «Кузні» немає; з ним — тест нижче)
        const last = await rect(page, '#fighter-card-3');
        expect(last.bottom, label + ': остання картка у виді').toBeLessThanOrEqual(h);
        expect(await page.locator('#mid').evaluate((m) => m.scrollHeight - m.clientHeight), label + ': колонка без прокрутки').toBe(0);
      } else {
        expect(roster.top, label + ': «Ангар» — над «Ростером» (одна колонка)').toBeGreaterThanOrEqual(hangar.bottom);
      }
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), label + ': сторінка не гортається').toBe(0);
      await expectPilotFits(page, label, CARD_H[w + 'x' + h]);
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
    // «✦ Перехопити» з картки №3 — погоня саме №3
    await page.locator('#btn-hangar-chase-3').click();
    await expect(page.locator('#fighter-card-3 .fc-state')).toHaveText(/^погоня: №\d+$/);
    await expect(page.locator('#btn-hangar-chase-1')).toHaveCount(0); // на зонд — один
    expect(errors).toEqual([]);
  });

  test('#1047: порожній слот «Кузні» (2 з 3) — у виді без прокрутки, клік — «Кузня», у погоні вимкнений', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await hangarParty(page, 2);
    const slot = page.locator('#btn-hangar-forge');
    await expect(slot.locator('b')).toHaveText('Новий перехоплювач');
    await expect(slot.locator('small')).toHaveText('у «Кузні» · в ангарі 2 з 3');
    const r = await rect(page, '#btn-hangar-forge');
    const card = await rect(page, '#fighter-card-2');
    expect(r.top, 'слот — під картками').toBeGreaterThanOrEqual(card.bottom);
    expect(r.bottom, 'слот у виді').toBeLessThanOrEqual(768);
    expect(Math.abs(r.width - card.width), 'слот — на ширину картки').toBeLessThanOrEqual(1);
    expect(await page.locator('#mid').evaluate((m) => m.scrollHeight - m.clientHeight), 'колонка без прокрутки').toBe(0);
    // силует — тьмяний, «＋» — яскравий: фільтр лише на вкладеному <i>
    expect(await slot.locator('.fc-slot > i').evaluate((i) => getComputedStyle(i).filter)).toMatch(/grayscale/);
    expect(await slot.locator('.fc-slot').evaluate((i) => getComputedStyle(i, '::after').content)).toBe('"＋"');
    // #1109: перебазування №2 (Промзона) — що дасть кожен ангар без її власного сенсора
    await page.locator('#btn-assign-2').click();
    await expect(page.locator('#fighter-card-2 .assign-row .hg-gain')).toHaveText(['сенсор +15', 'резерв', 'резерв']);
    await expect(page.locator('#btn-assign-2-west')).toHaveAttribute('title', /^Сенсор ангара — нові клітинки мапи: \+15/);
    await page.locator('#btn-assign-2').click();
    // клік — картина бази з карткою «Кузні»
    await slot.click();
    await expect(page.locator('#geo-view-base')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#btn-order-interceptor')).toBeVisible();
    // #1109: ангари замовлення — Порт дає сенсор, Шпилі й Нетрі — радар вузла з №1, Промзона — вже з №2
    await expect(page.locator('#interceptor-order .rc-hire .hg-gain')).toHaveText(['сенсор +15', 'резерв', 'резерв', 'резерв']);
    await page.locator('#bv-close').click(); // #811: широка картка накриває «Місто · База»
    await page.locator('#geo-view-city').click();
    // у погоні картина бази схована — слот вимкнений
    await page.locator('#btn-hangar-chase-1').click();
    await expect(page.locator('#fighter-card-1 .fc-state')).toHaveText(/^погоня: №\d+$/);
    await expect(slot).toBeDisabled();
    expect(errors).toEqual([]);
  });
});

// п67.4 (Т.652, ADR-0329): машина з модулем слота «система» — кадр аркуша fighter-systems (192 × 192): рядок щогли / форсажу,
// стовпець готова / пошкоджена; аркуш віддається сервером і декодується
test('п67.4: картинка машини зі щоглою й форсажем у картці «Ангара» — кадри fighter-systems', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await hangarParty(page, 3, ['mast', 'afterburner', 'afterburner']);
  const pics = await page.locator('#fighter .fc-pic').evaluateAll((is) =>
    Promise.all(
      is.map(async (i) => {
        const cs = getComputedStyle(i);
        const img = new Image();
        img.src = /url\("?([^")]+)"?\)/.exec(cs.backgroundImage)![1]!;
        await img.decode();
        return { bg: cs.backgroundImage, pos: cs.backgroundPosition, size: cs.backgroundSize, nat: [img.naturalWidth, img.naturalHeight] };
      })
    )
  );
  for (const pic of pics) {
    expect(pic.bg).toMatch(/fighter-systems/);
    expect(pic.size).toBe('96px 96px');
    expect(pic.nat).toEqual([192, 192]);
  }
  // №1 щогла готова, №2 форсаж пошкоджений (HP 2), №3 форсаж готовий
  expect(pics.map((p) => p.pos)).toEqual(['0px 0px', '-48px -48px', '0px -48px']);
  expect(errors).toEqual([]);
});

for (const win of [
  { width: 834, height: 1194, isMobile: false },
  { width: 375, height: 667, isMobile: true },
  { width: 568, height: 320, isMobile: true },
  { width: 320, height: 568, isMobile: true }, // п59.3 (Т.582): гейт картки з пілотом на найвужчому телефоні
] as const) {
  test.describe('п39.2: «Ангар» пальцем ' + win.width + ' × ' + win.height, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });
    test(`п39.2: вкладки «Мапа» і «Загін» — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const label = win.width + ' × ' + win.height;
      await hangarParty(page);
      await expect(page.locator('body')).toHaveClass(/geo-tabbed/);
      await page.locator('#geo-tab-map').tap();
      await expect(page.locator('#hangar-panel'), label + ': на «Мапі» «Ангара» немає').toBeHidden();
      const goal = await rect(page, '#goal-panel');
      const geo = await rect(page, '#geo-panel');
      const ops = await rect(page, '#ops-panel');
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
      // ADR-0364 п. 9–10: «Ангар» — на «Вузлі» під «Базою»; від 800 px картки в один ряд, вужче — плитки й одна картка
      await page.locator('#geo-tab-base').tap();
      await expectCards(page);
      const hangar = await rect(page, '#hangar-panel');
      const base = await rect(page, '#base-panel');
      expect(hangar.top, label + ': «Ангар» — під «Базою»').toBeGreaterThanOrEqual(base.bottom);
      await expect(page.locator('#fighter .fighter-card:visible')).toHaveCount(win.width >= 800 ? 3 : 1);
      await expect(page.locator('.f-pick:visible')).toHaveCount(win.width >= 800 ? 0 : 3);
      if (win.width >= 800) {
        const cards = await page.locator('#fighter .fighter-card').evaluateAll((cs) => cs.map((c) => c.getBoundingClientRect().top));
        expect(new Set(cards.map(Math.round)).size, label + ': картки — в один ряд').toBe(1);
      }
      await expectPilotFits(page, label, CARD_H[win.width + 'x' + win.height]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        label + ': без прокрутки вбік'
      ).toBe(0);
      await page.locator('#geo-tab-squad').tap();
      const vis = await page.evaluate(() =>
        [...document.querySelectorAll('#layout section.panel')]
          .filter((p) => (p as HTMLElement).checkVisibility({ checkVisibilityCSS: true }))
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((p) => (p.querySelector('h2')?.textContent ?? '').trim())
      );
      expect(vis, label + ': «Загін»').toEqual(['Ростер загону']); // п42.2: «Фінанси» прибрано; п42.3: «Райони» — картка на мапі
      expect(errors).toEqual([]);
    });

    // #1047: порожній слот «Кузні» (2 з 3) — без прокрутки вбік; тап — картка «Кузні» на тій самій вкладці «Вузол»
    test(`#1047: слот «Кузні» тапом — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const label = win.width + ' × ' + win.height;
      await hangarParty(page, 2);
      await page.locator('#geo-tab-base').tap();
      const slot = await rect(page, '#btn-hangar-forge');
      const hangar = await rect(page, '#hangar-panel');
      expect(slot.right, label + ': слот — у межах «Ангара»').toBeLessThanOrEqual(hangar.right);
      const card = await rect(page, '#fighter-card-1');
      expect(slot.height, label + ': слот — не вищий за картку').toBeLessThanOrEqual(card.height + 0.5);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        label + ': без прокрутки вбік'
      ).toBe(0);
      await page.locator('#btn-hangar-forge').tap();
      await expect(page.locator('body')).toHaveAttribute('data-geo-tab', 'base');
      await expect(page.locator('#btn-order-interceptor')).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}

// ADR-0364 п. 10: чи стають картки в один ряд, вирішує ширина «Ангара» (дві — від 488 px, три — від 736); де ні — плитка на
// кожну машину й одна картка. Той самий стан у різних вікнах: поворот і Split View лише перераховують стилі
for (const [count, wins] of [
  [2, { '320x568': false, '440x956': false, '568x320': false, '667x375': true, '744x1133': true }],
  [3, { '667x375': false, '744x1133': false, '768x1024': false, '810x1080': true, '844x390': false, '956x440': true }],
] as const) {
  test.describe(`п80.3: пороги ряду, машин ${count}`, () => {
    test.use({ viewport: { width: 834, height: 1194 }, hasTouch: true });
    test(`п80.3: картки в ряд чи плитки — машин ${count}`, async ({ page }) => {
      const errors = watchErrors(page);
      await hangarParty(page, count);
      await page.locator('#geo-tab-base').tap();
      for (const [win, row] of Object.entries(wins)) {
        const [width, height] = win.split('x').map(Number);
        await page.setViewportSize({ width, height });
        await expect(page.locator('body'), win + ': вкладки').toHaveClass(/geo-tabbed/);
        await expect(page.locator('#fighter .fighter-card:visible'), win + ': картки').toHaveCount(row ? count : 1);
        await expect(page.locator('.f-pick:visible'), win + ': плитки').toHaveCount(row ? 0 : count);
        const tops = await page
          .locator('#fighter .fighter-card:visible')
          .evaluateAll((cs) => cs.map((c) => Math.round(c.getBoundingClientRect().top)));
        expect(new Set(tops).size, win + ': картки — в один ряд').toBe(1);
      }
      expect(errors).toEqual([]);
    });
  });
}

// п67.5 (Т.650, ADR-0329): гейти значків слота «система» в картці «Ангара» пальцем — 4 вікна × uk / en / de. На складі щогла
// й форсаж по одному; №1 («Шпилі», у радарі) — слот вільний, обидва значки «+» і рядок «щогла нічого не додає»; №2 (пошкоджена)
// — з форсажем: значок увімкнений, щогла вимкнена з причиною «Зніміть «Форсаж»…» у підказці. Значки — 44 px, у межах картки,
// без прокрутки вбік; підписи — мовою гри; тап ставить щоглу, і форсаж на №1 вимикається з причиною зайнятого слота.
// п67.5 (аудит PR #1120): стан картки («пошкоджений») — слово цілком у межах картки, не лише без прокрутки сторінки вбік
async function expectStateInside(page: Page, label: string, id: number): Promise<void> {
  await showFighter(page, id);
  const box = await rect(page, '#fighter-card-' + id);
  const state = await rect(page, `#fighter-card-${id} .fc-state`);
  const word = await page.locator(`#fighter-card-${id} .fc-state`).evaluate((e) => {
    const r = document.createRange();
    r.selectNodeContents(e);
    return r.getBoundingClientRect().right;
  });
  expect(Math.max(state.right, word), `${label}: стан №${id} — у картці`).toBeLessThanOrEqual(box.right + 0.5);
}

const SYSTEM_TEXTS = {
  uk: {
    install: 'Поставити модуль «Сенсорна щогла»',
    remove: 'Зняти модуль «Форсаж»',
    useless: 'Тут щогла нічого не додає: ангар у зоні радара',
    busyAfterburner: 'Зніміть «Форсаж», щоб поставити «Сенсорну щоглу»',
    busyMast: 'Зніміть «Сенсорну щоглу», щоб поставити «Форсаж»',
  },
  en: {
    install: 'Fit the “Sensor Mast” module',
    remove: 'Remove the “Afterburner” module',
    useless: 'Useless here: the hangar is inside radar range',
    busyAfterburner: 'Remove the “Afterburner” to fit the “Sensor Mast”',
    busyMast: 'Remove the “Sensor Mast” to fit the “Afterburner”',
  },
  de: {
    install: 'Modul „Sensormast“ einbauen',
    remove: 'Modul „Nachbrenner“ ausbauen',
    useless: 'Hier nutzlos: Hangar liegt im Radarbereich',
    busyAfterburner: 'Bauen Sie den „Nachbrenner“ aus, um den „Sensormast“ einzubauen',
    busyMast: 'Bauen Sie den „Sensormast“ aus, um den „Nachbrenner“ einzubauen',
  },
} as const;

for (const win of [
  { width: 834, height: 1194, isMobile: false },
  { width: 375, height: 667, isMobile: true },
  { width: 568, height: 320, isMobile: true },
  { width: 320, height: 568, isMobile: true },
] as const) {
  test.describe('п67.5: значки «система» пальцем ' + win.width + ' × ' + win.height, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });
    for (const lang of ['uk', 'en', 'de'] as const) {
      test(`п67.5: щогла й форсаж у «Ангарі» — ${lang}, ${win.width} × ${win.height}`, async ({ page }) => {
        const errors = watchErrors(page);
        const label = `${lang} ${win.width} × ${win.height}`;
        const tx = SYSTEM_TEXTS[lang];
        await hangarParty(page, 3, [undefined, 'afterburner'], { lang, store: { 'sensor-mast': 1, afterburner: 1 } });
        await page.locator('#geo-tab-base').tap();
        const mast = page.locator('#fighter-card-1 #btn-mast-install');
        await expect(mast).toHaveAttribute('aria-label', tx.install);
        await expect(mast).toBeEnabled();
        await expect(page.locator('#fighter-card-1 #btn-afterburner-install')).toBeEnabled();
        await expect(page.locator('#fighter-card-1 .btn-why')).toContainText([tx.useless]);
        const on = page.locator('#fighter-card-2 #btn-afterburner-remove-2');
        await expect(on).toHaveAttribute('aria-pressed', 'true');
        await expect(on).toHaveAttribute('aria-label', tx.remove);
        await expect(page.locator('#fighter-card-2 #btn-mast-install-2')).toBeDisabled();
        await expect(page.locator('#fighter-card-2 #btn-mast-install-2')).toHaveAttribute('title', tx.busyAfterburner);
        for (const id of [1, 2]) {
          await showFighter(page, id);
          const box = await rect(page, '#fighter-card-' + id);
          const icons = await page
            .locator(`#fighter-card-${id} .fc-mod`)
            .evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON() as DOMRect));
          expect(icons.length, `${label}: значки №${id}`).toBeGreaterThanOrEqual(2);
          await expectStateInside(page, label, id);
          for (const r of icons) {
            expect(r.height, `${label}: значок №${id} — ціль дотику`).toBeGreaterThanOrEqual(44);
            expect(r.left, `${label}: значок №${id} у картці`).toBeGreaterThanOrEqual(box.left - 0.5);
            expect(r.right, `${label}: значок №${id} у картці`).toBeLessThanOrEqual(box.right + 0.5);
          }
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
          label + ': без прокрутки вбік'
        ).toBe(0);
        await showFighter(page, 1);
        await mast.tap();
        await expect(page.locator('#fighter-card-1 #btn-mast-remove')).toHaveAttribute('aria-pressed', 'true');
        const burner = page.locator('#fighter-card-1 #btn-afterburner-install');
        await expect(burner).toBeDisabled();
        await expect(burner).toHaveAttribute('title', tx.busyMast);
        for (const id of [1, 2, 3]) await expectStateInside(page, label, id);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
          label + ': без прокрутки вбік'
        ).toBe(0);
        expect(errors).toEqual([]);
      });
    }
  });
}
