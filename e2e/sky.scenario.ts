// e2e/sky.scenario.ts
// п36.2 (Т.368): гейти погоди й дня в браузері (беклог 272 (г)). До цього кроку бої e2e стартували вночі, а погоду
// звіряли лише vitest-тести чистих функцій (`missionSky`, `battleDayLevel`). Тут на сторінку ставиться записувач
// канви (addInitScript): він запам'ятовує «сирий» рядок кольору, який гра ставить у fillStyle / strokeStyle, і на
// fillRect / stroke пише в журнал мітки дня й погоди — так перевірено проводку `main.ts` → `panels.ts` / `battle.ts`
// (година партії, брифінг місії, район), а не лише чисті функції. Оракул — дзеркало ядра (`CoreMirror`, `skyOf`).
// Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { scenarioParty, type ScenarioId } from '../src/core/scenarios';
import { battleDayLevel, dayLevel, DAY_LIFT, DAY_WARM } from '../src/ui/daylight';
import { CoreMirror, skyOf, type MirrorSky } from './mirror';

// Кольори, що їх гра ставить для дня (`paintDaylight`) і погоди (`paintSky`, src/ui/ambient.ts) — літералом:
// зміна кольору — зміна й цього переліку.
const MARKS: Record<string, string> = {
  'rgba(185,215,255,0.42)': 'rain',
  'rgba(165,195,245,0.48)': 'downpour',
  'rgba(196,200,206,0.10)': 'fog',
};
const LIFT = 'rgba(' + DAY_LIFT.rgb + ',';
const WARM = 'rgba(' + DAY_WARM.rgb + ',';

interface CanvasLog {
  frames: number; // clearRect на весь кадр — кадр справді перемальовано
  lift: string[]; // альфа «screen»-шару дня, як її записала гра
  warm: string[]; // альфа «soft-light»-шару дня
  sky: string[]; // мітки погоди: rain / downpour (stroke), fog (fillRect серпанку)
}

async function installCanvasLog(page: Page): Promise<void> {
  await page.addInitScript(
    ({ marks, lift, warm }) => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      type Log = { frames: number; lift: string[]; warm: string[]; sky: string[] };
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
        return (logs[id] ??= { frames: 0, lift: [], warm: [], sky: [] });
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
        const f = rawOf(this).fill;
        if (l && f.startsWith(lift) && this.globalCompositeOperation === 'screen') l.lift.push(f.slice(lift.length, -1));
        else if (l && f.startsWith(warm) && this.globalCompositeOperation === 'soft-light') l.warm.push(f.slice(warm.length, -1));
        else if (l && marks[f] === 'fog') l.sky.push('fog');
        fillRect.call(this, x, y, fw, fh);
      };
      const stroke = P.stroke;
      P.stroke = function (this: CanvasRenderingContext2D, ...a: [Path2D?]) {
        const l = logOf(this);
        const m = marks[rawOf(this).stroke];
        if (l && (m === 'rain' || m === 'downpour')) l.sky.push(m);
        (stroke as (...b: unknown[]) => void).apply(this, a);
      };
    },
    { marks: MARKS, lift: LIFT, warm: WARM }
  );
}

async function canvasLog(page: Page, id: 'geo' | 'battle'): Promise<CanvasLog> {
  return page.evaluate(
    (id) =>
      (window as unknown as { __sky: { logs: Record<string, CanvasLog> } }).__sky.logs[id] ?? { frames: 0, lift: [], warm: [], sky: [] },
    id
  );
}
const resetLog = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __sky: { reset: () => void } }).__sky.reset());

// Альфа шарів дня — як її форматує `paintDaylight` (три знаки); нуль — шар не малюється зовсім.
const alphas = (k: number): { lift: string; warm: string } | null =>
  k <= 0 ? null : { lift: (DAY_LIFT.alpha * k).toFixed(3), warm: (DAY_WARM.alpha * k).toFixed(3) };

function expectDay(log: CanvasLog, k: number, label: string): void {
  expect(log.frames, label + ': кадр перемальовано').toBeGreaterThan(0);
  const a = alphas(k);
  if (a === null) {
    expect(log.lift, label + ': уночі шару дня немає').toEqual([]);
    expect(log.warm, label + ': уночі шару дня немає').toEqual([]);
  } else {
    expect(new Set(log.lift), label + ': «screen»-шар дня, сила ' + k).toEqual(new Set([a.lift]));
    expect(new Set(log.warm), label + ': «soft-light»-шар дня, сила ' + k).toEqual(new Set([a.warm]));
  }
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

test('п36.2: день на мапі міста — шар за годиною партії: ніч, світанок, день', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installCanvasLog(page);
  await openScenario(page, 'kinds'); // 23:30 — ніч
  const mirror = new CoreMirror(0, 'норма', scenarioParty('kinds'));
  await expect(page.locator('#clock')).toHaveText(mirror.clock());
  expectDay(await canvasLog(page, 'geo'), dayLevel(mirror.party.geo.minute), 'мапа о ' + mirror.clock());
  const seen = new Set<number>();
  for (const n of [13, 1, 1]) {
    // 06:00 (світанок, сила 0), 06:30 (0,5), 07:00 (1)
    await tick(page, mirror, n);
    await resetLog(page); // кадри після тіку — ambient-цикл мапи (≥ 100 мс) перемальовує її за годиною на годиннику
    await expect.poll(async () => (await canvasLog(page, 'geo')).frames, { timeout: 10_000 }).toBeGreaterThan(2);
    const k = dayLevel(mirror.party.geo.minute);
    seen.add(k);
    expectDay(await canvasLog(page, 'geo'), k, 'мапа о ' + mirror.clock());
  }
  expect([...seen].sort(), 'гейт пройшов світанок: 0, 0,5 і 1').toEqual([0, 0.5, 1]);
  expect(errors).toEqual([]);
});

