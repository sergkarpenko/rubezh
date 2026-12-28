// e2e/tutorial.scenario.ts — п41.7 (Т.413, ADR-0279): гейти навчання Фази 41, яких не було в acceptance.scenario.ts
// (там — порядок порад 4 → 1 → 2 і «Пропустити» на картці «Хід», геометрія карток на 390 × 844, 956 × 440, 834 × 1194,
// 1133 × 744 і 1366 × 768, пораду 4 над картиною бази):
// - кожна порада Яреми — один раз: журнал показаних карток за партію, зі збереженням і завантаженням посередині;
// - тумблер «Навчання» (вимкнений до старту і вимкнений у «Налаштуваннях» посеред партії) — жодної картки;
// - «Пропустити навчання» на пораді — картки більше немає ні в цій партії, ні після збереження й завантаження;
// - Т.765: на вкладках картка внизу не закриває «Запустити місію» назавжди — сторінка гортається далі на її висоту;
// - #1307: поворот iPad туди й назад — картка внизу стоїть над смугою вкладок, а не на ній;
// - вузькі вікна 320 × 568 і 568 × 320 пальцем: порада 4 і порада 1 у вікні, не на кнопках часу, кнопки ≥ 44 px.
// Гру не змінює.
import { expect, test, type Page } from '@playwright/test';

const SEED = 42;
const MAX_TICKS = 400; // зонд над містом — за дві доби (TICKS_PER_DAY у acceptance.scenario.ts)

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Нова партія з сідом; сюжетні картки вимкнено (вони не про навчання). `tutorial` — стан тумблера до старту.
async function newParty(page: Page, tutorial: 'on' | 'off', touch: boolean): Promise<void> {
  await page.addInitScript((tutorial) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', tutorial);
  }, tutorial);
  await page.goto('./');
  const tap = (l: ReturnType<Page['locator']>) => (touch ? l.tap() : l.click());
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await tap(helpClose);
  await tap(page.locator('#btn-start-new'));
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill(String(SEED));
  await tap(page.locator('#btn-new-game-start'));
  await expect(page.locator('#geo-panel')).toBeVisible();
  // журнал показаних карток: кожна зміна ключа картки — рядок (скидається лише новою сторінкою, не завантаженням)
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __tutLog: string[] }).__tutLog = log;
    const card = document.getElementById('tut-card')!;
    let last: string | null = null;
    const push = (): void => {
      const k = card.dataset.tut;
      if (k === undefined || card.classList.contains('hidden')) {
        last = null; // картку сховано — повторний показ того самого ключа теж запишеться
        return;
      }
      if (last !== k) log.push(k);
      last = k;
    };
    new MutationObserver(push).observe(card, { attributes: true, childList: true });
    push();
  });
}

const tutLog = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as unknown as { __tutLog: string[] }).__tutLog]);
const cardKey = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const c = document.getElementById('tut-card')!;
    return c.classList.contains('hidden') || c.getBoundingClientRect().height === 0 ? null : (c.dataset.tut ?? null);
  });

// Тіки (без пальця — картка може накривати кнопку) до першої картки поради чи кінця ліміту; повертає ключ картки або null.
async function tickUntilCard(page: Page, limit = MAX_TICKS): Promise<string | null> {
  for (let i = 0; i < limit; i++) {
    const k = await cardKey(page);
    if (k !== null) return k;
    await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
  }
  return cardKey(page);
}

const closeCard = (page: Page): Promise<void> => page.evaluate(() => (document.getElementById('btn-tut-ok') as HTMLButtonElement).click());

async function saveSlot1(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
  });
  await page.evaluate(() => document.getElementById('btn-save-close')?.click());
}

async function loadSlot1(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  });
  await expect(page.locator('#save-dialog')).toBeHidden();
}

test('п41.7: кожна порада Яреми — один раз, і після збереження та завантаження', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await newParty(page, 'on', false);
  expect(await cardKey(page), 'перша картка партії — порада 4').toBe('tut-adv-lab');
  await closeCard(page);
  expect(await cardKey(page)).toBeNull();
  expect(await tickUntilCard(page), 'зонд летить — картка «Зонд»').toBe('tut-geo');
  await closeCard(page);
  expect(await tickUntilCard(page, 60), 'за «Зондом» — порада 1').toBe('tut-adv-probe');
  await closeCard(page);
  await saveSlot1(page);
  // повторне завантаження того самого збереження: показані ключі — у `Party.hints`, порад 4 і 1 вдруге немає
  await loadSlot1(page);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // кадри без тіків
  expect(await cardKey(page), 'після завантаження показані поради не повертаються').toBeNull();
  expect(await tickUntilCard(page), 'далі — порада 2 (зонд сів)').toBe('tut-adv-landing');
  await closeCard(page);
  // ще кілька тіків: жодна з показаних порад не з'являється вдруге
  for (let i = 0; i < 30; i++) await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
  expect([null, 'tut-adv-day'], 'порада 2 не повернулась').toContain(await cardKey(page));
  const log = await tutLog(page);
  expect(log.slice(0, 4), 'порядок карток').toEqual(['tut-adv-lab', 'tut-geo', 'tut-adv-probe', 'tut-adv-landing']);
  expect(new Set(log).size, 'кожна картка — один раз: ' + log.join(', ')).toBe(log.length); // далі може бути порада 5 (доба 2)
  expect(errors).toEqual([]);
});

