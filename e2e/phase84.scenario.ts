// e2e/phase84.scenario.ts — гейти місії «Заслін» (Фаза 84, ADR-0371, ADR-0372; п84.6, Т.806).
// Кожен EARS — гейт тут чи в названому файлі, чи причина, чому його немає.
// ADR-0371:
// - 1 (вимкнений прапорець чи нижче порога — байт у байт) — cordon.test (incidentsTick, дозвіл не зсуває кидків) і party-bot:
//   на екрані не видно;
// - 2 (рівна частка, першим у парі, не другим; поріг загрози 15) — cordon.test; на екрані місія приходить із часом за
//   загрози 20 — «сейв v1.20.0»;
// - 3 (генератор у центрі, загін довкола, зона евакуації, ворогів немає) — «віха»: HP генератора, п'ятеро бійців, клітинки —
//   cordon.test;
// - 4, 5 (хвилі 3 + 2 + 3, склад, без пасток) — cordon.test; хвилю зі справжньої клітинки видно в «два ⚑»;
// - 6 (два ⚑ з «?», і в тумані, без розміру) — «два ⚑»; дальність пари й досяжність — cordon.test;
// - 7 (боєць чи «Жайвір» прибирає хибний, рядок журналу) — «два ⚑», «погляд бійця»;
// - 8 (пари немає чи немає невидимої клітинки) — cordon.test; на екрані «один ⚑» — «Шпилі» (правило ADR-0372);
// - 9 (хвиля зі справжньої, ⚑ зникають) — «два ⚑»; 10, 11 (розрив і «Жайвір», інші бої) — cordon.test: на полі клітинка
//   розриву від «Жайвора» не відрізняється; інші бої без знака «?» й лічильника — relay.scenario і «вікна» («Оборона»);
// - 12 (не відкриває справжній) — «два ⚑» (підказка на обох однакова) і дзеркало ядра; бот — cordon.test;
// - 13 (апарати кожному) — «віха»; 14: свої лишаються, хоч би що боєць пускав, — ««Авто»»; видані непущені зникають —
//   «евакуація»; склад не змінено — обидва;
// - 15 (перемога з нагородою на вибір) — три кнопки нагород у «віха», премія — ««Авто»»; 16 (поразка) — «поразка»;
//   евакуація = пропущений — «евакуація»;
// - 17 (бій завжди кінчається) — ««Авто»», «поразка»; усі райони — cordon.test;
// - 18 (детермінізм) — кожен тест із дзеркалом: сторінка й ядро Node дають той самий бій;
// - 19 (лічильник) — «два ⚑», «вікна»; в інших боях його немає — «вікна» («Оборона»);
// - 20 (тексти трьома мовами, сцена, значок, шкала) — «вікна», «значок», «віха»; підсумки перемоги й поразки — тут (uk),
//   en / de — i18n і cordon-p84-3.test;
// - 21 («Як грати» ≤ 736 px) — acceptance.scenario (uk), german.scenario (en, de); висоти вкладок — phase49, acceptance;
// - 22 (#1354) — «Кузня» і forge-need.test;
// - 23 (#1352) — «міна на пастці»; дня й ночі drawTraps не розрізняє: розмір пари в кадрі — cordon-p84-3.test;
// - 24 (віха, три стовпці) — «віха»; стовпці й прокрутка вікна «Сценарії» — phase48, acceptance;
// - 25 (бот і «Авто») — ««Авто»» і cordon.test (туман чесний);
// - 26 (сейв) — «сейв v1.20.0».
// ADR-0372: EARS 1 — «Шпилі» (і cordon.test: вибір найдальшої клітинки); 2, 3 — cordon.test (вибір клітинки); 4, 5 —
// «смуга»; стрибання смуги через її ширину (аудит PR #1368) тримає src/ui/battle.test.ts; 6 — «віха» (HP 25),
// склад хвиль — cordon.test; 7 — дзеркало.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DemoSteps } from '../src/core/ai-bot';
import {
  doubtfulRifts,
  isImpassable,
  launchMole,
  launchSkylark,
  pendingRiftSpots,
  sideSees,
  type GameState,
  type Unit,
  type Vec2,
} from '../src/core/combat';
import { incidentBonus } from '../src/core/economy';
import { WORLD_H, WORLD_W } from '../src/core/geo';
import { INCIDENT_WINDOW_MINUTES, type IncidentType } from '../src/core/incidents';
import { findPath, sideVisibleCells } from '../src/core/map';
import { ALIEN_SPAWN, MISSION_MAP_H, MISSION_MAP_W, reachable } from '../src/core/mission';
import { regionOf, type RegionId } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { scenarioSave } from '../src/core/scenarios';
import { equipItem, type ItemId } from '../src/core/workshop';
import { leaveBattle } from './leave-battle';
import { CoreMirror } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const BCELL = 48; // світова клітинка поля (src/ui/battle.ts)
const MOLE_PIC = readFileSync(new URL('../assets/mole.webp', import.meta.url)).toString('base64');
const RIFT_PIC = readFileSync(new URL('../assets/rift-trap.webp', import.meta.url)).toString('base64');

