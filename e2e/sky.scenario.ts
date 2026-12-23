// e2e/sky.scenario.ts
// п36.2 (Т.368): гейти погоди й дня в браузері (беклог 272 (г)). До цього кроку бої e2e стартували вночі, а погоду
// звіряли лише vitest-тести чистих функцій (`missionSky`, `battleDayLevel`). Тут на сторінку ставиться записувач
// канви (addInitScript): він запам'ятовує «сирий» рядок кольору, який гра ставить у fillStyle / strokeStyle, і на
// fillRect / stroke пише в журнал мітки погоди, а на drawImage — яку картину мапи чи підлоги району намальовано — так перевірено проводку `main.ts` → `panels.ts` / `battle.ts`
// (година партії, брифінг місії, район), а не лише чисті функції. Оракул погоди — дзеркало ядра (`skyOf`); погода й сила
// дня боїв — літералами в BATTLES. Т.702 (ADR-0344): день — денна картина, світанок — суміш з нічною, плівки немає.
// Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { scenarioParty, type ScenarioId } from '../src/core/scenarios';
import { battleDayLevel, dayLevel } from '../src/ui/daylight';
import { expectFogReads } from './fog';
import { CoreMirror, skyOf, type MirrorSky } from './mirror';

// Кольори, що їх гра ставить для погоди (`paintSky`, src/ui/ambient.ts) — літералом:
// зміна кольору — зміна й цього переліку.
const MARKS: Record<string, string> = {
  'rgba(185,215,255,0.42)': 'rain',
  'rgba(165,195,245,0.48)': 'downpour',
  'rgba(196,200,206,0.10)': 'fog',
};

interface CanvasLog {
  frames: number; // clearRect на весь кадр — кадр справді перемальовано
  art: string[]; // картина мапи чи підлоги району й частка денної в ній: «geo-map 0.5», «district-floor-west 1»
  film: number; // заливок із накладанням на весь кадр — плівки дня, якої більше немає
  sky: string[]; // мітки погоди: rain / downpour (stroke), fog (fillRect серпанку)
}

