// e2e/album.scenario.ts
// п38.4 (Т.388, ADR-0275 п. 4; рішення власника «Як радиш · схвалюю» — альбом А): телефон в альбомі 568 × 320 —
// усе в висоті вікна без прокрутки:
// - бій «Диверсії» з 15 плитками дій і загоном 5 — тулбар і всі картки загону у вікні (плитки без підписів: значок,
//   AP і клавіша лишаються), сторінка не гортається (беклог 234 (д));
// - картки «Лабораторії» й «Кузні» без прокрутки всередині (рядок штату вгорі); з п44.3 — протоколи «Лабораторії» картинками в один ряд (6);
//   з п45.3 (Т.444, ADR-0285, 236 (з)) — і з обраним техномантом (рядок обраного — праворуч під «У роботі»);
// - вікно «Збереження» відкривається з верху (було прокручене на 74 px), верх екрана перемоги досяжний (зрізано на 26 px).
// - вікна «Налаштування», «Нова партія» й «Збереження» — у два стовпчики без прокрутки (ADR-0365 п. 15, #1299).
// Ширші альбоми (667 × 375, 844 × 390) — ті самі гейти: правило карток діє до 500 px заввишки, бою — до 380 px (844 × 390 —
// розкладка бою як до п38.4).
import { expect, test, type Page } from '@playwright/test';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { closeZone, pickInZone } from './loadout';
import { cardScroll } from './card-scroll';

const ALBUMS = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

async function newGame(page: Page, lang?: string): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto(lang === undefined ? './' : `./?lang=${lang}`);
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.tap();
  await page.locator('#btn-start-new').tap();
  await page.locator('#btn-new-game-start').tap();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

// Сейв правиться між «Зберегти» і «Завантажити» (як у e2e п27.7): меню й слоти — кліком зі сторінки, правка — у Node
type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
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