// Тексти ADR-0371 п. 44 літералами: зміна тексту валить гейт
const TEXT = {
  uk: {
    name: 'Заслін',
    goal: 'втримайте генератор 8 ходів, три хвилі',
    brief:
      '⚑ Заслін — генератор посеред мапи, демони йдуть трьома хвилями з країв. З двох ⚑ один хибний: «Жайвір» чи погляд бійця покаже справжній.',
    kit: '⛭ На цей бій кожен має «Крота» й «Жайвора» від місії; свої не витрачаються.',
    chip: '⚑ 1 / 3 · хід 1 / 8',
    chip2: '⚑ 1 / 3 · хід 2 / 8',
    twin: '⚑ Два розриви на краю мапи — один хибний',
    known: '⚑ Хибний розрив зник: хвиля вийде з іншого',
    doubt: 'Розрив? Один із двох хибний — гляньте бійцем чи «Жайвором».',
    help: 'Заслін — із загрози 15: генератор посеред мапи, три хвилі. З двох ⚑ один хибний — «Жайвір» покаже справжній.',
  },
  en: {
    name: 'Cordon',
    goal: 'hold the generator for 8 turns, three waves',
    brief:
      '⚑ Cordon — a generator mid-map; demons come in three waves from the edges. One of two ⚑ is false: a Skylark or a fighter’s sight shows the real one.',
    kit: '⛭ For this battle everyone carries a mission-issued Mole and Skylark; your own are not spent.',
    chip: '⚑ 1 / 3 · turn 1 / 8',
    chip2: '⚑ 1 / 3 · turn 2 / 8',
    twin: '⚑ Two rifts at the map edge — one is false',
    known: '⚑ The false rift is gone: the wave comes from the other',
    doubt: 'A rift? One of the two is false — look with a fighter or a Skylark.',
    help: 'Cordon — from threat 15: a generator mid-map, three waves. One of two ⚑ is false — a Skylark shows the real one.',
  },
  de: {
    name: 'Riegel',
    goal: 'den Generator 8 Züge lang halten, drei Wellen',
    brief:
      '⚑ Riegel — Generator in der Kartenmitte, Dämonen kommen in drei Wellen vom Rand. Eines von zwei ⚑ ist falsch: Lerche oder Blick eines Kämpfers zeigt das echte.',
    kit: '⛭ Für diesen Kampf trägt jeder Maulwurf und Lerche aus dem Einsatzbestand; eigene werden nicht verbraucht.',
    chip: '⚑ 1 / 3 · Zug 1 / 8',
    chip2: '⚑ 1 / 3 · Zug 2 / 8',
    twin: '⚑ Zwei Risse am Kartenrand — einer ist falsch',
    known: '⚑ Der falsche Riss ist weg: Die Welle kommt aus dem anderen',
    doubt: 'Ein Riss? Einer der beiden ist falsch — mit Kämpfer oder Lerche nachsehen.',
    help: 'Riegel — ab Bedrohung 15: Generator in der Mitte, drei Wellen. Eines von zwei ⚑ ist falsch — die Lerche zeigt das echte.',
  },
} as const satisfies Record<Lang, unknown>;

// --- сцени (перебір по ядру) -------------------------------------------------------------------------------------------

let milestoneSave: string | undefined;
// Віха «Заслін»: «Промзона», після першого ходу демонів ⚑ на (10, 0) і (0, 18), справжній — (10, 0)
const milestone = (): string => (milestoneSave ??= scenarioSave('cordon'));
const incidentOf = (save: string): string => {
  const p = deserializeParty(save);
  return p.campaign.incidents.list.find((i) => i.type === 'заслін' || i.type === 'оборона')!.id;
};
const withType = (save: string, type: IncidentType): string => {
  const p = deserializeParty(save);
  p.campaign.incidents.list.find((i) => i.type === 'заслін')!.type = type;
  return serializeParty(p);
};

// Нова партія з одним «Заслоном» у районі: сід місії — від id інциденту й хвилини запуску (minute)
function custom(region: RegionId, minute: number, kits: readonly (readonly ItemId[])[] = []): string {
  const p: Party = createParty(4, 'норма');
  kits.forEach((ids, i) =>
    ids.forEach((id) => {
      p.workshop.store[id] += 1;
      equipItem(p.workshop, p.roster.soldiers[i]!, id);
    })
  );
  p.geo.minute += minute;
  const cells = Array.from({ length: WORLD_W * WORLD_H }, (_, i) => ({ x: i % WORLD_W, y: Math.floor(i / WORLD_W) }));
  const pos = cells.find((c) => regionOf(c) === region)!;
  const at = p.geo.minute;
  p.campaign.incidents.list = [{ id: 'incident1', type: 'заслін', region, pos, spawnedAt: at, expiresAt: at + INCIDENT_WINDOW_MINUTES }];
  p.campaign.incidents.nextId = 2;
  p.campaign.threat = 20;
  return serializeParty(p);
}

function mirrorOf(save: string): CoreMirror {
  const m = new CoreMirror(0, 'норма', deserializeParty(save));
  m.launchIncident(incidentOf(save));
  return m;
}

// --- сторінка ----------------------------------------------------------------------------------------------------------

async function openStart(page: Page, save: string, lang: Lang, full = false): Promise<void> {
  await page.addInitScript(
    ([s, f]) => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.sound', '0');
      if (f === '0') {
        localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703: гейти звичайного вигляду
        localStorage.setItem('rubezh.settings.fullBattle', '0');
      }
      if (localStorage.getItem('rubezh.save.1') === null) localStorage.setItem('rubezh.save.1', s!);
    },
    [save, full ? '1' : '0'] as const
  );
  await page.goto(`./?lang=${lang}`);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
}

async function toGeo(page: Page): Promise<void> {
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
}

async function deploy(page: Page, save: string): Promise<void> {
  await page.locator('#btn-incident-' + incidentOf(save)).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
}

