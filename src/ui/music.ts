// п27.5 (ADR-0220 п. 14, ADR-0224): музика «темний синтвейв» — секвенсор синтезом на тому самому контексті, що й
// звуки (ADR-0059): без аудіофайлів і залежностей (ADR-0012), суто відображення (ADR-0003) — стан гри не читає,
// лише сцену (старт, геосцена, бій). Шість тем (старт — 1, геосцена — 3, бій — 2; п28.5) — петлі по 16 тактів: мінор
// (удень геосцени — мажор), пульсуючий бас, арпеджіо з відлунням, теплі педи; у бою — швидший темп і ударні шумом. Ноти — константи, шум — буфер аудіо-модуля з фіксованим LCG
// (жодного Math.random). Гучність — нижча за звуки: усе йде через спільний вузол гучності музики.
// Старт — після першого жесту гравця (політика автозапуску), прихована вкладка чи вимкнений тумблер — пауза
// згасанням; зміна сцени — на межі такту, тема починається з першого такту.
// п61.4 (ADR-0318 п. 9): сцена `boss` («Пульс Брами») — бій з босом; `siege` («Дзвони облоги») — геосцена під час
// «Облоги міста»; `end` — кінцівка на 2 такти на екрані результату бою («Світанок» чи «Попіл»), один раз, далі тиша.

import { textSeed } from '../core/mission';
import { DAY_FROM, isDay } from './daylight';
import { noiseBuffer, type SoundContext, type SoundGain, type SoundNode, type SoundParam } from './audio';

export type MusicScene = 'start' | 'geo' | 'siege' | 'battle' | 'boss' | 'end';

/** п61.4: що ще видно на екрані, крім старту й бою (`main.ts`). */
export interface SceneFlags {
  readonly siege?: boolean; // «Облога міста» триває (`siegeActive`)
  readonly boss?: boolean; // у бою є бос (`isBoss`): Матка, Вартовий, Аватар
  readonly over?: boolean; // бій закінчено — вікно результату
}

// Фільтр — необов'язковий: мок-контексти тестів і старі браузери без нього грають без зрізу
export interface MusicFilter extends SoundNode {
  type: string;
  frequency: SoundParam;
  Q: SoundParam;
}
// Скасування запланованих змін гучності — необов'язкове (мок-контексти тестів його можуть не мати)
export interface MusicParam extends SoundParam {
  cancelScheduledValues?(t: number): void;
}

/** Плавна зміна гучності музики з поточного значення: заплановані раніше наростання чи згасання скасовано. */
export function fadeTo(g: SoundGain, now: number, to: number, dur: number): void {
  const p = g.gain as MusicParam;
  const from = Math.max(0.0001, p.value);
  p.cancelScheduledValues?.(now);
  p.setValueAtTime(from, now);
  p.exponentialRampToValueAtTime(to, now + dur);
}

/**
 * Тема за тим, що на екрані (`main.ts`): стартовий екран чи партії немає — старт, бій — бій (з босом — `boss`,
 * закінчено — кінцівка `end`), решта — геосцена (під час облоги — `siege`).
 */
export function musicScene(startShown: boolean, hasParty: boolean, inBattle: boolean, f: SceneFlags = {}): MusicScene {
  if (startShown || !hasParty) return 'start';
  if (inBattle) return f.over === true ? 'end' : f.boss === true ? 'boss' : 'battle';
  return f.siege === true ? 'siege' : 'geo';
}

// п28.5 (ADR-0232; рішення власника «Вдень гри»): день гри — 06:00–20:00; з п28.6 (ADR-0233) межі — у спільному
// модулі дня й ночі `daylight.ts` (мапа й поле бою беруть ті самі)
export { DAY_FROM, DAY_TO } from './daylight';

/**
 * Тема геосцени за хвилиною гри `geo.minute` (п28.5): удень — «Ранок над затокою» (1), уночі — «Місто під дощем» (0)
 * і «Пара над Промзоною» (2) по черзі за добою (рішення власника дослівно): непарна доба (`geoDay`) — дощ, парна — пара.
 * п50.3 (ADR-0290, 271 (д)): одна тема всю ніч — ніч бере тему доби, коли почалась (20:00), і не змінює її опівночі;
 * перша ніч партії (00:00–06:00 доби 1) — тема доби 1.
 */
