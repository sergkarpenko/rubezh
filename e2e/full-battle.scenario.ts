// Т.703 (ADR-0346; рішення власника «Б · на весь екран»): кнопка бою розгортає поле на все вікно і повертає назад.
// iPad в альбомі й телефон у портреті з рядком стану: усе у вікні й не накрите, палець тягне поле до крайнього ряду
// клітинок поза панелями, «Усе поле» — вся мапа між панелями, хід демонів — смуга між панелями. Телефон боком (типово на
// весь екран) — «п27.7» і «Т.179» у acceptance.scenario.ts.
import { expect, test, type Page } from '@playwright/test';

// клітинка мапи у CSS px вікна за видом поля (data-view канви: «s,ox,oy»)
const cellPoint = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.locator('#battle').evaluate(
    (c: HTMLCanvasElement, [cx, cy]) => {
      const [s, ox, oy] = c.dataset.view!.split(',').map(Number) as [number, number, number];
      const k = c.clientWidth / c.width;
      return { x: ((cx + 0.5) * 48 * s - ox) * k, y: ((cy + 0.5) * 48 * s - oy) * k };
    },
    [x, y] as const
  );

// що в цій точці вікна: саме поле, а не панель
const onField = (page: Page, p: { x: number; y: number }): Promise<boolean> =>
  page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.id === 'battle', p);

