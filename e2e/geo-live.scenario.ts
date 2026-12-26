// e2e/geo-live.scenario.ts — п42.7 (Т.423, ADR-0281 «Жива геосцена»): гейти кроків п42.2, п42.5, п42.6 і рядка
// премії в «Спорядженні», яких ще не було в e2e. Картка району (п42.3) — e2e/region-card.scenario.ts, меню дій тапом
// (п42.4) — e2e/map-menu.scenario.ts, плашка зупинки «Журнал (L)» (Т.414) — e2e/stop-banner.scenario.ts.
// - п42.2 (Ф-А): чип «Баланс» — «+N/д» і підказка з преміями; «＋ Вербувати · ціна» в заголовку «Ростера» — найм
//   знімає ціну й додає бійця; без кредитів кнопка вимкнена, «чому» — рядком під нею.
// - п42.7 (рішення власника «У «Спорядженні»» 10.12.2026): «Премія за перемогу: N» у смузі брифінгу місії зонда.
// - п42.5: вогні нічного міста (три кадри Gemini, накладання «lighter») і «дихання» межі району (довіра < 70);
//   удень вогнів немає; тумблер «Анімація» і «менше руху» гасять обидва ефекти.
// - п42.6 (#792): журнал, відкритий клавішею L чи значком журналу в шапці (Т.575), ховає плашку зупинки.
// Критерій плану «шапка на телефоні не вища, ніж зараз» гейтить e2e/phone-gates.scenario.ts (межі — ADR-0364 п. 19).
import { expect, test, type Page } from '@playwright/test';
import { allowancePct } from '../src/core/campaign';
import { dailyAllowance, hirePrice, missionBonus } from '../src/core/economy';
import { totalTrust } from '../src/core/regions';
import { scenarioParty } from '../src/core/scenarios';
import { CoreMirror } from './mirror';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  return errors;
}

async function quiet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
}

