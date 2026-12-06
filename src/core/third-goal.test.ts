// src/core/third-goal.test.ts — п30.7 (ADR-0252; ADR-0246 п. 17, EARS 7–8, 10): третя мета «По той бік».
import { describe, expect, it } from 'vitest';
import { THREAT_BATTLE_LOST, THREAT_MAX, THREAT_PER_DAY, THREAT_PER_EXTRA_TURN, campaignTick, threatDelta } from './campaign';
import { completeGate } from './assault';
import { completeHeart, completeSeal, enterSecondGoal, heartOpen } from './second-goal';
import {
  SORTIES,
  SORTIE_ENEMIES,
  SORTIE_RETRY_MINUTES,
  SORTIE_TURN_LIMIT,
  canEnterThirdGoal,
  completeSortie,
  copyThird,
  enterThirdGoal,
  sortieOpen,
  SORTIE_OVER_CAP,
  sortieOver,
  sortieTurns,
  sortiesDone,
  validThird,
} from './third-goal';
import { BEYOND_SPAWN, BEYOND_SQUAD_CENTER, beyondMap, createSortieMission } from './beyond';
import { BASE_KINDS, ENEMY_ORDER } from './enemies';
import { endTurn, isImpassable, isWater } from './combat';
import { makeSoldier, missionOutcome, reachable, squadZone } from './mission';
import { REGION_IDS } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';

function tick(p: Party): void {
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
}

// Партія одразу після перемоги над «Серцем» на хвилині minute (печаті й «Серце» — через ядро).
function heartWon(minute = 6000): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  tick(p); // «Серце» відкривається тіком
  p.geo.minute = minute;
  completeHeart(p, 'перемога');
  return p;
}

function squad(n = 3) {
  return ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
}

describe('п30.7: вхід у третю мету (EARS 7)', () => {
  it('після «Серця» — «Грати далі»: статус «триває», вилазка 1 відкрита, «Серце» не відкривається вдруге', () => {
    const p = heartWon();
    const s1 = p.campaign.score;
    const s2 = p.campaign.second?.score;
    expect(canEnterThirdGoal(p.campaign)).toBe(true);
    expect(sortieOpen(p)).toBe(false);
    enterThirdGoal(p);
    expect(p.campaign.status).toBe('триває');
    expect(p.campaign.third).toEqual({ sorties: 0 });
    expect(p.campaign.score).toBe(s1);
    expect(p.campaign.second?.score).toBe(s2);
    expect(sortieOpen(p)).toBe(true);
    expect(heartOpen(p)).toBe(false);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'third_goal', threat: p.campaign.threat });
    expect(() => enterThirdGoal(p)).toThrow();
  });

  it('загроза знову росте від входу; без перемоги над «Серцем» у третю мету не ввійти', () => {
    const p = heartWon();
    enterThirdGoal(p);
    const t = p.campaign.threat;
    p.geo.log.push({ type: 'day', day: 6, minute: 7200 });
    tick(p);
    expect(p.campaign.threat).toBe(t + THREAT_PER_DAY);
    const q = createParty(1);
    expect(canEnterThirdGoal(q.campaign)).toBe(false);
    expect(() => enterThirdGoal(q)).toThrow();
  });

  it('хвіст перед «Серцем» дораховується (рішення «Дораховувати»), події після перемоги — ні', () => {
    const p = heartWon();
    const t = p.campaign.threat;
    const log = p.geo.log;
    const v = log.findIndex((e) => e.type === 'campaign_victory2');
    log.splice(v, 0, { type: 'day', day: 5, minute: 5999 }); // невраховане до перемоги
    p.campaign.threatCursor = v;
    log.push({ type: 'day', day: 6, minute: 6100 }); // після перемоги — не рахується
    enterThirdGoal(p);
    expect(p.campaign.threat).toBe(t + THREAT_PER_DAY);
  });

  it('поразка в третій меті — рахунки першої й другої перемог лишаються', () => {
    const p = heartWon();
    const s1 = p.campaign.score;
    const s2 = p.campaign.second?.score;
    enterThirdGoal(p);
    p.campaign.threat = THREAT_MAX - 1;
    p.geo.log.push({ type: 'day', day: 6, minute: 7200 });
    tick(p);
    expect(p.campaign.status).toBe('поразка');
    expect(p.campaign.score).toBe(s1);
    expect(p.campaign.second?.score).toBe(s2);
  });
});