export function geoThemeIndex(minute: number): number {
  if (isDay(minute)) return 1;
  const day = Math.floor(minute / 1440) + 1; // як `geoDay`
  const night = minute % 1440 < DAY_FROM && day > 1 ? day - 1 : day; // після півночі — ніч учорашньої доби
  return night % 2 === 1 ? 0 : 2;
}

/** Тема бою за сідом місії (п28.5): рядок брифінгу — зонд чи операція і хвилина старту, як у сіду бойовища. */
export function battleThemeIndex(briefing: { readonly probeId: string; readonly minute: number }): number {
  // старші біти: молодший біт FNV-1a — лише парність кількості непарних кодів символів (аудит PR #606)
  return (textSeed(briefing.probeId + ':' + briefing.minute) >>> 16) % THEMES.battle.length;
}

/**
 * Номер теми сцени (п28.5): геосцена — за годиною й добою, бій — за сідом місії, старт — одна тема; п61.4: кінцівка —
 * «Світанок» (0) за перемогу, «Попіл» (1) за поразку чи евакуацію.
 */
export function musicVariant(
  scene: MusicScene,
  minute: number | null,
  mission: { readonly briefing: { readonly probeId: string; readonly minute: number } } | null,
  outcome: 'перемога' | 'поразка' | 'евакуйовано' | null = null
): number {
  if (scene === 'geo' && minute !== null) return geoThemeIndex(minute);
  if (scene === 'battle' && mission) return battleThemeIndex(mission.briefing);
  if (scene === 'end') return outcome === 'перемога' ? 0 : 1;
  return 0;
}

export interface MusicContext extends SoundContext {
  createBiquadFilter?(): MusicFilter;
}

/** Тема — петля з 16 тактів по 16 кроків (шістнадцяті); п61.4: кінцівка (`once`) — 2 такти один раз, далі тиша. */
export interface MusicTheme {
  readonly name: string; // для сторінки прослуховування і тестів
  readonly bpm: number;
  readonly chords: readonly (readonly number[])[]; // 16 тактів: [корінь баса, три ноти пада] (MIDI)
  readonly bass: string; // 16 кроків: 'x' — корінь, 'o' — октава вгору, '.' — пауза
  readonly arp: readonly number[]; // 16 кроків: індекс у [три ноти, ті самі +12], −1 — пауза
  readonly arpFrom: number; // такт, з якого вступає арпеджіо
  readonly kick: string;
  readonly snare: string;
  readonly hat: string;
  readonly drumsFrom: number; // такт, з якого вступають ударні (16 — без ударних)
  readonly cutoff: number; // зріз фільтра пада й баса, Гц
  readonly once?: boolean; // п61.4: не петля — після останнього такту тиша до зміни сцени
}

// Акорд: [корінь баса, три ноти пада] (MIDI); пад — обернення, тож корінь окремо
const Am = [45, 57, 60, 64];
const F = [41, 57, 60, 65];
const Dm = [38, 57, 62, 65];
const E = [40, 56, 59, 64];
const G = [43, 55, 59, 62];
const Dm4 = [38, 50, 53, 57];
const Bb = [46, 50, 53, 58];
const F4 = [41, 48, 53, 57];
const C4 = [36, 48, 52, 55];
const Gm = [43, 50, 55, 58];
const A4 = [45, 49, 52, 57];
const Em = [40, 52, 55, 59];
const C = [36, 52, 55, 60];
const D = [38, 50, 54, 57];
const B = [47, 51, 54, 59];
const Am4 = [45, 52, 57, 60];
// п28.5: акорди нових тем
const Fh = [41, 53, 57, 60]; // фа мажор вище — «сонячна»
const Cm = [36, 51, 55, 60];
const Ab = [44, 51, 56, 60];
const Fm = [41, 53, 56, 60];

const four = (a: number[], b: number[], c: number[], d: number[]): number[][] => [a, b, c, d];

/** Тема «Ранок над затокою» (п28.5): мажорна, світліша й швидша — рішення власника п. 4 ADR-0228. */
const SUNNY: MusicTheme = {
  name: 'Ранок над затокою',
  bpm: 112,
  chords: [...four(C, G, Am4, Fh), ...four(C, G, Am4, Fh), ...four(C, G, Am4, Fh), ...four(Fh, G, C, G)],
  bass: 'x.xox.xox.xox.xo',
  arp: [0, 1, 2, 3, 4, 5, 4, 3, 0, 1, 2, 3, 4, 5, 3, 4],
  arpFrom: 2,
  kick: 'x...x...x...x...',
  snare: '....x.......x...',
  hat: '..x...x...x...x.',
  drumsFrom: 4,
  cutoff: 1900,
};

