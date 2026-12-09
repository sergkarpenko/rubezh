// e2e/story-load.scenario.ts — #767: сюжетна картка, умова якої виконана в завантаженому стані, показується одразу
// після «Продовжити», без тіку часу. Стан готує ядро (оперативник уже загинув, картки «Перша втрата» ще немає)
// і кладе в слот 1.
import { expect, test } from '@playwright/test';
import { createParty, serializeParty } from '../src/core/save';

test('#767: картка «Перша втрата» зі стану сейва — одразу після завантаження', async ({ page }) => {
  const p = createParty(7, 'норма');
  p.story.queue = []; // стартова картка вже показана
  const lost = p.roster.soldiers.pop()!; // загиблий вилучається з ростеру разом із кар'єрою (squad.ts)
  delete p.roster.careers[lost.id];
  expect(p.story.seen).not.toContain('first-death');
  const save = serializeParty(p);
  await page.addInitScript((s) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'on');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo')).toBeVisible();
  await expect(page.locator('#story-card')).toBeVisible();
  await expect(page.locator('#story-card')).toHaveAttribute('data-card', 'first-death');
});
