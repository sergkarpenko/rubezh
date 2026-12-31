// e2e/live-battle.scenario.ts
// п43.6 (Т.431): гейти Фази 43 «Живий бій» (ADR-0282) у справжньому бою — досі їх тримали лише vitest модулів UI:
// смуга «ХІД ДЕМОНІВ» над полем (п43.2), вікно результату над полем (п43.3), «промах» біля цілі, спалах силуета цілі
// й поява покликаного ворога (п43.4), куля в корпус і дуло з боку цілі (п43.5). Партія — сценарій перевірки
// (ADR-0172), дзеркало ядра (`CoreMirror`, ADR-0080) веде ту саму партію в Node. Ефекти канви видно лише в пікселях,
// тож сторінка до старту гри обгортає кілька методів `CanvasRenderingContext2D` і рахує те, що малюють лише ці кадри:
// лише на канві бою (`#battle`; геосцена малює вогні в режимі `lighter` і в бою): текст «промах» (`fillText`),
// кадр атласа в режимі `lighter` (спалах силуета), обвід розриву появи кольором `APPEAR_CORE` і відрізки ліній (трасер за «менше руху» —
// повна лінія від дула до цілі). Бій і ходи — літералами (скан `proto/`: склад місії, хто й коли влучає) — зміна
// правил чи ШІ валить гейт, а не тягне очікування за собою. Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import type { Unit, Vec2 } from '../src/core/combat';
import { GATE_MAP } from '../src/core/assault';
import { missionBonus } from '../src/core/economy';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { UNIT_TORSO_DY } from '../src/core/render-core';
import { scenarioParty, type ScenarioId } from '../src/core/scenarios';
import { CoreMirror } from './mirror';

const BCELL = 48; // px на клітинку бойовища (src/ui/grid.ts, ADR-0068) — координати кадру до перетворень канви
const APPEAR_CORE = '#ffb8e0'; // обвід розриву появи (src/render.ts, п43.4)

interface Fx {
  miss: number;
  lighter: number;
  rift: number;
  lines: [number, number, number, number][];
}
type FxWindow = Window & { __fx: Fx };

// Лічильники кадрів канви — до першого скрипта гри.
async function watchCanvas(page: Page): Promise<void> {
  await page.addInitScript((riftColor: string) => {
    const fx: Fx = { miss: 0, lighter: 0, rift: 0, lines: [] };
    (window as unknown as FxWindow).__fx = fx;
    const P = CanvasRenderingContext2D.prototype;
    const path = new WeakMap<CanvasRenderingContext2D, number[]>();
    const fillText = P.fillText;
    P.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, w?: number) {
      if (this.canvas.id === 'battle' && text === 'промах') fx.miss++;
      return w === undefined ? fillText.call(this, text, x, y) : fillText.call(this, text, x, y, w);
    };
    const drawImage = P.drawImage as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
    P.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (this.canvas.id === 'battle' && this.globalCompositeOperation === 'lighter') fx.lighter++;
      return drawImage.apply(this, a);
    } as typeof P.drawImage;
    const beginPath = P.beginPath;
    P.beginPath = function (this: CanvasRenderingContext2D) {
      path.set(this, []);
      return beginPath.call(this);
    };
    const moveTo = P.moveTo;
    P.moveTo = function (this: CanvasRenderingContext2D, x: number, y: number) {
      path.set(this, [x, y]);
      return moveTo.call(this, x, y);
    };
    const lineTo = P.lineTo;
    P.lineTo = function (this: CanvasRenderingContext2D, x: number, y: number) {
      path.get(this)?.push(x, y);
      return lineTo.call(this, x, y);
    };
    const stroke = P.stroke as (this: CanvasRenderingContext2D, ...a: unknown[]) => void;
    P.stroke = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (this.canvas.id !== 'battle') return stroke.apply(this, a);
      if (this.strokeStyle === riftColor) fx.rift++;
      const p = path.get(this);
      if (p !== undefined && p.length === 4 && fx.lines.length < 20000) fx.lines.push([p[0]!, p[1]!, p[2]!, p[3]!]);
      return stroke.apply(this, a);
    } as typeof P.stroke;
  }, APPEAR_CORE);
}

