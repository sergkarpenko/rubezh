// e2e/dense-battle.scenario.ts — бій на дотику (ADR-0377 п. 9 і EARS 9; ADR-0378): «щільні панелі» на iPad у портреті, коли
// звичайний вигляд вищий за вікно (#1327), і плитки дій без клавіш. Бій — штурм бази з п'ятьма бійцями й чотирма турелями;
// 12 плиток — «Грім» і димова шашка («Тактика»), 13 — ще «Стимул». Коли саме вигляд вмикається — src/ui/dense-battle.test.ts
import { expect, test, type Page } from '@playwright/test';
import { deserializeParty, serializeParty } from '../src/core/save';
import { scenarioSave } from '../src/core/scenarios';
import { equipItem, type ItemId } from '../src/core/workshop';
import { watchErrors } from './lang-gates';
import { LANGS, loadSave, openGame, type Raw } from './mid-campaign';

const GEAR: readonly ItemId[] = ['smoke', 'launcher', 'stim'];
const saves = new Map<number, string>();
function assaultSave(tiles: number): string {
  const known = saves.get(tiles);
  if (known !== undefined) return known;
  const raw = JSON.parse(scenarioSave('assault')) as Raw;
  const s = raw.state;
  const s0 = s.roster.soldiers[0];
  ['Кремінь', 'Сокира', 'Тиша', 'Буревій'].forEach((name, i) => {
    const id = 's' + (90 + i);
    s.roster.soldiers.push({ ...s0, id, name });
    s.roster.careers[id] = { ...s.roster.careers[s0.id], callsign: name };
  });
  s.research.completed.push('tac-net-1', 'tac-net-2', 'gate-key');
  s.base.places[4] = { kind: 'post', level: 2 };
  s.base.places[8] = { kind: 'post', level: 1 };
  const party = deserializeParty(JSON.stringify(raw));
  for (const item of GEAR.slice(0, tiles - 10)) {
    party.workshop.store[item] = 1;
    equipItem(party.workshop, party.roster.soldiers[0]!, item);
  }
  const save = serializeParty(party);
  saves.set(tiles, save);
  return save;
}

const measure = (page: Page) =>
  page.evaluate(() => {
    const box = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
    const tiles = [...document.querySelectorAll<HTMLElement>('#btoolbar > button')].filter((e) => e.checkVisibility());
    const at = tiles.map((e) => e.getBoundingClientRect());
    const cards = [...document.querySelectorAll('#bsquad .sq-card')].map((e) => e.getBoundingClientRect());
    const field = box('battle');
    const root = document.documentElement;
    return {
      dense: document.body.classList.contains('battle-dense'),
      scroll: [root.scrollWidth - root.clientWidth, root.scrollHeight - root.clientHeight],
      head: document.querySelector('#battle-panel > h2')!.checkVisibility(),
      field: [Math.round(field.width), Math.round(field.height)] as const,
      tiles: tiles.length,
      columns: new Set(at.map((r) => Math.round(r.left))).size,
      tileMin: Math.min(...at.flatMap((r) => [r.width, r.height])),
      tilesBelow: Math.round(Math.max(...at.map((r) => r.bottom)) - field.bottom),
      onHint: Math.round(Math.max(...at.map((r) => r.bottom)) - box('binfo').top), // понад 0 — плитки на підказці
      keys: [...document.querySelectorAll('#btoolbar .tb-key')].filter((e) => e.checkVisibility()).length,
      // підпис не виходить за низ своєї плитки
      caps: tiles.filter((e) => {
        const c = e.querySelector('.tb-cap')!;
        return c.checkVisibility() && c.getBoundingClientRect().bottom <= e.getBoundingClientRect().bottom;
      }).length,
      rows: new Set(cards.map((r) => Math.round(r.top))).size,
      cardMin: Math.min(...cards.flatMap((r) => [r.width, r.height])),
      nums: [...document.querySelectorAll('#bsquad .sq-turret .sq-tnum')].filter((e) => e.checkVisibility()).length,
    };
  });

