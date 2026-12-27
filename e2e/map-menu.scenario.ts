// e2e/map-menu.scenario.ts — п42.4 (Т.420; ADR-0281, рішення власника Д-Б): тап по зонду, інциденту чи ангару на
// геосцені відкриває меню з тими самими кнопками, що в рядку «Операцій»; рядок «Операцій» лишається. На 1366 × 768 і
// 834 × 1194 меню — біля точки тапу, у межах сцени мапи; на 390 × 844 і 568 × 320 — знизу, у межах вікна; кнопки — не
// менші за 44 px на дотику (ADR-0200). Кнопка меню запускає ту саму дію: «✦ Перехопити» — погоня, «▶ Премія» —
// вікно «Спорядження». Ангар без дій — картка району (п42.3). Партія — нова, сід 42, «норма»; зонд у повітрі — тіками,
// інцидент — у сейві (як e2e/hangar.scenario.ts).
// ADR-0364 п. 9–12 (EARS 5–8): перехід до кожної з трьох машин з мапи й «Док» — картка чи панель «Ангара» перед очима; на
// вкладках — «Вузол», де картки не стають в один ряд — плитки ≥ 44 px з крапкою «чекає дія»; число — на вкладці й заголовку.
// п80.6 (Т.768): «Наступний крок» і тап по ангару без дій — до картки кожної машини; дії «Ангара» — з картки №2 і №3.
import { expect, test, type Page } from '@playwright/test';
import { hangarPos } from '../src/core/intercept';
import type { GeoState } from '../src/core/geo';
import type { RegionId } from '../src/core/regions';
import { showFighter } from './hangar-tab';

const WINDOWS = [
  { label: '1366 × 768', width: 1366, height: 768, touch: false, sheet: false },
  { label: '834 × 1194', width: 834, height: 1194, touch: true, sheet: false },
  { label: '390 × 844', width: 390, height: 844, touch: true, sheet: true },
  { label: '568 × 320', width: 568, height: 320, touch: true, sheet: true },
];

const GCELL = 48; // src/ui/grid.ts

async function newParty(page: Page, lang?: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  await page.goto(lang === undefined ? './' : `./?lang=${lang}`);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo')).toBeVisible();
  return errors;
}

// Сейв партії зі сторінки (слот 1; ключі зонда на диску — `ufo`, Т.218) — стан ядра для клітинок об'єктів; edit — змінити й завантажити назад
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = { state: Record<string, any> };
async function viaSave(page: Page, edit?: (raw: Raw) => void): Promise<Raw> {
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  if (edit !== undefined) edit(raw);
  await page.evaluate(
    ([data, load]) => {
      if (load) {
        localStorage.setItem('rubezh.save.1', data);
        (document.getElementById('btn-load-1') as HTMLButtonElement).click();
      }
      document.getElementById('btn-save-close')?.click();
    },
    [JSON.stringify(raw), edit !== undefined] as const
  );
  await expect(page.locator('#save-dialog')).toBeHidden();
  return raw;
}

