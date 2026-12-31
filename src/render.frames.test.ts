// src/render.frames.test.ts
// Тести модуля (ADR-0299): злито з render.frames, render.p29-10, render.p31-6, render.p43-4, render.p34-3, render.p38-2.

// Шапка колишнього render.frames:
// src/render.frames.test.ts
// Т.2 (тестовий рефакторинг, ADR-0038/пR.3): тести кадрів анімаційного шару
// (drawAnimFrame: трасер/спалах/смерть/дозор/хід, пульс радара, неонові
// трасери/спалахи) через мок-контексти (П6.7/П6.8/П6.9/П6.13, ADR-0029).
// пR.3 (ADR-0038): чиста логіка рушія (черга з планувальником, перетворювач
// подій логу, тряска) — у src/core/render-core.test.ts; тут — лише
// Canvas-виклики. Тести піксель-спрайтів — у src/render.sprites.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import {
  drawAnimFrame,
  drawShotFloorLight,
  initPixelSprites,
  muzzlePoint,
  type MakeOffscreen,
  JAM_ALT,
  JAM_COLOR,
  SMOKE_COLOR,
  drawJammedMark,
  drawRiftSight,
  drawSkylark,
  drawSkylarkZone,
  initSkylark,
  initTraps,
  drawTrap,
  drawSmokeCloud,
  drawUnitSprite,
  ATLAS_FRAME,
  ATLAS_POSE_COL,
  ATLAS_WALK2_COL,
  TECHNOMANCER_ATLAS_ROW,
  UNIT_ATLAS_H,
  WARD_R,
  initUnitAtlas,
  ATLAS_AIM_COL,
  ATLAS_ROW,
  MUZZLE_AIM,
} from './render';
import {
  DISSOLVE_STRIP,
  RECOIL_PX,
  SPARKS,
  recoilPx,
  RING_DY,
  RING_RX,
  RING_RY,
  fighterLook,
  BOOM_MS,
  BOOM_PARTICLES,
  DEATH_MS,
  DEATH_FALL_SHARE,
  DNUM_MS,
  GEO_TRAIL_MS,
  IMPACT_MS,
  MOVE_MS_PER_CELL,
  OW_FLASH_MS,
  RADAR_PULSE_MS,
  TRACER_MS,
  makeDeathAnim,
  makeDNumAnim,
  makeGeoPulseAnim,
  makeGeoScanAnim,
  makeGeoTrailAnim,
  makeMoveAnim,
  makeOwFlashAnim,
  makeTracerAnim,
  makeBoomAnim,
  calmAnim,
  makeRoleAnim,
  ROLE_MS,
  UNIT_TORSO_DY,
  JAM_MS,
  SHELL_MS,
  SMOKE_MS,
  animsFromEvents,
  carriesHp,
  makeJamAnim,
  makeJetAnim,
  makeShellAnim,
  makeThrowAnim,
  makeSmokeAnim,
  pendingHp,
  type Anim,
  WARD_MS,
  makeWardAnim,
  pendingWard,
  veiledSeen,
  veiledSnapshot,
  type MoveAnim,
  APPEAR_MS,
  APPEAR_SPARKS,
  appearSparkOffset,
  appearReveal,
  appearRift,
  makeAppearAnim,
  makeMissAnim,
  pendingAppear,
  makeWebAnim,
  makeTrapAnim,
  makeSightAnim,
  makeSkylarkAnim,
  THROW_MS,
  quietFx,
  flinchOffset,
  movePathT,
  animT,
  type AppearAnim,
  type DNumAnim,
  type TracerAnim,
} from './core/render-core';
import { makeUnit, type Unit, JAM_RADIUS, type GameEvent, type GameState } from './core/combat';
import { makeEnemy } from './core/enemies';
import { aimStep, initUnitAim } from './unit-aim';
import { battleSounds, shotSound, soundOrder } from './ui/audio';
import { makeTechnomancer } from './core/mission';
import { noteVeiledStart, takeVeiledBefore } from './ui/hp-track';
import report from '../scripts/assets/p34-t352-report.json';
import report38 from '../scripts/assets/p38-t386-report.json';

