// @vitest-environment jsdom
// п55.2 (Т.527, ADR-0301): модуль перекладу — t(), параметри, множина, мова з адреси; словник `en` перших екранів.
import { afterEach, describe, expect, it } from 'vitest';
import { initLang, lang, langFromSearch, plural, setLang, t } from './i18n';
import { START_UK } from './i18n/uk/start';
import { START_EN } from './i18n/en/start';

afterEach(() => {
  setLang('uk');
});

describe('п55.2: модуль перекладу', () => {
  it('мова за замовчуванням — українська; t() дає рядок словника uk', () => {
    expect(lang()).toBe('uk');
    expect(t('start.new')).toBe('Нова партія');
  });

  it('параметр адреси: ?lang=en — англійська, ?lang=uk чи інше — українська; <html lang> за мовою', () => {
    expect(langFromSearch('?lang=en')).toBe('en');
    expect(langFromSearch('?seed=1&lang=uk')).toBe('uk');
    expect(langFromSearch('?lang=de')).toBeNull();
    expect(langFromSearch('')).toBeNull();
    expect(initLang('?lang=en')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(t('start.new')).toBe('New Game');
    expect(initLang('?lang=fr')).toBe('uk');
    expect(document.documentElement.lang).toBe('uk');
  });

  it('параметри {назва} підставляються; невідомий лишається як є', () => {
    expect(t('start.version', { version: '1.2.3' })).toBe('Версія 1.2.3');
    expect(t('save.saved', { slot: 2 })).toBe('Збережено: слот 2.');
    expect(t('start.version')).toBe('Версія {version}');
    setLang('en');
    expect(t('save.loaded', { slot: 'Auto', clock: 'D3 08:00', money: 120 })).toBe('Loaded: slot Auto — D3 08:00, balance 120.');
  });

  it('множина — за Intl.PluralRules мови: українська one / few / many, англійська one / other', () => {
    const uk = { one: '{n} тік', few: '{n} тіки', many: '{n} тіків', other: '{n} тіка' };
    expect([1, 2, 5, 11, 21, 22, 1.5].map((n) => plural(uk, n))).toEqual([
      '{n} тік',
      '{n} тіки',
      '{n} тіків',
      '{n} тіків',
      '{n} тік',
      '{n} тіки',
      '{n} тіка',
    ]);
    setLang('en');
    const en = { one: '{n} tick', other: '{n} ticks' };
    expect([1, 2, 0].map((n) => plural(en, n))).toEqual(['{n} tick', '{n} ticks', '{n} ticks']);
    expect(plural({ one: 'a', other: 'b' }, 5)).toBe('b');
  });

  it('словник en: ті самі ключі, що uk, рядки непорожні й без кирилиці; ті самі {параметри}', () => {
    expect(Object.keys(START_EN).sort()).toEqual(Object.keys(START_UK).sort());
    const params = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const [k, v] of Object.entries(START_EN)) {
      expect(v, k).not.toBe('');
      expect(v, k).not.toMatch(/[Ѐ-ӿ]/);
      expect(params(v), k).toEqual(params(START_UK[k as keyof typeof START_UK]));
    }
  });
});
