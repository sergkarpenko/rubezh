// @vitest-environment jsdom
// п55.6а (Т.531, ADR-0301): словник «Як грати» (рамка, «Основи», «Бій», «Розвиток») і схем — ті самі ключі, параметри
// й розмітка в обох мовах; ці вкладки й усі схеми англійською — без кирилиці.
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

  it('англійською: рамка, «Основи», «Бій», «Розвиток» і схеми — без кирилиці й без {параметрів}', () => {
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
    for (const s of [head, pane('basics'), pane('battle'), pane('growth'), ...schemes]) {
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
