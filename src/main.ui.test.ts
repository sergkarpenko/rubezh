// @vitest-environment jsdom
/// <reference types="vite/client" />
// src/main.ui.test.ts
// П7 (переробка, ADR-0013): DOM-тести UI-шару main.ts через jsdom.
// Розмітку беремо з реального index.html (без дублювання — дрейф розмітки
// ловиться тестом). Канва — no-op заглушка: jsdom без нативного canvas не
// рендерить 2D, а main.ts при null-контексті рано виходить з renderGeo/
// renderBattle і не оновлює DOM поруч із канвою; заглушка тримає кнопки/тексти
// живими. Малювання далі валідується візуально (прев'ю).
// П6.2 (ADR-0027): тести каркаса — топбар (чипи балансу/боєготових),
// фокусна зона (гео/бій), журнал з фільтрами-вкладками.
// П6.3 (ADR-0027): бойова фокусна зона — контекст-стрічка бою, керування
// під бойовищем, приглушена колонка стану в бою, збереження лише на геосцені.
// П6.4 (ADR-0027): керування — гарячі клавіші 1/2/3/O/E/Esc (поля вводу
// ігнорують) і тач-патерн «тап — прев'ю — повторний тап у ту саму
// клітинку — хід» (мишка — той самий патерн, click).
// П13.3 (ADR-0067): авто-бій — покрокове відтворення; фейк-таймери прокручують паузи
// між діями ботів, поки бій не дійде до результату (банер у #bresult).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// index.html — через ?raw-імпорт (vitest/vite): без node:fs і process.cwd(), тож
// @types/node не потрібен (ADR-0012 — нових залежностей немає; tsconfig.json не чіпаємо).
import htmlRaw from '../index.html?raw';
import { CSS } from './styles/styles';
// П12.5 (ADR-0065): числа тверджень — з констант каталогів ядра (одне місце
// правди), не дублі руками.
import { HEAVY_ARMOR_AP_PENALTY, OPTICS_ACCURACY_BONUS } from './core/workshop';
import { GRENADE_DAMAGE, HEAL_AMOUNT, HIT_CHANCE_CAP } from './core/combat';
import { GUN_MODULE_DAMAGE } from './core/intercept';
import { THREAT_MAX, campaignTick } from './core/campaign';
import { completeGate } from './core/assault';
import { completeHeart, completeSeal, enterSecondGoal } from './core/second-goal';
import { SORTIES, completeFinale, completeSortie, enterHoldCity, enterThirdGoal } from './core/third-goal';
import { REGION_IDS } from './core/regions';
import { createParty, serializeParty } from './core/save';
import { bigPortraitUrl, portraitCell, portraitKey } from './ui/portrait';
import type { AnimEngine } from './core/render-core';
import { missionSceneUrl } from './ui/mission-scene';

// п26.4 (ADR-0216): флоу сторінки — на класичних кутах висадки (2, 2) → (17, 2) без засідки: тести перевіряють
// елементи сторінки на клітинках зони висадки; висадку за сідом перевіряють тести ядра (src/core/situations.test.ts)
// і сценарії e2e (справжня сторінка).
vi.mock('./core/landing', async (orig) => {
  const m = await orig<typeof import('./core/landing')>();
  return { ...m, missionLanding: () => ({ squad: { x: 2, y: 2 }, enemy: { x: 17, y: 2 }, ambush: false }) };
});

// Т.218: складність у «Новій партії» — радіогрупа карток (обрана / вибрати)
function presetOf(): string | undefined {
  return document.querySelector<HTMLInputElement>('input[name="new-game-preset"]:checked')?.value;
}
function pickPreset(v: string): void {
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="new-game-preset"]')) r.checked = r.value === v;
}

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const btn = (id: string): HTMLButtonElement => $(id) as HTMLButtonElement;
// п20.4 (ADR-0168): «Запустити місію» і «Атакувати Браму» відкривають вікно спорядження — «Висадити загін»
const deploy = (): void => document.querySelector<HTMLButtonElement>('#btn-deploy')?.click();
// ADR-0358 п. 12: найм — «Вербувати» і «Взяти в загін» на картці новобранця
const recruit = (): void => ['btn-hire', 'btn-recruit'].forEach((id) => document.getElementById(id)!.click());
// Т.130: вибраний боєць — підпис вибраної картки смуги загону (замість плашки «Юніт»)
const unitLabel = (): string => document.querySelector('#bsquad .sq-card.sel')?.getAttribute('aria-label') ?? 'не вибраний';

// П13.3 (ADR-0067): авто-бій — покрокове відтворення; фейк-таймери прокручують
// паузи між діями політика-ядра-за-гравця, поки бій не дійде до результату
// (btn-auto-battle disabled у renderBattle після finishBattle).
// Флоу «Авто → Стоп → ручна дія → Авто» — критерій 1 П13.3.
// Т.73: jsdom ставить focus() у чергу через setImmediate, а також setInterval рендерингу
// (Window._requestFocusFixup) — їх не підробляємо, щоб лічильник таймерів
// (vi.getTimerCount) рахував лише таймери гри (авто-бій, підсумок ходу), а не фокус у вікнах поверх бою.
const PAGE_FAKE_TIMERS = {
  toNotFake: ['setImmediate', 'clearImmediate', 'setInterval', 'clearInterval'],
} as Parameters<typeof vi.useFakeTimers>[0];
const AUTO_STEP_MS = 200;
// jsdom ≥ 31.1: зміна стилю (classList) ставить кадр рендерингу — setTimeout(1000 / 60) з RenderingScheduler,
// який фейк-таймери теж рахують, а виключити його окремо не можна. Перед перевіркою «таймерів гри немає»
// прокручуємо один кадр (17 мс < AUTO_PAUSE_MS 160 мс у src/ui/auto-battle.ts): кадр jsdom минає, пауза авто-бою лишилась би.
function gameTimerCount(): number {
  vi.advanceTimersByTime(17);
  return vi.getTimerCount();
}
// signal — тест, що впав за тайм-аутом: його тіло живе далі й клікало б сторінку наступного, тож бій тут обривається
async function runAutoSteps(signal?: AbortSignal): Promise<void> {
  for (let i = 0; i < 6000 && !btn('btn-auto-battle').disabled; i++) {
    signal?.throwIfAborted();
    await vi.advanceTimersByTimeAsync(AUTO_STEP_MS);
  }
  signal?.throwIfAborted();
}
// п16.4 (ADR-0147, EARS 4): «← Повернутись на геосцену»; підвищений до «Боєць» без ролі отримує вікно
// вибору ролі (п22.3 — і гілки; Esc і клік поза ним не закривають) — тест обирає першу кнопку, доки вікно відкривається.
// ADR-0358 п. 15: спершу картки пам'яті загиблих — «Далі», доки картка є.
function closeBattle(): void {
  btn('btn-close').click();
  for (let i = 0; i < 12 && !$('profile-dialog').classList.contains('hidden'); i++) btn('btn-profile-close').click();
  for (let i = 0; i < 12 && !$('role-dialog').classList.contains('hidden'); i++)
    ($('role-dialog').querySelector('.role-pick') as HTMLButtonElement).click();
}

async function runAutoBattle(signal?: AbortSignal): Promise<void> {
  vi.useFakeTimers(PAGE_FAKE_TIMERS);
  try {
    btn('btn-auto-battle').click();
    await runAutoSteps(signal);
  } finally {
    if (!signal?.aborted) vi.useRealTimers(); // обірваний бій не чіпає таймерів наступного тесту
  }
}

// П12.2 (ADR-0065): хелпер запуску партії через новий флоу — стартовий екран →
// діалог нової партії (інпути сіду/пресету мігрували з топбара в діалог).
// Заміняє прямий старт btn-new: ті самі сід/складність, твердження-контракти
// флоу не послаблює.
// Т.43: «+1 доба» тепер зупиняється на виявленні й приземленні зонда, тож
// «минула рівно доба» в тестах — 48 кліків «+1 тік» (той самий стан, що давав
// один клік «+1 доба» до Т.43); твердження тестів не змінено.
function passDay(): void {
  for (let i = 0; i < 48; i++) btn('btn-tick').click();
}

// Т.73: під вікном «Як грати» першого візиту бій не відповідає на плитки й клавіші — гравець спершу закриває
// його «Грати» (мишею кнопку «Нова партія» під вікном не натиснути); так само й тут.
function startParty(seed = '42', preset = 'норма'): void {
  if (!$('help-screen').classList.contains('hidden')) btn('btn-help-close').click();
  btn('btn-start-new').click();
  ($('new-game-seed') as HTMLInputElement).value = seed;
  pickPreset(preset);
  btn('btn-new-game-start').click();
}

// П6.14: журнал операцій малювання no-op контексту (fillText/strokeRect/...) —
// рамки валідних цілей і плашки шансу assertions робимо по ньому.
const canvasOps: string[] = [];

// jsdom у цьому середовищі не створює Storage (window.localStorage — undefined),
// тому ставимо in-memory заміну ДО імпорту main.ts: ADR-0026 — тести на моках
// сховища; «недоступне сховище» (приватний режим) — окрема гілка main.ts.
const STORY_KEY = 'rubezh.settings.story'; // = STORY_STORE_KEY (src/ui/story-card.ts) — до імпорту main.ts
class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    // п27.3 (ADR-0222): ключ «сюжетні картки вимкнено» переживає очищення слотів — сценарії сторінки рухають час
    // без вікна картки (як e2e); блок «п27.3» вмикає картки сам і повертає ключ
    const story = this.data.get(STORY_KEY);
    this.data.clear();
    if (story !== undefined) this.data.set(STORY_KEY, story);
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}
const memoryStorage = new MemoryStorage();
memoryStorage.setItem(STORY_KEY, 'off');
Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true });
Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });

beforeAll(async () => {
  // П6.16: jsdom надає requestAnimationFrame — у цьому середовищі він
  // недетермінований, тому стабимо його як відсутній ДО імпорту main.ts:
  // main.ts при імпорті зафіксує hasRaf = false (той самий патерн П6.8 —
  // «без rAF анімації не ставляться у чергу»), і покроковий авто-бій крокує
  // лише таймерами пауз (фейк-таймери у runAutoBattle). rAF-гілку рушія
  // (onIdle → пауза) покриває render.test.ts на фейковому планувальнику.
  vi.stubGlobal('requestAnimationFrame', undefined);
  vi.stubGlobal('cancelAnimationFrame', undefined);
  // No-op контекст малювання (П6.14: з журналом операцій — рамки цілей і
  // плашки шансу перевіряються рядком «метод(аргументи)»): усі виклики —
  // порожні, присвоєння властивостей — так.
  const noopCtx = new Proxy(
    {},
    {
      get:
        (_t, p) =>
        (...args: unknown[]) => {
          canvasOps.push(String(p) + '(' + args.map((a) => String(a)).join(',') + ')');
          return undefined;
        },
      set: (_t, p, v) => {
        canvasOps.push('set:' + String(p) + '=' + String(v));
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;
  const proto = HTMLCanvasElement.prototype as unknown as {
    getContext: () => CanvasRenderingContext2D;
    getBoundingClientRect: (this: HTMLCanvasElement) => DOMRect;
  };
  proto.getContext = () => noopCtx;
  // Клік-математика: канва розтягнута на 1:1, клітинка = width/20 (BCELL).
  proto.getBoundingClientRect = function (this: HTMLCanvasElement): DOMRect {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: this.width,
      height: this.height,
      right: this.width,
      bottom: this.height,
      toJSON: () => '',
    } as DOMRect;
  };
});

// Т.106 (кандидат 13): кожен блок describe — на свіжій сторінці. До Т.106 main.ts імпортувався
// один раз на файл, і блоки ділили партію, сховище, відкриті вікна й таймери: з
// `--sequence.shuffle` падало 33–35 тестів (сіди 1–3). Тепер mountPage перед блоком знімає обробники
// document/window попереднього модуля, чистить сховище й журнал канви, ставить свіжу розмітку і
// заново імпортує main.ts (vi.resetModules) — блок не бачить, що робили блоки до нього.
type Listener = [EventTarget, string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined];
let pageListeners: Listener[] = [];
// Т.106: клас рушія анімацій того модуля render-core, який імпортував свіжий main.ts (після
// vi.resetModules статичний імпорт файла тестів — уже інший клас, і шпигун на ньому нічого не бачить).
let PageAnimEngine: typeof AnimEngine;
async function mountPage(): Promise<void> {
  vi.useRealTimers(); // відкладені фейк-таймери попереднього блоку (авто-бій, плашка ходу) скинуто
  for (const [t, type, fn, opts] of pageListeners) t.removeEventListener(type, fn, opts);
  pageListeners = [];
  memoryStorage.clear(); // сейви, налаштування, позначка першого візиту «Як грати»
  canvasOps.length = 0;
  // Реальна розмітка: body з index.html (script через innerHTML не виконується).
  document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
  // Обробники main.ts на document і window живуть довше за розмітку — записуємо їх, щоб зняти
  // перед наступним блоком (інакше старий модуль відповідав би на клавіші поруч із новим).
  const targets: EventTarget[] = [document, window];
  const spies = targets.map((t) => {
    // Т.131: власний метод цілі — EventTarget.prototype не приймає window jsdom (слухач resize у main.ts)
    const own = t.addEventListener.bind(t);
    return vi.spyOn(t, 'addEventListener').mockImplementation(function (this: EventTarget, type, fn, opts) {
      if (fn) pageListeners.push([t, type, fn, opts]);
      own(type, fn, opts);
    });
  });
  // п55.7 (Т.532, ADR-0301 п. 1): мова першого запуску — за мовою браузера (jsdom — en-US); сторінка тестів — українською
  Object.defineProperty(navigator, 'languages', { value: ['uk-UA'], configurable: true });
  try {
    vi.resetModules();
    // Імпортуємо main.ts ПІСЛЯ розмітки: на рівні модуля він прив'язує обробники
    // (за typeof document) і робить перший renderAll.
    await import('./main');
    ({ AnimEngine: PageAnimEngine } = await import('./core/render-core'));
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

// Т.106: блок тестів сторінки — describe зі свіжою сторінкою (mountPage) перед першим тестом.
// Блоки між собою незалежні: `npx vitest run src/main.ui.test.ts --sequence.shuffle` перемішує їх і
// зелений, кожен блок зелений і поодинці (`-t "^<назва блоку> "`, дужки й крапки в назві — екранувати). Тести всередині блоку йдуть у
// заданому порядку (`shuffle: false`); з Т.107 тест `describePage` не продовжує стан попереднього — такі блоки — `describeScenario`.
function describePage(name: string, fn: () => void): void {
  describe(name, { shuffle: false }, () => {
    beforeAll(mountPage);
    fn();
  });
}

// Т.107 (кандидат 13, далі): блок-сценарій — тести блоку є кроками одного сценарію, кожен продовжує стан
// попереднього (партія, бій, сейв, годинник). До Т.107 такий тест поодинці (`-t` на назву тесту) падав: стану
// попередніх кроків не було. Тепер крок спершу проганяє тіла попередніх кроків блоку, яких на цій сторінці ще
// не було, — з їхніми твердженнями; у повному прогоні вони вже пройдені, і крок іде одразу. Сценарій і
// твердження ті самі, а кожен тест зелений і поодинці. Крок, що впав у повному прогоні, наступні не повторюють.
// Межі: повторюються лише тіла кроків — хуки `beforeEach` і `retry` у блоці-сценарії не підходять; падіння
// попереднього кроку поодинці звітується під назвою запущеного тесту (стек — на рядку повтору нижче).
// Тайм-аут кроку — сума тайм-аутів кроків до нього включно (поодинці крок робить і їхню роботу); ціна — у
// повному прогоні завислий пізній крок падає пізніше (у блоці з 14 кроків — через 70 с замість 5 с).
type StepBody = () => void | Promise<void>;
type Step = (name: string, fn: StepBody, timeout?: number) => void;
type Register = (name: string, fn: () => Promise<void>, timeout: number) => void;
const STEP_TIMEOUT = 5_000; // типовий тайм-аут тесту vitest
function scenarioSteps(register: Register): Step {
  const bodies: StepBody[] = [];
  let total = 0; // сума тайм-аутів зареєстрованих кроків
  let done = 0; // скільки кроків уже пройдено на цій сторінці
  return (stepName, body, timeout) => {
    const i = bodies.push(body) - 1;
    total += timeout ?? STEP_TIMEOUT;
    register(
      stepName,
      async () => {
        while (done < i) await bodies[done++]();
        done = i + 1;
        await body();
      },
      total
    );
  };
}
function describeScenario(name: string, fn: (step: Step) => void): void {
  describePage(name, () => fn(scenarioSteps((n, f, t) => it(n, f, t))));
}

// п47.4 (Т.460, ADR-0287 п. 3): розклад рахунку — плитки; рядок дослівно — з їхніх aria-label
const scoreTilesLabel = (id: string): string =>
  [...document.getElementById(id)!.querySelectorAll('.score-tile')].map((t) => t.getAttribute('aria-label')).join(' · ');

// Сейв, метадані якого читаються (слот лишається в переліку й останнім), а розбір партії відмовляє: рішення доктрини є,
// показана, а її картка ще чекає вибору в черзі (#762). Перевірка формату такого не ловить — лише зібрана партія.
function unloadable(good: string): unknown {
  const bad = JSON.parse(good) as { state: { campaign: Record<string, unknown>; story: { seen: string[]; queue: unknown[] } } };
  bad.state.campaign.doctrine = 'watch';
  bad.state.story.seen.push('doctrine');
  bad.state.story.queue.push({ card: 'doctrine', choice: true });
  return bad;
}

// Т.107: механізм повтору — окремо від сторінки. У повному прогоні (CI) кроки не повторюються, тож поломку
// повтору ловить лише цей тест: кроки реєструються у фейковий `register`, і тест запускає їх як поодинці.
describe('Т.107: scenarioSteps — крок поодинці проганяє попередні', () => {
  const build = (): { runs: Array<() => Promise<void>>; timeouts: number[]; log: number[] } => {
    const runs: Array<() => Promise<void>> = [];
    const timeouts: number[] = [];
    const log: number[] = [];
    const step = scenarioSteps((_n, f, t) => {
      runs.push(f);
      timeouts.push(t);
    });
    step('a', () => void log.push(0));
    step('b', () => void log.push(1), 30_000);
    step('c', () => void log.push(2));
    return { runs, timeouts, log };
  };

  it('поодинці — попередні кроки по разу, у порядку; повний прогін — кожен крок по разу', async () => {
    const alone = build();
    await alone.runs[2]();
    expect(alone.log).toEqual([0, 1, 2]);
    const full = build();
    for (const run of full.runs) await run();
    expect(full.log).toEqual([0, 1, 2]);
  });

  it('крок, що впав, не повторюється; тайм-аут — сума тайм-аутів кроків до нього', async () => {
    const { runs, timeouts, log } = build();
    expect(timeouts).toEqual([5_000, 35_000, 40_000]);
    const failing = scenarioSteps((_n, f) => runs.push(f));
    failing('впаде', () => {
      log.push(9);
      throw new Error('крок');
    });
    failing('наступний', () => void log.push(10));
    await expect(runs[3]()).rejects.toThrow('крок');
    await runs[4]();
    expect(log).toEqual([9, 10]);
  });
});

// П12.2 (ADR-0065): критичний флоу екранів — «старт → нова партія → меню →
// стартовий екран → продовжити». Детермінізм: сід 42; сейв/завантаження через
// реальну панель (ADR-0026); переходи — без rAF-анімацій, 0 перерисовок
// канви (ADR-0029). Стартовий стан (порожні слоти, «Як грати» першого візиту)
// — свіжий у кожному блоці (Т.106, mountPage), тут лише перевіряється.
describeScenario('П12.2: флоу стартового екрана і навігації (ADR-0065, ADR-0013)', (step) => {
  step('стартовий екран: логотип, меню, версія; партії немає; «Продовжити» вимкнено без сейвів', () => {
    // перший візит (П9.1): «Як грати» показано поверх стартового екрана
    expect($('help-screen').classList.contains('hidden')).toBe(false);
    btn('btn-help-close').click();
    // ADR-0065: сторінка → стартовий екран; каркас гри приховано
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    expect($('topbar').classList.contains('hidden')).toBe(true);
    expect($('layout').classList.contains('hidden')).toBe(true);
    expect($('start-logo').textContent).toBe('РУБІЖ');
    expect((document.querySelector('.start-version') as HTMLElement).textContent).toContain('Версія'); // ADR-0054
    // партію не створено: панелі топбара/колонки не відрендерені (idle → 0 перерисовок)
    expect($('money').textContent).toBe('—');
    expect($('clock').textContent).toBe('—');
    btn('btn-tick').click(); // кнопки гра-шару без партії — no-op
    expect($('clock').textContent).toBe('—');
    // EARS Фази 12: без сейвів «Продовжити» недоступний з причиною
    expect(btn('btn-start-continue').disabled).toBe(true);
    expect(btn('btn-start-continue').title).toBe('Немає збережених партій');
    // П12.3 (ADR-0065/0059): тумблер звуку мігрував з топбара у вікно
    // «Налаштування» — зі стартового екрана
    expect(document.getElementById('btn-sound')).toBeNull(); // топбар більше не тримає тумблер
    btn('btn-start-settings').click();
    expect($('settings-dialog').classList.contains('hidden')).toBe(false);
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true'); // тумблер тепер у вікні
    btn('settings-sound').click(); // вимк — одразу в localStorage поза сейвом (ADR-0026)
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem('rubezh.settings.sound')).toBe('0');
    btn('settings-close').click();
    expect($('settings-dialog').classList.contains('hidden')).toBe(true);
    btn('btn-start-settings').click(); // повернути стан — дефолт «увімк» (ADR-0059)
    btn('settings-sound').click();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem('rubezh.settings.sound')).toBe('1');
    // п27.5 (ADR-0224): тумблер «Музика» під «Звуком» — ключ rubezh.settings.music поза сейвом, типово увімкнено
    expect(btn('settings-music').getAttribute('aria-checked')).toBe('true');
    btn('settings-music').click();
    expect(btn('settings-music').getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem('rubezh.settings.music')).toBe('0');
    btn('settings-music').click();
    expect(localStorage.getItem('rubezh.settings.music')).toBe('1');
    btn('settings-close').click();
  });

  step('«Нова партія»: діалог сід/складність → ігровий екран (EARS Фази 12, ADR-0033)', () => {
    btn('btn-start-new').click();
    expect($('new-game-dialog').classList.contains('hidden')).toBe(false);
    expect(($('new-game-seed') as HTMLInputElement).value).toBe('42'); // дефолти діалогу
    expect(presetOf()).toBe('норма');
    btn('btn-new-game-start').click();
    expect($('new-game-dialog').classList.contains('hidden')).toBe(true);
    expect($('start-screen').classList.contains('hidden')).toBe(true); // ігровий екран
    expect($('topbar').classList.contains('hidden')).toBe(false);
    expect($('layout').classList.contains('hidden')).toBe(false);
    expect($('log').textContent).toContain('Нова партія (сід 42, складність «норма»)');
    expect($('clock').textContent).toBe('Д1 00:00');
    expect($('money').textContent).toBe('300');
    expect($('roster').textContent).toContain('6 оперативників (6 боєготових)');
  });

  step('сейв у флоу: тики → слот 1 (ADR-0026)', () => {
    for (let i = 0; i < 3; i++) btn('btn-tick').click();
    expect($('clock').textContent).toBe('Д1 01:30');
    btn('btn-save-1').click();
    expect($('log').textContent).toContain('Збережено: слот 1');
    expect(localStorage.getItem('rubezh.save.1')).not.toBeNull();
  });

  step('меню → вихід: незбережені дії — підтвердження; переходи без перерисовок (критерій 3)', () => {
    for (let i = 0; i < 2; i++) btn('btn-tick').click(); // дії після сейву — бруд
    expect($('clock').textContent).toBe('Д1 02:30');
    const opsBefore = canvasOps.length;
    btn('btn-menu').click();
    expect($('game-menu').classList.contains('hidden')).toBe(false);
    // П12.3: «Налаштування» з меню гри — меню закривається, вікно відкривається
    btn('btn-menu-settings').click();
    expect($('game-menu').classList.contains('hidden')).toBe(true); // один діалог (ADR-0065)
    expect($('settings-dialog').classList.contains('hidden')).toBe(false);
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true'); // стан з минулих тестів
    btn('settings-close').click();
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(false); // підтвердження
    expect($('start-screen').classList.contains('hidden')).toBe(true); // виходу ще не було
    btn('btn-exit-no').click(); // скасування — лишаємось у грі
    expect($('exit-confirm').classList.contains('hidden')).toBe(true);
    expect($('clock').textContent).toBe('Д1 02:30');
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    btn('btn-exit-yes').click(); // вихід без збереження
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    expect($('topbar').classList.contains('hidden')).toBe(true);
    // діалоги і переходи екранів — 0 перерисовок канви (без rAF, ADR-0029)
    expect(canvasOps.length).toBe(opsBefore);
  });

  step('«Продовжити»: останній слот завантажується, стан сейву відновлено (критерії 1–2)', () => {
    expect(btn('btn-start-continue').disabled).toBe(false); // сейв у слоті 1
    expect(btn('btn-start-continue').title).not.toContain('Немає');
    // Т.361 (рішення власника «Після кожної зміни»): вихід без збереження не губить ходу — найсвіжіший слот
    // «Авто» (Д1 02:30, після сейву в слот 1); тут перевіряємо ручний слот, тож «Авто» прибрано
    expect(localStorage.getItem('rubezh.save.auto')).toContain('"savedAt"');
    localStorage.removeItem('rubezh.save.auto');
    btn('btn-start-continue').click();
    expect($('start-screen').classList.contains('hidden')).toBe(true); // знову гра
    expect($('log').textContent).toContain('Завантажено: слот 1');
    expect($('clock').textContent).toBe('Д1 01:30'); // стан точки збереження
    expect($('money').textContent).toBe('300');
    expect($('roster').textContent).toContain('6 оперативників (6 боєготових)');
  });

  step('вихід без дій після завантаження — без підтвердження; «Як грати» з меню', () => {
    btn('btn-menu').click();
    btn('btn-menu-help').click();
    expect($('help-screen').classList.contains('hidden')).toBe(false);
    btn('btn-help-close').click();
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(true); // змін немає — миттєво
    expect($('start-screen').classList.contains('hidden')).toBe(false);
  });
});

describeScenario('UI-флоу прев’ю: геосцена → місія → бій → результат (ADR-0013)', (step) => {
  step('нова партія через флоу: стартовий стан гри — годинник, ростер, фінанси, панель бою прихована', () => {
    // П12.2: партія через хелпер флоу (стартовий екран → діалог); ініціалізацію
    // без партії покрито describe'ом П12.2 вище
    startParty();
    expect($('clock').textContent).toBe('Д1 00:00');
    expect($('roster').textContent).toContain('6 оперативників (6 боєготових)');
    expect($('money').textContent).toBe('300');
    expect($('ready').textContent).toBe('6/6'); // П6.2: чип боєготових у топбарі
    expect($('money-rate').textContent).toBe('+75/д'); // п42.2 (ADR-0281, Ф-А): панель «Фінанси» прибрано — дотація в чипі
    expect(document.getElementById('money-card')).toBeNull();
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    expect($('geo-panel').classList.contains('hidden')).toBe(false);
    expect(btn('btn-tick').disabled).toBe(false);
  });

  // П9.1 (EARS Фази 9): показ першого візиту — у describe П12.2 (перед закриттям);
  // тут — кнопка «?» у топбарі відкриває/закриває будь-коли.
  step('П9.1: «?» у топбарі відкриває/закриває «Як грати»', () => {
    btn('btn-help').click(); // кнопка «?» у топбарі — будь-коли
    expect($('help-screen').classList.contains('hidden')).toBe(false);
    btn('btn-help-close').click();
    expect($('help-screen').classList.contains('hidden')).toBe(true);
  });

  step('btn-tick: +30 хв; btn-day: +1 доба із зупинкою на виявленні зонда (Т.43)', () => {
    btn('btn-tick').click();
    expect($('clock').textContent).toBe('Д1 00:30');
    expect(document.querySelectorAll('#ops [id^="op-probe-"]').length).toBe(0);
    // сід 42: перший зонд виявлено о 09:30 першої доби — «+1 доба» стає тут
    btn('btn-day').click();
    expect($('clock').textContent).toBe('Д1 09:30');
    expect(document.querySelectorAll('#ops [id^="op-probe-"]').length).toBe(1);
    // наступний клік іде далі й стає на приземленні цього зонда (вікно місії відкрите)
    btn('btn-day').click();
    expect($('clock').textContent).toBe('Д1 11:00');
    expect(document.querySelector('#ops button.mission')).not.toBeNull();
  });

  step('нова партія зі сідом: годинник і журнал', () => {
    startParty();
    expect($('clock').textContent).toBe('Д1 00:00');
    expect($('log').textContent).toContain('Нова партія (сід 42, складність «норма»)');
  });

  step('П8.4a: вибір «легкий» — нова партія з множниками легкого рівня', () => {
    startParty('42', 'легкий');
    // журнал фіксує пресет; стартові кошти 300 × 1.2 = 360 (П8.4, ADR-0033)
    expect($('log').textContent).toContain('складність «легкий»');
    expect($('money').textContent).toBe('360');
    // повертаємо «норму»: наступні тести очікують дефолтний баланс і HP 10
    startParty();
    expect($('money').textContent).toBe('300');
  });

  step('П10.3: вибір «складний» — нова партія з множниками складного рівня', () => {
    startParty('42', 'складний');
    expect($('log').textContent).toContain('складність «складний»');
    // економіка ×0.9 (П10.4): стартові кошти 300 → 270
    expect($('money').textContent).toBe('270');
    // Т.7: ставки — фактичні за пресетом (з ядра, не з розмітки); п42.2: у чипі «Баланс» і його підказці
    expect($('money-rate').textContent).toBe('+68/д');
    expect($('money-chip').title).toBe('Дотація 68/добу · премії за місію 99/153');
    expect($('btn-hire').textContent).toBe('＋ Вербувати · 72'); // п23.2: 90 × 0,8 — бонус «Нетрі» (довіра 100)
    // повертаємо «норму»: наступні тести очікують дефолтний баланс
    startParty();
    expect($('money').textContent).toBe('300');
  });

  step('радар: тіки до виявленого приземленого НЛО → кнопка місії (детерміновано)', () => {
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true); // сід 42: виявлений НЛО приземлюється в межах ліміту
    // п28.2 (ADR-0228 п. 7): кнопка місії — у панелі «Операції» під мапою, без вкладки колонки
    expect(document.querySelector('button.mission')!.closest('section')!.id).toBe('ops-panel');
  });

  step('Т.7: розмітка без службового підпису в шапці і без зашитих чисел економіки', () => {
    const doc = new DOMParser().parseFromString(htmlRaw, 'text/html');
    expect(doc.querySelector('#topbar > div')!.textContent!.trim()).toBe('РУБІЖ');
    expect(htmlRaw).not.toContain("прев'ю · фаза");
    expect(doc.getElementById('money-rate')!.textContent).toBe('');
    expect(doc.getElementById('btn-hire')!.textContent).not.toMatch(/\d/);
  });

  step('п20.4 (ADR-0168, EARS 7): «Запустити місію» — вікно спорядження; Esc — без бою, фокус на кнопку місії', () => {
    const m = document.querySelector('button.mission') as HTMLButtonElement;
    m.focus();
    m.click();
    expect($('loadout-dialog').classList.contains('hidden')).toBe(false);
    expect(document.activeElement?.id).toBe('loadout-title');
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    expect(btn('btn-event').disabled).toBe(false); // вікно — ще не бій
    // аудит PR #531: вікно — у OVERLAY_IDS: пробіл час не рухає
    const clockBefore = $('clock').textContent;
    const ev = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect([ev.defaultPrevented, $('clock').textContent]).toEqual([false, clockBefore]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('loadout-dialog').classList.contains('hidden')).toBe(true);
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    expect(document.activeElement?.id).toBe(m.id);
  });

  step('ADR-0358: профіль бійця — з ростера й над вікном спорядження; Esc закриває лише його, фокус — на бюст', () => {
    const shown = (id: string): boolean => !$(id).classList.contains('hidden');
    const key = (k: string): KeyboardEvent => {
      const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      (document.activeElement ?? document).dispatchEvent(ev);
      return ev;
    };
    const face = document.querySelector<HTMLButtonElement>('#roster .soldier:not([hidden]) .s-face')!; // ADR-0364: картка обраного
    face.click();
    expect(shown('profile-dialog')).toBe(true);
    expect($('profile-title').textContent).toBe(face.getAttribute('aria-label'));
    const clockBefore = $('clock').textContent;
    key(' '); // вікно — у переліку OVERLAY_IDS: пробіл час не рухає
    expect($('clock').textContent).toBe(clockBefore);
    expect([key('Tab').defaultPrevented, document.activeElement?.id]).toEqual([true, 'btn-profile-close']); // пастка фокусу
    key('Escape');
    expect([shown('profile-dialog'), document.activeElement?.id]).toEqual([false, face.id]);

    (document.querySelector('button.mission') as HTMLButtonElement).click();
    const bust = document.querySelector<HTMLButtonElement>('.lo-card.on .lo-face')!;
    bust.click();
    expect([shown('profile-dialog'), shown('loadout-dialog')]).toEqual([true, true]);
    key('Escape');
    expect([shown('profile-dialog'), shown('loadout-dialog')]).toEqual([false, true]);
    expect(document.activeElement?.id).toBe(bust.id);
    key('Escape');
    expect(shown('loadout-dialog')).toBe(false);
  });

  step('запуск місії: панель бою відкрита, геосцена прихована, час геосцени заблоковано', () => {
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect($('geo-panel').classList.contains('hidden')).toBe(true); // П6.2: фокусна зона — бій (ADR-0027)
    expect($('bctx-turn').textContent).toContain('хід 1'); // П6.3: чий хід — у контекст-стрічці
    expect($('bctx-turn').textContent).toContain('загін');
    expect(btn('btn-tick').disabled).toBe(true);
    expect($('binfo').textContent).toContain('Ваш хід');
    expect($('log').textContent).toContain('Місія: загін висаджено');
  });

  step('вибір солдата кліком по бойовищу (клітина 2,2 — зона висадки)', () => {
    const cv = $('battle') as HTMLCanvasElement;
    cv.dispatchEvent(new MouseEvent('click', { clientX: 2 * 48 + 24, clientY: 2 * 48 + 24 }));
    expect($('binfo').textContent).toContain('HP 10/10');
    expect($('binfo').textContent).toContain('AP 10/10');
  });

  step('дозор: кнопка резервація AP, підказка в binfo', () => {
    btn('btn-ow').click();
    expect($('binfo').textContent).toContain('дозорі');
    expect($('binfo').textContent).toContain('AP 7/10');
  });

  step('кінець ходу: ШІ відпрацьовує синхронно, хід 2 гравцю', () => {
    btn('btn-end').click();
    expect($('bresult').textContent).toBe(''); // загін 3×10 HP виживає перший хід ШІ (сід 42)
    expect($('bctx-turn').textContent).toContain('хід 2'); // П6.3: стрічка відобразила хід 2
    expect($('binfo').textContent).toContain('Хід демонів Розриву відпрацьовано');
    expect($('bturn').className).toBe('done'); // Т.33: підсумок ходу — до першої дії гравця (без rAF плашки «діють» немає)
    expect($('bturn').textContent).toMatch(
      /^ХІД ДЕМОНІВ РОЗРИВУ — ПІДСУМОК(Демони не атакували\.|Пострілів по загону: \d+, влучань: \d+).*Демонів у полі зору: \d+$/
    );
    btn('btn-ow').click();
    expect($('bturn').className).toBe('hidden');
  });

  step('п75.4: кнопки «Тенета» і «Стрибок» під’єднано — без виробу причина в binfo', () => {
    for (const [id, item] of [
      ['btn-web', 'Тенета'],
      ['btn-blink', 'Стрибок'],
    ] as const) {
      btn(id).disabled = false; // у загоні виробу немає — кнопка вимкнена й прихована
      btn(id).click();
      expect($('binfo').textContent).toContain(`виробу «${item}» немає`);
    }
  });

  step('п26.3 (ADR-0215): «Позиція» — плитка і клавіша P перемикають режим «Авто» цього бою; Ctrl+P і утримана P — ні', () => {
    const pos = btn('btn-position');
    const key = (init: KeyboardEventInit): void =>
      void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true, ...init }));
    expect(pos.disabled).toBe(false);
    expect(pos.classList.contains('armed')).toBe(false); // місія — вимкнено зі старту
    expect(pos.getAttribute('aria-pressed')).toBe('false');
    expect(pos.querySelector('.tb-key')?.textContent).toBe('P');
    pos.click();
    expect(pos.classList.contains('armed')).toBe(true);
    expect(pos.getAttribute('aria-pressed')).toBe('true');
    key({ ctrlKey: true }); // друк сторінки — не перемикач
    key({ repeat: true });
    expect(pos.classList.contains('armed')).toBe(true);
    key({});
    expect(pos.classList.contains('armed')).toBe(false); // далі бій — як досі, без «Позиції»
  });

  step('П13.3 (ADR-0067): флоу «Авто → Стоп → ручна дія → Авто» — бій доведено до результату (критерій 1)', async () => {
    const cap = (): string => (document.querySelector('#btn-auto-battle .tb-cap') as HTMLElement | null)?.textContent ?? '';
    const cv = $('battle') as HTMLCanvasElement;
    const cellClick = (x: number, y: number): void => {
      cv.dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
    };
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      // Авто: політика ядра веде загін — покроково (перша дія одразу), не миттєво
      btn('btn-auto-battle').click();
      expect(cap()).toBe('Стоп'); // підпис плитки — стан драйвера
      expect(btn('btn-auto-battle').classList.contains('armed')).toBe(true); // підсвітка тривалості
      expect($('binfo').textContent).toContain('Авто-бій'); // стартове повідомлення драйвера
      expect($('bresult').textContent).toBe(''); // бій триває — не миттєвий прогін
      btn('btn-ow').click(); // ручне керування заблоковане під час авто-бою
      expect($('binfo').textContent).not.toContain('дозорі');
      // Стоп: завершує поточну дію (кроки атомарні), керування — назад гравцю
      btn('btn-auto-battle').click();
      expect(cap()).toBe('Авто');
      expect(btn('btn-auto-battle').classList.contains('armed')).toBe(false);
      // ручна дія з досягнутого стану: оперативник із AP у зоні висадки — дозор
      // (перша дія політики витратила AP одного солдата — перебираємо зони)
      let overwatched = false;
      for (const [x, y] of [
        [2, 2],
        [3, 2],
        [4, 2],
      ]) {
        cellClick(x, y);
        btn('btn-ow').click();
        if ($('binfo').textContent.includes('дозорі')) {
          overwatched = true;
          break;
        }
      }
      expect(overwatched).toBe(true);
      // Авто знову — з будь-якого моменту; доводимо бій до результату
      btn('btn-auto-battle').click();
      expect(cap()).toBe('Стоп');
      // Т.116 (варіант Б): в авто-бої — плашка, поки ходять демони, далі підсумок; темп той самий
      const plate = $('bturn');
      const stepUntil = async (ok: () => boolean): Promise<void> => {
        for (let i = 0; i < 600 && !ok() && !btn('btn-auto-battle').disabled; i++) await vi.advanceTimersByTimeAsync(AUTO_STEP_MS);
      };
      await stepUntil(() => plate.className === '');
      expect(plate.textContent).toBe('ХІД ДЕМОНІВ РОЗРИВУ…Демони діють. Зачекайте.'); // Т.117: в авто-бої пропуску немає
      expect($('bctx-turn').textContent).toBe('хід демонів Розриву');
      btn('btn-auto-battle').click(); // «Стоп» посеред ходу демонів — плашка «діють» зникає
      expect(plate.className).toBe('hidden');
      btn('btn-auto-battle').click(); // «Авто» — хід демонів триває, плашка знову
      expect(plate.className).toBe('');
      await stepUntil(() => plate.className === 'done');
      expect(plate.textContent).toMatch(
        /^ХІД ДЕМОНІВ РОЗРИВУ — ПІДСУМОК(Демони не атакували\.|Пострілів по загону: \d+, влучань: \d+).*Демонів у полі зору: \d+$/
      );
      expect(cap()).toBe('Стоп'); // авто-бій іде далі — підсумок його не зупиняє
      cellClick(2, 2); // клік по полю і клавіша під час авто-бою підсумок не прибирають
      (document.querySelector('#bsquad .sq-card') as HTMLButtonElement).click(); // Т.130: і клік по картці загону
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft' }));
      expect(plate.className).toBe('done');
      btn('btn-auto-battle').click(); // «Стоп» — підсумок лишається до першої дії
      expect(cap()).toBe('Авто');
      expect(plate.className).toBe('done');
      btn('btn-auto-battle').click(); // «Авто» прибирає підсумок, як у ручному бою
      expect(plate.className).toBe('hidden');
      await runAutoSteps();
    } finally {
      vi.useRealTimers();
    }
    expect($('bresult').textContent).toMatch(/ЗАЧИЩЕНО|ЗАГІН ВТРАЧЕНО/);
    expect(btn('btn-auto-battle').disabled).toBe(true); // бій завершено — авто-бій більше не тискається
    expect($('log').textContent).toMatch(/Місію зачищено|Загін втрачено/);
  });

  step('закриття бою повертає на геосцену і розблоковує час', () => {
    closeBattle();
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    expect($('geo-panel').classList.contains('hidden')).toBe(false); // П6.2: фокусна зона — геосцена
    expect(btn('btn-tick').disabled).toBe(false);
    expect($('bresult').textContent).toBe('');
  });
});

