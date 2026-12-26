// @vitest-environment jsdom
// src/ui/ambient.test.ts
// Тести модуля (ADR-0299): злито з ambient, ambient-lights-t421.

// Шапка колишнього ambient:
// П14.8 (ADR-0073): тести рушія ambient-шару. Гейти й бюджет: typeof-гейт rAF
// (0 кадрів без rAF — прецедент П6.16), гейт видимості документа (фон — 0
// перерисовок, ADR-0029 як базовий режим), тротлер ≤ 10 fps (інтервали ≥
// AMBIENT_FRAME_MS), тумблер rubezh.settings.ambient поза сейвом (ADR-0026,
// патерн звуку ADR-0059: дефолт увімк, помилки сховища — тихо). Детермінізм
// ефектів (ADR-0003): чисті функції прогресу — той самий t = та сама альфа,
// жодного Math.random. Еквівалентність логу (критерій П14.8) і малювальники
// ефектів — у секціях нижче (патерн audio-synth.test.ts).

import { beforeEach, describe, expect, it, beforeAll } from 'vitest';
import {
  AMBIENT_FRAME_MS,
  AMBIENT_FPS_MAX,
  AMBIENT_HP_FRACTION,
  AMBIENT_KEY,
  AMBIENT_MAX_EFFECTS,
  BREATH_MS,
  breathAmount,
  createAmbient,
  hpGlowAlpha,
  paintBattleAmbient,
  paintGeoAmbient,
  radarSweepAngle,
  wallPulseAlpha,
  type AmbientStore,
  type AmbientUnitView,
  GEO_LIGHTS_PERIODS_MS,
  REGION_BREATH_MS,
  geoLightsLevels,
  paintGeoLightsAmbient,
  paintRegionBreathAmbient,
  regionBreathAlpha,
  nodeGlowAlpha,
  paintNodeGlowAmbient,
} from './ambient';
import { createGame, endTurn, makeUnit, moveUnit, mulberry32, resolveAttack, type GameState, type StatefulRng } from '../core/combat';
import { advanceTime } from '../core/geo';
import { createParty, serializeParty } from '../core/save';
import { initGeoLights, initGeoMap, isGeoLightsReady } from '../render';

