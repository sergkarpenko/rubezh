// e2e/item-pics.scenario.ts
// п44.5 (Т.439, ADR-0284): гейти на картинки предметів фази 44 у справжньому браузері —
// - аркуші assets/item-icons.png і project-icons.png віддаються як image/* (200) і декодуються; картинка на плитках «Кузні»,
//   «Лабораторії», на кнопках «Спорядження перед вильотом» і ростера «Загону» має розмір і фон-аркуш (не `none`);
// - картки «Лабораторії», «Кузні», «Алхімічної» з ЗАПОВНЕНИМ складом (усе по 3, зброя з модулями) — не ширші за вікно, кнопки
//   у вікні вшир, плитки «Лабораторії» (і «Кузні» в альбомі 568 × 320) і рецепти «Алхімічної» в один ряд; без прокрутки всередині
//   (знахідка п44.1 — прокрутка «Кузні» й «Алхімічної» — виправлена в п45.3, ADR-0285, #826);
// - ширина 320 px (порада аудиту п44.4): без прокрутки вбік у картках, вікні спорядження й ростері;
// - вага assets: аркуші предметів, нових облич (п77.3), великі портрети (п78.2) і сума теки assets не ростуть непомітно;
// - п77.3 (ADR-0357): нові обличчя оперативників у ростері — аркуш завантажено, кожна клітинка — малюнок.
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { openZone, pickInZone } from './loadout';
import { cardScroll } from './card-scroll';

type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// аркуші предметів — лише 200 image/* (список порушень ведеться на сторінку)
function watchSheets(page: Page): string[] {
  const bad: string[] = [];
  page.on('response', (r) => {
    if (
      /(item-icons|project-icons|enemy-portraits|loot-icons|portraits-ops)[\w.-]*\.(png|webp)/.test(r.url()) &&
      (r.status() !== 200 || !(r.headers()['content-type'] ?? '').startsWith('image/'))
    )
      bad.push(`${r.url()} → ${r.status()}`);
  });
  return bad;
}

async function newGame(page: Page, lang = ''): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto(lang === '' ? './' : './?lang=' + lang);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

// Сейв правиться між «Зберегти» і «Завантажити» (як в album.scenario.ts)
async function editSave(page: Page, edit: (raw: Raw) => void): Promise<void> {
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  edit(raw);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
}

// Склад «по 3» усього, що є в UI «Кузні» й казана; все досліджено; три приміщення; штат, кредити
const fillParty = (raw: Raw): void => {
  const s = raw.state;
  s.econ.money = 5000;
  s.base.places[2] = { kind: 'alchemy', level: 2 };
  for (const id of Object.keys(s.workshop.store)) s.workshop.store[id] = 3; // лише ключі склад-каталогу сейва
};

// п45.3 (Т.444, ADR-0285, #826): з повним складом картки не прокручуються ніде (до п45.3: «Алхімічна» 17 px на 1366 × 768,
// «Кузня» 55 і «Алхімічна» 183 на 568 × 320, «Кузня» 40 і «Алхімічна» 115 на 320 × 568) — «Алхімічна» рецептами-плитками,
// склад «Кузні» дрібніше, кнопки районів перехоплювача в один ряд

const SIZES = [
  { width: 1366, height: 768, touch: false },
  { width: 568, height: 320, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 320, height: 568, touch: true },
  // Т.636: картка «Кузні» з повним складом — ще 1024 × 768, планшет і довгі підписи en / de (лише перший тест)
  { width: 1024, height: 768, touch: false, lang: 'en', cardsOnly: true },
  { width: 1194, height: 834, touch: true, lang: 'de', cardsOnly: true },
  { width: 1194, height: 834, touch: true, lang: 'uk', cardsOnly: true }, // п75.4: iPad Pro 11″ — п'ять вкладок українською
  { width: 568, height: 320, touch: true, lang: 'de', cardsOnly: true },
  // п75.4: з мишею п'ять вкладок у рядок були ширші за картку
  { width: 1280, height: 800, touch: false, lang: 'uk', cardsOnly: true },
] as const;