async function assault(page: Page, tiles: number): Promise<void> {
  await loadSave(page, assaultSave(tiles));
  await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click()); // віха: штурм — з першим рухом часу
  await expect(page.locator('#bsquad .sq-card')).toHaveCount(9);
  await expect(page.locator('#btoolbar > button:not([hidden])')).toHaveCount(tiles);
}

const ipad = (width: number, height: number) => ({ viewport: { width, height }, hasTouch: true, isMobile: true });

// щільний вигляд: сторінка не гортається, поле — квадрат, загін — одним рядом із номерами турелей, плитки — не нижчі за 44 px
async function expectDense(page: Page, label: string, tiles: number): Promise<void> {
  const m = await measure(page);
  expect(m, label).toMatchObject({
    dense: true,
    scroll: [0, 0],
    head: false,
    tiles,
    columns: tiles < 13 ? 1 : 2,
    rows: 1,
    nums: 4,
    keys: 0,
    caps: tiles,
  });
  expect(m.field[0], `${label}: поле — квадрат`).toBe(m.field[1]);
  expect(m.field[0], `${label}: поле`).toBeGreaterThanOrEqual(tiles < 13 ? 580 : 510);
  expect(m.tileMin, `${label}: плитка`).toBeGreaterThanOrEqual(43.9);
  expect(m.cardMin, `${label}: картка`).toBeGreaterThanOrEqual(43.9);
  expect(m.tilesBelow, `${label}: плитки нижче поля`).toBeLessThanOrEqual(1);
}

for (const lang of LANGS)
  test.describe(`iPad у портреті, 768 × 920 — ${lang}`, () => {
    test.use(ipad(768, 920));
    test(`штурм бази з 10, 12 і 13 плитками — без прокрутки (${lang})`, async ({ page }) => {
      const errors = watchErrors(page);
      for (const tiles of [10, 12, 13]) {
        if (tiles === 10) await openGame(page, assaultSave(10), lang);
        else await page.goto('./?lang=' + lang).then(() => page.locator('#btn-start-continue').click());
        await assault(page, tiles);
        await expectDense(page, `768 × 920, ${tiles} плиток`, tiles);
        // той самий бій у решті вікон: вигляд лишається щільним
        for (const [width, height] of [
          [744, 920],
          [810, 950],
          [834, 920],
        ] as const) {
          await page.setViewportSize({ width, height });
          await expectDense(page, `${width} × ${height}, ${tiles} плиток`, tiles);
        }
        await page.setViewportSize({ width: 768, height: 920 });
      }
      expect(errors).toEqual([]);
    });
  });

for (const [width, height] of [
  [810, 950],
  [768, 954],
] as const)
  test.describe(`iPad у портреті, ${width} × ${height}`, () => {
    test.use(ipad(width, height));
    test(`щільний вигляд — з початку бою, поворот — наново (${width} × ${height})`, async ({ page }) => {
      await openGame(page, assaultSave(12), 'uk');
      await assault(page, 12);
      await expectDense(page, 'початок бою', 12);
      // вищий портрет у тому ж бою — вигляд сам не перемикається
      await page.setViewportSize({ width, height: 1300 });
      expect((await measure(page)).dense, 'вікно повищало').toBe(true);
      // альбом — без щільного вигляду; знову портрет, де бій уміщається, — звичайний
      await page.setViewportSize({ width: 1194, height: 834 });
      await expect(page.locator('body')).not.toHaveClass(/battle-dense/);
      await page.setViewportSize({ width: 834, height: 1194 });
      await expect(page.locator('body')).not.toHaveClass(/battle-dense/);
      expect(await measure(page), 'бій уміщається').toMatchObject({ dense: false, scroll: [0, 0], head: true, keys: 0 });
    });
  });

