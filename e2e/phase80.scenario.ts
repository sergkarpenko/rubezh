// e2e/phase80.scenario.ts — п80.6 (Т.768; ADR-0364 п. 19, EARS 2–4, 9, 11, 13, 17): гейти Фази 80 «Без прокруток», яких не
// дав жоден крок п80.2–п80.5. Решту EARS тримають: 3 — phase71, phase78; 5 і 6 — hangar (п39.2, п80.3); 7 і 8 — map-menu,
// phase79; 9 (ряди й значки) — phone-gates, acceptance; 10 — phase71; 12 — phase76 і loadout.test; 14 — help.test, german,
// acceptance; 16 — phase79 (#1290). EARS 1 (ядро не змінено) — диф фази, не тест; EARS 15 (ніщо не гортається більше, ніж на
// `main`) — разовий вимір двох збірок, гейт двох збірок у CI не зробити; його числа — в описі PR.
//
// Сейв save-phase80.json — стан виміру таблиці п. 19: партія бота (сід 7, «норма») до 41-ї доби, 12 бійців (четверо в
// лікарні), 3 перехоплювачі, дві операції, склад і трофеї по 12, усім пілотам обрано навички. Решта три стани — з нього:
// перші 7 бійців і без навичок (як у бота). Журнали ядра в ньому порожні, курсори по них — нуль (вигляд той самий).
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const STATES = ['12s', '12n', '7s', '7n'] as const;
type State = (typeof STATES)[number];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = { state: Record<string, any> };
const SAVE = readFileSync(new URL('./save-phase80.json', import.meta.url), 'utf8');

function stateSave(name: State, edit: (raw: Raw) => void = () => {}): string {
  const raw = JSON.parse(SAVE) as Raw;
  const { roster, intercept } = raw.state;
  if (name.startsWith('7')) {
    for (const u of roster.soldiers.splice(7) as { id: string }[]) {
      delete roster.careers[u.id];
      delete roster.hospital[u.id];
    }
  }
  if (name.endsWith('n')) for (const f of intercept.fighters) delete f.pilot.skills;
  edit(raw);
  return JSON.stringify(raw);
}

// Гра з сейвом у слоті 1: «Як грати» закрите, «Продовжити»
async function openGame(page: Page, save: string, lang: Lang): Promise<void> {
  await page.addInitScript(
    ([s]) => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      localStorage.setItem('rubezh.save.1', s!);
    },
    [save]
  );
  await page.goto('./?lang=' + lang);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

// Інший сейв без перезавантаження сторінки — меню «Збереження», слот 1
async function loadSave(page: Page, save: string): Promise<void> {
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    for (const id of ['btn-menu', 'btn-menu-save', 'btn-load-1']) (document.getElementById(id) as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, save);
  await expect(page.locator('#save-dialog')).toBeHidden();
}