// Бої: сценарій, тіків до вильоту, номер цілі. Ніч і день, усі чотири погоди, «Нетрі» (частка дня 0,6) і решта районів.
const BATTLES: readonly { scenario: ScenarioId; ticks: number; index: number }[] = [
  { scenario: 'kinds', ticks: 0, index: 0 }, // Нетрі, 23:30 — ніч
  { scenario: 'kinds', ticks: 1, index: 0 }, // Нетрі, 00:00 — ніч
  { scenario: 'kinds', ticks: 14, index: 0 }, // Нетрі, 06:30 — світанок × 0,6
  { scenario: 'kinds', ticks: 21, index: 0 }, // Нетрі, 10:00 — день × 0,6
  { scenario: 'edge', ticks: 0, index: 0 }, // Порт, 19:00 — день
  { scenario: 'edge', ticks: 0, index: 1 }, // Шпилі
  { scenario: 'edge', ticks: 0, index: 4 }, // Шпилі
];
const skiesSeen = new Set<MirrorSky>();
const levelsSeen = new Set<string>();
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
    expect(sky, 'ціль сценарію на мапі району').not.toBeNull();
    skiesSeen.add(sky!);
    const k = battleDayLevel(mission.briefing);
    levelsSeen.add(String(k));
    const names: Record<MirrorSky, string> = { clear: 'ясно', fog: 'туман', rain: 'дощ', downpour: 'злива' };
    // рядок брифінгу в журналі — погода того самого брифінгу
    await expect(page.locator('#log')).toContainText((sky === 'clear' ? '☀' : '☁') + ' Погода: ' + names[sky!]);
    // кадри ambient-циклу (≥ 100 мс): погода — щокадру, день — під тереном поля
    await resetLog(page);
    await expect
      .poll(async () => (await canvasLog(page, 'battle')).frames, { timeout: 10_000, message: 'поле бою перемальовується' })
      .toBeGreaterThan(2);
    const log = await canvasLog(page, 'battle');
    expectDay(log, k, `поле «${mission.briefing.region}» о ${mission.briefing.minute % 1440} хв`);
    const want = sky === 'clear' ? [] : [sky];
    expect([...new Set(log.sky)], `погода «${sky}» на полі`).toEqual(want);
    expect(log.sky.length, 'погода — на кожному кадрі').toBeGreaterThanOrEqual(sky === 'clear' ? 0 : log.frames - 1);
    expect(await canvasLog(page, 'geo').then((g) => g.sky), 'на мапі міста погоди немає').toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('п36.2: гейти бою покривають чотири погоди, ніч, світанок і день', () => {
  expect([...skiesSeen].sort()).toEqual(['clear', 'downpour', 'fog', 'rain']);
  expect(levelsSeen.has('0'), 'ніч').toBe(true);
  expect(levelsSeen.has('1'), 'повний день').toBe(true);
  expect(
    [...levelsSeen].some((l) => Number(l) > 0 && Number(l) < 1),
    'світанок чи «Нетрі»'
  ).toBe(true);
});

test('п36.2: тумблер «Анімація» вимкнено — погоди на полі немає, день лишається', async ({ page }) => {
  await installCanvasLog(page);
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.ambient', '0'));
  await openScenario(page, 'edge');
  const mirror = new CoreMirror(0, 'норма', scenarioParty('edge'));
  const target = mirror.targets()[1]!; // Шпилі, дощ
  await page.locator(`#op-probe-${target.id} button.mission`).click();
  await page.locator('#btn-deploy').click();
  const mission = mirror.launch(target.id);
  expect(skyOf(mission.briefing)).toBe('rain');
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#log')).toContainText('☁ Погода: дощ'); // рядок брифінгу — і без анімації
  await page.waitForTimeout(800);
  const log = await canvasLog(page, 'battle');
  expectDay(log, battleDayLevel(mission.briefing), 'поле без анімації');
  expect(log.sky, 'без анімації — без частинок погоди').toEqual([]);
});
