// e2e/phase73.scenario.ts — п73.6 (Т.697, ADR-0340): гейти «Четверта роль» у справжньому браузері.
// EARS 1 — вікно вибору з чотирма ролями без прокрутки (до фази на цих вікнах її не було) на семи вікнах п73.1 трьома
// мовами й трьома темами; ціль на дотику — 44 px. EARS 2 — «Оберіг» мишею, дотиком і клавішею R, страж — дзеркало ядра.
// EARS 7 — сейв формату v1.8.0 (save-v1.8.0.json) вантажиться з тими самими ролями й гілками. EARS 12 — після
// бою «Оберегу» на бійцях немає (поглинання «Бастіону», «двічі» «Хранителя» й наступний бій тримають тести ядра).
// Партії готує ядро в Node і кладе в слот 1; сторінка — «Продовжити». Слова — літералами.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { castRoleWard, type Vec2 } from '../src/core/combat';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import { createParty, deserializeParty, serializeParty } from '../src/core/save';
import { chooseRole } from '../src/core/squad';
import { CoreMirror, unitLine } from './mirror';

type Lang = 'uk' | 'en' | 'de';
const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const THEMES = ['neon', 'dawn', 'brass'] as const;

// Сім вікон макета п73.1 (ADR-0340, «Макет вікна підвищення з чотирма кнопками»)
const WINDOWS = [
  { width: 320, height: 568, touch: true, mobile: true },
  { width: 375, height: 667, touch: true, mobile: true },
  { width: 440, height: 956, touch: true, mobile: true },
  { width: 568, height: 320, touch: true, mobile: true },
  { width: 956, height: 440, touch: true, mobile: true },
  { width: 834, height: 1194, touch: true, mobile: false },
  { width: 1366, height: 768, touch: false, mobile: false },
] as const;

const RUNESMITH: Record<Lang, readonly [name: string, desc: string]> = {
  uk: ['Рунник — «Оберіг»', 'поглинає 4 шкоди — собі чи своєму до 6 клітинок, 2 AP'],
  en: ['Runesmith — ‘Ward’', 'absorbs 4 damage — on self or an ally up to 6 cells away, 2 AP'],
  de: ['Runenschmied — „Bann“', 'fängt 4 Schaden ab — für sich oder Verbündete im Umkreis von 6 Feldern, 2 AP'],
};

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Свіжа сторінка з партією в слоті 1 (сховище очищене — «Продовжити» бере саме її)
async function openSave(page: Page, save: string, lang: Lang = 'uk'): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeAttached();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

// ---------- EARS 1: вікно вибору ролі ----------

// Перший боєць — «Боєць» без ролі: вікно підвищення відкривається одразу після завантаження
function promotionSave(): string {
  const p = createParty(42, 'норма');
  p.roster.careers[p.roster.soldiers[0]!.id]!.xp = 2;
  return serializeParty(p);
}

