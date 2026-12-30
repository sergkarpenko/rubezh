// e2e/phase86.scenario.ts — п86.3 (Т.818, ADR-0374): гейти «на складі є краще» — ▲, заміна тим самим «Спорядити», «Повернути».
// - Позначки (EARS 1, 6, 10, 12): стани рисок, ▲ у «Загоні», на зоні й плитках вікна висадки, числа — літералами за правилом
//   п. 7–8 і 10–11, трьома мовами; ▲ відмінний формою й читний у світлій темі.
// - Заміна (EARS 2–5, 14): кожна з трьох кнопок проти сейва «Авто» — видане, склад із модулями й показники бійців; сума речей
//   та сама; повторний план порожній; «Повернути» — стан до тапу.
// - Вибір гравця (EARS 7): тап по плитці міняє сам, а лишена зброя підказки не гасить.
// - Розміри (EARS 10, 11): вікно висадки й «Загін» із ▲ — ті самі рамки й прокрутка, що й без «краще»; кнопка бійця ≥ 44 px.
// Тут не тримається: порада «видайте» і перша картка (EARS 6) — src/ui/next-step.test.ts і panels.test.ts; бій і кінець партії
// (EARS 13) — panels.test.ts, profile.test.ts; решта ADR-0362 (EARS 8) — e2e/phase79.scenario.ts; межі прокрутки ADR-0356 —
// e2e/phase76.scenario.ts; бот (EARS 9) — вимір п86.2; «Як грати» (EARS 11, 12) — help.test.ts, acceptance і phase49.
import { expect, test, type Page } from '@playwright/test';
import { createParty, deserializeParty, serializeParty } from '../src/core/save';
import { CoreMirror } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const SIX = ['s1', 's2', 's3', 's4', 's5', 's6'] as const;

// Тексти ADR-0374 п. 13 і назви зброї
const TEXT = {
  uk: {
    better: 'На складі є краще: ',
    launcher: 'Гранатомет «Грім» · Магазин',
    sniper: 'Гвинтівка «Голка» · Ствол',
    squad: 'Видати загонові зі складу й замінити на краще: ',
    one: 'Видати бійцеві зі складу й замінити на краще: ',
    all: 'Видати боєготовим зі складу й замінити на краще: ',
    none: 'Спорядити: на складі нічого для порожніх слотів і нічого кращого',
    undo: 'Повернути, як було: ',
    strip: 'Спорядження: видано 2 з 6, можна видати ще: 1, є краще: 1',
  },
  en: {
    better: 'Better in storage: ',
    launcher: '',
    sniper: '',
    squad: 'Issue to the squad from storage and swap in better gear: ',
    one: 'Issue to this fighter from storage and swap in better gear: ',
    all: 'Issue to fit operatives from storage and swap in better gear: ',
    none: 'Equip: nothing in storage for empty slots and nothing better',
    undo: 'Put back as it was: ',
    strip: 'Gear: 2 of 6 issued, more available in storage: 1, better available: 1',
  },
  de: {
    better: 'Besser im Lager: ',
    launcher: '',
    sniper: '',
    squad: 'Trupp aus dem Lager ausrüsten und gegen Besseres tauschen: ',
    one: 'Kämpfer aus dem Lager ausrüsten und gegen Besseres tauschen: ',
    all: 'Einsatzfähige aus dem Lager ausrüsten und gegen Besseres tauschen: ',
    none: 'Ausrüsten: nichts für leere Plätze und nichts Besseres im Lager',
    undo: 'Vorherigen Stand wiederherstellen: ',
    strip: 'Ausrüstung: 2 von 6 ausgegeben, im Lager verfügbar: 1, Besseres: 1',
  },
} as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = { state: Record<string, any> };

const NO_GEAR = { armor: false, optics: false, medkit: false, grenade: false } as const;

