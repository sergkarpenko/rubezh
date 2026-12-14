// src/core/siege.test.ts — п40.2 (ADR-0277): ядро «Облоги міста» — вхід, «Штурм району» щодоби замість інцидентів,
// надбавка ворогів, штурми бази 4-ї і 8-ї доби, «Остання оборона», перемога й поразка, «Зрада» до й після, сейв v8.
import { describe, expect, it } from 'vitest';
import { THREAT_MAX, campaignTick, threatDelta } from './campaign';
import { ASSAULT_ENEMIES, completeAssault, completeGate, createAssault } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, canHoldCity, completeFinale, completeSortie, enterHoldCity, enterThirdGoal } from './third-goal';
import { canStartNewGamePlus } from './new-game-plus';
import { canEnterBetrayal, completeBetrayalFinale, enterBetrayal } from './betrayal';
import {
  LAST_STAND_LOST,
  LAST_STAND_RETRY_MINUTES,
  SIEGE_DAYS,
  SIEGE_STORM_THREAT,
  SIEGE_STORM_TRUST,
  canEnterSiege,
  completeLastStand,
  completeStorm,
  enterSiege,
  lastStandOpen,
  siegeDay,
  siegeEnemies,
  siegeEnemyDays,
  SIEGE_ENEMY_DAYS,
  SIEGE_ENEMY_DAYS_HARD,
} from './siege';
import { geoDay } from './geo';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import { REGION_IDS, REGION_OF } from './regions';
import { readySoldiers } from './squad';
import { createParty, deserializeParty, serializeParty, type Party } from './save';

const DAY = 1440;
const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
const threatOf = (p: Party, type: string): number =>
  p.geo.log.reduce((s, e, i) => (e.type === type ? s + threatDelta(p.geo.log, i) : s), 0);
const count = (p: Party, type: string): number => p.geo.log.filter((e) => e.type === type).length;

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

function inSiege(seed = 42): Party {
  const p = thirdVictory(seed);
  enterSiege(p);
  p.campaign.threat = 10;
  return p;
}

// Наступна доба: «Штурм району» з'являється на її межі; штурм бази облоги — відбито одразу.
function nextDay(p: Party, defend = true): void {
  p.geo.minute = geoDay(p.geo) * DAY;
  tick(p);
  if (defend && p.campaign.assaultPending) completeAssault(p, 'перемога');
}

// До доби облоги n: кожен штурм району виграно (загроза не росте).
function toSiegeDay(p: Party, n: number): void {
  while (siegeDay(p.campaign.siege!, geoDay(p.geo)) < n) {
    nextDay(p);
    if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
  }
}

describe('п40.2: вхід в «Облогу міста» (ADR-0277 п. 1)', () => {
  it('лише після третьої перемоги, раз за партію і не після «Тримати місто»', () => {
    expect(canEnterSiege(createParty(42).campaign)).toBe(false);
    const held = thirdVictory();
    enterHoldCity(held);
    expect(canEnterSiege(held.campaign)).toBe(false);
    const p = thirdVictory();
    expect(canEnterSiege(p.campaign)).toBe(true);
    enterSiege(p);
    expect(p.campaign.status).toBe('триває');
    expect(p.campaign.siege).toEqual({ day: geoDay(p.geo), stormDay: geoDay(p.geo), assaults: 0 });
    expect(p.geo.log.at(-1)?.type).toBe('siege_start');
    expect(p.campaign.threatCursor).toBe(p.geo.log.length);
    expect(canEnterSiege(p.campaign)).toBe(false);
    expect(canEnterBetrayal(p.campaign)).toBe(false); // два режими разом не тривають
    expect(canHoldCity(p.campaign)).toBe(false);
    expect(() => enterSiege(p)).toThrow();
  });

  it('після перемоги в «Зраді» — доступна; поки «Зрада» триває — ні', () => {
    const p = thirdVictory();
    enterBetrayal(p);
    expect(canEnterSiege(p.campaign)).toBe(false);
    const b = p.campaign.betrayal!;
    b.suspects = [b.traitor];
    b.finaleReadyAt = 0;
    completeBetrayalFinale(p, 'перемога');
    expect(canEnterSiege(p.campaign)).toBe(true);
    enterSiege(p);
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
  });
});

