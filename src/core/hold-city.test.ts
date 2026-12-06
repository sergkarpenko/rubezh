// src/core/hold-city.test.ts — п33.3 (ADR-0265 п. 1, 4, 7): «Тримати місто» після третьої перемоги — коли відкривається,
// вхід, +1 ворог кожні 5 діб (не більше +5) у кожному бою, кінець як поразка, рядок «Протримались N діб», сейв v8 і
// детермінізм.
import { describe, expect, it } from 'vitest';
import { HOLD_DAYS_PER_ENEMY, HOLD_ENEMIES_MAX, THREAT_MAX, bonusEnemies, campaignTick, heldDays, holdEnemies } from './campaign';
import { ASSAULT_ENEMIES, completeGate, createAssault } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, canHoldCity, completeFinale, completeSortie, enterHoldCity, enterThirdGoal, finaleOpen, sortieOpen } from './third-goal';
import { canStartNewGamePlus } from './new-game-plus';
import { createMission, makeSoldier, type Mission } from './mission';
import { geoDay } from './geo';
import { SWARM_SIZE } from './enemies';
import { REGION_IDS } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import type { Unit } from './combat';

const DAY = 1440;

function tick(p: Party): void {
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
}

// Третя перемога — через ядро (як new-game-plus.test.ts): Брама, печаті, «Серце», вилазки, фінал.
function thirdVictory(seed = 42, ngPlus?: number): Party {
  const p = createParty(seed);
  if (ngPlus !== undefined) p.campaign.ngPlus = ngPlus;
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  tick(p);
  p.geo.minute = 6000;
  completeHeart(p, 'перемога');
  enterThirdGoal(p);
  for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
  p.geo.minute = 9000;
  completeFinale(p, 'перемога', 5);
  return p;
}

const squad = (n = 3): Unit[] => ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
const slots = (m: Mission): number => {
  const a = m.state.units.filter(
    (u) => u.side === 'alien' && !u.anchor && u.kind !== 'warden' && u.kind !== 'avatar' && u.kind !== 'queen'
  );
  const swarm = a.filter((u) => u.kind === 'swarm').length;
  return a.length - swarm + swarm / SWARM_SIZE;
};

describe('п33.3: коли відкривається «Тримати місто» (ADR-0265 п. 1, 4)', () => {
  it('лише після третьої перемоги, разом із «Новою грою+»; не після Брами й «Серця»; вдруге — ні', () => {
    const fresh = createParty(42);
    expect(canHoldCity(fresh.campaign)).toBe(false);
    const gate = createParty(42);
    gate.research.completed.push('gate-key');
    completeGate(gate, 'перемога');
    expect(canHoldCity(gate.campaign)).toBe(false);
    expect(() => enterHoldCity(gate)).toThrow();
    const p = thirdVictory();
    expect(canHoldCity(p.campaign)).toBe(true);
    expect(canStartNewGamePlus(p.campaign)).toBe(true);
    enterHoldCity(p);
    expect(canHoldCity(p.campaign)).toBe(false);
    expect(canStartNewGamePlus(p.campaign)).toBe(false);
    expect(() => enterHoldCity(p)).toThrow();
  });

  it('вхід: статус «триває», доба входу, рахунок третьої перемоги лишається; вилазок і фіналу більше немає', () => {
    const p = thirdVictory();
    const score = p.campaign.third?.score;
    p.geo.minute += 2 * DAY;
    enterHoldCity(p);
    expect(p.campaign.status).toBe('триває');
    expect(p.campaign.third?.holdDay).toBe(geoDay(p.geo));
    expect(p.campaign.third?.score).toEqual(score);
    expect(p.campaign.incidents.list).toEqual([]);
    expect(p.campaign.incidents.day).toBe(geoDay(p.geo));
    expect(p.campaign.threatCursor).toBe(p.geo.log.length);
    expect(sortieOpen(p)).toBe(false);
    expect(finaleOpen(p)).toBe(false);
  });
});

