// scripts/device-shots.ts — знімки станів гри на шести вікнах дотику (Т.253, кандидат процесу 124, 239 (д)):
// вікна — ті самі, що TOUCH_WINDOWS у e2e/acceptance.scenario.ts (iPad Pro 11″, iPhone 17 Pro Max, 390 × 844 — портрет
// і альбом), контекст із дотиком. Для реліз-кроку і кроку вигляду: знімок кожного стану на кожному вікні до PR
// знайшов у Т.252 ваду, якої не ловив жоден гейт (фокус «Грати» прокручував «Як грати» донизу; ADR-0206).
// Поза npm test і test:e2e. Збірку піднімати окремо (docs/agents/common.md, «Крок вигляду»), наприклад:
//   npm run build && npx vite preview --port 4176 --strictPort
// Запуск із кореня клону:
//   E2E_CHROME=/шлях/до/chrome node scripts/run-ts.mjs scripts/device-shots.ts <адреса> <тека> [--windows 440x956,956x440]
//     [--tutorial | --no-tutorial] [--theme noon]   # тема кольору (Т.705), типово — чинна
// У теці — PNG «<ширина>x<висота>-<номер>-<стан>.png» і report.json; у stdout — рядки з вадами вікна:
// прокрутка вбік (scrollWidth більший за ширину вікна), верх вікна-оверлея, якого не досягти прокруткою, і оверлей,
// відкритий прокрученим (низ нижче виду — прокрутка, не вада; числа — у report.json).
// Сід партії — 42, як у scripts/measure-layout.ts; шрифт — як у e2e (DejaVu Sans, scripts/launch-chrome.ts).
// Т.261 (кандидати 244 (е), 245 (д)): картина бази («Вузол» на дотику до 1100 px, ширше — «Місто · База»), картки
// «Лабораторії» (місце 1), «Кузні» (місце 2), вільного місця і будівництва «Оборонного поста»; рядок вади — прокрутка
// всередині картки приміщення (ADR-0207, EARS 6) і картка не вся у виді (нижче за смугу вкладок чи вікно) — тоді
// знімок робиться після прокрутки картки до середини виду. Будівництво «Оборонного поста» лишається в партії: далі
// на знімках «Баланс» менший (300 → 120), а меню на вікнах зі смугою вкладок знімається на «Вузлі»; місія і бій — ті самі.
// Т.268 (ADR-0219): на вікнах без смуги вкладок (iPad в альбомі) — ще журнал, розгорнутий значком (log-open).
// Т.269 (кандидат 255 (д)): з --windows картки навчання вимкнено тумблером у localStorage до завантаження сторінки
// (на 1133 × 744 картка tut-geo накривала «+1 тік», і скрипт падав на тапі; з п28.2 — під шапкою, e2e п24.5 на цьому вікні, #644); --tutorial — увімкнути, --no-tutorial —
// вимкнути й на шести вікнах (тоді знімка battle-clean немає).
// п36.2 (Т.368, беклог 240 (а)): ще вікна «Збереження» (save), підвищення — роль (role) і спеціалізація (branch) зі
// сейву слоту 2, екрани перемоги (victory) і поразки (defeat) зі сейву слоту 3; слоти 1–3 браузера знімків
// перезаписуються.
// п73.6 (Т.697): у вікні підвищення обирається «Рунник» (знімок спеціалізацій — з його значками), бій — тією самою
// партією: ще зведений «Оберіг» із рамками цілей (battle-ward-aim) і бульбашка на собі (battle-ward). Спеціалізація —
// перша в переліку, «Бастіон», тож «поглинає 6» на цих знімках — не помилка.
// п78.6 (Т.751): наприкінці — великі портрети партією сіду 1: профіль (profile), картка найму (recruit), профіль зі
// спорядження (loadout-profile), «Найкращий у бою» (result-best) і картка пам'яті (memorial).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createParty, serializeParty } from '../src/core/save';
import { launchChrome } from './launch-chrome';

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('.ts')) + 1).filter((a) => a !== '--');
const winAt = args.indexOf('--windows');
const winArg = winAt >= 0 ? args[winAt + 1] : undefined;
const themeAt = args.indexOf('--theme');
const theme = themeAt >= 0 ? args[themeAt + 1] : undefined;
const [url, dir] = args.filter((a, i) => !a.startsWith('--') && (winAt < 0 || i !== winAt + 1) && (themeAt < 0 || i !== themeAt + 1));
if (!url || !dir) {
  console.error(
    'Використання: node scripts/run-ts.mjs scripts/device-shots.ts <адреса> <тека> [--windows WxH,…] [--tutorial | --no-tutorial] [--theme <тема>]'
  );
  process.exit(2);
}
// навчання: типово увімкнене на шести вікнах (знімки карток) і вимкнене з --windows (Т.269, 255 (д))
const tutorial = args.includes('--tutorial') || (!args.includes('--no-tutorial') && winArg === undefined);

