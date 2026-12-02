// п27.6 (ADR-0220 п. 16, ADR-0225): тихий фон району в бою — мок контексту (середовище без WebAudio).
import { describe, expect, it, vi } from 'vitest';
import {
  BED_GAIN,
  battleBed,
  bedRecipe,
  CLEAR_NOISE,
  createDistrictSound,
  DISTRICT_TONES,
  playBed,
  SKY_NOISE,
  type Bed,
} from './district-sound';
import { missionSky } from './ambient';
import type { MusicContext } from './music';

interface Rec {
  osc: { type: string; f: number; start: number; stop: number }[];
  src: { loop: boolean; start: number; stop: number; len: number }[];
  filters: { type: string; f: number }[];
  ramps: { v: number; t: number }[];
  gainSets: number[];
  resume: ReturnType<typeof vi.fn>;
}
function mock(filter = true, state = 'running'): { ctx: MusicContext; rec: Rec; tick(t: number): void } {
  const rec: Rec = { osc: [], src: [], filters: [], ramps: [], gainSets: [], resume: vi.fn() };
  let now = 0;
  const param = (onSet?: (v: number) => void) => ({
    value: 1,
    setValueAtTime(v: number) {
      onSet?.(v);
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      rec.ramps.push({ v, t });
    },
    cancelScheduledValues() {},
  });
  const ctx = {
    get currentTime() {
      return now;
    },
    sampleRate: 1000,
    state,
    destination: 'dest',
    resume: rec.resume,
    createOscillator: () => {
      const o = { type: '', f: 0, start: -1, stop: -1 };
      rec.osc.push(o);
      return {
        set type(v: string) {
          o.type = v;
        },
        get type() {
          return o.type;
        },
        frequency: param((v) => (o.f = v)),
        connect: () => ({}),
        start: (t: number) => (o.start = t),
        stop: (t: number) => (o.stop = t),
      };
    },
    createGain: () => ({ gain: param((v) => rec.gainSets.push(v)), connect: () => ({}) }),
    createBuffer: (_c: number, len: number) => {
      const d = new Float32Array(len);
      return { getChannelData: () => d };
    },
    createBufferSource: () => {
      const s = { loop: false, start: -1, stop: -1, len: 0 };
      rec.src.push(s);
      return {
        set buffer(b: unknown) {
          s.len = (b as { getChannelData(c: number): Float32Array }).getChannelData(0).length;
        },
        get buffer() {
          return null;
        },
        set loop(v: boolean) {
          s.loop = v;
        },
        get loop() {
          return s.loop;
        },
        connect: () => ({}),
        start: (t: number) => (s.start = t),
        stop: (t: number) => (s.stop = t),
      };
    },
    ...(filter
      ? {
          createBiquadFilter: () => {
            const f = { type: '', f: 0 };
            rec.filters.push(f);
            return {
              set type(v: string) {
                f.type = v;
              },
              get type() {
                return f.type;
              },
              frequency: param((v) => (f.f = v)),
              Q: param(),
              connect: () => ({}),
            };
          },
        }
      : {}),
  } as unknown as MusicContext;
  return { ctx, rec, tick: (t) => (now = t) };
}

describe('п27.6: рецепти фону району', () => {
  it('п28.6: шум — за погодою (ясно — власний шум району, у Порту без дощу), тони — за районом у будь-яку погоду', () => {
    expect(bedRecipe('west', 'clear').noise).toBe(CLEAR_NOISE.west);
    expect(bedRecipe('west', 'clear').noise!.freq).toBeLessThan(SKY_NOISE.rain.freq); // прибій, а не дощ
    expect(bedRecipe('south', 'rain').noise).toBe(SKY_NOISE.rain);
    expect(bedRecipe('east', 'fog').noise).toBe(SKY_NOISE.fog);
    expect(SKY_NOISE.downpour.vol).toBeGreaterThan(SKY_NOISE.rain.vol); // злива гучніша
    expect(SKY_NOISE.downpour.freq).toBeLessThan(SKY_NOISE.rain.freq); // і глухіша
    for (const sky of ['clear', 'fog', 'rain', 'downpour'] as const) {
      expect(bedRecipe('north', sky).tones).toBe(DISTRICT_TONES.north);
      expect(bedRecipe('east', sky).tones.length).toBeGreaterThan(0);
      expect(bedRecipe('west', sky).tones).toHaveLength(0);
    }
  });
  it('playBed: петля шуму 2 с (фіксований LCG, той самий буфер), фільтр рецепта, тони; зупинка — на час', () => {
    const m = mock();
    const stop = playBed(m.ctx, 'out', bedRecipe('north', 'clear'), 0);
    expect(m.rec.src).toEqual([{ loop: true, start: 0, stop: -1, len: 2000 }]);
    expect(m.rec.filters).toEqual([{ type: 'bandpass', f: 600 }]);
    expect(m.rec.osc.map((o) => o.f)).toEqual([120, 60, 240]);
    stop(3);
    expect(m.rec.src[0].stop).toBe(3);
    expect(m.rec.osc.every((o) => o.stop === 3)).toBe(true);
    playBed(m.ctx, 'out', bedRecipe('west', 'rain'), 4);
    expect(m.rec.src).toHaveLength(2); // буфер петлі кешовано на контекст — не створюється вдруге
  });
  it('без фільтра (старі браузери, моки) — шум тихіший, без винятків', () => {
    const m = mock(false);
    const rain = bedRecipe('west', 'rain');
    expect(() => playBed(m.ctx, 'out', rain, 0)).not.toThrow();
    expect(m.rec.filters).toHaveLength(0);
    expect(m.rec.gainSets).toEqual([rain.noise!.vol, rain.noise!.vol * 0.3]);
    const f = mock();
    playBed(f.ctx, 'out', rain, 0);
    expect(f.rec.gainSets).toEqual([rain.noise!.vol]);
  });
});