async function newGame(page: Page): Promise<void> {
  await quiet(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function openScenario(page: Page, id: 'kinds' | 'edge'): Promise<void> {
  await quiet(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator(`.scenario-item[data-scenario="${id}"]`).click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

// Сейв правиться між «Зберегти» і «Завантажити» (як e2e/album.scenario.ts)
type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function editSave(page: Page, edit: (raw: Raw) => void): Promise<void> {
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  edit(raw);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
}

const WINDOWS = [
  { label: '1366 × 768', width: 1366, height: 768, touch: false },
  { label: '390 × 844', width: 390, height: 844, touch: true },
  { label: '568 × 320', width: 568, height: 320, touch: true },
  { label: '320 × 568', width: 320, height: 568, touch: true }, // смуга брифінгу — три рядки підпису
];

// Рамка елемента проти вікна: видно повністю і не накрито (точка в центрі — сам елемент або його нащадок)
async function inView(page: Page, sel: string): Promise<{ inside: boolean; hit: boolean }> {
  await page.locator(sel).scrollIntoViewIfNeeded();
  return page.evaluate((s) => {
    const e = document.querySelector(s)!;
    const r = e.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      inside: r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
      hit: at !== null && (at === e || e.contains(at)),
    };
  }, sel);
}

for (const win of WINDOWS) {
  test.describe(`п42.7: ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });

    test(`п42.2: чип «Баланс» і «＋ Вербувати» в «Ростері» — ${win.label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      const c = new CoreMirror(42, 'норма').party.campaign;
      const allowance = dailyAllowance('норма', totalTrust(c.regions), allowancePct(c));
      const price = hirePrice('норма', c.regions);
      // чип: «+N/д» — дотація разом; премії за місію — у підказці (з мишею)
      await expect(page.locator('#money-rate')).toHaveText('+' + allowance + '/д');
      await expect(page.locator('#money-chip')).toHaveAttribute(
        'title',
        'Дотація ' + allowance + '/добу · премії за місію ' + missionBonus('розвідник') + '/' + missionBonus('збирач')
      );
      expect(await inView(page, '#money-chip'), 'чип «Баланс» у шапці').toEqual({ inside: true, hit: true });
      // «Ростер» — на телефоні у вкладці «Загін»
      const squadTab = page.locator('#geo-tab-squad');
      if (await squadTab.isVisible()) await squadTab.click();
      const hire = page.locator('#btn-hire');
      await expect(hire).toHaveText('＋ Вербувати · ' + price);
      await expect(page.locator('section.panel:has(#btn-hire) h2')).toHaveText('Ростер загону');
      expect(await inView(page, '#btn-hire'), 'кнопка найму').toEqual({ inside: true, hit: true });
      const money = Number(await page.locator('#money').textContent());
      const head = (await page.locator('#roster > .meta').first().textContent())!;
      const n = Number(/^(\d+) оперативник/.exec(head)![1]);
      await hire.click();
      await page.locator('#btn-recruit').click(); // ADR-0358 п. 12: картка новобранця до оплати
      await expect(page.locator('#money')).toHaveText(String(money - price));
      await expect(page.locator('#roster > .meta').first()).toContainText(n + 1 + ' оперативник');
      // без кредитів — вимкнена, «чому» рядком під кнопкою (на дотику підказки немає)
      await editSave(page, (raw) => void (raw.state.econ.money = price - 1));
      if (await squadTab.isVisible()) await squadTab.click();
      await expect(hire).toBeDisabled();
      const why = page.locator('#btn-hire + .btn-why');
      await expect(why).toHaveText('Недостатньо кредитів (ціна вербування ' + price + ')');
      expect((await inView(page, '#btn-hire + .btn-why')).inside, '«чому» найму у вікні').toBe(true);
      expect(errors).toEqual([]);
    });

    test(`п42.7: «Премія за перемогу» в «Спорядженні» місії зонда — ${win.label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await openScenario(page, 'edge'); // цілі — і «розвідник», і «збирач»
      const mirror = new CoreMirror(0, 'норма', scenarioParty('edge'));
      for (const kind of ['розвідник', 'збирач'] as const) {
        const probe = mirror.targets().find((p) => p.kind === kind);
        expect(probe, '«edge» має ціль місії «' + kind + '»').toBeDefined();
        // кнопка місії в «Операціях» (на телефоні — у своїй вкладці; шлях тапом гейтить e2e/map-menu)
        await page.evaluate((id) => (document.querySelector(`#op-probe-${id} button.mission`) as HTMLButtonElement).click(), probe!.id);
        await expect(page.locator('#loadout-dialog .lo-brief')).toBeVisible();
        const bonus = page.locator('#lo-bonus');
        // п52.3 (Т.497, ADR-0293 п. 4): значком «¤ +N», слова — для зчитувача й у підказці
        await expect(bonus).toHaveText('¤ Премія за перемогу: +' + missionBonus(kind, mirror.party.campaign.preset)); // «edge» — «складний»;
        // рядок у смузі брифінгу, у вікні, не обрізаний смугою
        const g = await page.evaluate(() => {
          const b = document.getElementById('lo-bonus')!.getBoundingClientRect();
          const s = document.querySelector('#loadout-dialog .lo-brief')!.getBoundingClientRect();
          return { b, s: { top: s.top, bottom: s.bottom, left: s.left, right: s.right }, vw: innerWidth, vh: innerHeight };
        });
        expect(g.b.height, 'рядок премії видно').toBeGreaterThan(0);
        expect(g.b.top, 'рядок премії — у смузі').toBeGreaterThanOrEqual(g.s.top);
        expect(g.b.bottom, 'рядок премії не обрізано смугою').toBeLessThanOrEqual(g.s.bottom + 0.5);
        expect(g.b.right, 'рядок премії у вікні').toBeLessThanOrEqual(g.vw + 0.5);
        await page.locator('#btn-deploy-cancel').click();
        await expect(page.locator('#loadout-dialog .lo-brief')).toBeHidden();
      }
      expect(errors).toEqual([]);
    });
  });
}

// --- п42.5: вогні й «дихання» межі — журнал викликів канви геосцени ---

type LiveLog = { frames: number; lights: [string, number][]; breath: number[] };