describe('п40.2: «Штурм району» (ADR-0277 п. 3)', () => {
  it('щодоби в районі з вікном 12 годин, замість звичайних інцидентів', () => {
    const p = inSiege();
    for (let i = 0; i < 6; i++) {
      nextDay(p);
      const storm = p.campaign.siege?.storm;
      expect(storm).toBeDefined();
      expect(REGION_OF[storm!.pos.y][storm!.pos.x]).toBe(storm!.region);
      expect(storm!.expiresAt - storm!.spawnedAt).toBe(INCIDENT_WINDOW_MINUTES);
      completeStorm(p, 'перемога');
    }
    expect(count(p, 'storm_spawned')).toBe(6);
    expect(count(p, 'incident_spawned')).toBe(0);
    expect(p.campaign.incidents.list).toEqual([]);
    expect(p.campaign.incidents.day).toBe(geoDay(p.geo)); // доби минули без появи
    expect(threatOf(p, 'storm_won')).toBe(0);
  });

  it('пропущений чи програний — +10 загрози і −15 довіри району', () => {
    const p = inSiege();
    nextDay(p);
    const storm = p.campaign.siege!.storm!;
    const trust = p.campaign.regions[storm.region].trust;
    p.geo.minute = storm.expiresAt;
    tick(p);
    expect(p.campaign.siege?.storm).toBeUndefined();
    expect(threatOf(p, 'storm_missed')).toBe(SIEGE_STORM_THREAT);
    expect(p.campaign.threat).toBe(10 + SIEGE_STORM_THREAT);
    expect(p.campaign.regions[storm.region].trust).toBe(trust + SIEGE_STORM_TRUST);
    nextDay(p);
    const lost = p.campaign.siege!.storm!;
    const trust2 = p.campaign.regions[lost.region].trust;
    completeStorm(p, 'евакуйовано');
    tick(p);
    expect(threatOf(p, 'storm_lost')).toBe(SIEGE_STORM_THREAT);
    expect(p.campaign.regions[lost.region].trust).toBe(trust2 + SIEGE_STORM_TRUST);
    expect(() => completeStorm(p, 'перемога')).toThrow('«Штурму району» зараз немає');
  });

  it('усі райони вийшли — штурму району немає; без сіду — теж', () => {
    const p = inSiege();
    for (const id of REGION_IDS) p.campaign.regions[id].out = true;
    nextDay(p);
    expect(p.campaign.siege?.storm).toBeUndefined();
    const q = inSiege();
    q.geo.minute = geoDay(q.geo) * DAY;
    campaignTick({ geo: q.geo, roster: q.roster, econ: q.econ }, q.campaign);
    expect(q.campaign.siege?.storm).toBeUndefined();
    expect(q.campaign.siege?.stormDay).toBe(geoDay(q.geo));
  });

  it('район — за сідом і добою: той самий сід — ті самі штурми; geo.rng не витягається', () => {
    const regions = (seed: number): string[] => {
      const p = inSiege(seed);
      const rng = p.geo.rng;
      let calls = 0;
      p.geo.rng = () => (calls++, rng());
      toSiegeDay(p, 6);
      expect(calls).toBe(0);
      return p.geo.log.flatMap((e) => (e.type === 'storm_spawned' ? [e.region] : []));
    };
    expect(regions(7)).toEqual(regions(7));
    expect(new Set(Array.from({ length: 10 }, (_, s) => regions(s + 1)).flat()).size).toBe(4);
  });

  // Т.493 (ADR-0292): «легкий» і «норма» — кожні 3 доби, «складний» — кожні 2
  it('кожні 3 доби облоги +1 ворог (на «складному» — 2); у штурмі бази — теж', () => {
    const p = inSiege();
    const d0 = p.campaign.siege!.day;
    const days = [0, 1, 2, 3, 4, 9];
    for (const preset of ['легкий', 'норма'] as const) {
      p.campaign.preset = preset;
      expect(days.map((k) => siegeEnemies(p.campaign, d0 + k))).toEqual([0, 0, 0, 1, 1, 3]);
      expect(siegeEnemyDays(preset)).toBe(SIEGE_ENEMY_DAYS);
    }
    p.campaign.preset = 'складний';
    expect(days.map((k) => siegeEnemies(p.campaign, d0 + k))).toEqual([0, 0, 1, 1, 2, 4]);
    expect([SIEGE_ENEMY_DAYS, SIEGE_ENEMY_DAYS_HARD]).toEqual([3, 2]);
    toSiegeDay(p, 3);
    p.campaign.assaultPending = true;
    const squad = readySoldiers(p.roster).slice(0, 3);
    const aliens = createAssault(p, { squad }).state.units.filter((u) => u.side === 'alien');
    expect(aliens).toHaveLength(ASSAULT_ENEMIES + 1);
  });
});

