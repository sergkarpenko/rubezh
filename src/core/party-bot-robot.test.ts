// src/core/party-bot-robot.test.ts — п91.4 (Т.850; ADR-0381 п. 33, EARS 20): бот партії кує «Борсука», бере його в місії зонда
// й інциденти, а після бою складає на склад. У самому бою — ai-robot.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgePrice } from './campaign';
import type { GameState } from './combat';
import { advanceTime, missionTargets } from './geo';
import {
  CAMPAIGN_POLICY,
  DEFAULT_PARTY_POLICY,
  partyBotIncidentStep,
  partyBotMissionStep,
  partyBotRobotStep,
  partyBotScienceStep,
  type PartyBotPolicy,
} from './party-bot';
import { createParty, type Party } from './save';
import { WORKSHOP_CATALOG, orderItem } from './workshop';

// Замість бою — його кінець: `end` править стан, підсумок лічить гра
const fight = vi.hoisted(() => ({ robots: [] as number[], end: (st: GameState): void => void st }));
vi.mock('./ai-bot', async (orig) => {
  const { missionOutcome } = await import('./mission');
  return {
    ...(await orig<typeof import('./ai-bot')>()),
    autoBattle: (st: GameState) => {
      fight.robots.push(st.units.filter((u) => u.robot).length);
      fight.end(st);
      return { outcome: missionOutcome(st), halfTurns: 2 };
    },
  };
});
const fall = (st: GameState, who: (u: GameState['units'][number]) => boolean): void =>
  st.units.filter(who).forEach((u) => Object.assign(u, { alive: false, hp: 0 }));
beforeEach(() => {
  fight.robots = [];
});

const POLICY: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'robot', robot: true };
const queue = (p: Party): string[] => p.workshop.queue.map((o) => o.id);
function party(money = 5000): Party {
  const p = createParty(42, 'норма');
  p.econ.money = money;
  return p;
}

describe('замовлення «Борсука»', () => {
  it('без поля політики — нічого; з полем — один: ні другого в черзі, ні другого на склад', () => {
    const p = party();
    partyBotRobotStep(p, DEFAULT_PARTY_POLICY);
    expect(queue(p)).toEqual([]);
    partyBotRobotStep(p, POLICY);
    partyBotRobotStep(p, POLICY);
    expect(queue(p)).toEqual(['robot']);
    const q = party();
    q.workshop.store.robot = 1;
    partyBotRobotStep(q, POLICY);
    expect(queue(q)).toEqual([]);
  });

  it('порожньої черги не чекає — стає слідом за чинним замовленням', () => {
    const p = party();
    orderItem(p.econ, p.workshop, p.research, 'mole');
    partyBotRobotStep(p, POLICY);
    expect(queue(p)).toEqual(['mole', 'robot']);
  });

  it('грошей рівно на ціну й резерв — замовляє; на кредит менше — ні', () => {
    const price = party().econ.money - ((p: Party) => (partyBotRobotStep(p, POLICY), p.econ.money))(party());
    expect(price).toBe(forgePrice(WORKSHOP_CATALOG.robot.cost, 'норма', party().campaign.regions));
    const min = Array.from({ length: 1200 }, (_, i) => i).find((m) => {
      const p = party(m);
      partyBotRobotStep(p, POLICY);
      return queue(p).length > 0;
    })!;
    expect(min).toBeGreaterThan(price);
    const p = party(min);
    partyBotRobotStep(p, POLICY);
    expect(p.econ.money).toBe(min - price);
  });

  it('бот кампанії замовляє його в кроці науки', () => {
    const p = party();
    partyBotScienceStep(p, CAMPAIGN_POLICY);
    expect(queue(p)).toContain('robot');
    const q = party();
    partyBotScienceStep(q, { ...CAMPAIGN_POLICY, robot: undefined });
    expect(queue(q)).not.toContain('robot');
  });
});

describe.each<[string, (p: Party, policy: PartyBotPolicy) => { launched: boolean }]>([
  ['місія зонда', partyBotMissionStep],
  ['інцидент', partyBotIncidentStep],
])('«Борсук» у бою: %s', (name, step) => {
  const ready = (robots: number): Party => {
    const p = party();
    if (name === 'місія зонда') while (missionTargets(p.geo).length === 0) advanceTime(p.geo, 1);
    else p.campaign.incidents.list = [{ id: 'i1', type: 'оборона', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 1e6 }];
    p.workshop.store.robot = robots;
    return p;
  };
  const run = (policy: PartyBotPolicy, robots: number, end: (st: GameState) => void): (number | boolean)[] => {
    const p = ready(robots);
    fight.end = end;
    expect(step(p, { ...policy, incidents: true }).launched).toBe(true);
    return [fight.robots.at(-1)!, p.workshop.store.robot, p.workshop.log.some((e) => e.type === 'robot_lost')];
  };
  const win = (st: GameState): void => {
    st.objective = undefined;
    fall(st, (u) => u.side === 'alien');
  };

  it('їде, коли є на складі; уцілів — знову на складі; знищений чи кинутий на полі — втрачений', () => {
    expect(run(POLICY, 1, win)).toEqual([1, 1, false]);
    expect(run(POLICY, 2, win)).toEqual([1, 2, false]);
    expect(
      run(POLICY, 1, (st) => {
        fall(st, (u) => u.robot === true);
        win(st);
      })
    ).toEqual([1, 0, true]);
    expect(
      run(POLICY, 1, (st) => {
        st.objective = undefined;
        fall(st, (u) => u.side === 'player' && !u.robot);
      })
    ).toEqual([1, 0, true]);
  });

  it('на складі порожньо чи політика робота не бере — бій без нього, склад той самий', () => {
    expect(run(POLICY, 0, win)).toEqual([0, 0, false]);
    expect(run(DEFAULT_PARTY_POLICY, 1, win)).toEqual([0, 1, false]);
  });
});
