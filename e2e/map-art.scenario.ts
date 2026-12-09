// e2e/map-art.scenario.ts
// п39.6 (Т.396, ADR-0276 п. 6): гейти на мальовану графіку п39.5 у справжньому браузері — картинки
// турелі (mission-objects, turret-dawn, turret-brass), ангара й вузла (geo-icons, geo-node-*), перехоплювача
// «Ангара» (fighter-cards) віддаються сервером як зображення (200, image/*),
// декодуються (naturalWidth > 0) у кожній з трьох тем, а плитки перехоплювачів показують свій кадр
// (не порожній фон). Покриття решти п39.2–п39.5 — у hangar.scenario.ts, panel-frame.scenario.ts
// і acceptance.scenario.ts (меню з «Журналом», два стовпчики ≤ 420 px).
import { expect, test, type Page } from '@playwright/test';

const ASSET = /(mission-objects|turret-dawn|turret-brass|geo-icons|geo-node-dawn|geo-node-brass|fighter-cards)[\w.-]*\.png/;

async function startParty(page: Page, theme: string): Promise<{ bad: string[]; seen: Set<string> }> {
  const bad: string[] = [];
  const seen = new Set<string>();
  page.on('response', (r) => {
    const m = ASSET.exec(r.url());
    if (m === null) return;
    seen.add(m[1]!);
    if (r.status() !== 200 || !(r.headers()['content-type'] ?? '').startsWith('image/')) bad.push(`${r.url()} → ${r.status()}`);
  });
  await page.addInitScript((t) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.theme', t);
  }, theme);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  await expect(page.locator('#fighter .fighter-card').first()).toBeVisible();
  return { bad, seen };
}

test.describe('п39.6: мальована графіка п39.5 завантажується в усіх темах', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  for (const theme of ['neon', 'dawn', 'brass']) {
    test(`тема ${theme}`, async ({ page }) => {
      const { bad, seen } = await startParty(page, theme);
      await page.waitForLoadState('networkidle');
      expect(bad, 'ресурси — лише 200 image/*').toEqual([]);
      for (const name of ['mission-objects', 'geo-icons', 'fighter-cards'])
        expect(
          [...seen].some((s) => s.startsWith(name)),
          `${name} завантажено`
        ).toBe(true);
      // кадр картки перехоплювача декодується і має ненульовий розмір
      const pic = await page
        .locator('#fighter .fc-pic')
        .first()
        .evaluate(async (el) => {
          const url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(el).backgroundImage)![1]!;
          const img = new Image();
          img.src = url;
          await img.decode();
          const r = el.getBoundingClientRect();
          return { w: img.naturalWidth, h: img.naturalHeight, box: [r.width, r.height] };
        });
      expect(pic.w, 'fighter-cards: ширина аркуша').toBeGreaterThan(0);
      expect(pic.h).toBeGreaterThan(0);
      expect(pic.box).toEqual([48, 48]);
      // тематичні кадри турелі й вузла
      const themed = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
      if (theme !== 'neon') {
        expect(
          themed.some((n) => n.includes('turret-' + theme)),
          `turret-${theme}`
        ).toBe(true);
        expect(
          themed.some((n) => n.includes('geo-node-' + theme)),
          `geo-node-${theme}`
        ).toBe(true);
      }
    });
  }
});
