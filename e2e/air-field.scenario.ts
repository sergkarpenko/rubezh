// e2e/air-field.scenario.ts
// п62.2 (Т.607, ADR-0322 п. 1, 4, 8; критерії 1, 6, 6а, 6г, 7): поле перехоплення в справжньому браузері.
// Стан — сейв партії з машиною в бою (зближення на клітинці зонда, як у src/core/intercept.test.ts), «Продовжити»:
// - сейв у бою відкриває поле само: шкала на «далекій», раунд 0, чотири дії; вікно в межах екрана й безпечних полів
//   (CDP Emulation.setSafeAreaInsetsOverride, як e2e/safe-top.scenario.ts), кнопки ≥ 44 px; на 1366 × 768 — посередині;
// - Esc у бою поле не закриває, клавіша 0 — відступ, рядок результату й «На мапу»; час стоїть до «На мапу», після Esc —
//   геосцена і час іде.
import { expect, test, type Page } from '@playwright/test';
import { createIntercept, interceptTick, startIntercept } from '../src/core/intercept';
import { createParty, serializeParty } from '../src/core/save';

function battleSave(): string {
  const p = createParty(7, 'норма');
  p.intercept = createIntercept(7);
  p.geo.probes.push({
    id: 'probe90',
    kind: 'збирач',
    detected: true,
    status: 'летить',
    landedTicksLeft: 8,
    pos: { x: 8, y: 4 },
    target: { x: 15, y: 7 },
  });
  // п62.3 (аудит PR #1048): найвища картка поля — бронеплити, модуль і зірки пілота
  Object.assign(p.intercept.fighters[0], { armorPlates: true, gunModule: true, hp: 6 });
  p.intercept.fighters[0].pilot.downed = 15;
  startIntercept(p.intercept, p.geo, 'probe90');
  p.intercept.fighters[0].pos = { x: 8, y: 4 };
  interceptTick(p.intercept, p.geo);
  return serializeParty(p);
}
const SAVE = battleSave();

type Insets = { top: number; right: number; bottom: number; left: number };

async function openField(page: Page, insets: Insets | null): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  if (insets !== null) {
    const cdp = await page.context().newCDPSession(page);
    const { top, right, bottom, left } = insets;
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top, topMax: top, right, rightMax: right, bottom, bottomMax: bottom, left, leftMax: left },
    });
  }
  await page.addInitScript((s) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.save.1', s);
  }, SAVE);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#air-field')).toBeVisible();
  return errors;
}