// як TOUCH_WINDOWS у e2e: телефонам — isMobile, iPad — ні (Safari iPad подає себе десктопом)
const WINDOWS: readonly { width: number; height: number; isMobile: boolean }[] = [
  { width: 834, height: 1194, isMobile: false },
  { width: 1194, height: 834, isMobile: false },
  { width: 440, height: 956, isMobile: true },
  { width: 956, height: 440, isMobile: true },
  { width: 390, height: 844, isMobile: true },
  { width: 844, height: 390, isMobile: true },
];
const windows = winArg
  ? winArg.split(',').map((s) => {
      const [width, height] = s.split('x').map(Number);
      // розмір із WINDOWS — його isMobile; інший — телефон, коли бік менший за 900 × 500 (iPad 834 × 1194 — з WINDOWS)
      const known = WINDOWS.find((w) => w.width === width && w.height === height);
      return { width, height, isMobile: known ? known.isMobile : width < 900 || height < 500 };
    })
  : WINDOWS;

interface Shot {
  state: string;
  overflowX: number; // scrollWidth − ширина вікна, CSS px
  dialog?: { id: string; top: number; bottom: number; scrollTop: number }; // відкритий оверлей, CSS px від верху виду
  // відкрита картка приміщення: data-room, scrollHeight − clientHeight, верх і низ у виді, межа виду знизу (смуга вкладок
  // чи низ вікна), CSS px
  card?: { room: string; over: number; top: number; bottom: number; limit: number };
}

// відкритий оверлей — перший видимий із переліку; верх — прямокутник першого дочірнього вікна
const DIALOGS = [
  'help-screen',
  'settings-dialog',
  'new-game-dialog',
  'game-menu',
  'profile-dialog', // ADR-0358: над вікном спорядження, тож перед ним
  'loadout-dialog',
  'save-dialog',
  'role-dialog', // п36.2 (Т.368)
  'campaign-victory',
  'campaign-defeat',
  'tut-card',
];
const measure = (p: Page, state: string): Promise<Shot> =>
  p.evaluate(
    ({ state, ids }) => {
      const shot: Shot = { state, overflowX: document.documentElement.scrollWidth - innerWidth };
      for (const id of ids) {
        const d = document.getElementById(id);
        if (!d || d.classList.contains('hidden') || d.getBoundingClientRect().height === 0) continue;
        const box = (d.firstElementChild as HTMLElement | null) ?? d;
        const r = box.getBoundingClientRect();
        shot.dialog = { id, top: Math.round(r.top), bottom: Math.round(r.bottom), scrollTop: Math.round(d.scrollTop) };
        break;
      }
      const c = document.getElementById('bv-card');
      const cr = c?.getBoundingClientRect();
      if (c && cr && !c.classList.contains('hidden') && cr.height > 0) {
        const bar = document.getElementById('geo-tabs')?.getBoundingClientRect();
        // Т.268 (248 (а)): картка на весь екран (альбом телефона, position: fixed) — поверх смуги, межа — низ вікна
        const over = getComputedStyle(c).position === 'fixed';
        const limit = bar && bar.height > 0 && !over ? Math.min(innerHeight, bar.top) : innerHeight;
        shot.card = {
          room: c.dataset.room ?? 'place',
          over: Math.round(c.scrollHeight - c.clientHeight),
          top: Math.round(cr.top),
          bottom: Math.round(cr.bottom),
          limit: Math.round(limit),
        };
      }
      return shot;
    },
    { state, ids: DIALOGS }
  );

const clickIfVisible = async (p: Page, sel: string): Promise<boolean> => {
  const l = p.locator(sel).first();
  if (!(await l.isVisible())) return false;
  await l.click();
  return true;
};