/** Тема «Пара над Промзоною» (п28.5): мінор, повільніша, бас-«поршень» і ударні вполовину. */
const STEAM: MusicTheme = {
  name: 'Пара над Промзоною',
  bpm: 92,
  chords: [...four(Cm, Ab, Fm, G), ...four(Cm, Ab, Fm, G), ...four(Cm, Ab, Fm, G), ...four(Cm, Ab, Bb, G)],
  bass: 'x..xx..xx..xx.o.',
  arp: [0, -1, 2, -1, -1, 1, -1, -1, 3, -1, 2, -1, -1, 1, -1, -1],
  arpFrom: 4,
  kick: 'x.....x...x.....',
  snare: '........x.......',
  hat: 'x.x.x.x.x.x.x.x.',
  drumsFrom: 4,
  cutoff: 800,
};

/** Тема бою «Вогонь на дахах» (п28.5): мінор, швидша за «Розрив», бас галопом, хет на кожну шістнадцяту. */
const ROOFS: MusicTheme = {
  name: 'Вогонь на дахах',
  bpm: 132,
  chords: [...four(Am, G, F, E), ...four(Am, G, F, E), ...four(Am, G, F, E), ...four(F, G, E, E)],
  bass: 'xx.xxx.xxx.xxoxo',
  arp: [0, 1, 2, 1, 3, 2, 4, 3, 5, 4, 3, 2, 1, 2, 3, 4],
  arpFrom: 2,
  kick: 'x..x..x.x..x..x.',
  snare: '....x.......x..x',
  hat: 'xxxxxxxxxxxxxxxx',
  drumsFrom: 0,
  cutoff: 1500,
};

// п61.4 (ADR-0318 п. 9): акорди нових тем
const Cm4 = [36, 48, 51, 55];
const Ab4 = [44, 48, 51, 56];
const Bb4 = [46, 50, 53, 58];
const G4 = [43, 50, 55, 59];
const Fm4 = [41, 48, 53, 56];

/** «Пульс Брами» (п61.4): бій з босом, ≈ 132 уд./хв, як «Вогонь на дахах», але важче: бас вісімками без пауз, бочка
 *  подвоєна, темніший зріз. */
const GATE_PULSE: MusicTheme = {
  name: 'Пульс Брами',
  bpm: 132,
  chords: [...four(Cm4, Cm4, Ab4, Bb4), ...four(Cm4, Cm4, Ab4, Bb4), ...four(Fm4, Ab4, G4, G4), ...four(Cm4, Ab4, Bb4, G4)],
  bass: 'xxxxxxxxxxxxxxox',
  arp: [0, -1, 3, -1, 1, -1, 4, -1, 0, -1, 3, -1, 2, -1, 5, -1],
  arpFrom: 4,
  kick: 'x.xxx.x.x.xxx.x.',
  snare: '....x.......x.xx',
  hat: 'x.xxx.xxx.xxx.xx',
  drumsFrom: 0,
  cutoff: 1000,
};

/** «Дзвони облоги» (п61.4): геосцена під час облоги, ≈ 96 уд./хв, рідкі високі «дзвони» арпеджіо з першого такту,
 *  бочка на сильні долі. */
const SIEGE_BELLS: MusicTheme = {
  name: 'Дзвони облоги',
  bpm: 96,
  chords: [...four(Am, Dm, E, Am), ...four(Am, Dm, E, Am), ...four(F, Dm, E, E), ...four(Am, Dm, E, Am)],
  bass: 'x.......x...o...',
  arp: [5, -1, -1, -1, 3, -1, -1, -1, 4, -1, -1, -1, 0, -1, -1, -1],
  arpFrom: 0,
  kick: 'x.......x.......',
  snare: '................',
  hat: '....x.......x...',
  drumsFrom: 4,
  cutoff: 850,
};

/**
 * Теми за сценою (п27.5 «А. Темний синтвейв», ADR-0224; п28.5 — кілька тем на сцену, ADR-0232): перша — чинна тема
 * сцени, решта — нові; яку грати, обирає `MusicDeps.variant` (тексти назв — для прослуховування і тестів).
 */