for (const win of ALBUMS) {
  const label = `${win.width} × ${win.height}`;
  test.describe(`п38.4: альбом ${label}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: win.width, height: win.height } });

    test(`п38.4: «Диверсія» — 15 плиток і загін 5 у вікні — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      let west = { x: 0, y: 0 };
      for (let y = 0; y < REGION_GRID_H; y++)
        for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
      // загін 5: ще два бійці й «Тактична мережа I / II»; спорядження на 15 плиток; «Диверсія» в районі «Порт»
      await editSave(page, (raw) => {
        const s = raw.state;
        const s0 = s.roster.soldiers[0];
        ['Кремінь', 'Сокира'].forEach((n, i) => {
          const id = 's' + (90 + i);
          s.roster.soldiers.push({ ...s0, id, name: n });
          s.roster.careers[id] = { ...s.roster.careers[s0.id], callsign: n };
        });
        s.research.completed.push('tac-net-1', 'tac-net-2');
        Object.assign(s.workshop.store, { launcher: 1, smoke: 1, jammer: 1, stim: 1 });
        const inc = s.campaign.incidents;
        const at = s.geo.minute;
        const until = at + INCIDENT_WINDOW_MINUTES;
        inc.list = [{ id: 'incident' + inc.nextId, type: 'диверсія', region: 'west', pos: west, spawnedAt: at, expiresAt: until }];
        inc.nextId += 1;
      });
      const map = page.locator('#geo-tab-map');
      if (await map.isVisible()) await map.tap();
      await page.locator('#ops button[id^="btn-incident-"]').first().tap();
      const id = await page.locator('#loadout-dialog .lo-card').first().getAttribute('data-unit');
      await pickInZone(page, id!, 'w', 'launcher', true);
      await closeZone(page, true); // плитки зброї — поверх пояса
      for (const item of ['smoke', 'jammer', 'stim']) await page.locator(`#btn-lo-i-${id}-${item}`).tap();
      await page.locator('#btn-deploy').tap();
      await expect(page.locator('#btn-plant')).toBeVisible();
      await expect(page.locator('#btoolbar > button:not([hidden])'), `${label}: 15 плиток`).toHaveCount(15);
      await expect(page.locator('#bsquad .sq-card'), `${label}: загін 5`).toHaveCount(5);
      const m = await page.evaluate(() => {
        const tiles = [...document.querySelectorAll<HTMLElement>('#btoolbar > button:not([hidden])')];
        const tb = tiles.map((t) => t.getBoundingClientRect());
        const cards = [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card')].map((c) => c.getBoundingClientRect());
        const visible = (sel: string): number =>
          tiles.filter((t) => {
            const e = t.querySelector<HTMLElement>(sel);
            return e !== null && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
          }).length;
        const caps = [...document.querySelectorAll<HTMLElement>('#btoolbar > button:not([hidden]) .tb-cap:not(.tb-why)')];
        return {
          tbBottom: Math.max(...tb.map((b) => b.bottom)),
          tbRight: Math.max(...tb.map((b) => b.right)),
          tileH: Math.min(...tb.map((b) => b.height)),
          tileW: Math.min(...tb.map((b) => b.width)),
          icons: visible('svg.tb-icon'),
          keys: visible('.tb-key'),
          keysAll: tiles.filter((t) => t.querySelector('.tb-key') !== null).length,
          capsShown: caps.filter((c) => getComputedStyle(c).display !== 'none').length,
          sqBottom: Math.max(...cards.map((b) => b.bottom)),
          sqH: Math.min(...cards.map((b) => b.height)),
          field: document.getElementById('battle')!.getBoundingClientRect().bottom,
          // #1154: не innerWidth — з isMobile він росте разом із ширшим вмістом, і різниця завжди 0; clientWidth стоїть
          xOver: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          vh: innerHeight,
          vw: document.documentElement.clientWidth,
        };
      });
      expect(m.tbBottom, `${label}: тулбар з 15 плитками нижче вікна`).toBeLessThanOrEqual(m.vh);
      expect(m.tbRight, `${label}: тулбар за правим краєм`).toBeLessThanOrEqual(m.vw);
      // Т.575: сторінка бою прокручується на цілі px, а висота шапки над боєм дробова — низ карток «гуляє» на частку px
      // (значок журналу змінив висоту шапки 206,7 → 142,3 px: низ 319,7 → 320,3); допуск — пів пікселя
      expect(m.sqBottom, `${label}: картки загону 5 нижче вікна`).toBeLessThanOrEqual(m.vh + 0.5);
      expect(m.field, `${label}: поле нижче вікна`).toBeLessThanOrEqual(m.vh);
      expect(m.xOver, `${label}: прокрутка вбік`).toBeLessThanOrEqual(0);
      // плитка без підпису — значок, AP і клавіша лишаються; висота — 36 px (макет t385/album-battle), картка загону — 34
      expect(m.icons, `${label}: значки плиток`).toBe(15);
      expect(m.keys, `${label}: клавіші плиток`).toBe(m.keysAll);
      expect(m.keysAll, `${label}: плиток з клавішею`).toBeGreaterThanOrEqual(13);
      expect(m.tileH, `${label}: висота плитки`).toBeGreaterThanOrEqual(36);
      expect(m.tileW, `${label}: ширина плитки`).toBeGreaterThanOrEqual(44);
      expect(m.sqH, `${label}: висота картки загону`).toBeGreaterThanOrEqual(34);
      if (win.width === 568) expect(m.capsShown, `${label}: підписи плиток`).toBe(0);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });

    // аудит PR #743: і в станах, що бувають майже в кожній партії, — штат, кредитів 0, «Покращити», «Будується»
    test(`п38.4: «Лабораторія» й «Кузня» без прокрутки в картці — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      const states: [string, (s: Raw['state']) => void, number][] = [
        ['нова партія', () => {}, 0],
        ['кредитів 0', (s) => (s.econ.money = 0), 0],
        ['штат 3, кредитів 0', (s) => (s.econ.money = 300), 3],
        ['штат 2, обрано першого', (s) => ((s.research.scientists = []), (s.econ.money = 5000)), 2],
        ['«Покращити» без кредитів', (s) => (s.research.completed.push('lab-extension'), (s.econ.money = 0)), 0],
        ['«Будується»', (s) => (s.base.build = { place: 0, kind: 'lab', level: 2, ticksLeft: 40 }), 0],
        // п45.4 (236 (з), аудит PR #832): обраний техномант і «Покращити» / «Будується» — на 568 × 320 прокручувалось на 23 px
        // (сейв правиться поверх попереднього стану: «Будується» вище лишається, протокол lab-extension — теж)
        ['штат 2, обрано першого, «Будується»', (s) => ((s.research.scientists = []), (s.econ.money = 5000)), 2],
        ['штат 2, обрано першого, «Покращити»', (s) => ((s.research.scientists = []), (s.econ.money = 5000), (s.base.build = null)), 2],
        // без кредитів найняти не можна — штат з попереднього стану, кредитів 0: причина «Покращити» — праворуч від кнопки
        ['штат 2, обрано першого, «Покращити» без кредитів', (s) => (s.econ.money = 0), 0],
        // п65.3 (аудит PR #1093): «Перехоплювачів уже 3…» — довга причина праворуч від ангарів не стискає їх ряд
        [
          '3 перехоплювачі разом із замовленими',
          (s) =>
            s.workshop.queue.push(
              { id: 'interceptor', ticksLeft: 48, region: 'south' },
              { id: 'interceptor', ticksLeft: 48, region: 'south' }
            ),
          0,
        ],
        // аудит PR #841: і з протоколом у роботі — «У роботі» вищає, рядок обраного не налазить на нього
        [
          'штат 2, обрано першого, протокол у роботі, «Покращити» без кредитів',
          (s) => (s.research.active = [{ id: 'optics', invested: 7 }]),
          0,
        ],
      ];
      for (const [state, edit, hire] of states) {
        await editSave(page, (raw) => edit(raw.state));
        await page.locator('#geo-tab-base').tap();
        for (const [place, room] of [
          [0, 'Лабораторія'],
          [1, 'Кузня'],
        ] as const) {
          const base = `${label}, ${state}, «${room}»`;
          await page.locator('#bv-place-' + place).tap();
          const card = page.locator('#bv-card');
          await expect(card).toContainText(room);
          if (place === 0) {
            for (const id of ['scientist', 'mechanic', 'alchemist'].slice(0, hire)) await page.locator('#btn-hire-' + id).tap();
            // п45.3 (236 (з)): обраний техномант — рядок з «Звільнити»; на 568 × 320 картка прокручувалась на 26 px
            if (state.startsWith('штат 2, обрано першого')) {
              await page.locator('#bv-card .rc-bust').first().tap();
              await expect(page.locator('#bv-card [id^="btn-fire-"]')).toBeVisible();
              // аудит PR #833: стан справді той — інакше нова розкладка лишилась би неперевіреною
              if (state.endsWith('«Будується»')) await expect(card.locator('#bv-upgrading')).toBeVisible();
              if (state.includes('«Покращити»')) await expect(card.locator('#bv-upgrade')).toBeVisible();
              if (state.endsWith('без кредитів')) await expect(card.locator('.bv-card-head ~ .btn-why.poor')).toBeVisible();
              // аудит PR #849: протокол справді в роботі — інакше розкладка п47.2 лишилась би неперевіреною
              if (state.includes('протокол у роботі')) await expect(card.locator('.rc-run .sci-bar')).toBeVisible();
              // аудит PR #832: рядок обраного (праворуч під «У роботі») не налазить на «У роботі», бюсти і найм
              const hits = await card.evaluate((c) => {
                const sel = c.querySelector('[id^="sci-spec-"]')!.getBoundingClientRect();
                const hit = (a: DOMRect, r: DOMRect): boolean =>
                  a.left < r.right - 0.5 && r.left < a.right - 0.5 && a.top < r.bottom - 0.5 && r.top < a.bottom - 0.5;
                // п45.4: і «Покращити» («Будується») з причиною — не на штаті, обраному й одне на одному
                const up = ['#bv-upgrade', '#bv-upgrading', '.bv-card-head ~ .btn-why']
                  .map((q) => [q, c.querySelector(q)] as const)
                  .filter((e): e is readonly [string, Element] => e[1] !== null);
                const box = (q: string): DOMRect => c.querySelector(q)!.getBoundingClientRect();
                return [
                  ...['.rc-sec-run', '.rc-staff', '.rc-hire', '.rc-sec-staff > .rc-lbl'].filter((q) => hit(sel, box(q))),
                  ...up.flatMap(([q, e]) =>
                    // п46.4: без кредитів «Покращити» — праворуч від вкладок, не на них
                    [
                      '[id^="sci-spec-"]',
                      '.rc-staff',
                      '.rc-sec-staff > .rc-lbl',
                      '.rc-tabs > :last-child',
                      ...up.map((u) => u[0]).filter((u) => u !== q),
                    ]
                      .filter((o) => hit(e.getBoundingClientRect(), box(o)))
                      .map((o) => q + ' × ' + o)
                  ),
                ];
              });
              expect(hits, `${base}: рядок обраного техноманта налазить на`).toEqual([]);
              // #1110 (аудит PR #1124): «Покращити» («Будується») 44 px — без прокрутки з будь-яким протоколом
              // усіх вкладок (довгий ефект, час із трофеями), а не лише з обраним за замовчуванням
              if (state.includes('«Покращити»') || state.endsWith('«Будується»')) {
                const overs = await card.evaluate((c) => {
                  const out: string[] = [];
                  const tabs = [...c.querySelectorAll<HTMLElement>('.rc-tabs > button')].map((b) => b.id);
                  const tab0 = c.querySelector<HTMLElement>('.rc-tabs > button.active')?.id ?? tabs[0];
                  const pick0 = c.querySelector<HTMLElement>('.rc-tiles > .rc-tile.sel')?.id;
                  for (const tab of tabs) {
                    document.getElementById(tab)!.click();
                    const tiles = [...document.querySelectorAll<HTMLElement>('#bv-card .rc-tiles > .rc-tile')].map((e) => e.id);
                    for (const id of tiles) {
                      document.getElementById(id)!.click();
                      const box = document.getElementById('bv-card')!;
                      if (box.scrollHeight > box.clientHeight) out.push(id + ' +' + (box.scrollHeight - box.clientHeight));
                    }
                  }
                  // обрані вкладка й протокол — як до перебору (наступні стани перевіряються з тими самими)
                  document.getElementById(tab0)!.click();
                  if (pick0 !== undefined) document.getElementById(pick0)!.click();
                  return out;
                });
                expect(overs, `${base}: прокрутка картки з протоколом`).toEqual([]);
              }
            }
          }
          // п65.3 (ADR-0325), Т.636: «Кузня» — вкладки «Спорядження» і «Перехоплювач»
          // Т.636: усі чотири вкладки смуги — спорядження, зброя, модулі, перехоплювач
          const secs: readonly ('squad' | 'weapons' | 'mods' | 'fighter' | null)[] =
            place === 1 ? ['squad', 'weapons', 'mods', 'fighter'] : [null];
          let tabsRight: number | null = null;
          for (const sec of secs) {
            if (sec !== null) await card.locator('#rc-fgrp-' + ['squad', 'weapons', 'mods', 'fighter'].indexOf(sec)).tap();
            const what = `${base}${sec === null ? '' : ', ' + sec}`;
            const m = await card.evaluate((c) => {
              const tiles = [...c.querySelectorAll<HTMLElement>('.rc-tiles > .rc-tile')].map((t) =>
                Math.round(t.getBoundingClientRect().top)
              );
              // #1057: сховані кнопки (display: none — «Замовити» перехоплювача без кредитів) — не цілі дотику
              const inner = [...c.querySelectorAll<HTMLElement>('button')]
                .filter((b) => b.getClientRects().length > 0)
                .map((b) => b.getBoundingClientRect());
              return {
                top: c.getBoundingClientRect().top,
                cols: tiles.filter((t) => t === tiles[0]).length,
                maxBottom: Math.max(...inner.map((b) => b.bottom)),
                maxRight: Math.max(...inner.map((b) => b.right)),
                minH: Math.min(...inner.map((b) => b.height)),
                busts: c.querySelectorAll('.rc-bust').length,
                vh: innerHeight,
                vw: document.documentElement.clientWidth,
              };
            });
            if (place === 0 && hire > 0) expect(m.busts, `${what}: бюсти штату`).toBe(hire);
            // п46.4 (ADR-0286, 236 (з)): причини під «Покращити» і «Дослідити» — «Бракує кредитів» (ціна на кнопці);
            // з обраним техномантом без кредитів «Покращити» — праворуч від вкладок; прокрутки немає (було 16 px).
            // п47.2 (ADR-0287, 236 (з)): і з протоколом у роботі (стан аудиту PR #841) — рядок обраного під «У роботі»
            // нижчий («Звільнити» — 32 px), прокрутки немає (було 21 px)
            expect(await cardScroll(page), `${what}: прокрутка картки, колонки й сторінки`).toBeLessThanOrEqual(0);
            // п44.2–п44.3 (ADR-0284): плитки-картинки в один ряд — 6 протоколів «Лабораторії»; Т.636 (варіант А власника):
            // «Кузня» — плитки «Спорядження» по п'ять (ADR-0368 п. 42) праворуч від черги й обраного, у «Перехоплювачі» новий перехоплювач — на дві клітинки
            if (place === 0) expect(m.cols, `${what}: протоколи в один ряд`).toBe(6);
            else if (sec === 'squad') expect(m.cols, `${what}: вироби по п'ять`).toBe(5);
            else if (sec === 'weapons') expect(m.cols, `${what}: п'ять стволів в один ряд`).toBe(5);
            else if (sec === 'mods') expect(m.cols, `${what}: три модулі в один ряд`).toBe(3);
            // п67.3 (ADR-0329): і модулі слота «система» — машина й чотири модулі одним рядом з п'яти
            else expect(m.cols, `${what}: перехоплювач і чотири модулі в один ряд`).toBe(5);
            if (sec === 'fighter') {
              // п45.3 (ADR-0285, #826): кнопки районів перехоплювача — в один ряд; Т.636: «Замовити» — під ними; вкладки —
              // картинками в рядку заголовка, не зсуваються
              const tops = await card.evaluate((c) =>
                [...c.querySelectorAll('#interceptor-order .rc-hire button')].map((b) => Math.round(b.getBoundingClientRect().top))
              );
              expect(tops.length, `${what}: кнопки районів перехоплювача`).toBe(4);
              expect(new Set(tops).size, `${what}: кнопки районів в один ряд`).toBe(1);
              const order = await card.evaluate((c) => {
                const o = c.querySelector('#btn-order-interceptor')!.getBoundingClientRect();
                const r = c.querySelector('#interceptor-order .rc-hire')!.getBoundingClientRect();
                return { left: o.left, top: o.top, bottom: o.bottom, rRight: r.right, rTop: r.top, rBottom: r.bottom, w: o.width };
              });
              // Т.636: без кредитів чи з трьома машинами кнопка вимкнена, причина — під нею
              if ((await card.locator('#btn-order-interceptor').isDisabled()) === true)
                await expect(card.locator('#interceptor-order .btn-why')).toBeVisible();
              expect(order.top, `${what}: «Замовити» під ангарами`).toBeGreaterThanOrEqual(order.rBottom);
              expect(order.w, `${what}: «Замовити» за вмістом`).toBeLessThan(200);
            }
            expect(m.top, `${what}: картка на весь екран`).toBeCloseTo(0, 0);
            expect(m.maxBottom, `${what}: кнопка нижче вікна`).toBeLessThanOrEqual(m.vh);
            expect(m.maxRight, `${what}: кнопка за правим краєм`).toBeLessThanOrEqual(m.vw);
            expect(m.minH, `${what}: ціль дотику («Покращити» — 32 px)`).toBeGreaterThanOrEqual(32);
            if (sec !== null) {
              const x = await card.locator('.rc-ftabs').evaluate((e) => Math.round(e.getBoundingClientRect().right));
              if (tabsRight !== null) expect(x, `${what}: вкладки «Кузні» не зсуваються`).toBe(tabsRight);
              tabsRight = x;
            }
          }
          await page.locator('#bv-close').tap();
          await expect(card).toBeHidden();
        }
      }
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });

    // п47.4 (Т.460, ADR-0287 п. 1): на дотику рядок «Клавіші» «Як грати» схований (pointer: coarse)
    test(`п47.4: «Клавіші» схований на дотику — ${label}`, async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.tutorial', 'off');
      });
      await page.goto('./');
      await expect(page.locator('#help-screen .help-box')).toBeVisible();
      await page.locator('#btn-help-tab-battle').tap();
      await expect(page.locator('#help-battle')).toBeVisible();
      await expect(page.locator('#help-battle .help-keys')).toBeHidden();
    });

    test(`п38.4: «Збереження» з верху, верх перемоги досяжний — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      await page.locator('#btn-menu').tap();
      await page.locator('#btn-menu-save').tap();
      const save = page.locator('#save-dialog');
      await expect(save).toBeVisible();
      expect(await save.evaluate((d) => d.scrollTop), `${label}: «Збереження» відкрито прокрученим`).toBe(0);
      await expect(page.locator('#btn-save-close'), `${label}: фокус — на «Закрити»`).toBeFocused();
      await page.locator('#btn-save-close').tap();
      await editSave(page, (raw) => {
        raw.state.campaign.status = 'перемога';
      });
      const win = page.locator('#campaign-victory');
      await expect(win).toBeVisible();
      const m = await win.evaluate((d) => {
        d.scrollTop = 0;
        const h = d.querySelector('h2')!.getBoundingClientRect();
        const last = d.querySelector('#btn-victory-exit')!;
        d.scrollTop = d.scrollHeight;
        return { top: h.top, bottom: last.getBoundingClientRect().bottom, vh: innerHeight };
      });
      expect(m.top, `${label}: верх екрана перемоги зрізано`).toBeGreaterThanOrEqual(0);
      expect(m.bottom, `${label}: низ екрана перемоги недосяжний`).toBeLessThanOrEqual(m.vh);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });

    test(`ADR-0365: вікна боком — два стовпчики без прокрутки — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      // left / right — що має стояти ліворуч і праворуч; обхід клавіатурою — порядок розмітки
      const check = async (id: string, left: string[], right: string[], wide: string[]): Promise<void> => {
        const dialog = page.locator('#' + id);
        await expect(dialog).toBeVisible();
        const m = await dialog.evaluate(
          (d, sel) => {
            const box = (s: string): DOMRect => d.querySelector(s)!.getBoundingClientRect();
            const panel = d.querySelector('.screen-dialog')!.getBoundingClientRect();
            const all = [...d.querySelectorAll('button, input, summary')].filter((e) => e.getBoundingClientRect().height > 0);
            return {
              over: d.scrollHeight - d.clientHeight,
              side: d.scrollWidth - d.clientWidth,
              inside: panel.top >= 0 && panel.bottom <= innerHeight,
              left: Math.max(...sel.left.map((s) => box(s).right)),
              right: Math.min(...sel.right.map((s) => box(s).left)),
              sameRow: Math.abs(box(sel.left[0]!).top - box(sel.right[0]!).top),
              wide: sel.wide.map((s) => box(s).width / panel.width),
              small: all.filter(
                (e) => e.matches('button') && Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height) < 43.9
              ).length,
            };
          },
          { left, right, wide }
        );
        const what = `${label}, #${id}`;
        expect(m.over, `${what}: прокрутка`).toBeLessThanOrEqual(0);
        expect(m.side, `${what}: прокрутка вбік`).toBeLessThanOrEqual(0);
        expect(m.inside, `${what}: панель у вікні`).toBe(true);
        expect(m.right, `${what}: стовпчики поруч, без накладань`).toBeGreaterThan(m.left);
        expect(m.sameRow, `${what}: стовпчики — з одного рядка`).toBeLessThanOrEqual(2);
        for (const w of m.wide) expect(w, `${what}: рядок на всю ширину`).toBeGreaterThan(0.8);
        expect(m.small, `${what}: цілі менші за 44 px`).toBe(0);
      };
      await newGame(page);
      await page.locator('#btn-menu').tap();
      await page.locator('#btn-menu-settings').tap();
      const part = (name: string): string => `[data-section="${name}"]`;
      await check('settings-dialog', [part('lang'), part('theme')], ['sound', 'ambient', 'tutorial'].map(part), ['h2']);
      // Tab проходить кнопки в порядку розмітки: мова, перемикачі, теми, навчання, «Закрити» — і по колу
      const order = await page.locator('#settings-dialog button').evaluateAll((all) => all.map((b) => b.id));
      const seen: string[] = [];
      while (seen.length < order.length) {
        await page.keyboard.press('Tab');
        seen.push(await page.evaluate(() => document.activeElement!.id));
      }
      expect(seen, `${label}: порядок обходу «Налаштувань»`).toEqual(order);
      await page.locator('#settings-close').tap();
      await page.locator('#btn-menu').tap();
      await page.locator('#btn-menu-save').tap();
      await page.locator('#btn-save-1').tap();
      const row = (n: number): string => `.save-row:nth-child(${n})`;
      await check('save-dialog', [row(1), row(3)], [row(2), row(4)], ['#save-panel']);
      const head = await page.locator('#save-dialog').evaluate((d) => {
        const [h, b] = ['h2', '#btn-save-close'].map((s) => d.querySelector(s)!.getBoundingClientRect());
        return b!.top < h!.bottom && b!.left >= h!.right;
      });
      expect(head, `${label}: «Закрити» — у рядку заголовка «Збереження»`).toBe(true);
      await page.reload();
      await page.locator('#btn-start-new').tap();
      await page.locator('#new-game-more summary').tap();
      await check('new-game-dialog', ['#new-game-preset'], ['#new-game-more'], ['h2', '.dialog-actions']);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });
  });
}

