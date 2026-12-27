// e2e/phase71.scenario.ts — п71.5 (Т.678, ADR-0335): гейти «Менше тексту, більше картинок» (п. 1–6) у справжньому браузері.
// Критерії ADR-0335: (1) «Меню», «Збереження», вікна підвищення й «Мета кампанії» без горизонтальної прокрутки на вікнах
// 320 × 568 … 1366 × 768 трьома мовами; (2) кнопка чи крок без слова зберігає його в aria-label; (3) тап по портрету в
// ростері відкриває профіль з біографією; (5) екрани перемоги й поразки: кнопки, що вміщались без сцени, вміщаються і з нею.
// Плюс видимий розмір значків підвищення й портретів смуги загону (п71.3, Т.676: юніт-тест його не бачить).
// Відомі стани: на вузькому телефоні до 620 px заввишки й у низькому альбомі сцени кінця немає навмисно; на решті вікон
// її немає лише там, де для неї бракує місця (#1174). Кнопки екранів кінця — плитки зі значками, три в
// ряд (#1174, вибір власника): на 375 × 667 усі екрани кінця — без прокрутки.
// Партії готує ядро в Node і кладе в слот 1; сторінка — «Продовжити». Слова й числа — літералами (зміна валить гейт).
import { expect, test, type Page } from '@playwright/test';
import { INCIDENT_WINDOW_MINUTES, type IncidentType } from '../src/core/incidents';
import { enterBetrayal } from '../src/core/betrayal';
import { CAMPAIGN_POLICY, simulateParty } from '../src/core/party-bot';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { enterSiege } from '../src/core/siege';

type Lang = 'uk' | 'en' | 'de';
const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const THEMES = ['neon', 'dawn', 'brass'] as const;

const WINDOWS = [
  { width: 320, height: 568, touch: true, mobile: true },
  { width: 375, height: 553, touch: true, mobile: true },
  { width: 375, height: 667, touch: true, mobile: true },
  { width: 568, height: 320, touch: true, mobile: true },
  { width: 780, height: 460, touch: true, mobile: true },
  { width: 800, height: 480, touch: true, mobile: true },
  { width: 834, height: 1194, touch: true, mobile: false },
  { width: 1366, height: 768, touch: false, mobile: false },
] as const;
type Win = (typeof WINDOWS)[number];

const WORDS = {
  uk: { close: 'Закрити', load: 'Завантажити', save: 'Зберегти', del: 'Видалити', exp: 'Експорт', imp: 'Імпорт', chain: 'Ланцюжок:' },
  en: { close: 'Close', load: 'Load', save: 'Save', del: 'Delete', exp: 'Export', imp: 'Import', chain: 'Chain:' },
  de: { close: 'Schließen', load: 'Laden', save: 'Speichern', del: 'Löschen', exp: 'Exportieren', imp: 'Importieren', chain: 'Kette:' },
} as const;

// Низьке вікно: картинка ланцюжка 22 px замість 34, плитки ролей у ряд з меншими значками
const low = (w: Win): boolean => w.height <= 480;
// ADR-0364 п. 14: згорнута «Мета» телефона (портрет до 479 px, альбом до 700) — лише не пройдені кроки; усе пройдено — як була
const goalShort = (w: Win): boolean => w.width <= 479 || (w.width <= 700 && w.width > w.height);
// Сцени на екранах кінця немає: альбом телефона (до 500 px) і вузький телефон до 620 px заввишки (ADR-0335, Т.675)
// ADR-0365 п. 15: телефон боком — екрани кінця у два стовпчики (текст | плитки по дві)
const twoColumns = (w: Win): boolean => w.touch && w.width > w.height && w.height <= 500;
const sceneHidden = (w: Win): boolean => w.height <= 500 || (w.width <= 479 && w.height <= 620);

let base = '';
let promo = '';
let won1 = '';
let won3 = '';
let third = ''; // третя мета посеред вилазок: поточний крок — далеко не перший
let betrayal = '';
let siege = '';
let lost = '';
test.beforeAll(() => {
  base = serializeParty(createParty(42, 'норма'));

  const p = deserializeParty(base);
  for (const s of p.roster.soldiers.slice(0, 4)) p.roster.careers[s.id]!.xp = 9; // «Ветеран»: роль → спеціалізація → навичка
  promo = serializeParty(p);

  const v = deserializeParty(base);
  v.campaign.status = 'перемога';
  won1 = serializeParty(v);

  const d = deserializeParty(base);
  Object.assign(d.campaign, { status: 'поразка', threat: 100, defeatDay: 1 });
  lost = serializeParty(d);

  const t = createParty(2, 'легкий');
  simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: t });
  expect(t.campaign.status).toBe('перемога');
  won3 = serializeParty(t);

  const mid = deserializeParty(won3);
  mid.campaign.status = 'триває';
  mid.campaign.third = { sorties: 1 };
  third = serializeParty(mid);

  // перемоги «Зради» й «Облоги» — стан готує ядро входом, фінал дописано (перевірка сейва його приймає)
  const score = t.campaign.third!.score!;
  const b = deserializeParty(won3);
  enterBetrayal(b);
  const bs = b.campaign.betrayal!;
  Object.assign(bs, { suspects: [bs.traitor], clues: 2, victoryDay: bs.day + 5, score: { ...score } });
  b.campaign.status = 'перемога';
  betrayal = serializeParty(b);

  const g = deserializeParty(won3);
  enterSiege(g);
  const gs = g.campaign.siege!;
  Object.assign(gs, { victoryDay: gs.day + 10, stormDay: gs.day + 10, assaults: 2, score: { ...score } });
  delete gs.storm;
  g.campaign.status = 'перемога';
  siege = serializeParty(g);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

