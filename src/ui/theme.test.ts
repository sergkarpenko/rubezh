// @vitest-environment jsdom
// п28.4 (ADR-0231): теми кольору — модуль вибору (src/ui/theme.ts) і палітри index.html: кожна тема перевизначає
// рівно ті змінні, що й чинна; правило контрасту генератора (scripts/assets/theme_palette_t283.py) виконано.
import { describe, expect, it, vi } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { THEMES, THEME_KEY, createTheme, type ThemeStore } from './theme';

const memStore = (init: Record<string, string> = {}): ThemeStore & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('п28.4 theme: вибір теми', () => {
  it('три теми в порядку кнопок, назви — рішення власника', () => {
    expect(THEMES.map((t) => t.name)).toEqual(['Неон + латунь', 'Світанок', 'Латунь і пара']);
    expect(THEME_KEY).toBe('rubezh.settings.theme');
  });

  it('без збереженого вибору — чинна «Неон + латунь»; data-theme на <html>, рамка теми', () => {
    const root = document.createElement('html');
    const onApply = vi.fn();
    const t = createTheme({ store: memStore(), root, onApply });
    expect(t.current()).toBe('neon');
    expect(root.dataset.theme).toBe('neon');
    expect(onApply).toHaveBeenCalledWith('neon');
  });

  it('збережений вибір відновлюється; невідоме значення — чинна тема', () => {
    const root = document.createElement('html');
    expect(createTheme({ store: memStore({ [THEME_KEY]: 'brass' }), root }).current()).toBe('brass');
    expect(root.dataset.theme).toBe('brass');
    expect(createTheme({ store: memStore({ [THEME_KEY]: 'light' }), root }).current()).toBe('neon');
  });

  it('set перефарбовує одразу і зберігає поза сейвом; невідомий id — без змін', () => {
    const root = document.createElement('html');
    const store = memStore();
    const onApply = vi.fn();
    const t = createTheme({ store, root, onApply });
    t.set('dawn');
    expect([t.current(), root.dataset.theme, store.data[THEME_KEY]]).toEqual(['dawn', 'dawn', 'dawn']);
    expect(onApply).toHaveBeenLastCalledWith('dawn');
    t.set('night' as never);
    expect(t.current()).toBe('dawn');
  });

  it('зламане сховище — тихо: чинна тема на старті, вибір діє до перезавантаження', () => {
    const root = document.createElement('html');
    const broken: ThemeStore = {
      getItem: () => {
        throw new Error('немає сховища');
      },
      setItem: () => {
        throw new Error('немає сховища');
      },
    };
    const t = createTheme({ store: broken, root });
    expect(t.current()).toBe('neon');
    expect(() => t.set('brass')).not.toThrow();
    expect(root.dataset.theme).toBe('brass');
    expect(createTheme({ store: null, root }).current()).toBe('neon');
  });

  it('типово — localStorage і document.documentElement', () => {
    localStorage.setItem(THEME_KEY, 'dawn');
    createTheme();
    expect(document.documentElement.dataset.theme).toBe('dawn');
    localStorage.removeItem(THEME_KEY);
    delete document.documentElement.dataset.theme;
  });
});

