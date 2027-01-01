// e2e/phase90.scenario.ts — гейти відповідей демонів (Фаза 90, ADR-0379; п90.6, Т.843): «Око збиває» «Жайвора», «Літуни
// не зводять» «Крота», Погляд Розриву. Тексти ADR-0379 п. 17 — літералами: зміна тексту валить гейт.
// Кожен EARS ADR-0379 — гейт тут чи названа причина, чому його тут немає:
// - 1, 2, 12, 13 (детермінізм, «вимкнено», супровід «Серця», вимір) — ядро, party-bot і п90.4: на екрані не видно; кожен
//   тест тут веде дзеркало ядра, тож сторінка й ядро Node дають той самий бій;
// - 3 (Око стріляє по «Жайвору») — «Жайвір»: збитий» трьома мовами, «Заслін», ««Авто»»;
// - 4 (демони бачать загін — Око апарата не чіпає) — ai-answers.test: на екрані це відсутність рядка;
// - 5 (трутень чи Око не зводить «Крота») — «трутень на «Кроті»», «Заслін» (Око), ««Авто»»; пуск під невидимим літуном і
//   ворог, що стає на ту саму міну потім, — mole.test; 6 (ШІ міни не бачить) — mole.test «демони міни не бачать»;
// - 7 (заклинач відкриває знак) — «Погляд Розриву» трьома мовами; 8 (огляд, відлік, смерть заклинача) — ai-answers.test;
//   зона й туман на полі — «знак у тумані»;
// - 9 (постріл бійця, знак і зона видно) — «Погляд Розриву», «знак у тумані», «вікна»; число відліку на знаку, рамка цілі
//   й «без нової плитки» — render.frames.test і toolbar.test: тут їх не перевіряють;
// - 10 (усі види бою) — «Заслін» (лише Око: заклинача, а з ним і знака, там немає); «Серце» — party-bot і вимір п90.4:
//   тим самим кодом ядра;
// - 11 («Авто» знімає знак) — ««Авто» знімає Погляд Розриву»;
// - 14 (назва, рядки, «Як грати» ≤ 736 px) — тут і в answers-p90-3.test; висота — acceptance, phase49, german.scenario;
// - 15 (сейви, вага, віхи) — phase84, item-pics, phase48: п90 їх не міняв; 16 (тести бою) — ai-answers.test.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DemoSteps } from '../src/core/ai-bot';
import {
  distance,
  hasLineOfSight,
  launchMole,
  launchSkylark,
  shootRiftSight,
  sideSees,
  type GameState,
  type Unit,
  type Vec2,
} from '../src/core/combat';
import { WORLD_H, WORLD_W } from '../src/core/geo';
import { INCIDENT_WINDOW_MINUTES, type IncidentType } from '../src/core/incidents';
import { findPath, sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { regionOf, type RegionId } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { equipItem } from '../src/core/workshop';
import { CoreMirror } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const BCELL = 48; // світова клітинка поля (src/ui/battle.ts)
const MOLE_PIC = readFileSync(new URL('../assets/mole.webp', import.meta.url)).toString('base64');
const LARK_ZONE = 'rgba(84, 224, 255, 0.85)'; // пунктир огляду «Жайвора» (src/render-skylark.ts)
const SIGN_ZONE = 'rgba(208, 123, 255, 0.85)'; // пурпуровий пунктир знака демонів

const TEXT = {
  uk: {
    path: /Шлях: \d+ AP — /,
    twice: /^Повторний тап у цю клітинку/,
    larkShot: '→ «Жайвір» (',
    larkDown: (c: Vec2) => `⌖ «Жайвора» збито над (${c.x}, ${c.y})`,
    sight: (c: Vec2) => `відкриває Погляд Розриву над (${c.x}, ${c.y})`,
    hint: 'Погляд Розриву: демони бачать у радіусі 4; постріл знімає',
    confirm: /^~\d+% · повторний тап у знак — постріл \(.+\)\.$/,
    done: /→ Погляд Розриву \(.+\): (знято|промах)\. AP /,
    cleared: 'знято',
    sightShot: '→ Погляд Розриву (',
    sightEnd: '◬ Погляд Розриву згас',
  },
  en: {
    path: /Path: \d+ AP — /,
    twice: /^Tap this cell again/,
    larkShot: '→ Skylark (',
    larkDown: (c: Vec2) => `⌖ The Skylark is shot down over (${c.x}, ${c.y})`,
    sight: (c: Vec2) => `opens a Rift Sight over (${c.x}, ${c.y})`,
    hint: 'Rift Sight: demons see within radius 4; a shot clears it',
    confirm: /^~\d+% · tap the sign again to fire \(.+\)\.$/,
    done: /→ Rift Sight \(.+\): (cleared|miss)\. AP /,
    cleared: 'cleared',
    sightShot: '→ Rift Sight (',
    sightEnd: '◬ The Rift Sight is gone',
  },
  de: {
    path: /Weg: \d+ AP — /,
    twice: /^Tippe dieses Feld/,
    larkShot: '→ Lerche (',
    larkDown: (c: Vec2) => `⌖ Die Lerche wird über (${c.x}, ${c.y}) abgeschossen`,
    sight: (c: Vec2) => `öffnet eine Risssicht über (${c.x}, ${c.y})`,
    hint: 'Risssicht: Dämonen sehen im Radius 4; ein Schuss löscht sie',
    confirm: /^~\d+\s% · tippe das Zeichen noch einmal zum Feuern an \(.+\)\.$/,
    done: /→ Risssicht \(.+\): (entschärft|daneben)\. AP /,
    cleared: 'entschärft',
    sightShot: '→ Risssicht (',
    sightEnd: '◬ Die Risssicht ist fort',
  },
} as const satisfies Record<Lang, unknown>;

// --- сцени (перебір по ядру; умову кожної стережуть передумови) ---------------------------------------------------------

// Кожен із трьох перших бійців має «Жайвора» й «Крота»
function kit(p: Party): void {
  for (const unit of p.roster.soldiers.slice(0, 3))
    for (const id of ['skylark', 'mole'] as const) {
      p.workshop.store[id] += 1;
      equipItem(p.workshop, unit, id);
    }
}

interface Scene {
  save: string;
  button: string; // кнопка запуску місії в «Операціях»
  build: () => CoreMirror; // та сама місія в новому дзеркалі
}

// Місія першого приземленого зонда за загрози threat
function probeScene(seed: number, threat: number): Scene {
  const p = createParty(seed, 'норма');
  kit(p);
  const geo = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && geo.targets().length === 0; i++) geo.tick();
  const probe = geo.targets()[0]!.id;
  p.campaign.threat = threat;
  const save = serializeParty(p);
  const build = (): CoreMirror => {
    const m = new CoreMirror(0, 'норма', deserializeParty(save));
    m.launch(probe);
    return m;
  };
  return { save, button: `#op-probe-${probe} button.mission`, build };
}

