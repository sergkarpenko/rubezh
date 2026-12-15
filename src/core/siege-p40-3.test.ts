// src/core/siege-p40-3.test.ts — п40.3 (ADR-0277 п. 3, 6): бої «Облоги міста» — «Штурм району» (місія «Оборона» в районі
// штурму з надбавкою облоги) і «Остання оборона» (мапа бази, турелі, дві хвилі, тримати 8 ходів), siegeLatest.
import { describe, expect, it } from 'vitest';
import { campaignTick } from './campaign';
import { completeAssault, completeGate, createAssault, createLastStand } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import { completeBetrayalFinale, enterBetrayal } from './betrayal';
import { DEFENSE_TURNS, DEFENSE_WAVE, DEFENSE_WAVES_AFTER, INCIDENT_ALIENS, createStormMission, missionOutcome } from './mission';
import {
  LAST_STAND_TURNS,
  LAST_STAND_WAVES,
  completeLastStand,
  completeStorm,
  enterSiege,
  siegeDay,
  siegeEnemies,
  siegeLatest,
} from './siege';
import { geoDay } from './geo';
import { endTurn } from './combat';
import { REGION_IDS } from './regions';
import { readySoldiers } from './squad';
import { createParty, type Party } from './save';
import { objectiveOf, objectiveWaves } from './objective';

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