for (const win of WINDOWS) {
  test.describe(`п73.6: вікно ролі — ${win.width} × ${win.height}`, () => {
    test.use({
      viewport: { width: win.width, height: win.height },
      hasTouch: win.touch,
      isMobile: win.mobile,
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('чотири ролі без прокрутки, слова в плитках — uk, en, de, три теми', async ({ page }) => {
      const errors = watchErrors(page);
      const save = promotionSave();
      for (const lang of LANGS) {
        await openSave(page, save, lang);
        const dialog = page.locator('#role-dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.role-pick')).toHaveCount(4);
        await expect(dialog.locator('.role-pick b').nth(3)).toHaveText(RUNESMITH[lang][0]);
        await expect(dialog.locator('.role-pick .meta').nth(3)).toHaveText(RUNESMITH[lang][1]);
        for (const theme of THEMES) {
          const label = `${win.width} × ${win.height}, ${lang}, ${theme}`;
          const m = await dialog.evaluate(async (d, th) => {
            document.documentElement.dataset.theme = th;
            await document.fonts.ready;
            const over = (e: Element): number[] => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight];
            return {
              overflow: [...over(d), ...over(d.querySelector('.screen-dialog')!)],
              picks: [...d.querySelectorAll<HTMLElement>('.role-pick')].map((b) => {
                const r = b.getBoundingClientRect();
                const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
                const pic = b.querySelector('.career-pic')!.getBoundingClientRect();
                const outside: string[] = [];
                const onPic: string[] = [];
                for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
                  const range = document.createRange();
                  range.selectNodeContents(n);
                  for (const t of range.getClientRects()) {
                    if (t.left < r.left - 0.5 || t.right > r.right + 0.5 || t.top < r.top - 0.5 || t.bottom > r.bottom + 0.5)
                      outside.push(n.textContent!);
                    if (t.left < pic.right - 0.5 && t.right > pic.left + 0.5 && t.top < pic.bottom - 0.5 && t.bottom > pic.top + 0.5)
                      onPic.push(n.textContent!);
                  }
                }
                const inView = r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
                return { id: b.id, size: [r.width, r.height], inView, outside, onPic };
              }),
            };
          }, theme);
          expect(
            m.picks.map((p) => p.id),
            `${label}: порядок ролей`
          ).toEqual(['btn-role-assault', 'btn-role-sniper', 'btn-role-medic', 'btn-role-runesmith']);
          expect(Math.max(...m.overflow), `${label}: прокрутка вікна (${m.overflow})`).toBeLessThanOrEqual(0);
          for (const p of m.picks) {
            expect(p.inView, `${label}: ${p.id} — у межах вікна`).toBe(true);
            expect(p.outside, `${label}: ${p.id} — слова в межах плитки`).toEqual([]);
            expect(p.onPic, `${label}: ${p.id} — слова не на малюнку`).toEqual([]);
            if (win.touch) expect(Math.min(...p.size), `${label}: ${p.id} — ціль 44 px`).toBeGreaterThanOrEqual(44);
          }
        }
      }
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// ---------- EARS 2 і 12: «Оберіг» у бою ----------

// Перший боєць — рунник; партію доведено ядром до першої цілі місії, тож сторінка не тікає
function runesmithSave(): { save: string; probe: string } {
  const p = createParty(42, 'норма');
  const first = p.roster.soldiers[0]!;
  p.roster.careers[first.id]!.xp = 2;
  chooseRole(p.roster, first.id, 'runesmith');
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && m.targets().length === 0; i++) m.tick();
  return { save: serializeParty(m.party), probe: m.targets()[0]!.id };
}

async function startBattle(page: Page): Promise<CoreMirror> {
  const { save, probe } = runesmithSave();
  await openSave(page, save);
  const mapTab = page.locator('#geo-tab-map');
  if (await mapTab.isVisible()) await mapTab.click();
  await page.locator(`#op-probe-${probe} button.mission`).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  const mirror = new CoreMirror(0, 'норма', deserializeParty(save));
  mirror.launch(probe);
  for (const u of mirror.squad())
    await expect(page.locator(`#bsquad .sq-card[data-unit="${u.id}"]`)).toHaveAttribute('aria-label', unitLine(u));
  return mirror;
}

const cellPosition = async (page: Page, cell: Vec2): Promise<{ x: number; y: number }> => {
  const box = (await page.locator('#battle').boundingBox())!;
  return { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H };
};

// Клітинка внутрішньої канви — для порівняння «до» і «після» (бульбашка «Оберегу» на полі)
const cellPixels = (page: Page, cell: Vec2): Promise<number[]> =>
  page.locator('#battle').evaluate(
    (c, [x, y, w, h]) => {
      const canvas = c as HTMLCanvasElement;
      const cw = canvas.width / w!;
      const ch = canvas.height / h!;
      return [...canvas.getContext('2d')!.getImageData(x! * cw, y! * ch, cw, ch).data];
    },
    [cell.x, cell.y, MISSION_MAP_W, MISSION_MAP_H]
  );
const changed = (a: readonly number[], b: readonly number[]): number => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4)
    if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 30) n++;
  return n;
};

const ARMED = '«Оберіг»: тапніть себе чи свого до 6 клітинок — повторний тап у ціль — оберіг (поглинає 4 шкоди, 2 AP).';

// Вибраний рунник із вільною дією: плитка «Оберіг» за 2 AP
async function selectRunesmith(page: Page, mirror: CoreMirror): Promise<void> {
  await page.locator(`#bsquad .sq-card[data-unit="${mirror.squad()[0]!.id}"]`).click();
  await expect(page.locator('#btn-role .tb-cap')).toHaveText('Оберіг');
  await expect(page.locator('#btn-role .tb-ap')).toHaveText('2 AP');
}