describe('render.frames: render.frames', () => {
  type Call = { m: string; args: unknown[] };

  // П6.12 (ADR-0031): мок-фабрика offscreen-канвасів — розгортання матриці пише
  // по одному fillRect на піксель; сам об'єкт «канваса» стає джерелом drawImage
  // (тотожність об'єктів у викликах = перевірка кешу), колір пікселя — у pixels.
  interface RasterCanvas {
    width: number;
    height: number;
    pixels: Array<{ x: number; y: number; color: string }>;
    getContext(type: '2d'): CanvasRenderingContext2D | null;
  }
  function rasterFactory(): { make: MakeOffscreen; canvases: RasterCanvas[] } {
    const canvases: RasterCanvas[] = [];
    const make: MakeOffscreen = (w, h) => {
      const cv: RasterCanvas = {
        width: w,
        height: h,
        pixels: [],
        getContext: () => g as unknown as CanvasRenderingContext2D,
      };
      const style = { color: '' };
      const g = {
        get fillStyle(): string {
          return style.color;
        },
        set fillStyle(c: string) {
          style.color = c;
        },
        fillRect: (x: number, y: number): void => {
          cv.pixels.push({ x, y, color: style.color });
        },
      };
      canvases.push(cv);
      return cv;
    };
    return { make, canvases };
  }

  // Кожен тест малює через свіжий мок-фабрик: initPixelSprites скидає кеш
  // розгорнутих спрайтів (ліниво + кеш — ADR-0031).
  beforeEach(() => {
    initPixelSprites(rasterFactory().make);
    initUnitAtlas(() => undefined); // атлас, завантажений іншим describe файла, не тече сюди
  });

  // --- П6.8 (ADR-0029): анімаційний рушій ---

  // Мок контексту для анімаційних кадрів: методи записуються у calls,
  // присвоєння властивостей (globalAlpha, strokeStyle...) — у sets.
  function animCtx(): { ctx: CanvasRenderingContext2D; calls: Call[]; sets: { p: string; v: unknown }[] } {
    const calls: Call[] = [];
    const sets: { p: string; v: unknown }[] = [];
    const rec =
      (m: string) =>
      (...args: unknown[]): void => {
        calls.push({ m, args });
      };
    const ctx = new Proxy(
      {},
      {
        get: (_t, p) => (typeof p === 'string' ? rec(p) : undefined),
        set: (_t, p, v) => {
          sets.push({ p: String(p), v });
          return true;
        },
      }
    );
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, sets };
  }

  const unit = (id: string, side: 'player' | 'alien', x: number, y: number): Unit => makeUnit({ id, side, pos: { x, y } });

  describe('кадри анімаційного шару (П6.8)', () => {
    it('хід: силует у проміжній позиції шляху (drawImage центрований у клітинці)', () => {
      const a = makeMoveAnim(
        unit('s1', 'player', 0, 0),
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
        false
      );
      a.start = 0;
      const { ctx, calls } = animCtx();
      drawAnimFrame(ctx, a, MOVE_MS_PER_CELL, 48, 8); // t = 0.5 → клітинка (1,0)
      const d = calls.find((c) => c.m === 'drawImage');
      expect(d).toBeDefined();
      expect((d!.args as number[])[1]).toBe(72 - 16); // центр клітинки (1,0) мінус половина спрайта (П14.3: BCELL 48)
      expect((d!.args as number[])[2]).toBe(24 - 16);
      expect((d!.args as number[])[3]).toBe(32);
      expect((d!.args as number[])[4]).toBe(32);
    });

    it('хід (П6.12): кадри ходьби чергуються детерміновано — 2 кадри на клітинку шляху', () => {
      const a = makeMoveAnim(
        unit('s1', 'player', 0, 0),
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
        false
      );
      a.start = 0;
      const f0 = animCtx();
      drawAnimFrame(f0.ctx, a, 0, 48, 8); // t = 0 → кадр «стій»
      const f1 = animCtx();
      drawAnimFrame(f1.ctx, a, MOVE_MS_PER_CELL / 2, 48, 8); // t = 0.25 → кадр «крок»
      expect(f0.calls.find((c) => c.m === 'drawImage')!.args[0]).not.toBe(f1.calls.find((c) => c.m === 'drawImage')!.args[0]);
    });

    it('трасер: фаза польоту — відрізок від стрільця до цілі; влучання — кільце, що росте і гасне', () => {
      const a = makeTracerAnim('player', { x: 1, y: 1 }, { x: 3, y: 1 }, true);
      a.start = 0;
      expect(a.dur).toBe(TRACER_MS + IMPACT_MS);
      const fly = animCtx();
      drawAnimFrame(fly.ctx, a, TRACER_MS / 2, 48, 8); // t* — куля на півдорозі
      const head = fly.calls.find((c) => c.m === 'lineTo');
      expect(head).toBeDefined();
      expect((head!.args as number[])[0]).toBeCloseTo(120, 5); /* 72 + 96 * 0.5 */
      expect(fly.calls.some((c) => c.m === 'arc')).toBe(false); // спалаху ще немає

      const boom = animCtx();
      drawAnimFrame(boom.ctx, a, TRACER_MS + IMPACT_MS / 2, 48, 8); // фаза 2: спалах
      const ring = boom.calls.find((c) => c.m === 'arc');
      expect(ring).toBeDefined();
      expect((ring!.args as number[])[0]).toBe(168); /* центр клітинки цілі (3,1): 3*48+24 */
      const alphas = boom.sets.filter((s) => s.p === 'globalAlpha').map((s) => s.v);
      expect(alphas[0]).toBeLessThan(1); // кільце гасне
      expect(alphas[alphas.length - 1]).toBe(1); // альфа відновлена
    });

    it('трасер-промах: лише політ кулі — без спалаху-кільця', () => {
      const a = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, false);
      a.start = 0;
      expect(a.dur).toBe(TRACER_MS);
      const { ctx, calls } = animCtx();
      drawAnimFrame(ctx, a, TRACER_MS - 10, 48, 8);
      expect(calls.some((c) => c.m === 'lineTo')).toBe(true);
      expect(calls.some((c) => c.m === 'arc')).toBe(false);
    });

    it('смерть: силует розчиняється смугами і блідне (Т.132), позиція — клітинка загиблого', () => {
      const a = makeDeathAnim(unit('a1', 'alien', 4, 7));
      a.start = 0;
      expect(a.dur).toBe(DEATH_MS);
      expect(a.at).toEqual({ x: 4, y: 7 });
      const { ctx, calls, sets } = animCtx();
      drawAnimFrame(ctx, a, DEATH_MS / 2, 48, 8); // t = 0.5; без атласа (п58.4) — без падіння, як було
      const d = calls.find((c) => c.m === 'drawImage'); // прибульчик — піксельний спрайт
      expect(d).toBeDefined();
      expect((d!.args as number[])[1]).toBe(4 * 48 + 24 - 16);
      expect((d!.args as number[])[2]).toBe(7 * 48 + 24 - 16);
      const alphas = sets.filter((s) => s.p === 'globalAlpha').map((s) => s.v);
      expect(alphas[0]).toBeCloseTo(0.7, 5); // 1 − 0,6 · t
      expect(alphas[alphas.length - 1]).toBe(1);
      // маска смуг: clip між save/restore; на t = 0,5 частину смуг уже прибрано
      const strips = calls.filter((c) => c.m === 'rect');
      expect(calls.some((c) => c.m === 'clip')).toBe(true);
      expect(strips.length).toBeGreaterThan(0);
      expect(strips.length).toBeLessThan(48 / DISSOLVE_STRIP);
      expect(calls.findIndex((c) => c.m === 'restore')).toBeGreaterThan(calls.findIndex((c) => c.m === 'clip'));
      // пил: DUST частинок 2 × 2 кольору сторони після маски
      expect(calls.filter((c) => c.m === 'fillRect' && (c.args as number[])[2] === 2)).toHaveLength(8);
      expect(sets.some((x) => x.p === 'fillStyle' && x.v === '#ff2e88')).toBe(true);
    });

    it('смерть на t = 0: кадр цілий (усі смуги), пилу ще немає (без атласа — без падіння, п58.4)', () => {
      const a = makeDeathAnim(unit('a1', 'alien', 4, 7));
      a.start = 0;
      const { ctx, calls } = animCtx();
      drawAnimFrame(ctx, a, 0, 48, 8);
      expect(calls.filter((c) => c.m === 'rect')).toHaveLength(48 / DISSOLVE_STRIP);
      expect(calls.some((c) => c.m === 'fillRect' && (c.args as number[])[2] === 2)).toBe(false);
    });

    it('п58.4 (ADR-0307 п. 11, критерій 9а): черга анімацій не змінює стану бою й логу', () => {
      const units = [unit('s1', 'player', 1, 1), unit('a1', 'alien', 4, 1)];
      units[1]!.hp = 0;
      const events: GameEvent[] = [
        { type: 'move', unitId: 's1', from: { x: 0, y: 1 }, to: { x: 1, y: 1 } },
        { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 5 } as GameEvent,
        { type: 'death', unitId: 'a1', killerId: 's1' },
      ];
      const before = JSON.stringify({ units, events });
      const anims = animsFromEvents(events, units);
      expect(anims.map((a) => a.kind)).toEqual(expect.arrayContaining(['move', 'tracer', 'death']));
      for (const a of [...anims, ...anims.map(quietFx)]) {
        a.start = 0;
        for (let now = 0; now <= a.dur; now += 25) {
          drawAnimFrame(animCtx().ctx, a, now, 48, 8, 480, 480, a.kind === 'tracer' ? { side: 'player', flip: false } : undefined);
          if (a.kind === 'tracer') flinchOffset(a, animT(a, now));
          if (a.kind === 'move') movePathT(a, animT(a, now));
        }
      }
      expect(JSON.stringify({ units, events })).toBe(before);
    });

    it('дозор: пульс-кільце кольору маркера дозору, що росте і гасне', () => {
      const a = makeOwFlashAnim(unit('s2', 'player', 6, 9));
      a.start = 0;
      const { ctx, calls, sets } = animCtx();
      drawAnimFrame(ctx, a, OW_FLASH_MS / 2, 48, 8);
      const ring = calls.find((c) => c.m === 'arc');
      expect(ring).toBeDefined();
      expect((ring!.args as number[])[0]).toBe(6 * 48 + 24);
      expect((ring!.args as number[])[1]).toBe(9 * 48 + 24);
      expect(sets.some((s) => s.p === 'strokeStyle' && s.v === '#ffb347')).toBe(true);
      expect(sets.filter((s) => s.p === 'globalAlpha').map((s) => s.v)[0]).toBeCloseTo(0.5, 5);
    });
  });

  // --- П6.9 (ADR-0029): мінімальний арт геосцени — м'які позначки НЛО, пульс радара ---

  describe('П6.9: пульс радара геосцени (критерії: туман і траєкторія незмінні)', () => {
    const MAXR = 216; // (RADAR_RANGE + 0.5) * GCELL = 4.5 * 48 (П14.5: міграція 44→48)

    it('makeGeoPulseAnim: тривалість RADAR_PULSE_MS, start null', () => {
      const a = makeGeoPulseAnim(18, 18, MAXR);
      expect(a.kind).toBe('gpulse');
      expect(a.dur).toBe(RADAR_PULSE_MS);
      expect(a.start).toBeNull();
    });

    it('кільце росте від бази до maxR і гасне; alpha відновлюється до 1', () => {
      const a = makeGeoPulseAnim(18, 18, MAXR);
      a.start = 1000;
      const mid = animCtx();
      drawAnimFrame(mid.ctx, a, 1000 + RADAR_PULSE_MS / 2, 48, 0);
      const midArc = mid.calls.find((c) => c.m === 'arc');
      expect(midArc).toBeDefined();
      const midR = (midArc!.args as number[])[2];
      expect(midR).toBeGreaterThan(2);
      expect(midR).toBeLessThan(MAXR);
      const end = animCtx();
      drawAnimFrame(end.ctx, a, 1000 + RADAR_PULSE_MS, 48, 0);
      const endR = (end.calls.find((c) => c.m === 'arc')!.args as number[])[2];
      expect(endR).toBeCloseTo(MAXR);
      for (const s of [mid, end]) {
        const alphas = s.sets.filter((p) => p.p === 'globalAlpha').map((p) => p.v);
        expect(alphas[alphas.length - 1]).toBe(1); // alpha завжди відновлюється
      }
      const midAlpha = mid.sets.find((p) => p.p === 'globalAlpha')!.v as number;
      const endAlpha = end.sets.find((p) => p.p === 'globalAlpha')!.v as number;
      expect(midAlpha).toBeGreaterThan(0);
      expect(midAlpha).toBeLessThan(0.6);
      expect(endAlpha).toBe(0); // останній кадр — кільце повністю погасло
      // кільце гасне: альфа серединного кадру нижча за початкову
      const a0 = animCtx();
      drawAnimFrame(a0.ctx, a, 1000, 48, 0);
      const alpha0 = a0.sets.find((p) => p.p === 'globalAlpha')!.v as number;
      const alphaMid = mid.sets.find((p) => p.p === 'globalAlpha')!.v as number;
      expect(alphaMid).toBeLessThan(alpha0);
    });

    it('пульс не анімує НЛО: лише кільце — без спрайтів, заливок і тексту (туман, критерій П6.9)', () => {
      const a = makeGeoPulseAnim(18, 18, MAXR);
      a.start = 1000;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 1150, 48, 0);
      expect(s.calls.some((c) => c.m === 'arc')).toBe(true);
      expect(s.calls.some((c) => c.m === 'fillText' || c.m === 'ellipse' || c.m === 'fillRect' || c.m === 'fill')).toBe(false);
    });

    it('детермінізм (ADR-0003): той самий вхід → той самий потік викликів і присвоєнь', () => {
      const mk = (): ReturnType<typeof makeGeoPulseAnim> => {
        const a = makeGeoPulseAnim(18, 18, MAXR);
        a.start = 1000;
        return a;
      };
      const s1 = animCtx();
      drawAnimFrame(s1.ctx, mk(), 1150, 48, 0);
      const s2 = animCtx();
      drawAnimFrame(s2.ctx, mk(), 1150, 48, 0);
      expect(s1.calls).toEqual(s2.calls);
      expect(s1.sets).toEqual(s2.sets);
    });
  });

  describe('П6.13 (П12.7): неонові трасери/спалахи — ціан «Рубіж», пурпур Розриву, бурштин (ADR-0064)', () => {
    it('трасер гравця: неоновий ціан зі свіченням (shadowBlur встановлено і скинуто)', () => {
      const a = makeTracerAnim('player', { x: 1, y: 1 }, { x: 3, y: 1 }, false);
      a.start = 0;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, TRACER_MS / 2, 48, 8);
      expect(s.sets.some((x) => x.p === 'strokeStyle' && x.v === '#00e5ff')).toBe(true);
      const glows = s.sets.filter((x) => x.p === 'shadowBlur').map((x) => x.v);
      expect(glows[0]).toBe(6);
      expect(glows[glows.length - 1]).toBe(0); // свічення обов'язково скидається
    });

    it('трасер Розриву: неоновий пурпур; спалах влучання — бурштиновий, зі свіченням', () => {
      const a = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, true);
      a.start = 0;
      const fly = animCtx();
      drawAnimFrame(fly.ctx, a, TRACER_MS / 2, 48, 8);
      expect(fly.sets.some((x) => x.p === 'strokeStyle' && x.v === '#ff2e88')).toBe(true);
      const boom = animCtx();
      drawAnimFrame(boom.ctx, a, TRACER_MS + IMPACT_MS / 2, 48, 8);
      expect(boom.sets.some((x) => x.p === 'strokeStyle' && x.v === '#ffb347')).toBe(true);
      expect(boom.sets.some((x) => x.p === 'shadowColor' && x.v === '#ffb347')).toBe(true);
      const glows = boom.sets.filter((x) => x.p === 'shadowBlur').map((x) => x.v);
      expect(glows[0]).toBe(8);
      expect(glows[glows.length - 1]).toBe(0);
    });
  });

  describe('фідбек власника 2026-10-22: якір дула — трасер бою стартує з дулового спалаху кадру fire', () => {
    it('без підказки (геосцена, перехоплення): старт — центр клітинки, як раніше', () => {
      const a = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, false);
      a.start = 0;
      const { ctx, calls } = animCtx();
      drawAnimFrame(ctx, a, TRACER_MS / 2, 48, 8);
      const mv = calls.find((c) => c.m === 'moveTo');
      expect(mv).toBeDefined();
      expect((mv!.args as number[])[0]).toBe(5 * 48 + 24); // центр клітинки (5,5)
      expect((mv!.args as number[])[1]).toBe(5 * 48 + 24);
    });

    // Т.132 (ADR-0121): кадр 68 px, якір у просторі кадру 96 (виміряно по атласу):
    // початок кадру — (c − 34, c − 47) для центру клітинки c; дуло — + round(якір · 68 / 96).
    const tracerStart = (side: 'player' | 'alien', from: number, to: number, flip: boolean): number[] => {
      const a = makeTracerAnim(side, { x: from, y: 5 }, { x: to, y: 5 }, false);
      a.start = 0;
      const { ctx, calls } = animCtx();
      drawAnimFrame(ctx, a, TRACER_MS / 2, 48, 8, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, { side, flip });
      const mv = calls.find((c) => c.m === 'moveTo');
      expect(mv).toBeDefined();
      return (mv!.args as number[]).slice(0, 2);
    };

    it('демон (натив, вліво): старт — дуло фазового різака, лівий край кадру', () => {
      expect(tracerStart('alien', 5, 3, false)).toEqual([264 - 31, 264 - 12]); // п17.5: (4,49) → +3, +35
    });

    it('демон (дзеркало, вправо): дуло віддзеркалене до правого краю (x → 96 − x)', () => {
      expect(tracerStart('alien', 5, 7, true)).toEqual([264 + 31, 264 - 12]); // 92 → +65
    });

    it('солдат: дуло — правий край кадру fire, на рівні зброї', () => {
      expect(tracerStart('player', 5, 7, false)).toEqual([264 + 21, 264 - 15]); // (78,45) → +55, +32
    });

    it('солдат (дзеркало, вліво): дзеркальне дуло ліворуч', () => {
      expect(tracerStart('player', 5, 3, true)).toEqual([264 - 21, 264 - 15]); // 18 → +13
    });

    it('п17.5: muzzlePoint за типом ворога — якір свого ряду атласа (голем (10,52) — п21.5, латунний, око (26,64))', () => {
      expect(muzzlePoint('alien', false, 264, 264, 0, 'golem')).toEqual({ x: 230 + 7, y: 217 + 37 });
      expect(muzzlePoint('alien', true, 264, 264, 0, 'eye')).toEqual({ x: 230 + 50, y: 217 + 45 }); // 96 − 26 = 70 → 50
      expect(muzzlePoint('alien', false, 264, 264, 0, 'demon')).toEqual(muzzlePoint('alien', false, 264, 264));
    });

    it('п17.5: удар гончака (`melee`) — три риски кігтів на цілі, без лінії від стрільця і спалаху дула', () => {
      const a = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 4, y: 5 }, true);
      a.melee = true;
      a.start = 0;
      const { ctx, calls } = animCtx();
      drawAnimFrame(ctx, a, TRACER_MS / 2, 48, 8, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, {
        side: 'alien',
        flip: false,
        kind: 'hound',
      });
      const moves = calls.filter((c) => c.m === 'moveTo').map((c) => c.args as number[]);
      expect(moves).toHaveLength(3);
      for (const [x, y] of moves) {
        expect(Math.abs(x! - 216)).toBeLessThanOrEqual(14); // біля корпусу цілі (4,5): 216, 264 − UNIT_TORSO_DY (п43.5)
        expect(Math.abs(y! - (264 - UNIT_TORSO_DY))).toBeLessThanOrEqual(14);
      }
      expect(calls.some((c) => c.m === 'arc')).toBe(false); // спалаху дула немає
    });

    it('muzzlePoint: віддача зсуває дуло назад від погляду', () => {
      expect(muzzlePoint('player', false, 264, 264, 3)).toEqual({ x: 264 + 21 - 3, y: 264 - 15 });
      expect(muzzlePoint('alien', false, 264, 264, 3)).toEqual({ x: 264 - 31 + 3, y: 264 - 12 });
      expect(muzzlePoint('player', true, 264, 264, 3)).toEqual({ x: 264 - 21 + 3, y: 264 - 15 });
    });
  });

  // Т.132 (ADR-0121): спалах дула і іскри влучання
  describe('Т.132: спалах дула, віддача, іскри', () => {
    it('#1297: снаряд і вісь струменя — з дула бійця під кутом до цілі, з віддачею; без підказки — з центру клітинки', () => {
      const from = { x: 5, y: 5 };
      const mid = 5 * 48 + 24;
      const line = (a: Anim, t: number, flip?: boolean): unknown[][] => {
        const { ctx, calls } = animCtx();
        a.start = 0;
        const hint = flip === undefined ? undefined : { side: 'player' as const, flip };
        drawAnimFrame(ctx, a, t * a.dur, 48, 8, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, hint);
        return calls.filter((x) => x.m === 'moveTo' || x.m === 'lineTo').map((x) => x.args);
      };
      initUnitAim((_url, onLoad) => onLoad({} as CanvasImageSource)); // довернуті кадри — свої дула
      try {
        for (const [to, flip] of [
          [{ x: 8, y: 5 }, false],
          [{ x: 2, y: 5 }, true],
          [{ x: 5, y: 2 }, false],
          [{ x: 2, y: 8 }, true],
        ] as const) {
          for (const a of [makeShellAnim(from, to), makeJetAnim(from, [to])]) {
            const label = `${a.kind} ${to.x},${to.y}`;
            const step = aimStep(from, to);
            for (const [t, back] of [
              [0.2, 3],
              [0.3, 1],
            ] as const) {
              const m = muzzlePoint('player', flip, mid, mid, back, undefined, step);
              if (a.kind === 'jet' || t < 0.25) expect(line(a, t, flip)[0], label).toEqual([m.x, m.y]); // хвіст снаряда далі відлітає
            }
            const calm = muzzlePoint('player', flip, mid, mid, 0, undefined, step);
            expect(line(calmAnim(a), 0.2, flip)[0], label).toEqual([calm.x, calm.y]);
            expect(line(a, 0.2)[0], label).toEqual([mid, mid]);
          }
          const end = [to.x * 48 + 24, to.y * 48 + 24];
          expect(line(makeJetAnim(from, [to]), 0.7, false).at(-1)).toEqual([end[0], end[1]! - UNIT_TORSO_DY]);
          expect(line(makeJetAnim(from, [to]), 0.7).at(-1)).toEqual(end);
        }
      } finally {
        initUnitAim(() => undefined);
      }
    });

    it('спалах дула — у першій третині польоту кулі і лише з підказкою бойовища', () => {
      const a = makeTracerAnim('player', { x: 5, y: 5 }, { x: 9, y: 5 }, true);
      a.start = 0;
      const early = animCtx();
      drawAnimFrame(early.ctx, a, TRACER_MS * 0.1, 48, 8, 960, 960, { side: 'player', flip: false });
      const arcs = early.calls.filter((c) => c.m === 'arc');
      expect(arcs).toHaveLength(2); // ореол і ядро
      // на початку — віддача 3 px: центр спалаху = дуло з віддачею
      expect((arcs[0]!.args as number[]).slice(0, 2)).toEqual([264 + 21 - 3, 264 - 15]);
      const late = animCtx();
      drawAnimFrame(late.ctx, a, TRACER_MS * 0.8, 48, 8, 960, 960, { side: 'player', flip: false });
      expect(late.calls.some((c) => c.m === 'arc')).toBe(false);
      const geo = animCtx();
      drawAnimFrame(geo.ctx, a, TRACER_MS * 0.1, 48, 8);
      expect(geo.calls.some((c) => c.m === 'arc')).toBe(false); // геосцена — без спалаху
    });

    it('recoilPx: 3 px у першій чверті кулі, 1 px у другій, далі 0', () => {
      expect(recoilPx(0, 0.4)).toBe(0);
      expect(recoilPx(0.05, 0.4)).toBe(RECOIL_PX);
      expect(recoilPx(0.15, 0.4)).toBe(1);
      expect(recoilPx(0.25, 0.4)).toBe(0);
      expect(recoilPx(0.9, 0.4)).toBe(0);
    });

    it('влучання: кільце і SPARKS іскор 3 × 3 у межах канви; промах — без іскор', () => {
      const hit = makeTracerAnim('player', { x: 15, y: 5 }, { x: 19, y: 0 }, true);
      hit.start = 0;
      for (const now of [TRACER_MS + 1, hit.dur * 0.7, hit.dur]) {
        const s = animCtx();
        drawAnimFrame(s.ctx, hit, now, 48, 8, 960, 960);
        const sparks = s.calls.filter((c) => c.m === 'fillRect');
        expect(sparks).toHaveLength(SPARKS);
        for (const c of sparks) {
          const [x, y, w, h] = c.args as number[];
          expect(w).toBe(3);
          expect(h).toBe(3);
          expect(x).toBeGreaterThanOrEqual(0);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(x + w).toBeLessThanOrEqual(960);
          expect(y + h).toBeLessThanOrEqual(960);
        }
      }
      const miss = makeTracerAnim('player', { x: 5, y: 5 }, { x: 9, y: 5 }, false);
      miss.start = 0;
      const m = animCtx();
      drawAnimFrame(m.ctx, miss, miss.dur * 0.7, 48, 8, 960, 960);
      expect(m.calls.some((c) => c.m === 'fillRect')).toBe(false);
    });
  });

  describe('П14.4 (ADR-0072/0064): вибух гранати — зона, спалах-кільце, частинки', () => {
    it('boom: зона «епіцентр + хрест» (5 рамок, дзеркало прев’ю гранати), кільце з епіцентру і 12 частинок', () => {
      const a = makeBoomAnim({ x: 5, y: 2 });
      a.start = 0;
      expect(a.dur).toBe(BOOM_MS);
      const s = animCtx();
      drawAnimFrame(s.ctx, a, BOOM_MS / 2, 48, 8, 960, 960);
      expect(s.calls.filter((c) => c.m === 'strokeRect')).toHaveLength(5); // епіцентр + 4 хрести
      const ring = s.calls.find((c) => c.m === 'arc');
      expect(ring).toBeDefined();
      expect((ring!.args as number[])[0]).toBe(5 * 48 + 24); // центр епіцентру
      expect((ring!.args as number[])[1]).toBe(2 * 48 + 24);
      expect(s.sets.some((x) => x.p === 'strokeStyle' && x.v === '#ffb347')).toBe(true); // бурштиновий спалах
      const parts = s.calls.filter((c) => c.m === 'fillRect');
      expect(parts).toHaveLength(BOOM_PARTICLES); // ≤ 12 одночасних частинок
      const alphas = s.sets.filter((x) => x.p === 'globalAlpha').map((x) => x.v);
      expect(alphas[alphas.length - 1]).toBe(1); // альфа відновлена (кадр не тече)
    });

    it('boom: частинки не виходять за межі канви (клімп) — епіцентр біля краю, максимальний розліт', () => {
      const a = makeBoomAnim({ x: 19, y: 0 }); // правий верхній кут бойовища
      a.start = 0;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, BOOM_MS, 48, 8, 960, 960); // t=1 — найдаліший розліт
      for (const p of s.calls.filter((c) => c.m === 'fillRect')) {
        const [x, y, w, h] = p.args as number[];
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(960);
        expect(y + h).toBeLessThanOrEqual(960);
      }
    });

    it('детермінізм частинок (ADR-0003): той самий вхід → той самий потік Canvas-викликів і присвоєнь', () => {
      const mk = (): ReturnType<typeof makeBoomAnim> => {
        const a = makeBoomAnim({ x: 5, y: 2 });
        a.start = 100;
        return a;
      };
      const s1 = animCtx();
      drawAnimFrame(s1.ctx, mk(), 100 + BOOM_MS / 2, 48, 8, 960, 960);
      const s2 = animCtx();
      drawAnimFrame(s2.ctx, mk(), 100 + BOOM_MS / 2, 48, 8, 960, 960);
      expect(s1.calls).toEqual(s2.calls);
      expect(s1.sets).toEqual(s2.sets);
    });
  });

  describe('П14.4 (ADR-0072/0064): плаваючі числа пошкоджень/зцілення', () => {
    it('п22.7 (ADR-0189): пошкодження 0 — напис «щит» (поглинув «Щит»), зцілення 0 — «+0»', () => {
      const t = animCtx();
      const a = makeDNumAnim({ x: 3, y: 4 }, 0, false);
      a.start = 0;
      drawAnimFrame(t.ctx, a, 0, 48, 8, 960, 960);
      expect(t.calls.find((c) => c.m === 'fillText')!.args[0]).toBe('щит');
      const h = animCtx();
      const b = makeDNumAnim({ x: 3, y: 4 }, 0, true);
      b.start = 0;
      drawAnimFrame(h.ctx, b, 0, 48, 8, 960, 960);
      expect(h.calls.find((c) => c.m === 'fillText')!.args[0]).toBe('+0');
    });

    it('dnum: підйом (y спадає) і згасання (alpha), текст «-N» бурштин на темній плашці', () => {
      const a = makeDNumAnim({ x: 3, y: 4 }, 7, false);
      a.start = 0;
      expect(a.dur).toBe(DNUM_MS);
      const t0 = animCtx();
      drawAnimFrame(t0.ctx, a, 0, 48, 8, 960, 960);
      const t1 = animCtx();
      drawAnimFrame(t1.ctx, a, DNUM_MS, 48, 8, 960, 960);
      const txt0 = t0.calls.find((c) => c.m === 'fillText');
      const txt1 = t1.calls.find((c) => c.m === 'fillText');
      expect(txt0!.args[0]).toBe('-7');
      expect((txt1!.args as number[])[2]).toBeLessThan((txt0!.args as number[])[2]); // підйом (y спадає)
      expect(t0.sets.some((x) => x.p === 'fillStyle' && x.v === '#ffb347')).toBe(true); // бурштин
      expect(t0.sets.some((x) => x.p === 'fillStyle' && x.v === 'rgba(10,13,18,0.85)')).toBe(true); // плашка
      const a0 = t0.sets.find((x) => x.p === 'globalAlpha')!.v as number;
      const a1 = t1.sets.filter((x) => x.p === 'globalAlpha').map((x) => x.v)[0] as number;
      expect(a1).toBeLessThan(a0); // згасання за прогресом
      expect(
        t1.sets
          .filter((x) => x.p === 'globalAlpha')
          .map((x) => x.v)
          .pop()
      ).toBe(1); // альфа відновлена
    });

    it('dnum-зцілення: текст «+N», зелений колір', () => {
      const a = makeDNumAnim({ x: 3, y: 4 }, 3, true);
      a.start = 0;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 0, 48, 8, 960, 960);
      expect(s.calls.find((c) => c.m === 'fillText')!.args[0]).toBe('+3');
      expect(s.sets.some((x) => x.p === 'fillStyle' && x.v === '#7fe2a0')).toBe(true);
    });

    it('dnum: число біля правого краю канви не виходить за межі — клімп як drawChanceLabel', () => {
      const a = makeDNumAnim({ x: 19, y: 4 }, 12, false); // «-12» біля правого краю
      a.start = 0;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 0, 48, 8, 940, 960); // вузька канва — краю досягається
      const [px, , pw] = s.calls.find((c) => c.m === 'fillRect')!.args as number[];
      expect(px).toBe(940 - ('-12'.length * 6 + 4) - 1); // клімп правого краю (3 символи → 22px)
      expect(px + pw).toBeLessThanOrEqual(940);
    });
  });

  // --- П14.5 (ADR-0072/0064): скан-радар 2.0 і хвіст перехоплення ---

  describe('П14.5: скан-радар 2.0 (gscan) — сектор-розгортка + кільця, що гаснуть', () => {
    const MAXR = 216; // (RADAR_RANGE + 0.5) * GCELL = 4.5 * 48
    const mk = (): ReturnType<typeof makeGeoScanAnim> => {
      const a = makeGeoScanAnim(384, 192, MAXR); // база (8,4): 8*48+24, 4*48+24
      a.start = 1000;
      return a;
    };

    it('кільця у межах зони радара і ростуть; сектор робить повний оберт', () => {
      const a = mk();
      const mid = animCtx();
      drawAnimFrame(mid.ctx, a, 1000 + RADAR_PULSE_MS / 2, 48, 0, 768, 384);
      // 2 кільця + клин сектора; усі радіуси — у межах зони (≤ MAXR)
      const arcs = mid.calls.filter((c) => c.m === 'arc');
      expect(arcs.length).toBe(3);
      for (const arc of arcs) {
        const args = arc.args as number[];
        expect(args[0]).toBe(384);
        expect(args[1]).toBe(192);
        expect(args[2]).toBeGreaterThan(0);
        expect(args[2]).toBeLessThanOrEqual(MAXR);
      }
      // кільце росте: радіус першого кільця на півдорозжі менший за кінцевий
      const midRing = (arcs[0]!.args as number[])[2];
      const end = animCtx();
      drawAnimFrame(end.ctx, a, 1000 + RADAR_PULSE_MS, 48, 0, 768, 384);
      const endRing = (end.calls.filter((c) => c.m === 'arc')[0]!.args as number[])[2];
      expect(endRing).toBeCloseTo(MAXR);
      expect(midRing).toBeLessThan(endRing);
      // сектор обертається: кут переднього крау (кінцевий аргумент клина) зростає
      const wedgeMid = (arcs[2]!.args as number[])[4];
      const early = animCtx();
      drawAnimFrame(early.ctx, a, 1000 + RADAR_PULSE_MS / 4, 48, 0, 768, 384);
      const wedgeEarly = (early.calls.filter((c) => c.m === 'arc')[2]!.args as number[])[4];
      expect(wedgeMid - wedgeEarly).toBeCloseTo(Math.PI / 2, 5); // чверть циклу = 90°
    });

    it('гасне: alpha спадає за прогресом і завжди відновлюється до 1', () => {
      const a = mk();
      const start = animCtx();
      drawAnimFrame(start.ctx, a, 1000, 48, 0, 768, 384);
      const mid = animCtx();
      drawAnimFrame(mid.ctx, a, 1000 + RADAR_PULSE_MS / 2, 48, 0, 768, 384);
      const end = animCtx();
      drawAnimFrame(end.ctx, a, 1000 + RADAR_PULSE_MS, 48, 0, 768, 384);
      for (const s of [start, mid, end]) {
        const alphas = s.sets.filter((p) => p.p === 'globalAlpha').map((p) => p.v);
        expect(alphas[alphas.length - 1]).toBe(1);
        const widths = s.sets.filter((p) => p.p === 'lineWidth').map((p) => p.v);
        expect(widths[widths.length - 1]).toBe(1); // стан кадру не витікає
      }
      const alpha0 = start.sets.find((p) => p.p === 'globalAlpha')!.v as number;
      const alphaMid = mid.sets.find((p) => p.p === 'globalAlpha')!.v as number;
      const alphaEnd = mid.sets
        .filter((p) => p.p === 'globalAlpha')
        .map((p) => p.v)
        .at(-2) as number;
      expect(alphaMid).toBeLessThan(alpha0); // спадає за прогресом
      expect(alphaEnd).toBeLessThanOrEqual(alphaMid);
      // останній кадр — повністю погас: усі alpha ≤ 0 (крім скидання до 1)
      const endAlphas = end.sets.filter((p) => p.p === 'globalAlpha').map((p) => p.v) as number[];
      expect(endAlphas.every((v) => v === 0 || v === 1)).toBe(true);
    });

    it('туман (ADR-0006/0032): розгортка не підсвічує НЛО — без спрайтів і тексту', () => {
      const a = mk();
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 1150, 48, 0, 768, 384);
      expect(s.calls.some((c) => c.m === 'arc')).toBe(true); // скан активний
      expect(s.calls.some((c) => c.m === 'fillText' || c.m === 'drawImage' || c.m === 'ellipse')).toBe(false);
    });

    it('замикання по X (куля): база біля краю — зсунута копія зони в кадрі', () => {
      const a = makeGeoScanAnim(48, 192, MAXR); // база (1,4): cx = 1*48+24
      a.start = 1000;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 1150, 48, 0, 768, 384);
      const centers = new Set(s.calls.filter((c) => c.m === 'arc').map((c) => (c.args as number[])[0]));
      expect(centers.has(48)).toBe(true); // основна копія
      expect(centers.has(816)).toBe(true); // зсунута на світ вправо (48 + 768)
      // без розміру канви (cw/ch за замовчуванням) — лише основна копія
      const s2 = animCtx();
      drawAnimFrame(s2.ctx, a, 1150, 48, 0);
      const centers2 = new Set(s2.calls.filter((c) => c.m === 'arc').map((c) => (c.args as number[])[0]));
      expect(centers2).toEqual(new Set([48]));
    });

    it('детермінізм (ADR-0003): той самий вхід → той самий потік викликів і присвоєнь', () => {
      const draw = (): { calls: Call[]; sets: { p: string; v: unknown }[] } => {
        const s = animCtx();
        drawAnimFrame(s.ctx, mk(), 1150, 48, 0, 768, 384);
        return { calls: s.calls, sets: s.sets };
      };
      expect(draw()).toEqual(draw());
    });
  });

  describe('П14.5: хвіст перехоплення (gtrail) — згасаюча ламана останніх позицій', () => {
    it('ламана клітинкових центрів у межах канви; свічення скидається', () => {
      const a = makeGeoTrailAnim([
        { x: 0, y: 2 },
        { x: 1, y: 2 },
        { x: 2, y: 2 },
      ]);
      a.start = 1000;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 1000 + GEO_TRAIL_MS / 2, 48, 0, 768, 384);
      const mv = s.calls.find((c) => c.m === 'moveTo');
      expect(mv).toBeDefined();
      expect(mv!.args).toEqual([24, 120]); // центр (0,2)
      const lines = s.calls.filter((c) => c.m === 'lineTo').map((c) => c.args);
      expect(lines).toEqual([
        [72, 120],
        [120, 120],
      ]);
      // ціан «Рубіжу» (ADR-0064) і свічення: встановлено та скинуто
      expect(s.sets.some((p) => p.p === 'strokeStyle' && p.v === '#00e5ff')).toBe(true);
      const blurs = s.sets.filter((p) => p.p === 'shadowBlur').map((p) => p.v);
      expect(blurs[blurs.length - 1]).toBe(0);
      const widths = s.sets.filter((p) => p.p === 'lineWidth').map((p) => p.v);
      expect(widths[widths.length - 1]).toBe(1);
    });

    it('точки за межами світу клімпляться у межі канви (критерій: у межах канви)', () => {
      const a = makeGeoTrailAnim([
        { x: 0, y: 0 },
        { x: 16, y: 8 },
      ]);
      a.start = 1000;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 1100, 48, 0, 768, 384);
      const lt = s.calls.filter((c) => c.m === 'lineTo').at(-1)!.args as number[];
      expect(lt[0]).toBe(767); // cw - 1
      expect(lt[1]).toBe(383); // ch - 1
    });

    it('згасає за прогресом: alpha на середині вища, ближче до кінця — нижча; завжди скидається', () => {
      const a = makeGeoTrailAnim([
        { x: 0, y: 2 },
        { x: 1, y: 2 },
      ]);
      a.start = 1000;
      const sample = (at: number): number[] => {
        const s = animCtx();
        drawAnimFrame(s.ctx, a, at, 48, 0, 768, 384);
        const alphas = s.sets.filter((p) => p.p === 'globalAlpha').map((p) => p.v) as number[];
        expect(alphas[alphas.length - 1]).toBe(1);
        return alphas;
      };
      const mid = sample(1000 + GEO_TRAIL_MS / 2);
      const late = sample(1000 + GEO_TRAIL_MS * 0.9);
      expect(mid[0]).toBeCloseTo(0.5, 5);
      expect(late[0]).toBeCloseTo(0.1, 5);
    });

    it('менше 2 точок — не малюється (порожній хвіст); туман: без спрайтів/тексту', () => {
      const a = makeGeoTrailAnim([{ x: 1, y: 1 }]);
      a.start = 1000;
      const s = animCtx();
      drawAnimFrame(s.ctx, a, 1100, 48, 0, 768, 384);
      expect(s.calls.length).toBe(0);
      // з точками: лише лінія — без позначок НЛО
      const b = makeGeoTrailAnim([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ]);
      b.start = 1000;
      const s2 = animCtx();
      drawAnimFrame(s2.ctx, b, 1100, 48, 0, 768, 384);
      expect(s2.calls.some((c) => c.m === 'fillText' || c.m === 'drawImage' || c.m === 'ellipse')).toBe(false);
    });

    it('детермінізм (ADR-0003): той самий вхід → той самий потік викликів і присвоєнь', () => {
      const draw = (): { calls: Call[]; sets: { p: string; v: unknown }[] } => {
        const s = animCtx();
        drawAnimFrame(
          s.ctx,
          (() => {
            const a = makeGeoTrailAnim([
              { x: 1, y: 1 },
              { x: 2, y: 2 },
              { x: 3, y: 1 },
            ]);
            a.start = 1000;
            return a;
          })(),
          1100,
          48,
          0,
          768,
          384
        );
        return { calls: s.calls, sets: s.sets };
      };
      expect(draw()).toEqual(draw());
    });
  });

  // Т.129 (ADR-0118): у русі кільце кольору бійця їде з ним (аудит PR #442)
  describe('Т.129: кільце в анімації руху', () => {
    it('еліпс кольору бійця за id — у проміжній позиції шляху', () => {
      const a = makeMoveAnim(
        unit('s8', 'player', 0, 0),
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        false
      );
      a.start = 0;
      const { ctx, calls, sets } = animCtx();
      drawAnimFrame(ctx, a, a.dur, 48, 8); // t = 1 → клітинка (1,0)
      const e = calls.find((c) => c.m === 'ellipse' && c.args[2] === RING_RX); // Т.132: перші еліпси — тінь
      expect(e).toBeDefined();
      expect((e!.args as number[]).slice(0, 4)).toEqual([72, 24 + RING_DY, RING_RX, RING_RY]);
      expect(sets.filter((x) => x.p === 'strokeStyle').map((x) => x.v)).toContain(fighterLook('s8').color);
    });
  });

  // Т.144 (ADR-0125, рішення власника «А. Спокійно»): кадри спокійних копій — без руху
  describe('спокійні кадри за «менше руху» (Т.144)', () => {
    const arcR = (calls: Call[]): number[] => calls.filter((c) => c.m === 'arc').map((c) => (c.args as number[])[2]);
    it('хід: боєць проявляється в цілі (згасання навпаки), без кадрів ходьби по шляху', () => {
      const path = [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ];
      const a = calmAnim(makeMoveAnim(unit('s1', 'player', 2, 0), path, false));
      a.start = 0;
      const { ctx, calls, sets } = animCtx();
      drawAnimFrame(ctx, a, a.dur / 2, 48, 8);
      const img = calls.filter((c) => c.m === 'drawImage');
      expect(img.length).toBeGreaterThan(0);
      for (const c of img) expect((c.args as number[])[1]).toBeGreaterThanOrEqual(2 * 48 - 20); // лише біля клітинки цілі
      expect(sets.filter((x) => x.p === 'globalAlpha').map((x) => x.v)).toContain(0.5);
    });
    it('постріл з влучанням: уся лінія одразу, без спалаху дула; кільце влучання — на місці, без іскор', () => {
      const a = calmAnim(makeTracerAnim('player', { x: 0, y: 0 }, { x: 3, y: 0 }, true));
      a.start = 0;
      const fly = animCtx();
      drawAnimFrame(fly.ctx, a, 1, 48, 8, 480, 480, { side: 'player', flip: false });
      const line = fly.calls.find((c) => c.m === 'lineTo');
      expect(line?.args).toEqual([3 * 48 + 24, 24 - UNIT_TORSO_DY]); // п43.5 (Т.430): у корпус цілі
      // аудит PR #457: дуло без віддачі (повний трасер на тому кадрі віддає RECOIL_PX)
      const m0 = muzzlePoint('player', false, 24, 24, 0);
      expect(fly.calls.find((c) => c.m === 'moveTo')?.args).toEqual([m0.x, m0.y]);
      const full = makeTracerAnim('player', { x: 0, y: 0 }, { x: 3, y: 0 }, true);
      full.start = 0;
      const ff = animCtx();
      drawAnimFrame(ff.ctx, full, 1, 48, 8, 480, 480, { side: 'player', flip: false });
      expect(ff.calls.find((c) => c.m === 'moveTo')?.args).not.toEqual([m0.x, m0.y]);
      expect(fly.calls.filter((c) => c.m === 'arc')).toHaveLength(0);
      const rings = [a.dur * 0.6, a.dur * 0.95].map((now) => {
        const f = animCtx();
        drawAnimFrame(f.ctx, a, now, 48, 8, 480, 480);
        expect(f.calls.filter((c) => c.m === 'fillRect')).toHaveLength(0); // іскор немає
        return arcR(f.calls);
      });
      expect(rings[0]).toEqual(rings[1]);
      expect(rings[0]).toHaveLength(1);
    });
    it('промах: лише нерухома лінія до цілі на всю тривалість, без кілець і квадратиків', () => {
      const a = calmAnim(makeTracerAnim('alien', { x: 3, y: 0 }, { x: 0, y: 0 }, false));
      a.start = 0;
      for (const k of [0.1, 0.9]) {
        const f = animCtx();
        drawAnimFrame(f.ctx, a, a.dur * k, 48, 8, 480, 480);
        expect(f.calls.find((c) => c.m === 'lineTo')?.args).toEqual([24, 24]);
        expect(f.calls.filter((c) => c.m === 'arc' || c.m === 'fillRect')).toHaveLength(0);
      }
    });
    it('вибух: кільце на місці, без розльоту частинок', () => {
      const a = calmAnim(makeBoomAnim({ x: 2, y: 2 }));
      a.start = 0;
      const r = [0.2, 0.8].map((k) => {
        const f = animCtx();
        drawAnimFrame(f.ctx, a, a.dur * k, 48, 8, 480, 480);
        expect(f.calls.filter((c) => c.m === 'fillRect')).toHaveLength(0);
        return arcR(f.calls);
      });
      expect(r[0]).toEqual(r[1]);
    });
    it('число без підйому; загиблий згасає без смуг і частинок; дозор — кільце на місці', () => {
      const n = calmAnim(makeDNumAnim({ x: 1, y: 2 }, 3, false));
      n.start = 0;
      const y = [0.1, 0.9].map((k) => {
        const f = animCtx();
        drawAnimFrame(f.ctx, n, n.dur * k, 48, 8, 480, 480);
        return (f.calls.find((c) => c.m === 'fillRect')?.args as number[])[1];
      });
      expect(y[0]).toBe(y[1]);
      const d = calmAnim(makeDeathAnim(unit('a1', 'alien', 1, 1)));
      d.start = 0;
      const dd = animCtx();
      drawAnimFrame(dd.ctx, d, d.dur / 2, 48, 8, 480, 480);
      expect(dd.calls.filter((c) => c.m === 'rect' || c.m === 'clip')).toHaveLength(0);
      expect(dd.calls.filter((c) => c.m === 'fillRect' && (c.args as number[])[2] === 2)).toHaveLength(0);
      const o = calmAnim(makeOwFlashAnim(unit('s1', 'player', 1, 1)));
      o.start = 0;
      const r = [0.1, 0.9].map((k) => {
        const f = animCtx();
        drawAnimFrame(f.ctx, o, o.dur * k, 48, 8);
        return arcR(f.calls);
      });
      expect(r[0]).toEqual(r[1]);
    });
    it('скан-радар: нерухоме кільце на краю зони, без сектора-розгортки; пульс — так само', () => {
      const a = calmAnim(makeGeoScanAnim(500, 100, 60));
      a.start = 0;
      for (const k of [0.1, 0.7]) {
        const f = animCtx();
        drawAnimFrame(f.ctx, a, a.dur * k, 24, 0); // без ширини канви — без копій замикання по X
        expect(arcR(f.calls)).toEqual([60]);
        expect(f.calls.filter((c) => c.m === 'fill' || c.m === 'lineTo')).toHaveLength(0);
      }
      const p = calmAnim(makeGeoPulseAnim(100, 100, 60));
      p.start = 0;
      const f = animCtx();
      drawAnimFrame(f.ctx, p, p.dur * 0.2, 24, 0);
      expect(arcR(f.calls)).toEqual([60]);
    });
  });

  describe('Т.218: промінь на крутих кутах — з центру бійця (рішення власника «Центр корпусу на крутих»)', () => {
    // п21.6 (ADR-0180): з центру — лише вигляд без кадрів «угору» / «униз» (Т.226: голем і око отримали
    // кадри — тут гончак); решта стріляє з дула свого кадру (src/render.aim.test.ts)
    it('ціль строго вгорі: лінія з центру клітинки стрільця, без спалаху дула; збоку — з дула, як раніше', () => {
      const up = makeTracerAnim('alien', { x: 2, y: 5 }, { x: 2, y: 1 }, false);
      up.start = 0;
      const f = animCtx();
      drawAnimFrame(f.ctx, up, up.dur * 0.1, 48, 8, 480, 480, { side: 'alien', flip: false, kind: 'hound' });
      expect(f.calls.find((c) => c.m === 'moveTo')?.args).toEqual([2 * 48 + 24, 5 * 48 + 24 - UNIT_TORSO_DY]); // п43.5: з корпусу
      expect(f.calls.filter((c) => c.m === 'arc')).toHaveLength(0); // спалаху дула немає
      const side = makeTracerAnim('player', { x: 2, y: 5 }, { x: 6, y: 4 }, false);
      side.start = 0;
      const g = animCtx();
      drawAnimFrame(g.ctx, side, side.dur * 0.1, 48, 8, 480, 480, { side: 'player', flip: false });
      expect(g.calls.find((c) => c.m === 'moveTo')?.args).not.toEqual([2 * 48 + 24, 5 * 48 + 24]);
      expect(g.calls.filter((c) => c.m === 'arc').length).toBeGreaterThan(0);
    });
    it('турель (силует кодом) — з кінчика ствола і на крутому куті (аудит PR #534)', () => {
      const up = makeTracerAnim('player', { x: 2, y: 5 }, { x: 2, y: 1 }, false);
      up.start = 0;
      const f = animCtx();
      drawAnimFrame(f.ctx, up, up.dur * 0.1, 48, 8, 480, 480, { side: 'player', flip: false, turret: true });
      expect(f.calls.find((c) => c.m === 'moveTo')?.args).not.toEqual([2 * 48 + 24, 5 * 48 + 24]);
    });
  });

  // п27.6 (ADR-0225; 168 (а)): кадри дій ролей — хрест «Польової допомоги», риски «Ривка», приціл «Точного пострілу»
  describe('п27.6: кадр дії ролі', () => {
    const at = (act: 'aid' | 'dash' | 'precise', t: number, calm = false): { calls: Call[]; sets: { p: string; v: unknown }[] } => {
      const m = animCtx();
      const a = makeRoleAnim(act, { x: 2, y: 3 });
      a.start = 0;
      drawAnimFrame(m.ctx, calm ? calmAnim(a) : a, t * (calm ? Math.round(ROLE_MS / 2) : ROLE_MS), 48, 8);
      return m;
    };
    const arcR = (calls: Call[]): number[] => calls.filter((c) => c.m === 'arc').map((c) => (c.args as number[])[2]);
    it('«Польова допомога»: хрест з двох прямокутників і два кільця, що розходяться; колір зцілення', () => {
      const a = at('aid', 0.2);
      const b = at('aid', 0.8);
      expect(a.calls.filter((c) => c.m === 'fillRect')).toHaveLength(2);
      expect(arcR(b.calls)[0]).toBeGreaterThan(arcR(a.calls)[0]);
      expect(a.sets.some((s) => s.p === 'fillStyle' && s.v === '#7fe2a0')).toBe(true);
    });
    it('«Ривок»: шість рисок обабіч бійця і кільце; риски відлітають з часом', () => {
      const a = at('dash', 0.1);
      const b = at('dash', 0.9);
      expect(a.calls.filter((c) => c.m === 'lineTo')).toHaveLength(6);
      const firstX = (calls: Call[]): number => (calls.find((c) => c.m === 'moveTo')!.args as number[])[0];
      expect(firstX(b.calls)).toBeLessThan(firstX(a.calls)); // ліва риска — далі від бійця
    });
    it('«Точний постріл»: приціл стискається на цілі (кільце і чотири риски)', () => {
      const a = at('precise', 0);
      const b = at('precise', 0.7);
      expect(a.calls.filter((c) => c.m === 'lineTo')).toHaveLength(4);
      expect(arcR(b.calls)[0]).toBeLessThan(arcR(a.calls)[0]);
      expect(arcR(a.calls)[0]).toBeCloseTo(48 * 0.7, 9);
    });
    it('«менше руху»: нерухомий знак — той самий розмір на початку й наприкінці, лише згасання', () => {
      for (const act of ['aid', 'dash', 'precise'] as const) {
        const a = at(act, 0.1, true);
        const b = at(act, 0.9, true);
        expect(arcR(a.calls)).toEqual(arcR(b.calls));
        const alpha = (m: { sets: { p: string; v: unknown }[] }): number => m.sets.find((s) => s.p === 'globalAlpha')!.v as number;
        expect(alpha(b)).toBeLessThan(alpha(a));
      }
    });
  });
});

