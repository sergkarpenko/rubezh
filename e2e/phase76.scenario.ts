// e2e/phase76.scenario.ts — п76.5 (Т.734, ADR-0356): гейти фігури бійця у вікні «Спорядження перед вильотом».
// - EARS 3, 5, 7: кожну річ (шість зброй, три модулі, дві броні, око, сім витратників, еліксир, шість виробів) видають і
//   знімають мишею, дотиком і з клавіатури; після кожного кроку склад, спорядження й боєць у сейві «Авто» — ті самі, що
//   дають функції ядра в Node.
// - EARS 1, 6: порожній склад — фігура без речей, підпис зон «…: на складі нічого» (uk / en / de); тап по такій зоні закриває вікно
//   без висадки й відкриває «Кузню» (ADR-0364 п. 15, EARS 12), у погоні й повітряному бою зона вимкнена.
// - EARS 2, 4, 8: плитки закривають тап поза ними, повторний тап зони, гортання й Esc; порядок фокуса зон; ← →.
// - EARS 9, 10, 11: вікна й стани п76.1 × uk / en / de — прокрутка картки не більша за таблицю «Межі прокрутки»
//   ADR-0356 (з відкритими плитками — теж), цілі ≥ 44 px, гортання не міняє висоти вікна, бюсти в низькому вікні — один ряд.
// - EARS 13: сейви v1.8.0, v1.11.0 і v1.12.0 вантажаться з тим самим спорядженням.
// Ваги файлів (EARS 12) тримає e2e/item-pics.scenario.ts, офлайн-кеш фігури — e2e/pwa.scenario.ts.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { ALL_FORGE_WEAPONS, WEAPON_MOD_IDS, WEAPONS, type WeaponId } from '../src/core/weapons';
import {
  LOOT_IDS,
  equipItem,
  equipWeapon,
  equipmentOf,
  itemName,
  swapArmor,
  swapWeaponMod,
  unequipItem,
  type ItemId,
  type SoldierEquipment,
  type WorkshopState,
} from '../src/core/workshop';
import type { Unit } from '../src/core/combat';
import { CoreMirror } from './mirror';
import { watchErrors, type Lang } from './lang-gates';
import { closeZone, openZone } from './loadout';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = { state: Record<string, any> };

// Партія на геосцені з відкритою місією (вікно спорядження відкривається з «Операцій»); edit правує сейв
function makeSave(edit: (raw: Raw) => void = () => {}): { save: string; probe: string } {
  const m = new CoreMirror(0, 'норма', createParty(42, 'норма'));
  for (let i = 0; i < 300 && m.targets().length === 0; i++) m.tick();
  const raw = JSON.parse(serializeParty(m.party, '')) as Raw;
  edit(raw);
  return { save: JSON.stringify(raw), probe: m.targets()[0]!.id };
}

const stockAll = (n: number) => (raw: Raw) => {
  raw.state.econ.money = 5000;
  for (const id of Object.keys(raw.state.workshop.store)) raw.state.workshop.store[id] = n;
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

// Інший стан у тій самій сторінці: сейв у слот 1 і «Завантажити» (без перезавантаження)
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

// Клік зі сторінки: на телефоні «Операції» — у вкладці «Мапа», панель може бути за краєм вікна
async function openLoadout(page: Page, probe: string): Promise<void> {
  await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), probe);
  await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
}

// Склад, спорядження й бійці — те, що гра записала б у сейв
function gearOf(text: string) {
  const s = (JSON.parse(text) as Raw).state;
  return {
    store: s.workshop.store,
    equipped: s.workshop.equipped,
    modded: s.workshop.modded ?? null,
    soldiers: s.roster.soldiers.map((u: Unit) => ({
      id: u.id,
      weapon: u.weapon,
      hp: u.hp,
      maxHp: u.maxHp,
      ap: u.ap,
      maxAp: u.maxAp,
      armor: u.armor ?? null,
      accuracy: u.firingAccuracy,
    })),
  };
}

// Значок і зайнятість кожної зони картки: зайнята показує видане, порожня — блідий значок (ADR-0356, рішення 2 і 3)
const zonesShown = (page: Page, unit: string): Promise<Record<string, string>> =>
  page.locator(`.lo-card[data-unit="${unit}"]`).evaluate((card) =>
    Object.fromEntries(
      [...card.querySelectorAll<HTMLElement>('.lo-zone')].map((z) => {
        const pic = z.querySelector<HTMLElement>('[data-weapon], [data-item]')!;
        return [z.dataset.zone!, (z.classList.contains('held') ? 'held ' : 'free ') + (pic.dataset.weapon ?? pic.dataset.item)];
      })
    )
  );

function zonesExpected(eq: SoldierEquipment | undefined): Record<string, string> {
  const zone = (held: string | undefined, faded: string): string => (held === undefined ? 'free ' + faded : 'held ' + held);
  return {
    eye: zone(eq?.optics === true ? 'optics' : undefined, 'optics'),
    armor: zone(eq?.armor === true ? 'armor' : eq?.light === true ? 'light-armor' : undefined, 'light-armor'),
    loot: zone(eq?.loot, 'cloak'),
    weapon: 'held ' + (eq?.weapon ?? 'rifle'),
    ...(eq?.weapon === undefined ? {} : { mod: zone(eq.mod, 'scope') }),
  };
}