function ui(page: Page, win: Win) {
  const tap = (sel: string) => (win.touch ? page.locator(sel).first().tap() : page.locator(sel).first().click());
  // Свіжа сторінка з партією в слоті 1 (сховище очищене — «Продовжити» бере саме її)
  const open = async (lang: Lang, theme: string, save: string): Promise<void> => {
    await page.goto(`./?lang=${lang}`);
    await page.evaluate(
      ([s, th]) => {
        localStorage.clear();
        localStorage.setItem('rubezh.settings.tutorial', 'off');
        localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.sound', '0');
        localStorage.setItem('rubezh.settings.theme', th);
        localStorage.setItem('rubezh.save.1', s);
      },
      [save, theme] as const
    );
    await page.reload();
    const help = page.locator('#btn-help-close');
    if (await help.isVisible()) await tap('#btn-help-close');
    await tap('#btn-start-continue');
    await expect(page.locator('#geo-panel')).toBeAttached();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    expect(await page.evaluate(() => document.documentElement.dataset.theme), 'тема').toBe(theme);
  };
  return { tap, open };
}

// Прокрутки вбік немає ні в сторінки, ні в самому вікні; видимі кнопки й картинки — у межах вікна по ширині.
async function noSideScroll(page: Page, root: string, label: string): Promise<void> {
  const bad = await page.locator(root).evaluate((r) => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > vw) out.push(`сторінка ${document.documentElement.scrollWidth} > ${vw}`);
    for (const e of [r, ...r.querySelectorAll<HTMLElement>('.screen-dialog, .panel')]) {
      if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.id || e.className}: scrollWidth ${e.scrollWidth} > ${e.clientWidth}`);
    }
    for (const e of r.querySelectorAll<HTMLElement>('button, img, .career-pic')) {
      const b = e.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if (b.left < -0.5 || b.right > vw + 0.5) out.push(`${e.id || e.className} за краєм: ${b.left}…${b.right} з ${vw}`);
    }
    return out;
  });
  expect(bad, `${label}: прокрутка вбік`).toEqual([]);
}

// `current` — чи є в ланцюжку поточний крок (на пройденій кампанії його немає)
async function checkGoalPanel(
  page: Page,
  win: Win,
  lang: Lang,
  label: string,
  steps: number,
  named: number,
  current: boolean
): Promise<void> {
  const { tap } = ui(page, win);
  const chain = page.locator('#campaign-goal .goal-chain');
  await expect(chain.locator('.chain-step')).toHaveCount(steps);
  for (const open of [false, true]) {
    if (open) await tap('#goal-panel h2');
    const state = `${label}, «Мета» ${open ? 'розгорнута' : 'згорнута'}`;
    await noSideScroll(page, '#goal-panel', state);
    const m = await chain.evaluate(async (c) => {
      const stepEls = [...c.querySelectorAll<HTMLElement>('.chain-step')];
      const sr = c.querySelector<HTMLElement>('.sr-only')!;
      const chainBox = c.getBoundingClientRect();
      const out = [];
      for (const s of stepEls) {
        const pic = s.querySelector<HTMLElement>('.chain-pic')!;
        const img = pic.querySelector('img');
        if (img !== null) await img.decode();
        const r = pic.getBoundingClientRect();
        out.push({
          cls: s.className,
          label: s.getAttribute('aria-label') ?? '',
          title: s.getAttribute('title') ?? '',
          name: s.querySelector('.chain-name')?.textContent ?? null,
          pic: [r.width, r.height],
          arrow: (s.querySelector('.chain-arr')?.getClientRects().length ?? 0) > 0,
          natural: img === null ? null : img.naturalWidth,
          sheet: img !== null || getComputedStyle(pic.querySelector('.itm-icon')!).backgroundImage !== 'none',
          drawn: [pic, img ?? pic.querySelector('.itm-icon')!].every((e) => getComputedStyle(e).visibility === 'visible'),
          // картинку видно: вона в межах ряду (решту згорнута смуга переносить за висоту)
          shown: r.top >= chainBox.top - 1 && r.bottom <= chainBox.bottom + 1,
        });
      }
      return { steps: out, srText: sr.textContent ?? '', srWidth: sr.getBoundingClientRect().width };
    });
    expect(m.srText.trim(), `${state}: слово «Ланцюжок» — лише зчитувачу`).toBe(WORDS[lang].chain);
    expect(m.srWidth, `${state}: слово «Ланцюжок» не видно`).toBeLessThanOrEqual(1);
    const px = low(win) ? 22 : 34;
    const short = !open && goalShort(win) && m.steps.some((s) => !s.cls.includes(' done'));
    if (short) expect(m.steps.find((s) => !s.cls.includes(' done'))!.arrow, `${state}: перед першим кроком стрілки немає`).toBe(false);
    for (const s of m.steps) {
      expect(s.label, `${state}: крок без слова має назву в aria-label`).toContain(s.title);
      expect(s.title, `${state}: назва кроку`).not.toBe('');
      const gone = short && s.cls.includes(' done');
      expect(s.pic, `${state}: картинка кроку «${s.title}»${gone ? ' — пройдений, сховано' : ''}`).toEqual(gone ? [0, 0] : [px, px]);
      expect(s.sheet && s.drawn, `${state}: картинка «${s.title}» є і видна`).toBe(true);
      if (s.natural !== null) expect(s.natural, `${state}: картинка «${s.title}» декодується`).toBeGreaterThan(0);
      const word = s.cls.includes(' now') || s.cls.includes(' seal');
      expect(s.name, `${state}: словом — лише поточний крок і печаті («${s.title}», ${s.cls})`).toBe(word ? s.title : null);
      if (s.cls.includes(' now')) expect(s.shown, `${state}: поточний крок видно`).toBe(true);
    }
    expect(m.steps.filter((s) => s.name !== null).length, `${state}: кроків словом`).toBe(named);
    expect(m.steps.filter((s) => s.cls.includes(' now')).length, `${state}: поточний крок`).toBe(current ? 1 : 0);
    if (open) await tap('#goal-panel h2');
  }
}

async function checkMenu(page: Page, win: Win, lang: Lang, label: string): Promise<void> {
  const { tap } = ui(page, win);
  await tap('#btn-menu');
  await expect(page.locator('#game-menu')).toBeVisible();
  await noSideScroll(page, '#game-menu', `${label}, «Меню»`);
  const tiles = page.locator('#game-menu .menu-tiles button');
  await expect(tiles).toHaveCount(4);
  const m = await tiles.evaluateAll((bs) =>
    bs.map((b) => {
      const r = b.getBoundingClientRect();
      const i = b.querySelector('svg.btn-icon')!.getBoundingClientRect();
      const cs = getComputedStyle(b);
      return {
        id: b.id,
        text: b.textContent!.trim(),
        font: parseFloat(cs.fontSize),
        drawn: [b, b.querySelector('svg.btn-icon')!].every((e) => getComputedStyle(e).visibility === 'visible'),
        icon: [i.width, i.height],
        x: Math.round(r.left),
        y: Math.round(r.top),
        h: r.height,
        onScreen: r.top >= 0 && r.bottom <= innerHeight,
      };
    })
  );
  expect(m.map((t) => t.id)).toEqual(['btn-menu-save', 'btn-menu-settings', 'btn-menu-help', 'btn-menu-exit']);
  expect(new Set(m.map((t) => t.x)).size, `${label}: плитки 2 × 2 — два стовпчики`).toBe(2);
  expect(new Set(m.map((t) => t.y)).size, `${label}: плитки 2 × 2 — два ряди`).toBe(2);
  for (const t of m) {
    expect(t.text, `${label}: плитка ${t.id} підписана`).not.toBe('');
    expect(t.font >= 10 && t.drawn, `${label}: значок і підпис плитки ${t.id} видно`).toBe(true);
    expect(t.icon, `${label}: великий значок плитки ${t.id}`).toEqual([36, 36]);
    expect(t.h, `${label}: плитка ${t.id} — ціль`).toBeGreaterThanOrEqual(44);
    expect(t.onScreen, `${label}: плитка ${t.id} у вікні`).toBe(true);
  }
  const close = page.locator('#btn-menu-close');
  await expect(close, `${label}: «Закрити» — без слова`).toHaveText('');
  await expect(close).toHaveAttribute('aria-label', WORDS[lang].close);
  await expect(close).toHaveAttribute('title', WORDS[lang].close);
  const c = await close.boundingBox();
  const box = await page.locator('#game-menu .screen-dialog').boundingBox();
  expect(c!.width >= 44 && c!.height >= 44, `${label}: хрестик — ціль 44 px (${c!.width} × ${c!.height})`).toBe(true);
  expect(box!.x + box!.width - (c!.x + c!.width), `${label}: хрестик у куті`).toBeLessThanOrEqual(24);
  expect(c!.y - box!.y, `${label}: хрестик у куті`).toBeLessThanOrEqual(24);
  expect(c!.y + c!.height, `${label}: хрестик над плитками`).toBeLessThanOrEqual(Math.min(...m.map((t) => t.y)) + 1);
}

interface SlotButton {
  id: string;
  main: boolean;
  label: string | null;
  title: string | null;
  text: string;
  shown: boolean;
  size: number[];
  disabled: boolean;
  visible: boolean;
}

// Вікно «Збереження» з «Меню» (вже відкритого). Слот 1 зайнятий (сейв «Продовжити»), 2 і 3 порожні.
async function checkSave(page: Page, win: Win, lang: Lang, label: string): Promise<void> {
  const { tap } = ui(page, win);
  const w = WORDS[lang];
  await tap('#btn-menu-save');
  await expect(page.locator('#save-dialog')).toBeVisible();
  await noSideScroll(page, '#save-dialog', `${label}, «Збереження»`);
  const rows = await page.locator('#save-panel .save-row').evaluateAll((rs) =>
    rs.map((r) => ({
      full: r.classList.contains('slot-full'),
      buttons: [...r.querySelectorAll<HTMLButtonElement>('button')].map((b) => {
        const box = b.getBoundingClientRect();
        const span = b.querySelector('span');
        return {
          id: b.id,
          main: b.classList.contains('slot-main'),
          label: b.getAttribute('aria-label'),
          title: b.getAttribute('title'),
          text: b.textContent!.trim(),
          shown: span !== null && span.getBoundingClientRect().width > 0,
          size: [box.width, box.height],
          disabled: b.disabled,
          visible: box.width > 0 && box.height > 0,
        };
      }),
    }))
  );
  const word: Record<string, string> = { load: w.load, save: w.save, del: w.del, export: w.exp, import: w.imp };
  const ids = (buttons: readonly SlotButton[]) => buttons.filter((b) => b.visible).map((b) => b.id);
  expect(ids(rows[0]!.buttons), `${label}: зайнятий слот — порядок кнопок`).toEqual([
    'btn-load-1',
    'btn-save-1',
    'btn-export-1',
    'btn-import-1',
    'btn-del-1',
  ]);
  expect(ids(rows[1]!.buttons), `${label}: порожній слот`).toEqual(['btn-save-2', 'btn-import-2']);
  // ряд «Авто»: порожній — без кнопок, зі збереженням — три
  const auto = ids(rows[3]!.buttons);
  if (auto.length > 0) expect(auto, `${label}: «Авто»`).toEqual(['btn-load-auto', 'btn-export-auto', 'btn-del-auto']);
  // у кожному слоті — одна головна кнопка зі словом: «Завантажити» в зайнятого, «Зберегти» в порожнього
  const main = rows.map((r) => r.buttons.filter((b) => b.visible && b.main).map((b) => b.id));
  expect(main, `${label}: головні кнопки слотів`).toEqual([
    ['btn-load-1'],
    ['btn-save-2'],
    ['btn-save-3'],
    auto.length > 0 ? ['btn-load-auto'] : [],
  ]);
  // слово «Завантажити» ховається лише в зайнятого слота на вузькому телефоні, де ряд із ним не вміщається
  const hiddenWord = (lang === 'uk' && win.width <= 374) || (lang === 'de' && win.width <= 330);
  for (const row of rows) {
    for (const b of row.buttons) {
      const what = `${label}: ${b.id}`;
      expect(b.visible, `${what}: видно лише доступні кнопки`).toBe(!b.disabled);
      const kind = /^btn-([a-z]+)-/.exec(b.id)![1]!;
      expect(b.label, `${what}: слово в aria-label`).toBe(word[kind]);
      expect(b.title, `${what}: слово в title`).toBe(word[kind]);
      if (!b.visible) continue;
      expect(b.text, `${what}: словом підписано лише головну`).toBe(b.main ? word[kind] : '');
      if (b.main) expect(b.shown, `${what}: слово головної кнопки видно`).toBe(!(row.full && hiddenWord));
      if (win.touch) expect(Math.min(...b.size), `${what}: ціль 44 px`).toBeGreaterThanOrEqual(43.5);
    }
  }
  await tap('#btn-save-close');
}

async function checkRoster(page: Page, win: Win, label: string): Promise<void> {
  const { tap } = ui(page, win);
  const squadTab = page.locator('#geo-tab-squad');
  if (await squadTab.isVisible()) await tap('#geo-tab-squad');
  const rows = page.locator('#roster .soldier');
  const n = await rows.count();
  expect(n, `${label}: оперативники в ростері`).toBeGreaterThan(1);
  const ids = await rows.locator('.s-face').evaluateAll((b) => b.map((x) => x.id));
  expect(ids.length, `${label}: портрет кожного — кнопка профілю`).toBe(n);
  const profile = page.locator('#profile-dialog');
  // ADR-0364 EARS 2, 3, 17: бюст сітки кожного обирає бійця — видно лише його картку, профіль не відкривається
  await expect(page.locator('#roster-grid > button')).toHaveCount(n);
  for (const id of ids) {
    const pick = page.locator('#' + id.replace('btn-profile-', 'btn-pick-'));
    const side = await pick.boundingBox();
    expect(Math.min(side!.width, side!.height), `${label}: бюст сітки — ціль 44 px`).toBeGreaterThanOrEqual(44);
    await tap('#' + id.replace('btn-profile-', 'btn-pick-'));
    await expect(pick, `${label}: обрано`).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#roster-grid > [aria-pressed="true"]')).toHaveCount(1);
    await expect(profile, `${label}: вибір профілю не відкриває`).toBeHidden();
    const shown = await rows
      .locator('.s-face')
      .filter({ visible: true })
      .evaluateAll((b) => b.map((x) => x.id));
    expect(shown, `${label}: видно картку саме обраного`).toEqual([id]);
    const box = await page.locator('#' + id).boundingBox();
    expect(Math.min(box!.width, box!.height), `${label}: портрет — ціль 44 px`).toBeGreaterThanOrEqual(44);
  }
  await tap('#' + ids[0]!.replace('btn-profile-', 'btn-pick-'));
  const face = page.locator('#' + ids[0]!);
  await expect(face).toHaveAttribute('aria-haspopup', 'dialog');
  const who = (await face.getAttribute('aria-label'))!;
  const before = await rows.nth(0).innerText();
  // ADR-0358 EARS 1, 3: тап по бюсту картки — вікно профілю з біографією, рядок ростера не міняється
  await tap('#' + ids[0]!);
  await expect(page.locator('#profile-title'), `${label}: профіль саме цього бійця`).toHaveText(who);
  const bio = (await profile.locator('.pf-bio').innerText()).trim();
  expect(bio, `${label}: біографія не порожня`).not.toBe('');
  const scroll = await profile.evaluate((e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]);
  expect(scroll, `${label}: профіль без прокрутки`).toEqual([0, 0]);
  await tap('#btn-profile-close');
  await expect(profile).toBeHidden();
  await expect(rows.nth(0)).not.toContainText(bio);
  expect(await rows.nth(0).innerText(), `${label}: рядок той самий`).toBe(before);
}

// Порядок клітинок аркуша assets/career-icons.png
const CAREER_CELLS = [
  'assault',
  'sniper',
  'medic',
  'breakthrough',
  'plating',
  'hunter',
  'sentinel',
  'surgeon',
  'rescuer',
  'hardened',
  'tactician',
  'runesmith',
  'bastion',
  'keeper',
];

// Значки вікна підвищення: видимий розмір рамки й самої картинки (`.career-pic > i`) та декодований аркуш.
async function checkPromotion(page: Page, win: Win, label: string): Promise<void> {
  const { tap } = ui(page, win);
  const dialog = page.locator('#role-dialog');
  const seen = new Set<string>();
  const roles = ['assault', 'sniper', 'medic', 'runesmith'];
  for (let soldier = 0; soldier < roles.length; soldier++) {
    for (let step = 0; step < 3; step++) {
      await expect(dialog).toBeVisible();
      await noSideScroll(page, '#role-dialog', `${label}, підвищення ${soldier + 1}.${step + 1}`);
      const picks = dialog.locator('.role-pick');
      await expect(picks).toHaveCount(step === 0 ? 4 : 2);
      const m = await picks.evaluateAll(async (bs, cells) => {
        const out = [];
        for (const b of bs) {
          const pic = b.querySelector<HTMLElement>('.career-pic')!;
          const i = pic.querySelector<HTMLElement>('i')!;
          const cs = getComputedStyle(i);
          const url = /url\("?([^")]+)"?\)/.exec(cs.backgroundImage)?.[1];
          const img = new Image();
          if (url !== undefined) {
            img.src = url;
            await img.decode();
          }
          // частка непрозорих пікселів клітинки значка: порожня клітинка аркуша — вада
          const ctx = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }).getContext('2d')!;
          ctx.drawImage(img, -cells.indexOf(pic.dataset.career!) * 128, 0);
          const px = ctx.getImageData(0, 0, 128, 128).data;
          let solid = 0;
          for (let k = 3; k < px.length; k += 4) if (px[k]! > 128) solid++;
          const pr = pic.getBoundingClientRect();
          const ir = i.getBoundingClientRect();
          out.push({
            id: pic.dataset.career!,
            pic: [pr.width, pr.height],
            i: [ir.width, ir.height],
            visible: cs.visibility === 'visible' && cs.opacity !== '0',
            // аркуш 14 клітинок в один ряд, зсув — на клітинку значка
            sheet: [cs.backgroundSize, cs.backgroundPosition],
            inside: ir.left >= pr.left && ir.right <= pr.right && ir.top >= pr.top && ir.bottom <= pr.bottom,
            atlas: [img.naturalWidth, img.naturalHeight],
            solid: solid / (128 * 128),
            words: [b.querySelector<HTMLElement>('b')!, b.querySelector<HTMLElement>('.meta')!].map((e) =>
              getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().height > 0 ? e.textContent!.trim() : ''
            ),
          });
        }
        return out;
      }, CAREER_CELLS);
      const [picPx, iPx] = low(win) || win.width < 360 ? [56, 50] : [64, 58]; // вузьке вікно — щільніша верстка (ADR-0340 п. 11)
      for (const p of m) {
        const what = `${label}: значок «${p.id}»`;
        expect(p.pic, `${what}: рамка`).toEqual([picPx, picPx]);
        expect(p.i, `${what}: видимий розмір картинки`).toEqual([iPx, iPx]);
        expect(p.visible && p.inside, `${what}: картинка видна в рамці`).toBe(true);
        expect(p.atlas, `${what}: аркуш 14 клітинок`).toEqual([1792, 128]);
        expect(p.solid, `${what}: клітинка аркуша не порожня`).toBeGreaterThan(0.1);
        const [size, pos] = p.sheet;
        expect(size, `${what}: клітинка аркуша`).toBe('1400% 100%');
        expect(pos, `${what}: зсув аркуша`).toMatch(/^[\d.]+% 0px$/);
        expect(parseFloat(pos!), `${what}: зсув аркуша`).toBeCloseTo((CAREER_CELLS.indexOf(p.id) * 100) / 13, 2);
        for (const word of p.words) expect(word, `${what}: назва й опис лишаються`).not.toBe('');
        seen.add(p.id);
      }
      const first = step === 0 ? `#btn-role-${roles[soldier]!}` : '#role-dialog .role-pick';
      await tap(first);
    }
  }
  await expect(dialog, `${label}: усі вибори зроблено`).toBeHidden();
  expect(seen.size, `${label}: усі 14 значків`).toBe(14);
}