const unitOf = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
const card = (page: Page, id: string) => page.locator(`#bsquad .sq-card[data-unit="${id}"]`);
const select = (page: Page, id: string): Promise<void> => card(page, id).click();
const center = async (page: Page, c: Vec2): Promise<{ x: number; y: number }> => {
  const box = (await page.locator('#battle').boundingBox())!;
  return { x: ((c.x + 0.5) * box.width) / MISSION_MAP_W, y: ((c.y + 0.5) * box.height) / MISSION_MAP_H };
};
const tapCell = async (page: Page, c: Vec2): Promise<void> => {
  await page.locator('#battle').scrollIntoViewIfNeeded();
  await page.locator('#battle').click({ position: await center(page, c) });
};
const hoverCell = async (page: Page, c: Vec2): Promise<void> => {
  await page.locator('#battle').scrollIntoViewIfNeeded();
  await page.locator('#battle').hover({ position: await center(page, c) });
};
// Підказка наведення: поки грає анімація, поле мовчить (Т.121), тож наводимо, доки вона не відповість
async function hovering(page: Page, c: Vec2, expected: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await hoverCell(page, { x: c.x, y: c.y === 0 ? 1 : c.y - 1 });
    await hoverCell(page, c);
    await expected();
  }).toPass({ timeout: 20_000 });
}
// Перший тап по клітинці: поки грає анімація, клітинка мовчить (Т.121), тож тапаємо, доки підказка не відповість
async function firstTap(page: Page, c: Vec2, answer: RegExp): Promise<void> {
  await expect(async () => {
    await tapCell(page, c);
    await expect(page.locator('#binfo')).toContainText(answer, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
}
const CONFIRM = /^Повторний тап у цю клітинку/;
async function expectCard(page: Page, s: GameState, id: string): Promise<void> {
  const { hp, maxHp, ap, alive } = unitOf(s, id);
  // максимум AP на картці — з надбавками (стимулятор), тож звіряється лише поточний
  const want = alive ? new RegExp(`: HP ${hp}/${maxHp} · AP ${ap}/`) : /: загин/;
  await expect(card(page, id)).toHaveAttribute('aria-label', want);
}
const expectSquad = async (page: Page, s: GameState): Promise<void> => {
  for (const u of s.units.filter((x) => x.side === 'player' && !x.objective)) await expectCard(page, s, u.id);
};
async function endTurnBoth(page: Page, m: CoreMirror): Promise<void> {
  await page.locator('#btn-end').click();
  m.endPlayerTurn();
  await page.keyboard.press('Space'); // пропуск кадрів ходу демонів
  await expect(page.locator('#bctx-turn')).toContainText(`${m.state.turn} ·`, { timeout: 60_000 });
  await expect(page.locator('#btn-end')).toBeEnabled({ timeout: 30_000 });
}
async function walkBoth(page: Page, m: CoreMirror, id: string, to: Vec2): Promise<void> {
  const path = findPath(m.state, unitOf(m.state, id).pos, to, undefined, sideVisibleCells(m.state, 'player'))!;
  await select(page, id);
  await firstTap(page, to, /Шлях: \d+ AP — /);
  await tapCell(page, to);
  m.move(unitOf(m.state, id), { cell: to, path, cost: path.length });
  await expectCard(page, m.state, id);
}
async function deviceBoth(page: Page, m: CoreMirror, id: string, button: '#btn-mole' | '#btn-skylark', to: Vec2): Promise<void> {
  await select(page, id);
  await page.locator('#btn-tactics').click();
  await page.locator(button).click();
  await firstTap(page, to, CONFIRM);
  await tapCell(page, to);
  if (button === '#btn-mole') launchMole(m.state, id, to);
  else launchSkylark(m.state, id, to);
  await expectCard(page, m.state, id);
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
const logged = async (lines: () => Promise<string[]>, text: string): Promise<boolean> => (await lines()).some((l) => l.includes(text));

// ⚑ і знаки «?» останнього кадру поля: прапорець і «?» малюються у світових координатах клітинки (drawRiftMarker)
interface Flags {
  flags: string[];
  doubts: string[];
}
async function watchFlags(page: Page): Promise<() => Promise<Flags>> {
  await page.addInitScript((cell) => {
    const w = window as unknown as { rifts: { flags: Set<string>; doubts: Set<string> } };
    w.rifts = { flags: new Set(), doubts: new Set() };
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, moveTo, fillText } = proto;
    const at = (x: number, y: number, ox: number, oy: number): string | null => {
      const c = [(x - cell * ox) / cell, (y - cell * oy) / cell];
      return c.every((v) => Math.abs(v - Math.round(v)) < 1e-6) ? `${Math.round(c[0]!)},${Math.round(c[1]!)}` : null;
    };
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) {
        w.rifts.flags.clear();
        w.rifts.doubts.clear();
      }
      clearRect.apply(this, a);
    };
    proto.moveTo = function (this: CanvasRenderingContext2D, x: number, y: number): void {
      const k = this.canvas.id === 'battle' && this.strokeStyle === '#ffffff' ? at(x, y, 0.38, 0.78) : null;
      if (k !== null) w.rifts.flags.add(k);
      moveTo.call(this, x, y);
    };
    proto.fillText = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof fillText>): void {
      const k = this.canvas.id === 'battle' && a[0] === '?' ? at(a[1], a[2], 0.74, 0.7) : null;
      if (k !== null) w.rifts.doubts.add(k);
      fillText.apply(this, a);
    };
  }, BCELL);
  return () =>
    page.evaluate(() => {
      const r = (window as unknown as { rifts: { flags: Set<string>; doubts: Set<string> } }).rifts;
      return { flags: [...r.flags].sort(), doubts: [...r.doubts].sort() };
    });
}
const keys = (cells: readonly Vec2[]): string[] => cells.map((c) => `${c.x},${c.y}`).sort();
// Що ядро велить малювати: ⚑ і які з них зі знаком «?»
const riftsOf = (s: GameState): Flags => ({ flags: keys(pendingRiftSpots(s, 'player')), doubts: keys(doubtfulRifts(s)) });

test.use({ viewport: { width: 1366, height: 768 } });

// --- віха (EARS 3, 13, 20, 24; ADR-0372 EARS 6) ------------------------------------------------------------------------

