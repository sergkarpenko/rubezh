// e2e/phase79.scenario.ts — п79.5 (Т.759, ADR-0362): гейти підказок про спорядження (EARS 2–17, п. 12).
// - Смужка слотів і бурштинові плитки (EARS 5, 17): кожна риска — проти спорядження й складу сейва, записаних літералом
//   за правилом п. 8 (ростер, профіль, плитки «хто летить», картка бійця); колір трьох станів — обчислений стиль.
// - «Спорядити» на бійця, загін місії й усіх боєготових (EARS 2–4, 13–14, 16): сейв «Авто» — той самий, що після тих
//   самих видач по одній ядром у Node; «Повернути» знімає рівно видане й зникає після зміни спорядження чи
//   перезавантаження; числа на кнопках і на вкладці «Загін» — число видач.
// - Шкала небезпеки (EARS 6): 21 сцена таблиці п. 7 — справжні вікна місій, з легкою чи важкою бронею й без. EARS 7
//   («сцена без рівня — без шкали») вікном гри не відтворити (усі сцени мають рівень) — тримає src/ui/loadout.test.ts.
// - «Ангар» (EARS 8, 15) і «Кузня» (EARS 9): три слоти за будь-якого складу, числа й бюсти — літералами.
// - Прокрутка й висоти (EARS 10, п. 12): «Ангар», «Кузня» (і #1240), «Загін» і ряд дій вікна висадки; прокрутку картки
//   вікна висадки тримає таблиця ADR-0356 в e2e/phase76.scenario.ts — тут лише те, чого там немає.
// Тут не тримається: вимкнені кнопки в бою й після кінця партії (EARS 3) — unit-тести src/ui/; «сторінка довша не більш
// як на 65 px» (п. 12, «Ангар» на малих вікнах) — різниця зі збіркою до п79.4, її тут не відтворити: росту не дає межа
// висоти картки машини (202 і 212 px, запас ≈ 2 px).
// Тексти — дослівно з ADR-0362 п. 11 і ADR-0374 п. 13 літералами (EARS 12). Заміну на краще й ▲ тримає e2e/phase86.scenario.ts;
// тут — лише те, що в мішаному стані загону місії штурмовик s3 міняє «Шквал» на «Грім» (ADR-0374 п. 7). Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { canEnterBetrayal, enterBetrayal } from '../src/core/betrayal';
import { campaignTick } from '../src/core/campaign';
import { EQUIP_BUTTON_RULE, applyEquipPlan, equipPlan, equipShare } from '../src/core/equip-plan';
import { squadSize } from '../src/core/research';
import { heartOpen, sealOpen } from '../src/core/second-goal';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { buildScenarioSave, scenarioParty } from '../src/core/scenarios';
import { canEnterSiege, enterSiege } from '../src/core/siege';
import { sortieOpen } from '../src/core/third-goal';
import { botStoryStep, storyTick } from '../src/core/story';
import { chosenSquad, readySoldiers } from '../src/core/squad';
import { REGION_IDS, regionOf } from '../src/core/regions';
import { WORLD_H, WORLD_W } from '../src/core/geo';
import { INCIDENT_WINDOW_MINUTES, type IncidentType } from '../src/core/incidents';
import { isForgeWeapon } from '../src/core/weapons';
import { equipItem, equipWeapon, type ItemId } from '../src/core/workshop';
import { cardScroll } from './card-scroll';
import { showHangar } from './hangar-tab';
import { CoreMirror } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const SIX = ['s1', 's2', 's3', 's4', 's5', 's6'] as const;

// Тексти ADR-0362 п. 11; «Спорядити», «Повернути» і смужка — ADR-0374 п. 13
const TEXT = {
  uk: {
    equip: 'Спорядити',
    undo: 'Повернути',
    squad: (n: number) => `Видати загонові зі складу й замінити на краще: ${n}`,
    one: (n: number) => `Видати бійцеві зі складу й замінити на краще: ${n}`,
    all: (n: number) => `Видати боєготовим зі складу й замінити на краще: ${n}`,
    none: 'Спорядити: на складі нічого для порожніх слотів і нічого кращого',
    undoTitle: (n: number) => `Повернути, як було: ${n}`,
    strip: (on: number, up: number, better: number) => `Спорядження: видано ${on} з 6, можна видати ще: ${up}, є краще: ${better}`,
    danger: ['Небезпека: низька', 'Небезпека: середня', 'Небезпека: висока'],
    slot: (name: string) => `Вільний слот: «${name}» — у «Кузні»`,
    modules: ['Гарматний модуль перехоплювача', 'Бронеплити', 'Сенсорна щогла'],
    pending: (n: number) => `Чекають дії: ${n}`,
    need: (n: number) => `Потрібне бійцям: ${n}`,
  },
  en: {
    equip: 'Equip',
    undo: 'Undo',
    squad: (n: number) => `Issue to the squad from storage and swap in better gear: ${n}`,
    one: (n: number) => `Issue to this fighter from storage and swap in better gear: ${n}`,
    all: (n: number) => `Issue to fit operatives from storage and swap in better gear: ${n}`,
    none: 'Equip: nothing in storage for empty slots and nothing better',
    undoTitle: (n: number) => `Put back as it was: ${n}`,
    strip: (on: number, up: number, better: number) =>
      `Gear: ${on} of 6 issued, more available in storage: ${up}, better available: ${better}`,
    danger: ['Danger: low', 'Danger: medium', 'Danger: high'],
    slot: (name: string) => `Free slot: ${name} — at the Forge`,
    modules: ['Interceptor Gun Module', 'Armor Plates', 'Sensor Mast'],
    pending: (n: number) => `Actions waiting: ${n}`,
    need: (n: number) => `Needed by fighters: ${n}`,
  },
  de: {
    equip: 'Ausrüsten',
    undo: 'Rückgängig',
    squad: (n: number) => `Trupp aus dem Lager ausrüsten und gegen Besseres tauschen: ${n}`,
    one: (n: number) => `Kämpfer aus dem Lager ausrüsten und gegen Besseres tauschen: ${n}`,
    all: (n: number) => `Einsatzfähige aus dem Lager ausrüsten und gegen Besseres tauschen: ${n}`,
    none: 'Ausrüsten: nichts für leere Plätze und nichts Besseres im Lager',
    undoTitle: (n: number) => `Vorherigen Stand wiederherstellen: ${n}`,
    strip: (on: number, up: number, better: number) => `Ausrüstung: ${on} von 6 ausgegeben, im Lager verfügbar: ${up}, Besseres: ${better}`,
    danger: ['Gefahr: niedrig', 'Gefahr: mittel', 'Gefahr: hoch'],
    slot: (name: string) => `Freier Platz: ${name} — in der Schmiede`,
    modules: ['Geschützmodul für Abfangjäger', 'Panzerplatten', 'Sensormast'],
    pending: (n: number) => `Offene Aktionen: ${n}`,
    need: (n: number) => `Von Kämpfern benötigt: ${n}`,
  },
} as const;

// --- партії й сторінка ------------------------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = { state: Record<string, any> };
interface Save {
  save: string;
  probe: string;
}

// Партія на геосцені з приземленим зондом (сід 42, «норма»); edit правує сейв
// wear — видане бійцям: речі зі складу тими самими діями ядра, тож показники бійців відповідають спорядженню
function makeSave(edit: (raw: Raw) => void = () => {}, wear: Readonly<Record<string, readonly ItemId[]>> = {}): Save {
  const m = new CoreMirror(0, 'норма', createParty(42, 'норма'));
  for (let i = 0; i < 300 && m.targets().length === 0; i++) m.tick();
  const raw = JSON.parse(serializeParty(m.party, '')) as Raw;
  edit(raw);
  const p = deserializeParty(JSON.stringify(raw));
  for (const [id, items] of Object.entries(wear)) {
    const soldier = p.roster.soldiers.find((u) => u.id === id)!;
    for (const item of items) {
      p.workshop.store[item] += 1;
      if (isForgeWeapon(item)) equipWeapon(p.workshop, soldier, item);
      else equipItem(p.workshop, soldier, item);
    }
  }
  return { save: serializeParty(p, ''), probe: m.targets()[0]!.id };
}

const NO_GEAR = { armor: false, optics: false, medkit: false, grenade: false } as const;

