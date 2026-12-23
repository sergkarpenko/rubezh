// src/ui/air-sky.test.ts — тло поля перехоплення (п62.3, Т.608, ADR-0322 п. 2, критерії 5б, 7а, 8).
import { describe, expect, it } from 'vitest';
import skySrc from './air-sky.ts?raw';
import { CANVAS_PALETTES } from '../core/canvas-palette';
import { airSkySvg } from './air-sky';

const neon = CANVAS_PALETTES.neon;
// атрибути зір і вікон з розмітки: місце окремо від яскравості
const attrs = (svg: string, cls: string, names: string[]): string[] =>
  [...svg.matchAll(new RegExp('<[a-z]+ class="' + cls + '"[^>]*>', 'g'))].map((m) =>
    names.map((a) => new RegExp(a + '="([^"]*)"').exec(m[0])?.[1]).join(',')
  );

describe('airSkySvg', () => {
  it('той самий сід і раунд — та сама розмітка (критерій 5б)', () => {
    expect(airSkySvg(7, 2, neon)).toBe(airSkySvg(7, 2, neon));
  });

  it('зорі й будинки — від сіду: інший раунд їх не рухає, лише мерехтіння', () => {
    const a = airSkySvg(7, 0, neon);
    const b = airSkySvg(7, 1, neon);
    expect(attrs(a, 'air-star', ['cx', 'cy', 'r'])).toEqual(attrs(b, 'air-star', ['cx', 'cy', 'r']));
    expect(attrs(a, 'air-house', ['x', 'y', 'width'])).toEqual(attrs(b, 'air-house', ['x', 'y', 'width']));
    expect(attrs(a, 'air-star', ['opacity'])).not.toEqual(attrs(b, 'air-star', ['opacity']));
    expect(attrs(a, 'air-house', ['x', 'y'])).not.toEqual(attrs(airSkySvg(8, 0, neon), 'air-house', ['x', 'y']));
  });

  it('небо, зорі, місто й вікна є; квартал — на всю ширину кадру', () => {
    const svg = airSkySvg(11, 0, neon);
    expect(attrs(svg, 'air-star', ['cx'])).toHaveLength(46);
    expect(attrs(svg, 'air-win', ['x']).length).toBeGreaterThan(10);
    const houses = attrs(svg, 'air-house', ['x', 'width']).map((s) => s.split(',').map(Number));
    expect(Math.min(...houses.map(([x]) => x))).toBeLessThanOrEqual(0);
    expect(Math.max(...houses.map(([x, w]) => x + w))).toBeGreaterThanOrEqual(800);
  });

  it('кольори — з палітри теми (критерій 7а)', () => {
    for (const id of ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden'] as const) {
      const pal = CANVAS_PALETTES[id];
      const svg = airSkySvg(7, 0, pal);
      for (const c of [pal.bg, pal.geoCellB, pal.tracer, pal.hpNum, pal.terrainOpenFog[0], pal.trustMid]) expect(svg).toContain(c);
    }
    expect(airSkySvg(7, 0, CANVAS_PALETTES.dawn)).not.toBe(airSkySvg(7, 0, neon));
  });

  it('модуль без Math.random, state.rng і годинника (критерій 8)', () => {
    const src = skySrc.replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/Math\.random|\.rng\b|Date\.now|performance\.now|new Date/);
  });
});
