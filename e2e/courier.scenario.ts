// e2e/courier.scenario.ts — п51.6 (Т.491; ADR-0291): гейти «Кур'єра Розриву» у справжньому браузері: рядок в «Операціях»,
// сцена в «Спорядженні перед вильотом», брифінг у журналі бою, розлом на полі (пікселі), рядок «Як грати» зі сценою.
// Стан готує ядро Node (нова партія + інцидент кур'єра) і кладе в слот 1; сторінка — «Продовжити». Тексти й числа —
// літералами (зміна правил чи текстів валить гейт). Висоти «Як грати» — e2e/acceptance.scenario.ts (п51.4). Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { riftZone } from '../src/core/mission';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { createParty, serializeParty } from '../src/core/save';

function courierSave(): string {
  const p = createParty(7, 'легкий');
  let west = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
  const inc = p.campaign.incidents;
  const m = p.geo.minute;
  inc.list = [
    { id: 'incident' + inc.nextId, type: "кур'єр", region: 'west', pos: west, spawnedAt: m, expiresAt: m + INCIDENT_WINDOW_MINUTES },
  ];
  inc.nextId += 1;
  p.campaign.threat = 25;
  return serializeParty(p);
}
const save = courierSave();
const incId = (JSON.parse(save) as { state: { campaign: { incidents: { list: { id: string }[] } } } }).state.campaign.incidents.list[0]!.id;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

async function open(page: Page): Promise<void> {
  await page.addInitScript((data) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): клітинки поля — у звичайному вигляді
    localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
    localStorage.setItem('rubezh.save.1', data);
  }, save);
  await page.goto('./');
  if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo')).toBeVisible();
}

const WINDOWS = [
  { w: 1366, h: 768, touch: false },
  { w: 375, h: 667, touch: true },
  { w: 568, h: 320, touch: true },
];

for (const win of WINDOWS) {
  test(`п51.6: «Кур'єр Розриву» ${win.w} × ${win.h} — «Операції», сцена, брифінг, розлом на полі`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: win.w, height: win.h },
      hasTouch: win.touch,
      isMobile: win.touch,
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await open(page);
    const map = page.locator('#geo-tab-map'); // п24.4: на дотику до 1100 px — вкладка «Мапа» смуги
    if (await map.isVisible()) await map.tap();
    const row = page.locator('#incident-' + incId);
    await row.scrollIntoViewIfNeeded();
    await expect(row).toContainText("Кур'єр Розриву · «");
    await expect(row).toContainText("наздоженіть і вбийте кур'єра");
    await expect(row).toHaveClass(/courier/);
    await page.locator('#btn-incident-' + incId).click();
    // сцена Gemini над «Спорядженням»: зображення справді завантажилось
    const scene = page.locator('#loadout-dialog .lo-scene img');
    await expect(scene).toHaveCount(1);
    expect(await scene.getAttribute('src')).toContain('inc-courier');
    await expect.poll(() => scene.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    await expect(page.locator('#log')).toContainText('Гончак несе руну до розлому. Наздоженіть і вбийте, поки не втік.');
    // розлом: фіолетовий пунктир #B36BFF (179,107,255) навколо клітинок riftZone на полі 20×20 × 48 px
    const purple = (cells: { x: number; y: number }[]): Promise<number> =>
      page.evaluate((cs) => {
        const ctx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        let hits = 0;
        for (const c of cs) {
          const d = ctx.getImageData(c.x * 48, c.y * 48, 48, 48).data;
          for (let i = 0; i < d.length; i += 4)
            if (Math.abs(d[i] - 179) < 40 && Math.abs(d[i + 1] - 107) < 40 && Math.abs(d[i + 2] - 255) < 40) hits++;
        }
        return hits;
      }, cells);
    await expect.poll(() => purple(riftZone()), { message: 'розлом: фіолетові пікселі на клітинках зони' }).toBeGreaterThan(40);
    // контроль: у протилежному куті поля (поза зоною розлому) фіолетового немає
    expect(await purple(riftZone().map((c) => ({ x: 19 - c.x, y: c.y === 0 ? 10 : 0 })))).toBe(0);
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}

test("п51.6: «Як грати» — рядок «Кур'єра Розриву» зі сценою і числами ядра", async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): клітинки поля — у звичайному вигляді
    localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
  });
  await page.goto('./');
  await expect(page.locator('#help-screen .help-box')).toBeVisible();
  await page.locator('#btn-help-tab-foes').click();
  const li = page.locator('#help-foes li.help-scene-li', { hasText: "Кур'єр Розриву" });
  await expect(li).toHaveCount(1);
  await expect(li).toContainText(
    'із загрози 25: гончак з руною (HP 12, броня 1) не стріляє, біжить до розлому ≈ 6 ходів. Убито — перемога, утік — поразка.'
  );
  const scene = li.locator('.help-scene');
  await expect(scene).toHaveAttribute('data-scene', 'inc-courier');
  expect(await scene.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('inc-courier');
  expect(errors).toEqual([]);
});
