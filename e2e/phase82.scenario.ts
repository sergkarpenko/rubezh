// e2e/phase82.scenario.ts — гейти «Жайвора» (Фаза 82, ADR-0366; п82.3, Т.782; п82.6, Т.785).
// Кожен EARS ADR-0366 — гейт тут чи названа причина, чому його тут немає:
// - 1 (3 AP, відлік 2) — «запуск»; RNG і дозор запуску не видно на екрані — src/core/skylark.test.ts;
// - 2 — «відмови» (далеко, стіна, вже запущено, немає; uk / en / de); бракує AP і клітинка поза полем — ядро (skylark.test)
//   і причини плиток (german.scenario): тапом по канві поза мапу не влучити;
// - 3, 6 — «туман і лік ходів»; 4 — «Голка», дозор, «Грім», «Стрибок»; підкріплення й закриття лінії показаним ворогом —
//   skylark.test (на екрані їх не відрізнити від звичайної гри); 5 — «привид»;
// - 7 (бійця вбито чи евакуйовано) — skylark.test: поле малює з `state.skylarks`, боєць на нього не впливає; 8 — сіди ядра
//   (skylark.test, еталони party-bot): екрана це не стосується;
// - 9 — «Кузня → вікно висадки → бій → евакуація»; 10 — «сейв попередньої версії»;
// - 11, #1330 — «картка», заодно прокрутка сторінки телефона (ADR-0366 п. 19) — плиток тулбара 15: album, acceptance;
// - 12 — «запуск» (другий тап, фігура), «туман і лік» (зона, лічильник, досяжні клітинки, журнал), «звук»; пунктир
//   зони й тінь — src/render.frames.test.ts; кадр зникнення — src/core/render-core.test.ts («менше руху» лише гасить);
// - 13 — тексти тут (uk / en / de) і в i18n-*.test; висота «Як грати» ≤ 736 px — acceptance (uk), german.scenario (en, de);
// - 14 — не чинний: п82.5 змержено, його замінив 17; 15 — item-pics.scenario (77 824 байти з ADR-0381, assets ≤ 5 МБ);
// - 16 — phase76, phase80, phase81 (з «Жайвором» у поясі й на складі) і «картка» тут;
// - 17 — «Спорядити» й «Авто»; замовлення ботом партії — party-bot-skylark.test; probe — вимір, не гейт (docs/steps/T.784.md).
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  distance,
  hiddenFrom,
  isBlocked,
  launchShell,
  launchSkylark,
  resolveAttack,
  SKYLARK_VISION,
  type GameState,
  type Unit,
  type Vec2,
} from '../src/core/combat';
import { useBlink } from '../src/core/loot';
import { computeVisibleCells, sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { createParty, serializeParty, type Party } from '../src/core/save';
import { chosenSquad } from '../src/core/squad';
import { equipItem, type ItemId } from '../src/core/workshop';
import { forgeTicks } from '../src/core/base';
import { forgePrice } from '../src/core/campaign';
import { leaveBattle } from './leave-battle';
import { CoreMirror, unitLine } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];

// Партія сіду з першим приземленим зондом: kits[i] — спорядження i-го бійця ростеру; mirror — той самий бій у ядрі
function landed(seed: number, kits: readonly (readonly ItemId[])[], threat?: number): { save: string; probe: string; mirror: CoreMirror } {
  const p = createParty(seed, 'норма');
  kits.forEach((ids, i) => {
    const unit = p.roster.soldiers[i]!;
    for (const id of ids) {
      p.workshop.store[id] += 1;
      equipItem(p.workshop, unit, id);
    }
  });
  if (threat !== undefined) p.campaign.threat = threat;
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  return { save: serializeParty(mirror.party), probe: mirror.targets()[0]!.id, mirror };
}

// Партія з приземленим зондом: items — на поясі першого, «Стрибок» — у другого; mirror — той самий бій у ядрі
function party(items: readonly ItemId[], blink: boolean): { save: string; probe: string; first: string; mirror: CoreMirror } {
  const p = createParty(4, 'норма');
  const give = (unit: Unit, id: ItemId): void => {
    p.workshop.store[id] += 1;
    equipItem(p.workshop, unit, id);
  };
  const [a, b] = p.roster.soldiers;
  for (const id of items) give(a!, id);
  if (blink) give(b!, 'blink');
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  const now: Party = mirror.party;
  return { save: serializeParty(now), probe: mirror.targets()[0]!.id, first: chosenSquad(now.roster, 3)[0]!.id, mirror };
}

async function openBattle(page: Page, save: string, probe: string, full: boolean, lang: Lang = 'uk', sound = '0'): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate(
    ([s, f, snd]) => {
      localStorage.clear();
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.sound', snd!);
      localStorage.setItem('rubezh.settings.fullBattleLow', f);
      localStorage.setItem('rubezh.settings.fullBattle', f);
      localStorage.setItem('rubezh.save.1', s);
    },
    [save, full ? '1' : '0', sound] as const
  );
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  const mapTab = page.locator('#geo-tab-map');
  if (await mapTab.isVisible()) await mapTab.click();
  await page.locator(`#op-probe-${probe} button.mission`).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
}

