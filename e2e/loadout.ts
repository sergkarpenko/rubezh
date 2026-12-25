// e2e/loadout.ts — ADR-0356: зброя, модуль, броня й виріб зі здобичі у вікні «Спорядження перед вильотом» — плитки зони
// фігури: спершу зона, потім річ. Витратники й око — одним тапом, без цього модуля.
import { expect, type Page } from '@playwright/test';

export const LOADOUT_ZONES = { w: 'weapon', m: 'mod', a: 'armor', l: 'loot' } as const;

const press = (page: Page, sel: string, touch: boolean): Promise<void> => (touch ? page.locator(sel).tap() : page.locator(sel).click());

// Закрити плитки вибору, якщо відкрито: тап по заголовку вікна (біля підпису ряду бюстів дотик притягує до бюста)
export async function closeZone(page: Page, touch = false): Promise<void> {
  if ((await page.locator('.lo-sheet').count()) > 0) await press(page, '#loadout-title', touch);
  await expect(page.locator('.lo-sheet')).toHaveCount(0);
}

// Відкрити плитки зони бійця unit, якщо їх ще не відкрито
export async function openZone(page: Page, unit: string, kind: keyof typeof LOADOUT_ZONES, touch = false): Promise<void> {
  const zone = `#btn-lo-${LOADOUT_ZONES[kind]}-${unit}`;
  if ((await page.locator(zone).getAttribute('aria-expanded')) !== 'true') {
    await closeZone(page, touch); // чужі плитки можуть закривати цю зону
    await press(page, zone, touch);
  }
  await expect(page.locator(`.lo-sheet[data-zone="${LOADOUT_ZONES[kind]}"]`)).toBeVisible();
}

// Торкнутись плитки: видає річ, а видану броню, модуль чи виріб — знімає
export async function pickInZone(page: Page, unit: string, kind: keyof typeof LOADOUT_ZONES, what: string, touch = false): Promise<void> {
  await openZone(page, unit, kind, touch);
  await press(page, `#btn-lo-${kind}-${unit}-${what}`, touch);
}
