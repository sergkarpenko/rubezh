// п40.5 (Т.404; ADR-0277 «Бот»): бот партії в «Облозі міста» — «Штурм району» і «Остання оборона»
// (partyBotStormStep / partyBotLastStandStep, опція `siege`). Поза мутаційним прогоном (ADR-0271), як party-bot-betrayal.test.ts.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from './combat';
import { geoDay } from './geo';
import { CAMPAIGN_POLICY, partyBotLastStandStep, partyBotStormStep, simulateParty } from './party-bot';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import { createStormMission } from './mission';
import { bonusEnemies } from './campaign';
import { canEnterSiege, enterSiege, rollStorm, siegeEnemies, type SiegeState } from './siege';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { objectiveOf, objectiveWaves } from './objective';

// стан бою кожного autoBattle — щоб звірити склад (на старті бою, до хвиль) і дозор
const battles = vi.hoisted(() => [] as { state: unknown; hold: unknown; aliens: number; squad: number }[]);
vi.mock('./ai-bot', async (orig) => {
  const m = await orig<typeof import('./ai-bot')>();
  return {
    ...m,
    autoBattle: (...args: Parameters<typeof m.autoBattle>) => {
      const st = args[0] as GameState;
      const units = st.units;
      battles.push({
        state: args[0],
        hold: args[3],
        aliens: units.filter((u) => u.side === 'alien').length,
        squad: units.filter((u) => u.side === 'player' && u.turret !== true && u.id !== objectiveOf(st, 'defense')?.id).length, // без генератора
      });
      return m.autoBattle(...args);
    },
  };
});
beforeEach(() => {
  battles.length = 0;
});

// Партія після третьої перемоги (сід 15, «легкий» — та сама, що в party-bot-betrayal.test.ts; до п59.2 — сід 2); копія — через сейв
// п70.3 (Т.668, Ткач і «Ретранслятор», ADR-0333): у сіду 7 шестеро, на фінали загону бракує; скан 1–16 «легкого» — фінали
// починаються в сідів 4 (одинадцятеро), 13, 14, 15 — сід 4
// #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): у сіду 4 шестеро, на фінали загону бракує — сід 15 (дванадцятеро)
let won = '';
beforeAll(() => {
  const p = createParty(15, 'легкий');
  const r = simulateParty(15, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: p });
  expect(r.outcome).toBe('перемога');
  won = serializeParty(p);
}, 120_000);

function inSiege(): Party {
  const p = deserializeParty(won);
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  expect(canEnterSiege(p.campaign)).toBe(true);
  enterSiege(p);
  return p;
}
const siege = (p: Party): SiegeState => p.campaign.siege as SiegeState;