describeScenario('критичний флоу економіки: найм → місія → поранення → одужання (П4.5, ADR-0021)', (step) => {
  // Сід 27 детермінований: перша місія — «розвідник» на 18-му тіку; авто-бій —
  // перемога, Олена гине, Іван поранений 3/10 → лікарня 14 тіків; премія +110.
  // Т.18 (ADR-0087): до симетричної лінії вогню флоу йшов на сіді 42 — там
  // авто-бій тепер минає без поранених.
  // п20.2 (ADR-0166): укриття і низькі перешкоди — на сіді 27 авто-бій без поранених; знову сід 42
  // (скан 1–60): місія на 22-му тіку, рекрут «Шрам» гине, Іван поранений 8/10 → лікарня 4 тіки.
  // п20.3 (ADR-0167): ШІ ворогів і бот з укриттям — на сіді 42 авто-бій інший; сід 7 (скан 1–40): місія на 10-му
  // тіку, рекрут «Шрам» гине, Іван поранений → лікарня 16 тіків; одужання — знову о 13:00 першої доби.
  // п26.2 (ADR-0214): новий ШІ ворога — на сіді 7 Тарас поранений, рекрут «Крук» гине; сід 5 (скан 1–12): перемога без
  // втрат, Іван поранений → лікарня 6 тіків.

  step('скидання партії: баланс 300, ростер 6', () => {
    startParty('5');
    expect($('money').textContent).toBe('300');
    expect($('roster').textContent).toContain('6 оперативників (6 боєготових)');
  });

  // п23.2 (ADR-0193): довіра «Нетрі» 100 — бонус найму ×0,8: вербування 80 замість 100
  step('найм: −80, новобранець «Дмитро» в кінці ростеру', () => {
    // ADR-0358 EARS 4: картка до оплати; «Скасувати», Esc і тап повз — без списання й новобранця
    const box = $('profile-dialog');
    const esc = (): boolean => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    for (const cancel of [() => btn('btn-profile-close').click(), esc, () => box.click()]) {
      btn('btn-hire').click();
      expect(box.classList.contains('hidden')).toBe(false);
      expect($('profile-title').textContent).toBe('Дмитро «Грім»');
      expect(btn('btn-recruit').textContent).toBe('Взяти в загін · ¤80');
      cancel();
      expect([box.classList.contains('hidden'), document.activeElement?.id]).toEqual([true, 'btn-hire']);
      expect([$('money').textContent, document.querySelectorAll('#roster .soldier').length]).toEqual(['300', 6]);
    }
    recruit();
    expect(box.classList.contains('hidden')).toBe(true);
    // Enter, утриманий на «Взяти в загін», картки наступного новобранця не відкриває
    const enter = (repeat: boolean): boolean =>
      btn('btn-hire').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, cancelable: true }));
    expect([enter(true), enter(false)]).toEqual([false, true]);
    expect($('money').textContent).toBe('220');
    expect($('roster').textContent).toContain('7 оперативників (7 боєготових)');
    expect($('roster').textContent).toContain('Дмитро');
    expect($('log').textContent).toContain('Вербування: Дмитро');
    expect($('log').textContent).toContain('Витрати: −80');
  });

  step('місія: тіки до вікна, запуск, час заблоковано', () => {
    let found = false;
    for (let i = 0; i < 100 && !found; i++) {
      btn('btn-event').click(); // Т.466: прогін до події (зупинка на приземленні виявленого зонда)
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(btn('btn-tick').disabled).toBe(true);
  });

  step('поранення: авто-бій — перемога, поранений у лікарні, премія за місію', async () => {
    await runAutoBattle();
    expect($('bresult').textContent).toContain('ЗАЧИЩЕНО');
    expect($('bresult').textContent).toContain('поранених: 1');
    expect($('log').textContent).toContain('Іван поранений — лікарня: 6 тіків');
    expect($('log').textContent).toContain('Премія за місію (розвідник): +110');
    expect($('money').textContent).toBe('330'); // 300 − 80 найм (п23.2) + 110 премія (П8.6)
  });

  step('поранений не боєготовий: статус у ростері, місія недоступна поки вікно триває', () => {
    closeBattle();
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    expect($('roster').textContent).toContain('7 оперативників (6 боєготових)');
    expect($('roster').textContent).toContain('лікарня: 6 тіків');
    expect($('roster').textContent).toContain('HP 8/11'); // п26.2 (сід 5): Іван — «Боєць»; п23.3 (сід 7) — «Рекрут», 3/10
    expect(btn('btn-tick').disabled).toBe(false);
  });

  step('одужання: 6 тіків — поранений знову боєготовий, баланс і годинник цілі', () => {
    for (let i = 0; i < 6; i++) btn('btn-tick').click();
    expect($('roster').textContent).not.toContain('лікарня');
    expect($('roster').textContent).toContain('HP 11/11');
    expect($('roster').textContent).toContain('7 оперативників (7 боєготових)');
    expect($('money').textContent).toBe('330'); // доти не було — доба не завершена
    expect($('clock').textContent).toBe('Д1 10:30'); // п26.2 (сід 5): 15 + 6 тіків по 30 хв (п20.3: 10 + 16; п20.2: 22 + 4)
  });

  // п19.2 (ADR-0159 п. 11–12): невиявлений зонд відлетів у добу 1 — довіра регіону −15, дотація 75 × 385 / 400 ≈ 72.
  // п20.2 (сід 42): виявлений зонд відлетів без бою — «Промзона» −30, дотація 75 × 370 / 400 ≈ 69
  // п20.3 (сід 7): у добу 1 жоден зонд не відлітає без бою — довіра 400 з 400, дотація повна 75
  // п26.2 (сід 5): виявлений зонд відлетів без бою — «Порт» −30, дотація 75 × 370 / 400 ≈ 69
  step('дотація: завершення доби 1 — +69 у журналі і балансі (зонд відлетів без бою, довіра 370 з 400)', () => {
    for (let i = 0; i < 27; i++) btn('btn-tick').click(); // 48 тіків усього (п26.2: 15 + 6 + 27; п23.3: 10 + 14 + 24)
    expect($('clock').textContent).toBe('Д2 00:00');
    expect($('money').textContent).toBe('399'); // 330 + 69
    expect($('log').textContent).toContain('Дотація за добу 1: +69');
    expect($('log').textContent).toContain('Довіра «Порт» −30 → 70: зонд відлетів без бою');
    expect($('money-rate').textContent).toBe('+69/д'); // ставка в чипі — з поточної Σ довір (аудит PR #521)
  });
});

describePage('журнал з фільтрами-вкладками (П6.2, ADR-0027)', () => {
  // Т.106: блок самодостатній — до Т.106 стан продовжував флоу економіки (Д2 00:00, баланс 385).
  // Своя партія на тому самому сіді 27 і повна доба: є записи геосцени (зонди) і економіки (дотація).
  beforeAll(() => {
    startParty('27');
    passDay();
    expect($('clock').textContent).toBe('Д2 00:00');
  });

  it('вкладка ховає невідповідні записи, активна підсвічена, «Усе» повертає все', () => {
    const geoLi = document.querySelector('#log li[data-cat="geo"]') as HTMLElement;
    expect(geoLi.style.display).toBe(''); // фільтр «Усе» — усе видимо
    btn('log-tab-econ').click();
    expect((document.querySelector('#log-tabs button.active') as HTMLElement).id).toBe('log-tab-econ');
    expect(geoLi.style.display).toBe('none');
    const econLi = document.querySelector('#log li[data-cat="econ"]') as HTMLElement;
    expect(econLi.style.display).toBe('');
    btn('log-tab-all').click();
    expect(geoLi.style.display).toBe('');
  });

  it('Т.31, Т.575: значок журналу в шапці відкриває вікно журналу, «✕» закриває', () => {
    const journal = document.getElementById('journal') as HTMLElement;
    const expand = btn('btn-log-expand');
    expect(journal.classList.contains('expanded')).toBe(false);
    expect($('btn-log-count').classList.contains('hidden')).toBe(false); // запис «Нова партія» — новий
    btn('btn-log').click();
    expect(journal.classList.contains('expanded')).toBe(true);
    expect(document.activeElement).toBe(expand);
    expect($('btn-log-count').classList.contains('hidden')).toBe(true); // прочитано — число гасне
    expect(expand.textContent).toBe('✕');
    expect(expand.getAttribute('aria-expanded')).toBe('true');
    expand.click();
    expect(journal.classList.contains('expanded')).toBe(false);
    expect(expand.textContent).toBe('Розгорнути');
    expect(expand.getAttribute('aria-expanded')).toBe('false');
  });

  it('новий запис під активним фільтром видимий, під іншим — приховується', () => {
    btn('log-tab-econ').click();
    expect($('money').textContent).toBe('364'); // 300 + дотація 64 (п23.2: радар 5 — інша доба 1 сіду, довіра нижча)
    recruit(); // 364 → 284 (два записи: «Найм» + «Витрати»; п23.2: вербування 80)
    const hireLi = Array.from(document.querySelectorAll('#log li[data-cat="econ"]')).find((li) =>
      li.textContent!.includes('Вербування')
    ) as HTMLElement;
    expect(hireLi.style.display).toBe('');
    btn('log-tab-battle').click();
    expect(hireLi.style.display).toBe('none');
    btn('log-tab-all').click();
    expect(hireLi.style.display).toBe('');
    expect($('money').textContent).toBe('284');
  });
});

describePage('панель збереження: 3 слоти, лише на геосцені (П5.3, ADR-0026, ADR-0013)', () => {
  beforeEach(() => {
    localStorage.clear(); // кожен тест блоку — на чистих слотах
    startParty('27');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    expect($('slot-1').textContent).toBe('—'); // issue #378: beforeEach не зберігає слот 1 — тести зберігають самі
  });

  it('критичний флоу: зберегти → «перезавантаження» (нова партія) → завантажити → жорсткий збіг стану', () => {
    startParty('27');
    // дотікати до виявленого приземленого НЛО (трекінг НЛО має потрапити у сейв)
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    const probesBefore = $('ops').textContent;
    const rosterBefore = $('roster').textContent;
    expect($('clock').textContent).toBe('Д1 03:30'); // 7-й тік (детерміновано, сід 27; п23.2: радар 5 — бонус «Шпилі»)
    // п41.3: картки навчання й поради Яреми, що чекають у черзі, — закрити до сейва: інакше перша з них покажеться
    // після завантаження й допише свій ключ у hints (показ — не зміна гри, але сейви тоді різняться)
    for (let i = 0; i < 20 && !$('tut-card').classList.contains('hidden'); i++) btn('btn-tut-ok').click();
    expect($('tut-card').classList.contains('hidden')).toBe(true); // аудит PR #785: черга порожня

    btn('btn-save-1').click();
    expect($('log').textContent).toContain('Збережено: слот 1');
    expect($('slot-1').getAttribute('aria-label')).toContain('сід 27'); // п47.5: рядок слоту — aria-label значків
    expect(btn('btn-load-1').disabled).toBe(false);
    expect(localStorage.getItem('rubezh.save.1')).not.toBeNull();

    // «перезавантаження сторінки»: свіжа партія — слот виживає у localStorage
    startParty('27');
    expect($('clock').textContent).toBe('Д1 00:00');
    expect($('ops').textContent).toContain('Операцій немає');

    // завантаження відновлює партію: час, трекінг НЛО, ростер, фінанси
    btn('btn-load-1').click();
    expect($('log').textContent).toContain('Завантажено: слот 1');
    expect($('clock').textContent).toBe('Д1 03:30');
    expect($('ops').textContent).toBe(probesBefore);
    expect($('roster').textContent).toBe(rosterBefore);
    expect($('money').textContent).toBe('300');

    // жорсткий збіг: повторний сейв того самого стану — ідентичний state
    btn('btn-save-2').click();
    const s1 = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: unknown };
    const s2 = JSON.parse(localStorage.getItem('rubezh.save.2')!) as { state: unknown };
    expect(JSON.stringify(s2.state)).toBe(JSON.stringify(s1.state));
  });

  it('розбіжність і відкат: тики після сейву → завантаження повертає стан точки збереження', () => {
    btn('btn-save-1').click(); // сейв слота 1 у Д1 03:30 — до passDay (issue #378)
    passDay(); // доба вперед: дотація +64 (П8.6; п23.2 — радар 5, інша доба 1 сіду)
    expect($('clock').textContent).toBe('Д2 03:30');
    expect($('money').textContent).toBe('364');
    btn('btn-load-1').click();
    expect($('clock').textContent).toBe('Д1 03:30');
    expect($('money').textContent).toBe('300');
    expect(document.querySelector('button.mission')).not.toBeNull(); // вікно місії відновлено
  });

  it('під час бою панель збереження вимкнена (ADR-0026: місія не переривається)', async () => {
    btn('btn-save-1').click(); // сейв слота 1, щоб після бою load-1 був доступний (issue #378)
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(btn('btn-save-1').disabled).toBe(true);
    expect(btn('btn-load-1').disabled).toBe(true);
    expect(btn('btn-del-1').disabled).toBe(true);
    await runAutoBattle(); // завершити бій (детерміновано: сід 27)
    closeBattle();
    expect(btn('btn-save-1').disabled).toBe(false);
    expect(btn('btn-load-1').disabled).toBe(false);
  });

  it('лікарня у сейві: поранений відновлюється після завантаження', async () => {
    // авто-бій цієї партії: перемога, один загиблий, Іван поранений 4/11 (сід 27; п16.2 — «Боєць»).
    // п20.2 (ADR-0166): на сіді 27 бій тепер без поранених — сід 42: Іван поранений 8/10, лікарня 4 тіки
    // п20.3 (ADR-0167): ШІ і бот з укриттям — сід 7, як у флоу економіки: Іван поранений 3/11, лікарня 16 тіків
    // п26.2 (ADR-0214): новий ШІ ворога — сід 5, як у флоу економіки: Іван поранений 8/11 («Боєць»), лікарня 6 тіків
    startParty('5');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    await runAutoBattle();
    closeBattle();
    // п23.3 (ADR-0194): мапа — вид району посадки; Іван поранений 3/10 («Рекрут»), лікарня 14 тіків
    expect($('roster').textContent).toContain('лікарня: 6 тіків');
    expect($('money').textContent).toBe('410'); // 300 + премія 110 (П8.6)
    btn('btn-save-3').click();
    for (let i = 0; i < 6; i++) btn('btn-tick').click(); // одужання
    expect($('roster').textContent).not.toContain('лікарня');
    btn('btn-load-3').click();
    expect($('roster').textContent).toContain('лікарня: 6 тіків');
    expect($('roster').textContent).toContain('HP 8/11');
    expect($('money').textContent).toBe('410');
  });

  it('пошкоджений слот: метадані «пошкоджений слот», завантаження — помилка без зміни стану', () => {
    localStorage.setItem('rubezh.save.2', 'не json');
    btn('btn-tick').click(); // renderAll → перемальовка панелі
    expect($('slot-2').textContent).toBe('пошкоджений слот');
    const clockBefore = $('clock').textContent;
    btn('btn-load-2').click();
    expect($('log').textContent).toContain('Завантаження не вдалось');
    expect($('log').textContent).toContain('Пошкоджені дані');
    expect($('clock').textContent).toBe(clockBefore); // без часткового стану
  });

  it('видалення слота: метадані «—», завантаження вимкнене', () => {
    btn('btn-save-2').click();
    btn('btn-del-2').click();
    expect($('slot-2').textContent).toBe('—');
    expect(btn('btn-load-2').disabled).toBe(true);
    expect(btn('btn-del-2').disabled).toBe(true);
    expect(localStorage.getItem('rubezh.save.2')).toBeNull();
  });

  // Т.47: сейв на геосцені зі знайденим зондом, ще один тік (щоб завантажений стан
  // відрізнявся від покинутого) і запуск місії
  // п23.3 (ADR-0194): у сіді 27 перша місія — «Порт», і авто-бій там упирається в ліміт півходів (загін і демон
  // стоять у зонах одне одного за рядом контейнерів) — тест банера результату бере сід 33 («Нетрі», перемога)
  const saveTickAndLaunch = (seed = '27', saved = 'Д1 03:30', launched = 'Д1 04:00'): string => {
    btn('btn-del-3').click(); // останнім активним слотом має бути слот 1
    startParty(seed);
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    btn('btn-save-1').click();
    const money = $('money').textContent ?? '';
    expect($('clock').textContent).toBe(saved);
    btn('btn-tick').click();
    expect($('clock').textContent).toBe(launched);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    return money;
  };
  const exitToStart = (unsaved: boolean): void => {
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(!unsaved); // підтвердження — лише коли є що втрачати
    if (unsaved) btn('btn-exit-yes').click();
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    // Т.361: тести блоку — про «Продовжити» з ручного слоту; найсвіжіший «Авто» (покинута партія) прибрано
    localStorage.removeItem('rubezh.save.auto');
  };
  const expectLoadedGeo = (money: string, saved = 'Д1 03:30'): void => {
    expect($('start-screen').classList.contains('hidden')).toBe(true);
    expect($('clock').textContent).toBe(saved); // стан сейву, а не покинутої партії
    expect($('money').textContent).toBe(money);
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    expect($('geo-panel').classList.contains('hidden')).toBe(false);
    expect($('layout').classList.contains('in-battle')).toBe(false);
    expect($('status').classList.contains('dimmed')).toBe(false);
    expect($('next-step').classList.contains('hidden')).toBe(false);
    expect($('bresult').innerHTML).toBe('');
  };

  it('Т.47: «Продовжити» після виходу з бою, що триває, завантажує сейв і закриває бій', () => {
    const money = saveTickAndLaunch();
    exitToStart(true);
    btn('btn-start-continue').click();
    expectLoadedGeo(money);
    // місія з сейву на місці: новий бій починається з першого ходу
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('bctx-turn').textContent).toBe('хід 1 · загін');
    exitToStart(true);
  });

  it('Т.47: «Продовжити» після виходу з екрана результату бою — банера результату немає', async () => {
    const money = saveTickAndLaunch('33', 'Д1 06:00', 'Д1 06:30');
    await runAutoBattle();
    expect($('bresult').textContent).toMatch(/ЗАЧИЩЕНО|ЗАГІН ВТРАЧЕНО/);
    exitToStart(true);
    // п16.4 (аудит PR #501): у бою є підвищені до «Боєць», але вихід на стартовий екран вікна ролі не відкриває
    expect($('role-dialog').classList.contains('hidden')).toBe(true);
    expect($('bresult').innerHTML).toBe(''); // Т.48: завершений бій закриває вже вихід
    btn('btn-start-continue').click();
    expectLoadedGeo(money, 'Д1 06:00');
    exitToStart(false);
  });

  // Т.48 (рішення власника «Зупиняти все»): вихід закриває бій одразу, а не «Продовжити»
  it('Т.48: вихід на стартовий екран із бою закриває бій; з геосцени — лише скидає анімації', () => {
    const cancel = vi.spyOn(PageAnimEngine.prototype, 'cancel');
    try {
      saveTickAndLaunch();
      cancel.mockClear();
      exitToStart(true);
      expect($('battle-panel').classList.contains('hidden')).toBe(true);
      expect($('geo-panel').classList.contains('hidden')).toBe(false);
      expect($('layout').classList.contains('in-battle')).toBe(false);
      expect($('clock').textContent).toBe('Д1 04:00'); // партія покинута, не завантажена
      expect(cancel).toHaveBeenCalledTimes(2); // рушій бою (close) і рушій геосцени
      cancel.mockClear();
      btn('btn-start-continue').click();
      expect(cancel).toHaveBeenCalledTimes(2); // «Продовжити»: close і рушій геосцени
      cancel.mockClear();
      btn('btn-tick').click(); // незбережена дія на геосцені
      exitToStart(true);
      expect(cancel).toHaveBeenCalledTimes(1); // бою немає — лише рушій геосцени
      expect($('clock').textContent).toBe('Д1 04:00');
    } finally {
      cancel.mockRestore();
    }
  });

  // Т.361 (рішення власника «Після кожної зміни»): слот «Авто» — після кожної зміни на мапі, у бою — ні;
  // вихід без ручного збереження не губить ходу — «Продовжити» вантажить «Авто»
  it('Т.361: слот «Авто» пишеться після кожної зміни на мапі, у бою — ні; «Продовжити» вантажить його', () => {
    startParty('27');
    expect(localStorage.getItem('rubezh.save.auto')).not.toBeNull(); // нова партія — уже запис
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    const at = $('clock').textContent ?? '';
    expect(localStorage.getItem('rubezh.save.auto')).toContain('"minute"');
    const before = localStorage.getItem('rubezh.save.auto');
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(localStorage.getItem('rubezh.save.auto')).toBe(before); // бій — без записів
    btn('btn-menu').click();
    btn('btn-menu-save').click();
    expect($('slot-auto').getAttribute('aria-label')).toMatch(/^Авто · Д1 /);
    expect(btn('btn-load-auto').disabled).toBe(true); // у бою вікно — лише перегляд
    btn('btn-save-close').click();
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    btn('btn-exit-yes').click(); // без ручного збереження
    expect(btn('btn-start-continue').disabled).toBe(false);
    btn('btn-start-continue').click();
    expect($('start-screen').classList.contains('hidden')).toBe(true);
    expect($('log').textContent).toContain('Завантажено: слот Авто — ' + at);
    expect($('clock').textContent).toBe(at);
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
  });

  it('Т.48: невдале завантаження останнього слота — лишаємось на стартовому екрані', () => {
    btn('btn-save-1').click(); // сейв слота 1 у Д1 03:30 (issue #378)
    btn('btn-start-continue').click(); // слот 1 цілий — у гру
    expect($('start-screen').classList.contains('hidden')).toBe(true);
    exitToStart(false);
    const good = localStorage.getItem('rubezh.save.1') as string;
    const bad = unloadable(good);
    const failures = (): number => ($('log').textContent ?? '').split('✗ Завантаження не вдалось').length - 1;
    const failuresBefore = failures();
    localStorage.setItem('rubezh.save.1', JSON.stringify(bad));
    try {
      expect(btn('btn-start-continue').disabled).toBe(false);
      btn('btn-start-continue').click();
      expect($('start-screen').classList.contains('hidden')).toBe(false);
      expect($('topbar').classList.contains('hidden')).toBe(true);
      expect(failures()).toBe(failuresBefore + 1); // завантаження справді пробували
    } finally {
      localStorage.setItem('rubezh.save.1', good);
    }
    btn('btn-start-continue').click(); // цілий слот знову вантажиться
    expect($('start-screen').classList.contains('hidden')).toBe(true);
    exitToStart(false);
  });

  // останнім у блоці: запускає авто-бій (спільний стан тестів блоку)
  it('Т.48: авто-бій, запущений до виходу, за стартовим екраном не йде далі', async () => {
    const money = saveTickAndLaunch();
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      btn('btn-auto-battle').click();
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 3); // авто-бій справді йде
      const logBefore = $('log').textContent;
      exitToStart(true);
      expect(gameTimerCount()).toBe(0); // таймер паузи авто-бою знято
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 6000);
      expect($('log').textContent).toBe(logBefore); // жодної дії бою після виходу
      expect($('bresult').innerHTML).toBe('');
    } finally {
      vi.useRealTimers();
    }
    btn('btn-start-continue').click();
    expectLoadedGeo(money);
    exitToStart(false);
  });
});

describeScenario('бойова фокусна зона (П6.3, ADR-0027)', (step) => {
  step('розмітка: тулбар дій збоку (П13.2, ADR-0066), бойовище — квадрат (ширина колонки, кап 960px — П14.3)', () => {
    const panel = htmlRaw.match(/<section class="panel hidden" id="battle-panel">[\s\S]*?<\/section>/)![0];
    expect(panel).not.toContain('id="bcontrols"'); // нижня смуга кнопок вилучена (ADR-0066)
    expect(panel.indexOf('id="bctx"')).toBeLessThan(panel.indexOf('id="battle"')); // контекст-стрічка — над бойовищем
    expect(panel.indexOf('id="battle"')).toBeLessThan(panel.indexOf('id="btoolbar"')); // тулбар — збоку бойовища
    const css = CSS.match(/#battle \{[^}]*\}/)![0];
    expect(css).toContain('width: 100%'); // на ширину фокусної колонки
    expect(css).toContain('max-width: 960px'); // кап 960px — 1:1 buffer 960×960 (П14.3, ADR-0068)
    expect(css).toContain('aspect-ratio: 1'); // квадрат
    // П13.2 (ADR-0066): тулбар вертикальний, плитки — тач-цілі ≥ 44px
    const tb = CSS.match(/#btoolbar \{[^}]*\}/)![0];
    expect(tb).toContain('flex-direction: column');
    const tbBtn = CSS.match(/#btoolbar button \{[^}]*\}/)![0];
    expect(tbBtn).toContain('min-height: 48px');
    const cv = $('battle') as HTMLCanvasElement;
    expect(cv.width).toBe(960); // buffer 960×960: BCELL 48 × 20 клітинок (П14.3, ADR-0068)
  });

  step('контекст-стрічка: мініатюра й назва місії, чий хід; колонка стану dimmed; збереження вимкнене', () => {
    startParty();
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    // сід 42: перша місія — «розвідник» на 22-му тіку (детерміновано)
    expect($('bctx-kind').textContent).toBe('розвідник');
    // ADR-0335 п. 7 (#1158): слова «Місія» й «Хід» — лише в aria-label, замість них мініатюра; «Часу» немає
    expect($('bctx').textContent).not.toMatch(/Місія|Хід:|Час|заморожено/);
    expect($('bctx-mission').getAttribute('aria-label')).toBe('Місія');
    expect($('bctx-move').getAttribute('aria-label')).toBe('Хід');
    expect($('bctx-mission').querySelector('img.bctx-scene')!.getAttribute('src')).toBe(missionSceneUrl('probe-scout'));
    expect($('bctx-turn').textContent).toBe('хід 1 · загін');
    expect(unitLabel()).toBe('не вибраний');
    // ADR-0027: у бою колонка стану приглушена й неактивна
    expect($('status').classList.contains('dimmed')).toBe(true);
    // ADR-0026: збереження лише на геосцені — кнопки disabled у бою
    expect(btn('btn-save-1').disabled).toBe(true);
    expect(btn('btn-load-1').disabled).toBe(true);
    expect(btn('btn-del-1').disabled).toBe(true);
  });

  step('вибір юніта: стрічка показує активний юніт HP/AP', () => {
    const cv = $('battle') as HTMLCanvasElement;
    cv.dispatchEvent(new MouseEvent('click', { clientX: 2 * 48 + 24, clientY: 2 * 48 + 24 }));
    expect(unitLabel()).toContain('HP 10/10');
    expect(unitLabel()).toContain('AP 10/10');
    expect($('binfo').textContent).toContain('HP 10/10');
  });

  step('після бою: dimmed знято, збереження активне', async () => {
    await runAutoBattle();
    expect($('bresult').textContent).toMatch(/ЗАЧИЩЕНО|ЗАГІН ВТРАЧЕНО/);
    closeBattle();
    expect($('geo-panel').classList.contains('hidden')).toBe(false);
    expect($('status').classList.contains('dimmed')).toBe(false);
    expect(btn('btn-save-1').disabled).toBe(false);
    // Т.92: сейв тут, а не з флоу збереження в інших блоках — блок і тест проходять поодинці;
    // у повному прогоні це перезаписує слот 1 і додає рядок журналу — наступний блок стартує нову партію
    btn('btn-save-1').click();
    expect(btn('btn-load-1').disabled).toBe(false);
    expect(btn('btn-del-1').disabled).toBe(false);
  });
});

describeScenario('керування: гарячі клавіші і тач-патерн (П6.4, ADR-0027)', (step) => {
  const key = (k: string, code: string, target: EventTarget = document): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: code, bubbles: true }));
  };
  const tap = (x: number, y: number): void => {
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
  };

  step('підготовка: нова партія (сід 42) → місія → вибір солдата у зоні висадки', () => {
    startParty();
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    tap(2, 2); // зона висадки — свій солдат
    expect(unitLabel()).toContain('AP 10/10');
  });

  step('тап-тап: перший тап — лише прев’ю (AP лишається), повторний у ту саму клітинку — рух', () => {
    tap(3, 3); // перший тап — прев'ю шляху (обхід сусідів по висадці: 6 клітинок)
    expect($('binfo').textContent).toContain('Шлях: 6 AP');
    expect($('binfo').textContent).toContain('повторний тап');
    expect(unitLabel()).toContain('AP 10/10'); // ходу ще не було
    tap(3, 3); // повторний тап у ту саму клітинку — хід
    expect($('binfo').textContent).toContain('рух');
    expect(unitLabel()).toContain('AP 4/10');
  });

  step('тап у ІНШУ клітинку — нове прев’ю; шлях без AP: повторний тап ходу не робить', () => {
    tap(2, 2); // шлях 6 AP проти 4 — прев'ю «червоними крапками» (AP не вистачає)
    expect($('binfo').textContent).toContain('Не вистачає AP: шлях 6 проти 4');
    expect(unitLabel()).toContain('AP 4/10'); // ходу не було
    tap(2, 2); // повторний тап у ту саму клітинку — ходу все одно немає
    expect($('binfo').textContent).toContain('Не вистачає AP: шлях 6 проти 4');
    expect(unitLabel()).toContain('AP 4/10');
  });

  step('гарячі клавіші 1/2/3: зводять режим пострілу, кнопка підсвічена (armed)', () => {
    key('1', 'Digit1');
    expect(btn('btn-snap').classList.contains('armed')).toBe(true);
    expect($('binfo').textContent).toContain('швидкий');
    // П6.14: AP 4 — прицільний (5 AP) не зводиться: відмова з причиною, режим лишається попереднім
    key('2', 'Digit2');
    expect(btn('btn-aimed').classList.contains('armed')).toBe(false);
    expect(btn('btn-aimed').disabled).toBe(true); // кнопка без AP приглушена
    expect(btn('btn-aimed').title).toContain('не вистачає AP');
    expect($('binfo').textContent).toContain('Не вистачає AP');
    expect(btn('btn-snap').classList.contains('armed')).toBe(true); // режим не перемкнувся
    key('3', 'Digit3');
    expect(btn('btn-auto').classList.contains('armed')).toBe(true); // черга рівно 4 AP — ок
  });

  step('Esc скасовує режим пострілу (armed знято, підказка в binfo)', () => {
    key('Escape', 'Escape');
    expect(btn('btn-auto').classList.contains('armed')).toBe(false);
    expect($('binfo').textContent).toContain('Режим пострілу скасовано');
  });

  step('E завершує хід: ШІ відпрацьовує синхронно, хід 2 гравцю', () => {
    key('e', 'KeyE');
    expect($('bctx-turn').textContent).toContain('хід 2');
    expect($('binfo').textContent).toContain('Хід демонів Розриву відпрацьовано');
  });

  step('поля вводу: гарячі клавіші ігноруються (поле діалогу) — хід не завершується', () => {
    // П12.2: поле сіду — у діалозі нової партії (мігрувало з топбара); target
    // keydown — те саме поле вводу, контракт гарячих клавіш незмінний
    const field = $('new-game-seed') as HTMLInputElement;
    field.focus();
    key('e', 'KeyE', field); // keydown із поля вводу — ігнорується
    expect($('bctx-turn').textContent).toContain('хід 2'); // хід не передано
    key('1', 'Digit1', field); // і режим пострілу не зводиться
    expect(btn('btn-snap').classList.contains('armed')).toBe(false);
    field.blur();
  });
});