// src/render.p29-10.test.ts
// п29.10 (ADR-0244; рішення власника «Ефекти кодом, зброя — Gemini»): кадри снаряда «Грому», струменя «Гейзера», появи
// хмари шашки й хвилі глушника (події бою → черга анімацій, малювання кадру, «менше руху»), статична хмара і значок
// заглушеного на полі, напис «оберіг» над ціллю (280 (а)), звуки нових дій і істот.
describe('render.frames: render.p29-10', () => {
  type Call = { m: string; args: unknown[] };
  function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[]; sets: { p: string; v: unknown }[] } {
    const calls: Call[] = [];
    const sets: { p: string; v: unknown }[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, p) => (typeof p === 'string' ? (...args: unknown[]) => void calls.push({ m: p, args }) : undefined),
        set: (_t, p, v) => {
          sets.push({ p: String(p), v });
          return true;
        },
      }
    );
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, sets };
  }
  const unit = (id: string, side: 'player' | 'alien', x: number, y: number): Unit => makeUnit({ id, side, pos: { x, y } });
  const at = (a: Anim): Anim => ({ ...a, start: 0 }) as Anim; // прогрес задає now = t × dur
  const draw = (a: Anim, t: number): ReturnType<typeof ctxRec> => {
    const r = ctxRec();
    drawAnimFrame(r.ctx, at(a), t * a.dur, 48, 8, 960, 960);
    return r;
  };

  describe('п29.10: події бою → кадри нових ефектів', () => {
    it('снаряд «Грому» (подія grenade з shell) — дуга від стрільця до епіцентру перед вибухом; зміна HP — на вибуху', () => {
      const s1 = unit('s1', 'player', 2, 2);
      const a1 = unit('a1', 'alien', 6, 2);
      a1.hp = 3;
      a1.maxHp = 8;
      const ev: GameEvent[] = [{ type: 'grenade', unitId: 's1', center: { x: 6, y: 2 }, hits: [{ unitId: 'a1', damage: 5 }], shell: true }];
      const anims = animsFromEvents(ev, [s1, a1]);
      expect(anims.map((x) => x.kind)).toEqual(['shell', 'boom', 'dnum']);
      expect(anims[0].kind === 'shell' && [anims[0].from, anims[0].to, anims[0].dur]).toEqual([{ x: 2, y: 2 }, { x: 6, y: 2 }, SHELL_MS]);
      expect(carriesHp(anims[0])).toBe(false);
      expect(anims[1].kind === 'boom' && anims[1].hpFx).toEqual([{ unitId: 'a1', before: 8, after: 3 }]);
      // зі смертю: дуга, вибух, згасання, число
      const a2 = unit('a2', 'alien', 6, 2);
      a2.hp = 0;
      a2.alive = false;
      const dead: GameEvent[] = [
        { type: 'death', unitId: 'a2', killerId: 's1' },
        { type: 'grenade', unitId: 's1', center: { x: 6, y: 2 }, hits: [{ unitId: 'a2', damage: 5 }], shell: true },
      ];
      expect(animsFromEvents(dead, [s1, a2]).map((x) => x.kind)).toEqual(['shell', 'boom', 'death', 'dnum']);
      expect(pendingHp(animsFromEvents(dead, [s1, a2])).get('a2')).toBe(5);
    });

    it('шашка — кадр появи лише на видимих клітинках; глушник — хвиля радіуса з іскрами на видимих заглушених', () => {
      const s1 = unit('s1', 'player', 2, 2);
      const g = makeEnemy('golem', 'g1', 0, { x: 4, y: 2 });
      const h = makeEnemy('golem', 'g2', 0, { x: 5, y: 3 });
      const cells = [
        { x: 6, y: 2 },
        { x: 7, y: 2 },
      ];
      const vis = new Set(['2,2', '4,2', '6,2']);
      const ev: GameEvent[] = [
        { type: 'smoke', unitId: 's1', center: { x: 6, y: 2 }, cells },
        { type: 'jam', unitId: 's1', targets: ['g1', 'g2'] },
      ];
      const anims = animsFromEvents(ev, [s1, g, h], vis);
      expect(anims.map((x) => x.kind)).toEqual(['throw', 'smoke', 'jam']);
      // аудит PR #619: шашка гравця — на всіх клітинках (клітинку хмари видно лише впритул, видимість — після кидка)
      expect(anims[1].kind === 'smoke' && anims[1].cells).toEqual(cells);
      expect(anims[2].kind === 'jam' && [anims[2].at, anims[2].radius, anims[2].targets]).toEqual([
        { x: 2, y: 2 },
        JAM_RADIUS,
        [{ x: 4, y: 2 }],
      ]);
      expect(animsFromEvents([ev[0]], [s1], new Set(['2,2'])).map((x) => x.kind)).toEqual(['throw', 'smoke']);
      // чужа шашка — лише видимі клітинки; цілком у тумані — кадру немає
      const a9 = unit('a9', 'alien', 9, 9);
      const alien: GameEvent = { type: 'smoke', unitId: 'a9', center: { x: 6, y: 2 }, cells };
      expect(animsFromEvents([alien], [s1, a9], vis).map((x) => (x.kind === 'smoke' ? x.cells : x.kind))).toEqual([[{ x: 6, y: 2 }]]);
      expect(animsFromEvents([alien], [s1, a9], new Set(['2,2']))).toEqual([]);
    });

    it('280 (а): шкоду 0 поглинув «Оберіг» — число з позначкою ward («оберіг»); «Щит» — без неї («щит»)', () => {
      const s1 = unit('s1', 'player', 2, 2);
      const c = makeEnemy('demon', 'a1', 0, { x: 5, y: 2 });
      const warded: GameEvent[] = [
        { type: 'ward_hit', unitId: 'a1', absorbed: 4, left: 0 },
        { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 0 },
      ];
      const n = animsFromEvents(warded, [s1, c]).find((a) => a.kind === 'dnum');
      expect(n?.kind === 'dnum' && n.ward).toBe(true);
      const plain: GameEvent[] = [{ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 0 }];
      const m = animsFromEvents(plain, [s1, c]).find((a) => a.kind === 'dnum');
      expect(m?.kind === 'dnum' && m.ward).toBeUndefined();
      const r1 = draw({ ...makeDNumAnim({ x: 5, y: 2 }, 0, false), ward: true }, 0.5);
      expect(r1.calls.some((x) => x.m === 'fillText' && x.args[0] === 'оберіг')).toBe(true);
      const r2 = draw(makeDNumAnim({ x: 5, y: 2 }, 0, false), 0.5);
      expect(r2.calls.some((x) => x.m === 'fillText' && x.args[0] === 'щит')).toBe(true);
    });
  });

  describe('п29.10: малювання кадрів і статики', () => {
    it('снаряд — дуга з кулею й світінням; «менше руху» — пунктир траєкторії без кулі', () => {
      const a = makeShellAnim({ x: 2, y: 2 }, { x: 8, y: 2 });
      const r = draw(a, 0.5);
      const arc = r.calls.find((x) => x.m === 'arc');
      expect(arc).toBeDefined();
      expect(arc!.args[1] as number).toBeLessThan(2 * 48 + 24); // куля вище прямої лінії — дуга
      expect(r.sets.some((s) => s.p === 'shadowBlur' && s.v === 6)).toBe(true);
      const c = draw(calmAnim(a), 0.5);
      expect(c.calls.some((x) => x.m === 'setLineDash')).toBe(true);
      expect(c.calls.some((x) => x.m === 'arc')).toBe(false);
    });

    it('Т.715: кидок — у замаху граната ще в руці, далі летить дугою від руки до епіцентру; «менше руху» — пунктир', () => {
      const a = makeThrowAnim('s1', { x: 2, y: 2 }, { x: 8, y: 2 });
      const ball = (t: number): unknown[] | undefined => draw(a, t).calls.find((x) => x.m === 'arc')?.args;
      expect(draw(a, 0.3).calls).toEqual([]);
      const fly = (k: number): number => (THROW_MS - 300 * (1 - k)) / THROW_MS; // політ — останні 0,3 с кадру (ADR-0363)
      expect(ball(fly(0) - 0.01)).toBeUndefined();
      expect(ball(fly(0) + 1e-9)![0]).toBeCloseTo(2 * 48 + 24);
      expect(ball(fly(0) + 1e-9)![1]).toBeCloseTo(2 * 48 + 24 - 22);
      expect(ball(fly(0.5))![0]).toBeCloseTo(5 * 48 + 24);
      expect(ball(fly(0.5))![1] as number).toBeLessThan(2 * 48 + 24 - 22);
      expect(ball(1)!.slice(0, 2)).toEqual([8 * 48 + 24, 2 * 48 + 24]);
      const c = draw(calmAnim(a), 0.1);
      expect(c.calls.some((x) => x.m === 'setLineDash')).toBe(true);
      expect(c.calls.some((x) => x.m === 'arc')).toBe(false);
    });

    it('ADR-0363: «Тенета» бійця прилетіли кидком — без нитки, сітка росте з першого кадру; у Ткача спершу нитка', () => {
      const cells = [{ x: 5, y: 2 }];
      const lines = (a: Anim, t: number): number => draw(a, t).calls.filter((x) => x.m === 'lineTo').length;
      const own = makeWebAnim('cast', cells, { by: 's1', own: true });
      const weaver = makeWebAnim('cast', cells, { by: 'a1', from: { x: 2, y: 2 } });
      expect(lines(own, 0.2)).toBeGreaterThan(1);
      expect(lines(weaver, 0.2)).toBe(1); // сама нитка
      expect(lines(weaver, 0.7)).toBeGreaterThan(1);
      const fogged = makeWebAnim('cast', cells, { by: 'a1' }); // Ткач у тумані: нитки не видно, а сітка чекає, як і чекала
      expect(lines(fogged, 0.2)).toBe(0);
      expect(lines(fogged, 0.7)).toBeGreaterThan(1);
    });

    it('ADR-0366: «Жайвір» летить від бійця й гальмує над клітинкою; кінець — гасне на місці; «менше руху» — проявляється', () => {
      const goal = { x: 8, y: 2 };
      const up = makeSkylarkAnim(goal, { by: 's1', from: { x: 2, y: 2 } });
      const down = makeSkylarkAnim(goal);
      const shadowX = (a: Anim, t: number): number => draw(a, t).calls.find((x) => x.m === 'ellipse')!.args[0] as number; // тінь — першою
      const alpha = (a: Anim, t: number): unknown => draw(a, t).sets.find((x) => x.p === 'globalAlpha')?.v;
      const px = (x: number): number => x * 48 + 24;
      expect([shadowX(up, 0), shadowX(up, 0.5), shadowX(up, 1)]).toEqual([px(2), px(6.5), px(8)]);
      expect([shadowX(down, 0), shadowX(down, 0.9)]).toEqual([px(8), px(8)]);
      expect([alpha(up, 0.25), alpha(down, 0.25)]).toEqual([undefined, 0.75]);
      expect([shadowX(calmAnim(up), 0.25), alpha(calmAnim(up), 0.25), alpha(calmAnim(down), 0.25)]).toEqual([px(8), 0.25, 0.75]);
    });

    it('ADR-0379: збитий «Жайвір» падає вниз і перекидається, промінь та іскри гаснуть; не виходить за край поля; «менше руху» — без дороги', () => {
      const down = (x: number, y: number): Anim => makeSkylarkAnim({ x, y }, undefined, { from: { x: 2, y: 2 } });
      const call = (a: Anim, t: number, m: string): unknown[][] =>
        draw(a, t)
          .calls.filter((c) => c.m === m)
          .map((c) => c.args);
      const spot = (a: Anim, t: number): number[] => call(a, t, 'translate').at(-1) as number[];
      const [x0, y0] = [8 * 48 + 24, 5 * 48 + 24];
      expect(spot(down(8, 5), 0)).toEqual([x0, y0 - 9]);
      expect(spot(down(8, 5), 1)).toEqual([x0 + 16, y0 + 24]);
      expect(call(down(8, 5), 1, 'rotate')).toEqual([[0.55]]);
      expect(spot(calmAnim(down(8, 5)), 0)).toEqual([x0 + 16, y0 + 24]);
      expect(call(down(8, 5), 0.2, 'fillText').map((a) => a[0])).toEqual(['✕']);
      const beam = (t: number): boolean => call(down(8, 5), t, 'moveTo').some((a) => a[0] === 2 * 48 + 24 && a[1] === 2 * 48 + 24);
      expect([beam(0), beam(0.5), beam(0.7)]).toEqual([true, true, false]);
      const sparks = (t: number): boolean => draw(down(8, 5), t).sets.some((s) => s.p === 'strokeStyle' && s.v === '#ffd36b');
      expect([sparks(0.1), sparks(0.7)]).toEqual([true, false]);
      const [w, h] = [20 * 48, 20 * 48];
      const last = spot(down(19, 19), 1);
      expect([last[0]! <= w - 30, last[1]! <= h - 24]).toEqual([true, true]);
    });

    it('ADR-0379: Погляд Розриву розкривається над клітинкою, кінець — гасне, від пострілу — з іскрами; «менше руху» — лише прозорість', () => {
      const spotX = 8 * 48 + 24;
      const open = makeSightAnim({ x: 8, y: 5 }, { by: 'c1' });
      const off = makeSightAnim({ x: 8, y: 5 });
      const hexR = (a: Anim, t: number): number => {
        const [x, y] = draw(a, t).calls.find((c) => c.m === 'moveTo')!.args as number[];
        return Math.round(Math.hypot(x! - spotX, y! - (5 * 48 + 14)) * 10) / 10;
      };
      const alpha = (a: Anim, t: number): unknown => draw(a, t).sets.find((s) => s.p === 'globalAlpha')?.v;
      const sparks = (a: Anim): boolean => draw(a, 0.3).sets.some((s) => s.p === 'strokeStyle' && s.v === '#ffd36b');
      expect([hexR(open, 0), hexR(open, 1), hexR(off, 1)]).toEqual([5.1, 17, 5.1]);
      expect([alpha(open, 0.25), alpha(off, 0.25)]).toEqual([0.25, 0.75]);
      expect([hexR(calmAnim(open), 0.25), hexR(calmAnim(off), 0.75), alpha(calmAnim(open), 0.25)]).toEqual([17, 17, 0.25]);
      expect([sparks(open), sparks(off), sparks(makeSightAnim({ x: 8, y: 5 }, { shot: true }))]).toEqual([false, false, true]);
    });

    it('ADR-0379: знак — шестикутник, око й число пурпуровим; біля верхнього краю не зрізано; з «Жайвором» на тій самій клітинці числа нарізно', () => {
      const look = (y: number, paired?: boolean): { hex: number[]; num: unknown[]; ink: boolean } => {
        const r = ctxRec();
        drawRiftSight(r.ctx, { x: 3, y }, 48, 2, paired);
        const lines = r.calls.filter((c) => c.m === 'lineTo').map((c) => c.args as number[]);
        expect(lines).toHaveLength(5);
        const ys = [...lines, r.calls.find((c) => c.m === 'moveTo')!.args as number[]].map((p) => p[1]!);
        return {
          hex: [Math.min(...ys), Math.max(...ys)],
          num: r.calls.find((c) => c.m === 'fillText')!.args,
          ink: r.sets.some((s) => s.p === 'strokeStyle' && s.v === '#d07bff'),
        };
      };
      const mid = look(4);
      expect([mid.hex.map(Math.round), mid.ink]).toEqual([[4 * 48 + 14 - 17, 4 * 48 + 14 + 17], true]);
      expect(look(0).hex[0]).toBeGreaterThan(0);
      const edge = ctxRec();
      drawRiftSight(edge.ctx, { x: 0, y: 3 }, 48, 2, true);
      expect(Math.min(...edge.calls.filter((c) => c.m === 'lineTo').map((c) => c.args[0] as number))).toBeGreaterThan(0);
      const lark = ctxRec();
      drawSkylark(lark.ctx, { x: 3, y: 4 }, 48, 1, 960);
      const larkX = lark.calls.find((c) => c.m === 'fillText')!.args[1] as number;
      expect(mid.num.slice(0, 2)).toEqual(['2', larkX]);
      expect(larkX - (look(4, true).num[1] as number)).toBeGreaterThan(16); // два кружки радіуса 8 — поруч
      const zone = (side?: 'alien'): unknown[] => {
        const z = ctxRec();
        drawSkylarkZone(z.ctx, new Set(['1,1']), 48, 0, side);
        return z.sets.filter((s) => s.p === 'strokeStyle').map((s) => s.v);
      };
      expect([zone(), zone('alien')]).toEqual([['rgba(84,224,255,0.85)'], ['rgba(208,123,255,0.85)']]);
    });

    it('ADR-0368: «Кріт» їде від бійця буром уперед; знак пастки проступає й гасне; «менше руху» — без дороги', () => {
      const goal = { x: 8, y: 2 };
      const px = (x: number): number => x * 48 + 24;
      const go = makeTrapAnim('mole', goal, { from: { x: 2, y: 2 } });
      const spot = (a: Anim, t: number): unknown => draw(a, t).calls.find((x) => x.m === 'translate')!.args[0];
      const alpha = (a: Anim, t: number): unknown => draw(a, t).sets.find((x) => x.p === 'globalAlpha')?.v;
      const flipped = (a: Anim): boolean => draw(a, 0.5).calls.some((x) => x.m === 'scale');
      expect([spot(go, 0), spot(go, 0.5), spot(go, 1)]).toEqual([px(2), px(5), px(8)]);
      expect([flipped(go), flipped(makeTrapAnim('mole', { x: 1, y: 2 }, { from: { x: 2, y: 2 } }))]).toEqual([false, true]);
      const mark = makeTrapAnim('rift', goal);
      const off = makeTrapAnim('rift', goal, { gone: true });
      expect([alpha(go, 0.25), alpha(mark, 0.25), alpha(off, 0.25)]).toEqual([undefined, 0.25, 0.75]);
      expect([spot(calmAnim(go), 0.25), alpha(calmAnim(go), 0.25), spot(mark, 0)]).toEqual([px(8), 0.25, px(8)]);
      const colors = (a: Anim): unknown[] =>
        draw(a, 1)
          .sets.filter((x) => x.p === 'shadowColor')
          .map((x) => x.v);
      expect(colors(mark)).toEqual(['#ff2e88']); // пурпур Розриву
      // Т.796: у дорозі — апарат із бурштиновою лампою; доїхав, з'являється без руху чи зникає — закопаний, лампа червона
      const lamp = (a: Anim, t: number): boolean => draw(a, t).sets.some((x) => x.p === 'fillStyle' && x.v === '#ff4a2a');
      const lost = makeTrapAnim('mole', goal, { gone: true });
      expect([lamp(go, 0), lamp(go, 0.99), lamp(go, 1)]).toEqual([false, false, true]);
      expect([lamp(calmAnim(go), 0.25), lamp(lost, 0.25), lamp(mark, 1)]).toEqual([true, true, false]);
    });

    it('ADR-0368 п. 44, Т.796: із завантаженими малюнками — апарат у дорозі цілий, на місці — сама кришка корпуса в ямі', () => {
      const MOLE = { width: 96, height: 96, pic: 'mole' } as unknown as CanvasImageSource;
      const RIFT = { width: 96, height: 96, pic: 'rift' } as unknown as CanvasImageSource;
      initTraps((url, onLoad) => {
        if (/\/mole(?!-icon)[^/]*\.webp/.test(url)) onLoad(MOLE);
        else if (/\/rift-trap[^/]*\.webp/.test(url)) onLoad(RIFT);
      });
      try {
        const seen = (r: ReturnType<typeof ctxRec>) => {
          const args = (m: string): unknown[][] => r.calls.filter((x) => x.m === m).map((x) => x.args);
          expect(args('restore')).toHaveLength(args('save').length); // сяйво й поворот не дістаються наступним шарам
          const glow = r.sets.filter((x) => x.p === 'shadowColor').map((x) => x.v);
          return {
            at: args('translate'),
            pic: args('drawImage'),
            glow,
            flip: args('scale'),
            code: args('roundRect').length + args('fillRect').length,
            shade: args('ellipse').map((x) => x.slice(0, 4)), // тінь під апаратом чи яма
          };
        };
        const set = (kind: 'mole' | 'rift') => {
          const r = ctxRec();
          drawTrap(r.ctx, kind, { x: 3, y: 4 }, 48);
          return seen(r);
        };
        const road = (from: number, to: number) => seen(draw(makeTrapAnim('mole', { x: to, y: 5 }, { from: { x: from, y: 3 } }), 0.5));
        const frame = [-25, -25, 50, 50];
        const spot = [[3 * 48 + 24, 4 * 48 + 24]];
        expect(road(2, 4)).toEqual({ at: spot, pic: [[MOLE, ...frame]], glow: ['#ffb454'], flip: [], code: 0, shade: [[0, 9, 15, 5]] });
        expect(road(4, 2)).toEqual({
          at: spot,
          pic: [[MOLE, ...frame]],
          glow: ['#ffb454'],
          flip: [[-1, 1]],
          code: 0,
          shade: [[0, 9, 15, 5]],
        });
        expect(set('mole')).toEqual({
          at: spot,
          pic: [[MOLE, 7, 23, 46, 37, -11.5, -9.2, 23, 18.5]],
          glow: ['#ffb454', '#ff4a2a'],
          flip: [],
          code: 0,
          shade: [[0, 0, 15, 13.8]],
        });
        // знизу вгору: край валу, вал, вісім каменів із тінню, яма, поверх неї — кришка, лампа з відблиском
        const dug = ctxRec();
        drawTrap(dug.ctx, 'mole', { x: 3, y: 4 }, 48);
        const fills = dug.sets.filter((x) => x.p === 'fillStyle').map((x) => x.v);
        const stones = Array.from({ length: 8 }, () => ['#2c2219', '#a08a6c']).flat();
        expect(fills).toEqual(['#4a3a2b', '#75604a', ...stones, '#15100c', '#ff4a2a', '#ffe3c2']);
        const order = dug.calls.map((x) => x.m).filter((m) => ['fill', 'ellipse', 'drawImage'].includes(m));
        expect(order).toEqual([...Array<string>(18).fill('fill'), 'ellipse', 'fill', 'drawImage', 'fill', 'fill']);
        const lamp = dug.calls.filter((x) => x.m === 'arc').slice(-2);
        expect(lamp.map((x) => x.args.slice(0, 3))).toEqual([
          [3.3, -0.3, 4.2],
          [2.25, -1.35, 1.7],
        ]); // лампа — на кришці
        expect(dug.calls.filter((x) => x.m === 'lineTo')).toHaveLength(34); // край валу — двічі по 17 точок
        expect(set('rift')).toEqual({ at: spot, pic: [[RIFT, ...frame]], glow: ['#ff2e88'], flip: [], code: 0, shade: [] });
      } finally {
        initTraps(() => undefined);
      }
    });

    it('ADR-0366: над клітинкою — фігура з чотирма гвинтами й лічильник; зона — пунктиром', () => {
      const r = ctxRec();
      drawSkylark(r.ctx, { x: 3, y: 4 }, 48, 2, 960);
      expect(r.calls.filter((x) => x.m === 'ellipse')).toHaveLength(7); // тінь, чотири гвинти, корпус, око
      expect(r.calls.filter((x) => x.m === 'fillText').map((x) => x.args[0])).toEqual(['2']);
      for (const day of [0, 1]) {
        const z = ctxRec();
        drawSkylarkZone(z.ctx, new Set(['1,1', '2,1']), 48, day);
        expect(z.calls.filter((x) => x.m === 'fillRect').map((x) => x.args)).toEqual([
          [48, 48, 48, 48],
          [96, 48, 48, 48],
        ]);
        expect(z.calls.filter((x) => x.m === 'lineTo')).toHaveLength(6); // контур двох клітинок — без спільного ребра
        expect(z.calls.some((x) => x.m === 'setLineDash')).toBe(true);
      }
    });

    it('ADR-0366 п. 20: із завантаженим малюнком — тінь, кадр 60 × 60 над клітинкою й лічильник, без фігури кодом', () => {
      const IMG = { width: 96, height: 96 } as unknown as CanvasImageSource;
      initSkylark((url, onLoad) => (/skylark(?!-icon)[^/]*\.webp/.test(url) ? onLoad(IMG) : undefined));
      try {
        const r = ctxRec();
        drawSkylark(r.ctx, { x: 3, y: 4 }, 48, 2, 960);
        expect(r.calls.filter((x) => x.m === 'ellipse')).toHaveLength(1);
        expect(r.calls.filter((x) => x.m === 'drawImage').map((x) => x.args)).toEqual([[IMG, 3 * 48 - 6, 4 * 48 - 15, 60, 60]]);
        expect(r.calls.filter((x) => x.m === 'fillText').map((x) => x.args[0])).toEqual(['2']);
        // сяйво — лише малюнкові: до лічильника тінь канви скинуто
        expect(r.sets.filter((x) => x.p === 'shadowBlur' || x.p === 'shadowColor').map((x) => x.v)).toEqual(['#54e0ff', 8, 0]);
        expect(r.sets.filter((x) => x.p === 'lineWidth').map((x) => x.v)).toEqual([1.5]); // обідок лічильника
        // біля країв поля кадр притиснуто до них: гвинти не зрізано, тінь — на своїй клітинці
        const frameAt = (x: number, y: number, cells = 20): unknown[] => {
          const e = ctxRec();
          drawSkylark(e.ctx, { x, y }, 48, 2, cells * 48);
          expect(e.calls.find((c) => c.m === 'ellipse')!.args[0]).toBe(x * 48 + 24);
          return e.calls.find((c) => c.m === 'drawImage')!.args.slice(1);
        };
        // «Брама» й «Серце Розриву» — 24 × 24
        expect([frameAt(0, 0), frameAt(19, 19), frameAt(21, 5, 24), frameAt(23, 23, 24)]).toEqual([
          [0, -10, 60, 60],
          [900, 19 * 48 - 15, 60, 60],
          [21 * 48 - 6, 5 * 48 - 15, 60, 60],
          [1092, 23 * 48 - 15, 60, 60],
        ]);
        const wide = ctxRec();
        drawAnimFrame(wide.ctx, at(makeSkylarkAnim({ x: 22, y: 5 })), 0, 48, 8, 24 * 48, 24 * 48); // кадр — за шириною своєї мапи
        expect(wide.calls.find((c) => c.m === 'drawImage')!.args[1]).toBe(22 * 48 - 6);
        const f = draw(makeSkylarkAnim({ x: 8, y: 2 }, { by: 's1', from: { x: 2, y: 2 } }), 1);
        expect(f.calls.filter((x) => x.m === 'drawImage').map((x) => x.args)).toEqual([[IMG, 8 * 48 - 6, 2 * 48 - 15, 60, 60]]);
      } finally {
        initSkylark(() => undefined);
      }
    });

    it('струмінь — клуби на клітинках до голови і ціанова вісь; «менше руху» — усі клітинки одразу', () => {
      const cells = [
        { x: 3, y: 2 },
        { x: 4, y: 2 },
        { x: 5, y: 2 },
      ];
      const a = makeJetAnim({ x: 2, y: 2 }, cells);
      const early = draw(a, 0.1).calls.filter((x) => x.m === 'arc').length;
      const late = draw(a, 0.7).calls.filter((x) => x.m === 'arc').length;
      expect(early).toBeGreaterThan(0);
      expect(late).toBeGreaterThan(early);
      expect(draw(calmAnim(a), 0.1).calls.filter((x) => x.m === 'arc')).toHaveLength(late);
      expect(draw(a, 0.5).sets.some((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR)).toBe(true);
      expect(draw(makeJetAnim({ x: 2, y: 2 }, []), 0.5).calls).toEqual([]);
    });

    it('поява хмари — клуби, що ростуть і згасають; хвиля глушника — квадрат радіуса й іскри на цілях', () => {
      const s = makeSmokeAnim([{ x: 4, y: 4 }]);
      expect(s.dur).toBe(SMOKE_MS);
      const r = draw(s, 0.3);
      expect(r.calls.filter((x) => x.m === 'arc').length).toBe(5);
      expect(r.sets.some((x) => x.p === 'globalAlpha' && x.v === 0.7 * 0.7)).toBe(true);
      expect(draw(calmAnim(s), 0.3).calls.filter((x) => x.m === 'arc').length).toBe(5);
      const j = makeJamAnim({ x: 5, y: 5 }, JAM_RADIUS, [{ x: 6, y: 6 }]);
      expect(j.dur).toBe(JAM_MS);
      const jr = draw(j, 1);
      const rect = jr.calls.find((x) => x.m === 'strokeRect');
      expect(rect!.args[2]).toBe((JAM_RADIUS + 0.5) * 48 * 2);
      expect(jr.sets.some((x) => x.p === 'strokeStyle' && x.v === JAM_ALT)).toBe(true);
      expect(jr.calls.filter((x) => x.m === 'lineTo').length).toBe(4); // ламана іскри на одній цілі
      const calm = draw(calmAnim(j), 0);
      expect(calm.calls.find((x) => x.m === 'strokeRect')!.args[2]).toBe((JAM_RADIUS + 0.5) * 48 * 2);
    });

    it('статична хмара — сизе тло клітинок і клуби; без клітинок — нічого; значок заглушеного — коло з ламаною', () => {
      const r = ctxRec();
      drawSmokeCloud(r.ctx, [{ x: 1, y: 1 }], 48);
      expect(r.sets.some((s) => s.p === 'fillStyle' && s.v === SMOKE_COLOR)).toBe(true);
      expect(r.calls.filter((x) => x.m === 'fillRect')).toHaveLength(1);
      expect(r.calls.filter((x) => x.m === 'arc')).toHaveLength(10);
      const e = ctxRec();
      drawSmokeCloud(e.ctx, [], 48);
      expect(e.calls).toEqual([]);
      const m = ctxRec();
      drawJammedMark(m.ctx, 100, 100);
      expect(m.calls.filter((x) => x.m === 'arc')).toHaveLength(1);
      expect(m.sets.some((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR)).toBe(true);
      // через диспетчер: jammed — значок поверх спрайта, без поля — немає
      const view = {
        side: 'alien' as const,
        cx: 100,
        cy: 100,
        r: 8,
        hp: 5,
        maxHp: 5,
        selected: false,
        overwatch: false,
        kind: 'golem' as const,
      };
      const noop = ctxRec().ctx;
      initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => noop }) as never);
      const on = ctxRec();
      drawUnitSprite(on.ctx, { ...view, jammed: true });
      const off = ctxRec();
      drawUnitSprite(off.ctx, view);
      expect(on.sets.filter((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR).length).toBe(1);
      expect(off.sets.some((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR)).toBe(false);
    });
  });

  describe('п29.10: звуки нових дій і істот (280 (а))', () => {
    it('снаряд — пуск і вибух; струмінь, шашка, глушник — свої; «Оберіг» — свій; трутень і привид — свій постріл', () => {
      const ev = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
      expect(battleSounds(ev({ type: 'grenade', hits: [], shell: true }))).toEqual(['shell', 'grenade']);
      expect(battleSounds(ev({ type: 'jet', hits: [] }))).toEqual(['jet']);
      expect(battleSounds(ev({ type: 'smoke' }))).toEqual(['smoke']);
      expect(battleSounds(ev({ type: 'jam' }))).toEqual(['jam']);
      expect(battleSounds(ev({ type: 'skylark' }))).toEqual(['skylark']); // ADR-0366 п. 18
      expect(battleSounds(ev({ type: 'skylark_end' }))).toEqual(['skylark-end']);
      // ADR-0379: Око стріляє своїм променем, збитий апарат, знак і його кінець
      expect(battleSounds(ev({ type: 'skylark_end', shot: true }))).toEqual(['skylark-down']);
      expect([battleSounds(ev({ type: 'rift_sight' })), battleSounds(ev({ type: 'rift_sight_end' }))]).toEqual([['sight'], ['trap-off']]);
      const mine = ['mole', 'trap_seen', 'trap_cleared', 'mole_lost'] as const; // ADR-0368: знищену міну чути самим вибухом
      expect(mine.map((type) => battleSounds(ev({ type })))).toEqual([['mole'], ['trap'], ['trap-off'], []]);
      expect(battleSounds(ev({ type: 'ward' }))).toEqual(['ward']);
      expect(battleSounds(ev({ type: 'boss_shield' }))).toEqual(['shield']);
      expect(shotSound('snap', makeEnemy('swarm', 'w1', 0, { x: 0, y: 0 }))).toBe('drone');
      expect(shotSound('snap', makeEnemy('shadow', 'h1', 0, { x: 0, y: 0 }))).toBe('ghost');
      // смерть від струменя звучить після нього (серія смертей перед подією jet)
      const jet = ev({ type: 'jet', unitId: 's1', cells: [], hits: [] });
      const death = ev({ type: 'death', unitId: 'a1', killerId: 's1' });
      expect(soundOrder([death, jet])).toEqual([jet, death]);
    });
  });
});