describe('ambient: ambient', () => {
  // --- Мок-контекст малювання: журнал Canvas-викликів (патерн П6.14) ---

  function mockCtx(): { ctx: CanvasRenderingContext2D; ops: string[] } {
    const ops: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...args: unknown[]) => {
            ops.push(String(p) + '(' + args.map(String).join(',') + ')');
            return undefined;
          },
        set: (_t, p, v) => {
          ops.push('set:' + String(p) + '=' + String(v));
          return true;
        },
      }
    );
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
  }

  // Клітинка сцени бою (стіна/підлога).
  const cell = (x: number, y: number, blocked = false): { x: number; y: number; blocked: boolean; visible: boolean } => ({
    x,
    y,
    blocked,
    visible: true,
  });

  const unit = (x: number, y: number, hp: number, maxHp: number): AmbientUnitView => ({ at: { x, y }, hp, maxHp });

  const battleScene = (cells: readonly { x: number; y: number; blocked: boolean }[], units: readonly AmbientUnitView[]) => ({
    cell: 48,
    cw: 960,
    ch: 960,
    cells: cells.map((c) => ({ ...c, visible: true })),
    units,
  });

  const geoScene = (base: { x: number; y: number }) => ({
    cell: 48,
    cw: 768,
    ch: 384,
    base,
  });

  // Поранений бій (сцена з пораненими обох сторін) для тестів hp-glow.
  const wounded = (): AmbientUnitView[] => [
    unit(2, 2, 1, 10), // 0.1 < 0.35 — світиться
    unit(3, 2, 3, 10), // 0.3 < 0.35 — світиться
    unit(4, 2, 4, 10), // 0.4 — ні
    unit(5, 2, 10, 10), // повний — ні
  ];

  // --- Харнес: фейковий планувальник rAF + фейковий wall-clock ---

  interface Harness {
    hasRaf(): boolean;
    schedule(cb: (now: number) => void): unknown;
    cancel(h: unknown): void;
    now(): number;
    visible(): boolean;
    active(): boolean;
    repaint(): void;
    // керування фейковим планувальником (тільки у тестах)
    step(dt: number): void; // «кадр браузера»: t += dt, викликати запланований кадр
    scheduled(): number; // скільки разів планувальник отримав запит (rAF-виклики)
    cancelled(): number; // скільки разів хендл знімали
    pending(): boolean; // чи запланований наступний кадр
    repaints: number[]; // часові мітки репейнтів (t на момент кадру)
    setVisible(v: boolean): void;
    setActive(v: boolean): void; // Т.58: партія на екрані чи стартовий екран
  }

  function makeHarness(visible = true): Harness {
    let t = 0;
    let cb: ((now: number) => void) | null = null;
    let vis = visible;
    let act = true;
    let scheduled = 0;
    let cancelled = 0;
    const repaints: number[] = [];
    return {
      hasRaf: () => true,
      schedule: (fn) => {
        scheduled++;
        cb = fn;
        return scheduled;
      },
      cancel: () => {
        cancelled++;
        cb = null;
      },
      now: () => t,
      visible: () => vis,
      active: () => act,
      repaint: () => {
        repaints.push(t);
      },
      step: (dt) => {
        t += dt;
        const f = cb;
        cb = null;
        if (f !== null) f(t); // кадр перепланувальний: цикл сам поставить наступний
      },
      scheduled: () => scheduled,
      cancelled: () => cancelled,
      pending: () => cb !== null,
      repaints,
      setVisible: (v) => {
        vis = v;
      },
      setActive: (v) => {
        act = v;
      },
    };
  }

  // Сховище в пам'яті (патерн audio.test.ts) — зламане кидає (контракт «тихо»).
  function memStore(initial: string | null = null): AmbientStore {
    let v = initial;
    return {
      read: () => v,
      write: (x) => {
        v = x;
      },
    };
  }

  function boomStore(): AmbientStore {
    const boom = (): never => {
      throw new Error('storage blocked');
    };
    return { read: boom, write: boom };
  }

  beforeEach(() => {
    localStorage.clear();
  });

  describe('П14.8: тумблер rubezh.settings.ambient (ADR-0073 п.3, патерн ADR-0059)', () => {
    it('дефолт — увімкнено; ключ rubezh.settings.ambient поза сейвом', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      expect(amb.enabled()).toBe(true);
      amb.start();
      h.step(0);
      expect(h.repaints.length).toBe(1); // увімкнено — цикл малює
    });

    it('toggle: вимк → ключ «0», цикл зупиняється; увімк → «1», продовжує без перезапуску', () => {
      const h = makeHarness();
      const store = memStore();
      const amb = createAmbient({ ...h, store });
      amb.start();
      h.step(0);
      expect(amb.toggle()).toBe(false); // вимк
      expect(store.read()).toBe('0');
      expect(h.pending()).toBe(false); // планування знято
      const before = h.repaints.length;
      h.step(AMBIENT_FRAME_MS * 3);
      expect(h.repaints.length).toBe(before); // вимкнено — 0 репейнтів (ADR-0029)
      expect(amb.toggle()).toBe(true); // увімк — без перезапуску застосунку
      expect(store.read()).toBe('1');
      h.step(0);
      expect(h.repaints.length).toBe(before + 1);
    });

    it('мінуса сесія: «0» у сховищі — ambient вимкнено з початку', () => {
      const amb = createAmbient({ ...makeHarness(), store: memStore('0') });
      expect(amb.enabled()).toBe(false);
    });

    it('браузерне сховище: реальний localStorage jsdom (дефолтний store)', () => {
      localStorage.setItem(AMBIENT_KEY, '0');
      const amb1 = createAmbient(makeHarness());
      expect(amb1.enabled()).toBe(false);
      amb1.toggle(); // увімк — персист у реальний localStorage
      expect(localStorage.getItem(AMBIENT_KEY)).toBe('1');
      const amb2 = createAmbient(makeHarness()); // «нова сесія»
      expect(amb2.enabled()).toBe(true);
    });

    it('зламане сховище — тихо: тумблер у сесії працює, винятків нема', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: boomStore() });
      expect(() => amb.toggle()).not.toThrow();
      expect(amb.enabled()).toBe(false); // у сесії перемкнувся
      expect(() => amb.toggle()).not.toThrow();
      expect(amb.enabled()).toBe(true);
      amb.start();
      h.step(0);
      expect(h.repaints.length).toBe(1); // цикл не залежить від персисту
    });
  });

  describe('П14.8: typeof-гейт rAF — 0 кадрів без requestAnimationFrame (П6.16)', () => {
    it('hasRaf=false: start не планує жодного кадру, тумблер не будить', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, hasRaf: () => false, store: memStore() });
      amb.start();
      expect(h.scheduled()).toBe(0); // 0 rAF
      expect(h.repaints.length).toBe(0); // 0 перерисовок
      amb.toggle(); // вимк/увімк — все одно 0 кадрів
      amb.toggle();
      amb.start();
      expect(h.scheduled()).toBe(0);
    });

    it('hasRaf=false: зміна тумблера не кидає (гейт першим)', () => {
      const amb = createAmbient({ ...makeHarness(), hasRaf: () => false, store: boomStore() });
      expect(() => {
        amb.start();
        amb.toggle();
      }).not.toThrow();
    });
  });

  describe('П14.8: тротлер ≤ 10 fps (ADR-0073 п.4)', () => {
    it('кадри браузера 60 Гц — репейнти не частіші за AMBIENT_FRAME_MS (≤ 10/с)', () => {
      const h = makeHarness();
      createAmbient({ ...h, store: memStore() }).start();
      const total = 1600; // 1.6 с «трого» у 16-мс кадрах
      for (let t = 0; t < total; t += 16) h.step(16);
      // інтервали між репейнтами — не менші за бюджет (частота ≤ AMBIENT_FPS_MAX)
      for (let i = 1; i < h.repaints.length; i++) {
        expect(h.repaints[i]! - h.repaints[i - 1]!).toBeGreaterThanOrEqual(AMBIENT_FRAME_MS);
      }
      // кількість — у межах бюджету на прогін (перший кадр — одразу, далі тротлер)
      expect(h.repaints.length).toBeLessThanOrEqual(Math.floor(total / AMBIENT_FRAME_MS) + 1);
      expect(AMBIENT_FRAME_MS).toBe(Math.ceil(1000 / AMBIENT_FPS_MAX)); // 100 мс — бюджет ADR-0073
      expect(h.repaints.length).toBeGreaterThan(0); // цикл реально малював
    });

    it('перший репейнт — одразу, наступний — не раніше 100 мс', () => {
      const h = makeHarness();
      createAmbient({ ...h, store: memStore() }).start();
      h.step(0);
      expect(h.repaints).toEqual([0]);
      h.step(99); // 99 < 100 — тротлер пропускає
      expect(h.repaints).toEqual([0]);
      h.step(1); // 100 ≥ 100 — репейнт
      expect(h.repaints).toEqual([0, 100]);
    });
  });

  describe('П14.8: гейт видимості документа (ADR-0073 п.2; фон — 0 перерисовок)', () => {
    it('документ прихований на старті — цикл не запускається', () => {
      const h = makeHarness(false);
      createAmbient({ ...h, store: memStore() }).start();
      expect(h.scheduled()).toBe(0);
      expect(h.repaints.length).toBe(0);
    });

    it('документ пішов у фон під час циклу — кадр зупиняє планування', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      amb.start();
      h.step(0);
      expect(h.repaints.length).toBe(1);
      h.setVisible(false); // visibilitychange → фон
      h.step(AMBIENT_FRAME_MS);
      expect(h.pending()).toBe(false); // далі не планується
      const before = h.repaints.length;
      h.step(AMBIENT_FRAME_MS * 5); // у фоні кадри «були» б — репейнтів 0
      expect(h.repaints.length).toBe(before);
    });

    it('pause/resume: pause знімає планування, resume поновлює (якщо увімкнено)', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      amb.start();
      h.step(0);
      amb.pause(); // visibilitychange → pause
      expect(h.pending()).toBe(false);
      expect(h.cancelled()).toBe(1);
      amb.resume(); // видимість повернулася
      expect(h.pending()).toBe(true);
      h.step(AMBIENT_FRAME_MS);
      expect(h.repaints.length).toBe(2);
    });

    it('pause без активного циклу — no-op; старт повторний — один планувальник', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      amb.pause();
      expect(h.cancelled()).toBe(0);
      amb.start();
      amb.start(); // idempotent
      expect(h.scheduled()).toBe(1);
      amb.pause();
      amb.pause();
      expect(h.cancelled()).toBe(1);
    });
  });

  describe('П14.8: детермінізм ефектів — чисті функції від t (ADR-0003)', () => {
    it('wallPulseAlpha: той самий t — та сама альфа; періодична; у межах [0.10, 0.24]', () => {
      for (const t of [0, 123, 4000, 12345.678]) {
        expect(wallPulseAlpha(t)).toBe(wallPulseAlpha(t));
        expect(wallPulseAlpha(t)).toBeCloseTo(wallPulseAlpha(t + 4000), 10); // період
      }
      for (let t = 0; t < 4000; t += 37) {
        const a = wallPulseAlpha(t);
        expect(a).toBeGreaterThanOrEqual(0.1);
        expect(a).toBeLessThanOrEqual(0.24); // легкий подих — без деренчання
      }
    });

    it('hpGlowAlpha: періодична, у межах [0.25, 0.55]', () => {
      for (let t = 0; t < 1000; t += 13) {
        const a = hpGlowAlpha(t);
        expect(a).toBeGreaterThanOrEqual(0.25);
        expect(a).toBeLessThanOrEqual(0.55);
        expect(hpGlowAlpha(t)).toBe(hpGlowAlpha(t + 1000));
      }
    });

    it('radarSweepAngle: повний оберт за період; той самий t — той самий кут', () => {
      expect(radarSweepAngle(0)).toBeCloseTo(-Math.PI / 2, 10); // старт — вгору (прецедент gscan)
      expect(radarSweepAngle(3000)).toBeCloseTo(-Math.PI / 2 + Math.PI, 10); // пів періоду — пів-оберт
      expect(radarSweepAngle(6000)).toBeCloseTo(radarSweepAngle(0), 10); // період — оберт замкнувся
      expect(radarSweepAngle(1234)).toBe(radarSweepAngle(1234));
      expect(radarSweepAngle(1234)).toBeLessThan(radarSweepAngle(1300)); // монотонний рух
    });

    it('негативний wall-clock не ламає прогрес (фаза нормована)', () => {
      expect(wallPulseAlpha(-500)).toBe(wallPulseAlpha(-500 + 4000));
      expect(radarSweepAngle(-100)).toBe(radarSweepAngle(-100 + 6000));
    });
  });

  describe('П14.8: бюджет — константи шару відображення (ADR-0073 п.4–5)', () => {
    it('ліміт ефектів і частота — сталі, перелік фіксовано П14.8', () => {
      expect(AMBIENT_MAX_EFFECTS).toBe(4); // wall-pulse, radar-sweep, hp-glow + резерв (city-flicker вимкнено)
      expect(AMBIENT_FPS_MAX).toBe(10); // ≤ 10 fps — бюджет ambient-шару
    });
  });

  describe('П14.8: малювальник бою — wall-pulse + hp-glow (перелік П14.8)', () => {
    it('стіни: пульс ціанового канту — обвідка маси стін одним контуром, на стику сусідніх лінії немає (Т.146)', () => {
      const { ctx, ops } = mockCtx();
      paintBattleAmbient(ctx, battleScene([cell(0, 0, true), cell(1, 0, true), cell(2, 0, false)], []), 0);
      const path = ops.filter((o) => /^(beginPath|moveTo|lineTo|stroke)\(/.test(o));
      // лінія 1 px усередині краю маси 96 × 48 (зсув 0,5); вертикалі x = 48 (стик) немає
      expect(path).toEqual([
        'beginPath()',
        'moveTo(0.5,0)',
        'lineTo(0.5,48)',
        'moveTo(0,47.5)',
        'lineTo(48,47.5)',
        'moveTo(0,0.5)',
        'lineTo(48,0.5)',
        'moveTo(95.5,0)',
        'lineTo(95.5,48)',
        'moveTo(48,47.5)',
        'lineTo(96,47.5)',
        'moveTo(48,0.5)',
        'lineTo(96,0.5)',
        'stroke()',
      ]);
      expect(ops.some((o) => o.startsWith('strokeRect'))).toBe(false);
      expect(ops.some((o) => o === 'set:strokeStyle=rgba(0,229,255,' + wallPulseAlpha(0).toFixed(3) + ')')).toBe(true);
    });

    it('стіни «Г»: увігнутий кут — вертикаль подовжено на 1 px до горизонталі сусідки (Т.146)', () => {
      const { ctx, ops } = mockCtx();
      // (0,0), (1,0), (1,1): увігнутий кут у вузлі (1,1) — ліва сторона (1,1) іде вгору до низу (0,0)
      paintBattleAmbient(ctx, battleScene([cell(0, 0, true), cell(1, 0, true), cell(1, 1, true)], []), 0);
      const i = ops.indexOf('moveTo(48.5,47)');
      expect(i).toBeGreaterThan(0);
      expect(ops[i + 1]).toBe('lineTo(48.5,96)');
      expect(ops).toContain('moveTo(0,47.5)'); // низ (0,0) — горизонталь, з якою сходиться
      expect(ops).toContain('lineTo(48,47.5)');
    });

    it('без стін і без поранених — 0 Canvas-викликів (здоровий бій не підсвічений)', () => {
      const { ctx, ops } = mockCtx();
      paintBattleAmbient(ctx, battleScene([cell(0, 0)], [unit(1, 1, 10, 10)]), 500);
      expect(ops).toEqual([]);
    });

    it('hp-glow: лише hp/maxHp < 0.35; геометрія бейджа — смуга HP під ногами (Т.132)', () => {
      const { ctx, ops } = mockCtx();
      paintBattleAmbient(ctx, battleScene([cell(0, 0)], wounded()), 700);
      const glows = ops.filter((o) => o.startsWith('fillRect'));
      expect(glows).toEqual(['fillRect(103,140,34,3)', 'fillRect(151,140,34,3)']); // x*48+7, y*48+44 (HP_BAR_*)
      expect(ops.some((o) => o.startsWith('set:fillStyle=rgba(255,92,122,'))).toBe(true);
      expect(AMBIENT_HP_FRACTION).toBe(0.35); // поріг підсвічування — стала шару
    });

    it('детермінізм від t: той самий t — той самий потік Canvas-викликів', () => {
      const scene = battleScene([cell(0, 0, true)], wounded());
      const a = mockCtx();
      const b = mockCtx();
      paintBattleAmbient(a.ctx, scene, 1234);
      paintBattleAmbient(b.ctx, scene, 1234);
      expect(a.ops).toEqual(b.ops);
      const c = mockCtx();
      paintBattleAmbient(c.ctx, scene, 1234 + 2000); // інша фаза — інша альфа
      expect(c.ops).not.toEqual(a.ops);
    });

    it('ліміт одночасних ефектів: 10 поранених + стіни — не більше AMBIENT_MAX_EFFECTS', () => {
      const { ctx, ops } = mockCtx();
      const many = Array.from({ length: 10 }, (_, i) => unit(i, 2, 1, 10));
      paintBattleAmbient(ctx, battleScene([cell(0, 0, true)], many), 0);
      const wall = ops.filter((o) => o === 'stroke()').length; // 1 ефект wall-pulse
      const glows = ops.filter((o) => o.startsWith('fillRect')).length; // решта бюджету — hp-glow
      expect(wall).toBe(1);
      expect(wall + glows).toBe(AMBIENT_MAX_EFFECTS); // бюджет кадра вичерпано
      expect(glows).toBe(3); // перші три юніта в порядку сцени — детерміновано
    });

    it('без стін: бюджет дозволяє AMBIENT_MAX_EFFECTS підсвічувань', () => {
      const { ctx, ops } = mockCtx();
      const many = Array.from({ length: 10 }, (_, i) => unit(i, 2, 1, 10));
      paintBattleAmbient(ctx, battleScene([cell(0, 0)], many), 0);
      expect(ops.filter((o) => o.startsWith('fillRect')).length).toBe(AMBIENT_MAX_EFFECTS);
    });

    it('поранений з maxHp=0 — не світиться (захист від ділення)', () => {
      const { ctx, ops } = mockCtx();
      paintBattleAmbient(ctx, battleScene([cell(0, 0)], [unit(1, 1, 0, 0)]), 0);
      expect(ops).toEqual([]);
    });
  });

  // #1207 (вибір власника 26.12.2026): удень неонові канти стін «Шпилів» гаснуть із силою дня, як трубки підлоги й вивіски
  it('#1207: риса «неон» — уночі повна, у сутінках слабша, удень не малюється; без day — як уночі', () => {
    const scene = battleScene(
      Array.from({ length: 9 }, (_, i) => cell(i, 0, true)),
      []
    );
    const strokes = (day?: number): number[] => {
      const { ctx, ops } = mockCtx();
      paintBattleAmbient(ctx, { ...scene, feature: 'neon', ...(day === undefined ? {} : { day }) }, 700);
      // рамки неону — єдині strokeRect: сила обвідки — з останнього кольору перед кожною
      return ops.flatMap((o, i) => {
        if (!o.startsWith('strokeRect(')) return [];
        const color = ops
          .slice(0, i)
          .filter((x) => x.startsWith('set:strokeStyle='))
          .at(-1)!;
        return [Number(/,([\d.]+)\)$/.exec(color)![1])];
      });
    };
    const night = strokes(0);
    expect(night.length).toBeGreaterThan(0);
    expect(strokes()).toEqual(night);
    const dusk = strokes(0.5);
    expect(dusk).toHaveLength(night.length);
    dusk.forEach((k, i) => expect(k).toBeCloseTo(night[i]! / 2, 2));
    expect(strokes(1)).toEqual([]);
  });

  describe('П14.8: малювальник геосцени — radar-sweep (city-flicker вимкнено: кандидат А)', () => {
    it('розгортка: промінь + слід сектора від бази; кут — від t (детерміновано)', () => {
      const { ctx, ops } = mockCtx();
      paintGeoAmbient(ctx, geoScene({ x: 8, y: 4 }), 1000);
      expect(ops).toContain('moveTo(408,216)');
      expect(ops.filter((o) => o.startsWith('lineTo')).length).toBe(1); // передній край
      expect(ops.filter((o) => o.startsWith('arc')).length).toBe(1); // слід сектора
      const other = mockCtx();
      paintGeoAmbient(other.ctx, geoScene({ x: 8, y: 4 }), 1000 + 3000); // пів періоду — інший кут
      expect(other.ops.filter((o) => o.startsWith('lineTo'))).not.toEqual(ops.filter((o) => o.startsWith('lineTo')));
    });

    it('city-flicker вимкнено: вогні міст намальовані на карті — 0 fillRect за будь-якого t', () => {
      // кандидат А «нічний супутник»: картина світу має власні вогні міст;
      // хеш-мерехтіння по клітинках суші дублювало б їх не на своїх місцях
      for (let probe = 0; probe < 2600; probe += 20) {
        const m = mockCtx();
        paintGeoAmbient(m.ctx, geoScene({ x: 8, y: 4 }), probe);
        expect(
          m.ops.filter((o) => o.startsWith('fillRect')),
          `t=${probe}`
        ).toEqual([]);
      }
    });

    it('детермінізм від t: той самий (t, сцена) — той самий потік викликів', () => {
      const a = mockCtx();
      const b = mockCtx();
      paintGeoAmbient(a.ctx, geoScene({ x: 8, y: 4 }), 777);
      paintGeoAmbient(b.ctx, geoScene({ x: 8, y: 4 }), 777);
      expect(a.ops).toEqual(b.ops);
    });

    it('фікс фідбеку валідації: подієвий gscan грає (scanActive) — ambient-розгортки немає', () => {
      const m = mockCtx();
      paintGeoAmbient(m.ctx, { ...geoScene({ x: 8, y: 4 }), scanActive: true }, 777);
      // один сектор на кадр: промінь/слід не малюється, доки грає подієвий gscan
      expect(m.ops.filter((o) => o.startsWith('lineTo')).length).toBe(0);
      expect(m.ops.filter((o) => o.startsWith('arc')).length).toBe(0);
      // а в стані спокою (без scanActive) розгортка є
      const rest = mockCtx();
      paintGeoAmbient(rest.ctx, geoScene({ x: 8, y: 4 }), 777);
      expect(rest.ops.filter((o) => o.startsWith('lineTo')).length).toBe(1);
    });

    it('фікс фідбеку («сектор знизу обрізається»): радіус розгортки вписано у канву — промінь не перетинає країв', () => {
      // база в центрі (8,4), канва 768×384: зона (RADAR_RANGE 4 → 216px)
      // виходить за нижній край (216+216=432 > 384) — радіус уписується до 168
      const m = mockCtx();
      paintGeoAmbient(m.ctx, geoScene({ x: 8, y: 4 }), 0); // кут -π/2 (вгору)
      expect(m.ops).toContain('lineTo(408,48)'); // центр (408,216) − вписаний радіус 168
      // промінь у кожному куті оберту лишається у межах канви (без обрізів)
      for (const probe of [0, 500, 1000, 1500, 2000, 2500, 3000, 3500]) {
        const mm = mockCtx();
        paintGeoAmbient(mm.ctx, geoScene({ x: 8, y: 4 }), probe);
        const beam = mm.ops.find((o) => o.startsWith('lineTo('));
        expect(beam).toBeDefined();
        const n = beam!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
        const [x, y] = [n[n.length - 2], n[n.length - 1]];
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(768);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(384);
      }
    });
  });

  describe('П14.8: facade-методи малювання — гейти тумблера і rAF', () => {
    it('увімкнено + rAF: малює за now() рушія; вимкнено або без rAF — 0 викликів', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      const { ctx, ops } = mockCtx();
      amb.paintBattle(ctx, battleScene([cell(0, 0, true)], wounded())); // t = now() = 0
      expect(ops.length).toBeGreaterThan(0);
      const off = mockCtx();
      amb.toggle(); // вимк
      amb.paintBattle(off.ctx, battleScene([cell(0, 0, true)], wounded()));
      amb.paintGeo(off.ctx, geoScene({ x: 8, y: 4 }));
      expect(off.ops).toEqual([]); // вимкнений тумблер — 0 Canvas-викликів
      amb.toggle(); // увімк
      const noRaf = createAmbient({ ...makeHarness(), hasRaf: () => false, store: memStore() });
      const jsdom = mockCtx();
      noRaf.paintBattle(jsdom.ctx, battleScene([cell(0, 0, true)], wounded())); // jsdom: стаб П6.16
      noRaf.paintGeo(jsdom.ctx, geoScene({ x: 8, y: 4 }));
      expect(jsdom.ops).toEqual([]); // typeof-гейт — 0 викликів
    });
  });

  // --- Критерій П14.8: ambient не міняє партію (байт-у-байт, патерн П11.7) ---

  // Скриптований бій (сід 42, детерміновано): рух + постріли обох сторін.
  function battleGame(): GameState {
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      rng: mulberry32(42),
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 } }),
        makeUnit({ id: 's2', side: 'player', name: 'Ліс', pos: { x: 3, y: 2 } }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 8, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a2', side: 'alien', name: 'Ірж', pos: { x: 8, y: 3 }, hp: 10, maxHp: 10 }),
      ],
    });
    moveUnit(g, 's1', [{ x: 2, y: 3 }]);
    resolveAttack(g, 's1', 'a1', 'auto');
    resolveAttack(g, 's1', 'a2', 'snap');
    endTurn(g);
    resolveAttack(g, 'a1', 's1', 'aimed');
    return g;
  }

  describe('П14.8 критерій: лог партії байт-у-байт однаковий з ambient і без', () => {
    it('бой: кадри ambient поверх логу дій — лог бою і rng.state не змінюються', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      const g = battleGame();
      const before = JSON.stringify(g.log) + '|' + (g.rng as StatefulRng).state;
      // «граємо з ambient»: кадри малювання між діями ядра (сцена з пораненими)
      const m = mockCtx();
      for (let i = 0; i < 5; i++) {
        h.step(AMBIENT_FRAME_MS); // цикл репейнтить (repaint — мок)
        amb.paintBattle(
          m.ctx,
          battleScene(
            [cell(0, 0, true)],
            g.units.map((u) => unit(u.pos.x, u.pos.y, u.hp, u.maxHp))
          )
        );
        expect(m.ops.length).toBeGreaterThan(0); // ambient реально малював
      }
      expect(JSON.stringify(g.log) + '|' + (g.rng as StatefulRng).state).toBe(before);
      // той самий бій без ambient — той самий лог і стан rng (байт-у-байт)
      const g2 = battleGame();
      expect(JSON.stringify(g2.log) + '|' + (g2.rng as StatefulRng).state).toBe(before);
    });

    it('партія: доба тіків із запущеним ambient-циклом — serializeParty байт-у-байт той самий', () => {
      // «з ambient»: цикл тікає і малює між тіками геосцени (repaint → paintGeo)
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      amb.start();
      const m = mockCtx();
      const p1 = createParty(42);
      for (let i = 0; i < 48; i++) {
        advanceTime(p1.geo, 1);
        h.step(AMBIENT_FRAME_MS); // репейнт циклу (repaint — мок) + кадр малювання
        amb.paintGeo(m.ctx, geoScene(p1.geo.base));
      }
      expect(m.ops.length).toBeGreaterThan(0); // ambient реально малював
      // «без ambient»: та сама послідовність тіків
      const p2 = createParty(42);
      for (let i = 0; i < 48; i++) advanceTime(p2.geo, 1);
      expect(serializeParty(p1)).toBe(serializeParty(p2)); // сейв-контракт (ADR-0026) не зачіпається
    });
  });

  // Т.58 (кандидат 54): на стартовому екрані ambient-цикл не стартує — ні після повернення вкладки з фону, ні від тумблера
  describe('Т.58: ambient і стартовий екран', () => {
    it('Т.58: active=false — start, resume і тумблер кадрів не планують; active=true — планують', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, store: memStore() });
      h.setActive(false);
      amb.start();
      amb.resume(); // вкладка повернулась із фону
      expect(amb.toggle()).toBe(false); // тумблер: вимк
      expect(amb.toggle()).toBe(true); // тумблер: увімк
      expect(h.scheduled()).toBe(0);
      expect(h.pending()).toBe(false);
      h.setActive(true);
      amb.resume();
      expect(h.scheduled()).toBe(1);
      expect(h.pending()).toBe(true);
    });
  });

  // Т.132 (ADR-0121): «дихання» бійців у спокої
  describe('Т.132: breath', () => {
    it('breathAmount: 0..1, період BREATH_MS, сусідні клітинки — різна фаза', () => {
      for (let t = 0; t < BREATH_MS; t += 150) {
        const v = breathAmount(t, { x: 2, y: 3 });
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(breathAmount(t + BREATH_MS, { x: 2, y: 3 })).toBeCloseTo(v, 9);
      }
      expect(breathAmount(0, { x: 2, y: 3 })).not.toBeCloseTo(breathAmount(0, { x: 3, y: 3 }), 3);
    });

    it('Ambient.breath: увімкнено — значення від годинника; вимкнено чи без rAF — 0', () => {
      const h = makeHarness();
      const amb = createAmbient({ ...h, now: () => 600, store: memStore() });
      expect(amb.breath({ x: 1, y: 1 })).toBeCloseTo(breathAmount(600, { x: 1, y: 1 }), 9);
      amb.toggle();
      expect(amb.breath({ x: 1, y: 1 })).toBe(0);
      const noRaf = createAmbient({ ...makeHarness(), hasRaf: () => false, store: memStore() });
      expect(noRaf.breath({ x: 1, y: 1 })).toBe(0);
    });
  });

  describe('Т.143 (ADR-0124): системне «менше руху» — гейт, як вимкнений тумблер', () => {
    it('«менше руху» з початку: цикл не планується, ефектів і дихання немає; тумблер не змінюється', () => {
      const h = makeHarness();
      const store = memStore();
      const amb = createAmbient({ ...h, store, reducedMotion: () => true });
      amb.start();
      expect(h.scheduled()).toBe(0);
      h.step(AMBIENT_FRAME_MS * 3);
      expect(h.repaints.length).toBe(0);
      const m = mockCtx();
      amb.paintBattle(m.ctx, battleScene([cell(0, 0, true)], wounded()));
      amb.paintGeo(m.ctx, geoScene({ x: 8, y: 4 }));
      expect(m.ops).toEqual([]);
      expect(amb.breath({ x: 1, y: 1 })).toBe(0);
      expect(amb.enabled()).toBe(true); // тумблер «Анімація» увімкнено, ключ сховища — як були
      expect(store.read()).toBe(null);
    });

    it('увімкнулось посеред гри: кадр циклу зупиняє планування; motionChanged знімає кадр одразу', () => {
      const h = makeHarness();
      let reduced = false;
      const amb = createAmbient({ ...h, store: memStore(), reducedMotion: () => reduced });
      amb.start();
      h.step(0);
      expect(h.repaints.length).toBe(1);
      reduced = true;
      amb.motionChanged();
      expect(h.pending()).toBe(false);
      h.step(AMBIENT_FRAME_MS * 3);
      expect(h.repaints.length).toBe(1);
      // без motionChanged цикл зупиняється сам на наступному кадрі
      const h2 = makeHarness();
      let r2 = false;
      const amb2 = createAmbient({ ...h2, store: memStore(), reducedMotion: () => r2 });
      amb2.start();
      h2.step(0);
      r2 = true;
      h2.step(AMBIENT_FRAME_MS);
      expect(h2.repaints.length).toBe(1);
      expect(h2.pending()).toBe(false);
    });

    it('вимкнулось: motionChanged поновлює цикл; з вимкненим тумблером — ні', () => {
      const h = makeHarness();
      let reduced = true;
      const amb = createAmbient({ ...h, store: memStore(), reducedMotion: () => reduced });
      amb.start();
      reduced = false;
      amb.motionChanged();
      h.step(0);
      expect(h.repaints.length).toBe(1);
      expect(amb.breath({ x: 1, y: 1 })).toBeGreaterThan(0);
      const h2 = makeHarness();
      let r2 = true;
      const off = createAmbient({ ...h2, store: memStore('0'), reducedMotion: () => r2 });
      r2 = false;
      off.motionChanged();
      expect(h2.scheduled()).toBe(0);
    });
  });

  // п18.5 (ADR-0157): радар 6 — розгортка-еліпс (горизонталь ширша); пульс відкритої Брами.
  describe('п18.5: розгортка радара 6 і пульс Брами', () => {
    it('range 4 і без поля — те саме коло (arc); range 6 — ellipse з rx 312 і ry, як у кола', () => {
      const a = mockCtx();
      paintGeoAmbient(a.ctx, { ...geoScene({ x: 8, y: 4 }), range: 4 }, 1000);
      const b = mockCtx();
      paintGeoAmbient(b.ctx, geoScene({ x: 8, y: 4 }), 1000);
      expect(a.ops).toEqual(b.ops);
      const w = mockCtx();
      paintGeoAmbient(w.ctx, { ...geoScene({ x: 8, y: 4 }), range: 6 }, 1000);
      expect(w.ops.filter((o) => o.startsWith('arc'))).toEqual([]);
      const ell = w.ops.find((o) => o.startsWith('ellipse('))!;
      expect(ell.startsWith('ellipse(408,216,312,168,0,')).toBe(true); // ch 384: ry = 384 − 216
    });

    it('gate — кільце, що розходиться за 2 с (радіус від t, без RNG)', () => {
      const r0 = mockCtx();
      paintGeoAmbient(r0.ctx, { ...geoScene({ x: 8, y: 4 }), gate: { x: 9, y: 4 } }, 0);
      expect(r0.ops).toContain('arc(456,216,' + 48 * 0.3 + ',0,' + Math.PI * 2 + ')');
      const r1 = mockCtx();
      paintGeoAmbient(r1.ctx, { ...geoScene({ x: 8, y: 4 }), gate: { x: 9, y: 4 } }, 1000);
      expect(r1.ops).toContain('arc(456,216,' + 48 * (0.3 + 0.35 * 0.5) + ',0,' + Math.PI * 2 + ')');
    });
  });
});