describe('п30.7: вилазки «по той бік» (EARS 8)', () => {
  it('перемога — sortie_won, лічильник +1; ходи понад ліміт — загроза +1 за кожен і за перемоги', () => {
    const p = heartWon();
    enterThirdGoal(p);
    const t = p.campaign.threat;
    completeSortie(p, 'перемога', SORTIE_TURN_LIMIT + 3);
    expect(p.campaign.third?.sorties).toBe(1);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'sortie_won', n: 1, over: 3 });
    tick(p);
    expect(p.campaign.threat).toBe(t + 3 * THREAT_PER_EXTRA_TURN);
    expect(sortieOver(SORTIE_TURN_LIMIT)).toBe(0);
  });

  it('п32.2 (ADR-0263, правило 1): ходів понад ліміт — не більше SORTIE_OVER_CAP, загроза за вилазку ≤ +10', () => {
    expect(SORTIE_OVER_CAP).toBe(10);
    expect(sortieOver(SORTIE_TURN_LIMIT + SORTIE_OVER_CAP)).toBe(SORTIE_OVER_CAP);
    expect(sortieOver(SORTIE_TURN_LIMIT + 108)).toBe(SORTIE_OVER_CAP); // тупик бота до межі 240 півходів
    const p = heartWon();
    enterThirdGoal(p);
    const t = p.campaign.threat;
    completeSortie(p, 'перемога', SORTIE_TURN_LIMIT + 50);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'sortie_won', n: 1, over: SORTIE_OVER_CAP });
    tick(p);
    expect(p.campaign.threat).toBe(t + SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN);
  });

  it('поразка — sortie_lost (+10 і хвіст ходів), повтор через добу; потім та сама вилазка', () => {
    const p = heartWon();
    enterThirdGoal(p);
    const t = p.campaign.threat;
    const m = p.geo.minute;
    completeSortie(p, 'поразка', SORTIE_TURN_LIMIT + 1);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'sortie_lost', n: 1, over: 1 });
    expect(threatDelta(p.geo.log, p.geo.log.length - 1)).toBe(THREAT_BATTLE_LOST + THREAT_PER_EXTRA_TURN);
    tick(p);
    expect(p.campaign.threat).toBe(t + THREAT_BATTLE_LOST + THREAT_PER_EXTRA_TURN);
    expect(sortieOpen(p)).toBe(false);
    expect(() => completeSortie(p, 'перемога', 1)).toThrow();
    p.geo.minute = m + SORTIE_RETRY_MINUTES;
    expect(sortieOpen(p)).toBe(true);
    completeSortie(p, 'перемога', 5);
    expect(p.campaign.third).toEqual({ sorties: 1 });
  });

  it('після SORTIES перемог вилазок більше немає', () => {
    const p = heartWon();
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 4);
    expect(sortiesDone(p.campaign)).toBe(true);
    expect(sortieOpen(p)).toBe(false);
  });

  it('бій вилазки: без евакуації, склад — усі типи (по одному базових), k-та вилазка — SORTIE_ENEMIES[k]', () => {
    const p = heartWon();
    enterThirdGoal(p);
    p.campaign.threat = 0; // склад — не за загрозою: увесь бестіарій
    for (let k = 0; k < SORTIES; k++) {
      const m = createSortieMission(p, { squad: squad() });
      expect(m.briefing.op).toBe('вилазка');
      expect(m.state.evacZone).toBeUndefined();
      const aliens = m.state.units.filter((u) => u.side === 'alien');
      const kinds = new Set(aliens.map((u) => u.kind ?? 'demon'));
      for (const b of BASE_KINDS) expect(kinds.has(b)).toBe(true);
      for (const x of kinds) expect(ENEMY_ORDER.includes(x)).toBe(true);
      expect(aliens.length).toBeGreaterThanOrEqual(SORTIE_ENEMIES[k]);
      // аудит PR #628: склад — gateMix з усіх восьми типів, а не kindsForThreat(0) (лише демон)
      expect(aliens.filter((u) => u.kind !== 'swarm' || u.id === aliens.find((v) => v.kind === 'swarm')?.id).length).toBe(
        SORTIE_ENEMIES[k]
      );
      completeSortie(p, 'перемога', 3);
    }
    expect(() => createSortieMission(p, { squad: squad() })).toThrow();
  });

  it('з пʼятим бійцем — на одного ворога більше; бій детермінований; загін загинув — поразка', () => {
    const p = heartWon();
    enterThirdGoal(p);
    const a = createSortieMission(p, { squad: squad(5) });
    const b = createSortieMission(p, { squad: squad(5) });
    expect(a.state.units.map((u) => u.pos)).toEqual(b.state.units.map((u) => u.pos));
    const four = createSortieMission(p, { squad: squad(4) });
    // місць складу: зграя трутнів — одне місце (аудит PR #628: рівно +1 за п'ятого)
    const n = (m: typeof a) => {
      const al = m.state.units.filter((u) => u.side === 'alien');
      return al.filter((u) => u.kind !== 'swarm').length + (al.some((u) => u.kind === 'swarm') ? 1 : 0);
    };
    expect(n(four)).toBe(SORTIE_ENEMIES[0]);
    expect(n(a)).toBe(SORTIE_ENEMIES[0] + 1);
    for (const u of a.state.units) if (u.side === 'player') u.alive = false;
    expect(missionOutcome(a.state)).toBe('поразка');
  });
});

