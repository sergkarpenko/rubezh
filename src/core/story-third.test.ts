// src/core/story-third.test.ts — п30.9 (ADR-0254; ADR-0246 п. 19, рішення власника «8 карток, лише репліки»): сюжетні
// картки третьої мети «По той бік» — тригери в черзі за журналом і станом, мовці (Провідниця, Голос), без вибору.
import { describe, expect, it } from 'vitest';
import { campaignTick } from './campaign';
import { completeGate } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import { REGION_IDS } from './regions';
import { BEYOND_DAY_MIN, STORY_CARDS, migratedStory, storyCard, storyTick } from './story';
import { createParty, type Party } from './save';

const THIRD = ['third-goal', 'beyond-day', 'sortie-1', 'sortie-2', 'sortie-3', 'sortie-lost', 'finale-lost', 'victory-3'];

// Партія одразу після входу в третю мету (Брама, печаті й «Серце» — через ядро), сюжет — уже переглянутий.
function entered(): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
  p.geo.minute = 6000;
  completeHeart(p, 'перемога');
  storyTick(p, p.story);
  p.story.queue = [];
  enterThirdGoal(p);
  return p;
}

// Нові картки третьої мети в черзі після тіку сюжету (порядок черги — каталог).
function next(p: Party): string[] {
  const before = p.story.queue.length;
  storyTick(p, p.story);
  return p.story.queue.slice(before).map((e) => e.card);
}

describe('п30.9: картки третьої мети', () => {
  it('вісім карток, мовці — Провідниця й Голос, вибору немає', () => {
    const cards = THIRD.map((id) => storyCard(id));
    expect(cards.map((c) => c.speaker)).toEqual(['guide', 'guide', 'guide', 'rift', 'guide', 'guide', 'rift', 'guide']);
    expect(cards.every((c) => c.choice === undefined)).toBe(true);
    // у каталозі — одразу після другої перемоги
    const ids = STORY_CARDS.map((c) => c.id);
    expect(ids.slice(ids.indexOf('victory-2') + 1, ids.indexOf('victory-2') + 1 + THIRD.length)).toEqual(THIRD);
  });

  it('вхід — «третя мета»; через добу — «перша доба»; вилазки — по одній картці на перемогу', () => {
    const p = entered();
    expect(next(p)).toEqual(['third-goal']);
    const entry = p.geo.minute;
    p.geo.minute = entry + BEYOND_DAY_MIN - 1;
    expect(next(p)).toEqual([]);
    p.geo.minute = entry + BEYOND_DAY_MIN;
    expect(next(p)).toEqual(['beyond-day']);
    for (let i = 1; i <= SORTIES; i++) {
      completeSortie(p, 'перемога', 5);
      expect(next(p)).toEqual(['sortie-' + i]);
    }
    expect(next(p)).toEqual([]);
  });

  it('поразки вилазки й фіналу — по картці за першу; третя перемога — своя картка', () => {
    const p = entered();
    next(p);
    completeSortie(p, 'поразка', 5);
    expect(next(p)).toEqual(['sortie-lost']);
    p.geo.minute += 2 * BEYOND_DAY_MIN;
    completeSortie(p, 'поразка', 5);
    expect(next(p)).toEqual(['beyond-day']); // лише перша поразка (тим часом минула доба)
    p.geo.minute += 2 * BEYOND_DAY_MIN;
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    next(p);
    completeFinale(p, 'поразка', 5);
    expect(next(p)).toEqual(['finale-lost']);
    p.geo.minute += 2 * BEYOND_DAY_MIN;
    completeFinale(p, 'перемога', 5);
    expect(next(p)).toEqual(['victory-3']);
  });

  it('«перша доба» не приходить після третьої перемоги і без третьої мети', () => {
    const p = entered();
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    completeFinale(p, 'перемога', 5);
    p.geo.minute += 2 * BEYOND_DAY_MIN;
    expect(next(p)).not.toContain('beyond-day');
    const q = createParty(7);
    q.geo.minute = 10 * BEYOND_DAY_MIN;
    storyTick(q, q.story);
    expect(q.story.seen).not.toContain('beyond-day');
  });

  it('аудит PR #630: міграція сейва v7 у третій меті — пройдені картки показані без черги', () => {
    const p = entered();
    p.geo.minute += BEYOND_DAY_MIN;
    completeSortie(p, 'перемога', 5);
    const s = migratedStory(p);
    expect(s.queue).toEqual([]);
    expect(['third-goal', 'beyond-day', 'sortie-1'].every((id) => s.seen.includes(id))).toBe(true);
    expect(s.seen).not.toContain('sortie-2');
  });
});