const ROOMS = [
  [0, 'Лабораторія', 'lab'],
  [1, 'Кузня', 'forge'],
  [2, 'Алхімічна', 'alchemy'],
] as const;

for (const win of SIZES) {
  const lang = 'lang' in win ? win.lang : '';
  const label = `${win.width} × ${win.height}${lang === '' ? '' : ' ' + lang}`;
  test.describe(`п44.5: картинки предметів — ${label}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`картки з повним складом: ширина, картинки, висота — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const bad = watchSheets(page);
      await newGame(page, lang);
      await editSave(page, fillParty);
      // Т.636: планшет 1194 × 834 — без вкладок геосцени, база — кнопкою, як з мишею
      const baseTab = page.locator('#geo-tab-base');
      await ((await baseTab.isVisible()) ? baseTab : page.locator('#geo-view-base')).click();
      const tap = async (sel: string): Promise<void> => void (await (win.touch ? page.locator(sel).tap() : page.locator(sel).click()));
      for (const [place, room, kind] of ROOMS) {
        if ('cardsOnly' in win && kind !== 'forge') continue; // Т.636: ці вікна — лише для «Кузні»
        const base = `${label}, «${room}»`;
        await tap('#bv-place-' + place);
        const card = page.locator('#bv-card');
        await expect(card).toHaveAttribute('data-room', kind);
        // Т.636: «Кузня» — усі вкладки смуги (спорядження, зброя, модулі, перехоплювач, п75.4 — здобич)
        const groups: readonly number[] = kind === 'forge' ? [0, 1, 2, 3, 4] : [-1];
        for (const g of groups) {
          if (g >= 0) await tap('#rc-fgrp-' + g);
          const what = `${base}${g < 0 ? '' : ', вкладка ' + g}`;
          const m = await card.evaluate((c) => {
            // Т.636: велика картинка обраного в альбомі схована (display: none) — рахуються лише показані
            const pics = [...c.querySelectorAll<HTMLElement>('.itm-icon, .wpn-icon')].filter((p) => p.getClientRects().length > 0);
            const boxes = [...c.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
            const tops = [...c.querySelectorAll<HTMLElement>('.rc-tiles > .rc-tile')].map((x) => Math.round(x.getBoundingClientRect().top));
            return {
              pics: pics.length,
              empty: pics.filter((p) => {
                const r = p.getBoundingClientRect();
                return r.width < 8 || r.height < 8 || (getComputedStyle(p).backgroundImage === 'none' && !p.querySelector('svg.itm-code'));
              }).length,
              big: (c.querySelector('.rc-detail .rc-big')?.getClientRects().length ?? 0) > 0,
              rows: new Set(tops).size,
              // п75.4: п'ять вкладок — підпис не обрізаний (320 px і альбом телефона, де підписів немає, — поза перевіркою)
              cut: [...c.querySelectorAll<HTMLElement>('.rc-tab-l')]
                .filter(
                  (l) =>
                    l.scrollWidth > l.clientWidth + 1 || l.getBoundingClientRect().right > l.parentElement!.getBoundingClientRect().right
                )
                .map((l) => l.textContent),
              price: [...c.querySelectorAll<HTMLElement>('.rc-tiles > .rc-tile .rc-s')]
                .filter((s) => s.scrollWidth > s.clientWidth)
                .map((s) => s.textContent),
              maxRight: Math.max(...boxes.map((b) => b.right)),
              xOver: c.scrollWidth - c.clientWidth,
              docX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              vw: document.documentElement.clientWidth,
            };
          });
          // Т.636: у «Кузні» — спорядження 9 (п83.4: + «Кріт», значок кодом до п83.6), зброя 5, модулі 3, перехоплювач (2 модулі), здобич 6
          const least = room === 'Лабораторія' ? 6 : kind !== 'forge' ? 8 : [9, 5, 3, 2, 6][g];
          expect(m.pics, `${what}: картинки предметів`).toBeGreaterThanOrEqual(least);
          expect(m.empty, `${what}: порожні картинки`).toBe(0);
          // п75.4: на найвужчому телефоні опис виробу зі здобичі — без великої картинки (`[data-loot]` у base-view.css)
          if (win.width === 320 && g === 4) expect(m.big, `${what}: велика картинка`).toBe(false);
          // «Лабораторія» і рецепти «Алхімічної» (п45.3) — один ряд скрізь
          // Т.636: «Кузня» в альбомі — плитки по чотири (спорядження — два ряди)
          if (kind !== 'forge') expect(m.rows, `${what}: плитки в один ряд`).toBe(1);
          else if (win.width === 568) expect(m.rows, `${what}: плитки «Кузні» в альбомі`).toBeLessThanOrEqual(2);
          if (kind === 'forge' && win.width > 320 && win.width !== 568) expect(m.cut, `${what}: підпис вкладки обрізано`).toEqual([]);
          if (kind === 'forge' && g === 0) expect(m.price, `${what}: ціну й число на складі обрізано`).toEqual([]);
          expect(m.maxRight, `${what}: кнопка за правим краєм`).toBeLessThanOrEqual(m.vw);
          expect(m.xOver, `${what}: прокрутка вбік у картці`).toBeLessThanOrEqual(0);
          expect(m.docX, `${what}: прокрутка вбік на сторінці`).toBeLessThanOrEqual(0);
          // висота: без прокрутки всередині картки (п45.3)
          expect(await cardScroll(page), `${what}: прокрутка картки, колонки й сторінки`).toBeLessThanOrEqual(0);
        }
        await tap('#bv-close');
        await expect(card).toBeHidden();
      }
      expect(bad, 'аркуші — лише 200 image/*').toEqual([]);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });

    test(`спорядження перед вильотом і ростер: картинки, без прокрутки вбік — ${label}`, async ({ page }) => {
      test.skip('cardsOnly' in win, 'Т.636: вікно лише для карток «Кузні»');
      const errors = watchErrors(page);
      const bad = watchSheets(page);
      await newGame(page);
      await editSave(page, (raw) => {
        fillParty(raw);
        raw.state.workshop.store['stim'] = 3;
      });
      // ростер: у телефоні — вкладка «Загін»
      const squadTab = page.locator('#geo-tab-squad');
      if (await squadTab.isVisible()) await squadTab.click();
      // ADR-0364: плитки — у картці обраного, тож кожного бійця обираємо по черзі
      const picks = page.locator('#roster-grid > button');
      const fighters = await picks.count();
      expect(fighters, `${label}: ростер`).toBeGreaterThan(1);
      for (let i = 0; i < fighters; i++) {
        const what = `${label}, боєць ${i + 1}`;
        await picks.nth(i).click();
        const roster = await page.evaluate(() => {
          const rows = [...document.querySelectorAll('#roster .eq-row')].filter((r) => r.checkVisibility());
          const pics = rows.flatMap((r) => [...r.querySelectorAll<HTMLElement>('.itm-icon')]);
          return {
            rows: rows.length,
            pics: pics.length,
            empty: pics.filter(
              (p) =>
                p.getBoundingClientRect().width < 8 || (getComputedStyle(p).backgroundImage === 'none' && !p.querySelector('svg.itm-code'))
            ).length,
            docX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            // п45.2 (Т.443, ADR-0285 М1): плитки «видати/зняти» — розміри й ряди
            tiles: rows
              .flatMap((r) => [...r.querySelectorAll('button.itm-tile')])
              .map((b) => {
                const r = b.getBoundingClientRect();
                return { width: r.width, height: r.height, top: r.top };
              }),
          };
        });
        expect(roster.rows, `${what}: плитки лише обраного`).toBe(1);
        expect(roster.tiles.length, `${what}: дев'ять плиток у ростері`).toBe(9);
        for (const t of roster.tiles) {
          expect(t.width, `${what}: плитка ростера не ширша за 56 px`).toBeLessThanOrEqual(56);
          expect(Math.abs(t.width - t.height), `${what}: плитка ростера квадратна`).toBeLessThanOrEqual(1);
          if (win.touch) expect(Math.min(t.width, t.height), `${what}: ціль дотику плитки ростера`).toBeGreaterThanOrEqual(44);
        }
        // ADR-0368 п. 42, вибір власника «Телефон 5 + 4, ноутбук ряд»: до 411 px — два ряди, ширше — один
        const lines = [...new Set(roster.tiles.map((t) => Math.round(t.top)))].map(
          (y) => roster.tiles.filter((t) => Math.round(t.top) === y).length
        );
        expect(lines, `${what}: ряди плиток ростера`).toEqual(win.width <= 411 ? [5, 4] : [9]);
        expect(roster.pics, `${what}: картинки в ростері`).toBe(9);
        expect(roster.empty, `${what}: порожні картинки в ростері`).toBe(0);
        expect(roster.docX, `${what}: прокрутка вбік у ростері`).toBeLessThanOrEqual(0);
      }
      // вікно спорядження
      // «Операції» — на телефоні у вкладці «Мапа»; клік зі сторінки (панель може бути за краєм вікна, як у geo-live)
      const mapTab = page.locator('#geo-tab-map');
      if (await mapTab.isVisible()) await mapTab.click();
      const mission = page.locator('#ops button.mission').first();
      for (let i = 0; i < 200 && (await mission.count()) === 0; i++)
        await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
      await expect(mission, 'місія за 200 тіків').toHaveCount(1);
      await page.evaluate(() => (document.querySelector('#ops button.mission') as HTMLButtonElement).click());
      const dlg = page.locator('#loadout-dialog');
      await expect(dlg).toBeVisible();
      const m = await dlg.evaluate((d) => {
        const pics = [...d.querySelectorAll<HTMLElement>('.itm-icon')];
        const btns = [...d.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
        return {
          pics: pics.length,
          empty: pics.filter(
            (p) =>
              p.getBoundingClientRect().width < 8 || (getComputedStyle(p).backgroundImage === 'none' && !p.querySelector('svg.itm-code'))
          ).length,
          maxRight: Math.max(...btns.map((b) => b.right)),
          xOver: d.scrollWidth - d.clientWidth,
          vw: document.documentElement.clientWidth,
          tiles: [...d.querySelectorAll('button.itm-tile')].map((b) => {
            const r = b.getBoundingClientRect();
            return { width: r.width, height: r.height };
          }),
        };
      });
      // п45.2 (Т.443, ADR-0285 М1): предмети — плитки 44 px (ціль дотику), не ширші за 56 px
      expect(m.tiles.length, `${label}: плитки предметів у вікні`).toBeGreaterThan(0);
      for (const t of m.tiles) {
        expect(t.width, `${label}: плитка вікна не ширша за 56 px`).toBeLessThanOrEqual(56);
        expect(Math.abs(t.width - t.height), `${label}: плитка вікна квадратна`).toBeLessThanOrEqual(1);
        expect(Math.min(t.width, t.height), `${label}: плитка вікна 44 px`).toBeGreaterThanOrEqual(44);
      }
      expect(m.pics, `${label}: картинки у вікні спорядження`).toBeGreaterThan(0);
      expect(m.empty, `${label}: порожні картинки у вікні спорядження`).toBe(0);
      expect(m.maxRight, `${label}: кнопка вікна за правим краєм`).toBeLessThanOrEqual(m.vw);
      expect(m.xOver, `${label}: прокрутка вбік у вікні спорядження`).toBeLessThanOrEqual(0);
      // ADR-0356: фігура завантажена, лінії ведуть від кожної зони, зони — цілі 44 px у межах картки
      const figure = await dlg.locator('.lo-card.on .lo-stage').evaluate(async (s) => {
        const img = s.querySelector<HTMLImageElement>('.lo-figure')!;
        await img.decode();
        const card = s.closest('.lo-card')!.getBoundingClientRect();
        const zones = [...s.querySelectorAll('.lo-zone')].map((z) => z.getBoundingClientRect());
        return {
          size: [img.naturalWidth, img.naturalHeight],
          lines: [...s.querySelectorAll('.lo-lines line')].filter((l) => l.getBoundingClientRect().width > 0).length,
          zones: zones.length,
          min: Math.min(...zones.flatMap((r) => [r.width, r.height])),
          out: zones.filter((r) => r.left < card.left || r.right > card.right).length,
        };
      });
      expect(figure, `${label}: фігура й зони`).toEqual({ size: [289, 589], lines: 4, zones: 4, min: 48, out: 0 });
      // ADR-0354: карусель — видно одну картку, стрілка гортає, висота вікна від цього стала; повний склад — прокрутка не
      // більша за вимір (на планшеті, комп'ютері й телефоні від 375 px — жодної)
      const act = async (sel: string): Promise<void> => void (await (win.touch ? page.locator(sel).tap() : page.locator(sel).click()));
      const view = () =>
        dlg.evaluate((d) => {
          const c = d.querySelector('.lo-cards')!;
          const on = [...d.querySelectorAll<HTMLElement>('.lo-card')].filter((x) => getComputedStyle(x).visibility === 'visible');
          return {
            shown: on.map((x) => x.dataset.unit),
            current: d.querySelector('.lo-pick[aria-current="true"]')?.id,
            over: c.scrollHeight - c.clientHeight,
            height: d.querySelector('.screen-dialog')!.getBoundingClientRect().height,
            arrow: Math.min(...[...d.querySelectorAll('.lo-arrow')].map((b) => b.getBoundingClientRect().width)),
            // значок зброї цілий у своїй плитці, назва зброї — в один рядок
            cut: [...d.querySelectorAll<HTMLElement>('.lo-weapon > .wpn-icon, .lo-zone > .wpn-icon')].filter(
              (i) => i.getBoundingClientRect().width > i.parentElement!.clientWidth
            ).length,
            name: d.querySelector('.lo-card.on > .lo-note')!.getBoundingClientRect().height,
          };
        });
      const full = await view();
      expect(full.shown.length, `${label}: видно одну картку`).toBe(1);
      // межі — ADR-0356, «Межі прокрутки», стан `full`
      expect(full.over, `${label}: прокрутка картки з повним складом`).toBeLessThanOrEqual(
        win.width === 320 ? 50 : win.width === 568 ? 148 : 0
      );
      expect(full.arrow, `${label}: ціль дотику стрілки`).toBeGreaterThanOrEqual(44);
      expect(full.cut, `${label}: значок зброї ширший за плитку`).toBe(0);
      expect(full.name, `${label}: назва зброї в один рядок`).toBeLessThanOrEqual(16);
      // плитки вибору — поверх картки: ні висоти вікна, ні прокрутки картки не додають (EARS 2)
      for (const zone of ['a', 'l', 'w'] as const) {
        await openZone(page, full.shown[0]!, zone, win.touch);
        const opened = await view();
        expect([opened.height, opened.over, opened.cut], `${label}: плитки зони «${zone}»`).toEqual([full.height, full.over, 0]);
      }
      // дотик до вимкненого бюста (загін повний) — теж «поза плитками»: сам він click не дає
      if (win.touch) {
        const off = (await page.locator('.lo-pick[aria-pressed="false"]:disabled').first().boundingBox())!;
        await page.touchscreen.tap(off.x + off.width / 2, off.y + off.height / 2);
        await expect(page.locator('.lo-sheet'), `${label}: дотик до вимкненої кнопки закриває плитки`).toHaveCount(0);
      }
      // зброя «Кузні» в одного — його картка має зону модуля: без спільної клітинки сітки вікно стрибало б
      await pickInZone(page, full.shown[0]!, 'w', 'shotgun', win.touch);
      // плитки вищі за видиму частину картки докручуються до назви натиснутого (EARS 3)
      const note = await page.locator('.lo-sheet').evaluate((e) => {
        const at = e.getBoundingClientRect();
        const on = e.querySelector('.lo-notes > .on')!.getBoundingClientRect();
        return Math.max(at.top - on.top, on.bottom - at.bottom);
      });
      expect(note, `${label}: назва натиснутої плитки — в межах видимого`).toBeLessThanOrEqual(0);
      const first = await view();
      await act('#btn-lo-next');
      const second = await view();
      expect(second.shown, `${label}: стрілка показує іншого бійця`).not.toEqual(first.shown);
      expect(second.current, `${label}: його бюст позначено`).toBe('btn-lo-pick-' + second.shown[0]);
      expect(second.height, `${label}: висота вікна від гортання стала`).toBe(first.height);
      // видане видно на бюсті, назва натиснутого — на картці
      await act(`#btn-lo-i-${second.shown[0]}-medkit`);
      await expect(page.locator(`#btn-lo-pick-${second.shown[0]} .lo-issued`), `${label}: позначка виданого`).toHaveText('✓1');
      await expect(page.locator('.lo-card.on > .lo-note'), `${label}: назва натиснутого`).toHaveText('Регенеративний гель');
      expect((await view()).height, `${label}: висота вікна від видачі стала`).toBe(first.height);
      await act(`#btn-lo-pick-${first.shown[0]}`);
      expect((await view()).shown, `${label}: торкання бюста показує його картку`).toEqual(first.shown);
      expect(bad, 'аркуші — лише 200 image/*').toEqual([]);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });
  });
}

