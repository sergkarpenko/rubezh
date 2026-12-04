// src/core/allies.test.ts — п30.2 (ADR-0247; ADR-0246 п. 10–11, EARS 1–2, 6, 10): дорахунок хвоста першої мети на
// вході в другу мету і сюжетні розвилки із союзниками (куратор чи техномантка, Голос чи загін, голова району).
import { describe, expect, it } from 'vitest';
import {
  ALLY_ALLOWANCE_PCT,
  ALLY_PACT_FLOOR,
  ALLY_SALARY_PCT,
  ALLY_THREAT_PER_DAY,
  ALLY_TROPHY_MULT,
  THREAT_MAX,
  THREAT_MISSION_WON,
  THREAT_PER_DAY,
  allowancePct,
  campaignThreatDelta,
  campaignTick,
  salaryPct,
  sciencePrice,
  trophyMult,
} from './campaign';
import { completeGate } from './assault';
import { dailyAllowance, economyTick } from './economy';
import { SCIENTIST_SALARY, awardTrophies, scientistSalary } from './research';
import { TRUST_BONUS_MIN, TRUST_INCIDENT_LOST, bonusActive } from './regions';
import { SAVE_VERSION_V7, createParty, deserializeParty, serializeParty, type Party } from './save';
import { enterSecondGoal, settleFirstGoal } from './second-goal';
import {
  ALLY_PACT_THREAT,
  addAlly,
  allyDistrictPair,
  migratedStory,
  botStoryStep,
  chooseStory,
  currentStory,
  storyChoices,
  storyTick,
} from './story';
import type { GameState } from './combat';

const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);

// Партія після перемоги над Брамою: курсори — на початку журналу, хвіст першої мети ще не враховано.
function won(): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  tick(p);
  return p;
}
const victory = (p: Party): void => completeGate(p, 'перемога');

describe('п30.2: дорахунок на вході в другу мету (EARS 1)', () => {
  it('події до перемоги над Брамою, ще не враховані, змінюють загрозу й довіру; після неї — ні', () => {
    const p = won();
    const t0 = p.campaign.threat;
    p.geo.log.push({ type: 'day', day: 1, minute: 600 });
    p.geo.log.push({ type: 'incident_missed', incidentId: 'i1', region: 'east', minute: 600 });
    victory(p);
    p.geo.log.push({ type: 'day', day: 2, minute: 1440 }); // прожито з замороженою кампанією
    p.geo.log.push({ type: 'incident_missed', incidentId: 'i2', region: 'west', minute: 1440 });
    enterSecondGoal(p);
    expect(p.campaign.threat).toBe(t0 + THREAT_PER_DAY);
    expect(p.campaign.regions.east.trust).toBe(100 + TRUST_INCIDENT_LOST);
    expect(p.campaign.regions.west.trust).toBe(100);
    const g = p.geo.log.find((e) => e.type === 'second_goal');
    expect(g).toMatchObject({ threat: t0 + THREAT_PER_DAY });
    expect(p.campaign.threatCursor).toBe(p.geo.log.length);
    expect(p.campaign.trustCursor).toBe(p.geo.log.length);
  });

  it('межі: загроза не вища за THREAT_MAX − 1, довіра не нижча за 1 — партія триває, район не виходить', () => {
    const p = won();
    p.campaign.threat = THREAT_MAX - 1;
    p.campaign.regions.south.trust = 10;
    p.geo.log.push({ type: 'day', day: 1, minute: 600 });
    p.geo.log.push({ type: 'incident_missed', incidentId: 'i1', region: 'south', minute: 600 });
    victory(p);
    expect(settleFirstGoal(p)).toBe(true);
    expect(p.campaign.threat).toBe(THREAT_MAX - 1);
    expect(p.campaign.regions.south).toEqual({ trust: 1, out: false });
    expect(p.geo.log.some((e) => e.type === 'region_out')).toBe(false);
  });

  it('усе вже враховано — дорахунок нічого не міняє і межа не спрацьовує; без перемоги — false', () => {
    const p = won();
    victory(p);
    tick(p); // кампанія вже стоїть — нічого
    const threat = p.campaign.threat;
    p.campaign.threatCursor = p.geo.log.length;
    p.campaign.trustCursor = p.geo.log.length;
    expect(settleFirstGoal(p)).toBe(false);
    expect(p.campaign.threat).toBe(threat);
    expect(settleFirstGoal(createParty(1))).toBe(false);
  });

  it('виграна місія в хвості знижує загрозу (правило threatDelta), нижче 0 не падає', () => {
    const p = won();
    p.campaign.threat = 0;
    p.geo.log.push({ type: 'mission_won', probeId: 'u1', minute: 600 } as never);
    victory(p);
    settleFirstGoal(p);
    expect(p.campaign.threat).toBe(Math.max(0, THREAT_MISSION_WON));
  });
});