// Мішаний стан: s1 — легка броня, око, гель і «Град»; s2 — снайпер без нічого; s3 — штурмовик у важкій броні з «Шквалом»;
// s6 — у лікарні. Правило п. 6 дає (загін 3 — s1, s2, s3; кнопка «Загону» ще й s4): s1 — «Магазин», граната, глушник,
// стимулятор, димова шашка, «Плащ тіні»; s2 — «Голка», «Приціл», легка броня, око, гель, «Стрибок»; s3 — «Ствол», гель;
// s4 — «Грім», «Магазин», легка броня. s5 — нічого (зброї «Грім» лише одна, речей більше немає). У загоні місії s4 немає,
// тож «Грім» із «Магазином» дістає s3 замість «Шквалу» (ADR-0374 п. 8)
function mixed(raw: Raw): void {
  raw.state.research.completed = ['armor', 'mg', 'launcher', 'sniper', 'shotgun', 'jet', 'weapon-mods'];
  Object.assign(raw.state.roster.careers.s2, { role: 'sniper', xp: 2 });
  Object.assign(raw.state.roster.careers.s3, { role: 'assault', xp: 2 });
  Object.assign(raw.state.workshop.store, {
    'light-armor': 2,
    optics: 1,
    sniper: 1,
    jet: 1,
    launcher: 1,
    mag: 2,
    scope: 1,
    'long-barrel': 1,
    cloak: 1,
    blink: 1,
    medkit: 2,
    grenade: 1,
    stim: 1,
    smoke: 1,
    jammer: 1,
  });
  raw.state.roster.hospital.s6 = 900;
}
const MIXED_WEAR = { s1: ['optics', 'medkit', 'light-armor', 'mg'], s3: ['armor', 'shotgun'] } as const;
const mixedSave = (): Save => makeSave(mixed, MIXED_WEAR);

// Риски п. 8 зліва направо: броня, око, зброя, модуль, виріб, пояс; u — бурштинова, o — блакитна, b — блакитна з ▲ (є
// краще), «-» — темна
const ROSTER_STRIPS = { s1: 'ooouuu', s2: 'uuuuuu', s3: 'o-ou-u', s4: 'u-uu--', s5: '------', s6: '------' } as const;
const SQUAD_STRIPS = { s1: 'ooouuu', s2: 'uuuuuu', s3: 'o-bu-u' } as const;
const AFTER_STRIPS = { s1: 'oooooo', s2: 'oooooo', s3: 'o-oo-o', s4: 'o-oo--', s5: '------', s6: '------' } as const;
// Слотів, у яких щось видано, до й після «Спорядити»
const ISSUED = { s1: 4, s2: 0, s3: 2, s4: 0, s5: 0, s6: 0 } as const;
const AFTER_ISSUED = { s1: 6, s2: 6, s3: 4, s4: 3, s5: 0, s6: 0 } as const;
const ROSTER_GEAR = 17; // видач кнопки «Загону»
const SQUAD_GEAR = 15;
const SHARES = { s1: 6, s2: 6, s3: 3 } as const;
// Бурштинові плитки ростера (спорядження, яке є на плитках «Загону») і зони та пояс картки бійця
const ROSTER_AMBER: Record<string, readonly string[]> = {
  s1: ['grenade', 'jammer'],
  s2: ['light', 'optics', 'medkit'],
  s3: ['medkit'],
  s4: ['light'],
  s5: [],
  s6: [],
};
const CARD_AMBER: Record<string, readonly string[]> = {
  s1: ['i-grenade', 'i-jammer', 'i-smoke', 'i-stim', 'loot', 'mod'],
  s2: ['armor', 'i-medkit', 'i-optics', 'loot', 'weapon'],
  s3: ['i-medkit', 'mod'],
};

async function openGame(page: Page, save: string, lang: Lang = 'uk'): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeAttached();
}

// Інший стан у тій самій сторінці: сейв у слот 1 і «Завантажити»
async function loadSave(page: Page, save: string): Promise<void> {
  await page.evaluate((s) => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    localStorage.setItem('rubezh.save.1', s);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, save);
  await expect(page.locator('#save-dialog')).toBeHidden();
}

const click = (page: Page, sel: string): Promise<void> => page.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);

// Вікно висадки: клік зі сторінки — на телефоні «Операції» у вкладці «Мапа»
async function openLoadout(page: Page, probe: string): Promise<void> {
  await click(page, `#op-probe-${probe} button.mission`);
  await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
}

// Вкладка «Загін» на вузькому вікні; на широкому колонка видна без вкладок
async function squadTab(page: Page): Promise<void> {
  const tab = page.locator('#geo-tab-squad');
  if (await tab.isVisible()) await tab.click();
}

// Склад, спорядження й бійці — те, що гра записала б у сейв; порожні записи спорядження й нулі не рахуються
function gearOf(text: string) {
  const s = (JSON.parse(text) as Raw).state;
  const prune = (o: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== false && v !== 0 && v !== undefined));
  const equipped = Object.entries((s.workshop.equipped ?? {}) as Record<string, Record<string, unknown>>)
    .map(([id, eq]) => [id, prune(eq)] as const)
    .filter(([, eq]) => Object.keys(eq).length > 0);
  return {
    store: prune(s.workshop.store),
    equipped: Object.fromEntries(equipped),
    modded: Object.values((s.workshop.modded ?? {}) as Record<string, object>).flatMap((m) => Object.values(m).filter(Boolean)),
    soldiers: (s.roster.soldiers as Record<string, unknown>[]).map((u) => [
      u.id,
      u.weapon,
      u.hp,
      u.maxHp,
      u.ap,
      u.maxAp,
      u.armor ?? null,
      u.firingAccuracy,
    ]),
  };
}

const autoSave = async (page: Page) =>
  gearOf((await page.evaluate(() => localStorage.getItem('rubezh.save.auto'))) ?? '{"state":{"workshop":{},"roster":{"soldiers":[]}}}');

const patternOf = (spans: Element[]): string =>
  spans.map((i) => (({ up: 'u', on: 'o', 'on better': 'b' }) as Record<string, string>)[i.className] ?? '-').join('');

// Смужка в елементі sel: порядок слотів, «uo-…» і підпис для читача екрана
async function stripAt(page: Page, sel: string): Promise<{ slots: string[]; pips: string; label: string }> {
  const strip = page.locator(sel);
  await expect(strip).toHaveCount(1);
  return {
    slots: await strip.locator('i').evaluateAll((is) => is.map((i) => (i as HTMLElement).dataset.slot!)),
    pips: await strip.locator('i').evaluateAll(patternOf),
    label: (await strip.getAttribute('aria-label')) ?? '',
  };
}

// Підпис смужки: «видано» — слотів із виданим (пояс може бути виданий і чекати ще), «можна видати» — слотів із плану
async function expectStrips(
  page: Page,
  lang: Lang,
  strips: Record<string, string>,
  issued: Readonly<Record<string, number>>,
  sel: (id: string) => string
): Promise<void> {
  for (const [id, pips] of Object.entries(strips)) {
    const got = await stripAt(page, sel(id));
    expect(got.slots, `${id}: порядок рисок`).toEqual(['armor', 'eye', 'weapon', 'mod', 'loot', 'belt']);
    expect(got.pips, `${lang} ${id}: риски`).toBe(pips);
    expect(got.label, `${lang} ${id}: підпис`).toBe(TEXT[lang].strip(issued[id]!, pips.split('u').length - 1, pips.split('b').length - 1));
  }
}

const rosterStrip = (id: string): string => `#roster .soldier:has(#btn-profile-${id}) .gear-strip`;
const gridStrip = (id: string): string => `#btn-pick-${id} .gear-strip`; // ADR-0364 п. 8: та сама смужка — під бюстом сітки

// Бурштинові плитки ростера бійця: id плитки без префікса
const rosterAmber = (page: Page, id: string): Promise<string[]> =>
  page
    .locator(`#roster .eq-row button.gear-avail[id^="btn-equip-${id}-"]`)
    .evaluateAll((bs) => bs.map((b) => b.id.replace(/^btn-equip-s\d+-/, '')));

// Бурштинові зони й пояс картки бійця: «armor», «i-medkit»…
const cardAmber = async (page: Page, id: string): Promise<string[]> =>
  (
    await page
      .locator(`.lo-card[data-unit="${id}"] .gear-avail`)
      .evaluateAll((bs) => bs.map((b) => b.id.replace(/^btn-lo-/, '').replace(/-s\d+/, '')))
  ).sort();

// Кнопка «Спорядити»/«Повернути»: назва, слово, число й вимкненість
async function expectButton(page: Page, sel: string, title: string, word: string, count: string | null, enabled = true): Promise<void> {
  const b = page.locator(sel);
  await expect(b).toHaveAttribute('aria-label', title);
  await expect(b).toHaveAttribute('title', title);
  await expect(b.locator('span').filter({ visible: true }), 'слово на кнопці').toHaveText(word === '' ? [] : [word]);
  await expect(b.locator('b')).toHaveText(count === null ? [] : [count]);
  await expect(b).toBeEnabled({ enabled });
}

// --- Смужка, бурштин і числа (EARS 3–5, 17) ---------------------------------------------------------------------

