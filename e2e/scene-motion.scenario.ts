// e2e/scene-motion.scenario.ts — п72.4 (Т.688, ADR-0339): гейти руху картин у справжньому браузері. Критерії ADR-0339:
// (1) картка сюжету, брифінг і екран кінця з картиною — поява раз на відкриття вікна, далі наїзд і ефекти картини, дія в
// брифінгу не починає їх заново; (2) за системного «менше руху» й вимкненої «Анімації» картина нерухома, без шарів;
// (3) мініатюри нерухомі; (4) розміри картин — як на `main` до фази (таблиця ADR-0339; брифінг — ADR-0353), прокрутка від руху не з'являється;
// (5) рух — лише transform і opacity, без записів у DOM на кадр. Увімкнений і вимкнений тумблер на картці старту — ще й у
// «п27.3» (acceptance); картини без мережі — e2e/pwa.scenario.ts.
// Партії готує ядро в Node і кладе в слот 1; сторінка — «Продовжити». Розміри — літералами (зміна валить гейт).
import { expect, test, type Page } from '@playwright/test';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { closeZone } from './loadout';

type Lang = 'uk' | 'en' | 'de';
const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const THEMES = ['neon', 'dawn', 'brass'] as const;

// Шари картини з таблиці ADR-0339 (перелік звіряє юніт-тест scene-motion.test.ts)
const LAYERS = ['glow', 'beat', 'fog', 'embers', 'sparks', 'rain', 'flash'] as const;

type Size = readonly [w: number, h: number];
// Вікна й розміри картин — таблиця ADR-0339 «Де й якого розміру гравець бачить картину» (вимір на `main` `bb68ba9`);
// null — екран кінця картини тут не показує. `card` і `dialog` — висота картки старту й вікна брифінгу, `cards` —
// прокрутка карток бійців у брифінгу: знято тим самим станом (uk) на збірці `bb68ba9`, до фази.
// ADR-0353 (п75.4): вікно брифінгу щільніше й на широких екранах ширше на 100 px — `brief`, `dialog` і `cards` зняті наново:
// картина ширша (висота та сама), прокрутка карток не більша, ніж до фази.
// ADR-0354: одна картка бійця каруселлю — `dialog` і `cards` зняті ще раз (вікно до 18 px вище, прокрутка менша всюди).
// ADR-0356 (п76.2): фігура бійця із зонами — `dialog` і `cards` зняті ще раз (межа прокрутки на 568 × 320 — 103).
// ADR-0365 п. 16 (п81.4): телефон боком — вікно на 16 px вище (поля тла 8 + 8 px), картка гортається на 26 px менше.
// ADR-0366 п. 19 (п82.3): 320 × 568 — відступи вікна менші на 30 px, місце для третього ряду пояса; прокрутки, як і було, немає.
const WINDOWS: readonly {
  width: number;
  height: number;
  touch: boolean;
  mobile: boolean;
  story: Size;
  brief: Size;
  end: Size | null;
  card: number;
  dialog: number;
  cards: number;
}[] = (
  [
    [320, 568, true, true, [258, 145], [294, 120], null, 411, 501, 0],
    [375, 667, true, true, [313, 176], [325, 120], [335, 104], 441, 577, 0],
    [440, 956, true, true, [378, 213], [390, 120], [400, 300], 459, 637, 0],
    [568, 320, true, true, [223, 125], [498, 64], null, 218, 304, 75],
    [956, 440, true, true, [251, 141], [618, 64], null, 257, 401, 0],
    [834, 1194, true, false, [430, 242], [618, 120], [534, 300], 488, 674, 0],
    [1366, 768, false, false, [430, 242], [618, 120], [534, 300], 483, 665, 0],
  ] as const
).map(([width, height, touch, mobile, story, brief, end, card, dialog, cards]) => ({
  width,
  height,
  touch,
  mobile,
  story,
  brief,
  end,
  card,
  dialog,
  cards,
}));