// Екран перемоги чи поразки: сцена — де її показує ADR і де для неї є місце; кнопки, що вміщались без сцени, вміщаються
// і з нею; без сцени й без прокрутки вміст — по центру. Кнопки — плитки: значок над словами, слова не обрізано.
async function checkEndScreen(page: Page, win: Win, root: string, scene: RegExp, label: string): Promise<boolean> {
  const screen = page.locator(root);
  await expect(screen).toBeVisible();
  await noSideScroll(page, root, label);
  const m = await screen.evaluate(async (d) => {
    const img = d.querySelector<HTMLImageElement>('.end-scene img')!;
    const frame = img.closest<HTMLElement>('.end-scene')!; // рамка сцени — її розмір; картина в ній наїжджає (п72.2)
    if (getComputedStyle(frame).display !== 'none') await img.decode();
    const buttons = (): HTMLElement[] => [...d.querySelectorAll<HTMLElement>('button')].filter((b) => b.getBoundingClientRect().height > 0);
    const fits = (): boolean => {
      d.scrollTop = 0;
      return buttons().every((b) => {
        const r = b.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight;
      });
    };
    const withScene = fits();
    const r = frame.getBoundingClientRect();
    const out = {
      count: buttons().length,
      withScene,
      shown: getComputedStyle(frame).display !== 'none',
      natural: img.naturalWidth,
      src: img.getAttribute('src') ?? '',
      h: r.height,
      imgTop: r.top,
      top: d.querySelector('h2')!.getBoundingClientRect().top,
    };
    const parts = [...d.children].filter((c) => c !== frame && c.getBoundingClientRect().height > 0);
    const bottom = Math.max(...parts.map((c) => c.getBoundingClientRect().bottom)); // низ нижчого зі стовпчиків
    const gap = [out.top, innerHeight - buttons().at(-1)!.getBoundingClientRect().bottom, innerHeight - bottom];
    const title = d.querySelector('h2')!.getBoundingClientRect();
    const grid = d.querySelector('.end-actions')!.getBoundingClientRect();
    const text = parts.filter((c) => !c.matches('h2, .end-actions')).map((c) => c.getBoundingClientRect());
    const columns = {
      titleAbove: title.bottom <= Math.min(grid.top, ...text.map((r) => r.top)),
      titleCentre: Math.abs((title.left + title.right) / 2 - innerWidth / 2),
      gap: grid.left - Math.max(...text.map((r) => r.right)), // текст ліворуч від плиток, без накладань
      textOverlaps: text.filter((r, i) => i > 0 && r.top < text[i - 1]!.bottom - 1).length,
    };
    const scrolls = d.scrollHeight > d.clientHeight;
    const tiles = buttons().map((b) => {
      const svg = b.querySelector('svg.btn-icon')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(b.lastChild!);
      const text = range.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return {
        id: b.id,
        icon: [svg.width, svg.height],
        above: svg.bottom <= text.top + 1 && text.height > 0,
        inside: Math.min(svg.left, text.left) >= br.left && Math.max(svg.right, text.right) <= br.right && text.bottom <= br.bottom,
        w: br.width,
        top: Math.round(br.top),
      };
    });
    frame.style.setProperty('display', 'none', 'important');
    const without = fits();
    frame.style.setProperty('display', 'block', 'important');
    frame.style.flex = '0 0 72px'; // найнижча сцена
    const room = d.scrollHeight <= d.clientHeight;
    frame.removeAttribute('style');
    d.scrollTop = d.scrollHeight;
    const last = Math.max(...parts.map((c) => c.getBoundingClientRect().bottom));
    d.scrollTop = 0;
    return { ...out, gap, columns, scrolls, tiles, without, room, reachable: last <= innerHeight };
  });
  if (sceneHidden(win)) expect(m.shown, `${label}: сцени тут не передбачено`).toBe(false);
  else expect(m.shown, `${label}: сцену видно, лише коли з нею екран не прокручується`).toBe(m.room);
  if (m.shown) {
    expect(m.src, `${label}: сцена`).toMatch(scene);
    expect(m.imgTop, `${label}: верх сцени не зрізано`).toBeGreaterThanOrEqual(0);
    expect(m.natural, `${label}: сцена декодується`).toBeGreaterThan(0);
    expect(m.h, `${label}: сцена не нижча за 72 px`).toBeGreaterThanOrEqual(72);
  }
  const two = twoColumns(win);
  if (two) {
    expect(m.columns.titleAbove, `${label}: заголовок — над обома стовпчиками`).toBe(true);
    expect(m.columns.titleCentre, `${label}: заголовок — на всю ширину, по центру`).toBeLessThanOrEqual(2);
    expect(m.columns.gap, `${label}: текст ліворуч, плитки праворуч, без накладань`).toBeGreaterThanOrEqual(8);
    expect(m.columns.textOverlaps, `${label}: рядки тексту не налазять один на одного`).toBe(0);
  }
  if (!m.shown && !m.scrolls)
    expect(Math.abs(m.gap[0]! - m.gap[two ? 2 : 1]!), `${label}: без сцени вміст по центру (${m.gap})`).toBeLessThanOrEqual(2);
  if (win.width === 375 && win.height === 667) expect(m.scrolls, `${label}: усі кнопки без прокрутки`).toBe(false);
  const iconPx = win.height <= 500 ? 26 : win.width >= 700 && win.height >= 700 ? 44 : 36;
  for (const b of m.tiles) {
    expect(b.icon, `${label}: значок #${b.id}`).toEqual([iconPx, iconPx]);
    expect(b.above && b.inside, `${label}: #${b.id} — значок над словами, усе в межах плитки`).toBe(true);
    expect(b.w, `${label}: #${b.id} — не вужча за 44 px`).toBeGreaterThanOrEqual(44);
  }
  const row = m.tiles.filter((b) => b.top === m.tiles[0]!.top).length;
  expect(row, `${label}: плиток у першому ряду`).toBe(Math.min(m.count, two || win.width < 360 ? 2 : 3));
  expect(m.top, `${label}: верх екрана не зрізано`).toBeGreaterThanOrEqual(0);
  expect(m.reachable, `${label}: низ екрана (плитки й текст) досяжний`).toBe(true);
  if (m.without) expect(m.withScene, `${label}: кнопки, що вміщались без сцени, вміщаються з нею (${m.count})`).toBe(true);
  return m.without;
}

