// п27.5 (ADR-0224): музика «темний синтвейв» — теми як дані, крок секвенсора на мок-контексті, планувальник
// (перший жест, тумблер «Музика», пауза, зміна сцени на межі такту, відставання без лавини нот), детермінізм.
import { describe, expect, it, vi, type Mock } from 'vitest';
import { createSound } from './audio';
import {
  createMusic,
  makeBus,
  midiFreq,
  MUSIC_GAIN,
  battleThemeIndex,
  DAY_FROM,
  DAY_TO,
  geoThemeIndex,
  musicScene,
  musicVariant,
  playStep,
  THEMES,
  type MusicContext,
  type MusicScene,
  type MusicStore,
} from './music';

interface Rec {
  osc: { type: string; f: number; start: number }[];
  src: { start: number }[];
  master: { v: number; t: number }[];
  filters: { type: string; f: number[] }[];
  resume: Mock<() => void>;
}

function mockCtx(opts: { filter?: boolean; state?: string } = {}): { ctx: MusicContext & { currentTime: number }; rec: Rec } {
  const rec: Rec = { osc: [], src: [], master: [], filters: [], resume: vi.fn<() => void>() };
  let gains = 0;
  // value — кінцеве значення останньої зміни (наближення годинника контексту); cancel — запис {v: -1}
  const param = (r?: { v: number; t: number }[], on?: (v: number) => void) => ({
    value: 0,
    setValueAtTime(v: number, t: number) {
      r?.push({ v, t });
      this.value = v;
      on?.(v);
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      r?.push({ v, t });
      this.value = v;
    },
    cancelScheduledValues(t: number) {
      r?.push({ v: -1, t });
    },
  });
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    state: opts.state ?? 'running',
    destination: 'dest',
    resume: rec.resume,
    createOscillator: () => {
      const o = { type: '', f: 0, start: -1 };
      rec.osc.push(o);
      return {
        get type() {
          return o.type;
        },
        set type(v: string) {
          o.type = v;
        },
        frequency: param(undefined, (v) => (o.f = v)),
        connect: () => ({}),
        start: (t: number) => (o.start = t),
        stop: () => {},
      };
    },
    // перший вузол гучності контексту — master музики (makeBus створює його першим)
    createGain: () => ({ gain: param(gains++ === 0 ? rec.master : undefined), connect: () => ({}) }),
    createBuffer: (_ch: number, len: number) => {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    },
    createBufferSource: () => {
      const s = { start: -1 };
      rec.src.push(s);
      return { buffer: null, connect: () => ({}), start: (t: number) => (s.start = t), stop: () => {} };
    },
    ...(opts.filter
      ? {
          createBiquadFilter: () => {
            const f = { type: '', f: [] as number[] };
            rec.filters.push(f);
            return {
              get type() {
                return f.type;
              },
              set type(v: string) {
                f.type = v;
              },
              frequency: param(undefined, (v) => f.f.push(v)),
              Q: param(),
              connect: () => ({}),
            };
          },
        }
      : {}),
  };
  return { ctx, rec };
}

const memStore = (v: string | null = null): MusicStore & { written: string[] } => {
  const s = { v, written: [] as string[] };
  return {
    read: () => s.v,
    write: (x) => {
      s.written.push(x);
      s.v = x;
    },
    written: s.written,
  };
};

function rig(opts: { scene?: MusicScene; audible?: boolean; ctx?: MusicContext | null; store?: MusicStore } = {}) {
  const st = { scene: opts.scene ?? ('start' as MusicScene), audible: opts.audible ?? true, v: 0 };
  const timers: { cb: () => void; ms: number }[] = [];
  const cancel = vi.fn();
  const m = mockCtx();
  const ctx = opts.ctx === undefined ? m.ctx : opts.ctx;
  const music = createMusic({
    context: () => ctx,
    scene: () => st.scene,
    variant: () => st.v,
    audible: () => st.audible,
    every: (cb, ms) => {
      timers.push({ cb, ms });
      return timers.length;
    },
    cancel,
    store: opts.store ?? memStore(),
  });
  return { music, st, timers, cancel, ...m };
}