test('п44.5: аркуші предметів завантажуються, декодуються й кратні клітинці 96 px', async ({ page }) => {
  const bad = watchSheets(page);
  await newGame(page);
  await editSave(page, fillParty);
  await page.locator('#geo-view-base').click();
  await page.locator('#bv-place-0').click(); // «Лабораторія»: картинки проєктів і предметів
  await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'lab');
  // п49.2 (#869): запис ресурсу з'являється лише після завантаження аркуша — дочекатися обох, а не читати один раз
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          ['item-icons', 'project-icons'].filter((name) => performance.getEntriesByType('resource').some((e) => e.name.includes(name)))
        ),
      { timeout: 15_000 }
    )
    .toEqual(['item-icons', 'project-icons']);
  // п75.5 (ADR-0355): аркуш виробів зі здобичі — значок вкладки «Здобич» «Кузні»
  await page.locator('#bv-close').click(); // картка «Лабораторії» закриває «Кузню» на розрізі
  await page.locator('#bv-place-1').click();
  await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.includes('loot-icons'))), {
      timeout: 15_000,
    })
    .toBe(true);
  const sheets = await page.evaluate(async () => {
    const out: Record<string, number[]> = {};
    for (const name of ['item-icons', 'project-icons', 'loot-icons']) {
      const src = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => n.includes(name));
      if (src === undefined) continue;
      const img = new Image();
      img.src = src;
      await img.decode();
      out[name] = [img.naturalWidth, img.naturalHeight];
    }
    return out;
  });
  expect(Object.keys(sheets).sort(), 'аркуші завантажено з «Лабораторією» і «Кузнею»').toEqual([
    'item-icons',
    'loot-icons',
    'project-icons',
  ]);
  expect(sheets['loot-icons'], 'loot-icons — шість клітинок').toEqual([576, 96]);
  for (const [name, wh] of Object.entries(sheets)) {
    expect(wh[0]! % 96, `${name}: ширина кратна клітинці`).toBe(0);
    expect(wh[1]! % 96, `${name}: висота кратна клітинці`).toBe(0);
  }
  expect(bad, 'аркуші — лише 200 image/*').toEqual([]);
});

