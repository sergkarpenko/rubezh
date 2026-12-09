// src/render.p39-5.test.ts
// п39.5 (Т.395, ADR-0276 п. 6): турель штурму — кадр Gemini з аркуша фігур місій (стовпці turret / turretDead);
// без аркуша — силует кодом (п18.5, render.kinds.test.ts).
import { afterEach, describe, expect, it } from 'vitest';
import { UNIT_DRAW, unitFrameOrigin } from './core/render-core';
import { MISSION_OBJECT_COL, drawUnitSprite, initMissionObjects, turretMuzzle } from './render';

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

afterEach(() => initMissionObjects(() => undefined));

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

  it('кінчик ствола кадру (85, 58 з 96) — точка дула турелі на полі', () => {
    const o = unitFrameOrigin(100, 100);
    const m = turretMuzzle(false, 100, 100, 0);
    expect(Math.abs(o.x + (85 * UNIT_DRAW) / 96 - m.x)).toBeLessThan(1);
    expect(Math.abs(o.y + (58 * UNIT_DRAW) / 96 - m.y)).toBeLessThan(1);
    expect(turretMuzzle(true, 100, 100, 0).x).toBe(200 - m.x);
  });
});
