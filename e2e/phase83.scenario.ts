// e2e/phase83.scenario.ts — гейти «Крота» й «Пастки Розриву» (Фаза 83, ADR-0368, ADR-0370; п83.6, Т.794; Т.796; п83.7, Т.797).
// Кожен EARS ADR-0368 — гейт тут чи названа причина, чому його тут немає:
// - 1 (4 AP, предмет витрачено, міна на клітинці) — «шлях «Крота»»; RNG і дозор пуску на екрані не видно — mole.test;
// - 2 — «відмови «Крота»» (далеко, лінія, стіна, своя міна, помічена пастка, вже пущено, немає, бракує AP; uk / en / de);
//   тап по своєму бійцеві вибирає його, тож відмови на екрані немає, а клітинка поза мапою — тапом по канві не влучити:
//   обидві — mole.test;
// - 3 — «міна під ворогом» (крок ворога) і «пуск під невидимим ворогом»; розрив ⚑, «Якір», «Гніздо», стрибок Мерехтуна —
//   mole.test (кадр вибуху той самий); 4 (вибух до дозору) — mole.test: у журналі порядок не відрізнити;
// - 5 — «свої по міні» (боєць ходить по своїй), «міна під ворогом» (демон її не обходить);
// - 6 — «свої по міні»: граната знищує міну без вибуху; снаряд, бочка, підривник, інша міна — mole.test, rift-trap.test;
// - 7 (кому вбивство), 8 (привид, кур'єр) — mole.test: окремого вигляду на екрані немає;
// - 9 — «шлях «Крота»» (незапущений лишається); 10 — «пастка під бійцем» (кроком); «Стрибок», цивільний і техномант —
//   rift-trap.test;
// - 11 — «пастка під бійцем»: знаку, рядка журналу до спрацювання немає; 12 — «помітити стоячи» й «Жайвір»;
// - 13 — «помітити стоячи» (шлях обходить, тап веде на неї), ««Авто» обходить помічену»; «Авто» знімає, коли шляху немає —
//   src/core/ai-trap.test.ts;
// - 14 — ««Жайвір» помічає пастку; постріл…» (і відмова без лінії вогню); «дальність» — rift-trap.test (на сценах місії
//   зброя дістає);
// - 15 — «Брама» (брифінг, знаків немає) й «пастка під бійцем»: пастки з початку бою; число три в дзеркалі, усі десять
//   видів і розкладка — rift-trap.test; бій без пасток (зонд) — «свої по міні»: рядка брифінгу немає;
// - 16 (детермінізм, байт у байт) — battle.property.test і party-bot: на екрані не видно; 23 — не чинний (п83.5 змержено);
// - 17 — «шлях «Крота»» («Кузня», 60 кр. і 16 тіків, склад, пояс, бій) і «сейв v1.19.0»; ростер, профіль і «кому бракує» —
//   e2e/item-pics, phase79 (WHO; #1354 — поведінку там не міняємо), profile.test; пояс із десятьма плитками — phase76;
// - 18 — «сейв v1.19.0»; 19 — «картка «Тактика»» (шість кнопок, клавіша X); 20 — «відмови «Крота»» (підсвітка зони),
//   «шлях «Крота»» (миша, палець, клавіші; хрест вибуху під вибраною клітинкою й під вказівником);
// - 21 — «міна в тумані», «пуск під невидимим ворогом» (спалах), «помітити стоячи» (знак лишається, коли боєць відійшов);
// - 22 — тексти тут (uk / en / de) і в i18n-*.test; висота «Як грати» ≤ 736 px — acceptance (uk), german.scenario (en, de);
// - 24 — ««Спорядити» дає одного «Крота»» (на загін; «Авто» кладе); бот партії — party-bot-skylark.test; probe — вимір,
//   не гейт (docs/steps/T.793.md);
// - 25 (вага) — e2e/item-pics (значки ≤ 69 632 байти, assets ≤ 5 МБ); 26 — phase80, phase81 (із «Кротом» на складі) і
//   «картка «Тактика»» тут (прокрутка бою); 27 — phase81 (375 × 812 … 440 × 830 на весь екран, 390 × 844 — звичайний) і
//   full-battle (440 × 831).
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DemoSteps } from '../src/core/ai-bot';
import {
  distance,
  grenadeZone,
  hasTerrainLine,
  isImpassable,
  knownTrapAt,
  launchMole,
  launchSkylark,
  MOLE_AP,
  MOLE_RANGE,
  seenEnemies,
  shootTrap,
  throwGrenade,
  type GameState,
  type Unit,
  type Vec2,
} from '../src/core/combat';
import { regionOf } from '../src/core/regions';
import { WORLD_H, WORLD_W } from '../src/core/geo';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { findPath, sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { scenarioParty } from '../src/core/scenarios';
import { chosenSquad } from '../src/core/squad';
import { equipItem, type ItemId } from '../src/core/workshop';
import { forgeTicks } from '../src/core/base';
import { forgePrice } from '../src/core/campaign';
import { leaveBattle } from './leave-battle';
import { CoreMirror, unitLine } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const MOLE_PIC = readFileSync(new URL('../assets/mole.webp', import.meta.url)).toString('base64');
const RIFT_PIC = readFileSync(new URL('../assets/rift-trap.webp', import.meta.url)).toString('base64');
const BCELL = 48; // світова клітинка поля (src/ui/battle.ts)

// Набір спорядження i-му бійцеві ростеру: речі — зі складу партії
type Kits = readonly (readonly ItemId[])[];
function kit(p: Party, kits: Kits): void {
  kits.forEach((ids, i) => {
    const unit = p.roster.soldiers[i]!;
    for (const id of ids) {
      p.workshop.store[id] += 1;
      equipItem(p.workshop, unit, id);
    }
  });
}

interface Battle {
  save: string;
  button: string; // кнопка запуску місії в «Операціях»
  mirror: CoreMirror;
  launch: () => void; // запустити ту саму місію в дзеркалі
}

// Місія першого приземленого зонда (без пасток)
function probeBattle(seed: number, kits: Kits): Battle {
  const p = createParty(seed, 'норма');
  kit(p, kits);
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  const probe = mirror.targets()[0]!.id;
  const save = serializeParty(mirror.party);
  return { save, button: `#op-probe-${probe} button.mission`, mirror, launch: () => void mirror.launch(probe) };
}

// Наступ: інцидент «Диверсія» в районі 'west'; сід місії — від id інциденту й хвилини запуску (minute)
function raid(minute: number, kits: Kits): Battle {
  const p = createParty(4, 'норма');
  kit(p, kits);
  p.geo.minute += minute;
  const cells = Array.from({ length: WORLD_W * WORLD_H }, (_, i) => ({ x: i % WORLD_W, y: Math.floor(i / WORLD_W) }));
  const pos = cells.find((c) => regionOf(c) === 'west')!;
  const spawnedAt = p.geo.minute;
  p.campaign.incidents.list = [
    { id: 'incident1', type: 'диверсія', region: 'west', pos, spawnedAt, expiresAt: spawnedAt + INCIDENT_WINDOW_MINUTES },
  ];
  p.campaign.incidents.nextId = 2;
  const save = serializeParty(p);
  const mirror = new CoreMirror(0, 'норма', deserializeParty(save));
  return { save, button: '#btn-incident-incident1', mirror, launch: () => void mirror.launchIncident('incident1') };
}

// Сцена пасток: «Диверсія» з хвилини 5 (перебір по ядру): пастки (14, 4), (5, 8), (17, 7); s1 — «Голка», «Жайвір», «Кріт»,
// граната; s2 — «Кріт»; s3 — без речей
const RAID_KITS: Kits = [['sniper', 'skylark', 'mole', 'grenade'], ['mole'], []];
const TRAP: Vec2 = { x: 5, y: 8 };

async function openGeo(page: Page, save: string, lang: Lang = 'uk'): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.settings.fullBattleLow', '0');
    localStorage.setItem('rubezh.settings.fullBattle', '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.goto(`./?lang=${lang}`);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function deploy(page: Page, b: Battle, lang: Lang = 'uk'): Promise<void> {
  await openGeo(page, b.save, lang);
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  await page.locator(b.button).click();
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
// Відповідь на перший тап пристроєм («Крота» й «Жайвора») трьома мовами — не плутати з підказкою зведення
const CONFIRM = /^(Повторний тап у цю клітинку|Tap this cell again|Tippe dieses Feld)/;
// Перший тап по клітинці: поки грає анімація, клітинка мовчить (Т.121), тож тапаємо, доки підказка не відповість
async function firstTap(page: Page, c: Vec2, answer: string | RegExp): Promise<void> {
  const binfo = page.locator('#binfo');
  await expect(async () => {
    await tapCell(page, c);
    await expect(binfo).toContainText(answer, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
}
// HP і AP бійця на картці — як у дзеркалі (імʼя — мовою гри)
async function expectCard(page: Page, s: GameState, id: string): Promise<void> {
  const { hp, maxHp, ap, maxAp, alive } = unitOf(s, id);
  const want = alive ? new RegExp(`: HP ${hp}/${maxHp} · AP ${ap}/${maxAp}$`) : /: загинув/;
  await expect(card(page, id)).toHaveAttribute('aria-label', want);
}
async function endTurnBoth(page: Page, mirror: CoreMirror): Promise<void> {
  await page.locator('#btn-end').click();
  mirror.endPlayerTurn();
  await expect(page.locator('#bctx-turn')).toContainText(`${mirror.state.turn} ·`, { timeout: 60_000 });
  await expect(page.locator('#btn-end')).toBeEnabled();
}
const reach = (s: GameState, id: string, to: Vec2): Vec2[] => findPath(s, unitOf(s, id).pos, to, undefined, sideVisibleCells(s, 'player'))!;
const nameOf = async (page: Page, id: string): Promise<string> => (await card(page, id).getAttribute('aria-label'))!.split(/ [«‘„]/)[0]!;
// Хід бійця в ядрі й на сторінці: тап і повторний тап
async function walkBoth(page: Page, mirror: CoreMirror, id: string, to: Vec2): Promise<void> {
  const path = reach(mirror.state, id, to);
  await select(page, id);
  await firstTap(page, to, /(Шлях|Path|Weg): \d+ AP — |Пастка Розриву:/);
  await tapCell(page, to);
  mirror.move(unitOf(mirror.state, id), { cell: to, path, cost: path.length });
  await expectCard(page, mirror.state, id);
}
// Пуск «Крота» з картки «Тактика» на сторінці й у ядрі
async function moleBoth(page: Page, mirror: CoreMirror, id: string, to: Vec2): Promise<void> {
  await select(page, id);
  await page.locator('#btn-tactics').click();
  await page.locator('#btn-mole').click();
  await firstTap(page, to, CONFIRM);
  await tapCell(page, to);
  launchMole(mirror.state, id, to);
  await expectCard(page, mirror.state, id);
}
async function larkBoth(page: Page, mirror: CoreMirror, id: string, to: Vec2): Promise<void> {
  await select(page, id);
  await page.locator('#btn-tactics').click();
  await page.locator('#btn-skylark').click();
  await firstTap(page, to, CONFIRM);
  await tapCell(page, to);
  launchSkylark(mirror.state, id, to);
  await expectCard(page, mirror.state, id);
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

// Скільки разів поле малювало малюнок (assets/*.webp, data: у збірці): усього й в останньому кадрі (від повного
// очищення канви)
async function watchPic(page: Page, pic: string): Promise<() => Promise<{ total: number; frame: number }>> {
  await page.addInitScript((data) => {
    const w = window as unknown as { pics: Record<string, { total: number; frame: number }> };
    w.pics ??= {};
    const n = (w.pics[data] = { total: 0, frame: 0 });
    const proto = CanvasRenderingContext2D.prototype;
    const draw = proto.drawImage as (...a: unknown[]) => void;
    const { clearRect } = proto;
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) n.frame = 0;
      clearRect.apply(this, a);
    };
    proto.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
      if (a[0] instanceof HTMLImageElement && a[0].src.endsWith(data)) {
        n.total++;
        n.frame++;
      }
      draw.apply(this, a);
    };
  }, pic);
  return () => page.evaluate((data) => (window as unknown as { pics: Record<string, { total: number; frame: number }> }).pics[data]!, pic);
}
// Чи стоїть малюнок на полі зараз: вибір бійця перемальовує поле
async function onField(page: Page, pic: () => Promise<{ frame: number }>, id: string): Promise<boolean> {
  await select(page, id);
  return (await pic()).frame > 0;
}

// Кільця спалаху вибуху «менше руху» (src/render-fx.ts, drawBoomFrame: радіус 14 помаранчевим) — клітинки їхніх центрів
async function watchFlash(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript((cell) => {
    const w = window as unknown as { flashes: Set<string> };
    w.flashes = new Set();
    const proto = CanvasRenderingContext2D.prototype;
    const { arc } = proto;
    proto.arc = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof arc>): void {
      if (this.canvas.id === 'battle' && a[2] === 14 && this.strokeStyle === '#ffb347')
        w.flashes.add(`${(a[0] - cell / 2) / cell},${(a[1] - cell / 2) / cell}`);
      arc.apply(this, a);
    };
  }, BCELL);
  return () => page.evaluate(() => [...(window as unknown as { flashes: Set<string> }).flashes]);
}
// Залиті клітинки зони досяжності з останнього очищення канви (src/render-aim.ts, drawReachZone; колір — від району)
async function watchReach(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript((cell) => {
    const w = window as unknown as { reach: Set<string> };
    w.reach = new Set();
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, fillRect } = proto;
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) w.reach.clear();
      clearRect.apply(this, a);
    };
    proto.fillRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof fillRect>): void {
      if (this.canvas.id === 'battle' && a[2] === cell - 2 && a[3] === cell - 2 && String(this.fillStyle).endsWith(', 0.09)'))
        w.reach.add(`${(a[0] - 1) / cell},${(a[1] - 1) / cell}`);
      fillRect.apply(this, a);
    };
  }, BCELL);
  return () => page.evaluate(() => [...(window as unknown as { reach: Set<string> }).reach].sort());
}
// Куди «Кріт» пускається, за EARS 2 і 20: близько, по лінії рельєфу, вільна прохідна клітинка без видимого ворога,
// поміченої пастки й своєї міни
function moleTargets(s: GameState, sel: Unit): string[] {
  const out: string[] = [];
  for (let y = 0; y < MISSION_MAP_H; y++)
    for (let x = 0; x < MISSION_MAP_W; x++) {
      const c = { x, y };
      const on = (p: { pos: Vec2 }): boolean => p.pos.x === x && p.pos.y === y;
      if (distance(sel.pos, c) > MOLE_RANGE || !hasTerrainLine(s, sel.pos, c) || isImpassable(s.map, c)) continue;
      if (s.units.some((u) => u.alive && u.side === 'player' && on(u)) || seenEnemies(s, 'player').some(on)) continue;
      if (knownTrapAt(s, 'player', c) !== undefined || (s.traps ?? []).some((t) => t.side === 'player' && on(t))) continue;
      out.push(`${x},${y}`);
    }
  return out.sort();
}

