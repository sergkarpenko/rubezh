// @vitest-environment jsdom
// п28.4 (ADR-0231): теми кольору — модуль вибору (src/ui/theme.ts) і палітри index.html: кожна тема перевизначає
// рівно ті змінні, що й чинна; правило контрасту генератора (scripts/assets/theme_palette_t283.py) виконано.
import { describe, expect, it, vi } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { CSS } from '../styles/styles';
import { THEMES, THEME_KEY, createTheme, type ThemeStore } from './theme';

const memStore = (init: Record<string, string> = {}): ThemeStore & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
};

describe('п28.4 theme: вибір теми', () => {
  it('шість тем у порядку кнопок, назви — рішення власника', () => {
    expect(THEMES.map((t) => t.name)).toEqual(['Неон + латунь', 'Світанок', 'Латунь і пара', 'Полудень', 'Лагуна', 'Оранжерея']);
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

// — палітри src/styles/theme.css —
const HTML = CSS;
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
const SENSE_SUM = 223622740; // кольори сенсу спільного :root (Т.705)
const NEON_SUM = 424521930;

// Т.705: кольори сенсу — другий :root теми (зелений «гаразд», червоний «лихо», золото…)
const sense = (): [string, RGB][] => {
  const at = CSS.indexOf('\n:root {', CSS.indexOf('Т.705: кольори сенсу'));
  return [...CSS.slice(at, CSS.indexOf('\n}', at)).matchAll(/(--[a-z]+-\d+[a-z]?): (\d+) (\d+) (\d+);/g)].map((m) => [
    m[1]!,
    [+m[2]!, +m[3]!, +m[4]!],
  ]);
};

describe('п28.4 src/styles/theme.css: палітри тем', () => {
  const neon = block('\n:root');
  const dark = { dawn: block(":root[data-theme='dawn']"), brass: block(":root[data-theme='brass']") };
  // Т.705 (ADR-0348): тло не темне; у блоці теми — ще й кольори сенсу (окремий :root), тут — лише палітра
  const painted = Object.fromEntries((['noon', 'lagoon', 'garden'] as const).map((id) => [id, block(`:root[data-theme='${id}']`)]));
  const palette = (t: Map<string, RGB>): Map<string, RGB> => new Map([...t].filter(([n]) => neon.has(n)));
  const themes = { ...dark, ...Object.fromEntries(Object.entries(painted).map(([id, t]) => [id, palette(t)])) };

  it('чинна тема — 88 змінних трьох родин; кожна тема перевизначає рівно їх', () => {
    expect(neon.size).toBe(88);
    expect([...neon.keys()].every((n) => /^--(accent|action|bg|cy-|am-|nk-)/.test(n))).toBe(true);
    expect(neon.get('--accent')).toEqual([0, 229, 255]);
    expect(neon.get('--action')).toEqual([255, 180, 84]);
    for (const t of Object.values(themes)) expect([...t.keys()].sort()).toEqual([...neon.keys()].sort());
  });

  it('правило контрасту «Світанку» й «Латуні»: темні не світліші за чинні, світлі не темніші (акценти — не нижче 7 : 1)', () => {
    for (const [id, t] of Object.entries(dark))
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

  it('Т.705: «Полудень», «Лагуна», «Оранжерея» — кожен колір тексту на тлі, панелі й плитці не нижче порогу генератора', () => {
    for (const [id, t] of Object.entries(painted))
      for (const [n, base] of neon) {
        if (oklchL(base) < 0.5) continue;
        for (const [surface, floor] of [
          ['--bg', 7],
          ['--nk-26', 4.5],
          ['--nk-30', 4.5],
        ] as const) {
          const need = Math.min(contrast(base, neon.get(surface)!), floor);
          expect(contrast(t.get(n)!, t.get(surface)!), `${id} ${n} на ${surface}`).toBeGreaterThanOrEqual(need - 1e-9);
        }
      }
  });

  it('Т.705: кольори сенсу — нові теми перевизначають усі, читабельні на тлі, панелі й плитці; темні теми — жодного', () => {
    expect(sense().length).toBeGreaterThanOrEqual(30);
    for (const [n, base] of sense()) {
      for (const t of Object.values(dark)) expect(t.has(n), n).toBe(false);
      for (const [id, t] of Object.entries(painted))
        for (const surface of ['--bg', '--nk-26', '--nk-30']) {
          const need = Math.min(contrast(base, neon.get(surface)!), 4.5);
          expect(contrast(t.get(n)!, t.get(surface)!), `${id} ${n} на ${surface}`).toBeGreaterThanOrEqual(need - 1e-9);
        }
    }
  });

  it('Т.705: «Полудень» — світла схема для системних елементів, решта — темна', () => {
    const noon = CSS.slice(CSS.indexOf(":root[data-theme='noon'] {"));
    expect(noon.slice(0, noon.indexOf('}'))).toContain('color-scheme: light;');
    expect(CSS.match(/color-scheme:/g)).toHaveLength(2);
  });

  it('Т.705: смужка кнопки нової теми — її --accent, --action і --bg', () => {
    const hex = (c: RGB): string => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
    for (const { id, swatch } of THEMES)
      expect(swatch, id).toEqual(id in painted ? ['--accent', '--action', '--bg'].map((n) => hex(painted[id]!.get(n)!)) : undefined);
  });

  // колір тексту — змінною: літерал лишається світлим і у світлій темі. Виняток — текст поверх картини чи на власному тлі
  it('Т.705: літерал кольору тексту — лише на власному тлі чи поверх картини', () => {
    const own = [
      '#base-view .bv-actions button.danger:not(.bv-icon-btn)',
      '#bturn .ts-bust::after',
      '#campaign-victory .btn-play-again',
      '#campaign-defeat .btn-play-again',
      '.chain-step.done .chain-pic::after',
      '.help-district',
      '#btn-help-close',
      '.goal-siege .siege-bar i.done',
      '.lo-brief .lo-cap b',
      '.lo-brief .lo-cap span',
      '.itm-n',
      '.lack-face.champ', // п75.4: ★ «чемпіона» на темному колі, як обличчя трофеїв
      '.sci-badge.ok',
      '.pf-title', // ADR-0358: ім'я й звання — поверх великого портрета
      '.pf-rank',
      '.pf-role',
      '.pf-cross', // «✝» — поверх портрета (картка пам'яті, найкращий у бою)
      '.rbest-dead > .bp::after',
      '.pf-hp > b', // число на смужці HP з власним темним тлом
    ];
    const found = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /(?<![-\w])color:\s*(#|rgba?\(\s*\d)/.test(m[2]!))
      .map((m) => m[1]!.trim().replace(/\s+/g, ' '));
    expect(found.sort()).toEqual(own.sort());
  });

  // аудит PR #605: пари «колір і тло» одного правила CSS — не нижче, ніж у чинній, або не нижче 7 : 1
  it('текст на тлі в одному правилі CSS — контраст не нижчий за min(чинна, 7 : 1; нові теми — 4,5 : 1)', () => {
    const style = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    // кольори сенсу (Т.705): темні теми беруть їх зі спільного :root
    const base = new Map([...sense(), ...neon]);
    let pairs = 0;
    for (const m of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const fg = /(?<![-\w])color:\s*rgb\(var\((--[\w-]+)\)\)\s*;/.exec(m[2]!)?.[1];
      const bg = /background(?:-color)?:\s*rgb\(var\((--[\w-]+)\)\)\s*;/.exec(m[2]!)?.[1];
      if (!fg || !bg) continue;
      pairs++;
      const own = contrast(base.get(fg)!, base.get(bg)!);
      for (const [id, vars] of Object.entries({ ...dark, ...painted })) {
        const t = new Map([...base, ...vars]);
        const need = Math.min(own, id in dark ? 7 : 4.5); // Т.705: на світлішому тлі нових тем — 4,5 : 1 (ADR-0348)
        expect(contrast(t.get(fg)!, t.get(bg)!), `${id} ${m[1]!.trim()}`).toBeGreaterThanOrEqual(need - 0.01);
      }
    }
    expect(pairs).toBeGreaterThanOrEqual(9);
  });

  // аудит PR #605: значення чинної теми закріплено (звірка з main — `theme_palette_t283.py verify e59421e`)
  it('чинна тема — значення main (88 змінних)', () => {
    const sum = [...neon].reduce((a, [n, [r, g, b]], i) => (a * 31 + i + r * 7 + g * 13 + b * 17 + n.length) % 1_000_000_007, 0);
    expect(sum).toBe(NEON_SUM);
    // Т.705: кольори сенсу — колишні літерали (hex у коментарі рядка), тож темні теми не змінились
    const at = CSS.indexOf('\n:root {', CSS.indexOf('Т.705: кольори сенсу'));
    const lines = CSS.slice(at, CSS.indexOf('\n}', at)).match(/--[a-z]+(?:-\d+[a-z]?)?: .*/g)!;
    const text = lines.map((l) => l.replace(/\s+/g, ' ')).join('\n');
    expect([...text].reduce((a, c) => (a * 31 + c.codePointAt(0)!) % 1_000_000_007, 0)).toBe(SENSE_SUM);
  });

  it('скрипт у <head> знає всі теми, крім чинної', () => {
    const head = htmlRaw.slice(0, htmlRaw.indexOf('</head>'));
    const ids = [...head.matchAll(/t === '([a-z]+)'/g)].map((m) => m[1]);
    expect(ids).toEqual(THEMES.filter((t) => t.id !== 'neon').map((t) => t.id));
  });
});
