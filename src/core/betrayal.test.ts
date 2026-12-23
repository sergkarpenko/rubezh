// src/core/betrayal.test.ts
// Тести модуля (ADR-0299): злито з betrayal, betrayal-p36-7, betrayal-t450.

import { completeGate } from './assault';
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
  BETRAYAL_FINALE_TURNS,
  RITUAL_CIRCLES,
  BETRAYAL_CLUES,
  BETRAYAL_FINALE_TURNS_EASY,
  betrayalFinaleLost,
  betrayalFinaleTurns,
  betrayalSeed,
  betrayalTick,
  copyBetrayal,
  rollRite,
  validBetrayal,
  validRite,
} from './betrayal';
import { campaignTick, threatDelta, THREAT_PER_DAY, type DifficultyPreset } from './campaign';
import { endTurn, plantBlock, plantCharge } from './combat';
import { CULT_BEASTS, ENEMY_KINDS, cultMix } from './enemies';
import { geoDay, type GeoEvent } from './geo';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import {
  INCIDENT_ALIENS,
  RITUAL_EXTRA,
  createRiteMission,
  createRitualMission,
  missionOutcome,
  ritualEnemies,
  sabotageCharges,
} from './mission';
import { canStartNewGamePlus } from './new-game-plus';
import { objectiveOf } from './objective';
import { REGION_IDS, REGION_OF, type RegionId } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { botStoryStep, chooseStory, currentStory, storyChoices, storyTick } from './story';
import { SORTIES, canHoldCity, completeFinale, completeSortie, enterHoldCity, enterThirdGoal } from './third-goal';
import { describe, expect, it } from 'vitest';

