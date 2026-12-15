// Т.515 (п53.13): CSS у src/styles/ — кожен файл підключено рівно раз, index.html підключає лише index.css.
import { describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { ALL_STYLE_FILES, CSS, STYLE_FILES } from './styles';

describe('Т.515: CSS за екранами', () => {
  it('index.css підключає кожен файл теки рівно раз', () => {
    expect([...STYLE_FILES].sort()).toEqual(ALL_STYLE_FILES);
    expect(new Set(STYLE_FILES).size).toBe(STYLE_FILES.length);
    expect(STYLE_FILES.length).toBeGreaterThanOrEqual(10);
  });

  it('index.html — без <style>, один <link> на index.css у <head> перед <body>', () => {
    expect(htmlRaw).not.toContain('<style');
    const links = [...htmlRaw.matchAll(/<link rel="stylesheet" href="([^"]+)" \/>/g)].map((m) => m[1]);
    expect(links).toEqual(['/src/styles/index.css']);
    expect(htmlRaw.indexOf('<link rel="stylesheet"')).toBeLessThan(htmlRaw.indexOf('</head>'));
  });

  it('палітра — першою (змінні :root до правил, що їх читають)', () => {
    expect(STYLE_FILES[0]).toBe('theme.css');
    const rules = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules.indexOf(':root {')).toBeLessThan(rules.indexOf('rgb(var(--'));
  });
});
