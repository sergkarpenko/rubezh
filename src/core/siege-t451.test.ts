// src/core/siege-t451.test.ts — Т.451 (п46.3, ADR-0286): живі мутанти siege.ts (прогін п46.1 — 79,1 %).
// validSiege — по одній зіпсованій ознаці на прямо зібраному стані (облога триває / місто втримано); межі предикатів
// режиму; тік, штурм бази, «Остання оборона» поза облогою; явна копія сейва; еталон сіду штурму.
import { describe, expect, it } from 'vitest';
import { campaignTick } from './campaign';
import { completeGate } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import type { GeoEvent } from './geo';
import { INCIDENT_WINDOW_MINUTES, regionCells } from './incidents';
import { REGION_IDS, createRegions } from './regions';
import { createParty, type Party } from './save';
import {
  SIEGE_DAYS,
  canEnterSiege,
  completeLastStand,
  completeStorm,
  copySiege,
  enterSiege,
  lastStandOpen,
  rollStorm,
  siegeActive,
  siegeAssaultTick,
  siegeLatest,
  siegeSeed,
  siegeTick,
  validSiege,
  type SiegeState,
} from './siege';

const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);

function thirdVictory(seed = 42): Party {
  const p = createParty(seed);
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

const SCORE = { probesShotDown: 1, missionsWon: 2, veteransAlive: 3, moneyLeft: 4, total: 10 };
const STORM = { region: 'east' as const, pos: { ...regionCells('east')[0] }, spawnedAt: 100, expiresAt: 100 + INCIDENT_WINDOW_MINUTES };

// Облога триває: вхід — 20-та доба, тік дійшов до 5-ї доби облоги, штурм бази 4-ї доби зараховано.
const live = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ day: 20, stormDay: 24, assaults: 1, ...over });
// Місто втримано на 10-й добі облоги.
const won = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  day: 20,
  stormDay: 29,
  assaults: 2,
  victoryDay: 29,
  score: { ...SCORE },
  ...over,
});
const camp = (over: Record<string, unknown> = {}) => ({ status: 'триває' as unknown, third: { victoryDay: 19 } as unknown, ...over });

