// src/render.p34-3.test.ts
// п34.3 (Т.352, ADR-0267 В1): кадри пострілу вгору / униз Аватара — з аркуша Gemini в одному чаті з кадрами ходу Т.330;
// якір дула — з поля avatarAim звіту конвертера `scripts/assets/convert_p34_t352.py`.
import { describe, expect, it } from 'vitest';
import report from '../scripts/assets/p34-t352-report.json';
import report38 from '../scripts/assets/p38-t386-report.json';
import { ATLAS_AIM_COL, ATLAS_ROW, MUZZLE_AIM } from './render';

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
