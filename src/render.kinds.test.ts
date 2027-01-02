// src/render.kinds.test.ts
// Тести модуля (ADR-0299): злито з render.kinds, render.p29-4, render.p29-5, render.p29-6, render.p31-5, render.p39-5.

// Шапка колишнього render.kinds:
// src/render.kinds.test.ts
// п17.5 (ADR-0152; аудит PR #510): тип ворога доходить до малювання в кадрах анімаційного шару —
// хід (з «менше руху» і без), смерть (обидва варіанти), трасер (якір дула за підказкою), удар
// гончака («менше руху» — повні риски, промах — бліді). Атлас — мок, завантажений синхронно.

import { beforeEach, describe, expect, it, afterEach } from 'vitest';
import {
  ATLAS_FRAME,
  ATLAS_ROW,
  MUZZLE_ANCHOR,
  drawAnimFrame,
  drawGatePortal,
  drawUnitSprite,
  drawWard,
  WARD_R,
  initPixelSprites,
  turretMuzzle,
  initUnitAtlas,
  ANCHOR_COLOR,
  CIVILIAN_ATLAS_ROW,
  CIVILIAN_COAT,
  drawAnchorSprite,
  drawCivilianSprite,
  muzzlePoint,
  type MakeOffscreen,
  ESCORT_ZONE_COLOR,
  GENERATOR_COLOR,
  INCIDENT_COLORS,
  drawEscortZone,
  drawGeneratorSprite,
  drawIncidentSprite,
  drawBossFrame,
  drawBossShield,
  MISSION_OBJECT_COL,
  UNIT_ATLAS_H,
  UNIT_ATLAS_W,
  atlasRowOf,
  drawLair,
  drawMissionObject,
  drawShardOnCell,
  initMissionObjects,
  BEYOND_WALL_COLS,
  INCIDENT_ICON,
  INCIDENT_SHEET_TYPES,
  beyondWallCol,
  beyondWallMassCols,
  initIncidentIcons,
  setCanvasTheme,
} from './render';
import { robotMuzzle } from './render-units';
import { makeRobot } from './core/robot';
import {
  recoilPx,
  tracerShare,
  DEATH_MS,
  MOVE_MS_PER_CELL,
  TRACER_MS,
  makeDeathAnim,
  makeMoveAnim,
  makeTracerAnim,
  makeWardAnim,
  WARD_MS,
  SHADOW_ALPHA,
  unitFigure,
  type Anim,
  BOSS_FRAME,
  ENEMY_LOOK,
  LOOK_AS,
  FACE_ORDER,
  cellHash,
  UNIT_DRAW,
  unitFrameOrigin,
} from './core/render-core';
import { CANVAS_PALETTES, type ThemeId } from './core/canvas-palette';
import { makeAnchor, makeCivilian, makeGenerator, TECH_ID, makeTechnomancer } from './core/mission';
import { makeEnemy, BOSS_KINDS, ENEMY_ORDER, type EnemyKind } from './core/enemies';
import { createGame, makeUnit, type GameEvent, type GameState, type Unit } from './core/combat';
import { enemyMenuHtml, enemyMenuView } from './ui/enemy-menu';
import { battleEventText } from './ui/journal';
import { battleSounds, shotSound, soundOrder } from './ui/audio';
import { INCIDENT_WIN, incidentBanner } from './ui/battle';
import { INCIDENT_TITLE, INCIDENT_WORD } from './ui/incidents-panel';
import { SKIES, SKY_NAMES, missionSky } from './ui/ambient';
import { INCIDENT_TYPES } from './core/incidents';
import reportRaw from '../scripts/assets/p39-t395-report.json?raw';

