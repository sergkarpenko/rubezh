// e2e/audio.scenario.ts
// п36.1 (Т.366): гейти музики й фону району в браузері (беклог 261 (г), 262 (а), (б), 271 (г)). Headless-Chromium
// не дає чути звук, тож на сторінку ставиться записувальний AudioContext (addInitScript): він ловить вузли, які
// будує гра, — і тест звіряє з модулями звуку, що саме зазвучало: тема музики за зрізом фільтра (`cutoff` теми
// стоїть у `playStep` на першому кроці кожного такту), фон району за петлею шуму (тип і частота фільтра) та
// тонами району. Так перевірено проводку `main.ts` (сцена, `variant`, район і погода бою), а не лише чисті функції.
// Гру не змінює; без жесту — жодного контексту (політика автозапуску).
import { expect, test, type Page } from '@playwright/test';
import { scenarioParty } from '../src/core/scenarios';
import { CAMPAIGN_POLICY, simulateParty } from '../src/core/party-bot';
import { createParty, serializeParty } from '../src/core/save';
import { enterSiege } from '../src/core/siege';
import { botStoryStep, storyTick } from '../src/core/story';
import { battleThemeIndex, geoThemeIndex, THEMES } from '../src/ui/music';
import { CoreMirror, skyOf } from './mirror';

// Рецепти фону району (`src/ui/district-sound.ts`) тут дзеркалом: модуль тягне `ambient` → `render` → картинки,
// які Node під Playwright не завантажує. Зміна рецепта — зміна й цієї таблиці (гейт саме для цього).
type Noise = { filter: string; freq: number };
const CLEAR: Record<string, Noise> = {
  west: { filter: 'lowpass', freq: 520 },
  north: { filter: 'bandpass', freq: 600 },
  east: { filter: 'highpass', freq: 3000 },
  south: { filter: 'lowpass', freq: 420 },
};
const WEATHER: Record<'fog' | 'rain' | 'downpour', Noise> = {
  fog: { filter: 'lowpass', freq: 380 },
  rain: { filter: 'lowpass', freq: 2200 },
  downpour: { filter: 'lowpass', freq: 1500 },
};
const TONES: Record<string, number[]> = { west: [], north: [60, 120, 240], east: [48, 96], south: [] };

// Записувальний AudioContext: вузли з id, зв'язками connect і викликами параметрів.
async function installFakeAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    interface Rec {
      id: number;
      kind: string;
      type: string;
      loop: boolean;
      starts: number;
      out: Rec[];
      params: Record<string, { calls: [string, number][] }>;
    }
    const w = window as unknown as { __aud: { contexts: number; nodes: Rec[] } };
    w.__aud = { contexts: 0, nodes: [] };
    const param = (rec: { calls: [string, number][] }): unknown =>
      new Proxy({ value: 0 } as Record<string, unknown>, {
        get(t, k: string) {
          if (k in t) return t[k];
          return (...a: number[]) => {
            rec.calls.push([k, a[0]!]);
          };
        },
        set(t, k: string, v) {
          t[k] = v;
          return true;
        },
      });
    const node = (kind: string): unknown => {
      const rec: Rec = { id: w.__aud.nodes.length, kind, type: '', loop: false, starts: 0, out: [], params: {} };
      w.__aud.nodes.push(rec);
      const target: Record<string, unknown> = {
        buffer: null,
        connect(n: { __rec?: Rec }) {
          if (n.__rec) rec.out.push(n.__rec);
          return n;
        },
        disconnect() {},
        start() {
          rec.starts++;
        },
        stop() {},
        __rec: rec,
      };
      for (const p of ['gain', 'frequency', 'Q', 'detune']) {
        rec.params[p] = { calls: [] };
        target[p] = param(rec.params[p]!);
      }
      return new Proxy(target, {
        set(t, k: string, v) {
          t[k] = v;
          if (k === 'type') rec.type = String(v);
          if (k === 'loop') rec.loop = Boolean(v);
          return true;
        },
      });
    };
    class FakeContext {
      state = 'running';
      sampleRate = 8000;
      destination = node('destination');
      constructor() {
        w.__aud.contexts++;
      }
      get currentTime(): number {
        return performance.now() / 1000;
      }
      resume(): Promise<void> {
        return Promise.resolve();
      }
      createOscillator = () => node('osc');
      createGain = () => node('gain');
      createBiquadFilter = () => node('biquad');
      createBufferSource = () => node('source');
      createBuffer = (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) });
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  });
}