// src/render.p31-6.test.ts
// п31.6 (Т.331, ADR-0261 п. 6): анімації Фази 31 — техномант «Ескорту» кадрами свого ряду атласа (280 (е)), хід привида,
// що розкрився в пачці, лише там, де його видно, і бульбашка «Оберегу» за чергою анімацій (284 (а)).
describe('render.frames: render.p31-6', () => {
  type Call = { m: string; args: unknown[] };
  function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
    const calls: Call[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, p) => (typeof p === 'string' ? (...args: unknown[]) => void calls.push({ m: p, args }) : undefined),
        set: () => true,
      }
    );
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }
  const atlasImg = { width: 672, height: 1632 } as unknown as CanvasImageSource;
  const make: MakeOffscreen = (w, h) =>
    ({ width: w, height: h, getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }) }) as never;
  // [рядок, стовпець] кадрів атласа бійців
  const cells = (calls: Call[]): number[][] =>
    calls
      .filter((c) => c.m === 'drawImage' && c.args[0] === atlasImg)
      .map((c) => [(c.args[2] as number) / ATLAS_FRAME, (c.args[1] as number) / ATLAS_FRAME]);
  const frame = (a: Anim, t: number): ReturnType<typeof ctxRec> => {
    a.start = 0;
    const r = ctxRec();
    drawAnimFrame(r.ctx, a, t, 48, 8, 960, 960);
    return r;
  };

  beforeEach(() => {
    initPixelSprites(make);
    initUnitAtlas((_url, onLoad) => onLoad(atlasImg));
  });

  describe('п31.6: техномант — кадри свого ряду атласа (280 (е))', () => {
    const v = {
      side: 'player' as const,
      figure: 'technomancer' as const,
      cx: 100,
      cy: 100,
      r: 8,
      maxHp: 8,
      selected: false,
      overwatch: false,
    };

    it('ряд 13 — техномант; стоїть — стовпець «стій», загиблий — «лежить»', () => {
      expect(TECHNOMANCER_ATLAS_ROW).toBe(13);
      expect(UNIT_ATLAS_H).toBe((TECHNOMANCER_ATLAS_ROW + 4) * ATLAS_FRAME); // п36.8 (Т.374): після техноманта — ряд культиста; п63.4 (Т.617): Мерехтуна; п70.4 (Т.669): Ткача
      const live = ctxRec();
      drawUnitSprite(live.ctx, { ...v, hp: 8 });
      expect(cells(live.calls)).toEqual([[TECHNOMANCER_ATLAS_ROW, ATLAS_POSE_COL.idle]]);
      const dead = ctxRec();
      drawUnitSprite(dead.ctx, { ...v, hp: 0 });
      expect(cells(dead.calls)).toEqual([[TECHNOMANCER_ATLAS_ROW, ATLAS_POSE_COL.death]]);
    });

    it('у ході — обидва кадри кроку свого ряду, а не статичний кадр', () => {
      const tech = makeTechnomancer();
      const mv = makeMoveAnim(
        tech,
        [
          { x: 3, y: 3 },
          { x: 4, y: 3 },
          { x: 5, y: 3 },
        ],
        false
      );
      expect(mv.figure).toBe('technomancer');
      const dur = 2 * MOVE_MS_PER_CELL;
      const cols = new Set<number>();
      for (const t of [0.1, 0.3, 0.6, 0.85]) {
        const got = cells(frame({ ...mv }, dur * t).calls);
        expect(got.map((c) => c[0])).toEqual([TECHNOMANCER_ATLAS_ROW]);
        cols.add(got[0]![1]!);
      }
      expect([...cols].sort()).toEqual([ATLAS_POSE_COL.idle, ATLAS_POSE_COL.walk, ATLAS_WALK2_COL]); // п58.4: між кроками — стійка
    });
  });

  // поле: боєць гравця в (5, 5); привид іде з (1, 5) до (4, 5) — впритул лише остання клітинка — і стріляє
  function ghostBatch(): { units: Unit[]; events: GameEvent[]; ghost: Unit } {
    const soldier = makeUnit({ id: 's1', side: 'player', pos: { x: 5, y: 5 } });
    const ghost = makeEnemy('shadow', 'g1', 0, { x: 4, y: 5 });
    ghost.revealed = true; // стан після пачки: розкрився пострілом
    const events: GameEvent[] = [
      { type: 'move', unitId: 'g1', from: { x: 1, y: 5 }, to: { x: 2, y: 5 } },
      { type: 'move', unitId: 'g1', from: { x: 2, y: 5 }, to: { x: 3, y: 5 } },
      { type: 'move', unitId: 'g1', from: { x: 3, y: 5 }, to: { x: 4, y: 5 } },
      { type: 'unveil', unitId: 'g1' },
      { type: 'shot', shooterId: 'g1', targetId: 's1', mode: 'snap', hit: false, damage: 0 },
    ];
    return { units: [soldier, ghost], events, ghost };
  }
  const moves = (anims: Anim[]): MoveAnim[] => anims.filter((a): a is MoveAnim => a.kind === 'move');

  describe('п31.6: хід привида, що розкрився в пачці (284 (а))', () => {
    it('хід до пострілу — veiled (зі знімком і без нього); уже розкритий раніше — ні', () => {
      const { units, events } = ghostBatch();
      expect(moves(animsFromEvents(events, units, undefined, undefined, undefined, new Set(), new Set(['g1'])))[0]!.veiled).toBe(true);
      expect(moves(animsFromEvents(events, units))[0]!.veiled).toBe(true); // перша пачка: unveil у самій пачці
      expect('veiled' in moves(animsFromEvents(events, units, undefined, undefined, undefined, new Set(), new Set()))[0]!).toBe(false);
    });

    it('хід після пострілу тієї ж пачки — не veiled', () => {
      const { units, events } = ghostBatch();
      const after: GameEvent[] = [...events, { type: 'move', unitId: 'g1', from: { x: 4, y: 5 }, to: { x: 4, y: 4 } }];
      const ms = moves(animsFromEvents(after, units, undefined, undefined, undefined, new Set(), new Set(['g1'])));
      expect(ms.map((m) => m.veiled === true)).toEqual([true, false]);
    });

    it('«Оберіг» на привиді, ще невидимому в мить чар, — без кадру вдалині від бійця, з кадром — упритул (аудит PR #677)', () => {
      const { units, events } = ghostBatch();
      const caster = makeEnemy('caster', 'c1', 1, { x: 0, y: 9 });
      const cast: GameEvent = { type: 'ward', unitId: 'c1', targetId: 'g1', amount: 4 };
      const far = animsFromEvents([cast, ...events], [...units, caster], undefined, undefined, undefined, new Set(), new Set(['g1']));
      expect(far.some((a) => a.kind === 'ward')).toBe(false);
      const near = animsFromEvents(
        [...events.slice(0, 3), cast, ...events.slice(3)],
        [...units, caster],
        undefined,
        undefined,
        undefined,
        new Set(),
        new Set(['g1'])
      );
      expect(near.filter((a) => a.kind === 'ward').map((a) => (a.kind === 'ward' ? a.at : null))).toEqual([{ x: 4, y: 5 }]);
    });

    it('знімок: до першої пачки — з першого кадру місії, далі — після кожної пачки', () => {
      const { ghost } = ghostBatch();
      ghost.revealed = false;
      const st = { units: [ghost] } as unknown as GameState;
      noteVeiledStart(st);
      ghost.revealed = true;
      noteVeiledStart(st); // наявного знімка не міняє
      expect(takeVeiledBefore(st)).toEqual(new Set(['g1']));
      expect(takeVeiledBefore(st)).toEqual(new Set());
    });

    it('veiledSeen — лише впритул до живого бійця; знімок — нерозкриті живі привиди', () => {
      const { units, ghost } = ghostBatch();
      expect([1, 2, 3, 4].map((x) => veiledSeen({ x, y: 5 }, units))).toEqual([false, false, false, true]);
      units[0]!.objective = true; // генератор — без огляду (ADR-0359)
      expect(veiledSeen({ x: 4, y: 5 }, units)).toBe(false);
      delete units[0]!.objective;
      units[0]!.alive = false;
      expect(veiledSeen({ x: 4, y: 5 }, units)).toBe(false);
      expect(veiledSnapshot([ghost])).toEqual(new Set());
      ghost.revealed = false;
      expect(veiledSnapshot([ghost])).toEqual(new Set(['g1']));
    });
  });

  describe('п31.6: бульбашка «Оберегу» за чергою анімацій (284 (а))', () => {
    const caster = makeEnemy('caster', 'c1', 0, { x: 6, y: 2 });
    const golem = makeEnemy('golem', 'a2', 1, { x: 6, y: 3 });
    const soldier = makeUnit({ id: 's1', side: 'player', pos: { x: 6, y: 6 } });

    it('«Оберіг» ставиться кадром бульбашки після ходу заклинача; до кадру — без бульбашки', () => {
      const events: GameEvent[] = [
        { type: 'move', unitId: 'c1', from: { x: 7, y: 2 }, to: { x: 6, y: 2 } },
        { type: 'ward', unitId: 'c1', targetId: 'a2', amount: 4 },
      ];
      const anims = animsFromEvents(events, [caster, golem, soldier]);
      expect(anims.map((a) => a.kind)).toEqual(['move', 'ward']);
      expect(anims[1]).toMatchObject({ side: 'alien' }); // п73.3: колір бульбашки — за стороною цілі
      const own: GameEvent[] = [{ type: 'ward', unitId: 's1', targetId: 's1', amount: 4 }];
      expect(animsFromEvents(own, [caster, golem, soldier])).toMatchObject([{ kind: 'ward', side: 'player' }]);
      expect(pendingWard(anims).get('a2')).toBe(0);
      expect(pendingWard(anims.slice(2)).has('a2')).toBe(false); // кадр відіграв — стан ядра
      // ціль у тумані — без кадру
      expect(animsFromEvents(events, [caster, golem, soldier], new Set(['6,2'])).map((a) => a.kind)).toEqual(['move']);
    });

    it('поглинання — на кадрі влучання: до трасера бульбашка зі старим запасом, після — з новим', () => {
      golem.ward = 1;
      const events: GameEvent[] = [
        { type: 'ward_hit', unitId: 'a2', absorbed: 3, left: 1 },
        { type: 'shot', shooterId: 's1', targetId: 'a2', mode: 'snap', hit: true, damage: 2 },
      ];
      const anims = animsFromEvents(events, [caster, golem, soldier]);
      const tr = anims.find((a) => a.kind === 'tracer');
      expect(tr?.kind === 'tracer' ? tr.wardFx : undefined).toEqual([{ unitId: 'a2', before: 4, after: 1 }]);
      expect(pendingWard(anims).get('a2')).toBe(4);
      expect(pendingHp(anims).has('a2')).toBe(true);
    });

    it('поглинання вибухом — на кадрі вибуху, і в серії смертей', () => {
      golem.ward = 1;
      const boom: GameEvent[] = [
        { type: 'ward_hit', unitId: 'a2', absorbed: 3, left: 1 },
        { type: 'grenade', unitId: 's1', center: { x: 6, y: 3 }, hits: [{ unitId: 'a2', damage: 2 }] } as GameEvent,
      ];
      const b = animsFromEvents(boom, [caster, golem, soldier]).find((a) => a.kind === 'boom');
      expect(b?.kind === 'boom' ? b.wardFx : undefined).toEqual([{ unitId: 'a2', before: 4, after: 1 }]);
      golem.alive = false;
      golem.hp = 0;
      const kill: GameEvent[] = [
        { type: 'ward_hit', unitId: 'a2', absorbed: 1, left: 0 },
        { type: 'death', unitId: 'a2', killerId: 's1' } as GameEvent,
        { type: 'shot', shooterId: 's1', targetId: 'a2', mode: 'snap', hit: true, damage: 9 },
      ];
      const tr = animsFromEvents(kill, [caster, golem, soldier]).find((a) => a.kind === 'tracer');
      expect(tr?.kind === 'tracer' ? tr.wardFx : undefined).toEqual([{ unitId: 'a2', before: 1, after: 0 }]);
      golem.alive = true;
      golem.hp = golem.maxHp;
    });

    it('кадр бульбашки росте до WARD_R; «менше руху» — повний радіус одразу', () => {
      const w = makeWardAnim('alien', { x: 6, y: 3 }, 'a2', 4);
      expect(w.dur).toBe(WARD_MS);
      const radii = (a: Anim, t: number): number[] =>
        frame(a, a.dur * t)
          .calls.filter((c) => c.m === 'arc')
          .map((c) => c.args[2] as number);
      const early = radii({ ...w }, 0.1)[0]!;
      expect(early).toBeLessThan(WARD_R);
      expect(radii({ ...w }, 1)[0]).toBeCloseTo(WARD_R);
      expect(radii(calmAnim({ ...w }), 0.1)[0]).toBe(WARD_R);
    });
  });
});

