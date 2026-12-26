// e2e/pilots.scenario.ts
// п59.5 (Т.584, ADR-0314 п. 1–5, 17–19, EARS 3–5; ADR-0315): пілоти й бронеплити в справжньому браузері.
// Стан — нова партія (сід за замовчуванням), сейв правиться між «Зберегти» і «Завантажити» (як e2e/hangar.scenario.ts):
// - звання за збиті з сейва (Курсант 0 / 3 — у тесті сейва v8): 5 — Пілот ★ «5 / 8», 8 — Ас ★★ «8 / 15», 17 — Легенда ★★★ «збито 17» без «/ M», смуга
//   до звання — частка шляху від порогу поточного звання (ADR-0314 п. 19);
// - сейв v8 без пілотів (EARS 3): кожна машина — Курсант без збитих, позивний від сіду й id (№1 — як у нової партії,
//   три машини — три різні);
// - бронеплити (EARS 5, ADR-0315): «Встановити бронеплити» на цілій машині — HP 6/6, склад 0, кнопка «Зняти плити»;
//   «Зняти плити» — HP 4/4, склад 1; на пошкодженій — кнопка вимкнена з причиною.
// п68.3–п68.4 (Т.656–Т.657, ADR-0331): вибір навички, чипи й наставництво; гейти кнопок вибору пальцем — 4 вікна × uk / en / de.
import { expect, test, type Page } from '@playwright/test';
import { showFighter, showHangar } from './hangar-tab';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = { version: number; state: Record<string, any> };

// Нова партія → сейв у слот 1 → три машини (копії №1) з правкою → завантаження; повертає позивний пілота №1.
// п68.4: lang — мова гри (як у hangar.scenario.ts); без неї — мова браузера (uk-UA конфігу)
async function partyWith(page: Page, edit: (raw: Raw) => void, lang?: string): Promise<string> {
  await page.addInitScript((l) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    if (l !== undefined) localStorage.setItem('rubezh.settings.lang', l);
  }, lang);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  const f0 = raw.state.intercept.fighters[0];
  raw.state.intercept.fighters = [
    f0,
    { ...f0, id: 2, region: 'east', pilot: { ...f0.pilot } },
    { ...f0, id: 3, region: 'south', pilot: { ...f0.pilot } },
  ];
  const callsign = f0.pilot.callsign as string; // до правки: v8 прибирає pilot
  edit(raw);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
  await expect(page.locator('#fighter .fighter-card')).toHaveCount(3);
  return callsign;
}

test.use({ viewport: { width: 1366, height: 768 } });

test('п59.5: звання пілотів зі збитих — Пілот, Ас, Легенда; смуга до звання', async ({ page }) => {
  const errors = watchErrors(page);
  await partyWith(page, (raw) => {
    const fs = raw.state.intercept.fighters;
    fs[0].pilot.downed = 5;
    fs[1].pilot.downed = 8;
    fs[2].pilot.downed = 17;
  });
  await expect(page.locator('#fighter .fc-rank')).toHaveText(['Пілот · збито 5 / 8', 'Ас · збито 8 / 15', 'Легенда · збито 17']);
  await expect(page.locator('#fighter .fc-stars')).toHaveText(['★☆☆', '★★☆', '★★★']);
  expect(await page.locator('#fighter .fc-stars').evaluateAll((ss) => ss.map((x) => x.getAttribute('aria-label')))).toEqual([
    'Пілот',
    'Ас',
    'Легенда',
  ]);
  // смуга: Пілот 5 з 3→8 — 40 %, Ас на порозі 8 — 0 %, Легенда — повна
  const widths = await page.locator('#fighter .fc-xp i').evaluateAll((is) => is.map((i) => (i as HTMLElement).style.width));
  expect(widths).toEqual(['40%', '0%', '100%']);
  expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
});

