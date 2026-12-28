// e2e/phase78.scenario.ts — п78.6 (Т.751, ADR-0358): гейти великих портретів. Шість вікон ADR-0358 п. 9, українська,
// англійська й німецька; усі вікна — з дотиком, телефони — isMobile.
// - EARS 1–3: профіль з бюста ростера й з бюста в шапці картки вікна спорядження — ім'я, звання, HP, вбивства, місії, шлях,
//   біографія (усі 12 пулу), зброя й усі 12 речей; квадрат портрета — числа знімків п78.1; без прокрутки; «✕», Esc і тап
//   повз закривають; рядок ростера не розгортається.
// - EARS 4, 11: «＋ Вербувати» — картка того, хто прийде, гроші й ростер не змінюються; «Скасувати», Esc і тап повз — теж;
//   «Взяти в загін» списує ціну з кнопки й додає саме його; картка не прокручується.
// - EARS 5: три вікна підвищення — портрет 96 × 96 (у вікнах до 500 px заввишки 64 × 64), без прокрутки.
// - EARS 6–8: «Найкращий у бою» після справжнього бою «Авто» — звичайний, рівність, поранений, загиблий найкращий, без
//   убивств; «Повернутись на геосцену» видна.
// - EARS 9–11: картка пам'яті на кожного загиблого в порядку висадки — перед вікном підвищення, сюжетною карткою «перша
//   втрата» й екраном перемоги кампанії; «Далі», Esc і тап повз; з вимкненими сюжетними картками й у «Новій грі+».
// - EARS 13: файл великого портрета не завантажився — малий бюст, а без аркуша — шолом; вікна робочі.
// «Чиє обличчя» — з незалежного джерела: номер файла — з порядкового номера найму літералом (не з bigPortraitUrl),
// ім'я — з пулів словників; що мусить статись у бою, рахує Node тими самими викликами ядра (CoreMirror і DemoSteps), а не
// код вікна результату. EARS 12 і 14 тримають тест п78.2 і e2e/pwa.scenario.ts; чинні гейти висот не чіпано.
import { expect, test, type Page } from '@playwright/test';
import { DemoSteps } from '../src/core/ai-bot';
import { healPct, rangeXp } from '../src/core/base';
import { BIOGRAPHIES, newCareer, rankOf } from '../src/core/career';
import { missionOutcome, type Mission } from '../src/core/mission';
import { NG_SEEN_CARDS } from '../src/core/new-game-plus';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { scenarioParty } from '../src/core/scenarios';
import { applyMissionResult, chosenSquad, recruitSoldier, soldierName } from '../src/core/squad';
import { STORY_CARDS } from '../src/core/story';
import { PEOPLE_DE } from '../src/ui/i18n/de/people';
import { PEOPLE_EN } from '../src/ui/i18n/en/people';
import { PEOPLE_UK } from '../src/ui/i18n/uk/people';
import { CoreMirror } from './mirror';
import { watchErrors, type Lang } from './lang-gates';
import { leaveBattle } from './leave-battle';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const PEOPLE = { uk: PEOPLE_UK, en: PEOPLE_EN, de: PEOPLE_DE };
// Звання, роль «Рунник», «Місії» й «Найкращий у бою» — літералом, а не зі словників гри
const WORDS = {
  uk: { ranks: ['Рекрут', 'Боєць', 'Сержант', 'Ветеран'], runesmith: 'рунник', missions: 'Місії', best: 'Найкращий у бою' },
  en: { ranks: ['Recruit', 'Fighter', 'Sergeant', 'Veteran'], runesmith: 'runesmith', missions: 'Missions', best: 'Best in battle' },
  de: { ranks: ['Rekrut', 'Kämpfer', 'Feldwebel', 'Veteran'], runesmith: 'runenschmied', missions: 'Einsätze', best: 'Bester im Gefecht' },
} as const;
// «Повне спорядження» fullRoster() — речі поза зброєю (data-item значка)
const ITEMS = [
  'armor',
  'breach-charge',
  'cloak',
  'grenade',
  'jammer',
  'long-barrel',
  'medkit',
  'mole',
  'optics',
  'shield',
  'skylark',
  'smoke',
  'stim',
];

// Шість вікон ADR-0358 п. 9; side — сторона квадрата портрета профілю (EARS 2); у низьких (альбом телефона) портрет — на
// всю висоту картки, тож side там немає
const WINDOWS = [
  { width: 440, height: 956, isMobile: true, side: 288 },
  { width: 375, height: 667, isMobile: true, side: 247 },
  { width: 834, height: 1194, isMobile: false, side: 461 },
  { width: 1194, height: 834, isMobile: false, side: 461 },
  { width: 956, height: 440, isMobile: true, side: null },
  { width: 568, height: 320, isMobile: true, side: null },
] as const;
type Win = (typeof WINDOWS)[number];
const low = (w: { height: number }): boolean => w.height <= 500;
const size = (w: Win): string => `${w.width} × ${w.height}`;
const use = (w: Win) => ({ viewport: { width: w.width, height: w.height }, hasTouch: true, isMobile: w.isMobile });

// Файл великого портрета оперативника s<N> — літералом за ADR-0358 п. 19: непарні N — чоловіки, парні — жінки; обличчя —
// наступне в пулі з 16 своєї статі
const faceFile = (id: string): string => {
  const n = Number(id.slice(1));
  return `op-${n % 2 === 1 ? 'm' : 'f'}${String((Math.floor((n - 1) / 2) % 16) + 1).padStart(2, '0')}`;
};
const fileOf = (id: string): RegExp => new RegExp(`/${faceFile(id)}(-[\\w-]+)?\\.webp$`);

// Найдовші (за перекладом мовою lang) імена й позивні пулу — ключем сейву (українською)
const longest = (lang: Lang, pool: 'soldier' | 'callsign'): string => {
  const keys = pool === 'callsign' ? PEOPLE_UK.callsign.slice(0, -6) : PEOPLE_UK.soldier; // 6 останніх позивних — пілотам
  const translated = (k: string): string => PEOPLE[lang][pool][PEOPLE_UK[pool].indexOf(k)]!;
  return [...keys].sort((a, b) => translated(b).length - translated(a).length)[0]!;
};
const shown = (lang: Lang, pool: 'soldier' | 'callsign' | 'bio', key: string): string => PEOPLE[lang][pool][PEOPLE_UK[pool].indexOf(key)]!;