const autoSave = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem('rubezh.save.auto'));

// --- Видача й зняття (EARS 3, 5, 7) ----------------------------------------------------------------------------

type Mode = 'mouse' | 'touch' | 'keys';
type Zone = 'weapon' | 'mod' | 'armor' | 'loot';

const ZONE_KEY = { weapon: 'w', mod: 'm', armor: 'a', loot: 'l' } as const;

interface Step {
  zone?: Zone; // плитки зони; без неї — пояс і око
  btn: (unit: string) => string;
  core: (ws: WorkshopState, unit: Unit) => void;
  on: boolean; // після кроку натиснута плитка «видано»
}

const weaponStep = (id: WeaponId, mod?: (typeof WEAPON_MOD_IDS)[number]): Step => ({
  zone: 'weapon',
  btn: (u) => `btn-lo-w-${u}-${id}${mod === undefined ? '' : '-' + mod}`,
  core: (ws, unit) => equipWeapon(ws, unit, id, mod),
  on: true,
});
const modStep = (mod: (typeof WEAPON_MOD_IDS)[number], on: boolean): Step => ({
  zone: 'mod',
  btn: (u) => `btn-lo-m-${u}-${mod}`,
  core: (ws, unit) => swapWeaponMod(ws, unit, mod),
  on,
});
const armorStep = (pick: 'none' | 'light' | 'heavy', to: 'none' | 'light-armor' | 'armor'): Step => ({
  zone: 'armor',
  btn: (u) => `btn-lo-a-${u}-${pick}`,
  core: (ws, unit) => swapArmor(ws, unit, to),
  on: pick === 'none' || to !== 'none',
});
const lootStep = (id: (typeof LOOT_IDS)[number], on: boolean): Step => ({
  zone: 'loot',
  btn: (u) => `btn-lo-l-${u}-${id}`,
  // тап по іншому виробу — старий на склад, новий бійцеві; по виданому — лише зняти
  core: (ws, unit) => {
    const held = equipmentOf(ws, unit.id)?.loot;
    if (held !== undefined) unequipItem(ws, unit, held);
    if (held !== id) equipItem(ws, unit, id);
  },
  on,
});
const beltStep = (item: ItemId, slot: keyof SoldierEquipment, on: boolean): Step => ({
  btn: (u) => `btn-lo-i-${u}-${item}`,
  core: (ws, unit) => (equipmentOf(ws, unit.id)?.[slot] === true ? unequipItem : equipItem)(ws, unit, item),
  on,
});

// Витратники поясу (без еліксиру — він замість стимулятора й щита)
const BELT: readonly [ItemId, keyof SoldierEquipment][] = [
  ['medkit', 'medkit'],
  ['grenade', 'grenade'],
  ['breach-charge', 'charge'],
  ['jammer', 'jammer'],
  ['skylark', 'skylark'],
  ['mole', 'mole'],
  ['stim', 'stim'],
  ['shield', 'shield'],
  ['smoke', 'smoke'],
];

const STEPS: readonly Step[] = [
  // зброя: кожна з «Кузні», копія з модулем і «Гарт»
  ...ALL_FORGE_WEAPONS.map((id) => weaponStep(id)),
  weaponStep('rifle'),
  weaponStep('shotgun', 'scope'),
  modStep('scope', false), // модуль копії знімається з зони модуля
  // модулі: на «Грім» пасують усі три; повторний тап знімає
  weaponStep('launcher'),
  modStep('scope', true),
  modStep('mag', true),
  modStep('long-barrel', true),
  modStep('long-barrel', false),
  modStep('mag', true),
  weaponStep('rifle'),
  // броня: видати, замінити, зняти повторним тапом і плиткою «без»
  armorStep('light', 'light-armor'),
  armorStep('heavy', 'armor'),
  armorStep('heavy', 'none'),
  armorStep('light', 'light-armor'),
  armorStep('none', 'none'),
  // вироби: кожен видати (попередній — на склад), останній — зняти тапом
  ...LOOT_IDS.map((id) => lootStep(id, true)),
  lootStep(LOOT_IDS.at(-1)!, false),
  // око й витратники одним тапом: видати, зняти
  beltStep('optics', 'optics', true),
  beltStep('optics', 'optics', false),
  ...BELT.flatMap(([item, slot]) => [beltStep(item, slot, true), beltStep(item, slot, false)]),
  beltStep('elixir', 'elixir', true),
  beltStep('elixir', 'elixir', false),
  // лишити спорядженим — для другого бійця склад і перший боєць мають не зрушити
  weaponStep('sniper'),
  armorStep('heavy', 'armor'),
  lootStep('cloak', true),
  beltStep('optics', 'optics', true),
  beltStep('medkit', 'medkit', true),
  beltStep('elixir', 'elixir', true),
];

// Фокус клавішею Tab (а не focus()) — ціль досяжна з клавіатури
async function tabTo(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 150; i++) {
    if ((await page.evaluate(() => document.activeElement?.id)) === id) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab не дістав #${id}`);
}

async function activate(page: Page, id: string, mode: Mode, key: 'Enter' | 'Space' = 'Enter'): Promise<void> {
  if (mode === 'keys') {
    await tabTo(page, id);
    await page.keyboard.press(key);
  } else if (mode === 'touch') await page.locator('#' + id).tap();
  else await page.locator('#' + id).click();
}

