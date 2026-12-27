// e2e/phase77.scenario.ts — п77.4 (Т.740, ADR-0357): гейти нових облич оперативників.
// - EARS 1, 6: у кожному місці показу з плану фази бюст бійця з обличчям нового аркуша завантажений, видимий, зі своєї
//   клітинки, того самого бійця й того самого розміру, що до фази: ростер, вікно спорядження, смуга загону, «ХІД ДЕМОНІВ», вікно
//   результату, плитка бою й рядки журналу, сюжетна картка — 1440 × 900, 375 × 667 і 844 × 390.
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
import { leaveBattle } from './leave-battle';

// Клітинки «стовпець,ряд» літералами (не з portraitCell): s1–s8 — чинний аркуш, s9–s32 — новий, s33–s40 — знову чинний
const BASE = ['0,0', '4,0', '1,0', '5,0', '2,0', '6,0', '3,0', '7,0'];
const OPS = Array.from({ length: 12 }, (_, c) => ['ops:' + c + ',0', 'ops:' + c + ',1']).flat();
const FACES = [...BASE, ...OPS, ...BASE]; // FACES[N − 1] — обличчя s<N>

// Сід, на якому «Авто» першої місії з бійцями s9–s14 — перемога: Іван (s9) поранений і підвищений, Олена (s10) гине,
// Тарас (s11) підвищений (скан; значків дозору в «ХОДІ ДЕМОНІВ» на ньому немає — їхній бюст той самий)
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
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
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
  look: string[]; // малюнок: клітинка на всю ширину, коло, непрозорий, без тла поверх шолома й без віддзеркалення; шолом під ним
  onTop: boolean; // у колі бюста — сам малюнок: не накритий і не обрізаний
}

const LOOK = ['1', '50%', '1', 'rgba(0, 0, 0, 0)', 'none', 'шолом є'];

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
      el.scrollIntoView({ block: 'center', inline: 'center' }); // не під смугою вкладок чи шапкою
      const box = el.getBoundingClientRect();
      const pic = i.getBoundingClientRect();
      const svg = el.querySelector(':scope > svg');
      out.push({
        look: [
          String(Math.round((side / i.clientWidth) * 100) / 100),
          cs.borderRadius,
          cs.opacity,
          cs.backgroundColor,
          cs.transform,
          svg?.checkVisibility({ visibilityProperty: true }) ? 'шолом є' : 'без шолома',
        ],
        // центр і чотири точки на третині ширини від нього: обрізане предком scrollIntoView прокрутив би лише по центру
        onTop: [
          [0, 0],
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ].every(([x, y]) => document.elementFromPoint(pic.left + pic.width * (0.5 + x! / 3), pic.top + pic.height * (0.5 + y! / 3)) === i),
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
  if (keys)
    expect(
      busts.map((b) => b.key),
      `${place}: обличчя по порядку бійців`
    ).toEqual(keys);
  for (const b of busts) {
    const what = `${place}, ${b.key}`;
    expect(b.key, `${what}: боєць з новим обличчям`).toMatch(/^ops:/);
    expect(b.cell, `${what}: клітинка`).toBe(b.key);
    expect(b.natural, `${what}: аркуш завантажено`).toEqual([1152, 192]);
    expect(b.box, `${what}: розмір бюста`).toEqual([box, box]);
    expect(b.pic, `${what}: розмір малюнка`).toEqual([pic, pic]);
    expect(b.visible, `${what}: видно`).toBe(true);
    expect(b.look, `${what}: вигляд`).toEqual(LOOK);
    expect(b.onTop, `${what}: малюнок не накрито`).toBe(true);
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
  look: string[];
  title: string; // підказка значка — рядок про бійця з його іменем
}

// Ім'я бійця → його обличчя: id зсунуто на s9–s11, імена — стартові
const BY_NAME: Record<string, string> = { Іван: SQUAD[0]!, Олена: SQUAD[1]!, Тарас: SQUAD[2]! };
const faceOf = (text: string): string | undefined => Object.entries(BY_NAME).find(([name]) => text.includes(name))?.[1];

// «ХІД ДЕМОНІВ» тримається один хід: значки читаються в ту мить, коли з'являються
async function watchStrip(page: Page): Promise<void> {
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
          look: [
            cs.borderRadius,
            cs.opacity,
            cs.backgroundColor,
            cs.transform,
            el.querySelector(':scope > svg') ? 'шолом є' : 'без шолома',
          ],
          title: el.closest<HTMLElement>('.ts-bust')!.title,
        });
      }
    }).observe(document.getElementById('bturn')!, { childList: true, subtree: true, attributes: true });
  });
}