describe('render.kinds: render.kinds', () => {
  type Call = { m: string; args: unknown[] };
  const atlasImg = { width: 480, height: 480 } as unknown as CanvasImageSource;

  // мок offscreen для піксельних спрайтів (знак дозору тощо) — лише заглушка
  const make: MakeOffscreen = (w, h) =>
    ({ width: w, height: h, getContext: () => new Proxy({}, { get: () => () => undefined, set: () => true }) }) as never;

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

  const atlasRows = (calls: Call[]): number[] =>
    calls.filter((c) => c.m === 'drawImage' && c.args[0] === atlasImg).map((c) => (c.args[2] as number) / ATLAS_FRAME);

  const frame = (a: Anim, t: number, hint?: Parameters<typeof drawAnimFrame>[7]): ReturnType<typeof ctxRec> => {
    a.start = 0;
    const r = ctxRec();
    drawAnimFrame(r.ctx, a, t, 48, 8, 960, 960, hint);
    return r;
  };

  beforeEach(() => {
    initPixelSprites(make);
    initUnitAtlas((_url, onLoad) => onLoad(atlasImg));
  });

  describe('п17.5: тип ворога в кадрах анімаційного шару', () => {
    it('хід голема — ряд голема; «менше руху» — теж; демон — ряд 1', () => {
      const g = makeEnemy('golem', 'a1', 0, { x: 3, y: 3 });
      const mv = makeMoveAnim(
        g,
        [
          { x: 3, y: 3 },
          { x: 4, y: 3 },
        ],
        false
      );
      expect(atlasRows(frame(mv, 100).calls)).toEqual([ATLAS_ROW.golem]);
      const calm = makeMoveAnim(
        g,
        [
          { x: 3, y: 3 },
          { x: 4, y: 3 },
        ],
        false
      );
      calm.calm = true;
      expect(atlasRows(frame(calm, 100).calls)).toEqual([ATLAS_ROW.golem]);
      const d = makeEnemy('demon', 'a2', 0, { x: 3, y: 3 });
      expect(
        atlasRows(
          frame(
            makeMoveAnim(
              d,
              [
                { x: 3, y: 3 },
                { x: 4, y: 3 },
              ],
              false
            ),
            100
          ).calls
        )
      ).toEqual([ATLAS_ROW.demon]);
    });

    it('смерть ока — кадр смерті ряду ока; «менше руху» — теж', () => {
      const e = makeEnemy('eye', 'a1', 0, { x: 3, y: 3 });
      expect(atlasRows(frame(makeDeathAnim(e), DEATH_MS / 2).calls)).toEqual([ATLAS_ROW.eye]);
      const calm = makeDeathAnim(e);
      calm.calm = true;
      expect(atlasRows(frame(calm, DEATH_MS / 2).calls)).toEqual([ATLAS_ROW.eye]);
    });

    it('трасер з підказкою голема — старт від якоря дула голема, не демона', () => {
      const a = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, false);
      a.enemyKind = 'golem';
      const mv = frame(a, TRACER_MS / 2, { side: 'alien', flip: false, kind: 'golem' }).calls.find((c) => c.m === 'moveTo');
      const want = muzzlePoint('alien', false, 264, 264, 0, 'golem');
      expect(MUZZLE_ANCHOR.golem).not.toEqual(MUZZLE_ANCHOR.alien);
      expect((mv!.args as number[])[0]).toBeCloseTo(want.x, 0);
      expect(Math.round((mv!.args as number[])[1]!)).toBe(want.y);
    });

    it('удар гончака: «менше руху» — повні риски одразу, промах — бліді (альфа 0,45)', () => {
      const calm = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 4, y: 5 }, true);
      calm.melee = true;
      calm.calm = true;
      const c = frame(calm, 1)
        .calls.filter((x) => x.m === 'lineTo')
        .map((x) => x.args as number[]);
      expect(c).toHaveLength(3);
      for (const [, y] of c) expect(y).toBe(264 + 13); // повна довжина: від y − 13 до y + 13
      const miss = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 4, y: 5 }, false);
      miss.melee = true;
      const m = frame(miss, TRACER_MS / 2);
      expect(m.sets.find((s) => s.p === 'globalAlpha')?.v).toBe(0.45);
      const hit = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 4, y: 5 }, true);
      hit.melee = true;
      expect(frame(hit, 1).sets.find((s) => s.p === 'globalAlpha')?.v).toBe(1);
    });
  });

  // п18.5 (ADR-0157; рішення власника «А. Кодом»): турель — силует кодом, ствол до точки дула; Брама — портал.
  describe('п18.5: турель і портал Брами', () => {
    const view = (over: object) => ({
      side: 'player' as const,
      cx: 100,
      cy: 100,
      r: 8,
      hp: 12,
      maxHp: 12,
      selected: false,
      overwatch: false,
      ring: '#9aa1ab',
      turret: true,
      ...over,
    });

    it('турель — без кадру атласа; ствол закінчується в точці дула турелі (і дзеркально), нижче плашки HP', () => {
      for (const flip of [false, true]) {
        const r = ctxRec();
        drawUnitSprite(r.ctx, view({ flip }));
        expect(atlasRows(r.calls)).toEqual([]);
        const m = turretMuzzle(flip, 100, 100, 0);
        expect(m).toEqual({ x: flip ? 74 : 126, y: 94 }); // п39.5: кінчик ствола кадру Gemini (p39-t395-report.json)
        expect(m.y).toBeGreaterThan(100 - 12); // плашка HP — до cy − 12
        expect(r.calls.some((c) => c.m === 'lineTo' && c.args[0] === m.x && c.args[1] === m.y)).toBe(true);
        expect(r.calls.filter((c) => c.m === 'arc').length).toBe(2); // башта і сенсор
      }
    });

    it('загибла турель — лише основа, без ствола і башти; без turret — кадр атласа', () => {
      const r = ctxRec();
      drawUnitSprite(r.ctx, view({ hp: 0 }));
      expect(r.calls.filter((c) => c.m === 'arc')).toEqual([]);
      const s = ctxRec();
      drawUnitSprite(s.ctx, view({ turret: undefined }));
      expect(atlasRows(s.calls)).toEqual([0]);
    });

    it('трасер турелі — з кінчика ствола (MuzzleHint.turret), з віддачею назад', () => {
      const tr = makeTracerAnim('player', { x: 2, y: 2 }, { x: 8, y: 2 }, true);
      const r = frame(tr, 1, { side: 'player', flip: false, turret: true });
      const start = r.calls.find((c) => c.m === 'moveTo')!;
      expect(start.args[1]).toBe(2 * 48 + 24 - 6); // п39.5: ствол кадру Gemini — 6 px вище центру
      expect(start.args[0] as number).toBeGreaterThan(2 * 48 + 24 + 15);
    });

    it('загибель турелі — розчиняється силуетом кодом, без кадру оперативника (аудит PR #516)', () => {
      const t = { id: 't1', side: 'player', pos: { x: 3, y: 1 }, maxHp: 12, turret: true } as Parameters<typeof makeDeathAnim>[0];
      const d = makeDeathAnim(t);
      expect(d.turret).toBe(true);
      for (const calm of [false, true]) {
        const r = frame({ ...d, calm }, DEATH_MS / 2);
        expect(atlasRows(r.calls)).toEqual([]);
      }
      const s = makeDeathAnim({ ...t, id: 's1', turret: undefined });
      expect('turret' in s).toBe(false);
      expect(atlasRows(frame(s, DEATH_MS / 2).calls)).toEqual([0]);
    });

    // ADR-0381 п. 35: «Борсук» кодом — менша башта турелі на колісній базі
    it('«Борсук», доки малюнка немає: корпус і три колеса з вогнями теми; знищений — без вогнів', () => {
      const wheels = (over: object): unknown[][] => {
        const r = ctxRec();
        drawUnitSprite(r.ctx, view({ robot: true, ...over }));
        expect(atlasRows(r.calls)).toEqual([]);
        return r.calls.filter((c) => c.m === 'arc' && c.args[1] === 100 + 21 - 5.5).map((c) => c.args);
      };
      const at = [86, 100, 114].flatMap((x) => [
        [x, 115.5, 5.5, 0, Math.PI * 2],
        [x, 115.5, 1.6, 0, Math.PI * 2],
      ]);
      expect(wheels({})).toEqual(at);
      expect(wheels({ hp: 0 })).toEqual(at);
      const lights = (hp: number): number => {
        const r = ctxRec();
        drawUnitSprite(r.ctx, view({ robot: true, hp }));
        return r.sets.filter((s) => s.p === 'fillStyle' && s.v === '#00e5ff').length;
      };
      expect([lights(12), lights(0)]).toEqual([4, 0]); // три колеса й сенсор башти
      const plain = ctxRec();
      drawUnitSprite(plain.ctx, view({}));
      expect(plain.calls.filter((c) => c.m === 'scale')).toEqual([]);
    });

    it('«Борсук» у русі, у загибелі й у пострілі — своєю фігурою', () => {
      const r = makeRobot({ x: 3, y: 1 });
      const path = [
        { x: 3, y: 1 },
        { x: 4, y: 1 },
      ];
      const move = makeMoveAnim(r, path, true);
      const death = makeDeathAnim(r);
      expect([move.robot, death.robot, death.turret]).toEqual([true, true, true]);
      const wheels = (calls: { m: string; args: unknown[] }[]): number => calls.filter((c) => c.m === 'arc' && c.args[2] === 5.5).length;
      for (const calm of [false, true]) {
        for (const a of [
          { ...move, calm },
          { ...death, calm },
        ]) {
          const f = frame(a, a.dur / 2);
          expect(atlasRows(f.calls)).toEqual([]);
          expect(wheels(f.calls)).toBe(3);
        }
      }
      for (const k of [0.1, 0.25, 0.4, 0.6, 0.75, 0.9]) {
        const hubs = frame(move, move.dur * k).calls.filter((c) => c.m === 'arc' && c.args[2] === 5.5);
        expect(hubs.map((c) => c.args[1])).toEqual(Array(3).fill(1 * 48 + 24 + 15.5)); // колеса не відриваються від підлоги
      }
      const fighter = makeMoveAnim(makeUnit({ id: 's1', side: 'player', pos: { x: 3, y: 1 } }), path, true);
      expect('robot' in fighter).toBe(false);
      const shot = makeTracerAnim('player', { x: 2, y: 2 }, { x: 8, y: 2 }, true);
      const from = (robot: boolean): unknown[] =>
        frame(shot, 1, {
          side: 'player',
          flip: false,
          turret: true,
          robot,
        }).calls.find((c) => c.m === 'moveTo')!.args;
      expect(from(true).slice(0, 2)).toEqual(
        Object.values(robotMuzzle(false, 2 * 48 + 24, 2 * 48 + 24, recoilPx(1 / shot.dur, tracerShare(shot))))
      );
      expect(from(true)[1]).not.toBe(from(false)[1]);
    });

    it('портал: два еліпси і шість іскор; закритий — приглушений', () => {
      const r = ctxRec();
      drawGatePortal(r.ctx, { cx: 456, cy: 216, size: 48, open: true });
      expect(r.calls.filter((c) => c.m === 'ellipse').length).toBe(2);
      expect(r.calls.filter((c) => c.m === 'fillRect').length).toBe(6);
      expect(r.sets.find((x) => x.p === 'globalAlpha')!.v).toBe(1);
      const c = ctxRec();
      drawGatePortal(c.ctx, { cx: 456, cy: 216, size: 48, open: false });
      expect(c.sets.find((x) => x.p === 'globalAlpha')!.v).toBe(0.45);
    });
  });

  // п23.6 (ADR-0197; рішення власника «Кандидати ADR-0192»): цивільний «Порятунку» і якір Розриву — силуети кодом
  // замість кадру атласа: на полі, у кадрах ходу (з «менше руху» і без) і загибелі.
  describe('п23.6: цивільний і якір кодом', () => {
    const civ = makeCivilian(0);
    const anchor = makeAnchor();
    const view = (side: 'player' | 'alien', over: Partial<Parameters<typeof drawUnitSprite>[1]> = {}) => ({
      side,
      cx: 100,
      cy: 100,
      r: 8,
      hp: 6,
      maxHp: 6,
      selected: false,
      overwatch: false,
      ...over,
    });

    it('unitFigure: цивільний, якір; боєць і демон — без фігури', () => {
      expect(unitFigure(civ)).toBe('civilian');
      expect(unitFigure(anchor)).toBe('anchor');
      expect(unitFigure(makeEnemy('demon', 'a1', 0, { x: 1, y: 1 }))).toBeUndefined();
    });

    it('цивільний — кадр свого ряду атласа (п31.5); фолбек кодом: пальто кольору CIVILIAN_COAT і голова; загиблий — лежить, сірий', () => {
      const r = ctxRec();
      drawUnitSprite(r.ctx, view('player', { figure: 'civilian' }));
      expect(atlasRows(r.calls)).toEqual([CIVILIAN_ATLAS_ROW]);
      const c = ctxRec();
      drawCivilianSprite(c.ctx, view('player'));
      expect(c.sets.some((s) => s.p === 'fillStyle' && s.v === CIVILIAN_COAT)).toBe(true);
      expect(c.calls.filter((x) => x.m === 'arc').length).toBe(1);
      const d = ctxRec();
      drawCivilianSprite(d.ctx, view('player', { hp: 0 }));
      expect(d.sets.some((s) => s.p === 'fillStyle' && s.v === '#4a4d55')).toBe(true);
      expect(d.calls.some((c) => c.m === 'fillRect' && c.args[2] === 22)).toBe(true);
    });

    it('якір — вир кодом (два еліпси, шість іскор) у пурпурі Розриву; знищений — один згаслий еліпс', () => {
      const r = ctxRec();
      drawUnitSprite(r.ctx, view('alien', { figure: 'anchor', hp: 16, maxHp: 16 }));
      expect(atlasRows(r.calls)).toEqual([]);
      expect(r.calls.filter((c) => c.m === 'ellipse').length).toBeGreaterThanOrEqual(2);
      expect(r.sets.some((s) => s.p === 'strokeStyle' && s.v === ANCHOR_COLOR)).toBe(true);
      const d = ctxRec();
      drawAnchorSprite(d.ctx, view('alien', { hp: 0 }));
      expect(d.calls.filter((c) => c.m === 'ellipse').length).toBe(1);
      expect(d.calls.filter((c) => c.m === 'fillRect')).toEqual([]);
    });

    it('хід і загибель цивільного (і «менше руху») — кадри ряду цивільного (п31.5); загибель якоря — без кадру атласа', () => {
      const mv = makeMoveAnim(
        civ,
        [
          { x: 17, y: 17 },
          { x: 16, y: 17 },
        ],
        false
      );
      expect(mv.figure).toBe('civilian');
      for (const calm of [false, true]) expect(atlasRows(frame({ ...mv, calm }, MOVE_MS_PER_CELL / 2).calls)).toEqual([CIVILIAN_ATLAS_ROW]);
      for (const u of [civ, anchor]) {
        const d = makeDeathAnim(u);
        expect(d.figure).toBe(unitFigure(u));
        const rows = u === civ ? [CIVILIAN_ATLAS_ROW] : [];
        for (const calm of [false, true]) expect(atlasRows(frame({ ...d, calm }, DEATH_MS / 2).calls)).toEqual(rows);
      }
      const s = makeDeathAnim(makeEnemy('demon', 'a1', 0, { x: 1, y: 1 }));
      expect('figure' in s).toBe(false);
    });
  });

  // п29.2 (ADR-0236 п. 10): до п29.6 трутень і підривник малювались кадрами ока й гончака; п29.6 (ADR-0240) — свої ряди
  // атласа 5 і 6 і свої якорі дула (перевірки — describe render.p29-6 нижче).
  describe('п29.2 → п29.6: трутень і підривник — свої кадри', () => {
    it('свій ряд атласа й свій якір дула, не ока й гончака', () => {
      expect([ATLAS_ROW.swarm, ATLAS_ROW.bomber]).toEqual([5, 6]);
      expect(muzzlePoint('alien', true, 100, 100, 2, 'swarm')).not.toEqual(muzzlePoint('alien', true, 100, 100, 2, 'eye'));
      expect(muzzlePoint('alien', false, 100, 100, 0, 'bomber')).not.toEqual(muzzlePoint('alien', false, 100, 100, 0, 'hound'));
    });
  });

  // п29.3 (ADR-0237 п. 6): привид напівпрозорий; п29.6 (ADR-0240) — привид і заклинач зі своїми рядами атласа 7 і 8
  describe('п29.3: привид і заклинач — свої кадри (п29.6), «Оберіг»', () => {
    it('свій ряд атласа — не демона й ока', () => {
      expect([ATLAS_ROW.shadow, ATLAS_ROW.caster]).toEqual([7, 8]);
    });

    it('привид — кадр атласа з прозорістю SHADOW_ALPHA, потім 1; «Оберіг» — бульбашка й число; без нього — нічого', () => {
      const view = { side: 'alien' as const, cx: 100, cy: 100, r: 8, hp: 7, maxHp: 7, selected: false, overwatch: false };
      const sh = ctxRec();
      drawUnitSprite(sh.ctx, { ...view, kind: 'shadow' });
      const alphas = sh.sets.filter((x) => x.p === 'globalAlpha').map((x) => x.v);
      expect(alphas.slice(0, 2)).toEqual([SHADOW_ALPHA, 1]); // мок без числа прозорості — від 1
      // аудит PR #612: від прозорості виклику (згасання смерті) — множенням і з поверненням
      const sets: number[] = [];
      let alpha = 0.5;
      const real = new Proxy(
        {},
        {
          get: (_t, p) => (p === 'globalAlpha' ? alpha : () => undefined),
          set: (_t, p, v) => {
            if (p === 'globalAlpha') {
              alpha = v as number;
              sets.push(alpha);
            }
            return true;
          },
        }
      ) as unknown as CanvasRenderingContext2D;
      drawUnitSprite(real, { ...view, kind: 'shadow' });
      expect(sets.slice(0, 2)).toEqual([0.5 * SHADOW_ALPHA, 0.5]);
      const plain = ctxRec();
      drawWard(plain.ctx, { ...view, kind: 'demon' });
      expect(plain.calls).toEqual([]);
      const w = ctxRec();
      drawWard(w.ctx, { ...view, kind: 'demon', ward: 3 });
      expect(w.calls.find((c) => c.m === 'arc')?.args.slice(0, 3)).toEqual([100, 96, WARD_R]);
      expect(w.calls.some((c) => c.m === 'fillText')).toBe(false); // #1196: число — плашкою під HP, не на краю бульбашки
    });

    // п73.3 (ADR-0340 п. 12): своєму — акцент теми, ворогові — колір Заклинача; і бульбашка, і кадр появи
    it('колір «Оберегу» — за стороною цілі, у кожній темі; бульбашка бійця — у drawUnitSprite', () => {
      const view = { cx: 100, cy: 100, r: 8, hp: 7, maxHp: 7, selected: false, overwatch: false };
      const strokes = (draw: (ctx: CanvasRenderingContext2D) => void): unknown[] => {
        const r = ctxRec();
        draw(r.ctx);
        return r.sets.filter((s) => s.p === 'strokeStyle').map((s) => s.v);
      };
      const own = { ...view, side: 'player' as const, ward: 4 };
      const appear = (c: CanvasRenderingContext2D, side: 'player' | 'alien'): void =>
        drawAnimFrame(c, { ...makeWardAnim(side, { x: 1, y: 1 }, 'u1', 4), start: 0 }, WARD_MS / 2, 48, 8, 960, 960);
      for (const theme of ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden'] as const) {
        setCanvasTheme(theme);
        const accent = CANVAS_PALETTES[theme].tracer;
        expect(strokes((c) => drawWard(c, own))).toEqual([accent]);
        expect(strokes((c) => drawWard(c, { ...view, side: 'alien', kind: 'demon', ward: 4 }))).toEqual([ENEMY_LOOK.caster.ring]);
        expect(strokes((c) => appear(c, 'player'))).toEqual([accent]);
        expect(strokes((c) => appear(c, 'alien'))).toEqual([ENEMY_LOOK.caster.ring]);
      }
      setCanvasTheme('neon');
      const text = (ward?: number): unknown[] => {
        const r = ctxRec();
        drawUnitSprite(r.ctx, { ...own, ward });
        return r.calls.filter((c) => c.m === 'fillText').map((c) => c.args[0]);
      };
      expect(text(4)).toContain('◈4');
      expect(text().some((x) => String(x).startsWith('◈'))).toBe(false);
      // #1196: плашка числа — у межах клітинки (48 px) під плашкою HP; у пострілі HP не пишеться, а ця дула не накриває
      const plates = (over: object): unknown[][] => {
        const r = ctxRec();
        drawUnitSprite(r.ctx, { ...own, ...over });
        return r.calls.filter((c) => c.m === 'fillRect' && c.args[3] === 11).map((c) => c.args);
      };
      for (const over of [{}, { flip: true }, { side: 'alien', kind: 'demon' }, { overwatch: true }, { ward: 12 }]) {
        const [hp, ward] = plates(over) as [number[], number[]];
        expect(ward[1]! - hp[1]!, 'без накладання').toBeGreaterThanOrEqual(11);
        expect([ward[0]! >= 76, ward[0]! + ward[2]! <= 124, ward[1]! >= 76, ward[1]! + 11 <= 124]).toEqual([true, true, true, true]);
      }
      for (const side of ['player', 'alien'] as const)
        for (const flip of [false, true])
          for (const aim of [-4, -3, -2, -1, 0, 1, 2, 3, 4] as const) {
            const shot = plates({ pose: 'fire', side, flip, aim }) as number[][];
            expect(shot).toHaveLength(1);
            const [x, y, pw] = shot[0] as [number, number, number];
            const m = muzzlePoint(side, flip, 100, 100, 0, undefined, aim);
            const covers = m.x >= x && m.x <= x + pw && m.y >= y && m.y <= y + 11;
            expect(x < 100, 'плашка — з боку спини').toBe((side === 'player') !== flip);
            const [two] = plates({ pose: 'fire', side, flip, aim, intent: ['retreat', 'watch'] }) as number[][];
            expect([two![0], two![1]! >= 76 && two![1]! + 11 <= 124], 'і з двома намірами').toEqual([x, true]);
            expect(covers, `${side} flip=${flip} aim=${aim}: дуло (${m.x},${m.y}), плашка (${x},${y})`).toBe(false);
          }
      expect(text(4).filter((x) => x === '7')).toHaveLength(1);
    });
  });
});

