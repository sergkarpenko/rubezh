// src/core/courier-p51-5.test.ts — п51.5 (Т.490, ADR-0291): бот партії в «Кур'єрі Розриву».
// Прапор тактики `courierHunt` (лише бот партії, ADR-0273: «Авто» гравця не змінюється): видимий кур'єр — ціль першою.
import { describe, expect, it } from 'vitest';
import { autoBattle, type BotTactics } from './ai-bot';
import { createGeoGame } from './geo';
import { INCIDENT_TYPES, type IncidentType } from './incidents';
import { createIncidentMission, makeSoldier, type Mission } from './mission';
import { CAMPAIGN_POLICY } from './party-bot';
import { REGION_IDS, type RegionId } from './regions';
import { objectiveOf } from './objective';

function mission(type: IncidentType, region: RegionId, seed: number): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const list = [{ id: 'incident' + seed, type, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }];
  const squad = Array.from({ length: 4 }, (_, i) => makeSoldier('s' + (i + 1), 'Боєць ' + (i + 1)));
  return createIncidentMission(geo, { list, nextId: seed + 1, day: 1 }, 'incident' + seed, { squad, threat: 30, preset: 'норма' });
}

// Бій, як у боті партії: без дозору («Кур'єр» не в incidentHold), розвідка, тактика політики з прапором чи без.
function fight(m: Mission, hunt: boolean): { outcome: string; log: string } {
  const tactics: BotTactics = { ...CAMPAIGN_POLICY.tactics, courierHunt: hunt };
  const r = autoBattle(m.state, undefined, CAMPAIGN_POLICY.evac, false, true, tactics);
  return { outcome: r.outcome, log: JSON.stringify(m.state.log) };
}

describe("п51.5: бот партії в «Кур'єрі Розриву»", () => {
  it('політика кампанії полює на кур’єра і не тримає позицію в «Кур’єрі»', () => {
    expect(CAMPAIGN_POLICY.tactics?.courierHunt).toBe(true);
    expect(CAMPAIGN_POLICY.incidentHold).not.toContain("кур'єр");
  });

  // Перемога «Кур'єра» — лише вбитий кур'єр (п51.2), тож рахуємо перемоги; сіди 1–12 на всіх районах (≈ 4 с).
  it('з courierHunt загін з політикою кампанії (4 солдати) убиває кур’єра частіше (4 райони × 12 сідів)', () => {
    let off = 0;
    let on = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 12; seed++) {
        if (fight(mission("кур'єр", region, seed), false).outcome === 'перемога') off++;
        if (fight(mission("кур'єр", region, seed), true).outcome === 'перемога') on++;
      }
    expect(on).toBeGreaterThan(off);
  }, 30_000);

  it('приклад: без прапора загін б’ється з охороною й кур’єр утікає, з прапором — кур’єра вбито', () => {
    const off = mission("кур'єр", 'east', 5);
    expect(fight(off, false).outcome).toBe('поразка');
    const k = off.state.units.find((u) => u.courier)!;
    expect(k.alive).toBe(true); // поразка — не загибель загону: кур'єр живий на клітинці розлому
    expect(objectiveOf(off.state, 'courier')?.zone.some((c) => c.x === k.pos.x && c.y === k.pos.y)).toBe(true);
    expect(fight(mission("кур'єр", 'east', 5), true).outcome).toBe('перемога');
  }, 30_000);

  it('поза «Кур’єром» прапор нічого не змінює — журнал бою той самий', () => {
    for (const type of INCIDENT_TYPES.filter((t) => t !== "кур'єр"))
      for (const region of REGION_IDS.slice(0, 2)) {
        const a = fight(mission(type, region, 3), false);
        const b = fight(mission(type, region, 3), true);
        expect(b).toEqual(a);
      }
  }, 30_000);
});
