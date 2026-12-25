// e2e/phase77.scenario.ts — п77.4 (Т.740, ADR-0357): гейти нових облич оперативників.
// - EARS 1, 6: у кожному місці показу з плану фази бюст бійця з обличчям нового аркуша завантажений, видимий, зі своєї
//   клітинки й того самого розміру, що до фази: ростер, вікно спорядження, смуга загону, «ХІД ДЕМОНІВ», вікно
//   результату, плитка бою й рядки журналу, сюжетна картка — на десктопі й телефоні.
// - EARS 1, 3, 4: сейв v1.12.0 вантажиться без нової міграції (версія 9, ростер без нових полів), бійці s1–s40 показані
//   за правилом: s1–s8 — чинні клітинки, s9–s32 — нові, з s33 — друге коло.
// - EARS 5: аркуш нових облич не завантажився — у бійців з цими обличчями видно шолом кодом, решта бюстів — як були.
// - EARS 3: файл assets/portraits.png не змінено.
// EARS 2 і 7 (32 різні бюсти, ваги) тримає e2e/item-pics.scenario.ts, офлайн-кеш аркуша — e2e/pwa.scenario.ts, клітинки
// техномантів (EARS 3) — src/ui/portrait.test.ts.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createParty, deserializeParty, serializeParty } from '../src/core/save';
import { recruitSoldier } from '../src/core/squad';
import { CoreMirror } from './mirror';
import { watchErrors } from './lang-gates';

// Клітинки «стовпець,ряд» літералами (не з portraitCell): s1–s8 — чинний аркуш, s9–s32 — новий, s33–s40 — знову чинний
const BASE = ['0,0', '4,0', '1,0', '5,0', '2,0', '6,0', '3,0', '7,0'];
const OPS = Array.from({ length: 12 }, (_, c) => ['ops:' + c + ',0', 'ops:' + c + ',1']).flat();
const FACES = [...BASE, ...OPS, ...BASE]; // FACES[N − 1] — обличчя s<N>

// Сід, на якому «Авто» першої місії з бійцями s9–s14 — перемога з пораненим, двома загиблими й підвищенням (скан)
const SEED = 14;

// Партія, де весь загін — з новими обличчями: бійці s9–s14, перша місія відкрита
function newFacesSave(): { save: string; probe: string } {
  const p = createParty(SEED, 'норма');
  const r = p.roster;
  const careers: typeof r.careers = {};
  for (const [i, s] of r.soldiers.entries()) {
    careers['s' + (9 + i)] = { ...r.careers[s.id]!, xp: 1 }; // перемога дає перше звання — рядок підвищення в журналі
    s.id = 's' + (9 + i);
  }
  r.careers = careers;
  r.hired = 14;
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 300 && m.targets().length === 0; i++) m.tick();
  return { save: serializeParty(m.party, ''), probe: m.targets()[0]!.id };
}

async function openGame(page: Page, save: string, story = 'off'): Promise<void> {
  await page.goto('./');
  await page.evaluate(
    ([s, st]) => {
      localStorage.clear();
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', st!);
      localStorage.setItem('rubezh.settings.sound', '0');
      localStorage.setItem('rubezh.save.1', s!);
    },
    [save, story]
  );
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeAttached();
}

interface Bust {
  key: string; // data-portrait
  box: number[]; // .pt на екрані, px
  pic: number[]; // <i> з бюстом, px
  cell: string; // клітинка, яку показує фон, «стовпець,ряд»
  sheet: string; // 'ops' | 'base'
  natural: number[]; // розмір аркуша після decode
  visible: boolean;
}

// Що браузер показує в кожному .pt: аркуш (decode), клітинка з розміру й зсуву фону, розміри на екрані
const measure = (pts: Locator): Promise<Bust[]> =>
  pts.evaluateAll(async (els) => {
    const out = [];
    for (const el of els) {
      const i = el.querySelector<HTMLElement>(':scope > i')!;
      const cs = getComputedStyle(i);
      const url = /url\("?([^")]+)"?\)/.exec(cs.backgroundImage)![1]!;
      const img = new Image();
      img.src = url;
      await img.decode();
      const sheet = url.includes('portraits-ops') ? 'ops' : 'base';
      const [bw, bh] = cs.backgroundSize.split(' ').map(parseFloat);
      const [x, y] = cs.backgroundPosition.split(' ').map(parseFloat);
      const side = bh! / 2; // клітинка в CSS px: два ряди в обох аркушах
      const box = el.getBoundingClientRect();
      const pic = i.getBoundingClientRect();
      out.push({
        key: (el as HTMLElement).dataset.portrait!,
        box: [Math.round(box.width), Math.round(box.height)],
        pic: [Math.round(pic.width), Math.round(pic.height)],
        cell: (sheet === 'ops' ? 'ops:' : '') + Math.round(-x! / (bw! / (sheet === 'ops' ? 12 : 8))) + ',' + Math.round(-y! / side),
        sheet,
        natural: [img.naturalWidth, img.naturalHeight],
        visible: i.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      });
    }
    return out;
  });