// Тап по центру клітинки мапи (x, y — клітинка світу)
async function tapCell(page: Page, cell: { x: number; y: number }, touch: boolean): Promise<void> {
  const point = async (): Promise<{ x: number; y: number }> => {
    const r = (await page.locator('#geo').boundingBox())!;
    return { x: r.x + ((cell.x + 0.5) * GCELL * r.width) / 768, y: r.y + ((cell.y + 0.5) * GCELL * r.height) / 432 };
  };
  let p = await point();
  // альбом 568 × 320: низ мапи може бути нижче вікна; після «Ангар» верх мапи — під липкою шапкою (Т.758: картки
  // «Ангара» вищі, сторінка прокручується далі) — прокрутити точку до середини вікна
  const h = page.viewportSize()!.height;
  const covered = await page.evaluate((q) => document.elementFromPoint(q.x, q.y)?.closest('#topbar') != null, p);
  if (covered || p.y < 8 || p.y > h - 8) {
    await page.evaluate((dy) => scrollBy(0, dy), p.y - h / 2);
    p = await point();
  }
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

async function expectPlaced(page: Page, sheet: boolean): Promise<void> {
  const g = await page.evaluate(() => {
    const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const m = r('#map-menu');
    const s = r('#geo-stage');
    const btns = [...document.querySelectorAll('#map-menu button')].map((b) => b.getBoundingClientRect().height);
    return {
      m: { l: m.left, t: m.top, r: m.right, b: m.bottom },
      s: { l: s.left, t: s.top, r: s.right, b: s.bottom },
      w: innerWidth,
      h: innerHeight,
      btns,
    };
  });
  expect(g.m.l).toBeGreaterThanOrEqual(0);
  expect(g.m.t).toBeGreaterThanOrEqual(0);
  expect(g.m.r).toBeLessThanOrEqual(g.w);
  expect(g.m.b).toBeLessThanOrEqual(g.h);
  if (sheet) expect(g.m.b, 'меню знизу вікна').toBeGreaterThan(g.h / 2);
  else {
    expect(g.m.l, 'меню в межах сцени').toBeGreaterThanOrEqual(g.s.l);
    expect(g.m.r).toBeLessThanOrEqual(g.s.r);
    expect(g.m.t).toBeGreaterThanOrEqual(g.s.t);
    expect(g.m.b).toBeLessThanOrEqual(g.s.b);
  }
  for (const h of g.btns) expect(h, 'кнопка меню ≥ 44 px на дотику — як у «Операціях»').toBeGreaterThanOrEqual(sheet ? 44 : 30);
}

for (const win of WINDOWS) {
  test.describe(`п42.4: ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });

    test(`п42.4: меню дій тапом по зонду й ангару — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      const menu = page.locator('#map-menu');
      await expect(menu).toBeHidden();
      // п59.4 (ADR-0314 п. 7, 16): ангар «Шпилів» (вузол «Рубіж») без дій — картина бази, меню й картки району немає
      const raw0 = await viaSave(page);
      const base = raw0.state.geo.base as { x: number; y: number };
      await tapCell(page, base, win.touch);
      await expect(menu).toBeHidden();
      await expect(page.locator('#region-card')).toBeHidden();
      if (win.touch) {
        await expect(page.locator('body')).toHaveAttribute('data-geo-tab', 'base');
        await page.locator('#geo-tab-map').click();
      } else {
        await expect(page.locator('#geo-view-base')).toHaveAttribute('aria-pressed', 'true');
        await page.locator('#geo-view-city').click();
      }
      for (let i = 0; i < 200 && (await page.locator('#ops .op-air').count()) === 0; i++)
        await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
      await expect(page.locator('#ops .op-air'), 'зонд у повітрі за 200 тіків').toHaveCount(1);
      const raw = await viaSave(page);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const u = (raw.state.geo.ufos as any[]).find((p) => p.detected && p.status === 'летить') as {
        id: string;
        pos: { x: number; y: number };
      };
      await tapCell(page, u.pos, win.touch);
      await expect(menu).toBeVisible();
      await expect(menu.locator('button')).toHaveText(['✦ Перехопити']);
      await expect(page.locator('#ops .op-air button'), 'рядок «Операцій» лишається').toHaveText(['✦ Перехопити']);
      await expect(page.locator('#region-card')).toBeHidden();
      await expectPlaced(page, win.sheet);
      // той самий зонд — закрити; ангар («Шпилі» — вузол) — та сама кнопка
      await tapCell(page, u.pos, win.touch);
      await expect(menu).toBeHidden();
      await tapCell(page, base, win.touch);
      await expect(menu.locator('button'), 'п59.4: під діями — «Ангар»').toHaveText(['✦ Перехопити', 'Ангар']);
      await expect(page.locator('#region-card')).toBeHidden();
      await menu.locator('#mm-hangar').click();
      await expect(menu).toBeHidden();
      await expect(page.locator('#fighter-card-1'), '«Ангар» — картка машини ангара').toBeInViewport();
      if (win.touch) {
        // ADR-0364 п. 11: на вкладках «Ангар» — на «Вузлі»
        await expect(page.locator('body')).toHaveAttribute('data-geo-tab', 'base');
        await page.locator('#geo-tab-map').click();
      }
      await tapCell(page, base, win.touch);
      await menu.locator('button').first().click();
      await expect(menu).toBeHidden();
      await expect(page.locator('#ops .op-air'), 'погоня — та сама дія, що в рядку').toContainText('погоня');
      expect(errors).toEqual([]);
    });

    test(`п80.3: з мапи — до картки кожної машини, «Док» — до «Ангара» — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      const regions: readonly RegionId[] = ['north', 'east', 'south'];
      const raw = await viaSave(page, ({ state }) => {
        const f = state.intercept.fighters[0];
        state.intercept.fighters = regions.map((region, i) => ({ ...f, id: i + 1, region, gunModule: i === 0 }));
        state.workshop.store['gun-module'] = 1; // чекає на №2 і №3, а №1 модуль має
      });
      for (let i = 0; i < 200 && (await page.locator('#ops .op-air').count()) === 0; i++)
        await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
      const tiles = win.touch && win.width < 800;
      const card = (n: number) => page.locator('#fighter-card-' + n);
      const map = async (): Promise<void> => {
        if (win.touch) await page.locator('#geo-tab-map').click();
        else await page.locator('#geo-view-city').click();
        await expect(page.locator('#geo')).toBeVisible();
      };
      // верх вузла — між шапкою й смугою вкладок
      const topInView = (sel: string) =>
        page.locator(sel).evaluate((e) => {
          const y = e.getBoundingClientRect().top;
          const tabbed = document.body.classList.contains('geo-tabbed');
          const bar = document.getElementById('geo-tabs')!.getBoundingClientRect();
          const head = tabbed ? document.getElementById('topbar')!.getBoundingClientRect().bottom : 0;
          return y >= head && y + 24 <= (bar.width > bar.height ? bar.top : innerHeight);
        });
      for (const [i, region] of regions.entries()) {
        const n = i + 1;
        // п81.2 (ADR-0365 п. 11): у портреті телефона картка приміщення ховає «Ангар» — перехід її закриває
        if (tiles && win.width <= 479 && i > 0) {
          await page.locator('#bv-place-1').click();
          await expect(page.locator('#bv-card')).toBeVisible();
          await expect(page.locator('#hangar-panel'), '«Ангар» під карткою').toBeHidden();
        }
        await map();
        if (win.touch) await expect(page.locator('#hangar-panel'), 'на «Мапі» «Ангара» немає').toBeHidden();
        await tapCell(page, hangarPos(region, raw.state.geo as GeoState), win.touch);
        await page.locator('#mm-hangar').click();
        if (win.touch) await expect(page.locator('body')).toHaveAttribute('data-geo-tab', 'base');
        await expect(page.locator('#bv-card')).toBeHidden();
        await expect(page.locator('#fighter .fighter-card:visible')).toHaveCount(tiles ? 1 : 3);
        await expect(card(n)).toBeVisible();
        expect(await topInView(`#fighter-card-${n} .fc-title`), `картка №${n} — у виді`).toBe(true);
      }
      await showFighter(page, 2);
      if (!win.touch) await page.locator('#geo-view-base').click();
      // на телефоні видно лише низ дока (картину обрізано згори) — середина кнопки під заголовком
      await page.locator('#bv-dock').evaluate((b) => (b as HTMLButtonElement).click());
      await expect(page.locator('#geo')).toBeVisible({ visible: !win.touch });
      expect(await topInView('#hangar-panel h2'), '«Док» — панель «Ангар» у виді').toBe(true);
      await expect(card(2), '«Док» обраної машини не міняє').toBeVisible();
      await expect(page.locator('#hangar-pending')).toHaveText('2');
      if (win.touch) await expect(page.locator('#geo-tab-base .tab-badge')).toHaveText('2');
      const picks = await page.locator('.f-pick').evaluateAll((bs) =>
        bs.map((b) => {
          const r = b.getBoundingClientRect();
          return [r.width >= 44 && r.height >= 44, b.getAttribute('aria-pressed'), b.querySelector('.fp-dot') !== null];
        })
      );
      expect(picks).toEqual([
        [tiles, 'false', false],
        [tiles, String(tiles), true],
        [tiles, String(!tiles), true], // без плиток обраною лишилась остання з переходів
      ]);
      expect(errors).toEqual([]);
    });

    // ADR-0364 п. 11, EARS 7: «Наступний крок» і тап по ангару без дій — два інші шляхи до картки кожної з трьох машин
    test(`п80.6: «Наступний крок» і тап по ангару — до картки кожної машини — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      // усі три — поза вузлом «Рубіж»: тап по ангару «Шпилів» без дій відкриває картину бази (ADR-0314 п. 7, не змінено)
      const regions: readonly RegionId[] = ['east', 'south', 'west'];
      const tiles = win.touch && win.width < 800;
      const map = async (): Promise<void> => {
        if (win.touch) await page.locator('#geo-tab-map').click();
        else await page.locator('#geo-view-city').click();
        await expect(page.locator('#geo')).toBeVisible();
      };
      const fleet = (hurt: number | null) =>
        viaSave(page, ({ state }) => {
          const f = state.intercept.fighters[0];
          state.intercept.fighters = regions.map((region, i) => ({ ...f, id: i + 1, region, hp: i + 1 === hurt ? 1 : 4 }));
          state.econ.money = 10_000;
        });
      const expectCard = async (n: number, label: string): Promise<void> => {
        if (win.touch) await expect(page.locator('body'), label).toHaveAttribute('data-geo-tab', 'base');
        await expect(page.locator('#fighter .fighter-card:visible'), label).toHaveCount(tiles ? 1 : 3);
        await expect(page.locator(`#fighter-card-${n} .fc-title`), `${label}: картка №${n} — у виді`).toBeInViewport();
      };
      for (const [i] of regions.entries()) {
        const n = i + 1;
        const raw = await fleet(n);
        await map();
        await page.locator('#next-step').click();
        await expectCard(n, `«Наступний крок», №${n}`);
        await expect(page.locator(n === 1 ? '#btn-repair' : `#btn-repair-${n}`), `№${n}: кнопка поради`).toBeFocused();
        // той самий стан без пошкоджень і без зондів: дій у меню немає — тап по ангару веде в картку, а не в меню
        await fleet(null);
        await map();
        // у колонках усі три картки видно й без тапу — слід переходу: спалах саме на картці №n (клас згасає сам, тож запис)
        await page.evaluate(() => {
          const flashed: string[] = [];
          (window as unknown as { flashed: string[] }).flashed = flashed;
          new MutationObserver((list) => {
            for (const m of list) {
              const t = m.target as HTMLElement;
              if (t.classList.contains('step-target') && !flashed.includes(t.id)) flashed.push(t.id);
            }
          }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
        });
        await tapCell(page, hangarPos(regions[i]!, raw.state.geo as GeoState), win.touch);
        await expect(page.locator('#map-menu'), `№${n}: меню немає`).toBeHidden();
        await expect
          .poll(() => page.evaluate(() => (window as unknown as { flashed: string[] }).flashed), { message: `тап по ангару, №${n}` })
          .toEqual([`fighter-card-${n}`]);
        await expectCard(n, `тап по ангару, №${n}`);
      }
      expect(errors).toEqual([]);
    });

    // ADR-0364 п. 10, EARS 6: усі дії «Ангара» — у картці обраної машини (не першої)
    test(`п80.6: ремонт, модуль, перебазування, навичка й «✦ Перехопити» з картки №2 і №3 — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      await viaSave(page, ({ state }) => {
        const f = state.intercept.fighters[0];
        const pilot = (i: number) => ({ ...f.pilot, callsign: ['Сапсан', 'Шаман', 'Ґрафіт'][i] });
        state.intercept.fighters = (['north', 'east', 'south'] as const).map((region, i) => ({ ...f, id: i + 1, region, pilot: pilot(i) }));
        state.intercept.fighters[1].pilot.downed = 13;
        state.intercept.fighters[2].hp = 1;
        state.workshop.store['gun-module'] = 1;
        state.econ.money = 10_000;
      });
      for (let i = 0; i < 200 && (await page.locator('#ops .op-air').count()) === 0; i++)
        await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
      if (win.touch) await page.locator('#geo-tab-base').click();
      const press = async (id: string): Promise<void> => {
        const b = page.locator('#' + id);
        await (win.touch ? b.tap() : b.click());
      };
      const fighter = async (n: number) => {
        const raw = await viaSave(page);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (raw.state.intercept.fighters as any[])[n - 1];
      };
      await showFighter(page, 2);
      await press('btn-gun-install-2');
      expect((await fighter(2)).gunModule, 'модуль №2').toBe(true);
      // перший доступний вибір звання — кнопка з картки
      const skill = page.locator('#skill-pick-2 button').first();
      await (win.touch ? skill.tap() : skill.click());
      expect((await fighter(2)).pilot.skills, 'навичка №2').toHaveLength(1);
      await showFighter(page, 3);
      await press('btn-assign-3');
      await press('btn-assign-3-west');
      expect((await fighter(3)).region, 'перебазування №3').toBe('west');
      await press('btn-repair-3');
      expect((await fighter(3)).status, 'ремонт №3').toBe('ремонт');
      // погоня — останньою: під час неї збереження вимкнено, тож стан — з картки
      await showFighter(page, 2);
      await press('btn-hangar-chase-2');
      await expect(page.locator('#fighter-card-2 .fc-state'), '«✦ Перехопити» №2').toContainText('погоня');
      expect(errors).toEqual([]);
    });

    test(`п42.4: меню інциденту — три нагороди, «▶ Премія» — «Спорядження» — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      const pos = { x: 2, y: 4 }; // «Порт» (x 0–4)
      await viaSave(page, (raw) => {
        const minute = raw.state.geo.minute as number;
        raw.state.campaign.incidents.list = [
          { id: 'incident1', type: 'ескорт', region: 'west', pos, spawnedAt: minute, expiresAt: minute + 720 },
        ];
        raw.state.campaign.incidents.nextId = 2; // сейв: id інциденту — менший за лічильник
      });
      await expect(page.locator('#ops .op-incident')).toHaveCount(1);
      const menu = page.locator('#map-menu');
      await tapCell(page, pos, win.touch);
      await expect(menu).toBeVisible();
      await expect(menu).toContainText('Ескорт техноманта · «Порт»');
      await expect(menu.locator('button')).toHaveText([/^▶ Премія \d+$/, '▶ Довіра +20', '▶ Трофеї ×2']);
      await expectPlaced(page, win.sheet);
      if (win.height === 320) {
        // альбом: тап ліворуч — меню праворуч, інцидент видно (аудит PR #798)
        await expect(menu).toHaveClass(/mm-right/);
        const r = (await page.locator('#geo').boundingBox())!;
        const left = (await menu.boundingBox())!.x;
        expect(left, 'меню правіше за значок інциденту').toBeGreaterThan(r.x + ((pos.x + 1) * GCELL * r.width) / 768);
      }
      // Escape — закрити (лише ПК), тап поза меню й мапою — закрити
      if (!win.touch) {
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await tapCell(page, pos, win.touch);
        await expect(menu).toBeVisible();
      }
      await menu.locator('button').first().click();
      await expect(menu).toBeHidden();
      await expect(page.locator('#btn-deploy'), 'вікно «Спорядження» — як з рядка «Операцій»').toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}

