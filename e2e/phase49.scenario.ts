// e2e/phase49.scenario.ts — п49.5 (Т.477, ADR-0289): гейти Фази 49. Гру не змінює.
// п49.2 (#867): стислі описи «Сценаріїв» — уже в phase48.scenario.ts (перевірка «short»/«full»); тут — лише картинки «Як грати».
// п49.3 (Т.475): «Розвиток» — 8 мініатюр приміщень і 3 значки «Варіння»; «Місто» — 4 плитки районів, сцени «Порятунку» й «Якоря».
// п49.4 (Т.476): «Вороги й спорядження» — 4 сцени місій, значки «Грому», «Гейзера», модулів, броні, шашки, глушника;
// «Сюжет» — 8 облич мовців. Висоти: на 1366 × 768 і 1024 × 768 — не вище за гейт 736 px; на 375 × 667 — не вище за
// виміряне e2e (HELP_MAIN_HEIGHTS в acceptance.scenario.ts, п35.4) — тут повторено свідомо для вкладок із картинками.
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  return errors;
}

const DESKTOP_GATE = 736;
const PHONE_H: Record<string, number> = { growth: 1833, city: 1494, story: 1820, foes: 2202 }; // п91.4 (Т.850): «Розвиток» — «Борсук»; п90.4 (Т.842): «Вороги» — відповіді демонів; п86.3 (Т.818): «Місто» — «Спорядити» міняє на краще, виміряне + 2 px; п84.3 (Т.803): + «Заслін» — виміряне + 2 px; п83.4 (Т.795): + «Кріт» — виміряне + 2 px; п82.3 (Т.782): + «Жайвір» — виміряне + 2 px; п79.4 (Т.758): «Місто» + рядок про «Спорядити» й ромби; п70.3 (Т.668): + Ткач і «Ретранслятор»; п63.3 (Т.616): + Мерехтун і «Уламок Розриву» — виміряне + 2 px; п51.4 (Т.489): + рядок «Кур'єра Розриву» — виміряне + 2 px; п59.3 (Т.582): «Розвиток» + схема пілота; п66.3 (Т.640): «Розвиток» + рівень III, «Тир» і «Ефірний генератор» (як у acceptance)

const WINDOWS = [
  { width: 1366, height: 768, touch: false },
  { width: 1024, height: 768, touch: false },
  { width: 375, height: 667, touch: false }, // без дотику — як гейт п35.4 (з дотиком розкладка інша)
];

interface Pic {
  sel: string;
  count: number;
  w?: number;
  h?: number;
  untitled?: boolean; // назва — поруч текстом, без title (значки «Варіння»)
}

// усі картинки вкладки: кількість, ненульовий розмір, aria-hidden (сама або в обгортці), фон/спрайт справді завантажується
async function checkPics(page: Page, tab: string, pics: Pic[]): Promise<void> {
  await page.locator(`#btn-help-tab-${tab}`).click();
  await expect(page.locator(`#help-${tab}`)).toBeVisible();
  const res = await page.evaluate(
    async ({ tab, pics }) => {
      const out: { sel: string; n: number; sizes: number[][]; hidden: boolean; titled: boolean; loaded: boolean }[] = [];
      for (const p of pics) {
        const els = [...document.querySelectorAll<HTMLElement>(`#help-${tab} ${p.sel}`)];
        const urls = new Set<string>();
        const urlOf = (e: HTMLElement): string | null => {
          for (const x of [e, ...e.querySelectorAll<HTMLElement>('*')]) {
            const m = /url\("?([^")]+)"?\)/.exec(getComputedStyle(x).backgroundImage);
            if (m) return m[1];
          }
          return null;
        };
        const each = els.map(urlOf);
        for (const u of each) if (u) urls.add(u);
        const loaded = await Promise.all(
          [...urls].map(
            (u) =>
              new Promise<boolean>((ok) => {
                const i = new Image();
                i.onload = () => ok(i.naturalWidth > 0);
                i.onerror = () => ok(false);
                i.src = u;
              })
          )
        );
        out.push({
          sel: p.sel,
          n: els.length,
          sizes: els.map((e) => {
            const r = e.getBoundingClientRect();
            return [Math.round(r.width), Math.round(r.height)];
          }),
          hidden: els.every((e) => e.closest('[aria-hidden="true"]') !== null || e.getAttribute('aria-hidden') === 'true'),
          titled: els.every((e) => (e.getAttribute('title') ?? e.closest('[title]')?.getAttribute('title') ?? '').length > 0),
          loaded: each.length > 0 && each.every((u) => u !== null) && loaded.every(Boolean),
        });
      }
      return out;
    },
    { tab, pics }
  );
  for (const [i, r] of res.entries()) {
    const p = pics[i];
    expect(r.n, `${tab}: ${p.sel}`).toBe(p.count);
    for (const s of r.sizes) {
      expect(s[0], `${tab}: ${p.sel} — ширина`).toBeGreaterThan(0);
      expect(s[1], `${tab}: ${p.sel} — висота`).toBeGreaterThan(0);
      if (p.w) expect(s, `${tab}: ${p.sel} — розмір`).toEqual([p.w, p.h]);
    }
    expect(r.hidden, `${tab}: ${p.sel} — aria-hidden`).toBe(true);
    if (!p.untitled) expect(r.titled, `${tab}: ${p.sel} — назва в title`).toBe(true);
    expect(r.loaded, `${tab}: ${p.sel} — зображення завантажується`).toBe(true);
  }
}

