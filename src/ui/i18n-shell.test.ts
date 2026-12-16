// @vitest-environment jsdom
// п55.7 (Т.532, ADR-0301 п. 1–2, 11, 13): словник оболонки, вибір мови на старті, перенесення текстів у живу розмітку
// (`relang.ts`) і статичні тексти `index.html` — українською ті самі, що в розмітці, англійською — без кирилиці.
import { afterEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { LANG_KEY, initLang, lang, langFromBrowser, setLang, t, type Entry } from './i18n';
import { SHELL_UK } from './i18n/uk/shell';
import { SHELL_EN } from './i18n/en/shell';
import { STATIC_TEXTS, applyStaticTexts, retext } from './relang';

const CYR = /[Ѐ-ӿ]/;
/** Назви мов і підпис розділу — однакові в обох інтерфейсах (кожна мова — своєю мовою). */
const OWN_NAMES = new Set(['lang.title', 'lang.uk', 'lang.other', 'lang.otherTitle']);

afterEach(() => {
  setLang('uk');
  localStorage.removeItem(LANG_KEY);
});

const params = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();

describe('п55.7: словник shell', () => {
  it('ті самі ключі й {параметри}; en без кирилиці (крім назв мов); без «"», «<», «>», «&»', () => {
    expect(Object.keys(SHELL_EN).sort()).toEqual(Object.keys(SHELL_UK).sort());
    for (const [k, v] of Object.entries(SHELL_EN) as [string, Entry][]) {
      const u = (SHELL_UK as Readonly<Record<string, Entry>>)[k] as string;
      expect(typeof v, k).toBe('string');
      expect(v, k).not.toBe('');
      if (!OWN_NAMES.has(k)) expect(v, k).not.toMatch(CYR);
      expect(params(v as string), k).toEqual(params(u));
      for (const s of [v as string, u]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });
});

describe('п55.7: мова першого запуску (ADR-0301 п. 1–2)', () => {
  it('мова браузера: перша `en…` — англійська, інше — українська', () => {
    expect(langFromBrowser(['en-US', 'uk'])).toBe('en');
    expect(langFromBrowser(['EN'])).toBe('en');
    expect(langFromBrowser(['uk-UA', 'en'])).toBe('uk');
    expect(langFromBrowser(['de-DE'])).toBe('uk');
    expect(langFromBrowser([])).toBe('uk');
  });

  it('порядок: параметр адреси, далі вибір гравця, далі мова браузера', () => {
    expect(initLang('', ['en-GB'])).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    localStorage.setItem(LANG_KEY, 'uk');
    expect(initLang('', ['en-GB'])).toBe('uk');
    expect(initLang('?lang=en', ['uk'])).toBe('en');
    localStorage.setItem(LANG_KEY, 'xx');
    expect(initLang('', ['uk-UA'])).toBe('uk');
    expect(lang()).toBe('uk');
  });
});

describe('п55.7: перенесення текстів у живу розмітку', () => {
  it('retext міняє текст і текстові атрибути; обробники, стан і вставлене пізніше лишаються', () => {
    const root = document.createElement('div');
    root.innerHTML = '<h2 title="а">Привіт</h2><button id="b" aria-pressed="true" class="x">Так</button><p><b>1</b> раз</p>';
    let clicks = 0;
    const b = root.querySelector('button')!;
    b.onclick = () => clicks++;
    const img = document.createElement('img');
    img.id = 'late';
    root.querySelector('h2')!.before(img);
    retext(root, '<h2 title="a">Hello</h2><button id="b" aria-pressed="false" class="y">Yes</button><p><b>1</b> time</p>');
    expect(root.innerHTML).toBe(
      '<img id="late"><h2 title="a">Hello</h2><button id="b" aria-pressed="true" class="x">Yes</button><p><b>1</b> time</p>'
    );
    expect(root.querySelector('button')).toBe(b);
    b.click();
    expect(clicks).toBe(1);
  });

  it('index.html: кожне місце таблиці знайдено; українською — дослівно текст розмітки, яку не змінено', () => {
    document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1]!;
    const before = document.body.innerHTML;
    expect(STATIC_TEXTS).toHaveLength(70);
    const read = (sel: string, spot: string): string | null => {
      const n = document.querySelector(sel);
      if (n === null) return null;
      if (spot === 'title') return n.getAttribute('title');
      if (spot === 'aria') return n.getAttribute('aria-label');
      if (spot === 'label') return n.previousSibling?.nodeValue?.trim() ?? null;
      return [...n.childNodes].find((c) => c.nodeType === Node.TEXT_NODE && (c.nodeValue ?? '').trim() !== '')?.nodeValue?.trim() ?? null;
    };
    for (const [sel, key, spot] of STATIC_TEXTS) expect(read(sel, spot), sel + ' ' + spot).toBe(t(key));
    applyStaticTexts(document);
    expect(document.body.innerHTML).toBe(before);
    setLang('en');
    applyStaticTexts(document);
    for (const [sel, key, spot] of STATIC_TEXTS) {
      expect(read(sel, spot), sel + ' ' + spot).toBe(t(key));
      expect(read(sel, spot), sel).not.toMatch(CYR);
    }
    // поза таблицею в розмітці кирилиці немає: ні тексту, ні title / aria-label (скрипти й коментарі — не текст гравця)
    const left: string[] = [];
    const walk = (n: Node): void => {
      if (n.nodeType === Node.TEXT_NODE && CYR.test(n.nodeValue ?? '')) left.push(n.nodeValue ?? '');
      if (!(n instanceof Element) || n.tagName === 'SCRIPT') return;
      for (const a of ['title', 'aria-label']) if (CYR.test(n.getAttribute(a) ?? '')) left.push(n.getAttribute(a) ?? '');
      n.childNodes.forEach(walk);
    };
    walk(document.body);
    expect(left).toEqual([]);
    expect(document.getElementById('bfit')!.textContent).toBe('Whole Field');
    expect(document.getElementById('btn-day')!.textContent.trim()).toBe('+1 Day');
    expect(document.getElementById('money-chip')!.textContent).toBe('Balance: — ');
    setLang('uk');
    applyStaticTexts(document);
    expect(document.body.innerHTML).toBe(before);
  });
});