for (const [width, height, inset] of [
  [1194, 834, 24],
  [390, 844, 47],
] as const) {
  test(`Т.703: бій на весь екран — ${width} × ${height}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset, topMax: inset } });
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
    });
    await page.goto('./');
    if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').tap();
    await page.locator('#btn-start-scenarios').tap();
    await page.locator('.scenario-item[data-scenario="kinds"]').tap();
    await page.locator('#ops button.mission').first().dispatchEvent('click');
    await page.locator('#btn-deploy').tap();
    const body = page.locator('body');
    await expect(page.locator('#battle-panel')).toBeVisible();
    await expect(body, 'типово — звичайний вигляд').not.toHaveClass(/battle-full/);
    const canvas = page.locator('#battle');
    const normal = await canvas.boundingBox();

    await page.locator('#btn-bfull').tap();
    await expect(body).toHaveClass(/battle-full/);
    expect(await canvas.boundingBox(), 'поле — усе вікно').toEqual({ x: 0, y: 0, width, height });
    const bad = await page.evaluate(() => {
      const strip = parseFloat(getComputedStyle(document.body, '::after').height) || 0;
      return [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card, #btoolbar button, #bctx > button, #bctx > .chip, #bfit')]
        .filter((e) => e.checkVisibility())
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const inside = r.left >= 0 && r.top >= strip && r.right <= innerWidth && r.bottom <= innerHeight;
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !inside || !(e.contains(top) || (e.matches(':disabled') && top?.id === 'btoolbar')); // вимкнена плитка телефона
        })
        .map((e) => e.id || e.dataset.unit);
    });
    expect(bad, 'за вікном, під рядком стану чи накриті').toEqual([]);

    // палець тягне поле: кожен кут мапи цілою клітинкою виходить з-під панелей і кнопки «Усе поле»
    const mid = { x: width / 2, y: height / 2 };
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }): Promise<unknown> =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p === undefined ? [] : [p] });
    for (const [dx, dy, x, y] of [
      [1, 1, 0, 0],
      [-1, -1, 19, 19],
      [1, -1, 0, 19],
      [-1, 1, 19, 0],
    ] as const) {
      for (let i = 0; i < 6; i++) {
        await touch('touchStart', { x: mid.x - dx * 150, y: mid.y - dy * 150 });
        for (const k of [-75, 0, 75, 150]) await touch('touchMove', { x: mid.x + dx * k, y: mid.y + dy * k });
        await touch('touchEnd');
      }
      for (const [a, b] of [
        [0, 0],
        [-0.45, -0.45],
        [0.45, -0.45],
        [-0.45, 0.45],
        [0.45, 0.45],
      ] as const)
        expect(await onField(page, await cellPoint(page, x + a, y + b)), `клітинка ${x},${y} (${a}, ${b}) — поза панелями`).toBe(true);
    }

    // «Усе поле» — вся мапа між панелями; ще тап — назад
    const fit = page.locator('#bfit');
    await expect(fit).toHaveAttribute('aria-pressed', 'false');
    await fit.tap();
    await expect(fit).toHaveAttribute('aria-pressed', 'true');
    for (const cell of [
      [0, 19],
      [19, 19],
      [0, 0],
    ] as const)
      expect(await onField(page, await cellPoint(page, cell[0], cell[1])), `«Усе поле»: клітинка ${cell.join(',')}`).toBe(true);
    await fit.tap();
    await expect(fit).toHaveAttribute('aria-pressed', 'false');

    // телефон: плитки без підписів — причину вимкненої каже тап по ній
    const off = page.locator('#btoolbar button:disabled:has(.tb-why)').first();
    if (width < 600) {
      await page.locator('#bsquad .sq-card').first().tap();
      const why = (await off.locator('.tb-why').textContent({ timeout: 5000 }))!;
      const r = (await off.boundingBox())!;
      await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
      await expect(page.locator('#binfo')).toHaveText(`${await off.getAttribute('aria-label')}: ${why}`);
    }

    // хід демонів: смуга — між загоном і діями
    await page.locator('#btn-end').tap();
    const strip = page.locator('#bturn');
    await expect(strip).toBeVisible();
    const gap = await page.evaluate(() => {
      const box = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
      return { top: box('bturn').top - box('bsquad').bottom, bottom: box('btoolbar').top - box('bturn').bottom };
    });
    expect(gap.top, 'смуга ходу демонів під загоном').toBeGreaterThanOrEqual(0);
    expect(gap.bottom, 'смуга ходу демонів над діями').toBeGreaterThanOrEqual(0);

    await page.locator('#btn-bfull').tap();
    await expect(body).not.toHaveClass(/battle-full/);
    const back = (await canvas.boundingBox())!;
    expect([back.width, back.height], 'поле — як було').toEqual([normal!.width, normal!.height]);
    expect(errors).toEqual([]);
    await context.close();
  });
}

test('#1209: «Усе поле» на планшеті стоячи — рядок спокою не лежить на мапі, підказка дії — видна', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').tap();
  await page.locator('#btn-start-scenarios').tap();
  await page.locator('.scenario-item[data-scenario="kinds"]').tap();
  await page.locator('#ops button.mission').first().dispatchEvent('click');
  await page.locator('#btn-deploy').tap();
  await page.locator('#btn-bfull').tap();
  const info = page.locator('#binfo');
  await expect(info).toHaveClass(/bi-idle/);
  await expect(info, 'поле навколо загону — рядок спокою є').toBeVisible();
  await page.locator('#bfit').tap();
  await expect(page.locator('#bfit')).toHaveAttribute('aria-pressed', 'true');
  await expect(info).not.toHaveText('');
  await expect(info, '«Усе поле» — мапу рядок спокою не накриває').toBeHidden();
  await page.locator('#btn-snap').tap();
  await expect(info, 'підказка зведеного пострілу лишається').toBeVisible();
  await context.close();
});

test('Т.703: «Авто» — поле їде до дії; посунув пальцем — до кінця ходу стоїть', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').tap();
  await page.locator('#btn-start-scenarios').tap();
  await page.locator('.scenario-item[data-scenario="kinds"]').tap();
  await page.locator('#ops button.mission').first().dispatchEvent('click');
  await page.locator('#btn-deploy').tap();
  await expect(page.locator('body')).toHaveClass(/battle-full/);
  // звичайний вигляд телефона боком: кнопка назад — остання плитка дій, усі плитки у вікні й ≥ 44 px
  await page.locator('#btn-bfull').tap();
  await expect(page.locator('body')).not.toHaveClass(/battle-full/);
  const tiles = await page.locator('#btoolbar > button:visible').evaluateAll((all) =>
    all.map((b) => {
      const r = b.getBoundingClientRect();
      return { id: b.id, ok: r.height >= 44 && r.width >= 44 && r.top >= 0 && r.bottom <= innerHeight };
    })
  );
  expect(tiles.at(-1)?.id).toBe('btn-bfull');
  expect(tiles.filter((x) => !x.ok)).toEqual([]);
  // #1209: на восьми рядах значок — між ціною «N AP» і літерою клавіші, а не на них
  await expect(page.locator('#btoolbar')).toHaveClass(/tb-15/);
  const covered = await page.locator('#btoolbar > button:visible').evaluateAll((all) =>
    all.flatMap((b) => {
      const icon = b.querySelector('svg.tb-icon');
      if (!icon) return [];
      const css = getComputedStyle(icon);
      const r = icon.getBoundingClientRect();
      const [w, h] = [r.width - 2 * parseFloat(css.paddingLeft), r.height - parseFloat(css.paddingTop)];
      const side = Math.min(w, h); // малюнок значка — квадрат посередині рамки svg
      const left = r.left + r.width / 2 - side / 2;
      return (
        [...b.querySelectorAll('.tb-ap')]
          .map((a) => a.getBoundingClientRect())
          // ціна — у кутку чи поруч зі значком (ADR-0378), але не на ньому
          .filter((a) => a.right > left + 0.5 && a.left < left + side - 0.5 && a.bottom > r.top && a.top < r.bottom)
          .map((a) => `${b.id}: ціна до ${a.right}, значок від ${left}`)
      );
    })
  );
  expect(covered).toEqual([]);
  await page.locator('#btn-bfull').tap();
  await expect(page.locator('body')).toHaveClass(/battle-full/);
  // на весь екран і з 15-ю плиткою («Заряд», клас tb-15) значок лишається посередині плитки
  const shifted = await page.locator('#btoolbar').evaluate((bar) => {
    const had = bar.classList.contains('tb-15');
    bar.classList.add('tb-15');
    const middle = (e: Element): number => e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2;
    const off = [...bar.querySelectorAll('button')]
      .filter((b) => b.offsetParent !== null && b.querySelector('svg.tb-icon'))
      .map((b) => Math.abs(middle(b.querySelector('svg.tb-icon')!) - middle(b)));
    if (!had) bar.classList.remove('tb-15');
    return { tiles: off.length, max: Math.max(...off) };
  });
  expect(shifted.tiles).toBeGreaterThan(5);
  expect(shifted.max).toBeLessThanOrEqual(1);
  // вид і номер ходу щокадру: номер — з плашки стрічки
  await page.evaluate(() => {
    const seen: [string, string][] = [];
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const frame = (): void => {
      const turn = /\d+/.exec(document.getElementById('bctx-move')!.textContent)?.[0] ?? '';
      seen.push([turn, document.getElementById('battle')!.dataset.view!]);
      requestAnimationFrame(frame);
    };
    frame();
  });
  const views = (turn: string): Promise<string[]> =>
    page.evaluate(
      (t) => [...new Set((window as unknown as { __seen: [string, string][] }).__seen.filter((x) => x[0] === t).map((x) => x[1]))],
      turn
    );
  const cdp = await context.newCDPSession(page);
  // далеко від загону: без тримання перша ж дія «Авто» повела б поле назад
  for (let i = 0; i < 4; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 600, y: 120 }] });
    for (const k of [40, 90, 150])
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 600 - 2 * k, y: 120 + k }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const held = await page.locator('#battle').getAttribute('data-view');
  await page.evaluate(() => ((window as unknown as { __seen: unknown[] }).__seen.length = 0));
  await page.locator('#btn-auto-battle').tap();
  await expect.poll(async () => (await views('2')).length + (await views('3')).length, { timeout: 60_000 }).toBeGreaterThan(1);
  expect(await views('1'), 'хід, у якому поле посунули, — стоїть').toEqual([held]);
  await context.close();
});

// п81.3 (ADR-0365 п. 12–13; рішення власника «Б. Малі телефони»): малий портрет на дотику відкриває бій на весь екран
const enter = async (page: Page, lang = 'uk'): Promise<void> => {
  await page.goto(`./?lang=${lang}`);
  if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="kinds"]').click();
  await page.locator('#ops button.mission').first().dispatchEvent('click');
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
};
const quiet = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
};
// кнопки, плитки й картки за вікном чи менші за 44 px і прокрутка сторінки
const outside = (page: Page): Promise<{ bad: string[]; page: number; tiles: number }> =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card, #btoolbar button, #bctx > *, #bfit')].filter((e) =>
      e.checkVisibility()
    );
    const bad = all.filter((e) => {
      const r = e.getBoundingClientRect();
      const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      return !inside || (e.tagName === 'BUTTON' && Math.min(r.width, r.height) < 44);
    });
    const de = document.documentElement;
    return {
      bad: bad.map((e) => e.id || e.dataset.unit || e.className),
      page: de.scrollHeight - de.clientHeight,
      tiles: all.filter((e) => e.closest('#btoolbar') !== null).length,
    };
  });

for (const [width, height, touch, full] of [
  [320, 568, true, true],
  [375, 667, true, true],
  [440, 800, true, true],
  [440, 830, true, true], // ADR-0368 п. 53 (#1318): поріг 830 px
  [440, 831, true, false],
  [375, 667, false, false], // з мишею — звичайний, як до ADR-0365
] as const) {
  test(`п81.3: типовий вигляд бою в портреті — ${width} × ${height}${touch ? '' : ', миша'}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const page = await context.newPage();
    await quiet(page);
    const body = page.locator('body');
    for (const lang of full ? ['uk', 'en', 'de'] : ['uk']) {
      await enter(page, lang);
      if (!full) {
        await expect(body, 'типово — звичайний вигляд').not.toHaveClass(/battle-full/);
        continue;
      }
      await expect(body, `${lang}: типово — на весь екран`).toHaveClass(/battle-full/);
      const m = await outside(page);
      expect(m.tiles, `${lang}: плитки дій є`).toBeGreaterThanOrEqual(10);
      expect({ bad: m.bad, page: m.page }, `${lang}: усе у вікні, сторінка не гортається`).toEqual({ bad: [], page: 0 });
    }
    // вибір гравця переважає в обидва боки й діє в наступному бою
    await page.locator('#btn-bfull').click();
    const chosen = full ? expect(body).not : expect(body);
    await chosen.toHaveClass(/battle-full/);
    await enter(page);
    await chosen.toHaveClass(/battle-full/);
    await page.locator('#btn-bfull').click();
    await enter(page);
    await (full ? expect(body) : expect(body).not).toHaveClass(/battle-full/);
    await context.close();
  });
}