// Частка кожної видимої кнопки картки, яку справді видно й можна натиснути, — сітка 5 × 5 точок, %
const shares = (page: Page): Promise<Record<string, number>> =>
  page.locator('#btactics').evaluate((tactics) => {
    // звичайний вигляд телефона: картка нижче згину, як і плитки дій, — гортаємо саму сторінку. Не scrollIntoView: він
    // зсуває вбік і панель, що обрізає картку, — і ховає ваду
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
          // вимкнена кнопка дотику пропускає крізь себе (pointer-events) — під нею сама картка, якщо край панелі її не обрізав
          const top = document.elementFromPoint(x, y);
          if (b.contains(top) || (b.disabled && top === tactics)) hit++;
        }
      out[b.id] = hit * 4;
    }
    return out;
  });

// ADR-0366 п. 19: прокрутка сторінки телефона у звичайному вигляді — виміряна на `main` із чотирма кнопками, не більша
const SCROLL: Record<number, number> = { 320: 282, 360: 150, 375: 174 };
const FOUR = ['btn-smoke', 'btn-jammer', 'btn-web', 'btn-blink'];
for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 1280, height: 720, touch: false },
  { width: 320, height: 568, touch: true },
  { width: 360, height: 740, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 834, height: 1194, touch: true },
  { width: 1194, height: 834, touch: true },
]) {
  const key = `${win.width} × ${win.height}, ${win.touch ? 'дотик' : 'миша'}`;
  test.describe(`п82.3: картка «Тактика» — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch && win.width < 500 });

    test(`#1330: кожна кнопка картки видна цілком — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
      const four: Record<string, number> = {}; // прокрутка сторінки з чотирма кнопками — з нею звіряється п'ята
      for (const lark of [false, true]) {
        const { save, probe, first } = party(['smoke', 'jammer', 'web', ...(lark ? (['skylark'] as const) : [])], true);
        const want = Object.fromEntries([...FOUR, ...(lark ? ['btn-skylark'] : [])].map((id) => [id, 100]));
        for (const full of [false, true]) {
          for (const lang of LANGS) {
            await openBattle(page, save, probe, full, lang);
            const label = `${lang}, ${full ? 'на весь екран' : 'звичайний вигляд'}`;
            expect(await page.evaluate(() => document.body.classList.contains('battle-full')), label).toBe(full);
            await page.locator(`#bsquad .sq-card[data-unit="${first}"]`).click();
            await page.locator('#btn-tactics').click();
            expect.soft(await shares(page), label).toEqual(want);
            const limit = full ? undefined : SCROLL[win.width];
            if (limit !== undefined) {
              const over = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
              expect.soft(over, `${label}: прокрутка сторінки (як на main)`).toBeLessThanOrEqual(limit);
              if (lark) expect.soft(over, `${label}: п'ята кнопка прокрутки не додає`).toBeLessThanOrEqual(four[label]!);
              else four[label] = over;
            }
            if (win.touch) {
              const sides = await page
                .locator('#btactics button:visible')
                .evaluateAll((bs) => bs.map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)));
              expect(Math.min(...sides), `${label}: ціль дотику`).toBeGreaterThanOrEqual(44);
            }
          }
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// Клітинка в тумані, досяжна для «Жайвора», з якої він відкриє найбільше
function fogCell(s: GameState, u: Unit): Vec2 {
  const vis = sideVisibleCells(s, 'player');
  let best: Vec2 | null = null;
  let most = 0;
  for (let y = 0; y < MISSION_MAP_H; y++)
    for (let x = 0; x < MISSION_MAP_W; x++) {
      const pos = { x, y };
      if (vis.has(x + ',' + y) || distance(u.pos, pos) > 10 || isBlocked(s.map, pos)) continue;
      const gain = sideVisibleCells({ ...s, skylarks: [{ pos, side: 'player', by: u.id, left: 2 }] }, 'player').size - vis.size;
      if (gain > most) [best, most] = [pos, gain];
    }
  if (best === null) throw new Error('немає клітинки в тумані');
  return best;
}

for (const input of ['миша', 'клавіші', 'палець'] as const) {
  test.describe(`п82.3: запуск «Жайвора» — ${input}`, () => {
    test.use(
      input === 'палець'
        ? { viewport: { width: 834, height: 1194 }, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } }
        : { viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } }
    );

    test(`п82.3: зведення, другий тап у туман, журнал, раз на бій — ${input}`, async ({ page }) => {
      const errors = watchErrors(page);
      // п82.4 (ADR-0366 п. 20): чи дійшов малюнок до поля — його кадр 96 × 96 лягає у 60 × 60 (фігура кодом кадру не має)
      await page.addInitScript(() => {
        const w = window as unknown as { larks: number };
        w.larks = 0;
        const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void;
        CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
          if (a.length === 5 && a[3] === 60 && a[4] === 60 && (a[0] as HTMLImageElement).naturalWidth === 96) w.larks++;
          draw.apply(this, a);
        };
      });
      const larks = (): Promise<number> => page.evaluate(() => (window as unknown as { larks: number }).larks);
      const { save, probe, first, mirror } = party(['skylark'], false);
      await openBattle(page, save, probe, false);
      mirror.launch(probe);
      const s = mirror.state;
      const u = s.units.find((x) => x.id === first)!;
      const tapUi = async (sel: string): Promise<void> => {
        const l = page.locator(sel);
        await (input === 'палець' ? l.tap() : l.click());
      };
      const soldier = page.locator(`#bsquad .sq-card[data-unit="${first}"]`);
      await tapUi(`#bsquad .sq-card[data-unit="${first}"]`);
      await expect(soldier).toHaveAttribute('aria-label', unitLine(u));
      // «Тактику» відкрив сам «Жайвір»; виробів зі здобичі не взяв ніхто — їхніх кнопок немає
      await tapUi('#btn-tactics');
      await expect(page.locator('#btactics button:visible')).toHaveCount(3);
      if (input === 'клавіші') {
        await tapUi('#btn-tactics');
        await page.keyboard.press('f');
      } else await tapUi('#btn-skylark');
      await expect(page.locator('#binfo')).toHaveText('«Жайвір»: тапніть клітинку (≤10) — повторний тап у неї — запуск (3 AP).');

      const to = fogCell(s, u);
      const canvas = page.locator('#battle');
      await canvas.scrollIntoViewIfNeeded();
      const tap = async (): Promise<void> => {
        const box = (await canvas.boundingBox())!;
        const position = { x: ((to.x + 0.5) * box.width) / MISSION_MAP_W, y: ((to.y + 0.5) * box.height) / MISSION_MAP_H };
        await (input === 'палець' ? canvas.tap({ position }) : canvas.click({ position }));
      };
      await tap();
      await expect(page.locator('#binfo')).toHaveText('Повторний тап у цю клітинку — запуск (3 AP).');
      await expect(soldier, 'перший тап AP не бере').toHaveAttribute('aria-label', unitLine(u));
      expect(await larks(), 'до запуску апарата немає').toBe(0);
      await tap();
      launchSkylark(s, first, to);
      await expect(soldier).toHaveAttribute('aria-label', unitLine(u));
      await expect.poll(larks, { message: 'малюнок «Жайвора» на полі' }).toBeGreaterThan(0);
      await expect(page.locator('#binfo')).toContainText(`«Жайвора». AP ${u.ap}/${u.maxAp}.`);
      await expect(page.locator('#log')).toContainText(`⌖ ${u.name} запускає «Жайвора» над (${to.x}, ${to.y})`);
      await tapUi('#btn-tactics');
      await expect(page.locator('#btn-skylark'), 'раз на бій').toBeDisabled();
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- п82.6: гейти за EARS ----------------------------------------------------------------------------------------------

const center = async (page: Page, c: Vec2): Promise<{ x: number; y: number }> => {
  const box = (await page.locator('#battle').boundingBox())!;
  return { x: ((c.x + 0.5) * box.width) / MISSION_MAP_W, y: ((c.y + 0.5) * box.height) / MISSION_MAP_H };
};
const tapCell = async (page: Page, c: Vec2): Promise<void> => {
  await page.locator('#battle').scrollIntoViewIfNeeded();
  await page.locator('#battle').click({ position: await center(page, c) });
};
const select = (page: Page, id: string): Promise<void> => page.locator(`#bsquad .sq-card[data-unit="${id}"]`).click();
const card = (page: Page, id: string) => page.locator(`#bsquad .sq-card[data-unit="${id}"]`);
// «Кінець ходу» на сторінці й у дзеркалі; чекаємо, доки хід повернеться загонові й черга кадрів відіграє
async function endTurnBoth(page: Page, mirror: CoreMirror): Promise<void> {
  await page.locator('#btn-end').click();
  mirror.endPlayerTurn();
  await expect(page.locator('#bctx-turn')).toHaveText(`хід ${mirror.state.turn} · загін`, { timeout: 60_000 }); // демони ходять кадрами
  await expect(page.locator('#btn-end')).toBeEnabled();
}
// Запуск «Жайвора» на сторінці (вибраний боєць `id`) і в ядрі
async function launchBoth(page: Page, mirror: CoreMirror, id: string, pos: Vec2): Promise<void> {
  await select(page, id);
  await page.locator('#btn-tactics').click();
  await page.locator('#btn-skylark').click();
  await tapCell(page, pos);
  await tapCell(page, pos);
  launchSkylark(mirror.state, id, pos);
  const { hp, maxHp, ap, maxAp } = unitOf(mirror.state, id); // імʼя картки — мовою гри, числа — ті самі
  await expect(card(page, id)).toHaveAttribute('aria-label', new RegExp(`: HP ${hp}/${maxHp} · AP ${ap}/${maxAp}$`));
}
const unitOf = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
// чи бачить загін клітинку юніта (те саме правило, що на сторінці)
const seenNow = (mirror: CoreMirror, id: string): boolean => mirror.sees(unitOf(mirror.state, id));

test.describe('п82.6: сцени, де без «Жайвора» дії немає (EARS 4, 5)', () => {
  test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

  // сцени знайдено перебором по ядру (docs/agents/steps.md, Т.619); передумови кожної звіряє дзеркало
  test('EARS 4: «Голка» — постріл по цілі, яку видно лише через «Жайвора», далі власного огляду («Нетрі», 8 клітинок)', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const { save, probe, mirror } = landed(45, [['sniper'], ['skylark']]);
    await openBattle(page, save, probe, false);
    mirror.launch(probe);
    for (let i = 0; i < 2; i++) await endTurnBoth(page, mirror);
    const s = mirror.state;
    const target = unitOf(s, 'a3');
    expect(distance(unitOf(s, 's1').pos, target.pos), 'ціль далі огляду').toBeGreaterThan(s.map.vision!);
    expect(seenNow(mirror, 'a3'), 'передумова: ціль у тумані').toBe(false);
    await select(page, 's1');
    await tapCell(page, target.pos);
    await expect(page.locator('#benemy'), 'без «Жайвора» меню на клітинці немає').toBeHidden();

    await launchBoth(page, mirror, 's2', { x: 0, y: 7 });
    expect(seenNow(mirror, 'a3'), 'через «Жайвора» ціль видно').toBe(true);
    await select(page, 's1');
    await tapCell(page, target.pos);
    await expect(page.locator('#benemy .em-name')).toHaveText(target.name);
    await page.locator('#benemy [data-act="aimed"]').click();
    resolveAttack(s, 's1', 'a3', 'aimed');
    await expect(card(page, 's1')).toHaveAttribute('aria-label', unitLine(unitOf(s, 's1')));
    expect(errors, errors.join(' | ')).toEqual([]);
  });

  test('EARS 4: дозор «Голки» бʼє по ворогові, якого показує лише «Жайвір»; без нього — мовчить', async ({ page }) => {
    const errors = watchErrors(page);
    for (const lark of [true, false]) {
      const { save, probe, mirror } = landed(45, [['sniper'], ['skylark']]);
      await openBattle(page, save, probe, false);
      mirror.launch(probe);
      await endTurnBoth(page, mirror);
      if (lark) await launchBoth(page, mirror, 's2', { x: 6, y: 10 });
      await select(page, 's1');
      await page.locator('#btn-ow').click();
      mirror.overwatch(unitOf(mirror.state, 's1'));
      await endTurnBoth(page, mirror);
      const name = unitOf(mirror.state, 's1').name;
      const shot = `Дозор: ${name} — влучання`;
      expect(mirror.turnSummary.includes(shot), `передумова, ${lark}`).toBe(lark);
      if (lark) await expect(page.locator('#bturn')).toContainText(shot);
      else await expect(page.locator('#bturn')).not.toContainText('Дозор:');
    }
    expect(errors, errors.join(' | ')).toEqual([]);
  });

  test('EARS 4: «Грім» — епіцентр лише там, куди загін бачить: з «Жайвором» — постріл, без нього — відмова', async ({ page }) => {
    const errors = watchErrors(page);
    const { save, probe, mirror } = landed(104, [['launcher'], ['skylark']]);
    await openBattle(page, save, probe, false);
    mirror.launch(probe);
    const s = mirror.state;
    const to = unitOf(s, 'a2').pos;
    expect(seenNow(mirror, 'a2'), 'передумова: ціль у тумані').toBe(false);
    await select(page, 's1');
    await page.locator('#btn-heavy').click();
    await tapCell(page, to);
    await expect(page.locator('#binfo')).toHaveText('Епіцентра не видно — снаряд б’є лише у видиму клітинку.');

    await launchBoth(page, mirror, 's2', { x: 12, y: 7 });
    await select(page, 's1');
    await page.locator('#btn-heavy').click();
    await tapCell(page, to);
    await expect(page.locator('#binfo')).toContainText('Повторний тап у цю клітинку — постріл');
    await tapCell(page, to);
    launchShell(s, 's1', to);
    await expect(card(page, 's1')).toHaveAttribute('aria-label', unitLine(unitOf(s, 's1')));
    expect(errors, errors.join(' | ')).toEqual([]);
  });

  test('EARS 4: «Стрибок» — на клітинку, яку видно лише через «Жайвора»', async ({ page }) => {
    const errors = watchErrors(page);
    const { save, probe, mirror } = landed(1, [['blink'], ['skylark']]);
    await openBattle(page, save, probe, false);
    mirror.launch(probe);
    const s = mirror.state;
    const to = { x: 14, y: 12 };
    expect(mirror.seen().has('14,12'), 'передумова: клітинка в тумані').toBe(false);
    await select(page, 's1');
    await page.locator('#btn-tactics').click();
    await page.locator('#btn-blink').click();
    await tapCell(page, to);
    await expect(page.locator('#binfo')).toHaveText('✗ Загін не бачить цієї клітинки');

    await launchBoth(page, mirror, 's2', { x: 10, y: 8 });
    await select(page, 's1');
    await page.locator('#btn-tactics').click();
    await page.locator('#btn-blink').click();
    await tapCell(page, to);
    await expect(page.locator('#binfo')).toContainText('Повторний тап у цю клітинку — стрибок');
    await tapCell(page, to);
    useBlink(s, 's1', to);
    await expect(card(page, 's1')).toHaveAttribute('aria-label', unitLine(unitOf(s, 's1')));
    await tapCell(page, to);
    await expect(page.locator('#binfo'), 'боєць на новій клітинці').toContainText(unitOf(s, 's1').name);
    expect(errors, errors.join(' | ')).toEqual([]);
  });

  test('EARS 5: привида в зоні «Жайвора» не видно, а ворога поруч — видно', async ({ page }) => {
    const errors = watchErrors(page);
    const { save, probe, mirror } = landed(8, [[], ['skylark']], 45);
    await openBattle(page, save, probe, false);
    mirror.launch(probe);
    const s = mirror.state;
    await launchBoth(page, mirror, 's2', { x: 6, y: 13 });
    const ghost = unitOf(s, 'a3');
    expect(ghost.kind).toBe('shadow');
    expect(hiddenFrom(s, ghost, 'player'), 'передумова: привид невидимий').toBe(true);
    expect(mirror.seen().has(`${ghost.pos.x},${ghost.pos.y}`), 'його клітинка — в огляді апарата').toBe(true);
    await select(page, 's1');
    await tapCell(page, ghost.pos);
    await expect(page.locator('#benemy')).toBeHidden();
    await tapCell(page, unitOf(s, 'a1').pos);
    await expect(page.locator('#benemy .em-name')).toHaveText(unitOf(s, 'a1').name);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// Що намальовано на полі з останнього очищення канви: зона огляду апарата, лічильник, прямокутники «досяжних» клітинок
async function watchField(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { field: { zone: string[]; counters: string[]; reach: Record<string, string[]> }; alien: string[] };
    w.field = { zone: [], counters: [], reach: {} };
    w.alien = []; // лічильники, намальовані під час ходу демонів
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, fillRect, fillText } = proto;
    const mine = (c: CanvasRenderingContext2D): boolean => c.canvas.id === 'battle';
    proto.clearRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof clearRect>): void {
      if (mine(this) && a[0] === 0 && a[1] === 0 && a[2] === this.canvas.width) w.field = { zone: [], counters: [], reach: {} };
      clearRect.apply(this, a);
    };
    proto.fillRect = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof fillRect>): void {
      if (mine(this)) {
        const [x, y, wd, h] = a;
        const cell = this.canvas.width / 20;
        if (this.fillStyle === 'rgba(84, 224, 255, 0.07)' && wd === cell && h === cell) w.field.zone.push(`${x / cell},${y / cell}`);
        if (wd === cell - 2 && h === cell - 2) (w.field.reach[String(this.fillStyle)] ??= []).push(`${(x - 1) / cell},${(y - 1) / cell}`);
      }
      fillRect.apply(this, a);
    };
    proto.fillText = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof fillText>): void {
      if (mine(this) && this.fillStyle === '#eaf6ff') {
        w.field.counters.push(String(a[0]));
        if (document.getElementById('bctx-turn')?.textContent?.includes('демонів')) w.alien.push(String(a[0]));
      }
      fillText.apply(this, a);
    };
  });
}
const field = (page: Page): Promise<{ zone: string[]; counters: string[]; reach: Record<string, string[]> }> =>
  page.evaluate(() => (window as unknown as { field: { zone: string[]; counters: string[]; reach: Record<string, string[]> } }).field);
const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();
// середня яскравість клітинки канви
const luma = (page: Page, c: Vec2): Promise<number> =>
  page.locator('#battle').evaluate(
    (cv: HTMLCanvasElement, [x, y, w]) => {
      const cell = cv.width / w;
      const { data } = cv.getContext('2d')!.getImageData(x * cell + 4, y * cell + 4, cell - 8, cell - 8);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.3 * data[i]! + 0.59 * data[i + 1]! + 0.11 * data[i + 2]!;
      return (sum * 4) / data.length;
    },
    [c.x, c.y, MISSION_MAP_W] as const
  );

test.describe('п82.6: туман, зона й лік ходів на полі (EARS 3, 6, 12)', () => {
  test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

  test('EARS 3, 6, 12: досяжні клітинки й зона під вказівником; два ходи апарат світить, на третьому — туман і «згас»', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await watchField(page);
    const { save, probe, first, mirror } = party(['skylark'], false);
    await openBattle(page, save, probe, false);
    mirror.launch(probe);
    const s = mirror.state;
    const u = unitOf(s, first);
    const to = fogCell(s, u);
    const zone = sorted(computeVisibleCells(s, to, 'player', SKYLARK_VISION));
    // клітинка зони, яку без апарата не видно, далі від фігури й юнітів: на ній видно туман
    const base = mirror.seen();
    const probeCell = zone
      .map((k) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) }))
      .find((c) => !base.has(`${c.x},${c.y}`) && distance(c, to) >= 2 && s.units.every((o) => distance(o.pos, c) > 3));
    expect(probeCell, 'передумова: є клітинка зони в тумані').toBeDefined();

    await select(page, first);
    await page.locator('#btn-tactics').click();
    await page.locator('#btn-skylark').click();
    await page.locator('#battle').scrollIntoViewIfNeeded();
    await page.locator('#battle').hover({ position: await center(page, to) });
    await expect.poll(async () => sorted((await field(page)).zone), { message: 'зона під вказівником' }).toEqual(zone);
    const reach = sorted(
      Array.from({ length: MISSION_MAP_W * MISSION_MAP_H }, (_, i) => ({ x: i % MISSION_MAP_W, y: Math.floor(i / MISSION_MAP_W) }))
        .filter((c) => distance(u.pos, c) <= 10 && !isBlocked(s.map, c))
        .map((c) => `${c.x},${c.y}`)
    );
    const drawn = Object.values((await field(page)).reach).map((v) => sorted(v));
    expect(drawn, 'досяжні клітинки (≤10, не стіни)').toContainEqual(reach);

    const dim = await luma(page, probeCell!);
    await tapCell(page, to);
    await tapCell(page, to);
    launchSkylark(s, first, to);
    await expect.poll(async () => (await field(page)).counters, { message: 'лічильник ходів' }).toEqual(['2']);
    expect(sorted((await field(page)).zone), 'зона над апаратом (заливка; пунктир і тінь — render.frames.test)').toEqual(zone);
    await expect.poll(() => luma(page, probeCell!), { message: 'туман відкрився' }).toBeGreaterThan(dim + 8);

    // EARS 6: апарат світить і в обидва ходи ворогів — з лічильником ходу, якого ще триває відлік
    const alien = (): Promise<string[]> => page.evaluate(() => [...new Set((window as unknown as { alien: string[] }).alien.splice(0))]);
    await endTurnBoth(page, mirror);
    expect(await alien(), 'перший хід демонів').toEqual(['2']);
    await expect.poll(async () => (await field(page)).counters, { message: 'другий хід' }).toEqual(['1']);
    await expect(page.locator('#log'), 'ще світить').not.toContainText('⌖ «Жайвір» згас');
    await endTurnBoth(page, mirror);
    expect(await alien(), 'другий хід демонів').toEqual(['1']);
    await expect(page.locator('#log')).toContainText('⌖ «Жайвір» згас');
    await expect.poll(async () => (await field(page)).counters, { message: 'апарата немає' }).toEqual([]);
    expect((await field(page)).zone, 'зони немає').toEqual([]);
    await expect.poll(() => luma(page, probeCell!), { message: 'туман повернувся' }).toBeLessThan(dim + 4);
    expect(errors, errors.join(' | ')).toEqual([]);
  });

  test('EARS 12: запуск і зникнення звучать', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      const w = window as unknown as { tones: number[] };
      w.tones = [];
      const set = AudioParam.prototype.setValueAtTime;
      AudioParam.prototype.setValueAtTime = function (this: AudioParam, v: number, t: number): AudioParam {
        w.tones.push(v);
        return set.call(this, v, t);
      };
    });
    const { save, probe, first, mirror } = party(['skylark'], false);
    await openBattle(page, save, probe, false, 'uk', '1');
    mirror.launch(probe);
    const tones = (): Promise<number[]> => page.evaluate(() => (window as unknown as { tones: number[] }).tones.splice(0));
    await select(page, first);
    await tones();
    await launchBoth(page, mirror, first, fogCell(mirror.state, unitOf(mirror.state, first)));
    await expect.poll(async () => tones(), { message: 'трель запуску' }).toEqual(expect.arrayContaining([140, 1760]));
    await endTurnBoth(page, mirror);
    await tones();
    await endTurnBoth(page, mirror);
    await expect.poll(async () => tones(), { message: 'трель зникнення' }).toEqual(expect.arrayContaining([2093, 420]));
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// EARS 2, 13: відмови словами таблиці текстів ADR-0366; стан бою не міняється
const REFUSAL: Record<Lang, { far: string; wall: string; used: RegExp; none: RegExp; arm: RegExp }> = {
  uk: {
    far: '✗ Задалеко: «Жайвір» летить до 10 клітинок.',
    wall: '✗ Над стіною «Жайвір» не зависає.',
    used: /«Жайвора» вже запущено\.$/,
    none: /«Жайвора» немає \(видайте у вікні спорядження перед вильотом\)\.$/,
    arm: /^«Жайвір»: тапніть клітинку \(≤10\)/,
  },
  en: {
    far: '✗ Too far: the Skylark flies up to 10 cells.',
    wall: '✗ The Skylark cannot hover over a wall.',
    used: /the Skylark has already been launched\.$/,
    none: /no Skylark \(issue one in the loadout window before the sortie\)\.$/,
    arm: /^Skylark: tap a cell \(≤10\)/,
  },
  de: {
    far: '✗ Zu weit: Die Lerche fliegt bis 10 Felder.',
    wall: '✗ Über einer Wand schwebt die Lerche nicht.',
    used: /Die Lerche ist schon gestartet\.$/,
    none: /keine Lerche \(in der Ausrüstung vor dem Einsatz ausgeben\)\.$/,
    arm: /^Lerche: Tippe ein Feld an \(≤10\)/,
  },
};

