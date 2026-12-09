// e2e/panel-frame.scenario.ts
// п39.4 (Т.394, ADR-0276 п. 4–5): тонка мальована рамка панелей з Gemini і значки заголовків у плитках.
// Гейти на вікнах кроку (нова партія, сід 42, шість тіків; на дотику — кожна вкладка смуги):
// - рамка-картинка завантажена (body.panel-frame) у кожній з трьох тем, смуга не товща за 14 px;
// - ширина вмісту кожної видимої панелі й шапки (clientWidth без полів) не менша, ніж на main `c6f130b` до п39.4
//   (числа — замір proto-скриптом кроку на тій збірці, літералами); рамка тонша — вміст ширший на 4–12 px;
// - сторінка не ширша за вікно (667 × 375 — лише цей гейт: до п39.4 рядок «Бракує» смуги «Мети» виходив за вікно);
// - значок заголовка — плитка 22 × 22 з тлом-градієнтом і обвідкою кольору акценту теми.
import { expect, test, type Page } from '@playwright/test';

type Widths = Record<string, number>;
// main `c6f130b`, тема «Неон» (у «Світанку» й «Латуні» — ті самі: рамки тем однакові за розміром)
const MAIN: Record<string, Widths[]> = {
  '1366x768': [
    {
      topbar: 1318,
      'goal-panel': 694,
      'geo-panel': 686,
      'ops-panel': 686,
      'hangar-panel': 232,
      Фінанси: 272,
      'regions-panel': 272,
      'Ростер загону': 272,
    },
  ],
  '1024x768': [
    {
      topbar: 976,
      'goal-panel': 640,
      'geo-panel': 632,
      'ops-panel': 632,
      'hangar-panel': 272,
      Фінанси: 272,
      'regions-panel': 272,
      'Ростер загону': 272,
    },
  ],
  '375x667': [
    { topbar: 343, 'goal-panel': 319, 'geo-panel': 307, 'ops-panel': 307, 'hangar-panel': 307 },
    { topbar: 343, Фінанси: 307, 'regions-panel': 307, 'Ростер загону': 307 },
    { topbar: 343, 'base-panel': 307 },
  ],
  // 667 × 375: до п39.4 «Бракує» смуги «Мети» виходило за вікно на 40 px — тут лише гейт «не ширша за вікно»
  '667x375': [{}, {}, {}],
  '568x320': [
    { topbar: 536, 'goal-panel': 440, 'geo-panel': 440, 'ops-panel': 440, 'hangar-panel': 440 },
    { topbar: 536, Фінанси: 440, 'regions-panel': 440, 'Ростер загону': 440 },
    { topbar: 536, 'base-panel': 440 },
  ],
};

async function startParty(page: Page, theme: string): Promise<void> {
  await page.addInitScript((t) => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.theme', t);
  }, theme);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill('42');
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeAttached();
  for (let i = 0; i < 6; i++) await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
  await expect(page.locator('body.panel-frame'), 'рамка-картинка завантажена').toHaveCount(1);
}

// ширина вмісту видимих панелей і шапки; мітка — id, інакше текст заголовка; плюс найтовща смуга рамки
const measure = (page: Page): Promise<{ widths: Widths; border: number }> =>
  page.evaluate(() => {
    const widths: Record<string, number> = {};
    let border = 0;
    for (const e of document.querySelectorAll<HTMLElement>('section.panel, header#topbar')) {
      if (e.getBoundingClientRect().width === 0) continue;
      const cs = getComputedStyle(e);
      const label = e.id || e.querySelector('h2')?.textContent || e.tagName;
      widths[label] = e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const)
        border = Math.max(border, parseFloat(cs.getPropertyValue('border-' + side.toLowerCase() + '-width')));
    }
    return { widths, border };
  });

function expectNotNarrower(label: string, got: Widths, main: Widths): void {
  for (const [name, w] of Object.entries(main)) {
    expect(got[name], `${label}: панель «${name}» видно`).toBeDefined();
    expect(got[name]!, `${label}: вміст «${name}» не вужчий, ніж на main (${w} px)`).toBeGreaterThanOrEqual(w);
  }
}

for (const size of Object.keys(MAIN)) {
  const [w, h] = size.split('x').map(Number) as [number, number];
  const touch = w < 900;
  test.describe(`п39.4 рамка й значки ${size}`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    test('вміст панелей не вужчий, ніж до п39.4; рамка тонка', async ({ page }) => {
      await startParty(page, 'neon');
      const tabs = page.locator('#geo-tabs button');
      const tabbed = (await tabs.count()) > 0 && (await tabs.first().isVisible());
      const mains = MAIN[size]!;
      for (let i = 0; i < mains.length; i++) {
        if (tabbed) await tabs.nth(i).click();
        const { widths, border } = await measure(page);
        expectNotNarrower(`${size} вкладка ${i}`, widths, mains[i]!);
        expect(border, `${size}: смуга рамки не товща за 14 px (до п39.4 — 26 × 33)`).toBeLessThanOrEqual(14);
        const sw = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(sw, `${size} вкладка ${i}: сторінка не ширша за вікно`).toBeLessThanOrEqual(w);
      }
    });
  });
}

test.describe('п39.4 рамка в трьох темах і значки в плитках', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  for (const theme of ['neon', 'dawn', 'brass']) {
    test(`тема ${theme}`, async ({ page }) => {
      await startParty(page, theme);
      const frame = await page.evaluate(() => document.body.style.getPropertyValue('--panel-frame-url'));
      expect(frame).toContain(theme === 'neon' ? 'panel-frame' : 'panel-frame-' + theme);
      const tiles = await page.evaluate(() =>
        [...document.querySelectorAll<SVGSVGElement>('section.panel:not(.hidden) h2 svg.h-icon')]
          .filter((i) => i.getBoundingClientRect().width > 0)
          .map((i) => {
            const r = i.getBoundingClientRect();
            const cs = getComputedStyle(i);
            const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim().split(/\s+/).join(', ');
            return { w: r.width, h: r.height, bg: cs.backgroundImage, border: cs.borderTopColor, accent };
          })
      );
      expect(tiles.length, 'значки заголовків видимих панелей').toBeGreaterThanOrEqual(5);
      for (const t of tiles) {
        expect([t.w, t.h]).toEqual([22, 22]);
        expect(t.bg, 'плитка — градієнт').toContain('linear-gradient');
        expect(t.border, 'обвідка — колір акценту теми').toContain(t.accent);
      }
    });
  }
});
