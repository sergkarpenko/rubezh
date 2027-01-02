// e2e/phase91.scenario.ts — гейти «Борсука», наземного робота загону (Фаза 91, ADR-0381, ADR-0382; п91.6, Т.852). Сцени —
// партії з роботом на складі; бій веде дзеркало ядра тими самими діями, що й тапи по сторінці. Тексти — літералами: зміна
// тексту валить гейт. Кожен EARS ADR-0381 — гейт тут чи названа причина, чому його тут немає:
// - 1, 2 (детермінізм, перемикач вимкнено) — battle.property і party-bot: на екрані не видно; перемикач з п91.4 увімкнено;
// - 3, 4 (ціна, 24 тіки, склад; сейв без поля) — ««Кузня»: збереження без «Борсука»»; множники ціни — forgePrice ядра;
// - 5 (плитка ввімкнена, тап лишає) — «вікно перед вильотом» трьома мовами, «лишений на складі», «інцидент»;
// - 6 (бій кампанії) — «сіра плитка перед «Брамою»»; решта боїв кампанії й бази — robot.test;
// - 7 (старт) — «поле»: клітинки тапами з дзеркала; число ворогів — robot.test;
// - 8 (числа, рух, постріл, дозор; відмови) — «поле», «рух, постріл і дозор»; плиток гранати, стимулятора й «Тактики»
//   в робота немає — «інцидент»;
// - 9 (бій без бійців) — «останній боєць»; 10, 13, 14, 16 (мети, вибух, тенета, огляд, пастки, вибір ціллю, Око,
//   заклинач), 24 (клітинка, огляд і вогонь за ним) — robot.test: окремого вигляду на екрані немає;
// - 11, 12 (вихід, склад після бою) — «вихід робота й загону», «останній боєць», ««Авто»»;
// - 15 (гель) — «Гель»; «Польова допомога», «Оберіг», досвід — robot.test;
// - 17 (рядок підсумку) — «вихід робота й загону», «останній боєць», ««Авто»»;
// - 18 («Авто») — ««Авто» веде «Борсука»»; 19, 20 (купівля ботом, виходи з застою) — party-bot-robot.test і ai-robot.test;
// - 21 (назва трьома мовами) — «вікно перед вильотом» і «поле»; рядки журналу, підсумку — i18n-тести; висота «Як грати» —
//   acceptance (uk), german.scenario (en, de);
// - 22 (вага) — item-pics; малюнок «Борсука» дійшов до поля — «поле» і «знищений»; 23 — вимір п91.4, не гейт.
// EARS ADR-0382 (замкнений робот у «Ретрансляторі», виходи з бою, що стоїть; вимір) — ai-robot.test, ai-bot.test і п91.4.
// Поза EARS: #1432 — «шість карток загону в один ряд».
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { calculateHitChance, shotCover, type GameState, type Unit, type Vec2 } from '../src/core/combat';
import { forgeTicks } from '../src/core/base';
import { forgePrice } from '../src/core/campaign';
import { WORLD_H, WORLD_W } from '../src/core/geo';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { findPath, pathApCost, sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { regionOf } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { scenarioParty } from '../src/core/scenarios';
import { equipItem, type ItemId } from '../src/core/workshop';
import { watchErrors, type Lang } from './lang-gates';
import { leaveBattle } from './leave-battle';
import { CoreMirror } from './mirror';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const FILE_PIC = /\/robot-[\w-]+\.webp$/; // robot.webp — окремий файл збірки; теми й значок Vite вписує в код
const NOON_PIC = readFileSync(new URL('../assets/robot-noon.webp', import.meta.url)).toString('base64');

const TILE: Record<Lang, { on: string; off: string; no: string; cap: string }> = {
  uk: {
    on: '«Борсук» їде в бій. Тап — лишити на складі.',
    off: '«Борсук» лишається на складі. Тап — узяти в бій.',
    no: '«Борсук» у цей бій не їде: лише місії зонда й інциденти.',
    cap: '+ «Борсук»',
  },
  en: {
    on: 'The Badger rides out. Tap to leave it in storage.',
    off: 'The Badger stays in storage. Tap to take it along.',
    no: 'The Badger sits this one out: probe missions and incidents only.',
    cap: '+ Badger',
  },
  de: {
    on: 'Der Dachs fährt mit. Tippen — im Lager lassen.',
    off: 'Der Dachs bleibt im Lager. Tippen — mitnehmen.',
    no: 'Der Dachs bleibt hier im Lager: nur Sondeneinsätze und Zwischenfälle.',
    cap: '+ Dachs',
  },
};

// --- сцена -----------------------------------------------------------------------------------------------------------

type Kits = readonly (readonly ItemId[])[];
interface Scene {
  save: string;
  button: string;
  mirror: CoreMirror;
}

// Місія першого приземленого зонда з одним «Борсуком» на складі; речі бійцям — зі складу партії
function probeScene(seed: number, kits: Kits = []): Scene {
  const p = createParty(seed, 'норма');
  p.workshop.store.robot = 1;
  kits.forEach((ids, i) => {
    for (const id of ids) {
      p.workshop.store[id] += 1;
      equipItem(p.workshop, p.roster.soldiers[i]!, id);
    }
  });
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  const probe = mirror.targets()[0]!.id;
  return { save: serializeParty(mirror.party), button: `#op-probe-${probe} button.mission`, mirror };
}
const launch = (sc: Scene, robot = true): GameState => {
  const probe = sc.mirror.targets()[0]!.id;
  sc.mirror.launch(probe, robot);
  return sc.mirror.state;
};

// --- сторінка --------------------------------------------------------------------------------------------------------

async function openGeo(page: Page, save: string, lang: Lang = 'uk', theme?: string): Promise<void> {
  await page.addInitScript(
    ([s, th]) => {
      // перше відкриття сторінки: перезавантаження не повертає стартовий сейв
      if (localStorage.getItem('rubezh.e2e.seeded') !== null) return;
      localStorage.clear();
      localStorage.setItem('rubezh.e2e.seeded', '1');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.sound', '0');
      localStorage.setItem('rubezh.settings.fullBattleLow', '0');
      localStorage.setItem('rubezh.settings.fullBattle', '0');
      if (th !== undefined) localStorage.setItem('rubezh.settings.theme', th);
      localStorage.setItem('rubezh.save.1', s!);
    },
    [save, theme] as const
  );
  await page.goto(`./?lang=${lang}`);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function openLoadout(page: Page, button: string): Promise<void> {
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  await page.locator(button).click();
  await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
}

async function deploy(page: Page, sc: Scene, lang: Lang = 'uk', theme?: string): Promise<GameState> {
  await openGeo(page, sc.save, lang, theme);
  await openLoadout(page, sc.button);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  return launch(sc);
}

const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
const robotOf = (s: GameState): Unit => unit(s, 'robot');
const card = (page: Page, id: string) => page.locator(`#bsquad .sq-card[data-unit="${id}"]`);
const select = (page: Page, id: string): Promise<void> => card(page, id).click();
const tapCell = async (page: Page, c: Vec2): Promise<void> => {
  const canvas = page.locator('#battle');
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: ((c.x + 0.5) * box.width) / MISSION_MAP_W, y: ((c.y + 0.5) * box.height) / MISSION_MAP_H } });
};
// Перший тап: поки грає анімація, клітинка мовчить (Т.121), тож тапаємо, доки підказка не відповість
async function firstTap(page: Page, c: Vec2, answer: string | RegExp): Promise<void> {
  await expect(async () => {
    await tapCell(page, c);
    await expect(page.locator('#binfo')).toContainText(answer, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
}
async function expectCard(page: Page, s: GameState, id: string): Promise<void> {
  const { hp, maxHp, ap, maxAp, alive } = unit(s, id);
  const want = alive ? new RegExp(`: HP ${hp}/${maxHp} · AP ${ap}/${maxAp}`) : /: (загинув|знищено)/;
  await expect(card(page, id)).toHaveAttribute('aria-label', want);
}
// Хід юніта тапом і повторним тапом — у ядрі тим самим шляхом
async function walk(page: Page, sc: Scene, id: string, to: Vec2): Promise<void> {
  const s = sc.mirror.state;
  const path = findPath(s, unit(s, id).pos, to, undefined, sideVisibleCells(s, 'player'))!;
  await select(page, id);
  await firstTap(page, to, /Шлях: \d+ AP — /);
  await tapCell(page, to);
  sc.mirror.move(unit(s, id), { cell: to, path, cost: pathApCost(path) });
  await expectCard(page, s, id);
}
async function endTurn(page: Page, sc: Scene): Promise<void> {
  await page.locator('#btn-end').click();
  sc.mirror.endPlayerTurn();
  await expect(page.locator('#bctx-turn')).toContainText(`${sc.mirror.state.turn} ·`, { timeout: 60_000 });
  await expect(page.locator('#btn-end')).toBeEnabled();
}
async function evacuate(page: Page, sc: Scene, id: string): Promise<void> {
  await select(page, id);
  await page.locator('#btn-evac').click();
}

// Бій до кінця — евакуацією всіх бійців: «auto» пишеться лише після бою, тож склад перевіряється тут
async function evacuateAll(page: Page, sc: Scene): Promise<void> {
  for (const u of sc.mirror.state.units.filter((u) => u.side === 'player' && !u.robot && u.objective !== true)) {
    await evacuate(page, sc, u.id);
  }
  await page.locator('#btn-evac-yes').click();
  await expect(page.locator('#bresult .banner')).toBeVisible();
  await leaveBattle(page);
}

// Усі рядки журналу, які коли-небудь були на сторінці: сам журнал короткий і витісняє старі
async function watchLog(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { lines: Set<string> };
    w.lines = new Set();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('#log *'))
        if (el.children.length === 0 && el.textContent !== '') w.lines.add(el.textContent!);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  return () => page.evaluate(() => [...(window as unknown as { lines: Set<string> }).lines]);
}

// Які кадри «Борсука» малювало поле: 'цілий' / 'знищений', окремим файлом чи вписаним у код (тема)
async function watchRobot(page: Page, noon = ''): Promise<() => Promise<string[]>> {
  await page.addInitScript(
    ([file, data]) => {
      const w = window as unknown as { frames: Set<string> };
      w.frames = new Set();
      const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void;
      CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
        const img = a[0];
        if (this.canvas.id === 'battle' && img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0) {
          const how = new RegExp(file!).test(img.src) ? 'файл' : data !== '' && img.src.endsWith(data!) ? 'тема' : '';
          if (how !== '') w.frames.add(`${how} ${Number(a[1]) === 0 ? 'цілий' : 'знищений'}`);
        }
        draw.apply(this, a);
      };
    },
    [FILE_PIC.source, noon] as const
  );
  return () => page.evaluate(() => [...(window as unknown as { frames: Set<string> }).frames].sort());
}

interface Stored {
  state: { workshop: { store: Record<string, number> } };
}
const stock = (page: Page): Promise<number> =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('rubezh.save.auto')!) as Stored).state.workshop.store.robot!);