// Кожен бюст місця: з нового аркуша, своя клітинка, видимий, розміри (на екрані) — як до фази
async function expectPlace(pts: Locator, place: string, box: number, pic: number, keys?: readonly string[]): Promise<void> {
  await expect(pts.first(), `${place}: бюст є`).toBeVisible();
  const busts = await measure(pts);
  if (keys) expect(busts.map((b) => b.key).sort(), `${place}: бійці`).toEqual([...keys].sort());
  for (const b of busts) {
    const what = `${place}, ${b.key}`;
    expect(b.key, `${what}: боєць з новим обличчям`).toMatch(/^ops:/);
    expect(b.cell, `${what}: клітинка`).toBe(b.key);
    expect(b.natural, `${what}: аркуш завантажено`).toEqual([1152, 192]);
    expect(b.box, `${what}: розмір бюста`).toEqual([box, box]);
    expect(b.pic, `${what}: розмір малюнка`).toEqual([pic, pic]);
    expect(b.visible, `${what}: видно`).toBe(true);
  }
}

const SQUAD = ['ops:0,0', 'ops:0,1', 'ops:1,0']; // s9–s11 летять
const ALL = [...SQUAD, 'ops:1,1', 'ops:2,0', 'ops:2,1']; // s9–s14 у ростері

interface StripBust {
  key: string;
  box: number[];
  pic: number[];
  sheet: string;
  size: string;
  shift: string;
  visible: boolean;
}

