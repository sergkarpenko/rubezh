// e2e/wing.scenario.ts
// п69.3 (Т.662, ADR-0332; критерії приймання «кнопка ≥ 44 px», «на полі видно обидві машини без накладань»): ланка в
// справжньому браузері. Стан — сейв партії з двома боєготовими машинами в ангарі вузла й зондом у повітрі (кнопка
// «✦✦ Ланкою»), а також сейв з ланкою в бою (поле перехоплення):
// - «✦✦ Ланкою» в рядку зонда «Операцій» — не менше 44 × 44 px і в межах рядка на 320×568, 375×667, 568×320;
// - поле: ведучий і ведений з HP і позначками «ведучий» / «ведений», картки в полі й не налазять одна на одну й на зонд
//   на 320×568, 375×667, 568×320, 834×1194 і 1366×768 на кожній дистанції.
// п69.4 (Т.663; план фази — гейти uk, en, de): обидва гейти — трьома мовами; на полі текст карток не ширший за картку.
import { expect, test, type Page } from '@playwright/test';
import { addFighter, createIntercept, interceptTick, startIntercept } from '../src/core/intercept';
import { createParty, serializeParty, type Party } from '../src/core/save';

function wingParty(): Party {
  const p = createParty(7, 'норма');
  p.intercept = createIntercept(7);
  addFighter(p.intercept, p.geo, 'north');
  p.geo.probes.push({
    id: 'probe90',
    kind: 'збирач',
    detected: true,
    status: 'летить',
    landedTicksLeft: 8,
    pos: { x: 8, y: 4 },
    target: { x: 15, y: 7 },
  });
  // найвища картка ведучого — бронеплити, модуль і зірки; ведений — з досвідом (стисла картка зі звездами)
  Object.assign(p.intercept.fighters[0], { armorPlates: true, gunModule: true, hp: 6 });
  p.intercept.fighters[0].pilot.downed = 15;
  p.intercept.fighters[1].pilot.downed = 3;
  return p;
}

function battleSave(): string {
  const p = wingParty();
  startIntercept(p.intercept, p.geo, 'probe90', 1, { wing: true });
  for (const f of p.intercept.fighters) f.pos = { x: 8, y: 4 };
  interceptTick(p.intercept, p.geo);
  return serializeParty(p);
}

// п69.4: тексти ланки трьома мовами (словники `src/ui/i18n/*/geo.ts`, `base.ts`)
const LANGS = {
  uk: { btn: '✦✦ Ланкою', meta: 'ланка 1 + 2', lead: 'ведучий', wing: 'ведений' },
  en: { btn: '✦✦ As a pair', meta: 'pair 1 + 2', lead: 'lead', wing: 'wingman' },
  de: { btn: '✦✦ Als Rotte', meta: 'Rotte 1 + 2', lead: 'Rottenführer', wing: 'Rottenflieger' },
} as const;
type Lang = keyof typeof LANGS;

async function open(page: Page, save: string, lang: Lang): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(
    ([s, l]) => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.lang', l);
      localStorage.setItem('rubezh.save.1', s);
    },
    [save, lang] as const
  );
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  return errors;
}

const SHOTS = process.env.WING_SHOTS; // тека для знімків огляду (не в CI)

for (const lang of Object.keys(LANGS) as Lang[])
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [568, 320],
  ] as const) {
    const L = LANGS[lang];
    test(`«✦✦ Ланкою» ≥ 44 px у рядку зонда: ${width} × ${height}, ${lang}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      const errors = await open(page, serializeParty(wingParty()), lang);
      const tab = page.locator('#tab-ops, [data-tab="ops"]').first();
      if (await tab.isVisible()) await tab.click();
      const btn = page.locator('#btn-wing-probe90');
      await btn.scrollIntoViewIfNeeded();
      await expect(btn).toBeVisible();
      await expect(btn).toHaveText(L.btn);
      const m = await page.evaluate(() => {
        const r = (q: string) => document.querySelector(q)!.getBoundingClientRect().toJSON() as DOMRect;
        return { b: r('#btn-wing-probe90'), row: r('#op-probe-probe90') };
      });
      expect(m.b.height, 'висота ≥ 44').toBeGreaterThanOrEqual(44);
      expect(m.b.width, 'ширина ≥ 44').toBeGreaterThanOrEqual(44);
      expect(m.b.left).toBeGreaterThanOrEqual(m.row.left - 0.5);
      expect(m.b.right).toBeLessThanOrEqual(m.row.right + 0.5);
      expect(m.b.top).toBeGreaterThanOrEqual(m.row.top - 0.5);
      expect(m.b.bottom).toBeLessThanOrEqual(m.row.bottom + 0.5);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/ops-${width}x${height}-${lang}.png` });
      await btn.click();
      await expect(page.locator('#op-probe-probe90 .meta')).toContainText(L.meta);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

