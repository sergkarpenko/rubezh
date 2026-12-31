// src/ui/audio.test.ts
// Тести модуля (ADR-0299): злито з audio, audio-p27.

// Шапка колишнього audio:
// П11.7 (ADR-0059): тести аудіо-модуля на моках — середовище без WebAudio
// (jsdom/node): чисті перетворювачі подій, no-op без API (typeof-гейт),
// тумблер з гілками сховища (ADR-0026: поза сейвом, тихо при помилках).
// Синтез за моком SoundContext і байт-у-байт інваріант (критерій 1) — у
// src/ui/audio-synth.test.ts разом з wiring (критерій 2 повністю).

import { describe, expect, it, vi } from 'vitest';
import { type GameEvent, RIFLE } from '../core/combat';
import type { GeoEvent } from '../core/geo';
import {
  battleSounds,
  createSound,
  geoSounds,
  type SoundStore,
  researchSounds,
  shotSound,
  SOUND_NAMES,
  soundOrder,
  unitLookup,
  type SoundContext,
  type SoundName,
  type SoundUnit,
  type UnitLookup,
} from './audio';
import { GOLEM_CANNON } from '../core/enemies';
import type { ResearchEvent } from '../core/research';
import { MACHINE_GUN, SHOTGUN, SNIPER_RIFLE, STEAM_GUN } from '../core/weapons';

describe('audio: audio', () => {
  const evB = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
  const evG = (e: Partial<GeoEvent> & { type: GeoEvent['type'] }): GeoEvent => e as GeoEvent;

  const memStore = (initial: string | null = null): SoundStore & { written: string[] } => {
    const s = { value: initial, written: [] as string[] };
    return {
      read: () => s.value,
      write: (v) => {
        s.written.push(v);
        s.value = v;
      },
      get written() {
        return s.written;
      },
    };
  };

  describe('battleSounds/geoSounds: подія → набір звуків (ADR-0059)', () => {
    it('постріл: звук режиму; влучання — додатковий «удар»', () => {
      expect(battleSounds(evB({ type: 'shot', mode: 'snap', hit: true }))).toEqual(['shot-snap', 'hit']);
      expect(battleSounds(evB({ type: 'shot', mode: 'aimed', hit: false }))).toEqual(['shot-aimed']);
      expect(battleSounds(evB({ type: 'shot', mode: 'auto', hit: true }))).toEqual(['shot-auto', 'hit']);
    });
    it('смерть і рух — звук; хід і дозор — без звуку (п27.6: лікування й граната — свої звуки, describe audio-p27)', () => {
      expect(battleSounds(evB({ type: 'death' }))).toEqual(['death']);
      expect(battleSounds(evB({ type: 'move' }))).toEqual(['move']);
      expect(battleSounds(evB({ type: 'turn' }))).toEqual([]);
      expect(battleSounds(evB({ type: 'overwatch' }))).toEqual([]);
    });
    it('геосцена: виявлення НЛО, перемога/поразка місії; туман — тихо', () => {
      expect(geoSounds(evG({ type: 'probe_detected' }))).toEqual(['detect']);
      expect(geoSounds(evG({ type: 'mission_won' }))).toEqual(['win']);
      expect(geoSounds(evG({ type: 'mission_lost' }))).toEqual(['lose']);
      expect(geoSounds(evG({ type: 'day' }))).toEqual([]);
      expect(geoSounds(evG({ type: 'probe_spawned' }))).toEqual([]);
      expect(geoSounds(evG({ type: 'probe_move' }))).toEqual([]);
    });
  });

  describe('typeof-гейт: без WebAudio — no-op без винятків (ADR-0063: headless)', () => {
    it('без API: play/battleEvent/geoEvent не кидають; гейт спрацьовує один раз', () => {
      const makeContext = vi.fn(() => null);
      const s = createSound({ makeContext, store: memStore() });
      expect(() => {
        s.play('click');
        s.play('shot-snap');
        s.battleEvent(evB({ type: 'shot', mode: 'auto', hit: true }));
        s.geoEvent(evG({ type: 'probe_detected' }));
      }).not.toThrow();
      expect(makeContext).toHaveBeenCalledTimes(1);
    });
    it('дефолтна фабрика в середовищі тесту (без AudioContext) — no-op', () => {
      const s = createSound();
      expect(s.enabled()).toBe(true); // сховище недоступне/порожнє — тихо, дефолт «увімкнено»
      expect(() => s.play('click')).not.toThrow();
    });
    it('вимкнений тумблер: контекст не створюється взагалі', () => {
      const makeContext = vi.fn(() => null);
      const s = createSound({ makeContext, store: memStore('0') });
      expect(s.enabled()).toBe(false);
      s.play('click');
      expect(makeContext).not.toHaveBeenCalled();
    });
  });

  describe('тумблер і сховище (ADR-0026: localStorage поза сейвом, тихо)', () => {
    it('дефолт — увімкнено; toggle перемикає і персистить rubezh.settings.sound (П12.3)', () => {
      const store = memStore();
      const s = createSound({ makeContext: () => null, store });
      expect(s.enabled()).toBe(true);
      expect(s.toggle()).toBe(false);
      expect(store.written).toEqual(['0']);
      expect(s.toggle()).toBe(true);
      expect(store.written).toEqual(['0', '1']);
    });
    it('збережений вимкнений стан читається при створенні', () => {
      const s = createSound({ makeContext: () => null, store: memStore('0') });
      expect(s.enabled()).toBe(false);
      const s2 = createSound({ makeContext: () => null, store: memStore('1') });
      expect(s2.enabled()).toBe(true);
    });
    it('сховище кидає — тихо: створення і toggle не падають (без повідомлень)', () => {
      const boom = () => {
        throw new Error('storage blocked');
      };
      const s = createSound({ makeContext: () => null, store: { read: boom, write: boom } });
      expect(s.enabled()).toBe(true); // помилка читання — тихо, дефолт
      expect(() => s.toggle()).not.toThrow();
      expect(s.enabled()).toBe(false); // у сесії тумблер працює, персист мовчки пропущено
    });
  });

  // Синтез (рецепти за моком SoundContext) і байт-у-байт інваріант —
  // audio-synth.test.ts у коміті wiring: тести йдуть разом із точками викликів.
  // Фолбек-міграція ключа (rubezh.sound → rubezh.settings.sound, П12.3) — у
  // src/ui/settings.test.ts: browserStore живе на localStorage (jsdom).

  // Т.72 (рішення власника 18.11.2026): звук евакуації — висхідний «підйом».
  describe('Т.72: звук евакуації', () => {
    it('Т.72: подія evac_unit — звук «evac»', () => {
      expect(battleSounds(evB({ type: 'evac_unit' }))).toEqual(['evac']);
    });
  });
});