describe('Т.451: validSiege — облога триває', () => {
  it("справжній стан — так; не об'єкт — ні", () => {
    expect(validSiege(live(), camp())).toBe(true);
    expect(validSiege(live({ storm: { ...STORM } }), camp())).toBe(true);
    for (const v of [5, null, [], 'облога', undefined]) expect(validSiege(v, camp())).toBe(false);
  });

  it("третя мета: немає, null, не об'єкт, без доби перемоги — ні", () => {
    for (const third of [undefined, null, 'так', 7, {}, { victoryDay: 0 }, { victoryDay: 2.5 }])
      expect(validSiege(live(), camp({ third }))).toBe(false);
  });

  it('доби: вхід не раніше третьої перемоги, тік не раніше входу', () => {
    expect(validSiege(live({ day: 19, stormDay: 23 }), camp())).toBe(true);
    expect(validSiege(live({ day: 18, stormDay: 22 }), camp())).toBe(false);
    expect(validSiege(live({ stormDay: 20, assaults: 0 }), camp())).toBe(true);
    expect(validSiege(live({ stormDay: 19, assaults: 0 }), camp())).toBe(false);
    expect(validSiege(live({ day: 20.5 }), camp())).toBe(false);
  });

  it('штурм району — лише справжній; штурмів бази — не більше, ніж настало діб зі штурмом', () => {
    expect(validSiege(live({ storm: { ...STORM, expiresAt: STORM.expiresAt + 1 } }), camp())).toBe(false);
    expect(validSiege(live({ assaults: 2 }), camp())).toBe(false);
    expect(validSiege(live({ assaults: -1 }), camp())).toBe(false);
    expect(validSiege(live({ assaults: 0.5 }), camp())).toBe(false);
    expect(validSiege(live({ stormDay: 22, assaults: 1 }), camp())).toBe(false); // 3-тя доба — штурму бази ще не було
    expect(validSiege(live({ stormDay: 23, assaults: 1 }), camp())).toBe(true); // 4-та
  });

  it("«Остання оборона»: з 10-ї доби відкрита обов'язково, раніше — ні; хвилина — ціла", () => {
    expect(validSiege(live({ stormDay: 29, assaults: 2, finaleReadyAt: 0 }), camp())).toBe(true);
    expect(validSiege(live({ stormDay: 29, assaults: 2 }), camp())).toBe(false);
    expect(validSiege(live({ stormDay: 28, assaults: 2, finaleReadyAt: 0 }), camp())).toBe(false);
    expect(validSiege(live({ stormDay: 28, assaults: 2 }), camp())).toBe(true);
    expect(validSiege(live({ stormDay: 29, assaults: 2, finaleReadyAt: 1.5 }), camp())).toBe(false);
    expect(validSiege(live({ stormDay: 29, assaults: 2, finaleReadyAt: -1 }), camp())).toBe(false);
  });

  it('поразка партії — не раніше входу; доба поразки не числом — не перевіряється', () => {
    expect(validSiege(live(), camp({ status: 'поразка', defeatDay: 19 }))).toBe(false);
    expect(validSiege(live(), camp({ status: 'поразка', defeatDay: 20 }))).toBe(true);
    expect(validSiege(live(), camp({ status: 'поразка', defeatDay: '19' }))).toBe(true);
  });

  it('статус «перемога», поки облога триває, — ні', () => {
    expect(validSiege(live(), camp({ status: 'перемога' }))).toBe(false);
  });

  it('«Тримати місто» — лише після втриманого міста', () => {
    expect(validSiege(live(), camp({ third: { victoryDay: 19, holdDay: 25 } }))).toBe(false);
  });

  it('«Зрада» триває разом з облогою — ні; завершена не пізніше входу — так, пізніше — ні', () => {
    expect(validSiege(live(), camp({ betrayal: { day: 21 } }))).toBe(false);
    expect(validSiege(live(), camp({ betrayal: null }))).toBe(true);
    expect(validSiege(live(), camp({ betrayal: { day: 19, victoryDay: 20, score: { ...SCORE } } }))).toBe(true);
    expect(validSiege(live(), camp({ betrayal: { day: 19, victoryDay: 21, score: { ...SCORE } } }))).toBe(false);
  });
});

describe('Т.451: validSiege — місто втримано', () => {
  const done = (over: Record<string, unknown> = {}) => camp({ status: 'перемога', ...over });

  it('справжній стан — так; доба перемоги не раніше 10-ї доби облоги', () => {
    expect(validSiege(won(), done())).toBe(true);
    expect(validSiege(won({ victoryDay: 30, stormDay: 30 }), done())).toBe(true);
    expect(validSiege(won({ victoryDay: 28, stormDay: 28 }), done())).toBe(false);
  });

  it('доба і рахунок — разом; рахунок — справжній; без відкритого штурму району', () => {
    expect(validSiege(won({ score: undefined }), done())).toBe(false);
    expect(validSiege(won({ victoryDay: undefined }), done())).toBe(false);
    expect(validSiege(won({ score: { ...SCORE, total: 'x' } }), done())).toBe(false);
    expect(validSiege(won({ storm: { ...STORM } }), done())).toBe(false);
  });

  it('тік дійшов до доби перемоги і зарахував обидва штурми бази; бій не відкритий', () => {
    expect(validSiege(won({ victoryDay: 30 }), done())).toBe(false);
    expect(validSiege(won({ assaults: 1 }), done())).toBe(false);
    expect(validSiege(won({ finaleReadyAt: 0 }), done())).toBe(false);
  });

  it('статус «триває» після перемоги — ні', () => {
    expect(validSiege(won(), camp())).toBe(false);
  });

  it('«Тримати місто» — не раніше доби перемоги', () => {
    expect(validSiege(won(), done({ third: { victoryDay: 19, holdDay: 29 } }))).toBe(true);
    expect(validSiege(won(), done({ third: { victoryDay: 19, holdDay: 28 } }))).toBe(false);
  });

  it('«Зрада» після облоги: триває — статус «триває» і почата не раніше перемоги', () => {
    expect(validSiege(won(), camp({ betrayal: { day: 29 } }))).toBe(true);
    expect(validSiege(won(), camp({ betrayal: { day: 28 } }))).toBe(false);
    expect(validSiege(won(), camp({ betrayal: { day: '30' } }))).toBe(false);
    expect(validSiege(won(), done({ betrayal: { day: 30 } }))).toBe(false);
  });
});

