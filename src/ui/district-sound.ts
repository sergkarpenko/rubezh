// п27.6 (ADR-0220 п. 16, ADR-0225): тихий фоновий звук району в бою — дощ (Порт, Нетрі), гул цехів і пара
// (Промзона), гудіння неону (Шпилі); п28.6 (ADR-0233): шум — за погодою місії (у ясну погоду Порт — без дощу),
// тони — за районом. Синтез кодом на контексті звуку (ADR-0059): петля власного шумового буфера
// (фіксований LCG, жодного Math.random) крізь фільтр і безперервні осцилятори; стан гри не читає — лише район
// і погоду бою, які дає викликач (`main.ts`). Штурм бази, Брама й геосцена — без фону. Старт і зміна району — плавно.

import type { RegionId } from '../core/regions';
import { missionSky, type Sky } from './ambient';
import type { SoundContext, SoundGain, SoundNode } from './audio';
import { fadeTo, type MusicContext, type MusicFilter } from './music';

/** Гучність фону району (вузол гучності шару): пік у офлайн-рендері — нижчий за музику (ADR-0225). */
export const BED_GAIN = 0.35;
const FADE = 0.8; // с — наростання й згасання
const BED_SECONDS = 2; // довжина петлі шуму: коротша (0,25 с звуків) чутна як тріпотіння

/** Голос фону: шум крізь фільтр і тони (частота, форма, гучність). */
export interface BedRecipe {
  readonly noise: { readonly filter: string; readonly freq: number; readonly q: number; readonly vol: number } | null;
  readonly tones: readonly { readonly type: string; readonly freq: number; readonly vol: number }[];
}

type Noise = NonNullable<BedRecipe['noise']>;

/** п28.6 (ADR-0233; рішення власника «Фон району звучить відповідно»): шум фону — за погодою місії (кандидати;
 *  прослуховування — файлами). Дощ — колишній дощ Порту, злива — гучніша й глухіша. */
export const SKY_NOISE: Record<Exclude<Sky, 'clear'>, Noise> = {
  fog: { filter: 'lowpass', freq: 380, q: 0.6, vol: 0.08 }, // приглушений вітер у тумані
  rain: { filter: 'lowpass', freq: 2200, q: 0.5, vol: 0.16 },
  downpour: { filter: 'lowpass', freq: 1500, q: 0.7, vol: 0.22 },
};

/** Шум ясної погоди — власний звук району (без дощу): Порт — прибій, Шпилі — далекий вітер, Промзона — шипіння пари,
 *  Нетрі — глухий гомін між стінами. */
export const CLEAR_NOISE: Record<RegionId, Noise> = {
  west: { filter: 'lowpass', freq: 520, q: 0.5, vol: 0.09 },
  north: { filter: 'bandpass', freq: 600, q: 0.8, vol: 0.08 },
  east: { filter: 'highpass', freq: 3000, q: 0.5, vol: 0.05 },
  south: { filter: 'lowpass', freq: 420, q: 0.7, vol: 0.07 },
};

/** Тони району — у будь-яку погоду (риса району): гудіння неону Шпилів, гул цехів Промзони. */
export const DISTRICT_TONES: Record<RegionId, BedRecipe['tones']> = {
  west: [],
  north: [
    { type: 'sawtooth', freq: 120, vol: 0.02 },
    { type: 'sine', freq: 60, vol: 0.05 },
    { type: 'sine', freq: 240, vol: 0.012 },
  ],
  east: [
    { type: 'sine', freq: 48, vol: 0.06 },
    { type: 'triangle', freq: 96, vol: 0.02 },
  ],
  south: [],
};

/** Рецепт фону: шум — за погодою (ясно — власний шум району), тони — за районом. */
export function bedRecipe(region: RegionId, sky: Sky): BedRecipe {
  return { noise: sky === 'clear' ? CLEAR_NOISE[region] : SKY_NOISE[sky], tones: DISTRICT_TONES[region] };
}

/** Фон бою: район і погода місії. */
export interface Bed {
  readonly region: RegionId;
  readonly sky: Sky;
}