describe('п40.2: штурми бази й «Остання оборона» (ADR-0277 п. 4–6)', () => {
  it('штурм бази на 4-ту і 8-му добу; поріг загрози, що вже чекає бою, — один бій', () => {
    const p = inSiege();
    toSiegeDay(p, 3);
    nextDay(p, false);
    expect(siegeDay(p.campaign.siege!, geoDay(p.geo))).toBe(4);
    expect(p.campaign.assaultPending).toBe(true);
    expect(p.geo.log.filter((e) => e.type === 'siege_assault')).toMatchObject([{ n: 1, merged: false }]);
    expect(p.campaign.assaults ?? 0).toBe(0); // порогу загрози не було — сейв однаково читається (аудит PR #757)
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
    completeAssault(p, 'перемога');
    toSiegeDay(p, 7);
    p.campaign.threat = 60; // поріг 60 — штурм тим самим тіком, що й 8-ма доба
    p.campaign.assaults = 0;
    nextDay(p, false);
    expect(p.geo.log.filter((e) => e.type === 'siege_assault').at(-1)).toMatchObject({ n: 2, merged: true });
    expect(count(p, 'base_assault')).toBe(1);
    completeAssault(p, 'перемога');
    tick(p);
    expect(p.campaign.assaultPending).toBe(false); // другого бою немає
    toSiegeDay(p, 9);
    expect(p.campaign.siege?.assaults).toBe(2);
  });

  it('«Остання оборона» — з 10-ї доби; поразка — +20 і повтор через добу; перемога — «Місто втримано»', () => {
    const p = inSiege();
    toSiegeDay(p, SIEGE_DAYS - 1);
    expect(lastStandOpen(p)).toBe(false);
    expect(() => completeLastStand(p, 'перемога')).toThrow();
    toSiegeDay(p, SIEGE_DAYS);
    expect(lastStandOpen(p)).toBe(true);
    p.campaign.assaultPending = true;
    expect(() => completeLastStand(p, 'перемога')).toThrow('Спершу — штурм бази');
    p.campaign.assaultPending = false;
    expect(count(p, 'last_stand_open')).toBe(1);
    completeLastStand(p, 'поразка');
    tick(p);
    expect(threatOf(p, 'last_stand_lost')).toBe(LAST_STAND_LOST);
    expect(lastStandOpen(p)).toBe(false);
    p.geo.minute += LAST_STAND_RETRY_MINUTES;
    tick(p);
    expect(lastStandOpen(p)).toBe(true);
    expect(count(p, 'last_stand_open')).toBe(1);
    completeLastStand(p, 'перемога');
    const s = p.campaign.siege!;
    expect(p.campaign.status).toBe('перемога');
    expect(s.score).toBeDefined();
    expect(s.victoryDay).toBe(geoDay(p.geo));
    expect(s.storm).toBeUndefined();
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'siege_victory', day: s.victoryDay, score: s.score!.total });
    expect(siegeEnemies(p.campaign, geoDay(p.geo))).toBe(0);
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
    const won = JSON.parse(json);
    won.state.campaign.siege.assaults = 1; // перемога без другого штурму бази — неможлива
    expect(() => deserializeParty(JSON.stringify(won))).toThrow('«Облога міста»');
  });

  it('після перемоги — «Нова гра+», «Тримати місто» і «Зрада», якщо її не було; облоги вдруге немає', () => {
    const p = inSiege();
    toSiegeDay(p, SIEGE_DAYS);
    completeLastStand(p, 'перемога');
    expect(canStartNewGamePlus(p.campaign)).toBe(true);
    expect(canHoldCity(p.campaign)).toBe(true);
    expect(canEnterSiege(p.campaign)).toBe(false);
    expect(canEnterBetrayal(p.campaign)).toBe(true);
    enterBetrayal(p);
    expect(p.campaign.status).toBe('триває');
    let json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
    const n = p.geo.log.length;
    nextDay(p);
    expect(p.geo.log.slice(n).some((e) => e.type === 'storm_spawned')).toBe(false); // облога скінчилась
    const held = inSiege();
    toSiegeDay(held, SIEGE_DAYS);
    completeLastStand(held, 'перемога');
    enterHoldCity(held);
    json = serializeParty(held);
    expect(serializeParty(deserializeParty(json))).toBe(json);
  });

  it('загроза 100 — поразка партії, як у кампанії', () => {
    const p = inSiege();
    nextDay(p);
    p.campaign.threat = THREAT_MAX - SIEGE_STORM_THREAT;
    p.geo.minute = p.campaign.siege!.storm!.expiresAt;
    tick(p);
    expect(p.campaign.status).toBe('поразка');
    expect(p.geo.log.at(-1)?.type).toBe('campaign_defeat');
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
  });
});