describeScenario('П6.14: UX прицілювання — обведення цілей, шанс біля клітинки, кнопки без AP', (step) => {
  const tap = (x: number, y: number): void => {
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
  };
  const hover = (x: number, y: number): void => {
    $('battle').dispatchEvent(new MouseEvent('mousemove', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
  };
  const keydown = (k: string, code: string): void => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: code, bubbles: true }));
  };
  // Рамка валідної цілі: strokeRect(gx*48+2, gy*48+2, 44, 44) — BCELL 48 (П14.3)
  const frame = (x: number, y: number): string => 'strokeRect(' + (x * 48 + 2) + ',' + (y * 48 + 2) + ',44,44)';

  // п23.3 (ADR-0194): мапа місії — вид району посадки; у сіді 42 перша місія — «Шпилі» з колоною (6, 2) на лінії
  // (4, 2) → (16, 2), тож сід 33 («Нетрі»: лінія чиста, демон (16, 2) без укриття); п26.4 (ADR-0216): у «Нетрях»
  // огляд 8 — демон (16, 2) за 12 клітинок у темряві, тож сід 8 («Шпилі»: скан ядром — лінія чиста, без укриття й балконів)
  step('підготовка: нова партія (сід 8) → місія → солдат (3,2) крокує на (4,2) — 1 AP', () => {
    startParty('8');
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    tap(3, 2); // вибір солдата у зоні висадки
    tap(4, 2); // перший тап — прев'ю шляху (1 AP)
    tap(4, 2); // повторний тап — хід
    expect(unitLabel()).toContain('AP 9/10');
    // Т.44 (рішення власника): синій пунктир зони висадки лишився, червоного пунктиру старту демонів немає
    expect(canvasOps.includes('set:strokeStyle=rgba(110,168,255,0.5)')).toBe(true);
    expect(canvasOps.some((o) => /^strokeRect\(\d+,\d+,43,43\)$/.test(o))).toBe(true);
    expect(canvasOps.some((o) => o.includes('255,107,107'))).toBe(false);
    // до зведення режиму цілі не обведені
    expect(canvasOps.includes(frame(16, 2))).toBe(false);
  });

  step('зведений режим: валідна ціль (16,2) обведена; невидима (17,2) — ні (туман)', () => {
    btn('btn-snap').click();
    expect(btn('btn-snap').classList.contains('armed')).toBe(true);
    expect(canvasOps.includes(frame(16, 2))).toBe(true); // валідна ціль підсвічена
    expect(canvasOps.includes(frame(17, 2))).toBe(false); // поза зором/дальністю — не підсвічена
  });

  step('наведення на ціль: шанс попадання біля клітинки (плашка на канві)', () => {
    hover(16, 2);
    // п20.5 (кандидат 202 а; рішення власника «А. Прибрати шанс»): рядок зведення — без шансу (шанс без цілі
    // не знає укриття), лише ціна і підказка; шанс з укриттям — плашка біля цілі.
    expect($('binfo').textContent).toBe('швидкий постріл: 3 AP · тапніть обведену ціль — шанс з укриттям, повторний тап — постріл.');
    // елемент журналу — уся операція з координатами, тому префіксний пошук.
    // п20.2 (ADR-0166): демон (16,2) без укриття з боку стрільця (4,2) — фланг ×1,2: 0,6 × 0,8 = 48 % → 58 %
    expect(canvasOps.some((o) => o.startsWith('fillText(~58%,'))).toBe(true);
  });

  step('тап без режиму — підказка; тап-тап пострілу: перший тап — шанс (AP не змінюється), другий — постріл', () => {
    keydown('Escape', 'Escape'); // зняти режим
    tap(16, 2); // прибулець без зведеного режиму — Т.131: меню на ворогові
    expect($('benemy').classList.contains('hidden')).toBe(false);
    expect($('benemy').textContent).toContain('Швидкий3 AP · ~');
    tap(16, 2); // повторний тап по тому самому демону — меню закрито
    expect($('benemy').classList.contains('hidden')).toBe(true);
    tap(16, 2);
    btn('btn-snap').click(); // зведено; Т.131: плитка закриває меню
    expect($('benemy').classList.contains('hidden')).toBe(true);
    tap(16, 2); // перший тап по цілі — прев'ю шансу
    expect($('binfo').textContent).toContain('~58% · повторний тап у цю саму ціль'); // п20.2: з укриттям цілі (фланг)
    expect($('binfo').textContent).toContain('~');
    expect(unitLabel()).toContain('AP 9/10'); // пострілу ще не було
    // фідбек не ламає тап-тап: тап в ІНШУ клітинку — прев'ю руху, режим знято
    tap(5, 2);
    expect($('binfo').textContent).toContain('Шлях: 1 AP');
    expect(btn('btn-snap').classList.contains('armed')).toBe(false);
    btn('btn-snap').click();
    tap(16, 2); // знову перший тап — прев'ю (ходу/пострілу ще немає)
    expect(unitLabel()).toContain('AP 9/10');
    tap(16, 2); // повторний тап у ту саму ціль — постріл
    expect($('binfo').textContent).toContain('Олена вистрілила'); // Т.7: рід дієслова — за іменем
    expect(unitLabel()).toContain('AP 6/10');
  });

  step('кнопки без достатку AP — приглушені з причиною «не вистачає AP» (постріл → AP 3)', () => {
    // Т.131: другий постріл — кнопкою меню на ворогові (стріляє одразу): AP 6 − 3 = 3
    tap(16, 2);
    // Т.152: клік без миші (detail 0 — Enter / пробіл на кнопці у фокусі) — фокус на картку стрільця в смузі загону
    const snap = document.querySelector<HTMLButtonElement>('#benemy [data-act="snap"]')!;
    snap.focus();
    snap.click();
    const card = document.activeElement as HTMLElement;
    expect(card.classList.contains('sq-card')).toBe(true);
    expect(card.closest('#bsquad')).not.toBe(null);
    expect(card.textContent).toContain('Шрам'); // п16.4 (ADR-0147 п. 6): на картці — позивний Олени
    expect(card.getAttribute('aria-label')).toContain('Олена «Шрам»');
    expect(unitLabel()).toContain('AP 3/10');
    expect($('binfo').textContent).toContain('Олена вистрілила (швидкий)');
    expect($('benemy').classList.contains('hidden')).toBe(true);
    expect(btn('btn-aimed').disabled).toBe(true); // 5 AP > 3
    expect(btn('btn-aimed').title).toContain('не вистачає AP (потрібно 5)');
    expect(btn('btn-auto').disabled).toBe(true); // 4 AP > 3
    expect(btn('btn-ow').disabled).toBe(false); // дозор 3 AP — ок
    expect(btn('btn-snap').disabled).toBe(false); // 3 AP — ок
    // гаряча клавіша дає ту саму відмову з причиною
    keydown('2', 'Digit2');
    expect($('binfo').textContent).toContain('Не вистачає AP');
    expect(btn('btn-aimed').classList.contains('armed')).toBe(false);
  });

  step('Т.46: зведений постріл і «Авто» — плитка пострілу не зведена ні в авто-бої, ні після «Стоп»; вибір лишається', () => {
    const armed = (id: string): boolean => btn(id).classList.contains('armed');
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      btn('btn-snap').click(); // AP 3 — швидкий постріл зводиться
      expect(armed('btn-snap')).toBe(true);
      btn('btn-auto-battle').click();
      expect(armed('btn-auto-battle')).toBe(true); // авто-бій іде
      expect(armed('btn-snap')).toBe(false);
      expect($('binfo').textContent).toContain('Авто-бій');
      btn('btn-auto-battle').click(); // «Стоп»
      expect(armed('btn-auto-battle')).toBe(false);
      expect(armed('btn-snap')).toBe(false);
      expect(unitLabel()).toContain('AP '); // оперативник досі вибраний
    } finally {
      vi.useRealTimers();
    }
  });

  step('Т.152: дія меню на ворогові мишею (detail 1) фокус на картку стрільця не переносить', () => {
    tap(16, 2);
    expect($('benemy').classList.contains('hidden')).toBe(false);
    const snap = document.querySelector<HTMLButtonElement>('#benemy [data-act="snap"]')!;
    snap.focus(); // Chrome фокусує кнопку й на клік мишею
    snap.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect($('binfo').textContent).toContain('Олена вистрілила (швидкий)');
    expect($('benemy').classList.contains('hidden')).toBe(true);
    expect((document.activeElement as HTMLElement).classList.contains('sq-card')).toBe(false);
  });
});

// Т.159 (кандидат 15): фікстура рідкісного стану для гілок обробника `#benemy` (ADR-0129, `src/main.ts`):
// «Граната» з клавіатури і дія меню, що вбиває останнього демона. У звичайному бою сторінки ці стани недосяжні
// (на старті місії гранати немає, демон за 12 клітинок — далі за кидок, а демони мають 10 HP), тож блок
// підміняє `createMission` обгорткою, що лише запам'ятовує створену місію (`vi.doMock` до `mountPage`), і
// править стан бою прямо: граната в оперативника, демон ближче, HP останнього демона. Код гри без змін;
// `vi.doUnmock` в `afterAll` — наступні блоки монтують сторінку зі справжнім модулем.
type CapturedMission = import('./core/mission').Mission;
let fixtureMission: CapturedMission | null = null;
describe('Т.159: меню на ворогові з клавіатури — «Граната» і бій, що скінчився дією меню (ADR-0129)', { shuffle: false }, () => {
  beforeAll(async () => {
    vi.doMock('./core/mission', async (importOriginal) => {
      const orig = await importOriginal<typeof import('./core/mission')>();
      return {
        ...orig,
        createMission: (...args: Parameters<typeof orig.createMission>): CapturedMission => {
          fixtureMission = orig.createMission(...args);
          return fixtureMission;
        },
      };
    });
    fixtureMission = null;
    await mountPage();
  });
  afterAll(() => {
    vi.doUnmock('./core/mission');
    fixtureMission = null;
    // shuffle (сід 792616, PR #603): бій закінчується банером «ЗАЧИЩЕНО» — без «Повернутись» вікно ролі старої партії
    // лишалось над партією наступного блоку (п27.3: сюжетна картка чекала за ним)
    if (document.getElementById('btn-close') !== null) closeBattle();
  });
  const step = scenarioSteps((n, f, t) => it(n, f, t));
  const tap = (x: number, y: number): void => {
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
  };
  const state = (): CapturedMission['state'] => fixtureMission!.state;
  const unitNamed = (name: string) => state().units.find((u) => u.name === name)!;
  const aliens = () => state().units.filter((u) => u.side === 'alien');
  const menuButton = (act: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>('#benemy [data-act="' + act + '"]')!;
  // клік клавіатурою: Enter / пробіл на кнопці у фокусі — click() з detail 0
  const keyboardClick = (b: HTMLButtonElement): void => {
    b.focus();
    b.click();
  };

  // п23.3 (ADR-0194): сід 33, як у П6.14, — лінія (3, 2) → (8, 2) чиста (у сіді 42 — колона «Шпилів» (6, 2))
  step('підготовка: сід 33 → місія; фікстура — граната в Олени (3,2), демон a2 на (8,2) у межах кидка', () => {
    startParty('33');
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect(fixtureMission).not.toBe(null); // обгортка бачила createMission сторінки
    const olena = unitNamed('Олена');
    expect(olena.pos).toEqual({ x: 3, y: 2 });
    state().items = { ...state().items, [olena.id]: { medkit: false, grenade: true } };
    const a2 = aliens().find((u) => u.id === 'a2')!;
    a2.pos = { x: 8, y: 2 }; // відстань 5 ≤ GRENADE_RANGE 6
    tap(3, 2); // вибір Олени
    expect(unitLabel()).toContain('Олена');
    tap(8, 2); // тап по видимому демону без зведеного режиму — меню
    expect($('benemy').classList.contains('hidden')).toBe(false);
    expect(menuButton('grenade').disabled).toBe(false);
  });

  step('«Граната» з клавіатури: граната зведена із зоною на демоні, меню закрито, фокус — на картці Олени', () => {
    canvasOps.length = 0;
    keyboardClick(menuButton('grenade'));
    expect($('benemy').classList.contains('hidden')).toBe(true);
    expect(btn('btn-grenade').classList.contains('armed')).toBe(true);
    expect($('binfo').textContent).toContain('Зона вибуху — епіцентр + хрест'); // прев'ю першого тапу
    // зона саме на демоні (8,2): п'ять рамок після кольору прев'ю зони — епіцентр і хрест (grenadeZone), BCELL 48
    const zoneAt = canvasOps.lastIndexOf('set:strokeStyle=rgba(255,159,64,0.8)');
    expect(zoneAt).toBeGreaterThan(-1);
    const rect = (x: number, y: number): string => 'strokeRect(' + (x * 48 + 2) + ',' + (y * 48 + 2) + ',43,43)';
    expect(canvasOps.slice(zoneAt + 1, zoneAt + 6)).toEqual([rect(8, 2), rect(9, 2), rect(7, 2), rect(8, 3), rect(8, 1)]);
    const card = document.activeElement as HTMLElement;
    expect(card.classList.contains('sq-card')).toBe(true);
    expect(card.closest('#bsquad')).not.toBe(null);
    expect(card.dataset.unit).toBe(unitNamed('Олена').id);
    expect(unitLabel()).toContain('AP 10/10'); // зведення — не кидок
    expect(state().items?.[unitNamed('Олена').id]?.grenade).toBe(true);
  });

  step('останній демон гине від дії меню з клавіатури: перемога, фокус на картку стрільця не переходить', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); // зняти гранату
    expect(btn('btn-grenade').classList.contains('armed')).toBe(false);
    for (const a of aliens()) {
      if (a.id === 'a2') continue;
      a.hp = 0;
      a.alive = false;
    }
    const a2 = aliens().find((u) => u.id === 'a2')!;
    a2.hp = 1; // будь-яке влучання вбиває
    // постріл може схибити (RNG сіду): кнопка «Швидкий» з клавіатури, доки бій не скінчиться або не скінчиться AP
    for (let i = 0; i < 3 && a2.alive; i++) {
      tap(8, 2);
      expect($('benemy').classList.contains('hidden')).toBe(false);
      keyboardClick(menuButton('snap'));
    }
    expect(a2.alive).toBe(false);
    expect($('bresult').textContent).toContain('ЗАЧИЩЕНО');
    expect(document.getElementById('btn-close')).not.toBe(null);
    expect($('benemy').classList.contains('hidden')).toBe(true);
    // гілка `ui.battleResult === null` обробника: фокус не на картці смуги загону (смуга — під банером результату, ADR-0129 п. 3)
    expect((document.activeElement as HTMLElement).classList.contains('sq-card')).toBe(false);
  });
});

// П7.4 (ADR-0021/0032): критичний флоу економіки винищувача — «запуск → бій →
// пошкодження → ремонт → знову готовий». Ремонт — гроші + тіки (патерн лікарні);
// під час ремонту запуск перехоплення заблокований; банкрутство не змінюється.
describePage('П7.4: винищувач — запуск → бій → пошкодження → ремонт → знову готовий', () => {
  // п62.4: ефект раунду поля вимикає кнопки на ≈ 1 с (setTimeout) — тест крутить таймери сам
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());
  // п39.2 (ADR-0276 п. 2): HP картки «Ангара» — смуга з підписом aria-label «HP N/4»
  const fighterText = (): string =>
    ($('fighter').textContent ?? '') +
    ' ' +
    [...$('fighter').querySelectorAll('.fc-hp')].map((e) => e.getAttribute('aria-label')).join(' ');
  const interceptBtn = (): HTMLButtonElement | null => {
    for (const b of document.querySelectorAll<HTMLButtonElement>('button.intercept')) {
      if (!b.disabled) return b;
    }
    return null;
  };

  const inAir = (): boolean => !$('air-field').classList.contains('hidden') && $('air-done').classList.contains('hidden');
  const airOver = (): boolean => !$('air-field').classList.contains('hidden') && !$('air-done').classList.contains('hidden');

  it('критичний флоу: перехоплення → бій → пошкодження → ремонт (−50) → знову боєготовий', () => {
    startParty();
    expect(fighterText()).toContain('боєготовий');
    expect(fighterText()).toContain('HP 4/4');
    // спроби перехоплення: НЛО може сісти/зникнути під час погоні (EARS, ADR-0032) —
    // тоді винищувач на базі й чекаємо нову ціль; раунди бою розв'язують бій до результату
    let battleMoney = -1;
    let rounds = 0;
    let guard = 0;
    while (guard++ < 6000) {
      // п62.2 (ADR-0322): бій — на полі перехоплення; після кінця — «На мапу»
      if (airOver()) {
        btn('btn-air-close').click();
        continue;
      }
      if (inAir()) {
        if (battleMoney < 0) battleMoney = Number($('money').textContent);
        btn('btn-air-close').click(); // поки бій іде, поле не закривається
        document.querySelector<HTMLButtonElement>('#air-field button.intercept-range[data-choice="впритул"]')!.click();
        vi.advanceTimersByTime(1100); // п62.4: ефект раунду — кнопки вимкнені до його кінця
        rounds++;
        continue;
      }
      if (fighterText().includes('ремонт') || fighterText().includes('пошкоджений') || $('log').textContent.includes('збитий')) break;
      if (fighterText().includes('на базі') || fighterText().includes('боєготовий')) {
        const b = interceptBtn();
        if (b) {
          b.click();
          continue;
        }
      }
      btn('btn-tick').click();
    }
    expect(rounds).toBeGreaterThan(0);
    // результат: збиття (боєготовий) або пошкодження → платний ремонт (−50)
    if (fighterText().includes('ремонт') || fighterText().includes('пошкоджений')) {
      // пошкоджений винищувач: авто-ремонт (HP 0) або кнопка «Ремонт (50)» (HP 1..3)
      const repairBtn = document.getElementById('btn-repair') as HTMLButtonElement | null;
      if (repairBtn && !repairBtn.disabled) repairBtn.click();
      expect(battleMoney).toBeGreaterThan(0);
      expect(fighterText()).toMatch(/ремонт: [\d,]+ год/); // п39.2 (рішення «Як на макеті»): години
      // критерій: ремонт оплачено — запис у журналі про списання
      expect($('log').textContent).toContain('оплачено');
      // під час ремонту нове перехоплення недоступне; тікаємо ремонт до кінця
      let ready = false;
      for (let i = 0; i < 40 && !ready; i++) {
        btn('btn-tick').click();
        ready = fighterText().includes('боєготовий');
      }
      expect(ready).toBe(true);
      expect(fighterText()).toContain('HP 4/4');
      expect($('log').textContent).toContain('Ремонт перехоплювача завершено');
    } else {
      expect(fighterText()).toContain('боєготовий');
      expect($('log').textContent).toContain('збитий');
    }
  });

  it('кнопка «Ремонт (50)» з’являється лише для пошкодженого винищувача', () => {
    startParty(); // чиста партія — здоровий винищувач
    expect(document.getElementById('btn-repair')).toBeNull(); // здоровий — кнопки немає
  });
});

// П7.5 (ADR-0026/0032): прев'ю UI повітряного бою — контекст-стрічка у фокусній зоні
// (видима лише під час погоні/бою), збереження вимкнене в повітряному бою.
describePage('П7.5: повітряний бій — контекст-стрічка і збереження', () => {
  // п62.4: ефект раунду поля вимикає кнопки на ≈ 1 с (setTimeout) — тест крутить таймери сам
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());
  // п39.2 (ADR-0276 п. 2): HP картки «Ангара» — смуга з підписом aria-label «HP N/4»
  const fighterText = (): string =>
    ($('fighter').textContent ?? '') +
    ' ' +
    [...$('fighter').querySelectorAll('.fc-hp')].map((e) => e.getAttribute('aria-label')).join(' ');
  const interceptBtn = (): HTMLButtonElement | null => {
    for (const b of document.querySelectorAll<HTMLButtonElement>('button.intercept')) {
      if (!b.disabled) return b;
    }
    return null;
  };
  const inAir = (): boolean => !$('air-field').classList.contains('hidden') && $('air-done').classList.contains('hidden');
  // Погоня/бій: клікаємо «Перехопити» при нагоді, тікаємо час до бою; guard — страховка від зависання.
  const pursueBattle = (maxTicks = 200): boolean => {
    for (let i = 0; i < maxTicks; i++) {
      if (inAir()) return true;
      const b = interceptBtn();
      if (b) b.click();
      btn('btn-tick').click();
    }
    return inAir();
  };

  it('контекст-стрічка прихована на геосцені, видима в погоню/бій, ховається після бою', () => {
    startParty();
    // на базі — прихована (джерело правди — панель «Винищувач» у колонці стану)
    expect($('ictx').classList.contains('hidden')).toBe(true);
    // запускаємо перехоплення: кнопка лише для виявленого НЛО в повітрі (критерій 1)
    let launched = false;
    for (let i = 0; i < 300 && !launched; i++) {
      const b = interceptBtn();
      if (b) {
        b.click();
        launched = fighterText().includes('погоня') || inAir();
      }
      if (!launched) btn('btn-tick').click();
    }
    expect(launched).toBe(true);
    // погоня: стрічка видима, ціль відома
    expect($('ictx').classList.contains('hidden')).toBe(false);
    expect($('ictx-status').textContent).toMatch(/погоня|бій/);
    expect($('ictx-target').textContent).not.toBe('—');
    // збереження вимкнене в повітряному бою (ADR-0026, патерн П6.3)
    expect(btn('btn-save-1').disabled).toBe(true);
    // бій — на полі перехоплення (п62.2, ADR-0322 п. 4): раунд і HP обох сторін; стрічка — лише для погоні
    expect(pursueBattle()).toBe(true);
    expect($('ictx').classList.contains('hidden')).toBe(true);
    expect($('air-round').textContent).toMatch(/^раунд \d+$/);
    expect($('air-fighter-hp').textContent).toContain('HP 4/4');
    expect($('air-probe-hp').textContent).toMatch(/HP \d+/);
    // Т.16: у бою час геосцени заморожено — кнопки вимкнені, а обробники
    // (виклик в обхід disabled) не рухають ні годинника, ні зондів, ні фінансів
    expect(btn('btn-tick').disabled).toBe(true);
    expect(btn('btn-day').disabled).toBe(true);
    const frozen = (): string[] => [$('clock').textContent, $('ops').textContent, $('money').textContent, $('air-field').textContent];
    const before = frozen();
    btn('btn-tick').onclick!(new MouseEvent('click') as PointerEvent);
    btn('btn-day').onclick!(new MouseEvent('click') as PointerEvent);
    expect(frozen()).toEqual(before);
    // доводимо бій до результату — поле показує рядок результату, час стоїть до «На мапу»
    let guard = 0;
    while (guard++ < 6000 && inAir()) {
      const choice = document.querySelector<HTMLButtonElement>('#air-field button.intercept-range[data-choice="впритул"]');
      if (!choice || choice.disabled) break;
      choice.click();
      vi.advanceTimersByTime(1100); // п62.4: ефект раунду
    }
    expect(inAir()).toBe(false);
    expect($('air-result').textContent).not.toBe('');
    expect(btn('btn-tick').disabled).toBe(true);
    const clock = $('clock').textContent; // аудит PR #1046: і обробники в обхід disabled час не рухають
    btn('btn-tick').onclick!(new MouseEvent('click') as PointerEvent);
    btn('btn-day').onclick!(new MouseEvent('click') as PointerEvent);
    expect($('clock').textContent).toBe(clock);
    btn('btn-air-close').click();
    expect($('air-field').classList.contains('hidden')).toBe(true);
    expect($('ictx').classList.contains('hidden')).toBe(true);
    expect(btn('btn-save-1').disabled).toBe(false);
    expect(btn('btn-tick').disabled).toBe(false); // Т.16: бій завершено — час знову йде
  });
});

// п18.3 (ADR-0153 п. 13, 15; рішення власника «А. Мінімум»): таймера 30 діб немає — без
// місій загроза доходить до 100, гру зупинено, як банкрутство; екран перемоги (П8.3a, endless) —
// сейвом зі статусом «перемога» (перемогу дає фінальна місія, п18.4).
const saveWithCampaign = (edit: (c: Record<string, unknown>) => void): void => {
  btn('btn-save-1').click();
  const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { campaign: Record<string, unknown> } };
  edit(raw.state.campaign);
  localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
  btn('btn-load-1').click();
};

describeScenario('п18.3: загроза 100 — поразка; перемога (сейв) → екран → «Грати далі» (endless)', (step) => {
  step('підготовка: нова партія — екрана перемоги нема, кампанія «триває», чип доби без «/30»', () => {
    startParty();
    expect($('clock').textContent).toBe('Д1 00:00');
    expect($('threat-num').textContent).toBe('0'); // п18.5 (ADR-0157): чип загрози замість «кампанія: …»
    expect($('campaign-progress').textContent).toBe('Д1'); // п18.3: без «/30»
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('campaign-defeat').classList.contains('hidden')).toBe(true);
  });

  step(
    'без місій: поріг 60 — штурм бази одразу (бій, рядок журналу, час стоїть); межа 30-ї доби — без перемоги',
    async () => {
      // п18.4 (ADR-0156; рішення власника «А. Мінімум»): штурм починається сам — вкладка бою, час стоїть
      let d = 0;
      while ($('battle-panel').classList.contains('hidden') && d++ < 40) passDay();
      expect($('battle-panel').classList.contains('hidden')).toBe(false);
      expect($('log').textContent).toContain('⚠ Штурм вузла «Рубіж»: загроза 60 — демони атакують базу.');
      expect($('bctx-kind').textContent).toBe('штурм бази');
      expect(btn('btn-evac').hidden).toBe(true); // евакуації в штурмі немає (рішення власника «А»)
      const clock = $('clock').textContent;
      passDay();
      expect($('clock').textContent).toBe(clock); // у бою час стоїть
      await runAutoBattle();
      expect($('bresult').textContent).toMatch(/ШТУРМ (ВІДБИТО ✓|НЕ ВІДБИТО ✗)/);
      closeBattle();
      expect($('battle-panel').classList.contains('hidden')).toBe(true);
      for (let i = 0; i < 30; i++) passDay();
      expect($('campaign-victory').classList.contains('hidden')).toBe(true); // межа 30-ї доби — без перемоги
    },
    60_000
  );

  step('загроза 100 — поразка, рядок журналу, час зупинено', () => {
    btn('btn-play-again').click();
    saveWithCampaign((c) => {
      c.threat = 98; // два очки — одна доба
      c.assaults = 3; // усі пороги штурму вже минули
    });
    passDay();
    // п18.5 (рішення власника «А. Два вікна + зупинка»): екран поразки з причиною, добою і розкладом рахунку
    expect($('threat-num').textContent).toBe('100');
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('campaign-defeat').classList.contains('hidden')).toBe(false);
    expect($('campaign-defeat-text').textContent).toMatch(/^Загроза Розриву досягла 100 на \d+-й добі\.$/);
    expect(scoreTilesLabel('campaign-defeat-lines')).toMatch(/^зонди \d+ × 100 · місії \d+ × 150 · живі \d+ × 50 · кредити 0,25 × \d+$/);
    expect($('log').textContent).toContain('✗ Загроза Розриву досягла 100 — партію програно.');
    const clock = $('clock').textContent;
    passDay();
    expect($('clock').textContent).toBe(clock); // гру закінчено (gameOver), як банкрутство
  });

  step('сейв зі статусом «поразка»: гру закінчено одразу після завантаження — час не йде', () => {
    btn('btn-play-again').click();
    saveWithCampaign((c) => {
      c.status = 'поразка';
      c.threat = 100;
      c.defeatDay = 1;
      c.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
    });
    expect($('campaign-defeat').classList.contains('hidden')).toBe(false);
    expect($('campaign-defeat-text').textContent).toBe('Загроза Розриву досягла 100 на 1-й добі.');
    expect($('campaign-defeat-score').textContent).toBe('375');
    passDay();
    expect($('clock').textContent).toBe('Д1 00:00');
    // п18.5: «Грати знов» на екрані поразки — нова партія, екран сховано
    btn('btn-defeat-again').click();
    expect($('campaign-defeat').classList.contains('hidden')).toBe(true);
    expect($('threat-num').textContent).toBe('0');
    saveWithCampaign((c) => {
      c.status = 'поразка';
      c.threat = 100;
      c.defeatDay = 1;
    });
    expect($('campaign-defeat').classList.contains('hidden')).toBe(false);
  });

  step('сейв зі статусом «перемога»: екран перемоги; «Грати далі» — екран зникає, час іде, рахунок не змінюється', () => {
    btn('btn-play-again').click();
    saveWithCampaign((c) => {
      c.status = 'перемога';
      c.victoryDay = 1;
      c.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
    });
    expect($('campaign-goal').textContent).toContain('Браму Розриву зачинено'); // п18.5
    expect($('campaign-victory').classList.contains('hidden')).toBe(false);
    expect($('campaign-victory-text').textContent).toBe(
      'Брама Розриву зачинена на 1-й добі. «Грати далі» — друга мета: закрити Розрив у районах і знищити його Серце.'
    );
    expect($('campaign-score').textContent).toBe('375');
    expect(scoreTilesLabel('campaign-score-lines')).toBe('зонди 0 × 100 · місії 0 × 150 · живі 6 × 50 · кредити 0,25 × 300');
    btn('btn-continue').click();
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('log').textContent).toContain('Партію продовжено');
    // п27.4 (ADR-0223): «Грати далі» після Брами — друга мета: печаті в «Операціях» (п28.2), загроза знову росте
    expect($('campaign-goal').textContent).toContain('Друга мета: закрийте Розрив у районах — печатей 0 з 4.');
    expect(document.getElementById('btn-seal-west')).not.toBeNull();
    expect(document.getElementById('btn-gate')).toBeNull();
    const threat = Number($('threat-num').textContent);
    passDay();
    expect($('clock').textContent).toBe('Д2 00:00');
    expect(Number($('threat-num').textContent)).toBeGreaterThan(threat);
    expect($('campaign-score').textContent).toBe('375');
  });

  // п30.7 (ADR-0252): «Грати далі» після «Серця» — третя мета: вилазка в «Операціях», загроза знову росте
  step('п27.4: перемога над «Серцем» — другий рядок рахунку; п30.7: «Грати далі» — третя мета', () => {
    btn('btn-play-again').click();
    saveWithCampaign((c) => {
      c.status = 'перемога';
      c.victoryDay = 1;
      c.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
      c.second = {
        sealed: ['west', 'north', 'east', 'south'],
        heartReadyAt: 0,
        victoryDay: 1,
        score: { probesShotDown: 0, missionsWon: 5, veteransAlive: 6, moneyLeft: 300, total: 1125 },
      };
    });
    expect($('campaign-victory').classList.contains('hidden')).toBe(false);
    expect($('campaign-victory-text').textContent).toBe(
      'Серце Розриву знищено на 1-й добі — місто вільне.' + ' «Грати далі» — третя мета: вилазки по той бік Розриву, до джерела Голосу.'
    );
    expect($('campaign-score').textContent).toBe('1\u00a0125');
    expect($('campaign-first-score').textContent).toBe('Брама Розриву — 1-а доба, рахунок 375');
    expect($('campaign-goal').textContent).toContain('Серце Розриву знищено');
    btn('btn-continue').click();
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('campaign-goal').textContent).toContain('Третя мета: вилазки по той бік — 0 з 3.');
    expect(document.getElementById('btn-sortie')).not.toBeNull();
    expect(document.getElementById('btn-heart')).toBeNull();
    const threat = Number($('threat-num').textContent);
    passDay();
    expect(Number($('threat-num').textContent)).toBeGreaterThan(threat);
    expect($('campaign-score').textContent).toBe('1\u00a0125');
  });

  // «Грати далі» лише ховав екран; п33.3 (ADR-0265 п. 4) — замість нього «Тримати місто», рахунок третьої перемоги лишається
  // «Грати далі» лише ховає екран: четвертої мети немає, загроза не росте, рахунок третьої перемоги лишається
  step('п30.8: перемога над Аватаром — третій рядок рахунку; п33.3: «Тримати місто» — місто живе далі', () => {
    btn('btn-play-again').click();
    saveWithCampaign((c) => {
      c.status = 'перемога';
      c.victoryDay = 1;
      c.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
      c.second = {
        sealed: ['west', 'north', 'east', 'south'],
        heartReadyAt: 0,
        victoryDay: 1,
        score: { probesShotDown: 0, missionsWon: 5, veteransAlive: 6, moneyLeft: 300, total: 1125 },
      };
      c.third = {
        sorties: 3,
        victoryDay: 2,
        score: { probesShotDown: 0, missionsWon: 8, veteransAlive: 6, moneyLeft: 400, total: 1600 },
      };
    });
    expect($('campaign-victory').classList.contains('hidden')).toBe(false);
    expect($('campaign-victory-text').textContent).toBe('Аватара Голосу знищено на 2-й добі — Розрив замовк, кампанію завершено.');
    expect($('campaign-score').textContent).toBe('1\u00a0600');
    expect($('campaign-first-score').textContent).toBe(
      'Брама Розриву — 1-а доба, рахунок 375 · Серце Розриву — 1-а доба, рахунок 1\u00a0125'
    );
    expect(scoreTilesLabel('campaign-score-lines')).toBe('зонди 0 × 100 · місії 8 × 150 · живі 6 × 50 · кредити 0,25 × 400');
    expect($('campaign-goal').textContent).toContain('Аватара Голосу знищено — кампанію завершено.');
    // п33.3 (ADR-0265 п. 1, 4): «Грати далі» немає — «Тримати місто»: місто живе далі, рахунок третьої перемоги лишається
    expect($('btn-continue').classList.contains('hidden')).toBe(true);
    btn('btn-hold-city').click();
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('log').textContent).toContain('Перемогу зафіксовано (рахунок 1600). Партію продовжено.');
    expect($('campaign-goal').textContent).toContain('Тримати місто. Протримались 0 діб.');
    for (const id of ['btn-sortie', 'btn-finale', 'btn-heart', 'btn-gate']) expect(document.getElementById(id)).toBeNull();
    passDay();
    expect($('clock').textContent).toBe('Д2 00:00');
    expect($('campaign-goal').textContent).toContain('Тримати місто. Протримались 1 добу.');
    expect($('campaign-victory').classList.contains('hidden')).toBe(true); // екран не повертається
    expect($('campaign-score').textContent).toBe('1\u00a0600');
  });

  step('«Грати знов»: рестарт — нова кампанія «триває», екран приховано', () => {
    btn('btn-play-again').click();
    expect($('clock').textContent).toBe('Д1 00:00');
    expect($('threat-num').textContent).toBe('0');
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('campaign-defeat').classList.contains('hidden')).toBe(true);
  });
});