for (const [name, width, height, insets] of [
  ['1366 × 768', 1366, 768, null],
  ['375 × 667', 375, 667, { top: 47, right: 0, bottom: 34, left: 0 }],
  ['320 × 568', 320, 568, { top: 20, right: 0, bottom: 0, left: 0 }],
  ['568 × 320 (альбом)', 568, 320, { top: 0, right: 47, bottom: 21, left: 47 }],
] as const) {
  test(`поле перехоплення в межах екрана: ${name}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600 });
    const page = await ctx.newPage();
    const errors = await openField(page, insets);
    await expect(page.locator('#air-scale .on')).toHaveText('далека');
    await expect(page.locator('#air-round')).toHaveText('раунд 0');
    await expect(page.locator('#air-actions button.intercept-range')).toHaveCount(4);
    const m = await page.evaluate(() => {
      const r = (e: Element) => e.getBoundingClientRect();
      const box = r(document.querySelector('#air-field .air-box')!);
      const stage = r(document.getElementById('air-stage')!);
      const btns = [...document.querySelectorAll('#air-actions button')].map(r);
      return {
        box: { top: box.top, left: box.left, right: box.right, bottom: box.bottom, width: box.width },
        stage: stage.height,
        btns: btns.map((b) => ({ top: b.top, left: b.left, right: b.right, bottom: b.bottom, h: b.height, w: b.width })),
      };
    });
    const s = insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
    expect(m.box.top, 'вікно нижче за верхнє безпечне поле').toBeGreaterThanOrEqual(s.top - 0.5);
    expect(m.box.left).toBeGreaterThanOrEqual(s.left - 0.5);
    expect(m.box.right).toBeLessThanOrEqual(width - s.right + 0.5);
    expect(m.box.bottom, 'вікно вище за нижнє безпечне поле').toBeLessThanOrEqual(height - s.bottom + 0.5);
    expect(m.stage, 'поле видно').toBeGreaterThan(120);
    for (const b of m.btns) {
      expect(b.h, 'кнопка дії ≥ 44 px').toBeGreaterThanOrEqual(44);
      expect(b.w).toBeGreaterThanOrEqual(44);
      expect(b.top).toBeGreaterThanOrEqual(m.box.top);
      expect(b.bottom).toBeLessThanOrEqual(m.box.bottom + 0.5);
      expect(b.left).toBeGreaterThanOrEqual(m.box.left);
      expect(b.right).toBeLessThanOrEqual(m.box.right + 0.5);
    }
    if (width > 599 && height > 480) {
      expect(m.box.width, 'на широкому вікні — не на весь екран').toBeLessThan(width - 100);
      expect(Math.abs(m.box.left - (width - m.box.right)), 'вікно посередині').toBeLessThanOrEqual(1);
    }
    if (height <= 480) {
      const lefts = new Set(m.btns.map((b) => Math.round(b.left)));
      expect(lefts.size, 'альбом: кнопки стовпчиком').toBe(1);
    }
    // п62.3 (Т.608, ADR-0322 п. 2–3): тло кодом; машина, зонд і їхні картки — у полі на кожній дистанції, картки не налазять
    await expect(page.locator('#air-sky svg')).toHaveCount(1);
    for (const range of ['далека', 'середня', 'впритул']) {
      await page.evaluate((r) => {
        const st = document.getElementById('air-stage')!;
        st.style.transition = 'none';
        st.dataset.range = r;
        for (const e of st.querySelectorAll<HTMLElement>('.air-unit, .air-ship')) e.style.transition = 'none';
      }, range);
      const u = await page.evaluate(() => {
        const r = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
        return {
          stage: r(document.getElementById('air-stage')!),
          parts: ['#air-ship', '#air-probe-pic', '.air-me .air-card', '.air-it .air-card'].map((q) => r(document.querySelector(q)!)),
        };
      });
      for (const p of u.parts) {
        expect(p.width, range + ': видно').toBeGreaterThan(20);
        expect(p.left, range + ': у полі ліворуч').toBeGreaterThanOrEqual(u.stage.left - 0.5);
        expect(p.right, range + ': у полі праворуч').toBeLessThanOrEqual(u.stage.right + 0.5);
        expect(p.top, range + ': у полі згори').toBeGreaterThanOrEqual(u.stage.top - 0.5);
        expect(p.bottom, range + ': у полі знизу').toBeLessThanOrEqual(u.stage.bottom + 0.5);
      }
      expect(u.parts[2].right, range + ': картки машини й зонда не налазять').toBeLessThanOrEqual(u.parts[3].left + 0.5);
      // п62.5 (Т.610, ADR-0322 п. 7, критерій 7): хмарка репліки — найдовший рядок (de, на два рядки) — у полі, не на
      // кнопках дій і не на зонді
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
      expect(bark.top, range + ': хмарка в полі згори').toBeGreaterThanOrEqual(u.stage.top - 0.5);
      expect(bark.bottom, range + ': хмарка в полі знизу').toBeLessThanOrEqual(u.stage.bottom + 0.5);
      const off = (a: DOMRect, b: DOMRect) => a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right;
      expect(off(bark, u.parts[1]), range + ': хмарка не на зонді').toBe(true);
      for (const b of m.btns)
        expect(
          bark.bottom <= b.top || bark.top >= b.bottom || bark.right <= b.left || bark.left >= b.right,
          range + ': хмарка не на кнопці'
        ).toBe(true);
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('Esc у бою не закриває; 0 — відступ; «На мапу» Esc — геосцена й час іде', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = await openField(page, null);
  await expect(page.locator('#btn-tick')).toBeDisabled();
  await expect(page.locator('#air-field button.intercept-range[data-choice="далека"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#air-field')).toBeVisible();
  await page.keyboard.press('0');
  await expect(page.locator('#air-result')).toHaveText('Відступ — зонд летить далі');
  await expect(page.locator('#air-actions')).toBeHidden();
  await expect(page.locator('#btn-air-close')).toHaveText('На мапу');
  await expect(page.locator('#btn-air-close')).toBeFocused();
  await expect(page.locator('#btn-tick')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#air-field')).toBeHidden();
  await expect(page.locator('#btn-tick')).toBeEnabled();
  await expect(page.locator('#ictx')).toBeHidden();
  expect(errors).toEqual([]);
});

test('п62.5 (Т.610): після раунду — хмарка репліки пілота в полі', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = await openField(page, null);
  await page.locator('#air-field button.intercept-range[data-choice="далека"]').click();
  await expect(page.locator('#air-bark')).toBeVisible();
  await expect(page.locator('#air-bark')).not.toBeEmpty();
  expect(errors).toEqual([]);
});

test('п62.3 (аудит PR #1048): «менше руху» — машина з карткою і зонд без переходу між дистанціями', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await openField(page, null);
  const d = await page.evaluate(() =>
    ['#air-probe-pic', '#air-stage'].map((q) => getComputedStyle(document.querySelector(q)!).transitionDuration)
  );
  expect(d).toEqual(['0s', '0s']);
  expect(errors).toEqual([]);
});

// #1125 (ADR-0330): зонд стоїть на місці, машина підходить до нього на обрану дистанцію
for (const [width, height] of [
  [1366, 768],
  [375, 667],
  [568, 320],
] as const) {
  test(`#1125 ${width} × ${height}: зонд стоїть, машина підходить ближче з кожною дистанцією`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors = await openField(page, null);
    // рух — переходом --air-k на сцені (машина й початок її трасера разом); у зонда переходу місця немає
    const tr = await page.evaluate(() => {
      const cs = (q: string) => getComputedStyle(document.querySelector(q)!);
      return {
        stage: cs('#air-stage').transitionProperty,
        dur: cs('#air-stage').transitionDuration,
        it: cs('#air-field .air-it').transitionDuration,
      };
    });
    expect(tr.stage).toContain('--air-k');
    expect(tr.dur).not.toBe('0s');
    expect(tr.it).toBe('0s');
    const pos: { me: number; it: number }[] = [];
    for (const range of ['далека', 'середня', 'впритул']) {
      pos.push(
        await page.evaluate((r) => {
          const st = document.getElementById('air-stage')!;
          st.style.transition = 'none';
          st.dataset.range = r;
          for (const e of st.querySelectorAll<HTMLElement>('.air-unit, .air-ship')) e.style.transition = 'none';
          const x = (q: string) => document.querySelector(q)!.getBoundingClientRect().left;
          return { me: x('#air-field .air-me'), it: x('#air-field .air-it') };
        }, range)
      );
    }
    expect(pos[1].it, 'зонд на «середній» — там само').toBeCloseTo(pos[0].it, 0);
    expect(pos[2].it, 'зонд «впритул» — там само').toBeCloseTo(pos[0].it, 0);
    expect(pos[1].me, 'машина на «середній» правіше, ніж на «далекій»').toBeGreaterThan(pos[0].me + 4);
    expect(pos[2].me, 'машина «впритул» правіше, ніж на «середній»').toBeGreaterThan(pos[1].me + 4);
    expect(errors).toEqual([]);
  });
}