// Інцидент type у районі region; сід місії — від id інциденту й хвилини запуску (minute)
function raidScene(type: IncidentType, region: RegionId, minute: number, threat: number): Scene {
  const p = createParty(4, 'норма');
  kit(p);
  p.geo.minute += minute;
  const cells = Array.from({ length: WORLD_W * WORLD_H }, (_, i) => ({ x: i % WORLD_W, y: Math.floor(i / WORLD_W) }));
  const pos = cells.find((c) => regionOf(c) === region)!;
  const at = p.geo.minute;
  p.campaign.incidents.list = [{ id: 'incident1', type, region, pos, spawnedAt: at, expiresAt: at + INCIDENT_WINDOW_MINUTES }];
  p.campaign.incidents.nextId = 2;
  p.campaign.threat = threat;
  const save = serializeParty(p);
  const build = (): CoreMirror => {
    const m = new CoreMirror(0, 'норма', deserializeParty(save));
    m.launchIncident('incident1');
    return m;
  };
  return { save, button: '#btn-incident-incident1', build };
}

// Заклинач відкриває знак на (6, 0) першим ходом демонів; s1 дістає його звідси швидким пострілом
const SIGHT = (): Scene => raidScene('диверсія', 'south', 137, 36);
const SIGN: Vec2 = { x: 6, y: 0 };