// п18.4 (ADR-0156; рішення власника «А. Мінімум»): штурм без боєготових, турелі після «Ключа брами»,
// фінал «Брама Розриву» кнопкою панелі зондів; перемога — чинний екран перемоги.
type SaveState = {
  campaign: Record<string, unknown>;
  econ: { money: number };
  story: { seen: string[]; queue: { card: string; choice?: true }[] }; // п27.3
  geo: { minute: number };
  research: { completed: string[] };
  roster: { soldiers: { id: string }[]; hospital: Record<string, number> };
};
const saveEdit = (edit: (st: SaveState) => void): void => {
  btn('btn-save-1').click();
  const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: SaveState };
  edit(raw.state);
  localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
  btn('btn-load-1').click();
};

describeScenario('п18.4: штурм бази і «Брама Розриву»', (step) => {
  step('штурм без боєготових — програно без бою: рядок журналу, бій не відкрито, кредити −30 %', () => {
    startParty();
    saveEdit((st) => {
      st.campaign.threat = 59;
      for (const s of st.roster.soldiers) st.roster.hospital[s.id] = 500;
    });
    const money = Number($('money').textContent);
    btn('btn-tick').click(); // ще не доба — загроза 59
    let i = 0;
    while (!$('log').textContent!.includes('⚠ Штурм вузла') && i++ < 48) btn('btn-tick').click();
    expect($('log').textContent).toContain('⚠ Штурм вузла «Рубіж»: загроза 60 — демони атакують базу.');
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    btn('btn-tick').click(); // подію поразки журнал виводить наступним дренажем
    expect($('log').textContent).toMatch(/Штурм бази не відбито ✗ — втрачено \d+ кредит\S* і половину складу, загроза \+10/);
    expect(Number($('money').textContent)).toBeLessThan(money);
  });

  step('п18.5 (рішення власника «А. Два вікна + зупинка»): «+1 доба» стає на програному штурмі без боєготових', () => {
    btn('btn-play-again').click();
    for (let i = 0; i < 24; i++) btn('btn-tick').click(); // Д1 12:00
    saveEdit((st) => {
      st.campaign.threat = 59;
      for (const s of st.roster.soldiers) st.roster.hospital[s.id] = 500;
    });
    expect($('clock').textContent).toBe('Д1 12:00');
    // зонди теж зупиняють «+1 доба» — тиснути, доки штурм не стався; стати мусить рівно на межі доби
    const lost = (): number => ($('log').textContent!.match(/Штурм бази не відбито/g) ?? []).length; // журнал — і з минулих партій
    const before = lost();
    for (let i = 0; i < 10 && lost() === before; i++) btn('btn-day').click();
    expect(lost()).toBe(before + 1);
    // сід 42: загроза 60 — посеред доби (невиявлений зонд відлетів, +2), прогін став на штурмі, а не через 48 тіків
    expect($('clock').textContent).toBe('Д1 15:00');
  });

  step('штурм у сейві (чекає бою) — перший «+1 тік» відкриває бій замість тіку, годинник стоїть', () => {
    btn('btn-play-again').click();
    saveEdit((st) => {
      st.campaign.threat = 60;
      st.campaign.assaults = 1;
      st.campaign.assaultPending = true;
    });
    const clock = $('clock').textContent;
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    btn('btn-tick').click();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect($('bctx-kind').textContent).toBe('штурм бази');
    expect($('clock').textContent).toBe(clock);
  });

  step('після «Ключа брами» — турелі в штурмі: картка «Турель 1», рух турелі — підказка, без ходу', () => {
    btn('btn-play-again').click();
    saveEdit((st) => {
      st.campaign.threat = 59;
      st.research.completed.push('gate-key');
    });
    let i = 0;
    while ($('battle-panel').classList.contains('hidden') && i++ < 48) btn('btn-tick').click();
    expect($('bctx-kind').textContent).toBe('штурм бази');
    const card = document.querySelector<HTMLButtonElement>('#bsquad [data-unit="t1"]')!;
    expect(card.getAttribute('aria-label')).toContain('Турель 1');
    card.click();
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: 5 * 48 + 24, clientY: 5 * 48 + 24 }));
    expect($('binfo').textContent).toBe('Турель нерухома — лише вогонь і дозор.');
    // наведення на клітинку — без прев'ю шляху (рядок не стає «Шлях: N AP»)
    $('battle').dispatchEvent(new MouseEvent('mousemove', { clientX: 6 * 48 + 24, clientY: 5 * 48 + 24 }));
    expect($('binfo').textContent).toBe('Турель нерухома — лише вогонь і дозор.');
  });

  step(
    'штурм авто-боєм до кінця; брама — кнопкою панелі зондів, бій з евакуацією; поразка — повтор через добу',
    async () => {
      await runAutoBattle();
      expect($('bresult').textContent).toMatch(/ШТУРМ (ВІДБИТО ✓|НЕ ВІДБИТО ✗)/);
      closeBattle();
      btn('btn-play-again').click();
      saveEdit((st) => {
        st.research.completed.push('gate-key');
      });
      const gate = btn('btn-gate');
      expect(gate.textContent).toBe('▶ Атакувати Браму Розриву');
      gate.click();
      expect($('loadout-dialog').classList.contains('hidden')).toBe(false); // аудит PR #531: фінал — через вікно спорядження
      deploy();
      expect($('battle-panel').classList.contains('hidden')).toBe(false);
      expect($('bctx-kind').textContent).toBe('Брама Розриву');
      expect(btn('btn-evac').hidden).toBe(false);
      expect($('log').textContent).toContain('▶ Брама Розриву: загін висаджено біля брами');
      await runAutoBattle();
      // сід 42: загін авто-бою браму не бере — гілка поразки (перемога й екран — battle.test.ts і сейвом у п18.3)
      expect($('bresult').textContent).toContain('БРАМА РОЗРИВУ ВСТОЯЛА ✗ — повтор через добу');
      closeBattle();
      expect($('log').textContent).toContain('Брама Розриву встояла ✗ — загроза +10, повтор через добу');
      expect(document.getElementById('btn-gate')).toBeNull(); // повтор — через добу
      passDay();
      expect(document.getElementById('btn-gate')).not.toBeNull();
      // п18.5 (рішення власника «А. Кодом»): тап по порталу на геосцені (клітинка праворуч від вузла) = кнопка
      $('geo').dispatchEvent(new MouseEvent('click', { clientX: 8 * 48 + 24, clientY: 4 * 48 + 24 })); // вузол — нічого
      expect($('battle-panel').classList.contains('hidden')).toBe(true);
      $('geo').dispatchEvent(new MouseEvent('click', { clientX: 9 * 48 + 24, clientY: 4 * 48 + 24 }));
      deploy();
      expect($('battle-panel').classList.contains('hidden')).toBe(false);
      expect($('bctx-kind').textContent).toBe('Брама Розриву');
    },
    60_000
  );
});

// П11.6 (Фаза 11, ADR-0058/0013): критичний флоу «дослідити → виробити →
// екіпірувати → бойова дія» — суто через DOM реального застосунку (кнопки
// панелей, гарячі клавіші M/G, тап-тап бойовища). Детермінізм — сід 42,
// «норма»; час ганяємо кнопками доби й «До події» (Т.466), бій — фіксованими кліками.
describePage('П11.6: критичний флоу «дослідити → виробити → екіпірувати → бойова дія» (ADR-0013)', () => {
  const key = (code: string): void => {
    document.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  };
  const tap = (x: number, y: number): void => {
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
  };
  // п25.4 (ADR-0210): протоколи — у картці «Лабораторії» на картині бази, плитка показує стан
  const researchDone = (id: string): boolean =>
    $('rc-prj-' + id)
      .getAttribute('aria-label')!
      .includes('завершено');
  const openRoom = (place: number): void => {
    document.getElementById('bv-close')?.click();
    btn('bv-place-' + place).click();
  };

  // Т.463: на раннері CI флоу ріс 3,4 → 6,1 с; Т.466 (#856): ростер не перебудовується без змін, час — «До події»; межа типова.
  // #1172: знову 5–6 с — сховане «Збереження» й «Мета» перебудовувались щокліку; час усюди — «До події»
  it('дослідити → виробити → екіпірувати → граната і лікування в бою', () => {
    // чиста партія: сід 42, «норма» (баланс 300, ростер 6)
    startParty();
    // п18.3: 36 діб без місій — загроза 100 і поразка; флоу науки — у партії після перемоги
    // (endless, ADR-0033: загроза не росте), як після «Грати далі»; п27.4 — після «Серця» (друга мета пройдена);
    // Т.310 (293 (в)): після п30.7 «Грати далі» після «Серця» веде в живу третю мету — фікстура тепер після третьої
    // перемоги (п30.8, ADR-0253: кінець кампанії, «Грати далі» лише ховає екран), без сейвів «загроза 0» посеред флоу
    saveWithCampaign((c) => {
      c.status = 'перемога';
      c.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
      c.second = {
        sealed: ['west', 'north', 'east', 'south'],
        heartReadyAt: 0,
        victoryDay: 1,
        score: { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 },
      };
      c.third = { sorties: 3, victoryDay: 1, score: { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 } };
    });
    // п33.3 (ADR-0265 п. 1, 4): після третьої перемоги «Грати далі» немає — екран перемоги лишається, кампанія стоїть
    expect($('campaign-victory').classList.contains('hidden')).toBe(false);
    // кінець кампанії: campaignTick — no-op (штурмів бази й інцидентів немає), час флоу ніщо не зупиняє

    // 1. ДОСЛІДИТИ: «База» на панелі мапи, картка «Лабораторії» (п25.4); 2 вчених, старт «гелю» (індекс 2)
    btn('geo-view-base').click();
    openRoom(0);
    btn('btn-hire-scientist').click();
    btn('btn-hire-scientist').click();
    btn('rc-prj-medkit').click();
    btn('btn-start-2').click(); // «гель» — 80 (Т.19, ADR-0088): баланс 300−200−80
    expect($('money').textContent).toBe('20');
    let done = researchDone('medkit');
    for (let i = 0; i < 200 && !done; i++) {
      btn('btn-event').click();
      done = researchDone('medkit');
    }
    expect(done).toBe(true); // 2 вчені = 2 точки/добу → 16 діб

    // Т2 «осколкова граната» (передумова «гель» виконана) — ще 20 діб
    btn('rc-prj-grenade').click();
    btn('btn-start-4').click();
    done = researchDone('grenade');
    for (let i = 0; i < 200 && !done; i++) {
      btn('btn-event').click();
      done = researchDone('grenade');
    }
    expect(done).toBe(true);

    // 2. ВИРОБИТИ: картка «Кузні»; замовлення обох предметів (12 і 16 тіків) — «До події» до обох на складі
    openRoom(1);
    btn('rc-itm-medkit').click();
    btn('btn-order-medkit').click();
    btn('rc-itm-grenade').click();
    btn('btn-order-grenade').click();
    // п44.2 (ADR-0284): склад — значками з числом, назва — в aria-label значка
    const stock = (): (string | null)[] => [...$('forge-store').querySelectorAll('.rc-chip')].map((c) => c.getAttribute('aria-label'));
    // Т.466 (#856): «До події» (зупинка на готовому предметі), а не 48 кліків «+1 тік» — кожен клік перемальовує весь інтерфейс
    for (let i = 0; i < 10 && !(stock().includes('Регенеративний гель 1') && stock().includes('Імпульсна граната 1')); i++) {
      btn('btn-event').click();
    }
    const store = stock();
    expect(store).toContain('Регенеративний гель 1');
    expect(store).toContain('Імпульсна граната 1');
    btn('bv-close').click();

    // 3. ЕКІПІРУВАТИ: s1 — граната, s2 — гель (перші дві картки ростеру)
    btn('btn-equip-s1-grenade').click();
    btn('btn-equip-s2-medkit').click();
    expect(btn('btn-equip-s1-grenade').textContent).toBe('✓'); // п45.2 (ADR-0285 М1): плитка — картинка і «✓»
    expect(btn('btn-equip-s2-medkit').textContent).toBe('✓');

    // п33.3: бій — після «Тримати місто» (екран перемоги закрито; доба входу — сьогодні, надбавки ворогів ще немає)
    btn('btn-hold-city').click();
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);

    // 4. Місія: детерміновано чекаємо приземленого НЛО (сід 42) і висаджуємось
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-event').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true);
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);

    // 5. БОЙОВА ДІЯ: s1 у (2,2) — граната в скупчення (friendly fire ADR-0058 —
    // свідома ціна: після вибуху хтось із загону поранений), потім s2 (медик,
    // (3,2)) лікує пораненого тап-тапом (клавіша M)
    tap(2, 2); // вибір s1 — зона висадки SQUAD_SPAWN[0]
    expect($('binfo').textContent).toContain('AP 10/10');
    key('KeyG'); // зведення гранати (гаряча клавіша G — рішення власника)
    expect($('binfo').textContent).toContain('Граната');
    // валідний епіцентр: порожня клітинка з лінією кидка (клік по юніту — перевибір)
    const candidates: [number, number][] = [
      [4, 2],
      [3, 1],
      [3, 3],
      [2, 1],
      [1, 2],
      [4, 3],
      [2, 4],
    ];
    let thrown = false;
    for (const [ex, ey] of candidates) {
      key('KeyG'); // перевзводимо після невдалих спроб (режин міг скинутись вибором)
      tap(ex, ey);
      if ($('binfo').textContent.includes('Зона вибуху')) {
        tap(ex, ey); // повторний тап у ту саму клітинку — кидок
        thrown = true;
        break;
      }
    }
    expect(thrown).toBe(true);
    expect($('log').textContent).toContain('кидає гранату'); // журнал бою (ADR-0027)

    // медик s2: вибір, зведення гелю (M), тап-тап по пораненому союзнику
    tap(3, 2); // вибір s2 — SQUAD_SPAWN[1]
    key('KeyM');
    expect($('binfo').textContent).toContain('Гель');
    const wounded: [number, number][] = [
      [2, 2],
      [2, 3],
      [3, 2],
    ]; // сусіди ≤1: s1, s3, соба
    let healed = false;
    for (const [tx, ty] of wounded) {
      key('KeyM');
      tap(tx, ty);
      if ($('binfo').textContent.includes('повторний клік')) {
        tap(tx, ty); // лікування
        healed = true;
        break;
      }
    }
    expect(healed).toBe(true);
    expect($('binfo').textContent).toContain('лікує');
    expect($('log').textContent).toContain('лікує');
  });

  // Т.466 (#856): ростер перебудовується лише коли змінився вигляд чи партія — тік без змін лишає ті самі вузли
  it('ростер: тік без змін — ті самі вузли; вербування і нова партія — перебудова', () => {
    startParty();
    const first = $('roster').firstElementChild;
    const tile = $('roster').querySelector('.itm-tile');
    btn('btn-tick').click();
    expect($('roster').firstElementChild).toBe(first);
    expect($('roster').querySelector('.itm-tile')).toBe(tile);
    const rows = $('roster').querySelectorAll('.soldier').length;
    recruit();
    expect($('roster').querySelectorAll('.soldier').length).toBe(rows + 1);
    expect($('roster').firstElementChild).not.toBe(first);
    // та сама розкладка в новій партії з тим самим сідом — нові вузли (замикання кнопок тримають нову партію)
    const before = $('roster').firstElementChild;
    startParty();
    expect($('roster').firstElementChild).not.toBe(before);
  });
});

describePage('п28.2: права колонка без вкладок, «Операції» під мапою (ADR-0228 п. 7, п. 9; було — П12.4, ADR-0065)', () => {
  const titles = (sel: string): string[] =>
    Array.from(document.querySelectorAll(sel + ' > section.panel')).map((p) => p.querySelector('h2')!.textContent ?? '');

  it('розмітка: у колонці — «Ростер загону» (п42.2; п42.3 — «Райони» карткою на мапі) без вкладок; «Операції» — у зоні під мапою; «Збереження» — вікно поза колонкою (Т.128)', () => {
    const col = htmlRaw.match(/<aside id="status">[\s\S]*?<\/aside>/)![0];
    expect(col).not.toContain('status-tabs');
    expect(col).not.toContain('data-tab');
    expect(col).not.toContain('id="probes"');
    // п19.4 (ADR-0159 п. 15): середня колонка — три панелі; п28.2: «Інциденти» — рядки «Операцій»; п39.2 (ADR-0276 п. 1) —
    // лише «Ангар», «Мета кампанії» — смугою над мапою (#focus), «Райони» — картка тапом по мапі (п42.2–п42.3: «Фінанси» й «Райони» прибрано)
    const mid = htmlRaw.match(/<aside id="mid">[\s\S]*?<\/aside>/)![0];
    expect((mid.match(/<section class="panel"[^>]*data-gt="base">/g) ?? []).length).toBe(1); // ADR-0364 п. 9: вкладка «Вузол» смуги (п24.4 — «Мапа»)
    expect(mid).toContain('<div id="fighter"></div>');
    expect(htmlRaw).not.toContain('id="regions"'); // п42.3 (ADR-0281, Р-А): панель «Райони» прибрано
    expect($('region-card').parentElement!.id).toBe('geo-stage');
    expect($('campaign-goal').closest('#focus')).not.toBeNull();
    expect($('goal-panel').nextElementSibling!.id).toBe('geo-panel');
    expect(mid).not.toContain('incidents');
    expect(col).not.toContain('save-panel');
    expect($('save-dialog').contains($('save-panel'))).toBe(true);
    expect($('ops-panel').parentElement!.id).toBe('layout');
    expect($('ops-panel').dataset.gt).toBe('map');
  });

  it('п39.2: смуга «Мети» розгортається тапом; посилання «Ангара» відкриває «Кузню» на картині бази', () => {
    startParty('42');
    const strip = $('goal-panel');
    const lines = $('campaign-goal'); // перемикач для клавіатури; h2 лишається заголовком
    expect(lines.getAttribute('role')).toBe('button');
    expect(strip.hasAttribute('role')).toBe(false);
    expect(lines.getAttribute('aria-expanded')).toBe('false');
    expect(strip.classList.contains('open')).toBe(false);
    strip.click();
    expect(lines.getAttribute('aria-expanded')).toBe('true');
    lines.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(strip.classList.contains('open')).toBe(false);
    // аудит PR #748: пробіл на смузі не доходить до клавіші «До події» (час не рушить)
    const clock = $('clock').textContent;
    lines.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(strip.classList.contains('open')).toBe(true);
    expect($('clock').textContent).toBe(clock);
    // тексти рядків — без змін (renderGoalPanel), згорнута смуга лише ховає частину CSS-ом
    expect($('campaign-goal').querySelector('.goal-chain')!.textContent).toMatch(/^Ланцюжок: /);
    btn('btn-hangar-forge').click();
    expect($('geo-view-base').getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('btn-order-interceptor')).not.toBeNull();
  });

  // ADR-0364 п. 15–16, EARS 12–13
  it('порожня зона вікна висадки й рядок про готову річ — «Кузня» на цій речі; рядок про зонд — його рядок в «Операціях»', () => {
    startParty();
    btn('btn-save-1').click(); // слот зайнятий — «Завантажити» діє
    const party = createParty(42);
    party.workshop.queue.push({ id: 'grenade', ticksLeft: 1 });
    party.research.completed.push('grenade');
    localStorage.setItem('rubezh.save.1', serializeParty(party, ''));
    btn('btn-load-1').click();
    const row = (re: RegExp): HTMLButtonElement =>
      [...document.querySelectorAll<HTMLButtonElement>('#log button.j-go')].find((b) => re.test(b.textContent))!;
    btn('btn-tick').click();
    btn('btn-log').click();
    row(/граната/i).click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect($('geo-view-base').getAttribute('aria-pressed')).toBe('true');
    expect($('rc-itm-grenade').getAttribute('aria-pressed')).toBe('true');
    btn('geo-view-city').click();
    for (let i = 0; i < 60 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    btn('btn-log').click();
    row(/приземлився/).click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    const op = document.querySelector('#ops [id^="op-probe-"]')!;
    expect(document.activeElement).toBe(op); // рядок, а не «Запустити місію»: утримана Enter її не натисне
    // висадка: око порожнє — вікно закрито без бою, «Кузня» — на оці, хоч його ще не досліджено
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    document.querySelector<HTMLButtonElement>('.lo-card.on [id$="-optics"]')!.click();
    expect($('loadout-dialog').classList.contains('hidden')).toBe(true);
    expect($('geo-view-base').getAttribute('aria-pressed')).toBe('true');
    expect($('rc-itm-optics').getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('button.mission')).not.toBeNull(); // операція чекає
    // бій: рядки — текст
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    deploy();
    expect(document.querySelectorAll('#log button.j-go')).toHaveLength(0);
  });

  // п91.3 (ADR-0381 п. 16): вибір у вікні перед вильотом доходить до бою
  it.each([true, false])('«Борсук» зі складу, у вікні лишено в загоні — %s: стільки ж його в бою', (take) => {
    startParty();
    btn('btn-save-1').click();
    const party = createParty(42);
    party.workshop.store.robot = 1;
    localStorage.setItem('rubezh.save.1', serializeParty(party, ''));
    btn('btn-load-1').click();
    for (let i = 0; i < 60 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    if (!take) btn('btn-lo-pick-robot').click();
    deploy();
    expect(document.querySelectorAll('#bsquad .sq-card').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('#bsquad .sq-robot')).toHaveLength(take ? 1 : 0);
  });

  it('цілі журналу: перехоплювач — плитка у фокусі (не «Замовити»); погоня — лише зонд; кінець партії — жодної', () => {
    startParty();
    btn('btn-save-1').click();
    const load = (edit: (p: ReturnType<typeof createParty>) => void): void => {
      const party = createParty(42);
      party.workshop.queue.push({ id: 'interceptor', ticksLeft: 1, region: 'east' });
      edit(party);
      localStorage.setItem('rubezh.save.1', serializeParty(party, ''));
      btn('btn-load-1').click();
      btn('btn-tick').click();
    };
    const goals = (): string[] => [...document.querySelectorAll('#log button.j-go')].map((b) => b.textContent);
    const forgeRow = expect.stringContaining('перехоплювач 2 виготовлено');
    load(() => {});
    expect(goals()).toEqual([forgeRow]);
    document.querySelector<HTMLButtonElement>('#log button.j-go')!.click();
    expect(document.activeElement?.id).toBe('rc-itm-interceptor');
    btn('geo-view-city').click();
    btn('btn-hangar-forge').click(); // слот «Ангара» — як був: одразу кнопка замовлення
    expect(document.activeElement?.id).toBe('btn-order-interceptor');

    for (let i = 0; i < 60 && document.querySelector('button.intercept:not(:disabled)') === null; i++) btn('btn-tick').click();
    expect(goals()).toEqual([expect.stringContaining('Виявлено зонд'), forgeRow]);
    document.querySelector<HTMLButtonElement>('button.intercept:not(:disabled)')!.click();
    expect(goals()).toEqual([expect.stringContaining('Виявлено зонд')]);

    startParty(); // під час погоні завантаження вимкнено
    load((p) => {
      p.geo.minute = 23 * 60 + 30; // цей самий тік — межа доби: виріб готовий і загроза 100
      Object.assign(p.campaign, { threat: 98, assaults: 3 });
    });
    expect(btn('btn-tick').disabled).toBe(true);
    expect($('log').textContent).toContain('перехоплювач 2 виготовлено');
    expect(goals()).toEqual([]);
  });

  it('флоу: «Ростер загону» видно завжди; ключ вкладки колонки не читається і не пишеться', () => {
    localStorage.setItem('rubezh.settings.status-tab', 'base');
    startParty();
    expect(
      titles('#status').filter((_, k) => !document.querySelectorAll('#status > section.panel')[k]!.classList.contains('hidden'))
    ).toEqual(['Ростер загону']); // п42.2 (ADR-0281): «Фінанси» прибрано; п42.3: «Райони» — картка тапом по мапі
    expect($('roster').textContent).toContain('оперативник');
    expect($('money').textContent).not.toBe('');
    expect(document.getElementById('status-tabs')).toBeNull();
    localStorage.removeItem('rubezh.settings.status-tab');
    btn('btn-tick').click();
    expect(localStorage.getItem('rubezh.settings.status-tab')).toBeNull();
  });

  it('у бою колонка dimmed (П6.3 без змін), «Операцій» не видно, журнал — смуга; після бою dimmed знято', async () => {
    startParty();
    let found = false;
    for (let i = 0; i < 1500 && !found; i++) {
      btn('btn-tick').click();
      found = document.querySelector('button.mission') !== null;
    }
    expect(found).toBe(true); // сід 42: місія детерміновано
    (document.querySelector('#ops button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('status').classList.contains('dimmed')).toBe(true); // чинний механізм П6.3
    expect($('layout').classList.contains('in-battle')).toBe(true); // CSS: #layout.in-battle #ops-panel — схована
    expect(document.body.classList.contains('log-badged')).toBe(false); // у бою — журнал-смуга
    await runAutoBattle();
    closeBattle();
    expect($('status').classList.contains('dimmed')).toBe(false);
    expect(document.body.classList.contains('log-badged')).toBe(true);
  });
});

describePage('Т.78: гарматний модуль вручну — панель «Перехоплювач» на сторінці', () => {
  it('модуль зі складу: «Встановити» → рядок стану і запис журналу «Вузол»; «Зняти» → назад на склад', () => {
    startParty();
    btn('btn-save-1').click();
    const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { workshop: { store: Record<string, number> } } };
    raw.state.workshop.store['gun-module'] = 1;
    localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
    btn('btn-load-1').click();
    btn('btn-gun-install').click();
    expect($('btn-gun-remove').classList.contains('on')).toBe(true); // п59.3: встановлений модуль — підсвічений значок картки «Ангара»
    expect(document.getElementById('btn-gun-install')).toBeNull();
    const texts = (): string[] => Array.from(document.querySelectorAll('#log li[data-cat="base"]')).map((li) => li.textContent ?? '');
    expect(texts().some((t) => t === '⚑ Кузня: гарматний модуль встановлено на перехоплювач')).toBe(true);
    btn('btn-gun-remove').click();
    expect(document.getElementById('btn-gun-remove')).toBeNull();
    expect(texts().some((t) => t === '⚑ Кузня: гарматний модуль знято з перехоплювача → склад')).toBe(true);
    expect(document.getElementById('btn-gun-install')).not.toBeNull(); // модуль знову на складі
  });
});

describePage('П12.5: зрозумілість розвитку — числові ефекти до дії (ADR-0065; п25.4 — у картках приміщень)', () => {
  // ефект обраного протоколу чи виробу — під плитками картки (п25.4, ADR-0210)
  const detail = (tile: string): string => {
    btn(tile).click();
    return $('bv-card').querySelector('.rc-detail')!.textContent ?? '';
  };

  it('флоу: картка «Лабораторії» — ефекти протоколів до старту, числа від першого оперативника', () => {
    startParty();
    btn('btn-save-1').click(); // сейв — беремо реальні характеристики першого солдата
    const s0 = (
      JSON.parse(localStorage.getItem('rubezh.save.1')!).state as { roster: { soldiers: { maxHp: number; firingAccuracy: number }[] } }
    ).roster.soldiers[0];
    btn('geo-view-base').click();
    btn('bv-place-0').click();
    expect(detail('rc-prj-armor')).toContain('Важка броня: −1 від кожного влучання і −2 AP'); // п29.9
    expect(detail('rc-prj-optics')).toContain(
      'Точність оперативника з оком — ' +
        Math.round(Math.min(HIT_CHANCE_CAP, s0.firingAccuracy + OPTICS_ACCURACY_BONUS) * 100) +
        ' % замість ' +
        Math.round(s0.firingAccuracy * 100) +
        ' %'
    );
    expect(detail('rc-prj-medkit')).toContain('Лікує ' + HEAL_AMOUNT + ' HP');
    expect(detail('rc-prj-grenade')).toContain('Пошкодження ' + GRENADE_DAMAGE[0] + '–' + GRENADE_DAMAGE[1]);
    expect(detail('rc-prj-lab-extension')).toContain('протоколи в роботі одночасно замість');
    expect(detail('rc-prj-gun-module')).toContain('на ' + GUN_MODULE_DAMAGE + ' пошкодження більше за раунд');
    expect(document.querySelectorAll('#bv-card .rc-tile.run')).toHaveLength(0); // жоден протокол не запущено
  });

  it('флоу: картка «Кузні» — ефекти виробів видимі ДО замовлення (критерії 1–2)', () => {
    startParty();
    btn('geo-view-base').click();
    btn('bv-place-1').click();
    expect(detail('rc-itm-armor')).toContain('−' + HEAVY_ARMOR_AP_PENALTY + ' AP'); // п29.9: важка броня
    expect(detail('rc-itm-medkit')).toContain('+' + HEAL_AMOUNT + ' HP');
    expect(detail('rc-itm-grenade')).toContain('уражає і своїх');
    btn('rc-fgrp-3').click(); // п65.3 (ADR-0325): модулі перехоплювача — у вкладці «Перехоплювач»
    expect(detail('rc-itm-gun-module')).toContain('+' + GUN_MODULE_DAMAGE + ' пошкодження за раунд повітряного бою');
    btn('rc-fgrp-0').click();
    btn('rc-itm-medkit').click();
    expect(btn('btn-order-medkit').disabled).toBe(true); // ще не досліджено — ефект усе одно показано
  });
});

describePage('Т.43: «До події», зупинки «+1 доба» і пробіл', () => {
  const clock = (): string | null => $('clock').textContent;
  const probeCount = (): number => document.querySelectorAll('#ops [id^="op-probe-"]').length;
  // повертає defaultPrevented: істина лише для пробілу, що зрушив час
  const space = (target: EventTarget = document): boolean => {
    const ev = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  // Т.107: тік першого виявлення — стала (сід 42), а не значення з першого тесту блоку: тести, що його
  // звіряють, — самодостатні й зелені поодинці (`-t`); еталон кліками «+1 тік» звіряє цю сталу
  const firstDetection = 'Д1 09:30';

  it('еталон: кліками «+1 тік» до першого виявлення зонда (сід 42)', () => {
    startParty();
    for (let i = 0; i < 48 && probeCount() === 0; i++) btn('btn-tick').click();
    expect(probeCount()).toBe(1);
    expect(clock()).toBe(firstDetection);
  });

  it('«До події» з нової партії стає на тому самому тіку, що й еталон', () => {
    startParty();
    expect(btn('btn-event').disabled).toBe(false);
    expect(btn('btn-event').getAttribute('aria-label')).toBe('До події'); // Т.577: значок, назва в aria-label
    expect(btn('btn-event').title).toBe('Час іде до першої події, найдовше 1 добу (пробіл)');
    btn('btn-event').click();
    expect(clock()).toBe(firstDetection);
    expect(probeCount()).toBe(1);
  });

  it('пробіл на геосцені — те саме, що клік «До події»', () => {
    startParty();
    expect(space()).toBe(true); // preventDefault — сторінка не прокручується
    expect(clock()).toBe(firstDetection);
  });

  it('пробіл із поля вводу не діє; з кнопки без рамки фокусу — «До події», а не ця кнопка', () => {
    startParty();
    const before = clock();
    expect(space($('new-game-seed'))).toBe(false);
    expect(clock()).toBe(before);
    expect(space(btn('btn-tick'))).toBe(true); // подія з кнопки, що не у фокусі (як після кліку мишею — :focus-visible немає)
    expect(clock()).toBe(firstDetection); // не +30 хв від «+1 тік»
  });

  it('Т.98: кнопку, вибрану клавішею Tab, пробіл не перехоплює — її натискає браузер; після вказівника — знову «До події»', () => {
    startParty();
    const before = clock();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true }));
    btn('btn-tick').focus();
    expect(space(btn('btn-tick'))).toBe(false);
    expect(clock()).toBe(before);
    expect(document.activeElement).toBe(btn('btn-tick'));
    btn('btn-tick').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(space(btn('btn-tick'))).toBe(true);
    expect(clock()).toBe(firstDetection);
    expect(document.activeElement).not.toBe(btn('btn-tick')); // фокус знято
  });

  it.each(['help-screen', 'game-menu', 'settings-dialog', 'new-game-dialog', 'exit-confirm', 'campaign-victory'])(
    'пробіл не діє під відкритим вікном #%s',
    (id) => {
      startParty();
      const before = clock();
      $(id).classList.remove('hidden');
      expect(space()).toBe(false);
      expect(clock()).toBe(before);
      $(id).classList.add('hidden');
      expect(space()).toBe(true);
      expect(clock()).toBe(firstDetection);
    }
  );

  it('пробіл не діє на стартовому екрані після виходу з гри', () => {
    startParty();
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    expect(space()).toBe(false);
    expect(clock()).toBe('Д1 00:00');
  });

  it('одужання зупиняє «До події», але не «+1 доба» (поранений через правку сейва)', () => {
    startParty();
    btn('btn-save-1').click();
    const save = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
      state: { roster: { soldiers: { id: string }[]; hospital: Record<string, number> } };
    };
    save.state.roster.hospital[save.state.roster.soldiers[0].id] = 2; // одужає за 2 тіки
    localStorage.setItem('rubezh.save.1', JSON.stringify(save));
    btn('btn-load-1').click();
    expect($('ready').textContent).toBe('5/6');
    btn('btn-event').click();
    expect(clock()).toBe('Д1 01:00');
    expect($('ready').textContent).toBe('6/6');
    btn('btn-load-1').click();
    btn('btn-day').click();
    expect(clock()).toBe(firstDetection);
  });

  it('рядок «Наступний крок»: час → зонд у повітрі → зонд приземлився; у бою прихований', () => {
    startParty();
    const step = $('next-step');
    expect(step.classList.contains('hidden')).toBe(false);
    // п27.3 (ADR-0222; 245 (в)): у новій партії лабораторія простоює — «найміть техноманта», не «рухайте час»
    expect(step.textContent).toBe('Наступний крок: найміть техноманта в «Лабораторії»');
    btn('btn-event').click(); // Д1 09:30 — зонд виявлено в повітрі
    expect(step.textContent).toBe('Наступний крок: зонд у повітрі — перехопіть або чекайте приземлення');
    btn('btn-event').click(); // Д1 11:00 — приземлився
    const win = /вікно ([\d,]+) год/.exec(document.querySelector('#ops [id^="op-probe-"]')!.textContent)![1];
    expect(step.textContent).toBe('Наступний крок: зонд приземлився — запустіть місію (вікно ' + win + ' год)');
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    deploy();
    expect(step.classList.contains('hidden')).toBe(true);
    expect(step.textContent).toBe('');
  });

  it('аудит PR #602: «Наступний крок» з відкритим журналом — журнал закривається, кнопка дії в «Операціях» у фокусі', () => {
    startParty();
    btn('btn-event').click(); // зонд у повітрі
    btn('btn-log').click();
    expect($('journal').classList.contains('expanded')).toBe(true);
    btn('next-step').click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect((document.activeElement as HTMLElement).classList.contains('intercept')).toBe(true);
  });

  it('Т.79: клік по «Наступний крок» — кнопка дії у фокусі й підсвічена (п28.2: без вкладок колонки)', () => {
    startParty();
    const step = btn('next-step');
    expect(step.tagName).toBe('BUTTON');
    step.click(); // п27.3 (245 (в)): «найміть техноманта» — картка «Лабораторії» на картині бази, кнопка найму
    expect($('bv-card').dataset.room).toBe('lab');
    expect(document.activeElement?.id).toBe('btn-hire-scientist');
    expect($('btn-hire-scientist').classList.contains('step-target')).toBe(true);
    btn('btn-event').click(); // зонд у повітрі
    expect(step.textContent).toContain('перехопіть');
    step.click();
    expect((document.activeElement as HTMLElement).classList.contains('intercept')).toBe(true);
    expect(document.activeElement!.closest('#ops')).not.toBeNull(); // п28.2: «Перехопити» — у «Операціях»
    btn('btn-event').click(); // приземлився
    step.click();
    expect((document.activeElement as HTMLElement).classList.contains('mission')).toBe(true);
    expect(document.activeElement!.closest('#ops')).not.toBeNull();
  });

  // Т.97 (аудит Т.79): id динамічних цілей (btn-order-<предмет>, btn-equip-<оперативник>-<слот>,
  // btn-gun-install, btn-repair, btn-mission-<зонд>) — на справжній сторінці; вибір зонда з найменшим
  // вікном (кілька зондів) тримає юніт-тест у next-step.test.ts, тут зонд один: стан правкою сейва, клік по рядку,
  // фокус — на кнопці з id, який називає nextStep
  it('Т.97: клік по рядку дає фокус кнопці з id цілі — для кожної динамічної цілі на сторінці', () => {
    startParty();
    btn('btn-save-1').click();
    const base = localStorage.getItem('rubezh.save.1')!;
    type S = {
      econ: { money: number };
      research: { completed: string[] };
      workshop: { store: Record<string, number>; log: { type: string; id: string }[] };
      intercept: { fighters: { hp: number }[] };
      roster: { soldiers: { id: string }[] };
    };
    const load = (edit: (s: S) => void): void => {
      const save = JSON.parse(base) as { state: S };
      save.state.econ.money = 10_000;
      edit(save.state);
      localStorage.setItem('rubezh.save.1', JSON.stringify(save));
      btn('btn-load-1').click();
      btn('next-step').click();
    };
    const cases: [string, (s: S) => void, string][] = [
      ['order', (s) => s.research.completed.push('optics'), 'btn-order-optics'],
      ['issue', (s) => (s.workshop.store.grenade = 1), 'btn-gear-all'], // ADR-0362: «Спорядити» ростера
      ['install', (s) => (s.workshop.store['gun-module'] = 1), 'btn-gun-install'],
      ['repair', (s) => (s.intercept.fighters[0].hp = 1), 'btn-repair'],
      [
        'refill',
        (s) => {
          s.research.completed.push('medkit');
          s.workshop.log.push({ type: 'produced', id: 'medkit' });
        },
        'btn-order-medkit',
      ],
    ];
    for (const [name, edit, id] of cases) {
      load(edit);
      expect(document.activeElement?.id, name).toBe(id);
    }
    // зонд приземлився: фокус — на кнопці місії саме цього зонда
    localStorage.setItem('rubezh.save.1', base);
    btn('btn-load-1').click();
    btn('btn-event').click(); // зонд у повітрі
    btn('btn-event').click(); // приземлився
    btn('next-step').click();
    const probe = document.querySelector('#ops button.mission')!;
    expect(probe.id).toMatch(/^btn-mission-/);
    expect(document.activeElement).toBe(probe);
  });

  it('Т.79, п28.2: цілі рядка «Наступний крок» — у панелях без вкладок колонки', () => {
    startParty();
    expect(document.querySelector('[data-tab]')).toBeNull();
    expect($('btn-hire').closest('#status')).not.toBeNull();
    expect($('roster').closest('#status')).not.toBeNull();
    expect($('ops').closest('#ops-panel')).not.toBeNull(); // старти — у «Операціях» під мапою
    expect($('base-view').closest('#geo-stage')).not.toBeNull(); // п25.4: «Кузня» — картка на картині бази (ціль з room)
    expect($('fighter').closest('#mid')).not.toBeNull(); // п19.4: «Перехоплювачі» — середня колонка
    expect(document.getElementById('btn-event')?.closest('#topbar')).not.toBeNull();
    // Т.80: рядок — у заголовку «Геосцени» поруч із «Геосцена», не в шапці
    expect($('next-step').closest('#topbar')).toBeNull();
    expect($('next-step').parentElement?.id).toBe('geo-head');
    expect($('next-step').previousElementSibling?.textContent).toBe('Геосцена');
    // п25.3 (ADR-0209): перемикач «Місто · База» — у куті сцени панелі мапи, не в заголовку (рядок лишається поруч із назвою);
    // п39.3 (ADR-0276 п. 3): значка журналу в заголовку немає — журнал у «Меню»
    expect($('geo-view').parentElement?.id).toBe('geo-stage');
    expect(document.getElementById('log-badge')).toBeNull();
  });

  it('у бою «До події» неактивна, пробіл і клік в обхід disabled часу не рухають', () => {
    startParty();
    let launched = false;
    for (let i = 0; i < 1500 && !launched; i++) {
      const m = document.querySelector<HTMLButtonElement>('button.mission');
      if (m && !m.disabled) {
        m.click();
        deploy();
        launched = true;
      } else btn('btn-tick').click();
    }
    expect(launched).toBe(true);
    expect(btn('btn-event').disabled).toBe(true);
    const before = clock();
    expect(space()).toBe(false);
    btn('btn-event').onclick!(new MouseEvent('click') as PointerEvent);
    expect(clock()).toBe(before);
  });
});

