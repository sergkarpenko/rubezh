// Стани виміру пізньої партії з e2e/save-phase80.json — спільні для гейтів фаз 80 і 81 (таблиці ADR-0364 п. 19 і
// ADR-0365 п. 17). save-phase80.json: партія бота (сід 7, «норма») до 41-ї доби, 12 бійців (четверо в лікарні),
// 3 перехоплювачі, дві операції, склад і трофеї по 12, усім пілотам обрано навички (12s). Решта три стани — з нього:
// перші 7 бійців і без навичок (як у бота). Журнали ядра в ньому порожні, курсори по них — нуль (вигляд той самий).
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { Lang } from './lang-gates';

export const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
export const STATES = ['12s', '12n', '7s', '7n'] as const;
export type State = (typeof STATES)[number];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Raw = { state: Record<string, any> };
const SAVE = readFileSync(new URL('./save-phase80.json', import.meta.url), 'utf8');

export function stateSave(name: State, edit: (raw: Raw) => void = () => {}): string {
  const raw = JSON.parse(SAVE) as Raw;
  const { roster, intercept } = raw.state;
  if (name.startsWith('7')) {
    for (const u of roster.soldiers.splice(7) as { id: string }[]) {
      delete roster.careers[u.id];
      delete roster.hospital[u.id];
    }
  }
  if (name.endsWith('n')) for (const f of intercept.fighters) delete f.pilot.skills;
  // ADR-0366 EARS 16, ADR-0368 EARS 26: межі прокрутки — і з «Жайвором» та «Кротом» на складі
  raw.state.workshop.store.skylark = 12;
  raw.state.workshop.store.mole = 12;
  edit(raw);
  return JSON.stringify(raw);
}

// Гра з сейвом у слоті 1: «Як грати» закрите, «Продовжити». settings — ще ключі localStorage до завантаження; end —
// сейв закінченої партії: замість геосцени — екран перемоги чи поразки
export async function openGame(
  page: Page,
  save: string,
  lang: Lang,
  settings: Readonly<Record<string, string>> = {},
  end?: '#campaign-victory' | '#campaign-defeat'
): Promise<void> {
  await page.addInitScript(
    ([s, extra]) => {
      localStorage.clear();
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      for (const [k, v] of Object.entries(JSON.parse(extra!) as Record<string, string>)) localStorage.setItem(k, v);
      localStorage.setItem('rubezh.save.1', s!);
    },
    [save, JSON.stringify(settings)]
  );
  await page.goto('./?lang=' + lang);
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator(end ?? '#geo-panel')).toBeVisible();
}

// Інший сейв без перезавантаження сторінки — меню «Збереження», слот 1
export async function loadSave(page: Page, save: string): Promise<void> {
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    for (const id of ['btn-menu', 'btn-menu-save', 'btn-load-1']) (document.getElementById(id) as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, save);
  await expect(page.locator('#save-dialog')).toBeHidden();
}
