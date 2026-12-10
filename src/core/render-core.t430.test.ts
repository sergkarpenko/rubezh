// п43.5 (Т.430, ADR-0282): поворот бійця в ході й після ходу, корпус цілі, кадр тряски без оголеного краю,
// вирізи чвертей даху «Нетрів» — чисті функції шару відображення.
import { describe, expect, it } from 'vitest';
import {
  BOOM_SHAKE_PX,
  UNIT_DRAW,
  UNIT_FEET_DY,
  UNIT_TORSO_DY,
  WALL_FACE_Y0,
  WALL_VARY_SX,
  WALL_VARY_SY,
  faceNearest,
  moveFacing,
  shakeCoverScale,
  unitFrameOrigin,
  wallQuads,
} from './render-core';

describe('п43.5: moveFacing — напрям за відрізком шляху, яким боєць іде зараз', () => {
  const zig = [
    { x: 2, y: 5 },
    { x: 3, y: 5 },
    { x: 4, y: 5 },
    { x: 3, y: 5 },
  ];
  it('шлях «праворуч, потім ліворуч»: спершу праворуч, на останньому відрізку — ліворуч (кінці шляху дали б 1)', () => {
    expect(moveFacing(zig, 0)).toBe(1);
    expect(moveFacing(zig, 0.5)).toBe(1);
    expect(moveFacing(zig, 0.7)).toBe(-1);
    expect(moveFacing(zig, 1)).toBe(-1);
  });
  it('шлях без зсуву кінців по X (раніше 0 — нативний напрям) — за відрізком', () => {
    expect(moveFacing(zig.slice(0, 2).concat([{ x: 2, y: 5 }]), 1)).toBe(-1);
  });
  it('вертикальний відрізок — останній горизонтальний напрям перед ним, на початку — перший після', () => {
    const p = [
      { x: 5, y: 5 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
      { x: 4, y: 7 },
    ];
    expect(moveFacing(p, 0)).toBe(-1); // перший відрізок униз — напрям наступного
    expect(moveFacing(p, 0.99)).toBe(-1); // останній униз — напрям попереднього
  });
  it('шлях без горизонталі і порожній — 0 (напрям не змінюється); t поза 0..1 — у межах шляху', () => {
    expect(
      moveFacing(
        [
          { x: 1, y: 1 },
          { x: 1, y: 2 },
        ],
        0.5
      )
    ).toBe(0);
    expect(moveFacing([{ x: 1, y: 1 }], 0.5)).toBe(0);
    expect(moveFacing(zig, -1)).toBe(1);
    expect(moveFacing(zig, 2)).toBe(-1);
  });
});

describe('п43.5: faceNearest — після ходу до найближчого ворога', () => {
  it('найближчий за евклідовою відстанню, рівні — перший у переліку', () => {
    expect(
      faceNearest({ x: 5, y: 5 }, [
        { x: 9, y: 5 },
        { x: 3, y: 6 },
      ])
    ).toBe(-1);
    expect(
      faceNearest({ x: 5, y: 5 }, [
        { x: 7, y: 5 },
        { x: 3, y: 5 },
      ])
    ).toBe(1);
    expect(
      faceNearest({ x: 5, y: 5 }, [
        { x: 3, y: 5 },
        { x: 7, y: 5 },
      ])
    ).toBe(-1);
  });
  it('ворог рівно над бійцем або ворогів немає — 0', () => {
    expect(
      faceNearest({ x: 5, y: 5 }, [
        { x: 5, y: 2 },
        { x: 9, y: 9 },
      ])
    ).toBe(0);
    expect(faceNearest({ x: 5, y: 5 }, [])).toBe(0);
  });
});

describe('п43.5: UNIT_TORSO_DY — корпус фігури над центром клітинки', () => {
  it('між верхом кадру й ногами, на висоті дула бічних кадрів (12–15 px над центром)', () => {
    const o = unitFrameOrigin(0, 0);
    expect(-UNIT_TORSO_DY).toBeGreaterThan(o.y);
    expect(-UNIT_TORSO_DY).toBeLessThan(UNIT_FEET_DY);
    expect(UNIT_TORSO_DY).toBeGreaterThanOrEqual(12);
    expect(UNIT_TORSO_DY).toBeLessThanOrEqual(15);
    expect(o.y + UNIT_DRAW).toBeGreaterThan(UNIT_FEET_DY);
  });
});

describe('п43.5: shakeCoverScale — кадр тряски без оголеного краю', () => {
  it('без тряски — 1', () => {
    expect(shakeCoverScale({ dx: 0, dy: 0 }, 960, 960)).toBe(1);
    expect(shakeCoverScale({ dx: 3, dy: 0 }, 0, 960)).toBe(1);
  });
  it('край канви лишається під сценою: зсув + збільшення від центру накривають кожен край', () => {
    for (const [w, h] of [
      [960, 960],
      [960, 540],
      [400, 960],
    ])
      for (let dx = -BOOM_SHAKE_PX; dx <= BOOM_SHAKE_PX; dx++)
        for (let dy = -BOOM_SHAKE_PX; dy <= BOOM_SHAKE_PX; dy++) {
          const k = shakeCoverScale({ dx, dy }, w, h);
          const map = (x: number, c: number, d: number): number => d + c + k * (x - c);
          const eps = 1e-9; // похибка дробів — частка пікселя
          expect(map(0, w / 2, dx)).toBeLessThanOrEqual(eps);
          expect(map(w, w / 2, dx)).toBeGreaterThanOrEqual(w - eps);
          expect(map(0, h / 2, dy)).toBeLessThanOrEqual(eps);
          expect(map(h, h / 2, dy)).toBeGreaterThanOrEqual(h - eps);
          expect(k).toBeLessThanOrEqual(1 + (2 * BOOM_SHAKE_PX) / Math.min(w, h));
        }
  });
});

describe('п43.5: wallQuads з vary — вирізи чвертей даху «Нетрів» за хешем', () => {
  const T = 48;
  const mass = (x: number, y: number): boolean => x >= 0 && x < 8 && y >= 0 && y < 8;
  it('без vary — як Т.146 (середина тайла 12 × 8)', () => {
    for (const q of wallQuads(mass, 3, 3, T)!) expect([q.sx, q.sy]).toEqual([12, 8]);
  });
  it('усередині маси вирізи різні й у межах грані без рамки і канта; детерміновано', () => {
    const seen = new Set<string>();
    for (let y = 1; y < 7; y++)
      for (let x = 1; x < 7; x++)
        for (const q of wallQuads(mass, x, y, T, true)!) {
          expect(WALL_VARY_SX).toContain(q.sx);
          expect(WALL_VARY_SY).toContain(q.sy);
          expect(q.sx + q.sw).toBeLessThanOrEqual(T - 6);
          expect(q.sy).toBeGreaterThanOrEqual(T * WALL_FACE_Y0);
          expect(q.sy + q.sh).toBeLessThanOrEqual(33);
          seen.add(q.sx + ',' + q.sy);
        }
    expect(seen.size).toBeGreaterThanOrEqual(6);
    expect(wallQuads(mass, 3, 4, T, true)).toEqual(wallQuads(mass, 3, 4, T, true));
  });
  it('на краю маси край тайла — як Т.146 (рамка й кант лишаються)', () => {
    const qs = wallQuads(mass, 0, 0, T, true)!;
    const lt = qs.find((q) => q.dx === 0 && q.dy === 0)!;
    expect([lt.sx, lt.sy, lt.sh]).toEqual([0, 0, 24]);
  });
});