test('п81.3: висота вікна посеред бою вигляду не перемикає, поворот — перемикає', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await quiet(page);
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.fullBattleLow', '0')); // боком — звичайний: поворот видно
  const body = page.locator('body');
  const resize = async (width: number, height: number): Promise<void> => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  await enter(page);
  await expect(body).toHaveClass(/battle-full/);
  await resize(375, 844); // панелі браузера сховались
  await expect(body, 'вікно стало вищим за 830 px').toHaveClass(/battle-full/);
  await resize(375, 667);
  await resize(667, 375);
  await expect(body, 'боком — свій вибір').not.toHaveClass(/battle-full/);
  await resize(375, 667);
  await expect(body, 'поворот у малий портрет').toHaveClass(/battle-full/);
  expect((await outside(page)).bad).toEqual([]);
  await resize(844, 390);
  await resize(390, 844);
  await expect(body, 'поворот у портрет високого телефона').not.toHaveClass(/battle-full/);
  await resize(390, 760);
  await expect(body, 'вікно стало нижчим за 830 px').not.toHaveClass(/battle-full/);
  await context.close();
});

// #1302: панель бою була на висоту вікна під липкою шапкою — сторінка гортала порожній низ (120 px на 834 × 1194)
for (const [width, height] of [
  [834, 1194],
  [768, 1024],
  [744, 1133],
] as const) {
  test(`п81.3: бій на iPad у портреті не гортається — ${width} × ${height}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await quiet(page);
    for (const lang of ['uk', 'en', 'de']) {
      await enter(page, lang);
      await expect(page.locator('body')).not.toHaveClass(/battle-full/);
      const m = await outside(page);
      expect({ bad: m.bad, page: m.page }, lang).toEqual({ bad: [], page: 0 });
      // панель — до низу вікна (поле сторінки 16 px), а не до кінця тексту
      const low = await page.locator('#battle-panel').evaluate((e) => innerHeight - e.getBoundingClientRect().bottom);
      expect(low, `${lang}: низ панелі`).toBeCloseTo(16, 0);
    }
    await context.close();
  });
}

// #1039: вміст вищий за вікно (низьке вікно iPad поруч з іншим; на 768 × 780 «щільні панелі» вже вміщаються, ADR-0377 п. 9) — коротша підказка не вкорочує сторінку, прогорнуте поле стоїть під пальцем
test('п81.3: iPad у низькому вікні — поле на місці, коли підказка коротшає', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 660 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await quiet(page);
  await enter(page);
  const at = (): Promise<{ field: number; scroll: number; text: number }> =>
    page.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById('binfo')!);
      return {
        field: document.getElementById('battle')!.getBoundingClientRect().top,
        scroll: scrollY,
        text: r.getBoundingClientRect().height, // висота самих рядків, а не блока
      };
    });
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const before = await at();
  expect(before.scroll, 'сторінка гортається').toBeGreaterThan(17);
  await page.locator('#bsquad .sq-card').first().dispatchEvent('click'); // картка — під шапкою
  await expect.poll(async () => (await at()).text, { message: 'підказка коротша на рядок' }).toBeLessThan(before.text - 10);
  const after = await at();
  expect(after.field, 'верх поля').toBeCloseTo(before.field, 0);
  await context.close();
});