async function installCanvasLog(page: Page): Promise<void> {
  await page.addInitScript(
    ({ marks }) => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      type Log = { frames: number; art: string[]; film: number; sky: string[] };
      const logs: Record<string, Log> = {};
      const w = window as unknown as { __sky: { logs: Record<string, Log>; reset: () => void } };
      w.__sky = { logs, reset: () => Object.keys(logs).forEach((k) => delete logs[k]) };
      const P = CanvasRenderingContext2D.prototype;
      const raw = new WeakMap<object, { fill: string; stroke: string }>();
      const rawOf = (c: object): { fill: string; stroke: string } => {
        let r = raw.get(c);
        if (!r) raw.set(c, (r = { fill: '', stroke: '' }));
        return r;
      };
      const logOf = (c: CanvasRenderingContext2D): Log | null => {
        const id = c.canvas.id;
        if (id !== 'geo' && id !== 'battle') return null;
        return (logs[id] ??= { frames: 0, art: [], film: 0, sky: [] });
      };
      for (const [prop, key] of [
        ['fillStyle', 'fill'],
        ['strokeStyle', 'stroke'],
      ] as const) {
        const d = Object.getOwnPropertyDescriptor(P, prop)!;
        Object.defineProperty(P, prop, {
          configurable: true,
          get(this: CanvasRenderingContext2D) {
            return d.get!.call(this);
          },
          set(this: CanvasRenderingContext2D, v: unknown) {
            rawOf(this)[key] = typeof v === 'string' ? v : '';
            d.set!.call(this, v);
          },
        });
      }
      const clearRect = P.clearRect;
      P.clearRect = function (x: number, y: number, cw: number, ch: number) {
        const l = logOf(this);
        if (l && x === 0 && y === 0 && cw === this.canvas.width && ch === this.canvas.height) l.frames++;
        clearRect.call(this, x, y, cw, ch);
      };
      const fillRect = P.fillRect;
      P.fillRect = function (x: number, y: number, fw: number, fh: number) {
        const l = logOf(this);
        const blend = this.globalCompositeOperation !== 'source-over';
        if (l && blend && fw === this.canvas.width && fh === this.canvas.height) l.film++;
        else if (l && marks[rawOf(this).fill] === 'fog') l.sky.push('fog');
        fillRect.call(this, x, y, fw, fh);
      };
      // частка денної картини: сам файл — 0 чи 1, суміш світанку (offscreen-канвас) — альфа, з якою гра додала денну
      const mixes = new WeakMap<object, { name: string; k: number }>();
      const artOf = (img: unknown): { name: string; k: number } | undefined => {
        if (!(img instanceof HTMLImageElement)) return mixes.get(img as object);
        const m = /\/(geo-map|district-floor-[a-z]+)(-day)?-[\w-]{8}\.webp$/.exec(img.src);
        return m ? { name: m[1]!, k: m[2] === undefined ? 0 : 1 } : undefined;
      };
      const drawImage = P.drawImage;
      P.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
        const art = artOf(a[0]);
        const l = logOf(this);
        if (art && l) l.art.push(art.name + ' ' + art.k);
        else if (art) mixes.set(this.canvas, { name: art.name, k: art.k * this.globalAlpha });
        (drawImage as (...b: unknown[]) => void).apply(this, a);
      } as typeof drawImage;
      const stroke = P.stroke;
      P.stroke = function (this: CanvasRenderingContext2D, ...a: [Path2D?]) {
        const l = logOf(this);
        const m = marks[rawOf(this).stroke];
        if (l && (m === 'rain' || m === 'downpour')) l.sky.push(m);
        (stroke as (...b: unknown[]) => void).apply(this, a);
      };
    },
    { marks: MARKS }
  );
}

async function canvasLog(page: Page, id: 'geo' | 'battle'): Promise<CanvasLog> {
  return page.evaluate(
    (id) =>
      (window as unknown as { __sky: { logs: Record<string, CanvasLog> } }).__sky.logs[id] ?? { frames: 0, art: [], film: 0, sky: [] },
    id
  );
}
const resetLog = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __sky: { reset: () => void } }).__sky.reset());

// Картина (`geo-map` чи `district-floor-<район>`) з часткою денної `k` — на кожному кадрі, і плівки поверх неї немає
function expectDay(log: CanvasLog, name: string, k: number, label: string): void {
  expect(log.frames, label + ': кадр перемальовано').toBeGreaterThan(0);
  expect([...new Set(log.art)], label + ': картина й частка денної').toEqual([name + ' ' + k]);
  expect(log.film, label + ': плівки дня немає').toBe(0);
}

async function openScenario(page: Page, id: ScenarioId): Promise<void> {
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator(`.scenario-item[data-scenario="${id}"]`).click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function tick(page: Page, mirror: CoreMirror, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await page.locator('#btn-tick').click();
    mirror.tick();
  }
  await expect(page.locator('#clock')).toHaveText(mirror.clock());
}

test('п36.2: день на мапі міста — картина за годиною партії: ніч, світанок, день', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installCanvasLog(page);
  await openScenario(page, 'kinds'); // 21:00 — ніч (п70.3: сід 13; до того — 19:00, день)
  const mirror = new CoreMirror(0, 'норма', scenarioParty('kinds'));
  await expect(page.locator('#clock')).toHaveText(mirror.clock());
  expectDay(await canvasLog(page, 'geo'), 'geo-map', dayLevel(mirror.party.geo.minute), 'мапа о ' + mirror.clock());
  const seen = new Set<number>();
  for (const n of [18, 1, 1]) {
    // 06:00 (світанок, сила 0), 06:30 (0,5), 07:00 (1)
    await tick(page, mirror, n);
    await resetLog(page); // кадри після тіку — ambient-цикл мапи (≥ 100 мс) перемальовує її за годиною на годиннику
    await expect.poll(async () => (await canvasLog(page, 'geo')).frames, { timeout: 10_000 }).toBeGreaterThan(2);
    const k = dayLevel(mirror.party.geo.minute);
    seen.add(k);
    expectDay(await canvasLog(page, 'geo'), 'geo-map', k, 'мапа о ' + mirror.clock());
  }
  expect([...seen].sort(), 'гейт пройшов світанок: 0, 0,5 і 1').toEqual([0, 0.5, 1]);
  expect(errors).toEqual([]);
});