describePage('Т.98: гарячі клавіші геосцени D / T / N', () => {
  const key = (code: string, target: EventTarget = document): boolean => {
    const ev = new KeyboardEvent('keydown', { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  const clock = (): string | null => $('clock').textContent;
  const space = (target: EventTarget): boolean => key('Space', target);

  it('T — «+1 тік», D — «+1 доба»: те саме, що клік по кнопці', () => {
    startParty();
    expect(key('KeyT')).toBe(true);
    expect(clock()).toBe('Д1 00:30');
    startParty();
    btn('btn-day').click();
    const byClick = clock();
    startParty();
    expect(key('KeyD')).toBe(true);
    expect(clock()).toBe(byClick);
  });

  it('N — те саме, що клік по «Наступний крок»: фокус на кнопці дії', () => {
    startParty();
    expect(key('KeyN')).toBe(true);
    expect(document.activeElement?.id).toBe('btn-hire-scientist'); // п27.3: «найміть техноманта» — у картці «Лабораторії»
    expect($('btn-hire-scientist').classList.contains('step-target')).toBe(true);
    const before = clock();
    expect(key('Space', btn('btn-hire-scientist'))).toBe(false); // фокус після N — з клавіатури: кнопку тисне браузер
    expect(clock()).toBe(before);
    $('clock').dispatchEvent(new Event('pointerdown', { bubbles: true }));
  });

  it('підказки кнопок і «Як грати» називають клавіші', () => {
    expect(btn('btn-tick').title).toBe('Час іде на 30 хв (T)');
    expect(btn('btn-day').title).toBe(
      'Час іде добу; стає раніше, коли зонд виявлено чи приземлився, почався штурм чи з’явився інцидент (D)'
    );
    expect(btn('next-step').title).toBe('Показати кнопку дії (N)');
    btn('btn-help').click();
    // п24.6 (ADR-0205): клавіші часу і N — у «Час і старт» «Основ», Esc — у вкладці «Бій»
    expect($('help-screen').textContent).toContain('T — «+1 тік (30 хв)»');
    expect($('help-screen').textContent).toContain('D — «+1 доба»');
    expect($('help-screen').textContent).toContain('«Наступний крок» (N)');
    expect(document.querySelector('#help-battle .help-key[aria-label="Esc — скасувати"]')).not.toBeNull(); // п47.4: слово — в aria-label
    btn('btn-help-close').click();
  });

  it('N з прихованим рядком «Наступний крок» нічого не робить і клавішу не перехоплює', () => {
    startParty();
    $('next-step').classList.add('hidden');
    btn('btn-day').focus();
    expect(key('KeyN')).toBe(false);
    expect(document.activeElement?.id).toBe('btn-day');
    expect(space(btn('btn-day'))).toBe(true); // фокус не з клавіатури — пробіл і далі «До події»
    $('next-step').classList.remove('hidden');
  });

  it.each(['help-screen', 'game-menu', 'settings-dialog', 'new-game-dialog', 'exit-confirm', 'campaign-victory', 'evac-confirm'])(
    'під відкритим вікном #%s клавіші не діють',
    (id) => {
      startParty();
      $(id).classList.remove('hidden');
      expect(key('KeyT')).toBe(false);
      expect(key('KeyD')).toBe(false);
      expect(key('KeyN')).toBe(false);
      expect(clock()).toBe('Д1 00:00');
      $(id).classList.add('hidden');
    }
  );

  it('з поля вводу і на стартовому екрані клавіші не діють', () => {
    startParty();
    expect(key('KeyT', $('new-game-seed'))).toBe(false);
    expect(clock()).toBe('Д1 00:00');
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    expect(key('KeyT')).toBe(false);
    expect(key('KeyN')).toBe(false);
  });

  it('у бою D / T / N не діють (час стоїть, клавіша не перехоплена)', () => {
    startParty();
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    const before = clock();
    expect(key('KeyT')).toBe(false);
    expect(key('KeyD')).toBe(false);
    expect(key('KeyN')).toBe(false);
    expect(clock()).toBe(before);
  });
});

// Т.51: рядок #fighter-last має зникати, коли зонд події (приземлився → probe_left) вже не в geo.probes.
describePage('Т.51: переривання перехоплення при приземленні зонда — журнал і панель #fighter-last', () => {
  it('сід 42, пресет «норма»: probe1 виявлено, старт перехоплення, abort (probe_landed); після probe_left рядка немає', () => {
    startParty();
    const interceptBtn = (): HTMLButtonElement | null => {
      for (const b of document.querySelectorAll<HTMLButtonElement>('button.intercept')) {
        if (!b.disabled) return b;
      }
      return null;
    };
    // 1. тикаємо, доки не з'явиться активна кнопка button.intercept (запобіжник — 60 кліків), і клікаємо її
    let launched = false;
    for (let i = 0; i < 60 && !launched; i++) {
      const b = interceptBtn();
      if (b) {
        b.click();
        launched = true;
      } else {
        btn('btn-tick').click();
      }
    }
    expect(launched).toBe(true);
    // 2. тикаємо, доки не з'явиться #fighter-last (запобіжник — 10 кліків)
    let shown = false;
    for (let i = 0; i < 10 && !shown; i++) {
      btn('btn-tick').click();
      shown = document.getElementById('fighter-last') !== null;
    }
    expect(shown).toBe(true);
    // 3. текст #fighter-last — точно рядок журналу про abort; у #log такий самий рядок, «зник з трекінгу» ще немає
    const abortedText = '✦ Зонд Розриву №1 приземлився — перехоплення перервано';
    const leftText = 'Зонд Розриву №1 відлетів і зник';
    expect($('fighter-last').textContent).toBe(abortedText);
    expect($('log').textContent ?? '').toContain(abortedText);
    expect($('log').textContent ?? '').not.toContain(leftText);
    expect($('log').textContent ?? '').not.toContain('зник з трекінгу');
    // 4. тикаємо, доки в #log не з'явиться рядок probe_left (запобіжник — 400 кліків)
    let left = false;
    for (let i = 0; i < 400 && !left; i++) {
      btn('btn-tick').click();
      left = ($('log').textContent ?? '').includes(leftText);
    }
    expect(left).toBe(true);
    // 5. зонд probe1 вже не в geo.probes — елемента #fighter-last немає
    expect(document.getElementById('fighter-last')).toBeNull();
  });
});

// Т.53 (висновок аудиту PR #348, Т.48; план — docs/plans/t53-menu-auto-battle.md, Т.52/PR #352): меню і «Як грати»
// поверх бою зупиняють авто-бій, як плитка «Стоп» (рішення власника 16.11.2026 «Зупиняти»).
describePage('Т.53: меню і «Як грати» зупиняють авто-бій', () => {
  const cap = (): string => (document.querySelector('#btn-auto-battle .tb-cap') as HTMLElement | null)?.textContent ?? '';

  it('Т.53: клік «Меню» і «?» під час авто-бою зупиняє авто-бій: плитка «Авто», таймерів 0, журнал стоїть', async () => {
    // 1. сід 27, пресет «норма»: кнопка місії з'являється, коли годинник показує «Д1 03:30»
    startParty('27');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    // 2. фейк-таймери — як у блоці Т.48
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      // 3. авто-бій справді запущений
      btn('btn-auto-battle').click();
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 3);
      expect(cap()).toBe('Стоп');
      // 4. «Меню» зупиняє авто-бій і відкриває вікно
      btn('btn-menu').click();
      expect($('game-menu').classList.contains('hidden')).toBe(false);
      expect(cap()).toBe('Авто');
      expect(gameTimerCount()).toBe(0);
      // 5. журнал не йде далі, поки вікно відкрите
      const logBefore = $('log').textContent;
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 50);
      expect($('log').textContent).toBe(logBefore);
      // 6. закрили меню — авто-бій не поновлюється, бій не завершується
      btn('btn-menu-close').click();
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 50);
      expect($('log').textContent).toBe(logBefore);
      expect($('bresult').textContent).toBe('');
      // 7. знову «Авто» — авто-бій поновлюється (таймер є, плитка «Стоп», журнал іде)
      btn('btn-auto-battle').click();
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 3);
      expect(cap()).toBe('Стоп');
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      expect($('log').textContent).not.toBe(logBefore);
      // 8. «?» («Як грати») теж зупиняє авто-бій
      btn('btn-help').click();
      expect($('help-screen').classList.contains('hidden')).toBe(false);
      expect(cap()).toBe('Авто');
      expect(gameTimerCount()).toBe(0);
      btn('btn-help-close').click();
    } finally {
      vi.useRealTimers();
    }
    // 9. без авто-бою меню не чіпає binfo
    const binfoBefore = $('binfo').textContent;
    btn('btn-menu').click();
    btn('btn-menu-close').click();
    expect($('binfo').textContent).toBe(binfoBefore);
  });
});

// Т.55 (висновки аудитів PR #353, Т.53; план — docs/plans/t55-tests-after-t53.md): тести тримають перевірку
// `busy` у `stopAutoForWindow` і зупинку авто-бою на шляху до вікон «Налаштування» та «Незбережені зміни».
describeScenario('Т.55: тести після Т.53 — меню без авто-бою і вікна з меню', (step) => {
  const cap = (): string => (document.querySelector('#btn-auto-battle .tb-cap') as HTMLElement | null)?.textContent ?? '';

  step('Т.55: «Меню» і «?» у ручному бою не перемальовують бій', () => {
    // 1. сід 27, пресет «норма»: бій без авто-бою
    startParty('27');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(cap()).toBe('Авто');
    // 2. «Меню» без авто-бою: жодної операції на канві
    const opsBeforeMenu = canvasOps.length;
    btn('btn-menu').click();
    expect($('game-menu').classList.contains('hidden')).toBe(false);
    expect(canvasOps.length).toBe(opsBeforeMenu);
    btn('btn-menu-close').click();
    // 3. «?» без авто-бою: так само
    const opsBeforeHelp = canvasOps.length;
    btn('btn-help').click();
    expect($('help-screen').classList.contains('hidden')).toBe(false);
    expect(canvasOps.length).toBe(opsBeforeHelp);
    btn('btn-help-close').click();
  });

  step('Т.55: «Налаштування» і «Незбережені зміни» відкриваються з меню вже після зупинки авто-бою', async () => {
    // 1. бій з попереднього тесту триває; фейк-таймери — як у блоці Т.53
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      // 2. авто-бій запущений
      btn('btn-auto-battle').click();
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 3);
      expect(cap()).toBe('Стоп');
      // 3. «Меню» → «Налаштування»: вікно відкрите, авто-бій стоїть
      btn('btn-menu').click();
      btn('btn-menu-settings').click();
      expect($('settings-dialog').classList.contains('hidden')).toBe(false);
      expect($('game-menu').classList.contains('hidden')).toBe(true);
      expect(cap()).toBe('Авто');
      expect(gameTimerCount()).toBe(0);
      const logSettings = $('log').textContent;
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 50);
      expect($('log').textContent).toBe(logSettings);
      btn('settings-close').click();
      // 4. знову авто-бій
      btn('btn-auto-battle').click();
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 3);
      expect(cap()).toBe('Стоп');
      expect($('log').textContent).not.toBe(logSettings);
      // 5. «Меню» → «На стартовий екран»: вікно «Незбережені зміни», авто-бій стоїть
      btn('btn-menu').click();
      btn('btn-menu-exit').click();
      expect($('exit-confirm').classList.contains('hidden')).toBe(false);
      expect($('exit-confirm').querySelector('h2')?.textContent).toBe('Незбережені зміни');
      expect(cap()).toBe('Авто');
      expect(gameTimerCount()).toBe(0);
      const logExit = $('log').textContent;
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 50);
      expect($('log').textContent).toBe(logExit);
      // 6. «Скасувати»: бій на місці, авто-бій не поновлюється
      btn('btn-exit-no').click();
      expect($('exit-confirm').classList.contains('hidden')).toBe(true);
      expect($('battle-panel').classList.contains('hidden')).toBe(false);
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 50);
      expect($('log').textContent).toBe(logExit);
      expect($('bresult').textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});

// Т.58 (кандидат 54, решта після Т.48; план — docs/plans/t58-after-exit-to-start.md): пояснення невдалого
// «Продовжити» і вихід з екрана перемоги (рішення власника 17.11.2026).
describePage('Т.58: стартовий екран після невдалого «Продовжити» і вихід з екрана перемоги', () => {
  const hidden = (id: string): boolean => $(id).classList.contains('hidden');
  // нова партія, один тік, сейв у слот 1 — єдиний, отже останній активний.
  // Т.89: партія — першою, бо кнопки слотів з'являються лише в партії (як у Т.86) — тест проходить і поодинці
  const freshSave = (): string => {
    startParty('27');
    btn('btn-del-2').click();
    btn('btn-del-3').click();
    btn('btn-tick').click();
    btn('btn-save-1').click();
    return localStorage.getItem('rubezh.save.1') as string;
  };
  const exitViaMenu = (): void => {
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect(hidden('exit-confirm')).toBe(true); // після сейву чи завантаження втрачати нічого
    expect(hidden('start-screen')).toBe(false);
  };

  it('Т.58: невдале «Продовжити» — рядок-пояснення на стартовому екрані; наступний показ екрана його прибирає', () => {
    const good = freshSave();
    exitViaMenu();
    expect(hidden('start-note')).toBe(true);
    const bad = unloadable(good);
    localStorage.setItem('rubezh.save.1', JSON.stringify(bad));
    try {
      btn('btn-start-continue').click();
      expect(hidden('start-screen')).toBe(false);
      expect(hidden('start-note')).toBe(false);
      expect($('start-note').textContent).toBe('Не вдалося завантажити збереження. Почніть нову гру.');
    } finally {
      localStorage.setItem('rubezh.save.1', good);
    }
    btn('btn-start-continue').click(); // цілий слот вантажиться
    expect(hidden('start-screen')).toBe(true);
    exitViaMenu();
    expect(hidden('start-note')).toBe(true);
    expect($('start-note').textContent).toBe('');
  });

  it('п18.5 (аудит PR #516): «На стартовий екран» на екрані поразки; невдале «Продовжити» поразку поверх стартового не повертає', () => {
    const good = freshSave();
    const lost = JSON.parse(good) as { state: { campaign: Record<string, unknown> } };
    Object.assign(lost.state.campaign, { status: 'поразка', threat: 100, defeatDay: 1 });
    localStorage.setItem('rubezh.save.1', JSON.stringify(lost));
    try {
      btn('btn-load-1').click();
      expect(hidden('campaign-defeat')).toBe(false);
      btn('btn-defeat-exit').click();
      expect(hidden('start-screen')).toBe(false);
      expect(hidden('campaign-defeat')).toBe(true);
      const bad = unloadable(good);
      localStorage.setItem('rubezh.save.1', JSON.stringify(bad));
      btn('btn-start-continue').click();
      expect(hidden('start-note')).toBe(false);
      expect(hidden('campaign-defeat')).toBe(true);
    } finally {
      localStorage.setItem('rubezh.save.1', good);
    }
  });

  it('Т.58: «На стартовий екран» на екрані перемоги — вихід, з незбереженою дією через підтвердження; екран перемоги поверх стартового не лишається', () => {
    const good = freshSave();
    const won = JSON.parse(good) as { state: { campaign: { status: string } } };
    won.state.campaign.status = 'перемога';
    localStorage.setItem('rubezh.save.1', JSON.stringify(won));
    try {
      btn('btn-load-1').click();
      expect(hidden('campaign-victory')).toBe(false);
      expect(btn('btn-victory-exit').textContent).toBe('На стартовий екран');
      btn('btn-victory-exit').click(); // одразу після завантаження незбережених дій немає
      expect(hidden('exit-confirm')).toBe(true);
      expect(hidden('start-screen')).toBe(false);
      expect(hidden('campaign-victory')).toBe(true);
      // невдале «Продовжити» перемальовує панелі покинутої партії — екран перемоги не повертається
      const bad = unloadable(good);
      localStorage.setItem('rubezh.save.1', JSON.stringify(bad));
      localStorage.removeItem('rubezh.save.auto'); // Т.361: «Продовжити» — саме зламаний слот 1
      btn('btn-start-continue').click();
      expect(hidden('start-note')).toBe(false);
      expect(hidden('campaign-victory')).toBe(true);
      localStorage.setItem('rubezh.save.1', JSON.stringify(won));
      localStorage.removeItem('rubezh.save.auto'); // Т.361: «Продовжити» — саме слот 1, а не свіжіший «Авто»
      btn('btn-start-continue').click(); // сейв із перемогою — екран перемоги знову показано
      expect(hidden('start-screen')).toBe(true);
      expect(hidden('campaign-victory')).toBe(false);
      btn('btn-tick').click(); // незбережена дія
      btn('btn-victory-exit').click();
      expect(hidden('exit-confirm')).toBe(false);
      expect(hidden('start-screen')).toBe(true);
      btn('btn-exit-no').click(); // «Скасувати» — лишаємось на екрані перемоги
      expect(hidden('campaign-victory')).toBe(false);
      btn('btn-victory-exit').click();
      btn('btn-exit-yes').click();
      expect(hidden('start-screen')).toBe(false);
      expect(hidden('campaign-victory')).toBe(true);
    } finally {
      localStorage.setItem('rubezh.save.1', good);
    }
  });
});

// Т.64 (кандидат 60, після Т.53; план — docs/plans/t64-auto-battle-close.md): з Т.53 клік «Меню» зупиняє
// авто-бій раніше, ніж battle.close, тож зупинку в battle.close на сторінці тримають лише ці тести —
// кнопки виходу і нової партії клікаються без кліку «Меню»: гравець так не може, зате так видно саму зупинку
// в battle.close і її зв'язок у src/main.ts (stopAuto: () => autoBattle.stop()).
describePage('Т.64: зупинка авто-бою в battle.close на сторінці', () => {
  const cap = (): string => (document.querySelector('#btn-auto-battle .tb-cap') as HTMLElement | null)?.textContent ?? '';
  // сід 27, пресет «норма»: місія, авто-бій справді йде (плитка «Стоп», таймер є)
  const launchAuto = async (): Promise<void> => {
    startParty('27');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    btn('btn-auto-battle').click();
    await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 3);
    expect(cap()).toBe('Стоп');
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  };

  it('Т.64: вихід на стартовий екран без кліку «Меню» — авто-бій зупиняє battle.close', async () => {
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      await launchAuto();
      btn('btn-menu-exit').click(); // вікно «Меню» не відкривали — stopAutoForWindow не викликано
      expect($('exit-confirm').classList.contains('hidden')).toBe(false); // після запуску місії є незбережені дії
      expect(cap()).toBe('Стоп'); // вікно підтвердження авто-бій не зупиняє
      btn('btn-exit-yes').click(); // exitToStart → battle.close
      expect($('start-screen').classList.contains('hidden')).toBe(false);
      expect(gameTimerCount()).toBe(0); // таймер паузи авто-бою знято
      const logBefore = $('log').textContent;
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 6000);
      expect($('log').textContent).toBe(logBefore); // жодної дії бою після виходу
      expect($('bresult').innerHTML).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Т.64: нова партія під час авто-бою — авто-бій зупиняє battle.close', async () => {
    vi.useFakeTimers(PAGE_FAKE_TIMERS);
    try {
      await launchAuto();
      startParty('42'); // startNewParty → battle.close
      expect($('battle-panel').classList.contains('hidden')).toBe(true);
      expect($('clock').textContent).toBe('Д1 00:00'); // нова партія з нуля, а не покинута
      expect(gameTimerCount()).toBe(0); // таймер паузи авто-бою знято
      const logBefore = $('log').textContent;
      await vi.advanceTimersByTimeAsync(AUTO_STEP_MS * 6000);
      expect($('log').textContent).toBe(logBefore); // жодної дії бою покинутої партії
      expect($('bresult').innerHTML).toBe('');
      // стан драйвера теж скинуто, а не лише таймер: у наступному бою плитка — «Авто», а не «Стоп»
      for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
      (document.querySelector('button.mission') as HTMLButtonElement).click();
      deploy();
      expect($('battle-panel').classList.contains('hidden')).toBe(false);
      expect(cap()).toBe('Авто');
    } finally {
      vi.useRealTimers();
    }
  });
});

// Т.66 (кандидат 55, після Т.51; план — docs/plans/t66-fighter-last-mission.md): рядок #fighter-last
// після перерваного перехоплення (зонд приземлився) зникає, коли місію на цьому зонді виграно, — зонда
// вже немає в geo.probes (completeMission), хоча відліт probe_left так і не настав. Досі це тримав лише тест модуля.
describePage('Т.66: рядок #fighter-last зникає після виграної місії', () => {
  it('Т.66: сід 42, пресет «норма»: перехоплення probe1 перервано приземленням, місію на probe1 виграно — рядка немає', async () => {
    startParty();
    // 1. тикаємо, доки не з'явиться активна кнопка перехоплення (запобіжник — 60 кліків), і клікаємо її
    let launched = false;
    for (let i = 0; i < 60 && !launched; i++) {
      const b = [...document.querySelectorAll<HTMLButtonElement>('button.intercept')].find((x) => !x.disabled);
      if (b) {
        b.click();
        launched = true;
      } else btn('btn-tick').click();
    }
    expect(launched).toBe(true);
    // 2. тикаємо, доки не з'явиться #fighter-last (запобіжник — 10 кліків): зонд приземлився під час погоні
    for (let i = 0; i < 10 && document.getElementById('fighter-last') === null; i++) btn('btn-tick').click();
    const abortedText = '✦ Зонд Розриву №1 приземлився — перехоплення перервано';
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
    // у списку зондів — один зонд (probe1; назв зондів список не показує) з кнопкою місії
    expect(document.querySelectorAll('#ops [id^="op-probe-"]')).toHaveLength(1);
    // 3. місія на probe1 — одразу, без жодного тіку: відліт probe_left не настає
    const mission = document.querySelector<HTMLButtonElement>('#ops [id^="op-probe-"] button.mission');
    expect(mission).not.toBeNull();
    expect(mission!.disabled).toBe(false);
    mission!.click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    // 4. авто-бій до результату — перемога (сід 42)
    await runAutoBattle();
    expect($('bresult').textContent).toContain('ЗАЧИЩЕНО');
    // 5. уже на картці результату (finish перемальовує панелі): зонда в списку немає, рядка немає — ні елемента, ні тексту
    expect(document.querySelectorAll('#ops [id^="op-probe-"]')).toHaveLength(0);
    expect(document.getElementById('fighter-last')).toBeNull();
    expect($('fighter').textContent ?? '').not.toContain(abortedText);
    // 6. назад на геосцену: те саме, а в журналі рядок про переривання лишився, рядка про відліт немає
    closeBattle();
    expect($('geo-panel').classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('#ops [id^="op-probe-"]')).toHaveLength(0);
    expect($('log').textContent ?? '').not.toContain('Зонд Розриву №1 відлетів і зник');
    expect($('log').textContent ?? '').toContain(abortedText);
    expect(document.getElementById('fighter-last')).toBeNull();
    expect($('fighter').textContent ?? '').not.toContain(abortedText);
  });
});

// Т.69 (кандидат 55, після Т.66; план — docs/plans/t69-fighter-last-lost.md): рядок #fighter-last
// після перерваного перехоплення (зонд приземлився) лишається, коли місію на цьому зонді програно, — зонд
// лишається в geo.probes (completeMission). Виграну місію тримає тест Т.66; евакуйованої зі сторінки не досягти.
describePage('Т.69: рядок #fighter-last лишається після програної місії', () => {
  // п23.2 (ADR-0193): радар 5 (бонус «Шпилі») виявляє зонд раніше — на сіді 36 перехоплювач устигає; скан 30–400 — сід 42
  it('Т.69: сід 42, пресет «складний»: перехоплення probe1 перервано приземленням, місію на probe1 програно — рядок лишається', async () => {
    startParty('42', 'складний');
    // 1. тикаємо, доки не з'явиться активна кнопка перехоплення (запобіжник — 60 кліків), і клікаємо її
    let launched = false;
    for (let i = 0; i < 60 && !launched; i++) {
      const b = [...document.querySelectorAll<HTMLButtonElement>('button.intercept')].find((x) => !x.disabled);
      if (b) {
        b.click();
        launched = true;
      } else btn('btn-tick').click();
    }
    expect(launched).toBe(true);
    // 2. тикаємо, доки не з'явиться #fighter-last (запобіжник — 10 кліків): зонд приземлився під час погоні
    for (let i = 0; i < 10 && document.getElementById('fighter-last') === null; i++) btn('btn-tick').click();
    const abortedText = '✦ Зонд Розриву №1 приземлився — перехоплення перервано';
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
    // 3. місія на probe1 — одразу, без жодного тіку
    const mission = document.querySelector<HTMLButtonElement>('#ops [id^="op-probe-"] button.mission');
    expect(mission).not.toBeNull();
    expect(mission!.disabled).toBe(false);
    mission!.click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    // 4. загін лише закінчує хід — демони добивають його до поразки. п17.4 (ADR-0151): з туманом
    // із блокуванням авто-бій першої місії тут виграє (сід 36 і всі сіди 37–379, де сценарій доходить до бою), тож поразка — без дій гравця
    for (let i = 0; i < 200 && $('bresult').textContent === ''; i++) btn('btn-end').click();
    expect($('bresult').textContent).toContain('ЗАГІН ВТРАЧЕНО');
    // 5. уже на картці результату (finish перемальовує панелі): зонд лишився в списку, рядок на панелі — той самий, один
    expect(document.querySelectorAll('#ops [id^="op-probe-"]')).toHaveLength(1);
    expect(document.querySelectorAll('#fighter-last')).toHaveLength(1);
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
    // 6. назад на геосцену: зонд у списку, місію можна повторити, рядок на панелі лишився
    closeBattle();
    expect($('geo-panel').classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('#ops [id^="op-probe-"] button.mission')).toHaveLength(1);
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
  });
});

// Т.78 (кандидат 55, після Т.66 і Т.69): рядок #fighter-last лишається після евакуації місії —
// при outcome 'евакуйовано' completeMission не прибирає зонд з geo.probes, тому рядок не зникає (на відміну від перемоги, Т.66).
describePage('кандидат 55: рядок #fighter-last лишається після евакуації місії', () => {
  it('кандидат 55: сід 42, пресет «норма»: місія без тіків, евакуація трьох оперативників — рядок лишається', () => {
    startParty('42');
    // 1. кроки 1–2 Т.66: intercept → запуск перехоплення (запобіжник — 60 кліків), потім тики до #fighter-last (10 кліків)
    let launched = false;
    for (let i = 0; i < 60 && !launched; i++) {
      const b = [...document.querySelectorAll<HTMLButtonElement>('button.intercept')].find((x) => !x.disabled);
      if (b) {
        b.click();
        launched = true;
      } else btn('btn-tick').click();
    }
    expect(launched).toBe(true);
    for (let i = 0; i < 10 && document.getElementById('fighter-last') === null; i++) btn('btn-tick').click();
    const abortedText = '✦ Зонд Розриву №1 приземлився — перехоплення перервано';
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
    // 2. місія на probe1 без тіків; поки бойова панель видима (#battle-panel видно) — #fighter-last є, з тим самим текстом
    const mission = document.querySelector<HTMLButtonElement>('#ops [id^="op-probe-"] button.mission');
    expect(mission).not.toBeNull();
    expect(mission!.disabled).toBe(false);
    mission!.click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('#fighter-last')).toHaveLength(1);
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
    // 3. евакуація всіх трьох оперативників як у Т.71: тап (2,2), (3,2), (2,3), далі клавіша V; наприкінці — btn-evac-yes
    for (const [x, y] of [
      [2, 2],
      [3, 2],
      [2, 3],
    ] as const) {
      $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true }));
    }
    btn('btn-evac-yes').click();
    expect($('bresult').textContent).toContain('ЗАГІН ЕВАКУЙОВАНО — врятовані на базі, зонд Розриву лишається активним');
    // 4. картка результату: у #ops [id^="op-probe-"] — один зонд; #fighter-last — один, з тим самим текстом
    expect(document.querySelectorAll('#ops [id^="op-probe-"]')).toHaveLength(1);
    expect(document.querySelectorAll('#fighter-last')).toHaveLength(1);
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
    // 5. btn-close → геосцена: кнопка місії одна (#ops [id^="op-probe-"] button.mission — одна), #fighter-last з тим самим текстом
    closeBattle();
    expect($('geo-panel').classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('#ops [id^="op-probe-"] button.mission')).toHaveLength(1);
    expect(document.querySelectorAll('#fighter-last')).toHaveLength(1);
    expect(document.getElementById('fighter-last')?.textContent).toBe(abortedText);
  });
});