// Закрити плитки: мишею й пальцем — тапом по заголовку, з клавіатури — Esc
async function closeSheet(page: Page, mode: Mode): Promise<void> {
  if (mode !== 'keys') return closeZone(page, mode === 'touch');
  if ((await page.locator('.lo-sheet').count()) > 0) await page.keyboard.press('Escape');
  await expect(page.locator('.lo-sheet')).toHaveCount(0);
}

const pickZoneId = (zone: Zone, unit: string): string => `btn-lo-${zone}-${unit}`;

async function runStep(page: Page, unit: string, step: Step, mode: Mode, i: number): Promise<void> {
  if (step.zone !== undefined) {
    if ((await page.locator(`.lo-sheet[data-zone="${step.zone}"]`).count()) === 0) {
      await closeSheet(page, mode); // чужі плитки можуть перекривати зону
      await activate(page, pickZoneId(step.zone, unit), mode);
    }
    await expect(page.locator(`.lo-sheet[data-zone="${step.zone}"]`)).toBeVisible();
  } else await closeSheet(page, mode);
  await activate(page, step.btn(unit), mode, i % 2 === 0 ? 'Enter' : 'Space');
}

const MODES = [
  { mode: 'mouse', width: 1366, height: 768, touch: false },
  { mode: 'touch', width: 375, height: 667, touch: true },
  { mode: 'keys', width: 1366, height: 768, touch: false },
] as const;
const MODE_NAMES = { mouse: 'мишею', touch: 'дотиком', keys: 'з клавіатури' } as const;

