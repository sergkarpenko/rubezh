// src/core/ritual-rush-t493.test.ts — Т.493 (ADR-0292): бот партії у фіналі «Зірвати ритуал».
// Прапор тактики `ritualRush` (лише бот партії, ADR-0273: «Авто» гравця не змінюється): з ворогом у полі зору боєць
// іде до незруйнованого кола; у «Диверсії» (`sabotage.ritual` немає) — бій як без прапора.
import { describe, expect, it } from 'vitest';
import { autoBattle, type BotTactics } from './ai-bot';
import { BETRAYAL_FINALE_TURNS } from './betrayal';
import { createGeoGame } from './geo';
import { createIncidentMission, createRitualMission, makeSoldier, type Mission } from './mission';
import { CAMPAIGN_POLICY } from './party-bot';
import { REGION_IDS, type RegionId } from './regions';

const squad = () => Array.from({ length: 4 }, (_, i) => makeSoldier('s' + (i + 1), 'Боєць ' + (i + 1)));

function ritual(region: RegionId, seed: number): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  return createRitualMission(geo, region, BETRAYAL_FINALE_TURNS, { squad: squad(), threat: 50, preset: 'норма' });
}

function sabotage(region: RegionId, seed: number): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const list = [{ id: 'incident' + seed, type: 'диверсія' as const, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }];
  return createIncidentMission(geo, { list, nextId: seed + 1, day: 1 }, 'incident' + seed, { squad: squad(), threat: 30, preset: 'норма' });
}

// Бій, як у боті партії фіналу: без дозору, розвідка, тактика політики з прапором чи без.
function fight(m: Mission, rush: boolean): { outcome: string; log: string } {
  const tactics: BotTactics = { ...CAMPAIGN_POLICY.tactics, ritualRush: rush };
  const r = autoBattle(m.state, undefined, CAMPAIGN_POLICY.evac, false, true, tactics);
  return { outcome: r.outcome, log: JSON.stringify(m.state.log) };
}

describe('Т.493: бот партії у фіналі «Зірвати ритуал»', () => {
  it('політика кампанії руйнує кола й під вогнем', () => {
    expect(CAMPAIGN_POLICY.tactics?.ritualRush).toBe(true);
  });

  // Перемога фіналу — усі кола зруйновано за ліміт ходів (п36.7), тож рахуємо перемоги; 4 райони × 8 сідів.
  it('з ritualRush загін (4 солдати) виграє фінал частіше, ніж без нього', () => {
    let off = 0;
    let on = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 8; seed++) {
        if (fight(ritual(region, seed), false).outcome === 'перемога') off++;
        if (fight(ritual(region, seed), true).outcome === 'перемога') on++;
      }
    expect(on).toBeGreaterThanOrEqual(off + 3); // виміряно 5 проти 0
  }, 60_000);

  it('у «Диверсії» прапор нічого не змінює — журнал бою той самий', () => {
    for (const region of REGION_IDS.slice(0, 2)) {
      const a = fight(sabotage(region, 3), false);
      const b = fight(sabotage(region, 3), true);
      expect(b).toEqual(a);
    }
  }, 30_000);
});