// --- перед вильотом --------------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`вікно перед вильотом: «Борсук» типово їде, тап лишає його на складі — ${lang} (EARS 5, 21)`, async ({ page }) => {
    const errors = watchErrors(page);
    const sc = probeScene(4);
    await openGeo(page, sc.save, lang);
    await openLoadout(page, sc.button);
    const tile = page.locator('#btn-lo-pick-robot');
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expect(tile).toHaveAttribute('title', TILE[lang].on);
    await expect(page.locator('#loadout-dialog .lo-pick-cap')).toContainText(TILE[lang].cap);
    await tile.click();
    await expect(tile).toHaveAttribute('aria-pressed', 'false');
    await expect(tile).toHaveAttribute('title', TILE[lang].off);
    await expect(page.locator('#loadout-dialog .lo-pick-cap')).not.toContainText(TILE[lang].cap);
    await tile.click();
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

test('«Борсук», лишений на складі, в бій не їде і лишається на складі (EARS 5)', async ({ page }) => {
  const errors = watchErrors(page);
  const sc = probeScene(4);
  await openGeo(page, sc.save);
  await openLoadout(page, sc.button);
  await page.locator('#btn-lo-pick-robot').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  launch(sc, false);
  await expect(card(page, 's1')).toBeVisible();
  await expect(card(page, 'robot')).toHaveCount(0);
  await evacuateAll(page, sc);
  await expect.poll(() => stock(page), 'на складі, як і був').toBe(1);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('сіра плитка перед «Брамою»: «Борсук» у бій кампанії не їде (EARS 6)', async ({ page }) => {
  const errors = watchErrors(page);
  const p: Party = scenarioParty('gate');
  p.workshop.store.robot = 1;
  const save = serializeParty(p);
  const mirror = new CoreMirror(0, 'норма', deserializeParty(save));
  mirror.launchGate();
  const sc: Scene = { save, button: '#btn-gate', mirror };
  await openGeo(page, save);
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  await page.locator('#btn-gate').evaluate((e) => (e as HTMLButtonElement).click());
  const tile = page.locator('#btn-lo-pick-robot');
  await expect(tile).toBeDisabled();
  await expect(tile).toHaveAttribute('title', TILE.uk.no);
  await expect(page.locator('#loadout-dialog .lo-pick-cap')).not.toContainText(TILE.uk.cap);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(card(page, 'robot')).toHaveCount(0);
  await evacuateAll(page, sc);
  await expect.poll(() => stock(page), 'на складі, як і був').toBe(1);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('«Кузня»: збереження без «Борсука», плитка 150 кр. і 24 тіки, готовий — на складі (EARS 3, 4)', async ({ page }) => {
  const errors = watchErrors(page);
  const p = createParty(4, 'норма');
  p.econ.money = 500;
  const old = JSON.parse(serializeParty(p)) as Stored;
  delete old.state.workshop.store.robot; // збереження з часів до «Борсука»
  await openGeo(page, JSON.stringify(old));
  const openForge = async (): Promise<void> => {
    const tab = page.locator('#geo-tab-base');
    await page.locator((await tab.isVisible()) ? '#geo-tab-base' : '#geo-view-base').click();
    await page.locator('#bv-place-1').click();
    await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
  };
  const ticks = (n: number) =>
    page.evaluate((k) => {
      for (let i = 0; i < k; i++) document.getElementById('btn-tick')!.click();
    }, n);
  await openForge();
  await expect(page.locator('#forge-store [role="img"]')).toHaveCount(0);
  await page.locator('#rc-itm-robot').click();
  await expect(page.locator('#rc-itm-robot')).toContainText(`${forgePrice(150, p.campaign.preset, p.campaign.regions)} кр.`);
  await expect(page.locator('#rc-itm-robot'), 'без протоколу').not.toContainText('🔒');
  await page.locator('#btn-order-robot').click();
  await expect(page.locator('#forge-queue')).toContainText('Борсук');
  await page.locator('#bv-close').click();
  const need = forgeTicks(24, p.research, p.base, p.campaign.regions);
  await ticks(need - 1);
  await openForge();
  await expect(page.locator('#forge-store [role="img"]'), 'на тік раніше складу ще немає').toHaveCount(0);
  await page.locator('#bv-close').click();
  await ticks(1);
  await openForge();
  await expect(page.locator('#forge-store [role="img"][aria-label="Борсук 1"]')).toBeVisible();
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- поле ------------------------------------------------------------------------------------------------------------

test('поле: «Борсук» стоїть, де в ядрі, малюнок дійшов, зайвих плиток немає (EARS 7, 8, 21, 22)', async ({ page }) => {
  const errors = watchErrors(page);
  const frames = await watchRobot(page);
  const sc = probeScene(4, [['medkit']]);
  const s = await deploy(page, sc);
  await expectCard(page, s, 'robot');
  expect(robotOf(s)).toMatchObject({ hp: 12, maxHp: 12, ap: 10, maxAp: 10 });
  await expect(card(page, 'robot')).toHaveAttribute('aria-label', /^Борсук: /);
  await expect.poll(frames, { message: 'малюнок «Борсука» на полі' }).toEqual(['файл цілий']);
  // тап по клітинці з ядра вибирає саме робота
  await select(page, 's1');
  await firstTap(page, robotOf(s).pos, 'кнопку пострілу');
  await expect(card(page, 'robot')).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['ow', 'evac', 'end', 'auto-battle', 'snap']) await expect(page.locator(`#btn-${id}`)).toBeVisible();
  // рух: той самий тап-тап, що й у бійця, AP — як у ядрі
  const near = [-2, -1, 1, 2]
    .flatMap((dy) => [-1, 0, 1].map((dx): Vec2 => ({ x: robotOf(s).pos.x + dx, y: robotOf(s).pos.y + dy })))
    .find((c) => {
      const path = findPath(s, robotOf(s).pos, c, undefined, sideVisibleCells(s, 'player'));
      return path !== null && path.length > 0 && !s.units.some((u) => u.pos.x === c.x && u.pos.y === c.y);
    })!;
  await walk(page, sc, 'robot', near);
  expect(robotOf(s).ap).toBeLessThan(10);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('інцидент «Диверсія»: «Борсук» їде й туди, плиток бійця в нього немає (EARS 5, 8)', async ({ page }) => {
  const errors = watchErrors(page);
  const p = createParty(4, 'норма');
  p.workshop.store.robot = 1;
  // стимулятор, гранатомет і «Жайвір» — щоб у бійця були всі плитки, яких у робота немає
  for (const id of ['medkit', 'grenade', 'stim', 'launcher', 'skylark'] as const) {
    p.workshop.store[id] += 1;
    equipItem(p.workshop, p.roster.soldiers[0]!, id);
  }
  p.geo.minute += 5;
  const cells = Array.from({ length: WORLD_W * WORLD_H }, (_, i) => ({ x: i % WORLD_W, y: Math.floor(i / WORLD_W) }));
  const pos = cells.find((c) => regionOf(c) === 'west')!;
  const spawnedAt = p.geo.minute;
  p.campaign.incidents.list = [
    { id: 'incident1', type: 'диверсія', region: 'west', pos, spawnedAt, expiresAt: spawnedAt + INCIDENT_WINDOW_MINUTES },
  ];
  p.campaign.incidents.nextId = 2;
  const save = serializeParty(p);
  const mirror = new CoreMirror(0, 'норма', deserializeParty(save));
  await openGeo(page, save);
  await openLoadout(page, '#btn-incident-incident1');
  await expect(page.locator('#btn-lo-pick-robot')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  mirror.launchIncident('incident1', true);
  await expectCard(page, mirror.state, 'robot');
  const tiles = ['medkit', 'grenade', 'stim', 'heavy', 'tactics', 'role', 'plant'];
  await select(page, 's1');
  for (const id of tiles) await expect(page.locator(`#btn-${id}`), `плитка «${id}» у бійця є`).toBeVisible();
  await select(page, 'robot');
  for (const id of tiles) await expect(page.locator(`#btn-${id}`), `плитки «${id}» в робота немає`).toBeHidden();
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('поле в темі «Полудень»: малюнок «Борсука» з вогнями теми (EARS 22)', async ({ page }) => {
  const errors = watchErrors(page);
  const frames = await watchRobot(page, NOON_PIC);
  await deploy(page, probeScene(4), 'uk', 'noon');
  await expect.poll(frames).toEqual(['тема цілий']);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('Гель «Борсука» не лагодить: відмова в підказці, гель лишається (EARS 15)', async ({ page }) => {
  const errors = watchErrors(page);
  const sc = probeScene(4, [['medkit']]);
  const s = await deploy(page, sc);
  await select(page, 's1');
  await page.locator('#btn-medkit').click();
  await firstTap(page, robotOf(s).pos, '✗ Гель «Борсука» не лагодить');
  await expect(card(page, 's1')).toHaveAttribute('aria-label', new RegExp(`AP ${unit(s, 's1').ap}/`));
  await expect(page.locator('#btn-medkit')).toBeEnabled();
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('рух, постріл і дозор «Борсука» — як у ядрі (EARS 8)', async ({ page }) => {
  const errors = watchErrors(page);
  // сід 1: робот їде в (18, 12), після ходу демонів бачить ворога (перебір по ядру)
  const sc = probeScene(1);
  const s = await deploy(page, sc);
  await walk(page, sc, 'robot', { x: 18, y: 12 });
  await endTurn(page, sc);
  const robot = robotOf(s);
  await expectCard(page, s, 'robot');
  const target = s.units.find((u) => u.side === 'alien' && u.alive && sc.mirror.sees(u))!;
  expect(target, 'передумова: ворога видно').toBeDefined();
  const pct = Math.round(calculateHitChance(robot, 'snap', shotCover(s, robot, target), target.evade) * 100);
  await select(page, 'robot');
  await page.locator('#btn-snap').click();
  await firstTap(page, target.pos, `~${pct}% · повторний тап у цю саму ціль — постріл`);
  await tapCell(page, target.pos);
  sc.mirror.shoot({ shooter: robot, target, chancePct: pct }, 'snap');
  await expect(page.locator('#binfo')).toContainText('(швидкий). AP');
  await expectCard(page, s, 'robot');
  await page.locator('#btn-ow').click();
  sc.mirror.overwatch(robot);
  expect(robot.overwatch, 'передумова: дозор у ядрі').toBe(true);
  await expectCard(page, s, 'robot');
  await endTurn(page, sc);
  await expectCard(page, s, 'robot');
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('«Борсук» знищений: кадр, клітинка в журналі, картка; підказка висадки — лише за бійця (EARS 12, 22)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const frames = await watchRobot(page);
  // сід 4: робот їде в (4, 4), демони б'ють спершу його (перебір по ядру)
  const sc = probeScene(4);
  const s = await deploy(page, sc);
  await walk(page, sc, 'robot', { x: 4, y: 4 });
  await endTurn(page, sc);
  const hurt = (id: string): boolean => unit(s, id).hp < unit(s, id).maxHp;
  expect(hurt('robot') && robotOf(s).alive, 'передумова: робота поранено, бійців — ні').toBe(true);
  expect(s.units.filter((u) => u.side === 'player' && !u.robot).some((u) => hurt(u.id))).toBe(false);
  await expect.poll(async () => (await lines()).some((l) => l.includes('Борсук'))).toBe(true);
  // підказка — запис журналу з міткою часу поруч, тож шукаємо весь рядок списку
  const hint = page.locator('#log li', { hasText: 'Підказка: оперативника можна евакуювати' });
  await expect(hint, 'поранення робота підказки не дає').toHaveCount(0);
  await endTurn(page, sc);
  expect(robotOf(s).alive, 'передумова: робота знищено').toBe(false);
  const { x, y } = robotOf(s).pos;
  await expect.poll(async () => (await lines()).filter((l) => l === `⛭ «Борсука» знищено в (${x}, ${y})`)).toHaveLength(1);
  await expect(page.locator('#bturn')).toContainText('✝ «Борсука» знищено');
  await expect(card(page, 'robot')).toHaveAttribute('aria-label', /^Борсук: знищено$/);
  await expect.poll(frames, { message: 'кадр знищеного' }).toContain('файл знищений');
  await expect(hint, 'і смерть робота — теж').toHaveCount(0);
  await endTurn(page, sc);
  expect(
    s.units.filter((u) => u.side === 'player' && !u.robot).some((u) => hurt(u.id)),
    'передумова: бійця поранено'
  ).toBe(true);
  await expect(hint, 'поранення бійця — дає').toHaveCount(1);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- вихід і підсумок бою --------------------------------------------------------------------------------------------

test('вихід робота й загону: «Борсук» уцілів і лежить на складі (EARS 11, 12, 17)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const sc = probeScene(4);
  const s = await deploy(page, sc);
  const zone = s.evacZone!;
  const [one, ...rest] = s.units.filter((u) => u.side === 'player' && !u.robot).map((u) => u.id) as [string, ...string[]];
  await evacuate(page, sc, one); // клітинка висадки звільняється для робота
  const free = zone.find((c) => c.x === 2 && c.y === 2)!;
  s.units = s.units.filter((u) => u.id !== one);
  await walk(page, sc, 'robot', free);
  await select(page, 'robot');
  await page.locator('#btn-evac').click();
  await expect.poll(async () => (await lines()).includes('⛭ «Борсук» вийшов із поля — вернеться на склад')).toBe(true);
  await expect(card(page, 'robot')).toHaveAttribute('aria-label', /^Борсук: евакуйовано$/);
  for (const id of rest) await evacuate(page, sc, id);
  await expect(page.locator('#evac-confirm'), 'робота на полі немає — застереження про нього немає').not.toContainText('Борсук');
  await page.locator('#btn-evac-yes').click();
  await expect(page.locator('#bresult .banner')).toContainText('ЕВАКУЙОВАНО');
  await expect(page.locator('#bresult .rrobot')).toContainText('«Борсук» уцілів — на складі');
  await expect(page.locator('#bresult .rrobot')).not.toHaveClass(/lose/);
  await leaveBattle(page);
  await expect.poll(() => stock(page)).toBe(1);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('останній боєць виходить, «Борсук» лишається: застереження, поразки немає, робота втрачено (EARS 9, 12, 17)', async ({ page }) => {
  const errors = watchErrors(page);
  const sc = probeScene(4);
  const s = await deploy(page, sc);
  for (const u of s.units.filter((u) => u.side === 'player' && !u.robot)) await evacuate(page, sc, u.id);
  await expect(page.locator('#evac-confirm')).toContainText('«Борсук» лишиться на полі — його буде втрачено.');
  await page.locator('#btn-evac-yes').click();
  await expect(page.locator('#bresult .banner')).toContainText('ЕВАКУЙОВАНО');
  await expect(page.locator('#bresult .rrobot.lose')).toContainText('«Борсука» втрачено');
  await leaveBattle(page);
  await expect.poll(() => stock(page)).toBe(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- смуга загону (#1432) ---------------------------------------------------------------------------------------------

// П'ятеро бійців (обидві «Тактичні мережі») і «Борсук»: у вузькому вікні, де п'ять карток ще в один ряд, шість — теж
test("п'ятеро й «Борсук» — шість карток загону в один ряд у вікнах 488–550 px (#1432)", async ({ page }) => {
  const errors = watchErrors(page);
  const p = createParty(4, 'норма');
  p.research.completed.push('tac-net-1', 'tac-net-2');
  p.workshop.store.robot = 1;
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  await page.setViewportSize({ width: 488, height: 900 });
  await openGeo(page, serializeParty(mirror.party));
  await openLoadout(page, `#op-probe-${mirror.targets()[0]!.id} button.mission`);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#bsquad .sq-card')).toHaveCount(6);
  for (const width of [488, 490, 520, 550]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.locator('#bsquad .sq-card').evaluateAll((c) => new Set(c.map((x) => x.getBoundingClientRect().top)).size), {
        message: `ряд у вікні ${width} px`,
      })
      .toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Авто» ----------------------------------------------------------------------------------------------------------

test.describe('«Авто» з «Борсуком»', () => {
  // без плавних анімацій авто-бій у рази коротший, а кроки ті самі
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  // сід 1: бот виграє на 3-му ході, робот уцілів; сід 9: виграє на 5-му, робота знищено (перебір по ядру)
  for (const [seed, fate] of [
    [1, 'stock'],
    [9, 'lost'],
  ] as const) {
    test(`«Авто» веде «Борсука»: перемога, робота ${fate === 'stock' ? 'вернуто на склад' : 'втрачено'} — як у ядрі (EARS 12, 17, 18)`, async ({
      page,
    }) => {
      const errors = watchErrors(page);
      const lines = await watchLog(page);
      const sc = probeScene(seed);
      const s = await deploy(page, sc);
      expect(sc.mirror.autoBattle(), 'передумова: бот виграє').toBe('перемога');
      expect(robotOf(s).alive, 'передумова: доля робота').toBe(fate === 'stock');
      await page.locator('#btn-auto-battle').click();
      await expect(page.locator('#bresult .banner')).toContainText('✓', { timeout: 150_000 });
      await expect(page.locator('#bctx-turn'), 'бій тієї самої довжини, що в ядрі').toContainText(`${s.turn} ·`);
      await expect(page.locator('#bresult .rrobot')).toContainText(fate === 'stock' ? '«Борсук» уцілів — на складі' : '«Борсука» втрачено');
      if (fate === 'lost') {
        const { x, y } = robotOf(s).pos;
        await expect.poll(async () => (await lines()).includes(`⛭ «Борсука» знищено в (${x}, ${y})`)).toBe(true);
      }
      sc.mirror.finish();
      expect(sc.mirror.party.workshop.store.robot).toBe(fate === 'stock' ? 1 : 0);
      await leaveBattle(page);
      await expect.poll(() => stock(page)).toBe(sc.mirror.party.workshop.store.robot);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  }
});