// п77.3 (ADR-0357 п. 5, 10): бійці s1–s32 у ростері — вісім бюстів з чинного аркуша, 24 — з нового; кожна клітинка — малюнок
test('п77.3: нові обличчя в ростері — аркуш 1152 × 192, 32 різні бюсти, жодної порожньої клітинки', async ({ page }) => {
  const bad = watchSheets(page);
  await newGame(page);
  await editSave(page, (raw) => {
    const roster = raw.state.roster;
    const { soldiers, careers } = roster;
    const [first] = soldiers;
    roster.soldiers = Array.from({ length: 32 }, (_, i) => soldiers[i] ?? { ...first, id: 's' + (i + 1) });
    for (const s of roster.soldiers) careers[s.id] ??= careers[first.id];
    roster.hired = 32;
  });
  const pts = page.locator('#roster-grid .r-pick > .pt'); // ADR-0364: видно бюсти сітки, картка — одного обраного
  await expect(pts).toHaveCount(32);
  const faces = await pts.evaluateAll(async (els) => {
    const sheets = new Map<string, HTMLImageElement>();
    const out: { sheet: string; w: number; h: number; light: number[]; spread: number; size: number }[] = [];
    for (const el of els) {
      const i = el.querySelector('i')!;
      const css = getComputedStyle(i);
      const url = /url\("?([^")]+)"?\)/.exec(css.backgroundImage)![1]!;
      if (!sheets.has(url)) {
        const img = new Image();
        img.src = url;
        await img.decode();
        sheets.set(url, img);
      }
      const img = sheets.get(url)!;
      // клітинка аркуша — з розміру й зсуву фону, як її показує браузер
      const [x, y] = css.backgroundPosition.split(' ').map((v) => Math.round((-parseFloat(v) / i.clientWidth) * 96));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 96;
      const g = canvas.getContext('2d')!;
      g.drawImage(img, x!, y!, 96, 96, 0, 0, 96, 96);
      const { data } = g.getImageData(0, 0, 96, 96);
      const light = Array.from({ length: 96 * 96 }, (_, p) => data[4 * p]! + data[4 * p + 1]! + data[4 * p + 2]!);
      const mean = light.reduce((a, b) => a + b, 0) / light.length;
      out.push({
        sheet: /portraits-ops/.test(url) ? 'ops' : 'base',
        w: img.naturalWidth,
        h: img.naturalHeight,
        light,
        spread: Math.sqrt(light.reduce((a, b) => a + (b - mean) ** 2, 0) / light.length),
        size: el.getBoundingClientRect().width,
      });
    }
    return out;
  });
  expect(faces.map((f) => f.sheet)).toEqual([...Array<string>(8).fill('base'), ...Array<string>(24).fill('ops')]);
  for (const [n, f] of faces.entries()) {
    expect([f.w, f.h], `s${n + 1}: розмір аркуша`).toEqual(f.sheet === 'ops' ? [1152, 192] : [768, 192]);
    expect(f.spread, `s${n + 1}: клітинка — малюнок, а не суцільне тло`).toBeGreaterThan(30);
    expect(f.size, `s${n + 1}: бюст 40 px, як був`).toBe(40);
  }
  // різні люди, а не той самий бюст з іншим шумом стиснення: середня різниця яскравості (0–765) найсхожішої пари
  const gap = (a: number[], b: number[]): number => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / a.length;
  const gaps = faces.flatMap((a, n) =>
    faces.slice(n + 1).map((b, k) => ({ pair: `s${n + 1} і s${n + k + 2}`, gap: gap(a.light, b.light) }))
  );
  const closest = gaps.reduce((a, b) => (b.gap < a.gap ? b : a));
  expect(closest.gap, `усі 32 бюсти різні; найсхожіші — ${closest.pair}`).toBeGreaterThan(15);
  expect(bad, 'аркуші — лише 200 image/*').toEqual([]);
});