// Т.71 (ADR-0075, рішення власника 18.11.2026): вікно підтвердження евакуації останнього оперативника на сторінці.
describePage('Т.71: евакуація на сторінці — плитка, клавіша V і вікно підтвердження', () => {
  it('Т.71: сід 42, пресет «норма»: загін покидає поле з синіх клітинок; останнього — через вікно, «Скасувати» його лишає', () => {
    const key = (code: string): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: code.slice(3).toLowerCase(), code, bubbles: true }));
    };
    const tap = (x: number, y: number): void => {
      $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
    };
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(btn('btn-evac').hidden).toBe(false);
    expect(btn('btn-evac').title).toBe(
      '2 AP · оперативник на синій клітинці висадки покидає бій; якщо евакуювати всіх, хто лишився на полі, премії за місію немає · клавіша V'
    );
    tap(2, 2);
    btn('btn-evac').click();
    expect($('binfo').textContent).toMatch(/^Евакуйовано: .+\. На полі лишилось оперативників: 2\.$/);
    tap(3, 2);
    key('KeyV');
    expect($('binfo').textContent).toMatch(/^Евакуйовано: .+\. На полі лишилось оперативників: 1\.$/);
    tap(2, 3);
    key('KeyV');
    expect($('evac-confirm').classList.contains('hidden')).toBe(false);
    expect($('evac-confirm-text').textContent).toMatch(
      / — останній оперативник на полі\. Місію буде завершено без премії, зонд Розриву лишиться активним\.$/
    );
    expect(document.activeElement?.id).toBe('btn-evac-no'); // фокус у вікні, а не на плитці під ним
    const turn = $('bctx-turn').textContent;
    key('KeyE'); // під вікном клавіші бою не діють
    btn('btn-end').click(); // і плитки теж
    expect($('bctx-turn').textContent).toBe(turn);
    btn('btn-evac-no').click();
    expect($('evac-confirm').classList.contains('hidden')).toBe(true);
    expect($('bresult').textContent).toBe('');
    key('KeyV');
    btn('btn-evac-yes').click();
    expect($('evac-confirm').classList.contains('hidden')).toBe(true);
    expect($('bresult').textContent).toContain('ЗАГІН ЕВАКУЙОВАНО — врятовані на базі, зонд Розриву лишається активним');
  });

  it('Т.71: вихід на стартовий екран з відкритим вікном евакуації — вікно закривається разом із боєм', () => {
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    const keyV = (): void => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true }));
    for (const [x, y] of [
      [2, 2],
      [3, 2],
      [2, 3],
    ] as const) {
      $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
      keyV();
    }
    expect($('evac-confirm').classList.contains('hidden')).toBe(false);
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    btn('btn-exit-yes').click();
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    expect($('evac-confirm').classList.contains('hidden')).toBe(true);
  });
});

// Т.72 (рішення власника 18.11.2026): разова підказка «Можна евакуюватись» на сторінці —
// після першого поранення чи смерті оперативника в бою місії, один раз за партію.
describePage('Т.72: підказка «Можна евакуюватись» на сторінці', () => {
  it('Т.72: сід 42, пресет «норма»: до першого поранення оперативника підказки немає, після — рівно одна, у вкладці «Бій»', () => {
    const HINT =
      'Підказка: оперативника можна евакуювати із зони висадки — плитка «Евакуація» або клавіша V, 2 AP. Якщо евакуювати всіх, хто лишився на полі, премії за місію немає.';
    const hints = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#log li')].filter((li) => li.textContent === HINT);
    startParty('42');
    $('log').replaceChildren(); // журнал сторінки зберігає записи попередніх тестів файла
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(hints()).toHaveLength(0);
    for (let i = 0; i < 30 && hints().length === 0 && $('bresult').textContent === ''; i++) btn('btn-end').click();
    expect(hints()).toHaveLength(1);
    expect(hints()[0].dataset.cat).toBe('battle');
    for (let i = 0; i < 5 && $('bresult').textContent === ''; i++) btn('btn-end').click();
    expect(hints()).toHaveLength(1);
  });
});

// Т.73 (кандидат 77, рішення власника 19.11.2026): вікна поверх бою — «Меню», «Налаштування», «Як грати»,
// «Незбережені зміни». Під вікном клавіші й плитки бою не діють; фокус — на безпечній кнопці вікна;
// Esc закриває вікно; після закриття фокус — на кнопці топбару, що відкрила вікно.
describePage('Т.73: вікна поверх бою — клавіші, плитки, фокус і Esc', () => {
  const press = (code: string, key: string): void => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
  };
  const tap = (x: number, y: number): void => {
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
  };
  const open = (id: string): boolean => !$(id).classList.contains('hidden');
  const focused = (): string => document.activeElement?.id ?? '';
  const startBattle = (): void => {
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    tap(2, 2); // оперативник на синій клітинці висадки (як у тесті Т.71)
  };
  // Під відкритим вікном: клавіші бою і плитки тулбара не міняють ні хід, ні рядок #binfo.
  const battleFrozen = (): void => {
    const turn = $('bctx-turn').textContent;
    const info = $('binfo').textContent;
    press('KeyE', 'e');
    press('Digit1', '1');
    press('KeyO', 'o');
    press('KeyG', 'g');
    press('KeyV', 'v');
    btn('btn-snap').click();
    btn('btn-evac').click();
    btn('btn-end').click();
    expect($('bctx-turn').textContent).toBe(turn);
    expect($('binfo').textContent).toBe(info);
  };

  it('Т.73: під «Меню», «Налаштування», «Як грати» і «Незбережені зміни» клавіші й плитки бою не діють; фокус — на безпечній кнопці вікна', () => {
    startBattle();
    // 1. «Меню»: фокус на «Закрити»
    btn('btn-menu').click();
    expect(open('game-menu')).toBe(true);
    expect(focused()).toBe('btn-menu-close');
    battleFrozen();
    // 2. «Налаштування» з меню: фокус на «Закрити» вікна
    btn('btn-menu-settings').click();
    expect(open('settings-dialog')).toBe(true);
    expect(focused()).toBe('settings-close');
    battleFrozen();
    btn('settings-close').click();
    // 3. «Як грати» з меню: фокус на «Грати»
    btn('btn-menu').click();
    btn('btn-menu-help').click();
    expect(open('help-screen')).toBe(true);
    expect(focused()).toBe('btn-help-close');
    battleFrozen();
    btn('btn-help-close').click();
    // 4. «Як грати» кнопкою «?» у топбарі: так само
    btn('btn-help').click();
    expect(focused()).toBe('btn-help-close');
    battleFrozen();
    btn('btn-help-close').click();
    // 5. «Незбережені зміни»: фокус на «Скасувати»
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect(open('exit-confirm')).toBe(true);
    expect(focused()).toBe('btn-exit-no');
    battleFrozen();
    btn('btn-exit-no').click();
    // 6. без вікна клавіша бою знову діє: E — кінець ходу
    const turn = $('bctx-turn').textContent;
    press('KeyE', 'e');
    expect($('bctx-turn').textContent).not.toBe(turn);
  });

  it('Т.73: Esc закриває вікно і не скидає зведений режим під ним; фокус повертається на кнопку топбару, що відкрила вікно', () => {
    startBattle();
    press('Digit1', '1'); // зведений «Швидкий» у вибраного оперативника
    const info = $('binfo').textContent;
    // 1. «Меню» → Esc: вікно закрите, режим під ним не скасовано, фокус — на «Меню»
    btn('btn-menu').click();
    press('Escape', 'Escape');
    expect(open('game-menu')).toBe(false);
    expect($('binfo').textContent).toBe(info);
    expect(focused()).toBe('btn-menu');
    // 2. «Меню» → «Налаштування» → Esc: фокус — на «Меню»
    btn('btn-menu').click();
    btn('btn-menu-settings').click();
    press('Escape', 'Escape');
    expect(open('settings-dialog')).toBe(false);
    expect(open('game-menu')).toBe(false);
    expect(focused()).toBe('btn-menu');
    // 3. «?» → Esc: фокус — на «?»
    btn('btn-help').click();
    press('Escape', 'Escape');
    expect(open('help-screen')).toBe(false);
    expect(focused()).toBe('btn-help');
    // 4. «Меню» → «Як грати» → «Грати»: фокус — на «Меню»
    btn('btn-menu').click();
    btn('btn-menu-help').click();
    btn('btn-help-close').click();
    expect(focused()).toBe('btn-menu');
    // 5. «Незбережені зміни» → Esc: вікно закрите, бій на місці, фокус — на «Меню»
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    press('Escape', 'Escape');
    expect(open('exit-confirm')).toBe(false);
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(focused()).toBe('btn-menu');
    // 6. «Меню» → «Закрити»: фокус — на «Меню»
    btn('btn-menu').click();
    btn('btn-menu-close').click();
    expect(focused()).toBe('btn-menu');
    // 7. режим досі зведений: Esc без вікна його скасовує
    expect($('binfo').textContent).toBe(info);
    press('Escape', 'Escape');
    expect($('binfo').textContent).toBe('Режим пострілу скасовано.');
  });
  it('Т.73: Esc закриває й вікно «Евакуювати останнього?» (оперативник лишається) і діалог нової партії на стартовому екрані', () => {
    startBattle(); // вибрано оперативника на (2, 2)
    press('KeyV', 'v');
    tap(3, 2);
    press('KeyV', 'v');
    tap(2, 3);
    press('KeyV', 'v');
    expect(open('evac-confirm')).toBe(true);
    press('Escape', 'Escape');
    expect(open('evac-confirm')).toBe(false);
    expect($('bresult').textContent).toBe('');
    // стартовий екран: «Нова партія» → Esc — діалог закрито, партію не створено
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    btn('btn-exit-yes').click();
    expect(open('start-screen')).toBe(true);
    btn('btn-start-new').click();
    expect(open('new-game-dialog')).toBe(true);
    press('Escape', 'Escape');
    expect(open('new-game-dialog')).toBe(false);
    expect(open('start-screen')).toBe(true);
  });
});

// Т.75 (хвіст Т.73, межа (а) звіту): пастка фокусу — Tab і Shift+Tab не виводять фокус з відкритого вікна
describePage('Т.75: пастка фокусу у вікнах поверх гри', () => {
  // jsdom сам фокус по Tab не рухає: на краях кола подію треба скасувати, інакше браузер зсуне фокус далі
  const tab = (shift = false): void => {
    const ev = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', shiftKey: shift, bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  };
  const items = (id: string): HTMLButtonElement[] => [...$(id).querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.disabled);
  const focused = (): Element | null => document.activeElement;
  // Tab з останньої кнопки — на першу; Shift+Tab з першої — на останню; фокус поза вікном — Tab на першу
  const trapped = (id: string): void => {
    const b = items(id);
    expect(b.length).toBeGreaterThan(1);
    b[b.length - 1].focus();
    tab();
    expect(focused()).toBe(b[0]);
    tab(true);
    expect(focused()).toBe(b[b.length - 1]);
    btn('btn-menu').focus(); // кнопка топбару під вікном
    tab();
    expect(focused()).toBe(b[0]);
    btn('btn-menu').focus();
    tab(true);
    expect(focused()).toBe(b[b.length - 1]);
  };

  it('Т.75: «Меню» і «Незбережені зміни» тримають фокус; без вікна Tab не перехоплюється', () => {
    startParty('42');
    btn('btn-tick').click(); // незбережені зміни — тоді «Вийти» відкриває «Незбережені зміни»
    btn('btn-menu').click();
    trapped('game-menu');
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(false);
    trapped('exit-confirm');
    btn('btn-exit-no').click();
    // вікна закрито: Tab іде браузеру — подію не скасовано, фокус на місці
    btn('btn-menu').focus();
    const ev = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(focused()).toBe(btn('btn-menu'));
  });

  it('Т.75: вимкнена кнопка в коло не входить; у діалозі «Нова партія» коло починається з поля сіду', () => {
    startParty('42');
    btn('btn-menu').click();
    const b = items('game-menu');
    b[b.length - 1].disabled = true; // штучно: остання кнопка вимкнена — Tab з передостанньої йде на першу
    b[b.length - 2].focus();
    tab();
    expect(focused()).toBe(b[0]);
    b[b.length - 1].disabled = false;
    btn('btn-menu-close').click();
    // «Нова партія» на стартовому екрані: поле сіду і вибір складності — у колі
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    btn('btn-start-new').click();
    expect($('new-game-dialog').classList.contains('hidden')).toBe(false);
    (document.activeElement as HTMLElement).blur(); // фокус поза діалогом
    tab();
    // Т.218: перша зупинка — обрана картка складності; поле сіду в закритому «Додатково» — не зупинка
    expect((focused() as HTMLInputElement | null)?.value).toBe('норма');
    tab(true);
    const last = [...$('new-game-dialog').querySelectorAll<HTMLElement>('button, input, select')].pop();
    expect(focused()).toBe(last);
  });

  it('Т.75: рядок журналу бою — «⇧ Евакуйовано: <ім’я>» з іменем, а не id оперативника', () => {
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: 2 * 48 + 24, clientY: 2 * 48 + 24 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true }));
    const name = /^Евакуйовано: (.+?)\./.exec($('binfo').textContent ?? '')?.[1];
    expect(name).toBeTruthy();
    const lines = [...document.querySelectorAll('#log .j-row')].map((li) => li.textContent); // п52.2: рядки плитки бою
    expect(lines).toContain('⇧ Евакуйовано: ' + name);
  });

  it('Т.75: «Налаштування» і «Як грати» тримають фокус', () => {
    startParty('42');
    btn('btn-menu').click();
    btn('btn-menu-settings').click();
    trapped('settings-dialog');
    btn('settings-close').click();
    btn('btn-help').click();
    const b = items('help-screen');
    // у «Як грати» може бути одна кнопка — тоді Tab лишає фокус на ній
    b[b.length - 1].focus();
    tab();
    expect(focused()).toBe(b[0]);
    btn('btn-menu').focus();
    tab();
    expect(focused()).toBe(b[0]);
  });

  // Т.86 (кандидат 77): ще два вікна з коду пастки — підтвердження евакуації і екран перемоги кампанії
  it('Т.86: вікно «Евакуювати останнього?» тримає фокус; після «Скасувати» Tab знову йде браузеру', () => {
    const tap = (x: number, y: number): void => {
      $('battle').dispatchEvent(new MouseEvent('click', { clientX: x * 48 + 24, clientY: y * 48 + 24 }));
    };
    const evac = (): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true }));
    };
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    // як у Т.71: троє з синіх клітинок (2,2), (3,2), (2,3); на останньому — вікно підтвердження
    tap(2, 2);
    evac();
    tap(3, 2);
    evac();
    tap(2, 3);
    evac();
    expect($('evac-confirm').classList.contains('hidden')).toBe(false);
    expect(items('evac-confirm').map((b) => b.id)).toEqual(['btn-evac-yes', 'btn-evac-no']);
    trapped('evac-confirm');
    btn('btn-evac-no').click();
    expect($('evac-confirm').classList.contains('hidden')).toBe(true);
    btn('btn-menu').focus();
    const ev = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(focused()).toBe(btn('btn-menu'));
  });

  it('Т.86: екран перемоги кампанії тримає фокус на трьох кнопках', () => {
    startParty('27'); // кнопки слотів з'являються лише в партії — тест проходить і поодинці
    btn('btn-del-2').click();
    btn('btn-del-3').click();
    btn('btn-tick').click();
    btn('btn-save-1').click();
    const good = localStorage.getItem('rubezh.save.1') as string;
    const won = JSON.parse(good) as { state: { campaign: { status: string } } };
    won.state.campaign.status = 'перемога';
    localStorage.setItem('rubezh.save.1', JSON.stringify(won));
    try {
      btn('btn-load-1').click();
      expect($('campaign-victory').classList.contains('hidden')).toBe(false);
      expect(items('campaign-victory').map((b) => b.id)).toEqual(['btn-continue', 'btn-play-again', 'btn-victory-exit']);
      trapped('campaign-victory');
      // всередині кола Tab — звичайний Tab браузера: подію не скасовано
      btn('btn-play-again').focus();
      const ev = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
      btn('btn-continue').click(); // «Грати далі» — екран перемоги не лишається відкритим для наступних тестів
      expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    } finally {
      localStorage.setItem('rubezh.save.1', good);
    }
  });

  it('п33.2 (ADR-0265 п. 1–3): після третьої перемоги — «Нова гра+»: нова партія НГ+1 з ветеранами, чип «НГ+1» у шапці', () => {
    startParty('27');
    btn('btn-del-2').click();
    btn('btn-del-3').click();
    btn('btn-tick').click();
    btn('btn-save-1').click();
    const good = localStorage.getItem('rubezh.save.1') as string;
    // третя перемога — через ядро (Брама, печаті, «Серце», вилазки, фінал)
    const p = createParty(27);
    p.research.completed.push('gate-key', 'medkit');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    p.geo.minute = 9000;
    completeFinale(p, 'перемога', 5);
    localStorage.setItem('rubezh.save.1', serializeParty(p, 'T'));
    try {
      btn('btn-load-1').click();
      expect($('campaign-victory').classList.contains('hidden')).toBe(false);
      expect(items('campaign-victory').map((b) => b.id)).toEqual([
        'btn-ng-plus',
        'btn-hold-city',
        'btn-betrayal',
        'btn-siege',
        'btn-play-again',
        'btn-victory-exit',
      ]); // п36.7: «Зрада в місті»
      expect($('ng-plus').classList.contains('hidden')).toBe(true);
      btn('btn-ng-plus').click();
      expect($('campaign-victory').classList.contains('hidden')).toBe(true);
      expect($('ng-plus').classList.contains('hidden')).toBe(false);
      expect($('ng-plus').textContent).toBe('НГ+1');
      expect($('campaign-progress').textContent).toBe('Д1');
      expect($('journal').textContent).toContain('Нова партія (сід 28, складність «норма»). НГ+1.');
    } finally {
      localStorage.setItem('rubezh.save.1', good);
      startParty('27'); // далі — звичайна партія без щабля
    }
  });

  it('п33.3 (ADR-0265 п. 1, 4, 7): «Тримати місто» замість «Грати далі» — місто живе далі; поразка — рядок «Протримались N діб»', () => {
    startParty('27');
    btn('btn-del-2').click();
    btn('btn-del-3').click();
    btn('btn-tick').click();
    btn('btn-save-1').click();
    const good = localStorage.getItem('rubezh.save.1') as string;
    const win = (): ReturnType<typeof createParty> => {
      const p = createParty(27);
      p.research.completed.push('gate-key', 'medkit');
      p.geo.minute = 600;
      p.campaign.threat = 30;
      completeGate(p, 'перемога');
      enterSecondGoal(p);
      for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
      campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
      p.geo.minute = 6000;
      completeHeart(p, 'перемога');
      enterThirdGoal(p);
      for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
      p.geo.minute = 9000;
      completeFinale(p, 'перемога', 5);
      return p;
    };
    localStorage.setItem('rubezh.save.1', serializeParty(win(), 'T'));
    try {
      btn('btn-load-1').click();
      expect($('btn-continue').classList.contains('hidden')).toBe(true);
      // п36.7 (ADR-0270 п. 1): «Зрада в місті» — та сама партія, мета — сліди й підозрювані, рядок журналу входу
      btn('btn-betrayal').click();
      expect($('campaign-victory').classList.contains('hidden')).toBe(true);
      expect($('campaign-goal').textContent).toContain('Зрада в місті: слідів 0 з 3. Підозрювані: Гнат, Ілона, Остап, Ганна.');
      expect($('journal').textContent).toContain('⚠ Зрада в місті: культ веде хтось із голів районів');
      // п40.3 (ADR-0277 п. 1): «Облога міста» — та сама партія, шкала облоги в смузі «Мети», рядок журналу входу
      btn('btn-load-1').click();
      btn('btn-siege').click();
      expect($('campaign-victory').classList.contains('hidden')).toBe(true);
      expect($('campaign-goal').textContent).toContain('Облога: доба 1 з 10');
      expect($('campaign-goal').querySelectorAll('.siege-bar i')).toHaveLength(10);
      expect($('journal').textContent).toContain('⚑ Облога міста: втримати 10 діб');
      btn('btn-load-1').click();
      btn('btn-hold-city').click();
      expect($('campaign-victory').classList.contains('hidden')).toBe(true);
      expect($('campaign-goal').textContent).toContain('Тримати місто. Протримались 0 діб.');
      expect($('journal').textContent).toContain('Партію продовжено.');
      // поразка через 7 діб після входу
      const p = win();
      enterHoldCity(p);
      p.geo.minute += 7 * 1440;
      p.campaign.threat = THREAT_MAX - 1;
      p.geo.log.push({ type: 'seal_lost', region: 'west', minute: p.geo.minute });
      campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
      localStorage.setItem('rubezh.save.1', serializeParty(p, 'T'));
      btn('btn-load-1').click();
      expect($('campaign-defeat').classList.contains('hidden')).toBe(false);
      // п33.6 (Т.348): «Протримались N діб» — рядком у блоці рахунку, причина — без нього
      expect($('campaign-defeat-text').textContent).toBe('Загроза Розриву досягла 100 на ' + p.campaign.defeatDay + '-й добі.');
      expect($('campaign-defeat-held').textContent).toBe('Протримались 7 діб.');
      expect($('campaign-defeat-held').classList.contains('hidden')).toBe(false);
    } finally {
      localStorage.setItem('rubezh.save.1', good);
      startParty('27');
    }
  });
});

// Т.99 (кандидат 46): зупинки часу на сторінці — наука, «Кузня», ремонт, банкрутство посеред прогону,
// відліт зонда (не подія зупинки — рішення власника) і gameOver у рядку «Наступний крок».
// Стан — правкою сейва в слоті 1 (як у тесті одужання Т.43); кожна зупинка — проти контролю без події.
describePage('Т.99: зупинки «До події» на сторінці і банкрутство посеред прогону', () => {
  const clock = (): string | null => $('clock').textContent;
  const minutes = (c: string | null): number => {
    const m = /^Д(\d+) (\d\d):(\d\d)$/.exec(c ?? '')!;
    return (Number(m[1]) - 1) * 1440 + Number(m[2]) * 60 + Number(m[3]);
  };
  type S = {
    econ: { money: number };
    roster: { soldiers: { id: string }[]; hospital: Record<string, number> };
    research: {
      scientists: { id: string; name: string }[];
      hired: number;
      active: { id: string; invested: number }[];
      completed: string[];
    };
    workshop: { queue: { id: string; ticksLeft: number }[] };
    intercept: { fighters: { hp: number; status: string; repairTicksLeft?: number }[] };
  };
  // збереження поточного стану і завантаження його правленої копії; повертає незмінений сейв (контроль)
  const saveBase = (): string => {
    btn('btn-save-1').click();
    return localStorage.getItem('rubezh.save.1')!;
  };
  // п23.6 (ADR-0197): сід 42 дає інцидент на межі 2-ї доби — він сам зупиняє обидві кнопки; ці тести міряють
  // інші зупинки, тож партія сейва — з сідом 43 (без інцидентів на 2–4-ту доби; зонди — з rngState сейва)
  const load = (base: string, edit?: (s: S) => void): void => {
    const save = JSON.parse(base) as { seed: number; state: S };
    save.seed = 43;
    edit?.(save.state);
    localStorage.setItem('rubezh.save.1', JSON.stringify(save));
    btn('btn-load-1').click();
  };
  const scientists = (s: S, n: number): void => {
    s.research.scientists = Array.from({ length: n }, (_, i) => ({ id: 'sc-' + (i + 1), name: 'Техномант ' + (i + 1) }));
    s.research.hired = n;
  };
  const logText = (): string => $('log').textContent;

  it('завершений протокол зупиняє «До події» на тіку завершення, «+1 доба» — ні', () => {
    startParty();
    for (let i = 0; i < 47; i++) btn('btn-tick').click(); // Д1 23:30: наука рахується на межі доби
    expect(clock()).toBe('Д1 23:30');
    const base = saveBase();
    const almost = (s: S): void => {
      scientists(s, 1);
      s.research.active = [{ id: 'armor', invested: 13 }]; // 14 точок — бракує однієї
    };
    // контроль: той самий техномант, зарплата і точки о Д2 00:00, але протоколу бракує двох точок — зупинки немає
    load(base, (s) => {
      almost(s);
      s.research.active[0].invested = 12;
    });
    btn('btn-event').click();
    expect(logText()).toContain('⚑ Потік: +1 (доба 1)');
    expect(logText()).not.toContain('Протокол завершено');
    expect(minutes(clock())).toBeGreaterThan(minutes('Д2 00:00'));
    load(base, almost);
    expect(logText()).not.toContain('Протокол завершено');
    btn('btn-event').click();
    expect(clock()).toBe('Д2 00:00');
    expect(logText()).toContain('⚑ Протокол завершено: Композитна броня ✓');
    load(base, almost);
    btn('btn-day').click();
    expect(minutes(clock())).toBeGreaterThan(minutes('Д2 00:00'));
  });

  it('виготовлений предмет «Кузні» зупиняє «До події» до виявлення зонда, «+1 доба» — ні', () => {
    startParty();
    const base = saveBase(); // Д1 00:00; перша подія без правки — виявлення зонда о Д1 09:30 (тест Т.43)
    const order = (s: S): void => {
      s.research.completed = ['medkit']; // замовити можна лише досліджений предмет (orderItem)
      s.workshop.queue = [{ id: 'medkit', ticksLeft: 3 }];
    };
    load(base, order);
    btn('btn-event').click();
    expect(clock()).toBe('Д1 01:30');
    expect(logText()).toContain('⚑ Кузня: виготовлено «Регенеративний гель» → склад ✓');
    load(base, order);
    btn('btn-day').click();
    expect(clock()).toBe('Д1 09:30');
  });

  it('завершений ремонт перехоплювача зупиняє «До події», «+1 доба» — ні', () => {
    startParty();
    const base = saveBase();
    const repair = (s: S): void => {
      s.intercept.fighters[0].hp = 1;
      s.intercept.fighters[0].status = 'ремонт';
      s.intercept.fighters[0].repairTicksLeft = 2;
    };
    load(base, repair);
    btn('btn-event').click();
    expect(clock()).toBe('Д1 01:00');
    expect(logText()).toContain('✦ Ремонт перехоплювача завершено — знову боєготовий');
    load(base, repair);
    btn('btn-day').click();
    expect(clock()).toBe('Д1 09:30');
  });

  it('відліт зонда, що сидить, — не подія зупинки: «До події» проходить повз вікна місій (рішення власника)', () => {
    startParty();
    for (let i = 0; i < 4; i++) btn('btn-event').click(); // сід 42: Д1 13:30 — обидва зонди сидять, вікна 1,5 і 4 год
    expect(clock()).toBe('Д1 13:30');
    expect(document.querySelectorAll('#ops button.mission').length).toBe(2);
    const base = saveBase();
    // еталон: тіками до відльоту обох
    for (let i = 0; i < 48 && document.querySelector('#ops button.mission') !== null; i++) btn('btn-tick').click();
    expect(document.querySelector('#ops button.mission')).toBeNull();
    const departed = minutes(clock());
    load(base);
    btn('btn-event').click();
    expect(minutes(clock())).toBeGreaterThan(departed); // наступна зупинка — виявлення нового зонда
    expect(document.querySelector('#ops button.mission')).toBeNull();
  });

  // Банкрутство настає на межі доби: дотація +75, утримання 8 техномантів −80 → 79 < 80 (найм на «нормі» з бонусом «Нетрі», п23.2),
  // а боєготових немає — усі в лазареті (одужають уже після банкрутства). Сід 42: з Д1 13:30 наступна
  // подія — виявлення зонда о Д2 02:00, тож зупинка о Д2 00:00 — лише від банкрутства.
  it('банкрутство посеред прогону зупиняє «До події» на тому тіку; без нього прогін іде далі', () => {
    startParty();
    for (let i = 0; i < 4; i++) btn('btn-event').click();
    expect(clock()).toBe('Д1 13:30');
    const base = saveBase();
    const broke = (money: number) => (s: S) => {
      s.econ.money = money;
      scientists(s, 8);
      for (const u of s.roster.soldiers) s.roster.hospital[u.id] = 60;
    };
    load(base, broke(200)); // контроль: 200 + 75 − 80 = 195 — не банкрут
    expect($('ready').textContent).toBe('0/6');
    btn('btn-event').click();
    expect(clock()).toBe('Д2 02:00');
    expect(btn('btn-event').disabled).toBe(false);
    load(base, broke(84));
    expect($('money').textContent).toBe('84');
    expect(btn('btn-event').disabled).toBe(false);
    btn('btn-event').click();
    expect(clock()).toBe('Д2 00:00');
    expect($('money').textContent).toBe('БАНКРУТ');
    expect(logText()).toContain('✗ Банкрутство: немає боєготових оперативників і кредитів на вербування — партію програно.');
    for (const id of ['btn-event', 'btn-day', 'btn-tick']) expect(btn(id).disabled, id).toBe(true);
    expect($('next-step').classList.contains('hidden')).toBe(true);
  });

  // gameOver лишається і тоді, коли умова банкрутства вже не виконується (nextStep сам перевіряє лише isBankrupt):
  // тіки в обхід disabled повертають оперативників із лазарету — рядок прихований саме через gameOver.
  // Обхід тримається на тому, що обробник «+1 тік» (main.ts) gameOver не перевіряє: якщо таку перевірку додадуть,
  // тест треба переробити (довести до гравця стан «gameOver, але не isBankrupt» іншим шляхом).
  it('після банкрутства рядок «Наступний крок» прихований, навіть коли боєготові повернулись', () => {
    startParty();
    for (let i = 0; i < 4; i++) btn('btn-event').click(); // Д1 13:30
    const base = saveBase();
    load(base, (s) => {
      s.econ.money = 84; // п23.2: 84 + 75 − 80 = 79 < 80 (вербування з бонусом «Нетрі»)
      scientists(s, 8);
      for (const u of s.roster.soldiers) s.roster.hospital[u.id] = 30; // 21 тік до Д2 00:00, ще 9 — до Д2 04:30
    });
    btn('btn-event').click(); // Д1 13:30 → Д2 00:00: банкрутство раніше одужання
    expect(clock()).toBe('Д2 00:00');
    expect($('money').textContent).toBe('БАНКРУТ');
    for (let i = 0; i < 9; i++) btn('btn-tick').onclick!(new MouseEvent('click') as PointerEvent);
    // Т.106: якщо тут не Д2 04:30 — обробник «+1 тік» уже перевіряє gameOver, тест переробити (див. коментар над тестом)
    expect(clock(), 'обхід disabled «+1 тік» не просунув час').toBe('Д2 04:30');
    expect($('ready').textContent).toBe('6/6');
    expect($('money').textContent).toBe('БАНКРУТ');
    expect($('next-step').classList.contains('hidden')).toBe(true);
    expect($('next-step').textContent).toBe('');
  });
});

describePage('Т.128: «Збереження» — вікно з «Меню» (ADR-0117) та іконки панелей', () => {
  const open = (id: string): boolean => !$(id).classList.contains('hidden');
  const press = (key: string): void => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true }));
  };
  const openSave = (): void => {
    btn('btn-menu').click();
    btn('btn-menu-save').click();
  };

  it('«Меню» → «Збереження»: меню закрито, вікно відкрите зі слотами, фокус на «Закрити»; Esc закриває і повертає фокус на «Меню»', () => {
    localStorage.clear();
    startParty('42');
    openSave();
    expect(open('game-menu')).toBe(false);
    expect(open('save-dialog')).toBe(true);
    expect(document.activeElement?.id).toBe('btn-save-close');
    expect(btn('btn-save-1').disabled).toBe(false);
    expect(document.getElementById('save-busy')).toBeNull(); // на геосцені рядка причини немає
    const t = $('clock').textContent;
    press(' '); // Т.43: під вікном пробіл час не рухає
    expect($('clock').textContent).toBe(t);
    press('Escape');
    expect(open('save-dialog')).toBe(false);
    expect(document.activeElement?.id).toBe('btn-menu');
    openSave();
    btn('btn-save-close').click();
    expect(open('save-dialog')).toBe(false);
    expect(document.activeElement?.id).toBe('btn-menu');
  });

  it('«Зберегти» і «Видалити» лишають вікно відкритим з оновленим слотом; вдале «Завантажити» закриває вікно (рішення власника)', () => {
    localStorage.clear();
    startParty('42');
    openSave();
    btn('btn-save-1').focus();
    btn('btn-save-1').click();
    expect(open('save-dialog')).toBe(true);
    expect($('slot-1').getAttribute('aria-label')).toContain('сід 42');
    expect(document.activeElement?.id).toBe('btn-save-1'); // перемальовка слотів фокус не губить
    btn('btn-save-close').focus();
    const ev = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(ev); // Т.75: Tab з останньої кнопки вікна — на першу
    expect([ev.defaultPrevented, document.activeElement?.id]).toEqual([true, 'btn-load-1']); // п71.2: перша — «Завантажити»
    const saved = $('clock').textContent;
    btn('btn-save-close').click();
    btn('btn-tick').click();
    expect($('clock').textContent).not.toBe(saved);
    openSave();
    btn('btn-save-2').click();
    btn('btn-del-2').click();
    expect(open('save-dialog')).toBe(true);
    expect($('slot-2').textContent).toBe('—');
    btn('btn-load-1').click();
    expect(open('save-dialog')).toBe(false);
    expect($('clock').textContent).toBe(saved);
    expect(document.activeElement?.id).toBe('btn-menu');
  });

  it('невдале «Завантажити» (пошкоджений слот) лишає вікно відкритим, помилка — у журналі', () => {
    localStorage.clear();
    startParty('42');
    localStorage.setItem('rubezh.save.3', '{"зламано": true}');
    openSave();
    btn('btn-load-3').click();
    expect(open('save-dialog')).toBe(true);
    expect($('log').textContent).toContain('✗ Завантаження не вдалось');
  });

  it('у бою вікно відкривається: кнопки вимкнені, рядок причини дослівно; після бою рядка немає', async () => {
    localStorage.clear();
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    openSave();
    expect(open('save-dialog')).toBe(true);
    expect($('save-busy').textContent).toBe('Під час бою збереження недоступне');
    for (const id of ['btn-save-1', 'btn-load-1', 'btn-del-1']) expect(btn(id).disabled).toBe(true);
    btn('btn-save-close').click();
    await runAutoBattle();
    closeBattle();
    openSave();
    expect(document.getElementById('save-busy')).toBeNull();
    expect(btn('btn-save-1').disabled).toBe(false);
  });

  it('іконки: заголовки шести панелей колонки, вікна «Збереження», пункт меню і кнопка вербування оперативника (п25.4: найм техномантів — у картці «Лабораторії»); підписи кнопок без змін', () => {
    startParty('42');
    const heads = [...document.querySelectorAll('#mid section.panel h2, #status section.panel h2, #save-dialog h2')];
    expect(heads.map((h) => h.textContent)).toEqual([
      'Ангар', // п39.2 (ADR-0276 п. 1): середня колонка — «Ангар»; «Мета кампанії» — смугою над мапою
      'База', // п25.3 (ADR-0209): картина бази у вкладці «Вузол» смуги на дотику (поза смугою схована)
      'Ростер загону',
      'Збереження',
    ]);
    for (const h of heads) expect(h.firstElementChild?.getAttribute('class'), h.textContent ?? '').toBe('h-icon');
    expect(btn('btn-menu-save').firstElementChild?.getAttribute('class')).toBe('btn-icon');
    expect(btn('btn-menu-save').querySelectorAll('svg').length).toBe(1);
    // п42.2 (ADR-0281, Ф-А): «＋ Вербувати · ціна» у заголовку «Ростера» — знак «＋» замість значка
    expect(btn('btn-hire').textContent).toBe('＋ Вербувати · 80'); // п23.2: бонус «Нетрі» ×0,8
    expect(btn('btn-hire').closest('.panel-head')!.querySelector('h2')!.textContent).toBe('Ростер загону');
    btn('btn-tick').click(); // перемальовка панелей не дублює значків
    expect(btn('btn-hire').querySelectorAll('svg').length).toBe(0);
  });
});