describe('аудит PR #628: склад вилазки з усіх типів і ходи для ліміту', () => {
  it('за загрози 0 на 20 хвилинах трапляються типи понад базові (рій, підривник, привид, заклинач)', () => {
    const p = heartWon();
    enterThirdGoal(p);
    p.campaign.threat = 0;
    const seen = new Set<string>();
    for (let m = 0; m < 20; m++) {
      p.geo.minute = 6000 + m * 30;
      for (const u of createSortieMission(p, { squad: squad() }).state.units) if (u.side === 'alien') seen.add(u.kind ?? 'demon');
    }
    expect(['swarm', 'bomber', 'shadow', 'caster'].some((k) => seen.has(k))).toBe(true);
  });

  it('sortieTurns: бій скінчився на ході ворогів — номер ходу загону, а не наступний', () => {
    const p = heartWon();
    enterThirdGoal(p);
    const st = createSortieMission(p, { squad: squad() }).state;
    st.turn = SORTIE_TURN_LIMIT;
    st.log.push({ type: 'move', unitId: 's1', from: { x: 2, y: 2 }, to: { x: 3, y: 2 } } as never);
    expect(sortieTurns(st)).toBe(SORTIE_TURN_LIMIT); // кінець на ході загону
    st.activeSide = 'player';
    endTurn(st); // хід ворогів
    for (const u of st.units) if (u.side === 'player') u.alive = false;
    endTurn(st); // ворожий хід завершено, хоч загону вже немає — turn = 13
    expect(st.turn).toBe(SORTIE_TURN_LIMIT + 1);
    expect(sortieTurns(st)).toBe(SORTIE_TURN_LIMIT);
    expect(sortieOver(sortieTurns(st))).toBe(0);
  });
});

describe('п30.7: мапа «того боку»', () => {
  it('розломи (вода) і кристали, чисті зони, обидві зони досяжні з висадки — на 40 сідах', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = beyondMap(seed * 7919);
      expect(m.water?.size ?? 0).toBeGreaterThan(10);
      expect(m.blocked.size).toBeGreaterThan(0);
      for (const c of [...squadZone(5), ...BEYOND_SPAWN]) expect(isImpassable(m, c)).toBe(false);
      expect(reachable(m, BEYOND_SQUAD_CENTER, [...BEYOND_SPAWN])).toBe(true);
    }
    const w = beyondMap(5);
    const cell = [...(w.water ?? [])][0].split(',').map(Number);
    expect(isWater(w, { x: cell[0], y: cell[1] })).toBe(true);
    expect(beyondMap(5)).toEqual(w);
  });
});

describe('п30.7: сейв v8 з третьою метою (EARS 10)', () => {
  it('save → load → save — байт у байт; повтор вилазки зберігається', () => {
    const p = heartWon();
    enterThirdGoal(p);
    completeSortie(p, 'поразка', 2);
    const s = serializeParty(p);
    const q = deserializeParty(s);
    expect(q.campaign.third).toEqual(p.campaign.third);
    expect(serializeParty(q)).toBe(s);
  });

  it('третя мета без перемоги над «Серцем», зайві вилазки, повтор після всіх — відмова', () => {
    const p = heartWon();
    enterThirdGoal(p);
    const base = JSON.parse(serializeParty(p));
    const bad = (mut: (d: { state: { campaign: Record<string, unknown> } }) => void) => {
      const d = JSON.parse(JSON.stringify(base));
      mut(d);
      return () => deserializeParty(JSON.stringify(d));
    };
    expect(bad((d) => (d.state.campaign.third = { sorties: SORTIES + 1 }))).toThrow(/третя мета/);
    expect(bad((d) => (d.state.campaign.third = { sorties: SORTIES, sortieReadyAt: 10 }))).toThrow(/третя мета/);
    expect(bad((d) => (d.state.campaign.third = { sorties: 0, sortieReadyAt: -1 }))).toThrow(/третя мета/);
    expect(bad((d) => delete d.state.campaign.second)).toThrow(/третя мета/);
    expect(bad((d) => (d.state.campaign.status = 'перемога'))).toThrow();
    expect(validThird([], { status: 'триває', second: { score: {} } })).toBe(false);
  });

  it('copyThird: зайві ключі не переживають копії; сейв без третьої мети — без поля', () => {
    expect(copyThird({ sorties: 2, extra: 1 } as never)).toEqual({ sorties: 2 });
    const p = createParty(3);
    expect(JSON.parse(serializeParty(p)).state.campaign.third).toBeUndefined();
  });
});
