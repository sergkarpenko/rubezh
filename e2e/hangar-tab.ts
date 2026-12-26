// «Ангар» перед очима гравця (ADR-0364 п. 9–10): на вкладках — вкладка «Вузол», а де картки машин не стають в один ряд, — ще й
// тап по плитці машини. У колонках (миша, широкий дотик) панель видно й так — помічники нічого не роблять.
import type { Page } from '@playwright/test';

export async function showHangar(page: Page): Promise<void> {
  const tab = page.locator('#geo-tab-base');
  if (await tab.isVisible()) await tab.click();
}

export async function showFighter(page: Page, n: number): Promise<void> {
  const tile = page.locator('#btn-fighter-pick-' + n);
  if (await tile.isVisible()) await tile.click();
}
