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
  canHoldCity,
  completeSortie,
  copyThird,
  enterHoldCity,
  enterThirdGoal,
  finaleOpen,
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

// #918: точкові тести мутантів third-goal.ts — гейти, журнал ходу, копія й перевірка сейва.
describe('гейти третьої мети: окремі поля', () => {
  const won = (extra: Record<string, unknown> = {}) => {
    const p = heartWon();
    return Object.assign(p.campaign, extra) as typeof p.campaign;
  };

  it('canEnterThirdGoal: кожна умова окремо', () => {
    expect(canEnterThirdGoal(won())).toBe(true);
    expect(canEnterThirdGoal(won({ status: 'триває' }))).toBe(false);
    expect(canEnterThirdGoal(won({ third: { sorties: 0 } }))).toBe(false);
    expect(canEnterThirdGoal(won({ second: undefined }))).toBe(false);
    const noScore = won();
    noScore.second = { ...noScore.second!, score: undefined as never };
    expect(canEnterThirdGoal(noScore)).toBe(false);
    const nullScore = won();
    (nullScore.second as { score: unknown }).score = null;
    expect(canEnterThirdGoal(nullScore)).toBe(false);
  });

  it('enterThirdGoal: текст порушення', () => {
    const p = heartWon();
    p.campaign.status = 'триває';
    expect(() => enterThirdGoal(p)).toThrow('Третя мета — лише після перемоги над «Серцем Розриву»');
  });

  it('sortiesDone: без третьої мети — ні; рівно SORTIES — так; менше — ні', () => {
    expect(sortiesDone({})).toBe(false);
    expect(sortiesDone({ third: { sorties: SORTIES - 1 } })).toBe(false);
    expect(sortiesDone({ third: { sorties: SORTIES } })).toBe(true);
  });

  const inThird = (): Party => {
    const p = heartWon();
    enterThirdGoal(p);
    return p;
  };

  it('sortieOpen: статус, лічильник, пауза — кожне окремо; completeSortie без дозволу — throw із текстом', () => {
    const p = inThird();
    expect(sortieOpen(p)).toBe(true);
    p.campaign.third!.sortieReadyAt = p.geo.minute;
    expect(sortieOpen(p)).toBe(true); // пауза скінчилась рівно зараз
    p.campaign.third!.sortieReadyAt = p.geo.minute + 1;
    expect(sortieOpen(p)).toBe(false);
    expect(() => completeSortie(p, 'перемога', 3)).toThrow('Вилазка «по той бік» зараз недоступна');
    delete p.campaign.third!.sortieReadyAt;
    p.campaign.third!.sorties = SORTIES;
    expect(sortieOpen(p)).toBe(false);
    p.campaign.third!.sorties = 0;
    p.campaign.status = 'поразка';
    expect(sortieOpen(p)).toBe(false);
    p.campaign.status = 'триває';
    delete (p.campaign as { third?: unknown }).third;
    expect(sortieOpen(p)).toBe(false);
  });

  it('finaleOpen: усі вилазки, нема перемоги, пауза фіналу — кожне окремо', () => {
    const p = inThird();
    expect(finaleOpen(p)).toBe(false); // вилазок ще нема
    p.campaign.third!.sorties = SORTIES;
    expect(finaleOpen(p)).toBe(true);
    p.campaign.third!.finaleReadyAt = p.geo.minute;
    expect(finaleOpen(p)).toBe(true);
    p.campaign.third!.finaleReadyAt = p.geo.minute + 1;
    expect(finaleOpen(p)).toBe(false);
    delete p.campaign.third!.finaleReadyAt;
    p.campaign.third!.score = { ...(p.campaign.second!.score as object) } as never;
    expect(finaleOpen(p)).toBe(false); // третю перемогу вже здобуто
    delete p.campaign.third!.score;
    p.campaign.status = 'поразка';
    expect(finaleOpen(p)).toBe(false);
    p.campaign.status = 'триває';
    delete (p.campaign as { third?: unknown }).third;
    expect(finaleOpen(p)).toBe(false);
  });
});

