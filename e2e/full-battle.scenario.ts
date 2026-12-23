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
          return !inside || !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        })
        .map((e) => e.id || e.dataset.unit);
    });
    expect(bad, 'за вікном, під рядком стану чи накриті').toEqual([]);

    // палець тягне поле: перший і останній ряди клітинок виходять з-під панелей
    const mid = { x: width / 2, y: height / 2 };
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }): Promise<unknown> =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p === undefined ? [] : [p] });
    for (const [dir, cell] of [
      [1, [0, 0]],
      [-1, [19, 19]],
    ] as const) {
      for (let i = 0; i < 6; i++) {
        await touch('touchStart', { x: mid.x - dir * 150, y: mid.y - dir * 150 });
        for (const k of [-75, 0, 75, 150]) await touch('touchMove', { x: mid.x + dir * k, y: mid.y + dir * k });
        await touch('touchEnd');
      }
      expect(await onField(page, await cellPoint(page, cell[0], cell[1])), `крайня клітинка ${cell.join(',')} — поза панелями`).toBe(true);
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
