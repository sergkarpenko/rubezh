// e2e/shard.scenario.ts — п63.6 (Т.619; ADR-0323 п. 9а): гейти «Мерехтуна» і «Уламка Розриву» у справжньому браузері.
// Що закрито: рядок «Уламка» в «Операціях», сцена брифінгу (`inc-shard`) на трьох розмірах без горизонтальної прокрутки,
// брифінг у журналі бою, плитка «Підібрати уламок» (причина відмови, клавіша C), кристал на полі й над носієм (пікселі),
// підбір (клавіша C), доніс до зони авто-боєм і банер перемоги, «Як грати» зі сценою, кадри й бюст Мерехтуна в аркушах (пікселі),
// режим «менше руху». Стан готує ядро Node (нова партія + інцидент «Уламок» + загроза 36) і кладе в слот 1; ходи гравця
// веде той самий Node-оракул (ті самі `findPath` / `moveUnit` / `pickShard` / `aliensTurn`), що й сторінка, — розбіжність
// HP чи AP на смузі загону = дефект проводки ядро → сторінка або порушений детермінізм (ADR-0003). Тексти й числа —
// літералами: зміна правил чи текстів валить гейт. Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { DemoSteps, aliensTurn } from '../src/core/ai-bot';
import { endTurn, moveUnit, pickShard, type GameState, type Unit, type Vec2 } from '../src/core/combat';
import { deployDoctrine } from '../src/core/doctrine';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { findPath, pathApCost, sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W, createIncidentMission, missionOutcome } from '../src/core/mission';
import { objectiveOf } from '../src/core/objective';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { squadSize } from '../src/core/research';
import { createParty, serializeParty, type Party } from '../src/core/save';
import { chosenSquad, deployRoles } from '../src/core/squad';
import { deployConsumables } from '../src/core/workshop';

const SEED = 7;
const THREAT = 36; // поріг Мерехтуна (ADR-0323 п. 2); «Уламок» — з 28, у складі гарантований Мерехтун

function shardParty(): Party {
  const p = createParty(SEED, 'легкий');
  let west = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
  const inc = p.campaign.incidents;
  const m = p.geo.minute;
  inc.list = [
    { id: 'incident' + inc.nextId, type: 'уламок', region: 'west', pos: west, spawnedAt: m, expiresAt: m + INCIDENT_WINDOW_MINUTES },
  ];
  inc.nextId += 1;
  p.campaign.threat = THREAT;
  return p;
}
const party = shardParty();
const save = serializeParty(party);
const incId = party.campaign.incidents.list[0]!.id;

// Той самий бій, що його створює `launchIncident` у src/ui/battle.ts для нової партії без спорядження.
function oracleMission(): GameState {
  const p = shardParty();
  const squad = chosenSquad(p.roster, squadSize(p.research));
  const roles = deployRoles(p.roster, squad);
  const items = deployConsumables(p.workshop, squad);
  const doctrine = deployDoctrine(p.campaign, squad, roles, items);
  return createIncidentMission(p.geo, p.campaign.incidents, incId, {
    squad,
    items,
    ...(roles !== null ? { roles } : {}),
    ...(doctrine ? { doctrine } : {}),
    threat: p.campaign.threat,
    preset: p.campaign.preset,
  }).state;
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

async function open(page: Page, settings: Record<string, string> = {}): Promise<void> {
  await page.addInitScript(
    ([data, extra]) => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): клітинки поля — у звичайному вигляді
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      for (const [k, v] of Object.entries(extra as Record<string, string>)) localStorage.setItem(k, v);
      localStorage.setItem('rubezh.save.1', data as string);
    },
    [save, settings] as const
  );
  await page.goto('./');
  if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo')).toBeVisible();
}

async function toLoadout(page: Page): Promise<void> {
  const map = page.locator('#geo-tab-map'); // п24.4: на дотику до 1100 px — вкладка «Мапа» смуги
  if (await map.isVisible()) await map.tap();
  const row = page.locator('#incident-' + incId);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toContainText('Уламок Розриву');
  await expect(row).toContainText('донесіть уламок до зони висадки');
  await page.locator('#btn-incident-' + incId).click();
}

const noHScroll = (page: Page): Promise<{ sw: number; vw: number }> =>
  page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth }));