for (const m of MODES) {
  test.describe(`п76.5: видача через зони — ${MODE_NAMES[m.mode]}`, () => {
    test.use({ viewport: { width: m.width, height: m.height }, hasTouch: m.touch, isMobile: m.touch });

    test(`кожну річ видають і знімають — ${MODE_NAMES[m.mode]}: склад і спорядження — як дає ядро`, async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = makeSave((raw) => {
        stockAll(2)(raw);
        raw.state.workshop.modded = { shotgun: { scope: 1 } };
      });
      const oracle: Party = deserializeParty(save);
      await openGame(page, save);
      await openLoadout(page, probe);
      const ids = await page.locator('#loadout-dialog .lo-card').evaluateAll((c) => c.map((x) => (x as HTMLElement).dataset.unit!));
      const unit = (id: string): Unit => oracle.roster.soldiers.find((s) => s.id === id)!;
      const [a, b] = ids as [string, string];
      const check = async (label: string): Promise<void> =>
        expect(gearOf((await autoSave(page)) ?? '{"state":{}}'), label).toEqual(gearOf(serializeParty(oracle, '')));

      for (const [i, step] of STEPS.entries()) {
        const label = `крок ${i} ${step.btn(a)}`;
        await runStep(page, a, step, m.mode, i);
        step.core(oracle.workshop, unit(a));
        await check(label);
        expect(await zonesShown(page, a), label).toEqual(zonesExpected(equipmentOf(oracle.workshop, a)));
        // знята плитка «без» і «Гарт» лишаються натиснутими: вони кажуть, що тепер у бійця
        await expect(page.locator('#' + step.btn(a)), label).toHaveAttribute('aria-pressed', String(step.on));
        if (step.zone !== undefined) await expect(page.locator(`.lo-sheet[data-zone="${step.zone}"]`), label).toBeVisible();
      }

      // другий боєць: зі складу бере те саме, перший лишається, як був
      await closeSheet(page, m.mode);
      await activate(page, 'btn-lo-next', m.mode);
      await expect(page.locator('.lo-card.on')).toHaveAttribute('data-unit', b);
      for (const [i, step] of [
        weaponStep('shotgun'),
        armorStep('light', 'light-armor'),
        lootStep('web', true),
        beltStep('grenade', 'grenade', true),
      ].entries()) {
        await runStep(page, b, step, m.mode, i);
        step.core(oracle.workshop, unit(b));
        await check(`другий боєць, ${step.btn(b)}`);
        expect(await zonesShown(page, b), step.btn(b)).toEqual(zonesExpected(equipmentOf(oracle.workshop, b)));
      }
      await closeSheet(page, m.mode);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// Назва натиснутої речі лишається в плитках (EARS 3): у виробу — ще й ефект
test('п76.5: плитка показує назву, а виріб — і ефект; еліксир і стимулятор разом плиток не мають', async ({ page }) => {
  const { save, probe } = makeSave(stockAll(2));
  await openGame(page, save);
  await openLoadout(page, probe);
  const unit = (await page.locator('.lo-card.on').getAttribute('data-unit'))!;
  const note = page.locator('.lo-sheet .lo-notes > .on');
  await openZone(page, unit, 'w');
  await page.locator(`#btn-lo-w-${unit}-shotgun`).click();
  await expect(note).toHaveText(WEAPONS.shotgun.name);
  await openZone(page, unit, 'm');
  await page.locator(`#btn-lo-m-${unit}-scope`).click();
  await expect(note).toHaveText(itemName('scope'));
  await openZone(page, unit, 'a');
  await page.locator(`#btn-lo-a-${unit}-heavy`).click();
  await expect(note).toHaveText(itemName('armor'));
  await openZone(page, unit, 'l');
  await page.locator(`#btn-lo-l-${unit}-venom`).click();
  await expect(note).toContainText(itemName('venom') + ' · ');
  expect((await note.textContent())!.length, 'ефект виробу після назви').toBeGreaterThan(itemName('venom').length + 5);
  await closeZone(page);
  // еліксир і стимулятор / щит — не разом
  const tile = (item: string) => page.locator(`#btn-lo-i-${unit}-${item}`);
  await tile('stim').click();
  await expect(tile('elixir')).toHaveCount(0);
  await tile('stim').click();
  await tile('elixir').click();
  await expect(tile('stim')).toHaveCount(0);
  await expect(tile('shield')).toHaveCount(0);
});

// --- Порожній склад (EARS 1, 6) ----------------------------------------------------------------------------------

const EMPTY_LABELS: Record<Lang, Record<'eye' | 'armor' | 'mod' | 'loot', string>> = {
  uk: {
    eye: 'Кібернетичне око: на складі нічого',
    armor: 'Броня: на складі нічого',
    mod: 'Модуль: на складі нічого',
    loot: 'Здобич: на складі нічого',
  },
  en: {
    eye: 'Cybernetic eye: nothing in storage',
    armor: 'Armor: nothing in storage',
    mod: 'Mod: nothing in storage',
    loot: 'Loot: nothing in storage',
  },
  de: {
    eye: 'Kybernetisches Auge: nichts im Lager',
    armor: 'Panzerung: nichts im Lager',
    mod: 'Modul: nichts im Lager',
    loot: 'Beute: nichts im Lager',
  },
};

test.describe('п76.5: порожній склад', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('фігура без речей: зони ока, броні й здобичі з підписом ведуть у «Кузню», зброя — «Гарт», без помилок (uk / en / de)', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const start = makeSave();
    // «Шквал» без модуля на складі — зона модуля є й веде до першого модуля, бо «Модулі зброї» досліджено
    const forge = makeSave((raw) => {
      raw.state.workshop.store.shotgun = 1;
      raw.state.research.completed = ['shotgun', 'weapon-mods'];
    });
    // погоня за другим зондом у повітрі, поки перший стоїть на землі
    const chase = makeSave((raw) => {
      const g = raw.state.geo;
      g.ufos.push({ ...g.ufos[0], id: 'ufo2', pos: { x: 2, y: 2 }, target: { x: 14, y: 6 }, status: 'летить', landedTicksLeft: 0 });
      g.nextId = 3;
      Object.assign(raw.state.intercept.fighters[0], { status: 'погоня', targetId: 'ufo2' });
    });
    // ADR-0364 п. 15: вікно закрито без висадки, «Кузня» — на item (undefined — на речі, що була), операція чекає
    const toForge = async (zone: string, item: string | undefined, label: string): Promise<void> => {
      await page.locator(zone).tap();
      await expect(page.locator('#loadout-dialog'), label).toBeHidden();
      await expect(page.locator('#battle-panel'), `${label}: без висадки`).toBeHidden();
      await expect(page.locator('#bv-card .rc-tile.sel'), label).toBeVisible();
      if (item !== undefined) await expect(page.locator('#bv-card .rc-tile.sel'), label).toHaveId('rc-itm-' + item);
    };
    for (const lang of LANGS) {
      await openGame(page, start.save, lang);
      await openLoadout(page, start.probe);
      const card = page.locator('.lo-card.on');
      const unit = (await card.getAttribute('data-unit'))!;
      await expect(card.locator('.lo-figure')).toBeVisible();
      await expect(card.locator('.lo-zone')).toHaveCount(4);
      const zones = [`#btn-lo-i-${unit}-optics`, `#btn-lo-armor-${unit}`, `#btn-lo-loot-${unit}`];
      for (const [i, kind] of (['eye', 'armor', 'loot'] as const).entries()) {
        const z = page.locator(zones[i]!);
        await expect(z, `${lang} ${kind}`).toBeEnabled();
        await expect(z, `${lang} ${kind}`).toHaveAttribute('aria-label', EMPTY_LABELS[lang][kind]);
        await expect(z.locator('.itm-n'), `${lang} ${kind}: без числа`).toHaveCount(0);
      }
      await expect(card.locator('.lo-items button'), `${lang}: пояс без плиток`).toHaveCount(0);
      await expect(card.locator('.lo-items .lo-slot'), `${lang}: дві порожні рамки`).toHaveCount(2);
      for (const [i, item] of ['optics', undefined, 'venom'].entries()) {
        await toForge(zones[i]!, item, `${lang} ${zones[i]!}`);
        await openLoadout(page, start.probe);
        await expect(page.locator('.lo-sheet')).toHaveCount(0);
      }
      await openZone(page, unit, 'w', true);
      await expect(page.locator('.lo-sheet button'), `${lang}: лише «Гарт»`).toHaveCount(1);
      await closeZone(page, true);

      await loadSave(page, forge.save);
      await openLoadout(page, forge.probe);
      await openZone(page, unit, 'w', true);
      await page.locator(`#btn-lo-w-${unit}-shotgun`).tap();
      await closeZone(page, true);
      const mod = page.locator(`#btn-lo-mod-${unit}`);
      await expect(mod, `${lang}: зона модуля`).toBeEnabled();
      await expect(mod, `${lang}: підпис модуля`).toHaveAttribute('aria-label', EMPTY_LABELS[lang].mod);
      await toForge(`#btn-lo-mod-${unit}`, 'scope', `${lang} модуль`);

      // погоня: картину бази в колонках сховано — зони без запасу вимкнені
      await loadSave(page, chase.save);
      await openLoadout(page, chase.probe);
      for (const sel of zones) await expect(page.locator(sel), `${lang} погоня ${sel}`).toBeDisabled();
    }
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// --- Плитки вибору й клавіатура (EARS 4, 8) ---------------------------------------------------------------------

for (const m of MODES.slice(0, 2)) {
  test.describe(`п76.5: закриття плиток — ${MODE_NAMES[m.mode]}`, () => {
    test.use({ viewport: { width: m.width, height: m.height }, hasTouch: m.touch, isMobile: m.touch });

    test(`плитки закривають тап поза ними, повторний тап зони, бюст, гортання й Esc, вікно лишається — ${MODE_NAMES[m.mode]}`, async ({
      page,
    }) => {
      const { save, probe } = makeSave(stockAll(2));
      await openGame(page, save);
      await openLoadout(page, probe);
      const unit = (await page.locator('.lo-card.on').getAttribute('data-unit'))!;
      const sheet = page.locator('.lo-sheet');
      const zone = `btn-lo-weapon-${unit}`;
      const open = async (): Promise<void> => {
        await activate(page, zone, m.mode);
        await expect(sheet).toBeVisible();
      };
      for (const [what, sel] of [
        ['тап поза плитками', 'loadout-title'],
        ['повторний тап зони', zone],
        ['бюст бійця перед гравцем', 'btn-lo-pick-' + unit],
        ['стрілка', 'btn-lo-next'],
      ] as const) {
        await open();
        await activate(page, sel, m.mode);
        await expect(sheet, what).toHaveCount(0);
        await expect(page.locator('#loadout-dialog'), what).toBeVisible();
        if (what === 'бюст бійця перед гравцем')
          await expect(page.locator('#btn-lo-pick-' + unit), 'боєць лишається в загоні').toHaveAttribute('aria-pressed', 'true');
        if (what === 'стрілка') await activate(page, 'btn-lo-prev', m.mode);
      }
      if (m.mode === 'mouse') {
        await open();
        await page.keyboard.press('ArrowRight');
        await expect(sheet, '← → гортають і закривають плитки').toHaveCount(0);
        await expect(page.locator('.lo-card.on')).not.toHaveAttribute('data-unit', unit);
        await page.keyboard.press('ArrowLeft');
        await open();
        await page.keyboard.press('Escape');
        await expect(sheet, 'Esc').toHaveCount(0);
        await expect(page.locator('#loadout-dialog')).toBeVisible();
        await page.keyboard.press('Escape'); // другий Esc — «Скасувати»
        await expect(page.locator('#loadout-dialog')).toBeHidden();
      }
    });
  });
}

test('п76.5: порядок Tab «око, броня, здобич, зброя, модуль, пояс», ← → гортають, Esc повертає фокус на зону', async ({ page }) => {
  const { save, probe } = makeSave((raw) => {
    stockAll(2)(raw);
    raw.state.workshop.equipped[raw.state.roster.soldiers[0].id] = {
      armor: false,
      optics: false,
      medkit: false,
      grenade: false,
      weapon: 'shotgun',
    };
  });
  await openGame(page, save);
  await openLoadout(page, probe);
  const unit = (await page.locator('.lo-card.on').getAttribute('data-unit'))!;
  const order = [
    `btn-lo-i-${unit}-optics`,
    `btn-lo-armor-${unit}`,
    `btn-lo-loot-${unit}`,
    `btn-lo-weapon-${unit}`,
    `btn-lo-mod-${unit}`,
    ...['medkit', 'grenade', 'breach-charge', 'jammer', 'skylark', 'mole', 'stim', 'shield', 'elixir', 'smoke'].map(
      (i) => `btn-lo-i-${unit}-${i}`
    ),
  ];
  await tabTo(page, order[0]!);
  const seen: string[] = [];
  for (let i = 0; i < order.length; i++) {
    seen.push(await page.evaluate(() => document.activeElement!.id));
    await page.keyboard.press('Tab');
  }
  expect(seen).toEqual(order);
  await tabTo(page, `btn-lo-armor-${unit}`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.lo-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.lo-sheet')).toHaveCount(0);
  await expect(page.locator(`#btn-lo-armor-${unit}`)).toBeFocused();
  const second = (await page.locator('.lo-card').nth(1).getAttribute('data-unit'))!;
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.lo-card.on')).toHaveAttribute('data-unit', second);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.lo-card.on')).toHaveAttribute('data-unit', unit);
});

// --- Вікна й стани п76.1 (EARS 9–11) -----------------------------------------------------------------------------

const ALL12: SoldierEquipment = {
  armor: true,
  optics: true,
  medkit: true,
  grenade: true,
  charge: true,
  stim: true,
  shield: true,
  smoke: true,
  jammer: true,
  skylark: true,
  mole: true,
  weapon: 'sniper',
  mod: 'scope',
  loot: 'cloak',
};
const NAMES = ['Кремінь', 'Сокира', 'Мольфар', 'Вежа', 'Гайка', 'Лис', 'Барс', 'Оса'];
const addSoldiers = (raw: Raw, n: number): void => {
  const first = raw.state.roster.soldiers[0];
  for (let i = 0; i < n; i++) {
    const id = 's' + (90 + i);
    raw.state.roster.soldiers.push({ ...first, id, name: NAMES[i] });
    raw.state.roster.careers[id] = { ...raw.state.roster.careers[first.id], callsign: NAMES[i] };
  }
};
const gear = (raw: Raw): void => {
  stockAll(3)(raw);
  raw.state.workshop.modded = { sniper: { scope: 1, 'long-barrel': 1 }, shotgun: { scope: 1 }, mg: { mag: 1 } };
  const [a, b] = raw.state.roster.soldiers;
  raw.state.workshop.equipped[a.id] = { ...ALL12 };
  raw.state.workshop.equipped[b.id] = { armor: false, optics: false, medkit: true, grenade: false, light: true, weapon: 'shotgun' };
};

// Стани п76.1: правка сейва; five — загін із п'яти (досліджені «Тактичні мережі»)
const STATES = {
  empty: () => {},
  full: stockAll(3),
  all12: gear,
  five: (raw: Raw) => {
    gear(raw);
    raw.state.research.completed.push('tac-net-1', 'tac-net-2');
  },
  // склад порожній, усе — на першому: картки різної висоти, тож гортання тримає лише спільна клітинка сітки (EARS 10)
  solo: (raw: Raw) => {
    raw.state.workshop.equipped[raw.state.roster.soldiers[0].id] = { ...ALL12 };
  },
  hurt: (raw: Raw) => {
    gear(raw);
    raw.state.roster.hospital[raw.state.roster.soldiers[3].id] = 900;
  },
  roster11: (raw: Raw) => {
    gear(raw);
    addSoldiers(raw, 5);
  },
  roster14: (raw: Raw) => {
    gear(raw);
    addSoldiers(raw, 8);
  },
  // #1300: ростер від 11 і поранений — рядок бюстів вищий, до ADR-0365 п. 16 картка гортала 57–59 і 42–44 px
  hurt11: (raw: Raw) => {
    gear(raw);
    addSoldiers(raw, 6);
    raw.state.roster.hospital[raw.state.roster.soldiers[3].id] = 900;
  },
} satisfies Record<string, (raw: Raw) => void>;
type StateName = keyof typeof STATES;

// ADR-0356, «Межі прокрутки картки», px; у решті вікон — 0. 667 × 375 і 844 × 390 — лише ростер від 11 (Issue #1244)
const LIMITS: Record<StateName, Readonly<Record<string, number>>> = {
  empty: { '568x320': 103 },
  full: { '320x568': 50, '568x320': 148 },
  all12: { '320x568': 88, '568x320': 148 },
  five: { '320x568': 88, '568x320': 148 },
  // межа більшої з двох карток — `all12` (перший) чи `empty` (решта)
  solo: { '320x568': 88, '568x320': 148 },
  hurt: { '956x440': 6, '375x667': 4, '360x640': 4, '320x568': 95, '568x320': 155 },
  roster11: { '375x667': 50, '360x640': 31, '320x568': 141, '568x320': 146, '667x375': 50, '844x390': 35 },
  roster14: { '375x667': 55, '360x640': 36, '320x568': 146, '568x320': 146, '667x375': 50, '844x390': 35 },
  hurt11: { '667x375': 50, '844x390': 35 },
};

const WINDOWS = [
  { width: 834, height: 1194, touch: true },
  { width: 1194, height: 834, touch: true },
  { width: 440, height: 956, touch: true },
  { width: 956, height: 440, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 360, height: 640, touch: true }, // #1334: п'ять плиток пояса в ряд, як на 375 px
  { width: 320, height: 568, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 1366, height: 768, touch: false },
  { width: 667, height: 375, touch: true, only: ['roster11', 'roster14', 'hurt11'] },
  { width: 844, height: 390, touch: true, only: ['roster11', 'roster14', 'hurt11'] },
] as const;

// Виміри вікна; turns > 0 — ще й після кожного з turns натискань «›». Усе — одним заходом у сторінку: так гейт удвічі
// коротший, ніж із кліком і виміром окремо
const measureAll = (page: Page, turns = 0) =>
  page.evaluate((turns) => {
    const one = () => {
      const d = document.getElementById('loadout-dialog')!;
      const cards = d.querySelector('.lo-cards')!;
      const row = d.querySelector('.lo-pickrow')!;
      const bust = row.querySelector('[aria-current="true"]')!.getBoundingClientRect();
      const at = row.getBoundingClientRect();
      const figure = d.querySelector('.lo-card.on .lo-figure')!;
      const fig = figure.getBoundingClientRect();
      const sheet = d.querySelector('.lo-sheet')?.getBoundingClientRect();
      const buttons = [...d.querySelectorAll('button')]
        .filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).visibility === 'visible' && !b.closest('.lo-card:not(.on)'))
        .map((b) => ({ id: b.id, min: Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height) }));
      return {
        over: cards.scrollHeight - cards.clientHeight,
        height: d.querySelector('.screen-dialog')!.getBoundingClientRect().height,
        xOver: Math.max(cards.scrollWidth - cards.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        small: buttons.filter((b) => b.min < 43.9).map((b) => `${b.id}:${Math.round(b.min)}`),
        bustRows: new Set([...row.children].map((c) => Math.round(c.getBoundingClientRect().top))).size,
        rowOver: row.scrollWidth - row.clientWidth,
        bustOut: Math.max(at.left - bust.left, bust.right - at.right),
        // фігура видима й не менша за найменшу з макета (114 px на 320)
        figure: getComputedStyle(figure).visibility === 'visible' ? Math.round(fig.height) : 0,
        // наскільки плитки вибору заходять на фігуру по ширині
        onFigure: sheet === undefined ? 0 : Math.round(fig.right - sheet.left),
      };
    };
    const got = [one()];
    for (let i = 0; i < turns; i++) {
      document.getElementById('btn-lo-next')!.click();
      got.push(one());
    }
    return got;
  }, turns);

const measure = async (page: Page) => (await measureAll(page))[0]!;

for (const win of WINDOWS) {
  const key = `${win.width}x${win.height}`;
  const only: readonly StateName[] = 'only' in win ? win.only : (Object.keys(STATES) as StateName[]).filter((s) => s !== 'hurt11');
  test.describe(`п76.5: вікно ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    test(`прокрутка в межах ADR-0356, цілі 44 px, гортання не міняє висоти — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const saves = new Map(only.map((s) => [s, makeSave(STATES[s])]));
      for (const lang of LANGS) {
        await openGame(page, saves.get(only[0]!)!.save, lang);
        for (const state of only) {
          const label = `${key} ${lang} ${state}`;
          const { save, probe } = saves.get(state)!;
          await loadSave(page, save);
          await openLoadout(page, probe);
          if (state === 'five') await expect(page.locator('.lo-card'), label).toHaveCount(5);
          const limit = LIMITS[state][key] ?? 0;
          const within = (got: Awaited<ReturnType<typeof measure>>, what: string): void => {
            expect(got.over, `${label} ${what}: прокрутка картки`).toBeLessThanOrEqual(limit);
            expect(got.xOver, `${label} ${what}: прокрутка вбік`).toBeLessThanOrEqual(0);
            expect(got.figure, `${label} ${what}: фігура на картці`).toBeGreaterThanOrEqual(114);
            if (win.touch) expect(got.small, `${label} ${what}: цілі менші за 44 px`).toEqual([]);
            if (win.height <= 480) {
              expect(got.bustRows, `${label} ${what}: бюсти одним рядом`).toBe(1);
              expect(got.bustOut, `${label} ${what}: бюст бійця перед гравцем видно`).toBeLessThanOrEqual(1);
            }
          };
          const cards = await page.locator('.lo-card').count();
          const turned = await measureAll(page, cards);
          const first = turned[0]!;
          for (const [i, got] of turned.entries()) {
            within(got, i === 0 ? 'перший боєць' : `гортання ${i}`);
            expect(got.height, `${label}: висота вікна від гортання ${i}`).toBe(first.height);
          }
          // рядок бюстів гортається вбік там, де ростер із 14 не вміщається (EARS 11)
          if (win.height <= 480 && win.width < 956 && state === 'roster14')
            expect(first.rowOver, `${label}: рядок бюстів гортається вбік`).toBeGreaterThan(0);
          if (state === 'all12') {
            const unit = (await page.locator('.lo-card.on').getAttribute('data-unit'))!;
            for (const zone of ['w', 'a', 'm', 'l'] as const) {
              await openZone(page, unit, zone, win.touch);
              const open = await measure(page);
              within(open, `плитки «${ZONE_NAMES[zone]}»`);
              // у двох стовпцях низького вікна плитки — праворуч від фігури (ADR-0356, рішення 6)
              if (win.height <= 480 && win.width >= 540)
                expect(open.onFigure, `${label}: плитки «${ZONE_NAMES[zone]}» не на фігурі`).toBeLessThanOrEqual(0);
              expect(open.height, `${label}: плитки «${ZONE_NAMES[zone]}» не міняють висоти`).toBe(first.height);
              await closeZone(page, win.touch);
            }
          }
          await page.locator('#btn-deploy-cancel').click();
          await expect(page.locator('#loadout-dialog')).toBeHidden();
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

const ZONE_NAMES = Object.fromEntries(Object.entries(ZONE_KEY).map(([name, key]) => [key, name])) as Record<string, string>;

// --- Низьке вікно, вужче за 540 px (розділений екран, старі телефони) -------------------------------------------

for (const win of [
  { width: 412, height: 440 },
  { width: 480, height: 320 },
  { width: 539, height: 375 },
]) {
  test.describe(`п76.5: низьке й вузьке вікно ${win.width}x${win.height}`, () => {
    test.use({ viewport: win, hasTouch: true, isMobile: true });

    test(`картка в один стовпець, зони не обрізано — ${win.width} × ${win.height}`, async ({ page }) => {
      const { save, probe } = makeSave(gear);
      await openGame(page, save, 'de');
      await openLoadout(page, probe);
      const got = await page.locator('.lo-card.on').evaluate((card) => {
        const box = card.getBoundingClientRect();
        const stage = card.querySelector('.lo-stage')!.getBoundingClientRect();
        const belt = card.querySelector('.lo-items')!.getBoundingClientRect();
        const zones = [...card.querySelectorAll('.lo-zone')].map((z) => z.getBoundingClientRect());
        return {
          column: belt.top >= stage.bottom - 1,
          out: zones.filter((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5).length,
          small: zones.filter((r) => Math.min(r.width, r.height) < 44).length,
          xOver: card.parentElement!.scrollWidth - card.parentElement!.clientWidth,
        };
      });
      expect(got).toEqual({ column: true, out: 0, small: 0, xOver: 0 });
    });
  });
}

// --- Бюст і прокрутка після перемалювання й повторного відкриття ------------------------------------------------

test.describe('п76.5: прокрутка й бюст у низькому вікні', () => {
  test.use({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true });

  test('бюст бійця перед гравцем видно після повторного відкриття; прокрутка переживає перемалювання', async ({ page }) => {
    // загін — останні троє з чотирнадцяти: бюст першого з них — далеко праворуч у рядку
    const { save, probe } = makeSave((raw) => {
      STATES.roster14(raw);
      raw.state.roster.pick = ['s95', 's96', 's97'];
    });
    await openGame(page, save);
    for (const what of ['перше відкриття', 'повторне відкриття']) {
      await openLoadout(page, probe);
      await expect(page.locator('.lo-card.on')).toHaveAttribute('data-unit', 's95');
      expect((await measure(page)).bustOut, `${what}: бюст видно`).toBeLessThanOrEqual(1);
      expect(await page.locator('.lo-pickrow').evaluate((r) => r.scrollLeft), `${what}: рядок докручено`).toBeGreaterThan(0);
      await page.locator('#btn-deploy-cancel').click();
    }
    await openLoadout(page, probe);
    const scroll = () =>
      page.evaluate(() => ({
        row: document.querySelector('.lo-pickrow')!.scrollLeft,
        card: document.querySelector('.lo-cards')!.scrollTop,
      }));
    // гравець гортає рядок і картку, тоді видає: перемальоване не стрибає на початок
    await page.evaluate(() => {
      document.querySelector('.lo-pickrow')!.scrollLeft -= 60;
      const cards = document.querySelector('.lo-cards')!;
      cards.scrollTop = cards.scrollHeight;
    });
    // Playwright докручує плитку у вид перед тапом — спершу це, тоді запис прокрутки
    await page.locator('#btn-lo-i-s95-medkit').scrollIntoViewIfNeeded();
    const before = await scroll();
    expect(before.card, 'картка гортається').toBeGreaterThan(0);
    await page.locator('#btn-lo-i-s95-medkit').click();
    await expect(page.locator('#btn-lo-i-s95-medkit')).toHaveAttribute('aria-pressed', 'true');
    expect(await scroll()).toEqual(before);
    // і плитки вибору, вищі за видиму частину картки, не скидають прокрутку
    await openZone(page, 's95', 'w', true);
    const sheet = page.locator('.lo-sheet');
    await sheet.evaluate((e) => (e.scrollTop = e.scrollHeight));
    const down = await sheet.evaluate((e) => e.scrollTop);
    expect(down, 'плитки гортаються').toBeGreaterThan(0);
    await page.locator('#btn-lo-w-s95-launcher').click();
    expect(await sheet.evaluate((e) => e.scrollTop)).toBeGreaterThanOrEqual(down - 1);
  });
});

// --- Сейви до фази (EARS 13) --------------------------------------------------------------------------------------

for (const version of ['1.8.0', '1.11.0', '1.12.0']) {
  test(`п76.5: сейв v${version} вантажиться з тим самим спорядженням`, async ({ page }) => {
    const errors = watchErrors(page);
    // гра читає сам файл, а еталон — його сирий JSON: читання сейва, що губить річ, не сховається за тим самим читанням
    const file = readFileSync(new URL(`./save-v${version}.json`, import.meta.url), 'utf8');
    const raw = (JSON.parse(file) as Raw).state;
    await openGame(page, file);
    // місія — тіками в самій грі: спорядження вони не чіпають
    await page.evaluate(() => {
      for (let i = 0; i < 300 && document.querySelector('#ops button.mission') === null; i++) document.getElementById('btn-tick')!.click();
      document.querySelector<HTMLButtonElement>('#ops button.mission')!.click();
    });
    await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
    const ids = await page.locator('.lo-card').evaluateAll((c) => c.map((x) => (x as HTMLElement).dataset.unit!));
    for (const id of ids) {
      const eq = raw.workshop.equipped[id] as SoldierEquipment | undefined;
      expect(await zonesShown(page, id), id).toEqual(zonesExpected(eq));
      const pressed = await page
        .locator(`.lo-card[data-unit="${id}"] .lo-items button[aria-pressed="true"]`)
        .evaluateAll((b) => b.map((x) => x.id.split('-').slice(4).join('-')));
      const expected = [...BELT, ['elixir', 'elixir'] as const].filter(([, slot]) => eq?.[slot] === true).map(([item]) => item);
      expect(pressed.sort(), id).toEqual([...expected].sort());
    }
    const saved = gearOf((await autoSave(page))!);
    const before = gearOf(file);
    // читання доповнює склад нульовими ключами нових предметів — їх і тільки їх у файлі немає
    const store = Object.fromEntries(Object.keys(saved.store).map((k) => [k, raw.workshop.store[k] ?? 0]));
    expect(saved).toEqual({ ...before, store });
    expect(Object.keys(saved.store)).toEqual(expect.arrayContaining(Object.keys(raw.workshop.store)));
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}