test('п59.5: сейв v8 без пілотів — Курсанти без збитих, позивні як у нової партії', async ({ page }) => {
  const errors = watchErrors(page);
  const first = await partyWith(page, (raw) => {
    raw.version = 8;
    for (const f of raw.state.intercept.fighters) {
      delete f.pilot;
      delete f.armorPlates;
    }
  });
  await expect(page.locator('#fighter .fc-rank')).toHaveText(Array(3).fill('Курсант · збито 0 / 3'));
  // №1 — той самий позивний, що в нової партії (від сіду й id); копії №2 і №3 дістали свої — три різні
  const calls = await page.locator('#fighter .fc-call').allTextContents();
  expect(calls[0]).toBe('«' + first + '» ☆☆☆');
  expect(new Set(calls).size, 'три машини — три різні позивні').toBe(3);
  expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
});

test('п59.5: бронеплити — встановити на цілу машину (6/6), зняти назад на склад; пошкоджена — вимкнено', async ({ page }) => {
  const errors = watchErrors(page);
  await partyWith(page, (raw) => {
    raw.state.intercept.fighters[1].hp = 2;
    raw.state.workshop.store['armor-plates'] = 1;
  });
  const hp = (n: number): Promise<string> =>
    page.locator(`#fighter-card-${n} .fc-hp`).evaluate((h) => h.querySelectorAll('s.on').length + '/' + h.children.length);
  await expect(page.locator('#fighter-card-2 #btn-plates-install-2')).toBeDisabled(); // ADR-0315: лише на цілій
  await expect(page.locator('#fighter-card-2 #btn-plates-install-2')).toHaveAttribute(
    'title',
    'Бронеплити ставляться й знімаються лише на цілій машині — спершу ремонт'
  );
  await page.locator('#fighter-card-1 #btn-plates-install').click();
  await expect(page.locator('#fighter-card-1 #btn-plates-remove')).toHaveAttribute('aria-label', 'Зняти плити');
  await expect(page.locator('#fighter-card-1 #btn-plates-remove')).toHaveAttribute('aria-pressed', 'true');
  expect(await hp(1)).toBe('6/6');
  // склад порожній — у картках №2 і №3 кнопки «Плити» немає
  await expect(page.locator('#fighter-card-3 #btn-plates-install-3')).toHaveCount(0);
  await page.locator('#fighter-card-1 #btn-plates-remove').click();
  await expect(page.locator('#fighter-card-1 #btn-plates-install')).toHaveAttribute('aria-pressed', 'false');
  expect(await hp(1)).toBe('4/4');
  await expect(page.locator('#fighter-card-3 #btn-plates-install-3')).toBeEnabled();
  expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
});

// п68.3 (Т.656, ADR-0331 п. 1–4, EARS «вибір», «чип», «заднім числом», «наставництво»): вибір навички в картці «Ангара».
test('п68.3: Ас зі старого сейва — вибір ★ і ★★ заднім числом; чипи; «Живучість» — HP 5/5', async ({ page }) => {
  const errors = watchErrors(page);
  await partyWith(page, (raw) => {
    raw.state.intercept.fighters[0].pilot.downed = 9; // Ас без навичок — як сейв v1.3.0
  });
  const pick = page.locator('#skill-pick-1');
  await expect(pick).toContainText('Нове звання «Пілот» — оберіть навичку:');
  await expect(pick.locator('button')).toHaveText(['Влучністьвлучання +10 %', 'Ухилзонд влучає −10 %']);
  await expect(page.locator('#skill-pick-2')).toHaveCount(0); // Курсант — без вибору
  await page.locator('#btn-skill-1-evasion').click();
  await expect(page.locator('#fighter-card-1 .fc-skill')).toHaveText(['Ухил']);
  await expect(pick).toContainText('Нове звання «Ас» — оберіть навичку:');
  await expect(pick.locator('button')).toHaveText(['Влучністьвлучання +10 %', 'Живучість+1 HP машини']); // друга з пари ★
  await page.locator('#btn-skill-1-toughness').click();
  await expect(page.locator('#fighter-card-1 .fc-skill')).toHaveText(['Ухил', 'Живучість']);
  await expect(pick).toHaveCount(0);
  const hp = await page.locator('#fighter-card-1 .fc-hp').evaluate((h) => h.querySelectorAll('s.on').length + '/' + h.children.length);
  expect(hp).toBe('5/5');
  await expect(page.locator('#fighter-card-1 .fc-hp s.pl')).toHaveCount(0); // поділка «Живучості» — не плита
  expect(errors).toEqual([]);
});