// Зняти сейв гри (слот 2) — стан ядра після дій
async function readSave(page: Page): Promise<Raw> {
  const text = await page.evaluate(() => {
    for (const id of ['btn-menu', 'btn-menu-save', 'btn-save-2']) (document.getElementById(id) as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
    return localStorage.getItem('rubezh.save.2')!;
  });
  return JSON.parse(text) as Raw;
}

// --- EARS 9, 11 і таблиця п. 19 ----------------------------------------------------------------------------------

// Числа п. 19 дослівно: [12s, 12n, 7s, 7n]; одне число — те саме в усіх станах; null — «—» (кнопки ремонту без навички немає)
type Cell = number | null | readonly (number | null)[];
const at = (cell: Cell, state: State): number | null => (Array.isArray(cell) ? cell[STATES.indexOf(state)]! : (cell as number | null));
const repair = (n: number, m = n): Cell => [n, null, m, null];

interface Tabbed {
  header: Cell;
  map: Cell;
  squad: Cell;
  base: Cell; // 12s і 7n — ADR-0365, таблиця 1 (п81.2); 12n і 7s — виміряне
  pan: number; // картина бази вбік — ADR-0365, таблиця 1
  launch1: Cell; // до кнопки першої операції
  launch2: Cell; // до «Запустити місію» другої
  repair: Cell; // до «Ремонту» першої машини
  card: readonly [twelve: number, seven: number]; // щоб картку обраного бійця стало видно цілком
}
interface Columns {
  status: Cell; // колонка «Ростер»
  side: Cell | undefined; // спільна колонка; undefined — її немає
  mid: Cell; // «Ангар»
}

const TABBED: Readonly<Record<string, Tabbed>> = {
  // prettier-ignore
  '320x568': { header: [141, 141, 117, 117], map: [407, 407, 383, 383], squad: [343, 343, 226, 226], base: [329, 447, 308, 424], pan: 55, launch1: [202, 202, 178, 178], launch2: [375, 375, 351, 351], repair: repair(393, 369), card: [310, 193] },
  // prettier-ignore
  '375x667': { header: 113, map: 163, squad: [203, 203, 110, 110], base: [183, 265, 183, 265], pan: 0, launch1: 14, launch2: 131, repair: repair(244), card: [170, 77] },
  // prettier-ignore
  '390x844': { header: 113, map: 0, squad: 0, base: [14, 78, 14, 78], pan: 0, launch1: 0, launch2: 0, repair: repair(67), card: [0, 0] },
  // prettier-ignore
  '440x956': { header: 113, map: 0, squad: 0, base: 0, pan: 0, launch1: 0, launch2: 0, repair: repair(0), card: [0, 0] },
  // prettier-ignore
  '568x320': { header: 82, map: 362, squad: [279, 279, 186, 186], base: [446, 514, 446, 514], pan: 0, launch1: 217, launch2: 337, repair: repair(448), card: [253, 160] },
  // prettier-ignore
  '667x375': { header: 82, map: 262, squad: [224, 224, 131, 131], base: [422, 490, 422, 490], pan: 0, launch1: 157, launch2: 227, repair: repair(393), card: [198, 105] },
  // prettier-ignore
  '844x390': { header: 82, map: 258, squad: [209, 209, 116, 116], base: [407, 475, 407, 475], pan: 0, launch1: 153, launch2: 223, repair: repair(378), card: [183, 90] },
  // prettier-ignore
  '956x440': { header: 82, map: 258, squad: 66, base: [333, 455, 333, 455], pan: 0, launch1: 153, launch2: 223, repair: repair(304), card: [40, 40] },
  // prettier-ignore
  '834x1194': { header: [122, 122, 112, 112], map: 0, squad: 0, base: 0, pan: 0, launch1: 0, launch2: 0, repair: repair(0), card: [0, 0] },
};

const COLUMNS: Readonly<Record<string, Columns>> = {
  '1194x834': { status: 0, side: undefined, mid: [188, 555, 188, 555] },
  '1024x768': { status: 0, side: [742, 1109, 653, 1020], mid: 0 },
  '1280x800': { status: 0, side: undefined, mid: [119, 439, 119, 439] },
  '1366x768': { status: 0, side: undefined, mid: [151, 471, 151, 471] },
};

// Вікна з мишею; решта — дотик, телефони — мобільні
const MOUSE = ['1024x768', '1280x800', '1366x768'];

interface Measured {
  tabbed: boolean;
  header: number;
  small: number; // найменша сторона кнопки шапки
  roster: number; // бюстів у сітці
  cards: number; // карток машин
  [key: string]: number | boolean | null;
}

// Один вимір стану: ті самі прийоми, що в переміру п80.1. Вкладки перемикаються тут же: розмітка — синхронна, два кадри —
// на перерахунок (полотно мапи, контейнерні запити). «До кнопки» — скільки прогорнути, щоб її стало видно цілком
const measureState = (page: Page): Promise<Measured> =>
  page.evaluate(async () => {
    const frames = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const de = document.documentElement;
    const px = (n: number): number => Math.round(n);
    const seen = (e: Element): boolean => e.checkVisibility({ checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 0;
    const scroll = (e: Element): number => {
      const oy = getComputedStyle(e).overflowY;
      return oy === 'auto' || oy === 'scroll' ? Math.max(0, e.scrollHeight - e.clientHeight) : 0;
    };
    const need = (selector: string): number | null => {
      const e = [...document.querySelectorAll<HTMLElement>(selector)].find(seen);
      if (e === undefined) return null;
      const anc: [Element, number][] = [];
      for (let c = e.parentElement; c && c !== document.body && c !== de; c = c.parentElement) anc.push([c, c.scrollTop]);
      const y0 = scrollY;
      e.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      let dist = Math.abs(scrollY - y0);
      for (const [c, t] of anc) dist += Math.abs(c.scrollTop - t);
      const tabs = document.getElementById('geo-tabs');
      if (tabs && getComputedStyle(tabs).display !== 'none') {
        const t = tabs.getBoundingClientRect();
        const r = e.getBoundingClientRect();
        if (t.width > t.height && r.bottom > t.top && r.top < t.bottom) dist += r.bottom - t.top;
      }
      scrollTo(0, y0);
      for (const [c, t] of anc) c.scrollTop = t;
      return px(dist);
    };
    const tabbed = document.getElementById('geo-tabs')!.checkVisibility();
    const buttons = [...document.querySelectorAll('#topbar button')].filter(seen).map((b) => b.getBoundingClientRect());
    const out: Measured = {
      tabbed,
      header: px(document.getElementById('topbar')!.getBoundingClientRect().height),
      small: px(Math.min(...buttons.map((b) => Math.min(b.width, b.height)))),
      roster: document.querySelectorAll('#roster-grid > button').length,
      cards: document.querySelectorAll('#fighter .fighter-card').length,
    };
    const y = (): number => Math.max(0, de.scrollHeight - de.clientHeight);
    const side = (): number => Math.max(0, de.scrollWidth - de.clientWidth);
    const open = async (id: string): Promise<void> => {
      document.getElementById('geo-tab-' + id)!.click();
      scrollTo(0, 0);
      await frames();
    };
    if (tabbed) {
      await open('map');
      Object.assign(out, { map: y(), side: side(), launch1: need('#ops button.mission'), launch2: need('[id^="btn-mission-"]') });
      await open('squad');
      Object.assign(out, { squad: y(), card: need('#roster-card'), side: Math.max(side(), out.side as number) });
      await open('base');
      const pic = document.querySelector('#base-view .bv-scroll')!;
      const pan = getComputedStyle(pic).overflowX === 'auto' ? pic.scrollWidth - pic.clientWidth : 0;
      Object.assign(out, { base: y(), pan, repair: need('#btn-repair'), side: Math.max(side(), out.side as number) });
      await open('map');
    } else {
      await frames();
      const column = (id: string): number | null => {
        const e = document.getElementById(id);
        return e && seen(e) ? scroll(e) : null;
      };
      Object.assign(out, { page: y(), side: side(), status: column('status'), sideColumn: column('side'), mid: column('mid') });
    }
    return out;
  });

for (const [win, max] of Object.entries({ ...TABBED, ...COLUMNS })) {
  const [width, height] = win.split('x').map(Number) as [number, number];
  const touch = !MOUSE.includes(win);
  test.describe(`п80.6: прокрутка головного екрана — ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch && Math.min(width, height) < 500 });

    test(`п80.6: таблиця п. 19 — чотири стани, uk / en / de — ${width} × ${height}`, async ({ page }) => {
      const errors = watchErrors(page);
      for (const lang of LANGS) {
        await openGame(page, stateSave('12s'), lang);
        for (const state of STATES) {
          await loadSave(page, stateSave(state));
          const m = await measureState(page);
          const label = `${win} ${lang} ${state}`;
          // замір не порожній: стан — той, що названо
          expect([m.roster, m.cards], `${label}: бюсти й машини`).toEqual([Number.parseInt(state, 10), 3]);
          expect(m.tabbed, `${label}: вкладки`).toBe(win in TABBED);
          const within = (name: string, cell: Cell, got: number | boolean | null = m[name]!): void => {
            const limit = at(cell, state);
            if (limit === null) expect.soft(got, `${label}: ${name} — кнопки немає`).toBeNull();
            else {
              expect(got, `${label}: ${name} — є що міряти`).not.toBeNull();
              expect.soft(got as number, `${label}: ${name}`).toBeLessThanOrEqual(limit);
            }
          };
          expect.soft(m.side, `${label}: прокрутка вбік`).toBe(0);
          if ('header' in max) {
            const t = max;
            for (const k of ['header', 'map', 'squad', 'base', 'pan', 'launch1', 'launch2', 'repair'] as const) within(k, t[k]);
            within('card', t.card[state.startsWith('12') ? 0 : 1]);
          } else {
            expect.soft(m.page, `${label}: сторінка не гортається`).toBe(0);
            within('status', max.status);
            within('mid', max.mid);
            if (max.side === undefined) expect(m.sideColumn, `${label}: спільної колонки немає`).toBeNull();
            else within('sideColumn', max.side);
          }
          if (touch) expect.soft(m.small, `${label}: кнопки шапки — не менші за 44 px`).toBeGreaterThanOrEqual(44);
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- EARS 2–4, 17: сітка й картка --------------------------------------------------------------------------------

// Сім речей картки бійця (ключі плиток — слоти спорядження)
const SLOTS = [
  ['armor', 'armor'],
  ['light', 'light-armor'],
  ['optics', 'optics'],
  ['medkit', 'medkit'],
  ['grenade', 'grenade'],
  ['charge', 'breach-charge'],
  ['jammer', 'jammer'],
] as const;

// Боєць із вибраним бюстом: натиснутий лише він, видно лише його рядок
async function expectPicked(page: Page, id: string, label: string): Promise<void> {
  const pressed = await page
    .locator('#roster-grid > button[aria-pressed="true"]')
    .evaluateAll((bs) => bs.map((b) => b.id.replace('btn-pick-', '')));
  expect(pressed, `${label}: натиснуто лише обраний бюст`).toEqual([id]);
  await expect(page.locator('#roster-card .soldier:visible'), `${label}: картка одна`).toHaveCount(1);
  await expect(page.locator('#roster-card #btn-profile-' + id), `${label}: картка обраного`).toBeVisible();
}

for (const win of [
  { width: 375, height: 667, touch: true },
  { width: 1366, height: 768, touch: false },
]) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п80.6: сітка й картка — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    test(`п80.6: кожен боєць досяжний, сім речей видають і знімають, обраний тримається — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, stateSave('12s'), 'uk');
      const squad = page.locator('#geo-tab-squad');
      if (await squad.isVisible()) await squad.click();
      const first = await readSave(page);
      const ids = (first.state.roster.soldiers as { id: string }[]).map((u) => u.id);
      const hospital = Object.keys(first.state.roster.hospital);
      expect([ids.length, hospital.length], 'сейв: 12 бійців, четверо в лікарні').toEqual([12, 4]);
      for (const id of ids) {
        const bust = page.locator('#btn-pick-' + id);
        for (const part of ['.pt', '.r-hp', '.gear-strip', '.r-call', '.r-role'])
          await expect(bust.locator(part).first(), `${id}: ${part}`).toBeVisible();
        const heal = bust.locator('.r-heal');
        if (hospital.includes(id)) await expect(heal, `${id}: позначка лікарні`).toBeVisible();
        else await expect(heal, `${id}: позначки лікарні немає`).toHaveCount(0);
        await bust.click();
        await expectPicked(page, id, id);
        await expect(page.locator('#profile-dialog'), `${id}: тап по бюсту сітки профілю не відкриває`).toBeHidden();
      }
      // боєць у лікарні: картка показує строк, як рядок ростера
      await page.locator('#btn-pick-' + hospital[0]!).click();
      await expect(page.locator('#roster-card .soldier:visible .s-stats .meta')).toHaveCount(1);

      // новобранець без речей (ids[7] — восьмий у ростері): не боєць на вході; дві дії — бюст і плитка
      const target = ids[7]!;
      await page.locator('#btn-pick-' + target).click();
      await expectPicked(page, target, 'новобранець');
      for (const [slot, item] of SLOTS) {
        const tile = page.locator(`#btn-equip-${target}-${slot}`);
        const state = async (): Promise<[number, boolean]> => {
          const raw = await readSave(page);
          return [raw.state.workshop.store[item] as number, raw.state.workshop.equipped[target]?.[slot] === true];
        };
        await expect(tile, `${slot}: порожня`).toHaveAttribute('aria-pressed', 'false');
        const [stock] = await state();
        await tile.click();
        await expect(tile, `${slot}: видано`).toHaveAttribute('aria-pressed', 'true');
        expect(await state(), `${slot}: склад і спорядження`).toEqual([stock - 1, true]);
        await tile.click();
        await expect(tile, `${slot}: знято`).toHaveAttribute('aria-pressed', 'false');
        expect(await state(), `${slot}: склад і спорядження`).toEqual([stock, false]);
      }
      // оновлення панелі (тік часу) обраного не міняє
      await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
      await expectPicked(page, target, 'після тіку');

      // завантаження іншого сейва — знову правило входу: перший боєготовий, якому «Спорядити» має що видати (бурштинова
      // риска смужки); перший у ростері в лікарні
      const other = stateSave('7s', (raw) => {
        raw.state.roster.hospital[raw.state.roster.soldiers[0].id] = 500;
      });
      // обраний до завантаження є і в новому сейві, але в лікарні: правило входу його не візьме
      await page.locator('#btn-pick-' + ids[0]!).click();
      await expectPicked(page, ids[0]!, 'перед завантаженням');
      await loadSave(page, other);
      const entry = await page.locator('#roster-grid > button').evaluateAll((bs) => {
        const b = bs.find((x) => !x.classList.contains('hurt') && x.querySelector('.gear-strip i.up') !== null);
        return b?.id.replace('btn-pick-', '') ?? '';
      });
      expect(entry, 'є кому видати, і це не перший у ростері').not.toBe('');
      expect(entry).not.toBe(ids[0]);
      await expectPicked(page, entry, 'на вході після завантаження');
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- EARS 13: цілі рядків журналу в браузері ---------------------------------------------------------------------

// Висота стрічки з кнопками цілей і з тим самим текстом замість них (рядок без цілі — текст, як на `main`)
const logHeights = (page: Page): Promise<{ with: number; without: number; targets: number; hit: number }> =>
  page.evaluate(() => {
    const log = document.getElementById('log')!;
    const buttons = [...log.querySelectorAll<HTMLButtonElement>('button.j-go')];
    const hit = Math.min(...buttons.map((b) => Number.parseFloat(getComputedStyle(b, '::after').height)));
    // висота записів, а не стрічки: коротка стрічка не гортається, і scrollHeight обидва рази — її власна висота
    const rows = (): number => [...log.children].reduce((sum, li) => sum + li.getBoundingClientRect().height, 0);
    const full = rows();
    const texts = buttons.map((b) => {
      const text = document.createTextNode(b.textContent ?? '');
      b.replaceWith(text);
      return [b, text] as const;
    });
    const bare = rows();
    for (const [b, text] of texts) text.replaceWith(b);
    return { with: full, without: bare, targets: buttons.length, hit };
  });

for (const win of [
  { width: 375, height: 667, touch: true },
  { width: 956, height: 440, touch: true }, // однорядкові записи: поле дотику тримає лише воно
  { width: 1366, height: 768, touch: false },
]) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п80.6: цілі журналу — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    test(`п80.6: рядок про річ веде в «Кузню», про зонд — до «Операцій»; у бою цілей немає — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      // стан із річчю, що добудовується, і без зондів: новий рядок журналу з'явиться з тіком
      await openGame(
        page,
        stateSave('7s', (raw) => {
          raw.state.workshop.queue = [{ id: 'grenade', ticksLeft: 1 }];
          raw.state.geo.ufos = [];
          raw.state.intercept.activeUfoId = null;
        }),
        'uk'
      );
      const click = (id: string): Promise<void> => page.evaluate((i) => (document.getElementById(i) as HTMLButtonElement).click(), id);
      const press = async (selector: string, text: RegExp): Promise<void> => {
        await click('btn-log');
        await expect(page.locator('#journal')).toHaveClass(/expanded/);
        const row = page.locator(selector, { hasText: text }).first();
        await (win.touch ? row.tap() : row.click());
        await expect(page.locator('#journal'), 'тап по рядку закриває журнал').not.toHaveClass(/expanded/);
      };
      await click('btn-tick');
      await click('btn-log');
      const m = await logHeights(page);
      expect(m.targets, 'є рядок із ціллю').toBeGreaterThan(0);
      expect(m.with, 'записи не вищі, ніж без цілей (прокрутка журналу — не більша, ніж на `main`)').toBeLessThanOrEqual(m.without);
      if (win.touch) expect(m.hit, 'поле дотику рядка ≥ 44 px').toBeGreaterThanOrEqual(44);
      await click('btn-log');
      await press('#log button.j-go', /[Гг]ранат/);
      await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
      await expect(page.locator('#rc-itm-grenade'), '«Кузню» видно: вкладка чи картина бази перемкнулась').toBeVisible();
      await expect(page.locator('#rc-itm-grenade')).toHaveAttribute('aria-pressed', 'true');

      // зонд: тіками до появи в «Операціях», рядок журналу веде на його рядок
      if (win.touch) await click('geo-tab-map');
      else await click('geo-view-city');
      for (let i = 0; i < 200 && (await page.locator('#ops [id^="op-probe-"]').count()) === 0; i++) await click('btn-tick');
      await expect(page.locator('#ops [id^="op-probe-"]'), 'зонд за 200 тіків').not.toHaveCount(0);
      // з іншої вкладки: тап по рядку має сам увімкнути «Мапу» (ADR-0364 п. 16)
      if (win.touch) await click('geo-tab-squad');
      await press('#log button.j-go', /зонд/i);
      if (win.touch) await expect(page.locator('body'), 'рядок зонда вмикає «Мапу»').toHaveAttribute('data-geo-tab', 'map');
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.id ?? ''), { message: 'фокус — на рядку зонда, не на кнопці' })
        .toMatch(/^op-probe-/);
      await expect(page.locator('#ops [id^="op-probe-"]').first()).toBeInViewport();

      // бій: рядки — текст. Зонд уже приземлився чи ще летить — місія берегова: чекаємо кнопку місії
      for (let i = 0; i < 200 && (await page.locator('#ops button.mission').count()) === 0; i++) await click('btn-tick');
      await page.locator('#ops button.mission').first().click();
      await page.locator('#btn-deploy').click();
      await expect(page.locator('#log button.j-go')).toHaveCount(0);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}