let base = '';
let brief = ''; // інцидент «порятунок» у районі (брифінг зі сценою) і легка броня на складі (дія, що перемальовує вікно)
let won = '';
let lost = '';
test.beforeAll(() => {
  base = serializeParty(createParty(42, 'норма'));

  const p: Party = deserializeParty(base);
  let pos = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') pos = { x, y };
  const inc = p.campaign.incidents;
  inc.list = [
    {
      id: 'incident' + inc.nextId,
      type: 'порятунок',
      region: 'west',
      pos,
      spawnedAt: p.geo.minute,
      expiresAt: p.geo.minute + INCIDENT_WINDOW_MINUTES,
    },
  ];
  inc.nextId += 1;
  p.workshop.store['light-armor'] = 2;
  brief = serializeParty(p);

  const v = deserializeParty(base);
  v.campaign.status = 'перемога';
  won = serializeParty(v);

  const d = deserializeParty(base);
  Object.assign(d.campaign, { status: 'поразка', threat: 100, defeatDay: 1 });
  lost = serializeParty(d);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

function ui(page: Page, touch: boolean) {
  const tap = (sel: string) => (touch ? page.locator(sel).first().tap() : page.locator(sel).first().click());
  // Свіжа сторінка з партією в слоті 1 (сховище очищене — «Продовжити» бере саме її)
  const open = async (save: string, { lang = 'uk' as Lang, theme = 'neon', story = false } = {}): Promise<void> => {
    await page.goto(`./?lang=${lang}`);
    await page.evaluate(
      ([s, th, cards]) => {
        localStorage.clear();
        localStorage.setItem('rubezh.settings.tutorial', 'off');
        localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
        localStorage.setItem('rubezh.settings.story', cards);
        localStorage.setItem('rubezh.settings.sound', '0');
        localStorage.setItem('rubezh.settings.theme', th);
        localStorage.setItem('rubezh.save.1', s);
      },
      [save, theme, story ? 'on' : 'off'] as const
    );
    await page.reload();
    const help = page.locator('#btn-help-close');
    if (await help.isVisible()) await tap('#btn-help-close');
    await tap('#btn-start-continue');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  };
  // Тактична вкладка з «Операціями» є лише там, де панель під мапою не вміщається поруч
  const mapTab = async (): Promise<void> => {
    if (await page.locator('#geo-tab-map').isVisible()) await tap('#geo-tab-map');
  };
  return { tap, open, mapTab };
}

// Стан картини: розмір рамки, прокрутка вікна, поява й цикли, шари.
function look(page: Page, frame: string, root: string) {
  return page.evaluate(
    ([f, r]) => {
      const box = document.querySelector<HTMLElement>(f)!;
      const lv = box.querySelector<HTMLElement>(':scope > .lv')!;
      const win = document.querySelector<HTMLElement>(r)!;
      const rect = box.getBoundingClientRect();
      const anims = lv.getAnimations({ subtree: true }) as CSSAnimation[];
      const props = anims.flatMap((a) =>
        (a.effect as KeyframeEffect)
          .getKeyframes()
          .flatMap((k) => Object.keys(k))
          .filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))
      );
      return {
        rect: [rect.x, rect.y, rect.width, rect.height].map(Math.round),
        scroll: [win.scrollWidth - win.clientWidth, win.scrollHeight - win.clientHeight],
        appear: getComputedStyle(lv).animationName,
        drift: getComputedStyle(lv.querySelector('.lv-pan')!).animationName,
        running: anims.map((a) => a.animationName).sort(),
        paused: anims.filter((a) => a.playState !== 'running').map((a) => a.animationName),
        props: [...new Set(props)].sort(),
        layers: [...lv.querySelectorAll<HTMLElement>('i')].map((i) => ({
          cls: i.className,
          // видно: є в розкладці, не сховано visibility і має розмір (прозорість блимає анімацією — її не звіряти)
          shown: i.getClientRects().length > 0 && getComputedStyle(i).visibility === 'visible' && i.offsetWidth > 0 && i.offsetHeight > 0,
          moving: i.getAnimations().length,
        })),
      };
    },
    [frame, root] as const
  );
}