// src/core/betrayal.test.ts — п36.6 (ADR-0270): ядро «Зради в місті» — вхід, зрадник за сідом, «Обряд» і сліди,
// ритуал, звинувачення, фінал, «Тримати місто» й «Нова гра+» після четвертої перемоги, сейв v8 і детермінізм.
describe('betrayal: betrayal', () => {
  const DAY = 1440;
  const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
  const threatOf = (p: Party, type: string): number =>
    p.geo.log.reduce((s, e, i) => (e.type === type ? s + threatDelta(p.geo.log, i) : s), 0);

  function thirdVictory(seed = 42, preset?: DifficultyPreset): Party {
    const p = createParty(seed, preset);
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

  function inBetrayal(seed = 42, preset?: DifficultyPreset): Party {
    const p = thirdVictory(seed, preset);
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
    function exposed(preset?: DifficultyPreset): Party {
      const p = inBetrayal(42, preset);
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

    // Т.677 (ADR-0335 п. 9), п73.5 (Т.696, ADR-0343): «складний» — +15, «легкий» і «норма» — +20
    it.each([
      ['легкий', 20],
      ['норма', 20],
      ['складний', 15],
    ] as const)('програно чи покинуто: «%s» — +%i загрози', (preset, th) => {
      expect(betrayalFinaleLost(preset)).toBe(th);
      for (const outcome of ['поразка', 'евакуйовано'] as const) {
        const p = exposed(preset);
        tick(p);
        const before = p.campaign.threat;
        completeBetrayalFinale(p, outcome);
        // число несе лише подія «складного»; на решті журнал — той самий, що до Т.677
        expect(p.geo.log.at(-1)).toEqual({
          type: 'betrayal_finale_lost',
          ...(preset === 'складний' ? { threat: 15 } : {}),
          minute: p.geo.minute,
        });
        tick(p);
        expect(p.campaign.threat - before).toBe(th);
        const back = deserializeParty(serializeParty(p));
        expect(back.geo.log).toEqual(p.geo.log);
        tick(back);
        expect(back.campaign.threat).toBe(p.campaign.threat);
      }
    });

    it('«Нова гра+»: множник щабля — і на +15 «складного»', () => {
      const p = exposed('складний');
      tick(p);
      p.campaign.ngPlus = 1;
      const before = p.campaign.threat;
      completeBetrayalFinale(p, 'поразка');
      tick(p);
      expect(p.campaign.threat - before).toBe(16);
    });

    // Т.677 (EARS 7): сейв v1.6.0 «складного» — програний фінал записано без числа, він і лишається +20
    it('старий сейв «складного»: врахована поразка загрози не міняє, ще не врахована — +20; нова — +15', () => {
      const p = exposed('складний');
      tick(p);
      const lose = (): void => void p.geo.log.push({ type: 'betrayal_finale_lost', minute: p.geo.minute });
      lose();
      tick(p); // враховано ще старою версією
      const counted = deserializeParty(serializeParty(p));
      tick(counted);
      expect(counted.campaign.threat).toBe(p.campaign.threat);
      lose(); // сейв одразу після бою, до тіку
      const pending = deserializeParty(serializeParty(p));
      tick(pending);
      expect(pending.campaign.threat - p.campaign.threat).toBe(20);
      expect(pending.geo.log.filter((e) => e.type === 'betrayal_finale_lost')).toEqual([
        { type: 'betrayal_finale_lost', minute: p.geo.minute },
        { type: 'betrayal_finale_lost', minute: p.geo.minute },
      ]); // завантаження не дописує числа в старі записи
      completeBetrayalFinale(pending, 'поразка');
      const before = pending.campaign.threat;
      tick(pending);
      expect(pending.campaign.threat - before).toBe(15);
    });

    // п73.5 (Т.696, ADR-0343, EARS 3): сейв «складного» v1.7.0–v1.8.0 — у події записано +10, нове число її не міняє
    it('старий сейв «складного» з подією «+10», ще не врахованою: загроза — рівно +10, запис той самий', () => {
      const p = exposed('складний');
      tick(p);
      const lost = { type: 'betrayal_finale_lost', threat: 10, minute: p.geo.minute } as const;
      p.geo.log.push({ ...lost });
      const pending = deserializeParty(serializeParty(p));
      tick(pending);
      expect(pending.campaign.threat - p.campaign.threat).toBe(10);
      expect(pending.geo.log.filter((e) => e.type === 'betrayal_finale_lost')).toEqual([lost]);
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
});

// (колишній файл тесту) — п36.7 (ADR-0270): «Зрада в місті» гравцеві в ядрі — місії «Обряду» й фіналу
// «Зірвати ритуал», ворог «Культист», картки сліду й звинувачення (сюжет), сейв черги з карткою сліду.
describe('betrayal: betrayal-p36-7', () => {
  const DAY = 1440;
  const tick = (p: Party): void => {
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    storyTick(p, p.story);
  };

  function inBetrayal(seed = 42): Party {
    const p = createParty(seed);
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    p.geo.minute = 9000;
    completeFinale(p, 'перемога', 5);
    enterBetrayal(p);
    p.campaign.threat = 10;
    p.story.queue = [];
    storyTick(p, p.story);
    return p;
  }

  // Інші картки, що встигли прийти за добу (покровитель, пороги), — геть: перевіряємо лише картки «Зради»
  const BETRAYAL_CARDS = ['betrayal', 'betrayal-clue', 'accuse-wrong', 'betrayal-exposed', 'betrayal-finale-lost', 'victory-4'];
  function onlyBetrayal(p: Party): void {
    p.story.queue = p.story.queue.filter((e) => BETRAYAL_CARDS.includes(e.card));
  }

  function withRite(p: Party): void {
    while (p.campaign.betrayal!.rite === undefined) {
      p.geo.minute = geoDay(p.geo) * DAY;
      tick(p);
    }
  }

  describe('п36.7: ворог «Культист» і склад культу (ADR-0270 п. 3, 7)', () => {
    it('культист — стрілець здалеку, поза складом за загрозою; склад — культисти навпереміну з істотами', () => {
      expect(ENEMY_KINDS.cultist.weapon.range).toBeGreaterThan(1);
      expect(ENEMY_KINDS.cultist.fromThreat).toBe(Infinity);
      for (let seed = 1; seed < 40; seed++) {
        const mix = cultMix(5, seed);
        expect(mix.filter((_, i) => i % 2 === 0).every((k) => k === 'cultist')).toBe(true);
        expect(mix.filter((_, i) => i % 2 === 1).every((k) => CULT_BEASTS.includes(k))).toBe(true);
        expect(mix.filter((k) => k === 'caster').length).toBeLessThanOrEqual(1);
        expect(mix).toEqual(cultMix(5, seed)); // детермінізм
      }
    });
  });

  describe('п36.7: місії «Обряду» й фіналу (ADR-0270 п. 3, 6)', () => {
    it('«Обряд» — бій культу в районі обряду; зачистка — перемога', () => {
      const p = inBetrayal();
      withRite(p);
      const region = p.campaign.betrayal!.rite!.region;
      const m = createRiteMission(p.geo, region);
      expect(m.briefing.op).toBe('обряд');
      expect(m.briefing.region).toBe(region);
      const foes = m.state.units.filter((u) => u.side === 'alien');
      expect(foes[0].kind).toBe('cultist');
      expect(foes.every((u) => u.kind === 'cultist' || CULT_BEASTS.includes(u.kind!))).toBe(true);
      for (const u of foes) u.alive = false;
      expect(missionOutcome(m.state)).toBe('перемога');
    });

    it('фінал: три кола, без евакуації; руйнування кіл — перемога, без відліку вибуху', () => {
      const m = createRitualMission(createParty(3).geo, 'east', BETRAYAL_FINALE_TURNS);
      const s = objectiveOf(m.state, 'sabotage')!;
      expect(m.briefing.op).toBe('ритуал');
      expect(s.charges).toHaveLength(RITUAL_CIRCLES);
      expect(s.charges).toEqual(sabotageCharges());
      expect(m.state.evacZone).toBeUndefined();
      const u = m.state.units.find((x) => x.side === 'player')!;
      for (let i = 0; i < RITUAL_CIRCLES; i++) {
        expect(missionOutcome(m.state)).toBe('триває');
        u.pos = { ...s.charges[i] };
        u.ap = u.maxAp;
        expect(plantBlock(m.state, u)).toBeNull();
        plantCharge(m.state, u.id);
      }
      expect(s.blastTurn).toBeUndefined();
      expect(m.state.log.filter((e) => e.type === 'charge_planted').every((e) => e.type === 'charge_planted' && e.ritual)).toBe(true);
      expect(missionOutcome(m.state)).toBe('перемога');
    });

    // п37.5 (Т.382; рішення власника «Пакет · схвалюю»): +1 культист у фіналі на «нормі» й «складному»
    it('фінал: культистів INCIDENT_ALIENS + RITUAL_EXTRA за пресетом (0 / 1 / 2; Т.493), без пресета — без надбавки; детерміновано', () => {
      expect(RITUAL_EXTRA).toEqual({ легкий: 0, норма: 1, складний: 2 });
      expect([ritualEnemies(), ritualEnemies('легкий'), ritualEnemies('норма'), ritualEnemies('складний')]).toEqual([
        INCIDENT_ALIENS,
        INCIDENT_ALIENS,
        INCIDENT_ALIENS + 1,
        INCIDENT_ALIENS + 2,
      ]);
      const geo = createParty(3).geo;
      const foes = (preset?: 'легкий' | 'норма' | 'складний') =>
        createRitualMission(geo, 'east', BETRAYAL_FINALE_TURNS, { preset }).state.units.filter((u) => u.side === 'alien');
      expect(foes('легкий').map((u) => [u.id, u.kind, u.pos])).toEqual(foes().map((u) => [u.id, u.kind, u.pos]));
      expect(foes('норма')).toHaveLength(foes().length + 1);
      expect(foes('складний')).toHaveLength(foes().length + 2);
      expect(JSON.stringify(foes('складний'))).toBe(JSON.stringify(foes('складний')));
    });

    it('фінал: понад ліміт ходів загону чи загін загинув — поразка', () => {
      const m = createRitualMission(createParty(3).geo, 'east', BETRAYAL_FINALE_TURNS);
      for (let t = 1; t <= BETRAYAL_FINALE_TURNS; t++) {
        expect(missionOutcome(m.state)).toBe('триває');
        endTurn(m.state);
        endTurn(m.state);
      }
      expect(missionOutcome(m.state)).toBe('поразка');
      const d = createRitualMission(createParty(3).geo, 'east', BETRAYAL_FINALE_TURNS);
      for (const u of d.state.units) if (u.side === 'player') u.alive = false;
      expect(missionOutcome(d.state)).toBe('поразка');
    });
  });

  describe('п36.7: картки сліду й звинувачення (ADR-0270 п. 5)', () => {
    it('вхід — картка «betrayal»; слід — картка з вибором «Чекати слідів» і підозрюваними', () => {
      const p = createParty(42);
      expect(p.story.seen).not.toContain('betrayal');
      const q = inBetrayal();
      expect(q.story.seen).toContain('betrayal');
      q.story.queue = [];
      withRite(q);
      completeRite(q, 'перемога');
      tick(q);
      onlyBetrayal(q);
      const head = currentStory(q.story)!;
      expect(head.card).toBe('betrayal-clue');
      expect(head.regions).toEqual(q.campaign.betrayal!.suspects);
      const options = storyChoices(q.story)!;
      expect(options[0]).toEqual({ accuse: null });
      expect(options.slice(1).map((o) => o.accuse)).toEqual(q.campaign.betrayal!.suspects);
      // сейв з карткою сліду в черзі — той самий стан
      const back = deserializeParty(serializeParty(q));
      expect(back.story).toEqual(q.story);
      // «Чекати слідів» — картку знято, звинувачення немає
      chooseStory(q, q.story, 0);
      expect(q.campaign.betrayal!.accuse).toBeUndefined();
      expect(q.geo.log.some((e) => e.type === 'betrayal_accused')).toBe(false);
    });

    it('хибне звинувачення — картка звинуваченого; влучне — картка викриття', () => {
      const q = inBetrayal();
      q.story.queue = [];
      withRite(q);
      completeRite(q, 'перемога');
      tick(q);
      onlyBetrayal(q);
      const b = q.campaign.betrayal!;
      const wrong = b.suspects.find((id) => id !== b.traitor)!;
      chooseStory(q, q.story, 1 + b.suspects.indexOf(wrong));
      tick(q);
      onlyBetrayal(q);
      expect(q.story.queue[0]).toEqual({ card: 'accuse-wrong', regions: [wrong] });
      q.story.queue = [];
      withRite(q);
      completeRite(q, 'перемога');
      tick(q);
      onlyBetrayal(q);
      if (q.campaign.betrayal!.accuse) {
        chooseStory(q, q.story, 1 + q.campaign.betrayal!.suspects.indexOf(q.campaign.betrayal!.traitor));
        tick(q);
        onlyBetrayal(q);
      }
      expect(q.story.seen).toContain('betrayal-exposed');
      expect(q.story.queue.some((e) => e.card === 'betrayal-exposed')).toBe(true);
    });

    it('бот на картці сліду чекає слідів', () => {
      const q = inBetrayal();
      q.story.queue = [];
      withRite(q);
      completeRite(q, 'перемога');
      tick(q);
      onlyBetrayal(q);
      botStoryStep(q, q.story);
      expect(q.geo.log.some((e) => e.type === 'betrayal_accused')).toBe(false);
      expect(q.story.queue).toEqual([]);
    });
  });
});

// (колишній файл тесту) — Т.450 (п46.2, ADR-0286): живі мутанти betrayal.ts (прогін п46.1 — 72,3 %).
// Перевірка сейва «Зради» (validBetrayal, validRite) — по одній зіпсованій ознаці на справжньому стані; межі доступності
// дій; копія сейва; сід зрадника й «Обряду» — еталон (ADR-0003).
describe('betrayal: betrayal-t450', () => {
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

  function inBetrayal(seed = 42): Party {
    const p = thirdVictory(seed);
    enterBetrayal(p);
    p.campaign.threat = 10;
    return p;
  }

  function nextDay(p: Party): void {
    p.geo.minute = geoDay(p.geo) * DAY;
    tick(p);
  }

  // Стан з «Обрядом» (триває) і стан викриття (фінал відкритий) — справжні, з ядра.
  function withRite(): Party {
    const p = inBetrayal();
    nextDay(p);
    expect(p.campaign.betrayal?.rite).toBeDefined();
    return p;
  }
  function exposed(): Party {
    const p = withRite();
    completeRite(p, 'перемога');
    accuse(p, p.campaign.betrayal!.traitor);
    expect(betrayalFinaleOpen(p)).toBe(true);
    return p;
  }
  function won(): Party {
    const p = exposed();
    completeBetrayalFinale(p, 'перемога');
    return p;
  }

  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  type Raw = Record<string, unknown>;
  const ctx = (p: Party): Raw => clone({ status: p.campaign.status, third: p.campaign.third, defeatDay: p.campaign.defeatDay });

  // validBetrayal з однією правкою стану (b) і/або обставин партії (c).
  function check(p: Party, fb: (b: Raw) => void = () => {}, fc: (c: Raw) => void = () => {}): boolean {
    const b = clone(p.campaign.betrayal) as unknown as Raw;
    const c = ctx(p);
    fb(b);
    fc(c);
    return validBetrayal(b, c as Parameters<typeof validBetrayal>[1]);
  }

  describe('Т.450: сід зрадника й «Обряду», доступність', () => {
    it('betrayalSeed — еталон; traitor і rite різні', () => {
      expect([betrayalSeed(42, 7, 'traitor'), betrayalSeed(42, 7, 'rite'), betrayalSeed(9, 1, 'traitor')]).toEqual(SEEDS);
    });

    it('rollRite — район і клітинка того району; еталон для сіду 42', () => {
      const p = inBetrayal();
      const r = rollRite(42, 8, p.campaign.regions)!;
      expect(REGION_OF[r.pos.y][r.pos.x]).toBe(r.region);
      const all = new Set<string>();
      for (let d = 1; d <= 60; d++) {
        const x = rollRite(42, d, p.campaign.regions)!;
        expect(REGION_OF[x.pos.y][x.pos.x]).toBe(x.region);
        all.add(x.region);
      }
      expect(all.size).toBe(REGION_IDS.length); // за 60 діб трапляються всі райони
      const rolls = [1, 2, 3, 4, 5].map((d) => rollRite(42, d, p.campaign.regions));
      expect(rolls).toEqual(ROLLS);
      // райони, що вийшли, не беруть
      for (const id of REGION_IDS.slice(1)) p.campaign.regions[id].out = true;
      for (let d = 1; d <= 10; d++) expect(rollRite(42, d, p.campaign.regions)!.region).toBe(REGION_IDS[0]);
    });

    it('canEnterBetrayal: без третьої мети, без перемоги в ній, після «Тримати місто» — ні', () => {
      const p = thirdVictory();
      expect(canEnterBetrayal(p.campaign)).toBe(true);
      expect(canEnterBetrayal({ ...p.campaign, third: undefined })).toBe(false);
      expect(canEnterBetrayal({ ...p.campaign, third: { sorties: SORTIES } })).toBe(false);
      expect(canEnterBetrayal({ ...p.campaign, third: { ...p.campaign.third!, holdDay: 9 } })).toBe(false);
      expect(canEnterBetrayal({ ...p.campaign, status: 'триває' })).toBe(false);
      enterBetrayal(p);
      expect(() => enterBetrayal(p)).toThrow(/«Зрада в місті» — лише раз після третьої перемоги/);
    });

    it('вхід дораховує хвіст до третьої перемоги, події після неї — ні', () => {
      const p = thirdVictory();
      const t = p.campaign.threat;
      const log = p.geo.log;
      const v = log.findIndex((e) => e.type === 'campaign_victory3');
      log.splice(v, 0, { type: 'day', day: 6, minute: 8999 } as GeoEvent);
      p.campaign.threatCursor = v;
      log.push({ type: 'day', day: 7, minute: 9100 } as GeoEvent);
      enterBetrayal(p);
      expect(p.campaign.threat).toBe(t + THREAT_PER_DAY);
    });

    it('betrayalFinaleTurns: «легкий» — 10, інші — 5', () => {
      expect(betrayalFinaleTurns('легкий')).toBe(BETRAYAL_FINALE_TURNS_EASY);
      expect(betrayalFinaleTurns('норма')).toBe(BETRAYAL_FINALE_TURNS);
      expect(betrayalFinaleTurns('складний')).toBe(BETRAYAL_FINALE_TURNS);
      expect(BETRAYAL_FINALE_TURNS_EASY).not.toBe(BETRAYAL_FINALE_TURNS);
    });
  });

  describe('Т.450: зрадник і слід — еталон і вибір знятого', () => {
    it('зрадник партій сідів 42, 9 і 7 — еталон', () => {
      const traitors = [42, 9, 7].map((seed) => inBetrayal(seed).campaign.betrayal!.traitor);
      expect(traitors).toEqual(TRAITORS);
    });

    it('виграний «Обряд» у районі невинного підозрюваного знімає саме його, а не першого невинного', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      const innocents = REGION_IDS.filter((id) => id !== b.traitor);
      const last = innocents[innocents.length - 1];
      b.rite!.region = last;
      completeRite(p, 'перемога');
      expect(b.suspects).toEqual(REGION_IDS.filter((id) => id !== last));
      expect(p.geo.log.at(-1)).toMatchObject({ type: 'betrayal_clue', region: last });
    });
  });

  describe('Т.450: тік, «Обряд» і фінал — межі', () => {
    it('вікно «Обряду»: до expiresAt живий, рівно на ньому — пропущений; подія з копією клітинки', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      const rite = b.rite!;
      expect(rite.expiresAt).toBe(rite.spawnedAt + INCIDENT_WINDOW_MINUTES);
      const ev = [...p.geo.log].reverse().find((e) => e.type === 'rite_spawned') as { region: RegionId; pos: { x: number; y: number } };
      expect(ev.region).toBe(rite.region);
      expect(ev.pos).toEqual(rite.pos);
      expect(ev.pos).not.toBe(rite.pos);
      const log: GeoEvent[] = [];
      betrayalTick(b, log, p.campaign.regions, p.seed, rite.expiresAt - 1, b.riteDay);
      expect(b.rite).toBe(rite);
      expect(log).toEqual([]);
      betrayalTick(b, log, p.campaign.regions, p.seed, rite.expiresAt, b.riteDay);
      expect(b.rite).toBeUndefined();
      expect(log).toEqual([{ type: 'rite_missed', region: rite.region, minute: rite.expiresAt }]);
    });

    it('на тій самій добі новий «Обряд» не з’являється; після викриття ритуалів немає', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      delete b.rite;
      const log: GeoEvent[] = [];
      betrayalTick(b, log, p.campaign.regions, p.seed, p.geo.minute, b.riteDay);
      expect(log).toEqual([]);
      const q = exposed();
      const e = q.campaign.betrayal!;
      const before = e.ritualDay;
      betrayalTick(e, log, q.campaign.regions, q.seed, q.geo.minute + 10 * DAY, e.day + 10);
      expect(log).toEqual([]);
      expect(e.ritualDay).toBe(before);
      expect(e.rite).toBeUndefined();
    });

    it('після перемоги (є рахунок) тік лише знімає минуле вікно', () => {
      const p = won();
      const b = p.campaign.betrayal!;
      b.suspects = [...REGION_IDS]; // навіть якщо не викрито — рахунок зупиняє ритуали
      const log: GeoEvent[] = [];
      betrayalTick(b, log, p.campaign.regions, p.seed, p.geo.minute + 10 * DAY, b.day + 10);
      expect(log).toEqual([]);
    });

    it('дії поза «Зрадою» — помилка «зараз не триває»: інший статус, немає стану, є рахунок', () => {
      const p = withRite();
      p.campaign.status = 'поразка';
      expect(() => completeRite(p, 'перемога')).toThrow(/«Зрада в місті» зараз не триває/);
      const q = thirdVictory();
      q.campaign.status = 'триває';
      expect(() => completeRite(q, 'перемога')).toThrow(/зараз не триває/);
      const r = won();
      r.campaign.status = 'триває';
      expect(() => accuse(r, null)).toThrow(/зараз не триває/);
      const s = inBetrayal();
      expect(() => completeRite(s, 'перемога')).toThrow(/«Обряду» зараз немає/);
      expect(() => accuse(s, null)).toThrow(/Звинувачення — лише після сліду/);
    });

    it('програний «Обряд» — лише подія rite_lost (без сліду, без зміни підозрюваних)', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      const region = b.rite!.region;
      completeRite(p, 'евакуйовано');
      expect(p.geo.log.at(-1)).toEqual({ type: 'rite_lost', region, minute: p.geo.minute });
      expect(b.clues).toBe(0);
      expect(b.suspects).toEqual([...REGION_IDS]);
      expect(b.accuse).toBeUndefined();
    });

    it('виграний «Обряд» — події rite_won і betrayal_clue; після викриття — без сліду', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      const region = b.rite!.region;
      completeRite(p, 'перемога');
      const tail = p.geo.log.slice(-2);
      expect(tail[0]).toEqual({ type: 'rite_won', region, minute: p.geo.minute });
      expect(tail[1]).toMatchObject({ type: 'betrayal_clue', minute: p.geo.minute });
      expect(b.clues).toBe(1);
      expect(b.accuse).toBe(true);
      // «Обряд» уже викритого — rite_won, але сліду немає
      const q = exposed();
      const e = q.campaign.betrayal!;
      e.rite = { region: e.traitor, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES };
      const clues = e.clues;
      const len = q.geo.log.length;
      completeRite(q, 'перемога');
      expect(q.geo.log.length).toBe(len + 1);
      expect(e.clues).toBe(clues);
    });

    it('слід BETRAYAL_CLUES-й — викрито, навіть коли підозрюваних більше одного', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      b.clues = BETRAYAL_CLUES - 1;
      completeRite(p, 'перемога');
      expect(b.suspects).toEqual([b.traitor]);
      expect(b.finaleReadyAt).toBe(p.geo.minute);
      expect(b.accuse).toBeUndefined();
      // один слід менше — ще картка звинувачення
      const q = withRite();
      const c = q.campaign.betrayal!;
      c.clues = BETRAYAL_CLUES - 2;
      completeRite(q, 'перемога');
      expect(c.suspects.length).toBeGreaterThan(1);
      expect(c.accuse).toBe(true);
      expect(c.finaleReadyAt).toBeUndefined();
    });

    it('звинувачення: не підозрюваний — помилка з назвою району', () => {
      const p = withRite();
      completeRite(p, 'перемога');
      const b = p.campaign.betrayal!;
      const gone = REGION_IDS.find((id) => !b.suspects.includes(id))!;
      expect(() => accuse(p, gone)).toThrow('Не підозрюваний: ' + gone);
    });

    it('betrayalFinaleOpen: кожна умова окремо', () => {
      const p = exposed();
      const b = p.campaign.betrayal!;
      expect(betrayalFinaleOpen(p)).toBe(true);
      p.campaign.status = 'поразка';
      expect(betrayalFinaleOpen(p)).toBe(false);
      p.campaign.status = 'триває';
      const at = b.finaleReadyAt!;
      b.finaleReadyAt = p.geo.minute + 1;
      expect(betrayalFinaleOpen(p)).toBe(false);
      b.finaleReadyAt = p.geo.minute;
      expect(betrayalFinaleOpen(p)).toBe(true);
      delete b.finaleReadyAt;
      expect(betrayalFinaleOpen(p)).toBe(false);
      b.finaleReadyAt = at;
      b.score = won().campaign.betrayal!.score;
      expect(betrayalFinaleOpen(p)).toBe(false);
      delete b.score;
      expect(betrayalFinaleOpen({ ...p, campaign: { ...p.campaign, betrayal: undefined } })).toBe(false);
      expect(() => completeBetrayalFinale({ ...p, campaign: { ...p.campaign, status: 'поразка' } } as Party, 'перемога')).toThrow(
        /Фінал «Зірвати ритуал» зараз недоступний/
      );
    });
  });

  describe('Т.450: копія сейва «Зради»', () => {
    it('copyBetrayal — нові масиви й об’єкти, лише поля, що є', () => {
      const p = withRite();
      const b = p.campaign.betrayal!;
      const c = copyBetrayal(b);
      expect(c).toEqual(b);
      expect(c.suspects).not.toBe(b.suspects);
      expect(c.rite).not.toBe(b.rite);
      expect(c.rite!.pos).not.toBe(b.rite!.pos);
      expect('accuse' in c).toBe(false);
      expect('finaleReadyAt' in c).toBe(false);
      expect('victoryDay' in c).toBe(false);
      expect('score' in c).toBe(false);
      const w = won().campaign.betrayal!;
      const cw = copyBetrayal(w);
      expect(cw).toEqual(w);
      expect(cw.score).not.toBe(w.score);
      expect('rite' in cw).toBe(false);
      const q = withRite();
      completeRite(q, 'перемога');
      const ca = copyBetrayal(q.campaign.betrayal!);
      expect(ca.accuse).toBe(true);
      expect('rite' in ca).toBe(false);
    });
  });

  describe('Т.450: validRite', () => {
    const good = (): Raw => clone(withRite().campaign.betrayal!.rite) as unknown as Raw;
    const bad = (f: (r: Raw) => void): boolean => {
      const r = good();
      f(r);
      return validRite(r);
    };
    it('справжній — так; кожна зіпсована ознака — ні', () => {
      expect(validRite(good())).toBe(true);
      for (const v of [null, undefined, 5, 'rite', true]) expect(validRite(v)).toBe(false);
      expect(bad((r) => (r.region = 'moon'))).toBe(false);
      expect(bad((r) => (r.pos = null))).toBe(false);
      expect(bad((r) => (r.pos = 'x'))).toBe(false);
      expect(bad((r) => ((r.pos as Raw).x = 1.5))).toBe(false);
      expect(bad((r) => ((r.pos as Raw).y = -1))).toBe(false);
      expect(bad((r) => ((r.pos as Raw).y = 999))).toBe(false); // поза геосценою
      expect(bad((r) => (r.region = REGION_IDS.find((id) => id !== r.region)))).toBe(false); // клітинка іншого району
      expect(bad((r) => (r.spawnedAt = -1))).toBe(false);
      expect(bad((r) => (r.spawnedAt = 0.5))).toBe(false);
      expect(bad((r) => (r.expiresAt = (r.expiresAt as number) - 1))).toBe(false);
    });
  });

  describe('Т.450: validBetrayal — по одній ознаці', () => {
    it('справжні стани — так: з «Обрядом», картка звинувачення, викрито, перемога', () => {
      expect(check(inBetrayal())).toBe(true);
      expect(check(withRite())).toBe(true);
      const a = withRite();
      completeRite(a, 'перемога');
      expect(check(a)).toBe(true);
      expect(check(exposed())).toBe(true);
      expect(check(won())).toBe(true);
    });

    it('форма стану й третя мета', () => {
      const p = withRite();
      for (const v of [null, 5, 'b', [], undefined]) expect(validBetrayal(v, ctx(p) as never)).toBe(false);
      expect(check(p, undefined, (c) => delete c.third)).toBe(false);
      expect(check(p, undefined, (c) => (c.third = null))).toBe(false);
      expect(check(p, undefined, (c) => (c.third = 5))).toBe(false);
      expect(check(p, undefined, (c) => ((c.third as Raw).victoryDay = 0))).toBe(false);
      expect(check(p, undefined, (c) => delete (c.third as Raw).victoryDay)).toBe(false);
    });

    it('зрадник і підозрювані', () => {
      const p = withRite();
      const t = p.campaign.betrayal!.traitor;
      const other = REGION_IDS.find((id) => id !== t)!;
      expect(check(p, (b) => (b.suspects = 'all'))).toBe(false);
      expect(check(p, (b) => (b.suspects = []))).toBe(false);
      expect(check(p, (b) => (b.traitor = 'moon'))).toBe(false);
      expect(check(p, (b) => (b.suspects = REGION_IDS.filter((id) => id !== t)))).toBe(false);
      expect(check(p, (b) => (b.suspects = [...REGION_IDS].reverse()))).toBe(false); // не в порядку REGION_IDS
      expect(check(p, (b) => (b.suspects = [...REGION_IDS, other]))).toBe(false); // повтор
      expect(check(p, (b) => (b.suspects = [...REGION_IDS, 'moon']))).toBe(false);
      expect(check(p, (b) => (b.suspects = [t, t]))).toBe(false); // повтор при двох
      const swapped = [...REGION_IDS];
      [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
      expect(check(p, (b) => (b.suspects = swapped))).toBe(false); // переставлено лише двоє
    });

    it('сліди й доби', () => {
      const p = withRite();
      const b0 = p.campaign.betrayal!;
      expect(check(p, (b) => (b.clues = -1))).toBe(false);
      expect(check(p, (b) => (b.clues = 0.5))).toBe(false);
      expect(check(p, (b) => (b.clues = BETRAYAL_CLUES + 1))).toBe(false);
      expect(check(p, (b) => (b.day = (p.campaign.third!.victoryDay as number) - 1))).toBe(false);
      expect(check(p, (b) => (b.day = 'x'))).toBe(false);
      expect(check(p, (b) => (b.ritualDay = b0.day - 2))).toBe(false);
      expect(check(p, (b) => (b.ritualDay = b0.day + 1))).toBe(false);
      expect(check(p, (b) => (b.ritualDay = b0.day + 2))).toBe(true);
      expect(check(p, (b) => (b.riteDay = b0.day - 1))).toBe(false);
      expect(check(p, (b) => ((b.rite as Raw).expiresAt = 0))).toBe(false);
    });

    it('три сліди й викрито — так (межа BETRAYAL_CLUES)', () => {
      const p = withRite();
      p.campaign.betrayal!.clues = BETRAYAL_CLUES - 1;
      completeRite(p, 'перемога');
      expect(p.campaign.betrayal!.clues).toBe(BETRAYAL_CLUES);
      expect(check(p)).toBe(true);
    });

    it('викриття, звинувачення, перемога, фінал', () => {
      const p = withRite();
      const t = p.campaign.betrayal!.traitor;
      // викрито з «Обрядом» — ні; три сліди при двох підозрюваних — ні (відкидає сума слідів і підозрюваних > 4); слід без знятого — ні
      expect(check(p, (b) => ((b.suspects = [t]), (b.finaleReadyAt = 1)))).toBe(false);
      expect(
        check(p, (b) => ((b.clues = 1), (b.suspects = REGION_IDS.filter((id) => id === t || id !== REGION_IDS.find((x) => x !== t)))))
      ).toBe(true);
      expect(check(p, (b) => (b.clues = 1))).toBe(false);
      expect(
        check(
          p,
          (b) => ((b.clues = BETRAYAL_CLUES), (b.suspects = REGION_IDS.filter((id) => id === t || id === REGION_IDS.find((x) => x !== t))))
        )
      ).toBe(false);
      expect(check(p, (b) => (b.accuse = 'так'))).toBe(false);
      const e = exposed();
      expect(check(e, (b) => (b.accuse = true))).toBe(false);
      expect(check(e, (b) => delete b.finaleReadyAt)).toBe(false); // викрито без фіналу і без перемоги
      expect(check(e, (b) => (b.finaleReadyAt = 1.5))).toBe(false);
      expect(check(e, (b) => (b.finaleReadyAt = 0))).toBe(true);
      expect(check(p, (b) => (b.finaleReadyAt = 0))).toBe(false); // фінал без викриття
      const w = won();
      const bw = w.campaign.betrayal!;
      expect(check(w, (b) => (b.finaleReadyAt = 0))).toBe(false); // фінал після перемоги
      expect(check(w, (b) => delete b.score)).toBe(false);
      expect(check(w, (b) => delete b.victoryDay)).toBe(false);
      expect(check(w, (b) => (b.victoryDay = bw.day - 1))).toBe(false);
      expect(check(w, (b) => (b.score = { total: 1 }))).toBe(false);
      expect(check(w, (b) => (b.suspects = [...REGION_IDS]))).toBe(false); // перемога без викриття
      expect(check(w, (b) => (b.rite = clone(p.campaign.betrayal!.rite)))).toBe(false);
    });

    it('статус партії, поразка, «Тримати місто», облога', () => {
      const p = withRite();
      const day = p.campaign.betrayal!.day;
      expect(check(p, undefined, (c) => (c.status = 'перемога'))).toBe(false);
      expect(check(p, undefined, (c) => (c.defeatDay = day - 1))).toBe(false);
      expect(check(p, undefined, (c) => (c.defeatDay = day))).toBe(true);
      expect(check(p, undefined, (c) => (c.defeatDay = String(day - 1)))).toBe(true); // не число — звіряє інше
      expect(check(p, undefined, (c) => (c.siege = {}))).toBe(true);
      expect(check(p, undefined, (c) => ((c.siege = {}), (c.status = 'перемога')))).toBe(true);
      const w = won();
      const vd = w.campaign.betrayal!.victoryDay!;
      expect(check(w, undefined, (c) => (c.status = 'триває'))).toBe(false);
      expect(check(w, undefined, (c) => (((c.third as Raw).holdDay = vd), (c.status = 'триває')))).toBe(true);
      expect(check(w, undefined, (c) => ((c.third as Raw).holdDay = vd - 1))).toBe(false);
      expect(check(p, undefined, (c) => ((c.third as Raw).holdDay = day + 5))).toBe(false); // «Тримати місто» без перемоги
    });
  });

  // Еталони — main до Т.450 (b087d11).
  const TRAITORS: RegionId[] = ['west', 'south', 'east'];
  const SEEDS: number[] = [2529720452, 3399673139, 306842591];
  const ROLLS: unknown[] = [
    { region: 'south', pos: { x: 5, y: 7 } },
    { region: 'north', pos: { x: 6, y: 4 } },
    { region: 'east', pos: { x: 15, y: 5 } },
    { region: 'south', pos: { x: 11, y: 6 } },
    { region: 'south', pos: { x: 9, y: 6 } },
  ];
});