for (const w of WINDOWS) {
  const key = `${w.width}x${w.height}`;
  test.describe(`п49.5: «Як грати» ${w.width} × ${w.height}`, () => {
    test.use({ viewport: { width: w.width, height: w.height }, hasTouch: w.touch });

    test('картинки п49.3 й п49.4 на місці, висоти не вищі за гейт', async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.tutorial', 'off');
      });
      await page.goto('./');
      await expect(page.locator('#help-screen .help-box')).toBeVisible();

      const tabs: Record<string, Pic[]> = {
        // 10 приміщень (без «scaffold»; п66.3 — «Тир» і «Ефірний генератор»), 3 значки «Варіння»
        growth: [
          { sel: '.help-room', count: 10 },
          { sel: '.help-ico[data-item]', count: 3, w: 16, h: 16, untitled: true },
        ],
        // 4 райони, сцени «Порятунку» й «Якоря»
        city: [
          { sel: '.help-district', count: 4 },
          { sel: '.help-scene', count: 2 },
        ],
        // 8 сцен місій (п51.4 — «Кур'єр Розриву», п63.3 — «Уламок Розриву», п70.3 — «Ретранслятор», п84.3 — «Заслін»); значки: «Грім», «Гейзер» (42 px) + 8 предметів (16 px)
        foes: [
          { sel: '.help-scene', count: 8 },
          { sel: '.help-gear', count: 2 + 3 + 2 + 4 },
        ],
        // 8 облич мовців (22 px + рамка 1 px з боків = 24)
        story: [
          { sel: '.help-speakers > span', count: 8 },
          { sel: '.help-speakers .story-face', count: 8, w: 24, h: 24, untitled: true },
        ],
      };
      for (const [tab, pics] of Object.entries(tabs)) {
        await checkPics(page, tab, pics);
        const h = await page.evaluate(() =>
          Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height)
        );
        const gate = w.width < 600 ? PHONE_H[tab] : DESKTOP_GATE;
        expect(h, `«Як грати» → ${tab} на ${key} вище за гейт`).toBeLessThanOrEqual(gate);
      }

      // «Спорядження»: значки зброї — 42 px, предметів — 16 px
      await page.locator('#btn-help-tab-foes').click();
      const gear = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#help-foes .help-gear')].map((g) => {
          const i = g.querySelector<HTMLElement>('.help-ico')!;
          return { wpn: i.classList.contains('wpn-icon'), w: Math.round(i.getBoundingClientRect().width) };
        })
      );
      expect(
        gear.filter((g) => g.wpn).map((g) => g.w),
        'значки зброї 42 px'
      ).toEqual([42, 42]);
      expect(
        gear.filter((g) => !g.wpn).every((g) => g.w === 16),
        'значки предметів 16 px'
      ).toBe(true);
      expect(gear.filter((g) => !g.wpn).length).toBe(9);
      expect(errors).toEqual([]);
    });
  });
}
