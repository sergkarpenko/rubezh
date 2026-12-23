// e2e/scene-motion.scenario.ts — п72.4 (Т.688, ADR-0339): гейти руху картин у справжньому браузері. Критерії ADR-0339:
// (1) картка сюжету, брифінг і екран кінця з картиною — поява раз на відкриття вікна, далі наїзд і ефекти картини, дія в
// брифінгу не починає їх заново; (2) за системного «менше руху» й вимкненої «Анімації» картина нерухома, без шарів;
// (3) мініатюри нерухомі; (4) розміри картин — як на `main` до фази (таблиця ADR-0339), прокрутка від руху не з'являється;
// (5) рух — лише transform і opacity, без записів у DOM на кадр. Увімкнений і вимкнений тумблер на картці старту — ще й у
// «п27.3» (acceptance); картини без мережі — e2e/pwa.scenario.ts.
// Партії готує ядро в Node і кладе в слот 1; сторінка — «Продовжити». Розміри — літералами (зміна валить гейт).
import { expect, test, type Page } from '@playwright/test';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';

type Lang = 'uk' | 'en' | 'de';
const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const THEMES = ['neon', 'dawn', 'brass'] as const;

// Шари картини з таблиці ADR-0339 (перелік звіряє юніт-тест scene-motion.test.ts)
const LAYERS = ['glow', 'beat', 'fog', 'embers', 'sparks', 'rain', 'flash'] as const;