const readFx = (page: Page): Promise<Fx> => page.evaluate(() => (window as unknown as FxWindow).__fx);
const resetFx = (page: Page): Promise<unknown> =>
  page.evaluate(() => Object.assign((window as unknown as FxWindow).__fx, { miss: 0, lighter: 0, rift: 0, lines: [] }));

async function openScenario(page: Page, id: ScenarioId): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator(`.scenario-item[data-scenario="${id}"]`).click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function tap(page: Page, cell: Vec2): Promise<void> {
  const canvas = page.locator('#battle');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('Канва бою не відображається');
  await canvas.click({ position: { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H } });
}

// Бій: сценарій, тіків до вильоту, номер цілі — літералом зі скану (перепіновано сід чи склад місій — перепідібрати).
const BATTLES = {
  // перший постріл загону — промах, другий — влучання; обидва пологі (|dx| ≥ 2 і ≥ 1,5·|dy|), бій — перемога.
  // п59.2 (ADR-0314, пілоти бота змінили партії сценаріїв): пострілу з першого ходу немає в жодному сценарії (скан 0–100
  // тіків) — загін спершу передає `waitTurns` ходів демонам (до п59.2 — «source», 27 тіків, постріл з першого ходу)
  // п70.3 (Т.668): сід «kinds» 13 — 1 → 12 тіків, «left» 9 → 5
  // п73.5 (Т.696, бот бере «Рунника»): «shots» 12 → 34 тіки (скан 0–40: пологі обидва й перемога — лише 34)
  shots: { scenario: 'kinds', ticks: 34, waitTurns: 1 },
  // підкріплення з'являється на видимій клітинці на початку 4-го ходу загону (постріли — як у скані)
  // п88.2 (Т.829, ADR-0376: «Гейзер» стріляє): «gate» 84 тіки — появи не видно (скан 0–460 — жодної); скан: «arsenal» — 62
  // тіки, «kinds» — 67 і 74
  appear: { scenario: 'arsenal', ticks: 62, appearTurn: 4 },
  // перший постріл — на 2-му ході, ціль ліворуч від бійця (типово боєць дивиться праворуч — гейт повороту)
  left: { scenario: 'kinds', ticks: 5 },
} as const satisfies Record<string, { scenario: ScenarioId; ticks: number; appearTurn?: number; waitTurns?: number }>;

async function launch(page: Page, battle: keyof typeof BATTLES) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await watchCanvas(page);
  const b = BATTLES[battle];
  await openScenario(page, b.scenario);
  const mirror = new CoreMirror(0, 'норма', scenarioParty(b.scenario));
  for (let i = 0; i < b.ticks; i++) {
    // повітряний бій (дзеркало його не веде) зупиняє час — відступ: зонд летить далі, як у дзеркалі
    const retreat = page.locator('.intercept-range[data-choice="відступ"]');
    if (await page.locator('#btn-tick').isDisabled()) {
      await retreat.click();
      await page.locator('#btn-air-close').click(); // п62.2 (ADR-0322 п. 8): поле перехоплення — «На мапу»
    }
    await page.locator('#btn-tick').click();
    mirror.tick();
  }
  await expect(page.locator('#clock')).toHaveText(mirror.clock());
  const target = mirror.targets()[0]!;
  await page.locator(`#op-probe-${target.id} button.mission`).click();
  await page.locator('#btn-deploy').click();
  const mission = mirror.launch(target.id);
  await expect(page.locator('#battle-panel')).toBeVisible();
  await resetFx(page);
  return { mirror, mission, errors };
}

// Наступний постріл загону, як у скані: перша пара дзеркала, стрілець зі швидким режимом.
function nextShot(mirror: CoreMirror) {
  const shot = mirror.shotOption('snap');
  if (shot === null || (shot.shooter.weapon.only !== undefined && !shot.shooter.weapon.only.includes('snap'))) return null;
  return shot;
}

