// e2e/english.scenario.ts — гейти англійської на п'яти вікнах (п55.8, Т.533, ADR-0301): 1366 × 768, 834 × 1194, 375 × 667,
// 320 × 568, 568 × 320. Той самий прохід (старт, «Як грати» по вкладках, налаштування, сценарії, нова гра, геосцена по
// вкладках, «Меню», спорядження, бій) іде українською й англійською; для англійської:
// (1) у видимому тексті й атрибутах (title, aria-label, alt, placeholder) кирилиці немає — крім елементів з lang="uk"
//     (назва мови «Українська» в перемикачі);
// (2) нічого, чого немає в українській, не виходить за край вікна чи свого контейнера (текст не обрізано понад українську);
// (3) вікон і блоків із вертикальною прокруткою не більше, ніж в українській;
// (4) перемикач мови на старті й у «Налаштуваннях» працює без перезапуску, вибір переживає перезавантаження;
// (5) мова змінюється посеред партії (геосцена → спорядження → бій): партія (місії, журнал, цифри шапки) та сама, спорядження й бій відкриваються. Текст на полотні (canvas) не міряється — лише DOM; обрізання — по ширині.
// Гру не змінює; вади гри — Issue, не правка тут.
import { expect, test, type Page } from '@playwright/test';

const SEED = 42;
const PRESET = 'норма';

const WINDOWS = [
  { width: 1366, height: 768, touch: false, mobile: false },
  { width: 834, height: 1194, touch: true, mobile: false },
  { width: 375, height: 667, touch: true, mobile: true },
  { width: 320, height: 568, touch: true, mobile: true },
  { width: 568, height: 320, touch: true, mobile: true },
] as const;

type Lang = 'uk' | 'en';