// Петля шуму кешується на контекст; заповнення — фіксований LCG (детерміновано)
interface LoopSource extends SoundNode {
  buffer: unknown;
  loop?: boolean;
  start(t: number): void;
  stop(t: number): void;
}
const bedNoise = new WeakMap<object, unknown>();
function loopBuffer(c: SoundContext): unknown {
  const hit = bedNoise.get(c as object);
  if (hit !== undefined) return hit;
  const len = Math.floor(c.sampleRate * BED_SECONDS);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  let s = 0x5eed27;
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    data[i] = (s / 0x3fffffff) * 2 - 1;
  }
  bedNoise.set(c as object, buf);
  return buf;
}

/** Запустити голоси рецепта в `out` з часу `t`; повертає зупинку (на час). */
export function playBed(c: MusicContext, out: unknown, r: BedRecipe, t: number): (at: number) => void {
  const stops: ((at: number) => void)[] = [];
  if (r.noise !== null) {
    const src = c.createBufferSource() as LoopSource;
    src.buffer = loopBuffer(c);
    src.loop = true;
    const g = c.createGain();
    g.gain.setValueAtTime(r.noise.vol, t);
    const f: MusicFilter | null = typeof c.createBiquadFilter === 'function' ? c.createBiquadFilter() : null;
    if (f) {
      f.type = r.noise.filter;
      f.frequency.setValueAtTime(r.noise.freq, t);
      f.Q.setValueAtTime(r.noise.q, t);
      src.connect(f);
      f.connect(g);
    } else {
      g.gain.setValueAtTime(r.noise.vol * 0.3, t); // без фільтра білий шум різкіший — тихіше
      src.connect(g);
    }
    g.connect(out);
    src.start(t);
    stops.push((at) => src.stop(at));
  }
  for (const tone of r.tones) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.freq, t);
    g.gain.setValueAtTime(tone.vol, t);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    stops.push((at) => osc.stop(at));
  }
  return (at) => {
    for (const s of stops) s(at);
  };
}

/** Фон бою: бій на мапі району, а стартовий екран не показано; штурм, Брама й «Серце» — без району (null).
 *  п28.6: погода — `missionSky` того самого брифінгу, що й частинки поля. */
export function battleBed(
  startShown: boolean,
  mission: { briefing: { probeId: string; minute: number; region?: RegionId } } | null
): Bed | null {
  if (startShown || mission === null) return null;
  const sky = missionSky(mission.briefing);
  const region = mission.briefing.region;
  return region === undefined || sky === undefined ? null : { region, sky };
}

export interface DistrictSoundDeps {
  context(): MusicContext | null; // спільний контекст звуку; null — без WebAudio або «Звук» вимкнено
  bed(): Bed | null; // район і погода бою на мапі району; null — не бій, штурм бази чи Брама
  audible(): boolean; // тумблери (рішення власника) і видимість вкладки
}

export interface DistrictSound {
  gesture(): void; // перший жест гравця — дозвіл грати (політика автозапуску)
  sync(): void; // звірити «має грати» і район
  playing(): Bed | null;
}

export function createDistrictSound(deps: DistrictSoundDeps): DistrictSound {
  let armed = false;
  let cur: Bed | null = null;
  let stopCur: ((at: number) => void) | null = null;
  let gain: SoundGain | null = null;
  let ctx: MusicContext | null = null;

  function stop(): void {
    if (ctx && gain && stopCur) {
      const now = ctx.currentTime;
      fadeTo(gain, now, 0.0001, FADE * 0.5);
      stopCur(now + FADE * 0.5 + 0.05);
    }
    stopCur = null;
    gain = null;
    cur = null;
  }

  function sync(): void {
    const want = armed && deps.audible() ? deps.bed() : null;
    if (want?.region === cur?.region && want?.sky === cur?.sky) return;
    stop();
    if (want === null) return;
    const c = deps.context();
    if (!c) return;
    if (c.state !== 'running' && c.state !== 'closed') {
      try {
        void Promise.resolve(c.resume()).catch(() => {});
      } catch {
        /* тихо */
      }
    }
    ctx = c;
    const now = c.currentTime;
    const g = c.createGain();
    g.gain.value = 0.0001; // fadeTo іде з поточного значення: свіжий вузол — з тиші
    g.gain.setValueAtTime(0.0001, now);
    g.connect(c.destination);
    fadeTo(g, now, BED_GAIN, FADE);
    gain = g;
    stopCur = playBed(c, g, bedRecipe(want.region, want.sky), now);
    cur = want;
  }

  return {
    gesture: () => {
      armed = true;
      sync();
    },
    sync,
    playing: () => cur,
  };
}