test.describe('п82.6: відмови (EARS 2, 13)', () => {
  test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

  for (const lang of LANGS) {
    test(`EARS 2: далеко, стіна, вже запущено, немає — ${lang}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe, first, mirror } = party(['skylark'], true);
      await openBattle(page, save, probe, false, lang);
      mirror.launch(probe);
      const s = mirror.state;
      const u = unitOf(s, first);
      const cells = Array.from({ length: MISSION_MAP_W * MISSION_MAP_H }, (_, i) => ({
        x: i % MISSION_MAP_W,
        y: Math.floor(i / MISSION_MAP_W),
      }));
      const far = cells.find((c) => distance(u.pos, c) > 10 && !isBlocked(s.map, c))!;
      const wall = cells.find((c) => distance(u.pos, c) <= 10 && isBlocked(s.map, c))!;
      const second = s.units.filter((x) => x.side === 'player').find((x) => x.id !== first)!;
      const binfo = page.locator('#binfo');
      const before = await card(page, first).getAttribute('aria-label');
      await select(page, first);
      await page.keyboard.press('f');
      await expect(binfo).toHaveText(REFUSAL[lang].arm);
      for (const [cell, text] of [
        [far, REFUSAL[lang].far],
        [wall, REFUSAL[lang].wall],
      ] as const) {
        await tapCell(page, cell);
        await expect(binfo).toHaveText(text);
        await tapCell(page, cell);
        await expect(binfo, 'другий тап не запускає').toHaveText(text);
      }
      await expect(card(page, first), 'AP на місці').toHaveAttribute('aria-label', before!);
      await page.keyboard.press('Escape');
      await launchBoth(page, mirror, first, fogCell(s, unitOf(s, first)));
      await select(page, first);
      await page.keyboard.press('f');
      await expect(binfo).toHaveText(REFUSAL[lang].used);
      await select(page, second.id);
      await page.keyboard.press('f');
      await expect(binfo).toHaveText(REFUSAL[lang].none);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  }
});
// Гра зі слота 1 на геосцені: без навчання, сюжету й звуку
async function openGeo(page: Page, save: string, lang: Lang = 'uk'): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.settings.fullBattle', '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.goto(`./?lang=${lang}`);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

type Mode = 'миша' | 'палець' | 'клавіші';
async function press(page: Page, sel: string, mode: Mode): Promise<void> {
  const l = page.locator(sel);
  if (mode === 'палець') await l.tap();
  else if (mode === 'клавіші') {
    await l.focus();
    await page.keyboard.press('Enter');
  } else await l.click();
}
// «Кузня»: на вікні зі смугою вкладок — вкладка «База», інакше перемикач «База»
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
// «+1 тік» — доки не приземлиться зонд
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

for (const mode of ['миша', 'палець', 'клавіші'] as const) {
  test.describe(`п82.6: шлях предмета — ${mode} (EARS 9)`, () => {
    test.use(
      mode === 'палець'
        ? { viewport: { width: 834, height: 1194 }, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } }
        : { viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } }
    );

    test(`EARS 9: «Кузня» — без протоколу 60 кр. і 16 тіків, видача, бій, незапущений лишається — ${mode}`, async ({ page }) => {
      const errors = watchErrors(page);
      const p = createParty(4, 'норма');
      p.econ.money = 500;
      await openGeo(page, serializeParty(p));
      await openForge(page, mode);
      await press(page, '#rc-itm-skylark', mode);
      // 60 кр. і 16 тіків — числа ADR-0366 літералами; на сторінці — з бонусами партії (правило ядра)
      const price = forgePrice(60, p.campaign.preset, p.campaign.regions);
      await expect(page.locator('#rc-itm-skylark'), 'ціна на плитці, без замка').toContainText(`${price} кр.`);
      await expect(page.locator('#rc-itm-skylark')).not.toContainText('🔒');
      await press(page, '#btn-order-skylark', mode);
      await expect(page.locator('#forge-queue')).toContainText('Жайвір');
      await press(page, '#btn-order-skylark', mode);
      await press(page, '#bv-close', mode);
      const ticks = forgeTicks(16, p.research, p.base, p.campaign.regions);
      const chip = (n: number) => page.locator(`#forge-store [role="img"][aria-label="Жайвір ${n}"]`);
      await ticksOnPage(page, ticks - 1);
      await openForge(page, mode);
      await expect(page.locator('#forge-store [role="img"]'), 'на тік раніше складу ще немає').toHaveCount(0);
      await press(page, '#bv-close', mode);
      await ticksOnPage(page, 1);
      await openForge(page, mode);
      await expect(chip(1), 'строк першого минув — один виріб').toBeVisible();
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
        await press(page, `#btn-lo-i-${id}-skylark`, mode);
        await expect(page.locator(`#btn-lo-i-${id}-skylark`)).toHaveAttribute('aria-pressed', 'true');
      }
      await press(page, '#btn-deploy', mode);
      await expect(page.locator('#battle-panel')).toBeVisible();
      // перший запускає, другий — ні; тоді весь загін евакуюється
      await press(page, `#bsquad .sq-card[data-unit="${one}"]`, mode);
      await press(page, '#btn-tactics', mode);
      await press(page, '#btn-skylark', mode);
      const canvas = page.locator('#battle');
      await canvas.scrollIntoViewIfNeeded();
      const own = (await canvas.boundingBox())!;
      // клітинка біля центру мапи в межах 10 — шукає ядро: перша вільна з тих, що гра дозволяє
      const info = page.locator('#binfo');
      for (const [x, y] of [
        [10, 10],
        [10, 8],
        [8, 10],
        [12, 10],
        [6, 6],
        [14, 14],
      ] as const) {
        const position = { x: ((x + 0.5) * own.width) / MISSION_MAP_W, y: ((y + 0.5) * own.height) / MISSION_MAP_H };
        await (mode === 'палець' ? canvas.tap({ position }) : canvas.click({ position }));
        if ((await info.textContent())!.startsWith('Повторний тап')) {
          await (mode === 'палець' ? canvas.tap({ position }) : canvas.click({ position }));
          break;
        }
      }
      await expect(page.locator('#log')).toContainText('запускає «Жайвора»');
      for (const id of squad) {
        await press(page, `#bsquad .sq-card[data-unit="${id}"]`, mode);
        await press(page, '#btn-evac', mode);
      }
      await press(page, '#btn-evac-yes', mode);
      await expect(page.locator('#bresult')).toContainText('ЕВАКУЙОВАНО');
      await leaveBattle(page, mode === 'палець');
      const { store, equipped } = (await stored(page, 'auto')).state.workshop;
      expect(store.skylark, 'на складі нічого: обидва видано').toBe(0);
      expect(equipped[one]?.skylark, 'запущений витрачено').toBeUndefined();
      expect(equipped[two]?.skylark, 'незапущений лишився при бійці').toBe(true);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

test.describe('п82.6: «Спорядити» й «Авто» (EARS 17)', () => {
  test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

  test('EARS 17: «Спорядити» кладе «Жайвора» загонові, «Авто» запускає, коли загін нікого не бачить', async ({ page }) => {
    const errors = watchErrors(page);
    const { probe, mirror } = landed(1, []); // сід, де бот запускає апарат першою дією (перебір по ядру)
    mirror.party.workshop.store.skylark = 3;
    const save = serializeParty(mirror.party);
    // журнал короткий: запуск першого ходу з нього витісняється — ловимо появу рядка
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const w = window as unknown as { lark?: string };
        if (w.lark === undefined && document.getElementById('log')?.textContent?.includes('запускає «Жайвора»'))
          w.lark = document.getElementById('bctx-turn')?.textContent ?? '';
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    mirror.launch(probe);
    expect(
      mirror.state.units.filter((u) => u.side === 'alien' && mirror.sees(u)),
      'передумова: на першому ході ворогів не видно'
    ).toEqual([]);
    await openGeo(page, save);
    await page.locator(`#op-probe-${probe} button.mission`).click();
    await page.locator('#btn-gear-squad').click();
    const given = await page.locator('.lo-card [id$="-skylark"][aria-pressed="true"]').count();
    expect(given, '«Спорядити» видало кожному з трьох').toBe(3);
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    await page.locator('#btn-auto-battle').click();
    // ворогів на першому ході не видно — апарат летить одразу, а не коли-небудь у бою
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { lark?: string }).lark), { message: 'запуск в «Авто»', timeout: 60_000 })
      .toContain('хід 1 ');
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// EARS 10: сейви до фази (без ключа `skylark`): v1.12.0 — еталон Фази 77, v1.18.0 — записаний кодом тегу (Т.697)
for (const version of ['1.12.0', '1.18.0']) {
  test(`EARS 10: сейв v${version} вантажиться, «Кузня» показує «Жайвора», бій іде, версія — 9`, async ({ page }) => {
    const errors = watchErrors(page);
    const file = readFileSync(new URL(`./save-v${version}.json`, import.meta.url), 'utf8');
    expect(file, 'еталон без «Жайвора»').not.toContain('skylark');
    await openGeo(page, file);
    await openForge(page, 'миша');
    await expect(page.locator('#rc-itm-skylark')).toBeVisible();
    await page.locator('#bv-close').click();
    await tickToProbe(page);
    await page.locator('#ops button.mission').first().click();
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();
    await page.locator('#btn-end').click();
    await expect(page.locator('#bctx-turn')).toHaveText('хід 2 · загін', { timeout: 60_000 });
    const now = await stored(page, 'auto');
    expect(now.version).toBe(9);
    expect(now.state.workshop.store.skylark).toBe(0);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}