test('віха «Заслін» відкриває саме цей бій: «Операції», вікно висадки, генератор HP 25, апарати кожному', async ({ page }) => {
  const errors = watchErrors(page);
  await openStart(page, milestone(), 'uk');
  await page.evaluate(() => localStorage.removeItem('rubezh.save.1'));
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="cordon"]').click();
  await expect(page.locator('#geo')).toBeVisible({ timeout: 60_000 });
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  const id = incidentOf(milestone());
  const row = page.locator('#incident-' + id);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toContainText(TEXT.uk.name);
  await expect(row).toContainText(TEXT.uk.goal);
  await expect(row.locator('button[id^="btn-incident-"]'), 'нагорода на вибір').toHaveCount(3);
  await page.locator('#btn-incident-' + id).click();
  const scene = page.locator('#loadout-dialog .lo-scene img');
  await expect(scene).toHaveCount(1);
  expect(await scene.getAttribute('src'), 'своя сцена п84.5').toContain('inc-cordon');
  await expect.poll(() => scene.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await expect(page.locator('#loadout-dialog .lo-kit')).toHaveText(TEXT.uk.kit);
  await expect(page.locator('.lo-brief .lo-danger')).toHaveAttribute('data-level', '2');
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();

  const m = mirrorOf(milestone());
  const squad = m.state.units.filter((u) => u.side === 'player' && !u.objective);
  expect(
    m.state.units.filter((u) => u.side === 'alien'),
    'передумова: ворогів на старті немає'
  ).toEqual([]);
  await expect(page.locator('#bsquad .sq-card[data-unit]')).toHaveCount(squad.length);
  await expect(page.locator('#bctx-relay')).toHaveText(TEXT.uk.chip);
  await expect(page.locator('#log')).toContainText(TEXT.uk.brief);
  await expect(page.locator('#log')).toContainText(TEXT.uk.kit);
  const gen = m.state.units.find((u) => u.objective)!;
  expect([gen.pos.x, gen.pos.y], 'передумова: генератор посередині').toEqual([10, 10]);
  await select(page, squad[0]!.id);
  await tapCell(page, gen.pos); // підказка генератора (`in.generator`, ADR-0371 п. 45)
  await expect(page.locator('#binfo')).toContainText('HP 25/25');
  for (const u of squad) {
    await select(page, u.id);
    await page.locator('#btn-tactics').click();
    await expect(page.locator('#btn-mole'), u.id + ': «Кріт»').toBeEnabled();
    await expect(page.locator('#btn-skylark'), u.id + ': «Жайвір»').toBeEnabled();
    await page.locator('#btn-tactics').click();
  }
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- два ⚑, «Жайвір», хвиля, «Кріт» (EARS 6, 7, 9, 12, 19) -------------------------------------------------------------

test.describe('«менше руху»', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('два ⚑ з «?», «Жайвір» прибирає хибний, хвиля з справжнього, «Кріт» під нею', async ({ page }) => {
    const errors = watchErrors(page);
    const lines = await watchLog(page);
    const flags = await watchFlags(page);
    const save = milestone();
    await openStart(page, save, 'uk');
    await toGeo(page);
    await deploy(page, save);
    const m = mirrorOf(save);
    const s = m.state;
    expect((await flags()).flags, 'до попередження ⚑ немає').toEqual([]);

    await endTurnBoth(page, m);
    const pair = riftsOf(s);
    expect(pair.doubts.length, 'передумова: пара').toBe(2);
    await expect.poll(flags).toEqual(pair);
    await expect.poll(() => logged(lines, TEXT.uk.twin)).toBe(true);
    await expect(page.locator('#bctx-relay')).toHaveText(TEXT.uk.chip2);
    await select(page, 's16'); // підказка наведення — лише з вибраним бійцем
    for (const c of doubtfulRifts(s)) {
      expect(sideSees(s, 'player', c), 'передумова: ⚑ у тумані').toBe(false);
      // обидві — та сама підказка: вона не каже, який справжній
      await hovering(page, c, () => expect(page.locator('#binfo')).toHaveText(TEXT.uk.doubt, { timeout: 500 }));
    }

    await deviceBoth(page, m, 's16', '#btn-skylark', { x: 6, y: 0 });
    expect(doubtfulRifts(s), 'передумова: апарат розрізнив пару').toEqual([]);
    await expect.poll(flags).toEqual(riftsOf(s));
    expect((await flags()).flags, 'хвиля з чотирьох, хибний ⚑ зник').toEqual(['10,0', '11,0', '8,0', '9,0']);
    await expect.poll(() => logged(lines, TEXT.uk.known)).toBe(true);
    await hoverCell(page, { x: 10, y: 1 });
    await hoverCell(page, { x: 10, y: 0 });
    await expect(page.locator('#binfo'), 'справжній — без підказки про «?»').not.toContainText('Один із двох');

    await deviceBoth(page, m, 's16', '#btn-mole', { x: 11, y: 7 });
    await endTurnBoth(page, m);
    const wave = s.log.flatMap((e) => (e.type === 'reinforce' ? [e.pos] : []));
    expect(keys(wave), 'передумова: хвиля — зі справжнього ⚑').toEqual(['10,0', '11,0', '8,0', '9,0']);
    const boom = s.log.find((e) => e.type === 'grenade' && e.mine);
    expect(boom?.type === 'grenade' && boom.hits.length > 0, 'передумова: «Кріт» спрацював під ворогом').toBe(true);
    await expect.poll(async () => (await lines()).filter((l) => l.includes('«Кріт» вибухає в (11, 7)'))).toHaveLength(1);
    await expect.poll(flags, { message: '⚑ хвилі зникли з її появою' }).toEqual({ flags: [], doubts: [] });
    await expect(page.locator('#bctx-relay')).toHaveText('⚑ 2 / 3 · хід 3 / 8');
    await expectSquad(page, s);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

test('погляд бійця: крок — хибний ⚑ зник, рядок журналу, справжній без «?»', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const flags = await watchFlags(page);
  const save = milestone();
  await openStart(page, save, 'uk');
  await toGeo(page);
  await deploy(page, save);
  const m = mirrorOf(save);
  await endTurnBoth(page, m);
  await expect.poll(flags).toEqual(riftsOf(m.state));
  await walkBoth(page, m, 's18', { x: 12, y: 13 });
  expect(doubtfulRifts(m.state), 'передумова: боєць розрізнив пару').toEqual([]);
  await expect.poll(flags).toEqual(riftsOf(m.state));
  expect((await flags()).doubts).toEqual([]);
  await expect.poll(() => logged(lines, TEXT.uk.known)).toBe(true);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Шпилі»: загін бачить увесь край (ADR-0372 EARS 1) -----------------------------------------------------------------

test('«Шпилі» вдень: видно весь край — ⚑ без «?» і чинний рядок попередження', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const flags = await watchFlags(page);
  const save = custom('north', 6);
  await openStart(page, save, 'uk');
  await toGeo(page);
  await deploy(page, save);
  const m = mirrorOf(save);
  await endTurnBoth(page, m);
  const s = m.state;
  const edge: Vec2[] = [];
  for (let i = 0; i < MISSION_MAP_W; i++)
    edge.push({ x: i, y: 0 }, { x: i, y: MISSION_MAP_H - 1 }, { x: 0, y: i }, { x: MISSION_MAP_W - 1, y: i });
  const from = s.enemyZone?.[0] ?? ALIEN_SPAWN[0]!;
  expect(
    edge.filter((c) => !isImpassable(s.map, c) && reachable(s.map, from, [c]) && !sideSees(s, 'player', c)),
    'передумова: невидимої досяжної клітинки краю немає'
  ).toEqual([]);
  const want = riftsOf(s);
  expect(want.doubts, 'передумова: пари немає').toEqual([]);
  expect(want.flags.length, 'передумова: ⚑ є').toBeGreaterThan(0);
  await expect.poll(flags).toEqual(want);
  await expect.poll(() => logged(lines, '⚑ Розрив на краю мапи: підкріплення наступного ходу')).toBe(true);
  expect(await logged(lines, TEXT.uk.twin)).toBe(false);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- смуга «ХІД ДЕМОНІВ» над ⚑ (#1365; ADR-0372 EARS 4, 5) -------------------------------------------------------------

// Прямокутники клітинок ⚑ і смуги, вікно координат
async function plateAndFlags(page: Page, cells: readonly Vec2[]) {
  const [field, plate] = [(await page.locator('#battle').boundingBox())!, (await page.locator('#bturn').boundingBox())!];
  const k = field.width / MISSION_MAP_W;
  const rects = cells.map((c) => ({ x: field.x + c.x * k, y: field.y + c.y * k, w: k, h: k }));
  const covered = rects.filter(
    (r) => r.x < plate.x + plate.width && r.x + r.w > plate.x && r.y < plate.y + plate.height && r.y + r.h > plate.y
  );
  return { field, plate, covered: covered.length, k };
}

for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 390, height: 844, touch: true },
]) {
  test.describe(`смуга — ${win.width} × ${win.height}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch });

    for (const [name, minute, corner] of [
      ['⚑ у кутку (0, 0)', 19, true],
      ['⚑ унизу й по боках', 4, false],
    ] as const)
      test(`${name}: смуга ${corner ? 'не закриває ⚑ і не стрибає' : 'лишається в кутку'}`, async ({ page }) => {
        const errors = watchErrors(page);
        const save = custom('west', minute);
        await openStart(page, save, 'uk');
        await toGeo(page);
        await deploy(page, save);
        // усі місця смуги від натискання «Кінець ходу»: на цій сцені вона стає на місце раз (стрибання через ширину —
        // battle.test)
        await page.evaluate(() => {
          const w = window as unknown as { places: string[] };
          w.places = [];
          const box = document.getElementById('bturn')!;
          new MutationObserver(() => {
            const p = box.style.left + ' ' + box.style.top;
            if (p !== ' ' && w.places.at(-1) !== p) w.places.push(p);
          }).observe(box, { attributes: true, attributeFilter: ['style'] });
        });
        const m = mirrorOf(save);
        await page.locator('#btn-end').click();
        m.endPlayerTurn();
        await expect(page.locator('#bturn')).toHaveClass('done', { timeout: 120_000 });
        const cells = pendingRiftSpots(m.state, 'player');
        expect(
          cells.some((c) => c.x <= 1 && c.y <= 1),
          'передумова: ⚑ у кутку'
        ).toBe(corner);
        await page.waitForTimeout(600);
        // і після перемальовок кадру (наведення на поле) місце те саме
        if (!win.touch)
          for (const c of [
            { x: 10, y: 10 },
            { x: 12, y: 12 },
            { x: 10, y: 10 },
          ])
            await hoverCell(page, c);
        const r = await plateAndFlags(page, cells);
        if (corner) {
          expect(r.covered, 'смуга не закриває жодного ⚑').toBe(0);
          expect(r.plate.x - r.field.x, 'нижче й правіше кутка мапи').toBeGreaterThanOrEqual(r.k - 1);
          expect(r.plate.y - r.field.y).toBeGreaterThanOrEqual(r.k - 1);
          expect(r.plate.x + r.plate.width, 'не доходить до правого стовпця').toBeLessThanOrEqual(r.field.x + r.field.width - r.k + 1);
        } else {
          expect(r.plate.x - r.field.x, 'у кутку').toBeLessThanOrEqual(12);
          expect(r.plate.y - r.field.y).toBeLessThanOrEqual(12);
        }
        const places = await page.evaluate(() => (window as unknown as { places: string[] }).places);
        expect(places, 'місця смуги: ' + places.join(' → ')).toHaveLength(1);
        expect(errors, errors.join(' | ')).toEqual([]);
      });
  });
}

// --- поразка й перемога (EARS 14–17, 25) --------------------------------------------------------------------------------

test('поразка: загін стоїть — «ІНЦИДЕНТ ПРОВАЛЕНО», інцидент зник', async ({ page }) => {
  test.setTimeout(360_000);
  const errors = watchErrors(page);
  const save = milestone();
  await openStart(page, save, 'uk');
  await toGeo(page);
  await deploy(page, save);
  const m = mirrorOf(save);
  while (m.outcome() === 'триває') {
    await page.locator('#btn-end').click();
    m.endPlayerTurn();
    await page.keyboard.press('Space');
    if (m.outcome() === 'триває') await expect(page.locator('#btn-end')).toBeEnabled({ timeout: 60_000 });
  }
  expect(m.outcome(), 'передумова: без дій — поразка').toBe('поразка');
  await expect(page.locator('#bresult .banner')).toContainText('ІНЦИДЕНТ ПРОВАЛЕНО', { timeout: 60_000 });
  await leaveBattle(page);
  await expect(page.locator('#incident-' + incidentOf(save))).toHaveCount(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// Евакуація на першому ході: апарати від місії ніхто не пускав — після бою їх немає ні в кого, свої — на місці
test('евакуація: непущені видані апарати зникають, свої лишаються, інцидент пропущено', async ({ page }) => {
  const errors = watchErrors(page);
  // у s2 — запис спорядження без апаратів: лише такий запис міг би «зловити» виданий
  const save = custom('west', 13, [['mole', 'skylark'], ['armor']]);
  await openStart(page, save, 'uk');
  await toGeo(page);
  await deploy(page, save);
  const m = mirrorOf(save);
  const squad = m.state.units.filter((u) => u.side === 'player' && !u.objective);
  for (const u of squad) expect([m.state.items![u.id]!.mole, m.state.items![u.id]!.skylark], 'передумова: видано').toEqual([true, true]);
  for (const u of squad) {
    await select(page, u.id);
    await page.locator('#btn-evac').click();
  }
  await page.locator('#btn-evac-yes').click();
  await expect(page.locator('#bresult')).toContainText('ЗАГІН ЕВАКУЙОВАНО');
  await leaveBattle(page);
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('rubezh.save.auto') ?? 'null') as { state: Party } | null);
  await expect.poll(async () => (await read())?.state.campaign.incidents.list.length).toBe(0);
  const after = (await read())!.state.workshop;
  expect(after.equipped['s1'], 'свої апарати').toMatchObject({ mole: true, skylark: true });
  expect(after.equipped['s2']?.armor, 'передумова: запис s2 лишився').toBe(true);
  for (const id of ['s2', 's3']) {
    expect(after.equipped[id]?.mole ?? false, id + ': виданий «Кріт»').toBe(false);
    expect(after.equipped[id]?.skylark ?? false, id + ': виданий «Жайвір»').toBe(false);
  }
  const before = deserializeParty(save).workshop;
  expect([after.store.mole, after.store.skylark], 'склад «Кузні»').toEqual([before.store.mole, before.store.skylark]);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// Свої «Крота» й «Жайвора» має лише s1 — інші йдуть із виданими місією
const OWN: readonly (readonly ItemId[])[] = [['mole', 'skylark']];
const WIN = () => custom('west', 13, OWN); // перебір по ядру: «Авто» виграє, s1 живий і пускає свої апарати

test.describe('«Авто», «менше руху»', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('«Авто» виграє «Заслін» апаратами; премія нарахована, свої «Кріт» і «Жайвір» лишаються, склад не змінено', async ({ page }) => {
    test.setTimeout(360_000);
    const errors = watchErrors(page);
    const lines = await watchLog(page);
    const save = WIN();
    const m = mirrorOf(save);
    const steps = new DemoSteps();
    while (m.outcome() === 'триває' && !steps.step(m.state).over);
    expect(m.outcome(), 'передумова: бот виграє').toBe('перемога');
    const events = m.state.log.map((e) => e.type);
    expect(events.filter((t) => t === 'mole' || t === 'skylark').length, 'передумова: бот пускає апарати').toBeGreaterThan(1);

    await openStart(page, save, 'uk');
    await toGeo(page);
    await deploy(page, save);
    await page.locator('#btn-auto-battle').click();
    await expect(page.locator('#bresult .banner')).toContainText('ЗАСЛІН ВИСТОЯВ ✓', { timeout: 300_000 });
    for (const text of ['пускає «Крота»', 'запускає «Жайвора»']) expect(await logged(lines, text), text).toBe(true);
    await leaveBattle(page);
    const before = deserializeParty(save).workshop;
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('rubezh.save.auto') ?? 'null') as { state: Party } | null);
    await expect.poll(async () => (await read())?.state.campaign.incidents.list.length).toBe(0);
    const state = (await read())!.state;
    expect(state.econ.log, 'премія за перемогу').toContainEqual({ type: 'incident_bonus', amount: incidentBonus('норма') });
    const after = state.workshop;
    expect(after.equipped['s1']?.mole, 'свій «Кріт» лишився').toBe(true);
    expect(after.equipped['s1']?.skylark, 'свій «Жайвір» лишився').toBe(true);
    expect([after.store.mole, after.store.skylark], 'склад «Кузні»').toEqual([before.store.mole, before.store.skylark]);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// --- вікна п84.1 трьома мовами (EARS 19, 20; без нової прокрутки) -------------------------------------------------------

const P841 = [
  { width: 1194, height: 834, touch: true, mobile: false, lines: 1 },
  { width: 1366, height: 768, touch: false, mobile: false, lines: 1 },
  { width: 834, height: 1194, touch: true, mobile: false, lines: 1 },
  { width: 440, height: 956, touch: true, mobile: true, lines: 1 },
  { width: 956, height: 440, touch: true, mobile: true, lines: 1 },
  // 320 × 568 — два рядки, як на аркуші `p84-1/sheet-5-counter.jpg`, що бачив власник; речення ADR-0371 п. 37 «один» з ним
  // не сходиться (#1370)
  { width: 320, height: 568, touch: true, mobile: true, lines: 2 },
  { width: 360, height: 640, touch: true, mobile: true, lines: 2 },
  { width: 375, height: 667, touch: true, mobile: true, lines: 2 },
] as const;

// Елемент — у межах вікна по ширині, без горизонтальної прокрутки сторінки й без обрізаного тексту; повертає число рядків
async function expectInside(page: Page, sel: string, what: string): Promise<number> {
  const g = await page.evaluate((q) => {
    const d = document.documentElement;
    const e = document.querySelector<HTMLElement>(q)!;
    const r = e.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(e);
    return {
      wide: Math.max(0, d.scrollWidth - d.clientWidth),
      lines: new Set([...range.getClientRects()].map((c) => Math.round(c.top))).size,
      cut: e.scrollWidth - e.clientWidth,
      left: r.left,
      right: r.right,
    };
  }, sel);
  const width = page.viewportSize()!.width;
  expect(g.wide, what + ': без горизонтальної прокрутки').toBe(0);
  expect(g.left, what + ': лівий край').toBeGreaterThanOrEqual(0);
  expect(g.right, what + ': правий край').toBeLessThanOrEqual(width + 0.5);
  expect(g.cut, what + ': текст не обрізано').toBeLessThanOrEqual(1);
  return g.lines;
}

// Скільки всього гортають блоки вікна висадки (без прихованих рядків для читача з екрана)
const dialogScroll = (page: Page): Promise<number> =>
  page
    .locator('#loadout-dialog')
    .evaluate((d) =>
      [d, ...d.querySelectorAll<HTMLElement>('*')]
        .filter((x) => !x.classList.contains('sr-only') && ['auto', 'scroll'].includes(getComputedStyle(x).overflowY))
        .reduce((sum, x) => sum + Math.max(0, x.scrollHeight - x.clientHeight - 1), 0)
    );

// Місце поля, панелі дій і «Кінця ходу»: на весь екран сторінка не гортається, тож зсув видно лише тут
const battlePlaces = (page: Page): Promise<number[][]> =>
  page.evaluate(() =>
    ['#battle', '#btoolbar', '#btn-end'].map((sel) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round);
    })
  );

// Плашка лічильника — у вікні й не на сусідах: плашках контексту, смузі загону й панелі дій
async function expectChipClear(page: Page, likeTurn: boolean): Promise<void> {
  const bad = await page.locator('#bctx-relay').evaluate((chip, tall) => {
    const a = chip.getBoundingClientRect();
    const out: string[] = [];
    if (a.top < -0.5 || a.bottom > window.innerHeight + 0.5) out.push('за вікном');
    // ADR-0371 п. 37: один рядок чи два — «як плашка ходу поруч» (320 px — два, #1370)
    if (tall && a.height > document.getElementById('bctx-move')!.getBoundingClientRect().height + 1) out.push('вища за плашку ходу');
    const near = [...chip.parentElement!.children, document.getElementById('bsquad')!, document.getElementById('btoolbar')!];
    for (const el of near) {
      const b = el.getBoundingClientRect();
      if (el === chip || el.contains(chip) || b.width === 0 || b.height === 0) continue;
      if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5)
        out.push(el.id || el.className);
    }
    return out;
  }, likeTurn);
  expect(bad, 'лічильник на сусідах').toEqual([]);
}

// Смуга брифінгу: назва, рядок апаратів і ромби небезпеки — у межах смуги (рядок не виштовхує назву), текст рядка не
// заходить на ромби
async function expectCaption(page: Page): Promise<void> {
  const bad = await page.locator('#loadout-dialog .lo-brief').evaluate((brief) => {
    const box = brief.getBoundingClientRect();
    const out: string[] = [];
    for (const sel of ['.lo-cap > b', '.lo-kit', '.lo-danger']) {
      const r = brief.querySelector(sel)!.getBoundingClientRect();
      if (r.height === 0 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 || r.left < box.left - 0.5 || r.right > box.right + 0.5)
        out.push(`${sel}: за смугою`);
    }
    const danger = brief.querySelector('.lo-danger')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(brief.querySelector('.lo-kit')!);
    for (const t of range.getClientRects())
      if (t.right > danger.left && t.left < danger.right && t.bottom > danger.top && t.top < danger.bottom) out.push('.lo-kit: на ромбах');
    return out;
  });
  expect(bad).toEqual([]);
}

for (const lang of LANGS)
  for (const win of P841) {
    test(`вікна: «Як грати», висадка, бій і два ⚑ — ${win.width} × ${win.height}, ${lang}`, async ({ browser }) => {
      const L = TEXT[lang];
      const scroll: Record<string, number> = {};
      const places: Record<string, number[][][]> = {};
      // та сама партія «Обороною» — мірка: «Заслін» не гортається більше
      for (const type of ['оборона', 'заслін'] as const) {
        const context = await browser.newContext({
          viewport: { width: win.width, height: win.height },
          hasTouch: win.touch,
          isMobile: win.mobile,
          reducedMotion: 'reduce',
        });
        const page = await context.newPage();
        const errors = watchErrors(page);
        const lines = await watchLog(page);
        const save = type === 'заслін' ? milestone() : withType(milestone(), 'оборона');
        // типовий вигляд бою (на малих телефонах — на весь екран, ADR-0365)
        await openStart(page, save, lang, true);
        if (type === 'заслін') {
          await page.locator('#btn-start-help').click();
          await page.locator('#btn-help-tab-foes').click();
          const li = page.locator('#help-foes li', { hasText: L.help });
          await expect(li).toHaveCount(1);
          await expect(li.locator('.help-scene')).toHaveAttribute('data-scene', 'inc-cordon');
          await page.locator('#btn-help-close').click();
        }
        await toGeo(page);
        const row = page.locator('#incident-' + incidentOf(save));
        await row.scrollIntoViewIfNeeded();
        if (type === 'заслін') {
          await expect(row).toContainText(L.name);
          await expect(row).toContainText(L.goal);
        }
        await page.locator('#btn-incident-' + incidentOf(save)).click();
        const dialog = page.locator('#loadout-dialog');
        await expect(dialog).toBeVisible();
        if (type === 'заслін') {
          await expect(dialog.locator('.lo-kit')).toHaveText(L.kit);
          await expectInside(page, '#loadout-dialog .lo-kit', 'рядок апаратів');
          await expectCaption(page);
        }
        scroll[type + ' висадка'] = await dialogScroll(page);
        await page.locator('#btn-deploy').click();
        await expect(page.locator('#battle-panel')).toBeVisible();
        const chip = page.locator('#bctx-relay');
        if (type === 'заслін') {
          await expect(chip).toHaveText(L.chip);
          expect(await expectInside(page, '#bctx-relay', 'лічильник'), 'рядків лічильника (ADR-0371 п. 37)').toBe(win.lines);
          await expectChipClear(page, win.width !== 320);
          await expect.poll(() => logged(lines, L.brief)).toBe(true);
          await expect.poll(() => logged(lines, L.kit)).toBe(true);
        } else await expect(chip).toBeHidden();
        places[type] = [await battlePlaces(page)];
        await page.locator('#btn-end').click();
        await page.keyboard.press('Space');
        await expect(page.locator('#btn-end')).toBeEnabled({ timeout: 60_000 });
        if (type === 'заслін') {
          await expect(chip).toHaveText(L.chip2);
          await expect.poll(() => logged(lines, L.twin)).toBe(true);
          await expectInside(page, '#bctx-relay', 'лічильник на 2-му ході');
          await expectChipClear(page, win.width !== 320);
        }
        places[type]!.push(await battlePlaces(page));
        scroll[type + ' бій'] = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
        expect(errors, errors.join(' | ')).toEqual([]);
        await context.close();
      }
      // 440 px англійською: «turn 1 / 8» не вміщується в рядок плашок, плашка стає власним рядком, і все під нею нижче на
      // його висоту (прокрутки це не додає); в інших вікнах місця ті самі, що в «Обороні»
      const row = win.width === 440 && lang === 'en' ? 31 : 0;
      expect(places['заслін'], 'поле, панель дій і «Кінець ходу» — там, де в «Обороні»').toEqual(
        places['оборона']!.map((turn) => turn.map(([x, y, w, h]) => [x, y! + row, w, h]))
      );
      expect(scroll['заслін бій'], `прокрутка бою: ${JSON.stringify(scroll)}`).toBeLessThanOrEqual(scroll['оборона бій']!);
      expect(scroll['заслін висадка'], `прокрутка висадки: ${JSON.stringify(scroll)}`).toBeLessThanOrEqual(scroll['оборона висадка']!);
    });
  }

// --- значок на геосцені (EARS 20; ADR-0371 п. 39) -----------------------------------------------------------------------

test('значок на геосцені: кістяний ромб із міною; в «Оборони» цього кольору немає', async ({ browser }) => {
  // пікселі кольору в усій клітинці інциденту й у її середині (чверть боку) — там лише міна
  const count = async (type: IncidentType): Promise<number[]> => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const save = type === 'заслін' ? milestone() : withType(milestone(), type);
    await openStart(page, save, 'uk');
    await toGeo(page);
    const pos = deserializeParty(save).campaign.incidents.list[0]!.pos;
    await page.waitForTimeout(500);
    const hits = await page.locator('#geo').evaluate(
      (cv: HTMLCanvasElement, [x, y, w, h]) => {
        const [cw, ch] = [cv.width / w!, cv.height / h!];
        return [1, 0.25].map((k) => {
          const [left, top] = [(x! + 0.5 - k / 2) * cw, (y! + 0.5 - k / 2) * ch];
          const d = cv.getContext('2d')!.getImageData(Math.round(left), Math.round(top), Math.round(cw * k), Math.round(ch * k)).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4)
            if (Math.abs(d[i]! - 0xe8) < 14 && Math.abs(d[i + 1]! - 0xe4) < 14 && Math.abs(d[i + 2]! - 0xd8) < 14) n++;
          return n;
        });
      },
      [pos.x, pos.y, WORLD_W, WORLD_H] as const
    );
    await context.close();
    return hits;
  };
  expect((await count('оборона'))[0]).toBeLessThan(10);
  const [all, middle] = await count('заслін');
  expect(all, 'ромб кістяного кольору').toBeGreaterThan(100);
  expect(middle, 'міна посередині').toBeGreaterThan(10);
});

// --- #1354: «Кузня» радить один «Кріт» на загін (EARS 22) ---------------------------------------------------------------

test('«Кузня»: «Кріт» — один на загін, «Жайвір» — кожному; виданий «Кріт» прибирає число', async ({ browser }) => {
  for (const given of [false, true]) {
    const p = createParty(1, 'норма');
    if (given) {
      p.workshop.store.mole = 1;
      equipItem(p.workshop, p.roster.soldiers[0]!, 'mole');
    }
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await openStart(page, serializeParty(p), 'uk');
    await toGeo(page);
    const tab = page.locator('#geo-tab-base');
    await ((await tab.isVisible()) ? tab : page.locator('#geo-view-base')).click();
    await page.locator('#bv-place-1').click();
    await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
    const need = (id: string) => page.locator(`#rc-itm-${id} .rc-need`);
    await expect(page.locator('#rc-itm-mole')).toBeVisible();
    await expect(need('skylark')).toHaveText(String(p.roster.soldiers.length));
    if (given) await expect(need('mole')).toHaveCount(0);
    else await expect(need('mole')).toHaveText('1');
    expect(errors, errors.join(' | ')).toEqual([]);
    await context.close();
  }
});

// --- #1352: «Кріт» на поміченій пастці (EARS 23) ------------------------------------------------------------------------

// «Диверсія» з хвилини 5 (перебір по ядру): пастка (5, 8) — s1 кладе на неї «Крота», «Жайвір» над (3, 4) її помічає
function raid(): string {
  const p = createParty(4, 'норма');
  const kits: readonly (readonly ItemId[])[] = [['sniper', 'skylark', 'mole', 'grenade'], ['mole'], []];
  kits.forEach((ids, i) =>
    ids.forEach((id) => {
      p.workshop.store[id] += 1;
      equipItem(p.workshop, p.roster.soldiers[i]!, id);
    })
  );
  p.geo.minute += 5;
  const cells = Array.from({ length: WORLD_W * WORLD_H }, (_, i) => ({ x: i % WORLD_W, y: Math.floor(i / WORLD_W) }));
  const pos = cells.find((c) => regionOf(c) === 'west')!;
  const at = p.geo.minute;
  p.campaign.incidents.list = [
    { id: 'incident1', type: 'диверсія', region: 'west', pos, spawnedAt: at, expiresAt: at + INCIDENT_WINDOW_MINUTES },
  ];
  p.campaign.incidents.nextId = 2;
  return serializeParty(p);
}
const TRAP: Vec2 = { x: 5, y: 8 };

// Масштаб, з яким поле малює картинки «Крота» й пастки на клітинці TRAP в останньому кадрі
async function watchSizes(page: Page): Promise<() => Promise<Record<string, number>>> {
  await page.addInitScript(
    ({ pics, cell, x, y }) => {
      const w = window as unknown as { sizes: Record<string, number> };
      w.sizes = {};
      const proto = CanvasRenderingContext2D.prototype;
      const { clearRect } = proto;
      const draw = proto.drawImage as (...a: unknown[]) => void;
      proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
        if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) w.sizes = {};
        clearRect.apply(this, a);
      };
      proto.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
        const img = a[0];
        if (this.canvas.id === 'battle' && img instanceof HTMLImageElement) {
          const i = pics.findIndex((p) => img.src.endsWith(p));
          if (i >= 0) {
            // центр намальованого у світових координатах: останні чотири аргументи — прямокутник призначення
            const [dx, dy, dw, dh] = a.slice(-4) as [number, number, number, number];
            const t = this.getTransform();
            const at = t.transformPoint(new DOMPoint(dx + dw / 2, dy + dh / 2));
            const k = Math.hypot(t.a, t.b);
            const want = { x: (x + 0.5) * cell, y: (y + 0.5) * cell };
            if (Math.hypot(at.x - want.x, at.y - want.y) < cell / 2) w.sizes[i === 0 ? 'mole' : 'rift'] = k;
          }
        }
        draw.apply(this, a);
      };
    },
    { pics: [MOLE_PIC, RIFT_PIC], cell: BCELL, x: TRAP.x, y: TRAP.y }
  );
  return () => page.evaluate(() => ({ ...(window as unknown as { sizes: Record<string, number> }).sizes }));
}

test('#1352: «Кріт» на поміченій пастці — знак на всю клітинку, міна меншою посередині', async ({ page }) => {
  const errors = watchErrors(page);
  const sizes = await watchSizes(page);
  const save = raid();
  await openStart(page, save, 'uk');
  await toGeo(page);
  await page.locator('#btn-incident-incident1').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  const m = new CoreMirror(0, 'норма', deserializeParty(save));
  m.launchIncident('incident1');
  await deviceBoth(page, m, 's1', '#btn-mole', TRAP);
  await expect.poll(async () => (await sizes())['mole']).toBeDefined();
  await page.waitForTimeout(800); // кадр появи догратий
  await select(page, 's1');
  const alone = (await sizes())['mole']!;
  expect((await sizes())['rift'], 'пастку ще не помічено').toBeUndefined();
  await deviceBoth(page, m, 's1', '#btn-skylark', { x: 3, y: 4 });
  expect(
    m.state.traps?.some((t) => t.seen && t.pos.x === TRAP.x && t.pos.y === TRAP.y),
    'передумова: пастку помічено'
  ).toBe(true);
  await expect
    .poll(async () => {
      await select(page, 's1');
      const s = await sizes();
      return s['mole'] !== undefined && s['rift'] !== undefined ? [+(s['mole'] / alone).toFixed(2), +(s['rift'] / alone).toFixed(2)] : null;
    })
    .toEqual([0.55, 1.12]);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- сейв v1.20.0 (EARS 2, 26) ------------------------------------------------------------------------------------------

test('сейв v1.20.0 вантажиться, «Заслін» приходить із часом, бій іде, версія — 9', async ({ page }) => {
  const errors = watchErrors(page);
  const file = readFileSync(new URL('./save-v1.20.0.json', import.meta.url), 'utf8'); // записаний кодом тегу (Т.697)
  expect(file, 'еталон без «Заслону»').not.toContain('заслін');
  // «Заслін» приходить із загрози 15, а в новій партії тегу вона 0: піднято тут, файл — як його записав тег
  const save = file.replace('"threat": 0', '"threat": 20');
  expect(save, 'передумова: загрозу піднято').not.toBe(file);
  await openStart(page, save, 'uk');
  await toGeo(page);
  const row = page.locator('[id^="incident-incident"]', { hasText: TEXT.uk.name });
  for (let i = 0; i < 12 && (await row.count()) === 0; i++) await page.locator('#btn-day').click();
  await expect(row).toHaveCount(1);
  await row.locator('button[id^="btn-incident-"]').first().click();
  await expect(page.locator('#loadout-dialog .lo-kit')).toHaveText(TEXT.uk.kit);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#bctx-relay')).toHaveText(TEXT.uk.chip);
  await page.locator('#btn-end').click();
  await page.keyboard.press('Space');
  await expect(page.locator('#bctx-turn')).toContainText('2 ·', { timeout: 60_000 });
  const now = await page.evaluate(() => JSON.parse(localStorage.getItem('rubezh.save.auto')!) as { version: number });
  expect(now.version).toBe(9);
  expect(errors, errors.join(' | ')).toEqual([]);
});