// src/render.p29-4.test.ts
// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): мінімальний вигляд нових місій кодом до аркушів п29.6 —
// генератор «Оборони» на полі, рамка точки евакуації «Ескорту», значки нових інцидентів на мапі міста.
describe('render.kinds: render.p29-4', () => {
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

  const view = (hp: number) => ({ side: 'player' as const, cx: 100, cy: 100, r: 8, hp, maxHp: 20, selected: false, overwatch: false });

  describe('п29.4: генератор «Оборони» на полі', () => {
    it('фігура генератора — корпус і бірюзове ядро кодом, без кадру атласа; знищений — темний корпус без ядра', () => {
      expect(unitFigure(makeGenerator({ x: 3, y: 3 }))).toBe('generator');
      const r = ctxRec();
      drawUnitSprite(r.ctx, { ...view(20), figure: 'generator' });
      expect(r.calls.some((c) => c.m === 'drawImage')).toBe(false);
      expect(r.sets.some((s) => s.p === 'strokeStyle' && s.v === GENERATOR_COLOR)).toBe(true);
      expect(r.calls.filter((c) => c.m === 'arc').length).toBe(2);
      const d = ctxRec();
      drawGeneratorSprite(d.ctx, view(0));
      expect(d.calls.filter((c) => c.m === 'arc')).toEqual([]);
      expect(d.sets.some((s) => s.p === 'fillStyle' && s.v === '#2a2630')).toBe(true);
    });
  });

  describe('п29.4: точка евакуації «Ескорту»', () => {
    it('салатова пунктирна рамка на кожну клітинку, стан канви відновлено', () => {
      const r = ctxRec();
      drawEscortZone(
        r.ctx,
        [
          { x: 16, y: 16 },
          { x: 17, y: 16 },
        ],
        48
      );
      expect(r.calls.filter((c) => c.m === 'strokeRect').map((c) => c.args)).toEqual([
        [16 * 48 + 3, 16 * 48 + 3, 41, 41],
        [17 * 48 + 3, 16 * 48 + 3, 41, 41],
      ]);
      expect(r.sets.some((s) => s.p === 'strokeStyle' && s.v === ESCORT_ZONE_COLOR)).toBe(true);
      expect(r.calls.map((c) => c.m).filter((m) => m === 'save' || m === 'restore')).toEqual(['save', 'restore']);
    });
  });

  describe('п29.4: значки нових інцидентів на мапі міста', () => {
    it('«Оборона» — квадрат із блискавкою своїм кольором; «Ескорт» — стрілка своїм кольором', () => {
      const a = ctxRec();
      drawIncidentSprite(a.ctx, { cx: 24, cy: 24, size: 48, type: 'оборона', share: 0 });
      expect(a.sets.some((s) => s.p === 'strokeStyle' && s.v === INCIDENT_COLORS.оборона)).toBe(true);
      expect(a.calls.filter((c) => c.m === 'strokeRect').length).toBe(1);
      expect(a.calls.filter((c) => c.m === 'lineTo').length).toBe(3 + 3); // ромб (3) і блискавка (3)
      const e = ctxRec();
      drawIncidentSprite(e.ctx, { cx: 24, cy: 24, size: 48, type: 'ескорт', share: 0 });
      expect(e.sets.some((s) => s.p === 'fillStyle' && s.v === INCIDENT_COLORS.ескорт)).toBe(true);
      expect(e.calls.filter((c) => c.m === 'lineTo').length).toBe(3 + 6); // ромб (3) і стрілка (6)
      expect(e.calls.filter((c) => c.m === 'strokeRect')).toEqual([]);
    });
  });
});

