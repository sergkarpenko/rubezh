import { describe, expect, it } from 'vitest';
import { BCELL, fitBattleCanvas } from './grid';

describe('fitBattleCanvas — буфер канви бою під розмір мапи', () => {
  it('мапа 24×24 («Брама») — буфер 1152×1152, розмір змінився', () => {
    const cv = { width: 960, height: 960 };
    expect(fitBattleCanvas(cv, { width: 24, height: 24 })).toBe(true);
    expect(cv).toEqual({ width: 24 * BCELL, height: 24 * BCELL });
  });
  it('мапа 20×20 при буфері 960×960 — без змін', () => {
    const cv = { width: 960, height: 960 };
    expect(fitBattleCanvas(cv, { width: 20, height: 20 })).toBe(false);
    expect(cv).toEqual({ width: 960, height: 960 });
  });
  it('після «Брами» звичайний бій повертає 960×960', () => {
    const cv = { width: 1152, height: 1152 };
    expect(fitBattleCanvas(cv, { width: 20, height: 20 })).toBe(true);
    expect(cv).toEqual({ width: 960, height: 960 });
  });
});