test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

// --- малюнок «Крота» на полі (п83.6, Т.796) ----------------------------------------------------------------------------

for (const calm of [true, false])
  test(`п83.6, Т.796: пуск «Крота»${calm ? ', «менше руху»' : ''} — на клітинці закопаний апарат з малюнка`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: calm ? 'reduce' : 'no-preference' });
    const errors = watchErrors(page);
    // саме mole.webp (менший за 4 КБ — у збірці data:), не знак пастки: кадром 50 × 50 — апарат у дорозі, вирізом корпуса —
    // закопаний
    await page.addInitScript((mole) => {
      const w = window as unknown as { moles: string[] };
      w.moles = [];
      const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void;
      CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
        if (a[0] instanceof HTMLImageElement && a[0].src.endsWith(mole)) {
          const how = a.length === 5 && a[3] === 50 && a[4] === 50 ? 'дорога' : a.length === 9 ? 'закопаний' : 'інше';
          if (w.moles.at(-1) !== how) w.moles.push(how);
        }
        draw.apply(this, a);
      };
    }, MOLE_PIC);
    // вигляди по черзі, без повторів поспіль
    const moles = (): Promise<string[]> => page.evaluate(() => (window as unknown as { moles: string[] }).moles);

    const b = probeBattle(4, [['mole']]);
    await deploy(page, b);
    b.launch();
    const s = b.mirror.state;
    const first = chosenSquad(b.mirror.party.roster, 3)[0]!.id;
    const u = unitOf(s, first);
    // вільна клітинка поруч, яку приймає ядро
    const to = [-2, -1, 0, 1, 2]
      .flatMap((dy) => [2, 1, -1, -2].map((dx): Vec2 => ({ x: u.pos.x + dx, y: u.pos.y + dy })))
      .find((c) => c.x >= 0 && c.y >= 0 && !isImpassable(s.map, c) && !s.units.some((x) => x.pos.x === c.x && x.pos.y === c.y))!;
    await select(page, first);
    await page.locator('#btn-tactics').click();
    await page.locator('#btn-mole').click();
    await tapCell(page, to);
    expect(await moles(), 'до пуску апарата немає').toEqual([]);
    await tapCell(page, to);
    const ap = u.ap;
    launchMole(s, first, to);
    expect(u.ap).toBe(ap - MOLE_AP);
    await expect(card(page, first)).toHaveAttribute('aria-label', unitLine(u));
    const want = calm ? ['закопаний'] : ['дорога', 'закопаний'];
    await expect.poll(moles, { message: 'малюнок «Крота» на полі' }).toEqual(want);
    await page.locator('#btn-tactics').hover(); // ще кадри поля: вигляд уже не міняється
    await page.waitForTimeout(300);
    expect(await moles()).toEqual(want);
    expect(errors, errors.join(' | ')).toEqual([]);
  });

