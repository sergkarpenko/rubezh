// e2e/phone-gates.scenario.ts — хвости гейтів малих вікон (ADR-0278):
// #761 (беклог 355 (а)): шапка портрета до 479 px (П2 ADR-0267, п34.5) — і без рядка поради, і на вікнах 458–479 px
// завширшки: «Меню» і «?» під кнопками часу в межах шапки, ціль дотику 44 px, чип доби схований, шапка — два ряди, не вища за ADR-0364 п. 19 (141 і 113 px; 344 і 355 × 800 — 117).
// #769 (беклог 239 (в)): смуга вкладок «Як грати» на тій самій висоті на кожній вкладці (п24.7, ADR-0206) — і на вікнах
// телефона й iPad (досі — лише 1366 × 768 у acceptance). Гру не змінює.
// п45.4 (Т.445, ADR-0285, 244 (в)): картина бази на низькому телефоні в альбомі — на всю ширину сцени, без смуги праворуч.
// #1039: у бою на телефоні (портрет і альбом) колонки стану («Ростер загону») немає — сторінка не довша за бій.
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Шапка портрета (виміри й перевірки — як у п34.6, e2e/acceptance.scenario.ts, SMALL_PHONE_WINDOWS): рамки «Меню», «?», кнопок часу й шапки; advice=false — рядок поради схований (повітряний бій,
// кінець кампанії), як його ховає гра (#next-step.hidden).
async function header(page: Page, advice: boolean) {
  return page.evaluate((advice) => {
    const step = document.getElementById('next-step')!;
    const was = step.classList.contains('hidden');
    step.classList.toggle('hidden', !advice);
    const r = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
    const box = (id: string) => {
      const b = r(id);
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height };
    };
    const head = r('topbar');
    const out = {
      head: head.height,
      headBottom: head.bottom,
      vw: document.documentElement.clientWidth,
      progress: getComputedStyle(document.getElementById('campaign-progress')!).display,
      slot: getComputedStyle(document.getElementById('next-step-slot')!).display,
      tickBottom: Math.max(r('btn-tick').bottom, r('btn-event').bottom, r('btn-day').bottom),
      menu: box('btn-menu'),
      help: box('btn-help'),
      tick: box('btn-tick'),
      // ADR-0364 п. 13: чипи ліворуч від кнопок часу; слово сховане від ока (1 px), у DOM лишається; значок видно
      chips: [...document.querySelectorAll<HTMLElement>('#topbar .chip')]
        .filter((c) => c.getClientRects().length > 0)
        .map((c) => {
          const b = c.getBoundingClientRect();
          return { text: c.textContent!.trim(), left: b.left, right: b.right, bottom: b.bottom };
        }),
      words: [...document.querySelectorAll<HTMLElement>('#topbar .chip-word')].map((w) => w.getBoundingClientRect().width),
      icons: [...document.querySelectorAll<HTMLElement>('#topbar .chip-ic')].map((i) => i.getBoundingClientRect().width),
    };
    step.classList.toggle('hidden', was);
    return out;
  }, advice);
}

