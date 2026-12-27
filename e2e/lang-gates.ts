// e2e/lang-gates.ts — спільна частина гейтів мов на п'яти вікнах (англійська — п55.8, Т.533, ADR-0301; німецька — п56.8,
// Т.557, ADR-0303): виміри екрана, прохід від старту до бою, порівняння «не гірше за українську». Сценарії:
// `english.scenario.ts`, `german.scenario.ts`. Гру не змінює; вади гри — Issue, не правка тут.
import { expect, type Page } from '@playwright/test';

const SEED = 42;
const PRESET = 'норма';

export const WINDOWS = [
  { width: 1366, height: 768, touch: false, mobile: false },
  { width: 834, height: 1194, touch: true, mobile: false },
  { width: 375, height: 667, touch: true, mobile: true },
  { width: 320, height: 568, touch: true, mobile: true },
  { width: 568, height: 320, touch: true, mobile: true },
] as const;

export type Lang = 'uk' | 'en' | 'de';

export interface Metrics {
  cyrillic: string[]; // видимі рядки й атрибути з кирилицею
  cut: string[]; // елементи з текстом, обрізані за край вікна чи контейнера (по ширині)
  clipped: string[]; // елементи з overflow: hidden, у яких текст ширший за блок
  scrolls: string[]; // блоки з вертикальною прокруткою
}

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Виміри видимого екрана; виконується в браузері. Опис елемента — з тегів, id і класів (однаковий в обох мовах).
export async function measure(page: Page): Promise<Metrics> {
  return page.evaluate(() => {
    // «Мова · Language» — навмисно двомовний заголовок розділу мови (ADR-0301): його знайде й той, хто опинився в чужій мові
    const BILINGUAL = 'Мова · Language';
    const CYR = /[Ѐ-ӿ]/;
    const ATTRS = ['title', 'aria-label', 'alt', 'placeholder'];
    const vw = document.documentElement.clientWidth;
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

export type Run = Record<string, Metrics>;

// Відомі вади гри, знайдені цими гейтами: Issue відкрито, тут не правиться; після виправлення — прибрати рядок.
// #962 закрито в п56.7 (довга назва району — другим рядком): відомих вад англійської немає, перелік лишено для наступних
const KNOWN: readonly { screen: string; kind: keyof Metrics; desc: string; count: number }[] = [];

// Англійська не гірша за українську: нової кирилиці немає, нічого нового (і не більше разів) не обрізано й не прокручується.
// Записи журналу, зроблені до перемикання мови, позначено `data-e2e-old` і з перевірки кирилиці виключено: журнал — історія,
// записи лишаються мовою, якою їх записано (ADR-0303 п. 12, #963 — норма, а не вада).
export function expectNotWorse(label: string, uk: Run, en: Run): void {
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

export type Win = (typeof WINDOWS)[number];

export function helpers(page: Page, win: Win) {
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
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
    });
  };
  return { tap, clearCards, tickToMission, noTutorial };
}

// Прохід від стартового екрана до бою; кожен екран — виміри. Починає з першого запуску («Як грати» поверх старту).
export async function flow(
  page: Page,
  win: Win,
  lang: Lang,
  midSwitch: Lang | null,
  atBattle?: (page: Page) => Promise<void>
): Promise<Run> {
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
    localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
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
    // мова — посеред партії: кнопка мови (`midSwitch`) у «Налаштуваннях» (без перезапуску), решта проходу — вже англійською
    const state = () =>
      page.evaluate(() => ({
        missions: document.querySelectorAll('#ops button.mission').length,
        log: document.querySelectorAll('#log > li').length,
        topbar: (document.getElementById('topbar')?.textContent ?? '').replace(/\D+/g, ' ').trim(), // доба, гроші, ресурси — цифри
      }));
    const before = await state();
    await page.evaluate(() => document.querySelectorAll('#log > li').forEach((li) => li.setAttribute('data-e2e-old', '1')));
    await tap(`#settings-lang-${midSwitch}`);
    await expect(page.locator('html')).toHaveAttribute('lang', midSwitch);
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
  await atBattle?.(page);
  return run;
}