// — палітри index.html —
const HTML = htmlRaw;
type RGB = [number, number, number];
function block(sel: string): Map<string, RGB> {
  const at = HTML.indexOf(sel + ' {');
  expect(at, sel).toBeGreaterThan(0);
  const body = HTML.slice(at, HTML.indexOf('}', at));
  return new Map([...body.matchAll(/(--[a-z0-9-]+): (\d+) (\d+) (\d+);/g)].map((m) => [m[1]!, [+m[2]!, +m[3]!, +m[4]!] as RGB]));
}
const lin = (c: number): number => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]: RGB): number => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a: RGB, b: RGB): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
// світлота OKLCH — як у генераторі (поріг 0,5 ділить змінні на «світлі» й «темні»)
const oklab = ([r, g, b]: RGB): [number, number, number] => {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const oklchL = (c: RGB): number => oklab(c)[0];
const hue = (c: RGB): number => (Math.atan2(oklab(c)[2], oklab(c)[1]) * 180) / Math.PI;
const FLOOR = 7 * (0.025 + 0.05) - 0.05; // яскравість кольору з контрастом 7 : 1 на темному тлі до 0,025 (генератор)
// контрольна сума значень :root чинної теми (main e59421e); нова змінна чи інше значення — оновити свідомо
const NEON_SUM = 424521930;

describe('п28.4 index.html: палітри тем', () => {
  const neon = block('      :root');
  const themes = { dawn: block(":root[data-theme='dawn']"), brass: block(":root[data-theme='brass']") };

  it('чинна тема — 88 змінних трьох родин; кожна тема перевизначає рівно їх', () => {
    expect(neon.size).toBe(88);
    expect([...neon.keys()].every((n) => /^--(accent|action|bg|cy-|am-|nk-)/.test(n))).toBe(true);
    expect(neon.get('--accent')).toEqual([0, 229, 255]);
    expect(neon.get('--action')).toEqual([255, 180, 84]);
    for (const t of Object.values(themes)) expect([...t.keys()].sort()).toEqual([...neon.keys()].sort());
  });

  it('правило контрасту: темні не світліші за чинні, світлі не темніші (акценти — не нижче 7 : 1)', () => {
    for (const [id, t] of Object.entries(themes))
      for (const [n, base] of neon) {
        const v = t.get(n)!;
        const accent = !n.startsWith('--nk-') && n !== '--bg';
        if (oklchL(base) < 0.5) expect(lum(v), id + n).toBeLessThanOrEqual(lum(base) + 1e-9);
        else expect(lum(v), id + n).toBeGreaterThanOrEqual(Math.min(lum(base), accent ? FLOOR : 1) - 1e-9);
      }
  });

  it('ключові пари тексту в кожній темі — не нижче 7 : 1', () => {
    for (const [id, t] of Object.entries({ neon, ...themes })) {
      expect(contrast(t.get('--accent')!, t.get('--bg')!), id).toBeGreaterThanOrEqual(7);
      expect(contrast(t.get('--action')!, t.get('--bg')!), id).toBeGreaterThanOrEqual(7);
      expect(contrast(t.get('--nk-20')!, t.get('--action')!), id + ': текст обраної кнопки').toBeGreaterThanOrEqual(7);
    }
  });

  it('головна дія відрізняється від акценту відтінком не менш як на 30°', () => {
    for (const [id, t] of Object.entries({ neon, ...themes })) {
      const d = Math.abs(hue(t.get('--accent')!) - hue(t.get('--action')!)) % 360;
      expect(Math.min(d, 360 - d), id).toBeGreaterThanOrEqual(30);
    }
  });

  // аудит PR #605: пари «колір і тло» одного правила CSS — не нижче, ніж у чинній, або не нижче 7 : 1
  it('текст на тлі в одному правилі CSS — контраст не нижчий за min(чинна, 7 : 1)', () => {
    const style = HTML.slice(HTML.indexOf('<style>'), HTML.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
    let pairs = 0;
    for (const m of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const fg = /(?<![-\w])color:\s*rgb\(var\((--[\w-]+)\)\)\s*;/.exec(m[2]!)?.[1];
      const bg = /background(?:-color)?:\s*rgb\(var\((--[\w-]+)\)\)\s*;/.exec(m[2]!)?.[1];
      if (!fg || !bg) continue;
      pairs++;
      const base = Math.min(contrast(neon.get(fg)!, neon.get(bg)!), 7);
      for (const [id, t] of Object.entries(themes))
        expect(contrast(t.get(fg)!, t.get(bg)!), `${id} ${m[1]!.trim()}`).toBeGreaterThanOrEqual(base - 0.01);
    }
    expect(pairs).toBeGreaterThanOrEqual(9);
  });

  // аудит PR #605: значення чинної теми закріплено (звірка з main — `theme_palette_t283.py verify e59421e`)
  it('чинна тема — значення main (88 змінних)', () => {
    const sum = [...neon].reduce((a, [n, [r, g, b]], i) => (a * 31 + i + r * 7 + g * 13 + b * 17 + n.length) % 1_000_000_007, 0);
    expect(sum).toBe(NEON_SUM);
  });

  it('скрипт у <head> знає всі теми, крім чинної', () => {
    const head = HTML.slice(0, HTML.indexOf('<style>'));
    const ids = [...head.matchAll(/t === '([a-z]+)'/g)].map((m) => m[1]);
    expect(ids).toEqual(THEMES.filter((t) => t.id !== 'neon').map((t) => t.id));
  });
});