test('п68.3: наставництво — «★★ поруч: досвід ×2» у Курсанта з Асом в ангарі; рядок «збито 2 +1 / 8»', async ({ page }) => {
  const errors = watchErrors(page);
  await partyWith(page, (raw) => {
    const fs = raw.state.intercept.fighters;
    fs[0].pilot.downed = 8;
    fs[0].pilot.skills = ['accuracy', 'evasion'];
    fs[1].region = fs[0].region;
    fs[1].pilot.downed = 2;
    fs[1].pilot.mentored = 1;
  });
  await expect(page.locator('#fighter-card-2 .fc-mentor')).toHaveText('★★ поруч: досвід ×2');
  await expect(page.locator('#fighter-card-2 .fc-rank')).toHaveText('Пілот · збито 2 +1 / 8');
  await expect(page.locator('#fighter-card-1 .fc-mentor')).toHaveCount(0); // наставник — без позначки
  await expect(page.locator('#fighter-card-3 .fc-mentor')).toHaveCount(0); // інший ангар
  expect(errors).toEqual([]);
});

test.describe('п68.3: кнопки вибору на дотику', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  const check = async (page: Page, ids: string[]): Promise<void> => {
    const card = await page.locator('#fighter-card-1').boundingBox();
    for (const id of ids) {
      const b = (await page.locator(id).boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width).toBeLessThanOrEqual(card!.x + card!.width + 0.5);
      expect(await page.locator(id).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true); // текст не вилазить
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  };
  test('320×568 de: «Wucht» / «Schnellreparatur» (★★★) — у межах кнопок', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'de-DE', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await partyWith(page, (raw) => {
      raw.state.intercept.fighters[0].pilot.downed = 15;
      raw.state.intercept.fighters[0].pilot.skills = ['accuracy', 'toughness'];
    });
    await showHangar(page);
    await expect(page.locator('#skill-pick-1')).toContainText('Schnellreparatur');
    await check(page, ['#btn-skill-1-strike', '#btn-skill-1-quickRepair']);
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

// п68.4 (Т.657, ADR-0331 EARS «вікна дотику», «мова»): гейти вибору навички пальцем — 4 вікна × uk / en / de. №1 — Ас без
// навичок (сейв v1.3.0), №2 — Курсант у тому самому ангарі з досвідом наставництва. Блок вибору ★ — заголовок і дві кнопки
// мовою гри, кожна не менша за 44 × 44 px, у межах картки, текст не вилазить; тап «Ухил» → блок ★★ («Влучність» /
// «Живучість»); тап «Живучість» → два чипи, HP 5/5, блок зникає. У №2 — позначка наставництва мовою гри; сторінка без
// прокрутки вбік до й після вибору.
const SKILL_TEXTS = {
  uk: { pilot: 'Пілот', ace: 'Ас', evasion: 'Ухил', toughness: 'Живучість', mentor: '★★ поруч: досвід ×2' },
  en: { pilot: 'Pilot', ace: 'Ace', evasion: 'Evasion', toughness: 'Toughness', mentor: '★★ nearby: XP ×2' },
  de: { pilot: 'Pilot', ace: 'Fliegerass', evasion: 'Ausweichen', toughness: 'Zähigkeit', mentor: '★★ in der Nähe: Erfahrung ×2' },
} as const;
const PICK_HEAD = {
  uk: (rank: string) => `Нове звання «${rank}» — оберіть навичку:`,
  en: (rank: string) => `New rank ‘${rank}’ — choose a skill:`,
  de: (rank: string) => `Neuer Rang „${rank}“ — Fähigkeit wählen:`,
} as const;

async function expectTouchButtons(page: Page, label: string, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    // аудит: видима й у вікні після прокрутки (boundingBox є й у visibility: hidden); межі картки — і по висоті
    await page.locator(id).scrollIntoViewIfNeeded();
    await expect(page.locator(id), `${label}: ${id} — видно`).toBeVisible();
    await expect(page.locator(id), `${label}: ${id} — у вікні`).toBeInViewport();
    const card = (await page.locator('#fighter-card-1').boundingBox())!;
    const b = (await page.locator(id).boundingBox())!;
    expect(b.y, `${label}: ${id} у картці`).toBeGreaterThanOrEqual(card.y - 0.5);
    expect(b.y + b.height, `${label}: ${id} у картці`).toBeLessThanOrEqual(card.y + card.height + 0.5);
    expect(b.width, `${label}: ${id} — ширина`).toBeGreaterThanOrEqual(44);
    expect(b.height, `${label}: ${id} — висота`).toBeGreaterThanOrEqual(44);
    expect(b.x, `${label}: ${id} у картці`).toBeGreaterThanOrEqual(card.x - 0.5);
    expect(b.x + b.width, `${label}: ${id} у картці`).toBeLessThanOrEqual(card.x + card.width + 0.5);
    expect(await page.locator(id).evaluate((e) => e.scrollWidth <= e.clientWidth), `${label}: ${id} — текст у кнопці`).toBe(true);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    label + ': без прокрутки вбік'
  ).toBe(0);
}

for (const win of [
  { width: 320, height: 568, isMobile: true },
  { width: 375, height: 667, isMobile: true },
  { width: 568, height: 320, isMobile: true },
  { width: 834, height: 1194, isMobile: false },
] as const) {
  test.describe('п68.4: вибір навички пальцем ' + win.width + ' × ' + win.height, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });
    for (const lang of ['uk', 'en', 'de'] as const) {
      test(`п68.4: ★ і ★★ Аса, наставництво — ${lang}, ${win.width} × ${win.height}`, async ({ page }) => {
        const errors = watchErrors(page);
        const label = `${lang} ${win.width} × ${win.height}`;
        const tx = SKILL_TEXTS[lang];
        await partyWith(
          page,
          (raw) => {
            const fs = raw.state.intercept.fighters;
            fs[0].pilot.downed = 9; // Ас без навичок — як сейв v1.3.0
            fs[1].region = fs[0].region;
            fs[1].pilot.downed = 1;
            fs[1].pilot.mentored = 1;
          },
          lang
        );
        await showHangar(page);
        const pick = page.locator('#skill-pick-1');
        await expect(pick.locator('.fc-pick-head')).toHaveText(PICK_HEAD[lang](tx.pilot));
        await expect(pick.locator('.fc-pick-head')).toBeVisible();
        await expect(page.locator('#fighter-card-2 .fc-mentor')).toHaveText(tx.mentor);
        await showFighter(page, 2);
        await expect(page.locator('#fighter-card-2 .fc-mentor')).toBeVisible();
        await showFighter(page, 1);
        await expect(page.locator('#skill-pick-2')).toHaveCount(0); // досвід 2 — ще Курсант
        await expectTouchButtons(page, label + ' ★', ['#btn-skill-1-accuracy', '#btn-skill-1-evasion']);
        await page.locator('#btn-skill-1-evasion').tap();
        await expect(pick.locator('.fc-pick-head')).toHaveText(PICK_HEAD[lang](tx.ace));
        await expectTouchButtons(page, label + ' ★★', ['#btn-skill-1-accuracy', '#btn-skill-1-toughness']);
        await page.locator('#btn-skill-1-toughness').tap();
        await expect(page.locator('#fighter-card-1 .fc-skill')).toHaveText([tx.evasion, tx.toughness]);
        await expect(pick).toHaveCount(0);
        const hp = await page
          .locator('#fighter-card-1 .fc-hp')
          .evaluate((h) => h.querySelectorAll('s.on').length + '/' + h.children.length);
        expect(hp, label + ': «Живучість» — HP 5/5').toBe('5/5');
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
          label + ': без прокрутки вбік'
        ).toBe(0);
        expect(errors).toEqual([]);
      });
    }
  });
}