async function installLiveLog(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: LiveLog = { frames: 0, lights: [], breath: [] };
    (window as unknown as { __live: LiveLog }).__live = log;
    const P = CanvasRenderingContext2D.prototype;
    const drawImage = P.drawImage;
    P.drawImage = function (this: CanvasRenderingContext2D, ...a: Parameters<CanvasRenderingContext2D['drawImage']>) {
      const img = a[0] as HTMLImageElement;
      // кадри світла — лише на канві мапи й лише накладанням «lighter» (render.ts drawGeoLights)
      // кадр мапи — картина малюється звичайним накладанням (аудит PR #801: «вимкнено» без жодного кадру — порожній гейт)
      if (this.canvas.id === 'geo' && this.globalCompositeOperation === 'source-over') log.frames++;
      if (this.canvas.id === 'geo' && this.globalCompositeOperation === 'lighter')
        log.lights.push([/geo-lights-\d/.exec(img.src ?? '')?.[0] ?? 'інше', this.globalAlpha]);
      return drawImage.apply(this, a);
    } as typeof P.drawImage;
    const strokeRect = P.strokeRect;
    P.strokeRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
      // межа, що «дихає»: 2 px, непрозорість 0,2…0,75 (ambient.ts paintRegionBreathAmbient)
      if (this.canvas.id === 'geo' && this.lineWidth === 2 && this.globalAlpha < 1) log.breath.push(this.globalAlpha);
      return strokeRect.call(this, x, y, w, h);
    };
  });
}

// repaint: тік після очищення — мапа перемальовується й тоді, коли ambient-цикл стоїть (тумблер, «менше руху»)
async function sample(page: Page, ms: number, repaint = false): Promise<LiveLog> {
  await page.evaluate(() => {
    const l = (window as unknown as { __live: LiveLog }).__live;
    l.frames = 0;
    l.lights.length = 0;
    l.breath.length = 0;
  });
  if (repaint) await page.locator('#btn-tick').click();
  await page.waitForTimeout(ms);
  return page.evaluate(() => structuredClone((window as unknown as { __live: LiveLog }).__live));
}

const spread = (xs: number[]): number => (xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs));

async function toggleAmbient(page: Page, on: boolean): Promise<void> {
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-settings').click();
  await page.locator('#settings-ambient').click();
  await expect(page.locator('#settings-ambient')).toHaveAttribute('aria-checked', String(on)); // Т.603: тумблер — role="switch"
  await page.locator('#settings-close').click();
}