// --- партії ---

const save = (p: Party): string => serializeParty(p, '');

// Дванадцять бійців із дванадцятьма біографіями пулу, повним спорядженням і місією на мапі; s2 — поранений із тризначними
// «⚔» і «✈» (найтісніший стан за Т.747)
function fullRoster(): { save: string; probe: string } {
  const p = createParty(42, 'норма');
  while (p.roster.soldiers.length < BIOGRAPHIES.length) recruitSoldier(p.roster, 'норма');
  for (const [i, s] of p.roster.soldiers.entries()) {
    const c = p.roster.careers[s.id]!;
    c.bio = BIOGRAPHIES[i]!;
    c.xp = 9;
    c.role = 'runesmith';
    c.branches = { sergeant: 'bastion', veteran: 'hardened' };
    p.workshop.equipped[s.id] = {
      armor: true,
      optics: true,
      medkit: true,
      grenade: true,
      charge: true,
      jammer: true,
      skylark: true,
      mole: true,
      smoke: true,
      stim: true,
      shield: true,
      weapon: 'sniper',
      mod: 'long-barrel',
      loot: 'cloak',
    };
  }
  const s2 = p.roster.soldiers[1]!;
  s2.name = longest('de', 'soldier');
  s2.hp = 2;
  s2.kills = 123;
  const c2 = p.roster.careers[s2.id]!;
  Object.assign(c2, { callsign: longest('de', 'callsign'), missions: 123, killsCounted: 123 });
  p.roster.hospital[s2.id] = 40;
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 300 && m.targets().length === 0; i++) m.tick();
  delete m.party.roster.hospital[s2.id]; // лікарня вийшла за тіки — ставимо назад, щоб бій не чекав
  m.party.roster.hospital[s2.id] = 40;
  return { save: save(m.party), probe: m.targets()[0]!.id };
}

// Партія з грошима на 12 наймів
function richParty(): string {
  const p = createParty(42, 'норма');
  p.econ.money = 100_000;
  return save(p);
}

// Чотири бійці «Ветеран» без ролі — три вікна кожному; позивні — найдовші пулу трьома мовами
function promotions(): { save: string; names: string[] } {
  const p = createParty(42, 'норма');
  const calls = [...new Set([longest('uk', 'callsign'), longest('en', 'callsign'), longest('de', 'callsign'), 'Кремінь'])];
  const names: string[] = [];
  for (const [i, s] of p.roster.soldiers.slice(0, 4).entries()) {
    const c = p.roster.careers[s.id]!;
    c.xp = 9;
    c.callsign = calls[i % calls.length]!;
    names.push(c.callsign);
  }
  return { save: save(p), names };
}

interface Fighter {
  id: string;
  kills: number;
  dead: boolean;
  hurt: boolean;
  promoted: boolean;
  rank: number; // звання після бою
}
interface Outcome {
  outcome: string;
  squad: Fighter[]; // у порядку висадки
  lost: string[];
}

// Той самий бій, що «Авто» на сторінці: DemoSteps до результату; «Позиція» увімкнена лише в штурмі бази (`homeZone`), як у src/ui/auto-battle.ts
function fight(party: Party, mission: Mission, squad: readonly string[]): Outcome {
  const careers = new Map(Object.entries(party.roster.careers)); // кар'єру загиблого ядро з ростера прибирає
  const before = new Map([...careers].map(([id, c]) => [id, c.killsCounted]));
  const steps = new DemoSteps(240, mission.state.homeZone !== undefined ? 'cover' : false);
  for (;;) {
    const r = steps.step(mission.state);
    const o = missionOutcome(mission.state);
    if (o === 'перемога' || o === 'поразка' || r.over) break;
  }
  const outcome = missionOutcome(mission.state);
  const after = applyMissionResult(party.roster, mission.state, healPct(party.base), rangeXp(party.base));
  return {
    outcome,
    lost: after.lost.map((u) => u.id),
    squad: squad.map((id) => {
      const s = after.lost.find((u) => u.id === id) ?? after.survivors.find((u) => u.id === id)!;
      return {
        id,
        kills: s.kills - before.get(id)!,
        dead: after.lost.includes(s),
        hurt: after.wounded.includes(s),
        promoted: after.promoted.some((u) => u.id === id),
        rank: rankOf(careers.get(id)!.xp),
      };
    }),
  };
}

interface Battle {
  save: string;
  probe: string;
  result: Outcome;
  names: Record<string, { name: string; callsign: string }>; // ключі пулу
}

// Усі сюжетні картки, крім except, — показані (без повторів: перевірка сейва їх не приймає)
function seeAll(p: Party, except = ''): void {
  p.story.seen = [...new Set([...p.story.seen, ...STORY_CARDS.map((c) => c.id)])].filter((id) => id !== except);
  p.story.queue = [];
}

// Партія «норма» сіду seed: HP бійців занижено (hp — за порядком ростера), досвід 1 — перемога дає звання; story — решту
// карток позначено показаними, лишається лише «перша втрата»; tune — дописати стан (НГ+ тощо)
function battleSave(seed: number, hp: readonly (number | undefined)[] = [], tune?: (p: Party) => void): Battle {
  const p = createParty(seed, 'норма');
  for (const [i, s] of p.roster.soldiers.entries()) {
    const v = hp[i];
    if (v !== undefined) s.hp = v;
    p.roster.careers[s.id]!.xp = 1;
  }
  seeAll(p, 'first-death');
  tune?.(p);
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 300 && m.targets().length === 0; i++) m.tick();
  const text = save(m.party);
  const probe = m.targets()[0]!.id;
  const copy = new CoreMirror(0, 'норма', deserializeParty(text));
  const squad = chosenSquad(copy.party.roster, 3).map((s) => s.id);
  const names = Object.fromEntries(
    copy.party.roster.soldiers.map((s) => [s.id, { name: s.name, callsign: copy.party.roster.careers[s.id]!.callsign }])
  );
  return { save: text, probe, result: fight(copy.party, copy.launch(probe), squad), names };
}