interface NodeView {
  id: number;
  kind: string;
  type: string;
  loop: boolean;
  starts: number;
  out: number[];
  params: Record<string, [string, number][]>;
}
interface AudioView {
  contexts: number;
  nodes: NodeView[];
}

async function audio(page: Page): Promise<AudioView> {
  return page.evaluate(() => {
    const a = (window as unknown as { __aud: { contexts: number; nodes: Record<string, unknown>[] } }).__aud;
    return {
      contexts: a.contexts,
      nodes: a.nodes.map((n) => ({
        id: n.id,
        kind: n.kind,
        type: n.type,
        loop: n.loop,
        starts: n.starts,
        out: (n.out as { id: number }[]).map((o) => o.id),
        params: Object.fromEntries(Object.entries(n.params as Record<string, { calls: unknown }>).map(([k, v]) => [k, v.calls])),
      })),
    } as AudioView;
  });
}

// Зріз фільтра музики: перший біквад контексту — фільтр шини музики (`makeBus`); останній `setValueAtTime` — тема,
// що грає (зміна теми — на межі такту).
function musicCutoff(a: AudioView): number | null {
  const f = a.nodes.find((n) => n.kind === 'biquad');
  const calls = f?.params['frequency']?.filter((c) => c[0] === 'setValueAtTime') ?? [];
  return calls.length ? calls[calls.length - 1]![1] : null;
}

// Фон району: петля шуму (loop) → фільтр → гучність → вузол фону; тони — осцилятори в той самий вузол фону.
function bedView(a: AudioView): { filter: string; freq: number; tones: number[] } | null {
  const byId = new Map(a.nodes.map((n) => [n.id, n]));
  const src = a.nodes.find((n) => n.kind === 'source' && n.loop && n.starts > 0);
  const tones = (bus: number): number[] =>
    a.nodes
      .filter((n) => n.kind === 'osc' && n.starts > 0 && byId.get(n.out[0]!)?.out[0] === bus)
      .map((n) => n.params['frequency']![0]![1]);
  if (src) {
    const f = byId.get(src.out[0]!)!;
    const bus = byId.get(byId.get(f.out[0]!)!.out[0]!)!.id;
    return { filter: f.type, freq: f.params['frequency']![0]![1], tones: tones(bus) };
  }
  return null;
}

async function openScenario(page: Page, beforeGesture?: () => Promise<void>): Promise<void> {
  await page.goto('./');
  await page.waitForTimeout(400);
  await beforeGesture?.(); // першу ж кнопку «Як грати» браузер вважає жестом — перевірка до неї
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await expect(page.locator('#start-logo')).toBeVisible();
}