// --- міна в бою (EARS 3, 5, 6, 21) -------------------------------------------------------------------------------------

test('міна під ворогом: демон заходить на неї, вибух бʼє і його, і свого поруч (EARS 3, 5)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const mole = await watchPic(page, MOLE_PIC);
  // сід 1, два ходи очікування, клітинка (18, 16) — перебір по ядру
  const b = probeBattle(1, [['mole'], ['mole'], ['mole']]);
  await deploy(page, b);
  b.launch();
  await endTurnBoth(page, b.mirror);
  await endTurnBoth(page, b.mirror);
  const s = b.mirror.state;
  const first = chosenSquad(b.mirror.party.roster, 3)[0]!.id;
  const to = { x: 18, y: 16 };
  await moleBoth(page, b.mirror, first, to);
  expect(
    s.traps?.map((t) => t.kind),
    'передумова: міна лежить'
  ).toEqual(['mole']);
  await expect.poll(() => onField(page, mole, first), { message: 'міна на полі' }).toBe(true);
  const from = s.log.length;
  await endTurnBoth(page, b.mirror);
  const blast = s.log.slice(from).find((e) => e.type === 'grenade' && e.mine === true);
  if (blast?.type !== 'grenade') throw new Error('передумова: ворог зайшов на міну');
  const hurt = blast.hits.map((h) => h.unitId);
  expect(hurt.filter((id) => id.startsWith('a')).length, 'передумова: дістав ворог').toBeGreaterThan(0);
  const own = hurt.filter((id) => id.startsWith('s'));
  expect(own.length, 'передумова: дістав свій').toBeGreaterThan(0);
  const blasts = async (): Promise<string[]> => (await lines()).filter((l) => l.includes(`«Кріт» вибухає в (${to.x}, ${to.y})`));
  await expect.poll(blasts).toHaveLength(1);
  // шкода ворогові — з рядка журналу сторінки, свій — з картки
  for (const h of blast.hits.filter((h) => h.unitId.startsWith('a')))
    expect((await blasts())[0], 'шкода ворогові').toContain(`−${h.damage} ${unitOf(s, h.unitId).name}`);
  for (const id of own) await expectCard(page, s, id);
  expect(s.traps ?? [], 'міни після вибуху немає').toEqual([]);
  await expect.poll(() => onField(page, mole, first), { message: 'міни після вибуху на полі немає' }).toBe(false);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('свої по міні: боєць ходить по ній, граната знищує її без вибуху (EARS 5, 6, 15)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const mole = await watchPic(page, MOLE_PIC);
  const b = probeBattle(4, [['mole'], [], ['grenade']]);
  await deploy(page, b);
  b.launch();
  const s = b.mirror.state;
  const [one, two, three] = chosenSquad(b.mirror.party.roster, 3).map((u) => u.id) as [string, string, string];
  expect(s.traps ?? [], 'у місії зонда пасток немає').toEqual([]);
  expect((await lines()).some((l) => l.includes('◬'))).toBe(false);
  const free = (c: Vec2): boolean => !isImpassable(s.map, c) && !s.units.some((x) => x.pos.x === c.x && x.pos.y === c.y);
  const at = unitOf(s, two).pos;
  // клітинка, по якій другий боєць пройде: поруч із ним, із неї він ще зійде далі
  const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: at.x + dx, y: at.y + dy })));
  const to = around.find((c) => c.x >= 0 && c.y >= 0 && free(c) && reach(s, two, c)?.length === 1)!;
  await moleBoth(page, b.mirror, one, to);
  await walkBoth(page, b.mirror, two, to);
  expect(unitOf(s, two).pos).toEqual(to);
  const off = around.find((c) => c.x >= 0 && c.y >= 0 && free(c) && (reach(s, two, c)?.length ?? 9) <= 2)!;
  await walkBoth(page, b.mirror, two, off);
  expect(
    s.traps?.map((t) => t.kind),
    'міна лежить під своїм'
  ).toEqual(['mole']);
  await expect.poll(() => onField(page, mole, one), { message: 'кришка «Крота» на полі' }).toBe(true);
  await select(page, three);
  await page.locator('#btn-grenade').click();
  await tapCell(page, to);
  await tapCell(page, to);
  throwGrenade(s, three, to);
  await expectCard(page, s, three);
  await expect.poll(async () => (await lines()).filter((l) => l.includes(`«Крота» знищено вибухом у (${to.x}, ${to.y})`))).toHaveLength(1);
  expect((await lines()).some((l) => l.includes('«Кріт» вибухає'))).toBe(false);
  expect(s.traps ?? []).toEqual([]);
  await expect.poll(() => onField(page, mole, one), { message: 'знищеної міни на полі немає' }).toBe(false);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('міна в тумані: лампу закопаного «Крота» видно й там, де загін не бачить (EARS 21)', async ({ page }) => {
  const errors = watchErrors(page);
  const b = probeBattle(4, [['mole']]);
  await deploy(page, b);
  b.launch();
  const s = b.mirror.state;
  const first = chosenSquad(b.mirror.party.roster, 3)[0]!.id;
  const to = { x: 8, y: 0 }; // сід 4 (перебір по ядру): поза оглядом загону, але в межах пуску
  expect(sideVisibleCells(s, 'player').has('8,0'), 'передумова: клітинка в тумані').toBe(false);
  await moleBoth(page, b.mirror, first, to);
  expect(s.traps?.length, 'міна лежить').toBe(1);
  // піксель лампи — зсув від центра клітинки (src/render-traps.ts, drawDugMole), поза її світлим відблиском
  await expect
    .poll(() =>
      page.locator('#battle').evaluate(
        (cv: HTMLCanvasElement, [x, y, cell, w]) => {
          const k = cv.width / (w * cell);
          const d = cv
            .getContext('2d')!
            .getImageData(Math.round(((x + 0.5) * cell + 4.8) * k), Math.round(((y + 0.5) * cell + 0.5) * k), 1, 1).data;
          return [d[0]! > 200, d[1]! < 130, d[2]! < 110];
        },
        [to.x, to.y, BCELL, MISSION_MAP_W] as const
      )
    )
    .toEqual([true, true, true]);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('пуск під невидимим ворогом: міна вибухає одразу, спалах видно й у тумані (EARS 3, 21)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const flashes = await watchFlash(page);
  // сід 50, один хід очікування, клітинка (8, 0): поза оглядом загону, на ній стоїть демон (перебір по ядру)
  const b = probeBattle(50, [['mole'], ['mole'], ['mole']]);
  await deploy(page, b);
  b.launch();
  await endTurnBoth(page, b.mirror);
  const s = b.mirror.state;
  const first = chosenSquad(b.mirror.party.roster, 3)[0]!.id;
  const to = { x: 8, y: 0 };
  expect(sideVisibleCells(s, 'player').has('8,0'), 'передумова: клітинка в тумані').toBe(false);
  expect(
    s.units.some((u) => u.alive && u.side === 'alien' && u.pos.x === to.x && u.pos.y === to.y),
    'передумова: там демон'
  ).toBe(true);
  expect(await flashes(), 'до пуску спалахів немає').toEqual([]);
  await moleBoth(page, b.mirror, first, to);
  expect(s.traps ?? [], 'міна вже вибухнула').toEqual([]);
  expect(sideVisibleCells(s, 'player').has('8,0'), 'клітинка й далі в тумані').toBe(false);
  await expect.poll(async () => (await lines()).filter((l) => l.includes('«Кріт» вибухає в (8, 0)'))).toHaveLength(1);
  await expect.poll(flashes, { message: 'спалах на клітинці в тумані' }).toContain('8,0');
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- відмови (EARS 2, 20) ----------------------------------------------------------------------------------------------

const REFUSAL = {
  uk: {
    arm: '«Кріт»: тапніть клітинку (≤6) — повторний тап у неї — пуск (4 AP).',
    confirm: 'Повторний тап у цю клітинку — пуск (4 AP).',
    far: '✗ Задалеко: «Кріт» їде до 6 клітинок.',
    los: '✗ До клітинки немає прямої лінії',
    cell: '✗ Сюди «Кріт» не стане: клітинка зайнята чи непрохідна.',
    ap: '✗ Недостатньо очок дій для «Крота»',
    used: (n: string) => `✗ ${n}: «Крота» вже пущено.`,
    none: (n: string) => `✗ ${n}: «Крота» немає (видайте у вікні спорядження перед вильотом).`,
  },
  en: {
    arm: 'Mole: tap a cell (≤6) — tap it again to deploy (4 AP).',
    confirm: 'Tap this cell again to deploy (4 AP).',
    far: '✗ Too far: the Mole travels up to 6 cells.',
    los: '✗ No straight line to the cell',
    cell: '✗ The Mole cannot settle here: the cell is occupied or impassable.',
    ap: '✗ Not enough action points for the Mole',
    used: (n: string) => `✗ ${n}: the Mole has already been deployed.`,
    none: (n: string) => `✗ ${n}: no Mole (issue one in the loadout window before the sortie).`,
  },
  de: {
    arm: 'Maulwurf: Tippe ein Feld an (≤6) — noch einmal tippen zum Losschicken (4 AP).',
    confirm: 'Tippe dieses Feld noch einmal zum Losschicken an (4 AP).',
    far: '✗ Zu weit: Der Maulwurf fährt bis 6 Felder.',
    los: '✗ Keine gerade Linie zum Feld',
    cell: '✗ Hier kann der Maulwurf nicht stehen: Das Feld ist besetzt oder unpassierbar.',
    ap: '✗ Zu wenig Aktionspunkte für den Maulwurf',
    used: (n: string) => `✗ ${n}: Der Maulwurf ist schon losgeschickt.`,
    none: (n: string) => `✗ ${n}: kein Maulwurf (in der Ausrüstung vor dem Einsatz ausgeben).`,
  },
} as const;

for (const lang of LANGS) {
  test(`відмови «Крота»: далеко, лінія, стіна, своя міна, пастка, вже пущено, немає, бракує AP — ${lang} (EARS 2, 20)`, async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const reachCells = await watchReach(page);
    const b = raid(5, RAID_KITS);
    await deploy(page, b, lang);
    b.launch();
    const s = b.mirror.state;
    // помічену пастку дає «Жайвір» (сцена з перебору); s2 бере «Крота» до клітинок навколо
    await larkBoth(page, b.mirror, 's1', { x: 3, y: 4 });
    expect(s.traps?.find((t) => t.pos.x === TRAP.x && t.pos.y === TRAP.y)?.seen, 'передумова: пастку помічено').toBe(true);
    const text = REFUSAL[lang];
    const binfo = page.locator('#binfo');
    const mine = { x: 4, y: 3 };
    await select(page, 's1');
    await page.keyboard.press('x');
    await expect(binfo).toHaveText(text.arm);
    await firstTap(page, mine, text.confirm);
    await tapCell(page, mine);
    launchMole(s, 's1', mine);
    await expectCard(page, s, 's1');
    // після пуску — «вже пущено» (імʼя — як на картці, без позивного)
    await page.keyboard.press('x');
    await expect(binfo).toHaveText(text.used(await nameOf(page, 's1')));
    await select(page, 's2');
    const before = await card(page, 's2').getAttribute('aria-label');
    await page.keyboard.press('x');
    await expect(binfo).toHaveText(text.arm);
    await expect.poll(reachCells, { message: 'підсвітка зони досяжності' }).toEqual(moleTargets(s, unitOf(s, 's2')));
    for (const [cell, want, label] of [
      [{ x: 10, y: 0 }, text.far, 'далі 6'],
      [{ x: 8, y: 1 }, text.los, 'без лінії рельєфу'],
      [{ x: 5, y: 2 }, text.cell, 'стіна'],
      [mine, text.cell, 'своя міна'],
      [TRAP, text.cell, 'помічена пастка'],
    ] as const) {
      await firstTap(page, cell, want);
      await expect(binfo, label).toHaveText(want);
      await tapCell(page, cell);
      await expect(binfo, `${label}: другий тап не пускає`).toHaveText(want);
    }
    await expect(card(page, 's2'), 'AP на місці').toHaveAttribute('aria-label', before!);
    await page.keyboard.press('Escape');
    // s2 відходить так, що на пуск AP не лишається (пасток дорогою немає)
    const { ap } = unitOf(s, 's2');
    const off = Array.from({ length: MISSION_MAP_W * MISSION_MAP_H }, (_, i) => ({
      x: i % MISSION_MAP_W,
      y: Math.floor(i / MISSION_MAP_W),
    })).find((c) => {
      if (isImpassable(s.map, c) || s.units.some((u) => u.pos.x === c.x && u.pos.y === c.y)) return false;
      const path = reach(s, 's2', c);
      if (!path || path.length <= ap - MOLE_AP || path.length > ap) return false;
      return !path.some((p) => s.traps?.some((t) => t.pos.x === p.x && t.pos.y === p.y));
    })!;
    await walkBoth(page, b.mirror, 's2', off);
    await page.keyboard.press('x');
    await expect(binfo).toHaveText(text.ap);
    await select(page, 's3');
    await page.keyboard.press('x');
    await expect(binfo).toHaveText(text.none(await nameOf(page, 's3')));
    expect(
      s.traps?.filter((t) => t.kind === 'mole'),
      'одна міна — та, що пущена'
    ).toHaveLength(1);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

// --- «Пастка Розриву» (EARS 10–15, 21) ---------------------------------------------------------------------------------

test('пастка під бійцем: непомічену не видно й не названо, крок на неї — вибух, рух обірвано (EARS 10, 11, 15)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const rift = await watchPic(page, RIFT_PIC);
  const b = raid(5, RAID_KITS);
  await deploy(page, b);
  b.launch();
  const s = b.mirror.state;
  expect(
    s.traps?.map((t) => [t.kind, t.seen === true]),
    'три пастки, жодної не помічено'
  ).toEqual([
    ['rift', false],
    ['rift', false],
    ['rift', false],
  ]);
  await expect.poll(async () => (await lines()).filter((l) => l.includes('Пастки Розриву'))).toHaveLength(1); // брифінг
  expect((await lines()).filter((l) => l.includes('помічає') || l.includes('спрацювала'))).toEqual([]);
  expect(await onField(page, rift, 's1'), 'знаків на полі немає').toBe(false);
  expect((await rift()).total).toBe(0);
  const beyond = { x: 5, y: 9 }; // за пасткою по дорозі
  expect(
    reach(s, 's2', beyond).some((c) => c.x === TRAP.x && c.y === TRAP.y),
    'передумова: шлях через пастку'
  ).toBe(true);
  await walkBoth(page, b.mirror, 's2', beyond);
  expect(unitOf(s, 's2').pos, 'рух обірвано на пастці').toEqual(TRAP);
  expect(unitOf(s, 's2').hp, 'вибух зачепив').toBeLessThan(unitOf(s, 's2').maxHp);
  await expect.poll(async () => (await lines()).filter((l) => l.includes(`Пастка Розриву спрацювала в (5, 8)`))).toHaveLength(1);
  expect(s.traps).toHaveLength(2);
  expect((await rift()).total, 'і після вибуху знака немає').toBe(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('помітити стоячи: знак, рядок журналу; шлях обходить, тап по пастці веде на неї (EARS 12, 13, 21)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const rift = await watchPic(page, RIFT_PIC);
  const b = raid(5, RAID_KITS);
  await deploy(page, b);
  b.launch();
  const s = b.mirror.state;
  await walkBoth(page, b.mirror, 's1', { x: 3, y: 6 }); // за 2 клітинки від пастки
  expect(s.traps?.find((t) => t.pos.x === TRAP.x && t.pos.y === TRAP.y)?.seen).toBe(true);
  await expect.poll(async () => (await lines()).filter((l) => l.includes('помічає Пастку Розриву в (5, 8)'))).toHaveLength(1);
  await expect.poll(() => onField(page, rift, 's2'), { message: 'знак стоїть на полі' }).toBe(true);
  await endTurnBoth(page, b.mirror); // AP на відхід — наступним ходом
  await walkBoth(page, b.mirror, 's1', { x: 2, y: 4 }); // відійшов — позначка лишається
  await expect.poll(() => onField(page, rift, 's2'), { message: 'знак лишається' }).toBe(true);
  // дорога за пасткою тепер обходить її: вибуху немає
  const beyond = { x: 5, y: 9 };
  const path = reach(s, 's2', beyond);
  expect(
    path.some((c) => c.x === TRAP.x && c.y === TRAP.y),
    'передумова: ядро обходить'
  ).toBe(false);
  await select(page, 's3');
  await tapCell(page, TRAP);
  await expect(page.locator('#binfo'), 'підказка пастки').toHaveText('Пастка Розриву: крок на неї — вибух хрестом 3–5; постріл знімає');
  await walkBoth(page, b.mirror, 's2', beyond);
  expect(unitOf(s, 's2').hp, 'обхід — без шкоди').toBe(unitOf(s, 's2').maxHp);
  expect((await lines()).some((l) => l.includes('спрацювала'))).toBe(false);
  // тап по самій пастці — боєць іде на неї
  await walkBoth(page, b.mirror, 's3', TRAP);
  expect(unitOf(s, 's3').pos).toEqual(TRAP);
  await expect.poll(async () => (await lines()).filter((l) => l.includes('спрацювала в (5, 8)'))).toHaveLength(1);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('«Жайвір» помічає пастку; постріл знімає її без вибуху, без лінії вогню — відмова (EARS 12, 14)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const rift = await watchPic(page, RIFT_PIC);
  const b = raid(5, RAID_KITS);
  await deploy(page, b);
  b.launch();
  const s = b.mirror.state;
  await larkBoth(page, b.mirror, 's1', { x: 3, y: 4 });
  await expect.poll(async () => (await lines()).filter((l) => l.includes('«Жайвір» помічає Пастку Розриву в (5, 8)'))).toHaveLength(1);
  await expect.poll(() => onField(page, rift, 's2')).toBe(true);
  const binfo = page.locator('#binfo');
  // s3 з-за укриття пастки не бачить — відмова, AP на місці
  await select(page, 's3');
  await page.keyboard.press('1');
  await tapCell(page, TRAP);
  await expect(binfo).toHaveText('Немає лінії вогню до пастки.');
  await expectCard(page, s, 's3');
  await page.keyboard.press('Escape');
  // «Голка» стріляє: перший тап — шанс, другий — постріл; вибуху немає, HP не міняється
  await select(page, 's1');
  await page.keyboard.press('2'); // «Голка» швидкого не має — прицільний
  await tapCell(page, TRAP);
  await expect(binfo).toHaveText(/^~\d+% · повторний тап у пастку — постріл \(.+\)\.$/);
  await expectCard(page, s, 's1');
  await tapCell(page, TRAP);
  const hp = s.units.map((u) => u.hp);
  const { hit } = shootTrap(s, 's1', TRAP, 'aimed');
  await expect(binfo).toHaveText(new RegExp(`Пастка Розриву \\(.+\\): ${hit ? 'знято' : 'промах'}\\. AP`));
  await expectCard(page, s, 's1');
  expect(hit, 'передумова сцени: влучання').toBe(true);
  expect(
    s.units.map((u) => u.hp),
    'вибуху немає'
  ).toEqual(hp);
  for (const id of ['s1', 's2', 's3']) await expectCard(page, s, id);
  expect((await lines()).some((l) => l.includes('спрацювала'))).toBe(false);
  await expect.poll(() => onField(page, rift, 's2'), 'знак знято').toBe(false);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('«Брама Розриву»: пастки є з початку бою (брифінг), знаків немає (EARS 11, 15)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const rift = await watchPic(page, RIFT_PIC);
  const p = scenarioParty('gate');
  const save = serializeParty(p);
  const mirror = new CoreMirror(0, 'норма', deserializeParty(save));
  const s = mirror.launchGate().state;
  expect(s.traps?.map((t) => [t.kind, t.seen === true])).toEqual([
    ['rift', false],
    ['rift', false],
    ['rift', false],
  ]);
  await openGeo(page, save);
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  await page.locator('#btn-gate').evaluate((e) => (e as HTMLButtonElement).click());
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect.poll(async () => (await lines()).filter((l) => l.includes('Пастки Розриву'))).toHaveLength(1);
  expect(await onField(page, rift, mirror.state.units.find((u) => u.side === 'player')!.id)).toBe(false);
  expect((await rift()).total).toBe(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Спорядити» й «Авто» (EARS 13, 24) --------------------------------------------------------------------------------

test('«Спорядити» дає одного «Крота» на загін, «Авто» кладе його (EARS 24)', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const p = createParty(1, 'норма');
  p.workshop.store.mole = 3;
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  const probe = mirror.targets()[0]!.id;
  await openGeo(page, serializeParty(mirror.party));
  await page.locator(`#op-probe-${probe} button.mission`).click();
  await page.locator('#btn-gear-squad').click();
  await expect(page.locator('.lo-card [id$="-mole"][aria-pressed="true"]'), 'один на загін').toHaveCount(1);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await page.locator('#btn-auto-battle').click();
  await expect
    .poll(async () => (await lines()).some((l) => l.includes('пускає «Крота»')), { message: '«Авто» кладе міну', timeout: 60_000 })
    .toBe(true);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// «Авто» на сцені, де без обходу боєць ступив би на помічену пастку (перебір по ядру; умову стережуть передумови)
const RAID_AUTO = { minute: 67, lark: { x: 4, y: 0 }, trap: { x: 8, y: 1 } } as const;
function autoRun(forget: boolean): boolean {
  const b = raid(RAID_AUTO.minute, RAID_KITS);
  b.launch();
  const s = b.mirror.state;
  launchSkylark(s, 's1', RAID_AUTO.lark);
  if (forget) for (const t of s.traps ?? []) delete t.seen;
  const steps = new DemoSteps(240, false);
  while (!steps.step(s).over);
  return s.log.some((e) => e.type === 'grenade' && e.trap === true && e.center.x === RAID_AUTO.trap.x && e.center.y === RAID_AUTO.trap.y);
}

test('«Авто» обходить помічену пастку (EARS 13)', async ({ page }) => {
  expect(autoRun(true), 'передумова: без позначки бот на неї ступає').toBe(true);
  expect(autoRun(false), 'передумова: з позначкою — ні').toBe(false);
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const b = raid(RAID_AUTO.minute, RAID_KITS);
  await deploy(page, b);
  b.launch();
  const s = b.mirror.state;
  await larkBoth(page, b.mirror, 's1', RAID_AUTO.lark);
  expect(
    s.traps?.some((t) => t.seen && t.pos.x === RAID_AUTO.trap.x && t.pos.y === RAID_AUTO.trap.y),
    'передумова: помічено'
  ).toBe(true);
  const at = `(${RAID_AUTO.trap.x}, ${RAID_AUTO.trap.y})`;
  await expect.poll(async () => (await lines()).filter((l) => l.includes(`«Жайвір» помічає Пастку Розриву в ${at}`))).toHaveLength(1);
  await page.locator('#btn-auto-battle').click();
  // кілька ходів: пастку бот або обходить, або знімає; чекаємо четвертого ходу чи вибуху на ній
  const blown = async (): Promise<string[]> => (await lines()).filter((l) => l.includes(`спрацювала в ${at}`));
  await expect
    .poll(async () => (await page.locator('#bctx-turn').textContent())!.includes('4 ·') || (await blown()).length > 0, { timeout: 120_000 })
    .toBe(true);
  expect(await blown()).toEqual([]);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- картка «Тактика» з шістьма кнопками (EARS 19, 26) ------------------------------------------------------------------

// Частка кожної видимої кнопки картки, яку справді видно й можна натиснути, — сітка 5 × 5 точок, %
const shares = (page: Page): Promise<Record<string, number>> =>
  page.locator('#btactics').evaluate((tactics) => {
    // звичайний вигляд телефона: картка нижче згину, як і плитки дій, — гортаємо саму сторінку, не scrollIntoView (Т.782)
    scrollBy(0, Math.max(0, tactics.getBoundingClientRect().bottom - innerHeight));
    const out: Record<string, number> = {};
    for (const b of tactics.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.width === 0) continue;
      let hit = 0;
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 5; j++) {
          const x = r.left + 4 + ((r.width - 8) * i) / 4;
          const y = r.top + 4 + ((r.height - 8) * j) / 4;
          const top = document.elementFromPoint(x, y);
          if (b.contains(top) || (b.disabled && top === tactics)) hit++;
        }
      out[b.id] = hit * 4;
    }
    return out;
  });

async function openTactics(page: Page, save: string, button: string, full: boolean, lang: Lang): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate(
    ([s, f]) => {
      localStorage.clear();
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.sound', '0');
      localStorage.setItem('rubezh.settings.fullBattleLow', f);
      localStorage.setItem('rubezh.settings.fullBattle', f);
      localStorage.setItem('rubezh.save.1', s);
    },
    [save, full ? '1' : '0'] as const
  );
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  await page.locator(button).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
}

const SIX = ['btn-smoke', 'btn-jammer', 'btn-web', 'btn-blink', 'btn-skylark', 'btn-mole'];
// прокрутка сторінки телефона у звичайному вигляді — ADR-0368 п. 40
const SCROLL: Record<string, number> = { '320x568': 282, '360x640': 250, '375x667': 174 };
for (const win of [
  { width: 320, height: 568, touch: true },
  { width: 360, height: 640, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 440, height: 956, touch: true },
  { width: 956, height: 440, touch: true },
  { width: 834, height: 1194, touch: true },
  { width: 1194, height: 834, touch: true },
  { width: 1366, height: 768, touch: false },
]) {
  const key = `${win.width} × ${win.height}`;
  test.describe(`картка «Тактика» з «Кротом» — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch && win.width < 500 });

    test(`шість кнопок видні цілком у звичайному й повному вигляді — ${key} (EARS 19, 26)`, async ({ page }) => {
      const errors = watchErrors(page);
      // loot-слот — один на бійця: «Тенета» в першого, «Стрибок» — у другого; кнопки видно, коли річ у когось є
      const b = probeBattle(4, [['smoke', 'jammer', 'web', 'skylark', 'mole'], ['blink']]);
      const first = chosenSquad(b.mirror.party.roster, 3)[0]!.id;
      const want = Object.fromEntries(SIX.map((id) => [id, 100]));
      for (const full of [false, true])
        for (const lang of LANGS) {
          await openTactics(page, b.save, b.button, full, lang);
          const label = `${lang}, ${full ? 'на весь екран' : 'звичайний вигляд'}`;
          expect(await page.evaluate(() => document.body.classList.contains('battle-full')), label).toBe(full);
          await card(page, first).click();
          await page.locator('#btn-tactics').click();
          expect.soft(await shares(page), label).toEqual(want);
          const limit = full ? undefined : SCROLL[`${win.width}x${win.height}`];
          if (limit !== undefined) {
            const over = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
            expect.soft(over, `${label}: прокрутка сторінки`).toBeLessThanOrEqual(limit);
          }
          if (win.touch) {
            const sides = await page
              .locator('#btactics button:visible')
              .evaluateAll((bs) => bs.map((x) => Math.min(x.getBoundingClientRect().width, x.getBoundingClientRect().height)));
            expect(Math.min(...sides), `${label}: ціль дотику`).toBeGreaterThanOrEqual(44);
          } else {
            await page.keyboard.press('x');
            await expect(page.locator('#binfo'), `${label}: клавіша X`).toHaveText(REFUSAL[lang].arm);
          }
        }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- шлях предмета (EARS 1, 9, 17, 20) ---------------------------------------------------------------------------------

type Mode = 'миша' | 'палець' | 'клавіші';
async function press(page: Page, sel: string, mode: Mode): Promise<void> {
  const l = page.locator(sel);
  if (mode === 'палець') await l.tap();
  else if (mode === 'клавіші') {
    await l.focus();
    await page.keyboard.press('Enter');
  } else await l.click();
}
async function openForge(page: Page, mode: Mode): Promise<void> {
  const tab = page.locator('#geo-tab-base');
  await press(page, (await tab.isVisible()) ? '#geo-tab-base' : '#geo-view-base', mode);
  await press(page, '#bv-place-1', mode);
  await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
}
const ticksOnPage = (page: Page, n: number): Promise<void> =>
  page.evaluate((k) => {
    for (let i = 0; i < k; i++) document.getElementById('btn-tick')!.click();
  }, n);
async function tickToProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (let i = 0; i < 400 && document.querySelector('#ops button.mission') === null; i++) document.getElementById('btn-tick')!.click();
  });
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
}
interface Stored {
  version: number;
  state: { workshop: { store: Record<string, number>; equipped: Record<string, Record<string, unknown>> } };
}
const stored = (page: Page, slot: string): Promise<Stored> =>
  page.evaluate((k) => JSON.parse(localStorage.getItem('rubezh.save.' + k)!) as Stored, slot);

// Рамки хреста вибуху з останнього очищення канви: клітинки помаранчевого пунктиру (src/ui/battle.ts, drawItemZones)
async function watchBlast(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { cross: Set<string> };
    w.cross = new Set();
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, strokeRect } = proto;
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) w.cross.clear();
      clearRect.apply(this, a);
    };
    proto.strokeRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof strokeRect>): void {
      if (this.canvas.id === 'battle' && this.strokeStyle === 'rgba(255, 159, 64, 0.8)') {
        const cell = this.canvas.width / 20;
        w.cross.add(`${Math.round((a[0] - 2) / cell)},${Math.round((a[1] - 2) / cell)}`);
      }
      strokeRect.apply(this, a);
    };
  });
  return () => page.evaluate(() => [...(window as unknown as { cross: Set<string> }).cross].sort());
}

for (const mode of ['миша', 'палець', 'клавіші'] as const) {
  test.describe(`п83.7: шлях «Крота» — ${mode}`, () => {
    test.use(
      mode === 'палець'
        ? { viewport: { width: 834, height: 1194 }, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } }
        : { viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } }
    );

    test(`«Кузня» без протоколу 60 кр. і 16 тіків, видача, пуск, незапущений лишається — ${mode} (EARS 1, 9, 17, 20)`, async ({ page }) => {
      const errors = watchErrors(page);
      const lines = await watchLog(page);
      const cross = await watchBlast(page);
      const p = createParty(4, 'норма');
      p.econ.money = 500;
      await openGeo(page, serializeParty(p));
      await openForge(page, mode);
      await press(page, '#rc-itm-mole', mode);
      // 60 кр. і 16 тіків — числа ADR-0368 літералами; на сторінці — з бонусами партії (правило ядра)
      const price = forgePrice(60, p.campaign.preset, p.campaign.regions);
      await expect(page.locator('#rc-itm-mole'), 'ціна на плитці, без замка').toContainText(`${price} кр.`);
      await expect(page.locator('#rc-itm-mole')).not.toContainText('🔒');
      await press(page, '#btn-order-mole', mode);
      await expect(page.locator('#forge-queue')).toContainText('Кріт');
      await press(page, '#btn-order-mole', mode);
      await press(page, '#bv-close', mode);
      const ticks = forgeTicks(16, p.research, p.base, p.campaign.regions);
      const chip = (n: number) => page.locator(`#forge-store [role="img"][aria-label="Кріт ${n}"]`);
      await ticksOnPage(page, ticks - 1);
      await openForge(page, mode);
      await expect(page.locator('#forge-store [role="img"]'), 'на тік раніше складу ще немає').toHaveCount(0);
      await press(page, '#bv-close', mode);
      await ticksOnPage(page, 1);
      await openForge(page, mode);
      await expect(chip(1), 'строк першого минув').toBeVisible();
      await press(page, '#bv-close', mode);
      await ticksOnPage(page, ticks);
      await openForge(page, mode);
      await expect(chip(2), 'обидва на складі').toBeVisible();
      await press(page, '#bv-close', mode);
      await tickToProbe(page);
      await page.locator('#ops button.mission').first().click();
      await expect(page.locator('#loadout-dialog .lo-card.on')).toBeVisible();
      const squad = await page.locator('.lo-card').evaluateAll((c) => c.map((x) => (x as HTMLElement).dataset.unit!));
      const [one, two] = squad as [string, string];
      for (const id of [one, two]) {
        while ((await page.locator('.lo-card.on').getAttribute('data-unit')) !== id) await press(page, '#btn-lo-next', mode);
        await press(page, `#btn-lo-i-${id}-mole`, mode);
        await expect(page.locator(`#btn-lo-i-${id}-mole`)).toHaveAttribute('aria-pressed', 'true');
      }
      await press(page, '#btn-deploy', mode);
      await expect(page.locator('#battle-panel')).toBeVisible();
      // перший пускає, другий — ні; тоді весь загін евакуюється
      await press(page, `#bsquad .sq-card[data-unit="${one}"]`, mode);
      if (mode === 'клавіші') await page.keyboard.press('x');
      else {
        await press(page, '#btn-tactics', mode);
        await press(page, '#btn-mole', mode);
      }
      const info = page.locator('#binfo');
      await expect(info).toHaveText(REFUSAL.uk.arm);
      const canvas = page.locator('#battle');
      await canvas.scrollIntoViewIfNeeded();
      const own = (await canvas.boundingBox())!;
      const at = (x: number, y: number) => ({ x: ((x + 0.5) * own.width) / MISSION_MAP_W, y: ((y + 0.5) * own.height) / MISSION_MAP_H });
      const tap = (x: number, y: number): Promise<void> =>
        mode === 'палець' ? canvas.tap({ position: at(x, y) }) : canvas.click({ position: at(x, y) });
      // перша клітинка, яку гра приймає
      let to: Vec2 | null = null;
      for (let y = 1; y < MISSION_MAP_H - 1 && to === null; y += 2)
        for (let x = 1; x < MISSION_MAP_W - 1 && to === null; x += 2) {
          await tap(x, y);
          if ((await info.textContent()) === REFUSAL.uk.confirm) to = { x, y };
        }
      expect(to, 'клітинка для пуску').not.toBeNull();
      // хрест вибуху під вибраною клітинкою (EARS 20): п'ять клітинок гранати в межах поля
      const want = grenadeZone(to!)
        .filter((c) => c.x >= 0 && c.y >= 0 && c.x < MISSION_MAP_W && c.y < MISSION_MAP_H)
        .map((c) => `${c.x},${c.y}`)
        .sort();
      await expect.poll(cross, { message: 'хрест вибуху' }).toEqual(want);
      if (mode === 'миша') {
        // і під вказівником, ще без тапу: інша клітинка — інший хрест
        const other = { x: to!.x + 3, y: to!.y + 2 };
        await canvas.hover({ position: at(other.x, other.y) });
        const hovered = grenadeZone(other)
          .map((c) => `${c.x},${c.y}`)
          .sort();
        await expect.poll(cross, { message: 'хрест під вказівником' }).toEqual(hovered);
      }
      await expect(page.locator('#log'), 'перший тап не пускає').not.toContainText('пускає «Крота»');
      await tap(to!.x, to!.y);
      await expect.poll(async () => (await lines()).filter((l) => l.includes('пускає «Крота»'))).toHaveLength(1);
      await press(page, '#btn-tactics', mode);
      await expect(page.locator('#btn-mole'), 'раз на бій').toBeDisabled();
      for (const id of squad) {
        await press(page, `#bsquad .sq-card[data-unit="${id}"]`, mode);
        await press(page, '#btn-evac', mode);
      }
      await press(page, '#btn-evac-yes', mode);
      await expect(page.locator('#bresult')).toContainText('ЕВАКУЙОВАНО');
      await leaveBattle(page, mode === 'палець');
      const { store, equipped } = (await stored(page, 'auto')).state.workshop;
      expect(store.mole, 'на складі нічого: обидва видано').toBe(0);
      expect(equipped[one]?.mole, 'пущений витрачено').toBeUndefined();
      expect(equipped[two]?.mole, 'непущений лишився при бійці').toBe(true);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- сейв попередньої версії (EARS 18) ----------------------------------------------------------------------------------

test('сейв v1.19.0 вантажиться, «Кузня» показує «Крота», бій іде, версія — 9 (EARS 17, 18)', async ({ page }) => {
  const errors = watchErrors(page);
  const file = readFileSync(new URL('./save-v1.19.0.json', import.meta.url), 'utf8'); // записаний кодом тегу (Т.697)
  expect(file, 'еталон без «Крота»').not.toContain('mole');
  await openGeo(page, file);
  await openForge(page, 'миша');
  await expect(page.locator('#rc-itm-mole')).toBeVisible();
  await page.locator('#bv-close').click();
  await tickToProbe(page);
  await page.locator('#ops button.mission').first().click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await page.locator('#btn-end').click();
  await expect(page.locator('#bctx-turn')).toHaveText('хід 2 · загін', { timeout: 60_000 });
  const now = await stored(page, 'auto');
  expect(now.version).toBe(9);
  expect(now.state.workshop.store.mole).toBe(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});
