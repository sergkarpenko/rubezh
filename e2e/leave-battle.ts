// e2e/leave-battle.ts — ADR-0358 п. 15: «Повернутись на геосцену» — спершу картка пам'яті на кожного загиблого, тоді решта
import { expect, type Page } from '@playwright/test';

export async function leaveBattle(page: Page, touch = false): Promise<void> {
  const press = (sel: string): Promise<void> => (touch ? page.locator(sel).tap() : page.locator(sel).click());
  // підказка загиблого у вікні результату — «✝ » і рядок втрати; картка показує той самий рядок
  const lost = await page.locator('#bresult .rb-dead, #bresult .rbest-dead').evaluateAll((b) => b.map((x) => (x as HTMLElement).title));
  // з page.clock мітка часу події — мить першого читання: без цього обидва тапи мають однакову, і другий — «подвійний»
  await page.evaluate(() => document.addEventListener('click', (ev) => ev.timeStamp, true));
  await press('#btn-close');
  const seen: string[] = [];
  for (let i = 0; i < lost.length; i++) {
    await page.waitForTimeout(500); // тап одразу після попереднього поруч — подвійний, картку не гортає (src/ui/double-tap.ts)
    const line = page.locator('#profile-dialog .pf-dead .pf-bio');
    if (i > 0) await expect(line, 'наступна картка пам’яті').not.toHaveText(seen[i - 1]!.slice(2));
    seen.push('✝ ' + (await line.textContent()));
    await press('#btn-profile-close');
  }
  expect(seen.sort(), 'картки пам’яті — на кожного загиблого').toEqual(lost.sort());
  await expect(page.locator('#profile-dialog')).toBeHidden();
}
