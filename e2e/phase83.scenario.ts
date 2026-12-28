// e2e/phase83.scenario.ts — гейти Фази 83 (ADR-0368). п83.6 (Т.794): малюнок «Крота» доходить до поля. Решту — п83.7.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { isImpassable, launchMole, MOLE_AP, type Vec2 } from '../src/core/combat';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { createParty, serializeParty } from '../src/core/save';
import { chosenSquad } from '../src/core/squad';
import { equipItem } from '../src/core/workshop';
import { watchErrors } from './lang-gates';
import { CoreMirror, unitLine } from './mirror';

test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

test('п83.6: пуск «Крота» — на клітинці малюнок, а не фігура кодом', async ({ page }) => {
  const errors = watchErrors(page);
  // саме mole.webp (менший за 4 КБ — у збірці data:), кадром 50 × 50; знак пастки того самого розміру не рахується
  const pic = readFileSync(new URL('../assets/mole.webp', import.meta.url)).toString('base64');
  await page.addInitScript((mole) => {
    const w = window as unknown as { moles: number };
    w.moles = 0;
    const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]): void {
      if (a.length === 5 && a[3] === 50 && a[4] === 50 && (a[0] as HTMLImageElement).src.endsWith(mole)) w.moles++;
      draw.apply(this, a);
    };
  }, pic);
  const moles = (): Promise<number> => page.evaluate(() => (window as unknown as { moles: number }).moles);

  const p = createParty(4, 'норма');
  p.workshop.store.mole += 1;
  equipItem(p.workshop, p.roster.soldiers[0]!, 'mole');
  const mirror = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && mirror.targets().length === 0; i++) mirror.tick();
  const save = serializeParty(mirror.party);
  const probe = mirror.targets()[0]!.id;
  const first = chosenSquad(mirror.party.roster, 3)[0]!.id;

  await page.goto('./?lang=uk');
  await page.evaluate((s) => {
    localStorage.clear();
    for (const k of ['tutorial', 'story']) localStorage.setItem('rubezh.settings.' + k, 'off');
    for (const k of ['sound', 'fullBattle', 'fullBattleLow']) localStorage.setItem('rubezh.settings.' + k, '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await page.locator(`#op-probe-${probe} button.mission`).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();

  mirror.launch(probe);
  const s = mirror.state;
  const u = s.units.find((x) => x.id === first)!;
  // вільна клітинка поруч, яку приймає ядро
  const to = [-2, -1, 0, 1, 2]
    .flatMap((dy) => [2, 1, -1, -2].map((dx): Vec2 => ({ x: u.pos.x + dx, y: u.pos.y + dy })))
    .find((c) => c.x >= 0 && c.y >= 0 && !isImpassable(s.map, c) && !s.units.some((x) => x.pos.x === c.x && x.pos.y === c.y))!;
  const card = page.locator(`#bsquad .sq-card[data-unit="${first}"]`);
  await card.click();
  await page.locator('#btn-tactics').click();
  await page.locator('#btn-mole').click();
  const canvas = page.locator('#battle');
  const tap = async (): Promise<void> => {
    const b = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: ((to.x + 0.5) * b.width) / MISSION_MAP_W, y: ((to.y + 0.5) * b.height) / MISSION_MAP_H } });
  };
  await tap();
  expect(await moles(), 'до пуску апарата немає').toBe(0);
  await tap();
  const ap = u.ap;
  launchMole(s, first, to);
  expect(u.ap).toBe(ap - MOLE_AP);
  await expect(card).toHaveAttribute('aria-label', unitLine(u));
  await expect.poll(moles, { message: 'малюнок «Крота» на полі' }).toBeGreaterThan(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});