describe('п27.6: фон району — старт після жесту, район бою, тумблер', () => {
  const setup = (filter = true, state = 'running') => {
    const m = mock(filter, state);
    const st = { district: null as Bed | null, audible: true, ctx: m.ctx as MusicContext | null };
    const d = createDistrictSound({ context: () => st.ctx, bed: () => st.district, audible: () => st.audible });
    return { m, st, d };
  };
  it('до першого жесту — тиша; після — фон району бою, наростання до BED_GAIN', () => {
    const { m, st, d } = setup();
    st.district = { region: 'west', sky: 'rain' };
    d.sync();
    expect(d.playing()).toBeNull();
    d.gesture();
    expect(d.playing()).toEqual({ region: 'west', sky: 'rain' });
    expect(m.rec.src).toHaveLength(1);
    expect(m.rec.ramps.some((r) => r.v === BED_GAIN)).toBe(true);
  });
  it('зміна району — старий фон згасає й зупиняється, новий стартує; не бій — тиша', () => {
    const { m, st, d } = setup();
    st.district = { region: 'west', sky: 'rain' };
    d.gesture();
    m.tick(5);
    st.district = { region: 'east', sky: 'rain' };
    d.sync();
    expect(d.playing()).toEqual({ region: 'east', sky: 'rain' });
    expect(m.rec.src[0].stop).toBeGreaterThan(5);
    // старий фон згасає до тиші раніше за зупинку джерела (без обриву)
    const fade = m.rec.ramps.filter((r) => r.v === 0.0001);
    expect(fade).toHaveLength(1);
    expect(fade[0].t).toBeLessThan(m.rec.src[0].stop);
    expect(fade[0].t).toBeGreaterThan(5);
    expect(m.rec.osc.map((o) => o.f)).toEqual([48, 96]);
    st.district = null;
    d.sync();
    expect(d.playing()).toBeNull();
    expect(m.rec.osc.every((o) => o.stop > 5)).toBe(true);
    d.sync(); // повтор без змін — нічого нового
    expect(m.rec.src).toHaveLength(2);
  });
  it('«Звук» вимкнено чи вкладка прихована — тиша; без контексту — no-op', () => {
    const { m, st, d } = setup();
    st.district = { region: 'south', sky: 'downpour' };
    st.audible = false;
    d.gesture();
    expect(d.playing()).toBeNull();
    st.audible = true;
    st.ctx = null;
    d.sync();
    expect(d.playing()).toBeNull();
    expect(m.rec.src).toHaveLength(0);
  });
  it('підвислий чи «interrupted» контекст — будиться', () => {
    const { m, st, d } = setup(true, 'interrupted');
    st.district = { region: 'north', sky: 'clear' };
    d.gesture();
    expect(m.rec.resume).toHaveBeenCalledTimes(1);
  });
});

describe('п27.6, п28.6: фон за екраном — район і погода місії', () => {
  it('бій на мапі району — район і погода того самого брифінгу, що й частинки поля; стартовий екран, без місії чи без району — null', () => {
    const b = { probeId: 'зонд-1', minute: 700, region: 'east' as const };
    expect(battleBed(false, { briefing: b })).toEqual({ region: 'east', sky: missionSky(b) });
    expect(battleBed(true, { briefing: b })).toBeNull();
    expect(battleBed(false, null)).toBeNull();
    expect(battleBed(false, { briefing: { probeId: 'база', minute: 700 } })).toBeNull();
  });
  it('зміна погоди в тому самому районі — фон перезапускається; той самий район і погода — без змін', () => {
    const m = mock();
    let bed: Bed | null = { region: 'west', sky: 'clear' };
    const d = createDistrictSound({ context: () => m.ctx, bed: () => bed, audible: () => true });
    d.gesture();
    bed = { region: 'west', sky: 'clear' }; // новий об'єкт, ті самі значення
    d.sync();
    expect(m.rec.src).toHaveLength(1);
    bed = { region: 'west', sky: 'downpour' };
    d.sync();
    expect(m.rec.src).toHaveLength(2);
    expect(d.playing()).toEqual({ region: 'west', sky: 'downpour' });
  });
});