describe('Т.451: предикати режиму', () => {
  const s: SiegeState = { day: 5, stormDay: 5, assaults: 0 };

  it('siegeActive — лише «триває», з облогою і без рахунку', () => {
    expect(siegeActive({ status: 'триває', siege: s })).toBe(true);
    expect(siegeActive({ status: 'триває', siege: undefined })).toBe(false);
    expect(siegeActive({ status: 'перемога', siege: s })).toBe(false);
    expect(siegeActive({ status: 'триває', siege: { ...s, score: { ...SCORE } } })).toBe(false);
  });

  it('siegeLatest — облога є, «Тримати місто» не почато, «Зрада» не пізніша', () => {
    expect(siegeLatest({ siege: s, third: undefined, betrayal: undefined })).toBe(true);
    expect(siegeLatest({ siege: undefined, third: undefined, betrayal: undefined })).toBe(false);
    expect(siegeLatest({ siege: s, third: { holdDay: 9 } as never, betrayal: undefined })).toBe(false);
    expect(siegeLatest({ siege: s, third: undefined, betrayal: { day: 5 } as never })).toBe(true);
    expect(siegeLatest({ siege: s, third: undefined, betrayal: { day: 4 } as never })).toBe(true);
    expect(siegeLatest({ siege: s, third: undefined, betrayal: { day: 6 } as never })).toBe(false);
  });

  it('canEnterSiege — «перемога», третя перемога, без «Тримати місто» й облоги', () => {
    const third = { victoryDay: 3 } as never;
    expect(canEnterSiege({ status: 'перемога', third, siege: undefined })).toBe(true);
    expect(canEnterSiege({ status: 'триває', third, siege: undefined })).toBe(false);
    expect(canEnterSiege({ status: 'перемога', third: undefined, siege: undefined })).toBe(false);
    expect(canEnterSiege({ status: 'перемога', third: {} as never, siege: undefined })).toBe(false);
    expect(canEnterSiege({ status: 'перемога', third: { victoryDay: 3, holdDay: 4 } as never, siege: undefined })).toBe(false);
    expect(canEnterSiege({ status: 'перемога', third, siege: s })).toBe(false);
  });
});