describe('п40.2: сейв v8', () => {
  it('save → load → save — ті самі дані; зіпсоване поле — throw', () => {
    const p = inSiege();
    toSiegeDay(p, 5);
    nextDay(p);
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
    const bad = (f: (s: Record<string, unknown>, c: Record<string, unknown>) => void): string => {
      const d = JSON.parse(json);
      f(d.state.campaign.siege, d.state.campaign);
      return JSON.stringify(d);
    };
    expect(() => deserializeParty(bad((s) => (s.day = 0)))).toThrow();
    expect(() => deserializeParty(bad((s) => (s.stormDay = (s.day as number) - 1)))).toThrow();
    expect(() => deserializeParty(bad((s) => (s.assaults = 2)))).toThrow(); // 8-ма доба ще не настала
    expect(() => deserializeParty(bad((s) => (s.finaleReadyAt = 0)))).toThrow(); // до 10-ї доби
    expect(() => deserializeParty(bad((s) => ((s.storm as { expiresAt: number }).expiresAt += 1)))).toThrow();
    expect(() => deserializeParty(bad((s) => (s.score = { total: 1 })))).toThrow();
    expect(() => deserializeParty(bad((_, c) => (c.status = 'перемога')))).toThrow(); // облога триває
    expect(() => deserializeParty(bad((_, c) => delete (c.third as Record<string, unknown>).victoryDay))).toThrow();
  });

  it('два режими разом не тривають: «Зрада» триває — облога в сейві не приймається', () => {
    const p = thirdVictory();
    enterBetrayal(p);
    const d = JSON.parse(serializeParty(p));
    expect(() => deserializeParty(JSON.stringify(d))).not.toThrow();
    const day = d.state.campaign.betrayal.day;
    d.state.campaign.siege = { day, stormDay: day, assaults: 0 };
    expect(() => deserializeParty(JSON.stringify(d))).toThrow('«Облога міста»');
  });
});
