// п30.10 (ADR-0255; ADR-0246 п. 15, EARS 12): бот партії в третій меті — вилазки «по той бік» і фінал «джерело Голосу»
// (кроки partyBotSortieStep / partyBotFinaleStep, опція simulateParty `third`).
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_POLICY, partyBotFinaleStep, partyBotSortieStep, simulateParty } from './party-bot';
import { scenarioParty } from './scenarios';
import { SORTIES } from './third-goal';
import { createParty, type Party } from './save';

// Загін після бою віхи — у лікарні; бій фіналу бот бере лише з повним загоном (умови Брами).
function healed(p: Party): Party {
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  return p;
}

describe('п30.10: бот партії в третій меті', () => {
  it('кроки вилазки й фіналу — no-op поза третьою метою', () => {
    const p = createParty(1, 'норма');
    expect(partyBotSortieStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotFinaleStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    const s = healed(scenarioParty('source')); // усі вилазки виграно — вилазки більше немає
    expect(partyBotSortieStep(s, CAMPAIGN_POLICY).fought).toBe(false);
  }, 30_000);

  it('фінал зі сценарію «Перед джерелом»: бій з «Позицією», перемога — третя перемога партії', () => {
    const p = healed(scenarioParty('source'));
    const b = partyBotFinaleStep(p, CAMPAIGN_POLICY);
    expect(b).toMatchObject({ fought: true, outcome: 'перемога', over: 0 });
    expect(p.campaign.status).toBe('перемога');
    expect(p.campaign.third?.score).toBeDefined();
    expect(p.geo.log.at(-1)?.type).toBe('campaign_victory3');
  }, 30_000);

  it('simulateParty з third: після «Серця» — вилазки і фінал до третьої перемоги, детерміновано', () => {
    let last: Readonly<Party> | null = null;
    const run = () =>
      simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, onTick: (p) => (last = p) });
    const a = run();
    expect(a.outcome).toBe('перемога');
    expect(a.secondVictoryDay).toBeGreaterThan(a.firstVictoryDay as number);
    expect(a.endDay).toBeGreaterThanOrEqual(a.secondVictoryDay as number);
    const log = (last as unknown as Party).geo.log;
    expect(log.filter((e) => e.type === 'sortie_won')).toHaveLength(SORTIES);
    expect(log.filter((e) => e.type === 'campaign_victory3')).toHaveLength(1);
    expect(a.sortiesFought).toBe(log.filter((e) => e.type === 'sortie_won' || e.type === 'sortie_lost').length);
    expect(a.finaleAttempts).toBe(1 + log.filter((e) => e.type === 'finale_lost').length);
    const over = log.reduce(
      (n, e) => n + (e.type === 'sortie_won' || e.type === 'sortie_lost' || e.type === 'finale_lost' ? e.over : 0),
      0
    );
    expect(a.sortiesOver).toBe(over);
    expect(run()).toEqual(a);
    // без third — партія кінчається перемогою над «Серцем», як до п30.10
    const plain = simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true });
    expect(plain.secondVictoryDay).toBeUndefined();
    expect(plain.sortiesFought).toBe(0);
    expect(plain.endDay).toBe(a.secondVictoryDay);
    // third без second — партія кінчається на Брамі, як без обох опцій (аудит PR #631)
    const only = simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, third: true });
    expect(only.firstVictoryDay).toBeUndefined();
    expect(only.secondVictoryDay).toBeUndefined();
    expect(only.endDay).toBe(a.firstVictoryDay);
  }, 60_000);
});