for (const [wi, win] of WINDOWS.entries()) {
  test.describe(`п71.5: картинки замість тексту — ${win.width} × ${win.height}`, () => {
    test.use({
      viewport: { width: win.width, height: win.height },
      hasTouch: win.touch,
      isMobile: win.mobile,
      contextOptions: { reducedMotion: 'reduce' },
      actionTimeout: 15_000,
    });

    for (const [li, lang] of LANGS.entries()) {
      // теми чергуються: кожна мова й кожне вікно бачать усі три
      const theme = THEMES[(wi + li) % THEMES.length]!;

      test(`меню, збереження, «Мета», ростер, підвищення, кінець — ${lang}, ${theme}`, async ({ page }) => {
        const errors = watchErrors(page);
        const label = `${win.width} × ${win.height}, ${lang}`;
        const { tap, open } = ui(page, win);

        await open(lang, theme, base);
        await checkGoalPanel(page, win, lang, label, 4, 1, true); // три проєкти й Брама
        await checkMenu(page, win, lang, label);
        await checkSave(page, win, lang, label);
        await checkRoster(page, win, label);

        await open(lang, theme, promo);
        await checkPromotion(page, win, label);

        // третя перемога: шість кнопок, ланцюжок із 13 кроків (печаті — словом)
        await open(lang, theme, won3);
        await checkEndScreen(page, win, '#campaign-victory', /\/victory-3-/, `${label}, третя перемога`);
        await expect(page.locator('#campaign-victory button:visible')).toHaveCount(6);
        await tap('#btn-hold-city'); // «Тримати місто» — «Грати далі» після третьої перемоги немає
        await expect(page.locator('#campaign-victory')).toBeHidden();
        const mapTab = page.locator('#geo-tab-map');
        if (await mapTab.isVisible()) await tap('#geo-tab-map');
        await checkGoalPanel(page, win, lang, `${label}, кампанію пройдено`, 13, 4, false);

        // посеред третьої мети поточний крок — дев'ятий із 13: згорнута смуга мусить ставити його першим
        await open(lang, theme, third);
        const mapTabMid = page.locator('#geo-tab-map');
        if (await mapTabMid.isVisible()) await tap('#geo-tab-map');
        await checkGoalPanel(page, win, lang, `${label}, друга вилазка`, 13, 5, true);

        await open(lang, theme, betrayal);
        await checkEndScreen(page, win, '#campaign-victory', /\/victory-4-/, `${label}, «Зраду викрито»`);
        await open(lang, theme, siege);
        await checkEndScreen(page, win, '#campaign-victory', /\/victory-5-/, `${label}, «Місто втримано»`);
        if (lang === 'uk' && win.width === 375 && win.height === 667) {
          // вікно змінилось — сцену переміряно: тут їй бракує місця, на 390 × 844 воно є
          const scene = page.locator('#campaign-victory-scene');
          await expect(scene).toBeHidden();
          await page.setViewportSize({ width: 390, height: 844 });
          await expect(scene).toBeVisible();
          await page.setViewportSize({ width: win.width, height: win.height });
          await expect(scene).toBeHidden();
        }

        await open(lang, theme, won1);
        const winFits = await checkEndScreen(page, win, '#campaign-victory', /\/victory-(?!\d-)[\w-]+\.webp$/, `${label}, перша перемога`);
        await open(lang, theme, lost);
        const lossFits = await checkEndScreen(page, win, '#campaign-defeat', /\/defeat-/, `${label}, поразка`);
        if (win.width === 375 && win.height === 667) {
          // гейт критерію 5 не порожній: без сцени кнопки тут вміщаються
          expect([winFits, lossFits], `${label}: без сцени кнопки вміщаються`).toEqual([true, true]);
        }
        expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
      });
    }
  });
}