test('п77.4: десктоп — бюст з новим обличчям у кожному місці показу, того самого розміру', async ({ page }) => {
  const errors = watchErrors(page);
  const { save, probe } = newFacesSave();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await openGame(page, save);

  await expectPlace(page.locator('#roster .soldier > .s-face > .pt'), 'ростер', 40, 36, ALL);
  await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), probe);
  await expectPlace(page.locator('#loadout-dialog .lo-card.on .lo-head > .pt'), 'спорядження: картка', 36, 32, [SQUAD[0]!]);
  await expectPlace(page.locator('#loadout-dialog .lo-pick > .pt'), 'спорядження: ряд бюстів', 24, 20, ALL);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expectPlace(page.locator('#bsquad .pt[data-portrait]'), 'смуга загону', 32, 28, SQUAD);

  // «ХІД ДЕМОНІВ» — смуга тримається один хід: міряємо значки в ту мить, коли вони з'являються
  await page.evaluate(() => {
    const seen: StripBust[] = [];
    (window as unknown as { __strip: StripBust[] }).__strip = seen;
    new MutationObserver(() => {
      for (const el of document.querySelectorAll<HTMLElement>('#bturn .ts-bust .pt:not([data-seen])')) {
        const i = el.querySelector<HTMLElement>(':scope > i')!;
        if (el.getBoundingClientRect().width === 0) continue;
        el.dataset.seen = '1';
        const side = (r: DOMRect): number[] => [Math.round(r.width), Math.round(r.height)];
        const cs = getComputedStyle(i);
        seen.push({
          key: el.dataset.portrait!,
          box: side(el.getBoundingClientRect()),
          pic: side(i.getBoundingClientRect()),
          sheet: cs.backgroundImage,
          size: cs.backgroundSize,
          shift: cs.backgroundPosition,
          visible: i.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
        });
      }
    }).observe(document.getElementById('bturn')!, { childList: true, subtree: true, attributes: true });
  });
  await page.locator('#btn-auto-battle').click();
  const result = page.locator('#bresult .banner');
  for (let i = 0; i < 600 && !(await result.isVisible()); i++) await page.clock.fastForward(2000);
  await expect(result).toContainText('✓');

  const strip = await page.evaluate(() => (window as unknown as { __strip: StripBust[] }).__strip);
  expect(strip.length, '«ХІД ДЕМОНІВ»: значки були').toBeGreaterThan(0);
  for (const b of strip) {
    const what = `«ХІД ДЕМОНІВ», ${b.key}`;
    expect(SQUAD, `${what}: боєць із загону`).toContain(b.key);
    // фон значка: url аркуша нових облич, ширина 12 клітинок по 22 px, зсув — на клітинку бійця
    const [col, row] = b.key.slice(4).split(',').map(Number);
    expect(b.sheet, `${what}: аркуш`).toContain('portraits-ops');
    expect(b.size.split(' ').map(parseFloat), `${what}: спрайт`).toEqual([12 * 22, 2 * 22]);
    expect(b.shift.split(' ').map(parseFloat).map(Math.abs), `${what}: клітинка`).toEqual([col! * 22, row! * 22]);
    expect([b.box, b.pic, b.visible], `${what}: розмір і видимість`).toEqual([[26, 26], [22, 22], true]);
  }

  await expectPlace(page.locator('#bresult .rb-bust .pt'), 'вікно результату', 36, 32, SQUAD);
  await page.clock.resume(); // далі — звичайні кліки: їхня перевірка стійкості чекає кадрів
  await page.locator('#btn-close').click();
  const promotion = page.locator('#role-dialog');
  for (let i = 0; i < 8 && (await promotion.isVisible()); i++) await promotion.locator('button:not([disabled])').first().click();
  await page.locator('#btn-log').click();
  await expectPlace(page.locator('#journal .j-bust .pt'), 'плитка бою', 30, 26, SQUAD);
  await page.locator('#journal .j-battle .j-shots').evaluateAll((d) => d.forEach((x) => ((x as HTMLDetailsElement).open = true)));
  await expectPlace(page.locator('#journal .j-face .pt'), 'журнал: рядок підвищення', 30, 26);
  await expectPlace(page.locator('#journal .j-f .pt'), 'журнал: рядок пострілу', 24, 20);
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// Телефон: інші розміри — смуга загону 24 px; ростер, спорядження — як на десктопі
for (const win of [
  { width: 375, height: 667 },
  { width: 844, height: 390 },
]) {
  test.describe(`п77.4: телефон ${win.width} × ${win.height}`, () => {
    test.use({ viewport: win, hasTouch: true, isMobile: true });

    test('бюст з новим обличчям у ростері, спорядженні й смузі загону', async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = newFacesSave();
      await openGame(page, save);
      const squadTab = page.locator('#geo-tab-squad');
      if (await squadTab.isVisible()) await squadTab.tap();
      await expectPlace(page.locator('#roster .soldier > .s-face > .pt'), 'ростер', 40, 36, ALL);
      await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), probe);
      await expectPlace(page.locator('#loadout-dialog .lo-card.on .lo-head > .pt'), 'спорядження: картка', 36, 32, [SQUAD[0]!]);
      await expectPlace(page.locator('#loadout-dialog .lo-pick > .pt'), 'спорядження: ряд бюстів', 24, 20, ALL);
      await page.locator('#btn-deploy').tap();
      await expect(page.locator('#battle')).toBeVisible();
      await expectPlace(page.locator('#bsquad .pt[data-portrait]'), 'смуга загону', 24, 21, SQUAD);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// Сюжетна картка — 88 px, у вікні до 420 px заввишки — zoom 0,73
for (const win of [
  { width: 1440, height: 900, box: 90, pic: 84 },
  { width: 844, height: 390, box: 66, pic: 61 },
]) {
  test(`п77.4: сюжетна картка — бюст бійця з новим обличчям, ${win.width} × ${win.height}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: win.width, height: win.height });
    const p = deserializeParty(newFacesSave().save);
    p.story.seen.push('first-death');
    p.story.queue = [{ card: 'first-death', soldier: 's12' }];
    await openGame(page, serializeParty(p, ''), 'on');
    await expectPlace(page.locator('#story-card .story-head .pt'), 'сюжетна картка', win.box, win.pic, ['ops:1,1']);
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
}

// Партія з N бійцями: стартові шість і найняті ядром поверх них
function rosterOf(text: string, n: number): string {
  const p = deserializeParty(text);
  while (p.roster.hired < n) recruitSoldier(p.roster);
  return serializeParty(p, '');
}

const rosterFaces = (page: Page): Promise<Bust[]> => measure(page.locator('#roster .soldier > .s-face > .pt'));

// Сейв, записаний грою v1.12.0, і те, що гра запише з нього тепер
const SAVE_V1_12 = readFileSync(new URL('./save-v1.12.0.json', import.meta.url), 'utf8');

async function resave(page: Page): Promise<{ version: number; state: { roster: unknown } }> {
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-2') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.2')!;
  });
  return JSON.parse(text) as { version: number; state: { roster: unknown } };
}

test('п77.4: сейв v1.12.0 — без нової міграції, обличчя за правилом, чинний аркуш не змінено', async ({ page }) => {
  const errors = watchErrors(page);
  await openGame(page, SAVE_V1_12);
  await expect(page.locator('#roster .soldier > .s-face > .pt')).toHaveCount(6);
  expect((await rosterFaces(page)).map((b) => b.cell)).toEqual(BASE.slice(0, 6));
  const saved = await resave(page);
  expect(saved.version, 'ADR-0357: SAVE_VERSION — 9').toBe(9);
  expect(saved.state.roster, 'ростер у сейві — без нових полів').toEqual(JSON.parse(SAVE_V1_12).state.roster);

  // той самий старий сейв з 40 найнятими: друге коло — з s33
  await openGame(page, rosterOf(SAVE_V1_12, 40));
  await expect(page.locator('#roster .soldier > .s-face > .pt')).toHaveCount(40);
  const busts = await rosterFaces(page);
  expect(
    busts.map((b) => b.cell),
    'клітинка кожного з s1–s40'
  ).toEqual(FACES);
  expect(
    busts.map((b) => b.key),
    'data-portrait — та сама клітинка'
  ).toEqual(FACES);
  // п. 3: чинні вісім облич і техноманти — той самий файл, що до фази
  const file = readFileSync(new URL('../assets/portraits.png', import.meta.url));
  expect(createHash('sha256').update(file).digest('hex'), 'assets/portraits.png — без змін').toBe(
    '395b481fb79bc0fc57750445ba8bdbe28bf04368569471e203bee6a924623ee3'
  );
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// Знімок бюста як є, без малюнка (лишається шолом) і без малюнка й шолома (порожньо)
async function layers(pt: Locator): Promise<{ shown: Buffer; helmet: Buffer; empty: Buffer }> {
  const hide = (sel: string, hidden: boolean): Promise<void> =>
    pt.evaluate((el, [s, h]) => void ((el.querySelector(s as string) as SVGElement).style.visibility = h ? 'hidden' : ''), [sel, hidden]);
  const shot = (): Promise<Buffer> => pt.screenshot({ animations: 'disabled' });
  const shown = await shot();
  await hide(':scope > i', true);
  const helmet = await shot();
  await hide(':scope > svg', true);
  const empty = await shot();
  await hide(':scope > svg', false);
  await hide(':scope > i', false);
  return { shown, helmet, empty };
}

test('п77.4: аркуш нових облич не завантажився — шолом кодом, чинні бюсти на місці', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  let blocked = 0;
  await page.route('**/portraits-ops*', (route) => {
    blocked++;
    return route.abort();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' }); // знімки шарів порівнюються байт у байт — без руху за бюстом
  const p = deserializeParty(newFacesSave().save);
  p.story.seen.push('first-death');
  p.story.queue = [{ card: 'first-death', soldier: 's12' }];
  const save = serializeParty(p, '');

  // сюжетна картка — 88 px, загиблий s12
  await openGame(page, save, 'on');
  const story = await layers(page.locator('#story-card .story-head .pt'));
  expect(story.shown.equals(story.helmet), 'сюжетна картка: видно лише шолом').toBe(true);
  expect(story.helmet.equals(story.empty), 'сюжетна картка: шолом намальовано').toBe(false);

  // ростер: s1–s8 — з чинного аркуша, s9–s16 — шолом
  await openGame(page, rosterOf(SAVE_V1_12, 16));
  const pts = page.locator('#roster .soldier > .s-face > .pt');
  await expect(pts).toHaveCount(16);
  for (const n of [1, 2, 7, 8, 9, 10, 15, 16]) {
    const l = await layers(pts.nth(n - 1));
    expect(l.helmet.equals(l.empty), `s${n}: шолом намальовано`).toBe(false);
    expect(l.shown.equals(l.helmet), `s${n}: ${n > 8 ? 'видно шолом' : 'видно бюст'}`).toBe(n > 8);
  }
  expect(blocked, 'аркуш нових облич справді заблоковано').toBeGreaterThan(0);
  expect(pageErrors, 'помилки сторінки').toEqual([]);
});
