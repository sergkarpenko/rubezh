// src/render.p43-4.test.ts
// п43.4 (Т.429, ADR-0282; 229 (г)): поява покликаного ворога (розрив і фігура знизу вгору), підсвічування силуета
// цілі при влучанні й слово «промах» біля цілі; «менше руху» і тумблер «Анімація» — без руху.
import { beforeEach, describe, expect, it } from 'vitest';
import { makeUnit, type GameEvent, type Unit } from './core/combat';
import { makeEnemy } from './core/enemies';
import {
  APPEAR_MS,
  APPEAR_SPARKS,
  appearSparkOffset,
  animsFromEvents,
  appearReveal,
  appearRift,
  calmAnim,
  makeAppearAnim,
  makeMissAnim,
  pendingAppear,
  quietFx,
  type Anim,
  type AppearAnim,
  type DNumAnim,
  type TracerAnim,
} from './core/render-core';
import { drawAnimFrame, drawUnitSprite, initPixelSprites, initUnitAtlas, type MakeOffscreen } from './render';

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
const atlasImg = { width: 672, height: 1440 } as unknown as CanvasImageSource;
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
