// @vitest-environment jsdom
// п55.6а (Т.531), п55.6б (Т.544), ADR-0301: словник «Як грати» і схем — ті самі ключі, параметри й розмітка в обох мовах;
// усі сім вкладок і схеми англійською — без кирилиці.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { setLang, type Entry } from './i18n';
import { HELP_UK } from './i18n/uk/help';
import { HELP_EN } from './i18n/en/help';
import { HELP_KEYS, createHelp } from './help';
import {
  apScheme,
  betrayalScheme,
  coverScheme,
  firstDayScheme,
  gateChainScheme,
  goalsScheme,
  probeCycleScheme,
  siegeScheme,
} from './help-schemes';
import { SIEGE_ASSAULT_DAYS, SIEGE_DAYS } from '../core/siege';
import { FINALE_ESCORT_BY_PRESET } from '../core/third-goal';
import { THEMES as MUSIC_THEMES } from './music';

const CYR = /[Ѐ-ӿ]/;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const tags = (s: string): string[] => (s.match(/<\/?\w+[^>]*>/g) ?? []).map((m) => m.replace(/^(<\/?\w+).*$/, '$1>'));
const UK: Readonly<Record<string, Entry>> = HELP_UK;
const EN: Readonly<Record<string, Entry>> = HELP_EN;

beforeAll(() => {
  document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
});
afterEach(() => setLang('uk'));

const pane = (id: string): string => document.getElementById('help-' + id)!.innerHTML;

describe('п55.6а: словник «Як грати» uk / en', () => {
  it('ті самі ключі; рядки непорожні, en — без кирилиці, ті самі {параметри} і теги розмітки; без «"»', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(UK).sort());
    for (const [k, v] of Object.entries(EN)) {
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(s, k).not.toMatch(/"/); // підписи схем ідуть в атрибут aria-label
      }
      expect(params(forms(v).join(' ')), k).toEqual(params(forms(UK[k]).join(' ')));
      expect(tags(forms(v).join(' ')), k).toEqual(tags(forms(UK[k]).join(' ')));
    }
  });

  it('англійською: рамка, сім вкладок і схеми — без кирилиці й без {параметрів}', () => {
    setLang('en');
    createHelp({ storageOk: () => true, slotsEmpty: () => true });
    const head = document.querySelector('#help-screen .help-head')!.innerHTML;
    const schemes = [
      apScheme(),
      betrayalScheme(),
      coverScheme(),
      firstDayScheme(),
      gateChainScheme(),
      goalsScheme(),
      probeCycleScheme(),
      siegeScheme(),
    ];
    const tabs = ['basics', 'battle', 'growth', 'city', 'story', 'decisions', 'foes'].map(pane);
    for (const s of [head, ...tabs, ...schemes]) {
      expect(s).not.toMatch(CYR);
      expect(s).not.toMatch(/\{\w+\}/);
    }
    expect(head).toContain('How to Play');
    expect(document.getElementById('btn-help-close')!.textContent).toBe('Play');
    expect(HELP_KEYS.map(([, , w]) => w)).toContain('end turn');
    expect(pane('battle')).toContain('title="overwatch"');
    expect(pane('battle')).toContain('<b>‘Temper’</b>'); // назва зброї без типу — як «Гарт» українською
    expect(pane('growth')).toContain('“Recruit” → “Fighter” → “Sergeant” → “Veteran”');
    expect(pane('basics')).toContain('Slums'); // ★ район — мовою інтерфейсу
    expect(pane('city')).toContain('title="Civilian Rescue"'); // сцена інциденту — назва в підказці
    expect(pane('story')).toContain('“Neon Bay”');
    expect(pane('foes')).toContain('title="Queen"'); // бюст боса — назва типу в підказці (коротко, як у каталозі)
    expect(pane('foes')).toContain('<b>Brood Queen</b>: HP');
  });

  it('назви тем музики: український рядок словника — та сама назва, що в `THEMES` music.ts (кожна тема має ключ)', () => {
    const names = [...MUSIC_THEMES.start, ...MUSIC_THEMES.geo, ...MUSIC_THEMES.battle].map((th) => th.name);
    const tracks = Object.entries(HELP_UK)
      .filter(([k]) => k.startsWith('help.track.'))
      .map(([, v]) => v);
    expect([...new Set(names)].sort()).toEqual([...tracks].sort());
  });

  it('англійською: порядкові доби облоги — 4th, 8th, 10th; множина — one / other', () => {
    setLang('en');
    const ord = (n: number): string => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
    const s = siegeScheme();
    expect(s).toContain(
      SIEGE_ASSAULT_DAYS.map(ord)
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1') + ' day'
    );
    expect(s).toContain('Last Stand: ' + ord(SIEGE_DAYS) + ' day');
    expect(s).toContain('for ' + SIEGE_DAYS + ' days');
  });
});

// п60.2 (Т.588, ADR-0316 EARS 1, 3): кнопки-значки шапки й бою — значком у рамці кнопки поруч зі словом, трьома мовами
// п70.5 (Т.670, ADR-0334): супровід Аватара на «складному» — окреме число трьома мовами
describe('п70.5: «Джерело Голосу» — число «складного»', () => {
  it.each([
    ['uk', `, на «складному» — ${FINALE_ESCORT_BY_PRESET.складний}`],
    ['en', `, on “Hard” — ${FINALE_ESCORT_BY_PRESET.складний}`],
    ['de', `, „Schwer“ — ${FINALE_ESCORT_BY_PRESET.складний}`],
  ] as const)('%s', (lang, text) => {
    setLang(lang);
    createHelp({ storageOk: () => true, slotsEmpty: () => true });
    expect(document.getElementById('help-story')!.textContent).toContain(text);
  });
});

describe('п60.2: значки кнопок у «Як грати»', () => {
  const icons = (id: string): number => document.getElementById('help-' + id)!.querySelectorAll('svg.btn-word-icon').length;
  it.each(['uk', 'en', 'de'] as const)(
    '%s: «Час і старт» — 3, «Бій» — 2 (Т.717: і «На весь екран»), «Місто» — 2; без {параметрів}',
    (lang) => {
      setLang(lang);
      createHelp({ storageOk: () => true, slotsEmpty: () => true });
      expect([icons('basics'), icons('battle'), icons('city')]).toEqual([3, 2, 2]);
      for (const id of ['basics', 'battle', 'city']) expect(pane(id)).not.toMatch(/\{\w+Icon\}/);
      const svg = document.querySelector('#help-basics svg.btn-word-icon')!;
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.nextSibling?.textContent?.charAt(0)).toMatch(/[«“„]/); // значок — перед назвою в лапках
      for (const id of ['basics', 'battle', 'city'])
        for (const ic of document.querySelectorAll(`#help-${id} svg.btn-word-icon`))
          expect(ic.parentElement!.classList.contains('nobr')).toBe(true); // glued
    }
  );
});