function expectStrip(strip: readonly StripBust[]): void {
  expect(strip.length, '«ХІД ДЕМОНІВ»: значки були').toBeGreaterThan(0);
  for (const b of strip) {
    const what = `«ХІД ДЕМОНІВ», ${b.title}`;
    expect(b.key, `${what}: обличчя цього бійця`).toBe(faceOf(b.title));
    // фон значка: аркуш нових облич, 12 клітинок по 22 px, зсув — на клітинку бійця
    const [col, row] = b.key.slice(4).split(',').map(Number);
    expect(b.sheet, `${what}: аркуш`).toContain('portraits-ops');
    expect(b.size.split(' ').map(parseFloat), `${what}: спрайт`).toEqual([12 * 22, 2 * 22]);
    expect(b.shift.split(' ').map(parseFloat).map(Math.abs), `${what}: клітинка`).toEqual([col! * 22, row! * 22]);
    expect([b.box, b.pic, b.visible], `${what}: розмір і видимість`).toEqual([[26, 26], [22, 22], true]);
    expect(b.look, `${what}: вигляд`).toEqual(LOOK.slice(1));
  }
}

// Усі місця показу на трьох вікнах; від вікна залежить лише смуга загону (на телефоні — 24 px)
for (const win of [
  { width: 1440, height: 900, phone: false },
  { width: 375, height: 667, phone: true },
  { width: 844, height: 390, phone: true },
]) {
  test.describe(`п77.4: місця показу — ${win.width} × ${win.height}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.phone, isMobile: win.phone });

    test('бюст з новим обличчям у кожному місці показу, того самого розміру', async ({ page }) => {
      const errors = watchErrors(page);
      const press = (sel: string): Promise<void> => (win.phone ? page.locator(sel).tap() : page.locator(sel).click());
      const { save, probe } = newFacesSave();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.clock.install();
      await openGame(page, save);

      if (await page.locator('#geo-tab-squad').isVisible()) await press('#geo-tab-squad');
      await expectPlace(page.locator('#roster-grid .r-pick > .pt'), 'ростер: сітка', 40, 36, ALL);
      const card = page.locator('#roster .soldier > .s-face > .pt').filter({ visible: true });
      for (const [i, key] of ALL.entries()) {
        await press('#btn-pick-s' + (9 + i));
        await expectPlace(card, 'ростер: картка обраного', 40, 36, [key]);
      }
      await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), probe);
      await expectPlace(page.locator('#loadout-dialog .lo-card.on .lo-face > .pt'), 'спорядження: картка', 36, 32, [SQUAD[0]!]);
      // сховані картки (видно одну) — теж зі своїм обличчям
      const cards = await page
        .locator('#loadout-dialog .lo-card')
        .evaluateAll((c) =>
          c.map((x) => [(x as HTMLElement).dataset.unit, x.querySelector<HTMLElement>('.lo-face > .pt')!.dataset.portrait])
        );
      expect(cards, 'спорядження: картки бійців').toEqual(SQUAD.map((face, i) => ['s' + (9 + i), face]));
      await expectPlace(page.locator('#loadout-dialog .lo-pick > .pt'), 'спорядження: ряд бюстів', 24, 20, ALL);
      await press('#btn-deploy');
      await expect(page.locator('#battle')).toBeVisible();
      const [box, pic] = win.phone ? [24, 21] : [32, 28];
      await expectPlace(page.locator('#bsquad .pt[data-portrait]'), 'смуга загону', box!, pic!, SQUAD);

      await watchStrip(page);
      await press('#btn-auto-battle');
      const result = page.locator('#bresult .banner');
      for (let i = 0; i < 600 && !(await result.isVisible()); i++) await page.clock.fastForward(2000);
      await expect(result).toContainText('✓');
      expectStrip(await page.evaluate(() => (window as unknown as { __strip: StripBust[] }).__strip));
      // ADR-0358 п. 14: найкращий у бою — окремим портретом, у ряду бюстів — решта загону
      const best = faceOf((await page.locator('#bresult .rbest b').textContent())!);
      const rest = SQUAD.filter((face) => face !== best);
      expect(rest.length, 'найкращий у бою — з загону').toBe(SQUAD.length - 1);
      await expectPlace(page.locator('#bresult .rb-bust .pt'), 'вікно результату', 36, 32, rest);

      await page.clock.resume(); // далі — звичайні кліки: їхня перевірка стійкості чекає кадрів
      await leaveBattle(page, win.phone);
      const promotion = page.locator('#role-dialog');
      for (let i = 0; i < 8 && (await promotion.isVisible()); i++) {
        const first = promotion.locator('button:not([disabled])').first();
        await (win.phone ? first.tap() : first.click());
      }
      await press('#btn-log');
      await expectPlace(page.locator('#journal .j-bust .pt'), 'плитка бою', 30, 26, SQUAD);
      await page.locator('#journal .j-battle .j-shots').evaluateAll((d) => d.forEach((x) => ((x as HTMLDetailsElement).open = true)));
      // нові записи — згори: Тарас (s11), потім Іван (s9)
      await expectPlace(page.locator('#journal .j-face .pt'), 'журнал: рядок підвищення', 30, 26, [SQUAD[2]!, SQUAD[0]!]);
      const shots = page.locator('#journal .j-f .pt');
      await expectPlace(shots, 'журнал: рядок пострілу', 24, 20);
      // рядок «А → Б (режим): …» — перший бюст стрільця, другий цілі
      const rows = await shots.evaluateAll((pts) =>
        pts.map((x) => {
          const row = x.closest('.j-row')!;
          const at = [...row.querySelectorAll('.j-f')].indexOf(x.parentElement!);
          const text = row.querySelector('.j-sr')!.textContent!;
          return { key: (x as HTMLElement).dataset.portrait, text, name: text.split('→')[at]! };
        })
      );
      for (const r of rows) expect(r.key, 'рядок пострілу «' + r.text + '»: обличчя бійця').toBe(faceOf(r.name));
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// Сюжетна картка — 88 px, у вікні до 420 px заввишки — zoom 0,73
for (const win of [
  { width: 1440, height: 900, box: 90, pic: 84 },
  { width: 375, height: 667, box: 90, pic: 84 },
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

// Бюсти сітки «Загону» (ADR-0364): кожного бійця видно, картка — лише обраного
const GRID = '#roster-grid .r-pick > .pt';
const rosterFaces = (page: Page): Promise<Bust[]> => measure(page.locator(GRID));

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
  await expect(page.locator(GRID)).toHaveCount(6);
  expect((await rosterFaces(page)).map((b) => b.cell)).toEqual(BASE.slice(0, 6));
  const saved = await resave(page);
  expect(saved.version, 'ADR-0357: SAVE_VERSION — 9').toBe(9);
  expect(saved.state.roster, 'ростер у сейві — без нових полів').toEqual(JSON.parse(SAVE_V1_12).state.roster);

  // той самий старий сейв з 40 найнятими: друге коло — з s33
  await openGame(page, rosterOf(SAVE_V1_12, 40));
  await expect(page.locator(GRID)).toHaveCount(40);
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
  const pts = page.locator(GRID);
  await expect(pts).toHaveCount(16);
  for (const n of [1, 2, 7, 8, 9, 10, 15, 16]) {
    const l = await layers(pts.nth(n - 1));
    expect(l.helmet.equals(l.empty), `s${n}: шолом намальовано`).toBe(false);
    expect(l.shown.equals(l.helmet), `s${n}: ${n > 8 ? 'видно шолом' : 'видно бюст'}`).toBe(n > 8);
  }
  expect(blocked, 'аркуш нових облич справді заблоковано').toBeGreaterThan(0);
  expect(pageErrors, 'помилки сторінки').toEqual([]);
});