describe('п30.2: розвилки із союзниками (EARS 2, 6)', () => {
  it('без союзників — числа як раніше: дотація, зарплата, трофеї, загроза за добу', () => {
    const c = createParty(1).campaign;
    expect([allowancePct(c), salaryPct(c), trophyMult(c)]).toEqual([100, 100, 1]);
    expect(dailyAllowance('норма', 300, 100)).toBe(dailyAllowance('норма', 300));
    expect(dailyAllowance('норма', 400, 100)).toBe(dailyAllowance('норма', 400));
    expect(scientistSalary('норма')).toBe(sciencePrice(SCIENTIST_SALARY, 'норма'));
    const log = [{ type: 'day' as const, day: 1, minute: 0 }];
    expect(campaignThreatDelta(c, log, 0)).toBe(THREAT_PER_DAY);
  });

  it('куратор — дотація ×1,25; техномантка — зарплата ×0,5; Голос — доба +1; загін — трофей ×2', () => {
    const p = createParty(1);
    addAlly(p, 'curator');
    addAlly(p, 'rift');
    p.campaign.threat = ALLY_PACT_FLOOR;
    expect(allowancePct(p.campaign)).toBe(ALLY_ALLOWANCE_PCT);
    expect(dailyAllowance('норма', 400, allowancePct(p.campaign))).toBe(Math.round(dailyAllowance('норма', 400) * 1.25));
    expect(campaignThreatDelta(p.campaign, [{ type: 'day', day: 1, minute: 0 }], 0)).toBe(ALLY_THREAT_PER_DAY);
    const q = createParty(1);
    addAlly(q, 'technomancer');
    addAlly(q, 'squad');
    expect(salaryPct(q.campaign)).toBe(ALLY_SALARY_PCT);
    expect(scientistSalary('норма', ALLY_SALARY_PCT)).toBe(Math.round(sciencePrice(SCIENTIST_SALARY, 'норма') / 2));
    expect(trophyMult(q.campaign)).toBe(ALLY_TROPHY_MULT);
    const battle = { units: [{ side: 'alien', alive: false, kind: 'hound' }] } as unknown as Pick<GameState, 'units'>;
    const before = q.research.trophies.hound;
    expect(awardTrophies(q.research, battle, 'перемога', trophyMult(q.campaign))).toEqual({ hound: 2 });
    expect(q.research.trophies.hound).toBe(before + 2);
  });

  it('economyTick з відсотком куратора нараховує більшу дотацію', () => {
    const p = createParty(1);
    p.geo.minute = 3 * 1440;
    economyTick(p.econ, p.geo, 'норма', 400, ALLY_ALLOWANCE_PCT);
    const got = p.econ.log.filter((e) => e.type === 'allowance').map((e) => (e as { amount: number }).amount);
    expect(got.length).toBeGreaterThan(0);
    for (const a of got) expect(a).toBe(dailyAllowance('норма', 400, ALLY_ALLOWANCE_PCT));
  });

  it('Голос — загроза за добу в campaignTick +1 від ALLY_PACT_FLOOR, нижче — +2 (рішення «Угода — лише від 30»)', () => {
    const p = createParty(3);
    addAlly(p, 'rift');
    tick(p);
    p.campaign.threat = ALLY_PACT_FLOOR - 1;
    p.geo.log.push({ type: 'day', day: 1, minute: 1440 });
    tick(p);
    expect(p.campaign.threat).toBe(ALLY_PACT_FLOOR - 1 + THREAT_PER_DAY);
    p.geo.log.push({ type: 'day', day: 2, minute: 2880 });
    tick(p);
    expect(p.campaign.threat).toBe(ALLY_PACT_FLOOR - 1 + THREAT_PER_DAY + ALLY_THREAT_PER_DAY);
  });

  it('картка розвилки після «Анатомії»: вибір дає союзника, другий варіант закрито назавжди', () => {
    const p = createParty(5);
    p.story.queue = [];
    p.research.completed.push('rift-anatomy');
    storyTick(p, p.story);
    while (currentStory(p.story)?.card !== 'ally-science') p.story.queue.shift();
    expect(storyChoices(p.story)).toEqual([{ ally: 'curator' }, { ally: 'technomancer' }]);
    chooseStory(p, p.story, 1);
    expect(p.campaign.allies).toEqual(['technomancer']);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'story_choice', card: 'ally-science', option: 1, ally: 'technomancer' });
    storyTick(p, p.story);
    expect(p.story.queue.some((e) => e.card === 'ally-science')).toBe(false);
  });

  it('угода на загрозі 30 — бот бере перший варіант (Голос)', () => {
    const p = createParty(5);
    p.story.queue = [];
    p.campaign.threat = ALLY_PACT_THREAT;
    storyTick(p, p.story);
    expect(p.story.queue.map((e) => e.card)).toContain('ally-pact');
    botStoryStep(p, p.story);
    expect(p.campaign.allies).toEqual(['rift']);
  });

  it('голови районів: пара — район без бонусу і найдовіреніший інший; союзник тримає бонус за будь-якої довіри', () => {
    const p = createParty(5);
    p.story.queue = [];
    expect(allyDistrictPair(p)).toBeNull(); // усі райони з довірою 100
    storyTick(p, p.story);
    expect(p.story.queue.some((e) => e.card === 'ally-district')).toBe(false);
    p.campaign.regions.east.trust = TRUST_BONUS_MIN - 5;
    p.campaign.regions.west.trust = 90;
    expect(allyDistrictPair(p)).toEqual(['east', 'north']);
    storyTick(p, p.story);
    const e = p.story.queue.find((x) => x.card === 'ally-district');
    expect(e).toEqual({ card: 'ally-district', choice: true, regions: ['east', 'north'] });
    while (currentStory(p.story)?.card !== 'ally-district') p.story.queue.shift();
    expect(storyChoices(p.story)).toEqual([{ ally: 'east' }, { ally: 'north' }]);
    chooseStory(p, p.story, 0);
    expect(p.campaign.regions.east.ally).toBe(true);
    expect(p.campaign.allies).toBeUndefined();
    p.campaign.regions.east.trust = 5;
    expect(bonusActive(p.campaign.regions, 'east')).toBe(true);
    p.campaign.regions.east = { trust: 0, out: true, ally: true };
    expect(bonusActive(p.campaign.regions, 'east')).toBe(false); // вийшов — бонусу немає
  });

  it('аудит PR #623: район-союзник — картку втрати бонусу того самого тіку знято, повернення бонусу не приходить', () => {
    const p = createParty(5);
    p.story.queue = [];
    storyTick(p, p.story);
    p.geo.log.push({ type: 'region_trust', region: 'west', delta: -30, trust: 70, reason: 'probe_left', minute: 0 });
    p.campaign.regions.west.trust = 70;
    storyTick(p, p.story);
    expect(p.story.queue.map((e) => e.card)).toEqual(['ally-district', 'bonus-lost-west']);
    chooseStory(p, p.story, 0);
    expect(p.campaign.regions.west.ally).toBe(true);
    expect(p.story.queue).toEqual([]);
    p.geo.log.push({ type: 'region_trust', region: 'west', delta: 10, trust: 80, reason: 'mission_won', minute: 0 });
    p.campaign.regions.west.trust = 80;
    storyTick(p, p.story);
    expect(p.story.queue).toEqual([]);
  });

  it('аудит PR #623: міграція сейва v7 розвилку не позначає — вона приходить у черзі', () => {
    const p = createParty(5);
    p.research.completed.push('rift-anatomy');
    const s = migratedStory(p);
    expect(s.seen).not.toContain('ally-science');
    storyTick(p, s);
    expect(s.queue.map((e) => e.card)).toEqual(['ally-science']);
  });

  it('пари немає, коли інші райони вийшли', () => {
    const p = createParty(5);
    for (const id of ['west', 'north', 'south'] as const) p.campaign.regions[id] = { trust: 0, out: true };
    p.campaign.regions.east.trust = 10;
    expect(allyDistrictPair(p)).toBeNull();
  });
});