export const THEMES: Record<MusicScene, readonly MusicTheme[]> = {
  start: [
    {
      name: 'Неонова затока',
      bpm: 84,
      chords: [...four(Am, F, Dm, E), ...four(Am, F, Dm, E), ...four(Am, F, Dm, E), ...four(Am, F, G, E)],
      bass: 'x.x.x.x.x.x.x.x.',
      arp: [0, -1, -1, 2, -1, -1, 4, -1, -1, -1, 3, -1, -1, 1, -1, -1],
      arpFrom: 4,
      kick: '................',
      snare: '................',
      hat: '................',
      drumsFrom: 16,
      cutoff: 700,
    },
  ],
  geo: [
    {
      name: 'Місто під дощем',
      bpm: 100,
      chords: [...four(Dm4, Bb, F4, C4), ...four(Dm4, Bb, F4, C4), ...four(Dm4, Bb, F4, C4), ...four(Dm4, Bb, Gm, A4)],
      bass: 'x.x.x.x.x.x.o.x.',
      arp: [0, 1, 2, 3, 2, 1, 0, 1, 0, 1, 2, 4, 2, 1, 0, 2],
      arpFrom: 4,
      kick: 'x.......x.......',
      snare: '................',
      hat: '..x...x...x...x.',
      drumsFrom: 8,
      cutoff: 900,
    },
    SUNNY,
    STEAM,
  ],
  battle: [
    {
      name: 'Розрив',
      bpm: 124,
      chords: [...four(Em, C, D, B), ...four(Em, C, D, B), ...four(Em, C, D, B), ...four(Em, C, Am4, B)],
      bass: 'x.xxx.xxx.xxx.xo',
      arp: [0, 2, 4, 2, 1, 3, 5, 3, 0, 2, 4, 2, 1, 3, 5, 4],
      arpFrom: 2,
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: '..x...x...x...x.',
      drumsFrom: 0,
      cutoff: 1300,
    },
    ROOFS,
  ],
  boss: [GATE_PULSE],
  siege: [SIEGE_BELLS],
  // п61.4: кінцівки на 2 такти, без ударних, не петля
  end: [
    {
      name: 'Світанок',
      bpm: 100,
      chords: [Fh, C],
      bass: 'x.......x.......',
      arp: [0, 1, 2, 3, 4, 5, -1, -1, 3, -1, 4, -1, 5, -1, -1, -1],
      arpFrom: 0,
      kick: '................',
      snare: '................',
      hat: '................',
      drumsFrom: 16,
      cutoff: 1600,
      once: true,
    },
    {
      name: 'Попіл',
      bpm: 84,
      chords: [Dm, Am],
      bass: 'x...........x...',
      arp: [5, -1, 4, -1, 3, -1, 2, -1, 1, -1, -1, -1, 0, -1, -1, -1],
      arpFrom: 0,
      kick: '................',
      snare: '................',
      hat: '................',
      drumsFrom: 16,
      cutoff: 650,
      once: true,
    },
  ],
};

/** Гучність музики: пік петлі в офлайн-рендері — 0,11–0,27 (п28.5) проти 0,75 у `shot-snap` (ADR-0224 п. 5). */
export const MUSIC_GAIN = 0.5;
const LOOKAHEAD = 0.3; // с — наскільки наперед плануються ноти
const TICK_MS = 60; // період планувальника
const FADE = 0.4; // с — згасання / наростання на паузі й старті

export const midiFreq = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
const bassMidi = (root: number): number => 36 + ((((root - 36) % 12) + 12) % 12); // корінь у C2..B2

// --- Голоси (детерміновані параметри) ---

function env(g: SoundGain, t: number, attack: number, vol: number, hold: number, end: number): void {
  g.gain.value = 0; // п28.5: до t — тиша (типова гучність 1 давала клацання, коли нота стартує рівно на межі семпла)
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  if (hold > t + attack) g.gain.setValueAtTime(vol, hold);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
}