// #1133: «Лабораторія» на 568 × 320 трьома мовами — картка без прокрутки з кожним протоколом усіх вкладок, коли в роботі
// один, три чи (з рівнем II) чотири протоколи; з обраним техномантом і без; «Покращити» є, без
// кредитів, «Будується», будується інше місце (довга причина); штат 0–4.
// До #1133 — до 71 px прокрутки (німецька, три протоколи), українською — до 60 px. Частини картки не налазять одна на одну
test.describe('#1133: «Лабораторія» з протоколами в роботі — 568 × 320', () => {
  test.use({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true });
  const RUN = ['optics', 'medkit', 'armor', 'shotgun'];
  type LabState = { active: number; staff: number; pick: boolean; up: 'є' | 'без кредитів' | 'будується' | 'інше будується' | 'рівень II' };
  const STATES: LabState[] = [];
  for (const pick of [false, true]) {
    for (const active of [0, 1, 3])
      for (const up of ['є', 'без кредитів', 'будується', 'інше будується'] as const) STATES.push({ active, staff: 2, pick, up });
    STATES.push({ active: 4, staff: 2, pick, up: 'рівень II' }, { active: 4, staff: 4, pick, up: 'рівень II' });
    // штат 1, 3, 4: ширина ряду бюстів міняє ширину «У роботі» й обраного
    for (const staff of [1, 3, 4])
      for (const up of ['є', 'без кредитів', 'інше будується'] as const) STATES.push({ active: 3, staff, pick, up });
  }
  STATES.push({ active: 0, staff: 0, pick: false, up: 'є' }, { active: 3, staff: 0, pick: false, up: 'інше будується' });
  for (const lang of ['uk', 'en', 'de']) {
    test(`#1133: картка без прокрутки, частини не налазять — ${lang}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page, lang);
      const card = page.locator('#bv-card');
      const openLab = async (): Promise<void> => {
        await page.locator('#geo-tab-base').tap();
        await page.locator('#bv-place-0').tap();
        await expect(card).toBeVisible();
      };
      await editSave(page, (raw) => (raw.state.econ.money = 5000));
      await openLab();
      // обирається перший — алхімік: його ефект найдовший
      for (const id of ['alchemist', 'mechanic', 'scientist', 'mechanic']) await page.locator('#btn-hire-' + id).tap();
      await expect(card.locator('.rc-bust')).toHaveCount(4);
      await page.locator('#bv-close').tap();
      let all: unknown[] | null = null;
      for (const st of STATES) {
        const what = `${lang}, у роботі ${st.active}, штат ${st.staff}, ${st.pick ? 'обрано' : 'не обрано'}, «Покращити»: ${st.up}`;
        await editSave(page, ({ state: s }) => {
          all ??= s.research.scientists as unknown[];
          s.research.scientists = all.slice(0, st.staff);
          s.econ.money = st.up === 'без кредитів' ? 0 : 5000;
          s.base.places[0].level = st.up === 'рівень II' ? 2 : 1;
          s.base.build =
            st.up === 'будується'
              ? { place: 0, kind: 'lab', level: 2, ticksLeft: 40 }
              : st.up === 'інше будується'
                ? { place: 2, kind: 'barracks', level: 1, ticksLeft: 40 }
                : null;
          s.research.completed = ['lab-extension'];
          s.research.slots = st.up === 'рівень II' ? 4 : 3;
          s.research.active = RUN.slice(0, st.active).map((id) => ({ id, invested: 7 }));
        });
        await openLab();
        if ((await card.locator('.rc-bust.sel').count()) > 0 !== st.pick) await card.locator('.rc-bust').first().tap();
        // стан справді той — інакше розкладка лишилась би неперевіреною
        await expect(card.locator('.rc-run'), what).toHaveCount(st.active);
        await expect(card.locator('.rc-bust'), what).toHaveCount(st.staff);
        await expect(card.locator('[id^="btn-fire-"]'), what).toHaveCount(st.pick ? 1 : 0);
        await expect(card.locator('#bv-upgrading'), what).toHaveCount(st.up === 'будується' ? 1 : 0);
        await expect(card.locator('#bv-upgrade'), what).toHaveCount(st.up === 'будується' || st.up === 'рівень II' ? 0 : 1);
        const bad = await page.evaluate(() => {
          const out: string[] = [];
          const box = (): HTMLElement => document.getElementById('bv-card')!;
          const parts = (sels: string[]): [string, DOMRect][] =>
            sels
              .flatMap((q) => [...box().querySelectorAll(q)].map((e): [string, DOMRect] => [q, e.getBoundingClientRect()]))
              .filter(([, r]) => r.width > 0);
          const hits = (id: string, sels: string[]): void => {
            const ps = parts(sels);
            for (const [i, [q, a]] of ps.entries())
              for (const [o, b] of ps.slice(i + 1))
                if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5)
                  out.push(`${id}: ${q} × ${o}`);
          };
          // верх картки: заголовок, найм, штат (значки — самі, не рядок), «У роботі», обраний, «Покращити», вкладки —
          // з кожним протоколом: довгий опис забирає вільну висоту
          const TOP = [
            '.bv-card-head > b',
            '.bv-card-head > .meta',
            '#bv-close',
            '.rc-hire > button',
            '.rc-hire-box > .btn-why',
            '.rc-sec-staff > .rc-lbl > .rc-chip',
            '.rc-staff > .rc-bust',
            '.rc-sec-run',
            '.rc-sec-staff > .rc-row',
            '#bv-upgrade',
            '#bv-upgrading',
            '.bv-card-head ~ .btn-why',
            '.rc-tabs',
          ];
          const up = document.getElementById('bv-upgrade');
          if (up !== null && up.scrollWidth > up.clientWidth) out.push('«Покращити»: текст ширший за кнопку');
          for (const b of box().querySelectorAll('button'))
            if (b.getBoundingClientRect().height < 43.5) out.push(`${b.id}: нижча за 44 px`);
          for (const tab of [...box().querySelectorAll('.rc-tabs > button')].map((b) => b.id)) {
            document.getElementById(tab)!.click();
            for (const id of [...box().querySelectorAll('.rc-tiles > .rc-tile')].map((e) => e.id)) {
              document.getElementById(id)!.click();
              if (box().scrollHeight > box().clientHeight) out.push(`${id}: прокрутка ${box().scrollHeight - box().clientHeight} px`);
              if (box().scrollWidth > box().clientWidth) out.push(`${id}: прокрутка вбік`);
              hits(id + ', верх', TOP);
              hits(id, [
                '.rc-tiles',
                '.rc-detail > div:first-child > b',
                '.rc-detail > .sci-eff',
                '.rc-detail > .meta',
                '.rc-detail > .btn-why',
                '.rc-detail > button',
              ]);
            }
          }
          return out;
        });
        expect(bad, what).toEqual([]);
        await page.locator('#bv-close').tap();
        await expect(card).toBeHidden();
      }
      expect(errors, `${lang}: помилки сторінки`).toEqual([]);
    });
  }
});
