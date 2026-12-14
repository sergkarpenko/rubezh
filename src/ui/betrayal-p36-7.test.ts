// @vitest-environment jsdom
// src/ui/betrayal-p36-7.test.ts — п36.7 (ADR-0270; рішення власника 07.12.2026 «Тексти як є · схвалюю»): «Зрада в
// місті» в інтерфейсі — рядки «Операцій», «Мета кампанії», екран перемоги, журнал, банери бою й картка сліду.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { campaignTick } from '../core/campaign';
import { completeGate } from '../core/assault';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { completeBetrayalFinale, completeRite, enterBetrayal, type BetrayalState } from '../core/betrayal';
import { geoDay } from '../core/geo';
import { REGION_IDS } from '../core/regions';
import { storyTick } from '../core/story';
import { createParty, type Party } from '../core/save';
import { renderOperations, type OperationsDeps } from './operations-panel';
import { firstVictoryText, goalNextText, victoryText } from './campaign-panel';
import { geoEventText } from './journal';
import { campaignBanner, evacConfirmText } from './battle';
import { storyView } from './story-card';
import { createRitualMission } from '../core/mission';

const DAY = 1440;
const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);

function inBetrayal(seed = 42): Party {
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
  enterBetrayal(p);
  p.campaign.threat = 10;
  return p;
}
function withRite(p: Party): void {
  while (p.campaign.betrayal!.rite === undefined) {
    p.geo.minute = geoDay(p.geo) * DAY;
    tick(p);
  }
}
function deps(): OperationsDeps {
  return {
    inBattle: () => false,
    isGameOver: () => false,
    journal: vi.fn(),
    renderAll: vi.fn(),
    launchMission: vi.fn(),
    launchGate: vi.fn(),
    launchSeal: vi.fn(),
    launchHeart: vi.fn(),
    launchSortie: vi.fn(),
    launchFinale: vi.fn(),
    launchIncident: vi.fn(),
    launchRite: vi.fn(),
    launchRitual: vi.fn(),
    launchStorm: vi.fn(),
    launchLastStand: vi.fn(),
  };
}
const exposedTo = (p: Party, traitor: BetrayalState['traitor']): void => {
  const b = p.campaign.betrayal!;
  b.traitor = traitor;
  b.suspects = [traitor];
  b.clues = 3;
  delete b.accuse;
  delete b.rite;
  b.finaleReadyAt = p.geo.minute;
};

beforeEach(() => {
  document.body.innerHTML = '<button id="btn-event" title="До події">До події</button><div id="ops"></div>';
});

describe('п36.7: «Операції» — «Обряд» і фінал', () => {
  it('рядок «Обряду» з кнопкою «▶ Запустити місію»; рядок фіналу з «▶ Зірвати ритуал»', () => {
    const p = inBetrayal();
    withRite(p);
    const d = deps();
    renderOperations(p, d);
    const row = document.getElementById('op-rite')!;
    expect(row.textContent).toContain('Обряд · «');
    expect(row.textContent).toContain(' · культисти · перемога — слід');
    (document.getElementById('btn-rite') as HTMLButtonElement).click();
    expect(d.launchRite).toHaveBeenCalledTimes(1);
    exposedTo(p, 'south');
    renderOperations(p, d);
    expect(document.getElementById('op-rite')).toBeNull();
    const btn = document.getElementById('btn-ritual') as HTMLButtonElement;
    expect(btn.textContent).toBe('▶ Зірвати ритуал');
    expect(btn.parentElement!.textContent).toContain('Зірвати ритуал · «Нетрі» · 3 кола за 4 ходи · без евакуації');
    btn.click();
    expect(d.launchRitual).toHaveBeenCalledTimes(1);
  });

  // п36.9 (ADR-0272; рішення власника «Складному 5 · схвалюю»): на «складному» фінал — 5 ходів
  // Т.493 (ADR-0292): 5 → 4 ходи
  it('рядок фіналу на «складному» — «3 кола за 4 ходи»', () => {
    const p = inBetrayal();
    p.campaign.preset = 'складний';
    exposedTo(p, 'south');
    renderOperations(p, deps());
    expect(document.getElementById('btn-ritual')!.parentElement!.textContent).toContain('3 кола за 4 ходи · без евакуації');
  });
});