// Наїзд на крайніх точках циклу: картина збільшується, рамка й прокрутка — ні.
function atPeak(page: Page, frame: string, root: string) {
  return page.evaluate(
    ([f, r]) => {
      const box = document.querySelector<HTMLElement>(f)!;
      const win = document.querySelector<HTMLElement>(r)!;
      const drift = box.querySelector('.lv-pan')!.getAnimations()[0]!;
      const sample = (t: number) => {
        drift.pause();
        drift.currentTime = t;
        const b = box.getBoundingClientRect();
        return {
          img: box.querySelector('img')!.getBoundingClientRect().width,
          rect: [b.x, b.y, b.width, b.height].map(Math.round),
          scroll: [win.scrollWidth - win.clientWidth, win.scrollHeight - win.clientHeight],
        };
      };
      const out = [sample(0), sample(15_999)];
      drift.play();
      return out;
    },
    [frame, root] as const
  );
}

const fileLoaded = async (page: Page, frame: string, label: string): Promise<void> => {
  await expect
    .poll(() => page.locator(`${frame} img`).evaluate((i) => (i as HTMLImageElement).naturalWidth), { message: `${label}: файл картини` })
    .toBe(688);
};

const near = (got: readonly number[], want: Size, label: string): void => {
  for (const [i, v] of want.entries()) expect(Math.abs(got[i + 2]! - v), `${label}: ${got.slice(2)} проти ${want}`).toBeLessThanOrEqual(1);
};

// Записи в DOM картини за 200 мс руху (EARS 5: без циклу JS на кадр).
function domWrites(page: Page, frame: string): Promise<number> {
  return page.locator(frame).evaluate(async (box) => {
    let n = 0;
    const o = new MutationObserver((m) => (n += m.length));
    o.observe(box, { subtree: true, childList: true, attributes: true, characterData: true });
    await new Promise((r) => setTimeout(r, 200));
    o.disconnect();
    return n;
  });
}

async function checkStill(page: Page, frame: string, root: string, label: string): Promise<Awaited<ReturnType<typeof look>>> {
  const still = await look(page, frame, root);
  expect([still.appear, still.drift, still.running], `${label}: без появи й циклів`).toEqual(['none', 'none', []]);
  expect(
    still.layers.filter((l) => l.shown),
    `${label}: без шарів`
  ).toEqual([]);
  return still;
}

// Тумблер «Анімація» (settings.ts) — той самий, що у вікні «Налаштування»; вікно з картиною лишається відкритим
const toggleAnim = (page: Page): Promise<void> => page.evaluate(() => document.getElementById('settings-ambient')!.click());

