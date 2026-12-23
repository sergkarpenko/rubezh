// src/core/canvas-palette.test.ts — Т.451 (п46.3, ADR-0286): живі мутанти canvas-palette.ts (прогін п46.1 — 76,3 %).
// Палітра — чиста таблиця кольорів, мутант тут — зіпсований колір чи порожній масив відтінків. Відбиток кожної теми
// (main `ceb182c`) ловить будь-який такий; навмисна зміна кольору оновлює відбиток тим самим PR з поясненням.
// Тести рендера (render.p31-2, render.p38-3) перевіряють, де колір ужито; тут — сама таблиця.
import { describe, expect, it } from 'vitest';
import { CANVAS_PALETTES, type ThemeId } from './canvas-palette';

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const THEMES: readonly ThemeId[] = ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden'];
const keysOf = (t: ThemeId): string[] => Object.keys(CANVAS_PALETTES[t]).sort();
const COLOR = /^(#[0-9a-f]{6}|rgba\(\d{1,3}, ?\d{1,3}, ?\d{1,3}, ?(0|1|0\.\d+)\)|\d{1,3},\d{1,3},\d{1,3})$/;

// Еталон main `ceb182c`: JSON палітри теми з ключами за абеткою.
const GOLDEN: Record<ThemeId, string> = {
  neon: '6f267603',
  dawn: '5cd627aa',
  brass: '710c8b01',
  noon: 'aa8a4ccf',
  lagoon: '9f1866b0',
  garden: '86f024b0',
};

describe('Т.451: палітра канви — таблиця', () => {
  it.each(THEMES)('%s — відбиток усіх кольорів', (t) => {
    const p = CANVAS_PALETTES[t] as unknown as Record<string, unknown>;
    expect(fnv(JSON.stringify(keysOf(t).map((k) => [k, p[k]])))).toBe(GOLDEN[t]);
  });

  it('теми — однаковий набір полів; кожен колір — #rrggbb, rgba(…) чи «r,g,b»; відтінків місцевості — по 4', () => {
    for (const t of THEMES) {
      expect(keysOf(t)).toEqual(keysOf('neon'));
      const p = CANVAS_PALETTES[t];
      for (const k of ['terrainOpen', 'terrainBlocked', 'terrainOpenFog', 'terrainBlockedFog'] as const) {
        expect(p[k]).toHaveLength(4);
        expect(new Set(p[k]).size).toBe(4);
      }
      for (const [k, v] of Object.entries(p)) {
        if (k === 'fogTint' && t === 'neon') continue;
        for (const c of Array.isArray(v) ? v : [v]) expect(COLOR.test(c as string), `${t}.${k} = ${String(c)}`).toBe(true);
      }
    }
  });

  it('неон — без відтінку туману; теми — з ним; тло кадру — різне в кожній темі', () => {
    expect(CANVAS_PALETTES.neon.fogTint).toBeNull();
    for (const t of THEMES.slice(1)) expect(CANVAS_PALETTES[t].fogTint, t).not.toBeNull();
    expect(new Set(THEMES.map((t) => CANVAS_PALETTES[t].bg)).size).toBe(6);
  });
});
