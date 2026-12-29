// e2e/phase48.scenario.ts — п48.6 (Т.470, ADR-0288): гейти Фази 48. Гру не змінює.
// п48.3 (Т.467): бюсти ворогів і босів у «Як грати» → «Вороги й спорядження»; «Налаштування» без описів розділів,
// зі смужками кольорів тем і висотою вікна не вище за виміряну. п48.4 (Т.468): мініатюри сцен у «Сценаріях» —
// висота вікна на 375 × 667 не вища за виміряну, на 1366 і 1024 × 768 — без прокрутки. п48.5 (Т.469): дата слота
// «Збереження» — за часом пристрою (зона браузера), а не UTC. Висоти «Як грати» — уже в acceptance.scenario.ts
// (HELP_MAIN_HEIGHTS), «Сценарії» без прокрутки на 1366 × 768 — там само (п31.4, EARS 5; тут — і на 1024 × 768 з мініатюрами).
import { expect, test, type Page } from '@playwright/test';

const SEED = 42;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  return errors;
}

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  const close = page.locator('#btn-help-close');
  if (await close.isVisible()) await close.click();
}

// висота вікна (першої дитини діалогу) на вікні перегляду — виміряне після п48.3 / п48.4 + 2 px (шрифт e2e — DejaVu, e2e/fonts.conf; в описах кроків — вимір з іншим шрифтом)
// п55.7 (Т.532, ADR-0301 п. 2): «Налаштування» — з першим розділом «Мова · Language» (макет t526/mock-lang.jpg): 451 / 507 + 2 px
const SETTINGS_H: Record<string, number> = { '1366x768': 487, '375x667': 551 }; // Т.705 (ADR-0348): шість тем — два ряди кнопок
// Т.623: 375 × 667 — 1340 (10 віх замість 9; вікно прокручується пальцем, як і досі); п84.3 (ADR-0371 п. 40): від 900 px — три стовпці, 721 → 607
// Т.804: одинадцята віха, «Заслін», — ще один пункт на телефоні (+117), у чинному четвертому ряду трьох стовпців
const SCENARIOS_H: Record<string, number> = { '1366x768': 607, '1024x768': 607, '375x667': 1457 };

const WINDOWS = [
  { width: 1366, height: 768, touch: false },
  { width: 1024, height: 768, touch: false },
  { width: 375, height: 667, touch: true },
];