test('п41.7: тумблер «Навчання» вимкнено до старту — жодної картки за дві доби', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await newParty(page, 'off', false);
  expect(await tickUntilCard(page), 'навчання вимкнено — картки немає ні на старті, ні після посадки зонда').toBeNull();
  await expect(page.locator('#ops button.mission').first(), 'зонд сів — тіків дійшло до посадки').toBeVisible();
  expect(await tutLog(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('п41.7: тумблер «Навчання» вимкнено в «Налаштуваннях» посеред партії — картка зникає й більше не з’являється', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await newParty(page, 'on', false);
  expect(await cardKey(page)).toBe('tut-adv-lab');
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-settings').click();
  await expect(page.locator('#settings-tutorial')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#settings-tutorial').click();
  await expect(page.locator('#settings-tutorial')).toHaveAttribute('aria-checked', 'false');
  await page.locator('#settings-close').click();
  await expect(page.locator('#settings-dialog')).toBeHidden();
  expect(await cardKey(page), 'вимкнення тумблера ховає показану пораду').toBeNull();
  expect(await tickUntilCard(page), 'і поради 1 та 2 не з’являються').toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('rubezh.settings.tutorial'))).toBe('off');
  expect(await tutLog(page)).toEqual(['tut-adv-lab']);
  expect(errors).toEqual([]);
});

test('п41.7: «Пропустити навчання» на пораді — карток більше немає, і після збереження та завантаження', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await newParty(page, 'on', false);
  expect(await cardKey(page)).toBe('tut-adv-lab');
  await expect(page.locator('#btn-tut-skip')).toHaveText('Пропустити навчання');
  await page.locator('#btn-tut-skip').click();
  expect(await cardKey(page)).toBeNull();
  expect(await tickUntilCard(page), 'після «Пропустити» поради 1 і 2 не показують').toBeNull();
  await saveSlot1(page);
  await loadSlot1(page);
  expect(await tickUntilCard(page, 60), 'після завантаження пропущені поради не повертаються').toBeNull();
  expect(await tutLog(page)).toEqual(['tut-adv-lab']);
  expect(errors).toEqual([]);
});

