// src/core/betrayal.test.ts — п36.6 (ADR-0270): ядро «Зради в місті» — вхід, зрадник за сідом, «Обряд» і сліди,
// ритуал, звинувачення, фінал, «Тримати місто» й «Нова гра+» після четвертої перемоги, сейв v8 і детермінізм.
import { describe, expect, it } from 'vitest';
import { campaignTick, threatDelta } from './campaign';
import { completeGate } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, canHoldCity, completeFinale, completeSortie, enterHoldCity, enterThirdGoal } from './third-goal';
import { canStartNewGamePlus } from './new-game-plus';
import {
  ACCUSE_THREAT,
  BETRAYAL_FINALE_LOST,
  BETRAYAL_RETRY_MINUTES,
  RITE_THREAT,
  RITUAL_THREAT,
  accuse,
  betrayalFinaleOpen,
  canEnterBetrayal,
  completeBetrayalFinale,
  completeRite,
  enterBetrayal,
} from './betrayal';
import { geoDay } from './geo';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import { REGION_IDS, REGION_OF } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';

const DAY = 1440;
const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
const threatOf = (p: Party, type: string): number =>
  p.geo.log.reduce((s, e, i) => (e.type === type ? s + threatDelta(p.geo.log, i) : s), 0);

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

function inBetrayal(seed = 42): Party {
  const p = thirdVictory(seed);
  enterBetrayal(p);
  p.campaign.threat = 10;
  return p;
}

// Наступна доба: «Обряд» з'являється на її межі.
function nextDay(p: Party): void {
  p.geo.minute = geoDay(p.geo) * DAY;
  tick(p);
}

describe('п36.6: вхід у «Зраду в місті» (ADR-0270 п. 1–2)', () => {
  it('лише після третьої перемоги, раз за партію і не після «Тримати місто»', () => {
    expect(canEnterBetrayal(createParty(42).campaign)).toBe(false);
    const held = thirdVictory();
    enterHoldCity(held);
    expect(canEnterBetrayal(held.campaign)).toBe(false);
    const p = thirdVictory();
    expect(canEnterBetrayal(p.campaign)).toBe(true);
    enterBetrayal(p);
    expect(p.campaign.status).toBe('триває');
    expect(p.campaign.betrayal?.suspects).toEqual([...REGION_IDS]);
    expect(p.geo.log.at(-1)?.type).toBe('betrayal_start');
    expect(canEnterBetrayal(p.campaign)).toBe(false);
    expect(() => enterBetrayal(p)).toThrow();
  });

  it('зрадник — за сідом і добою входу: той самий сід — той самий, різні сіди дають усіх чотирьох', () => {
    expect(inBetrayal(7).campaign.betrayal?.traitor).toBe(inBetrayal(7).campaign.betrayal?.traitor);
    const seen = new Set(Array.from({ length: 40 }, (_, s) => inBetrayal(s + 1).campaign.betrayal?.traitor));
    expect(seen.size).toBe(4);
  });
});