describe('sortieTurns: журнал бою', () => {
  const turn = (side: 'player' | 'alien') => ({ type: 'turn', side, turn: 1 }) as never;
  const jam = { type: 'jammed' } as never;
  const other = { type: 'move' } as never;

  it('кінець ходу ворога чи дії після початку ходу загону — turn як є; одразу після початку — turn − 1', () => {
    expect(sortieTurns({ turn: 5, log: [turn('player')] })).toBe(4);
    expect(sortieTurns({ turn: 5, log: [turn('player'), jam, jam] })).toBe(4); // «jammed» — частина початку ходу
    expect(sortieTurns({ turn: 5, log: [turn('player'), other] })).toBe(5);
    expect(sortieTurns({ turn: 5, log: [turn('alien')] })).toBe(5);
    expect(sortieTurns({ turn: 5, log: [other, jam] })).toBe(5);
    expect(sortieTurns({ turn: 5, log: [jam] })).toBe(5);
    expect(sortieTurns({ turn: 5, log: [] })).toBe(5);
    expect(sortieTurns({ turn: 1, log: [turn('player')] })).toBe(1); // перший хід — не від'ємляється
  });
});

describe('«Тримати місто»: гейт і вхід', () => {
  it('canHoldCity: статус, доба перемоги, ще не входили — кожне окремо', () => {
    const base = { status: 'перемога', third: { sorties: SORTIES, victoryDay: 9 } } as never;
    expect(canHoldCity(base)).toBe(true);
    expect(canHoldCity({ status: 'триває', third: { sorties: SORTIES, victoryDay: 9 } } as never)).toBe(false);
    expect(canHoldCity({ status: 'перемога', third: { sorties: SORTIES } } as never)).toBe(false);
    expect(canHoldCity({ status: 'перемога', third: { sorties: SORTIES, victoryDay: 9, holdDay: 9 } } as never)).toBe(false);
    expect(canHoldCity({ status: 'перемога' } as never)).toBe(false);
  });

  it('enterHoldCity без третьої перемоги — throw із текстом', () => {
    const p = heartWon();
    expect(() => enterHoldCity(p)).toThrow('«Тримати місто» — лише після третьої перемоги');
  });
});

describe('copyThird: лише наявні поля', () => {
  it('порожні необов’язкові поля не з’являються ключами; наявні — копіюються (score — глибока копія)', () => {
    expect(Object.keys(copyThird({ sorties: 1 }))).toEqual(['sorties']);
    const score = { ...(heartWon().campaign.second!.score as object) } as never;
    const full = { sorties: 3, sortieReadyAt: 0, finaleReadyAt: 0, victoryDay: 5, score, holdDay: 6 };
    const c = copyThird(full);
    expect(c).toEqual(full);
    expect(c.score).not.toBe(full.score);
    expect(Object.keys(copyThird({ sorties: 3, holdDay: 0 } as never))).toEqual(['sorties', 'holdDay']);
  });
});