// Піксельний підрахунок кольору в клітинках поля (канва 20 × 20 × 48 px, поле може бути меншим на екрані — канва внутрішня).
async function colorHits(page: Page, cells: Vec2[], rgb: [number, number, number], tol: number): Promise<number> {
  return page.evaluate(
    ([cs, c, tl]) => {
      const ctx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
      let hits = 0;
      for (const cell of cs as Vec2[]) {
        const d = ctx.getImageData(cell.x * 48, cell.y * 48, 48, 48).data;
        for (let i = 0; i < d.length; i += 4)
          if (
            Math.abs(d[i]! - (c as number[])[0]!) < (tl as number) &&
            Math.abs(d[i + 1]! - (c as number[])[1]!) < (tl as number) &&
            Math.abs(d[i + 2]! - (c as number[])[2]!) < (tl as number)
          )
            hits++;
      }
      return hits;
    },
    [cells, rgb, tol] as const
  );
}
const CYAN: [number, number, number] = [127, 227, 255]; // #7FE3FF — SHARD_COLOR (картка п63.3)

const WINDOWS = [
  { w: 1366, h: 768, touch: false },
  { w: 375, h: 667, touch: true },
  { w: 320, h: 568, touch: true },
  { w: 568, h: 320, touch: true },
];

for (const win of WINDOWS) {
  test(`п63.6: «Уламок Розриву» ${win.w} × ${win.h} — сцена, брифінг, плитка, кристал`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: win.w, height: win.h }, hasTouch: win.touch, isMobile: win.touch });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await open(page);
    await toLoadout(page);
    // сцена Gemini над «Спорядженням»: зображення справді завантажилось, діалог без горизонтальної прокрутки (ADR-0323 п. 9а)
    const scene = page.locator('#loadout-dialog .lo-scene img');
    await expect(scene).toHaveCount(1);
    expect(await scene.getAttribute('src')).toContain('inc-shard');
    await expect.poll(() => scene.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    const lo = await noHScroll(page);
    expect(lo.sw, `${win.w}: «Спорядження» без горизонтальної прокрутки`).toBeLessThanOrEqual(lo.vw);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    // брифінг у журналі бою — обидва рядки: уламок з числами ядра і Мерехтун
    await expect(page.locator('#log')).toContainText(
      '◇ Уламок Розриву — посеред мапи. Підберіть його (2 AP) і донесіть до зони висадки; носій щоходу має −2 AP.'
    );
    await expect(page.locator('#log')).toContainText('⇝ Мерехтун — стрибає крізь стіни у фланг; дозор по стрибку не стріляє');
    // плитка: замість «Заряду», з назвою; не на уламку — вимкнена з причиною
    const tile = page.locator('#btn-plant');
    await expect(tile).toBeVisible();
    await expect(tile).toHaveAttribute('aria-label', 'Підібрати уламок');
    await expect(tile).toContainText('2 AP');
    await page.locator('#bsquad .sq-card[data-unit="s1"]').click();
    await expect(tile).toBeDisabled();
    await expect(tile).toContainText('не на уламку');
    // кристал на клітинці уламка (10, 10): блакитні пікселі; контроль — порожній куток поля
    const shard = { x: 10, y: 10 };
    await expect.poll(() => colorHits(page, [shard], CYAN, 40), { message: 'кристал на полі' }).toBeGreaterThan(15);
    expect(await colorHits(page, [{ x: 18, y: 18 }], CYAN, 40)).toBe(0);
    const bt = await noHScroll(page);
    expect(bt.sw, `${win.w}: бій без горизонтальної прокрутки`).toBeLessThanOrEqual(bt.vw);
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}

// Один хід гравця в сторінці й оракулі: тап-тап по клітинці (прев'ю → підтвердження), AP на картці — як в оракулі.
async function tapCell(page: Page, cell: Vec2): Promise<void> {
  const canvas = page.locator('#battle');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('Канва бою не відображається');
  await canvas.click({ position: { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H } });
}

// Найдальша клітинка шляху до цілі, що вкладається в AP бійця; шлях — за видимим, як у вводі бою (ADR-0081).
function farthest(s: GameState, u: Unit, goal: Vec2): { cell: Vec2; path: Vec2[] } | null {
  const seen = sideVisibleCells(s, 'player');
  const full = findPath(s, u.pos, goal, undefined, seen);
  if (full === null || full.length === 0) return null;
  let k = 0;
  for (let i = 1; i <= full.length; i++) if (pathApCost(full.slice(0, i)) <= u.ap) k = i;
  if (k === 0) return null;
  const cell = full[k - 1]!;
  const path = findPath(s, u.pos, cell, undefined, seen);
  return path === null || path.length === 0 ? null : { cell, path };
}