test('п36.1: музика — без жесту тиша; стартова тема, геосцена за годиною, бій за сідом місії', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installFakeAudio(page);
  await openScenario(page, async () => {
    expect((await audio(page)).contexts, 'до жесту контекст не створено').toBe(0);
  });

  const mirror = new CoreMirror(0, 'норма', scenarioParty('kinds'));
  const cutoffOf = (scene: 'start' | 'geo' | 'battle', i: number): number => THEMES[scene][i]!.cutoff;
  for (const scene of ['geo', 'battle'] as const) {
    const cuts = THEMES[scene].map((t) => t.cutoff);
    expect(new Set(cuts).size, `зрізи тем «${scene}» різні — інакше гейт не розрізняє теми`).toBe(cuts.length);
  }

  await page.locator('#btn-start-scenarios').click(); // жест
  await expect.poll(async () => musicCutoff(await audio(page)), { timeout: 15_000 }).toBe(cutoffOf('start', 0));
  expect((await audio(page)).contexts, 'один спільний контекст звуку').toBe(1);

  await page.locator('.scenario-item[data-scenario="kinds"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  const geoIdx = geoThemeIndex(mirror.party.geo.minute);
  await expect.poll(async () => musicCutoff(await audio(page)), { timeout: 30_000 }).toBe(cutoffOf('geo', geoIdx));

  const target = mirror.targets()[0]!;
  await page.locator('#ops button.mission').first().click();
  await page.locator('#btn-deploy').click();
  const mission = mirror.launch(target.id);
  await expect(page.locator('#battle-panel')).toBeVisible();
  const battleIdx = battleThemeIndex(mission.briefing);
  await expect.poll(async () => musicCutoff(await audio(page)), { timeout: 30_000 }).toBe(cutoffOf('battle', battleIdx));
  expect(errors).toEqual([]);
});

test('п36.1: тумблер «Звук» вимкнено — жодного контексту навіть після жесту', async ({ page }) => {
  await installFakeAudio(page);
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.sound', '0'));
  await openScenario(page);
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="kinds"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  await page.waitForTimeout(800);
  expect((await audio(page)).contexts).toBe(0);
});

// «Нові типи ворогів» — Нетрі; «Край» — Порт, Шпилі, Промзона (усі чотири райони). Район брифінгу — літералом:
// п70.3 (Т.668): «Край» — сід 651, цілі перепідібрано; тести файла йдуть паралельно (fullyParallel, ADR-0305), стану між ними немає
const BEDS: readonly (readonly ['kinds' | 'edge', number, string])[] = [
  ['kinds', 0, 'south'],
  ['edge', 9, 'west'],
  ['edge', 2, 'north'],
  ['edge', 0, 'east'],
];
for (const [scenario, index, want] of BEDS) {
  test(`п36.1: фон району в бою — сценарій «${scenario}», ціль ${index + 1}: район брифінгу`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await installFakeAudio(page);
    await openScenario(page);
    const mirror = new CoreMirror(0, 'норма', scenarioParty(scenario));
    await page.locator('#btn-start-scenarios').click();
    await page.locator(`.scenario-item[data-scenario="${scenario}"]`).click();
    await expect(page.locator('#geo-panel')).toBeVisible();
    const targets = mirror.targets();
    expect(targets.length, 'у сценарії достатньо цілей').toBeGreaterThan(index);
    await expect(page.locator('#ops button.mission')).toHaveCount(targets.length);
    // до бою фон району не грає (геосцена — без фону)
    expect(bedView(await audio(page))).toBeNull();
    await page.locator('#ops button.mission').nth(index).click();
    await page.locator('#btn-deploy').click();
    const mission = mirror.launch(targets[index]!.id);
    await expect(page.locator('#battle-panel')).toBeVisible();
    expect(mission.briefing.region, 'ціль сценарію на мапі району').toBe(want);
    await expect.poll(async () => bedView(await audio(page)) !== null, { timeout: 10_000 }).toBe(true);
    const got = bedView(await audio(page))!;
    // шум — власний району (ясно) або погодний; п36.2 (Т.368, беклог 366 (а)): точна погода брифінгу — оракул `skyOf`
    const sky = skyOf(mission.briefing)!;
    const noise = { filter: got.filter, freq: got.freq };
    expect(noise, `шум фону «${want}», погода «${sky}»`).toEqual(sky === 'clear' ? CLEAR[want]! : WEATHER[sky]);
    expect([...got.tones].sort((x, y) => x - y)).toEqual(TONES[want]);
    expect(errors).toEqual([]);
  });
}

test('п36.1: гейти фону покривають усі чотири райони', () => {
  // з літералів BEDS — без стану інших тестів (кожен бій звіряє свій район з літералом)
  expect(new Set(BEDS.map((b) => b[2])).size).toBe(4);
});

