// e2e/icons-ui.scenario.ts
// п47.6 (Т.462, ADR-0287): гейти на значки Фази 47 у справжньому браузері. Уже покрито раніше й не дублюється:
// п47.2 (Лаб з протоколом без прокрутки на 568 × 320) і «Клавіші» на дотику — e2e/album.scenario.ts; тексти й
// aria-label — vitest. Тут: (п47.4) «Клавіші» на мишці — 16 клавіш зі значками і без слів на екрані, описи пресетів
// значками без переносу множника, підсумок кампанії чотирма плитками; (п47.5) ростер — значки ролей і смужка
// досвіду, «Лабораторія» — штат значками, «Збереження» — слот значками; сторінка не гортається вбік.
import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { width: 1366, height: 768, touch: false },
  { width: 375, height: 667, touch: true },
  { width: 568, height: 320, touch: true },
] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

async function boot(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
}

async function newGame(page: Page): Promise<void> {
  await boot(page);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function editSave(page: Page, edit: (raw: Raw) => void): Promise<void> {
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  edit(raw);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
}

const noXScroll = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const vp of VIEWPORTS) {
  const label = `${vp.width} × ${vp.height}`;
  test.describe(`п47.6: значки Фази 47 — ${label}`, () => {
    test.use({ hasTouch: vp.touch, isMobile: vp.touch, viewport: { width: vp.width, height: vp.height } });

    test(`п47.4: «Клавіші» на мишці, описи пресетів значками — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await boot(page);
      await expect(page.locator('#help-screen .help-box')).toBeVisible();
      await page.locator('#btn-help-tab-battle').click();
      const keys = page.locator('#help-battle .help-keys');
      if (!vp.touch) {
        await expect(keys).toBeVisible();
        await expect(keys.locator('.help-key')).toHaveCount(16);
        await expect(keys.locator('.help-key kbd')).toHaveCount(16);
        await expect(keys.locator('.help-key svg.help-key-icon')).toHaveCount(16);
        await expect(keys.locator('.help-key').first()).toHaveAttribute('title', 'швидкий');
        // слова дій — лише у title/aria-label, на екрані тільки клавіші й значки
        const shown = await keys.innerText();
        for (const word of [
          'швидкий',
          'прицільний',
          'черга',
          'дозор',
          'гель',
          'граната',
          'стимулятор',
          'шашка',
          'глушник',
          'евакуація',
          'заряд',
          'скасувати',
        ])
          expect(shown, `слово «${word}» не на екрані`).not.toContain(word);
      }
      await page.locator('#btn-help-close').click();
      await page.locator('#btn-start-new').click();
      const cards = page.locator('#new-game-dialog label:has(input[name="new-game-preset"])');
      await expect(cards).toHaveCount(3);
      for (const [i, chips] of [
        [0, true],
        [1, false],
        [2, true],
      ] as const) {
        const desc = cards.nth(i).locator('.preset-desc');
        if (chips) {
          const c = desc.locator('.preset-chip');
          expect(await c.count(), `${label}: значки пресету ${i}`).toBeGreaterThanOrEqual(3);
          await expect(c.locator('svg.preset-chip-icon')).toHaveCount(await c.count());
          // множник не переноситься: nowrap, один рядок і спільний верх
          const m = await c.evaluateAll((els) =>
            els.map((e) => ({
              ws: getComputedStyle(e).whiteSpace,
              lines: e.getClientRects().length,
              top: Math.round(e.getBoundingClientRect().top),
            }))
          );
          for (const x of m) {
            expect(x.ws, `${label}: white-space значка пресету`).toBe('nowrap');
            expect(x.lines, `${label}: значок пресету в один рядок`).toBe(1);
          }
          await expect(c.first()).toHaveAttribute('title', /×\d/);
        } else await expect(desc.locator('.preset-chip')).toHaveCount(0);
      }
      expect(await noXScroll(page), `${label}: прокрутка вбік у «Новій партії»`).toBeLessThanOrEqual(0);
      expect(errors, `${label}: помилки сторінки`).toEqual([]);
    });

    test(`п47.4: підсумок кампанії — чотири плитки зі значками — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      // поразка — той самий scoreTilesHtml; сама поразка (загроза, банкрутство) тут не відтворюється (vitest)
      await editSave(page, (raw) => {
        raw.state.campaign.status = 'перемога';
      });
      const id = 'campaign-score-lines';
      const tiles = page.locator(`#${id} .score-tile`);
      await expect(tiles, `${label}: перемога`).toHaveCount(4);
      await expect(tiles.locator('svg.score-tile-icon')).toHaveCount(4);
      const labels = await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
      expect(labels.map((l) => l.split(' ')[0])).toEqual(['зонди', 'місії', 'живі', 'кредити']);
      const box = await page
        .locator(`#${id}`)
        .evaluate((e) => ({ right: e.getBoundingClientRect().right, vw: document.documentElement.clientWidth }));
      expect(box.right, `${label}: плитки за правим краєм`).toBeLessThanOrEqual(box.vw);
      await expect(tiles.first()).toBeVisible();
      expect(errors, `${label}: помилки сторінки`).toEqual([]);
    });

    test(`п47.5: ростер, «Лабораторія» і «Збереження» значками — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      // ростер: у кожної картки смужка досвіду «досвід/поріг» і слово — в aria-label
      const roster = page.locator('#roster .soldier');
      await expect(roster.first()).toBeAttached();
      for (let i = 0; i < (await roster.count()); i++) {
        const xp = roster.nth(i).locator('.s-xp');
        await expect(xp.locator('.xp-bar')).toHaveCount(1);
        await expect(xp.locator('.xp-num')).toHaveText(/^\d+(\/\d+)?$/);
        expect(await xp.getAttribute('aria-label'), 'aria-label смужки досвіду').toMatch(/^досвід \d+/);
      }
      // «Лабораторія»: без штату — «протоколи стоять» значком паузи; штат і найм — значки з числами
      const lab = page.locator('#bv-place-0');
      await page.locator('#geo-tab-base, #geo-view-base').locator('visible=true').first().click();
      await lab.click();
      const card = page.locator('#bv-card').first();
      await expect(card).toBeVisible();
      const chips = card.locator('.rc-chips');
      expect(await chips.count(), `${label}: рядки штату й найму значками`).toBeGreaterThanOrEqual(2);
      await expect(card.locator('.rc-chip svg.rc-chip-icon').first()).toBeVisible();
      await expect(card.locator('.rc-chips[aria-label="немає — протоколи стоять"]')).toHaveCount(1);
      await expect(card.locator('.rc-chips[aria-label^="Вербувати · "]')).toHaveCount(1);
      await page.locator('#bv-close').click();
      // «Збереження»: слот після «Зберегти» — значки доби, сіду, кредитів, загону і дата
      await page.locator('#btn-menu').click();
      await page.locator('#btn-menu-save').click();
      await page.locator('#btn-save-1').click();
      const meta = page.locator('#slot-1.slot-chips');
      await expect(meta).toBeVisible();
      await expect(meta.locator('.slot-chip')).toHaveCount(5);
      await expect(meta.locator('svg.slot-chip-icon')).toHaveCount(4);
      expect(await meta.getAttribute('aria-label'), 'рядок слоту дослівно в aria-label').toMatch(/^Д\d+ \d\d:\d\d · сід .+ опер\. · /);
      expect(await noXScroll(page), `${label}: прокрутка вбік у «Збереженні»`).toBeLessThanOrEqual(0);
      expect(errors, `${label}: помилки сторінки`).toEqual([]);
    });

    // Т.577 (ADR-0311, рішення власника «А · схвалюю»): кнопки шапки — значки кодом без підпису, назва в aria-label;
    // на дотику — не менші за 44 × 44 (ADR-0201); у низькому альбомі телефона шапка — без рядка поради (130 → 82 px)
    test(`Т.577: кнопки шапки значками — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      const names: Record<string, string> = {
        'btn-tick': '+1 тік (30 хв)',
        'btn-event': 'До події',
        'btn-day': '+1 доба',
        'btn-log': 'Журнал',
        'btn-menu': 'Меню',
        'btn-help': 'Як грати: легенда, мета кампанії, керування',
      };
      for (const [id, name] of Object.entries(names)) {
        const btn = page.locator('#' + id);
        await expect(btn, id).toBeVisible();
        await expect(btn.locator(':scope > svg.btn-glyph'), id).toHaveCount(1);
        expect((await btn.innerText()).replace(/\d+\+?/, '').trim(), id + ': без підпису на екрані').toBe('');
        await expect(btn, id).toHaveAttribute('aria-label', new RegExp('^' + name.replace(/[()+?]/g, '\\$&')));
        const box = (await btn.boundingBox())!;
        if (vp.touch) {
          expect(box.width, id).toBeGreaterThanOrEqual(44);
          expect(box.height, id).toBeGreaterThanOrEqual(44);
        }
      }
      const top = await page.evaluate(() => Math.round(document.getElementById('topbar')!.getBoundingClientRect().height));
      if (vp.width === 568) expect(top, 'шапка 568 × 320').toBeLessThanOrEqual(90);
      if (vp.width === 1366) expect(top, 'шапка 1366 × 768 — один рядок').toBeLessThanOrEqual(60);
      expect(await noXScroll(page)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  });
}