// Партія з одним інцидентом району (порятунок чи ескорт) — щоб у бою були цивільні чи техномант.
function withIncident(type: IncidentType): string {
  const p: Party = deserializeParty(base);
  let pos = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') pos = { x, y };
  const inc = p.campaign.incidents;
  inc.list = [
    { id: 'incident' + inc.nextId, type, region: 'west', pos, spawnedAt: p.geo.minute, expiresAt: p.geo.minute + INCIDENT_WINDOW_MINUTES },
  ];
  inc.nextId += 1;
  return serializeParty(p);
}

const NPC_CASES = [
  { type: 'порятунок', ids: ['c1', 'c2'] },
  { type: 'ескорт', ids: ['tech'] },
] as const;

for (const win of WINDOWS) {
  test.describe(`п71.3: портрети в смузі загону — ${win.width} × ${win.height}`, () => {
    test.use({
      viewport: { width: win.width, height: win.height },
      hasTouch: win.touch,
      isMobile: win.mobile,
      contextOptions: { reducedMotion: 'reduce' },
      actionTimeout: 15_000,
    });
    // телефон (до 599 px завширшки чи низький альбом) — бюст 24 px, інакше 32
    const size = win.width <= 599 || low(win) ? 24 : 32;

    for (const npc of NPC_CASES) {
      test(`портрети — ${npc.type}`, async ({ page }) => {
        const errors = watchErrors(page);
        const { tap, open } = ui(page, win);
        await open('uk', 'neon', withIncident(npc.type));
        const mapTab = page.locator('#geo-tab-map');
        if (await mapTab.isVisible()) await tap('#geo-tab-map');
        await tap('#ops button[id^="btn-incident-"]');
        await tap('#btn-deploy');
        await expect(page.locator('#battle')).toBeVisible();
        await expect(page.locator('#bsquad .pt[data-npc]')).toHaveCount(npc.ids.length);
        const fighter = await page.locator('#bsquad .pt[data-portrait]').first().boundingBox();
        expect([fighter!.width, fighter!.height], 'бюст бійця — еталон').toEqual([size, size]);
        const m = await page.locator('#bsquad .pt[data-npc]').evaluateAll(async (els) => {
          const out = [];
          for (const el of els) {
            el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const i = el.querySelector<HTMLElement>('i')!;
            const cs = getComputedStyle(i);
            const url = /url\("?([^")]+)"?\)/.exec(cs.backgroundImage)![1]!;
            const img = new Image();
            img.src = url;
            await img.decode();
            const r = el.getBoundingClientRect();
            const ir = i.getBoundingClientRect();
            const hit = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
            out.push({
              id: (el as HTMLElement).dataset.npc!,
              pt: [r.width, r.height],
              i: [ir.width, ir.height],
              onTop: hit === i,
              atlas: [img.naturalWidth, img.naturalHeight],
              sheet: [cs.backgroundSize, cs.backgroundPosition],
            });
          }
          return out;
        });
        expect(m.map((x) => x.id).sort()).toEqual([...npc.ids]);
        for (const x of m) {
          const what = `портрет «${x.id}» на ${win.width} × ${win.height}`;
          expect(x.atlas, `${what}: аркуш трьох портретів`).toEqual([288, 96]);
          expect(x.pt, `${what}: як бюсти бійців`).toEqual([size, size]);
          // картинка — менша за рамку на кільце (2 px з боку, на телефоні в тому ж масштабі 0,75)
          const ring = size === 24 ? 3 : 4;
          expect(x.i, `${what}: видимий розмір картинки`).toEqual([size - ring, size - ring]);
          expect(x.onTop, `${what}: картинку видно (не накрита силуетом)`).toBe(true);
          // три клітинки по 28 px (32 без кільця; масштаб телефона — поверх), зсув — на клітинку бійця
          expect(x.sheet, `${what}: клітинка аркуша`).toEqual(['84px 28px', `${x.id === 'c1' ? 0 : x.id === 'c2' ? -28 : -56}px 0px`]);
        }
        expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
      });
    }
  });
}

