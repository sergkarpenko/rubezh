// src/core/siege.test.ts
// Тести модуля (ADR-0299): злито з siege, siege-p40-3, siege-t451.

import { ASSAULT_ENEMIES, completeAssault, completeGate, createAssault, createLastStand } from './assault';
import { canEnterBetrayal, completeBetrayalFinale, enterBetrayal } from './betrayal';
import { THREAT_MAX, campaignTick, threatDelta } from './campaign';
import { endTurn } from './combat';
import { geoDay, type GeoEvent } from './geo';
import { INCIDENT_WINDOW_MINUTES, regionCells } from './incidents';
import { DEFENSE_TURNS, DEFENSE_WAVE, DEFENSE_WAVES_AFTER, INCIDENT_ALIENS, createStormMission, missionOutcome } from './mission';
import { canStartNewGamePlus } from './new-game-plus';
import { objectiveOf, objectiveWaves } from './objective';
import { REGION_IDS, REGION_OF, createRegions } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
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
  LAST_STAND_TURNS,
  LAST_STAND_WAVES,
  siegeLatest,
  copySiege,
  rollStorm,
  siegeActive,
  siegeAssaultTick,
  siegeSeed,
  siegeTick,
  validSiege,
  type SiegeState,
} from './siege';
import { readySoldiers } from './squad';
import { SORTIES, canHoldCity, completeFinale, completeSortie, enterHoldCity, enterThirdGoal } from './third-goal';
import { describe, expect, it } from 'vitest';

// src/core/siege.test.ts — п40.2 (ADR-0277): ядро «Облоги міста» — вхід, «Штурм району» щодоби замість інцидентів,
// надбавка ворогів, штурми бази 4-ї і 8-ї доби, «Остання оборона», перемога й поразка, «Зрада» до й після, сейв v8.
describe('siege: siege', () => {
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
});