test.describe('п42.5: 1366 × 768', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('п42.5: вогні вночі, межа «дихає», удень вогнів немає, тумблер «Анімація» гасить обидва', async ({ page }) => {
    const errors = watchErrors(page);
    await installLiveLog(page);
    await openScenario(page, 'kinds');
    const mirror = new CoreMirror(0, 'норма', scenarioParty('kinds'));
    // сценарій — о 21:00 (п70.3, сід 13); 20 тіків — 07:00, повний день (dayLevel = 1), e2e/sky.scenario.ts
    for (let i = 0; i < 20; i++) {
      await page.locator('#btn-tick').click();
      mirror.tick();
    }
    const weak = Object.values(mirror.party.campaign.regions).filter((r) => !r.out && r.trust < 70).length; // panels.ts: межа «дихає» лише в району, що не вийшов
    expect(weak, '«kinds»: є район з довірою нижче 70').toBeGreaterThan(0);
    await expect(page.locator('#clock')).toHaveText(mirror.clock());
    let log = await sample(page, 1500);
    expect(log.lights, 'удень вогнів немає').toEqual([]);
    expect(log.breath.length, 'межа «дихає» і вдень').toBeGreaterThan(0);
    // ще 32 тіки — 23:00, ніч
    for (let i = 0; i < 32; i++) {
      await page.locator('#btn-tick').click();
      mirror.tick();
    }
    await expect(page.locator('#clock')).toHaveText(mirror.clock());
    log = await sample(page, 2600); // більше за період «дихання» 2,4 с
    expect(new Set(log.lights.map(([f]) => f)), 'усі три кадри світла').toEqual(new Set(['geo-lights-1', 'geo-lights-2', 'geo-lights-3']));
    for (const f of ['geo-lights-1', 'geo-lights-2', 'geo-lights-3']) {
      const a = log.lights.filter(([g]) => g === f).map(([, x]) => x);
      expect(Math.min(...a), f + ': непрозорість ≥ 0').toBeGreaterThanOrEqual(0);
      expect(Math.max(...a), f + ': непрозорість ≤ 1').toBeLessThanOrEqual(1);
    }
    // кожен кадр окремо (аудит PR #801: кадри 2 і 3 у протифазі — розкид разом є й у застиглій анімації); за 2,6 с
    // кадр 2 (період 9 с) і 3 (11 с) міняються на десяті
    for (const f of ['geo-lights-2', 'geo-lights-3'])
      expect(spread(log.lights.filter(([g]) => g === f).map(([, a]) => a)), f + ': змінюється в часі').toBeGreaterThan(0.01);
    expect(Math.min(...log.breath), 'межа: непрозорість ≥ 0,2').toBeGreaterThanOrEqual(0.2 - 1e-6);
    expect(Math.max(...log.breath), 'межа: непрозорість ≤ 0,75').toBeLessThanOrEqual(0.75 + 1e-6);
    expect(spread(log.breath), 'межа «дихає» — непрозорість змінюється').toBeGreaterThan(0.2);
    // тумблер «Анімація» вимкнено — картина як є: ні вогнів, ні «дихання»
    await toggleAmbient(page, false);
    log = await sample(page, 1500, true);
    expect(log.frames, 'вимк: мапу перемальовано').toBeGreaterThan(0);
    expect(log.lights, 'вимк: вогнів немає').toEqual([]);
    expect(log.breath, 'вимк: межа не «дихає»').toEqual([]);
    await toggleAmbient(page, true);
    log = await sample(page, 1500);
    expect(log.lights.length, 'увімк: вогні знову').toBeGreaterThan(0);
    expect(log.breath.length, 'увімк: межа знову «дихає»').toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('п42.5: системне «менше руху» — ні вогнів, ні «дихання» межі', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installLiveLog(page);
    await openScenario(page, 'kinds');
    const mirror = new CoreMirror(0, 'норма', scenarioParty('kinds'));
    for (let i = 0; i < 12; i++) {
      await page.locator('#btn-tick').click();
      mirror.tick();
    }
    await expect(page.locator('#clock')).toHaveText(mirror.clock()); // ніч, 03:00
    const log = await sample(page, 1500, true);
    expect(log.frames, 'мапу перемальовано').toBeGreaterThan(0);
    expect(log.lights).toEqual([]);
    expect(log.breath).toEqual([]);
    expect(errors).toEqual([]);
  });
});

// --- п42.6 (#792): журнал з будь-якого входу ховає плашку зупинки ---
for (const way of [
  { label: 'клавіша L', width: 1366, height: 768, touch: false },
  { label: 'значок журналу в шапці', width: 390, height: 844, touch: true },
]) {
  test.describe(`п42.6: ${way.label}`, () => {
    test.use({ viewport: { width: way.width, height: way.height }, hasTouch: way.touch });

    test(`п42.6: ${way.label} — журнал ховає плашку зупинки, після закриття вона не вертається`, async ({ page }) => {
      const errors = watchErrors(page);
      await newGame(page);
      const banner = page.locator('#stop-banner');
      await page.locator('#btn-event').click();
      await expect(banner).toBeVisible();
      if (way.touch) {
        await page.locator('#btn-log').click(); // Т.575: значок журналу в шапці
      } else {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.keyboard.press('l');
      }
      await expect(page.locator('body')).toHaveClass(/log-modal/);
      await expect(banner).toBeHidden();
      await page.locator('#btn-log-expand').click();
      await expect(page.locator('body')).not.toHaveClass(/log-modal/);
      await expect(banner).toBeHidden();
      expect(errors).toEqual([]);
    });
  });
}