// #1141 (ADR-0332): дві боєготові машини в ангарі «Шпилів» — у меню ангара й «✦✦ Ланкою», як у меню зонда й рядку
// «Операцій»; кнопки — у межах меню трьома мовами; дотик піднімає обидві
const WING = { uk: '✦✦ Ланкою', en: '✦✦ As a pair', de: '✦✦ Als Rotte' };
for (const win of WINDOWS)
  test.describe(`#1141: ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });
    for (const lang of ['uk', 'en', 'de'] as const)
      test(`#1141: «✦✦ Ланкою» в меню ангара — ${win.label}, ${lang}`, async ({ page }) => {
        const errors = await newParty(page, lang);
        await viaSave(page, (raw) => {
          const list = raw.state.intercept.fighters as { id: number; pilot: object }[];
          const f = list[0]!;
          list.push({ ...structuredClone(f), id: 2 });
        });
        for (let i = 0; i < 200 && (await page.locator('#ops .op-air').count()) === 0; i++)
          await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
        await expect(page.locator('#ops .op-air [id^="btn-wing-"]')).toHaveText(WING[lang]);
        const raw = await viaSave(page);
        const menu = page.locator('#map-menu');
        await tapCell(page, raw.state.geo.base as { x: number; y: number }, win.touch);
        const wing = menu.locator('[id^="mm-btn-wing-"]');
        await expect(wing).toHaveText(WING[lang]);
        await expect(menu.locator('button')).toHaveCount(4); // ланкою, ✦ 1, ✦ 2, «Ангар»
        await expectPlaced(page, win.sheet);
        const over = await menu.evaluate((m) => {
          const box = m.getBoundingClientRect();
          return [...m.querySelectorAll('button')].filter((b) => {
            const r = b.getBoundingClientRect();
            return r.left < box.left || r.right > box.right || b.scrollWidth > b.clientWidth;
          }).length;
        });
        expect(over, 'кнопки меню в межах меню').toBe(0);
        await wing.click();
        await expect(menu).toBeHidden();
        await expect(page.locator('#ops .op-air'), 'ланка — обидві машини').toContainText('1 + 2');
        expect(errors).toEqual([]);
      });
  });