// п42.5 (Т.421, ADR-0281 — «Анімації Gemini»): вогні нічного міста (три кадри світла Gemini тієї самої
// картини, що по черзі проступають) і межа району з довірою < 70, що «дихає». Чисті функції рівнів —
// детерміновані від t (ADR-0003); малювальники — під тумблером «Анімація», «менше руху» і rAF (ADR-0073,
// ADR-0124): вимкнено — 0 Canvas-викликів, картина мапи як є.
describe('ambient: ambient-lights-t421', () => {
  function mockCtx(): { ctx: CanvasRenderingContext2D; ops: string[] } {
    const ops: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...args: unknown[]) => {
            ops.push(String(p) + '(' + args.map(String).join(',') + ')');
            return undefined;
          },
        set: (_t, p, v) => {
          ops.push('set:' + String(p) + '=' + String(v));
          return true;
        },
      }
    );
    return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
  }

  const memStore = (v: string | null = null): AmbientStore => {
    let s = v;
    return { read: () => s, write: (x) => void (s = x) };
  };

  const deps = (over: { hasRaf?: boolean; reduced?: boolean; store?: AmbientStore } = {}) => ({
    hasRaf: () => over.hasRaf ?? true,
    reducedMotion: () => over.reduced ?? false,
    schedule: () => 1,
    cancel: () => undefined,
    now: () => 1000,
    visible: () => true,
    active: () => true,
    repaint: () => undefined,
    store: over.store ?? memStore(),
  });

  const draws = (ops: string[]): string[] => ops.filter((o) => o.startsWith('drawImage('));

  const stub = { width: 1120, height: 630 } as unknown as CanvasImageSource;

  beforeAll(() => {
    initGeoMap((_url, onLoad) => onLoad(stub));
    // кадри «завантажено» (у jsdom картинки не декодуються — заглушка з розмірами ассета)
    initGeoLights((_url, onLoad) => onLoad(stub));
  });

  describe('п42.5: рівні кадрів вогнів і «дихання» межі', () => {
    it('рівні в межах 0..1, детерміновані; кадр усього міста не гасне нижче 0,2', () => {
      for (let t = 0; t < 60000; t += 37) {
        const l = geoLightsLevels(t);
        expect(l).toEqual(geoLightsLevels(t));
        expect(l[0]).toBeGreaterThanOrEqual(0.2 - 1e-9);
        for (const a of l) {
          expect(a).toBeGreaterThanOrEqual(-1e-9);
          expect(a).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    });

    it('кадри справді змінюються: за період кожен рівень проходить більшу частину діапазону', () => {
      GEO_LIGHTS_PERIODS_MS.forEach((p, i) => {
        const vals = Array.from({ length: 40 }, (_, k) => geoLightsLevels((k * p) / 40)[i]);
        expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.75);
      });
      // набори вікон 2 і 3 — у протифазі на старті
      const [, a, b] = geoLightsLevels(0);
      expect(a).toBeCloseTo(0.5, 9);
      expect(b).toBeCloseTo(0.5, 9);
      const q = geoLightsLevels(GEO_LIGHTS_PERIODS_MS[1] / 4);
      expect(q[1]).toBeCloseTo(1, 9);
    });

    it('межа дихає між 0,2 і 0,75 з періодом REGION_BREATH_MS', () => {
      expect(regionBreathAlpha(0)).toBeCloseTo(0.475, 9);
      expect(regionBreathAlpha(REGION_BREATH_MS / 4)).toBeCloseTo(0.75, 9);
      expect(regionBreathAlpha((3 * REGION_BREATH_MS) / 4)).toBeCloseTo(0.2, 9);
      expect(regionBreathAlpha(REGION_BREATH_MS * 7)).toBeCloseTo(regionBreathAlpha(0), 9);
    });
  });

  describe('п42.5: малювання вогнів і межі', () => {
    it('ніч: три кадри накладанням «lighter» з альфою рівнів, cover на всю канву', () => {
      expect(isGeoLightsReady()).toBe(true);
      const m = mockCtx();
      const t = GEO_LIGHTS_PERIODS_MS[1] / 4; // набір 2 — повний
      paintGeoLightsAmbient(m.ctx, { cw: 768, ch: 432, day: 0 }, t);
      expect(m.ops).toContain('set:globalCompositeOperation=lighter');
      expect(draws(m.ops).length).toBe(3);
      expect(draws(m.ops)[0]).toContain(',0,0,768,432)');
      const alphas = m.ops.filter((o) => o.startsWith('set:globalAlpha=')).map((o) => Number(o.split('=')[1]));
      expect(alphas[1]).toBeCloseTo(1, 9);
      expect(m.ops[m.ops.length - 1]).toBe('restore()');
    });

    it('удень вогні гаснуть: повний день — 0 викликів, сутінки — рівні × (1 − день)', () => {
      const day = mockCtx();
      paintGeoLightsAmbient(day.ctx, { cw: 768, ch: 432, day: 1 }, 1234);
      expect(day.ops).toEqual([]);
      const dusk = mockCtx();
      const t = GEO_LIGHTS_PERIODS_MS[1] / 4;
      paintGeoLightsAmbient(dusk.ctx, { cw: 768, ch: 432, day: 0.5 }, t);
      const alphas = dusk.ops.filter((o) => o.startsWith('set:globalAlpha=')).map((o) => Number(o.split('=')[1]));
      expect(alphas[1]).toBeCloseTo(0.5, 9);
    });

    it('без картини мапи (фолбек двома тонами) вогні не малюються — лягли б не на свої місця', () => {
      initGeoMap(() => undefined); // картина «не завантажилась»
      try {
        const m = mockCtx();
        paintGeoLightsAmbient(m.ctx, { cw: 768, ch: 432, day: 0 }, 1000);
        expect(draws(m.ops)).toEqual([]);
      } finally {
        initGeoMap((_url, onLoad) => onLoad(stub));
      }
    });

    it('межа: прямокутник району на 2 px усередині, колір довіри; порожній перелік — 0 викликів', () => {
      const m = mockCtx();
      paintRegionBreathAmbient(m.ctx, 48, [{ x0: 0, y0: 0, x1: 3, y1: 4, color: '#ff6b6b' }], REGION_BREATH_MS / 4);
      expect(m.ops).toContain('set:globalAlpha=0.75');
      expect(m.ops).toContain('set:strokeStyle=#ff6b6b');
      expect(m.ops).toContain('strokeRect(2,2,188,236)');
      const none = mockCtx();
      paintRegionBreathAmbient(none.ctx, 48, [], 0);
      expect(none.ops).toEqual([]);
    });
  });

  describe('п42.5: гейти «Анімації», «менше руху» і rAF — картина без переходу', () => {
    const edge = [{ x0: 0, y0: 0, x1: 3, y1: 4, color: '#ff6b6b' }];
    it('увімкнено — малює; тумблер вимкнено, «менше руху» чи без rAF — 0 Canvas-викликів', () => {
      const on = mockCtx();
      const amb = createAmbient(deps());
      amb.paintGeoLights(on.ctx, { cw: 768, ch: 432, day: 0 });
      amb.paintRegionBreath(on.ctx, 48, edge);
      expect(draws(on.ops).length).toBe(3);
      expect(on.ops.some((o) => o.startsWith('strokeRect('))).toBe(true);
      for (const off of [
        createAmbient(deps({ store: memStore('0') })),
        createAmbient(deps({ reduced: true })),
        createAmbient(deps({ hasRaf: false })),
      ]) {
        const m = mockCtx();
        off.paintGeoLights(m.ctx, { cw: 768, ch: 432, day: 0 });
        off.paintRegionBreath(m.ctx, 48, edge);
        expect(m.ops).toEqual([]);
      }
    });
  });

  describe('п59.4 (ADR-0314 п. 7, 13): сяйво вузла «Рубіж»', () => {
    it('кільце навколо вузла дихає 0,25 … 0,65 за період 2400 мс, від t (без RNG)', () => {
      expect(nodeGlowAlpha(0)).toBeCloseTo(0.25);
      expect(nodeGlowAlpha(1200)).toBeCloseTo(0.65);
      expect(nodeGlowAlpha(2400)).toBeCloseTo(nodeGlowAlpha(0));
      const m = mockCtx();
      paintNodeGlowAmbient(m.ctx, 48, { x: 8, y: 4 }, 600);
      expect(m.ops.filter((o) => o.startsWith('arc('))).toEqual(['arc(408,216,28.799999999999997,0,' + Math.PI * 2 + ')']);
      expect(m.ops).toContain('set:globalAlpha=1'); // прозорість скинуто
    });

    it('тумблер вимкнено чи «менше руху» — сяйва немає (ті самі гейти, що й радар)', () => {
      for (const reduced of [false, true]) {
        const store = { read: () => (reduced ? '1' : '0'), write: () => undefined };
        const a = createAmbient({
          store,
          hasRaf: () => true,
          reducedMotion: () => reduced,
          schedule: () => 0,
          cancel: () => undefined,
          now: () => 600,
          visible: () => true,
          active: () => true,
          repaint: () => undefined,
        });
        const m = mockCtx();
        a.paintNodeGlow(m.ctx, 48, { x: 8, y: 4 });
        expect(m.ops).toEqual([]);
      }
    });
  });
});