// Найкращий за правилом EARS 6: найбільше вбивств, і загиблий; рівність — перший у порядку висадки
const bestOf = (r: Outcome): Fighter | null => {
  const max = Math.max(...r.squad.map((f) => f.kills));
  return max === 0 ? null : r.squad.find((f) => f.kills === max)!;
};
const fallenOf = (r: Outcome): Fighter[] => r.squad.filter((f) => f.dead);

// --- сторінка ---

async function openGame(page: Page, lang: Lang, s: string, story = 'off'): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate(
    ([data, st]) => {
      localStorage.clear();
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      localStorage.setItem('rubezh.settings.story', st!);
      localStorage.setItem('rubezh.settings.sound', '0');
      localStorage.setItem('rubezh.save.1', data!);
    },
    [s, story]
  );
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.tap();
  await page.locator('#btn-start-continue').tap();
  await expect(page.locator('#geo-panel')).toBeAttached();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

const dialog = (page: Page) => page.locator('#profile-dialog');
const openRoster = async (page: Page): Promise<void> => {
  if (await page.locator('#geo-tab-squad').isVisible()) await page.locator('#geo-tab-squad').tap();
};

// Ні вікно, ні картка в ньому не прокручуються, і картка — у межах вікна
async function expectNoScroll(page: Page, root: string, label: string): Promise<void> {
  const m = await page.locator(root).evaluate((d) => {
    const over: string[] = [];
    for (const e of [d, ...d.querySelectorAll<HTMLElement>('.screen-dialog, .pf-info')]) {
      if (e.scrollHeight > e.clientHeight + 1) over.push(`${e.id || e.className}: висота ${e.scrollHeight} > ${e.clientHeight}`);
      if (e.scrollWidth > e.clientWidth + 1) over.push(`${e.id || e.className}: ширина ${e.scrollWidth} > ${e.clientWidth}`);
    }
    const c = d.querySelector('.screen-dialog')!.getBoundingClientRect();
    if (c.top < -0.5 || c.left < -0.5 || c.bottom > innerHeight + 0.5 || c.right > innerWidth + 0.5)
      over.push(`картка за краєм: ${c.left},${c.top} … ${c.right},${c.bottom}`);
    return over;
  });
  expect(m, `${label}: без прокрутки й у межах вікна`).toEqual([]);
}

// Великий портрет: саме цього бійця, завантажений і не накритий. frame — рамка `.bp`, pic — сам малюнок (у профілі —
// квадрат 96 % висоти рамки, EARS 2), card — висота картки вікна
async function expectPortrait(page: Page, root: string, id: string, label: string) {
  const img = page.locator(`${root} .bp > img`);
  await expect(img, `${label}: великий портрет ${id}`).toHaveAttribute('src', fileOf(id));
  const m = await img.evaluate(async (i: HTMLImageElement) => {
    await i.decode();
    const frame = i.closest('.bp')!.getBoundingClientRect();
    const pic = i.getBoundingClientRect();
    const card = i.closest('.screen-dialog, .rbest')!.getBoundingClientRect();
    const hit = document.elementFromPoint(pic.left + pic.width / 2, pic.top + pic.height / 2);
    return {
      natural: i.naturalWidth,
      frame: [Math.round(frame.width), Math.round(frame.height)],
      pic: [Math.round(pic.width), Math.round(pic.height)],
      height: frame.height,
      card: card.height,
      onTop: hit === i || hit === i.parentElement,
    };
  });
  expect(m.natural, `${label}: файл декодовано`).toBeGreaterThan(0);
  expect(m.onTop, `${label}: портрет не накрито`).toBe(true);
  return m;
}

const closers = {
  button: (page: Page) => page.locator('#btn-profile-close').tap(),
  esc: (page: Page) => page.keyboard.press('Escape'),
  outside: (page: Page) => dialog(page).tap({ position: { x: 3, y: 3 } }),
} as const;
type Closer = keyof typeof closers;
const HOW: readonly Closer[] = ['button', 'esc', 'outside'];

// --- профіль ---