for (const w of WINDOWS) {
  const key = `${w.width}x${w.height}`;
  test.describe(`п48.6: ${w.width} × ${w.height}`, () => {
    test.use({ viewport: { width: w.width, height: w.height }, hasTouch: w.touch });

    // бюсти від вікна не залежать — один прогін, на телефоні (найтісніше)
    if (key === '375x667')
      test('«Як грати» → «Вороги й спорядження»: бюст при кожному ворогові й босі', async ({ page }) => {
        const errors = watchErrors(page);
        await page.goto('./');
        await expect(page.locator('#help-screen .help-box')).toBeVisible();
        await page.locator('#btn-help-tab-foes').click();
        const faces = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('#help-foes .help-faces li')].map((li) => {
            const f = li.querySelector<HTMLElement>('.help-face');
            const r = f?.getBoundingClientRect();
            return {
              has: f !== null,
              url: f ? getComputedStyle(f).backgroundImage : '',
              size: r ? [Math.round(r.width), Math.round(r.height)] : [0, 0],
              hidden: f?.getAttribute('aria-hidden'),
              title: f?.getAttribute('title') ?? '',
              text: li.textContent ?? '',
            };
          })
        );
        // 6 нових істот (п63.3 — Мерехтун, п70.3 — Ткач) + 4 пункти «Босів» (друга стадія, Королева, Наглядач, Аватар)
        expect(faces.length, 'пунктів з бюстом').toBe(10);
        for (const f of faces) {
          expect(f.has, 'бюст є').toBe(true);
          expect(f.url, 'бюст — з атласу').toContain('enemy-portraits');
          expect(f.size, 'бюст 40 × 40').toEqual([40, 40]);
          expect(f.hidden).toBe('true');
          expect(f.title.length, 'підказка бюста').toBeGreaterThan(0);
          expect(f.text, 'назва — поруч текстом').toContain(f.title);
        }
        expect(errors).toEqual([]);
      });

    if (key in SETTINGS_H) {
      test('«Налаштування»: без описів під розділами, смужки тем, висота не вища за виміряну', async ({ page }) => {
        const errors = watchErrors(page);
        await open(page);
        await page.locator('#btn-start-settings').click();
        const m = await page.evaluate(() => {
          const d = document.getElementById('settings-dialog')!;
          const box = d.firstElementChild!.getBoundingClientRect();
          const swatches = [...d.querySelectorAll<HTMLElement>('#settings-theme .theme-swatch')].map((s) => ({
            h: Math.round(s.getBoundingClientRect().height),
            style: s.getAttribute('style') ?? '',
          }));
          return {
            h: Math.round(box.height),
            scroll: d.scrollHeight - d.clientHeight,
            // видимі абзаци — лише єдиний рядок «Зберігається…» (прихована примітка про рух не рахується)
            paras: [...d.querySelectorAll<HTMLElement>('p')].filter((p) => p.getBoundingClientRect().height > 0).map((p) => p.textContent),
            h3s: d.querySelectorAll('h3').length,
            titled: [...d.querySelectorAll<HTMLElement>('h3')].filter((h) => (h.getAttribute('title') ?? '').length > 0).length,
            themes: d.querySelectorAll('#settings-theme button').length,
            swatches,
          };
        });
        expect(m.paras, 'описи розділів прибрано, лишився один рядок').toEqual(['Зберігається в браузері, поза сейвом.']);
        expect(m.titled, 'опис кожного розділу — у підказці заголовка').toBe(m.h3s);
        expect(m.themes).toBe(6); // Т.705 (ADR-0348): теми 3 → 6
        expect(m.swatches.length, 'смужка на кожній кнопці теми').toBe(m.themes);
        for (const s of m.swatches) {
          expect(s.h, 'смужка 10 px').toBe(10);
          expect(s.style.length, 'кольори смужки задано').toBeGreaterThan(0);
        }
        expect(new Set(m.swatches.map((s) => s.style)).size, 'смужки різних тем різні').toBe(m.themes);
        expect(m.h, `вікно «Налаштувань» на ${key} вище за виміряне після п55.7`).toBeLessThanOrEqual(SETTINGS_H[key]);
        if (!w.touch) expect(m.scroll, '«Налаштування» прокручуються').toBeLessThanOrEqual(0);
        expect(errors).toEqual([]);
      });
    }

    test('«Сценарії»: мініатюри сцен, стислі описи, висота не вища за виміряну', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await page.locator('#btn-start-scenarios').click();
      await expect(page.locator('.scenario-item').first()).toBeVisible();
      const m = await page.evaluate(async () => {
        const d = document.getElementById('scenario-dialog')!;
        const imgs = [...d.querySelectorAll<HTMLImageElement>('.scenario-item img.scenario-scene')];
        // lazy-зображення поза екраном (прокрутка на вузьких вікнах) — підвантажуємо примусово
        for (const i of imgs) i.loading = 'eager';
        await Promise.all(imgs.map((i) => i.decode().catch(() => undefined)));
        const items = [...d.querySelectorAll<HTMLElement>('.scenario-item')];
        return {
          h: Math.round(d.querySelector('.screen-dialog')!.getBoundingClientRect().height),
          scroll: d.scrollHeight - d.clientHeight,
          items: items.length,
          imgs: imgs.map((i) => ({
            ok: i.naturalWidth > 0,
            alt: i.alt,
            w: Math.round(i.getBoundingClientRect().width),
            h: Math.round(i.getBoundingClientRect().height),
          })),
          // п49.2 (ADR-0289, #867): стислий опис «На межі поразки» має « — » за рішенням власника — гейт: коротший за повний, без доби
          short: items.every((it) => {
            const t = it.querySelector('.scenario-desc')?.textContent ?? '';
            return t.length > 0 && t.length < (it.title || '').length && !/доба\)|[;,:]$/.test(t);
          }),
          full: items.every((it) => (it.title || '').length > 0 && (it.getAttribute('aria-label') ?? '').includes(it.title)),
        };
      });
      expect(m.items, 'пунктів «Сценаріїв»').toBe(11); // Т.804: одинадцята — «Заслін»
      expect(m.imgs.length, 'мініатюра в кожному пункті').toBe(m.items);
      for (const i of m.imgs) {
        expect(i.ok, 'сцену завантажено').toBe(true);
        expect(i.alt, 'мініатюра декоративна').toBe('');
        expect([i.w, i.h], 'мініатюра 86 × 48').toEqual([86, 48]);
      }
      expect(m.short, 'опис пункту стислий — коротший за повний, без доби, не обривається на ; , :').toBe(true);
      expect(m.full, 'повний опис — у title й aria-label').toBe(true);
      expect(m.h, `вікно «Сценаріїв» на ${key} вище за виміряне після п48.4`).toBeLessThanOrEqual(SCENARIOS_H[key]);
      if (!w.touch) expect(m.scroll, '«Сценарії» прокручуються').toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  });
}