// Бої: сценарій, тіків до вильоту, номер цілі; очікувані погода й сила дня — літералом (аудит PR #719: зміна
// `TWILIGHT` чи ваг погоди мусить валити гейт, а не тягти очікування за собою). Ніч і день, усі чотири
// погоди, усі чотири райони. Перепіновано сід сценарію «kinds» чи «edge» — перепідібрати
// рядки (погода й година — `skyOf` і `battleDayLevel` дзеркала по `mirror.launch`).
const BATTLES: readonly { scenario: ScenarioId; ticks: number; index: number; sky: MirrorSky; k: number }[] = [
  // п70.3 (Т.668): сіди «kinds» 13 (сценарій о 21:00, усі цілі рядків — у Нетрях) і «edge» 651 (день, штурм у черзі — без тіків)
  { scenario: 'kinds', ticks: 0, index: 0, sky: 'downpour', k: 0 }, // Нетрі, 21:00 — ніч
  { scenario: 'kinds', ticks: 2, index: 0, sky: 'fog', k: 0 }, // Нетрі, 22:00 — ніч
  { scenario: 'kinds', ticks: 19, index: 0, sky: 'rain', k: 0.5 }, // Нетрі, 06:30 — світанок
  { scenario: 'kinds', ticks: 20, index: 0, sky: 'clear', k: 1 }, // Нетрі, 07:00 — день
  { scenario: 'edge', ticks: 0, index: 0, sky: 'clear', k: 1 }, // Промзона, день
  { scenario: 'edge', ticks: 0, index: 7, sky: 'rain', k: 1 }, // Шпилі
  { scenario: 'edge', ticks: 0, index: 9, sky: 'clear', k: 1 }, // Порт
  { scenario: 'assault', ticks: 0, index: 0, sky: 'clear', k: 1 }, // день
];
for (const b of BATTLES) {
  test(`п36.2: погода й день у бою — «${b.scenario}», +${b.ticks} тіків, ціль ${b.index + 1}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await installCanvasLog(page);
    await openScenario(page, b.scenario);
    const mirror = new CoreMirror(0, 'норма', scenarioParty(b.scenario));
    await tick(page, mirror, b.ticks);
    const targets = mirror.targets();
    expect(targets.length, 'у сценарії достатньо цілей').toBeGreaterThan(b.index);
    // кнопка зонда за id (інциденти районів, що з'являються з тіками, — окремі рядки «Операцій»)
    await page.locator(`#op-probe-${targets[b.index]!.id} button.mission`).click();
    await page.locator('#btn-deploy').click();
    const mission = mirror.launch(targets[b.index]!.id);
    await expect(page.locator('#battle-panel')).toBeVisible();
    const sky = skyOf(mission.briefing);
    expect(sky, 'погода брифінгу — як у BATTLES (інакше сід сценарію змінився: перепідібрати рядок)').toBe(b.sky);
    const k = battleDayLevel(mission.briefing);
    expect(k, 'сила дня брифінгу — як у BATTLES').toBeCloseTo(b.k, 9);
    const names: Record<MirrorSky, string> = { clear: 'ясно', fog: 'туман', rain: 'дощ', downpour: 'злива' };
    // рядок брифінгу в журналі — погода того самого брифінгу
    await expect(page.locator('#log')).toContainText((sky === 'clear' ? '☀' : '☁') + ' Погода: ' + names[sky!]);
    // кадри ambient-циклу (≥ 100 мс): погода — щокадру, день — під тереном поля
    await resetLog(page);
    await expect
      .poll(async () => (await canvasLog(page, 'battle')).frames, { timeout: 10_000, message: 'поле бою перемальовується' })
      .toBeGreaterThan(2);
    const log = await canvasLog(page, 'battle');
    expectDay(
      log,
      'district-floor-' + mission.briefing.region,
      k,
      `поле «${mission.briefing.region}» о ${mission.briefing.minute % 1440} хв`
    );
    await expectFogReads(page, mirror, mission.briefing);
    const want = sky === 'clear' ? [] : [sky];
    expect([...new Set(log.sky)], `погода «${sky}» на полі`).toEqual(want);
    expect(log.sky.length, 'погода — на кожному кадрі').toBeGreaterThanOrEqual(sky === 'clear' ? 0 : log.frames - 1);
    expect(await canvasLog(page, 'geo').then((g) => g.sky), 'на мапі міста погоди немає').toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('п36.2: гейти бою покривають чотири погоди, ніч, світанок і день', () => {
  // з літералів BATTLES — без стану інших тестів (запуск одного бою через --grep цей тест не валить)
  expect([...new Set(BATTLES.map((b) => b.sky))].sort()).toEqual(['clear', 'downpour', 'fog', 'rain']);
  expect(
    BATTLES.some((b) => b.k === 0),
    'ніч'
  ).toBe(true);
  expect(
    BATTLES.some((b) => b.k === 1),
    'повний день'
  ).toBe(true);
  expect(
    BATTLES.some((b) => b.k > 0 && b.k < 1),
    'світанок'
  ).toBe(true);
});

// Тумблер «Анімація» і системне «менше руху» (ADR-0124) гасять частинки погоди; день — не анімація, лишається
for (const mode of ['тумблер «Анімація» вимкнено', 'системне «менше руху»'] as const) {
  test(`п36.2: ${mode} — погоди на полі немає, день лишається`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await installCanvasLog(page);
    if (mode === 'системне «менше руху»') await page.emulateMedia({ reducedMotion: 'reduce' });
    else await page.addInitScript(() => localStorage.setItem('rubezh.settings.ambient', '0'));
    await openScenario(page, 'edge');
    const mirror = new CoreMirror(0, 'норма', scenarioParty('edge'));
    // перша ціль із дощем чи зливою — частинки, що мали б бути
    const target = mirror.targets().find((t) => {
      const m = new CoreMirror(0, 'норма', scenarioParty('edge'));
      const s = skyOf(m.launch(t.id).briefing);
      return s === 'rain' || s === 'downpour';
    });
    expect(target, 'у «Краї» є ціль із дощем чи зливою').toBeDefined();
    await page.locator(`#op-probe-${target!.id} button.mission`).click();
    await page.locator('#btn-deploy').click();
    const mission = mirror.launch(target!.id);
    const sky = skyOf(mission.briefing)!;
    await expect(page.locator('#battle-panel')).toBeVisible();
    await expect(page.locator('#log')).toContainText('☁ Погода: ' + (sky === 'rain' ? 'дощ' : 'злива')); // рядок — і без анімації
    // без ambient-циклу поле малюють лише події — журнал з відкриття бою (його кадри вже з погодою брифінгу)
    await expect.poll(async () => (await canvasLog(page, 'battle')).frames, { timeout: 10_000 }).toBeGreaterThan(0);
    const log = await canvasLog(page, 'battle');
    expectDay(log, 'district-floor-' + mission.briefing.region, battleDayLevel(mission.briefing), 'поле: ' + mode);
    expect(log.sky, mode + ' — без частинок погоди').toEqual([]);
    expect(errors).toEqual([]);
  });
}