describePage('Т.137: зміна вікна перемальовує канву бою', () => {
  it('Т.137: resize у бою без меню на ворогові перемальовує канву і шапку бою', () => {
    startParty('42');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    const turn = $('bctx-turn').textContent;
    $('bctx-turn').textContent = '—'; // мітка: стрічку бою пише лише renderBattle
    canvasOps.length = 0;
    window.dispatchEvent(new Event('resize'));
    expect($('bctx-turn').textContent).toBe(turn);
    expect(canvasOps.filter((o) => o === 'clearRect(0,0,960,960)').length).toBe(1); // рівно одна перемальовка кадру
  });
});

// Т.143 (ADR-0124): системне «менше руху» змінилось без перезавантаження — main.ts слухає медіазапит
// prefers-reduced-motion і перемальовує відкритий бій (кадр без ефектів ambient). У jsdom matchMedia
// немає — підміна на час монтування сторінки.
describe('Т.143: «менше руху» змінилось — перемальовка бою', { shuffle: false }, () => {
  const changes: (() => void)[] = [];
  let matches = false;
  beforeAll(async () => {
    const mql = {
      get matches() {
        return matches;
      },
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: (_type: string, fn: () => void) => changes.push(fn),
      removeEventListener: () => undefined,
    };
    // п24.4: медіазапит смуги вкладок (src/ui/geo-tabs.ts) — окремий об'єкт без збігу; тут лише «менше руху»
    vi.stubGlobal('matchMedia', (q: string) => (q === mql.media ? mql : { matches: false, media: q, addEventListener: () => undefined }));
    try {
      await mountPage();
    } finally {
      vi.stubGlobal('matchMedia', undefined); // Т.149: не unstubAllGlobals — він знімає й стаб rAF П6.16
    }
  });
  it('Т.143: подія change медіазапиту перемальовує геосцену і канву бою один раз, стартовий екран — ні', () => {
    expect(changes.length).toBe(1);
    canvasOps.length = 0;
    changes[0]!(); // стартовий екран — сцени немає, 0 перерисовок
    expect(canvasOps.length).toBe(0);
    startParty('42');
    canvasOps.length = 0;
    changes[0]!(); // геосцена — перемальовка канви геосцени
    expect(canvasOps.length).toBeGreaterThan(0);
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    canvasOps.length = 0;
    matches = true;
    changes[0]!();
    expect(canvasOps.filter((o) => o === 'clearRect(0,0,960,960)').length).toBe(1);
  });
  it('Т.145: та сама подія change оновлює рядок-пояснення під тумблером «Анімація» у вікні «Налаштування»', () => {
    const note = $('settings-motion-note');
    matches = true;
    changes[0]!();
    expect(note.classList.contains('hidden')).toBe(false);
    matches = false;
    changes[0]!();
    expect(note.classList.contains('hidden')).toBe(true);
  });
});

// Т.149 (кандидат 143, аудит PR #458): слухач change медіазапиту «менше руху» мусить кликати
// ambient.motionChanged() — без нього цикл ambient не зупиняється, коли «менше руху» увімкнулось, і не
// поновлюється, коли його знято. Решта тестів сторінки монтує main.ts без rAF (П6.16: hasRaf = false, цикл
// не планується), тому зникнення виклику їх не червонить. Тут rAF — заглушка, що лише збирає колбеки
// (кадрів не грає), cancelAnimationFrame — журнал; стаби живуть увесь блок: schedule і cancel ambient
// читають глобальні функції в момент виклику.
describe('Т.149: «менше руху» змінилось — цикл ambient зупинено і поновлено', { shuffle: false }, () => {
  const changes: (() => void)[] = [];
  let matches = false;
  const scheduled: number[] = []; // хендли, видані rAF-заглушкою
  const cancelled: number[] = [];
  beforeAll(async () => {
    const mql = {
      get matches() {
        return matches;
      },
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: (_type: string, fn: () => void) => changes.push(fn),
      removeEventListener: () => undefined,
    };
    // п24.4: медіазапит смуги вкладок (src/ui/geo-tabs.ts) — окремий об'єкт без збігу; тут лише «менше руху»
    vi.stubGlobal('matchMedia', (q: string) => (q === mql.media ? mql : { matches: false, media: q, addEventListener: () => undefined }));
    vi.stubGlobal('requestAnimationFrame', () => {
      scheduled.push(scheduled.length + 1);
      return scheduled.length;
    });
    vi.stubGlobal('cancelAnimationFrame', (h: number) => {
      cancelled.push(h);
    });
    await mountPage();
  });
  afterAll(() => {
    // назад до стану П6.16 (без rAF) для наступних блоків; matchMedia в jsdom немає
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('cancelAnimationFrame', undefined);
    vi.stubGlobal('matchMedia', undefined);
  });
  it('Т.149: «менше руху» увімкнулось — хендл циклу скасовано; знято — цикл знову заплановано', () => {
    expect(changes.length).toBe(1);
    startParty('42'); // adoptParty → ambient.start: перший кадр циклу заплановано
    expect(btn('btn-tick').disabled).toBe(false);
    expect(scheduled.length).toBeGreaterThan(0);
    const loop = scheduled[scheduled.length - 1]!; // кадрів заглушка не грає — останній хендл належить циклу
    const before = scheduled.length;
    matches = true;
    changes[0]!();
    expect(cancelled).toEqual([loop]); // ambient.pause — рівно один скасований хендл, той самий
    expect(scheduled.length).toBe(before); // за «менше руху» цикл не плануємо
    matches = false;
    changes[0]!();
    expect(scheduled.length).toBe(before + 1); // ambient.start — новий кадр циклу
    expect(cancelled).toEqual([loop]);
  });
  it('Т.149: тумблер «Анімація» вимкнено — зняте «менше руху» циклу не поновлює', () => {
    // продовжує стан тесту 1 (партія стартована, цикл заплановано): передумова — перевіркою, а не мовчки
    if ($('start-screen').classList.contains('hidden') === false) startParty('42');
    const toggle = btn('settings-ambient'); // кнопка вікна «Налаштування» є в розмітці і при закритому вікні
    const cancelsBefore = cancelled.length;
    toggle.click(); // вимкнено — ambient.pause (хендл циклу скасовано тут, не подією)
    expect(cancelled.length).toBe(cancelsBefore + 1); // цикл справді йшов — інакше тест порожній
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    const before = scheduled.length;
    const cancels = cancelled.length;
    matches = true;
    changes[0]!();
    matches = false;
    changes[0]!();
    expect(scheduled.length).toBe(before);
    expect(cancelled.length).toBe(cancels);
    toggle.click(); // назад: увімкнено (ключ налаштування — у пам'яті сторінки блоку)
  });
});

// п16.4 (ADR-0147 п. 5, 13, 15; EARS 4, 8, 10): вікно вибору ролі — після завантаження сейву v1
// (міграція дає звання з kills), не закривається Esc і кліком поза ним, кілька підвищень — по черзі.
describePage('п16.4: вікно вибору ролі і ростер', () => {
  it('сейв v1 з kills 2 і 5 → «Крук» — Боєць, потім «Шрам» — Сержант; Esc і клік повз не закривають', () => {
    startParty('27');
    btn('btn-save-1').click();
    const data = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
      version: number;
      state: { roster: { soldiers: { kills: number }[]; careers?: unknown } };
    };
    data.version = 1;
    delete data.state.roster.careers;
    data.state.roster.soldiers[0].kills = 2;
    data.state.roster.soldiers[1].kills = 5;
    localStorage.setItem('rubezh.save.1', JSON.stringify(data));
    const dialog = $('role-dialog');
    expect(dialog.classList.contains('hidden')).toBe(true);
    btn('btn-load-1').click();
    expect(dialog.classList.contains('hidden')).toBe(false);
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Крук» — Боєць. Оберіть роль');
    // фокус — на заголовок (аудит PR #501: утриманий Enter не обирає роль наступному), Tab — по колу кнопок
    expect(document.activeElement).toBe($('role-dialog-title'));
    const tab = (shift = false): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true }));
    };
    tab();
    expect(document.activeElement).toBe($('btn-role-assault'));
    btn('btn-role-runesmith').focus();
    tab();
    expect(document.activeElement).toBe($('btn-role-assault')); // з останньої — на першу
    tab(true);
    expect(document.activeElement).toBe($('btn-role-runesmith'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    dialog.click(); // клік по тлу поза панеллю
    expect(dialog.classList.contains('hidden')).toBe(false);
    // поки вікно відкрите, пробіл час не рухає (Т.43 — overlayOpen)
    const clock = $('clock').textContent;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    expect($('clock').textContent).toBe(clock);
    btn('btn-role-sniper').click();
    expect(dialog.classList.contains('hidden')).toBe(false); // наступне підвищення — по черзі
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Шрам» — Сержант. Оберіть роль');
    // ADR-0358 п. 13, 23: портрет — того, кого підвищують; файл не завантажився — малий бюст за розміром рамки
    const face = dialog.querySelector('.role-head > .bp > img')!;
    expect(face.getAttribute('src')).toBe(bigPortraitUrl('s2'));
    face.dispatchEvent(new Event('error'));
    const bust = dialog.querySelector<HTMLElement>('.role-head .pt')!;
    expect([bust.style.width, bust.dataset.portrait]).toEqual(['96px', portraitKey(portraitCell('s2')!)]);
    btn('btn-role-medic').click();
    // п22.3 (ADR-0185): «Сержант» без гілки — далі вікно спеціалізації, фокус знову на заголовку
    expect(dialog.classList.contains('hidden')).toBe(false);
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Шрам» — Сержант. Оберіть спеціалізацію');
    expect(document.activeElement).toBe($('role-dialog-title'));
    expect(dialog.querySelector('.role-head > .bp > img')!.getAttribute('src')).toBe(bigPortraitUrl('s2'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog.classList.contains('hidden')).toBe(false); // вибір обов'язковий, як роль
    btn('btn-branch-surgeon').click();
    expect(dialog.classList.contains('hidden')).toBe(true);
    // п47.5 (Т.461, ADR-0287 п. 4): значки розвилки ролі й смужка досвіду — рядок дослівно в aria-label
    const rows = [...document.querySelectorAll<HTMLElement>('#roster .soldier')].map((r) => {
      const c = r.cloneNode(true) as HTMLElement;
      for (const img of c.querySelectorAll('.p-roles')) img.replaceWith(img.getAttribute('aria-label')!);
      for (const xp of c.querySelectorAll('.s-xp')) xp.textContent = xp.getAttribute('aria-label');
      return c.textContent;
    });
    expect(rows[0]).toContain('Іван «Крук»Боєць◎ снайпер');
    expect(rows[0]).toContain('досвід 2 · до «Сержант» 3');
    expect(rows[1]).toContain('Олена «Шрам»Сержант✚ медик');
    expect(rows[1]).toContain('✓ Боєць · ✚ медик● Сержант · Хірург○ Ветеран: Загартований — +2 HP · Тактик — +1 AP щоходу');
    expect(rows[2]).toContain('Тарас «Іскра»Рекрут');
    expect(rows[2]).not.toContain('Перший рій пережито'); // ADR-0358: біографія — у профілі бійця
    expect(rows[2]).toContain('досвід 0 · до «Боєць» 2');
    expect(document.querySelectorAll('#roster .soldier')[1].querySelectorAll('.chev i')).toHaveLength(3);
  });

  // п22.3 (ADR-0185; рішення власника «Гравець у вікні»): сейв із «Сержантом» і «Ветераном» без гілок
  // (як v4 до п22.2) — після завантаження вікна гілок по черзі, а не правило бота; прирости — у мить вибору
  it('сейв із «Сержантом» і «Ветераном» без гілок — вікна спеціалізації й навички, «Тактик» дає +1 AP', () => {
    startParty('27');
    btn('btn-save-1').click();
    type C = { xp: number; role: string | null; branches?: unknown };
    const data = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
      state: { roster: { soldiers: { id: string; maxAp: number }[]; careers: Record<string, C> } };
    };
    const [a, b] = data.state.roster.soldiers;
    const maxAp = b.maxAp;
    Object.assign(data.state.roster.careers[a.id], { xp: 5, role: 'assault' });
    Object.assign(data.state.roster.careers[b.id], { xp: 9, role: 'sniper' });
    delete data.state.roster.careers[a.id].branches;
    delete data.state.roster.careers[b.id].branches;
    localStorage.setItem('rubezh.save.1', JSON.stringify(data));
    btn('btn-load-1').click();
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Крук» — Сержант. Оберіть спеціалізацію');
    expect([...document.querySelectorAll('#role-dialog .role-pick')].map((x) => x.id)).toEqual([
      'btn-branch-breakthrough',
      'btn-branch-plating',
    ]);
    btn('btn-branch-plating').click();
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Шрам» — Сержант. Оберіть спеціалізацію');
    btn('btn-branch-sentinel').click();
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Шрам» — Ветеран. Оберіть навичку');
    btn('btn-branch-tactician').click();
    expect($('role-dialog').classList.contains('hidden')).toBe(true);
    btn('btn-save-1').click();
    const after = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
      state: { roster: { soldiers: { id: string; maxAp: number; armor?: number }[]; careers: Record<string, C> } };
    };
    expect(after.state.roster.careers[a.id].branches).toEqual({ sergeant: 'plating' });
    expect(after.state.roster.careers[b.id].branches).toEqual({ sergeant: 'sentinel', veteran: 'tactician' });
    expect(after.state.roster.soldiers[0].armor).toBe(1);
    expect(after.state.roster.soldiers[1].maxAp).toBe(maxAp + 1);
  });

  it('«Продовжити» зі стартового екрана із сейвом v1 — вікно ролі на ігровому екрані', () => {
    const data = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
      version: number;
      state: { roster: { soldiers: { kills: number }[]; careers?: unknown } };
    };
    data.version = 1;
    delete data.state.roster.careers;
    data.state.roster.soldiers[0].kills = 0;
    data.state.roster.soldiers[1].kills = 0;
    data.state.roster.soldiers[2].kills = 3;
    localStorage.setItem('rubezh.save.1', JSON.stringify(data));
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    expect($('role-dialog').classList.contains('hidden')).toBe(true);
    btn('btn-start-continue').click();
    expect($('start-screen').classList.contains('hidden')).toBe(true);
    expect($('role-dialog').classList.contains('hidden')).toBe(false);
    expect($('role-dialog-title').textContent).toBe('Підвищення: «Іскра» — Боєць. Оберіть роль');
    btn('btn-role-assault').click();
    expect($('role-dialog').classList.contains('hidden')).toBe(true);
  });
});

describePage('п18.2 (ADR-0153 п. 12): радар 6 після «Пеленгу брами» — тік партії на сторінці', () => {
  type Raw = {
    state: {
      geo: { base: { x: number; y: number }; ufos: Record<string, unknown>[] }; // Т.218: сейв на диску — старі ключі `ufo`;
      research: { completed: string[] };
    };
  };
  const detectedAfterTick = (completed: string[]): boolean => {
    startParty();
    btn('btn-save-1').click();
    const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!) as Raw;
    const pos = { x: raw.state.geo.base.x - 6, y: 0 };
    raw.state.geo.ufos.push({ id: 'z9', kind: 'розвідник', detected: false, status: 'летить', landedTicksLeft: 8, pos, target: pos });
    raw.state.research.completed.push(...completed);
    localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
    btn('btn-load-1').click();
    btn('btn-tick').click();
    btn('btn-save-1').click();
    const after = JSON.parse(localStorage.getItem('rubezh.save.1')!) as Raw;
    return after.state.geo.ufos.find((u) => u.id === 'z9')?.detected === true;
  };

  it('зонд за 6 клітинок: без протоколу — не виявлено, після «Пеленгу брами» — виявлено', () => {
    expect(detectedAfterTick([])).toBe(false);
    expect(detectedAfterTick(['rift-anatomy', 'gate-bearing'])).toBe(true);
  });
});

describePage('Т.218: сценарій для перевірки зі стартового екрана — партія з віхи, рядок журналу, вихід без підтвердження', () => {
  it('«Сценарії» → «Перед Брамою»: гра на 39-й добі, Брама доступна, журнал пояснює; вихід — одразу на старт', () => {
    if (!$('help-screen').classList.contains('hidden')) btn('btn-help-close').click();
    btn('btn-start-scenarios').click();
    expect($('scenario-dialog').classList.contains('hidden')).toBe(false);
    (document.querySelector('[data-scenario="gate"]') as HTMLButtonElement).click();
    expect($('scenario-dialog').classList.contains('hidden')).toBe(true);
    expect($('start-screen').classList.contains('hidden')).toBe(true);
    // п26.6 (ADR-0218): тести сторінки підміняють missionLanding класичними кутами (vi.mock('./core/landing')) — партія
    // сценарію тут інша, ніж у грі: до п27.2 — доба 31 (у грі — 30-та); п27.2 (ADR-0221, вибір бота в сюжетних картках) —
    // 32-га і тут, і в грі (src/core/scenarios.test.ts, як в описі); п29.2 (ADR-0236) — сід 25, 34-та і тут, і в грі; п29.11 (ADR-0245) — 39-та;
    // п37.3 (ADR-0273, модулі, «Гейзер», шашка бота) — 42-га
    expect($('journal').textContent).toContain('Сценарій «Перед Брамою» (сід 25, складність «норма», доба 42)');
    expect(document.body.textContent).toContain('Атакувати Браму Розриву');
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(true); // контрольна точка — стан сценарію
    expect($('start-screen').classList.contains('hidden')).toBe(false);
  });

  it('аудит PR #535: «Штурм бази» — бій відкривається першим рухом часу; слоти збережень не змінюються; Esc закриває вікно', () => {
    const before = JSON.stringify(Object.fromEntries(Object.entries(localStorage)));
    // Т.361 (аудит PR #709): слот «Авто» гравця сценарій не затирає (ADR-0172 п. 4)
    localStorage.setItem('rubezh.save.auto', 'гравець');
    btn('btn-start-scenarios').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    expect($('scenario-dialog').classList.contains('hidden')).toBe(true);
    btn('btn-start-scenarios').click();
    (document.querySelector('[data-scenario="assault"]') as HTMLButtonElement).click();
    expect($('battle-panel').classList.contains('hidden')).toBe(true);
    btn('btn-tick').click();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(localStorage.getItem('rubezh.save.auto')).toBe('гравець');
    localStorage.removeItem('rubezh.save.auto');
    expect(JSON.stringify(Object.fromEntries(Object.entries(localStorage)))).toBe(before);
  });
});

// п23.6 (ADR-0197; рішення власника «Панель у середній колонці», «Так, ці тексти»): інцидент району на сторінці —
// поява з сідом партії (partyTick), рядок у панелі «Операції» (п28.2; до п28.2 — панель «Інциденти»), запуск через вікно спорядження, бій, завершення
// за briefing.incident (completeIncident, премія за інцидент), рядки журналу; «До події» зупиняється на появі.
describePage('п23.6: інцидент району — від появи до результату', () => {
  const ESCORT_ROW =
    '⚠Ескорт техноманта · «Порт» · вікно 12 год · доведіть техноманта до точки евакуації▶ Премія 140▶ Довіра +20▶ Трофеї ×2'; // п30.4: нагорода кнопкою; п30.5 — остаточні тексти
  it('сід 42: інцидент на межі 2-ї доби зупиняє «До події» — панель, «▶ Премія 140», авто-бій, результат і журнал', async () => {
    startParty('42');
    const inc = (): string => document.getElementById('incident-incident1')?.textContent ?? ''; // п28.2: рядок «Операцій»
    expect(inc()).toBe('');
    for (let i = 0; i < 6 && !$('clock').textContent!.startsWith('Д2'); i++) btn('btn-event').click();
    expect($('clock').textContent).toBe('Д2 00:00'); // зупинка — поява інциденту на межі доби
    const log = (): string => $('log').textContent ?? '';
    // п29.4 (ADR-0238): чотири типи з рівними вагами — на сіді 42 тепер «Ескорт» (був «Якір»)
    expect(log()).toContain('⚠ Інцидент у районі «Порт»: ескорт техноманта — 12 год');
    expect(inc()).toBe(ESCORT_ROW);
    // аудит PR #561: збереження і завантаження з активним інцидентом — панель і кнопка ті самі
    btn('btn-menu').click();
    btn('btn-menu-save').click();
    btn('btn-save-1').click();
    btn('btn-save-close').click();
    btn('btn-tick').click();
    expect(inc()).toContain('вікно 11,5 год'); // п24.4 (231 (в)): десяткова кома
    btn('btn-menu').click();
    btn('btn-menu-save').click();
    btn('btn-load-1').click();
    expect($('clock').textContent).toBe('Д2 00:00');
    expect(inc()).toBe(ESCORT_ROW);
    btn('btn-incident-incident1').click();
    expect($('battle-panel').classList.contains('hidden')).toBe(true); // спершу вікно спорядження
    deploy();
    expect($('bctx-kind').textContent).toBe('ескорт техноманта');
    expect(log()).toContain('▶ Місія: загін висаджено на інцидент у районі «Порт» — ескорт техноманта');
    const money = $('money').textContent;
    await runAutoBattle();
    // п29.4 (ADR-0238): «Ескорт» виграно — техномант у точці евакуації на 4-му ході (до п29.4 тут програно «Якір»)
    expect($('bresult').textContent).toContain('ТЕХНОМАНТА ВИВЕДЕНО ✓');
    expect($('bresult').textContent).toMatch(/Демонів знищено5 з 5/); // п29.2: загроза 14, зграя трутнів — з 5
    expect($('bresult').textContent).toContain('Премія+140 кр.');
    closeBattle();
    expect(inc()).toBe(''); // п28.2: рядка інциденту в «Операціях» більше немає
    expect(log()).toContain('Інцидент у «Порт» розв’язано ✓');
    expect(log()).toContain('Премія за інцидент: +140');
    expect($('money').textContent).not.toBe(money); // виграно — премія (довіра «Порту» — 100, вища за стелю не росте)
  });

  // #655 (278 (д)): провал інциденту наскрізно — сід 2 з нагородою за типом: «Оборона генератора» у «Шпилях» (скан сідів 1–40:
  // сід 42 дає «Ескорт» з перемогою); автобій програє, довіра району падає, премії немає, рядок інциденту зникає
  it('сід 2: «Оборона генератора» провалена — банер, без премії, довіра −15, журнал «провалено»', async () => {
    startParty('2');
    const inc = (): string => document.getElementById('incident-incident1')?.textContent ?? '';
    for (let i = 0; i < 6 && !$('clock').textContent!.startsWith('Д2'); i++) btn('btn-event').click();
    expect(inc()).toContain('Оборона генератора · «Шпилі»');
    btn('btn-incident-incident1').click();
    // п52.2: журнал між тестами не чиститься, а бій тепер — один запис (кеп 80 не витісняє старих) — лише нові записи
    const mark = $('log').firstElementChild;
    const fresh = (): string => {
      const out: string[] = [];
      for (let li = $('log').firstElementChild; li !== null && li !== mark; li = li.nextElementSibling) out.push(li.textContent ?? '');
      return out.join('\n');
    };
    deploy();
    const money = $('money').textContent;
    await runAutoBattle();
    expect($('bresult').textContent).toContain('ІНЦИДЕНТ ПРОВАЛЕНО ✗ — довіра району −15');
    expect($('bresult').textContent).not.toContain('ГЕНЕРАТОР ВТРИМАНО');
    expect($('bresult').textContent).not.toContain('Премія+');
    closeBattle();
    expect(inc()).toBe('');
    expect(fresh()).toContain('Інцидент у «Шпилі» провалено ✗');
    expect(fresh()).not.toContain('Премія за інцидент');
    expect($('money').textContent).toBe(money);
  });

  // п30.4 (ADR-0249; рішення власника «Перед боєм»): нагорода «трофеї» — та сама перемога без премії, трофеї бою ×2
  it('сід 42: «▶ Трофеї ×2» — перемога без премії, у журналі премії немає', async () => {
    startParty('42');
    for (let i = 0; i < 6 && !$('clock').textContent!.startsWith('Д2'); i++) btn('btn-event').click();
    btn('btn-incident-incident1-trophy').click();
    deploy();
    const money = $('money').textContent;
    await runAutoBattle();
    expect($('bresult').textContent).toContain('ТЕХНОМАНТА ВИВЕДЕНО ✓');
    expect($('bresult').textContent).toContain('Преміянемає');
    closeBattle();
    expect($('log').textContent).toContain('Інцидент у «Порт» розв’язано ✓');
    expect($('log').textContent).toContain('⚑ Трофеї: демон +2, гончак +2'); // трофеї бою ×2
    expect($('money').textContent).toBe(money);
  });
});

// п24.3 (ADR-0202): масштаб поля пальцем — щипок, вибір карткою (боєць у полі зору), тап-тап у збільшеному
// полі (клітинка — з урахуванням виду), подвійний тап у клітинку з прев'ю ходу — хід, «Усе поле».
// Події дотику в jsdom — Event з полями touches / changedTouches; кліків за дотиком jsdom не дає — клік шлемо окремо.
describeScenario('п24.3: масштаб поля пальцем', (step) => {
  const touch = (type: string, pts: [number, number][], changed: [number, number][] = pts): Event => {
    const ev = new Event(type, { cancelable: true });
    const list = (a: [number, number][]): unknown => a.map(([x, y], i) => ({ identifier: i, clientX: x, clientY: y }));
    Object.defineProperty(ev, 'touches', { value: list(pts) });
    Object.defineProperty(ev, 'changedTouches', { value: list(changed) });
    $('battle').dispatchEvent(ev);
    return ev;
  };
  // вид останнього кадру — з журналу операцій канви: translate(-ox,-oy), потім scale(s,s)
  const lastView = (): { s: number; ox: number; oy: number } => {
    const i = canvasOps.map((o) => o.startsWith('scale(')).lastIndexOf(true);
    const [s] = canvasOps[i].slice(6, -1).split(',').map(Number);
    const [tx, ty] = canvasOps[i - 1].slice(10, -1).split(',').map(Number);
    return { s, ox: 0 - tx, oy: 0 - ty };
  };
  // точка вікна центру клітинки (x, y) за видом (канва в тестах — 1:1 від (0, 0))
  const at = (x: number, y: number): [number, number] => {
    const v = lastView();
    return [(x * 48 + 24) * v.s - v.ox, (y * 48 + 24) * v.s - v.oy];
  };
  const click = ([cx, cy]: [number, number]): void => {
    $('battle').dispatchEvent(new MouseEvent('click', { clientX: cx, clientY: cy }));
  };

  // п26.4 (ADR-0216): сід 8, як у П6.14 (у «Нетрях» сіду 33 демон (16, 2) у темряві)
  step('підготовка: сід 8, бій; без масштабу «Усе поле» сховано, канва без класу zoomed', () => {
    startParty('8');
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect(btn('bfit').hidden).toBe(true);
    expect($('battle').classList.contains('zoomed')).toBe(false);
    expect(lastView()).toEqual({ s: 1, ox: 0, oy: 0 });
  });

  step('щипок двома пальцями — ×2 навколо середини пальців, «Усе поле» видно, жест без кліку', () => {
    touch('touchstart', [
      [700, 700],
      [740, 700],
    ]);
    touch('touchmove', [
      [680, 700],
      [760, 700],
    ]);
    const end = touch('touchend', [], [[680, 700]]);
    expect(end.defaultPrevented).toBe(true);
    expect(lastView()).toEqual({ s: 2, ox: 720, oy: 700 });
    expect(btn('bfit').hidden).toBe(false);
    expect($('battle').classList.contains('zoomed')).toBe(true);
  });

  step('картка бійця у збільшеному полі — боєць (3, 2) у полі зору', () => {
    const card = document.querySelector<HTMLElement>('#bsquad .sq-card')!;
    card.click();
    const v = lastView();
    const [cx, cy] = at(3, 2);
    expect(v.s).toBe(2);
    expect(cx).toBeGreaterThan(0);
    expect(cy).toBeGreaterThan(0);
    expect(cx).toBeLessThan(960);
    expect(cy).toBeLessThan(960);
    expect(unitLabel()).not.toBe('не вибраний');
  });

  step('тап-тап у збільшеному полі: вибір (3, 2), прев’ю (4, 2), подвійний тап у клітинку прев’ю — хід, камера за бійцем', () => {
    click(at(3, 2));
    const p = at(4, 2);
    click(p); // перший тап — прев'ю шляху
    expect(unitLabel()).toContain('AP 10/10');
    const before = lastView();
    touch('touchstart', [p]);
    touch('touchend', [], [p]);
    touch('touchstart', [p]);
    const second = touch('touchend', [], [p]);
    expect(second.defaultPrevented).toBe(false); // клітинка з прев'ю — клік (хід), а не масштаб
    click(p);
    expect(unitLabel()).toContain('AP 9/10');
    // п41.5 (ADR-0279, UX 2; 235 (д)): (4, 2) ближче 2 клітинок до верхнього краю виду — камера йде вгору,
    // мінімально: центр клітинки 120 px світу · 2 − запас 96 · 2 = 48; по горизонталі — у межах, вид той самий
    expect(lastView()).toEqual({ ...before, oy: 48 });
    expect(before.oy).toBeGreaterThan(48);
  });

  step('«Усе поле» — масштаб 1, кнопку сховано', () => {
    btn('bfit').click();
    expect(lastView()).toEqual({ s: 1, ox: 0, oy: 0 });
    expect(btn('bfit').hidden).toBe(true);
    expect($('battle').classList.contains('zoomed')).toBe(false);
  });

  step('подвійний тап поза зоною ходу (10, 8): перший тап — червоне прев’ю, другий — масштаб ×2,5 без кліку', () => {
    const p = at(10, 8);
    click(p); // браузер дає клік першого тапу
    expect($('binfo').textContent).toMatch(/^Не вистачає AP/);
    touch('touchstart', [p]);
    touch('touchend', [], [p]);
    touch('touchstart', [p]);
    const second = touch('touchend', [], [p]);
    expect(second.defaultPrevented).toBe(true); // ходу не буде — подвійний тап масштабує (аудит PR #567)
    expect(lastView().s).toBe(2.5);
    btn('bfit').click();
    expect(lastView()).toEqual({ s: 1, ox: 0, oy: 0 });
  });

  step('меню на ворогові: демон поза видимою частиною — меню закрито, наступний тап — не на закриття', () => {
    // jsdom не має розкладки: показ канви 1:1 (960 CSS px) — на час кроку
    const cv = $('battle');
    Object.defineProperty(cv, 'clientWidth', { value: 960, configurable: true });
    Object.defineProperty(cv, 'clientHeight', { value: 960, configurable: true });
    click(at(16, 2)); // демон (16, 2) без зведеного режиму — меню на ворогові
    expect($('benemy').classList.contains('hidden')).toBe(false);
    touch('touchstart', [
      [80, 100],
      [120, 100],
    ]);
    touch('touchmove', [
      [60, 100],
      [140, 100],
    ]);
    touch('touchend', [], [[60, 100]]);
    expect(lastView()).toEqual({ s: 2, ox: 100, oy: 100 });
    expect($('benemy').classList.contains('hidden')).toBe(true);
    // меню закрито, а не лише сховано (аудит PR #567): тап у порожню клітинку (9, 2) одразу дає прев'ю шляху
    click(at(9, 2));
    expect($('binfo').textContent).toMatch(/^Шлях: \d+ AP/);
    btn('bfit').click();
    expect($('benemy').classList.contains('hidden')).toBe(true);
    delete (cv as unknown as Record<string, unknown>).clientWidth;
    delete (cv as unknown as Record<string, unknown>).clientHeight;
  });
});