describe('п40.5: бот партії в «Облозі міста»', () => {
  it('кроки штурму району й «Останньої оборони» — no-op поза облогою, без штурму і до 10-ї доби', () => {
    const fresh = createParty(1, 'норма');
    expect(partyBotStormStep(fresh, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotLastStandStep(fresh, CAMPAIGN_POLICY).fought).toBe(false);
    const p = inSiege();
    expect(siege(p).storm).toBeUndefined();
    expect(partyBotStormStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotLastStandStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(battles).toEqual([]);
  }, 30_000);

  it('«Штурм району»: «Оборона» в районі штурму без дозору, надбавка облоги у складі; наслідки — completeStorm', () => {
    const p = inSiege();
    p.campaign.preset = 'складний'; // Т.493 (ADR-0292): +1 кожні 2 доби — на «складному»
    const s = siege(p);
    p.geo.minute += 4 * 1440; // 5-та доба облоги: надбавка +2
    const roll = rollStorm(p.seed, s.day + 4, p.campaign.regions)!;
    s.storm = { ...roll, spawnedAt: p.geo.minute, expiresAt: p.geo.minute + INCIDENT_WINDOW_MINUTES };
    expect(siegeEnemies(p.campaign, geoDay(p.geo))).toBe(2);
    const missionless = partyBotStormStep(p, { ...CAMPAIGN_POLICY, missions: false });
    expect(missionless.fought).toBe(false);
    const q = serializeParty(p); // копія до бою — еталон складу
    const r = partyBotStormStep(p, CAMPAIGN_POLICY);
    expect(r.fought).toBe(true);
    expect(battles).toHaveLength(1);
    expect(battles[0].hold).toBe(false); // як інцидент «Оборона»: incidentHold політики — лише «Якір» і «Ескорт»
    const st = battles[0].state as GameState;
    expect(objectiveOf(st, 'defense')).toBeDefined();
    // аудит PR #774: склад на старті (до хвиль) — як той самий бій з надбавкою облоги (+2) і не як без неї
    expect(objectiveWaves(st).length).toBeGreaterThan(0);
    const ref = (extra: number): number => {
      const c = deserializeParty(q);
      const m = createStormMission(c.geo, roll.region, {
        squad: c.roster.soldiers.slice(0, battles[0].squad),
        threat: c.campaign.threat,
        preset: c.campaign.preset,
        ngEnemies: bonusEnemies(c) + extra,
      });
      return m.state.units.filter((u) => u.side === 'alien').length;
    };
    expect(battles[0].aliens).toBe(ref(2));
    expect(battles[0].aliens).toBeGreaterThan(ref(0));
    expect(s.storm).toBeUndefined();
    const last = p.geo.log.filter((e) => e.type === 'storm_won' || e.type === 'storm_lost');
    expect(last).toHaveLength(1);
    expect(last[0].type).toBe(r.outcome === 'перемога' ? 'storm_won' : 'storm_lost');
  }, 30_000);

  it('«Остання оборона»: спершу штурм бази; бій на мапі бази з турелями й хвилями; наслідки — completeLastStand', () => {
    const p = inSiege();
    const s = siege(p);
    s.finaleReadyAt = p.geo.minute;
    p.campaign.assaultPending = true;
    expect(partyBotLastStandStep(p, CAMPAIGN_POLICY).fought).toBe(false); // штурм бази — першим (completeLastStand кидає)
    delete p.campaign.assaultPending;
    const r = partyBotLastStandStep(p, CAMPAIGN_POLICY);
    expect(r.fought).toBe(true);
    expect(r.outcome).not.toBe('евакуйовано');
    expect(battles).toHaveLength(1);
    const st = battles[0].state as GameState;
    expect(objectiveOf(st, 'hold')).toBeDefined();
    expect(objectiveWaves(st)).toHaveLength(2);
    if (r.outcome === 'перемога') {
      expect(p.campaign.status).toBe('перемога');
      expect(s.victoryDay).toBe(geoDay(p.geo));
    } else expect(s.finaleReadyAt).toBeGreaterThan(p.geo.minute);
  }, 30_000);

  it('simulateParty з siege: після Аватара — штурми районів і «Остання оборона» до «Місто втримано», детерміновано', () => {
    const opts = { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, siege: true };
    const a = simulateParty(2, 'легкий', opts);
    expect(a.siegeDay).toBeDefined();
    expect(a.siegeDay).toBe(a.thirdVictoryDay);
    expect(a.stormsFought).toBeGreaterThanOrEqual(1);
    expect(a.stormsWon).toBeLessThanOrEqual(a.stormsFought);
    expect(a.lastStandAttempts).toBeGreaterThanOrEqual(1);
    if (a.outcome === 'перемога') expect(a.endDay - (a.siegeDay as number) + 1).toBeGreaterThanOrEqual(10);
    expect(JSON.stringify(simulateParty(2, 'легкий', opts))).toBe(JSON.stringify(a));
    // без опції siege — кінець партії на третій перемозі, як до п40.5
    const c = simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true });
    expect(c.siegeDay).toBeUndefined();
    expect([c.stormsFought, c.lastStandAttempts]).toEqual([0, 0]);
  }, 180_000);

  it('simulateParty з betrayal і siege: спершу «Зрада», після перемоги в ній — облога (ADR-0277 п. 1)', () => {
    const log: string[] = [];
    const r = simulateParty(2, 'легкий', {
      policy: CAMPAIGN_POLICY,
      incidents: true,
      second: true,
      third: true,
      betrayal: true,
      siege: true,
      onTick: (p) => log.push(...p.geo.log.slice(log.length).map((e) => e.type)),
    });
    expect(log).toContain('betrayal_victory');
    expect(r.siegeDay).toBeGreaterThan(r.thirdVictoryDay as number);
    expect(log.indexOf('siege_start')).toBeGreaterThan(log.indexOf('betrayal_victory'));
    expect(r.stormsFought).toBeGreaterThanOrEqual(1);
  }, 180_000);
});