describe('теми (рішення власника п27.1 «А. Темний синтвейв», п27.5 «Так, ці теми»)', () => {
  it('усі теми — петлі по 16 тактів (кінцівки — 2 такти, не петля) і 16 кроків; ноти арпеджіо — у межах шести', () => {
    for (const th of Object.values(THEMES).flat()) {
      expect(th.chords).toHaveLength(th.once === true ? 2 : 16);
      expect(th.once === true).toBe(THEMES.end.includes(th));
      for (const c of th.chords) expect(c).toHaveLength(4); // корінь баса + три ноти пада
      for (const s of [th.bass, th.kick, th.snare, th.hat]) expect(s).toMatch(/^[xo.]{16}$/);
      expect(th.arp).toHaveLength(16);
      for (const a of th.arp) expect(a >= -1 && a <= 5).toBe(true);
    }
  });
  it('бій — найшвидший і з ударними з першого такту; старт — без ударних', () => {
    expect(THEMES.start[0].bpm).toBeLessThan(THEMES.geo[0].bpm);
    expect(THEMES.geo[0].bpm).toBeLessThan(THEMES.battle[0].bpm);
    expect(THEMES.battle[0].drumsFrom).toBe(0);
    expect(THEMES.start[0].drumsFrom).toBe(16);
    expect(THEMES.geo[0].drumsFrom).toBe(8);
  });
  it('сцена за екраном (main.ts): стартовий екран чи без партії — старт, бій — бій, решта — геосцена', () => {
    expect(musicScene(true, true, false)).toBe('start');
    expect(musicScene(false, false, false)).toBe('start');
    expect(musicScene(true, true, true)).toBe('start');
    expect(musicScene(false, true, true)).toBe('battle');
    expect(musicScene(false, true, false)).toBe('geo');
    // п61.4 (ADR-0318 п. 9): облога — на геосцені, бос — у бою, вікно результату — кінцівка (важливіша за боса)
    expect(musicScene(false, true, false, { siege: true })).toBe('siege');
    expect(musicScene(false, true, true, { siege: true })).toBe('battle');
    expect(musicScene(false, true, true, { boss: true })).toBe('boss');
    expect(musicScene(false, true, true, { boss: true, over: true })).toBe('end');
    expect(musicScene(false, true, false, { over: true, boss: true })).toBe('geo');
    expect(musicScene(true, true, true, { siege: true, boss: true, over: true })).toBe('start');
  });
  it('MIDI → Гц; гучність музики — нижча за одиницю звуків', () => {
    expect(midiFreq(69)).toBe(440);
    expect(midiFreq(57)).toBeCloseTo(220, 6);
    expect(MUSIC_GAIN).toBeLessThan(1);
  });
});