// п24.4 (ADR-0203, ADR-0200 п. 13; EARS 5 Фази 24): смуга вкладок геосцени на дотику в складі сторінки. Медіазапит
// смуги (`(pointer: coarse) and (max-width: 1100px)`) підмінено «збігся»: після старту партії — компоновка вкладок,
// «Наступний крок» у шапці; клік по ньому відкриває вкладку смуги, де кнопка дії (рішення власника «А. Сенсорна сітка
// на «Мапі»»); лічильник дій — на «Мапі», той самий, що на «Вузлі» колонки; у бою смуги немає.
describe('п24.4: смуга вкладок геосцени на дотику — у складі сторінки', { shuffle: false }, () => {
  beforeAll(async () => {
    const geo = { matches: true, media: '(pointer: coarse) and (max-width: 1100px)', addEventListener: () => undefined };
    vi.stubGlobal('matchMedia', (q: string) => (q === geo.media ? geo : { matches: false, media: q, addEventListener: () => undefined }));
    try {
      await mountPage();
    } finally {
      vi.stubGlobal('matchMedia', undefined); // Т.149: не unstubAllGlobals — він знімає й стаб rAF П6.16
    }
  });
  it('стартовий екран — без компоновки; партія — клас geo-tabbed, «Наступний крок» у шапці, вкладка «Мапа»', () => {
    expect(document.body.classList.contains('geo-tabbed')).toBe(false);
    expect($('next-step').parentElement!.id).toBe('geo-head');
    startParty();
    expect(document.body.classList.contains('geo-tabbed')).toBe(true);
    expect($('next-step').parentElement!.id).toBe('next-step-slot');
    expect(document.body.dataset.geoTab).toBe('map');
    expect([...$('geo-tabs').querySelectorAll('button')].map((b) => b.querySelector('span:not(.tab-badge)')!.textContent)).toEqual([
      'Мапа',
      'Загін',
      'Вузол',
    ]);
    // п28.3 (ADR-0230), Т.575 (ADR-0309 п. 1): журнал — значок у шапці з числом нових (запис «Нова партія»);
    // вікно журналу (прочитано), тап по вкладці — назад і журнал згорнуто
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect($('next-step-slot').querySelector('#log-badge')).toBeNull();
    expect($('btn-log-count').textContent).toBe('1');
    btn('btn-log').click();
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect($('btn-log-count').classList.contains('hidden')).toBe(true);
    $('geo-tab-squad').click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.body.dataset.geoTab).toBe('squad');
    $('geo-tab-map').click();
  });
  it('ADR-0364 п. 11–12: «Наступний крок» до «Ремонту» №2 — «Вузол» і картка №2; «Док» вибору не міняє; число дій — і на вкладці', () => {
    btn('btn-save-1').click();
    const base = localStorage.getItem('rubezh.save.1')!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const save = JSON.parse(base) as { state: Record<string, any> };
    const f = save.state.intercept.fighters[0];
    save.state.intercept.fighters = [f, { ...f, id: 2, region: 'east', hp: 1 }];
    save.state.econ.money = 10_000;
    const load = (): void => {
      localStorage.setItem('rubezh.save.1', JSON.stringify(save));
      btn('btn-load-1').click();
    };
    const off = (): boolean[] => [...document.querySelectorAll('.fighter-card')].map((c) => c.classList.contains('fc-off'));
    const badge = (): Element | null => $('geo-tab-base').querySelector('.tab-badge');
    load();
    expect([document.body.dataset.geoTab, off(), badge()]).toEqual(['map', [false, true], null]);
    btn('next-step').click();
    expect([document.body.dataset.geoTab, off(), document.activeElement?.id]).toEqual(['base', [true, false], 'btn-repair-2']);
    // ADR-0365 п. 11: картка приміщення, що ховає «Ангар» (jsdom: без прямокутників), закривається до переходу; де «Ангар»
    // під нею видно (iPad), — лишається
    const card = (): boolean => !$('bv-card').classList.contains('hidden');
    for (const seen of [false, true]) {
      const rects = vi.spyOn($('hangar-panel'), 'getClientRects').mockReturnValue((seen ? [{}] : []) as unknown as DOMRectList);
      btn('bv-place-1').click();
      expect(card()).toBe(true);
      $('geo-tab-map').click();
      btn('next-step').click();
      expect([document.body.dataset.geoTab, card(), document.activeElement?.id]).toEqual(['base', seen, 'btn-repair-2']);
      rects.mockRestore();
    }
    btn('bv-close').click();
    btn('bv-dock').click();
    expect([document.body.dataset.geoTab, off()]).toEqual(['base', [true, false]]);
    save.state.workshop.store['gun-module'] = 1;
    load();
    expect(off(), 'завантажений сейв — обрана перша').toEqual([false, true]);
    expect([badge()!.textContent, $('hangar-pending').textContent]).toEqual(['2', '2']);
    expect([badge()!.getAttribute('aria-label'), btn('geo-tab-base').title]).toEqual(Array(2).fill('Чекають дії: 2'));
    localStorage.setItem('rubezh.save.1', base);
    btn('btn-load-1').click();
    $('geo-tab-map').click();
  });
  it('число «Загону» — те саме, що на «Спорядити» ростера (ADR-0362 EARS 5); видав — числа немає, «Повернути» — знову є', () => {
    btn('btn-save-1').click();
    const base = localStorage.getItem('rubezh.save.1')!;
    const save = JSON.parse(base) as { state: { workshop: { store: Record<string, number> } } };
    Object.assign(save.state.workshop.store, { medkit: 2, armor: 3 }); // важкої броні кнопка не дає — число її не рахує
    localStorage.setItem('rubezh.save.1', JSON.stringify(save));
    btn('btn-load-1').click();
    const badge = (): string | undefined => $('geo-tab-squad').querySelector('.tab-badge')?.textContent ?? undefined;
    expect([badge(), btn('btn-gear-all').textContent]).toEqual(['2', '2']);
    btn('btn-gear-all').click();
    expect([badge(), btn('btn-gear-all').getAttribute('aria-label')]).toEqual([undefined, 'Повернути, як було: 2']);
    btn('btn-gear-all').click();
    expect([badge(), btn('btn-gear-all').textContent]).toEqual(['2', '2']);
    // ADR-0374 п. 11: заміна на краще — теж у числі обох
    const better = JSON.parse(base) as {
      state: { roster: { soldiers: { id: string }[] }; workshop: Record<string, unknown>; campaign: object };
    };
    better.state.workshop.equipped = {
      [better.state.roster.soldiers[0]!.id]: { armor: false, optics: false, medkit: false, grenade: false, weapon: 'mg' },
    };
    better.state.workshop.modded = { mg: { mag: 1 } };
    localStorage.setItem('rubezh.save.1', JSON.stringify(better));
    btn('btn-load-1').click();
    expect([badge(), btn('btn-gear-all').textContent, document.querySelectorAll('#roster .s-better').length]).toEqual(['1', '1', 1]);
    const profile = 'btn-profile-' + better.state.roster.soldiers[0]!.id;
    const marks = (): number => {
      btn(profile).click();
      const n = document.querySelectorAll('#profile-dialog .better').length;
      btn('btn-profile-close').click();
      return n + document.querySelectorAll('#roster .better').length;
    };
    expect(marks()).toBe(3); // профіль, бюст сітки й картка
    Object.assign(better.state.campaign, { status: 'поразка', threat: 100, defeatDay: 1 }); // EARS 13: партію завершено — позначок і числа немає
    localStorage.setItem('rubezh.save.1', JSON.stringify(better));
    btn('btn-load-1').click();
    expect([badge(), marks()]).toEqual([undefined, 0]);
    localStorage.setItem('rubezh.save.1', base);
    btn('btn-load-1').click();
  });
  it('«Наступний крок» — вкладка смуги з кнопкою дії; лічильник дій — на «Мапі»; бій — без смуги', () => {
    const step = btn('next-step');
    $('geo-tab-squad').click();
    step.click(); // п27.3 (245 (в)): «найміть техноманта» — картка «Лабораторії» на вкладці «Вузол»
    expect(document.activeElement?.id).toBe('btn-hire-scientist');
    expect(document.body.dataset.geoTab).toBe('base');
    btn('btn-event').click(); // зонд у повітрі
    step.click();
    expect(document.body.dataset.geoTab).toBe('map'); // «Перехопити» — в «Операціях» на «Мапі» (п28.2)
    expect((document.activeElement as HTMLElement).classList.contains('intercept')).toBe(true);
    expect($('geo-tab-map').querySelector('.tab-badge')!.textContent).toBe('1'); // nodeActions: один зонд у повітрі
    btn('btn-event').click(); // приземлився
    btn('btn-log').click(); // п28.3, Т.575: «Наступний крок» з вікна журналу — журнал згорнуто, «Мапа»
    step.click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.body.dataset.geoTab).toBe('map');
    expect((document.activeElement as HTMLElement).classList.contains('mission')).toBe(true);
    expect($('next-step').textContent).toMatch(/вікно \d+(,\d)? год\)$/); // 231 (в): кома, не крапка
    $('geo-tab-map').click();
    document.querySelector<HTMLButtonElement>('#ops button.mission')!.click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(document.body.classList.contains('geo-tabbed')).toBe(false); // у бою смуги немає (ADR-0200 п. 13)
    expect($('next-step').parentElement!.id).toBe('geo-head');
  });
});

// Т.269 (кандидат 255 (г), з аудиту PR #587; ADR-0219): лічильник значка журналу оновлює й новий запис без renderAll —
// підключення Journal.onAdd → LogBadge.sync у main.ts. п28.2: значок — поза смугою вкладок за будь-якого вказівника (jsdom —
// без смуги). Обидва записи тесту йдуть після останнього renderAll: «Нова партія» (startNewParty — renderAll, потім запис)
// і «Збережено: слот 1.» (сейв оновлює лише вікно «Збереження»); без onAdd лічильник схований чи старий до наступного
// renderAll (перевірено: з прибраним onAdd тест червоний на першому твердженні про лічильник).
describe('Т.269, Т.575: число нових на значку журналу — новий запис без renderAll (onAdd у main.ts)', { shuffle: false }, () => {
  beforeAll(async () => {
    await mountPage();
  });
  it('«Нова партія» і сейв «Збережено: слот 1.» — число на значку журналу одразу, без renderAll', () => {
    startParty();
    expect(document.body.classList.contains('log-badged')).toBe(true);
    const count = $('btn-log-count'); // Т.575 (ADR-0309 п. 1): у куті значка журналу (п39.3 — на пункті «Меню»)
    expect(count.classList.contains('hidden')).toBe(false); // запис «Нова партія» — новий
    const before = Number(count.textContent);
    btn('btn-save-1').click();
    expect($('journal').textContent).toContain('Збережено: слот 1.');
    expect(count.textContent).toBe(String(before + 1));
  });
});

// п24.5 (ADR-0204; рішення власника «А. Коротко», «Зрозуміло», «Дев'ять, як на аркуші»): картки навчання на сторінці —
// подія → картка, «Зрозуміло», вихід без «Незбережених змін» (224 (б)), тумблер «Навчання», «Сценарії» без карток
describeScenario('п24.5: картки навчання — геосцена, бій, тумблер, контрольна точка', (step) => {
  const tut = (): string | null => ($('tut-card').classList.contains('hidden') ? null : ($('tut-card').dataset.tut ?? null));
  const saved = (): Record<string, unknown> =>
    (JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { hints: Record<string, unknown> } }).state.hints;

  step('виявлений зонд — картка «Зонд» з підсвіткою «Операцій»; «Зрозуміло» закриває; вихід — без підтвердження', () => {
    startParty('42');
    // п41.3 (ADR-0279): старт партії — порада Яреми 4 («Лабораторія» порожня) з портретом Куратора; зонда ще не видно,
    // «Кузня» поза вікном у jsdom
    expect(tut()).toBe('tut-adv-lab');
    expect($('tut-title').textContent).toBe('Порада');
    expect($('tut-text').textContent).toBe('Протоколи ведуть до Брами. Найміть техноманта в «Лабораторії» (10 кр. за добу).');
    expect(document.querySelector('#tut-card .story-face')).not.toBeNull();
    expect($('tut-count').textContent).toBe('Навчання · 1 з 15'); // з мишею «Масштабу» немає
    btn('btn-tut-ok').click();
    expect(tut()).toBeNull();
    for (let i = 0; i < 200 && tut() === null; i++) btn('btn-tick').click();
    expect(tut()).toBe('tut-geo');
    expect($('tut-title').textContent).toBe('Зонд');
    expect($('tut-text').textContent).toBe(
      'Рядок зонда — в «Операціях»: поки летить — «✦ Перехопити», після посадки — «▶ Запустити місію».'
    );
    expect($('tut-count').textContent).toBe('Навчання · 2 з 15'); // п41.3: лише пройдені картки — «Порада» і «Зонд»
    expect($('ops-panel').classList.contains('tut-hl')).toBe(true); // п28.2: панель «Операції»
    btn('btn-tut-ok').click();
    // п41.3 (ADR-0279): за «Зондом» («де кнопки») — порада 1 («чому»), та сама підсвітка «Операцій»
    expect(tut()).toBe('tut-adv-probe');
    expect($('tut-count').textContent).toBe('Навчання · 3 з 15');
    expect($('ops-panel').classList.contains('tut-hl')).toBe(true);
    btn('btn-tut-ok').click();
    expect(tut()).toBeNull();
    expect(document.querySelector('.tut-hl')).toBeNull();
    btn('btn-save-1').click();
    expect(saved()['tut-geo']).toBe(true); // показано — у сейві
    expect(saved()['tut-select']).toBeUndefined(); // ще не показано — ключа немає
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(true);
  });

  step('224 (б): сейв без ключа навчання — «Продовжити» показує «Зонд», вихід без «Незбережених змін»', () => {
    const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { hints: Record<string, unknown> } };
    delete raw.state.hints['tut-geo']; // сейв v6 до п24.5 — ключів навчання немає
    localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
    btn('btn-start-continue').click();
    expect(tut()).toBe('tut-geo'); // перший показ — на рендері після завантаження
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(true); // показ картки партію не «бруднить»
  });

  step('старт першого бою — «Вибір бійця» з підсвіткою смуги загону', () => {
    btn('btn-del-1').click();
    startParty('42');
    for (let i = 0; i < 200 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
    btn('btn-save-1').click(); // контрольна точка — до бою
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect(tut()).toBe('tut-select'); // старт першого бою
    expect($('bsquad').classList.contains('tut-hl')).toBe(true);
    expect($('tut-text').textContent).toBe('Бій почався. Виберіть бійця — клік по ньому на полі або по картці загону.');
  });

  step('вибір бійця закриває «Вибір бійця» і показує «Хід»; «Пропустити навчання» — усі ключі показано', () => {
    (document.querySelector('#bsquad .sq-card') as HTMLButtonElement).click();
    expect(tut()).toBe('tut-move');
    expect($('tut-text').textContent).toBe('Клік по клітинці — шлях і ціна в AP; повторний клік — хід.');
    btn('btn-tut-skip').click();
    expect(tut()).toBeNull();
    btn('btn-end').click(); // хід демонів і далі — карток більше немає
    expect(tut()).toBeNull();
  });

  step('тумблер «Навчання»: вимкнено — у новій партії карток немає; стан — у localStorage поза сейвом', () => {
    btn('btn-menu').click();
    btn('btn-menu-settings').click();
    expect(btn('settings-tutorial').getAttribute('aria-checked')).toBe('true');
    btn('settings-tutorial').click();
    expect(btn('settings-tutorial').getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem('rubezh.settings.tutorial')).toBe('off');
    btn('settings-close').click();
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    startParty('42');
    for (let i = 0; i < 40; i++) btn('btn-tick').click();
    expect(tut()).toBeNull();
    btn('btn-menu').click();
    btn('btn-menu-settings').click();
    btn('settings-tutorial').click(); // назад — увімкнено для решти блоків
    btn('settings-close').click();
    expect(localStorage.getItem('rubezh.settings.tutorial')).toBe('on');
  });

  step('«Сценарії»: усі ключі навчання показано, карток немає, вихід — без підтвердження', () => {
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    btn('btn-start-scenarios').click();
    (document.querySelector('[data-scenario="gate"]') as HTMLButtonElement).click();
    expect(tut()).toBeNull();
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(true);
  });
});

// п27.3 (ADR-0222; EARS 4 ADR-0220): сюжетна картка на сторінці — нова партія відкривається карткою старту; поки
// картка в черзі, час стоїть («Стоїть (Рекомендовано)»); «Далі» знімає її; вибір застосовує кредити, загрозу й
// довіру тим самим ходом (ризик ADR-0221: ядро рахує загрозу наступним campaignTick). Ключ «off» — знято на блок.
describe('п27.3: сюжетна картка на сторінці', () => {
  // Т.287 (269 (г)): свіжа сторінка — блок не бере стан попереднього (банер бою, вікно ролі старої партії);
  // ключ знято до mountPage: очищення сховища ключ «off» зберігає
  beforeAll(async () => {
    localStorage.removeItem(STORY_KEY);
    await mountPage();
  });
  afterAll(() => localStorage.setItem(STORY_KEY, 'off'));
  const card = (): HTMLElement => $('story-card');

  it('нова партія — картка старту Куратора; час стоїть, клавіші не діють; «Далі» — час іде', () => {
    startParty();
    expect(card().classList.contains('hidden')).toBe(false);
    expect(card().dataset.card).toBe('start');
    expect($('story-title').textContent).toBe('Ярема');
    expect(card().querySelector('.meta')!.textContent).toBe('Куратор «Рубежу»');
    expect(card().querySelector('[data-speaker="0"]')).not.toBeNull();
    expect(document.activeElement?.id).toBe('story-title');
    const before = $('clock').textContent;
    btn('btn-event').click();
    btn('btn-day').click();
    btn('btn-tick').click();
    for (const [code, k] of [
      ['KeyD', 'd'],
      ['KeyT', 't'],
      ['Space', ' '],
    ])
      document.dispatchEvent(new KeyboardEvent('keydown', { code, key: k, bubbles: true, cancelable: true }));
    expect($('clock').textContent).toBe(before);
    // аудит PR #591: Tab не виводить фокус з картки (пастка фокусу, як у вікні ролі)
    for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(card().contains(document.activeElement)).toBe(true);
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    expect(card().classList.contains('hidden')).toBe(true);
    // аудит PR #591: «Далі» на картці старту партію не «бруднить» — вихід без питання про незбережені зміни
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    expect($('exit-confirm').classList.contains('hidden')).toBe(true);
    expect($('start-screen').classList.contains('hidden')).toBe(false);
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    btn('btn-tick').click();
    expect($('clock').textContent).not.toBe(before);
  });

  it('тригер бою — після бою без тіку часу (аудит PR #591): перша перемога чи втрата одразу на геосцені', async () => {
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click(); // старт
    btn('btn-event').click(); // зонд у повітрі — «Перший зонд»
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    for (let i = 0; i < 6 && document.querySelector('button.mission') === null; i++) btn('btn-event').click();
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    deploy();
    await runAutoBattle();
    const clock = $('clock').textContent;
    closeBattle();
    expect($('clock').textContent).toBe(clock);
    expect(['first-win', 'first-death', 'first-rank']).toContain(card().dataset.card);
    expect(card().classList.contains('hidden')).toBe(false);
  });

  // ADR-0358 п. 15, 16 (EARS 9, 10): віха «Перед Брамою» — перемога, двоє загиблих; один з уцілілих — за крок до «Ветерана»
  // Бій Брами «Авто» під покриттям — 3–5 с (перший випадок на CI 4,6, а 25.12 — понад 5,03): типових 5 с замало, і тест
  // червонив main. 30 с — запас на повільний раннер.
  it.for([
    [true, true],
    [false, true],
    [false, false],
  ])(
    "вікна після бою: картки пам'яті → підвищення → сюжетна → екран перемоги (сюжетні картки: %s, підвищення: %s)",
    { timeout: 30_000 },
    async ([on, promo], { signal, onTestFinished }) => {
      // прибирання — тут, не в finally: тіло після тайм-ауту доходить до finally вже під час наступного тесту
      onTestFinished(() => {
        vi.useRealTimers();
        localStorage.removeItem(STORY_KEY);
      });
      if (!$('help-screen').classList.contains('hidden')) btn('btn-help-close').click(); // перший на сторінці — «Як грати» спиняє «Авто»
      const shown = (): string[] =>
        ['profile-dialog', 'role-dialog', 'story-card', 'campaign-victory'].filter((id) => !$(id).classList.contains('hidden'));
      const esc = (repeat = false): boolean =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, repeat }));
      btn('btn-menu').click();
      btn('btn-menu-exit').click();
      if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
      if (!on) localStorage.setItem(STORY_KEY, 'off');
      btn('btn-start-scenarios').click();
      document.querySelector<HTMLButtonElement>('[data-scenario="gate"]')!.click();
      saveEdit((st) => {
        st.geo.minute += 10; // п83.5: у саму мить віхи бій Брами з пастками коштує загонові одного бійця; за 10 хв — двох
        if (!promo) return;
        const careers = (st.roster as unknown as { careers: Record<string, { xp: number; branches?: { veteran?: string } }> }).careers;
        const c = Object.values(careers).find((x) => x.branches?.veteran !== undefined)!;
        c.xp = 8;
        delete c.branches!.veteran;
      });
      btn('btn-gate').click();
      deploy();
      await runAutoBattle(signal);
      expect($('bresult').textContent).toContain('ПЕРЕМОГА');
      expect(shown(), 'екран перемоги чекає під вікном результату').toEqual([]);
      const lost = [...document.querySelectorAll('#bresult .lose.r-sr')].map((e) => e.textContent!.replace('✝ ', ''));
      expect(lost.length, 'загиблих').toBeGreaterThanOrEqual(2);
      const clock = $('clock').textContent;
      btn('btn-close').click();
      for (const [i, line] of lost.entries()) {
        expect(shown()).toEqual(['profile-dialog']);
        expect($('profile-dialog').querySelector('.pf-bio')!.textContent).toBe(line);
        esc(true); // утриманий Esc картки не гортає
        expect($('profile-dialog').querySelector('.pf-bio')!.textContent).toBe(line);
        if (i === 0) esc();
        else btn('btn-profile-close').click();
      }
      if (promo) expect(shown(), 'підвищення — після карток').toEqual(['role-dialog']);
      for (let i = 0; i < 12 && shown()[0] === 'role-dialog'; i++) $('role-dialog').querySelector<HTMLButtonElement>('.role-pick')!.click();
      const cards: string[] = [];
      for (let i = 0; i < 12 && shown()[0] === 'story-card'; i++) {
        expect(shown()).toEqual(['story-card']);
        cards.push(card().dataset.card!);
        card().querySelector<HTMLButtonElement>('.story-pick')!.click();
      }
      if (on) expect(cards).toEqual(['victory']);
      else expect(cards).toEqual([]);
      expect(shown()).toEqual(['campaign-victory']);
      expect($('clock').textContent).toBe(clock);
      btn('btn-continue').click();
      expect(shown().filter((id) => id !== 'story-card')).toEqual([]);
    }
  );

  it('без загиблих: подвійний тап по «Повернутись» не обирає роль у вікні під ним', () => {
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    localStorage.setItem(STORY_KEY, 'off');
    try {
      startParty();
      for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) btn('btn-tick').click();
      saveEdit((st) => {
        for (const c of Object.values((st.roster as unknown as { careers: Record<string, { xp: number }> }).careers)) c.xp = 1; // місія — і «Боєць»
      });
      document.querySelector<HTMLButtonElement>('button.mission')!.click();
      deploy();
      document.querySelectorAll<HTMLButtonElement>('#bsquad .sq-card').forEach((_, i) => {
        document.querySelectorAll<HTMLButtonElement>('#bsquad .sq-card')[i]!.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true }));
      });
      btn('btn-evac-yes').click();
      const tap = (el: Element): boolean =>
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 200, clientY: 460 }));
      tap($('btn-close'));
      expect($('role-dialog').classList.contains('hidden')).toBe(false);
      const title = $('role-dialog-title').textContent;
      tap($('role-dialog').querySelector('.role-pick')!);
      expect($('role-dialog-title').textContent, 'другий тап ролі не обрав').toBe(title);
      $('role-dialog').querySelector<HTMLButtonElement>('.role-pick')!.click();
      expect($('role-dialog-title')?.textContent ?? '', 'звичайний вибір працює').not.toBe(title);
      for (let i = 0; i < 9 && !$('role-dialog').classList.contains('hidden'); i++)
        $('role-dialog').querySelector<HTMLButtonElement>('.role-pick')!.click();
    } finally {
      localStorage.removeItem(STORY_KEY);
    }
  });

  it("перша втрата кампанії (ADR-0358 п. 16): і картка пам'яті, і чинна сюжетна картка про того самого бійця", async () => {
    btn('btn-menu').click();
    btn('btn-menu-exit').click();
    if (!$('exit-confirm').classList.contains('hidden')) btn('btn-exit-yes').click();
    startParty('3'); // сід 3: перший бій — перемога з двома загиблими
    const read = (): void => {
      for (let i = 0; i < 6 && !card().classList.contains('hidden'); i++) card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    };
    read();
    for (let i = 0; i < 1500 && document.querySelector('button.mission') === null; i++) {
      btn('btn-tick').click();
      read();
    }
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    deploy();
    await runAutoBattle();
    const lost = document.querySelectorAll('#bresult .lose.r-sr').length;
    btn('btn-close').click();
    const mourned: string[] = [];
    for (let i = 0; i < 12 && !$('profile-dialog').classList.contains('hidden'); i++) {
      mourned.push(/«(.+)»/.exec($('profile-title').textContent)![1]!);
      btn('btn-profile-close').click();
    }
    expect(mourned.length).toBe(lost);
    expect(lost).toBeGreaterThan(0);
    for (let i = 0; i < 12 && !$('role-dialog').classList.contains('hidden'); i++)
      $('role-dialog').querySelector<HTMLButtonElement>('.role-pick')!.click();
    const cards = new Map<string, string>();
    for (let i = 0; i < 6 && !card().classList.contains('hidden'); i++) {
      cards.set(card().dataset.card!, card().textContent);
      card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    }
    expect(mourned.filter((x) => cards.get('first-death')?.includes(x))).toHaveLength(1);
  });

  it('аудит PR #603: «Грати знов» поверх банера бою з підвищенням — вікна ролі старої партії немає, картка старту нової', async () => {
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click(); // старт
    saveEdit((st) => {
      for (const c of Object.values((st.roster as unknown as { careers: Record<string, { xp: number }> }).careers)) c.xp = 1;
    });
    btn('btn-event').click(); // зонд у повітрі — «Перший зонд»
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    for (let i = 0; i < 6 && document.querySelector('button.mission') === null; i++) btn('btn-event').click();
    document.querySelector<HTMLButtonElement>('button.mission')!.click();
    deploy();
    await runAutoBattle();
    expect(document.getElementById('btn-close'), 'бій скінчився банером').not.toBeNull();
    // передумова (аудит третього коміту): у старій партії є підвищений до «Боєць» — без неї тест порожній
    expect($('log').textContent).toContain('▲ Підвищення: «');
    btn('btn-play-again').click(); // той самий обробник, що на екрані перемоги Брами чи «Серця» поверх банера
    expect($('role-dialog').classList.contains('hidden')).toBe(true);
    expect(card().dataset.card).toBe('start');
    expect(card().classList.contains('hidden')).toBe(false);
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
  });

  it('«почніть протокол» — фокус на «Дослідити» першого протоколу, не на «Покращити» (аудит PR #591)', () => {
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    saveEdit((st) => {
      const r = st.research as unknown as { scientists: object[]; completed: string[] };
      r.scientists.push({ id: 'в1', name: 'Зінаїда', spec: 'researcher', done: 0 });
      r.completed.push('lab-extension');
      st.econ.money = 3000;
    });
    expect($('next-step').textContent).toBe('Наступний крок: почніть протокол у «Лабораторії»');
    btn('next-step').click();
    expect($('bv-card').dataset.room).toBe('lab');
    expect(document.activeElement?.id.startsWith('btn-start-')).toBe(true);
  });

  it('вибір: кредити одразу, загроза — тим самим ходом; рядок журналу кредитів', () => {
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click(); // старт
    saveEdit((st) => {
      st.campaign.threat = 10;
      st.story.seen.push('gate-bearing');
      st.story.queue = [{ card: 'gate-bearing', choice: true }];
    });
    expect(card().dataset.card).toBe('gate-bearing');
    expect($('story-title').textContent).toBe('Зоряна');
    const picks = card().querySelectorAll<HTMLButtonElement>('.story-pick');
    expect([...picks].map((b) => b.textContent)).toEqual([
      'Екрани пеленгу: −100 кр, −3 загрози',
      'Продати пеленг Шпилям: +100 кр, +3 загрози',
    ]);
    const money = Number($('money').textContent);
    picks[1].click();
    expect(Number($('money').textContent)).toBe(money + 100);
    expect($('threat-num').textContent).toBe('13'); // без тіку часу
    expect($('log').textContent).toContain('Сюжетна картка: +100');
    expect(card().classList.contains('hidden')).toBe(true);
  });

  it('варіант з витратою без кредитів — вимкнений з причиною', () => {
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    saveEdit((st) => {
      st.econ.money = 50;
      st.story.seen.push('threat-40');
      st.story.queue = [{ card: 'threat-40', choice: true }];
    });
    const [pay, take] = card().querySelectorAll<HTMLButtonElement>('.story-pick');
    expect(pay.disabled).toBe(true);
    expect(card().querySelector('.btn-why')!.textContent).toBe('Бракує кредитів: потрібно 100 кр.');
    expect(take.disabled).toBe(false);
  });

  it('перший зонд — картка Куратора поверх картки навчання «Зонд»; навчання — після «Далі»', () => {
    startParty();
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    btn('btn-event').click(); // зонд у повітрі — картка «Перший зонд»; картка навчання «Зонд» — під нею
    expect(card().dataset.card).toBe('first-probe');
    expect($('story-title').textContent).toBe('Ярема');
    expect($('tut-card').classList.contains('hidden')).toBe(true);
    card().querySelector<HTMLButtonElement>('.story-pick')!.click();
    expect(card().classList.contains('hidden')).toBe(true);
    // п41.3 (ADR-0279): порада 4 з'явилась після стартової картки й чекала під «Першим зондом» — одна картка за раз
    expect($('tut-card').dataset.tut).toBe('tut-adv-lab');
    btn('btn-tut-ok').click();
    expect($('tut-card').dataset.tut).toBe('tut-geo'); // навчання — після сюжетної картки
    expect($('tut-card').classList.contains('hidden')).toBe(false);
  });
});

// Т.414 (ADR-0280; рішення власника «Як радиш» 09.12.2026): плашка зупинки часу, журнал вікном і клавіша L.
describePage('Т.414: плашка зупинки, журнал вікном, клавіша L', () => {
  const key = (code: string, init: KeyboardEventInit = {}, target: EventTarget = document): boolean => {
    const ev = new KeyboardEvent('keydown', { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  const modal = (): boolean => document.body.classList.contains('log-modal');
  const banner = (): HTMLElement => $('stop-banner');

  it('«До події» стає на виявленні зонда — плашка «Зупинка · Д1 09:30» з рядком журналу; «+1 тік» її ховає', () => {
    startParty();
    expect(banner().classList.contains('hidden')).toBe(true);
    btn('btn-event').click();
    expect(banner().classList.contains('hidden')).toBe(false);
    expect($('stop-banner-head').textContent).toBe('Зупинка · Д1 09:30');
    const lines = [...$('stop-banner-lines').querySelectorAll('li')].map((li) => li.textContent);
    expect(lines).toEqual(['Виявлено зонд Розриву №1']);
    expect([...$('log').querySelectorAll('li')].map((li) => li.textContent)).toContain(lines[0]); // той самий рядок, що в журналі
    btn('btn-tick').click();
    expect(banner().classList.contains('hidden')).toBe(true);
  });

  it('«Журнал (L)» на плашці — журнал вікном, плашка зникає; «✕» журналу закриває вікно', () => {
    startParty();
    btn('btn-event').click();
    btn('stop-banner-log').click();
    expect(banner().classList.contains('hidden')).toBe(true);
    expect(modal()).toBe(true);
    expect($('journal').classList.contains('expanded')).toBe(true);
    btn('btn-log-expand').click();
    expect(modal()).toBe(false);
  });

  it('«✕» плашки ховає її, фокус — на «До події»', () => {
    startParty();
    btn('btn-event').click();
    btn('stop-banner-close').focus();
    btn('stop-banner-close').click();
    expect(banner().classList.contains('hidden')).toBe(true);
    expect(document.activeElement?.id).toBe('btn-event');
  });

  it('аудит PR #790: плашку ховають завантаження партії і старт бою', () => {
    startParty();
    btn('btn-save-1').click();
    btn('btn-event').click();
    expect(banner().classList.contains('hidden')).toBe(false);
    btn('btn-load-1').click();
    expect(banner().classList.contains('hidden')).toBe(true);
    for (let i = 0; i < 20 && document.querySelector('button.mission') === null; i++) btn('btn-event').click();
    expect(document.querySelector('button.mission')).not.toBeNull();
    expect(banner().classList.contains('hidden')).toBe(false); // приземлення — зупинка «До події»
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    deploy();
    expect($('battle-panel').classList.contains('hidden')).toBe(false);
    expect(banner().classList.contains('hidden')).toBe(true);
  });

  it('аудит PR #790: вікно журналу — діалог для зчитувача; закрите — ні', () => {
    startParty();
    key('KeyL');
    expect([$('journal').getAttribute('role'), $('journal').getAttribute('aria-modal')]).toEqual(['dialog', 'true']);
    expect($('journal').getAttribute('aria-labelledby')).toBe('journal-title');
    key('KeyL');
    expect($('journal').getAttribute('role')).toBeNull();
  });

  it('L відкриває і закриває журнал; Esc і тап по тлу закривають; під вікном пробіл час не рухає', () => {
    startParty();
    expect(key('KeyL')).toBe(true);
    expect(modal()).toBe(true);
    const before = $('clock').textContent;
    expect(key('Space', { key: ' ' })).toBe(false);
    expect($('clock').textContent).toBe(before);
    expect(key('KeyD')).toBe(false); // «+1 доба» під вікном журналу не діє
    expect($('clock').textContent).toBe(before);
    expect(key('KeyL')).toBe(true);
    expect(modal()).toBe(false);
    key('KeyL');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(modal()).toBe(false);
    key('KeyL');
    $('log-backdrop').click();
    expect(modal()).toBe(false);
  });

  it('L з модифікатором, утримана чи з поля вводу журнал не відкриває; під вікном меню — теж', () => {
    startParty();
    expect(key('KeyL', { ctrlKey: true })).toBe(false);
    expect(key('KeyL', { repeat: true })).toBe(false);
    expect(key('KeyL', {}, $('new-game-seed'))).toBe(false);
    expect(modal()).toBe(false);
    btn('btn-menu').click();
    expect(key('KeyL')).toBe(false);
    expect(modal()).toBe(false);
    btn('btn-menu-close').click();
  });

  it('у «Операціях» без операцій — лише рядок, «До події» — одна, у шапці', () => {
    startParty();
    expect($('ops').textContent).toBe('Операцій немає — сенсорна сітка стежить за небом. Рухайте час.');
    expect(document.querySelectorAll('button').length).toBeGreaterThan(0);
    expect(
      [...document.querySelectorAll('button')]
        .filter((b) => /До події/.test((b.textContent ?? '') + (b.getAttribute('aria-label') ?? '')))
        .map((b) => b.id)
    ).toEqual(['btn-event']);
  });
});

// п55.7 (Т.532, ADR-0301 п. 1–2, EARS 2–3): перемикач мови — посилання на старті й розділ «Налаштувань»; перемикання
// без перезапуску партії, вибір — у сховищі поза сейвом; повернення до української — та сама розмітка байт у байт.
describePage('п55.7: перемикач мови', () => {
  afterAll(() => {
    localStorage.removeItem('rubezh.settings.lang');
  });

  it('старт: «English» → англійська й вибір у сховищі; «Українська» → та сама розмітка, що до перемикання', () => {
    if (!$('help-screen').classList.contains('hidden')) btn('btn-help-close').click();
    btn('btn-start-settings').click(); // стан кнопок вікна (aria-pressed) — з першим відкриттям, до знімка
    btn('settings-close').click();
    const before = document.body.innerHTML;
    // Т.575 (ADR-0309 п. 3): прапорці трьох мов, поточна — натиснута; назва мови її мовою — в aria-label
    expect(btn('btn-start-lang-en').getAttribute('aria-label')).toBe('English');
    expect(btn('btn-start-lang-uk').getAttribute('aria-pressed')).toBe('true');
    btn('btn-start-lang-uk').click(); // поточна мова — нічого
    expect(document.body.innerHTML).toBe(before);
    btn('btn-start-lang-en').click();
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('rubezh.settings.lang')).toBe('en');
    expect(btn('btn-start-new').textContent).toBe('New Game');
    expect(btn('btn-start-lang-en').getAttribute('aria-pressed')).toBe('true');
    expect(btn('btn-start-lang-uk').getAttribute('aria-pressed')).toBe('false');
    expect(btn('btn-start-lang-uk').getAttribute('aria-label')).toBe('Українська');
    expect(btn('btn-tick').getAttribute('aria-label')).toBe('+1 tick (30 min)');
    expect(btn('bfit').getAttribute('aria-label')).toBe('Whole Field');
    btn('btn-start-lang-uk').click();
    expect(document.documentElement.lang).toBe('uk');
    expect(localStorage.getItem('rubezh.settings.lang')).toBe('uk');
    expect(document.body.innerHTML).toBe(before);
  });

  it('партія: «English» у «Налаштуваннях» — шапка, плитки й «Як грати» англійською, стан партії той самий; назад — та сама шапка', () => {
    startParty();
    passDay();
    const clock = $('clock').textContent;
    const money = $('money').textContent;
    const top = $('topbar').innerHTML;
    btn('btn-menu').click();
    btn('btn-menu-settings').click();
    expect(btn('settings-lang-uk').getAttribute('aria-pressed')).toBe('true');
    const soundOn = btn('settings-sound').getAttribute('aria-checked');
    btn('settings-lang-en').click();
    expect(btn('settings-lang-en').getAttribute('aria-pressed')).toBe('true');
    // Т.603: назву тумблера переносить retext, стан (aria-checked) лишається
    expect(btn('settings-sound').textContent).toBe('Sound');
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe(soundOn);
    expect(btn('settings-close').textContent).toBe('Close');
    btn('settings-close').click();
    expect($('clock').textContent).toBe(clock.replace(/^Д/, 'D'));
    expect($('money').textContent).toBe(money);
    expect(btn('btn-day').getAttribute('aria-label')).toBe('+1 Day');
    expect(btn('btn-snap').getAttribute('aria-label')).toBe('Snap');
    expect($('btn-help-tab-basics').textContent).toBe('Basics');
    expect($('topbar').textContent).not.toMatch(/[Ѐ-ӿ]/);
    btn('btn-menu').click();
    btn('btn-menu-settings').click();
    btn('settings-lang-uk').click();
    btn('settings-close').click();
    expect($('topbar').innerHTML).toBe(top);
  });
});