describe('п36.7: «Мета кампанії» й екран перемоги', () => {
  it('сліди й підозрювані; після викриття — зрадник і район ритуалу', () => {
    const p = inBetrayal();
    expect(goalNextText(p)).toBe('Зрада в місті: слідів 0 з 3. Підозрювані: Гнат, Ілона, Остап, Ганна.');
    exposedTo(p, 'east');
    expect(goalNextText(p)).toBe('Зрадник — бригадир Остап. Зірвіть ритуал у Промзоні.');
    exposedTo(p, 'north');
    expect(goalNextText(p)).toBe('Зрадниця — радниця Ілона. Зірвіть ритуал у Шпилях.');
  });
  it('четверта перемога: текст, рядок «Зраду викрито»', () => {
    const p = inBetrayal();
    exposedTo(p, 'east');
    completeBetrayalFinale(p, 'перемога');
    const day = p.campaign.betrayal!.victoryDay!;
    expect(victoryText(p)).toBe('Зрадника, бригадира Остапа, викрито, ритуал зірвано на ' + day + '-й добі.');
    expect(firstVictoryText(p)).toContain(' · Зраду викрито: ');
    expect(goalNextText(p)).toBe('Зраду викрито.');
  });
});

describe('п36.7: журнал і банери', () => {
  it('рядки подій «Зради»', () => {
    const t = (e: Parameters<typeof geoEventText>[0]): string | undefined => geoEventText(e, new Set())?.text;
    expect(t({ type: 'betrayal_start', threat: 0, minute: 0 })).toBe('⚠ Зрада в місті: культ веде хтось із голів районів');
    expect(t({ type: 'rite_spawned', region: 'west', pos: { x: 1, y: 1 }, minute: 0 })).toBe('⚠ Обряд у районі «Порт» — вікно 12 год');
    expect(t({ type: 'betrayal_clue', region: 'west', minute: 0 })).toBe('✓ Слід знімає підозру з боцмана Гната');
    expect(t({ type: 'rite_missed', region: 'west', minute: 0 })).toBe('✗ Обряд у «Порт» не зірвано — загроза +5');
    expect(t({ type: 'betrayal_ritual', minute: 0 })).toBe('✗ Ритуал культу — загроза +5');
    expect(t({ type: 'betrayal_accused', region: 'east', right: true, minute: 0 })).toBe('✓ Звинувачення влучне: зрадник — бригадир Остап');
    expect(t({ type: 'betrayal_accused', region: 'north', right: false, minute: 0 })).toBe(
      '✗ Хибне звинувачення: радниця Ілона — довіра Шпилів −20, загроза +10'
    );
    expect(t({ type: 'betrayal_finale_lost', minute: 0 })).toBe('✗ Ритуал не зірвано — загроза +20, повтор через добу');
    expect(t({ type: 'betrayal_victory', day: 52, score: 1, minute: 0 })).toBe('★ Зраду викрито на 52-й добі');
  });
  it('банери бою й евакуація останнього в «Обряді»', () => {
    expect(campaignBanner('обряд', 'перемога')).toBe('ОБРЯД ЗІРВАНО ✓ — ЗНАЙДЕНО СЛІД');
    expect(campaignBanner('обряд', 'поразка')).toBe('ОБРЯД НЕ ЗІРВАНО ✗ — загроза +5');
    expect(campaignBanner('ритуал', 'перемога')).toBe('РИТУАЛ ЗІРВАНО ✓ — ЗРАДУ ВИКРИТО');
    expect(campaignBanner('ритуал', 'поразка')).toBe('РИТУАЛ НЕ ЗІРВАНО ✗ — повтор через добу, загроза +20');
    const st = createRitualMission(createParty(1).geo, 'west', 10).state;
    expect(evacConfirmText(st, undefined, 'Іван', 'обряд')).toBe(
      'Іван — останній оперативник на полі. Місію буде завершено: обряд не зірвано — загроза +5.'
    );
  });
});

describe('п36.7: картка сліду', () => {
  it('текст з тим, з кого знято підозру, і підозрюваними; кнопки «Чекати слідів» і звинувачення', () => {
    const p = inBetrayal();
    withRite(p);
    completeRite(p, 'перемога');
    tick(p);
    p.story.queue = [];
    storyTick(p, p.story);
    p.story.queue = p.story.queue.filter((e) => e.card === 'betrayal-clue');
    const clue = [...p.geo.log].reverse().find((e) => e.type === 'betrayal_clue');
    expect(clue).toBeDefined();
    const v = storyView(p)!;
    expect(v.name).toBe('Ярема');
    expect(v.text).toMatch(/^Слід знімає підозру з(і)? .+\. Під підозрою: .+\. Схибимо — район образиться, загроза зросте\.$/);
    expect(v.buttons[0].label).toBe('Чекати слідів');
    expect(v.buttons.length).toBe(1 + p.campaign.betrayal!.suspects.length);
    expect(v.buttons[1].label).toMatch(/^Звинуватити: \S+ \(−20 довіри, \+10 загрози, якщо хибно\)$/);
  });
});