test('п44.5: вага assets — аркуші предметів і вся тека не ростуть непомітно', () => {
  const size = (f: string): number => statSync(new URL('../assets/' + f, import.meta.url)).size;
  // ADR-0366 п. 22: межа 64 КБ (було 60) — спільна на всі файли значків предметів; EARS 15
  const icons = ['item-icons.png', 'loot-icons.webp', 'skylark-icon.webp'];
  const weigh = icons.reduce((sum, f) => sum + size(f), 0);
  expect(weigh, `${icons.join(' + ')} ≤ 64 КБ`).toBeLessThanOrEqual(65_536);
  expect(size('project-icons.png'), 'project-icons.png ≤ 30 КБ (на п44.5 — 22 КБ)').toBeLessThanOrEqual(30 * 1024);
  const dir = new URL('../assets/', import.meta.url);
  let total = 0;
  for (const f of readdirSync(dir)) {
    const st = statSync(new URL(f, dir));
    if (st.isFile()) total += st.size;
  }
  expect(size('operative-figure.webp'), 'ADR-0356: фігура бійця ≤ 40 КБ').toBeLessThanOrEqual(40 * 1024);
  expect(size('portraits-ops.webp'), 'ADR-0357 п. 11: нові обличчя ≤ 72 000 байтів').toBeLessThanOrEqual(72_000);
  // порядок клітинок юніт-тест звіряє зі звітом конвертера; переставлені у файлі ряди чи обличчя ловить відбиток
  const report = JSON.parse(readFileSync(new URL('../scripts/assets/portraits-t739-report.json', import.meta.url), 'utf8')) as {
    sha256: string;
  };
  const sheet = readFileSync(new URL('../assets/portraits-ops.webp', import.meta.url));
  expect(createHash('sha256').update(sheet).digest('hex'), 'portraits-ops.webp — той, що записав конвертер').toBe(report.sha256);
  // п78.2 (ADR-0358 п. 18, 20, 22; EARS 12, 14): великі портрети — ті, що записав конвертер, звірені з чинними малими бюстами
  const big = JSON.parse(readFileSync(new URL('../scripts/assets/portraits-t746-report.json', import.meta.url), 'utf8')) as {
    small: Record<string, string>;
    faces: { file: string; sha256: string }[];
  };
  const hash = (f: string): string =>
    createHash('sha256')
      .update(readFileSync(new URL(f, dir)))
      .digest('hex');
  const portraits = readdirSync(new URL('portraits/', dir)).sort();
  expect(portraits, 'assets/portraits/ — рівно файли зі звіту').toEqual(big.faces.map((f) => f.file).sort());
  for (const f of big.faces) expect(hash('portraits/' + f.file), `${f.file} — той, що записав конвертер`).toBe(f.sha256);
  expect(Object.keys(big.small).sort()).toEqual(['portraits-ops.webp', 'portraits.png']);
  for (const [f, sha] of Object.entries(big.small)) expect(hash(f), `${f} — малі бюсти, з якими звірено великі`).toBe(sha);
  const weight = portraits.reduce((sum, f) => sum + size('portraits/' + f), 0);
  expect(weight, 'ADR-0358 п. 20: великі портрети ≤ 480 000 байтів (на п78.2 — 460 052)').toBeLessThanOrEqual(480_000);
  expect(total, 'уся тека assets ≤ 5 МБ (на п44.5 — 4,4 МБ)').toBeLessThanOrEqual(5 * 1024 * 1024);
  // аркуш — справжній PNG (сигнатура), а не заглушка
  expect(
    readFileSync(new URL('../assets/item-icons.png', import.meta.url))
      .subarray(0, 4)
      .toString('hex')
  ).toBe('89504e47');
});