// Вузькі вікна: порада — у вікні, не на кнопках часу, кнопки картки — ціль дотику 44 px, «Зрозуміло» закриває
for (const win of [
  { width: 320, height: 568 },
  { width: 568, height: 320 },
]) {
  test(`п41.7: порада Яреми у вузькому вікні ${win.width} × ${win.height}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: win, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = watchErrors(page);
    try {
      await newParty(page, 'on', true);
      const geometry = (): Promise<{
        card: number[];
        time: number[][];
        buttons: number[][];
        portrait: number[] | null;
      }> =>
        page.evaluate(() => {
          const rect = (e: Element): number[] => {
            const r = e.getBoundingClientRect();
            return [r.left, r.top, r.right, r.bottom];
          };
          const card = document.getElementById('tut-card')!;
          return {
            card: rect(card),
            time: ['btn-tick', 'btn-event', 'btn-day', 'btn-menu']
              .map((id) => document.getElementById(id))
              .filter((b) => b !== null && b.getBoundingClientRect().height > 0)
              .map((b) => rect(b!)),
            buttons: [...card.querySelectorAll('button')].map((b) => [b.getBoundingClientRect().width, b.getBoundingClientRect().height]),
            portrait: ((p) => (p === null ? null : rect(p)))(card.querySelector('.story-face')),
          };
        });
      const expectPlaced = async (label: string): Promise<void> => {
        const g = await geometry();
        expect(g.time.length, `${label}: кнопки часу й «Меню» у вікні`).toBeGreaterThanOrEqual(3);
        const [l, t, r, b] = g.card;
        expect(l, `${label}: картка не лівіше за вікно`).toBeGreaterThanOrEqual(0);
        expect(t, `${label}: картка не вище за вікно`).toBeGreaterThanOrEqual(0);
        expect(r, `${label}: картка не правіше за вікно`).toBeLessThanOrEqual(win.width);
        expect(b, `${label}: картка не нижче за вікно`).toBeLessThanOrEqual(win.height);
        for (const [tl, tt, tr, tb] of g.time) {
          expect(
            Math.min(r, tr) - Math.max(l, tl) <= 0 || Math.min(b, tb) - Math.max(t, tt) <= 0,
            `${label}: картка на кнопці часу чи «Меню»`
          ).toBe(true);
        }
        expect(g.buttons.length, `${label}: дві кнопки картки`).toBe(2);
        for (const [w, h] of g.buttons) expect(Math.min(w, h), `${label}: ціль дотику кнопки картки`).toBeGreaterThanOrEqual(44);
        expect(g.portrait, `${label}: портрет Куратора`).not.toBeNull();
        const [pl, pt, pr, pb] = g.portrait!;
        expect(pl >= l && pt >= t && pr <= r && pb <= b, `${label}: портрет у картці`).toBe(true);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
          `${label}: сторінка не гортається вбік`
        ).toBe(true);
      };
      expect(await cardKey(page)).toBe('tut-adv-lab');
      await expect(page.locator('#tut-title')).toHaveText('Порада');
      await expectPlaced('порада 4');
      await page.locator('#btn-tut-ok').tap();
      expect(await cardKey(page)).toBeNull();
      const map = page.locator('#geo-tab-map');
      if (await map.isVisible()) await map.tap();
      expect(await tickUntilCard(page), 'картка «Зонд»').toBe('tut-geo');
      await page.locator('#btn-tut-ok').tap();
      expect(await tickUntilCard(page, 60), 'за «Зондом» — порада 1').toBe('tut-adv-probe');
      await expectPlaced('порада 1');
      await page.locator('#btn-tut-skip').tap();
      expect(await cardKey(page), '«Пропустити навчання» закриває пораду').toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

// Т.765 (ADR-0364 п. 9): «Мапа» без «Ангара» на високому телефоні вміщується майже вся, і картка внизу стояла на «Запустити
// місію», а гортати було нікуди. Тепер під вмістом є місце на її висоту: донизу — і кнопка вся над карткою; закрито — місця немає
for (const win of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 568, height: 320 },
  { width: 844, height: 390 },
]) {
  for (const lang of ['uk', 'de']) {
    test.describe(`п80.3: навчання на «Мапі» — ${win.width} × ${win.height}, ${lang}`, () => {
      test.use({ viewport: win, hasTouch: true, isMobile: true });
      test(`п80.3: з карткою навчання «Запустити місію» доступна (${win.width} × ${win.height}, ${lang})`, async ({ page }) => {
        const errors = watchErrors(page);
        await page.addInitScript((l) => localStorage.setItem('rubezh.settings.lang', l), lang);
        await newParty(page, 'on', true);
        const mission = page.locator('#ops button.mission').first();
        for (let i = 0; i < MAX_TICKS && (await mission.count()) === 0; i++)
          await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
        await page.locator('#geo-tab-map').tap();
        expect(await cardKey(page), 'картку навчання не закрито').not.toBeNull();
        await page.evaluate(async () => {
          scrollTo(0, document.documentElement.scrollHeight);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        });
        const over = await mission.evaluate((b) => {
          const r = b.getBoundingClientRect();
          const at = (x: number, y: number): boolean => b.contains(document.elementFromPoint(x, y));
          const [l, t, right, bottom] = [r.left + 6, r.top + 6, r.right - 6, r.bottom - 6];
          return [at(l, t), at(right, t), at(l, bottom), at(right, bottom)]; // усі кути: в альбомі картка накривала лівий край
        });
        expect(over, 'кнопка — над карткою й смугою вкладок, уся під пальцем').toEqual([true, true, true, true]);
        while ((await cardKey(page)) !== null) await closeCard(page);
        expect(await page.evaluate(() => document.body.style.getPropertyValue('--tut-room')), 'без картки місця немає').toBe('');
        expect(errors).toEqual([]);
      });
    });
  }
}

// #1307: `resize` приходить раніше, ніж компоновка вкладок (медіазапит до 1100 px): картка бралася за старою і до першого
// тапу накривала «Загін»
test.describe('#1307: поворот iPad із карткою навчання', () => {
  const land = { width: 1194, height: 834 };
  test.use({ viewport: land, hasTouch: true, isMobile: true });
  test('#1307: після повороту картка — над смугою вкладок, після другого — знову внизу вікна', async ({ page }) => {
    const errors = watchErrors(page);
    await newParty(page, 'on', true);
    expect(await cardKey(page), 'картка навчання на екрані').not.toBeNull();
    // кадр після повороту; проміжок від низу картки до смуги вкладок чи, без неї, до низу вікна — вісім пікселів (story.css)
    const gap = (): Promise<{ bar: number; gap: number }> =>
      page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const bar = document.getElementById('geo-tabs')!.getBoundingClientRect();
        const card = document.getElementById('tut-card')!.getBoundingClientRect();
        return { bar: bar.height, gap: (bar.height > 0 ? bar.top : window.innerHeight) - card.bottom };
      });
    const before = await gap();
    expect(before.bar, 'в альбомі смуги немає').toBe(0);
    expect(before.gap, 'в альбомі — картка внизу вікна').toBeCloseTo(8, 0);
    await page.setViewportSize({ width: 834, height: 1194 });
    await expect(page.locator('#geo-tabs')).toBeVisible();
    const after = await gap();
    expect(after.bar, 'у портреті смуга — ціль дотику').toBeGreaterThanOrEqual(44);
    expect(after.gap, 'у портреті — картка над смугою').toBeCloseTo(8, 0);
    await page.setViewportSize(land);
    await expect(page.locator('#geo-tabs')).toBeHidden();
    expect((await gap()).gap, 'назад в альбом — картка знову внизу вікна').toBeCloseTo(8, 0);
    expect(errors).toEqual([]);
  });
});
