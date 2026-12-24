// src/ui/loot-p75-3.test.ts
// п75.3 (Т.722; ADR-0352 п. 5, 16): тексти виробів зі здобичі — рядки журналу трьома мовами, ефект у «Кузні»; ворога в
// тенетах бійця туман не видає ні рядком, ні кадром.

import { afterEach, describe, expect, it } from 'vitest';
import type { GameEvent } from '../core/combat';
import { makeEnemy } from '../core/enemies';
import { makeSoldier } from '../core/mission';
import { animsFromEvents } from '../core/render-core';
import { LOOT_IDS } from '../core/workshop';
import { alienTurnSummary } from './battle-feedback';
import { itemEffect } from './effects';
import { battleEventText } from './journal';
import { setLang } from './i18n';

const LANGS = ['uk', 'en', 'de'] as const;
afterEach(() => setLang('uk'));

const s1 = makeSoldier('s1', 'Іван');
const a1 = makeEnemy('demon', 'a1', 0, { x: 7, y: 5 });
const units = [s1, a1];
const nameOf = (id: string): string => units.find((u) => u.id === id)!.name;
const never = (): boolean => false;
const cells = [{ x: 7, y: 5 }];
const EVENTS: GameEvent[] = [
  { type: 'loot', unitId: 's1', id: 'venom', bonus: 3 },
  { type: 'loot', unitId: 's1', id: 'fuse', bonus: 2 },
  { type: 'web', unitId: 's1', center: cells[0], cells, own: true },
  { type: 'web_caught', unitId: 'a1', own: true },
  { type: 'unveil', unitId: 's1', own: true },
  { type: 'blink', unitId: 's1', from: { x: 1, y: 1 }, to: { x: 5, y: 1 }, own: true },
];

describe('п75.3: журнал бою', () => {
  it.each(LANGS)('%s — кожна подія виробу має свій рядок з іменем, без підстановок', (lang) => {
    setLang(lang);
    const lines = EVENTS.map((e) => battleEventText(e, nameOf)?.text ?? '');
    for (const l of lines) expect(l).not.toMatch(/[{}]|^$/);
    if (lang === 'uk')
      expect(lines.map((l) => l.replace(a1.name, 'Ворог'))).toEqual([
        '✦ Іван: «Отрута рою» +3 шкоди',
        '✦ Іван: «Вибухова суміш» +2 шкоди',
        '⌗ Іван кидає тенета',
        '⌗ Ворог у тенетах: −4 AP',
        '◌ Іван: «Плащ тіні» знято — вороги бачать бійця',
        '⇝ Іван: «Стрибок»',
      ]);
  });

  it('ворог у тенетах бійця поза видимим — без рядка й кадру; свій боєць у тенетах Ткача — з кадром, як досі', () => {
    const own: GameEvent = { type: 'web_caught', unitId: 'a1', own: true };
    expect(battleEventText(own, nameOf, never, never, never)).toBeNull();
    expect(animsFromEvents([own], units, new Set<string>())).toEqual([]);
    expect(animsFromEvents([own], units, new Set(['7,5'])).map((a) => a.kind)).toEqual(['web']);
    expect(animsFromEvents([{ type: 'web_caught', unitId: 's1' }], units, new Set<string>()).map((a) => a.kind)).toEqual(['web']);
  });

  it('невидимий привид на видимій клітинці — теж без кадру тенет', () => {
    const ghost = makeEnemy('shadow', 'g1', 0, { x: 9, y: 9 });
    const caught: GameEvent = { type: 'web_caught', unitId: 'g1', own: true };
    expect(animsFromEvents([caught], [s1, ghost], new Set(['9,9']))).toEqual([]);
    expect(animsFromEvents([caught], [s1, { ...ghost, revealed: true }], new Set(['9,9']))).toHaveLength(1);
  });

  it('знятий плащ бійця — не «привид» у підсумку ходу ворогів', () => {
    const visible = new Set(['7,5']);
    expect(alienTurnSummary([{ type: 'unveil', unitId: 's1', own: true }], units, visible).unveiled).toEqual([]);
    expect(alienTurnSummary([{ type: 'unveil', unitId: 'a1' }], units, visible).unveiled).toEqual([a1.name]);
  });
});

it.each(LANGS)('ефект кожного виробу в «Кузні» (%s) — свій текст без підстановок', (lang) => {
  setLang(lang);
  const texts = LOOT_IDS.map((id) => itemEffect(id));
  expect(new Set(texts).size).toBe(LOOT_IDS.length);
  for (const x of texts) expect(x).not.toMatch(/[{}]|^$/);
});