describe('крок секвенсора (playStep)', () => {
  it('перший крок такту — пад (три ноти × 2 розстроєні), бас з кореня в C2..B2', () => {
    const { ctx, rec } = mockCtx();
    const bus = makeBus(ctx);
    playStep(ctx, bus, THEMES.start[0], 0, 0, 1, 0.1);
    const saws = rec.osc.filter((o) => o.type === 'sawtooth');
    expect(saws).toHaveLength(7); // 6 пада + бас
    expect(saws[0].f).toBeCloseTo(midiFreq(57), 6);
    expect(saws[1].f).toBeCloseTo(midiFreq(57) * 1.007, 6);
    expect(saws[6].f).toBeCloseTo(midiFreq(45), 6); // корінь A — A2, а не нижня нота обернення
    expect(rec.osc.every((o) => o.start === 1)).toBe(true);
  });
  it('арпеджіо — з такту arpFrom, з відлунням на три кроки; ударні — з такту drumsFrom', () => {
    const { ctx, rec } = mockCtx();
    const bus = makeBus(ctx);
    playStep(ctx, bus, THEMES.geo[0], 3, 0, 0, 0.1); // до арпеджіо й ударних
    expect(rec.osc.filter((o) => o.type === 'triangle')).toHaveLength(0);
    expect(rec.src).toHaveLength(0);
    rec.osc.length = 0;
    playStep(ctx, bus, THEMES.geo[0], 4, 0, 0, 0.1); // арпеджіо є, ударних ще немає
    const arp = rec.osc.filter((o) => o.type === 'triangle');
    expect(arp.map((o) => o.start)).toEqual([0, 0.30000000000000004]);
    expect(rec.osc.filter((o) => o.type === 'sine')).toHaveLength(0);
    rec.osc.length = 0;
    playStep(ctx, bus, THEMES.geo[0], 8, 0, 0, 0.1); // бочка на першому кроці
    expect(rec.osc.filter((o) => o.type === 'sine')).toHaveLength(1);
    playStep(ctx, bus, THEMES.geo[0], 8, 2, 0, 0.1); // хет на третьому
    expect(rec.src).toHaveLength(1);
    playStep(ctx, bus, THEMES.battle[0], 0, 4, 0, 0.1); // бій: бочка, малий (шум + тон) з першого такту
    expect(rec.src).toHaveLength(2);
  });
  it('фільтр (якщо є) — lowpass із зрізом теми; без фільтра — пад і бас прямо в гучність', () => {
    const a = mockCtx({ filter: true });
    const bus = makeBus(a.ctx);
    expect(bus.filter).not.toBeNull();
    expect(a.rec.filters[0].type).toBe('lowpass');
    playStep(a.ctx, bus, THEMES.battle[0], 0, 0, 0, 0.1);
    expect(a.rec.filters[0].f).toEqual([THEMES.battle[0].cutoff]);
    const b = mockCtx();
    const bus2 = makeBus(b.ctx);
    expect(bus2.filter).toBeNull();
    expect(bus2.warm).toBe(bus2.master);
  });
  it('маршрут: пад і бас — через фільтр, арпеджіо й ударні — прямо в master (#653)', () => {
    interface N {
      kind: string;
      type?: string;
      to: N | null;
    }
    const mk = (kind: string): N & Record<string, unknown> => {
      const n: N & Record<string, unknown> = { kind, to: null };
      n.connect = (dst: N) => {
        n.to = dst;
        return dst;
      };
      return n;
    };
    const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
    const oscs: (N & Record<string, unknown>)[] = [];
    const srcs: (N & Record<string, unknown>)[] = [];
    const dest = mk('dest');
    const ctx = {
      currentTime: 0,
      sampleRate: 8000,
      state: 'running',
      destination: dest,
      resume: () => {},
      createOscillator: () => {
        const o = mk('osc');
        o.frequency = param();
        o.start = () => {};
        o.stop = () => {};
        oscs.push(o);
        return o;
      },
      createGain: () => {
        const g = mk('gain');
        g.gain = param();
        return g;
      },
      createBuffer: (_c: number, len: number) => {
        const data = new Float32Array(len);
        return { getChannelData: () => data };
      },
      createBufferSource: () => {
        const s = mk('src');
        s.start = () => {};
        s.stop = () => {};
        srcs.push(s);
        return s;
      },
      createBiquadFilter: () => {
        const f = mk('filter');
        f.frequency = param();
        f.Q = param();
        return f;
      },
    };
    const bus = makeBus(ctx as unknown as MusicContext);
    const sink = (o: N): N | null => o.to?.to ?? null; // осцилятор → власний gain → приймач
    // такт 0, крок 0 теми бою: пад + бас — усі осцилятори через фільтр
    const th = THEMES.battle[0];
    const before = oscs.length;
    playStep(ctx as unknown as MusicContext, bus, { ...th, arpFrom: 99, drumsFrom: 99 }, 0, 0, 0, 0.1);
    const warm = oscs.slice(before);
    expect(warm.length).toBeGreaterThan(0);
    for (const o of warm) expect(sink(o)).toBe(bus.filter);
    expect(bus.filter).not.toBeNull();
    expect(bus.filter && (bus.filter as unknown as N).to).toBe(bus.master);
    // арпеджіо й ударні — у master, повз фільтр
    const arpTh = {
      ...th,
      arpFrom: 0,
      drumsFrom: 0,
      bass: '.'.repeat(16),
      arp: th.arp.map(() => 0),
      kick: 'x'.repeat(16),
      snare: 'x'.repeat(16),
      hat: 'x'.repeat(16),
    };
    const o0 = oscs.length;
    const s0 = srcs.length;
    playStep(ctx as unknown as MusicContext, bus, arpTh, 0, 1, 0, 0.1); // крок без пада
    const dry = oscs.slice(o0);
    expect(dry.length).toBeGreaterThan(0);
    for (const o of dry) expect(sink(o)).toBe(bus.master);
    expect(srcs.length).toBeGreaterThan(s0);
    for (const s of srcs.slice(s0)) expect(sink(s)).toBe(bus.master);
  });
  it('гучність кожного голосу до старту — 0, а не типова 1 (п28.5: клацання, коли нота стартує рівно на межі семпла)', () => {
    const logs: string[][] = [];
    const param = (log: string[]) => ({
      get value() {
        return 1;
      },
      set value(v: number) {
        log.push('=' + v);
      },
      setValueAtTime: () => log.push('set'),
      exponentialRampToValueAtTime: () => log.push('ramp'),
    });
    const node = { connect: () => {}, start: () => {}, stop: () => {} };
    const ctx = {
      currentTime: 0,
      sampleRate: 8000,
      state: 'running',
      destination: 'dest',
      resume: () => {},
      createGain: () => {
        const log: string[] = [];
        logs.push(log);
        return { ...node, gain: param(log) };
      },
      createOscillator: () => ({ ...node, type: '', frequency: param([]) }),
      createBufferSource: () => ({ ...node, buffer: null }),
      createBuffer: () => ({ getChannelData: () => new Float32Array(4) }),
    } as unknown as MusicContext;
    const bus = makeBus(ctx);
    logs.length = 0; // вузол гучності музики — окремо (fadeTo)
    for (let st = 0; st < 16; st++) playStep(ctx, bus, THEMES.battle[1], 0, st, st * 0.1, 0.1);
    expect(logs.length).toBeGreaterThan(30); // голоси і шум (хет на кожну шістнадцяту)
    for (const log of logs) expect(log[0]).toBe('=0');
  });
  it('детерміновано: той самий такт — ті самі ноти й часи', () => {
    const run = () => {
      const { ctx, rec } = mockCtx();
      const bus = makeBus(ctx);
      for (let s = 0; s < 16; s++) playStep(ctx, bus, THEMES.battle[0], 13, s, s * 0.12, 0.12);
      return JSON.stringify([rec.osc, rec.src]);
    };
    expect(run()).toBe(run());
  });
});