describe('п33.3: +1 ворог кожні 5 діб, не більше +5 (ADR-0265 п. 4)', () => {
  it('holdEnemies і heldDays: без режиму — 0; далі ⌊діб / 5⌋ до 5', () => {
    expect(holdEnemies({}, 100)).toBe(0);
    expect(heldDays({}, 100)).toBe(0);
    const c = { third: { sorties: SORTIES, victoryDay: 10, holdDay: 10 } };
    const days = [10, 14, 15, 19, 20, 34, 35, 60, 500];
    expect(days.map((d) => heldDays(c, d))).toEqual([0, 4, 5, 9, 10, 24, 25, 50, 490]);
    expect(days.map((d) => holdEnemies(c, d))).toEqual([0, 0, 1, 1, 2, 4, 5, 5, 5]);
    expect(HOLD_DAYS_PER_ENEMY).toBe(5);
    expect(HOLD_ENEMIES_MAX).toBe(5);
  });

  it('bonusEnemies — щабель «Нової гри+» і «Тримати місто» разом, доба — з геоцени', () => {
    const p = thirdVictory(42, 2);
    enterHoldCity(p);
    expect(bonusEnemies(p)).toBe(1); // п33.6: НГ+2 — +1 ворог
    p.geo.minute += 7 * DAY;
    expect(bonusEnemies(p)).toBe(2);
    p.geo.minute += 100 * DAY;
    expect(bonusEnemies(p)).toBe(1 + HOLD_ENEMIES_MAX);
  });

  it('місія зонда і штурм: склад + надбавка; НГ+3 і +5 з п’ятьма бійцями — без збою, усі на окремих прохідних клітинках', () => {
    const p = thirdVictory(42, 3);
    enterHoldCity(p);
    p.geo.minute += 30 * DAY;
    expect(bonusEnemies(p)).toBe(7); // п33.6: НГ+3 — +2 ворогів, «Тримати місто» — +5
    p.geo.probes.push({
      id: 'u1',
      kind: 'збирач',
      pos: { ...p.geo.base },
      target: { ...p.geo.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 8,
    });
    const base = createMission(p.geo, 'u1', { squad: squad(5), threat: 0 });
    const m = createMission(p.geo, 'u1', { squad: squad(5), threat: 0, ngEnemies: bonusEnemies(p) });
    expect(slots(m)).toBe(slots(base) + 7);
    p.campaign.assaultPending = true; // штурм — у тих самих боях, що й до режиму
    const am = createAssault(p, { squad: squad(5) });
    expect(slots(am)).toBe(ASSAULT_ENEMIES + 1 + 7);
    for (const mm of [m, am]) {
      const cells = mm.state.units.map((u) => u.pos.x + ',' + u.pos.y);
      expect(new Set(cells).size).toBe(cells.length);
      for (const c of cells) expect(mm.state.map.blocked.has(c)).toBe(false);
    }
  });
});

describe('п33.3: кінець — як поразка в кампанії (ADR-0265 п. 4)', () => {
  it('загроза доходить до межі — «поразка» з добою; рахунок третьої перемоги не стирається', () => {
    const p = thirdVictory();
    enterHoldCity(p);
    const hold = p.campaign.third?.holdDay as number;
    p.geo.minute += 7 * DAY;
    p.campaign.threat = THREAT_MAX - 1;
    p.geo.log.push({ type: 'seal_lost', region: 'west', minute: p.geo.minute });
    tick(p);
    expect(p.campaign.status).toBe('поразка');
    expect(p.campaign.defeatDay).toBe(hold + 7);
    expect(heldDays(p.campaign, p.campaign.defeatDay as number)).toBe(7);
    expect(p.campaign.third?.score).toBeDefined();
    expect(canStartNewGamePlus(p.campaign)).toBe(false);
    expect(canHoldCity(p.campaign)).toBe(false);
  });
});

describe('п33.3: сейв v8 і детермінізм', () => {
  it('save → load → save — той самий рядок; доба входу переживає сейв', () => {
    const p = thirdVictory();
    p.geo.minute += DAY;
    enterHoldCity(p);
    const s = serializeParty(p, 'T');
    const q = deserializeParty(s);
    expect(q.campaign.third?.holdDay).toBe(p.campaign.third?.holdDay);
    expect(serializeParty(q, 'T')).toBe(s);
  });

  it('пошкоджений сейв: доба входу раніша за третю перемогу, дробова, чи статус «перемога» з нею — відмова', () => {
    const p = thirdVictory();
    p.geo.minute += DAY;
    enterHoldCity(p);
    const s = serializeParty(p, 'T');
    const bad = (f: (c: { status: string; third: Record<string, unknown> }) => void): string => {
      const j = JSON.parse(s) as { state: { campaign: { status: string; third: Record<string, unknown> } } };
      f(j.state.campaign);
      return JSON.stringify(j);
    };
    expect(() => deserializeParty(bad((c) => (c.third.holdDay = (c.third.victoryDay as number) - 1)))).toThrow();
    expect(() => deserializeParty(bad((c) => (c.third.holdDay = 1.5 + (c.third.victoryDay as number))))).toThrow();
    expect(() => deserializeParty(bad((c) => (c.status = 'перемога')))).toThrow();
    expect(() =>
      deserializeParty(
        bad((c) => {
          c.status = 'поразка';
          (c as { defeatDay?: number }).defeatDay = (c.third.holdDay as number) - 1;
        })
      )
    ).toThrow();
    // без третьої перемоги — і без доби входу
    expect(() =>
      deserializeParty(
        bad((c) => {
          delete c.third.victoryDay;
          delete c.third.score;
        })
      )
    ).toThrow();
  });

  it('детермінізм: та сама партія й ті самі тіки — той самий сейв', () => {
    const run = (): string => {
      const p = thirdVictory(7);
      enterHoldCity(p);
      for (let i = 0; i < 40; i++) {
        p.geo.minute += DAY / 4;
        p.geo.log.push({ type: 'seal_lost', region: REGION_IDS[i % 4], minute: p.geo.minute });
        tick(p);
      }
      return serializeParty(p, 'T');
    };
    expect(run()).toBe(run());
  });
});