// s1 — штурмовик зі «Шквалом · Приціл», s2 — снайпер із голою «Голкою», s3 — штурмовик із «Гартом», s4 і s5 — «Град · Магазин»,
// s6 — у лікарні; загін місії — s1, s2, s3. На складі «Грім · Магазин», «Голка · Ствол» і гель. План обох кнопок — 4 речі:
// s1 — «Грім» і гель, s2 — «Голка · Ствол», s3 — «Шквал · Приціл», який звільнить s1 (у частку s3 не входить: ▲ й кнопки немає).
// better: false — на складі лише гель: той самий вигляд вікна без жодного «краще»
function makeSave(better = true): { save: string; probe: string } {
  const m = new CoreMirror(0, 'норма', createParty(42, 'норма'));
  for (let i = 0; i < 300 && m.targets().length === 0; i++) m.tick();
  const raw = JSON.parse(serializeParty(m.party, '')) as Raw;
  const { state } = raw;
  state.research.completed = ['launcher', 'shotgun', 'mg', 'sniper', 'weapon-mods'];
  for (const [id, role] of Object.entries({ s1: 'assault', s2: 'sniper', s3: 'assault' }))
    Object.assign(state.roster.careers[id], { role, xp: 2 });
  state.roster.hospital.s6 = 900;
  Object.assign(state.workshop.store, { medkit: 1 });
  if (better) state.workshop.modded = { launcher: { mag: 1 }, sniper: { 'long-barrel': 1 } };
  state.workshop.equipped = {
    s1: { ...NO_GEAR, weapon: 'shotgun', mod: 'scope' },
    s2: { ...NO_GEAR, weapon: 'sniper' },
    s4: { ...NO_GEAR, weapon: 'mg', mod: 'mag' },
    s5: { ...NO_GEAR, weapon: 'mg', mod: 'mag' },
  };
  return { save: serializeParty(deserializeParty(JSON.stringify(raw)), ''), probe: m.targets()[0]!.id };
}

async function openGame(page: Page, save: string, lang: Lang = 'uk', theme = ''): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate(
    ([s, th]) => {
      localStorage.clear();
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.sound', '0');
      if (th !== '') localStorage.setItem('rubezh.settings.theme', th!);
      localStorage.setItem('rubezh.save.1', s!);
    },
    [save, theme]
  );
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeAttached();
}

async function squadTab(page: Page): Promise<void> {
  const tab = page.locator('#geo-tab-squad');
  if (await tab.isVisible()) await tab.click();
}

async function openLoadout(page: Page, probe: string): Promise<void> {
  await page.evaluate((id) => document.querySelector<HTMLElement>(`#op-probe-${id} button.mission`)!.click(), probe);
  await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
}

// риски: u — бурштинова, o — блакитна, b — блакитна з ▲, «-» — темна
const pips = (page: Page, sel: string): Promise<string> =>
  page
    .locator(sel + ' > i')
    .evaluateAll((is) => is.map((i) => (({ up: 'u', on: 'o', 'on better': 'b' }) as Record<string, string>)[i.className] ?? '-').join(''));

const STRIPS = { s1: '--bo-u', s2: '--b---', s3: '------', s4: '--oo--', s5: '--oo--', s6: '------' } as const;
const marksOf = (page: Page): Promise<string[]> => page.locator('.lo-better').evaluateAll((es) => es.map((e) => e.closest('button')!.id));

interface Gear {
  store: Record<string, number>;
  modded: Record<string, Record<string, number>>;
  equipped: Record<string, Record<string, unknown>>;
  soldiers: unknown[];
}
// Склад, видане й показники бійців — із тексту сейва; нулі, false і порожні записи не рахуються
function gearOf(text: string): Gear {
  const s = (JSON.parse(text) as Raw).state;
  const prune = <T>(o: Record<string, T>): Record<string, T> =>
    Object.fromEntries(
      Object.entries(o).filter(([, v]) => Boolean(v) && !(typeof v === 'object' && Object.keys(v as object).length === 0))
    );
  const each = <T>(o: Record<string, Record<string, T>> = {}): Record<string, Record<string, T>> =>
    prune(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, prune(v)])));
  return {
    store: prune(s.workshop.store as Record<string, number>),
    modded: each(s.workshop.modded as Gear['modded']),
    equipped: each(s.workshop.equipped as Gear['equipped']),
    soldiers: s.roster.soldiers as unknown[],
  };
}
const autoSave = async (page: Page): Promise<Gear> => gearOf((await page.evaluate(() => localStorage.getItem('rubezh.save.auto')))!);