describe('кілька тем на сцену (п28.5, ADR-0232; рішення власника «Так, усі три», «Вдень гри»)', () => {
  it('геосцена — три теми, бій — дві, старт — одна; перші — чинні теми п27.5', () => {
    expect(THEMES.start.map((t) => t.name)).toEqual(['Неонова затока']);
    expect(THEMES.geo.map((t) => t.name)).toEqual(['Місто під дощем', 'Ранок над затокою', 'Пара над Промзоною']);
    expect(THEMES.battle.map((t) => t.name)).toEqual(['Розрив', 'Вогонь на дахах']);
  });
  it('«Ранок над затокою» — мажорна, світліша й швидша за інші теми геосцени', () => {
    const [rain, sunny, steam] = THEMES.geo;
    expect(sunny.bpm).toBe(112);
    for (const th of [rain, steam]) {
      expect(sunny.bpm).toBeGreaterThan(th.bpm);
      expect(sunny.cutoff).toBeGreaterThan(th.cutoff);
    }
    // мажор: перший акорд — до мажор (велика терція над коренем)
    const [root, ...pad] = sunny.chords[0];
    expect(pad.map((m) => (m - root + 120) % 12).sort((a, b) => a - b)).toEqual([0, 4, 7]);
    expect(THEMES.battle[1].bpm).toBeGreaterThan(THEMES.battle[0].bpm);
  });
  it('тема геосцени за годиною: 06:00–20:00 — «Ранок», уночі — дощ і пара по черзі за добою, коли ніч почалась', () => {
    expect([DAY_FROM, DAY_TO]).toEqual([360, 1200]);
    const name = (m: number) => THEMES.geo[geoThemeIndex(m)].name;
    expect(name(0)).toBe('Місто під дощем'); // 00:00 доби 1 — перша ніч партії, тема доби 1
    expect(name(359)).toBe('Місто під дощем');
    expect(name(360)).toBe('Ранок над затокою');
    expect(name(1199)).toBe('Ранок над затокою');
    expect(name(1200)).toBe('Місто під дощем'); // 20:00 доби 1 — непарна доба
    expect(name(1440 + 300)).toBe('Місто під дощем'); // 05:00 доби 2 — та сама ніч доби 1
    expect(name(1440 + 1200)).toBe('Пара над Промзоною'); // 20:00 доби 2 — парна доба
    expect(name(2 * 1440 + 60)).toBe('Пара над Промзоною'); // 01:00 доби 3 — ніч доби 2
    expect(name(2 * 1440 + 720)).toBe('Ранок над затокою');
    expect(name(2 * 1440 + 1200)).toBe('Місто під дощем'); // 20:00 доби 3
  });
  it('271 (д): одна тема всю ніч — від 20:00 до 06:00 тема не змінюється, зокрема опівночі', () => {
    for (let d = 0; d < 6; d++) {
      const dusk = d * 1440 + DAY_TO;
      const theme = geoThemeIndex(dusk);
      for (let m = dusk; m < dusk + 1440 - DAY_TO + DAY_FROM; m++) expect(geoThemeIndex(m), String(m)).toBe(theme);
      expect(geoThemeIndex(dusk + 1440 - DAY_TO + DAY_FROM)).toBe(1); // 06:00 — ранок
      expect(geoThemeIndex(dusk + 1440)).not.toBe(theme); // наступна ніч — інша тема
    }
  });
  it('тема бою — за сідом місії: той самий брифінг — та сама тема, обидві теми трапляються', () => {
    const b = (probeId: string, minute: number) => battleThemeIndex({ probeId, minute });
    expect(b('probe3', 1830)).toBe(b('probe3', 1830));
    const seen = new Set<number>();
    for (let m = 0; m < 40; m++) seen.add(b('probe1', m * 30));
    expect([...seen].sort()).toEqual([0, 1]);
  });
  it('musicVariant: старт — 0, геосцена — за хвилиною партії, бій — за брифінгом; без партії чи місії — 0', () => {
    const mission = { briefing: { probeId: 'база', minute: 4000 } };
    expect(musicVariant('start', 700, mission)).toBe(0);
    expect(musicVariant('geo', 700, null)).toBe(1);
    expect(musicVariant('geo', null, null)).toBe(0);
    expect(musicVariant('battle', 700, mission)).toBe(battleThemeIndex(mission.briefing));
    expect(musicVariant('battle', 700, null)).toBe(0);
    // п61.4: кінцівка — «Світанок» за перемогу, «Попіл» за поразку чи евакуацію
    expect(musicVariant('end', 700, mission, 'перемога')).toBe(0);
    expect(musicVariant('end', 700, mission, 'поразка')).toBe(1);
    expect(musicVariant('end', 700, mission, 'евакуйовано')).toBe(1);
    expect(musicVariant('boss', 700, mission)).toBe(0);
    expect(musicVariant('siege', 700, mission)).toBe(0);
  });
  it('п61.4: нові теми — «Пульс Брами» ≈ 132 важча за «Вогонь на дахах», «Дзвони облоги» ≈ 96, кінцівки', () => {
    expect(THEMES.boss.map((t) => t.name)).toEqual(['Пульс Брами']);
    expect(THEMES.siege.map((t) => t.name)).toEqual(['Дзвони облоги']);
    expect(THEMES.end.map((t) => t.name)).toEqual(['Світанок', 'Попіл']);
    const [pulse, roofs] = [THEMES.boss[0], THEMES.battle[1]];
    expect(pulse.bpm).toBe(132);
    expect(roofs.bpm).toBe(132);
    const hits = (p: string) => [...p].filter((c) => c !== '.').length;
    expect(hits(pulse.kick)).toBeGreaterThan(hits(roofs.kick)); // важчі барабани
    expect(hits(pulse.bass)).toBeGreaterThan(hits(roofs.bass)); // і бас
    expect(pulse.cutoff).toBeLessThan(roofs.cutoff);
    expect(THEMES.siege[0].bpm).toBe(96);
    for (const th of THEMES.end) expect(th.drumsFrom).toBe(16);
  });
  it('інша тема тієї самої сцени — лише в кінці петлі (16 тактів), не посеред неї', () => {
    const r = rig({ scene: 'geo' });
    r.music.gesture();
    expect(r.music.track()).toBe('Місто під дощем');
    r.st.v = 1; // настав день гри
    const sd = 60 / THEMES.geo[0].bpm / 4;
    const run = (until: number) => {
      while (r.ctx.currentTime < until) {
        r.ctx.currentTime += 0.06;
        r.timers[0].cb();
      }
    };
    run(sd * 16 * 8);
    expect(r.music.track()).toBe('Місто під дощем'); // посеред петлі — та сама тема
    const n = r.rec.osc.length;
    run(0.05 + sd * 256 + 0.1);
    expect(r.music.track()).toBe('Ранок над затокою');
    // перший крок нової теми — на межі петлі: бас «Ранку» (до мажор — C2) на самій межі
    const edge = 0.05 + 256 * sd;
    const atEdge = r.rec.osc.slice(n).filter((o) => Math.abs(o.start - edge) < 1e-6 && o.type === 'sawtooth');
    expect(atEdge.map((o) => o.f)).toContainEqual(midiFreq(36));
    expect(r.music.playing()).toBe('geo');
  });
  it("зміна сцени бере тему нової сцени одразу на межі такту; номер поза переліком (і від'ємний) — за модулем", () => {
    const r = rig({ scene: 'geo' });
    r.st.v = 3; // 3 % 3 = 0
    r.music.gesture();
    expect(r.music.track()).toBe('Місто під дощем');
    r.st.scene = 'battle';
    r.st.v = 1;
    const sd = 60 / THEMES.geo[0].bpm / 4;
    while (r.ctx.currentTime < sd * 17) {
      r.ctx.currentTime += 0.06;
      r.timers[0].cb();
    }
    expect(r.music.track()).toBe('Вогонь на дахах');
    r.music.toggle();
    r.st.v = -1; // −1 — остання тема сцени
    r.music.toggle();
    expect(r.music.track()).toBe('Вогонь на дахах');
    r.st.scene = 'geo';
    r.music.toggle();
    r.music.toggle();
    expect(r.music.track()).toBe('Пара над Промзоною');
    r.music.toggle();
    expect(r.music.track()).toBeNull();
  });
  it('номер 0 — перша (чинна) тема сцени, як на п27.5', () => {
    const r = rig({ scene: 'battle' });
    r.music.gesture();
    expect(r.music.track()).toBe('Розрив');
  });
});