describe('п36.6: «Обряд», сліди й ритуал (ADR-0270 п. 3–4)', () => {
  it('«Обряд» щодоби в районі з вікном 12 годин; пропущений — +5 загрози', () => {
    const p = inBetrayal();
    nextDay(p);
    const rite = p.campaign.betrayal?.rite;
    expect(rite).toBeDefined();
    expect(REGION_OF[rite!.pos.y][rite!.pos.x]).toBe(rite!.region);
    expect(rite!.expiresAt - rite!.spawnedAt).toBe(INCIDENT_WINDOW_MINUTES);
    p.geo.minute = rite!.expiresAt;
    tick(p);
    expect(p.campaign.betrayal?.rite).toBeUndefined();
    expect(threatOf(p, 'rite_missed')).toBe(RITE_THREAT);
  });

  it('програний «Обряд» — +5 і без сліду; виграний — слід, невинного знято, картка звинувачення', () => {
    const p = inBetrayal();
    nextDay(p);
    completeRite(p, 'поразка');
    expect(threatOf(p, 'rite_lost')).toBe(RITE_THREAT);
    nextDay(p);
    const b = p.campaign.betrayal!;
    const region = b.rite!.region;
    completeRite(p, 'перемога');
    expect(b.clues).toBe(1);
    expect(b.suspects).toHaveLength(3);
    expect(b.suspects).toContain(b.traitor);
    if (region !== b.traitor) expect(b.suspects).not.toContain(region);
    expect(b.accuse).toBe(true);
  });

  it('ритуал кожні 2 доби +5, поки зрадника не викрито', () => {
    const p = inBetrayal();
    for (let i = 0; i < 4; i++) nextDay(p);
    expect(threatOf(p, 'betrayal_ritual')).toBe(2 * RITUAL_THREAT);
  });

  it('три сліди — зрадника викрито і так, ритуалів і «Обрядів» більше немає', () => {
    const p = inBetrayal();
    const b = p.campaign.betrayal!;
    for (let i = 0; i < 3; i++) {
      nextDay(p);
      completeRite(p, 'перемога');
      if (b.accuse) accuse(p, null);
    }
    expect(b.suspects).toEqual([b.traitor]);
    expect(betrayalFinaleOpen(p)).toBe(true);
    const rituals = threatOf(p, 'betrayal_ritual');
    for (let i = 0; i < 4; i++) nextDay(p);
    expect(threatOf(p, 'betrayal_ritual')).toBe(rituals);
    expect(b.rite).toBeUndefined();
  });
});

describe('п36.6: звинувачення (ADR-0270 п. 5)', () => {
  function afterClue(): Party {
    const p = inBetrayal();
    nextDay(p);
    completeRite(p, 'перемога');
    return p;
  }

  it('влучне — одразу фінал; без сліду звинувачувати не можна', () => {
    const p = afterClue();
    const b = p.campaign.betrayal!;
    accuse(p, b.traitor);
    expect(b.suspects).toEqual([b.traitor]);
    expect(betrayalFinaleOpen(p)).toBe(true);
    expect(() => accuse(p, b.traitor)).toThrow();
  });

  it('хибне — довіра району −20, загроза +10, голову знято з підозри', () => {
    const p = afterClue();
    const b = p.campaign.betrayal!;
    const wrong = b.suspects.find((id) => id !== b.traitor)!;
    const trust = p.campaign.regions[wrong].trust;
    accuse(p, wrong);
    tick(p);
    expect(b.suspects).not.toContain(wrong);
    expect(p.campaign.regions[wrong].trust).toBe(Math.max(0, trust - 20));
    expect(threatOf(p, 'betrayal_accused')).toBe(ACCUSE_THREAT);
    expect(betrayalFinaleOpen(p)).toBe(false);
  });
});

describe('п36.6: фінал «Зірвати ритуал» і після нього (ADR-0270 п. 6)', () => {
  function exposed(): Party {
    const p = inBetrayal();
    nextDay(p);
    completeRite(p, 'перемога');
    accuse(p, p.campaign.betrayal!.traitor);
    return p;
  }

  it('поразка — +20 і повтор через добу; перемога — четвертий рядок рахунку, далі «Нова гра+» і «Тримати місто»', () => {
    const p = exposed();
    completeBetrayalFinale(p, 'поразка');
    expect(threatOf(p, 'betrayal_finale_lost')).toBe(BETRAYAL_FINALE_LOST);
    expect(betrayalFinaleOpen(p)).toBe(false);
    p.geo.minute += BETRAYAL_RETRY_MINUTES;
    completeBetrayalFinale(p, 'перемога');
    expect(p.campaign.status).toBe('перемога');
    expect(p.campaign.betrayal?.score).toBeDefined();
    expect(p.geo.log.at(-1)?.type).toBe('betrayal_victory');
    expect(canEnterBetrayal(p.campaign)).toBe(false);
    expect(canStartNewGamePlus(p.campaign)).toBe(true);
    expect(canHoldCity(p.campaign)).toBe(true);
    enterHoldCity(p);
    expect(deserializeParty(serializeParty(p)).campaign.betrayal?.score).toEqual(p.campaign.betrayal?.score);
  });
});