// низькі й вузькі вікна (iPad поруч з іншою програмою): сторінка гортається, але плитки на підказку не лягають
test.describe('iPad, вузьке вікно', () => {
  test.use(ipad(678, 768));
  test('678 × 768 — 12 плиток вищі за поле, підказка — під ними; вікно виросло — теж', async ({ page }) => {
    await openGame(page, assaultSave(12), 'uk');
    await assault(page, 12);
    const m = await measure(page);
    expect(m).toMatchObject({ dense: true, tiles: 12, columns: 1, keys: 0, caps: 12 });
    expect(m.onHint, 'плитки на підказці').toBeLessThanOrEqual(0);
    await page.goto('./?lang=uk').then(() => page.locator('#btn-start-continue').click());
    await page.setViewportSize({ width: 768, height: 920 });
    await assault(page, 13);
    await expectDense(page, '768 × 920', 13);
    await page.setViewportSize({ width: 768, height: 1200 }); // понад поріг ADR-0261 п. 4 — один стовпчик, поле ширшає
    await expect.poll(async () => (await measure(page)).field[0], { message: 'поле на ширину одного стовпчика' }).toBe(610);
    const tall = await measure(page);
    expect(tall).toMatchObject({ dense: true, tiles: 13, columns: 1, field: [610, 610] });
    expect(tall.onHint, 'плитки на підказці').toBeLessThanOrEqual(0);
  });
});

test.describe('iPad, де бій уміщається', () => {
  test.use(ipad(834, 1194));
  test('834 × 1194 — звичайний вигляд; в альбомі всі 12 плиток — у висоті поля', async ({ page }) => {
    await openGame(page, assaultSave(12), 'uk');
    await assault(page, 12);
    const m = await measure(page);
    expect(m).toMatchObject({ dense: false, scroll: [0, 0], head: true, field: [676, 676], columns: 1, keys: 0, caps: 12 });
    expect(m.tilesBelow).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1194, height: 834 });
    const w = await measure(page);
    expect(w).toMatchObject({ dense: false, tiles: 12, columns: 1, keys: 0, caps: 12 });
    expect(w.tilesBelow, 'остання плитка нижче поля').toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1024, height: 768 }); // поле обмежене шириною, сцена вища за нього
    const low = await measure(page);
    expect(low).toMatchObject({ dense: false, tiles: 12, columns: 1, keys: 0, caps: 12 });
    expect(low.tilesBelow, '1024 × 768: остання плитка нижче поля').toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 950, height: 500 }); // нижче за 520 px сцена росте за стовпчиком, підказка — під нею
    expect((await measure(page)).onHint, '950 × 500: плитки на підказці').toBeLessThanOrEqual(0);
    // 13 плиток двома стовпчиками: поле вужче, стовпчики — на його висоту
    await page.goto('./?lang=uk').then(() => page.locator('#btn-start-continue').click());
    await page.setViewportSize({ width: 900, height: 600 });
    await assault(page, 13);
    const two = await measure(page);
    expect(two).toMatchObject({ tiles: 13, columns: 2, keys: 0, caps: 13 });
    expect(two.tileMin).toBeGreaterThanOrEqual(43.9);
    expect(two.tilesBelow, '900 × 600: остання плитка нижче поля').toBeLessThanOrEqual(1);
  });
});

test.describe('телефон', () => {
  test.use(ipad(440, 956));
  test('440 × 956 — плитки 44 px з підписами, без клавіш', async ({ page }) => {
    await openGame(page, assaultSave(12), 'uk');
    await assault(page, 12);
    const m = await measure(page);
    expect(m).toMatchObject({ dense: false, keys: 0, caps: 12 });
    expect(m.tileMin).toBeGreaterThanOrEqual(43.9);
    const heights = await page
      .locator('#btoolbar > button:not([hidden])')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));
    expect(Math.max(...heights), 'щільніші за 58 px').toBeLessThanOrEqual(48);
  });
});

test('з мишею — клавіші в кутку плиток, як були', async ({ page }) => {
  await openGame(page, assaultSave(12), 'uk');
  await assault(page, 12);
  const m = await measure(page);
  expect(m.dense).toBe(false);
  expect(m.keys).toBeGreaterThanOrEqual(9);
});
