// Хвости ядра сюжету й сейва (ADR-0278): #762 — доктрина й покровитель сейва звіряються з показаними картками;
// #764 — картка з вибором на порозі загрози — іменованою константою.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DOCTRINE_IDS } from './doctrine';
import { REGION_IDS } from './regions';
import { createParty, deserializeParty, serializeParty } from './save';
import { STORY_THREATS, THREAT_TRADE_THREAT, storyCard } from './story';

describe('#762: доктрина й покровитель сейва — з показаною карткою', () => {
  it('рішення без картки в seen — картка стає показаною; save → load → save стабільний', async () => {
    await fc.assert(
      fc.property(
        fc.option(fc.constantFrom(...DOCTRINE_IDS), { nil: undefined }),
        fc.option(fc.constantFrom(...REGION_IDS), { nil: undefined }),
        fc.integer({ min: 1, max: 1000 }),
        (doctrine, patron, seed) => {
          const p = createParty(seed);
          if (doctrine !== undefined) p.campaign.doctrine = doctrine;
          if (patron !== undefined) p.campaign.regions[patron].patron = true;
          const q = deserializeParty(serializeParty(p));
          expect(q.story.seen.includes('doctrine')).toBe(doctrine !== undefined);
          expect(q.story.seen.includes('patron')).toBe(patron !== undefined);
          expect(serializeParty(deserializeParty(serializeParty(q)))).toBe(serializeParty(q));
        }
      ),
      { numRuns: 40 }
    );
  });

  it('картка рішення ще чекає вибору в черзі — сейв відхиляється', () => {
    const p = createParty(3);
    p.campaign.doctrine = 'watch';
    p.story.seen.push('doctrine');
    p.story.queue.push({ card: 'doctrine', choice: true });
    expect(() => deserializeParty(serializeParty(p))).toThrow('Пошкоджені дані збереження: сюжетні картки');
    const q = createParty(3);
    q.campaign.regions[REGION_IDS[0]].patron = true;
    q.story.seen.push('patron');
    q.story.queue.push({ card: 'patron', choice: true, regions: [REGION_IDS[1]] });
    expect(() => deserializeParty(serializeParty(q))).toThrow('Пошкоджені дані збереження: сюжетні картки');
  });

  it('без рішення — seen і черга сейва як були', () => {
    const p = createParty(5);
    p.story.seen.push('doctrine');
    p.story.queue.push({ card: 'doctrine', choice: true });
    const q = deserializeParty(serializeParty(p));
    expect(q.story).toEqual(p.story);
  });
});

describe('#764: поріг загрози з вибором — константа', () => {
  it('вибір лише на картці порогу THREAT_TRADE_THREAT (40), поріг — серед STORY_THREATS', () => {
    expect(THREAT_TRADE_THREAT).toBe(40);
    expect(STORY_THREATS).toContain(THREAT_TRADE_THREAT);
    for (const t of STORY_THREATS) expect(storyCard('threat-' + t).choice !== undefined).toBe(t === THREAT_TRADE_THREAT);
  });
});