for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 375, height: 667, touch: true },
] as const) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п79.5: смужка й числа — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    test(`риски, бурштинові плитки, числа кнопок і вкладки — проти сейва — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = mixedSave();
      for (const lang of win.touch ? (['uk'] as const) : LANGS) {
        const t = TEXT[lang];
        await openGame(page, save, lang);
        await squadTab(page);
        await expectStrips(page, lang, ROSTER_STRIPS, ISSUED, gridStrip);
        await expectStrips(page, lang, ROSTER_STRIPS, ISSUED, rosterStrip);
        for (const id of SIX) expect(await rosterAmber(page, id), `${lang} ${id}: плитки ростера`).toEqual(ROSTER_AMBER[id]);
        await expectButton(page, '#btn-gear-all', t.all(ROSTER_GEAR), '', String(ROSTER_GEAR));
        if (win.touch) await expect(page.locator('#geo-tab-squad .tab-badge')).toHaveText(String(ROSTER_GEAR));

        // профіль — бурштин за планом кнопки «Загону»
        for (const id of ['s2', 's4'] as const) {
          await page.locator(`#btn-pick-${id}`).click();
          await page.locator(`#btn-profile-${id}`).click();
          await expectStrips(page, lang, { [id]: ROSTER_STRIPS[id] }, ISSUED, () => '.pf-info > .gear-strip');
          await page.locator('#btn-profile-close').click();
        }

        await openLoadout(page, probe);
        await expectStrips(page, lang, SQUAD_STRIPS, ISSUED, (id) => `#btn-lo-pick-${id} .gear-strip`);
        for (const id of ['s4', 's5', 's6']) await expect(page.locator(`#btn-lo-pick-${id} .gear-strip`), 'необраний').toHaveCount(0);
        for (const id of ['s1', 's2', 's3'] as const) {
          expect(await cardAmber(page, id), `${lang} ${id}: зони й пояс`).toEqual([...CARD_AMBER[id]!].sort());
          await expectButton(page, `#btn-gear-${id}`, t.one(SHARES[id]), '', null);
        }
        await expectButton(page, '#btn-gear-squad', t.squad(SQUAD_GEAR), win.width > 460 ? t.equip : '', String(SQUAD_GEAR));
        await page.locator('#btn-deploy-cancel').click();
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

test('п79.5: три стани риски й бурштинова плитка різні на вигляд — «видано», «видасть» (порожня рамка), темна', async ({ page }) => {
  await openGame(page, mixedSave().save);
  const look = (sel: string) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => {
        const s = getComputedStyle(e);
        return { bg: s.backgroundColor, border: s.borderTopStyle + ' ' + s.borderTopWidth, color: s.borderTopColor };
      });
  const on = await look('#roster-grid .gear-strip > .on');
  const up = await look('#roster-grid .gear-strip > .up');
  const dark = await look('#roster-grid .gear-strip > i:not([class])');
  const none = 'rgba(0, 0, 0, 0)';
  expect(on.bg).not.toBe(none);
  expect(dark.bg).not.toBe(none);
  expect(on.bg).not.toBe(dark.bg);
  expect(up.bg, '«видасть» — порожня всередині').toBe(none);
  expect(up.border).toBe('solid 1px');
  expect(up.color).not.toBe(on.bg);
  const tile = await look('#roster .eq-row:not([hidden]) button.gear-avail');
  expect(tile.border, 'плитка — пунктир').toBe('dashed 2px');
  expect(tile.color, 'плитка й риска — той самий бурштин').toBe(up.color);
});

// --- «Спорядити» й «Повернути» (EARS 2, 13, 14) -----------------------------------------------------------------

// Видача тих самих речей по одній ядром: бійці — боєготові (кнопка «Загону») чи перші за розміром загону (вікно висадки)
function oracle(save: string, who: 'all' | 'squad' | 's2'): ReturnType<typeof gearOf> {
  const p = deserializeParty(save);
  const soldiers = who === 'all' ? readySoldiers(p.roster) : chosenSquad(p.roster, squadSize(p.research));
  const steps = equipPlan(p, soldiers, {
    rule: EQUIP_BUTTON_RULE,
    squad: who === 'all' ? squadSize(p.research) : soldiers.length,
    better: true,
  });
  applyEquipPlan(p.workshop, soldiers, who === 's2' ? equipShare(steps, 's2') : steps);
  return gearOf(serializeParty(p, ''));
}