type SaveDoc = {
  version?: number;
  state: { campaign: { allies?: unknown; regions: Record<string, Record<string, unknown>> }; story?: { seen: string[]; queue: unknown[] } };
};

describe('п30.2: сейв v8 з союзниками (EARS 10)', () => {
  it('союзники, район-союзник і пара районів у черзі — байт у байт', () => {
    const p = createParty(7);
    addAlly(p, 'curator');
    addAlly(p, 'squad');
    addAlly(p, 'south');
    p.story.seen.push('ally-district');
    p.story.queue.push({ card: 'ally-district', choice: true, regions: ['west', 'east'] });
    const json = serializeParty(p, 'T');
    const q = deserializeParty(json);
    expect(q.campaign.allies).toEqual(['curator', 'squad']);
    expect(q.campaign.regions.south.ally).toBe(true);
    expect(q.story.queue.at(-1)).toEqual({ card: 'ally-district', choice: true, regions: ['west', 'east'] });
    expect(serializeParty(q, 'T')).toBe(json);
  });

  it('без союзників — полів у сейві немає', () => {
    const d = JSON.parse(serializeParty(createParty(7), 'T'));
    expect('allies' in d.state.campaign).toBe(false);
    expect(JSON.stringify(d.state.campaign.regions)).not.toContain('ally');
  });

  it.each<[string, (d: SaveDoc) => void]>([
    ['обидва з однієї розвилки', (d) => (d.state.campaign.allies = ['curator', 'technomancer'])],
    ['невідомий союзник', (d) => (d.state.campaign.allies = ['boss'])],
    ['порожній перелік', (d) => (d.state.campaign.allies = [])],
    ['повтор', (d) => (d.state.campaign.allies = ['rift', 'rift'])],
    ['два райони-союзники', (d) => ((d.state.campaign.regions.west.ally = true), (d.state.campaign.regions.east.ally = true))],
    ['ally не true', (d) => (d.state.campaign.regions.west.ally = 1)],
    ['район-союзник у сейві v7', (d) => ((d.state.campaign.regions.west.ally = true), (d.version = SAVE_VERSION_V7), delete d.state.story)],
    ['пара районів не на своїй картці', (d) => d.state.story!.queue.push({ card: 'start', regions: ['west', 'east'] })],
    [
      'пара з однаковими районами',
      (d) => (
        d.state.story!.seen.push('ally-district'),
        d.state.story!.queue.push({ card: 'ally-district', choice: true, regions: ['west', 'west'] })
      ),
    ],
    [
      'розвилка районів без пари',
      (d) => (d.state.story!.seen.push('ally-district'), d.state.story!.queue.push({ card: 'ally-district', choice: true })),
    ],
  ])('відмова: %s', (_name, broke) => {
    const d = JSON.parse(serializeParty(createParty(7), 'T'));
    broke(d);
    expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження');
  });
});