describe('Т.451: вхід, тік і бої поза облогою', () => {
  it('вхід не після третьої перемоги — помилка з текстом', () => {
    expect(() => enterSiege(createParty(42))).toThrow('«Облога міста» — лише раз після третьої перемоги');
  });

  it('вхід дораховує хвіст подій до третьої перемоги (загроза від недорахованих подій)', () => {
    const a = thirdVictory();
    const b = thirdVictory();
    // недорахована подія перед третьою перемогою: програний штурм району (+10 загрози)
    for (const p of [a, b]) {
      const at = p.geo.log.findIndex((e) => e.type === 'campaign_victory3');
      p.geo.log.splice(at, 0, { type: 'storm_lost', region: 'east', minute: 8999 } as GeoEvent);
      p.campaign.threatCursor = at;
      p.campaign.trustCursor = at;
    }
    const before = a.campaign.threat;
    enterSiege(a);
    expect(a.campaign.threat).toBe(before + 10);
    expect(b.campaign.threat).toBe(before);
  });

  it('штурм району до кінця вікна лишається; подія появи — повна', () => {
    const s: SiegeState = { day: 1, stormDay: 1, assaults: 0 };
    const log: GeoEvent[] = [];
    siegeTick(s, log, createRegions(), 42, 1440, 2);
    const region = s.storm!.region;
    expect(log).toEqual([{ type: 'storm_spawned', region: s.storm!.region, pos: s.storm!.pos, minute: 1440 }]);
    siegeTick(s, log, createRegions(), 42, 1440 + INCIDENT_WINDOW_MINUTES - 1, 2);
    expect(s.storm).toBeDefined();
    expect(log).toHaveLength(1);
    siegeTick(s, log, createRegions(), 42, 1440 + INCIDENT_WINDOW_MINUTES, 2);
    expect(s.storm).toBeUndefined();
    expect(log.at(-1)).toEqual({
      type: 'storm_missed',
      region,
      minute: 1440 + INCIDENT_WINDOW_MINUTES,
    });
  });

  it('штурм бази: без облоги чи після перемоги — нічого', () => {
    const c = createParty(1).campaign;
    const log: GeoEvent[] = [];
    expect(() => siegeAssaultTick(c, log, 0, 50)).not.toThrow();
    c.siege = { day: 1, stormDay: 20, assaults: 0, victoryDay: 20, score: { ...SCORE } };
    siegeAssaultTick(c, log, 0, 50);
    expect([c.siege.assaults, c.assaultPending, log.length]).toEqual([0, undefined, 0]);
  });

  it('«Штурм району» поза облогою — помилка «не триває»; наслідки — події перемоги й поразки', () => {
    expect(() => completeStorm(thirdVictory(), 'перемога')).toThrow('«Облога міста» зараз не триває');
    for (const [outcome, type] of [
      ['перемога', 'storm_won'],
      ['поразка', 'storm_lost'],
      ['евакуйовано', 'storm_lost'],
    ] as const) {
      const p = thirdVictory();
      enterSiege(p);
      p.campaign.siege!.storm = { ...STORM, region: 'west' };
      completeStorm(p, outcome);
      expect(p.geo.log.at(-1)).toEqual({ type, region: 'west', minute: p.geo.minute });
    }
  });

  it('«Остання оборона»: без облоги, поза «триває» чи до хвилини відкриття — недоступна', () => {
    expect(lastStandOpen(createParty(1))).toBe(false);
    const p = thirdVictory();
    enterSiege(p);
    expect(lastStandOpen(p)).toBe(false);
    p.campaign.siege!.finaleReadyAt = p.geo.minute + 1;
    expect(lastStandOpen(p)).toBe(false);
    p.campaign.siege!.finaleReadyAt = p.geo.minute;
    expect(lastStandOpen(p)).toBe(true);
    p.campaign.status = 'поразка';
    expect(lastStandOpen(p)).toBe(false);
    expect(() => completeLastStand(p, 'перемога')).toThrow('«Остання оборона» зараз недоступна');
  });
});

describe('Т.451: копія сейва й сід штурму', () => {
  it('copySiege — усі поля явно, без зайвих і без порожніх ключів; вкладені — копії', () => {
    const full: SiegeState = {
      day: 20,
      stormDay: 29,
      assaults: 2,
      storm: { ...STORM },
      finaleReadyAt: 7,
      victoryDay: 29,
      score: { ...SCORE },
    };
    const copy = copySiege({ ...full, extra: 1 } as SiegeState);
    expect(copy).toEqual(full);
    expect(Object.keys(copy).sort()).toEqual(Object.keys(full).sort());
    expect(copy.storm).not.toBe(full.storm);
    expect(copy.storm!.pos).not.toBe(full.storm!.pos);
    expect(copy.score).not.toBe(full.score);
    expect(Object.keys(copySiege({ day: 1, stormDay: 1, assaults: 0 }))).toEqual(['day', 'stormDay', 'assaults']);
  });

  it('сід штурму — еталон main; район і клітинка — з відкритих районів, клітинка — різна за добами', () => {
    expect([siegeSeed(42, 1), siegeSeed(42, 2), siegeSeed(7, 1)]).toEqual(GOLDEN_SEEDS);
    const regions = createRegions();
    const cells = new Set<string>();
    for (let day = 1; day <= 30; day++) {
      const r = rollStorm(42, day, regions)!;
      expect(regionCells(r.region).some((c) => c.x === r.pos.x && c.y === r.pos.y)).toBe(true);
      cells.add(r.region + ':' + r.pos.x + ',' + r.pos.y);
    }
    expect(cells.size).toBeGreaterThan(20);
    for (const id of REGION_IDS) regions[id].out = true;
    expect(rollStorm(42, 1, regions)).toBeNull();
    expect(SIEGE_DAYS).toBe(10);
  });
});

const GOLDEN_SEEDS: number[] = [1123357763, 1140135382, 2572201686];
