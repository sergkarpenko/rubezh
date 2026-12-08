// src/render.p38-2.test.ts
// п38.2 (Т.386, ADR-0275 п. 1–2): сім сцен без псевдолітер (правка Gemini поточних сцен) і кадр пострілу Аватара вниз
// майже вертикально; звіт конвертера — `scripts/assets/convert_p38_t386.py`.
import { describe, expect, it } from 'vitest';
import report from '../scripts/assets/p38-t386-report.json';
import { ATLAS_AIM_COL, ATLAS_ROW, MUZZLE_AIM } from './render';

describe('п38.2: сцени без псевдолітер і постріл Аватара вниз', () => {
  it('перемальовано рівно сім сцен з ADR-0275 — у своїх теках, 688 × 384 з обрізки сирця 16:9', () => {
    expect(report.scenes).toEqual({
      'gate-bearing': expect.objectContaining({ folder: 'scenes' }),
      'inc-escort': expect.objectContaining({ folder: 'missions' }),
      'probe-scout': expect.objectContaining({ folder: 'missions' }),
      rite: expect.objectContaining({ folder: 'missions' }),
      ritual: expect.objectContaining({ folder: 'missions' }),
      betrayal: expect.objectContaining({ folder: 'scenes' }),
      'betrayal-finale-lost': expect.objectContaining({ folder: 'scenes' }),
    });
    for (const s of Object.values(report.scenes)) {
      const [x0, y0, x1, y1] = s.crop as [number, number, number, number];
      expect(Math.abs((x1 - x0) / (y1 - y0) - 688 / 384)).toBeLessThan(0.01);
      expect(s.out).toEqual([688, 384]);
    }
  });
  it('кадр «униз» — ряд Аватара, стовпець ATLAS_AIM_COL.down; якір дула — зі звіту', () => {
    expect(report.avatarDown.row).toBe(ATLAS_ROW.avatar);
    expect(report.avatarDown.col).toBe(ATLAS_AIM_COL.down);
    expect(MUZZLE_AIM.avatar!.down).toEqual(report.avatarDown.muzzle);
  });
  it('промінь униз майже вертикально: кінець — у межах ширини фігури «стій», біля ступнів (був 13 px — ліворуч за фігурою)', () => {
    const [left, top, right, bottom] = report.avatarDown.idleBox as [number, number, number, number];
    const { x, y } = MUZZLE_AIM.avatar!.down;
    expect(x).toBeGreaterThanOrEqual(left);
    expect(x).toBeLessThanOrEqual(right);
    expect(y).toBeGreaterThan(top + ((bottom - top) * 3) / 4);
  });
  it('промінь униз вертикальний: кінець під верхом ядра променя (рядок плечей) — по x не далі 3 px, по y — до ступнів', () => {
    const { beamTop, idleBox } = report.avatarDown;
    const { x, y } = MUZZLE_AIM.avatar!.down;
    expect(Math.abs(x - beamTop.x)).toBeLessThanOrEqual(3);
    expect(y - beamTop.y).toBeGreaterThan(((idleBox[3]! - idleBox[1]!) * 2) / 5);
    expect(y).toBeGreaterThan(idleBox[3]! - 5);
  });
});