describe('п36.6: аудит — крайні випадки', () => {
  const same = (p: Party): void => {
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
  };

  it('«Обряд» у районі зрадника знімає першого невинного; хибне звинувачення до одного підозрюваного — викрито', () => {
    const p = inBetrayal();
    const b = p.campaign.betrayal!;
    nextDay(p);
    b.rite!.region = b.traitor;
    completeRite(p, 'перемога');
    expect(b.suspects).not.toContain(REGION_IDS.find((id) => id !== b.traitor));
    same(p); // чекає звинувачення
    accuse(p, null);
    nextDay(p);
    completeRite(p, 'перемога');
    accuse(
      p,
      b.suspects.find((id) => id !== b.traitor)!
    );
    expect(b.suspects).toEqual([b.traitor]);
    expect(betrayalFinaleOpen(p)).toBe(true);
    same(p); // викрито, фінал чекає
    completeBetrayalFinale(p, 'поразка');
    same(p); // повтор фіналу
  });

  it('загроза 100 під час «Зради» — поразка, далі тік нічого не робить; сейв читається', () => {
    const p = inBetrayal();
    p.campaign.threat = 99;
    for (let i = 0; i < 2; i++) nextDay(p);
    expect(p.campaign.status).toBe('поразка');
    const n = p.geo.log.length;
    nextDay(p);
    expect(p.geo.log.length).toBe(n);
    same(p);
  });
});

describe('п36.6: сейв v8 і детермінізм', () => {
  it('save → load → save — ті самі дані; зіпсоване поле — throw', () => {
    const p = inBetrayal();
    nextDay(p);
    const json = serializeParty(p);
    expect(serializeParty(deserializeParty(json))).toBe(json);
    const bad = (f: (b: Record<string, unknown>) => void): string => {
      const d = JSON.parse(json);
      f(d.state.campaign.betrayal);
      return JSON.stringify(d);
    };
    expect(() => deserializeParty(bad((b) => (b.traitor = 'moon')))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.suspects = ['north'].filter((x) => x !== b.traitor))))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.clues = 9)))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.ritualDay = (b.day as number) + 1)))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.score = { total: 1 })))).toThrow();
    expect(() => deserializeParty(bad((b) => ((b.rite as { expiresAt: number }).expiresAt += 1)))).toThrow();
    expect(() => deserializeParty(bad((b) => ((b.rite as { region: string }).region = 'moon')))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.accuse = 1)))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.finaleReadyAt = 0)))).toThrow();
    expect(() => deserializeParty(bad((b) => (b.suspects = [b.traitor])))).toThrow(); // викрито — без «Обряду» і з фіналом
    expect(() => deserializeParty(bad((b) => (b.clues = 1)))).toThrow(); // слід без знятого підозрюваного
    const d = JSON.parse(json);
    d.state.campaign.defeatDay = d.state.campaign.betrayal.day - 1;
    expect(() => deserializeParty(JSON.stringify(d))).toThrow();
  });

  it('недоступні дії — throw; без сіду «Обрядів» немає; усі райони вийшли — теж', () => {
    const p = inBetrayal();
    expect(() => completeRite(p, 'перемога')).toThrow();
    expect(() => accuse(p, null)).toThrow();
    expect(() => completeBetrayalFinale(p, 'перемога')).toThrow();
    nextDay(p);
    completeRite(p, 'перемога');
    const b = p.campaign.betrayal!;
    expect(() =>
      accuse(
        p,
        REGION_IDS.find((id) => !b.suspects.includes(id))!
      )
    ).toThrow();
    accuse(p, null);
    expect(b.accuse).toBeUndefined();
    p.geo.minute = geoDay(p.geo) * DAY;
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    expect(b.rite).toBeUndefined();
    for (const id of REGION_IDS) p.campaign.regions[id].out = true;
    nextDay(p);
    expect(b.rite).toBeUndefined();
    const won = thirdVictory();
    expect(() => completeRite(won, 'перемога')).toThrow();
  });

  it('ті самі дії — той самий журнал', () => {
    const run = (): string => {
      const p = inBetrayal(9);
      for (let i = 0; i < 5; i++) {
        nextDay(p);
        if (p.campaign.betrayal?.rite) completeRite(p, i % 2 ? 'перемога' : 'поразка');
        if (p.campaign.betrayal?.accuse) accuse(p, null);
      }
      return JSON.stringify(p.geo.log);
    };
    expect(run()).toBe(run());
  });
});