// src/render.p29-5.test.ts
// п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): мінімальний вигляд «Гнізда» і босів до аркушів п29.6 — рамка
// боса й щит Вартового на полі, значок «Гнізда» на мапі, рядки меню на ворогові, журнал, звуки, тексти місії.
describe('render.kinds: render.p29-5', () => {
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
  const view = (hp = 40) => ({ side: 'alien' as const, cx: 100, cy: 100, r: 8, hp, maxHp: 40, selected: false, overwatch: false });

  describe('п29.5: рамка боса і щит Вартового на полі', () => {
    it('рамка — два золоті еліпси; без boss чи мертвий — нічого', () => {
      const r = ctxRec();
      drawBossFrame(r.ctx, { ...view(), boss: true });
      expect(r.calls.filter((c) => c.m === 'ellipse')).toHaveLength(2);
      expect(r.sets.some((s) => s.p === 'strokeStyle' && s.v === BOSS_FRAME)).toBe(true);
      for (const v of [view(), { ...view(0), boss: true }]) {
        const n = ctxRec();
        drawBossFrame(n.ctx, v);
        expect(n.calls).toEqual([]);
      }
    });

    it('щит — золота бульбашка; без shielded — нічого; спрайт ворога малює рамку і щит', () => {
      const r = ctxRec();
      drawBossShield(r.ctx, { ...view(), shielded: true });
      expect(r.calls.filter((c) => c.m === 'arc')).toHaveLength(1);
      const n = ctxRec();
      drawBossShield(n.ctx, view());
      expect(n.calls).toEqual([]);
      const all = ctxRec();
      drawUnitSprite(all.ctx, { ...view(), kind: 'warden', figure: 'anchor', boss: true, shielded: true }); // фігура кодом — без атласа
      expect(all.sets.filter((s) => s.p === 'strokeStyle' && s.v === BOSS_FRAME).length).toBeGreaterThanOrEqual(2);
    });

    it('п29.6 (ADR-0240): матка і Вартовий — свої кадри (ряди 9 і 10); кільце обох — золото рамки', () => {
      expect([LOOK_AS.queen, LOOK_AS.warden, ATLAS_ROW.queen, ATLAS_ROW.warden]).toEqual(['queen', 'warden', 9, 10]);
      expect(ENEMY_LOOK.queen.ring).toBe(BOSS_FRAME);
    });

    it('значок «Гнізда» на мапі — три комірки кольору босів', () => {
      expect(INCIDENT_COLORS.гніздо).toBe(BOSS_FRAME.toUpperCase());
      const r = ctxRec();
      drawIncidentSprite(r.ctx, { cx: 50, cy: 50, size: 32, type: 'гніздо', share: 1 });
      expect(r.calls.filter((c) => c.m === 'arc').length).toBeGreaterThanOrEqual(3);
    });
  });

  function heart(): { st: GameState; w: Unit; n: Unit } {
    const w = makeEnemy('warden', 'warden', 0, { x: 10, y: 10 });
    const n = makeUnit({ id: 'node1', name: 'Вузол щита 1', side: 'alien', pos: { x: 3, y: 15 }, hp: 8, maxHp: 8 });
    n.anchor = true;
    n.node = true;
    const st = createGame({ map: { width: 20, height: 20, blocked: new Set() }, units: [w, n] });
    return { st, w, n };
  }

  describe('п29.5: меню на ворогові — боси й вузол', () => {
    it('матка: «Нерухома · кличе зграю…», шкода й броня', () => {
      const q = makeEnemy('queen', 'queen', 0, { x: 5, y: 5 });
      const st = createGame({ map: { width: 20, height: 20, blocked: new Set() }, units: [q] });
      const html = enemyMenuHtml(enemyMenuView(st, q, undefined));
      expect(html).toContain('Матка гнізда');
      expect(html).toContain('Нерухома · кличе зграю кожні 3 ходи, лютуючи — щоходу');
      expect(html).toContain('Шкода 3–6');
      expect(html).toContain('Броня 1');
    });

    it('Вартовий: промінь; під щитом — рядок щита; вузол — без шкоди, обличчя-вир', () => {
      const { st, w, n } = heart();
      let html = enemyMenuHtml(enemyMenuView(st, w, undefined));
      expect(html).toContain('Промінь б’є всіх бійців на лінії');
      expect(html).not.toContain('Щит:');
      w.hp = 30;
      w.raged = true; // друга стадія — позначка бою (bossStages)
      html = enemyMenuHtml(enemyMenuView(st, w, undefined));
      expect(enemyMenuView(st, w, undefined).shielded).toBe(true);
      expect(html).toContain('◈ Щит: шкоди не бере, поки стоять вузли щита');
      const nv = enemyMenuView(st, n, undefined);
      expect(nv.node).toBe(true);
      const nh = enemyMenuHtml(nv);
      expect(nh).toContain('Нерухомий, не стріляє · тримає щит Вартового Серця');
      expect(nh).not.toContain('Шкода');
      expect(nh).toContain('radial-gradient');
    });
  });

  describe('п29.5: журнал і звуки подій босів', () => {
    const nm = (id: string): string => (id === 'queen' ? 'Матка гнізда' : 'Вартовий Серця');
    const ev = (e: GameEvent): GameEvent => e;
    it('виклик зграї, друга стадія, щит; невидимий бос — без рядка стадії й щита', () => {
      expect(battleEventText(ev({ type: 'nest_call', unitId: 'queen', spawned: ['a5', 'a6', 'a7'] }), nm)).toEqual({
        text: '✦ Матка гнізда кличе зграю: трутнів 3',
        cls: 'lose',
      });
      expect(
        battleEventText(ev({ type: 'nest_call', unitId: 'queen', spawned: ['a5'] }), nm, undefined, undefined, () => false)?.text
      ).toBe('✦ ворог кличе зграю: трутнів 1');
      expect(battleEventText(ev({ type: 'boss_stage', unitId: 'queen' }), nm)).toEqual({ text: '✹ Матка гнізда лютує!', cls: 'lose' });
      expect(battleEventText(ev({ type: 'boss_shield', unitId: 'warden', absorbed: 5 }), nm)).toEqual({
        text: '◈ Вартовий Серця: щит поглинув 5 — тримають вузли',
        cls: '',
      });
      const hidden = (): boolean => false;
      expect(battleEventText(ev({ type: 'boss_stage', unitId: 'queen' }), nm, undefined, undefined, hidden)).toBeNull();
      expect(battleEventText(ev({ type: 'boss_shield', unitId: 'warden', absorbed: 5 }), nm, undefined, undefined, hidden)).toBeNull();
    });

    it('аудит PR #614: постріл матки — звук голема, Вартового — ока (як кадри)', () => {
      const q = makeEnemy('queen', 'queen', 0, { x: 1, y: 1 });
      const w = makeEnemy('warden', 'warden', 0, { x: 1, y: 1 });
      expect([shotSound('snap', q), shotSound('aimed', w)]).toEqual(['golem', 'eye']);
    });

    it('звуки: щит — «shield» після пострілу, виклик зграї — «rift»', () => {
      expect(battleSounds(ev({ type: 'boss_shield', unitId: 'warden', absorbed: 4 }))).toEqual(['shield']);
      expect(battleSounds(ev({ type: 'nest_call', unitId: 'queen', spawned: ['a5'] }))).toEqual(['rift']);
      const shot = ev({ type: 'shot', shooterId: 's1', targetId: 'warden', mode: 'snap', hit: true, damage: 0 });
      const shield = ev({ type: 'boss_shield', unitId: 'warden', absorbed: 4 });
      expect(soundOrder([shield, shot])).toEqual([shot, shield]);
    });
  });

  describe('п29.5: тексти «Гнізда» (рішення власника «Матка і Вартовий»)', () => {
    it('назва, слово журналу, банер перемоги', () => {
      expect([INCIDENT_TITLE.гніздо, INCIDENT_WORD.гніздо, INCIDENT_WIN.гніздо]).toEqual([
        'Гніздо Розриву',
        'гніздо Розриву',
        'ГНІЗДО ЗНИЩЕНО ✓',
      ]);
      expect(incidentBanner('гніздо', 'перемога')).toBe('ГНІЗДО ЗНИЩЕНО ✓');
      expect(incidentBanner('гніздо', 'поразка')).toContain('ІНЦИДЕНТ ПРОВАЛЕНО ✗');
    });
  });
});