for (const [w, h, max] of [
  [320, 568, 141],
  [344, 800, 117], // поза таблицею п. 19: межа — як на 320 px із сімома бійцями, порада німецькою — три рядки
  [355, 800, 117], // край щільних чипів (до 359 px): німецькою вони найширші
  [458, 800, 113],
  [479, 800, 113],
] as const) {
  test.describe(`#761: шапка портрета — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });

    test(`#761: «Меню» і «?» під кнопками часу — з порадою і без — ${w} × ${h}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
      await page.goto('./');
      await page.locator('#btn-help-close').tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#btn-new-game-start').tap();
      await expect(page.locator('#geo-tabs')).toBeVisible();
      await expect(page.locator('#next-step')).toBeVisible();
      for (const advice of [true, false]) {
        const label = `${w} × ${h}, ${advice ? 'з порадою' : 'без поради'}`;
        const m = await header(page, advice);
        expect(m.slot === 'none', `${label}: рядок поради ${advice ? 'видно' : 'схований'}`).toBe(!advice);
        expect(m.head, `${label}: шапка не вища за ${max} px`).toBeLessThanOrEqual(max);
        expect(m.chips.length, `${label}: доба, загроза, баланс, боєготові`).toBe(4);
        for (const c of m.chips) {
          expect(c.left, `${label}: чип «${c.text}» у вікні`).toBeGreaterThanOrEqual(0);
          expect(c.right, `${label}: чип «${c.text}» — ліворуч від кнопок часу`).toBeLessThanOrEqual(m.tick.left);
          expect(c.bottom, `${label}: чип «${c.text}» — у першому ряду`).toBeLessThanOrEqual(m.menu.top + 0.5);
        }
        expect(m.chips.map((c) => c.text.replace(/[\d\s].*/s, '')).slice(1), `${label}: слова чипів — у DOM`).toEqual([
          'Загроза',
          'Баланс:',
          'Боєготові:',
        ]);
        expect(Math.max(...m.words), `${label}: слів чипів не видно`).toBeLessThanOrEqual(1);
        expect(Math.min(...m.words), `${label}: слова чипів чує зчитувач (не display: none)`).toBeGreaterThan(0);
        expect(Math.min(...m.icons), `${label}: значок на місці кожного слова`).toBeGreaterThanOrEqual(6);
        expect(Math.min(m.tick.w, m.tick.h), `${label}: кнопка часу — ціль дотику 44 px`).toBeGreaterThanOrEqual(44);
        expect(m.progress, `${label}: чип доби схований`).toBe('none');
        for (const [name, b] of [
          ['«Меню»', m.menu],
          ['«?»', m.help],
        ] as const) {
          expect(b.top, `${label}: ${name} під кнопками часу`).toBeGreaterThanOrEqual(m.tickBottom - 1);
          expect(b.bottom, `${label}: ${name} у межах шапки`).toBeLessThanOrEqual(m.headBottom + 0.5);
          expect(b.left, `${label}: ${name} за лівим краєм`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${label}: ${name} за правим краєм`).toBeLessThanOrEqual(m.vw);
          expect(Math.min(b.w, b.h), `${label}: ${name} — ціль дотику 44 px`).toBeGreaterThanOrEqual(44);
        }
        expect(m.menu.top, `${label}: «Меню» і «?» в одному рядку`).toBeCloseTo(m.help.top, 0);
      }
      // ADR-0364 п. 14: ланцюжок згорнутої «Мети» — одним рядом (від 475 px він переносився, стоячи поруч із заголовком)
      const tops = await page
        .locator('#goal-panel .chain-pic')
        .evaluateAll((p) => p.filter((e) => e.getClientRects().length > 0).map((e) => Math.round(e.getBoundingClientRect().top)));
      if (w > 320) expect(new Set(tops).size, `${w} × ${h}: «Мета» — один ряд картинок`).toBe(1);
      // числа 42-ї доби з 12 бійцями (стани таблиці п. 19) — та сама межа трьома мовами
      for (const lang of ['uk', 'en', 'de']) {
        await page.goto('./?lang=' + lang);
        await page.locator('#btn-start-new').tap();
        await page.locator('#btn-new-game-start').tap();
        await expect(page.locator('#next-step')).toBeVisible();
        await page.evaluate(() => {
          const put = (id: string, f: (s: string) => string): void => {
            const e = document.getElementById(id)!;
            e.textContent = f(e.textContent!);
          };
          put('clock', (s) => s.replace(/\d+ /, '42 '));
          put('threat-num', () => '27');
          put('money', () => '9999');
          put('money-rate', (s) => s.replace(/\d+/, '93'));
          put('ready', () => '8/12');
        });
        const m = await header(page, true);
        expect(m.head, `${w} × ${h}, ${lang}, 12 бійців: шапка не вища за ${max} px`).toBeLessThanOrEqual(max);
      }
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// ADR-0364 п. 13: iPad у портреті — чипи словами й усі кнопки першим рядом, порада — другим; вузьке вікно Split View (504 px),
// де чипи стали б стовпчиком, — як до п80.4, не вище за 170 px (німецькою на `main` — 169,7)
for (const [w, h, max, rows] of [
  [834, 1194, 122, 2],
  [600, 900, 122, 2],
  [580, 1000, 122, 2], // межа двох рядів (п80.4: ≈ 580 px, а не 480, як в ADR-0364 п. 13)
  [504, 1000, 170, 3],
] as const) {
  test.describe(`п80.4: шапка iPad у портреті — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, viewport: { width: w, height: h } });
    test(`п80.4: рядів — ${rows}, чипи словами, ≤ ${max} px — ${w} × ${h}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
      for (const lang of ['uk', 'en', 'de']) {
        await page.goto('./?lang=' + lang);
        if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').tap();
        await page.locator('#btn-start-new').tap();
        await page.locator('#btn-new-game-start').tap();
        await expect(page.locator('#geo-tabs')).toBeVisible();
        const m = await header(page, true);
        const label = `${w} × ${h}, ${lang}`;
        expect(m.head, `${label}: висота шапки`).toBeLessThanOrEqual(max);
        const beside = m.chips.every((c) => c.right <= m.tick.left);
        expect(beside, `${label}: чипи поруч із кнопками`).toBe(rows === 2);
        expect(m.menu.top, `${label}: «Меню» — у ряду кнопок часу`).toBeCloseTo(m.tick.top, 0);
        expect(Math.min(...m.words), `${label}: слова чипів видно`).toBeGreaterThan(20);
        expect(Math.max(...m.icons), `${label}: значків немає`).toBe(0);
      }
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// Вікна телефона й iPad — ті самі, що в наборах дотику й малих вікон acceptance (TOUCH_WINDOWS, SMALL_PHONE_WINDOWS).
const HELP_WINDOWS: readonly { width: number; height: number; isMobile: boolean }[] = [
  { width: 834, height: 1194, isMobile: false },
  { width: 1194, height: 834, isMobile: false },
  { width: 440, height: 956, isMobile: true },
  { width: 956, height: 440, isMobile: true },
  { width: 390, height: 844, isMobile: true },
  { width: 844, height: 390, isMobile: true },
  { width: 375, height: 667, isMobile: true },
  { width: 320, height: 568, isMobile: true },
  { width: 568, height: 320, isMobile: true },
];
for (const win of HELP_WINDOWS) {
  test.describe(`#769: «Як грати» — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });

    test(`#769: смуга вкладок «Як грати» на одній висоті — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('./');
      await expect(page.locator('#help-screen .help-box')).toBeVisible();
      const ids = await page.locator('#help-screen .help-tabs [id^="btn-help-tab-"]').evaluateAll((b) => b.map((x) => x.id));
      expect(ids.length, 'вкладок «Як грати»').toBe(7);
      const tops: number[] = [];
      for (const id of ids) {
        await page.locator('#' + id).tap();
        tops.push(
          await page.evaluate(() => {
            document.getElementById('help-screen')!.scrollTop = 0; // аудит: прокрутка від tap не зсуває вимір
            return Math.round(document.querySelector('#help-screen .help-tabs')!.getBoundingClientRect().top);
          })
        );
      }
      expect(new Set(tops).size, `смуга вкладок «Як грати» стрибає: ${tops.join(' / ')} px`).toBe(1);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// п45.4 (Т.445, ADR-0285, 244 (в)): на низькому вікні (≤ 500 px) картина бази — смуга поверхів 280 px заввишки; до п45.4 тло
// стале 771 × 430, і на сцені ширшій за 771 px праворуч лишалась порожня смуга (956 × 440 — 61 px, 915 × 412 — 20). Тепер тло —
// на всю ширину сцени (вужча — з п81.2 поверхи на ширину, без гортання вбік); 12 місць — у кадрі, ціль ≥ 44 px (ADR-0201)
const BASE_PIC_WINDOWS = [
  { width: 956, height: 440, pans: false },
  { width: 915, height: 412, pans: false },
  { width: 1100, height: 500, pans: false }, // найширша сцена з дотиком і смугою вкладок (аудит PR #833)
  { width: 844, height: 390, pans: false }, // п81.2 (ADR-0365 п. 8): поверхи на ширину — до нього гортались вбік
  { width: 568, height: 320, pans: false },
] as const;
for (const win of BASE_PIC_WINDOWS) {
  const label = `${win.width} × ${win.height}`;
  test.describe(`244 (в): картина бази на всю ширину — ${label}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: win.width, height: win.height } });

    test(`244 (в): без смуги праворуч від картини бази — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.tutorial', 'off');
      });
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#btn-new-game-start').tap();
      await page.locator('#geo-tab-base').tap();
      await expect(page.locator('#base-view .bv-place')).toHaveCount(12);
      const m = await page.evaluate(() => {
        const sc = document.querySelector<HTMLElement>('#base-view .bv-scroll')!;
        const s = sc.getBoundingClientRect();
        const p = document.querySelector('#base-view .bv-pic')!.getBoundingClientRect();
        const places = [...document.querySelectorAll('#base-view .bv-place')].map((e) => e.getBoundingClientRect());
        return {
          gap: s.left + sc.scrollWidth - sc.scrollLeft - p.right, // праворуч від тла в межах гортання
          ratio: p.width / p.height,
          pans: sc.scrollWidth > sc.clientWidth,
          top: Math.min(...places.map((r) => r.top)) - s.top,
          bottom: s.bottom - Math.max(...places.map((r) => r.bottom)),
          minH: Math.min(...places.map((r) => r.height)),
        };
      });
      expect(m.gap, `${label}: порожня смуга праворуч від картини бази`).toBeLessThanOrEqual(0.5);
      expect(m.ratio, `${label}: пропорція тла 1376 × 768`).toBeCloseTo(1376 / 768, 1);
      expect(m.pans, `${label}: гортання вбік`).toBe(win.pans);
      expect(m.top, `${label}: верхній поверх — у кадрі`).toBeGreaterThanOrEqual(0);
      expect(m.bottom, `${label}: нижній поверх — у кадрі`).toBeGreaterThanOrEqual(0);
      expect(m.minH, `${label}: ціль місця ≥ 44 px (ADR-0201)`).toBeGreaterThanOrEqual(44);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// #1039 (відгук власника 18.12): на телефоні колонка стану в бою стояла приглушеною під полем — «Ростер загону» ≈ 1240 px
// прокрутки на 390 × 844. У бою її немає (геосцену з «Ростером» стереже acceptance).
for (const [w, h] of [
  [390, 844],
  [440, 956],
  [844, 390],
  [568, 320],
  [768, 1024],
] as const) {
  test.describe(`#1039: бій без «Ростера» — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });

    test(`#1039: у бою «Ростера загону» немає — ${w} × ${h}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.tutorial', 'off');
      });
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.tap();
      await page.locator('#btn-start-scenarios').tap();
      await page.locator('.scenario-item[data-scenario="kinds"]').tap();
      await expect(page.locator('#geo-panel')).toBeVisible();
      await page.locator('#ops button.mission').first().dispatchEvent('click'); // «Операції» — на вкладці «Мапа», можуть бути нижче вікна
      await page.locator('#btn-deploy').tap();
      await expect(page.locator('#battle-panel')).toBeVisible();
      await expect(page.locator('#roster')).toBeHidden();
      const tail = await page.evaluate(() => {
        const panel = document.getElementById('battle-panel')!.getBoundingClientRect();
        return document.documentElement.scrollHeight - (panel.bottom + window.scrollY);
      });
      expect(tail, `${w} × ${h}: під панеллю бою — не більше полів сторінки`).toBeLessThanOrEqual(24);
      expect(errors).toEqual([]);
    });
  });
}