for (const lang of Object.keys(LANGS) as Lang[])
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [568, 320],
    [640, 360], // п69.4 (аудит PR #1139): альбом Android ширший за 568 — машина ланки ще підходить до зонда
    [834, 1194],
    [1366, 768],
  ] as const) {
    const L = LANGS[lang];
    test(`поле з ланкою: обидві машини з HP і позначками, без накладань: ${width} × ${height}, ${lang}`, async ({ browser }) => {
      const touch = width < 600 || height < 481;
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
      const page = await ctx.newPage();
      const errors = await open(page, battleSave(), lang);
      await expect(page.locator('#air-field')).toBeVisible();
      await expect(page.locator('#air-pilot')).toContainText(L.lead);
      await expect(page.locator('#air-wing-pilot')).toContainText(L.wing);
      await expect(page.locator('#air-wing-hp')).toContainText('HP 4/4');
      const leadLeft: Record<string, number> = {};
      for (const range of ['далека', 'середня', 'впритул']) {
        await page.evaluate((r) => {
          const st = document.getElementById('air-stage')!;
          st.style.transition = 'none';
          st.dataset.range = r;
        }, range);
        const u = await page.evaluate(() => {
          const r = (q: string) => document.querySelector(q)!.getBoundingClientRect().toJSON() as DOMRect;
          return {
            stage: r('#air-stage'),
            parts: ['#air-ship', '.air-me > .air-card', '#air-wing-ship', '#air-wing .air-card', '#air-probe-pic', '.air-it .air-card'].map(
              r
            ),
          };
        });
        leadLeft[range] = u.parts[1].left;
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/air-${width}x${height}-${range}-${lang}.png` });
        // п69.4 (аудит PR #1139): найдовші підписи (de) і бюст — у рамці карток ведучого й веденого (картка не прокручується
        // і кожен нащадок лежить у її прямокутнику)
        const over = await page.evaluate(() =>
          ['.air-me > .air-card', '#air-wing .air-card'].flatMap((q) => {
            const card = document.querySelector<HTMLElement>(q)!;
            const c = card.getBoundingClientRect();
            const bad = [...card.querySelectorAll<HTMLElement>('*')].filter((e) => {
              const r = e.getBoundingClientRect();
              return r.width > 0 && (r.left < c.left - 0.5 || r.right > c.right + 0.5);
            });
            return [
              ...(card.scrollWidth > card.clientWidth + 1 ? [q + ' scrollWidth'] : []),
              ...bad.map((e) => q + ' ' + (e.id || e.className)),
            ];
          })
        );
        expect(over, range + ': текст не ширший за картку').toEqual([]);
        for (const p of u.parts) {
          expect(p.width, range + ': видно').toBeGreaterThan(20);
          expect(p.left, range + ': у полі ліворуч').toBeGreaterThanOrEqual(u.stage.left - 0.5);
          expect(p.right, range + ': у полі праворуч').toBeLessThanOrEqual(u.stage.right + 0.5);
          expect(p.top, range + ': у полі згори').toBeGreaterThanOrEqual(u.stage.top - 0.5);
          expect(p.bottom, range + ': у полі знизу').toBeLessThanOrEqual(u.stage.bottom + 0.5);
        }
        const apart = (a: DOMRect, b: DOMRect) =>
          a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5 || a.right <= b.left + 0.5 || a.left >= b.right - 0.5;
        const [, lead, , wing, , probe] = u.parts;
        expect(apart(lead, wing), range + ': картки ведучого й веденого не налазять').toBe(true);
        expect(apart(lead, probe), range + ': картка ведучого не на зонді').toBe(true);
        expect(apart(wing, probe), range + ': картка веденого не на зонді').toBe(true);
        const [leadShip, , wingShip, , probeShip] = u.parts;
        expect(apart(leadShip, wing), range + ': кадр ведучого не на картці веденого').toBe(true);
        expect(apart(wingShip, probeShip), range + ': кадри веденого й зонда не налазять').toBe(true);
        expect(apart(wingShip, lead), range + ': кадр веденого не на картці ведучого').toBe(true);
        // хмарка репліки — найдовший рядок (de) — у полі, не на зонді й не на картках
        const bark = await page.evaluate(() => {
          const b = document.getElementById('air-bark')!;
          b.textContent = 'Eine weniger über der Stadt.';
          b.classList.remove('hidden');
          const r = b.getBoundingClientRect().toJSON() as DOMRect;
          b.classList.add('hidden');
          return r;
        });
        expect(bark.left, range + ': хмарка в полі ліворуч').toBeGreaterThanOrEqual(u.stage.left - 0.5);
        expect(bark.right, range + ': хмарка в полі праворуч').toBeLessThanOrEqual(u.stage.right + 0.5);
        expect(bark.bottom, range + ': хмарка в полі знизу').toBeLessThanOrEqual(u.stage.bottom + 0.5);
        for (const q of [lead, wing, probe]) expect(apart(bark, q), range + ': хмарка не на картці').toBe(true);
      }
      // п69.4 (аудит PR #1139): ширші картки ланки не з'їли рух — з кожною дистанцією ведучий ближче до зонда
      expect(leadLeft['середня'], 'середня ближче за далеку').toBeGreaterThan(leadLeft['далека'] + 4);
      expect(leadLeft['впритул'], 'впритул ближче за середню').toBeGreaterThan(leadLeft['середня'] + 4);
      // раунд: трасер і число веденого — для читалки рядок з веденим
      await page.locator('#air-actions button[data-choice="далека"]').click();
      await expect(page.locator('#air-say')).toContainText(L.wing);
      if (SHOTS) {
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${SHOTS}/air-round-${width}x${height}-${lang}.png` });
      }
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
