// e2e/toggle-tiles.scenario.ts
// п45.5 (Т.446, ADR-0285): гейти на поведінку плиток фази 45, яких не покрито кроками п45.2–п45.4 (розміри, ряди й
// відсутність прокрутки — в item-pics, album, phone-gates, acceptance):
// - ростер «Загону»: плитка-перемикач видає й знімає предмет (aria-pressed, «✓» ↔ «×N», підпис для читача екрана);
//   вимкнена плитка без предмета на складі несе причину в aria-label (урок Т.443);
// - «Алхімічна»: рецепти плитками — обрання перемикає опис і «Зварити» (лише обраний), підпис плитки з ціною;
//   без кредитів причина — і в aria-label плитки, і під «Зварити».
import { expect, test, type Page } from '@playwright/test';

type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

async function newGame(page: Page): Promise<void> {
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
}

// Сейв правиться між «Зберегти» і «Завантажити» (як в item-pics.scenario.ts)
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

test.use({ viewport: { width: 1366, height: 768 } });

test('п45.2: плитка ростера видає й знімає предмет, причина вимкненої — в aria-label', async ({ page }) => {
  const errors = watchErrors(page);
  await newGame(page);
  await editSave(page, (raw) => {
    for (const id of Object.keys(raw.state.workshop.store)) raw.state.workshop.store[id] = 3;
    raw.state.workshop.store['jammer'] = 0; // одного предмета на складі немає
  });
  const row = page.locator('#roster .eq-row').filter({ visible: true }); // ADR-0364: плитки — у картці обраного
  await expect(row).toHaveCount(1);
  const picks = page.locator('#roster-grid > button');
  await expect(picks.first(), 'на вході обрано першого боєготового, якому є що видати').toHaveAttribute('aria-pressed', 'true');
  // вимкнена плитка — причина і в підписі для читача екрана, і в підказці
  const empty = row.locator('button.itm-tile[id$="-jammer"][disabled][aria-label*="немає на складі"]');
  await expect(empty).toHaveCount(1);
  await expect(empty).toHaveText('');
  await expect(empty).toHaveAttribute('title', /немає на складі/);
  await expect(empty).toHaveAttribute('aria-pressed', 'false');
  // доступна плитка: «×3» → «✓» (видано) → «×3» (знято)
  const tile = row.locator('button.itm-tile:not([disabled])').first();
  const id = (await tile.getAttribute('id'))!;
  const one = page.locator('#' + id);
  await expect(one).toHaveText('×3');
  await expect(one).toHaveAttribute('aria-pressed', 'false');
  await expect(one).toHaveAttribute('aria-label', /видати, на складі 3$/);
  await one.click();
  await expect(one).toHaveText('✓');
  await expect(one).toHaveAttribute('aria-pressed', 'true');
  await expect(one).toHaveAttribute('aria-label', /при бійцеві, зняти на склад$/);
  await expect(one).toHaveAttribute('title', /^Зняти/);
  // склад зменшився: та сама плитка в другого бійця показує «×2»
  const nth = await row.locator('button.itm-tile').evaluateAll((l, x) => l.findIndex((b) => b.id === x), id);
  await picks.nth(1).click();
  await expect(one).toBeHidden();
  await expect(row.locator('button.itm-tile').nth(nth)).toHaveText('×2');
  await picks.first().click();
  await one.click();
  await expect(one).toHaveText('×3');
  await expect(one).toHaveAttribute('aria-pressed', 'false');
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

test('п45.3: рецепти «Алхімічної» — обрання перемикає опис, причина без кредитів — в aria-label', async ({ page }) => {
  const errors = watchErrors(page);
  await newGame(page);
  await editSave(page, (raw) => {
    raw.state.econ.money = 5000;
    raw.state.base.places[2] = { kind: 'alchemy', level: 2 };
    // алхімік і трофеї — щоб без кредитів «Зварити» блокували саме кредити (brewBlockReason перевіряє їх останніми)
    raw.state.research.scientists = [{ id: 'в2', name: 'Остап', spec: 'alchemist', done: 5 }];
    raw.state.research.hired = 1;
    raw.state.research.trophies = { demon: 9, hound: 4, golem: 2, eye: 2, champion: 1 };
  });
  await page.locator('#geo-view-base').click();
  await page.locator('#bv-place-2').click();
  await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'alchemy');
  const tiles = page.locator('#bv-card [id^="rc-brw-"]');
  const n = await tiles.count();
  expect(n, 'рецепти плитками').toBeGreaterThanOrEqual(2);
  // підпис плитки — назва і ціна; рівно одна плитка обрана, опис — один і лише обраного
  for (let i = 0; i < n; i++) await expect(tiles.nth(i)).toHaveAttribute('aria-label', / кр\./);
  await expect(page.locator('#bv-card [id^="rc-brw-"][aria-pressed="true"]')).toHaveCount(1);
  await expect(page.locator('#brew-detail')).toHaveCount(1);
  for (const i of [n - 1, 0]) {
    const t = tiles.nth(i);
    await t.click();
    await expect(t).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#bv-card [id^="rc-brw-"][aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator('#brew-detail b').first()).toHaveText((await t.getAttribute('title'))!);
    await expect(page.locator('#brew-detail button.research')).toHaveCount(1);
  }
  // контроль: з кредитами «Стимулятор» вариться — без причини в підписі
  await expect(page.locator('#rc-brw-stim')).not.toHaveAttribute('aria-label', / — /);
  await page.locator('#rc-brw-stim').click();
  await expect(page.locator('#btn-brew-stim')).toBeEnabled();
  // без кредитів: причина — в aria-label кожної плитки й під «Зварити»
  await page.locator('#bv-close').click();
  await editSave(page, (raw) => {
    raw.state.econ.money = 0;
  });
  await page.locator('#geo-view-base').click();
  await page.locator('#bv-place-2').click();
  const poor = page.locator('#bv-card [id^="rc-brw-"]');
  await expect(poor.first()).toBeVisible();
  for (let i = 0; i < (await poor.count()); i++) await expect(poor.nth(i)).toHaveAttribute('aria-label', / кр\. — Недостатньо кредитів/);
  await expect(page.locator('#brew-detail button.research')).toBeDisabled();
  await expect(page.locator('#brew-detail .btn-why')).toHaveText(/^Недостатньо кредитів \(ціна \d+\)$/);
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// #1097 (п66.3, Т.640): німецькою на iPad в альбомі (1194 × 834, дотик) рецепти «Алхімічної» — в один ряд (сітка
// auto-fill 70 px давала три й переносила четвертий)
test.describe('#1097: рецепти «Алхімічної» в один ряд — de, 1194 × 834', () => {
  test.use({ viewport: { width: 1194, height: 834 }, hasTouch: true });
  test('чотири плитки рецептів — на одній висоті', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.lang', 'de'));
    await newGame(page);
    await editSave(page, (raw) => {
      raw.state.base.places[2] = { kind: 'alchemy', level: 2 };
    });
    await page.locator('#geo-view-base').click();
    await page.locator('#bv-place-2').click();
    await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'alchemy');
    await expect(page.locator('#bv-card')).toContainText('Rezepte');
    const tops = await page.locator('#bv-card [id^="rc-brw-"]').evaluateAll((l) => l.map((b) => Math.round(b.getBoundingClientRect().top)));
    expect(tops.length, 'рецепти плитками').toBeGreaterThanOrEqual(4);
    expect(new Set(tops).size, 'рецепти в один ряд: ' + tops.join(', ')).toBe(1);
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});