// src/render.p43-4.test.ts
// п43.4 (Т.429, ADR-0282; 229 (г)): поява покликаного ворога (розрив і фігура знизу вгору), підсвічування силуета
// цілі при влучанні й слово «промах» біля цілі; «менше руху» і тумблер «Анімація» — без руху.
describe('render.frames: render.p43-4', () => {
  type Call = { m: string; args: unknown[] };
  // запис викликів і присвоєнь (globalCompositeOperation, globalAlpha) контексту канви
  function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
    const calls: Call[] = [];
    const props: Record<string, unknown> = { globalAlpha: 1 };
    const ctx = new Proxy(props, {
      get: (t, p) => (typeof p === 'string' && p in t ? t[p] : (...args: unknown[]) => void calls.push({ m: String(p), args })),
      set: (t, p, v) => {
        t[String(p)] = v;
        calls.push({ m: 'set:' + String(p), args: [v] });
        return true;
      },
    });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }
  const atlasImg = { width: 672, height: 1632 } as unknown as CanvasImageSource;
  const make: MakeOffscreen = (w, h) =>
    ({ width: w, height: h, getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }) }) as never;
  const frame = (a: Anim, t: number): Call[] => {
    a.start = 0;
    const r = ctxRec();
    drawAnimFrame(r.ctx, a, t, 48, 8, 960, 960);
    return r.calls;
  };
  const atlasDraws = (calls: Call[]): number => calls.filter((c) => c.m === 'drawImage' && c.args[0] === atlasImg).length;

  beforeEach(() => {
    initPixelSprites(make);
    initUnitAtlas((_url, onLoad) => onLoad(atlasImg));
  });

  const soldier = (id: string, x: number, y: number): Unit => makeUnit({ id, side: 'player', pos: { x, y } });
  const demon = (id: string, x: number, y: number): Unit => makeUnit({ id, side: 'alien', pos: { x, y } });

  describe('п58.4 (ADR-0307 п. 4, 5): малювання відсмику, падіння, погойдування і світла пострілу', () => {
    const view = { side: 'player' as const, cx: 100, cy: 100, r: 8, hp: 5, maxHp: 5, selected: false, overwatch: false };
    const firstIdx = (calls: Call[], m: string): number => calls.findIndex((c) => c.m === m);

    it('shift зсуває лише фігуру: translate у save фігури, тінь і кільце — на cx', () => {
      const r = ctxRec();
      drawUnitSprite(r.ctx, { ...view, shift: { dx: 3, dy: 0 } });
      const tr = r.calls.findIndex((c) => c.m === 'translate' && c.args[0] === 3 && c.args[1] === 0);
      expect(tr).toBeGreaterThan(firstIdx(r.calls, 'save'));
      expect(tr).toBeLessThan(r.calls.findIndex((c) => c.m === 'drawImage' && c.args[0] === atlasImg));
      const ell = r.calls.filter((c) => c.m === 'ellipse');
      expect(ell.length).toBeGreaterThan(0);
      for (const e of ell) expect(e.args[0]).toBe(100);
    });

    it('lift піднімає фігуру, тінь лишається на підлозі й меншає', () => {
      const base = ctxRec();
      drawUnitSprite(base.ctx, view);
      const up = ctxRec();
      drawUnitSprite(up.ctx, { ...view, lift: 2 });
      expect(up.calls.some((c) => c.m === 'translate' && c.args[0] === 0 && c.args[1] === -2)).toBe(true);
      const e0 = base.calls.find((c) => c.m === 'ellipse')!;
      const e1 = up.calls.find((c) => c.m === 'ellipse')!;
      expect(e1.args[1]).toBe(e0.args[1]);
      expect(e1.args[2] as number).toBeLessThan(e0.args[2] as number);
    });

    it('смерть з атласом: спершу падає назад (rotate зі знаком сторони), далі розсипається; тумблер — одразу розсипається', () => {
      const rot = (side: 'player' | 'alien'): number => {
        const calls = frame(makeDeathAnim(makeUnit({ id: 'x', side, pos: { x: 2, y: 2 } })), (DEATH_FALL_SHARE * DEATH_MS) / 2);
        expect(calls.some((c) => c.m === 'clip')).toBe(false);
        return calls.find((c) => c.m === 'rotate')!.args[0] as number;
      };
      expect(rot('player')).toBeLessThan(0);
      expect(rot('alien')).toBeGreaterThan(0);
      const d = makeDeathAnim(makeUnit({ id: 'x', side: 'alien', pos: { x: 2, y: 2 } }));
      expect(frame({ ...d }, DEATH_FALL_SHARE * DEATH_MS + 1).some((c) => c.m === 'clip')).toBe(true);
      const still = frame(quietFx(d), 0);
      expect(still.some((c) => c.m === 'clip')).toBe(true);
      expect(still.some((c) => c.m === 'rotate')).toBe(false);
    });

    it('хід: погойдування є, а з тумблером «Анімація» вимкненим — немає', () => {
      const s = makeUnit({ id: 's1', side: 'player', pos: { x: 4, y: 1 } });
      const path = [0, 1, 2, 3, 4].map((x) => ({ x, y: 1 }));
      const lifted = (a: Anim): boolean => {
        for (let e = 0; e < 4 * MOVE_MS_PER_CELL; e += 15)
          if (frame({ ...a }, e).some((c) => c.m === 'translate' && c.args[0] === 0 && (c.args[1] as number) < 0)) return true;
        return false;
      };
      const mv = makeMoveAnim(s, path, false);
      expect(lifted(mv)).toBe(true);
      expect(lifted(quietFx(mv))).toBe(false);
    });

    it('світло пострілу на підлозі: «lighter» під стрільцем на час польоту кулі; «менше руху», удар, влучання — без нього', () => {
      const tr = makeTracerAnim('player', { x: 1, y: 1 }, { x: 5, y: 1 }, true);
      const light = (a: Anim, now: number): Call[] => {
        const r = ctxRec();
        drawShotFloorLight(r.ctx, { ...a, start: 0 } as Anim, now, 48);
        return r.calls.filter((c) => c.m === 'ellipse');
      };
      const on = light(tr, TRACER_MS / 2);
      expect(on).toHaveLength(2);
      expect(on[0]!.args[0]).toBe(48 + 24);
      expect(light(tr, TRACER_MS + 10)).toHaveLength(0);
      expect(light(calmAnim(tr), 10)).toHaveLength(0);
      expect(light({ ...tr, melee: true } as Anim, 10)).toHaveLength(0);
      const r = ctxRec();
      drawShotFloorLight(r.ctx, { ...tr, start: 0 }, 10, 48);
      expect(r.calls.some((c) => c.m === 'set:globalCompositeOperation' && c.args[0] === 'lighter')).toBe(true);
    });
  });

  describe('п43.4: поява покликаного ворога — кадр з подій', () => {
    it('підкріплення, яке загін бачив у мить появи, — кадр появи в клітинці розриву; невидиме — без кадру', () => {
      const units = [soldier('s1', 1, 1), demon('r1', 5, 5), demon('r2', 9, 9)];
      const ev: GameEvent[] = [
        { type: 'reinforce', unitId: 'r1', pos: { x: 5, y: 5 }, seen: true },
        { type: 'reinforce', unitId: 'r2', pos: { x: 9, y: 9 }, seen: false },
      ];
      const anims = animsFromEvents(ev, units, new Set(['5,5', '9,9']));
      expect(anims).toHaveLength(1);
      const a = anims[0] as AppearAnim;
      expect(a).toMatchObject({ kind: 'appear', unitId: 'r1', at: { x: 5, y: 5 }, dur: APPEAR_MS, side: 'alien' });
    });

    it('виклик якоря й зграя матки — кадри лише на видимих клітинках, з типом ворога', () => {
      const swarmA = { ...makeEnemy('swarm', 'w1', 0, { x: 3, y: 3 }) };
      const swarmB = { ...makeEnemy('swarm', 'w2', 1, { x: 7, y: 7 }) };
      const units = [soldier('s1', 1, 1), demon('a1', 2, 2), swarmA, swarmB];
      const ev: GameEvent[] = [
        { type: 'anchor_call', anchorId: 'x', unitId: 'a1', pos: { x: 2, y: 2 } },
        { type: 'nest_call', unitId: 'q', spawned: ['w1', 'w2'] },
      ];
      const anims = animsFromEvents(ev, units, new Set(['2,2', '3,3'])) as AppearAnim[];
      expect(anims.map((a) => a.unitId)).toEqual(['a1', 'w1']);
      expect(anims[1]!.enemyKind).toBe('swarm');
    });

    it('невидимий привид з розриву — без кадру (туман, ADR-0006)', () => {
      const units = [soldier('s1', 1, 1), demon('h1', 4, 4)];
      const ev: GameEvent[] = [{ type: 'reinforce', unitId: 'h1', pos: { x: 4, y: 4 }, seen: true }];
      expect(animsFromEvents(ev, units, new Set(['4,4']), undefined, undefined, new Set(['h1']))).toEqual([]);
    });

    it('pendingAppear — юніти з появою в черзі, зокрема активною', () => {
      const q: Anim[] = [
        makeAppearAnim(demon('r1', 1, 1), { x: 1, y: 1 }, 6),
        makeMissAnim({ x: 0, y: 0 }),
        makeAppearAnim(demon('r2', 2, 2), { x: 2, y: 2 }, 6),
      ];
      expect([...pendingAppear(q)]).toEqual(['r1', 'r2']);
      expect(pendingAppear([]).size).toBe(0);
    });

    it('іскри розриву детерміновані, на старті — в центрі, далі не ширше ½ клітинки', () => {
      expect(appearSparkOffset({ x: 3, y: 4 }, 2, 0)).toEqual({ dx: 0, dy: 0 });
      for (let i = 0; i < APPEAR_SPARKS; i++) {
        const o = appearSparkOffset({ x: 3, y: 4 }, i, 0.7);
        expect(o).toEqual(appearSparkOffset({ x: 3, y: 4 }, i, 0.7));
        expect(Math.abs(o.dx)).toBeLessThanOrEqual(0.45);
        expect(Math.abs(o.dy)).toBeLessThanOrEqual(0.5);
      }
    });

    it('кадр появи несе виводок і вінець чемпіона', () => {
      const u = { ...demon('c1', 1, 1), brood: 'ash' as const, champion: true };
      expect(makeAppearAnim(u, { x: 1, y: 1 }, 6)).toMatchObject({ brood: 'ash', champion: true });
    });

    it('розрив розкривається за першу половину, фігура проступає з чверті до кінця', () => {
      expect(appearRift(0)).toBe(0);
      expect(appearRift(0.25)).toBeCloseTo(0.5);
      expect(appearRift(0.5)).toBe(1);
      expect(appearReveal(0.25)).toBe(0);
      expect(appearReveal(1)).toBe(1);
    });
  });

  describe('п43.4: кадр появи', () => {
    const a = (): AppearAnim => makeAppearAnim(demon('r1', 4, 4), { x: 4, y: 4 }, 6);

    it('на початку — лише розрив, без фігури; наприкінці — фігура з атласа', () => {
      const early = frame(a(), 0.1 * APPEAR_MS);
      expect(early.some((c) => c.m === 'ellipse')).toBe(true);
      expect(atlasDraws(early)).toBe(0);
      const late = frame(a(), 0.9 * APPEAR_MS);
      expect(atlasDraws(late)).toBe(1);
      expect(late.some((c) => c.m === 'clip')).toBe(true);
    });

    it('«менше руху» (calm) — без розриву, іскор і кліпу: фігура проявляється', () => {
      const c = calmAnim(a());
      const calls = frame(c, c.dur / 2);
      // без розриву й іскор: світле ядро розриву (#ffb8e0) — ні штрихом, ні заливкою (еліпс кільця під ногами — свій)
      expect(calls.some((x) => (x.m === 'set:strokeStyle' || x.m === 'set:fillStyle') && x.args[0] === '#ffb8e0')).toBe(false);
      expect(calls.some((x) => x.m === 'clip')).toBe(false);
      expect(atlasDraws(calls)).toBe(1);
      expect(calls.find((x) => x.m === 'set:globalAlpha')?.args[0]).toBeCloseTo(0.5);
    });

    it('тумблер «Анімація» вимкнено (quietFx) — поява спокійна, трасер без підсвічування; інші кадри — як були', () => {
      expect(quietFx(a()).calm).toBe(true);
      const tr: TracerAnim = { kind: 'tracer', side: 'player', from: { x: 0, y: 0 }, to: { x: 2, y: 0 }, hit: true, dur: 350, start: null };
      expect((quietFx(tr) as TracerAnim).still).toBe(true);
      expect(quietFx(makeMissAnim({ x: 1, y: 1 })).calm).toBe(true); // «промах» — без підйому
      const boom: Anim = { kind: 'boom', at: { x: 1, y: 1 }, dur: 430, start: null };
      expect(quietFx(boom)).toBe(boom);
    });
  });

  describe('п43.4: влучання й промах', () => {
    it('постріл несе id цілі; промах по видимій цілі — «промах» біля неї, влучання — число шкоди', () => {
      const units = [soldier('s1', 1, 1), demon('d1', 4, 1)];
      const ev: GameEvent[] = [
        { type: 'shot', shooterId: 's1', targetId: 'd1', hit: false, damage: 0, mode: 'snap' } as GameEvent,
        { type: 'shot', shooterId: 's1', targetId: 'd1', hit: true, damage: 3, mode: 'snap' } as GameEvent,
      ];
      const anims = animsFromEvents(ev, units, new Set(['1,1', '4,1']));
      expect(anims.map((x) => x.kind)).toEqual(['tracer', 'dnum', 'tracer', 'dnum']);
      expect((anims[0] as TracerAnim).targetId).toBe('d1');
      expect(anims[1]).toMatchObject({ miss: true, at: { x: 4, y: 1 } });
      expect((anims[3] as DNumAnim).miss).toBeUndefined();
    });

    it('реакційний промах посеред ходу — слово й трасер у клітинці цілі в мить пострілу, не у фінальній', () => {
      const units = [soldier('s1', 1, 1), demon('d1', 6, 1)];
      const ev: GameEvent[] = [
        { type: 'move', unitId: 'd1', from: { x: 3, y: 1 }, to: { x: 4, y: 1 } } as GameEvent,
        { type: 'shot', shooterId: 's1', targetId: 'd1', hit: false, damage: 0, mode: 'snap' } as GameEvent,
        { type: 'move', unitId: 'd1', from: { x: 4, y: 1 }, to: { x: 5, y: 1 } } as GameEvent,
        { type: 'move', unitId: 'd1', from: { x: 5, y: 1 }, to: { x: 6, y: 1 } } as GameEvent,
      ];
      const anims = animsFromEvents(ev, units, new Set(['1,1', '3,1', '4,1']));
      const tr = anims.find((x) => x.kind === 'tracer') as TracerAnim;
      expect(tr.to).toEqual({ x: 4, y: 1 });
      expect(anims.find((x) => x.kind === 'dnum')).toMatchObject({ miss: true, at: { x: 4, y: 1 } });
    });

    it('промах по цілі в тумані — без слова', () => {
      const units = [demon('d1', 4, 1), soldier('s1', 9, 9)];
      const ev = [{ type: 'shot', shooterId: 's1', targetId: 'd1', hit: false, damage: 0, mode: 'snap' } as GameEvent];
      expect(animsFromEvents(ev, units, new Set(['9,9'])).map((x) => x.kind)).toEqual(['tracer']);
    });

    it('кадр «промах» — слово світлим, у спокійній копії — без підйому', () => {
      const calls = frame(makeMissAnim({ x: 3, y: 3 }), 100);
      expect(calls.find((c) => c.m === 'fillText')?.args[0]).toBe('промах');
      const calm = calmAnim(makeMissAnim({ x: 3, y: 3 }));
      const y0 = frame(calm, 0).find((c) => c.m === 'fillText')?.args[2];
      const y1 = frame(calmAnim(makeMissAnim({ x: 3, y: 3 })), calm.dur - 1).find((c) => c.m === 'fillText')?.args[2];
      expect(y1).toBe(y0);
    });

    it('підсвічування силуета: той самий кадр атласа ще раз у режимі «lighter»; без flash — один кадр', () => {
      const v = { side: 'alien' as const, cx: 100, cy: 100, r: 8, hp: 4, maxHp: 6, selected: false, overwatch: false };
      const plain = ctxRec();
      drawUnitSprite(plain.ctx, v);
      expect(atlasDraws(plain.calls)).toBe(1);
      const lit = ctxRec();
      drawUnitSprite(lit.ctx, { ...v, flash: 0.8 });
      expect(atlasDraws(lit.calls)).toBe(2);
      expect(lit.calls.some((c) => c.m === 'set:globalCompositeOperation' && c.args[0] === 'lighter')).toBe(true);
    });
  });
});