describe('планувальник (createMusic)', () => {
  it('п61.4: кінцівка — 2 такти один раз, далі тиша; нова сцена — знову грає з першого такту', () => {
    for (const [v, name] of [
      [0, 'Світанок'],
      [1, 'Попіл'],
    ] as const) {
      const r = rig({ scene: 'end' });
      r.st.v = v;
      r.music.gesture();
      expect(r.music.track()).toBe(name);
      const th = THEMES.end[v];
      const sd = 60 / th.bpm / 4;
      const run = (until: number) => {
        while (r.ctx.currentTime < until) {
          r.ctx.currentTime += 0.06;
          r.timers[0].cb();
        }
      };
      run(sd * 24);
      expect(r.music.track()).toBe(name);
      run(sd * 33);
      const n = r.rec.osc.length;
      expect(r.music.track()).toBeNull(); // зіграно — тиша
      expect(r.music.playing()).toBe('end');
      expect(r.rec.osc.every((o) => o.start < 0.05 + sd * 32 + sd * 3 + 1e-6)).toBe(true); // нот після 2 тактів немає (крім відлуння)
      run(sd * 200);
      expect(r.rec.osc.length).toBe(n); // не петля
      // аудит PR #1035: пауза (сховано вкладку, тумблер) і повернення — кінцівку не повторено
      r.st.audible = false;
      r.music.sync();
      r.st.audible = true;
      r.music.sync();
      r.music.toggle();
      r.music.toggle();
      run(sd * 215);
      expect(r.rec.osc.length).toBe(n);
      r.st.scene = 'geo';
      r.st.v = 0;
      const at = r.ctx.currentTime;
      run(at + sd + 0.07); // один крок, не такт
      expect(r.music.track()).toBe('Місто під дощем'); // у тиші — одразу, не чекаючи такту кінцівки
      expect(r.rec.osc.length).toBeGreaterThan(n);
      // наступне вікно результату — кінцівка знову звучить
      r.st.scene = 'end';
      r.st.v = v;
      r.music.sync();
      run(r.ctx.currentTime + (60 / THEMES.geo[0].bpm / 4) * 17);
      expect(r.music.track()).toBe(name);
      // вимкнена «Музика» — жодної ноти (критерій 8)
      r.music.toggle();
      const m = r.rec.osc.length;
      expect(r.timers.length).toBeGreaterThan(0);
      expect(r.music.playing()).toBeNull();
      expect(r.rec.osc.length).toBe(m);
      expect(r.rec.osc.length).toBeGreaterThan(n);
    }
  });
  it('без жесту — тиша; перший жест — тема сцени з наростанням до MUSIC_GAIN', () => {
    const r = rig({ scene: 'geo' });
    r.music.sync();
    expect(r.music.playing()).toBeNull();
    expect(r.timers).toHaveLength(0);
    r.music.gesture();
    expect(r.music.playing()).toBe('geo');
    expect(r.timers).toEqual([{ cb: expect.any(Function), ms: 60 }]);
    expect(r.rec.master).toEqual([
      { v: 0.0001, t: 0 },
      { v: -1, t: 0 },
      { v: 0.0001, t: 0 },
      { v: MUSIC_GAIN, t: 0.4 },
    ]);
    expect(r.rec.osc.length).toBeGreaterThan(0);
    expect(r.rec.osc.every((o) => o.start >= 0.05 && o.start < 0.3 + 0.1 * 3 + 0.01)).toBe(true); // наперед ≤ 0,3 с (+ відлуння)
  });
  it('повторний жест чи sync, поки грає, — без другого таймера', () => {
    const r = rig();
    r.music.gesture();
    r.music.gesture();
    r.music.sync();
    expect(r.timers).toHaveLength(1);
  });
  it('зміна сцени — на межі такту: тема бою починається з першого такту', () => {
    const r = rig({ scene: 'start' });
    r.music.gesture();
    r.st.scene = 'battle';
    const sd = 60 / THEMES.start[0].bpm / 4;
    const run = (until: number) => {
      while (r.ctx.currentTime < until) {
        r.ctx.currentTime += 0.06; // тік планувальника — 60 мс
        r.timers[0].cb();
      }
    };
    run(sd * 8);
    expect(r.music.playing()).toBe('start'); // посеред такту — та сама тема
    const tri = r.rec.osc.length;
    run(sd * 16);
    expect(r.music.playing()).toBe('battle'); // перший крок наступного такту вже заплановано темою бою
    // Тема бою — з першого такту: арпеджіо бою (з 3-го такту) — не раніше двох тактів бою від межі
    const edge = 0.05 + 16 * sd;
    const sdB = 60 / THEMES.battle[0].bpm / 4;
    run(edge + 40 * sdB);
    const arp = r.rec.osc.slice(tri).filter((o) => o.type === 'triangle' && o.f > 250 && o.start >= edge - 1e-9); // тон малого — 190 Гц
    expect(arp.length).toBeGreaterThan(0);
    expect(Math.min(...arp.map((o) => o.start))).toBeCloseTo(edge + 32 * sdB, 6);
    const kick = r.rec.osc.slice(tri).filter((o) => o.type === 'sine');
    expect(Math.min(...kick.map((o) => o.start))).toBeCloseTo(edge, 6); // бочка бою — на самій межі такту
  });
  it('звук вимкнено чи вкладку сховано — таймер знято, згасання; повернення — знову грає', () => {
    const r = rig();
    r.music.gesture();
    r.ctx.currentTime = 2;
    r.st.audible = false;
    r.music.sync();
    expect(r.music.playing()).toBeNull();
    expect(r.cancel).toHaveBeenCalledWith(1);
    expect(r.rec.master.slice(-3)).toEqual([
      { v: -1, t: 2 },
      { v: MUSIC_GAIN, t: 2 },
      { v: 0.0001, t: 2.2 },
    ]);
    r.st.audible = true;
    r.music.sync();
    expect(r.music.playing()).toBe('start');
    expect(r.timers).toHaveLength(2);
  });
  it('пауза під час наростання старту: заплановане наростання скасовано — остання подія гучності — згасання', () => {
    const r = rig();
    r.music.gesture();
    r.ctx.currentTime = 0.1;
    r.music.toggle(); // тумблер «Музика» вимкнено через 0,1 с після старту
    const ev = r.rec.master;
    const cut = ev.map((e) => e.v).lastIndexOf(-1);
    // наростання до 0,4 с скасовано з 0,1 с; після скасування — лише згасання з поточної гучності
    expect(ev.slice(cut)).toEqual([
      { v: -1, t: 0.1 },
      { v: MUSIC_GAIN, t: 0.1 },
      { v: 0.0001, t: 0.1 + 0.2 },
    ]);
    expect(
      ev
        .slice(0, cut)
        .filter((e) => e.t > 0.1)
        .map((e) => e.v)
    ).toEqual([MUSIC_GAIN]); // саме те, що скасовано
  });
  it('тумблер «Музика»: типово увімкнено; вимкнення — тиша і запис «0», увімкнення — грає і «1»', () => {
    const store = memStore();
    const r = rig({ store });
    expect(r.music.enabled()).toBe(true);
    r.music.gesture();
    expect(r.music.toggle()).toBe(false);
    expect(r.music.playing()).toBeNull();
    expect(r.music.toggle()).toBe(true);
    expect(r.music.playing()).toBe('start');
    expect(store.written).toEqual(['0', '1']);
  });
  it('збережене «0» — жест не вмикає; помилки сховища — тихо, типово увімкнено', () => {
    const r = rig({ store: memStore('0') });
    r.music.gesture();
    expect(r.music.enabled()).toBe(false);
    expect(r.music.playing()).toBeNull();
    const boom = () => {
      throw new Error('сховище');
    };
    const r2 = rig({ store: { read: boom, write: boom } });
    expect(r2.music.enabled()).toBe(true);
    expect(() => r2.music.toggle()).not.toThrow();
    expect(r2.music.enabled()).toBe(false);
  });
  it('без контексту (без WebAudio чи «Звук» вимкнено) — no-op без винятків', () => {
    const r = rig({ ctx: null });
    expect(() => r.music.gesture()).not.toThrow();
    expect(r.music.playing()).toBeNull();
  });
  it('підвислий контекст — тихо будимо', () => {
    const m = mockCtx({ state: 'suspended' });
    const r = rig({ ctx: m.ctx });
    r.music.gesture();
    expect(m.rec.resume).toHaveBeenCalledTimes(1);
    r.music.gesture(); // наступний жест, поки грає, — знову будимо
    expect(m.rec.resume).toHaveBeenCalledTimes(2);
    (m.ctx as { state: string }).state = 'interrupted'; // iOS після фону чи дзвінка
    r.music.gesture();
    expect(m.rec.resume).toHaveBeenCalledTimes(3);
    (m.ctx as { state: string }).state = 'running';
    r.music.gesture();
    expect(m.rec.resume).toHaveBeenCalledTimes(3);
  });
  it('відставання годинника (пригальмована вкладка) — без лавини нот: планується лише вікно наперед', () => {
    const r = rig({ scene: 'battle' });
    r.music.gesture();
    const before = r.rec.osc.length;
    r.ctx.currentTime = 100; // 100 с без тіку
    r.timers[0].cb();
    const added = r.rec.osc.slice(before);
    expect(added.length).toBeLessThan(40); // ≈ 3 кроки бою, а не ≈ 800
    expect(added.every((o) => o.start >= 100)).toBe(true);
  });
});

describe('аудіо-модуль: спільний контекст для музики', () => {
  it('context(): лінивий контекст, поки «Звук» увімкнено; вимкнено — null', () => {
    const { ctx } = mockCtx();
    const makeContext = vi.fn(() => ctx);
    let v: string | null = null;
    const s = createSound({ makeContext, store: { read: () => v, write: (x) => (v = x) } });
    expect(s.context()).toBe(ctx);
    expect(s.context()).toBe(ctx);
    expect(makeContext).toHaveBeenCalledTimes(1);
    s.toggle();
    expect(s.context()).toBeNull();
    const none = createSound({ makeContext: () => null, store: { read: () => null, write: () => {} } });
    expect(none.context()).toBeNull();
  });
});