// Клітинки до зведення режиму (без рамок цілей): ціль і третій боєць, на якого «Оберегу» не ставлять
const snapCells = async (page: Page, mirror: CoreMirror, targetIndex: number): Promise<readonly [number[], number[]]> => [
  await cellPixels(page, mirror.squad()[targetIndex]!.pos),
  await cellPixels(page, mirror.squad()[2]!.pos),
];

// Дія на цілі двома однаковими виборами (поле чи картка): підтвердження, AP, журнал, вичерпана плитка, бульбашка
async function wardTwice(
  page: Page,
  mirror: CoreMirror,
  targetIndex: number,
  [before, control]: readonly [number[], number[]],
  choose: () => Promise<void>
): Promise<void> {
  const [caster, , third] = mirror.squad();
  const target = mirror.squad()[targetIndex]!;
  await choose();
  await expect(page.locator('#binfo')).toContainText('повторний тап у цю ціль — «Оберіг» (поглинає 4 шкоди, 2 AP).');
  await choose();
  const apBefore = caster!.ap;
  castRoleWard(mirror.state, caster!.id, target.id);
  expect([apBefore - caster!.ap, target.ward], 'ADR-0340 п. 2–3: 2 AP, поглинання 4').toEqual([2, 4]);
  await expect(page.locator('#binfo')).toHaveText(
    `${caster!.name}: «Оберіг» → ${target.name}: поглинає 4 шкоди. AP ${caster!.ap}/${caster!.maxAp}.`
  );
  await expect(page.locator('#log')).toContainText(`◈ ${caster!.name} ставить «Оберіг» на ${target.name} (4)`);
  await expect(page.locator(`#bsquad .sq-card[data-unit="${caster!.id}"]`)).toHaveAttribute('aria-label', unitLine(caster!));
  await expect(page.locator('#btn-role .tb-cap')).toHaveText('вже було');
  await expect(page.locator('#btn-role')).toBeDisabled();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1000); // анімація появи (WARD_MS 400) догоряє: міряємо бульбашку, що лишилась, а не кадр появи
  // бульбашка заливає майже всю клітинку цілі (≈ 1900 з 2304 px); сусідня без неї зі спокійним рухом — 95 px (значок HP)
  await expect
    .poll(async () => changed(before, await cellPixels(page, target.pos)), { message: 'бульбашка на цілі' })
    .toBeGreaterThan(1000);
  expect(changed(control, await cellPixels(page, third!.pos)), 'на іншому бійцеві бульбашки немає').toBeLessThan(400);
}