// --- сторінка ----------------------------------------------------------------------------------------------------------

const unitOf = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
const card = (page: Page, id: string) => page.locator(`#bsquad .sq-card[data-unit="${id}"]`);
const select = (page: Page, id: string): Promise<void> => card(page, id).click();
const center = async (page: Page, c: Vec2): Promise<{ x: number; y: number }> => {
  const box = (await page.locator('#battle').boundingBox())!;
  return { x: ((c.x + 0.5) * box.width) / MISSION_MAP_W, y: ((c.y + 0.5) * box.height) / MISSION_MAP_H };
};
// Клітинку — насеред вікна: у низькому вікні верхній ряд поля інакше лишається під шапкою
const tapCell = async (page: Page, c: Vec2): Promise<void> => {
  const position = await center(page, c);
  await page
    .locator('#battle')
    .evaluate((el, y) => window.scrollBy(0, el.getBoundingClientRect().top + y - window.innerHeight / 2), position.y);
  await page.locator('#battle').click({ position });
};
// Перший тап по клітинці: поки грає анімація, клітинка мовчить (Т.121), тож тапаємо, доки підказка не відповість
async function firstTap(page: Page, c: Vec2, answer: string | RegExp): Promise<void> {
  await expect(async () => {
    await tapCell(page, c);
    await expect(page.locator('#binfo')).toContainText(answer, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
}
// HP і AP бійця на картці — як у дзеркалі (максимум AP — з надбавками, тож звіряється лише поточний)
async function expectCard(page: Page, s: GameState, id: string): Promise<void> {
  const { hp, maxHp, ap, alive } = unitOf(s, id);
  const want = alive ? new RegExp(`: HP ${hp}/${maxHp} · AP ${ap}/`) : /: (загин|killed|gefallen)/;
  await expect(card(page, id)).toHaveAttribute('aria-label', want);
}
async function expectSquad(page: Page, s: GameState): Promise<void> {
  for (const u of s.units.filter((x) => x.side === 'player' && !x.objective && !x.civilian)) await expectCard(page, s, u.id);
}

async function openGeo(page: Page, save: string, lang: Lang): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703: гейти звичайного вигляду
    localStorage.setItem('rubezh.settings.fullBattle', '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.goto(`./?lang=${lang}`);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function deploy(page: Page, sc: Scene, lang: Lang = 'uk'): Promise<CoreMirror> {
  await openGeo(page, sc.save, lang);
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.click();
  await page.locator(sc.button).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  return sc.build();
}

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
  await firstTap(page, to, TEXT.uk.path);
  await tapCell(page, to);
  m.move(unitOf(m.state, id), { cell: to, path, cost: path.length });
  await expectCard(page, m.state, id);
}
// Пуск апарата з картки «Тактика» на сторінці й у ядрі
async function deviceBoth(page: Page, m: CoreMirror, id: string, device: 'mole' | 'skylark', to: Vec2, lang: Lang = 'uk'): Promise<void> {
  await select(page, id);
  await page.locator('#btn-tactics').click();
  await page.locator('#btn-' + device).click();
  await firstTap(page, to, TEXT[lang].twice);
  await tapCell(page, to);
  if (device === 'mole') launchMole(m.state, id, to);
  else launchSkylark(m.state, id, to);
  await expectCard(page, m.state, id);
}

// Усі рядки журналу, які коли-небудь були на сторінці: сам журнал короткий і витісняє старі
async function watchLog(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { lines: Set<string> };
    w.lines = new Set();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('#log *')) {
        if (el.children.length !== 0 || el.textContent === '') continue;
        w.lines.add(el.textContent!);
        if (el.closest('.win') !== null) w.lines.add('win|' + el.textContent!);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  return () => page.evaluate(() => [...(window as unknown as { lines: Set<string> }).lines]);
}
const logged = async (lines: () => Promise<string[]>, text: string): Promise<boolean> => (await lines()).some((l) => l.includes(text));

// Останній кадр поля (від повного очищення канви): клітинки знаків (пурпурова зіниця, src/render-sight.ts) і кольори обводів
interface Frame {
  signs: string[];
  strokes: string[];
}
async function watchFrame(page: Page): Promise<() => Promise<Frame>> {
  await page.addInitScript((cell) => {
    const w = window as unknown as { frame: { signs: Set<string>; strokes: Set<string> } };
    w.frame = { signs: new Set(), strokes: new Set() };
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, stroke, arc } = proto;
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) {
        w.frame.signs.clear();
        w.frame.strokes.clear();
      }
      clearRect.apply(this, a);
    };
    proto.stroke = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
      if (this.canvas.id === 'battle') w.frame.strokes.add(String(this.strokeStyle));
      (stroke as (...x: unknown[]) => void).apply(this, a);
    };
    proto.arc = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof arc>): void {
      // зіниця — радіус 2,5; центр знака на 10 px вищий за центр клітинки (біля верхнього краю — притиснутий)
      if (this.canvas.id === 'battle' && a[2] === 2.5 && this.fillStyle === '#d07bff')
        w.frame.signs.add(`${Math.floor(a[0] / cell)},${Math.max(0, Math.round((a[1] + 10) / cell - 0.5))}`);
      arc.apply(this, a);
    };
  }, BCELL);
  return () =>
    page.evaluate(() => {
      const f = (window as unknown as { frame: { signs: Set<string>; strokes: Set<string> } }).frame;
      return { signs: [...f.signs], strokes: [...f.strokes] };
    });
}
// Чи намальовано це на полі зараз: вибір бійця перемальовує поле. Кадри анімації ще якийсь час тримають попередній
// вигляд, тож твердження — з очікуванням
const signsOn = (page: Page, frame: () => Promise<Frame>, id: string, what: string) =>
  expect.poll(async () => (await select(page, id), (await frame()).signs), what);
