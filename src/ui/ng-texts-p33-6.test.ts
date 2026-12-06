// п33.6 (Т.348; рішення власника): числа загрози в текстах «Нової гри+» — з множником щабля, округлені
// (ngThreatShown); щабель 0 — як досі, байт-у-байт.
import { describe, expect, it } from 'vitest';
import { THREAT_BATTLE_LOST, THREAT_HEART_LOST, ngThreatShown } from '../core/campaign';
import { geoEventText } from './journal';
import { campaignBanner } from './battle';

describe('п33.6: загроза з множником щабля НГ+ у журналі й банерах', () => {
  it('ngThreatShown — ×1,1ⁿ з округленням; щабель 0, нуль і від’ємне — як є', () => {
    expect([10, 20, 1, 0, -1].map((n) => ngThreatShown({}, n))).toEqual([10, 20, 1, 0, -1]);
    expect([10, 20, 1, 0, -1].map((n) => ngThreatShown({ ngPlus: 1 }, n))).toEqual([11, 22, 1, 0, -1]);
    expect([10, 20].map((n) => ngThreatShown({ ngPlus: 2 }, n))).toEqual([12, 24]); // 12,1 і 24,2
    expect([10, 20].map((n) => ngThreatShown({ ngPlus: 3 }, n))).toEqual([13, 27]); // 13,31 і 26,62
  });

  it('журнал: Брама, печать і «Серце» — з множником на НГ+1, без щабля — як досі', () => {
    const gate = { type: 'gate_lost', minute: 0 } as never;
    expect(geoEventText(gate, new Set())?.text).toBe('Брама Розриву встояла ✗ — загроза +10, повтор через добу');
    expect(geoEventText(gate, new Set(), [], { ngPlus: 1 })?.text).toBe('Брама Розриву встояла ✗ — загроза +11, повтор через добу');
    const seal = { type: 'seal_lost', region: 'west', minute: 0 } as never;
    expect(geoEventText(seal, new Set(), [], { ngPlus: 1 })?.text).toContain('загроза +11, повтор через добу');
    const heart = { type: 'heart_lost', minute: 0 } as never;
    expect(geoEventText(heart, new Set(), [], { ngPlus: 1 })?.text).toContain(
      'загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_HEART_LOST)
    );
    const sortie = { type: 'sortie_lost', n: 1, over: 2, minute: 0 } as never;
    expect(geoEventText(sortie, new Set(), [], { ngPlus: 2 })?.text).toContain(
      'загроза +' + ngThreatShown({ ngPlus: 2 }, THREAT_BATTLE_LOST + 2)
    );
  });

  it('банер вилазки й фіналу — з множником на НГ+1', () => {
    expect(campaignBanner('вилазка', 'поразка')).toContain('загроза +' + THREAT_BATTLE_LOST);
    expect(campaignBanner('вилазка', 'поразка', { ngPlus: 1 })).toContain('загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_BATTLE_LOST));
    expect(campaignBanner('джерело', 'поразка', { ngPlus: 1 })).toContain('загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_HEART_LOST));
  });
});