// п84.3 (Т.803; ADR-0371 п. 40, EARS 24): «Сценарії» — три стовпці від 900 px, два — від 720, без прокрутки; Т.804 — трьома мовами
for (const [width, height, cols] of [
  [1366, 768, 3],
  [1194, 834, 3],
  [1024, 768, 3],
  [900, 900, 3],
  [899, 900, 2],
  [834, 1194, 2],
] as const)
  test(`п84.3: «Сценарії» на ${width} × ${height} — стовпців ${cols}, без прокрутки, трьома мовами`, async ({ browser }) => {
    for (const lang of ['uk', 'en', 'de']) {
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = watchErrors(page);
      await page.addInitScript((l) => localStorage.setItem('rubezh.settings.lang', l), lang);
      await open(page);
      await page.locator('#btn-start-scenarios').click();
      await expect(page.locator('.scenario-item').first()).toBeVisible();
      const m = await page.evaluate(() => {
        const d = document.getElementById('scenario-dialog')!;
        const box = d.querySelector('.screen-dialog')!.getBoundingClientRect();
        return {
          cols: getComputedStyle(d.querySelector('.scenario-list')!).gridTemplateColumns.split(' ').length,
          scroll: [d.scrollHeight - d.clientHeight, d.scrollWidth - d.clientWidth],
          inside: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth,
          cut: [...d.querySelectorAll<HTMLElement>('.scenario-item')].filter((i) => i.scrollWidth > i.clientWidth).length,
        };
      });
      expect(m, lang).toEqual({ cols, scroll: [0, 0], inside: true, cut: 0 });
      expect(errors).toEqual([]);
      await page.close();
    }
  });

// п48.5 (Т.469, #857): мітка слота — за часом пристрою. Мітку в сховищі підміняємо на відому; зона — контекст браузера.
const STAMPS = [
  // ISO UTC → [зона, очікувана дата «ДД.ММ гг:хв»]
  { iso: '2026-01-15T22:30:00.000Z', tz: 'Pacific/Kiritimati', want: '16.01 12:30' }, // UTC+14, інша доба
  { iso: '2026-01-15T22:30:00.000Z', tz: 'America/Los_Angeles', want: '15.01 14:30' }, // зима, UTC−8
  { iso: '2026-07-15T22:30:00.000Z', tz: 'America/Los_Angeles', want: '15.07 15:30' }, // літо, UTC−7
  { iso: '2026-07-15T22:30:00.000Z', tz: 'UTC', want: '15.07 22:30' },
];
for (const s of STAMPS) {
  test.describe(`п48.6: дата слота ${s.iso} у ${s.tz}`, () => {
    test.use({ timezoneId: s.tz, viewport: { width: 1366, height: 768 } });

    test(`слот «Збереження» показує ${s.want}`, async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await page.locator('#btn-start-new').click();
      await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator('#btn-new-game-start').click();
      await page.locator('#btn-menu').click();
      await page.locator('#btn-menu-save').click();
      await page.locator('#btn-save-1').click();
      await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
      await page.evaluate((iso) => {
        const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { savedAt: string };
        d.savedAt = iso;
        localStorage.setItem('rubezh.save.1', JSON.stringify(d));
      }, s.iso);
      // перемальовка панелі слотів: закрити й відкрити вікно
      await page.locator('#btn-save-close').click();
      await page.locator('#btn-menu').click();
      await page.locator('#btn-menu-save').click();
      const chips = await page.locator('#slot-1 .slot-chip').allTextContents();
      expect(chips.at(-1), 'остання мітка слота — дата за часом пристрою').toBe(s.want);
      const full = (await page.locator('#slot-1').getAttribute('title')) ?? '';
      expect(full, 'повний рядок слота (підказка) — з тією самою датою').toContain(
        '2026-' + s.want.slice(3, 5) + '-' + s.want.slice(0, 2) + ' ' + s.want.slice(6)
      );
      expect(errors).toEqual([]);
    });
  });
}