describe('validThird: межі й зв’язки полів', () => {
  const second = () => heartWon().campaign.second!;
  const sc = () => ({ ...(second().score as object) });
  const camp = (extra: Record<string, unknown> = {}) => ({ status: 'триває', second: second(), ...extra });
  const wonThird = (extra: Record<string, unknown> = {}) => ({ sorties: SORTIES, victoryDay: 20, score: sc(), ...extra });

  it('не об’єкт, масив, null; немає рахунку «Серця»; sorties — ціле 0..SORTIES', () => {
    expect(validThird(null, camp())).toBe(false);
    expect(validThird([], camp())).toBe(false);
    expect(validThird('x', camp())).toBe(false);
    expect(validThird({ sorties: 0 }, camp({ second: undefined }))).toBe(false);
    expect(validThird({ sorties: 0 }, camp({ second: null }))).toBe(false);
    expect(validThird({ sorties: 0 }, camp({ second: { score: null } }))).toBe(false);
    expect(validThird({ sorties: 0 }, camp({ second: {} }))).toBe(false);
    expect(validThird({ sorties: 0 }, camp())).toBe(true);
    expect(validThird({ sorties: -1 }, camp())).toBe(false);
    expect(validThird({ sorties: SORTIES + 1 }, camp())).toBe(false);
    expect(validThird({ sorties: 1.5 }, camp())).toBe(false);
  });

  it('повтор вилазки і фіналу — цілі хвилини ≥ 0, лише у своїй стадії', () => {
    expect(validThird({ sorties: 1, sortieReadyAt: 0 }, camp())).toBe(true);
    expect(validThird({ sorties: 1, sortieReadyAt: -1 }, camp())).toBe(false);
    expect(validThird({ sorties: SORTIES, sortieReadyAt: 5 }, camp())).toBe(false);
    expect(validThird({ sorties: SORTIES, finaleReadyAt: 0 }, camp())).toBe(true);
    expect(validThird({ sorties: SORTIES, finaleReadyAt: -1 }, camp())).toBe(false);
    expect(validThird({ sorties: 1, finaleReadyAt: 5 }, camp())).toBe(false);
    expect(validThird(wonThird({ finaleReadyAt: 5 }), camp({ status: 'перемога' }))).toBe(false);
  });

  it('третя перемога: доба ≥ доби «Серця», рахунок і всі вилазки — разом', () => {
    const c = camp({ status: 'перемога' });
    const d2 = (c.second as { victoryDay?: number }).victoryDay ?? 1;
    expect(validThird(wonThird({ victoryDay: d2 }), c)).toBe(true);
    expect(validThird(wonThird({ victoryDay: d2 - 1 }), c)).toBe(false);
    expect(validThird(wonThird({ victoryDay: 1.5 }), c)).toBe(false);
    expect(validThird(wonThird({ victoryDay: undefined }), c)).toBe(false);
    expect(validThird(wonThird({ score: undefined }), c)).toBe(false);
    expect(validThird(wonThird({ sorties: SORTIES - 1 }), c)).toBe(false);
    expect(validThird(wonThird(), camp())).toBe(false); // перемога без статусу «перемога»
    expect(validThird({ sorties: 0 }, c)).toBe(false); // статус «перемога» без третьої перемоги
  });

  it('«Тримати місто»: доба входу ≥ доби перемоги, статус не «перемога», поразка не раніше входу', () => {
    const hold = (holdDay: unknown) => wonThird({ victoryDay: 20, holdDay });
    expect(validThird(hold(20), camp())).toBe(true);
    expect(validThird(hold(19), camp())).toBe(false);
    expect(validThird(hold(20.5), camp())).toBe(false);
    expect(validThird(hold(20), camp({ status: 'перемога' }))).toBe(false);
    expect(validThird(hold(25), camp({ status: 'поразка', defeatDay: 25 }))).toBe(true);
    expect(validThird(hold(25), camp({ status: 'поразка', defeatDay: 24 }))).toBe(false);
    expect(validThird(hold(25), camp({ status: 'поразка', defeatDay: 'x' }))).toBe(true);
    expect(validThird({ sorties: 1, holdDay: 3 }, camp())).toBe(false); // без третьої перемоги
  });

  it('«Зрада» й «Облога»: перемога допустима за будь-якого статусу; без них — лише зі статусом «перемога»', () => {
    expect(validThird(wonThird(), camp({ betrayal: {} }))).toBe(true);
    expect(validThird(wonThird(), camp({ siege: {} }))).toBe(true);
    expect(validThird({ sorties: 0 }, camp({ betrayal: {} }))).toBe(false); // без третьої перемоги — ні
  });
});