// Усі копії зброї партії — на складі й на бійцях: «зброя» чи «зброя·модуль»
function weapons({ store, modded, equipped }: Gear): string[] {
  const all = Object.values(equipped).flatMap((e) => (e.weapon === undefined ? [] : [[e.weapon, e.mod].filter(Boolean).join('·')]));
  for (const id of ['launcher', 'shotgun', 'sniper', 'mg', 'jet']) {
    const mods = Object.entries(modded[id] ?? {}).flatMap(([mod, n]) => Array<string>(n).fill(id + '·' + mod));
    all.push(...mods, ...Array<string>(store[id] ?? 0).fill(id)); // `store` — лише копії без модуля
  }
  return all.sort();
}

for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 375, height: 667, touch: true },
] as const) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п86.3: ▲ і числа — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    test(`▲ — лише там, де річ дасть кнопка цього місця; числа й тексти — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = makeSave();
      for (const lang of win.touch ? (['uk'] as const) : LANGS) {
        const t = TEXT[lang];
        await openGame(page, save, lang);
        await squadTab(page);
        for (const id of SIX) {
          expect(await pips(page, `#btn-pick-${id} .gear-strip`), `${lang} ${id}: сітка`).toBe(STRIPS[id]);
          expect(await pips(page, `#roster .soldier:has(#btn-profile-${id}) .gear-strip`), `${lang} ${id}: картка`).toBe(STRIPS[id]);
        }
        await expect(page.locator('#btn-pick-s1 .gear-strip')).toHaveAttribute('aria-label', t.strip);
        // «Загін»: ▲ праворуч від зброї — у s1 і s2
        const marks = await page
          .locator('#roster .s-better')
          .evaluateAll((es) =>
            es.map((e) => [e.closest('.soldier')!.querySelector('button')!.id, e.getAttribute('aria-label')!, e.getAttribute('title')])
          );
        expect(marks.map((m) => m[0])).toEqual(['btn-profile-s1', 'btn-profile-s2']);
        for (const [, label, title] of marks) expect([label!.startsWith(t.better), title]).toEqual([true, label]);
        if (lang === 'uk') expect(marks.map((m) => m[1])).toEqual([t.better + t.launcher, t.better + t.sniper]);
        await page.locator('#btn-pick-s1').click();
        const [gun, mark] = [page.locator('.soldier:visible .s-wpn'), page.locator('.soldier:visible .s-better')];
        const [g, m] = [(await gun.boundingBox())!, (await mark.boundingBox())!];
        expect(m.x, '▲ — праворуч від зброї').toBeGreaterThanOrEqual(g.x + g.width);
        expect(Math.abs(m.y + m.height / 2 - g.y - g.height / 2), 'у тому самому рядку').toBeLessThan(8);
        await expect(page.locator('#btn-gear-all')).toHaveAttribute('aria-label', t.all + '4');
        await expect(page.locator('#btn-gear-all b')).toHaveText('4');
        if (win.touch) await expect(page.locator('#geo-tab-squad .tab-badge')).toHaveText('4');

        await page.locator('#btn-profile-s1').click();
        expect(await pips(page, '.pf-info > .gear-strip'), 'профіль').toBe(STRIPS.s1);
        await page.locator('#btn-profile-close').click();

        // вікно висадки: ▲ на зоні s1 і s2, плитка — саме та копія, що її дасть кнопка
        await openLoadout(page, probe);
        for (const id of ['s1', 's2', 's3'] as const) expect(await pips(page, `#btn-lo-pick-${id} .gear-strip`)).toBe(STRIPS[id]);
        expect(await marksOf(page)).toEqual(['btn-lo-weapon-s1', 'btn-lo-weapon-s2']);
        await expect(page.locator('#btn-gear-squad')).toHaveAttribute('aria-label', t.squad + '4');
        await expect(page.locator('#btn-gear-s1')).toHaveAttribute('aria-label', t.one + '2');
        await expect(page.locator('#btn-gear-s2')).toHaveAttribute('aria-label', t.one + '1');
        await expect(page.locator('#btn-gear-s3'), 'звільнене іншим — не його частка').toHaveCount(0);
        await page.locator('#btn-lo-weapon-s1').click();
        expect(await marksOf(page)).toContain('btn-lo-w-s1-launcher-mag');
        await expect(page.locator('.lo-sheet .lo-better'), 'одна плитка').toHaveCount(1);
        const label = (await page.locator('#btn-lo-w-s1-launcher-mag').getAttribute('aria-label'))!;
        const name = label.split('. ' + t.better)[0]!;
        expect(label, 'назва копії — та сама, що в підказці').toBe(`${name}. ${t.better}${name}`);
        if (lang === 'uk') expect(name).toBe(t.launcher);
        expect(await page.locator('#btn-lo-weapon-s1').getAttribute('aria-label')).toContain('. ' + t.better + name);
        await page.locator('#btn-lo-weapon-s1').click();
        await page.locator('#btn-deploy-cancel').click();
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

