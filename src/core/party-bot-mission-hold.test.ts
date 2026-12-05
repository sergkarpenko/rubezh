// #650 (208 (в), аудит PR #533): крок місії бота (partyBotMissionStep) передає в autoBattle режим дозору 'cover'
// (holdMode) — раніше це тримали лише повні партії (сіди 7 і 10). Обгортка кличе справжній бій і пише лише режим.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { missionTargets, advanceTime } from './geo';
import { fireSoldier, readySoldiers } from './squad';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, TICKS_PER_DAY, partyBotMissionStep, type PartyBotPolicy } from './party-bot';
import { createParty, type Party } from './save';

const holds = vi.hoisted(() => [] as unknown[]);
vi.mock('./ai-bot', async (orig) => {
  const m = await orig<typeof import('./ai-bot')>();
  return {
    ...m,
    autoBattle: (...args: Parameters<typeof m.autoBattle>) => {
      holds.push(args[3]);
      return m.autoBattle(...args);
    },
  };
});
beforeEach(() => {
  holds.length = 0;
});

// Партія з приземленою ціллю і загоном рівно на місію (як у ai-bot-evac.test.ts)
function withTarget(): Party {
  const p = createParty(42, 'норма');
  for (let t = 0; t < 30 * TICKS_PER_DAY && missionTargets(p.geo).length === 0; t++) advanceTime(p.geo, 1);
  while (readySoldiers(p.roster).length > 3) fireSoldier(p.roster, p.roster.soldiers[0].id);
  return p;
}

describe('#650: крок місії бота передає режим дозору', () => {
  const run = (policy: PartyBotPolicy): unknown => {
    holds.length = 0;
    const p = withTarget();
    expect(partyBotMissionStep(p, policy).launched).toBe(true);
    expect(holds).toHaveLength(1);
    return holds[0];
  };
  it("hold 'all' + holdCover → 'cover'", () => {
    expect(run({ ...DEFAULT_PARTY_POLICY, hold: 'all', holdCover: true })).toBe('cover');
    expect(run({ ...CAMPAIGN_POLICY, evac: undefined, squadSize: 3 } as PartyBotPolicy)).toBe('cover');
  });
  it("hold 'all' без holdCover → true (звичайний дозор); без hold → false", () => {
    expect(run({ ...DEFAULT_PARTY_POLICY, hold: 'all', holdCover: false })).toBe(true);
    expect(run({ ...DEFAULT_PARTY_POLICY, hold: undefined, holdCover: true })).toBe(false);
  });
});