// Постріл тап-тап (перший тап — шанс, повторний — постріл); повертає подію пострілу дзеркала.
async function fire(page: Page, mirror: CoreMirror, shot: NonNullable<ReturnType<typeof nextShot>>) {
  await tap(page, shot.shooter.pos);
  await page.locator('#btn-snap').click();
  await tap(page, shot.target.pos);
  await tap(page, shot.target.pos);
  const from = mirror.state.log.length;
  mirror.shoot(shot, 'snap');
  const e = mirror.state.log.slice(from).find((x) => x.type === 'shot');
  if (e === undefined || e.type !== 'shot') throw new Error('Дзеркало: постріл без події');
  return e;
}

// Хід демонів: дзеркало і сторінка; `skip` — пробіл пропускає анімації (поява покликаного тоді не грає).
async function endTurn(page: Page, mirror: CoreMirror, skip: boolean) {
  const from = mirror.state.log.length;
  await page.locator('#btn-end').click();
  mirror.endPlayerTurn();
  const events = mirror.state.log.slice(from);
  if (mirror.outcome() !== 'триває') return events;
  if (skip) await page.keyboard.press('Space');
  await expect(page.locator('#bturn')).toHaveClass('done', { timeout: 60_000 });
  return events;
}

// Постріли загону до вичерпання (як у скані: до 6 за хід), далі хід демонів.
async function playTurn(page: Page, mirror: CoreMirror, skip: boolean) {
  for (let k = 0; k < 6 && mirror.outcome() === 'триває'; k++) {
    const shot = nextShot(mirror);
    if (shot === null) break;
    await fire(page, mirror, shot);
  }
  if (mirror.outcome() !== 'триває') return [];
  return endTurn(page, mirror, skip);
}