mkdirSync(dir, { recursive: true });
const browser = await launchChrome();
const report: Record<string, Shot[]> = {};
const problems: string[] = [];
for (const win of windows) {
  const key = win.width + 'x' + win.height;
  const ctx = await browser.newContext({
    viewport: { width: win.width, height: win.height },
    hasTouch: true,
    isMobile: win.isMobile,
    deviceScaleFactor: 1,
    locale: 'uk-UA', // п55.7 (ADR-0301 п. 1): мова — за браузером; знімки — українською
  });
  // ключ — TUTORIAL_STORE_KEY у src/ui/tutorial.ts; 'off' — тумблер «Навчання» вимкнено (ADR-0204)
  if (!tutorial) await ctx.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
  // Т.282: сюжетні картки (п27.3) — вимкнено завжди: картка старту Куратора перехоплювала тапи, і скрипт падав на
  // вікнах після «Нової партії» (знімки карток сюжету — e2e «п27.3»)
  await ctx.addInitScript(() => localStorage.setItem('rubezh.settings.story', 'off'));
  if (theme) await ctx.addInitScript((t) => localStorage.setItem('rubezh.settings.theme', t), theme);
  const p = await ctx.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  const shots: Shot[] = [];
  let n = 0;
  const snap = async (state: string): Promise<void> => {
    await p.waitForTimeout(300);
    const s = await measure(p, state);
    shots.push(s);
    if (s.card && (s.card.top < 0 || s.card.bottom > s.card.limit + 1)) {
      problems.push(
        `${key} ${state}: картка «${s.card.room}» не вся у виді — ${s.card.top}…${s.card.bottom} px при межі ${s.card.limit} px`
      );
      await p.locator('#bv-card').evaluate((c) => c.scrollIntoView({ block: 'center' }));
      await p.waitForTimeout(200);
    }
    await p.screenshot({ path: join(dir, `${key}-${String(++n).padStart(2, '0')}-${state}.png`) });
    if (s.overflowX > 0) problems.push(`${key} ${state}: прокрутка вбік на ${s.overflowX} px`);
    // верх, недосяжний прокруткою (центрування зрізає вікно, вище за вид), — вада; прокрученим на відкритті — теж
    // (Т.252: фокус кнопки внизу прокручував вікно); стан «…-end» прокручено навмисно
    const d = s.dialog;
    if (d && d.top + d.scrollTop < 0)
      problems.push(`${key} ${state}: верх #${d.id} зрізано на ${-(d.top + d.scrollTop)} px — прокруткою не досягти`);
    if (d && d.scrollTop > 0 && !state.endsWith('-end'))
      problems.push(`${key} ${state}: #${d.id} відкрито прокрученим на ${d.scrollTop} px`);
    if (s.card && s.card.over > 1) problems.push(`${key} ${state}: прокрутка в картці «${s.card.room}» на ${s.card.over} px`);
  };

  await p.goto(url);
  await clickIfVisible(p, '#btn-help-close');
  await snap('start');
  // «Як грати» зі старту: кожна вкладка з верху, остання — ще й прокручена донизу
  await p.locator('#btn-start-help').click();
  for (const tab of ['basics', 'battle', 'growth', 'city']) {
    await p.locator('#btn-help-tab-' + tab).click();
    await snap('help-' + tab);
  }
  await p.locator('#help-screen').evaluate((d) => (d.scrollTop = d.scrollHeight));
  await snap('help-city-end');
  await p.locator('#btn-help-close').click();
  await p.locator('#btn-start-settings').click();
  await snap('settings');
  await p.locator('#settings-close').click();
  // нова партія сідом 42 (сід — у «Додатково», Т.218)
  await p.locator('#btn-start-new').click();
  // п34.4 (Т.353): знімок — до сіду: fill фокусує поле внизу і прокручує вікно (П4 ADR-0267 — хибна вада скрипта)
  await snap('new-game');
  await p.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await p.locator('#new-game-seed').fill('42');
  await p.locator('#btn-new-game-start').click();
  await snap('geo');
  // Т.268 (ADR-0219): дотик без смуги вкладок (iPad в альбомі) — журнал значком у заголовку «Геосцени»; п28.3 — і на
  // смузі вкладок (значок у шапці, журнал на весь екран); розгорнутий
  // Т.575 (ADR-0309 п. 1): журнал — значок у шапці (п39.3 — пункт «Журнал» у «Меню»)
  if (await clickIfVisible(p, '#btn-log')) {
    await snap('log-open');
    await p.locator('#btn-log-expand').click();
  }
  // геосцена на дотику до 1100 px — вкладки смуги (ADR-0203); ширше — одна сторінка
  for (const tab of ['squad', 'base', 'map']) if (await clickIfVisible(p, '#geo-tab-' + tab)) await snap('geo-' + tab); // п28.3: без «Журналу»
  // картина бази: вкладка «Вузол» (уже знято як geo-base) чи перемикач «Місто · База» на панелі мапи
  const tabbed = await clickIfVisible(p, '#geo-tab-base');
  if (tabbed || (await clickIfVisible(p, '#geo-view-base'))) {
    if (!tabbed) await snap('base');
    for (const [place, state] of [
      [0, 'base-lab'],
      [1, 'base-forge'],
    ] as const) {
      await clickIfVisible(p, '#btn-tut-ok'); // картка навчання «Кузні» (tut-forge) на вузьких вікнах накриває місця
      await p.locator('#bv-place-' + place).click();
      await snap(state);
      // п65.3 (ADR-0325), Т.636: «Кузня» — і вкладка «Перехоплювач»
      if (place === 1 && (await clickIfVisible(p, '#rc-fgrp-3'))) await snap('base-forge-fighter');
      await clickIfVisible(p, '#bv-close');
    }
    const free = p.locator('#base-view .bv-place.empty').first();
    if ((await free.count()) > 0) {
      await clickIfVisible(p, '#btn-tut-ok');
      await free.click();
      await snap('base-free');
      if (await clickIfVisible(p, '#bv-build-post:not([disabled])')) await snap('base-building');
      await clickIfVisible(p, '#bv-close');
    }
    await clickIfVisible(p, '#geo-view-city');
  } else problems.push(`${key}: ні вкладки «Вузол», ні перемикача «Місто · База» — знімків бази немає`);
  await p.locator('#btn-menu').click();
  await snap('menu');
  // п36.2 (Т.368, беклог 240 (а)): вікно «Збереження» з меню; партію сіду 42 — у слот 1, з нього — слот 2 для вікна
  // підвищення (сейв правиться в localStorage, як у e2e п16.4)
  await p.locator('#btn-menu-save').click();
  await snap('save');
  await p.locator('#btn-save-1').click();
  await p.locator('#btn-save-close').click();
  await p.evaluate(() => {
    const base = localStorage.getItem('rubezh.save.1')!;
    // сейв v1 (кар'єр немає, досвід — з kills, міграція п16.2): перший оперативник — «Сержант» без ролі й гілки
    const role = JSON.parse(base) as { version: number; state: { roster: { soldiers: { kills: number }[]; careers?: unknown } } };
    role.version = 1;
    delete role.state.roster.careers;
    role.state.roster.soldiers[0]!.kills = 5;
    localStorage.setItem('rubezh.save.2', JSON.stringify(role));
  });
  // вікно підвищення: спершу роль, потім спеціалізація (п22.3); далі місія й бій — цією партією (слот 2)
  const load = async (slot: number): Promise<void> => {
    await p.locator('#btn-menu').click();
    await p.locator('#btn-menu-save').click();
    await p.locator('#btn-load-' + slot).click();
  };
  await load(2);
  if (await p.locator('#role-dialog').isVisible()) {
    await snap('role');
    await p.locator('#btn-role-runesmith').click();
    if (await p.locator('#role-dialog').isVisible()) {
      await snap('branch');
      await p.locator('#role-dialog .role-pick').first().click();
    } else problems.push(`${key}: після вибору ролі вікна спеціалізації немає — знімка branch немає`);
  } else problems.push(`${key}: вікна підвищення немає — знімків role і branch немає`);
  // перша місія сіду: тіки до кнопки місії, вікно спорядження, бій
  await clickIfVisible(p, '#geo-tab-map'); // п28.2: старти — панель «Операції» під мапою (на смузі — вкладка «Мапа»)
  const m = p.locator('#ops button.mission').first();
  for (let i = 0; i < 200 && !(await m.isVisible()); i++) await p.locator('#btn-tick').click();
  if (await m.isVisible()) {
    await m.click();
    await snap('loadout');
    await clickIfVisible(p, '#btn-deploy');
    await p.waitForTimeout(700);
    await snap('battle'); // з першою карткою навчання «Вибір бійця» (ADR-0204), якщо навчання увімкнено
    if (await clickIfVisible(p, '#btn-tut-skip')) await snap('battle-clean'); // «Пропустити навчання» — поле без картки
    // п73.6: «Оберіг» рунника (перший боєць) — рамки цілей, далі два тапи по власній картці
    const card = p.locator('#bsquad .sq-card').first();
    await card.click();
    if (await clickIfVisible(p, '#btn-role:not([disabled])')) {
      await snap('battle-ward-aim');
      await card.click();
      await card.click();
      await p.waitForTimeout(700); // анімація появи бульбашки догоряє
      await snap('battle-ward');
    } else problems.push(`${key}: плитки «Оберіг» у бою немає — знімків battle-ward-* немає`);
  } else problems.push(`${key}: за 200 тіків (сід 42) кнопки місії немає — знімків бою немає`);
  // п36.2 (Т.368, беклог 240 (а)): екрани перемоги й поразки — сейвом зі слоту 3 у новій партії (поверх екрана
  // меню вже не відкрити, тож кожен — зі свіжого завантаження сторінки)
  for (const [status, state] of [
    ['перемога', 'victory'],
    ['поразка', 'defeat'],
  ] as const) {
    await p.evaluate((st) => {
      const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
        state: { campaign: { status: string; threat: number; defeatDay: number | null } };
      };
      d.state.campaign.status = st;
      // поразка в сейві — узгоджено (валідатор save.ts): загроза 100 і доба поразки
      if (st === 'поразка') Object.assign(d.state.campaign, { threat: 100, defeatDay: 1 });
      localStorage.setItem('rubezh.save.3', JSON.stringify(d));
    }, status);
    await p.goto(url);
    await clickIfVisible(p, '#btn-help-close');
    await p.locator('#btn-start-new').click();
    await p.locator('#btn-new-game-start').click();
    await load(3);
    const screen = p.locator(state === 'victory' ? '#campaign-victory' : '#campaign-defeat');
    if (await screen.isVisible()) await snap(state);
    else problems.push(`${key}: після завантаження сейву «${status}» екрана немає — знімка ${state} немає`);
  }
  // п78.6 (Т.751, ADR-0358): великі портрети — профіль із ростера, картка найму, профіль зі спорядження, «Найкращий у бою»
  // і картка пам'яті. Партія сіду 1: перший боєць із 3 HP — бій «Авто» дає пораненого найкращого й двох загиблих (той самий,
  // що в e2e/phase78.scenario.ts).
  {
    const party = createParty(1, 'норма');
    party.roster.soldiers[0]!.hp = 3;
    for (const x of party.roster.soldiers) party.roster.careers[x.id]!.xp = 1;
    await p.evaluate(
      (data) => {
        for (const k of Object.keys(localStorage)) if (k.startsWith('rubezh.save.')) localStorage.removeItem(k);
        localStorage.setItem('rubezh.settings.tutorial', 'off'); // картка навчання накрила б кнопки бою
        localStorage.setItem('rubezh.save.1', data);
      },
      serializeParty(party, '')
    );
    await p.goto(url);
    await clickIfVisible(p, '#btn-help-close');
    await p.locator('#btn-start-continue').click();
    await clickIfVisible(p, '#geo-tab-squad');
    // ADR-0364: бюст сітки обирає бійця, профіль — з бюста картки обраного
    await p.locator('#roster-grid > button').first().click();
    await p.locator('#roster .soldier:not([hidden]) .s-face').click();
    await snap('profile');
    await p.locator('#btn-profile-close').click();
    await p.locator('#btn-hire').click();
    await snap('recruit');
    await p.locator('#btn-profile-close').click();
    await clickIfVisible(p, '#geo-tab-map');
    const go = p.locator('#ops button.mission').first();
    for (let i = 0; i < 200 && !(await go.isVisible()); i++) await p.locator('#btn-tick').click();
    await go.click();
    await p.locator('#loadout-dialog .lo-card.on .lo-face').click();
    await snap('loadout-profile');
    await p.locator('#btn-profile-close').click();
    await p.locator('#btn-deploy').click();
    // бій «Авто» на малому вікні — кадри дешевші (Т.750); знімки — у своєму розмірі
    await p.setViewportSize({ width: 260, height: 260 });
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.locator('#btn-auto-battle').click();
    await p.locator('#bresult .banner').waitFor({ state: 'attached', timeout: 600_000 });
    // банер видно, коли догорять анімації останньої дії, — уже в своєму розмірі вікна
    await p.setViewportSize({ width: win.width, height: win.height });
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await p.locator('#bresult .banner').waitFor({ timeout: 60_000 });
    await snap('result-best');
    await p.locator('#btn-close').click();
    if (await p.locator('#profile-dialog .pf-dead').isVisible()) await snap('memorial');
    else problems.push(`${key}: після бою сіду 1 картки пам'яті немає — знімка memorial немає`);
  }
  for (const e of errors) problems.push(`${key}: помилка сторінки — ${e}`);
  report[key] = shots;
  await ctx.close();
}
await browser.close();
writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 1) + '\n');
console.log(problems.length ? problems.join('\n') : 'вад вікон не знайдено');
console.log(`знімки і report.json — у ${dir}`);
