// src/render.p31-6.test.ts
// п31.6 (Т.331, ADR-0261 п. 6): анімації Фази 31 — техномант «Ескорту» кадрами свого ряду атласа (280 (е)), хід привида,
// що розкрився в пачці, лише там, де його видно, і бульбашка «Оберегу» за чергою анімацій (284 (а)).
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUnit, type GameEvent, type Unit } from './core/combat';
import { makeEnemy } from './core/enemies';
import { makeTechnomancer } from './core/mission';
import { noteVeiledStart, takeVeiledBefore } from './ui/hp-track';
import type { GameState } from './core/combat';
import {
  MOVE_MS_PER_CELL,
  WARD_MS,
  animsFromEvents,
  calmAnim,
  makeMoveAnim,
  makeWardAnim,
  pendingHp,
  pendingWard,
  veiledSeen,
  veiledSnapshot,
  type Anim,
  type MoveAnim,
} from './core/render-core';
import {
  ATLAS_FRAME,
  ATLAS_POSE_COL,
  ATLAS_WALK2_COL,
  TECHNOMANCER_ATLAS_ROW,
  UNIT_ATLAS_H,
  WARD_R,
  drawAnimFrame,
  drawUnitSprite,
  initPixelSprites,
  initUnitAtlas,
  type MakeOffscreen,
} from './render';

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
const atlasImg = { width: 672, height: 1440 } as unknown as CanvasImageSource;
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

  it('ряд 13 — останній ряд атласа; стоїть — стовпець «стій», загиблий — «лежить»', () => {
    expect(TECHNOMANCER_ATLAS_ROW).toBe(13);
    expect(UNIT_ATLAS_H).toBe((TECHNOMANCER_ATLAS_ROW + 2) * ATLAS_FRAME); // п36.8 (Т.374): після техноманта — ряд культиста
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
    expect([...cols].sort()).toEqual([ATLAS_POSE_COL.walk, ATLAS_WALK2_COL]);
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
    const w = makeWardAnim({ x: 6, y: 3 }, 'a2', 4);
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