for (const win of WINDOWS) {
  test.describe(`п78.6: профіль — ${size(win)}`, () => {
    test.use(use(win));
    test('з ростера й зі спорядження: квадрат портрета, вміст, без прокрутки з усіма біографіями; три мови', async ({ page }) => {
      const errors = watchErrors(page);
      const roster = fullRoster();
      for (const lang of LANGS) {
        const label = `${size(win)}, ${lang}`;
        await openGame(page, lang, roster.save);
        await openRoster(page);
        const rows = page.locator('#roster .soldier');
        await expect(rows).toHaveCount(BIOGRAPHIES.length);
        for (let i = 0; i < BIOGRAPHIES.length; i++) {
          const id = 's' + (i + 1);
          const what = `${label}, ${id}`;
          const face = page.locator('#btn-profile-' + id);
          await page.locator('#btn-pick-' + id).tap(); // ADR-0364: бюст сітки обирає, бюст картки відкриває профіль
          await expect(face, what).toHaveAttribute('aria-haspopup', 'dialog');
          const before = await rows.nth(i).innerText();
          await face.tap();
          await expect(dialog(page), what).toBeVisible();
          const title = (await page.locator('#profile-title').innerText()).replace(/\s+/g, ' ').trim();
          const who = i === 1 ? longest('de', 'soldier') : soldierName(i);
          expect(title, `${what}: ім'я в заголовку`).toContain(shown(lang, 'soldier', who));
          expect(await face.getAttribute('aria-label'), `${what}: кнопка-бюст названа як заголовок`).toBe(title);
          await expect(page.locator('.pf-bio'), `${what}: біографія`).toHaveText(shown(lang, 'bio', BIOGRAPHIES[i]!));
          // позивний, звання й роль, HP, вбивства, місії, шлях звань, зброя й усі 12 речей
          const calls = i === 1 ? longest('de', 'callsign') : newCareer(i).callsign;
          await expect(page.locator('.pf-call'), `${what}: позивний`).toContainText(shown(lang, 'callsign', calls));
          await expect(dialog(page).locator('.pf-rank'), `${what}: звання`).toContainText(WORDS[lang].ranks[3]);
          await expect(dialog(page).locator('.pf-role'), `${what}: роль`).toContainText(new RegExp(WORDS[lang].runesmith, 'i'));
          await expect(dialog(page).locator('.pf-hp b'), what).toHaveText(i === 1 ? /^2\/\d+$/ : /^\d+\/\d+$/);
          await expect(dialog(page).locator('.pf-kills'), what).toHaveText(i === 1 ? '⚔ 123' : '⚔ 0');
          const missions = i === 1 ? 123 : 0;
          await expect(dialog(page).locator('.pf-missions'), what).toHaveText(`✈ ${missions}`);
          await expect(dialog(page).locator('.pf-missions'), what).toHaveAttribute('aria-label', `${WORDS[lang].missions} ${missions}`);
          await expect(dialog(page).locator('.pf-heal'), what).toHaveCount(i === 1 ? 1 : 0);
          await expect(dialog(page).locator('.pf-step.on'), `${what}: шлях звань`).toHaveCount(3);
          const path = await dialog(page)
            .locator('.pf-step .career-pic')
            .evaluateAll((x) => x.map((e) => (e as HTMLElement).dataset.career));
          expect(path, `${what}: обране — малюнками`).toEqual(['runesmith', 'bastion', 'hardened']);
          await expect(dialog(page).locator('.pf-gear [data-weapon="sniper"]'), `${what}: зброя`).toBeVisible();
          const items = await dialog(page)
            .locator('.pf-gear [data-item]')
            .evaluateAll((x) => x.map((e) => (e as HTMLElement).dataset.item!));
          expect(items.sort(), `${what}: усі 12 речей`).toEqual(ITEMS);
          const m = await expectPortrait(page, '#profile-dialog', id, what);
          if (win.side !== null) {
            expect(m.pic, `${what}: квадрат портрета`).toEqual([win.side, win.side]);
          } else {
            expect(m.pic[0], `${what}: квадрат портрета`).toBe(m.pic[1]);
            expect(m.pic[1]!, `${what}: портрет не менший за 230 px`).toBeGreaterThanOrEqual(230);
            expect(m.height / m.card, `${what}: рамка — на всю висоту картки`).toBeGreaterThan(0.98);
            expect(m.pic[1]! / m.height, `${what}: портрет — ≈ 96 % висоти рамки`).toBeCloseTo(0.96, 2);
          }
          await expectNoScroll(page, '#profile-dialog', what);
          await closers[HOW[i % HOW.length]!](page);
          await expect(dialog(page), `${what}: закрито (${HOW[i % HOW.length]})`).toBeHidden();
          expect(await rows.nth(i).innerText(), `${what}: рядок ростера не розгорнувся`).toBe(before);
          await expect(rows.nth(i)).not.toContainText(shown(lang, 'bio', BIOGRAPHIES[i]!));
        }
        // з бюста в шапці картки вікна спорядження — той самий профіль поверх вікна
        await page.evaluate(
          (probe) => (document.querySelector(`#op-probe-${probe} button.mission`) as HTMLButtonElement).click(),
          roster.probe
        );
        await expect(page.locator('#loadout-dialog')).toBeVisible();
        const unit = (await page.locator('#loadout-dialog .lo-card.on').getAttribute('data-unit'))!;
        const face = page.locator('#btn-lo-face-' + unit);
        await expect(face, `${label}: бюст картки`).toHaveAttribute('aria-haspopup', 'dialog');
        const call = (await face.getAttribute('aria-label'))!;
        await face.tap();
        await expect(page.locator('#profile-title'), `${label}: спорядження — профіль цього бійця`).toHaveText(call);
        await expectPortrait(page, '#profile-dialog', unit, `${label}, спорядження`);
        await expectNoScroll(page, '#profile-dialog', `${label}, спорядження`);
        await page.locator('#btn-profile-close').tap();
        await expect(dialog(page)).toBeHidden();
        await expect(page.locator('#loadout-dialog'), `${label}: вікно спорядження лишилось`).toBeVisible();
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- картка найму ---

for (const win of WINDOWS) {
  test.describe(`п78.6: картка найму — ${size(win)}`, () => {
    test.use(use(win));
    test('той, хто прийде; скасування не списує; «Взяти в загін» списує й додає; без прокрутки; три мови', async ({ page }) => {
      const errors = watchErrors(page);
      const rich = richParty();
      for (const lang of LANGS) {
        await openGame(page, lang, rich);
        await openRoster(page);
        const rows = page.locator('#roster .soldier');
        const money = async (): Promise<number> => Number((await page.locator('#money').innerText()).replace(/\D/g, ''));
        const count = await rows.count();
        // 12 наймів — усі біографії пулу й 12 позивних
        for (let i = 0; i < 12; i++) {
          const id = 's' + (count + i + 1);
          const hired = count + i;
          const what = `${size(win)}, ${lang}, ${id}`;
          const open = async (): Promise<void> => {
            await page.locator('#btn-hire').tap();
            await expect(dialog(page), what).toBeVisible();
          };
          const cash = await money();
          await open();
          const title = (await page.locator('#profile-title').innerText()).replace(/\s+/g, ' ').trim();
          expect(title, `${what}: ім'я того, хто прийде`).toContain(shown(lang, 'soldier', soldierName(hired)));
          expect(title, `${what}: позивний того, хто прийде`).toContain(shown(lang, 'callsign', newCareer(hired).callsign));
          await expect(page.locator('.pf-bio'), what).toHaveText(shown(lang, 'bio', newCareer(hired).bio));
          await expect(page.locator('.pf-rank'), `${what}: звання новобранця`).toContainText(WORDS[lang].ranks[0]);
          await expectPortrait(page, '#profile-dialog', id, what);
          await expectNoScroll(page, '#profile-dialog', what);
          if (i === 0) {
            // до «Взяти в загін» нічого не змінюється, і скасування всіма трьома способами — теж
            for (const how of HOW) {
              if (how !== 'button') await open();
              await closers[how](page);
              await expect(dialog(page), `${what}: ${how}`).toBeHidden();
              expect(await money(), `${what}: ${how} не списує`).toBe(cash);
              await expect(rows, `${what}: ${how} не наймає`).toHaveCount(count);
            }
            await open();
          }
          const price = Number((await page.locator('#btn-recruit').innerText()).replace(/^.*¤\s*/, ''));
          expect(price, `${what}: ціна на кнопці`).toBeGreaterThan(0);
          expect(await money(), `${what}: картка не списує`).toBe(cash);
          await page.locator('#btn-recruit').tap();
          await expect(dialog(page), what).toBeHidden();
          await expect(rows, `${what}: ростер +1`).toHaveCount(count + i + 1);
          expect(await money(), `${what}: списано ціну з кнопки`).toBe(cash - price);
          await expect(rows.last(), `${what}: у ростер прийшов саме він`).toContainText(shown(lang, 'soldier', soldierName(hired)));
          await expect(page.locator('#btn-profile-' + id), what).toHaveAttribute('aria-label', title);
        }
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- підвищення ---

for (const win of WINDOWS) {
  test.describe(`п78.6: вікна підвищення — ${size(win)}`, () => {
    test.use(use(win));
    test('портрет бійця в трьох вікнах, його розмір і без прокрутки; три мови', async ({ page }) => {
      const errors = watchErrors(page);
      const promo = promotions();
      const side = low(win) ? 64 : 96;
      for (const lang of LANGS) {
        await openGame(page, lang, promo.save);
        const box = page.locator('#role-dialog');
        for (let soldier = 0; soldier < 4; soldier++) {
          for (const step of ['роль', 'спеціалізація', 'навичка']) {
            const id = 's' + (soldier + 1);
            const what = `${size(win)}, ${lang}, ${id}, ${step}`;
            await expect(box, what).toBeVisible();
            await expect(box.locator('h2'), `${what}: вікно цього бійця`).toContainText(shown(lang, 'callsign', promo.names[soldier]!));
            const m = await expectPortrait(page, '#role-dialog', id, what);
            expect(m.frame, `${what}: портрет`).toEqual([side, side]);
            await expectNoScroll(page, '#role-dialog', what);
            await box.locator('.role-pick').first().tap();
          }
        }
        await expect(box, `${size(win)}, ${lang}: вибори зроблено`).toBeHidden();
      }
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}

// --- бій ---

// Місія з вікна спорядження «Авто» до вікна результату; годинник сторінки прискорено
async function toResult(page: Page, probe: string): Promise<void> {
  await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), probe);
  await page.locator('#btn-deploy').tap();
  await expect(page.locator('#battle')).toBeVisible();
  await page.locator('#btn-auto-battle').tap();
  await finishAuto(page);
}
// Вікно результату й картки пам'яті звіряються в кількох вікнах одним боєм: зміна розміру перекладає їх, як поворот
async function resize(page: Page, w: Win): Promise<void> {
  await page.setViewportSize({ width: w.width, height: w.height });
}
async function finishAuto(page: Page): Promise<void> {
  const banner = page.locator('#bresult .banner');
  // fastForward запускає кожен таймер щонайбільше раз — одна дія «Авто» за крок; у бою Брами дій понад тисячу
  for (let i = 0; i < 6000 && !(i % 10 === 0 && (await banner.isVisible())); i++) await page.clock.fastForward(2000);
  await expect(banner).toBeVisible();
  await page.clock.resume();
}
async function battlePage(page: Page, lang: Lang, b: { save: string; probe: string }, story = 'off'): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await openGame(page, lang, b.save, story);
  await toResult(page, b.probe);
}

// Блок «Найкращий у бою» — той, кого називає правило, з іменем, вбивствами за бій і портретом; у ряду бюстів його немає
async function expectBest(page: Page, lang: Lang, b: Battle, label: string): Promise<void> {
  const best = bestOf(b.result);
  const win = page.viewportSize()!;
  const block = page.locator('#bresult .rbest');
  await expect(page.locator('#btn-close'), `${label}: «Повернутись» видна`).toBeInViewport({ ratio: 1 });
  const noScroll = await page.locator('#bresult').evaluate((r) => r.scrollHeight - r.clientHeight);
  expect(noScroll, `${label}: вікно результату не прокручується`).toBeLessThanOrEqual(1);
  if (best === null) {
    await expect(block, `${label}: без убивств блоку немає`).toHaveCount(0);
    await expect(page.locator('#bresult .rb-bust'), label).toHaveCount(b.result.squad.length);
    return;
  }
  const who = b.names[best.id]!;
  await expect(block, `${label}: блок`).toHaveCount(1);
  await expect(block.locator('.rbest-name b'), `${label}: найкращий — ${best.id}`).toHaveText(shown(lang, 'soldier', who.name));
  await expect(block.locator('.rbest-kills'), `${label}: вбивства за бій`).toContainText(`⚔ ${best.kills}`);
  await expect(block, `${label}: ${best.id} загиблий`).toHaveClass(best.dead ? /rbest-dead/ : /^rbest( rbest-hurt)?$/);
  await expect(block.locator('.rbest-heal'), `${label}: «✚ N т» пораненого`).toHaveCount(best.hurt && !best.dead ? 1 : 0);
  const star = block.locator('.rbest-star');
  await expect(star, `${label}: «★»`).toBeVisible();
  await expect(star, `${label}: підказка`).toHaveAttribute('title', WORDS[lang].best);
  await expect(star, label).toHaveAttribute('aria-label', WORDS[lang].best);
  // те, що мусить бути на екрані: у високому вікні — ім'я й звання, у низькому під бюстом — «⚔ N» і позивний (у пораненого
  // замість позивного — «✚ N т»)
  await expect(block.locator('.rbest-kills'), `${label}: вбивства видно`).toBeVisible();
  if (!low(win)) {
    await expect(block.locator('.rbest-name b'), `${label}: ім'я видно`).toBeVisible();
    await expect(block.locator('.rbest-rank'), `${label}: звання`).toContainText(WORDS[lang].ranks[best.rank]!);
  }
  const call = block.locator('.rbest-call');
  await expect(call, `${label}: позивний`).toContainText(shown(lang, 'callsign', who.callsign));
  if (best.hurt && !best.dead) await expect(block.locator('.rbest-heal'), `${label}: «✚ N т» видно`).toBeVisible();
  else if (low(win)) expect((await call.boundingBox())!.width, `${label}: позивний під бюстом видно`).toBeGreaterThan(8);
  const look = await block.locator('.bp').evaluate((f) => ({
    filter: getComputedStyle(f.firstElementChild!).filter,
    cross: getComputedStyle(f, '::after').content,
  }));
  expect(look.filter.includes('grayscale'), `${label}: сірий — лише загиблий`).toBe(best.dead);
  expect(look.cross === '"✝"', `${label}: «✝» — лише в загиблого`).toBe(best.dead);
  const m = await expectPortrait(page, '#bresult', best.id, label);
  const side = low(win) ? 48 : 96;
  expect(m.frame, `${label}: портрет`).toEqual([side, side]);
  // решта загону — малими бюстами, найкращого серед них немає
  await expect(page.locator('#bresult .rb-bust'), `${label}: ряд бюстів`).toHaveCount(b.result.squad.length - 1);
  const names = await page.locator('#bresult .rb-bust').evaluateAll((x) => x.map((e) => (e as HTMLElement).title));
  expect(
    names.filter((t) => t.includes(shown(lang, 'soldier', who.name))),
    `${label}: найкращий не в ряду`
  ).toEqual([]);
  if (low(win)) {
    // у низькому вікні найкращий — першим у ряду бюстів
    const [bx, first] = await Promise.all([block.boundingBox(), page.locator('#bresult .rb-bust').first().boundingBox()]);
    expect(bx!.x, `${label}: найкращий — ліворуч від ряду`).toBeLessThan(first!.x);
    expect(Math.abs(bx!.y - first!.y), `${label}: у тому ж ряду`).toBeLessThan(bx!.height);
  }
}

// Картки пам'яті по черзі: той боєць, його портрет і ім'я, без прокрутки; «Далі», Esc і тап повз — наступна
async function expectMemorials(page: Page, lang: Lang, b: Battle, label: string, windows: readonly Win[] = []): Promise<void> {
  const fallen = fallenOf(b.result);
  const card = page.locator('#profile-dialog .pf-dead');
  for (const [i, f] of fallen.entries()) {
    const what = `${label}, картка ${i + 1} (${f.id})`;
    if (i > 0) await page.waitForTimeout(500); // другий тап одразу по тій самій «Далі» — подвійний, картку не гортає
    await expect(card, what).toBeVisible();
    await expect(page.locator('#profile-title'), what).toContainText(shown(lang, 'soldier', b.names[f.id]!.name));
    await expect(card.locator('.pf-call'), `${what}: позивний`).toContainText(shown(lang, 'callsign', b.names[f.id]!.callsign));
    await expectPortrait(page, '#profile-dialog', f.id, what);
    await expect(card.locator('.pf-cross'), what).toBeVisible();
    await expect(card.locator('.pf-cross'), what).toHaveText('✝');
    const filter = await card.locator('.bp > img').evaluate((i) => getComputedStyle(i).filter);
    expect(filter, `${what}: портрет сірий`).toContain('grayscale');
    await expectNoScroll(page, '#profile-dialog', what);
    for (const w of windows) {
      await resize(page, w);
      await expectPortrait(page, '#profile-dialog', f.id, `${what}, ${size(w)}`);
      await expectNoScroll(page, '#profile-dialog', `${what}, ${size(w)}`);
    }
    // вікно ролі й сюжетна картка чекають під картками
    await expect(page.locator('#role-dialog'), `${what}: вікно ролі чекає`).toBeHidden();
    await expect(page.locator('#story-card'), `${what}: сюжетна картка чекає`).toBeHidden();
    await expect(page.locator('#campaign-victory'), `${what}: екран перемоги чекає`).toBeHidden();
    await closers[HOW[i % HOW.length]!](page);
  }
  await expect(dialog(page), `${label}: картки скінчились`).toBeHidden();
}

// Бої, знайдені перебором сідів (усі — «норма», без «Позиції»): що в них відбувається — нижче літералом; розбіжність
// після зміни балансу показує, який бій шукати заново
const BATTLES: Record<string, { seed: number; hp: (number | undefined)[]; squad: string }> = {
  звичайний: { seed: 40, hp: [], squad: 's1:0h s2:0h s3:2' },
  рівність: { seed: 4, hp: [], squad: 's1:0 s2:1h s3:1' },
  поранений: { seed: 1, hp: [3], squad: 's1:0† s2:2h s3:0†' },
  загиблий: { seed: 60, hp: [3], squad: 's1:0† s2:2† s3:1' },
  порядок: { seed: 5, hp: [4, 4, 4], squad: 's1:1† s2:0† s3:1h' },
};
const NG = { seed: 6, hp: [3, 3, 3], squad: 's1:0† s2:0† s3:2h' };
const signature = (r: Outcome): string => r.squad.map((f) => `${f.id}:${f.kills}${f.dead ? '†' : ''}${f.hurt ? 'h' : ''}`).join(' ');
const battle = (key: string): Battle => {
  const spec = BATTLES[key]!;
  const b = battleSave(spec.seed, spec.hp);
  expect(signature(b.result), `бій «${key}» (сід ${spec.seed})`).toBe(spec.squad);
  return b;
};

// EARS 6: кожен випадок — у високому вікні й у низькому (найкращий — у ряду бюстів)
test.describe(`п78.6: найкращий у бою — ${size(WINDOWS[0])} і ${size(WINDOWS[5])}`, () => {
  test.use(use(WINDOWS[0]));
  for (const key of Object.keys(BATTLES)) {
    test(`бій «${key}»`, async ({ page }) => {
      const errors = watchErrors(page);
      const b = battle(key);
      await battlePage(page, 'uk', b);
      for (const w of [WINDOWS[0], WINDOWS[5]]) {
        await resize(page, w);
        await expectBest(page, 'uk', b, `${size(w)}, «${key}»`);
      }
      await leaveBattle(page, true);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  }
});

test.describe(`п78.6: без убивств і без загиблих — ${size(WINDOWS[1])}`, () => {
  test.use(use(WINDOWS[1]));
  test('евакуація першим ходом: блоку найкращого й карток пам’яті немає', async ({ page }) => {
    const errors = watchErrors(page);
    const b = battleSave(40);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGame(page, 'uk', b.save);
    await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), b.probe);
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#battle')).toBeVisible();
    for (let i = 0; i < 3 && !(await page.locator('#bresult .banner').isVisible()); i++) {
      await page.locator('#bsquad [data-unit]:not([disabled])').first().tap();
      await page.locator('#btn-evac').tap();
      // останнього — через підтвердження «Евакуювати останнього?»
      const last = page.getByRole('button', { name: 'Евакуювати', exact: true });
      if (await last.isVisible()) await last.tap();
    }
    await expect(page.locator('#bresult .banner')).toBeVisible();
    await expect(page.locator('#bresult .rbest')).toHaveCount(0);
    await expect(page.locator('#bresult .rb-bust')).toHaveCount(3);
    await page.locator('#btn-close').tap();
    await expect(dialog(page)).toBeHidden();
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// EARS 8, 9, 11 — шість вікон і три мови: поранений найкращий, двоє загиблих, звання; «Повернутись» видна, картки
// пам'яті — по черзі без прокрутки, потім вікно ролі, потім сюжетна картка «перша втрата»
test.describe(`п78.6: після бою — шість вікон`, () => {
  test.use(use(WINDOWS[0]));
  for (const lang of LANGS) {
    test(`«Повернутись», картки пам’яті, підвищення, «перша втрата» — ${lang}`, async ({ page }) => {
      const errors = watchErrors(page);
      const b = battle('поранений');
      expect(
        b.result.squad.some((f) => f.promoted && !f.dead),
        'є підвищений уцілілий'
      ).toBe(true);
      await battlePage(page, lang, b, 'on');
      for (const w of WINDOWS) {
        await resize(page, w);
        await expectBest(page, lang, b, `${size(w)}, ${lang}`);
      }
      await resize(page, WINDOWS[0]);
      await page.locator('#btn-close').tap();
      await expectMemorials(page, lang, b, lang, WINDOWS);
      const role = page.locator('#role-dialog');
      await expect(role, `${lang}: після карток — вікно ролі`).toBeVisible();
      await expect(page.locator('#story-card'), `${lang}: сюжетна картка чекає вікна ролі`).toBeHidden();
      for (let i = 0; i < 6 && (await role.isVisible()); i++) await role.locator('.role-pick').first().tap();
      await expect(page.locator('#story-card'), `${lang}: «перша втрата»`).toHaveAttribute('data-card', 'first-death');
      await expect(page.locator('#story-card')).toBeVisible();
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  }
});

// Порядок вікон без вікна підвищення й сюжетних карток; «Нова гра+»
test.describe(`п78.6: картки пам’яті без сюжетних карток і в «Новій грі+» — ${size(WINDOWS[0])}`, () => {
  test.use(use(WINDOWS[0]));

  test('сюжетні картки вимкнено: картки пам’яті є, «перша втрата» — ні', async ({ page }) => {
    const errors = watchErrors(page);
    const b = battle('порядок');
    await battlePage(page, 'uk', b, 'off');
    await page.locator('#btn-close').tap();
    await expectMemorials(page, 'uk', b, 'без сюжетних');
    const role = page.locator('#role-dialog');
    for (let i = 0; i < 6 && (await role.isVisible()); i++) await role.locator('.role-pick').first().tap();
    await expect(page.locator('#story-card')).toBeHidden();
    expect(errors, errors.join(' | ')).toEqual([]);
  });

  test('«Нова гра+»: картки пам’яті є, а «перша втрата» вже показана попередній партії', async ({ page }) => {
    const errors = watchErrors(page);
    // щабель і показані картки — як у createNewGamePlus
    const b = battleSave(NG.seed, NG.hp, (p) => {
      p.campaign.ngPlus = 1;
      p.story.seen = [...new Set([...p.story.seen, ...NG_SEEN_CARDS])];
    });
    expect(signature(b.result), `бій «Нової гри+» (сід ${NG.seed})`).toBe(NG.squad);
    await battlePage(page, 'uk', b, 'on');
    await page.locator('#btn-close').tap();
    await expectMemorials(page, 'uk', b, '«Нова гра+»');
    const role = page.locator('#role-dialog');
    for (let i = 0; i < 6 && (await role.isVisible()); i++) await role.locator('.role-pick').first().tap();
    await expect(page.locator('#story-card'), '«перша втрата» в НГ+ не повторюється').toBeHidden();
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// EARS 9: перемога в Брамі з загиблими (партія сценарію «Перед Брамою») — картки пам'яті раніше за екран перемоги кампанії
function gateBattle(): Battle {
  const p = scenarioParty('gate');
  seeAll(p);
  const text = save(p);
  const m = new CoreMirror(0, 'норма', deserializeParty(text));
  const mission = m.launchGate();
  const squad = mission.state.units.filter((u) => u.side === 'player' && u.id.startsWith('s')).map((u) => u.id);
  const names = Object.fromEntries(
    m.party.roster.soldiers.map((s) => [s.id, { name: s.name, callsign: m.party.roster.careers[s.id]!.callsign }])
  );
  const result = fight(m.party, mission, squad);
  expect(result.outcome, 'бій Брами').toBe('перемога');
  expect(fallenOf(result).length, 'у Брамі є загиблі').toBeGreaterThan(1);
  return { save: text, probe: '', result, names };
}

test.describe(`п78.6: перемога кампанії — ${size(WINDOWS[0])}`, () => {
  test.use(use(WINDOWS[0]));
  test('п’ятеро, німецькою: вікно результату в шести вікнах; картки пам’яті — раніше за екран перемоги', async ({ page }) => {
    test.slow();
    const errors = watchErrors(page);
    const b = gateBattle();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await openGame(page, 'de', b.save);
    await page.locator('#btn-gate').evaluate((e) => (e as HTMLButtonElement).click());
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#battle')).toBeVisible();
    await page.locator('#btn-auto-battle').tap();
    await finishAuto(page);
    await expect(page.locator('#campaign-victory'), 'поки вікно результату — екрана перемоги немає').toBeHidden();
    expect(b.result.squad, 'найбільший загін').toHaveLength(5);
    for (const w of WINDOWS) {
      await resize(page, w);
      await expectBest(page, 'de', b, `Брама, ${size(w)}`);
    }
    await resize(page, WINDOWS[0]);
    await page.locator('#btn-close').tap();
    await expectMemorials(page, 'de', b, 'Брама');
    const role = page.locator('#role-dialog');
    for (let i = 0; i < 12 && (await role.isVisible()); i++) await role.locator('.role-pick').first().tap();
    await expect(page.locator('#campaign-victory'), 'після вікон — екран перемоги').toBeVisible();
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// #1281, EARS 8: найдовший заголовок — програний штурм бази німецькою — разом із блоком найкращого (загиблого)
function assaultBattle(): Battle {
  const p = scenarioParty('assault');
  seeAll(p);
  // двоє боєготових з 5 HP, решта — у лікарні: загін гине весь, але найкращий забирає кількох ворогів
  p.roster.hospital = Object.fromEntries(p.roster.soldiers.slice(2).map((s) => [s.id, 40]));
  for (const s of p.roster.soldiers) s.hp = Math.min(s.hp, 5);
  const text = save(p);
  const m = new CoreMirror(0, 'норма', deserializeParty(text));
  const mission = m.launchAssault();
  const squad = mission.state.units.filter((u) => u.side === 'player' && u.id.startsWith('s')).map((u) => u.id);
  const names = Object.fromEntries(
    m.party.roster.soldiers.map((s) => [s.id, { name: s.name, callsign: m.party.roster.careers[s.id]!.callsign }])
  );
  const result = fight(m.party, mission, squad);
  expect(result.outcome, 'штурм програно').toBe('поразка');
  expect(bestOf(result), 'найкращий є').not.toBeNull();
  return { save: text, probe: '', result, names };
}

test.describe(`п78.6: програний штурм — ${size(WINDOWS[0])}`, () => {
  test.use(use(WINDOWS[0]));
  test('найдовший заголовок німецькою: «Повернутись» видна без прокрутки в шести вікнах', async ({ page }) => {
    const errors = watchErrors(page);
    const b = assaultBattle();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await openGame(page, 'de', b.save);
    await page.locator('#btn-tick').evaluate((e) => (e as HTMLButtonElement).click()); // штурм починається з рухом часу
    await expect(page.locator('#battle')).toBeVisible();
    await page.locator('#btn-auto-battle').tap();
    await finishAuto(page);
    await expect(page.locator('#bresult .banner')).toContainText('STURM NICHT ABGEWEHRT');
    for (const w of WINDOWS) {
      await resize(page, w);
      await expectBest(page, 'de', b, `штурм, ${size(w)}`);
    }
    expect(errors, errors.join(' | ')).toEqual([]);
  });
});

// --- запасний вигляд (EARS 13) ---

const BIG = /\/op-[mf]\d\d(-[\w-]+)?\.webp$/;
const SHEETS = /\/portraits(-ops)?(-[\w-]+)?\.(png|webp)$/;

for (const [name, sheets] of [
  ['великі файли', false],
  ['великі файли й аркуші', true],
] as const) {
  test.describe(`п78.6: запасний вигляд — ${name}`, () => {
    test.use(use(WINDOWS[0]));
    test(`профіль, найм, підвищення, результат і картка пам’яті працюють — без: ${name}`, async ({ page }) => {
      // лише винятки сторінки: помилки мережі в консолі тут очікувані
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const cut = { big: 0, sheets: 0 };
      await page.route(BIG, (r) => (cut.big++, r.abort()));
      if (sheets) await page.route(SHEETS, (r) => (cut.sheets++, r.abort()));
      // малий бюст `.pt` з клітинкою; без аркуша його фон порожній і видно шолом кодом під ним
      const expectFallback = async (root: string, label: string): Promise<void> => {
        const pt = page.locator(`${root} .bp > .pt`);
        await expect(pt, `${label}: малий бюст замість великого`).toBeVisible();
        await expect(page.locator(`${root} .bp > img`)).toHaveCount(0);
        await expect(pt.locator(':scope > svg'), `${label}: шолом під бюстом`).toBeVisible();
        await expect(pt.locator(':scope > i')).toHaveCount(1);
      };
      const b = battle('поранений');
      await battlePage(page, 'uk', b, 'off');
      await expect(page.locator('#bresult .rbest')).toBeVisible();
      await expectFallback('#bresult', 'вікно результату');
      await page.locator('#btn-close').tap();
      await expect(page.locator('#profile-dialog .pf-dead')).toBeVisible();
      await expectFallback('#profile-dialog', 'картка пам’яті');
      await page.locator('#btn-profile-close').tap();
      await page.waitForTimeout(500);
      await page.locator('#btn-profile-close').tap();
      await expect(page.locator('#role-dialog')).toBeVisible();
      await expectFallback('#role-dialog', 'вікно підвищення');
      const role = page.locator('#role-dialog');
      for (let i = 0; i < 6 && (await role.isVisible()); i++) await role.locator('.role-pick').first().tap();
      await openRoster(page);
      await page.locator('#roster .s-face').filter({ visible: true }).tap();
      await expectFallback('#profile-dialog', 'профіль');
      await page.locator('#btn-profile-close').tap();
      await page.locator('#btn-hire').tap();
      await expectFallback('#profile-dialog', 'картка найму');
      const rows = page.locator('#roster .soldier');
      const count = await rows.count();
      await page.locator('#btn-recruit').tap();
      await expect(rows).toHaveCount(count + 1);
      expect(cut.big, 'великі файли перехоплено').toBeGreaterThan(0);
      if (sheets) expect(cut.sheets, 'аркуші перехоплено').toBeGreaterThan(0);
      expect(errors, errors.join(' | ')).toEqual([]);
    });
  });
}
