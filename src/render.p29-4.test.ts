// src/render.p29-4.test.ts
// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): мінімальний вигляд нових місій кодом до аркушів п29.6 —
// генератор «Оборони» на полі, рамка точки евакуації «Ескорту», значки нових інцидентів на мапі міста.
import { describe, expect, it } from 'vitest';
import {
  ESCORT_ZONE_COLOR,
  GENERATOR_COLOR,
  INCIDENT_COLORS,
  drawEscortZone,
  drawGeneratorSprite,
  drawIncidentSprite,
  drawUnitSprite,
} from './render';
import { makeGenerator } from './core/mission';
import { unitFigure } from './core/render-core';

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