const strokesOn = (page: Page, frame: () => Promise<Frame>, id: string, what: string) =>
  expect.poll(async () => (await select(page, id), (await frame()).strokes), what);
// Скільки разів останній кадр поля малював «Крота» (assets/mole.webp, data: у збірці)
async function watchMole(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript((data) => {
    const w = window as unknown as { moles: number };
    w.moles = 0;
    const proto = CanvasRenderingContext2D.prototype;
    const draw = proto.drawImage as (...a: unknown[]) => void;
    const { clearRect } = proto;
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (this.canvas.id === 'battle' && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) w.moles = 0;
      clearRect.apply(this, a);
    };
    proto.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
      if (a[0] instanceof HTMLImageElement && a[0].src.endsWith(data)) w.moles++;
      draw.apply(this, a);
    };
  }, MOLE_PIC);
  return () => page.evaluate(() => (window as unknown as { moles: number }).moles);
}

const larksDown = (s: GameState): number => s.log.filter((e) => e.type === 'skylark_end' && e.shot === true).length;
const signOf = (s: GameState) => s.skylarks?.find((l) => l.side === 'alien');
// Трутень чи Око стоїть на своїй міні загону
const flyerOnMole = (s: GameState): boolean =>
  s.units.some(
    (u) =>
      u.alive &&
      (u.kind === 'swarm' || u.kind === 'eye') &&
      (s.traps ?? []).some((t) => t.kind === 'mole' && t.side === 'player' && t.pos.x === u.pos.x && t.pos.y === u.pos.y)
  );