interface Metrics {
  cyrillic: string[]; // видимі рядки й атрибути з кирилицею
  cut: string[]; // елементи з текстом, обрізані за край вікна чи контейнера (по ширині)
  clipped: string[]; // елементи з overflow: hidden, у яких текст ширший за блок
  scrolls: string[]; // блоки з вертикальною прокруткою
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Виміри видимого екрана; виконується в браузері. Опис елемента — з тегів, id і класів (однаковий в обох мовах).
async function measure(page: Page): Promise<Metrics> {
  return page.evaluate(() => {
    // «Мова · Language» — навмисно двомовний заголовок розділу мови (ADR-0301): його знайде й той, хто опинився в чужій мові
    const BILINGUAL = 'Мова · Language';
    const CYR = /[Ѐ-ӿ]/;
    const ATTRS = ['title', 'aria-label', 'alt', 'placeholder'];
    const vw = window.innerWidth;
    const desc = (e: Element): string => {
      const parts: string[] = [];
      let cur: Element | null = e;
      for (let i = 0; cur && cur !== document.body && i < 3; i++, cur = cur.parentElement) {
        parts.unshift(cur.tagName.toLowerCase() + (cur.id ? '#' + cur.id : '') + (cur.classList[0] ? '.' + cur.classList[0] : ''));
      }
      return parts.join(' > ');
    };
    const shown = (e: Element): boolean => {
      const r = e.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      for (let cur: Element | null = e; cur; cur = cur.parentElement) {
        const s = getComputedStyle(cur);
        if (s.visibility === 'hidden' || s.display === 'none') return false;
      }
      return true;
    };
    // прямокутник, що лишається видимим після обрізання предками з overflow ≠ visible
    const visibleRect = (e: Element): { left: number; right: number; top: number; bottom: number } | null => {
      const r = e.getBoundingClientRect();
      let box = { left: Math.max(r.left, 0), right: Math.min(r.right, vw), top: r.top, bottom: r.bottom };
      for (let cur = e.parentElement; cur && cur !== document.documentElement; cur = cur.parentElement) {
        const s = getComputedStyle(cur);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const p = cur.getBoundingClientRect();
        box = {
          left: Math.max(box.left, p.left),
          right: Math.min(box.right, p.right),
          top: Math.max(box.top, p.top),
          bottom: Math.min(box.bottom, p.bottom),
        };
      }
      return box.right > box.left && box.bottom > box.top ? box : null;
    };
    const out: Metrics = { cyrillic: [], cut: [], clipped: [], scrolls: [] };
    const uk = (e: Element): boolean => e.closest('[lang="uk"]') !== null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hasOwnText = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      const text = (n.textContent ?? '').trim();
      if (!p || !text || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(p.tagName) || !shown(p)) continue;
      hasOwnText.add(p);
      if (CYR.test(text) && text !== BILINGUAL && !uk(p) && !p.closest('[data-e2e-old]'))
        out.cyrillic.push(desc(p) + ': ' + text.slice(0, 60));
    }
    for (const e of document.body.querySelectorAll('*')) {
      if (!shown(e) || uk(e) || e.closest('[data-e2e-old]')) continue;
      for (const a of ATTRS) {
        const v = e.getAttribute(a);
        if (v && CYR.test(v) && v !== BILINGUAL) out.cyrillic.push(desc(e) + '[' + a + ']: ' + v.slice(0, 60));
      }
    }
    if (CYR.test(document.title)) out.cyrillic.push('title: ' + document.title);
    for (const e of hasOwnText) {
      const r = e.getBoundingClientRect();
      const v = visibleRect(e);
      if (v === null) continue; // повністю поза прокрученим контейнером — не вада (списки з прокруткою)
      if (v.left > r.left + 1.5 || v.right < r.right - 1.5) out.cut.push(desc(e));
      const s = getComputedStyle(e);
      if ((s.overflowX === 'hidden' || s.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + 2) out.clipped.push(desc(e));
    }
    for (const e of document.body.querySelectorAll('*')) {
      if (!shown(e)) continue;
      const s = getComputedStyle(e);
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1) out.scrolls.push(desc(e));
    }
    if (document.documentElement.scrollWidth > vw)
      out.cut.push('document: scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
    for (const k of ['cut', 'clipped', 'scrolls'] as const) out[k].sort(); // з повторами: кількість теж порівнюється
    return out;
  });
}

type Run = Record<string, Metrics>;

// Відомі вади гри, знайдені цими гейтами: Issue відкрито, тут не правиться; після виправлення — прибрати рядок.
const KNOWN: readonly { screen: string; kind: keyof Metrics; desc: string; count: number }[] = [
  // #962: «Industrial Zone» ширша за плитку району в «Як грати» → «Місто» (обрізана на 375 × 667 і 834 × 1194); одна плитка
  { screen: 'help btn-help-tab-city', kind: 'clipped', desc: 'ul > li.help-pics > span.help-district', count: 1 },
];

// Англійська не гірша за українську: нової кирилиці немає, нічого нового (і не більше разів) не обрізано й не прокручується.
// Записи журналу, зроблені до перемикання мови, позначено `data-e2e-old` і з перевірки кирилиці виключено: журнал — історія,
// записи лишаються мовою, якою їх записано (ADR-0303 п. 12, #963 — норма, а не вада).
function expectNotWorse(label: string, uk: Run, en: Run): void {
  expect(Object.keys(en), `${label}: ті самі екрани`).toEqual(Object.keys(uk));
  const count = (list: readonly string[], d: string): number => list.filter((x) => x === d).length;
  for (const [screen, m] of Object.entries(en)) {
    const base = uk[screen]!;
    expect(m.cyrillic, `${label}, ${screen}: кирилиця в англійській`).toEqual([]);
    for (const k of ['cut', 'clipped', 'scrolls'] as const) {
      const worse = [...new Set(m[k])].filter((d) => {
        const allowed = count(base[k], d) + (KNOWN.find((x) => x.screen === screen && x.kind === k && x.desc === d)?.count ?? 0);
        return count(m[k], d) > allowed;
      });
      expect(worse, `${label}, ${screen}: англійською побільшало «${k}» проти української`).toEqual([]);
    }
  }
}

type Win = (typeof WINDOWS)[number];

function helpers(page: Page, win: Win) {
  const tap = (sel: string) => (win.touch ? page.locator(sel).tap() : page.locator(sel).click());
  // картка поради й сюжетна картка накривають кнопки геосцени
  const clearCards = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      if (await page.locator('#tut-card').isVisible()) await tap('#btn-tut-ok');
      else if (await page.locator('#story-card').isVisible()) await page.locator('#story-card .story-pick').first().click();
      else return;
    }
  };
  // перша місія сіду: тіки до кнопки місії
  const tickToMission = async (): Promise<void> => {
    for (let i = 0; i < 200 && !(await page.locator('#ops button.mission').first().isVisible()); i++) {
      await clearCards();
      if (await page.locator('#ops button.mission').first().isVisible()) break;
      await tap('#btn-tick');
    }
    await clearCards();
  };
  const noTutorial = async (): Promise<void> => {
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
  };
  return { tap, clearCards, tickToMission, noTutorial };
}