// Картина рухається: поява й наїзд, шари таблиці видно й вони рухаються, лише transform і opacity; за «менше руху» й
// вимкненої «Анімації» стоїть, а рамка й прокрутка вікна ті самі.
async function checkPicture(page: Page, frame: string, root: string, label: string, size: Size, layers: readonly string[]): Promise<void> {
  await fileLoaded(page, frame, label);
  const on = await look(page, frame, root);
  expect(on.appear, `${label}: поява`).toBe('lv-in');
  expect(on.drift, `${label}: наїзд`).toBe('lv-drift');
  expect(on.running, `${label}: цикли`).toContain('lv-drift');
  expect(on.paused, `${label}: анімації на паузі чи скінчені`).toEqual([]);
  expect(on.props, `${label}: рух — лише transform і opacity`).toEqual(expect.arrayContaining(['transform']));
  expect(
    on.props.filter((p) => p !== 'transform' && p !== 'opacity'),
    `${label}: інші властивості в кадрах`
  ).toEqual([]);
  expect(
    on.layers.map((l) => l.cls.replace('lv-light ', '')),
    `${label}: ефекти цієї картини за таблицею`
  ).toEqual(layers.map((l) => 'lv-' + l));
  for (const l of on.layers) expect([l.shown, l.moving], `${label}: шар «${l.cls}» видно й рухається`).toEqual([true, 1]);
  near(on.rect, size, label);
  expect(await domWrites(page, frame), `${label}: записів у DOM під час руху`).toBe(0);

  const [start, peak] = await atPeak(page, frame, root);
  expect(peak!.img, `${label}: наїзд збільшує картину`).toBeGreaterThan(start!.img * 1.05);
  expect([peak!.rect, peak!.scroll], `${label}: вікно не стрибає й не прокручується`).toEqual([start!.rect, start!.scroll]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await checkStill(page, frame, root, `${label}, «менше руху»`);
  expect([reduced.rect, reduced.scroll], `${label}: «менше руху» — розміри й прокрутка ті самі`).toEqual([on.rect, on.scroll]);
  await page.emulateMedia({ reducedMotion: null });

  await toggleAnim(page);
  const off = await checkStill(page, frame, root, `${label}, «Анімацію» вимкнено`);
  expect([off.rect, off.scroll], `${label}: «Анімацію» вимкнено — розміри й прокрутка ті самі`).toEqual([on.rect, on.scroll]);
  await toggleAnim(page);
  expect((await look(page, frame, root)).running, `${label}: «Анімацію» увімкнено — рух є`).toContain('lv-drift');
}

// Висота вікна — як до фази (±2 px на шрифт), і саме воно не прокручується
async function sameBox(page: Page, sel: string, height: number, label: string): Promise<void> {
  const m = await page.locator(sel).evaluate((e) => [e.getBoundingClientRect().height, e.scrollHeight - e.clientHeight]);
  expect(Math.abs(m[0]! - height), `${label}: висота ${m[0]} проти ${height}`).toBeLessThanOrEqual(2);
  expect(m[1], `${label}: прокрутка вікна`).toBeLessThanOrEqual(1);
}

for (const [wi, win] of WINDOWS.entries()) {
  test.describe(`п72.4: рух картин — ${win.width} × ${win.height}`, () => {
    test.use({
      viewport: { width: win.width, height: win.height },
      hasTouch: win.touch,
      isMobile: win.mobile,
      actionTimeout: 15_000,
    });

    for (const [li, lang] of LANGS.entries()) {
      const theme = THEMES[(wi + li) % THEMES.length]!; // кожна мова й кожне вікно бачать усі три теми

      test(`картка сюжету, брифінг і екрани кінця — ${lang}, ${theme}`, async ({ page }) => {
        const errors = watchErrors(page);
        const label = `${win.width} × ${win.height}, ${lang}`;
        const { tap, open, mapTab } = ui(page, win.touch);
        const view = { lang, theme };

        await open(base, { ...view, story: true });
        await expect(page.locator('#story-card')).toBeVisible();
        await checkPicture(page, '#story-card .story-scene', '#story-card', `${label}, картка сюжету`, win.story, ['glow', 'flash']);
        if (lang === 'uk') await sameBox(page, '#story-card .story-box', win.card, `${label}, картка сюжету`);

        await open(brief, view);
        await mapTab();
        await tap('#ops button[id^="btn-incident-"]');
        await expect(page.locator('#loadout-dialog')).toBeVisible();
        await checkPicture(page, '#loadout-dialog .lo-scene', '#loadout-dialog', `${label}, брифінг`, win.brief, ['glow', 'rain']);
        if (lang === 'uk') {
          await sameBox(page, '#loadout-dialog .screen-dialog', win.dialog, `${label}, брифінг`);
          // прокручується саме перелік карток (вікно обмежене висотою екрана) — не більше, ніж до фази
          const cards = await page.locator('#loadout-dialog .lo-cards').evaluate((e) => e.scrollHeight - e.clientHeight);
          expect(Math.abs(cards - win.cards), `${label}: прокрутка карток бійців ${cards} проти ${win.cards}`).toBeLessThanOrEqual(2);
        }

        // п72.2 (EARS 1): дія в брифінгу перемальовує вікно — поява не повторюється, наїзд не починається заново
        const driftAt = () =>
          page.evaluate(() => {
            const lv = document.querySelector('#loadout-dialog .lo-scene > .lv')!;
            return {
              time: Number(lv.querySelector('.lv-pan')!.getAnimations()[0]!.currentTime),
              running: (lv.getAnimations({ subtree: true }) as CSSAnimation[]).map((a) => a.animationName),
            };
          });
        await expect.poll(async () => (await driftAt()).running, { message: `${label}: поява закінчилась` }).not.toContain('lv-in');
        const dialogWidth = () => page.locator('#loadout-dialog .screen-dialog').evaluate((e) => e.getBoundingClientRect().width);
        await tap('#loadout-dialog .lo-card.on .lo-zone[data-zone="armor"]'); // ADR-0356: броня — плитками своєї зони
        for (const [what, sel] of [
          ['броню', '.lo-sheet button[id^="btn-lo-a-"][id$="-light"][aria-pressed="false"]'],
          ['склад загону', '#loadout-dialog .lo-pick[aria-pressed="true"]'],
        ] as const) {
          if (sel.includes('lo-pick')) await closeZone(page, win.touch); // з відкритими плитками тап бюста лише закриває їх
          const before = await driftAt();
          const width = await dialogWidth();
          const changed = await page.locator(sel).first().getAttribute('id');
          await tap(sel);
          await expect(page.locator(`#${changed!}`), `${label}: вікно змінило ${what}`).not.toHaveAttribute(
            'aria-pressed',
            sel.includes('lo-pick') ? 'true' : 'false'
          );
          const after = await driftAt();
          expect(after.running, `${label}: змінити ${what} — поява не починається заново`).not.toContain('lv-in');
          expect(after.time, `${label}: змінити ${what} — наїзд іде далі`).toBeGreaterThan(before.time);
          expect(await dialogWidth(), `${label}: змінити ${what} — ширина вікна стала (ADR-0353)`).toBe(width);
        }

        for (const [save, id, what, layers] of [
          [won, 'campaign-victory', 'перемога', ['glow']],
          [lost, 'campaign-defeat', 'поразка', ['fog', 'flash']],
        ] as const) {
          await open(save, view);
          await expect(page.locator(`#${id}`)).toBeVisible();
          const frame = `#${id}-scene`;
          // рівно там, де за таблицею, — усіма трьома мовами
          await expect(page.locator(frame), `${label}, ${what}: картину видно`).toBeVisible({ visible: win.end !== null });
          if (win.end !== null) await checkPicture(page, frame, `#${id}`, `${label}, ${what}`, win.end, layers);
        }
        expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
      });
    }
  });
}

test.describe('п72.4: вимкнена «Анімація»', () => {
  test.use({ viewport: { width: 440, height: 956 }, hasTouch: true, isMobile: true, actionTimeout: 15_000 });

  test('з вимкненим тумблером картини нерухомі й після перезавантаження', async ({ page }) => {
    const errors = watchErrors(page);
    const { tap, open, mapTab } = ui(page, true);
    const still = async (frame: string, root: string, label: string): Promise<void> => {
      await fileLoaded(page, frame, label);
      const s = await look(page, frame, root);
      expect([s.appear, s.drift, s.running], `${label}: картина стоїть`).toEqual(['none', 'none', []]);
      expect(
        s.layers.filter((l) => l.shown),
        `${label}: без світла й погоди`
      ).toEqual([]);
    };
    // тумблер вимкнено до запуску гри: клас на <html> ставиться на старті (syncStartAnim, main.ts)
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.ambient', '0'));
    const keep = async (save: string, story: boolean): Promise<void> => {
      await open(save, { story });
      await expect(page.locator('html')).toHaveClass(/anim-off/);
    };
    await keep(base, true);
    await still('#story-card .story-scene', '#story-card', 'картка сюжету');
    await keep(brief, false);
    await mapTab();
    await tap('#ops button[id^="btn-incident-"]');
    await still('#loadout-dialog .lo-scene', '#loadout-dialog', 'брифінг');
    await keep(won, false);
    await still('#campaign-victory-scene', '#campaign-victory', 'перемога');
    await keep(lost, false);
    await still('#campaign-defeat-scene', '#campaign-defeat', 'поразка');
    expect(errors).toEqual([]);
  });
});

test.describe('п72.4: усі ефекти картин', () => {
  test.use({ viewport: { width: 440, height: 956 } });

  test('кожен шар таблиці рухається в браузері лише transform і opacity', async ({ page }) => {
    const errors = watchErrors(page);
    const { open } = ui(page, false);
    await open(base, { story: true });
    await expect(page.locator('#story-card')).toBeVisible();
    await fileLoaded(page, '#story-card .story-scene', 'картка сюжету');
    // усі сім шарів разом на одній картині: світло й «серцебиття» — у шарі наїзду, погода — поверх (як scene-motion.ts)
    await page.locator('#story-card .story-scene > .lv').evaluate((lv, layers) => {
      for (const i of lv.querySelectorAll('i')) i.remove();
      for (const l of layers) {
        const i = document.createElement('i');
        const light = l === 'glow' || l === 'beat';
        i.className = (light ? 'lv-light ' : '') + 'lv-' + l;
        (light ? lv.querySelector('.lv-pan')! : lv).append(i);
      }
    }, LAYERS);
    const s = await look(page, '#story-card .story-scene', '#story-card');
    expect(s.layers.map((l) => l.cls.replace('lv-light ', '')).sort()).toEqual(LAYERS.map((l) => 'lv-' + l).sort());
    for (const l of s.layers) expect([l.shown, l.moving], `шар «${l.cls}»`).toEqual([true, 1]);
    expect(s.props).toEqual(['opacity', 'transform']);
    expect(s.paused).toEqual([]);
    // ім'я кадрів шару — те саме, що клас; рожеві іскри йдуть кадрами теплих. Разова поява (0,7 с) тут уже могла скінчитись
    expect(s.running.filter((n) => n !== 'lv-in')).toEqual(
      ['lv-drift', ...LAYERS.map((l) => 'lv-' + (l === 'sparks' ? 'embers' : l))].sort()
    );
    expect(errors).toEqual([]);
  });
});

// EARS 3: мініатюри нерухомі — ні появи, ні циклів, ні рамки руху
for (const [width, height, touch, mobile] of [
  [375, 667, true, true],
  [834, 1194, true, false],
  [1366, 768, false, false],
] as const) {
  test.describe(`п72.4: мініатюри нерухомі — ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: mobile, actionTimeout: 15_000 });

    test('«Операції», «Мета», «Як грати», «Сценарії», смуга бою', async ({ page }) => {
      const errors = watchErrors(page);
      const { tap, open, mapTab } = ui(page, touch);
      const still = async (sel: string, label: string): Promise<void> => {
        await expect(page.locator(sel).first(), `${label}: мініатюра є`).toBeAttached();
        const moving = await page
          .locator(sel)
          .evaluateAll((els) =>
            els
              .filter(
                (e) =>
                  e.closest('.lv') !== null || e.getAnimations({ subtree: true }).length > 0 || getComputedStyle(e).animationName !== 'none'
              )
              .map((e) => e.outerHTML.slice(0, 120))
          );
        expect(moving, `${label}: рухається`).toEqual([]);
      };

      await page.goto('./');
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      if (await page.locator('#btn-help-close').isVisible()) await tap('#btn-help-close');
      await tap('#btn-start-scenarios');
      await still('.scenario-scene', '«Сценарії»');

      await open(brief);
      await still('.chain-pic', '«Мета»');
      await tap('#btn-help');
      await tap('#btn-help-tab-city');
      await still('.help-scene', '«Як грати»');
      await tap('#btn-help-close');
      await mapTab();
      await still('.op-thumb', '«Операції»');
      await tap('#ops button[id^="btn-incident-"]');
      await tap('#btn-deploy');
      await expect(page.locator('#battle')).toBeVisible();
      await still('.bctx-scene', 'смуга бою');
      expect(errors).toEqual([]);
    });
  });
}
