// src/ui/loot-p75-3.test.ts
// п75.3 (Т.722; ADR-0352 п. 5, 16): тексти виробів зі здобичі — рядки журналу трьома мовами, ефект у «Кузні»; ворога в
// тенетах бійця туман не видає ні рядком, ні кадром.

import { afterEach, describe, expect, it } from 'vitest';
import type { GameEvent } from '../core/combat';
import { makeEnemy } from '../core/enemies';
import { makeSoldier } from '../core/mission';
import { animsFromEvents, makeWebAnim, pendingCloak, shownWebs, type Anim } from '../core/render-core';
import { OWN_WEB_COLOR, drawAnimFrame, initPixelSprites } from '../render';
import { CLOAK_COLOR, WEB_COLOR } from '../render-units';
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

describe('п75.4: кадри виробів (аудит PR #1237)', () => {
  const at = (x: number, y: number): { x: number; y: number } => ({ x, y });
  const strokes = (a: Anim): string[] => {
    const out: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, p) => o[p as string] ?? (() => ({ width: 10, addColorStop: () => undefined })),
      set: (o, p, v) => {
        if (p === 'strokeStyle') out.push(String(v));
        o[p as string] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    a.start = 0;
    drawAnimFrame(ctx, a, a.dur * 0.7, 10, 4);
    return out;
  };

  it('тенета бійця — свій вигляд у кожному кадрі: кидок, хто застряг, кінець; Ткача — чинний', () => {
    const evs = (own?: true): GameEvent[] => [
      { type: 'web', unitId: 's1', center: cells[0], cells, own },
      { type: 'web_caught', unitId: 'a1', own },
      { type: 'web_end', cells, own },
    ];
    for (const [own, color, other] of [
      [true, OWN_WEB_COLOR, WEB_COLOR],
      [undefined, WEB_COLOR, OWN_WEB_COLOR],
    ] as const) {
      const all = animsFromEvents(evs(own), units);
      expect(all.map((a) => a.kind)).toEqual([...(own === true ? ['throw'] : []), 'web', 'web', 'web']); // ADR-0363: перед сіткою бійця — кидок
      const anims = all.filter((a) => a.kind === 'web');
      expect(anims.map((a) => a.phase)).toEqual(['cast', 'caught', 'end']);
      for (const a of anims) {
        expect(strokes(a)).toContain(color);
        expect(strokes(a)).not.toContain(other);
      }
    }
  });

  it('ADR-0363: сітки бійця зі стану немає, доки граната летить; після свого кадру — видно', () => {
    const webs = [{ by: 's1', side: 'player' as const, cells }];
    const queue = animsFromEvents([{ type: 'web', unitId: 's1', center: cells[0], cells, own: true }], units);
    expect(queue.map((a) => a.kind)).toEqual(['throw', 'web']);
    expect(shownWebs(webs, queue, true)).toEqual([]);
    expect(shownWebs(webs, queue.slice(1), true)).toEqual([]);
    expect(shownWebs(webs, [], true)).toEqual([cells]);
  });

  it('сітка на полі: бійця — лише своїм виглядом, Ткача — лише чинним; і та, чий кадр кінця ще в черзі', () => {
    const webs = [
      { by: 'w1', cells: [at(1, 1)] },
      { by: 's1', side: 'player' as const, cells },
    ];
    expect(shownWebs(webs, [])).toEqual([[at(1, 1)]]);
    expect(shownWebs(webs, [], true)).toEqual([cells]);
    const queue = [makeWebAnim('caught', cells, { own: true }), makeWebAnim('end', cells, { own: true })];
    expect(shownWebs([], queue)).toEqual([]);
    expect(shownWebs([], queue, true)).toEqual([cells]);
  });

  it('застряглі різних сіток — різними кадрами: видимий ворог не лягає в кадр кінця тенет Ткача', () => {
    const a2 = makeEnemy('demon', 'a2', 0, at(9, 9));
    const evs: GameEvent[] = [
      { type: 'web_end', cells: [at(1, 1)] },
      { type: 'web_caught', unitId: 'a2', own: true }, // у тумані
      { type: 'web_caught', unitId: 'a1', own: true },
    ];
    const anims = animsFromEvents(evs, [...units, a2], new Set(['7,5']));
    expect(anims).toMatchObject([
      { phase: 'end', cells: [at(1, 1)] },
      { phase: 'caught', own: true, cells: [at(7, 5)] },
    ]);
  });

  it('подія ворога в тумані не звучить і на чужому кадрі; видимого — звучить', () => {
    const w = makeEnemy('demon', 'w1', 0, at(2, 2));
    const move: GameEvent = { type: 'move', unitId: 'w1', from: at(1, 2), to: at(2, 2) } as GameEvent;
    const hidden: GameEvent[] = [
      { type: 'web_caught', unitId: 'a1', own: true },
      { type: 'blink', unitId: 'a1', from: at(3, 3), to: at(7, 5) },
      { type: 'ward', unitId: 'a1', targetId: 'a1', amount: 4 },
      { type: 'mend', unitId: 'a1', targetId: 'a1', healed: 2 },
    ];
    for (const e of hidden) {
      const heard = (vis?: ReadonlySet<string>): boolean =>
        [
          [e, move],
          [move, e],
        ].some((evs) => animsFromEvents(evs, [...units, w], vis).some((a) => a.sfx?.includes(e)));
      expect(heard(new Set(['0,0'])), e.type).toBe(false);
      expect(heard(), e.type).toBe(true);
    }
  });

  it('«Плащ тіні» спадає на кадрі пострілу, а не на початку черги', () => {
    const evs: GameEvent[] = [
      { type: 'move', unitId: 'a1', from: at(8, 5), to: at(7, 5) } as GameEvent,
      { type: 'unveil', unitId: 's1', own: true },
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: false, damage: 0 } as unknown as GameEvent,
    ];
    const queue = animsFromEvents(evs, units);
    expect(queue.slice(0, 2).map((a) => [a.kind, a.uncloak])).toEqual([
      ['move', undefined],
      ['tracer', 's1'],
    ]);
    expect([...pendingCloak(queue)]).toEqual(['s1']);
    queue[1].start = 5; // кадр пострілу почався
    expect(pendingCloak(queue).size).toBe(0);
  });

  it('боєць у плащі напівпрозорий із пунктиром і в русі', () => {
    const noop = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true }) as unknown as CanvasRenderingContext2D;
    initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => noop }));
    const [mv] = animsFromEvents([{ type: 'move', unitId: 's1', from: at(4, 4), to: at(5, 4) } as GameEvent], units);
    expect(strokes({ ...mv, cloak: true } as Anim)).toContain(CLOAK_COLOR);
    expect(strokes({ ...mv } as Anim)).not.toContain(CLOAK_COLOR);
  });
});