// (колишній файл тесту) — п40.3 (ADR-0277 п. 3, 6): бої «Облоги міста» — «Штурм району» (місія «Оборона» в районі
// штурму з надбавкою облоги) і «Остання оборона» (мапа бази, турелі, дві хвилі, тримати 8 ходів), siegeLatest.
describe('siege: siege-p40-3', () => {
  const DAY = 1440;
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

  function nextDay(p: Party): void {
    p.geo.minute = geoDay(p.geo) * DAY;
    tick(p);
    if (p.campaign.assaultPending) completeAssault(p, 'перемога');
  }

  function toSiegeDay(p: Party, n: number): void {
    while (siegeDay(p.campaign.siege!, geoDay(p.geo)) < n) {
      nextDay(p);
      if (p.campaign.siege?.storm && siegeDay(p.campaign.siege, geoDay(p.geo)) < n) completeStorm(p, 'перемога');
    }
  }

  function inSiege(): Party {
    const p = thirdVictory();
    enterSiege(p);
    p.campaign.threat = 10;
    return p;
  }

  describe('п40.3: «Штурм району» — «Оборона» облоги (ADR-0277 п. 3)', () => {
    it('генератор, дві хвилі і DEFENSE_TURNS ходів у районі штурму; надбавка облоги — через ngEnemies', () => {
      const p = inSiege();
      p.campaign.preset = 'складний'; // Т.493 (ADR-0292): +1 кожні 2 доби — на «складному»
      toSiegeDay(p, 3);
      const storm = p.campaign.siege!.storm!;
      expect(storm).toBeDefined();
      const squad = readySoldiers(p.roster).slice(0, 3);
      const extra = siegeEnemies(p.campaign, geoDay(p.geo));
      expect(extra).toBe(1);
      const m = createStormMission(p.geo, storm.region, { squad, threat: p.campaign.threat, ngEnemies: extra });
      expect(m.briefing.op).toBe('штурм району');
      expect(m.briefing.incident).toBe('оборона');
      expect(m.briefing.region).toBe(storm.region);
      expect(objectiveOf(m.state, 'defense')?.turns).toBe(DEFENSE_TURNS);
      expect(objectiveWaves(m.state)).toHaveLength(DEFENSE_WAVES_AFTER.length);
      expect(objectiveWaves(m.state).every((w) => w.count === DEFENSE_WAVE)).toBe(true);
      expect(m.briefing.aliens).toBe(INCIDENT_ALIENS + extra);
      expect(missionOutcome(m.state)).toBe('триває');
    });
  });

  describe('п40.3: «Остання оборона» (ADR-0277 п. 6)', () => {
    function atFinale(): Party {
      const p = inSiege();
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      return p;
    }

    it('до 10-ї доби — throw; на 10-й — мапа бази з турелями, хвилі й тримати LAST_STAND_TURNS ходів', () => {
      const early = inSiege();
      toSiegeDay(early, 5);
      const squad0 = readySoldiers(early.roster).slice(0, 3);
      expect(() => createLastStand(early, { squad: squad0 })).toThrow();

      const p = atFinale();
      const squad = readySoldiers(p.roster).slice(0, 3);
      const m = createLastStand(p, { squad });
      expect(m.briefing.op).toBe('остання оборона');
      expect(objectiveOf(m.state, 'hold')?.turns).toBe(LAST_STAND_TURNS);
      expect(objectiveWaves(m.state)).toHaveLength(LAST_STAND_WAVES);
      expect(m.state.units.some((u) => u.turret === true)).toBe(true); // «Ключ брами» — турелі
      expect(m.state.evacZone).toBeUndefined(); // без евакуації
      // склад на старті — як у штурмі бази тієї ж доби
      p.campaign.assaultPending = true;
      const assault = createAssault(p, { squad: readySoldiers(p.roster).slice(0, 3) });
      expect(m.briefing.aliens).toBe(assault.state.units.filter((u) => u.side === 'alien').length);
    });

    it('перемога — минуло LAST_STAND_TURNS ходів, поки живий хоч хтось; поразка — ні бійців, ні турелей', () => {
      const p = atFinale();
      const m = createLastStand(p, { squad: readySoldiers(p.roster).slice(0, 3) });
      m.state.turn = LAST_STAND_TURNS + 1;
      expect(missionOutcome(m.state)).toBe('перемога');
      m.state.turn = 3;
      for (const u of m.state.units) if (u.side === 'player' && u.turret !== true) u.alive = false;
      expect(missionOutcome(m.state)).toBe('триває'); // турель ще стоїть
      for (const u of m.state.units) if (u.side === 'player') u.alive = false;
      expect(missionOutcome(m.state)).toBe('поразка');
    });

    it("хвилі не з'явились — перемоги до кінця ходів немає, навіть без ворогів на полі", () => {
      const p = atFinale();
      const m = createLastStand(p, { squad: readySoldiers(p.roster).slice(0, 3) });
      for (const u of m.state.units) if (u.side === 'alien') u.alive = false;
      expect(missionOutcome(m.state)).toBe('триває');
      for (const w of objectiveWaves(m.state)) w.done = true;
      expect(missionOutcome(m.state)).toBe('перемога');
    });
  });

  describe("п40.3: хвилі «Останньої оборони» з'являються на мапі бази (аудит PR #772)", () => {
    it.each([1, 2, 3, 42, 77])('сід %i: без дій — 2 ⚑, 4 вороги хвиль, перемога після LAST_STAND_TURNS ходів', (seed) => {
      const p = thirdVictory(seed);
      enterSiege(p);
      p.campaign.threat = 85;
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      if (p.campaign.assaultPending) completeAssault(p, 'перемога');
      const m = createLastStand(p, { squad: readySoldiers(p.roster).slice(0, 3) });
      while (missionOutcome(m.state) === 'триває' && m.state.turn <= LAST_STAND_TURNS) endTurn(m.state);
      expect(m.state.log.filter((e) => e.type === 'reinforce_warn')).toHaveLength(LAST_STAND_WAVES);
      expect(m.state.log.filter((e) => e.type === 'reinforce')).toHaveLength(LAST_STAND_WAVES * DEFENSE_WAVE);
      expect(objectiveWaves(m.state).every((w) => w.done)).toBe(true);
      expect(missionOutcome(m.state)).toBe('перемога');
    });
  });

  describe('п40.3: siegeLatest — облога останній режим партії', () => {
    it('облога — так; «Тримати місто» після облоги — ні; «Зрада» після облоги — ні, облога після «Зради» — так', () => {
      const p = inSiege();
      expect(siegeLatest(p.campaign)).toBe(true);
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      completeLastStand(p, 'перемога');
      expect(siegeLatest(p.campaign)).toBe(true);
      expect(siegeLatest({ ...p.campaign, third: { ...p.campaign.third!, holdDay: geoDay(p.geo) } })).toBe(false);
      p.geo.minute += DAY;
      enterBetrayal(p);
      expect(siegeLatest(p.campaign)).toBe(false);

      const q = thirdVictory();
      enterBetrayal(q);
      q.campaign.betrayal!.finaleReadyAt = q.geo.minute;
      q.campaign.betrayal!.suspects = [q.campaign.betrayal!.traitor];
      completeBetrayalFinale(q, 'перемога');
      q.geo.minute += DAY;
      enterSiege(q);
      expect(siegeLatest(q.campaign)).toBe(true);
    });
  });
});

// (колишній файл тесту) — Т.451 (п46.3, ADR-0286): живі мутанти siege.ts (прогін п46.1 — 79,1 %).
// validSiege — по одній зіпсованій ознаці на прямо зібраному стані (облога триває / місто втримано); межі предикатів
// режиму; тік, штурм бази, «Остання оборона» поза облогою; явна копія сейва; еталон сіду штурму.
describe('siege: siege-t451', () => {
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
});