test('п43.4–п43.5: «промах» біля цілі, спалах силуета при влучанні; п43.2 смуга; п43.3 вікно результату', async ({ page }) => {
  const { mirror, mission, errors } = await launch(page, 'shots');
  const fighters = (): Unit[] => mirror.state.units.filter((u) => u.side === 'player' && u.turret !== true);
  const squad = fighters().length;

  await test.step('п43.4: промах — слово «промах», без спалаху силуета', async () => {
    for (let t = 0; t < BATTLES.shots.waitTurns; t++) {
      expect(nextShot(mirror), 'пострілу ще немає (скан)').toBeNull();
      await endTurn(page, mirror, true);
      expect(mirror.outcome(), 'бій триває після ходу демонів (скан)').toBe('триває');
    }
    await resetFx(page);
    const shot = nextShot(mirror)!; // постріл є після `waitTurns` ходів (скан)
    const e = await fire(page, mirror, shot);
    expect(e.hit, 'перший постріл — промах (скан)').toBe(false);
    await expect.poll(async () => (await readFx(page)).miss, { message: '«промах» біля цілі' }).toBeGreaterThan(0);
    expect((await readFx(page)).lighter, 'промах — без спалаху силуета').toBe(0);
  });

  await test.step('п43.4: влучання — спалах силуета цілі (кадр у режимі lighter)', async () => {
    await resetFx(page);
    const shot = nextShot(mirror)!;
    const e = await fire(page, mirror, shot);
    expect(e.hit, 'другий постріл — влучання (скан)').toBe(true);
    // «промах» першого пострілу може ще гаснути — тут лише спалах
    await expect.poll(async () => (await readFx(page)).lighter, { message: 'спалах силуета цілі' }).toBeGreaterThan(0);
  });

  await test.step('п43.2: смуга «ХІД ДЕМОНІВ» угорі поля — значки з числами дзеркала', async () => {
    // решта пострілів першого ходу (як у скані: до 6 за хід, два вже зроблено)
    for (let k = 2; k < 6 && mirror.outcome() === 'триває'; k++) {
      const shot = nextShot(mirror);
      if (shot === null) break;
      await fire(page, mirror, shot);
    }
    expect(mirror.outcome(), 'бій триває до першого ходу демонів (скан)').toBe('триває');
    const events = await endTurn(page, mirror, true);
    const own = (id: string): Unit | undefined => mirror.state.units.find((u) => u.id === id);
    const shots = events.filter((x) => x.type === 'shot' && own(x.shooterId)?.side === 'alien');
    const hits = shots.filter((x) => x.type === 'shot' && x.hit);
    const strip = page.locator('#bturn');
    await expect(strip).toBeVisible();
    await expect(strip.locator('.ts-title')).toHaveAttribute('data-t', 'ХІД ДЕМОНІВ');
    await expect(strip.locator('.ts-shots')).toHaveAttribute('data-v', shots.length === 0 ? '0' : hits.length + '/' + shots.length);
    const seen = mirror.state.units.filter((u) => u.side === 'alien' && u.alive && mirror.sees(u)).length;
    await expect(strip.locator('.ts-seen')).toHaveAttribute('data-v', String(seen));
    // угорі канви (ADR-0282: «угорі канви»): верх смуги — у верхніх 16 px поля, сама смуга — у межах поля
    const m = await page.evaluate(() => {
      const c = document.getElementById('battle')!.getBoundingClientRect();
      const s = document.getElementById('bturn')!.getBoundingClientRect();
      return { dy: s.top - c.top, left: s.left - c.left, right: c.right - s.right };
    });
    expect(m.dy, 'смуга — угорі поля').toBeGreaterThanOrEqual(0);
    expect(m.dy, 'смуга — угорі поля').toBeLessThanOrEqual(16);
    expect(m.left, 'смуга — у межах поля').toBeGreaterThanOrEqual(0);
    expect(m.right, 'смуга — у межах поля').toBeGreaterThanOrEqual(0);
  });

  await test.step('п43.3: вікно результату над полем — заголовок, плитки, бюсти загону', async () => {
    for (let t = 0; t < 6 && mirror.outcome() === 'триває'; t++) await playTurn(page, mirror, true);
    expect(mirror.outcome(), 'бій виграно (скан)').toBe('перемога');
    const turns = mirror.state.turn;
    const alive = fighters().filter((u) => u.alive).length; // живі бійці загону
    const killed = mirror.state.units.filter((u) => u.side === 'alien' && !u.alive).length;
    // п59.2: з покликаними в бою — усі вороги на кінець бою, не лише стартові
    const aliens = mirror.state.units.filter((u) => u.side === 'alien').length;
    const banner = mirror.finish();
    const res = page.locator('#bresult');
    await expect(res.locator('.banner')).toHaveText(banner, { timeout: 60_000 });
    // Т.432: вікно зібране одразу, але показується після черги анімацій (`r-wait` — display: none);
    // текст банера є й у схованому вікні — без цього очікування вимір нижче бере нульовий прямокутник
    await expect(res, 'вікно результату показано після анімацій').toBeVisible({ timeout: 60_000 });
    expect(banner, 'банер перемоги — з « — »').toContain(' — ');
    await expect(res.locator('.rb-head')).toHaveText(banner.slice(0, banner.indexOf(' — ')));
    await expect(res.locator('.rt-turns')).toHaveAttribute('data-v', String(turns));
    await expect(res.locator('.rt-kills')).toHaveAttribute('data-v', killed + '/' + aliens);
    await expect(res.locator('.rt-bonus')).toHaveAttribute('data-v', '+' + missionBonus(mission.briefing.kind, 'норма'));
    // ADR-0358 п. 14: найкращий у бою — окремим блоком, у ряду бюстів — решта загону
    await expect(res.locator('.rbest')).toHaveCount(1);
    await expect(res.locator('.rb-bust')).toHaveCount(squad - 1);
    await expect(res.locator('.rb-bust.rb-dead, .rbest-dead')).toHaveCount(squad - alive);
    await expect(res.locator('#btn-close')).toHaveText('← Повернутись на геосцену');
    // над полем: вікно — у межах канви по горизонталі, верх — за 8 px від верху поля
    const m = await page.evaluate(() => {
      const c = document.getElementById('battle')!.getBoundingClientRect();
      const r = document.getElementById('bresult')!.getBoundingClientRect();
      return { dy: r.top - c.top, left: r.left - c.left, right: c.right - r.right };
    });
    expect(Math.round(m.dy), 'вікно — угорі поля').toBe(8);
    expect(m.left, 'вікно — над полем').toBeGreaterThanOrEqual(0);
    expect(m.right, 'вікно — над полем').toBeGreaterThanOrEqual(0);
  });
  expect(errors).toEqual([]);
});