test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

// --- «Око збиває» (EARS 3, 14) -----------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`«Жайвір» збитий: Око стріляє, рядки журналу, зона зникла — ${lang}`, async ({ page }) => {
    const errors = watchErrors(page);
    const lines = await watchLog(page);
    const frame = await watchFrame(page);
    const m = await deploy(page, probeScene(54, 36), lang);
    const s = m.state;
    const at = { x: 9, y: 7 };
    await deviceBoth(page, m, 's1', 'skylark', at, lang);
    await strokesOn(page, frame, 's2', 'передумова: апарат висить, пунктир його огляду є').toContain(LARK_ZONE);

    await endTurnBoth(page, m);
    expect(larksDown(s), 'передумова сцени: Око влучає').toBe(1);
    expect(
      s.log.some((e) => e.type === 'shot' && s.units.find((u) => u.id === e.shooterId)!.side === 'alien'),
      'передумова: по загону демони не стріляли'
    ).toBe(false);
    await expect.poll(() => logged(lines, TEXT[lang].larkShot), TEXT[lang].larkShot).toBe(true);
    await expect.poll(() => logged(lines, TEXT[lang].larkDown(at)), TEXT[lang].larkDown(at)).toBe(true);
    await strokesOn(page, frame, 's2', 'огляду апарата більше немає').not.toContain(LARK_ZONE);
    if (lang === 'uk') await expect(page.locator('#bturn'), 'підсумок не каже, що демони не атакували').not.toContainText('не атакували');
    await expectSquad(page, s);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

// --- «Літуни не зводять» (EARS 5) --------------------------------------------------------------------------------------