function voice(
  c: SoundContext,
  out: unknown,
  t: number,
  type: string,
  f: number,
  to: number | undefined,
  attack: number,
  vol: number,
  hold: number,
  dur: number
): void {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  env(g, t, attack, vol, hold, t + dur);
  osc.connect(g);
  g.connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function hiss(c: SoundContext, out: unknown, t: number, dur: number, vol: number): void {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const g = c.createGain();
  g.gain.value = 0; // п28.5: до t — тиша (див. env)
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(g);
  g.connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
}

/** Вихід музики на контексті: вузол гучності і (якщо є) фільтр пада й баса. */
export interface Bus {
  master: SoundGain;
  warm: unknown; // фільтр або master
  filter: MusicFilter | null;
}

export function makeBus(c: MusicContext): Bus {
  const master = c.createGain();
  master.gain.setValueAtTime(0.0001, c.currentTime);
  master.connect(c.destination);
  const filter = typeof c.createBiquadFilter === 'function' ? c.createBiquadFilter() : null;
  if (filter) {
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(0.7, c.currentTime);
    filter.connect(master);
  }
  return { master, warm: filter ?? master, filter };
}

/** Один крок теми (шістнадцята `step` такту `bar`) на часі `t`; `sd` — тривалість кроку, с. */
export function playStep(c: SoundContext, bus: Bus, th: MusicTheme, bar: number, step: number, t: number, sd: number): void {
  const [root, ...pad] = th.chords[bar % th.chords.length];
  if (step === 0) {
    if (bus.filter) bus.filter.frequency.setValueAtTime(th.cutoff, t);
    const len = sd * 16;
    for (const m of pad) {
      const f = midiFreq(m);
      voice(c, bus.warm, t, 'sawtooth', f, undefined, len * 0.25, 0.035, t + len * 0.7, len);
      voice(c, bus.warm, t, 'sawtooth', f * 1.007, undefined, len * 0.25, 0.03, t + len * 0.7, len); // розстроєння — «тепло»
    }
  }
  const b = th.bass[step];
  if (b !== '.') {
    const m = bassMidi(root) + (b === 'o' ? 12 : 0);
    voice(c, bus.warm, t, 'sawtooth', midiFreq(m), undefined, 0.006, 0.12, t, sd * 1.8);
  }
  const a = th.arp[step];
  if (bar >= th.arpFrom && a >= 0) {
    const notes = [...pad, ...pad.map((m) => m + 12)];
    const f = midiFreq(notes[a] + 12);
    voice(c, bus.master, t, 'triangle', f, undefined, 0.004, 0.07, t, 0.22);
    voice(c, bus.master, t + sd * 3, 'triangle', f, undefined, 0.004, 0.025, t + sd * 3, 0.22); // відлуння на три кроки
  }
  if (bar >= th.drumsFrom) {
    if (th.kick[step] === 'x') voice(c, bus.master, t, 'sine', 150, 42, 0.003, 0.3, t, 0.2);
    if (th.snare[step] === 'x') {
      hiss(c, bus.master, t, 0.16, 0.12);
      voice(c, bus.master, t, 'triangle', 190, 120, 0.002, 0.08, t, 0.1);
    }
    if (th.hat[step] === 'x') hiss(c, bus.master, t, 0.035, 0.04);
  }
}

// --- Фабрика ---

// Тумблер «Музика» (рішення власника п27.5 «Так, окремий «Музика»»): '1' — увімкнено, '0' — вимкнено, відсутній —
// типово увімкнено; localStorage поза сейвом (ADR-0026), помилки сховища — тихо (контракт аудіо-модуля, ADR-0059)
const MUSIC_KEY = 'rubezh.settings.music';

export interface MusicStore {
  read(): string | null;
  write(v: '1' | '0'): void;
}

const browserStore: MusicStore = {
  read: () => localStorage.getItem(MUSIC_KEY),
  write: (v) => localStorage.setItem(MUSIC_KEY, v),
};

export interface MusicDeps {
  context(): MusicContext | null; // спільний контекст звуку; null — без WebAudio або «Звук» вимкнено
  scene(): MusicScene; // що на екрані: старт, геосцена, бій
  variant(scene: MusicScene): number; // п28.5: номер теми сцени (`musicVariant`); номер поза переліком — за модулем
  audible(): boolean; // «Звук» увімкнено і вкладка видима (тумблер «Музика» модуль тримає сам)
  every(cb: () => void, ms: number): unknown; // setInterval
  cancel(handle: unknown): void; // clearInterval
  store?: MusicStore; // тумблер «Музика»; типово — localStorage
}

export interface Music {
  gesture(): void; // перший жест гравця — дозвіл грати (політика автозапуску браузера)
  sync(): void; // звірити «має грати» зі станом: тумблери, видимість, сцена
  playing(): MusicScene | null; // сцена, чия тема грає, або null
  track(): string | null; // п28.5: назва теми, що грає, або null
  enabled(): boolean; // тумблер «Музика»
  toggle(): boolean; // перемкнути і персистити; новий стан
}

export function createMusic(deps: MusicDeps): Music {
  const store = deps.store ?? browserStore;
  let on = true;
  try {
    on = store.read() !== '0';
  } catch {
    /* тихо: типово увімкнено */
  }
  let armed = false;
  let timer: unknown = null;
  let ctx: MusicContext | null = null;
  let bus: Bus | null = null;
  let theme: MusicScene | null = null;
  let idx = 0; // п28.5: номер теми сцени
  let bar = 0;
  let step = 0;
  let next = 0; // час наступного кроку на годиннику контексту
  let rest = false; // п61.4: кінцівку зіграно — тиша до зміни сцени
  let endDone = false; // п61.4 (аудит PR #1035): кінцівку цього вікна результату вже зіграно — пауза й повернення її не повторюють

  function pick(s: MusicScene): number {
    const n = THEMES[s].length;
    const v = deps.variant(s);
    return ((Math.floor(v) % n) + n) % n;
  }

  function tick(): void {
    const c = ctx;
    if (!c || !bus || theme === null) return;
    // Відставання (вкладку пригальмовано) — не наздоганяти лавиною нот, а почати з поточного часу
    if (next < c.currentTime) next = c.currentTime + 0.05;
    while (next < c.currentTime + LOOKAHEAD) {
      // п61.4 (аудит PR #1035): у тиші після кінцівки нова сцена — одразу, без очікування такту кінцівки
      if (rest && step !== 0 && deps.scene() !== theme) step = 0;
      if (step === 0) {
        const want = deps.scene();
        const v = pick(want);
        if (want !== theme) {
          theme = want; // зміна сцени — на межі такту, з першого такту теми
          idx = v;
          bar = 0;
          rest = false;
          if (want !== 'end') endDone = false;
        } else if (bar === 0 && !rest) idx = v; // п28.5: інша тема тієї самої сцени — лише в кінці петлі
      }
      const th = THEMES[theme][idx];
      const sd = 60 / th.bpm / 4;
      if (!rest) playStep(c, bus, th, bar, step, next, sd);
      next += sd;
      step = (step + 1) % 16;
      if (step === 0) {
        bar = (bar + 1) % th.chords.length;
        if (bar === 0 && th.once === true) rest = endDone = true; // п61.4: кінцівка — раз, без петлі
      }
    }
  }

  // Підвислий контекст (створено на клавіші, яку браузер не вважає жестом, — Escape; на iOS після фону чи дзвінка —
  // 'interrupted') — будимо на кожному жесті
  function wake(c: MusicContext): void {
    if (c.state === 'running' || c.state === 'closed') return;
    try {
      void Promise.resolve(c.resume()).catch(() => {});
    } catch {
      /* тихо */
    }
  }

  function start(c: MusicContext): void {
    wake(c);
    if (ctx !== c) {
      ctx = c;
      bus = makeBus(c);
    }
    const now = c.currentTime;
    fadeTo(bus!.master, now, MUSIC_GAIN, FADE); // з поточної гучності: незавершене згасання не дає стрибка
    theme = deps.scene();
    idx = pick(theme);
    bar = 0;
    step = 0;
    rest = theme === 'end' && endDone; // кінцівку вже зіграно — після паузи лише тиша
    next = now + 0.05;
    tick();
    timer = deps.every(tick, TICK_MS);
  }

  function stop(): void {
    if (timer !== null) deps.cancel(timer);
    timer = null;
    theme = null;
    if (ctx && bus) {
      const now = ctx.currentTime;
      // заплановані ноти згасають; незавершене наростання старту скасовано — інакше воно повернуло б гучність
      fadeTo(bus.master, now, 0.0001, FADE * 0.5);
    }
  }

  function sync(): void {
    if (deps.scene() !== 'end') endDone = false; // інше вікно — наступна кінцівка знову зазвучить
    const want = armed && on && deps.audible();
    if (!want) {
      if (timer !== null) stop();
      return;
    }
    if (timer !== null) {
      if (ctx) wake(ctx);
      return;
    }
    const c = deps.context();
    if (c) start(c);
  }

  return {
    gesture: () => {
      armed = true;
      sync();
    },
    sync,
    playing: () => (timer === null ? null : theme),
    track: () => (timer === null || theme === null || rest ? null : THEMES[theme][idx].name),
    enabled: () => on,
    toggle: () => {
      on = !on;
      try {
        store.write(on ? '1' : '0');
      } catch {
        /* тихо: у сесії тумблер працює, персист пропущено */
      }
      sync();
      return on;
    },
  };
}