test.describe('п73.6: «Оберіг» мишею', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } }); // без «дихання» фігур пікселі клітинок не пливуть

  test('п73.6: «Оберіг» мишею на свого по полю — 1440 × 900', async ({ page }) => {
    const errors = watchErrors(page);
    const mirror = await startBattle(page);
    await selectRunesmith(page, mirror);
    const cells = await snapCells(page, mirror, 1);
    await page.locator('#btn-role').click();
    await expect(page.locator('#btn-role')).toHaveClass(/armed/);
    await expect(page.locator('#binfo')).toHaveText(ARMED);
    const ally = mirror.squad()[1]!;
    await wardTwice(page, mirror, 1, cells, async () => page.locator('#battle').click({ position: await cellPosition(page, ally.pos) }));
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

test.describe('п73.6: «Оберіг» пальцем', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 }, contextOptions: { reducedMotion: 'reduce' } });

  test('п73.6: «Оберіг» на себе тапом по полю — 375 × 667', async ({ page }) => {
    const errors = watchErrors(page);
    const mirror = await startBattle(page);
    await selectRunesmith(page, mirror);
    const cells = await snapCells(page, mirror, 0);
    await page.locator('#btn-role').tap();
    await expect(page.locator('#binfo')).toHaveText(ARMED);
    const self = mirror.squad()[0]!;
    await wardTwice(page, mirror, 0, cells, async () => {
      await page.locator('#battle').scrollIntoViewIfNeeded();
      await page.locator('#battle').tap({ position: await cellPosition(page, self.pos) });
    });
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

test.describe('п73.6: «Оберіг» клавішею', () => {
  test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

  test('п73.6: R, «1», R, ціль карткою; після бою «Оберегу» на бійцях немає', async ({ page }) => {
    const errors = watchErrors(page);
    const mirror = await startBattle(page);
    await selectRunesmith(page, mirror);
    const cells = await snapCells(page, mirror, 1);
    await page.keyboard.press('r');
    await expect(page.locator('#binfo')).toHaveText(ARMED);
    await page.keyboard.press('1'); // режим пострілу знімає зведений «Оберіг» (п73.3)
    await expect(page.locator('#btn-role')).not.toHaveClass(/armed/);
    await page.keyboard.press('r');
    await expect(page.locator('#btn-role')).toHaveClass(/armed/);
    await expect(page.locator('#btn-snap')).not.toHaveClass(/armed/);
    const ally = mirror.squad()[1]!;
    await wardTwice(page, mirror, 1, cells, async () => page.locator(`#bsquad .sq-card[data-unit="${ally.id}"]`).click());

    // усі евакуюються з висадки, і прикритий: бій закінчено, «Оберіг» не переходить у сейв
    const squad = mirror.squad();
    for (const u of squad) {
      await page.locator(`#bsquad .sq-card[data-unit="${u.id}"]`).click();
      await page.keyboard.press('v');
    }
    await page.locator('#btn-evac-yes').click();
    await expect(page.locator('#bresult')).toContainText('ЗАГІН ЕВАКУЙОВАНО');
    await page.locator('#btn-close').click();
    await page.locator('#btn-menu').click();
    await page.locator('#btn-menu-save').click();
    await page.locator('#btn-save-2').click();
    await expect(page.locator('#log')).toContainText('Збережено: слот 2.');
    const stored = await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('rubezh.save.2')!) as { state: { roster: { soldiers: Record<string, unknown>[] } } };
      return d.state.roster.soldiers;
    });
    expect(stored.length, 'загін у сейві').toBeGreaterThanOrEqual(squad.length);
    expect(
      stored.filter((s) => 'ward' in s || 'wardBy' in s).map((s) => s['id']),
      '«Оберіг» на бійцях після бою'
    ).toEqual([]);
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

// ---------- EARS 7: сейв, записаний до фази ----------

// Файл записано `serializeParty` коду тегу v1.8.0 з партії, складеної скриптом (сід 42, «норма»): штурмовик із «Проривом», снайпер із «Вартовим» і
// «Тактиком», медик із «Рятівником», четвертий боєць — «Боєць» без ролі. Не перезаписувати новим кодом.
interface StoredRoster {
  version: number;
  state: { roster: { soldiers: { id: string; maxHp: number; maxAp: number }[]; careers: Record<string, { role: string | null }> } };
}

test('п73.6: сейв гри v1.8.0 вантажиться з тими самими ролями й гілками', async ({ page }) => {
  const errors = watchErrors(page);
  const file = readFileSync(new URL('./save-v1.8.0.json', import.meta.url), 'utf8');
  const old = JSON.parse(file) as StoredRoster;
  await openSave(page, file);
  const dialog = page.locator('#role-dialog');
  await expect(page.locator('#role-dialog-title')).toHaveText('Підвищення: «Тінь» — Боєць. Оберіть роль');
  await expect(dialog.locator('.role-pick')).toHaveCount(4); // новий вибір — і на старому сейві
  await page.locator('#btn-role-runesmith').click();
  await expect(dialog).toBeHidden();
  const rows = page.locator('#roster .soldier');
  await expect(rows.nth(0).locator('.s-path > div').nth(1)).toHaveText('● Сержант · Прорив');
  await expect(rows.nth(1).locator('.s-path > div').nth(2)).toHaveText('● Ветеран · Тактик');
  await expect(rows.nth(2).locator('.s-path > div').nth(1)).toHaveText('● Сержант · Рятівник');
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-save').click();
  await page.locator('#btn-save-2').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 2.');
  const now = await page.evaluate(() => JSON.parse(localStorage.getItem('rubezh.save.2')!) as StoredRoster);
  expect(now.version, 'версія сейва').toBe(old.version);
  const { careers, soldiers } = now.state.roster;
  expect(careers, 'ролі й гілки').toEqual({ ...old.state.roster.careers, s4: { ...old.state.roster.careers['s4'], role: 'runesmith' } });
  expect(soldiers.map((s) => [s.id, s.maxHp, s.maxAp])).toEqual(old.state.roster.soldiers.map((s) => [s.id, s.maxHp, s.maxAp]));
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});