// Прохід від стартового екрана до бою; кожен екран — виміри. Починає з першого запуску («Як грати» поверх старту).
async function flow(page: Page, win: Win, lang: Lang, midSwitch: boolean): Promise<Run> {
  const { tap, clearCards, tickToMission } = helpers(page, win);
  const run: Run = {};
  const snap = async (name: string): Promise<void> => {
    run[name] = await measure(page);
  };
  // кожен прохід — з чистого сховища (без сейва й вкладки геосцени попереднього проходу), лише навчання вимкнено
  await page.goto(`./?lang=${lang}`);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto(`./?lang=${lang}`);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  // перший запуск показує «Як грати» сам; повторний прохід у тому самому контексті відкриває його зі старту
  if (!(await page.locator('#btn-help-close').isVisible())) await tap('#btn-start-help');
  await expect(page.locator('#btn-help-close')).toBeVisible();
  const tabs = await page.locator('#help-screen .help-tabs [id^="btn-help-tab-"]').evaluateAll((b) => b.map((x) => x.id));
  expect(tabs.length, 'вкладок «Як грати»').toBe(7);
  for (const id of tabs) {
    await tap('#' + id);
    await snap('help ' + id);
  }
  await tap('#btn-help-close');
  await expect(page.locator('#btn-start-new')).toBeVisible();
  await snap('start');
  await tap('#btn-start-settings');
  await expect(page.locator('#settings-lang')).toBeVisible();
  await snap('settings');
  await tap('#settings-close');
  await tap('#btn-start-scenarios');
  await snap('scenarios');
  await tap('#btn-scenario-cancel');
  await tap('#btn-start-new');
  await tap('#new-game-more summary');
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
  await snap('new game');
  await tap('#btn-new-game-start');
  await expect(page.locator('#btn-tick')).toBeVisible();
  await expect(page.locator('#story-card, #tut-card').first(), 'сюжетна картка початку партії').toBeVisible({ timeout: 5000 });
  await snap('story card');
  await clearCards();
  // смуга вкладок є лише на вікнах, де геосцена поділена на вкладки (на широкому вікні кнопки сховані)
  const geoTabs = await page
    .locator('#geo-tabs button[id^="geo-tab-"]')
    .evaluateAll((b) => b.filter((x) => x.getBoundingClientRect().width > 0).map((x) => x.id));
  for (const id of geoTabs) {
    await tap('#' + id);
    await snap('geo ' + id);
  }
  if (geoTabs.length === 0) await snap('geo');
  if (geoTabs.includes('geo-tab-map')) await tap('#geo-tab-map');
  await tickToMission();
  await snap('geo with mission');
  await tap('#btn-menu');
  await snap('menu');
  await tap('#btn-menu-settings');
  await snap('settings in game');
  if (midSwitch) {
    // мова — посеред партії: кнопка «English» у «Налаштуваннях» (без перезапуску), решта проходу — вже англійською
    const state = () =>
      page.evaluate(() => ({
        missions: document.querySelectorAll('#ops button.mission').length,
        log: document.querySelectorAll('#log > li').length,
        topbar: (document.getElementById('topbar')?.textContent ?? '').replace(/\D+/g, ' ').trim(), // доба, гроші, ресурси — цифри
      }));
    const before = await state();
    await page.evaluate(() => document.querySelectorAll('#log > li').forEach((li) => li.setAttribute('data-e2e-old', '1')));
    await tap('#settings-lang-en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await state(), 'партія не перезапустилась: місії, журнал і цифри шапки ті самі').toEqual(before);
    await snap('settings switched');
  }
  await tap('#settings-close');
  await expect(page.locator('#ops button.mission').first()).toBeVisible();
  await tap('#ops button.mission');
  await expect(page.locator('#btn-deploy')).toBeVisible();
  await snap('loadout');
  await tap('#btn-deploy');
  await expect(page.locator('#battle')).toBeVisible();
  await snap('battle');
  return run;
}

for (const win of WINDOWS) {
  const label = `${win.width} × ${win.height}`;
  test.describe(`англійська — ${label}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.mobile, viewport: { width: win.width, height: win.height } });
    test.setTimeout(480_000); // два проходи від старту до бою

    test(`прохід англійською не гірший за український — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await helpers(page, win).noTutorial();
      const uk = await flow(page, win, 'uk', false);
      const en = await flow(page, win, 'en', false);
      expectNotWorse(label, uk, en);
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    test(`перемикач мови на старті й у «Налаштуваннях» — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { tap } = helpers(page, win);
      await helpers(page, win).noTutorial();
      await page.goto('./?lang=uk');
      await tap('#btn-help-close');
      await expect(page.locator('#btn-start-lang')).toBeVisible();
      // п56.5: німецьку пропонують і без `?lang=de` — дві інші мови посиланнями
      await expect(page.locator('.start-version .start-link[lang]')).toHaveText(['English', 'Deutsch']);
      const ukStart = await page.locator('#btn-start-new').innerText();
      await tap('#btn-start-lang'); // «English» на старті
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const enStart = await page.locator('#btn-start-new').innerText();
      expect(enStart, 'напис «Нова гра» змінився').not.toBe(ukStart);
      expect((await measure(page)).cyrillic, 'кирилиця на старті англійською').toEqual([]);
      // вибір переживає перезавантаження без ?lang= (мова браузера тут — українська)
      await page.goto('./');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      if (await page.locator('#btn-help-close').isVisible()) await tap('#btn-help-close');
      await tap('#btn-start-settings');
      await expect(page.locator('#settings-lang-en')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#settings-lang-uk')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#settings-lang-de')).toHaveAttribute('aria-pressed', 'false');
      await tap('#settings-lang-uk'); // назад — з налаштувань
      await expect(page.locator('html')).toHaveAttribute('lang', 'uk');
      await expect(page.locator('#settings-lang-uk')).toHaveAttribute('aria-pressed', 'true');
      await tap('#settings-close');
      await expect(page.locator('#btn-start-lang'), 'перемикач на старті — «English» після повернення').toHaveText('English');
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    // п56.2 (Т.551, ADR-0303 п. 5, 13): перемикач — три мови: на старті дві інші посиланнями в одному рядку, у
    // «Налаштуваннях» три кнопки в один ряд без виходу за край; п56.5 — вибір німецької переживає перезавантаження
    test(`три мови з ?lang=de — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { tap } = helpers(page, win);
      await helpers(page, win).noTutorial();
      await page.goto('./?lang=de');
      if (await page.locator('#btn-help-close').isVisible()) await tap('#btn-help-close');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.locator('#btn-start-new')).toHaveText('Neues Spiel');
      const links = page.locator('.start-version .start-link[lang]');
      await expect(links).toHaveText(['Українська', 'English']);
      const tops = await links.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(tops).size, 'посилання мов — в одному рядку').toBe(1);
      await tap('#btn-start-lang2'); // «English»
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(links).toHaveText(['Українська', 'Deutsch']);
      await tap('#btn-start-settings');
      const buttons = page.locator('#settings-lang button');
      await expect(buttons).toHaveText(['Українська', 'English', 'Deutsch']);
      const rowTops = await buttons.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(rowTops).size, 'кнопки мов — в одному ряду').toBe(1);
      await tap('#settings-lang-de');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.locator('#settings-lang-de')).toHaveAttribute('aria-pressed', 'true');
      // ряд мов і кнопки тем (найдовша — «Dämmerung», ADR-0303 п. 14) не ширші за вікно «Налаштувань»
      const fit = await page.evaluate(() => {
        const panel = document.querySelector('#settings-dialog .panel')!.getBoundingClientRect();
        const row = document.getElementById('settings-lang')!;
        const cut = [...document.querySelectorAll('#settings-theme button')].filter((e) => e.scrollWidth > e.clientWidth);
        return { rowOut: row.getBoundingClientRect().right > panel.right + 0.5 || row.scrollWidth > row.clientWidth, cut: cut.length };
      });
      expect(fit, 'ряд мов у межах вікна, назви тем не обрізано').toEqual({ rowOut: false, cut: 0 });
      await expect(page.locator('#settings-close')).toHaveText('Schließen');
      expect((await measure(page)).cyrillic, 'кирилиця німецькою — лише назви мов з lang="uk"').toEqual([]);
      await page.goto('./'); // вибір з «Налаштувань» — без ?lang= (мова браузера тут — українська)
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    test(`мова посеред партії без перезапуску — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await helpers(page, win).noTutorial();
      const uk = await flow(page, win, 'uk', false);
      const mid = await flow(page, win, 'uk', true);
      // до перемикання — та сама українська; після — англійська: екрани «settings switched», «loadout», «battle»
      const after = ['settings switched', 'loadout', 'battle'];
      const sub = (r: Run): Run => Object.fromEntries(after.map((k) => [k, r[k]!]));
      const ukSub = sub({ ...uk, 'settings switched': uk['settings in game']! });
      expectNotWorse(label + ' (посеред партії)', ukSub, sub(mid));
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });
  });
}