// src/render.p34-3.test.ts
// п34.3 (Т.352, ADR-0267 В1): кадри пострілу вгору / униз Аватара — з аркуша Gemini в одному чаті з кадрами ходу Т.330;
// якір дула — з поля avatarAim звіту конвертера `scripts/assets/convert_p34_t352.py`.
describe('render.frames: render.p34-3', () => {
  describe('п34.3: постріл Аватара вгору / униз', () => {
    it('якір дула «угору» — зі звіту конвертера Т.352, «униз» — Т.386 (п38.2)', () => {
      expect(MUZZLE_AIM.avatar).toEqual({ up: report.avatarAim.up.muzzle, down: report38.avatarDown.muzzle });
    });
    it('звіт — ряд Аватара; дуло «угору» вище плечей, «униз» — біля ступнів', () => {
      expect(report.avatarAim.row).toBe(ATLAS_ROW.avatar);
      const [, top, , bottom] = report.avatarAim.idleBox as [number, number, number, number];
      expect(MUZZLE_AIM.avatar!.up.y).toBeLessThan(top + (bottom - top) / 3);
      expect(MUZZLE_AIM.avatar!.down.y).toBeGreaterThan(bottom - 10);
      expect(ATLAS_AIM_COL).toEqual({ up: 5, down: 6 });
    });
  });
});