test('трутень на «Кроті»: вибуху немає, міна лежить на полі', async ({ page }) => {
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const moles = await watchMole(page);
  const m = await deploy(page, probeScene(29, 36));
  const s = m.state;
  const at = { x: 11, y: 3 };
  await deviceBoth(page, m, 's1', 'mole', at);
  await endTurnBoth(page, m);
  expect(flyerOnMole(s), 'передумова сцени: трутень став на міну').toBe(true);
  expect(s.units.find((u) => u.alive && u.pos.x === at.x && u.pos.y === at.y)?.kind, 'передумова: це трутень').toBe('swarm');
  await expect.poll(async () => (await select(page, 's2'), moles()), 'міна намальована').toBe(1);
  await expectSquad(page, s);
  expect(await logged(lines, 'пускає «Крота»'), 'передумова: журнал читається').toBe(true);
  expect((await lines()).filter((l) => l.includes('«Кріт» вибухає'))).toEqual([]);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- Погляд Розриву (EARS 7, 9, 14) ------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`Погляд Розриву: знак і зона на полі, підказка, постріл по знаку знімає його — ${lang}`, async ({ page }) => {
    const errors = watchErrors(page);
    const lines = await watchLog(page);
    const frame = await watchFrame(page);
    const m = await deploy(page, SIGHT(), lang);
    const s = m.state;
    const key = `${SIGN.x},${SIGN.y}`;
    await endTurnBoth(page, m);
    expect(signOf(s)?.pos, 'передумова сцени: заклинач відкрив знак').toEqual(SIGN);
    await expect.poll(() => logged(lines, TEXT[lang].sight(SIGN)), TEXT[lang].sight(SIGN)).toBe(true);
    await signsOn(page, frame, 's1', 'знак над своєю клітинкою').toEqual([key]);
    await strokesOn(page, frame, 's1', 'пурпурова зона').toContain(SIGN_ZONE);

    const binfo = page.locator('#binfo');
    await firstTap(page, SIGN, TEXT[lang].hint);
    await expect(binfo).toHaveText(TEXT[lang].hint);
    await page.keyboard.press('1');
    await tapCell(page, SIGN);
    await expect(binfo).toHaveText(TEXT[lang].confirm);
    await expectCard(page, s, 's1'); // перший тап у режимі — без пострілу
    await tapCell(page, SIGN);
    const { hit } = shootRiftSight(s, 's1', SIGN, 'snap');
    expect(hit, 'передумова сцени: влучання').toBe(true);
    await expect(binfo).toHaveText(TEXT[lang].done);
    await expect(binfo).toContainText(TEXT[lang].cleared);
    await expectCard(page, s, 's1');
    await expect.poll(() => logged(lines, TEXT[lang].sightShot), TEXT[lang].sightShot).toBe(true);
    await expect.poll(() => logged(lines, TEXT[lang].sightEnd), TEXT[lang].sightEnd).toBe(true);
    await signsOn(page, frame, 's2', 'знака немає').toEqual([]);
    await strokesOn(page, frame, 's2', 'зони немає').not.toContain(SIGN_ZONE);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}

test('знак у тумані: загін відійшов — знак і зона видно, підказка є, постріл відмовляє', async ({ page }) => {
  const errors = watchErrors(page);
  const frame = await watchFrame(page);
  const m = await deploy(page, SIGHT());
  const s = m.state;
  await endTurnBoth(page, m);
  expect(signOf(s)?.pos, 'передумова сцени').toEqual(SIGN);
  expect(sideSees(s, 'player', SIGN), 'передумова: поки що клітинку видно').toBe(true);
  await walkBoth(page, m, 's1', { x: 0, y: 10 });
  await walkBoth(page, m, 's2', { x: 0, y: 9 });
  await walkBoth(page, m, 's3', { x: 1, y: 10 });
  await endTurnBoth(page, m); // AP знову є, а знак ще тримається хід
  expect(signOf(s)?.pos, 'передумова: знак ще висить').toEqual(SIGN);
  expect(sideSees(s, 'player', SIGN), 'передумова: клітинка в тумані').toBe(false);
  await signsOn(page, frame, 's1', 'знак видно й у тумані').toEqual([`${SIGN.x},${SIGN.y}`]);
  await strokesOn(page, frame, 's1', 'зону видно').toContain(SIGN_ZONE);

  const binfo = page.locator('#binfo');
  await firstTap(page, SIGN, TEXT.uk.hint);
  const u = unitOf(s, 's1');
  await page.keyboard.press('1');
  await tapCell(page, SIGN);
  const far = distance(u.pos, SIGN) > u.weapon.range;
  expect(far || !hasLineOfSight(s, u.pos, SIGN, 'player'), 'передумова: звідси не дістати').toBe(true);
  await expect(binfo).toHaveText(far ? `Знак поза дальністю зброї (${u.weapon.range} клітинок).` : 'Немає лінії вогню до знака.');
  await expectCard(page, s, 's1'); // відмова — AP на місці
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Заслін» (EARS 10) ------------------------------------------------------------------------------------------------

test('«Заслін»: Око хвилі збиває «Жайвора»', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const frame = await watchFrame(page);
  const m = await deploy(page, raidScene('заслін', 'east', 10, 40));
  const s = m.state;
  await endTurnBoth(page, m);
  await endTurnBoth(page, m);
  const at = { x: 0, y: 0 };
  await deviceBoth(page, m, 's1', 'skylark', at);
  await endTurnBoth(page, m);
  expect(larksDown(s), 'передумова сцени: Око влучає').toBe(1);
  await expect.poll(() => logged(lines, TEXT.uk.larkDown(at))).toBe(true);
  await strokesOn(page, frame, 's1', 'огляду апарата більше немає').not.toContain(LARK_ZONE);
  await expectSquad(page, s);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('«Заслін»: Око на «Кроті» — вибуху немає', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const moles = await watchMole(page);
  const m = await deploy(page, raidScene('заслін', 'east', 14, 40));
  const s = m.state;
  for (let i = 0; i < 3; i++) await endTurnBoth(page, m);
  await deviceBoth(page, m, 's3', 'mole', { x: 11, y: 4 });
  await endTurnBoth(page, m);
  expect(flyerOnMole(s), 'передумова сцени: Око стало на міну').toBe(true);
  const who = s.units.find((u) => u.alive && u.side === 'player' && !u.objective)!.id;
  await expect.poll(async () => (await select(page, who), moles()), 'міна намальована').toBe(1);
  expect(await logged(lines, 'пускає «Крота»'), 'передумова: журнал читається').toBe(true);
  expect((await lines()).filter((l) => l.includes('«Кріт» вибухає'))).toEqual([]);
  await expectSquad(page, s);
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- «Авто» (EARS 3, 5, 11) --------------------------------------------------------------------------------------------

// Бій «Авто» в ядрі: той самий DemoSteps, що й плитка «Авто»; повертає, чи ставав літун на міну
function autoRun(sc: Scene): { state: GameState; outcome: string; flew: boolean } {
  const m = sc.build();
  const steps = new DemoSteps(240, false);
  let flew = false;
  while (m.outcome() === 'триває') {
    const { over } = steps.step(m.state);
    flew ||= flyerOnMole(m.state);
    if (over) break;
  }
  return { state: m.state, outcome: m.outcome(), flew };
}

test('«Авто» знімає Погляд Розриву, а Око збиває «Жайвора»', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const sc = raidScene('гніздо', 'east', 1743, 56);
  const run = autoRun(sc);
  expect(larksDown(run.state), 'передумова: Око збиває апарат').toBeGreaterThan(0);
  expect(
    run.state.log.some((e) => e.type === 'rift_sight_end' && e.shot === true),
    'передумова: бот знімає знак пострілом'
  ).toBe(true);
  expect(run.outcome, 'передумова: бій кінчається').toBe('поразка');

  await deploy(page, sc);
  await page.locator('#btn-auto-battle').click();
  await expect(page.locator('#bresult .banner')).toContainText('ІНЦИДЕНТ ПРОВАЛЕНО', { timeout: 150_000 });
  for (const text of [TEXT.uk.larkShot, '«Жайвора» збито над', 'відкриває Погляд Розриву', TEXT.uk.sightShot])
    expect(await logged(lines, text), text).toBe(true);
  // рядок кінця знака зелений лише після пострілу: згаслий за відліком — без класу
  await expect.poll(() => logged(lines, 'win|' + TEXT.uk.sightEnd), 'знак знято пострілом').toBe(true);
  await expect(page.locator('#bctx-turn'), 'бій тієї самої довжини, що в ядрі').toContainText(`${run.state.turn} ·`);
  expect(errors, errors.join(' | ')).toEqual([]);
});

test('«Авто»: літун на «Кроті», міни вибухають там само, де в ядрі', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const lines = await watchLog(page);
  const sc = raidScene('ретранслятор', 'east', 545, 56);
  const run = autoRun(sc);
  expect(run.flew, 'передумова сцени: літун ставав на міну без вибуху').toBe(true);
  expect(run.outcome, 'передумова: бот виграє').toBe('перемога');

  await deploy(page, sc);
  await page.locator('#btn-auto-battle').click();
  await expect(page.locator('#bresult .banner')).toContainText('✓', { timeout: 150_000 });
  await expect(page.locator('#bctx-turn'), 'бій тієї самої довжини, що в ядрі').toContainText(`${run.state.turn} ·`);
  // міни вибухнули там само, де в ядрі: під літуном вибуху не було й на сторінці
  const blasts = run.state.log.flatMap((e) => (e.type === 'grenade' && e.mine ? [`(${e.center.x}, ${e.center.y})`] : []));
  expect(blasts.length, 'передумова: міни в цьому бою теж вибухають').toBeGreaterThan(0);
  const onPage = async (): Promise<string[]> => (await lines()).flatMap((l) => l.match(/«Кріт» вибухає в (\(\d+, \d+\))/)?.[1] ?? []);
  await expect.poll(async () => [...new Set(await onPage())].sort()).toEqual([...new Set(blasts)].sort());
  expect(errors, errors.join(' | ')).toEqual([]);
});

// --- вікна п90.1 і п90.3: рядки знака не зсувають бою -----------------------------------------------------------------

// Найдовші тексти — німецькі; найвужче вікно — ще й українською та англійською
const WINDOWS = [
  { width: 320, height: 568, touch: true, langs: LANGS },
  { width: 360, height: 640, touch: true, langs: ['de'] },
  { width: 375, height: 667, touch: true, langs: ['de'] },
  { width: 440, height: 956, touch: true, langs: ['de'] },
  { width: 956, height: 440, touch: true, langs: ['de'] },
  { width: 610, height: 612, touch: true, langs: ['de'] },
  { width: 678, height: 768, touch: true, langs: ['de'] },
  { width: 950, height: 500, touch: true, langs: ['de'] },
  { width: 834, height: 1194, touch: true, langs: ['de'] },
  { width: 1024, height: 768, touch: true, langs: ['de'] },
  { width: 1194, height: 834, touch: true, langs: ['de'] },
  { width: 1366, height: 768, touch: false, langs: ['de'] },
] as const;

// Місце поля в документі, висота й ширина прокрутки сторінки, висота й обрізаний текст підказки
const geometry = (page: Page): Promise<{ doc: number; wide: number; field: number[]; line: number; cut: boolean }> =>
  page.evaluate(() => {
    const d = document.documentElement;
    const r = document.querySelector('#battle')!.getBoundingClientRect();
    const i = document.querySelector('#binfo')!;
    return {
      doc: d.scrollHeight,
      wide: Math.max(0, d.scrollWidth - d.clientWidth),
      field: [r.x + window.scrollX, r.y + window.scrollY, r.width, r.height].map(Math.round),
      line: Math.round(i.getBoundingClientRect().height),
      cut: i.scrollWidth > i.clientWidth + 1 || i.scrollHeight > i.clientHeight + 1,
    };
  });

for (const win of WINDOWS) {
  for (const lang of win.langs) {
    test.describe(`вікна — ${win.width} × ${win.height} — ${lang}`, () => {
      test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });

      test('підказка, підтвердження й постріл по знаку не зсувають бою', async ({ page }) => {
        const errors = watchErrors(page);
        const frame = await watchFrame(page);
        const m = await deploy(page, SIGHT(), lang);
        await endTurnBoth(page, m);
        await signsOn(page, frame, 's1', 'знак на полі').toEqual([`${SIGN.x},${SIGN.y}`]);
        // Еталон — звичайний рядок вибраного бійця: рядки знака не вищі за нього, поле на місці, сторінка не виростає
        const base = await geometry(page);
        expect(base.wide, 'без горизонтальної прокрутки').toBe(0);
        const same = async (what: string): Promise<void> => {
          const g = await geometry(page);
          expect([g.wide, g.field], what + ': бій на місці').toEqual([0, base.field]);
          expect(g.line, what + ': підказка не вища за звичайну').toBeLessThanOrEqual(base.line);
          expect(g.doc, what + ': сторінка не виросла').toBeLessThanOrEqual(base.doc);
          expect(g.cut, what + ': текст не обрізано').toBe(false);
        };
        const binfo = page.locator('#binfo');
        await firstTap(page, SIGN, TEXT[lang].hint);
        await same('підказка');
        await page.locator('#btn-snap').click();
        await tapCell(page, SIGN);
        await expect(binfo).toHaveText(TEXT[lang].confirm);
        await same('підтвердження');
        await tapCell(page, SIGN);
        await expect(binfo).toHaveText(TEXT[lang].done);
        await same('постріл');
        expect(errors, errors.join(' | ')).toEqual([]);
      });
    });
  }
}