const cardLabel = (id: string): string => `#bsquad .sq-card[data-unit="${id}"]`;

for (const reduce of [false, true]) {
  test(`п63.6: «Уламок» — підбір, носій з кристалом, доніс до зони і банер перемоги (1366 × 768, оракул ядра${reduce ? ', менше руху' : ''})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      reducedMotion: reduce ? 'reduce' : 'no-preference',
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await open(page);
    await toLoadout(page);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();

    const s = oracleMission();
    const f = s.units.find((u) => u.id === 's2')!; // носій — «Олена»: до підбору ворог її не зачіпає (hp 12/12), на відміну від s1
    const obj = objectiveOf(s, 'shard')!;
    expect(obj.pos, 'уламок посеред мапи').toEqual({ x: 10, y: 10 });
    const apLabel = (u: Unit): RegExp => new RegExp(`: HP ${u.hp}/${u.maxHp} · AP ${u.ap}/${u.maxAp}`);
    const card = page.locator(cardLabel(f.id));
    await card.click();
    const info = page.locator('#binfo');
    const tile = page.locator('#btn-plant');
    // до уламка: рух тап-тап, потім хід демонів — поки носій не стане на клітинку уламка з 2 AP (SHARD_PICK_AP)
    let turn = 0;
    while (!(f.pos.x === obj.pos.x && f.pos.y === obj.pos.y && f.ap >= 2)) {
      turn++;
      expect(turn, 'до уламка — не більше трьох ходів').toBeLessThanOrEqual(3);
      const step = farthest(s, f, obj.pos);
      expect(step, 'шлях до уламка є').not.toBeNull();
      await tapCell(page, step!.cell); // прев'ю шляху
      await expect(info).toContainText('Шлях: ' + pathApCost(step!.path) + ' AP');
      await tapCell(page, step!.cell); // підтвердження
      moveUnit(s, f.id, step!.path, true);
      await expect(card, `хід ${turn}: AP після руху`).toHaveAttribute('aria-label', apLabel(f));
      if (f.pos.x === obj.pos.x && f.pos.y === obj.pos.y && f.ap >= 2) break;
      await page.locator('#btn-end').click(); // хід демонів: оракул веде свій, сторінка — плашку
      endTurn(s);
      aliensTurn(s);
      await page.keyboard.press('Space');
      await expect(page.locator('#bturn')).toHaveClass('done');
      await expect(card, `хід ${turn}: HP після ходу демонів`).toHaveAttribute('aria-label', apLabel(f));
    }
    await expect(tile, 'на уламку плитка доступна').toBeEnabled();
    await expect(tile).not.toContainText('не на уламку');
    const above = [{ x: f.pos.x, y: f.pos.y - 1 }];
    const aboveBefore = await colorHits(page, above, CYAN, 40);
    // клавіша C — місце плитки «Заряд»; поки грає анімація кроку, ввід бою її ігнорує — тиснемо, доки підбір не пройде
    await expect
      .poll(
        async () => {
          await page.keyboard.press('c');
          return (await info.textContent()) ?? '';
        },
        { message: 'підбір клавішею C' }
      )
      .toContain('підбирає уламок — до зони висадки!');
    pickShard(s, f.id);
    await expect(page.locator('#log')).toContainText('◇ ' + f.name + ' підбирає уламок — до зони висадки!');
    await expect(tile, 'носій є — плитки немає').toBeHidden();
    await expect(card).toHaveAttribute('aria-label', apLabel(f));
    // кристал над носієм: на клітинці вище, де до підбору блакиті не було, блакить з'являється (лежачий уламок — лише на своїй клітинці)
    await expect.poll(() => colorHits(page, above, CYAN, 40), { message: 'кристал над носієм' }).toBeGreaterThan(aboveBefore + 5);
    // решту — авто-бій: оракул веде ту саму розгортку бота, банер перемоги «Уламка» (INCIDENT_WIN) — на екрані підсумку
    const steps = new DemoSteps();
    for (;;) {
      const r = steps.step(s);
      if (missionOutcome(s) !== 'триває' || r.over) break;
    }
    expect(missionOutcome(s), 'оракул довів бій до перемоги').toBe('перемога');
    await page.locator('#btn-auto-battle').click();
    await expect(page.locator('#bresult .banner')).toContainText('УЛАМОК ДОНЕСЕНО ✓', { timeout: 60_000 });
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}

// Стрибок Мерехтуна: загін стоїть, оракул веде ходи демонів; на 2-му ході Мерехтун стрибає з (7, 5) на (4, 6) — клітинка
// у полі зору загону. Журнал, кільце блакиті `#3ec5ff` на його новій клітинці, картка ворога з рядком стрибка; «менше руху» —
// ходи передаються пробілом (плашка й анімації пропускаються), тож кадр появи гейтом не перевіряється — лише результат на полі;
// ADR-0323 п. 9а: картка ворога на 320 × 568, 375 × 667, 568 × 320 без горизонтальної прокрутки.
const JUMP_WINDOWS = [
  { w: 1366, h: 768, touch: false, reduce: false },
  { w: 1366, h: 768, touch: false, reduce: true },
  ...WINDOWS.slice(1).map((x) => ({ ...x, reduce: false })),
];
for (const win of JUMP_WINDOWS) {
  test(`п63.6: Мерехтун — стрибок у журналі, кільце на полі, картка ворога без прокрутки (${win.w} × ${win.h}${win.reduce ? ', менше руху' : ''})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: win.w, height: win.h },
      hasTouch: win.touch,
      isMobile: win.touch,
      reducedMotion: win.reduce ? 'reduce' : 'no-preference',
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await open(page);
    await toLoadout(page);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    const s = oracleMission();
    const b = s.units.find((u) => u.kind === 'blinker')!;
    expect(b.name.startsWith('Мерехтун '), 'ім’я типу').toBe(true);
    const visibleBlink = (from: number): { from: Vec2; to: Vec2 } | undefined => {
      const seen = sideVisibleCells(s, 'player');
      for (const e of s.log.slice(from)) if (e.type === 'blink' && seen.has(e.to.x + ',' + e.to.y)) return { from: e.from, to: e.to };
      return undefined;
    };
    const ring: [number, number, number] = [62, 197, 255]; // ENEMY_RING.blinker.ring = #3ec5ff
    expect(await colorHits(page, [{ x: 4, y: 6 }], ring, 30), 'до стрибка на (4, 6) кільця немає').toBe(0);
    let jump: { from: Vec2; to: Vec2 } | undefined;
    for (let turn = 1; turn <= 3 && jump === undefined; turn++) {
      const from = s.log.length;
      await page.locator('#btn-end').click();
      endTurn(s);
      aliensTurn(s);
      await page.keyboard.press('Space');
      await expect(page.locator('#bturn')).toHaveClass('done');
      jump = visibleBlink(from);
    }
    expect(jump, 'за три ходи Мерехтун стрибнув у поле зору (скан: хід 2, (7, 5) → (4, 6))').toEqual({
      from: { x: 7, y: 5 },
      to: { x: 4, y: 6 },
    });
    await expect(page.locator('#log')).toContainText('⇝ ' + b.name + ' стрибнув крізь стіни');
    expect(b.pos, 'оракул: Мерехтун на новій клітинці').toEqual(jump!.to);
    // кільце ворога (render-core ENEMY_RING.blinker.ring = #3ec5ff) на новій клітинці — після кадру появи
    await expect.poll(() => colorHits(page, [jump!.to], ring, 30), { message: 'кільце Мерехтуна на новій клітинці' }).toBeGreaterThan(10);
    // тап по ворогові — картка з рядком стрибка
    const canvas = page.locator('#battle');
    const box = (await canvas.boundingBox())!;
    await canvas.click({
      position: { x: ((jump!.to.x + 0.5) * box.width) / MISSION_MAP_W, y: ((jump!.to.y + 0.5) * box.height) / MISSION_MAP_H },
    });
    await expect(page.locator('body')).toContainText('Стрибає до 5 клітинок крізь стіни · дозор стрибка не ловить');
    const sc = await noHScroll(page);
    expect(sc.sw, `${win.w}: картка ворога без горизонтальної прокрутки`).toBeLessThanOrEqual(sc.vw);
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}

for (const win of WINDOWS) {
  test(`п63.6: «Як грати» ${win.w} × ${win.h} — рядки «Уламка» й Мерехтуна зі сценою, бюст і кадри Мерехтуна — малюнок, не порожнеча`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: win.w, height: win.h }, hasTouch: win.touch, isMobile: win.touch });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): клітинки поля — у звичайному вигляді
    });
    await page.goto('./');
    await expect(page.locator('#help-screen .help-box')).toBeVisible();
    await page.locator('#btn-help-tab-foes').click();
    const li = page.locator('#help-foes li.help-scene-li', { hasText: 'Уламок Розриву' });
    await expect(li).toHaveCount(1);
    await expect(li).toContainText('із загрози 28');
    const scene = li.locator('.help-scene');
    await expect(scene).toHaveAttribute('data-scene', 'inc-shard');
    expect(await scene.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('inc-shard');
    const blinker = page.locator('#help-foes li', { hasText: 'Мерехтун' }).first();
    await expect(blinker).toContainText('з 36: раз на хід стрибає до 5 клітинок крізь стіни; дозор стрибка не ловить. Один на бій.');
    // бюст (ряд 12 enemy-portraits.png, клітинка 96 × 96) і кадри (ряд 15 аркуша бійців, п'ять поз по 96 × 96): непрозорі пікселі
    const face = blinker.locator('.help-face');
    const urls = await face.evaluate((e) => [...getComputedStyle(e).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1]!));
    expect(urls.length, 'бюст: аркуш портретів і аркуш бійців').toBe(2);
    expect(urls[0], 'перший — аркуш портретів').toContain('enemy-portraits');
    const sc = await noHScroll(page);
    expect(sc.sw, `${win.w}: «Як грати» без горизонтальної прокрутки`).toBeLessThanOrEqual(sc.vw);
    const opaque = await page.evaluate(
      async ([portraits, atlas]) => {
        const load = (src: string): Promise<HTMLImageElement> =>
          new Promise((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = () => rej(new Error('не завантажилось ' + src));
            i.src = src;
          });
        const share = (img: HTMLImageElement, x: number, y: number): number => {
          const c = document.createElement('canvas');
          c.width = c.height = 96;
          const g = c.getContext('2d')!;
          g.drawImage(img, x, y, 96, 96, 0, 0, 96, 96);
          const d = g.getImageData(0, 0, 96, 96).data;
          let n = 0;
          for (let i = 3; i < d.length; i += 4) if (d[i]! > 200) n++;
          return n / (96 * 96);
        };
        const p = await load(portraits!);
        const a = await load(atlas!);
        // бюсти — RGB без прозорості: рахуються пікселі, відмінні від тла #1E0F24, а не непрозорі
        const drawn = (x: number, y: number): number => {
          const c = document.createElement('canvas');
          c.width = c.height = 96;
          const g = c.getContext('2d')!;
          g.drawImage(p, x, y, 96, 96, 0, 0, 96, 96);
          const d = g.getImageData(0, 0, 96, 96).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - 30) + Math.abs(d[i + 1]! - 15) + Math.abs(d[i + 2]! - 36) > 30) n++;
          return n / (96 * 96);
        };
        const frames = (row: number, cols: number[]): number[] => cols.map((k) => share(a, k * 96, row * 96));
        return {
          sizes: [p.naturalWidth, p.naturalHeight, a.naturalWidth, a.naturalHeight],
          bust: drawn(0, 12 * 96),
          frames: frames(15, [0, 1, 2, 3, 4]),
          // п70.4 (Т.669): Ткач — ряд 13 бюстів (чотири обличчя) і ряд 16 аркуша бійців (п'ять поз, постріл угору й униз)
          weaverBusts: [0, 1, 2, 3].map((k) => drawn(k * 96, 13 * 96)),
          weaverFrames: frames(16, [0, 1, 2, 3, 4, 5, 6]),
        };
      },
      [urls[0], urls[1]] as const
    );
    expect(opaque.sizes, 'аркуші бюстів і бійців — рядів стільки, скільки в коді (14 і 17)').toEqual([384, 1344, 672, 1632]);
    expect(opaque.bust, 'бюст Мерехтуна заповнює клітинку').toBeGreaterThan(0.25);
    for (const [k, v] of opaque.frames.entries()) expect(v, `кадр ${k} Мерехтуна заповнений`).toBeGreaterThan(0.05);
    for (const [k, v] of opaque.weaverBusts.entries()) expect(v, `бюст ${k} Ткача заповнює клітинку`).toBeGreaterThan(0.25);
    for (const [k, v] of opaque.weaverFrames.entries()) expect(v, `кадр ${k} Ткача заповнений`).toBeGreaterThan(0.05);
    const relay = page.locator('#help-foes .help-scene[data-scene="inc-relay"]');
    await expect(relay).toHaveCount(1);
    expect(await relay.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('inc-relay');
    expect(errors).toEqual([]);
    await context.close();
  });
}
