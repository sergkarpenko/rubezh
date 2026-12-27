// e2e/phase82.scenario.ts — «Жайвір» у бою (Фаза 82, ADR-0366; п82.3, Т.782). Решта гейтів фази — п82.6.
// - EARS 11, #1330: кожна кнопка картки «Тактика» видна цілком — не за краєм вікна, а у видимій частині панелі бою, що
//   обрізає все за собою; чотири й п'ять кнопок, uk / en / de.
// - EARS 1, 12: запуск мишею, клавішами й пальцем — прев'ю, другий тап, туман, рядок журналу, кнопка «витрачено».
import { expect, test, type Page } from '@playwright/test';
import { distance, isBlocked, launchSkylark, type GameState, type Unit, type Vec2 } from '../src/core/combat';
import { sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { createParty, serializeParty, type Party } from '../src/core/save';
import { chosenSquad } from '../src/core/squad';
import { equipItem, type ItemId } from '../src/core/workshop';
import { CoreMirror, unitLine } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];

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

async function openBattle(page: Page, save: string, probe: string, full: boolean, lang: Lang = 'uk'): Promise<void> {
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
  const mapTab = page.locator('#geo-tab-map');
  if (await mapTab.isVisible()) await mapTab.click();
  await page.locator(`#op-probe-${probe} button.mission`).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
}

// Частка кожної видимої кнопки картки, яку справді видно й можна натиснути, — сітка 5 × 5 точок, %
const shares = (page: Page): Promise<Record<string, number>> =>
  page.locator('#btactics').evaluate((card) => {
    // звичайний вигляд телефона: картка нижче згину, як і плитки дій, — гортаємо саму сторінку. Не scrollIntoView: він
    // зсуває вбік і панель, що обрізає картку, — і ховає ваду
    scrollBy(0, Math.max(0, card.getBoundingClientRect().bottom - innerHeight));
    const out: Record<string, number> = {};
    for (const b of card.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.width === 0) continue;
      let hit = 0;
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 5; j++) {
          const x = r.left + 4 + ((r.width - 8) * i) / 4;
          const y = r.top + 4 + ((r.height - 8) * j) / 4;
          // вимкнена кнопка дотику пропускає крізь себе (pointer-events) — під нею сама картка, якщо край панелі її не обрізав
          const top = document.elementFromPoint(x, y);
          if (b.contains(top) || (b.disabled && top === card)) hit++;
        }
      out[b.id] = hit * 4;
    }
    return out;
  });

const FOUR = ['btn-smoke', 'btn-jammer', 'btn-web', 'btn-blink'];
for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 1280, height: 720, touch: false },
  { width: 320, height: 568, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 834, height: 1194, touch: true },
  { width: 1194, height: 834, touch: true },
]) {
  const key = `${win.width} × ${win.height}, ${win.touch ? 'дотик' : 'миша'}`;
  test.describe(`п82.3: картка «Тактика» — ${key}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch, isMobile: win.touch && win.width < 500 });

    test(`#1330: кожна кнопка картки видна цілком — ${key}`, async ({ page }) => {
      const errors = watchErrors(page);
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
      const press = async (sel: string): Promise<void> => {
        const l = page.locator(sel);
        await (input === 'палець' ? l.tap() : l.click());
      };
      const card = page.locator(`#bsquad .sq-card[data-unit="${first}"]`);
      await press(`#bsquad .sq-card[data-unit="${first}"]`);
      await expect(card).toHaveAttribute('aria-label', unitLine(u));
      // «Тактику» відкрив сам «Жайвір»; виробів зі здобичі не взяв ніхто — їхніх кнопок немає
      await press('#btn-tactics');
      await expect(page.locator('#btactics button:visible')).toHaveCount(3);
      if (input === 'клавіші') {
        await press('#btn-tactics');
        await page.keyboard.press('f');
      } else await press('#btn-skylark');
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
      await expect(card, 'перший тап AP не бере').toHaveAttribute('aria-label', unitLine(u));
      expect(await larks(), 'до запуску апарата немає').toBe(0);
      await tap();
      launchSkylark(s, first, to);
      await expect(card).toHaveAttribute('aria-label', unitLine(u));
      await expect.poll(larks, { message: 'малюнок «Жайвора» на полі' }).toBeGreaterThan(0);
      await expect(page.locator('#binfo')).toContainText(`«Жайвора». AP ${u.ap}/${u.maxAp}.`);
      await expect(page.locator('#log')).toContainText(`⌖ ${u.name} запускає «Жайвора» над (${to.x}, ${to.y})`);
      await press('#btn-tactics');
      await expect(page.locator('#btn-skylark'), 'раз на бій').toBeDisabled();
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}