// src/render.p29-6.test.ts
// п29.6 (ADR-0240): графіка першої половини Фази 29 — свої ряди атласа й бюсти нових істот і босів, фігури місій з
// аркуша (генератор, вузол щита, лігво, техномант) із запасом кодом, погода в брифінгу, вкладка «Вороги й місії».
describe('render.kinds: render.p29-6', () => {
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
  const IMG = { tag: 'objects' } as unknown as CanvasImageSource;
  const withObjects = (): void => initMissionObjects((_url, onLoad) => onLoad(IMG));
  const noObjects = (): void => initMissionObjects(() => undefined);
  const drawn = (calls: Call[]): unknown[][] => calls.filter((c) => c.m === 'drawImage' && c.args[0] === IMG).map((c) => c.args);

  // Модуль render ділить стан між файлами тесту (у колишньому окремому файлі атлас не був завантажений).
  beforeEach(() => initUnitAtlas(() => undefined));
  afterEach(noObjects);

  describe('п29.6: свої кадри й бюсти нових типів', () => {
    it('кожен тип — свій ряд атласа (5–11 після чинних), вигляд — свій (LOOK_AS), розмір атласа 672 × 1632', () => {
      // п30.9 (ADR-0254): Аватар Голосу — свій ряд 11 (до п30.9 — вигляд Вартового)
      // п63.4 (Т.617, ADR-0323 п. 7): «Мерехтун» — свій ряд 15 і свій вигляд (до п63.4 — кадри привида)
      expect([LOOK_AS.blinker, atlasRowOf('blinker')]).toEqual(['blinker', 15]);
      // п70.4 (Т.669, ADR-0333 п. 7): «Ткач» — свій ряд 16 і свій вигляд (до п70.4 — кадри заклинача)
      expect([LOOK_AS.weaver, atlasRowOf('weaver')]).toEqual(['weaver', 16]);
      const kinds: EnemyKind[] = [...ENEMY_ORDER.filter((k) => k !== 'blinker' && k !== 'weaver'), 'queen', 'warden', 'avatar'];
      expect(BOSS_KINDS).toEqual(['queen', 'warden', 'avatar']);
      expect([LOOK_AS.avatar, atlasRowOf('avatar')]).toEqual(['avatar', 11]);
      // п36.8 (Т.374, ADR-0270 п. 7): «Культист» — свій ряд 14 і свій вигляд (до п36.8 — кадри привида)
      expect([LOOK_AS.cultist, atlasRowOf('cultist')]).toEqual(['cultist', 14]);
      expect(kinds.map((k) => LOOK_AS[k])).toEqual(kinds);
      expect(kinds.map((k) => atlasRowOf(k))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      expect(atlasRowOf(undefined)).toBe(ATLAS_ROW.demon);
      expect([UNIT_ATLAS_W, UNIT_ATLAS_H]).toEqual([672, 1632]); // п31.5 (Т.330): ряд 12 — цивільний; п31.6 (Т.331): ряд 13 — техномант; п36.8: ряд 14 — культист; п63.4: ряд 15 — Мерехтун; п70.4: ряд 16 — Ткач
    });

    it('ряди бюстів — ENEMY_ORDER, далі боси; якір дула є в кожного нового типу', () => {
      // п63.2 (ADR-0323 п. 18): явний перелік — «Мерехтун» у кінці ENEMY_ORDER рядів не зсуває; п63.4 (Т.617): його бюст — ряд 12
      expect(FACE_ORDER).toEqual([
        ...ENEMY_ORDER.filter((k) => k !== 'blinker' && k !== 'weaver'),
        'queen',
        'warden',
        'avatar',
        'cultist',
        'blinker',
        'weaver',
      ]); // п30.9: бюст Аватара — ряд 10; п36.8: культиста — 11; п70.4: Ткача — 13
      for (const k of ['swarm', 'bomber', 'shadow', 'caster', 'queen', 'warden', 'avatar', 'cultist', 'blinker', 'weaver'] as const) {
        const m = MUZZLE_ANCHOR[k];
        expect(m.x).toBeGreaterThanOrEqual(0);
        expect(m.x).toBeLessThan(48); // натив ворога — ліворуч: дуло в лівій половині кадру
        expect(m.y).toBeGreaterThan(20);
        expect(m.y).toBeLessThan(96);
      }
    });
  });

  describe('п29.6: фігури місій з аркуша', () => {
    it('unitFigure: генератор, вузол щита, техномант — свої; цивільний і якір — як були', () => {
      expect(unitFigure(makeGenerator({ x: 3, y: 3 }))).toBe('generator');
      expect(unitFigure(makeTechnomancer())).toBe('technomancer');
      expect(makeTechnomancer().id).toBe(TECH_ID);
      const node = makeUnit({ id: 'n1', side: 'alien', pos: { x: 1, y: 1 } });
      node.anchor = true;
      node.node = true;
      expect(unitFigure(node)).toBe('node');
      node.node = undefined;
      expect(unitFigure(node)).toBe('anchor');
      const civ = makeUnit({ id: 'c1', side: 'player', pos: { x: 1, y: 1 } });
      civ.civilian = true;
      expect(unitFigure(civ)).toBe('civilian');
    });

    it('без аркуша — нічого (кодом малює викликач), лігво — лише еліпс; з аркушем — кадр свого стовпця', () => {
      const r = ctxRec();
      expect(drawMissionObject(r.ctx, 'generator', 100, 100)).toBe(false);
      expect(r.calls).toEqual([]);
      const lair = ctxRec();
      drawLair(lair.ctx, { x: 17, y: 17 }, 40);
      expect(lair.calls.map((c) => c.m)).toContain('ellipse');
      expect(lair.calls.some((c) => c.m === 'drawImage')).toBe(false);
      withObjects();
      for (const [obj, col] of Object.entries(MISSION_OBJECT_COL)) {
        const w = ctxRec();
        expect(drawMissionObject(w.ctx, obj as keyof typeof MISSION_OBJECT_COL, 100, 100)).toBe(true);
        expect(drawn(w.calls)).toHaveLength(1);
        expect(drawn(w.calls)[0]!.slice(1, 5)).toEqual([col * 96, 0, 96, 96]);
      }
    });

    it('спрайт: живий генератор, техномант і вузол — з аркуша; знищені — кодом; лігво — у клітинці LAIR', () => {
      withObjects();
      const v = { cx: 100, cy: 100, r: 8, maxHp: 8, selected: false, overwatch: false };
      for (const [side, figure] of [
        ['player', 'generator'],
        ['player', 'technomancer'],
        ['alien', 'node'],
      ] as const) {
        const live = ctxRec();
        drawUnitSprite(live.ctx, { ...v, side, figure, hp: 8 });
        expect(drawn(live.calls)).toHaveLength(1);
        const dead = ctxRec();
        drawUnitSprite(dead.ctx, { ...v, side, figure, hp: 0 });
        expect(drawn(dead.calls)).toEqual([]);
        expect(dead.calls.length).toBeGreaterThan(0); // запасний силует кодом
      }
      const l = ctxRec();
      drawLair(l.ctx, { x: 17, y: 17 }, 40);
      expect(drawn(l.calls)[0]!.slice(1, 3)).toEqual([MISSION_OBJECT_COL.lair * 96, 0]);
    });

    it('п63.4 (Т.617, ADR-0323 п. 7): уламок на клітинці й над носієм — кадри аркуша; без аркуша — ромб кодом', () => {
      expect(MISSION_OBJECT_COL).toMatchObject({ shard: 8, shardLoose: 9 });
      const v = {
        cx: 100,
        cy: 100,
        r: 8,
        maxHp: 8,
        selected: false,
        overwatch: false,
        side: 'player' as const,
        figure: 'generator' as const,
        hp: 8,
        shard: true,
      }; // фігура з аркуша — без піксельного рушія (порядок shuffle)
      const codeCell = ctxRec();
      drawShardOnCell(codeCell.ctx, { x: 2, y: 3 }, 40);
      expect(drawn(codeCell.calls)).toEqual([]);
      expect(codeCell.calls.map((c) => c.m)).toContain('lineTo');
      withObjects();
      const cell = ctxRec();
      drawShardOnCell(cell.ctx, { x: 2, y: 3 }, 40);
      expect(drawn(cell.calls).map((a) => a.slice(1, 3))).toEqual([[MISSION_OBJECT_COL.shard * 96, 0]]);
      const carrier = ctxRec();
      drawUnitSprite(carrier.ctx, v);
      expect(drawn(carrier.calls).map((a) => a[1])).toContain(MISSION_OBJECT_COL.shardLoose * 96);
      const fallen = ctxRec();
      drawUnitSprite(fallen.ctx, { ...v, hp: 0 });
      expect(drawn(fallen.calls).map((a) => a[1])).not.toContain(MISSION_OBJECT_COL.shardLoose * 96);
    });
  });

  describe('п29.6: погода в брифінгу (рішення власника «Так, рядком»)', () => {
    it('назва в кожної погоди; без району — погоди немає', () => {
      expect(SKIES.map((s) => SKY_NAMES[s])).toEqual(['ясно', 'туман', 'дощ', 'злива']);
      expect(missionSky({ probeId: 'p1', minute: 0 })).toBeUndefined();
      expect(SKIES).toContain(missionSky({ probeId: 'p1', minute: 0, region: 'west' }));
    });
  });
});

// src/render.p31-5.test.ts
// п31.5 (Т.330, ADR-0261 п. 6): нові аркуші Gemini Фази 31 — якір і зруйнований якір з аркуша фігур місій, значки
// інцидентів на мапі, варіанти стіни «того боку»; без аркушів — кодом, як раніше.
describe('render.kinds: render.p31-5', () => {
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
  const OBJ = { tag: 'objects' } as unknown as CanvasImageSource;
  const ICONS = { tag: 'incidents' } as unknown as CanvasImageSource;
  const drawn = (calls: Call[], img: unknown): unknown[][] =>
    calls.filter((c) => c.m === 'drawImage' && c.args[0] === img).map((c) => c.args);

  afterEach(() => {
    initMissionObjects(() => undefined);
    initIncidentIcons(() => undefined);
  });

  describe('п31.5: якір Розриву з аркуша фігур місій', () => {
    const anchor = (hp: number) => ({
      side: 'alien' as const,
      figure: 'anchor' as const,
      cx: 100,
      cy: 100,
      r: 8,
      hp,
      maxHp: 16,
      selected: false,
      overwatch: false,
    });

    it('живий — стовпець anchor, знищений — anchorBroken; без аркуша — вир кодом (еліпси)', () => {
      expect(MISSION_OBJECT_COL).toMatchObject({ anchor: 4, anchorBroken: 5 });
      initMissionObjects((_u, onLoad) => onLoad(OBJ));
      const live = ctxRec();
      drawUnitSprite(live.ctx, anchor(16));
      expect(drawn(live.calls, OBJ).map((a) => a[1])).toEqual([MISSION_OBJECT_COL.anchor * 96]);
      const dead = ctxRec();
      drawUnitSprite(dead.ctx, anchor(0));
      expect(drawn(dead.calls, OBJ).map((a) => a[1])).toEqual([MISSION_OBJECT_COL.anchorBroken * 96]);
      initMissionObjects(() => undefined);
      const code = ctxRec();
      drawUnitSprite(code.ctx, anchor(16));
      expect(code.calls.filter((c) => c.m === 'drawImage')).toEqual([]);
      expect(code.calls.filter((c) => c.m === 'ellipse').length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('п31.5: значки інцидентів на мапі', () => {
    const sprite = (type: (typeof INCIDENT_TYPES)[number], share = 0.5) => ({ cx: 100, cy: 100, size: 48, type, share });

    it('з аркушем — клітинка за INCIDENT_TYPES по центру і дуга вікна кольору типу; ромба кодом немає', () => {
      initIncidentIcons((_u, onLoad) => onLoad(ICONS));
      INCIDENT_TYPES.slice(0, INCIDENT_SHEET_TYPES).forEach((t, i) => {
        const r = ctxRec();
        drawIncidentSprite(r.ctx, sprite(t));
        const d = drawn(r.calls, ICONS);
        expect(d).toHaveLength(1);
        expect(d[0].slice(1, 5)).toEqual([i * INCIDENT_ICON, 0, INCIDENT_ICON, INCIDENT_ICON]);
        const [, , , , , x, y, w, h] = d[0] as number[];
        expect(x + w / 2).toBeCloseTo(100);
        expect(y + h / 2).toBeCloseTo(100);
        expect(w).toBe(h);
        expect(r.calls.filter((c) => c.m === 'moveTo')).toEqual([]);
        expect(r.calls.filter((c) => c.m === 'arc')).toHaveLength(1);
      });
      expect(Object.keys(INCIDENT_COLORS)).toEqual([...INCIDENT_TYPES]);
    });

    it('п33.4: «Диверсії» на аркуші немає — з аркушем ромб кодом', () => {
      expect(INCIDENT_SHEET_TYPES).toBe(5);
      initIncidentIcons((_u, onLoad) => onLoad(ICONS));
      const r = ctxRec();
      drawIncidentSprite(r.ctx, sprite('диверсія'));
      expect(drawn(r.calls, ICONS)).toEqual([]);
      expect(r.calls.filter((c) => c.m === 'moveTo').length).toBeGreaterThan(0);
    });

    it('без аркуша — ромб кодом, як раніше; дуги немає, коли вікно скінчилось', () => {
      const r = ctxRec();
      drawIncidentSprite(r.ctx, sprite('якір', 0));
      expect(r.calls.filter((c) => c.m === 'drawImage')).toEqual([]);
      expect(r.calls.filter((c) => c.m === 'moveTo').length).toBeGreaterThan(0);
      expect(r.calls.filter((c) => c.m === 'arc')).toEqual([]);
    });
  });

  describe('п31.5: варіанти стіни «того боку»', () => {
    it('варіант — за cellHash серед чотирьох стовпців (чинна стіна і три нові); на полі трапляються всі', () => {
      expect(BEYOND_WALL_COLS).toEqual([0, 5, 6, 7]);
      const seen = new Set<number>();
      for (let x = 0; x < 12; x++)
        for (let y = 0; y < 12; y++) {
          const c = beyondWallCol(x, y);
          expect(c).toBe(BEYOND_WALL_COLS[cellHash(x, y) % 4]);
          seen.add(c);
        }
      expect([...seen].sort()).toEqual([0, 5, 6, 7]);
    });
  });

  describe('п31.5 (аудит PR #676): варіант стіни — один на суцільну масу', () => {
    it('маса (з діагоналями) бере варіант першої клітинки в порядку рядків; окремі маси — свої', () => {
      const walls = new Set(['3,1', '4,1', '5,2', '5,3', '9,9']);
      const m = beyondWallMassCols(walls);
      for (const k of ['3,1', '4,1', '5,2', '5,3']) expect(m.get(k)).toBe(beyondWallCol(3, 1));
      expect(m.get('9,9')).toBe(beyondWallCol(9, 9));
      expect(m.size).toBe(5);
    });
  });
});

// src/render.p39-5.test.ts
// п39.5 (Т.395, ADR-0276 п. 6): турель штурму — кадр Gemini з аркуша фігур місій (стовпці turret / turretDead);
// без аркуша — силует кодом (п18.5, render.kinds.test.ts).
describe('render.kinds: render.p39-5', () => {
  const report = JSON.parse(reportRaw) as { turret: { muzzle: [number, number] } };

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
  const OBJ = { tag: 'objects' } as unknown as CanvasImageSource;
  const drawn = (calls: Call[]): unknown[][] => calls.filter((c) => c.m === 'drawImage' && c.args[0] === OBJ).map((c) => c.args);
  const view = (over: object) => ({
    side: 'player' as const,
    cx: 100,
    cy: 100,
    r: 8,
    hp: 12,
    maxHp: 12,
    selected: false,
    overwatch: false,
    ring: '#9aa1ab',
    turret: true,
    ...over,
  });

  afterEach(() => {
    initMissionObjects(() => undefined);
    setCanvasTheme('neon');
  });

  describe('п39.5: турель з аркуша фігур місій', () => {
    it('жива — стовпець turret, загибла — turretDead; кадр — геометрія бійця (unitFrameOrigin, UNIT_DRAW)', () => {
      expect(MISSION_OBJECT_COL).toMatchObject({ turret: 6, turretDead: 7 });
      initMissionObjects((_u, onLoad) => onLoad(OBJ));
      const o = unitFrameOrigin(100, 100);
      const live = ctxRec();
      drawUnitSprite(live.ctx, view({}));
      expect(drawn(live.calls)).toEqual([[OBJ, 6 * 96, 0, 96, 96, o.x, o.y, UNIT_DRAW, UNIT_DRAW]]);
      expect(live.calls.filter((c) => c.m === 'arc')).toEqual([]); // без башти кодом
      const dead = ctxRec();
      drawUnitSprite(dead.ctx, view({ hp: 0, recoil: 3 }));
      expect(drawn(dead.calls)).toEqual([[OBJ, 7 * 96, 0, 96, 96, o.x, o.y, UNIT_DRAW, UNIT_DRAW]]); // загибла — без віддачі
    });

    it('погляд ліворуч — дзеркало навколо cx; віддача — назад від погляду в рідному напрямку кадру', () => {
      initMissionObjects((_u, onLoad) => onLoad(OBJ));
      const r = ctxRec();
      drawUnitSprite(r.ctx, view({ flip: true, recoil: 3 }));
      const scale = r.calls.find((c) => c.m === 'scale');
      expect(scale?.args).toEqual([-1, 1]);
      const tr = r.calls.filter((c) => c.m === 'translate').map((c) => c.args);
      expect(tr).toEqual([
        [100, 0],
        [-100, 0],
      ]);
      expect(drawn(r.calls)[0]![5]).toBe(unitFrameOrigin(100, 100).x - 3);
    });

    it('кінчик ствола кадру (звіт конвертера, «muzzle») — точка дула турелі на полі', () => {
      const [mx, my] = report.turret.muzzle;
      const o = unitFrameOrigin(100, 100);
      const m = turretMuzzle(false, 100, 100, 0);
      expect(Math.abs(o.x + (mx * UNIT_DRAW) / 96 - m.x)).toBeLessThan(1);
      expect(Math.abs(o.y + (my * UNIT_DRAW) / 96 - m.y)).toBeLessThan(1);
      expect(turretMuzzle(true, 100, 100, 0).x).toBe(200 - m.x);
    });

    it('ADR-0275 п. 3, ADR-0348: жива турель кожної теми — свій кадр (вогні в акценті теми), неон і загибла — з аркуша', () => {
      const own = Object.fromEntries(
        ['dawn', 'brass', 'noon', 'lagoon', 'garden'].map((id) => [id, { tag: id } as unknown as CanvasImageSource])
      ) as Record<Exclude<ThemeId, 'neon'>, CanvasImageSource>;
      initMissionObjects((url, onLoad) => onLoad(Object.entries(own).find(([id]) => url.includes('turret-' + id))?.[1] ?? OBJ));
      const o = unitFrameOrigin(100, 100);
      for (const [theme, img] of [['neon', OBJ], ...Object.entries(own)] as [ThemeId, CanvasImageSource][]) {
        setCanvasTheme(theme);
        const r = ctxRec();
        drawUnitSprite(r.ctx, view({}));
        const d = r.calls.filter((c) => c.m === 'drawImage').map((c) => c.args);
        expect(d, theme).toEqual([[img, img === OBJ ? 6 * 96 : 0, 0, 96, 96, o.x, o.y, UNIT_DRAW, UNIT_DRAW]]);
        const dead = ctxRec();
        drawUnitSprite(dead.ctx, view({ hp: 0 }));
        expect(
          drawn(dead.calls).map((a) => a[1]),
          theme
        ).toEqual([7 * 96]);
      }
    });
  });

  // ADR-0381 п. 36 (Т.851): малюнок Gemini — robot.webp (цілий, знищений) і robot-<тема>.webp
  describe('п91.5: «Борсук» з малюнка', () => {
    const ART = { tag: 'robot' } as unknown as CanvasImageSource;
    const pics = (calls: { m: string; args: unknown[] }[]): unknown[][] => calls.filter((c) => c.m === 'drawImage').map((c) => c.args);
    const K = 51 / 96;
    const at = { x: 100 - 51 / 2, y: 100 + 21 - 84 * K };
    const robot = (over: object): ReturnType<typeof view> => view({ robot: true, ...over });
    const art = (onLoad: (url: string) => CanvasImageSource): void => initMissionObjects((url, load) => load(onLoad(url)));

    it('цілий і знищений — клітинки свого файла, низ коліс на місці; без коліс кодом; знищений — без віддачі й повороту', () => {
      art((url) => (url.includes('/robot.') ? ART : OBJ));
      setCanvasTheme('neon');
      for (const [over, col] of [
        [{}, 0],
        [{ hp: 0, recoil: 3, aim: 2 }, 1],
      ] as const) {
        const r = ctxRec();
        drawUnitSprite(r.ctx, robot(over));
        expect(pics(r.calls)).toEqual([[ART, col * 96, 0, 96, 96, at.x, at.y, 51, 51]]);
        expect(r.calls.filter((c) => c.m === 'arc')).toEqual([]);
      }
      const back = ctxRec();
      drawUnitSprite(back.ctx, robot({ recoil: 3, flip: true }));
      expect(pics(back.calls)[0]![5]).toBe(at.x - 3);
      expect(back.calls.find((c) => c.m === 'scale')?.args).toEqual([-1, 1]);
    });

    it('цілий кожної теми — свій файл, неон і знищений — robot.webp', () => {
      const own = Object.fromEntries(
        ['dawn', 'brass', 'noon', 'lagoon', 'garden'].map((id) => [id, { tag: id } as unknown as CanvasImageSource])
      );
      art((url) => Object.entries(own).find(([id]) => url.includes('/robot-' + id))?.[1] ?? (url.includes('/robot.') ? ART : OBJ));
      for (const [theme, img] of [['neon', ART], ...Object.entries(own)] as [ThemeId, CanvasImageSource][]) {
        setCanvasTheme(theme);
        const pic = (hp: number): unknown[] => {
          const r = ctxRec();
          drawUnitSprite(r.ctx, robot({ hp }));
          return pics(r.calls)[0]!.slice(0, 2);
        };
        expect([pic(12), pic(0)], theme).toEqual([
          [img, 0],
          [ART, 96],
        ]);
      }
    });

    it('ствол повертається до цілі: корпус без ствола, ствол — окремо; дуло — на кінчику, дзеркально, з віддачею', () => {
      art((url) => (url.includes('/robot.') ? ART : OBJ));
      setCanvasTheme('neon');
      const r = ctxRec();
      drawUnitSprite(r.ctx, robot({ aim: 2 }));
      expect(pics(r.calls)).toHaveLength(2);
      expect(r.calls.filter((c) => c.m === 'rotate').map((c) => c.args[0])).toEqual([-Math.PI / 4]);
      const pivot = { x: at.x + 55 * K, y: at.y + 25.5 * K };
      // той самий контур ствола — дірка в корпусі й сам ствол; віддача — вздовж повернутого ствола, корпус на місці
      const gun = [[56, 20], [68, 20], [96, 21], [96, 30], [68, 30], [56, 33]].map(([x, y]) => [at.x + x! * K, at.y + y! * K]); // prettier-ignore
      const line = (m: string): unknown[] => r.calls.filter((c) => c.m === m).map((c) => c.args);
      expect(line('moveTo').slice(0, 2)).toEqual([gun[0], gun[0]]);
      expect(line('lineTo').slice(0, 10)).toEqual([...gun.slice(1), ...gun.slice(1)]);
      const kick = ctxRec();
      drawUnitSprite(kick.ctx, robot({ aim: 2, recoil: 3 }));
      const shift = kick.calls.filter((c) => c.m === 'translate').map((c) => c.args);
      expect(shift).toEqual([
        [pivot.x, pivot.y],
        [-pivot.x - 3, -pivot.y],
      ]);
      expect(pics(kick.calls).map((c) => c[5])).toEqual([at.x, at.x]);
      const len = 40 * K;
      for (const aim of [-4, -2, 0, 2, 4] as const)
        for (const recoil of [0, 3]) {
          const m = robotMuzzle(false, 100, 100, recoil, aim);
          expect(m).toEqual({
            x: Math.round(pivot.x + (len - recoil) * Math.cos((aim * Math.PI) / 8)),
            y: Math.round(pivot.y - (len - recoil) * Math.sin((aim * Math.PI) / 8)),
          });
          expect(Math.abs(robotMuzzle(true, 100, 100, recoil, aim).x - (200 - m.x))).toBeLessThanOrEqual(1);
        }
    });
  });
});