type Size = readonly [w: number, h: number];
// Вікна й розміри картин — таблиця ADR-0339 «Де й якого розміру гравець бачить картину» (вимір на `main` `bb68ba9`);
// null — екран кінця картини тут не показує. Висота сцени кінця залежить від довжини тексту, тож звіряється для uk.
const WINDOWS: readonly { width: number; height: number; touch: boolean; mobile: boolean; story: Size; brief: Size; end: Size | null }[] = [
  { width: 320, height: 568, touch: true, mobile: true, story: [258, 145], brief: [250, 120], end: null },
  { width: 375, height: 667, touch: true, mobile: true, story: [313, 176], brief: [305, 120], end: [335, 104] },
  { width: 440, height: 956, touch: true, mobile: true, story: [378, 213], brief: [370, 120], end: [400, 300] },
  { width: 568, height: 320, touch: true, mobile: true, story: [223, 125], brief: [498, 64], end: null },
  { width: 956, height: 440, touch: true, mobile: true, story: [251, 141], brief: [518, 64], end: null },
  { width: 834, height: 1194, touch: true, mobile: false, story: [430, 242], brief: [518, 120], end: [534, 300] },
  { width: 1366, height: 768, touch: false, mobile: false, story: [430, 242], brief: [518, 120], end: [534, 300] },
];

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
        props: [...new Set(props)].sort(),
        layers: [...lv.querySelectorAll<HTMLElement>('i')].map((i) => ({
          cls: i.className,
          shown: getComputedStyle(i).display !== 'none',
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

// Картина рухається: поява й наїзд, кожен шар видно й рухається, лише transform і opacity; за «менше руху» стоїть, а
// рамка й прокрутка вікна ті самі.
async function checkPicture(page: Page, frame: string, root: string, label: string, size: Size | null): Promise<void> {
  await fileLoaded(page, frame, label);
  const on = await look(page, frame, root);
  expect(on.appear, `${label}: поява`).toBe('lv-in');
  expect(on.drift, `${label}: наїзд`).toBe('lv-drift');
  expect(on.running, `${label}: цикли`).toContain('lv-drift');
  expect(on.props, `${label}: рух — лише transform і opacity`).toEqual(expect.arrayContaining(['transform']));
  expect(
    on.props.filter((p) => p !== 'transform' && p !== 'opacity'),
    `${label}: інші властивості в кадрах`
  ).toEqual([]);
  expect(on.layers.length, `${label}: шари світла й погоди`).toBeGreaterThan(0);
  for (const l of on.layers) expect([l.shown, l.moving], `${label}: шар «${l.cls}» видно й рухається`).toEqual([true, 1]);
  if (size !== null) near(on.rect, size, label);

  const [start, peak] = await atPeak(page, frame, root);
  expect(peak!.img, `${label}: наїзд збільшує картину`).toBeGreaterThan(start!.img * 1.05);
  expect([peak!.rect, peak!.scroll], `${label}: вікно не стрибає й не прокручується`).toEqual([start!.rect, start!.scroll]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = await look(page, frame, root);
  expect([still.appear, still.drift, still.running], `${label}: «менше руху» — без появи й циклів`).toEqual(['none', 'none', []]);
  expect(
    still.layers.filter((l) => l.shown),
    `${label}: «менше руху» — без шарів`
  ).toEqual([]);
  expect([still.rect, still.scroll], `${label}: розміри й прокрутка — як без руху`).toEqual([on.rect, on.scroll]);
  await page.emulateMedia({ reducedMotion: null });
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
        await checkPicture(page, '#story-card .story-scene', '#story-card', `${label}, картка сюжету`, win.story);

        await open(brief, view);
        await mapTab();
        await tap('#ops button[id^="btn-incident-"]');
        await expect(page.locator('#loadout-dialog')).toBeVisible();
        await checkPicture(page, '#loadout-dialog .lo-scene', '#loadout-dialog', `${label}, брифінг`, win.brief);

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
        for (const [what, sel] of [
          ['броню', '#loadout-dialog button[id^="btn-lo-a-"][id$="-light"][aria-pressed="false"]'],
          ['склад загону', '#loadout-dialog .lo-pick[aria-pressed="true"]'],
        ] as const) {
          const before = await driftAt();
          const changed = await page.locator(sel).first().getAttribute('id');
          await tap(sel);
          await expect(page.locator(`#${changed!}`), `${label}: вікно змінило ${what}`).not.toHaveAttribute(
            'aria-pressed',
            sel.includes('lo-pick') ? 'true' : 'false'
          );
          const after = await driftAt();
          expect(after.running, `${label}: змінити ${what} — поява не починається заново`).not.toContain('lv-in');
          expect(after.time, `${label}: змінити ${what} — наїзд іде далі`).toBeGreaterThanOrEqual(before.time);
        }

        for (const [save, id, what] of [
          [won, 'campaign-victory', 'перемога'],
          [lost, 'campaign-defeat', 'поразка'],
        ] as const) {
          await open(save, view);
          await expect(page.locator(`#${id}`)).toBeVisible();
          const frame = `#${id}-scene`;
          const shown = await page.locator(frame).isVisible();
          // uk — рівно там, де за таблицею; en і de довші — картини може забракнути місця (#1174)
          if (lang === 'uk') expect(shown, `${label}, ${what}: картину видно`).toBe(win.end !== null);
          else if (win.end === null) expect(shown, `${label}, ${what}: картини тут не передбачено`).toBe(false);
          if (!shown) continue;
          await checkPicture(page, frame, `#${id}`, `${label}, ${what}`, lang === 'uk' ? win.end : null);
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

  test('кожен шар таблиці рухається в браузері лише transform і opacity; кадр не пише в DOM', async ({ page }) => {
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
    expect(s.running).toEqual(
      // ім'я кадрів шару — те саме, що клас; рожеві іскри йдуть кадрами теплих
      ['lv-in', 'lv-drift', ...LAYERS.map((l) => 'lv-' + (l === 'sparks' ? 'embers' : l))].sort()
    );
    // EARS 5: без циклу JS — за пів секунди руху картина не отримує жодної зміни в DOM
    const writes = await page.locator('#story-card .story-scene').evaluate(async (box) => {
      let n = 0;
      const o = new MutationObserver((m) => (n += m.length));
      o.observe(box, { subtree: true, childList: true, attributes: true, characterData: true });
      await new Promise((r) => setTimeout(r, 500));
      o.disconnect();
      return n;
    });
    expect(writes, 'записів у DOM під час руху').toBe(0);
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