for (const lang of LANGS) {
  test(`п79.5: «Спорядити» всіх, загін і бійця — видано рівно план, «Повернути» — рівно видане (${lang})`, async ({ page }) => {
    const errors = watchErrors(page);
    const t = TEXT[lang];
    const { save, probe } = mixedSave();
    const before = gearOf(save);
    await openGame(page, save, lang);
    // другий тап одразу по тому самому місцю guardDoubleTap з'їдає (400 мс)
    const tap = async (sel: string): Promise<void> => {
      await page.locator(sel).click();
      await page.waitForTimeout(450);
    };

    // усі боєготові — кнопка «Загону»
    const want = oracle(save, 'all');
    expect(want.store, 'літерал складу: лишився лише «Гейзер»').toEqual({ jet: 1 });
    expect(want.equipped.s1, 'видане раніше на місці').toMatchObject({ optics: true, medkit: true, light: true, weapon: 'mg' });
    await tap('#btn-gear-all');
    expect(await autoSave(page), 'усі: як видачі по одній').toEqual(want);
    await expectStrips(page, lang, AFTER_STRIPS, AFTER_ISSUED, rosterStrip); // повторний план порожній: жодної бурштинової
    await expect(page.locator('#roster .gear-avail')).toHaveCount(0);
    await expectButton(page, '#btn-gear-all', t.undoTitle(ROSTER_GEAR), '', null);
    await tap('#btn-gear-all');
    expect(await autoSave(page), '«Повернути» — рівно видане').toEqual(before);
    await expectStrips(page, lang, ROSTER_STRIPS, ISSUED, rosterStrip);
    await expectButton(page, '#btn-gear-all', t.all(ROSTER_GEAR), '', String(ROSTER_GEAR));

    // загін місії — кнопка вікна висадки
    await openLoadout(page, probe);
    await tap('#btn-gear-squad');
    expect(await autoSave(page), 'загін: як видачі по одній').toEqual(oracle(save, 'squad'));
    for (const id of ['s1', 's2', 's3']) expect(await cardAmber(page, id), `${id}: бурштину немає`).toEqual([]);
    await expectButton(page, '#btn-gear-squad', t.undoTitle(SQUAD_GEAR), t.undo, null);
    await expect(page.locator('#loadout-dialog .gear-one'), '«Повернути» — лише на натиснутій').toHaveCount(0);
    await tap('#btn-gear-squad');
    expect(await autoSave(page), 'загін: «Повернути»').toEqual(before);
    await expectButton(page, '#btn-gear-squad', t.squad(SQUAD_GEAR), t.equip, String(SQUAD_GEAR));

    // один боєць — кнопка в шапці картки: лише його частка плану загону
    await click(page, '#btn-lo-next');
    await expect(page.locator('.lo-card.on')).toHaveAttribute('data-unit', 's2');
    await tap('#btn-gear-s2');
    expect(await autoSave(page), 'боєць: як видачі по одній').toEqual(oracle(save, 's2'));
    expect((await stripAt(page, '#btn-lo-pick-s2 .gear-strip')).pips).toBe('oooooo');
    expect((await stripAt(page, '#btn-lo-pick-s1 .gear-strip')).pips, 'решта — як були').toBe(SQUAD_STRIPS.s1);
    await expectButton(page, '#btn-gear-s2', t.undoTitle(SHARES.s2), '', null);
    const rest = String(SQUAD_GEAR - SHARES.s2);
    await expectButton(page, '#btn-gear-squad', t.squad(SQUAD_GEAR - SHARES.s2), t.equip, rest);
    await tap('#btn-gear-s2');
    expect(await autoSave(page), 'боєць: «Повернути»').toEqual(before);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

test('п79.5: «Повернути» зникає після зміни спорядження руками, найму й перезавантаження', async ({ page }) => {
  const errors = watchErrors(page);
  const t = TEXT.uk;
  const { save } = mixedSave();
  await openGame(page, save);
  const all = page.locator('#btn-gear-all');
  await all.click();
  await expectButton(page, '#btn-gear-all', t.undoTitle(ROSTER_GEAR), '', null);
  await page.locator('#btn-pick-s2').click(); // ADR-0364: плитки — у картці обраного; вибір «Повернути» не чіпає
  await expectButton(page, '#btn-gear-all', t.undoTitle(ROSTER_GEAR), '', null);
  await page.locator('#btn-equip-s2-medkit').click(); // знято руками — стан розійшовся
  await expect(all).not.toHaveAttribute('aria-label', t.undoTitle(ROSTER_GEAR));
  await page.locator('#btn-equip-s2-medkit').click(); // видане тим самим назад «Повернути» не вертає
  await expectButton(page, '#btn-gear-all', t.none, '', null, false);

  // найм нічого не видає й не бере зі складу, але стан уже не той
  await loadSave(page, save);
  await all.click();
  await expectButton(page, '#btn-gear-all', t.undoTitle(ROSTER_GEAR), '', null);
  await click(page, '#btn-hire');
  await click(page, '#btn-recruit');
  await expect(page.locator('#roster .soldier')).toHaveCount(7);
  await expect(all).not.toHaveAttribute('aria-label', t.undoTitle(ROSTER_GEAR));

  await loadSave(page, save);
  await all.click();
  await expectButton(page, '#btn-gear-all', t.undoTitle(ROSTER_GEAR), '', null);
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expectStrips(page, 'uk', AFTER_STRIPS, AFTER_ISSUED, rosterStrip); // видане лишилось у сейві «Авто»
  await expectButton(page, '#btn-gear-all', t.none, '', null, false);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('п79.5: порожній план — кнопки «Загону» й загону місії вимкнені з причиною, кнопки бійця немає (uk / en / de)', async ({ page }) => {
  const errors = watchErrors(page);
  const { save, probe } = makeSave();
  for (const lang of LANGS) {
    const t = TEXT[lang];
    await openGame(page, save, lang);
    await expectButton(page, '#btn-gear-all', t.none, '', null, false);
    await openLoadout(page, probe);
    await expectButton(page, '#btn-gear-squad', t.none, t.equip, null, false);
    await expect(page.locator('#loadout-dialog .gear-one')).toHaveCount(0);
    await page.locator('#btn-deploy-cancel').click();
  }
  // одна річ на складі — кнопка лише в того, кому її дасть план
  const one = makeSave((raw) => (raw.state.workshop.store.optics = 1));
  await openGame(page, one.save);
  await openLoadout(page, one.probe);
  await expectButton(page, '#btn-gear-s1', TEXT.uk.one(1), '', null);
  await expect(page.locator('#loadout-dialog .gear-one')).toHaveCount(1);
  await expectButton(page, '#btn-gear-squad', TEXT.uk.squad(1), TEXT.uk.equip, '1');
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- Шкала небезпеки (EARS 6, 7) --------------------------------------------------------------------------------

// Таблиця п. 7: сцена → рівень
const LEVELS: Readonly<Record<string, number>> = {
  'probe-scout': 1,
  'probe-harvester': 1,
  'inc-anchor': 1,
  rite: 1,
  'last-stand': 1,
  'inc-rescue': 2,
  'inc-defense': 2,
  'inc-escort': 2,
  'inc-nest': 2,
  'inc-sabotage': 2,
  'inc-courier': 2,
  'inc-shard': 2,
  'inc-relay': 2,
  'inc-cordon': 2,
  gate: 2,
  seal: 2,
  storm: 2,
  heart: 3,
  sortie: 3,
  finale: 3,
  ritual: 3,
};

const INCIDENTS: Readonly<Record<string, IncidentType>> = {
  'inc-rescue': 'порятунок',
  'inc-anchor': 'якір',
  'inc-defense': 'оборона',
  'inc-escort': 'ескорт',
  'inc-nest': 'гніздо',
  'inc-sabotage': 'диверсія',
  'inc-courier': "кур'єр",
  'inc-shard': 'уламок',
  'inc-relay': 'ретранслятор',
  'inc-cordon': 'заслін',
};

interface Scene {
  save: string;
  button: string;
}

// Сейв зі сценою: загін у строю, спорядження — лише броня всьому ростеру (armored: через одного важка й легка) чи жодної
function sceneSave(p: Party, button: string, armored: boolean): Scene {
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  const raw = JSON.parse(serializeParty(p, '')) as Raw;
  raw.state.workshop.equipped = armored
    ? Object.fromEntries(p.roster.soldiers.map((u, i) => [u.id, { ...NO_GEAR, ...(i % 2 ? { light: true } : { armor: true }) }]))
    : {};
  return { save: JSON.stringify(raw), button };
}

const custom = (seed: number, third: boolean, until: (p: Readonly<Party>) => boolean): Party =>
  deserializeParty(
    buildScenarioSave({ id: 'heart', title: 'п79.5', desc: '', seed, preset: 'норма', second: true, ...(third ? { third } : {}), until })
  );

// Місія зонда й інциденту: приземлений зонд і інцидент у першому районі, його клітинка — перша в цьому районі
function geoScenes(): Record<string, () => { p: Party; button: string }> {
  const base = (): { p: Party; probe: string } => {
    const { save, probe } = makeSave();
    return { p: deserializeParty(save), probe };
  };
  const probeScene = (kind: 'розвідник' | 'збирач') => (): { p: Party; button: string } => {
    const { p, probe } = base();
    p.geo.probes.find((u) => u.id === probe)!.kind = kind;
    return { p, button: `#op-probe-${probe} button.mission` };
  };
  const incidentScene = (type: IncidentType) => (): { p: Party; button: string } => {
    const { p } = base();
    const region = REGION_IDS[0]!;
    const cells = Array.from({ length: WORLD_W * WORLD_H }, (_, i) => ({ x: i % WORLD_W, y: Math.floor(i / WORLD_W) }));
    const pos = cells.find((c) => regionOf(c) === region)!;
    const spawnedAt = p.geo.minute;
    p.campaign.incidents.list = [{ id: 'incident1', type, region, pos, spawnedAt, expiresAt: spawnedAt + INCIDENT_WINDOW_MINUTES }];
    p.campaign.incidents.nextId = 2;
    return { p, button: '#btn-incident-incident1' };
  };
  return {
    'probe-scout': probeScene('розвідник'),
    'probe-harvester': probeScene('збирач'),
    ...Object.fromEntries(Object.entries(INCIDENTS).map(([scene, type]) => [scene, incidentScene(type)])),
  };
}

// Фінали й «Обряд»: партії бота в Node, далі стан готує ядро (як e2e/betrayal.scenario.ts і siege.scenario.ts)
function campaignScenes(): Record<string, () => { p: Party; button: string }> {
  const at = (p: Party, button: string) => (): { p: Party; button: string } => ({ p, button });
  const seal = custom(28, false, (p) => REGION_IDS.some((r) => sealOpen(p, r)));
  const heart = custom(28, false, (p) => heartOpen(p));
  // п90.4 (Т.842): без машини в погоні — поки вона летить, «Завантажити» вимкнено, і наступна сцена не відкрилась би
  const grounded = (p: Readonly<Party>): boolean => p.intercept.fighters.every((f) => f.status !== 'погоня' && f.status !== 'бій');
  const sortie = custom(7, true, (p) => sortieOpen(p) && grounded(p));
  const won = serializeParty(scenarioParty('avatar'));
  const after = (kind: 'зрада' | 'облога'): Party => {
    const p = deserializeParty(won);
    for (const u of p.roster.soldiers) u.hp = u.maxHp;
    p.roster.hospital = {};
    if (kind === 'зрада') {
      expect(canEnterBetrayal(p.campaign)).toBe(true);
      enterBetrayal(p);
    } else {
      expect(canEnterSiege(p.campaign)).toBe(true);
      enterSiege(p);
    }
    storyTick(p, p.story);
    botStoryStep(p, p.story);
    return p;
  };
  // тіки по 30 хвилин, доки не з'явиться подія; штурм бази, що чекає бою, знято
  const until = (p: Party, done: () => boolean, clear: () => void): Party => {
    for (let i = 0; i < 1000 && !done(); i++) {
      p.geo.minute += 30;
      campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
      delete p.campaign.assaultPending;
      if (!done()) clear();
    }
    expect(done()).toBe(true);
    p.campaign.incidents.list = [];
    return p;
  };
  const betrayal = after('зрада');
  until(
    betrayal,
    () => betrayal.campaign.betrayal?.rite !== undefined,
    () => {}
  );
  const ritual = after('зрада');
  const b = ritual.campaign.betrayal!;
  Object.assign(b, { suspects: [b.traitor], clues: 3, finaleReadyAt: ritual.geo.minute });
  delete b.rite;
  delete b.accuse;
  const storm = after('облога');
  until(
    storm,
    () => storm.campaign.siege?.storm !== undefined,
    () => {}
  );
  const last = after('облога');
  until(
    last,
    () => last.campaign.siege?.finaleReadyAt !== undefined,
    () => delete last.campaign.siege!.storm
  );
  delete last.campaign.siege!.storm;
  return {
    gate: at(scenarioParty('gate'), '#btn-gate'),
    seal: () => ({ p: seal, button: `#btn-seal-${REGION_IDS.find((r) => sealOpen(seal, r))!}` }),
    heart: at(heart, '#btn-heart'),
    sortie: at(sortie, '#btn-sortie'),
    finale: at(scenarioParty('source'), '#btn-finale'),
    rite: at(betrayal, '#btn-rite'),
    ritual: at(ritual, '#btn-ritual'),
    storm: at(storm, '#btn-storm'),
    'last-stand': at(last, '#btn-last-stand'),
  };
}

async function openScene(page: Page, scene: Scene): Promise<void> {
  await loadSave(page, scene.save);
  await click(page, scene.button);
  await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
}

async function expectDanger(page: Page, scene: string, level: number, lang: Lang, label: string): Promise<void> {
  await expect(page.locator('.lo-brief'), label).toHaveAttribute('data-scene', scene);
  const shown = page.locator('.lo-brief .lo-danger');
  await expect(shown, label).toHaveAttribute('data-level', String(level));
  await expect(shown, label).toHaveAttribute('aria-label', TEXT[lang].danger[level - 1]!);
  await expect(shown.locator('svg'), label).toHaveCount(3);
  await expect(shown.locator('svg.on'), label).toHaveCount(level);
}

test('п79.5: шкала — рівень кожної з 21 сцени таблиці, +1 без броні, не більше 3 (справжні вікна місій)', async ({ page }) => {
  const errors = watchErrors(page);
  const scenes = { ...geoScenes(), ...campaignScenes() };
  expect(Object.keys(scenes).sort()).toEqual(Object.keys(LEVELS).sort());
  await openGame(page, makeSave().save);
  for (const [name, build] of Object.entries(scenes)) {
    for (const armored of [true, false]) {
      const { p, button } = build();
      await openScene(page, sceneSave(p, button, armored));
      const level = armored ? LEVELS[name]! : Math.min(3, LEVELS[name]! + 1);
      await expectDanger(page, name, level, 'uk', `${name} ${armored ? 'з бронею' : 'без броні'}`);
    }
  }
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('п79.5: шкала міняється з видачею, зняттям броні й зміною загону, не починаючи сцену заново (uk / en / de)', async ({ page }) => {
  const errors = watchErrors(page);
  // легка броня — лише s1–s3; на складі — три; s4 без броні
  const { save, probe } = makeSave((raw) => (raw.state.workshop.store['light-armor'] = 3));
  for (const lang of LANGS) {
    await openGame(page, save, lang);
    await openLoadout(page, probe);
    const level = (n: number, what: string): Promise<void> => expectDanger(page, 'probe-scout', n, lang, `${lang}: ${what}`);
    await level(2, 'без броні');
    await page.locator('.lo-brief').evaluate((b) => ((b as HTMLElement & { p79?: true }).p79 = true));
    await page.locator('#btn-gear-squad').click();
    await level(1, '«Спорядити» видала броню');
    // тап по бюсту бійця перед гравцем прибирає його із загону (ADR-0354), по необраному — додає
    await click(page, '#btn-lo-pick-s3');
    await click(page, '#btn-lo-pick-s3');
    await click(page, '#btn-lo-pick-s4');
    await level(2, 'у загоні боєць без броні');
    await click(page, '#btn-lo-pick-s4');
    await click(page, '#btn-lo-pick-s3');
    await level(1, 'загін знов у броні');
    await click(page, '#btn-lo-pick-s1');
    await click(page, '#btn-lo-armor-s1');
    await click(page, '#btn-lo-a-s1-none');
    await level(2, 'броню знято');
    await click(page, '#btn-lo-a-s1-light');
    await level(1, 'броню видано');
    expect(await page.locator('.lo-brief').evaluate((b) => (b as HTMLElement & { p79?: true }).p79), 'той самий вузол сцени').toBe(true);
    await page.locator('#btn-deploy-cancel').click();
  }
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Ангар» (EARS 8, 10, 15) -----------------------------------------------------------------------------------

// Три машини (№2 пошкоджена), без модулів; kind: порожній склад чи по одному гарматному модулю й плитам
function hangar(kind: 'empty' | 'stock', extra: (raw: Raw) => void = () => {}): string {
  return makeSave((raw) => {
    const first = raw.state.intercept.fighters[0];
    delete first.gunModule;
    raw.state.intercept.fighters = [first, { ...first, id: 2, region: 'east', hp: 2 }, { ...first, id: 3, region: 'south' }];
    if (kind === 'stock') Object.assign(raw.state.workshop.store, { 'gun-module': 1, 'armor-plates': 1 });
    extra(raw);
  }).save;
}

async function hangarTab(page: Page): Promise<void> {
  await showHangar(page);
  await expect(page.locator('#fighter .fighter-card')).toHaveCount(3);
}

for (const lang of LANGS)
  for (const touch of [false, true]) {
    test.describe(`п79.5: «Ангар», слоти — ${lang}, ${touch ? 'вкладки' : 'колонки'}`, () => {
      test.use(touch ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {});
      test(`п79.5: «Ангар» — три слоти за будь-якого складу й число дій на заголовку (${lang})`, async ({ page }) => {
        const errors = watchErrors(page);
        const t = TEXT[lang];
        await openGame(page, hangar('empty'), lang);
        await hangarTab(page);
        for (const n of [1, 2, 3]) {
          const slots = page.locator(`#fighter-card-${n} .fc-mods > .fc-mod`);
          await expect(slots).toHaveCount(3);
          await expect(page.locator(`#fighter-card-${n} span.fc-mod.fc-empty`), 'без складу — не кнопки').toHaveCount(3);
          expect(await slots.evaluateAll((s) => s.map((x) => x.getAttribute('aria-label')))).toEqual(t.modules.map(t.slot));
        }
        await expect(page.locator('#hangar-pending'), 'нуль — числа немає').toHaveCount(0);
        await expect(page.locator('#geo-tab-base .tab-badge'), 'нуль — і на вкладці').toHaveCount(0);

        // склад: гарматний і плити — по три вільні слоти кожного, щогли немає: 6 дій
        await loadSave(page, hangar('stock'));
        await hangarTab(page);
        for (const n of [1, 3]) {
          await expect(page.locator(`#fighter-card-${n} .fc-mods > button.fc-mod.gear-avail`)).toHaveCount(2);
          await expect(page.locator(`#fighter-card-${n} .fc-mods > span.fc-empty`)).toHaveCount(1);
        }
        const pending = page.locator('#hangar-pending');
        const check = async (n: number): Promise<void> => {
          await expect(pending).toHaveText(String(n));
          await expect(pending).toHaveAttribute('aria-label', t.pending(n));
          await expect(pending).toHaveAttribute('title', t.pending(n));
          if (!touch) return;
          // ADR-0364 п. 12: те саме число з тією самою назвою — на вкладці «Вузол»
          const badge = page.locator('#geo-tab-base .tab-badge');
          await expect(badge).toHaveText(String(n));
          await expect(badge).toHaveAttribute('aria-label', t.pending(n));
        };
        await check(6);
        // встановив гарматний на №1 — на складі нуль: лишаються плити на трьох
        await page.locator('#fighter-card-1 [id^="btn-gun-install"]').click();
        await check(3);
        await expect(page.locator('#fighter-card-1 [id^="btn-gun-remove"]')).toHaveCount(1);
        await expect(page.locator('#fighter-card-1 .fc-mods > .fc-mod')).toHaveCount(3);

        // пілот №1 зі званням без обраної навички — ще одна дія
        await loadSave(
          page,
          hangar('stock', (raw) => (raw.state.intercept.fighters[0].pilot = { ...raw.state.intercept.fighters[0].pilot, downed: 3 }))
        );
        await hangarTab(page);
        await check(7);
        expect(errors, errors.join(' | ')).toEqual([]);
      });
    });
  }

// Найбільша висота картки, px: п. 12 — 187 з мишею й 212 на дотику; на дотику без складу виміряно 200 (+ 2), з мишею — 185 (+ 2)
for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 1024, height: 768, touch: false },
  { width: 834, height: 1194, touch: true },
  { width: 440, height: 956, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 320, height: 568, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 956, height: 440, touch: true },
] as const) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п79.5: «Ангар», висоти — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch && win.width < 800 });

    test(`картка машини в межах п. 12, слоти в картці, без прокрутки вбік — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      await openGame(page, hangar('empty'));
      for (const lang of LANGS) {
        for (const kind of ['empty', 'stock'] as const) {
          await openGame(page, hangar(kind), lang);
          await hangarTab(page);
          const label = `${key} ${lang} ${kind}`;
          const m = await page.evaluate(() => {
            // ADR-0364 п. 10: де плитки, видно одну картку — тож кожна машина по черзі (без плиток тап нічого не міняє)
            const cards = [...document.querySelectorAll('.fighter-card')].map((c, i) => {
              document.getElementById('btn-fighter-pick-' + (i + 1))!.click();
              const r = c.getBoundingClientRect();
              const small = [...c.querySelectorAll('button.fc-mod')].filter((b) => b.getBoundingClientRect().height < 43.9).length;
              const out = [...c.querySelectorAll('.fc-mods, .fc-mod, .fc-state')].map((e) => {
                const b = e.getBoundingClientRect();
                return Math.max(r.left - b.left, b.right - r.right);
              });
              return { h: r.height, out: Math.max(...out), small };
            });
            return {
              heights: cards.map((c) => c.h),
              out: Math.max(...cards.map((c) => c.out)),
              side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              column: (() => {
                const mid = document.getElementById('mid')!;
                return mid.scrollHeight - mid.clientHeight;
              })(),
              page: document.documentElement.scrollHeight - innerHeight,
              small: cards.reduce((n, c) => n + c.small, 0),
            };
          });
          const limit = kind === 'empty' ? (win.touch ? 202 : 187) : win.touch ? 212 : 187;
          expect(Math.min(...m.heights), `${label}: картку кожної машини видно`).toBeGreaterThan(100);
          expect(Math.max(...m.heights), `${label}: висота картки`).toBeLessThanOrEqual(limit);
          expect(m.out, `${label}: слоти в картці`).toBeLessThanOrEqual(0.5);
          expect(m.side, `${label}: прокрутка вбік`).toBeLessThanOrEqual(0);
          if (win.touch) expect(m.small, `${label}: цілі дотику`).toBe(0);
          if (!win.touch) {
            expect(m.page, `${label}: сторінка без прокрутки`).toBeLessThanOrEqual(0);
            expect(m.column, `${label}: колонка без прокрутки`).toBeLessThanOrEqual(0);
          }
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// ADR-0364 п. 10, 19: на 320 px найдовший рядок звання (німецька, «Легенда» з наставництвом) — одним рядком, тож картка не росте
test.describe('п80.3: рядок звання — 320 × 568', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  test('рядок звання пілота — один рядок (de)', async ({ page }) => {
    const errors = watchErrors(page);
    const save = hangar('stock', (raw) => {
      const f = raw.state.intercept.fighters[0];
      f.pilot = { ...f.pilot, downed: 13, mentored: 3, skills: ['accuracy', 'evasion'] };
    });
    await openGame(page, save, 'de');
    await hangarTab(page);
    const rank = page.locator('#fighter-card-1 .fc-rank');
    await expect(rank).toHaveText('Legende · abgeschossen 13 +3');
    const lines = await rank.evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size;
    });
    expect(lines, 'рядок звання не переноситься').toBe(1);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// --- «Кузня» (EARS 9, 10) ---------------------------------------------------------------------------------------

const FORGE_WEAR = { s1: ['optics', 'mg'], s2: ['light-armor'], s3: ['armor', 'medkit'] } as const;
const forgeSave = (): Save => makeSave(forgeState, FORGE_WEAR);

// Річ «Кузні» → кому з s1…s6 (номери за ростером) її бракує. Правило (ґ): бійці з порожнім слотом, у який річ стає, і
// поранені теж (s6 — у лікарні); склад і черга дістаються першим за ростером, бюсти — решті; речі одного слота — разом.
function forgeState(raw: Raw): void {
  raw.state.econ.money = 5000;
  raw.state.research.completed = ['armor', 'mg', 'launcher', 'sniper', 'shotgun', 'jet', 'weapon-mods'];
  Object.assign(raw.state.roster.careers.s2, { role: 'sniper', xp: 2 });
  Object.assign(raw.state.roster.careers.s3, { role: 'assault', xp: 2 });
  Object.assign(raw.state.workshop.store, { 'light-armor': 1, grenade: 2, sniper: 1, cloak: 1 });
  raw.state.roster.hospital.s6 = 900;
}

// Броня: s2, s3 у броні — без неї s1, s4, s5, s6, на складі одна → s4–s6 (і легка, і важка). Око є в s1, гель — у s3.
// Граната: дві на складі дістались s1 і s2. Вироби — один слот на всі: на складі один «Плащ тіні» → s2–s6. Зброя — кому з
// «Гартом» вона за таблицею: «Голка» — s2 (на складі є) → нікому; «Гейзер» — s3; «Грім» — решта без ролі; «Шквал» і
// «Град» — нікому. Модулі — кованій зброї без модуля: лише «Град» s1.
const LOOT = [2, 3, 4, 5, 6];
const WHO: Readonly<Record<string, readonly number[]>> = {
  medkit: [1, 2, 4, 5, 6],
  grenade: [3, 4, 5, 6],
  optics: [2, 3, 4, 5, 6],
  armor: [4, 5, 6],
  'light-armor': [4, 5, 6],
  'breach-charge': [1, 2, 3, 4, 5, 6],
  jammer: [1],
  skylark: [1, 2, 3, 4, 5, 6],
  mole: [1], // п84.3 (#1354): один на загін, як глушник
  robot: [], // ADR-0381 п. 14: «Борсук» — не річ бійця, слота не займає
  shotgun: [],
  sniper: [],
  mg: [],
  launcher: [4, 5, 6],
  jet: [3],
  scope: [1],
  mag: [1],
  'long-barrel': [1],
  venom: LOOT,
  fuse: LOOT,
  web: LOOT,
  cloak: LOOT,
  rune: LOOT,
  blink: LOOT,
};

async function openForge(page: Page): Promise<void> {
  const baseTab = page.locator('#geo-tab-base');
  await ((await baseTab.isVisible()) ? baseTab : page.locator('#geo-view-base')).click();
  await click(page, '#bv-place-1');
  await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
}

async function forgeGroup(page: Page, group: number): Promise<string[]> {
  await click(page, '#rc-fgrp-' + group);
  return page.locator('#bv-card .rc-tiles > .rc-tile').evaluateAll((ts) => ts.map((x) => x.id.replace('rc-itm-', '')));
}

for (const lang of LANGS) {
  test(`п79.5: «Кузня» — числа на плитках, бюсти тих, кому забракне, і черга (${lang})`, async ({ page }) => {
    const errors = watchErrors(page);
    const t = TEXT[lang];
    await openGame(page, forgeSave().save, lang);
    await squadTab(page);
    // чиє обличчя — з бюстів ростера, за номером кадру портрета
    const faces = await page.locator('#roster .s-face .pt').evaluateAll((ps) => ps.map((p) => (p as HTMLElement).dataset.portrait!));
    expect(faces).toHaveLength(6);
    expect(new Set(faces).size, 'обличчя різні').toBe(6);
    await openForge(page);
    const seen = new Set<string>();
    for (const g of [0, 1, 2, 4]) {
      for (const id of await forgeGroup(page, g)) {
        expect(WHO[id], `${id}: річ є в таблиці`).toBeDefined();
        const n = WHO[id]!.length;
        seen.add(id);
        const tile = page.locator('#rc-itm-' + id);
        await expect(tile.locator('.rc-need'), id).toHaveText(n === 0 ? [] : [String(n)]);
        const label = (await tile.getAttribute('aria-label'))!;
        expect(label.includes(t.need(n)), `${id}: підпис плитки`).toBe(n > 0);
        await click(page, '#rc-itm-' + id);
        const who = page.locator('#bv-card .rc-name .rc-who');
        if (n === 0) await expect(who, id).toHaveCount(0);
        else {
          await expect(who, id).toHaveAttribute('aria-label', t.need(n));
          const got = await who.locator('i .pt').evaluateAll((ps) => ps.map((p) => (p as HTMLElement).dataset.portrait!));
          expect(got, `${id}: бюсти тих, кому забракне`).toEqual(WHO[id]!.map((i) => faces[i - 1]));
        }
      }
    }
    expect([...seen].sort(), 'усі речі таблиці перевірені').toEqual(Object.keys(WHO).sort());
    // замовлення додає чергу — число на плитці спадає
    await forgeGroup(page, 0);
    await click(page, '#rc-itm-light-armor');
    await click(page, '#btn-order-light-armor');
    await expect(page.locator('#rc-itm-light-armor .rc-need')).toHaveText(['2']);
    await expect(page.locator('#rc-itm-armor .rc-need'), 'речі одного слота — разом').toHaveText(['2']);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

// Замір картки обраної речі: прокрутка, висота рядка назви, висоти плиток — з числом і бюстами й без них
// over — cardScroll (#1338: static-картка сама не гортається; вужче 700 px — лише своя, сторінку звіряє page)
async function forgeSizes(page: Page, bare: boolean) {
  const style = await page.addStyleTag({ content: bare ? '.rc-who, .rc-need { display: none !important }' : '/* без змін */' });
  const sizes = await page.evaluate(() => {
    const card = document.getElementById('bv-card')!;
    // обличчя — нижче за картинку речі й у її стовпчику; null — облич немає
    const under = (): boolean | null => {
      const who = card.querySelector('.rc-detail .rc-who')?.getBoundingClientRect();
      const pic = card.querySelector('.rc-detail .rc-big')!.getBoundingClientRect();
      if (who === undefined || who.width === 0) return null;
      return who.top >= pic.bottom && who.left >= pic.left - 0.5 && who.right <= pic.right + 0.5;
    };
    const out = {
      side: card.scrollWidth - card.clientWidth,
      page: document.documentElement.scrollHeight,
      under: under(),
      name: card.querySelector('.rc-name')?.getBoundingClientRect().height ?? 0,
      tiles: [...new Set([...card.querySelectorAll('.rc-tiles > .rc-tile')].map((e) => Math.round(e.getBoundingClientRect().height)))],
    };
    return out;
  });
  const over = await cardScroll(page);
  await style.evaluate((e) => (e as Element).remove());
  return { ...sizes, over };
}

// Вікна п. 12: настільні й ширини #1240, два стани: усе відкрито й склад порожній (найбільше бюстів) та стан із запасом
// на складі (плашка «є N» довша — тоді бюсти й тиснуть на назву). Вікна #1290 — нижче (п80.6)
const forgeStates = (): Readonly<Record<string, Save>> => ({
  'склад порожній': makeSave((raw) => {
    forgeState(raw);
    for (const id of Object.keys(raw.state.workshop.store)) raw.state.workshop.store[id] = 0;
  }),
  'із запасом': makeSave((raw) => {
    forgeState(raw);
    Object.assign(raw.state.workshop.store, { launcher: 2, medkit: 2, optics: 2 });
  }, FORGE_WEAR),
});

// Кожна річ кожної вкладки, два стани складу, три мови: бюсти й число не вищать рядок назви й не додають прокрутки.
// tiles — висота плиток, відома на настільних вікнах; де її не названо, — та сама, що без бюстів і числа
async function expectForgeBusts(page: Page, where: string, tiles?: readonly number[]): Promise<void> {
  const phone = page.viewportSize()!.width <= 479;
  for (const [state, { save }] of Object.entries(forgeStates())) {
    for (const lang of LANGS) {
      await openGame(page, save, lang);
      await openForge(page);
      let busts = 0;
      for (const g of [0, 1, 2, 4]) {
        for (const id of await forgeGroup(page, g)) {
          await click(page, '#rc-itm-' + id);
          const label = `${state} ${lang} ${where} ${id}`;
          const [full, bare] = [await forgeSizes(page, false), await forgeSizes(page, true)];
          busts += await page.locator('#bv-card .rc-who').count();
          expect(full.over, `${label}: прокрутка картки`).toBeLessThanOrEqual(bare.over);
          expect(full.name, `${label}: рядок назви`).toBeLessThanOrEqual(bare.name + 0.5);
          expect(full.tiles, `${label}: плитки`).toEqual(tiles ?? bare.tiles);
          expect(full.side, `${label}: прокрутка вбік`).toBeLessThanOrEqual(0);
          expect(full.page, `${label}: сторінка`).toBeLessThanOrEqual(bare.page);
          if (full.under !== null) expect(full.under, `${label}: обличчя — під картинкою речі`).toBe(phone);
        }
      }
      expect(busts, `${state} ${lang}: бюсти є, замір не порожній`).toBeGreaterThanOrEqual(12);
    }
  }
}

for (const width of [1366, 1024, 972, 979, 1260, 1267]) {
  test(`п79.5: «Кузня» ${width} × 768 — бюсти й число не додають ні прокрутки, ні рядка (uk / en / de)`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 768 });
    await expectForgeBusts(page, `${width}`, [74]);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

// #1290 (ADR-0364 п. 20, EARS 16): на цих вікнах бюсти переносились під назву речі; перевірка — мишею й пальцем
for (const win of [
  { width: 1194, height: 834, touch: false },
  { width: 1194, height: 834, touch: true },
  { width: 600, height: 900, touch: false },
  { width: 600, height: 900, touch: true },
  // п81.2 (ADR-0365 п. 7, #1309): до 479 px обличчя — під картинкою речі, і для виробів зі здобичі
  { width: 360, height: 800, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 440, height: 956, touch: true },
  { width: 479, height: 900, touch: true },
  { width: 390, height: 844, touch: false }, // картинка з мишею вужча (56 px) — аудит PR #1319
] as const) {
  const key = `${win.width} × ${win.height}, ${win.touch ? 'дотик' : 'миша'}`;
  test.describe(`п80.6: «Кузня» — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });
    test(`#1290: бюсти «кому бракує» не переносять назву речі — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      await expectForgeBusts(page, key);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// #1240: прокрутка картки перехоплювача з повним складом — тримаємо виміряне + 2 px. Числа — [972, 979, 1260, 1267] × 768,
// по 1 і по 10 речей кожного виду; п81.2 (#1298, ADR-0365 п. 14): ангари одним рядом, «Замовити» — праворуч від назви
const OVER_1240: Readonly<Record<Lang, Readonly<Record<1 | 10, readonly number[]>>>> = {
  uk: { 1: [0, 0, 0, 0], 10: [0, 0, 0, 0] },
  en: { 1: [0, 0, 0, 0], 10: [0, 0, 0, 0] },
  de: { 1: [0, 0, 0, 0], 10: [0, 0, 0, 0] },
};

test('#1240: прокрутка картки перехоплювача «Кузні» з повним складом — не більша за виміряну (uk / en / de)', async ({ page }) => {
  const errors = watchErrors(page);
  const widths = [972, 979, 1260, 1267];
  await page.setViewportSize({ width: widths[0]!, height: 768 });
  for (const lang of LANGS) {
    for (const n of [1, 10] as const) {
      const { save } = makeSave((raw) => {
        raw.state.econ.money = 5000;
        for (const id of Object.keys(raw.state.workshop.store)) raw.state.workshop.store[id] = n;
      });
      for (const [i, width] of widths.entries()) {
        await page.setViewportSize({ width, height: 768 });
        await openGame(page, save, lang);
        await openForge(page);
        await forgeGroup(page, 3);
        await click(page, '#rc-itm-interceptor');
        const over = (await forgeSizes(page, false)).over;
        expect.soft(over, `${lang} ${width} склад ${n}: прокрутка`).toBeLessThanOrEqual(OVER_1240[lang][n][i]! + 2);
        const at = await page.evaluate(() => {
          const box = (e: Element): DOMRect => e.getBoundingClientRect();
          const name = box(document.querySelector('#interceptor-order b')!);
          const order = box(document.getElementById('btn-order-interceptor')!);
          const hangars = [...document.querySelectorAll('#interceptor-order .rc-hire button')].map((b) => Math.round(box(b).top));
          return { beside: order.left > name.right && order.top < name.bottom, hangars: hangars.length, rows: new Set(hangars).size };
        });
        expect(at, `${lang} ${width} склад ${n}: «Замовити» біля назви, ангари одним рядом`).toEqual({ beside: true, hangars: 4, rows: 1 });
      }
    }
  }
  expect(errors, errors.join(' | ')).toEqual([]);
});

// #1320: вужчі вікна й увесь склад із двозначними числами — і зброя з модулем: шість рядків значків прокручували картку
// на 46 / 35 / 29 px (941 / 960 / 972 × 768)
test('#1320: картка перехоплювача «Кузні» з усім складом не гортається — 941, 960, 972, 1260 × 768 (uk / en / de)', async ({ page }) => {
  const errors = watchErrors(page);
  const { save } = makeSave((raw) => {
    raw.state.econ.money = 0; // «Бракує кредитів» — ще рядок під ангарами
    for (const id of Object.keys(raw.state.workshop.store)) raw.state.workshop.store[id] = 12;
    raw.state.workshop.modded = { launcher: { mag: 1 } };
    raw.state.workshop.queue = [{ id: 'breach-charge', ticksLeft: 10 }];
  });
  for (const width of [941, 960, 972, 1260]) {
    await page.setViewportSize({ width, height: 768 });
    for (const lang of LANGS) {
      await openGame(page, save, lang);
      await openForge(page);
      await forgeGroup(page, 3);
      await click(page, '#rc-itm-interceptor');
      const { over, side } = await forgeSizes(page, false);
      await expect(page.locator('#interceptor-order .btn-why')).toBeVisible();
      expect.soft({ over, side }, `${lang} ${width}`).toEqual({ over: 0, side: 0 });
    }
  }
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Загін» і ряд дій вікна висадки (EARS 10, 16) --------------------------------------------------------------

// Що міняється, коли прибрати кнопку чи смужку: прихований елемент зі сторінки — тим самим виміром
const hidden = (page: Page, css: string) =>
  page.evaluate((css) => {
    const measure = () => ({
      page: document.documentElement.scrollHeight,
      // настільне вікно прокручує не сторінку, а колонку ростера
      column: document.getElementById('status')?.scrollHeight ?? 0,
      rows: [...document.querySelectorAll('#roster .soldier')]
        .filter((r) => r.checkVisibility())
        .map((r) => r.getBoundingClientRect().height),
      pick: document.querySelector('.lo-pickrow')?.getBoundingClientRect().height ?? 0,
      head: document.querySelector('.lo-card.on .lo-head')?.getBoundingClientRect().height ?? 0,
    });
    const full = measure();
    const style = document.createElement('style');
    style.textContent = css + ' { display: none !important }';
    document.head.appendChild(style);
    const without = measure();
    style.remove();
    return { full, without };
  }, css);

// ADR-0364 п. 7, 20: висота рядка бійця разом із плитками на main до сітки, s1–s6 цього сейва — картка обраного не вища
const ROW_MAIN: Readonly<Record<string, Readonly<Record<Lang, readonly number[]>>>> = {
  '1366 × 768': {
    uk: [125, 190.8, 174.6, 125, 125, 145.4],
    en: [125, 170.5, 154.3, 125, 125, 145.4],
    de: [125, 207, 174.6, 125, 125, 145.4],
  },
  '834 × 1194': {
    uk: [131, 144.2, 144.2, 131, 131, 131.1],
    en: [131, 144.2, 144.2, 131, 131, 131.1],
    de: [131, 144.2, 144.2, 131, 131, 131.1],
  },
  '440 × 956': {
    uk: [131, 160.3, 160.3, 131, 131, 131.1],
    en: [131, 160.3, 160.3, 131, 131, 131.1],
    de: [131, 176.5, 160.3, 131, 131, 131.1],
  },
  // ADR-0368 п. 42, вибір власника «Телефон 5 + 4, ноутбук ряд»: другий ряд плиток — + 46 px до ряду на main
  '375 × 667': {
    uk: [177, 222.5, 226.6, 177, 177, 177.1],
    en: [177, 222.5, 206.3, 177, 177, 177.1],
    de: [177, 242.8, 206.3, 177, 177, 197.4],
  },
  '320 × 568': { uk: [177, 259, 242.8, 177, 177, 197.4], en: [177, 259, 242.8, 177, 177, 197.4], de: [177, 259, 242.8, 177, 177, 197.4] },
  '568 × 320': {
    uk: [131, 160.3, 160.3, 131, 131, 131.1],
    en: [131, 160.3, 160.3, 131, 131, 131.1],
    de: [131, 160.3, 160.3, 131, 131, 131.1],
  },
  '956 × 440': {
    uk: [131, 144.2, 144.2, 131, 131, 131.1],
    en: [131, 144.2, 144.2, 131, 131, 131.1],
    de: [131, 144.2, 144.2, 131, 131, 131.1],
  },
};

// Рядок і плитки обраного, по черзі для кожного бійця; прокрутка — за п. 19 з кожним, не лише з обраним на вході
async function cardHeights(page: Page, label: string): Promise<number[]> {
  const out: number[] = [];
  for (const id of SIX) {
    await click(page, '#btn-pick-' + id);
    await expectScroll(page, label, id);
    out.push(
      await page.evaluate((id) => {
        const row = document.getElementById('btn-profile-' + id)!.closest('.soldier')!;
        return row.getBoundingClientRect().height + row.nextElementSibling!.getBoundingClientRect().height;
      }, id)
    );
  }
  return out;
}

// ADR-0364 п. 8, 19: бюсти сітки — цілі 44 px зі смужкою шести рисок 5 px, не вужчою за 40 px; прокрутка «Загону» — не
// більша за таблицю (рядок із сімома бійцями, тут їх шість)
const SQUAD_MAX: Readonly<Record<string, number>> = {
  '1366 × 768': 0,
  '834 × 1194': 0,
  '440 × 956': 0,
  '375 × 667': 110,
  '320 × 568': 226,
  '568 × 320': 186,
  '956 × 440': 66,
};
async function expectScroll(page: Page, label: string, id: string): Promise<void> {
  const m = await page.evaluate(() => {
    const status = document.getElementById('status')!;
    return {
      tabbed: document.body.classList.contains('geo-tabbed'),
      page: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      column: getComputedStyle(status).overflowY === 'auto' ? status.scrollHeight - status.clientHeight : 0,
    };
  });
  const over = SQUAD_MAX[label.slice(0, label.lastIndexOf(' '))]!;
  if (m.tabbed) expect(m.page, `${label}: прокрутка «Загону», ${id}`).toBeLessThanOrEqual(over);
  else expect([m.page, m.column], `${label}: прокрутка сторінки й колонки «Ростер», ${id}`).toEqual([0, 0]);
}
async function expectGrid(page: Page, label: string): Promise<void> {
  const tiles = await page.evaluate(() =>
    [...document.querySelectorAll('#roster-grid > button')].map((b) => {
      const r = b.getBoundingClientRect();
      const strip = b.querySelector('.gear-strip')!;
      const s = strip.getBoundingClientRect();
      const inside = [...b.children].every((c) => {
        const k = c.getBoundingClientRect();
        return k.left >= r.left - 0.5 && k.right <= r.right + 0.5 && k.top >= r.top - 0.5 && k.bottom <= r.bottom + 0.5;
      });
      return { side: Math.min(r.width, r.height), strip: s.width, pip: s.height, pips: strip.children.length, inside };
    })
  );
  expect(tiles, `${label}: бюст на бійця`).toHaveLength(SIX.length);
  for (const t of tiles) {
    expect(t.side, `${label}: бюст сітки ≥ 44`).toBeGreaterThanOrEqual(44);
    expect(t.strip, `${label}: смужка сітки ≥ 40`).toBeGreaterThanOrEqual(40);
    expect([t.pip, t.pips, t.inside], `${label}: риска 5 px, шість рисок, вміст у межах бюста`).toEqual([5, 6, true]);
  }
}

for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 834, height: 1194, touch: true },
  { width: 440, height: 956, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 320, height: 568, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 956, height: 440, touch: true },
] as const) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`п79.5: кнопки й смужки — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch && win.width < 800 });

    test(`місця кнопок, цілі 44 px, висоти без змін — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = mixedSave();
      for (const lang of LANGS) {
        const label = `${key} ${lang}`;
        await openGame(page, save, lang);
        await squadTab(page);
        const roster = await page.evaluate(() => {
          const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
          const hire = r('#btn-hire');
          const gear = r('#btn-gear-all');
          const strip = r('#roster .soldier:not([hidden]) .gear-strip');
          const bust = r('#roster .soldier:not([hidden]) .s-face');
          return {
            below: gear.top - hire.bottom,
            right: r('#roster').right - gear.right,
            w: gear.width,
            h: gear.height,
            strip: [strip.width, strip.height, strip.top - bust.bottom],
            side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        expect(roster.below, `${label}: кнопка «Загону» під «Вербувати»`).toBeGreaterThanOrEqual(0);
        expect(roster.right, `${label}: кнопка праворуч`).toBeLessThanOrEqual(1);
        expect(Math.min(roster.w, roster.h), `${label}: кнопка «Загону» ≥ 44`).toBeGreaterThanOrEqual(43.9);
        expect(roster.strip[0], `${label}: ширина смужки`).toBe(40);
        expect(roster.strip[1], `${label}: висота риски`).toBe(5);
        expect(roster.strip[2], `${label}: смужка на 3 px під бюстом`).toBeCloseTo(3, 0);
        expect(roster.side, `${label}: прокрутка вбік`).toBeLessThanOrEqual(0);
        const strips = await hidden(page, '.soldier > .gear-strip');
        expect(strips.full.rows, `${label}: видно картку одного обраного`).toHaveLength(1);
        expect(strips.full.rows, `${label}: смужка висоти рядка не додає`).toEqual(strips.without.rows);
        await expectGrid(page, label);
        const cards = await cardHeights(page, label);
        for (const [i, h] of cards.entries())
          expect(h, `${label}: картка s${i + 1} не вища за рядок на main`).toBeLessThanOrEqual(ROW_MAIN[key]![lang][i]! + 1);
        const button = await hidden(page, '#btn-gear-all');
        expect(button.full.page - button.without.page, `${label}: сторінка від кнопки`).toBeLessThanOrEqual(25);
        expect(button.full.column - button.without.column, `${label}: колонка від кнопки`).toBeLessThanOrEqual(25);

        await openLoadout(page, probe);
        const actionsRow = async (word: string): Promise<void> => {
          const label = `${key} ${lang} ${word}`;
          const row = await page.evaluate(() => {
            const actions = document.querySelector('#loadout-dialog .lo-actions')!;
            const kids = [...actions.children].map((c) => c.getBoundingClientRect());
            const squad = document.getElementById('btn-gear-squad')!.getBoundingClientRect();
            return {
              count: kids.length,
              rows: new Set(kids.map((k) => Math.round(k.top))).size,
              last: Math.max(...kids.map((k) => k.right)) - squad.right,
              end: actions.getBoundingClientRect().right - squad.right,
              over: actions.scrollWidth - actions.clientWidth,
              squad: Math.min(squad.width, squad.height),
            };
          });
          expect([row.count, row.rows], `${label}: три кнопки в один ряд`).toEqual([3, 1]);
          expect(row.last, `${label}: кнопка загону — крайня праворуч`).toBeLessThanOrEqual(0.5);
          expect(row.end, `${label}: притиснута праворуч`).toBeLessThanOrEqual(1);
          expect(row.over, `${label}: ряд не виходить за вікно`).toBeLessThanOrEqual(0);
          if (win.touch) expect(row.squad, `${label}: кнопка загону ≥ 44`).toBeGreaterThanOrEqual(43.9);
        };
        await actionsRow(TEXT[lang].equip);
        if (win.touch) {
          const one = await page.locator('.lo-card.on .gear-one').boundingBox();
          expect(Math.min(one!.width, one!.height), `${label}: кнопка бійця ≥ 44`).toBeGreaterThanOrEqual(43.9);
        }
        const inCard = await hidden(page, '.gear-strip');
        expect(inCard.full.pick, `${label}: ряд «хто летить»`).toBe(inCard.without.pick);
        const headBare = await hidden(page, '.gear-one');
        expect(headBare.full.head, `${label}: шапка картки`).toBe(headBare.without.head);
        await page.locator('#btn-gear-squad').click();
        await expect(page.locator('#btn-gear-squad')).toHaveAttribute('aria-label', TEXT[lang].undoTitle(SQUAD_GEAR));
        await actionsRow(TEXT[lang].undo);
        await page.locator('#btn-deploy-cancel').click();
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}