// п61.4 (Т.596, ADR-0318 п. 9): нові сцени музики — проводка `main.ts` (облога, бос, вікно результату)
test('п61.4: усі теми мають різні зрізи — гейт розрізняє «Пульс Брами», «Дзвони облоги» й кінцівки', () => {
  const cuts = Object.values(THEMES)
    .flat()
    .map((t) => t.cutoff);
  expect(new Set(cuts).size).toBe(cuts.length);
});

test('п61.4: фінал з Аватаром — «Пульс Брами»', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installFakeAudio(page);
  await openScenario(page);
  await page.locator('#btn-start-scenarios').click(); // жест
  await page.locator('.scenario-item[data-scenario="source"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  await page.locator('#btn-finale').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect.poll(async () => musicCutoff(await audio(page)), { timeout: 30_000 }).toBe(THEMES.boss[0]!.cutoff);
  expect(errors).toEqual([]);
});

test('п61.4: кінець бою — кінцівка за результатом, 2 такти один раз, далі тиша', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installFakeAudio(page);
  await openScenario(page);
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="kinds"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  await page.locator('#ops button.mission').first().click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await page.locator('#btn-auto-battle').click();
  await expect(page.locator('#bresult .rcard')).toBeVisible({ timeout: 150_000 });
  const win = await page.locator('#bresult .banner.win').count();
  const end = THEMES.end[win > 0 ? 0 : 1]!;
  await expect.poll(async () => musicCutoff(await audio(page)), { timeout: 30_000 }).toBe(end.cutoff);
  // зріз ставиться на першому кроці кожного такту: кінцівка — рівно 2 такти, після неї нот немає
  await page.waitForTimeout(Math.ceil((2 * 4 * 60 * 1000) / end.bpm) + 2500);
  const f = (await audio(page)).nodes.find((n) => n.kind === 'biquad')!;
  const bars = f.params['frequency']!.filter((c) => c[0] === 'setValueAtTime' && c[1] === end.cutoff).length;
  expect(bars, 'кінцівка — 2 такти, не петля').toBe(2);
  expect(errors).toEqual([]);
});

// критерій 8: «Музика» вимкнено — ні теми боса, ні кінцівки; зріз фільтра шини музики не ставиться
test('п61.5: «Музика» вимкнено — фінал з Аватаром без теми боса', async ({ page }) => {
  await installFakeAudio(page);
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.music', '0'));
  await openScenario(page);
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="source"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  await page.locator('#btn-finale').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  // довше за 2 такти «Пульсу Брами» (132 уд./хв ≈ 3,6 с) із запасом: увімкнена музика за цей час уже ставила б зріз
  await page.waitForTimeout(Math.ceil((2 * 4 * 60 * 1000) / THEMES.boss[0]!.bpm) + 2500);
  const a = await audio(page);
  expect(a.contexts, 'звук запущено (жест), вимкнено саме музику').toBeGreaterThan(0);
  expect(musicCutoff(a), 'жодної теми музики').toBeNull();
});

test.describe('п61.4: «Облога міста»', () => {
  let siege = '';
  test.beforeAll(() => {
    const p = createParty(2, 'легкий');
    simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: p });
    expect(p.campaign.status).toBe('перемога');
    enterSiege(p);
    storyTick(p, p.story);
    botStoryStep(p, p.story);
    siege = serializeParty(p);
  });
  test('геосцена під час облоги — «Дзвони облоги»', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await installFakeAudio(page);
    await page.addInitScript((s) => localStorage.setItem('rubezh.save.1', s), siege);
    await openScenario(page);
    await page.locator('#btn-start-continue').click(); // жест
    await expect(page.locator('#geo-panel')).toBeVisible();
    await expect.poll(async () => musicCutoff(await audio(page)), { timeout: 30_000 }).toBe(THEMES.siege[0]!.cutoff);
    expect(errors).toEqual([]);
  });
});