test('п43.5: за «менше руху» куля летить у корпус цілі, дуло — з боку цілі ліворуч', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { mirror, errors } = await launch(page, 'left');
  expect(nextShot(mirror), 'на 1-му ході пострілу немає (скан)').toBeNull();
  await endTurn(page, mirror, true);
  await resetFx(page);
  const shot = nextShot(mirror)!;
  const s = shot.shooter.pos;
  const t = shot.target.pos;
  // пологий постріл ліворуч: боєць загону типово дивиться праворуч — дуло ліворуч лише після повороту до цілі
  expect(t.x - s.x, 'ціль ліворуч (скан)').toBeLessThanOrEqual(-2);
  expect(Math.abs(t.x - s.x), 'постріл пологий (скан)').toBeGreaterThanOrEqual(1.5 * Math.abs(t.y - s.y));
  await fire(page, mirror, shot);
  const x1 = t.x * BCELL + BCELL / 2;
  const yTorso = t.y * BCELL + BCELL / 2 - UNIT_TORSO_DY;
  const yFeet = t.y * BCELL + BCELL / 2;
  const at = (l: [number, number, number, number], y: number): boolean => Math.abs(l[2] - x1) < 0.01 && Math.abs(l[3] - y) < 0.01;
  // лінія пострілу за «менше руху» — повна, від дула до цілі
  await expect.poll(async () => (await readFx(page)).lines.some((l) => at(l, yTorso)), { message: 'трасер у корпус цілі' }).toBe(true);
  const lines = (await readFx(page)).lines.filter((l) => at(l, yTorso));
  expect(
    (await readFx(page)).lines.some((l) => at(l, yFeet)),
    'не в центр клітинки (ноги)'
  ).toBe(false);
  const sx = s.x * BCELL + BCELL / 2;
  for (const l of lines) expect(l[0], 'дуло ліворуч від центру стрільця').toBeLessThan(sx);
  expect(errors).toEqual([]);
});

test('п43.4: покликаний ворог з’являється з розриву на видимій клітинці', async ({ page }) => {
  const { mirror, errors } = await launch(page, 'appear');
  const turn = BATTLES.appear.appearTurn;
  for (let t = 1; t < turn; t++) {
    const events = await playTurn(page, mirror, true);
    expect(mirror.outcome(), 'бій триває, хід ' + t).toBe('триває');
    expect(
      events.some((e) => e.type === 'reinforce' && e.seen === true),
      'видима поява — саме на ході ' + turn + ' (скан)'
    ).toBe(false);
  }
  await resetFx(page);
  const events = await playTurn(page, mirror, false); // без пропуску — кадр появи грає
  expect(
    events.some((e) => e.type === 'reinforce' && e.seen === true),
    'видима поява на ході ' + turn
  ).toBe(true);
  await expect.poll(async () => (await readFx(page)).rift, { message: 'обвід розриву появи' }).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

// Вада власника 17.12.2026 («Перед Брамою»): мапа фіналу 24×24, а буфер канви лишався 960×960 (20 клітинок) — демони
// за 20-м рядком і стовпчиком ходили поза видимим полем. Буфер — під розмір мапи, вид — «усе поле», канва на екрані
// не більша, ніж була.
test('Брама 24×24: уся мапа в канві бою', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openScenario(page, 'gate');
  await page.locator('#btn-gate').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  const cv = page.locator('#battle');
  await expect(cv).toHaveJSProperty('width', GATE_MAP * BCELL);
  await expect(cv).toHaveJSProperty('height', GATE_MAP * BCELL);
  await expect(cv).toHaveAttribute('data-view', '1,0,0');
  const css = await cv.evaluate((c) => c.clientWidth);
  expect(css, 'канва на екрані не ширша за 960 px').toBeLessThanOrEqual(960);
  expect(errors).toEqual([]);
});