// src/render.p38-2.test.ts
// п38.2 (Т.386, ADR-0275 п. 1–2): сім сцен без псевдолітер (правка Gemini поточних сцен) і кадр пострілу Аватара вниз
// майже вертикально; звіт конвертера — `scripts/assets/convert_p38_t386.py`.
describe('render.frames: render.p38-2', () => {
  describe('п38.2: сцени без псевдолітер і постріл Аватара вниз', () => {
    it('перемальовано рівно сім сцен з ADR-0275 — у своїх теках, 688 × 384 з обрізки сирця 16:9', () => {
      expect(report38.scenes).toEqual({
        'gate-bearing': expect.objectContaining({ folder: 'scenes' }),
        'inc-escort': expect.objectContaining({ folder: 'missions' }),
        'probe-scout': expect.objectContaining({ folder: 'missions' }),
        rite: expect.objectContaining({ folder: 'missions' }),
        ritual: expect.objectContaining({ folder: 'missions' }),
        betrayal: expect.objectContaining({ folder: 'scenes' }),
        'betrayal-finale-lost': expect.objectContaining({ folder: 'scenes' }),
      });
      for (const s of Object.values(report38.scenes)) {
        const [x0, y0, x1, y1] = s.crop as [number, number, number, number];
        expect(Math.abs((x1 - x0) / (y1 - y0) - 688 / 384)).toBeLessThan(0.01);
        expect(s.out).toEqual([688, 384]);
      }
    });
    it('кадр «униз» — ряд Аватара, стовпець ATLAS_AIM_COL.down; якір дула — зі звіту', () => {
      expect(report38.avatarDown.row).toBe(ATLAS_ROW.avatar);
      expect(report38.avatarDown.col).toBe(ATLAS_AIM_COL.down);
      expect(MUZZLE_AIM.avatar!.down).toEqual(report38.avatarDown.muzzle);
    });
    it('промінь униз майже вертикально: кінець — у межах ширини фігури «стій», біля ступнів (був 13 px — ліворуч за фігурою)', () => {
      const [left, top, right, bottom] = report38.avatarDown.idleBox as [number, number, number, number];
      const { x, y } = MUZZLE_AIM.avatar!.down;
      expect(x).toBeGreaterThanOrEqual(left);
      expect(x).toBeLessThanOrEqual(right);
      expect(y).toBeGreaterThan(top + ((bottom - top) * 3) / 4);
    });
    it('промінь униз вертикальний: кінець під верхом ядра променя (рядок плечей) — по x не далі 3 px, по y — до ступнів', () => {
      const { beamTop, idleBox } = report38.avatarDown;
      const { x, y } = MUZZLE_AIM.avatar!.down;
      expect(Math.abs(x - beamTop.x)).toBeLessThanOrEqual(3);
      expect(y - beamTop.y).toBeGreaterThan(((idleBox[3]! - idleBox[1]!) * 2) / 5);
      expect(y).toBeGreaterThan(idleBox[3]! - 5);
    });
  });
});