for (const lang of LANGS) {
  test(`п86.3: «Спорядити» міняє видане на краще, «Повернути» вертає все — проти сейва (${lang})`, async ({ page }) => {
    const errors = watchErrors(page);
    const t = TEXT[lang];
    const { save, probe } = makeSave();
    const before = gearOf(save);
    expect(before.modded, 'склад до тапу').toEqual({ launcher: { mag: 1 }, sniper: { 'long-barrel': 1 } });
    await openGame(page, save, lang);
    // другий тап одразу по тому самому місцю guardDoubleTap з'їдає (400 мс)
    const tap = async (sel: string): Promise<void> => {
      await page.locator(sel).click();
      await page.waitForTimeout(450);
    };
    const label = (sel: string) => expect(page.locator(sel), sel);
    const mg = { weapon: 'mg', mod: 'mag' };
    // обидві кнопки «всіх»: «Гранатомет» s1, «Голка · Ствол» s2, звільнений «Шквал · Приціл» s3; на складі — гола «Голка»
    const swapped = {
      store: { sniper: 1 },
      modded: {},
      equipped: {
        s1: { weapon: 'launcher', mod: 'mag', medkit: true },
        s2: { weapon: 'sniper', mod: 'long-barrel' },
        s3: { weapon: 'shotgun', mod: 'scope' },
        s4: mg,
        s5: mg,
      },
    };
    const names = (g: Gear): string[] => (g.soldiers as { weapon: { name: string } }[]).map((u) => u.weapon.name);

    await squadTab(page);
    await tap('#btn-gear-all');
    const after = await autoSave(page);
    const { store, modded, equipped } = after;
    expect({ store, modded, equipped }, 'лише ці речі в лише цих бійців').toEqual(swapped);
    expect(weapons(after), 'копії зброї ті самі, з модулями').toEqual(weapons(before));
    expect(names(after)[0], 'зброя бійця — нова').not.toBe(names(before)[0]);
    await label('#btn-gear-all').toHaveAttribute('aria-label', t.undo + '4');
    await expect(page.locator('#roster .s-better, #roster-grid .better')).toHaveCount(0);
    await tap('#btn-gear-all');
    expect(await autoSave(page), '«Повернути» — стан до тапу').toEqual(before);
    await label('#btn-gear-all').toHaveAttribute('aria-label', t.all + '4');

    await openLoadout(page, probe);
    await tap('#btn-gear-squad');
    expect(await autoSave(page), 'загін місії').toEqual(after);
    expect(await marksOf(page)).toEqual([]);
    await label('#btn-gear-squad').toHaveAttribute('aria-label', t.undo + '4');
    await tap('#btn-gear-squad');
    expect(await autoSave(page), 'загін: «Повернути»').toEqual(before);

    // боєць — лише його частка, не чекаючи заміни в іншого; колишня зброя — на складі своєю копією
    await tap('#btn-gear-s1');
    const one = await autoSave(page);
    expect({ store: one.store, modded: one.modded, equipped: one.equipped }).toEqual({
      store: {},
      modded: { shotgun: { scope: 1 }, sniper: { 'long-barrel': 1 } },
      equipped: { s1: swapped.equipped.s1, s2: { weapon: 'sniper' }, s4: mg, s5: mg },
    });
    expect(weapons(one)).toEqual(weapons(before));
    await label('#btn-gear-s1').toHaveAttribute('aria-label', t.undo + '2');
    await tap('#btn-gear-s1');
    expect(await autoSave(page), 'боєць: «Повернути»').toEqual(before);

    // повторний план порожній: заміну зроблено, гру перезавантажено — «Повернути» немає, видавати й міняти нічого
    await tap('#btn-gear-squad');
    await page.reload();
    const help = page.locator('#btn-help-close');
    if (await help.isVisible()) await help.click();
    await page.locator('#btn-start-continue').click();
    await squadTab(page);
    await label('#btn-gear-all').toHaveAttribute('aria-label', t.none);
    await expect(page.locator('#btn-gear-all')).toBeDisabled();
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

test('п86.3: вибір гравця — плитка міняє сама, лишений «Шквал» підказки не гасить (EARS 7)', async ({ page }) => {
  const errors = watchErrors(page);
  const { save, probe } = makeSave();
  await openGame(page, save);
  await openLoadout(page, probe);
  const zone = page.locator('#btn-lo-weapon-s1');
  await zone.click();
  await page.locator('#btn-lo-w-s1-launcher-mag').click();
  expect((await autoSave(page)).equipped.s1).toMatchObject({ weapon: 'launcher', mod: 'mag' });
  expect(await marksOf(page), 'краще вже в руках').not.toContain('btn-lo-weapon-s1');
  if ((await page.locator('.lo-sheet').count()) === 0) await zone.click();
  await page.locator('#btn-lo-w-s1-shotgun-scope').click();
  expect((await autoSave(page)).equipped.s1).toMatchObject({ weapon: 'shotgun', mod: 'scope' });
  expect(await marksOf(page), 'вибір не запам’ятано').toContain('btn-lo-weapon-s1');
  await expect(page.locator('#btn-gear-squad')).toHaveAttribute('aria-label', TEXT.uk.squad + '4');
  expect(errors, errors.join(' | ')).toEqual([]);
});

// Контраст знака з тлом: колір знака проти плашки поверх чорного й білого — гірший із двох (що під плашкою — залежить від картини)
test('п86.3: ▲ — форма, а не лише колір, і читний у кожній темі', async ({ page }) => {
  for (const theme of ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden']) {
    const { save, probe } = makeSave();
    await openGame(page, save, 'uk', theme);
    await expect(page.locator('#btn-pick-s1')).toBeAttached();
    const tip = await page.locator('#btn-pick-s1 .gear-strip > .better').evaluate((e) => {
      const b = getComputedStyle(e, '::before');
      return {
        shape: [b.content, b.borderTopWidth, b.borderBottomWidth, b.borderLeftColor],
        color: b.borderBottomColor,
        pip: getComputedStyle(e).backgroundColor,
      };
    });
    expect(tip.shape, `${theme}: трикутник над рискою`).toEqual(['""', '0px', '3px', 'rgba(0, 0, 0, 0)']);
    expect(tip.color).not.toBe(tip.pip);
    await openLoadout(page, probe);
    await page.locator('#btn-lo-weapon-s1').click(); // плитки вибору
    for (const sel of ['#btn-lo-weapon-s1 > .lo-better', '.lo-sheet .lo-better', '#roster .s-better']) {
      const worst = await page
        .locator(sel)
        .first()
        .evaluate((e) => {
          const nums = (c: string): number[] => c.match(/[\d.]+/g)!.map(Number);
          const s = getComputedStyle(e);
          const [fg, [r, g, b, a = 1]] = [nums(s.color), nums(s.backgroundColor) as [number, number, number, number?]];
          const lum = (c: number[]): number => {
            const [x, y, z] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [
              number,
              number,
              number,
            ];
            return 0.2126 * x + 0.7152 * y + 0.0722 * z;
          };
          const ratio = (under: number): number => {
            const bg = [r, g, b].map((v) => v * a + under * (1 - a));
            const [hi, lo] = [lum(fg.slice(0, 3)), lum(bg)].sort((p, q) => q - p) as [number, number];
            return (hi + 0.05) / (lo + 0.05);
          };
          return Math.min(ratio(0), ratio(255));
        });
      expect(worst, `${theme}: контраст ${sel}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

// Рамки вікна висадки: панель, картки з прокруткою, рядок бюстів, ряд дій, зона зброї, плитки; «Загін» — рядок і ростер
const boxes = (page: Page, sels: readonly string[]): Promise<string[]> =>
  page.evaluate(
    (list) =>
      list.map((sel) => {
        const e = document.querySelector<HTMLElement>(sel);
        if (e === null) return sel + ' —';
        const r = e.getBoundingClientRect();
        return `${sel} ${Math.round(r.width)}×${Math.round(r.height)} гортає ${e.scrollHeight - e.clientHeight}/${e.scrollWidth - e.clientWidth}`;
      }),
    sels
  );
const LOADOUT = [
  '#loadout-dialog > .panel',
  '.lo-card.on',
  '.lo-cards',
  '.lo-pickrow',
  '#btn-lo-pick-s1',
  '.lo-actions',
  '#btn-lo-weapon-s1',
  '#btn-gear-s1',
];
const ROSTER = ['#btn-pick-s1', '#roster-grid', '#roster-card', '.soldier:not([hidden]) .s-stats', '#roster'];

for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 1194, height: 834, touch: true },
  { width: 834, height: 1194, touch: true },
  { width: 440, height: 956, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 320, height: 568, touch: true },
  { width: 956, height: 440, touch: true },
  { width: 568, height: 320, touch: true },
] as const) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п86.3: розміри — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    test(`▲ не додає ні висоти, ні прокрутки — ${key} (uk / en / de)`, async ({ page }) => {
      const [marked, plain] = [makeSave(), makeSave(false)];
      for (const lang of LANGS) {
        const got: string[][] = [];
        for (const { save, probe } of [plain, marked]) {
          await openGame(page, save, lang);
          await squadTab(page);
          await page.locator('#btn-pick-s1').click();
          const roster = await boxes(page, ROSTER);
          await openLoadout(page, probe);
          const n = save === marked.save ? 2 : 0;
          await expect(page.locator('#loadout-dialog .lo-better')).toHaveCount(n);
          got.push([...roster, ...(await boxes(page, LOADOUT))]);
        }
        expect(got[1], `${lang}: з ▲ — як без «краще»`).toEqual(got[0]);
        const gear = (await page.locator('#btn-gear-s1').boundingBox())!;
        expect(Math.min(gear.width, gear.height), 'кнопка бійця').toBeGreaterThanOrEqual(44);
        // ▲ — в межах зони й не поверх зброї більше, ніж куток
        const zone = (await page.locator('#btn-lo-weapon-s1').boundingBox())!;
        const mark = (await page.locator('#btn-lo-weapon-s1 > .lo-better').boundingBox())!;
        expect([mark.x >= zone.x, mark.y >= zone.y, mark.x + mark.width <= zone.x + 24, mark.y + mark.height <= zone.y + 20]).toEqual(
          Array(4).fill(true)
        );
      }
    });
  });
}
