// src/core/betrayal-p36-7.test.ts — п36.7 (ADR-0270): «Зрада в місті» гравцеві в ядрі — місії «Обряду» й фіналу
// «Зірвати ритуал», ворог «Культист», картки сліду й звинувачення (сюжет), сейв черги з карткою сліду.
import { describe, expect, it } from 'vitest';
import { campaignTick } from './campaign';
import { completeGate } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import { BETRAYAL_FINALE_TURNS, RITUAL_CIRCLES, completeRite, enterBetrayal } from './betrayal';
import { CULT_BEASTS, ENEMY_KINDS, cultMix } from './enemies';
import {
  INCIDENT_ALIENS,
  RITUAL_EXTRA,
  createRiteMission,
  createRitualMission,
  missionOutcome,
  ritualEnemies,
  sabotageCharges,
} from './mission';
import { endTurn, plantBlock, plantCharge } from './combat';
import { geoDay } from './geo';
import { REGION_IDS } from './regions';
import { botStoryStep, chooseStory, currentStory, storyChoices, storyTick } from './story';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { objectiveOf } from './objective';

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