// #1166 (вибір власника 22.12 «А. Мініатюри»): «Бракує» у згорнутій смузі «Мети» від 701 px завширшки — обличчя трофеїв із числами,
// усі цілі й поруч із поточним кроком (раніше на iPad Pro 11″ в альбомі рядок обривався до «Бракує трофеїв:…»); розгорнута
// смуга й телефон — словами. «Ключ» — найдовший рядок: бракує всіх чотирьох трофеїв.
const LACK = {
  uk: ['Бракує трофеїв: демон 0 з 6, гончак 0 з 3', 'Бракує трофеїв: демон 1 з 4, гончак 0 з 2, голем 0 з 1, око 1 з 2'],
  en: ['Not enough trophies: demon 0 of 6, hound 0 of 3', 'Not enough trophies: demon 1 of 4, hound 0 of 2, golem 0 of 1, eye 1 of 2'],
  de: [
    'Zu wenige Trophäen: Dämon 0 von 6, Hetzhund 0 von 3',
    'Zu wenige Trophäen: Dämon 1 von 4, Hetzhund 0 von 2, Golem 0 von 1, Auge 1 von 2',
  ],
} as const;
const LACK_PICS = [
  ['0/6', '0/3'],
  ['1/4', '0/2', '0/1', '1/2'],
];
for (const [width, height, touch, mobile] of [
  [375, 667, true, true],
  [701, 480, true, true],
  [844, 390, true, true],
  [834, 1194, true, false],
  [1024, 768, true, false],
  [900, 800, false, false],
  [1181, 800, false, false], // найвужча смуга трьох колонок — крок і чотири мініатюри впритул
  [1194, 834, true, false],
  [1366, 768, false, false],
] as const)
  test.describe(`#1166: «Бракує» у смузі «Мети» — ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: mobile, contextOptions: { reducedMotion: 'reduce' } });
    test('мініатюри цілі, поруч із поточним кроком; слова — тапом', async ({ page }) => {
      const { tap, open } = ui(page, { width, height, touch, mobile } as unknown as Win);
      const key = deserializeParty(base);
      key.research.completed.push('rift-anatomy', 'gate-bearing');
      Object.assign(key.research.trophies, { demon: 1, eye: 1 });
      const wide = width > 700;
      for (const lang of LANGS)
        for (const [i, save] of [base, serializeParty(key)].entries()) {
          await open(lang, 'neon', save);
          const mapTab = page.locator('#geo-tab-map');
          if (await mapTab.isVisible()) await tap('#geo-tab-map');
          const label = `${lang}, протокол ${i}`;
          const words = page.locator('#goal-panel .lack-words');
          const pics = page.locator('#goal-panel .lack-pics');
          await expect(words, label).toHaveText(LACK[lang][i]!);
          await expect(pics, label).toHaveAttribute('aria-label', LACK[lang][i]!);
          await expect(words, `${label}: слова у згорнутій смузі`).toBeVisible({ visible: !wide });
          await expect(pics, `${label}: мініатюри у згорнутій смузі`).toBeVisible({ visible: wide });
          if (wide) {
            await expect(pics.locator('.lack-pic'), label).toHaveText(LACK_PICS[i]!);
            const bad = await page.locator('#goal-panel').evaluate((panel) => {
              const box = panel.querySelector('#campaign-goal')!.getBoundingClientRect();
              const chain = panel.querySelector('.goal-chain')!.getBoundingClientRect();
              const out: string[] = [];
              const step = panel.querySelector('.chain-step.now .chain-name')!.getBoundingClientRect();
              if (step.right > chain.right + 0.5) out.push(`поточний крок обрізано: ${step.right} > ${chain.right}`);
              for (const e of panel.querySelectorAll('.lack-pics .lack-pic')) {
                const r = e.getBoundingClientRect();
                if (r.left < chain.right || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)
                  out.push(`${e.textContent} за межами: ${r.left}…${r.right}, ряд ${chain.right}…${box.right}`);
                const f = e.querySelector('.lack-face')!.getBoundingClientRect();
                if (f.width < 20 || Math.abs(f.width - f.height) > 0.5) out.push(`обличчя ${f.width} × ${f.height}`);
              }
              if (panel.getBoundingClientRect().height > 56) out.push('смуга вища за один рядок');
              return out;
            });
            expect(bad, label).toEqual([]);
          }
          await tap('#goal-panel h2');
          await expect(words, `${label}: розгорнута смуга — слова`).toBeVisible();
          await expect(pics, `${label}: розгорнута смуга — без мініатюр`).toBeHidden();
          await tap('#goal-panel h2');
        }
    });
  });