// п27.6 (ADR-0220 п. 15, ADR-0225): звуки зброї, ворогів, ролей, міста й бази — чисті перетворювачі подій і рецепти
// за моком контексту (середовище без WebAudio).
describe('audio: audio-p27', () => {
  const ev = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
  const op = (weapon = RIFLE, turret = false): SoundUnit => ({ side: 'player', weapon, ...(turret ? { turret: true } : {}) });
  const foe = (kind?: SoundUnit['kind']): SoundUnit => ({ side: 'alien', weapon: GOLEM_CANNON, ...(kind ? { kind } : {}) });
  const lookup =
    (m: Record<string, SoundUnit>): UnitLookup =>
    (id) =>
      m[id];

  interface Rec {
    osc: { type: string; f0: number; start: number }[];
    src: number[];
    gainInit: number[];
    resume: ReturnType<typeof vi.fn>;
  }
  function mock(state = 'running'): { ctx: SoundContext; rec: Rec } {
    const rec: Rec = { osc: [], src: [], gainInit: [], resume: vi.fn() };
    const param = (on?: (v: number) => void) => ({
      value: 1,
      setValueAtTime(v: number) {
        on?.(v);
      },
      exponentialRampToValueAtTime() {},
    });
    const ctx: SoundContext = {
      currentTime: 0,
      sampleRate: 8000,
      state,
      destination: 'dest',
      resume: rec.resume as () => void,
      createOscillator: () => {
        const o = { type: '', f0: 0, start: -1 };
        rec.osc.push(o);
        let first = true;
        return {
          get type() {
            return o.type;
          },
          set type(v: string) {
            o.type = v;
          },
          frequency: param((v) => {
            if (first) o.f0 = v;
            first = false;
          }),
          connect: () => ({}),
          start: (t: number) => (o.start = t),
          stop: () => {},
        };
      },
      createGain: () => {
        const g = { gain: param(), connect: () => ({}) };
        const i = rec.gainInit.length;
        rec.gainInit.push(1);
        Object.defineProperty(g.gain, 'value', {
          get: () => rec.gainInit[i],
          set: (v: number) => (rec.gainInit[i] = v),
        });
        return g;
      },
      createBuffer: (_ch: number, len: number) => {
        const d = new Float32Array(len);
        return { getChannelData: () => d };
      },
      createBufferSource: () => ({ buffer: null, connect: () => ({}), start: (t: number) => rec.src.push(t), stop: () => {} }),
    };
    return { ctx, rec };
  }
  const on = { read: () => '1', write: () => {} };

  describe('п27.6: подія → звук за стрільцем, дією й подією міста', () => {
    it('постріл оперативника — за зброєю «Кузні»; «Гарт», «Гейзер» і без даних — звук режиму', () => {
      expect(shotSound('snap', op(SHOTGUN))).toBe('shot-shotgun');
      expect(shotSound('aimed', op(SNIPER_RIFLE))).toBe('shot-sniper');
      expect(shotSound('auto', op(MACHINE_GUN))).toBe('shot-mg');
      expect(shotSound('aimed', op(RIFLE))).toBe('shot-aimed');
      for (const m of ['snap', 'aimed', 'auto'] as const) expect(shotSound(m, op(STEAM_GUN))).toBe(shotSound(m, op(RIFLE))); // ADR-0376 EARS 1
      expect(shotSound('auto')).toBe('shot-auto');
      expect(shotSound('snap', op(RIFLE, true))).toBe('turret');
    });
    it('постріл ворога — за типом: удар гончака — кігті, демон — і без поля kind', () => {
      expect(shotSound('snap', foe('hound'))).toBe('claws');
      expect(shotSound('snap', foe('golem'))).toBe('golem');
      expect(shotSound('aimed', foe('eye'))).toBe('eye');
      expect(shotSound('auto', foe('demon'))).toBe('demon');
      expect(shotSound('auto', foe())).toBe('demon');
    });
    it('battleSounds: стрілець з юніта бою; влучання — «удар»; без довідника — як до п27.6', () => {
      const look = lookup({ g: foe('hound'), s: op(SHOTGUN) });
      expect(battleSounds(ev({ type: 'shot', shooterId: 'g', mode: 'snap', hit: true }), look)).toEqual(['claws', 'hit']);
      expect(battleSounds(ev({ type: 'shot', shooterId: 's', mode: 'snap', hit: false }), look)).toEqual(['shot-shotgun']);
      expect(battleSounds(ev({ type: 'shot', shooterId: 'x', mode: 'aimed', hit: false }), look)).toEqual(['shot-aimed']);
      expect(battleSounds(ev({ type: 'shot', shooterId: 'g', mode: 'snap', hit: true }))).toEqual(['shot-snap', 'hit']);
      expect(battleSounds(ev({ type: 'barrel_shot', shooterId: 's', mode: 'snap', hit: true }), look)).toEqual(['shot-shotgun']);
    });
    it('граната й бочка, ролі й витратники, поява з розриву; хід і дозор — тихо', () => {
      expect(battleSounds(ev({ type: 'grenade', hits: [] }))).toEqual(['grenade']);
      expect(battleSounds(ev({ type: 'grenade', hits: [], barrel: true }))).toEqual(['barrel']);
      expect(battleSounds(ev({ type: 'field_aid' }))).toEqual(['field-aid']);
      expect(battleSounds(ev({ type: 'heal' }))).toEqual(['field-aid']);
      expect(battleSounds(ev({ type: 'dash' }))).toEqual(['dash']);
      expect(battleSounds(ev({ type: 'precise_shot' }))).toEqual(['precise']);
      expect(battleSounds(ev({ type: 'stim' }))).toEqual(['stim']);
      expect(battleSounds(ev({ type: 'shield' }))).toEqual(['shield']);
      // п29.3 (ADR-0237): лікування заклинача — «польова допомога»; розкриття привида — тихо; п29.10 (280 (а)): «Оберіг» — свій
      expect(battleSounds(ev({ type: 'ward' }))).toEqual(['ward']);
      expect(battleSounds(ev({ type: 'ward_hit' }))).toEqual(['ward']);
      expect(battleSounds(ev({ type: 'mend' }))).toEqual(['field-aid']);
      expect(battleSounds(ev({ type: 'unveil' }))).toEqual([]);
      expect(battleSounds(ev({ type: 'reinforce' }))).toEqual(['rift']);
      expect(battleSounds(ev({ type: 'anchor_call' }))).toEqual(['rift']);
      for (const t of ['turn', 'overwatch', 'charge', 'reinforce_warn'] as const) expect(battleSounds(ev({ type: t }))).toEqual([]);
    });
    it('геосцена: виліт перехоплювача й інцидент; база: приміщення готове, протокол', () => {
      expect(geoSounds({ type: 'intercept_start' } as GeoEvent)).toEqual(['launch']);
      expect(geoSounds({ type: 'incident_spawned' } as GeoEvent)).toEqual(['incident']);
      expect(geoSounds({ type: 'incident_won' } as GeoEvent)).toEqual([]);
      // Т.422 (#783): «Обряд» і «Штурм району» — той самий звук інциденту; пропущений штурм — без звуку
      expect(geoSounds({ type: 'rite_spawned' } as GeoEvent)).toEqual(['incident']);
      expect(geoSounds({ type: 'storm_spawned' } as GeoEvent)).toEqual(['incident']);
      expect(geoSounds({ type: 'storm_missed' } as GeoEvent)).toEqual([]);
      expect(researchSounds({ type: 'built' } as ResearchEvent)).toEqual(['built']);
      expect(researchSounds({ type: 'project_completed' } as ResearchEvent)).toEqual(['protocol']);
      expect(researchSounds({ type: 'build' } as ResearchEvent)).toEqual([]);
    });
  });

  describe('п27.6: рецепти й серія', () => {
    it('47 звуків без повторів; кожен грає щонайменше один голос', () => {
      expect(new Set(SOUND_NAMES).size).toBe(47); // ADR-0379: + «Жайвора» збито, Погляд Розриву; п29.10: + снаряд, струмінь, шашка, глушник, трутень, привид, «Оберіг»; п50.2: + «Диверсія»; п82.3: + запуск і зникнення «Жайвора»; ADR-0368: + «Кріт», пастку помічено й знято
      for (const n of SOUND_NAMES) {
        const m = mock();
        createSound({ makeContext: () => m.ctx, store: on }).play(n);
        expect(m.rec.osc.length + m.rec.src.length, n).toBeGreaterThan(0);
      }
    });
    it('гучність кожного голосу до старту — 0 (без клацання на межі зсуву серії)', () => {
      const m = mock();
      const s = createSound({ makeContext: () => m.ctx, store: on });
      for (const n of SOUND_NAMES) s.play(n);
      expect(m.rec.gainInit.every((v) => v === 0)).toBe(true);
    });
    it("звуки міста й бази — точкові (одразу, без зсуву серії бою), усі п'ять", () => {
      const first: Record<string, number> = { built: 330, protocol: 440, incident: 880, story: 392, launch: 70 };
      for (const [n, f] of Object.entries(first)) {
        const m = mock();
        const s = createSound({ makeContext: () => m.ctx, store: on });
        s.play('shot-shotgun'); // займає слот серії
        s.play(n as SoundName);
        expect(m.rec.osc.find((o) => o.f0 === f)!.start, n).toBe(0);
      }
    });
    it('влучання — у парі з будь-яким пострілом, і з ударом кігтів гончака (не на слоті попереднього пострілу)', () => {
      const m = mock();
      const s = createSound({ makeContext: () => m.ctx, store: on });
      const look = lookup({ a: op(RIFLE), g: foe('hound') });
      s.battleEvent(ev({ type: 'shot', shooterId: 'a', mode: 'snap', hit: false }), look);
      s.battleEvent(ev({ type: 'shot', shooterId: 'g', mode: 'snap', hit: true }), look);
      const hit = m.rec.osc.find((o) => o.type === 'triangle' && o.f0 === 150)!; // «удар»
      const claw = m.rec.osc.find((o) => o.type === 'sawtooth' && o.f0 === 1200)!;
      expect(claw.start).toBeCloseTo(0.12, 9);
      expect(hit.start).toBeCloseTo(0.12, 9);
    });
    it('серія: кулі «Града» — щільно (0,09 с), вибух — довгий слот (0,3 с), влучання — в парі з пострілом', () => {
      const m = mock();
      const s = createSound({ makeContext: () => m.ctx, store: on });
      s.battleEvent(ev({ type: 'shot', shooterId: 'm', mode: 'auto', hit: true }), lookup({ m: op(MACHINE_GUN) }));
      s.battleEvent(ev({ type: 'shot', shooterId: 'm', mode: 'auto', hit: false }), lookup({ m: op(MACHINE_GUN) }));
      s.play('grenade');
      s.play('dash');
      const starts = (f: number): number[] => m.rec.osc.filter((o) => o.f0 === f).map((o) => o.start);
      expect(starts(110)).toEqual([0, 0.09]); // square кулі «Града»
      expect(starts(150)).toEqual([0]); // «удар» — разом з першою кулею
      expect(starts(90)).toEqual([0.18]); // гул гранати
      expect(starts(200)[0]).toBeCloseTo(0.48, 9); // «Ривок» — після довгого слота вибуху
    });
    it('261 (а): контекст iOS «interrupted» будиться, як і «suspended»; «closed» — ні', () => {
      for (const [state, n] of [
        ['interrupted', 1],
        ['suspended', 1],
        ['closed', 0],
        ['running', 0],
      ] as const) {
        const m = mock(state);
        createSound({ makeContext: () => m.ctx, store: on }).play('click');
        expect(m.rec.resume, state).toHaveBeenCalledTimes(n);
      }
    });
    it('researchEvent і battleEvent з довідником — грають через тумблер; вимкнено — тиша', () => {
      const m = mock();
      const s = createSound({ makeContext: () => m.ctx, store: { read: () => '0', write: () => {} } });
      s.researchEvent({ type: 'built' } as ResearchEvent);
      s.battleEvent(ev({ type: 'dash' }), () => undefined);
      expect(m.rec.osc).toHaveLength(0);
      s.toggle();
      s.researchEvent({ type: 'project_completed' } as ResearchEvent);
      expect(m.rec.osc.map((o) => o.f0)).toEqual([440, 523.25, 659.25, 880]);
    });
  });

  describe('п27.6: порядок звуків пачки і довідник юнітів (аудит PR #595)', () => {
    it('смерті й «Щит» перед пострілом чи вибухом, що їх спричинив, звучать після нього', () => {
      const d = (id: string): GameEvent => ev({ type: 'death', unitId: id, killerId: 's' });
      const g = ev({ type: 'grenade', unitId: 's', hits: [] });
      expect(soundOrder([d('a1'), d('a2'), g]).map((e) => e.type)).toEqual(['grenade', 'death', 'death']);
      const sh = ev({ type: 'shot', shooterId: 'a', mode: 'snap', hit: true });
      expect(soundOrder([ev({ type: 'shield' }), sh]).map((e) => e.type)).toEqual(['shot', 'shield']);
      expect(soundOrder([ev({ type: 'ward_hit' }), sh]).map((e) => e.type)).toEqual(['shot', 'ward_hit']); // п29.3 (аудит PR #612)
      expect(soundOrder([d('a1'), ev({ type: 'barrel_shot' }), ev({ type: 'move' })]).map((e) => e.type)).toEqual([
        'barrel_shot',
        'death',
        'move',
      ]);
      // п30.8 (аудит PR #629): «Щит» бійця перед «Хвилею Голосу» звучить після неї; смерть — слідом, як у лозі
      const wave = ev({ type: 'voice_wave', unitId: 'avatar', hits: [] });
      expect(soundOrder([ev({ type: 'shield' }), wave, d('s1')]).map((e) => e.type)).toEqual(['voice_wave', 'shield', 'death']);
      // без причини після серії — порядок як у лозі
      expect(soundOrder([ev({ type: 'move' }), d('a1'), ev({ type: 'turn' })]).map((e) => e.type)).toEqual(['move', 'death', 'turn']);
      expect(soundOrder([d('a1')]).map((e) => e.type)).toEqual(['death']);
    });
    it('unitLookup: юніт за id з переліку бою; без місії — нікого', () => {
      const u = { id: 'g', ...foe('golem') };
      expect(unitLookup([u])('g')).toBe(u);
      expect(unitLookup([u])('x')).toBeUndefined();
      expect(unitLookup(undefined)('g')).toBeUndefined();
    });
  });
});
