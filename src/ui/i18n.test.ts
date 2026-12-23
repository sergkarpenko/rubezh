// @vitest-environment jsdom
// п55.2 (Т.527, ADR-0301): модуль перекладу — t(), параметри, множина, мова з адреси; словник `en` перших екранів.
import { afterEach, describe, expect, it } from 'vitest';
import { initLang, lang, langFromSearch, plural, setLang, t } from './i18n';
import { START_UK } from './i18n/uk/start';
import { START_EN } from './i18n/en/start';
import { THEMES } from './theme';
import { createScreens, type ScreensDeps } from './screens';
import { createSettings } from './settings';
import { createSavePanel } from './save-panel';
import { createParty } from '../core/save';

afterEach(() => {
  setLang('uk');
});

describe('п55.2: модуль перекладу', () => {
  it('мова за замовчуванням — українська; t() дає рядок словника uk', () => {
    expect(lang()).toBe('uk');
    expect(t('start.new')).toBe('Нова партія');
  });

  it('параметр адреси: ?lang=en — англійська, ?lang=de — німецька, ?lang=uk чи інше — українська; <html lang> за мовою', () => {
    expect(langFromSearch('?lang=en')).toBe('en');
    expect(langFromSearch('?seed=1&lang=uk')).toBe('uk');
    expect(langFromSearch('?lang=de')).toBe('de'); // п56.2 (ADR-0303 п. 13)
    expect(langFromSearch('?lang=fr')).toBeNull();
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

describe('п55.2: словники в розмітці й назви тем', () => {
  it('рядки обох словників ідуть в innerHTML і атрибути без екранування — без «"», «<», «>», «&»', () => {
    for (const [k, v] of [...Object.entries(START_UK), ...Object.entries(START_EN)]) expect(v, k).not.toMatch(/["<>&]/);
  });

  it('назви тем у словнику uk — ті самі, що THEMES (м’який перенос — лише для вузької кнопки)', () => {
    for (const th of THEMES) expect(START_UK[`settings.theme.${th.id}`].replaceAll('\u00AD', '')).toBe(th.name);
  });
});

describe('п55.2: перші екрани англійською (?lang=en)', () => {
  it('стартовий екран, «Меню», «Налаштування» і слот «Збереження» — англійською, без кирилиці поза назвами віх', () => {
    setLang('en');
    document.body.innerHTML =
      '<header id="topbar"></header><main id="layout"></main>' +
      ['start-screen', 'new-game-dialog', 'game-menu', 'exit-confirm', 'settings-dialog']
        .map((i) => `<section id="${i}"></section>`)
        .join('') +
      '<section id="scenario-dialog"></section><section id="save-dialog"><h2>Збереження</h2><div id="save-panel"></div><button id="btn-save-close">Закрити</button></section>';
    const deps: ScreensDeps = {
      version: '1.0.0',
      hasSaves: () => true,
      continueDisabledReason: () => '',
      onNewGame: () => undefined,
      onContinue: () => false,
      onScenario: () => false,
      onHelp: () => undefined,
      onSettings: () => undefined,
      onSave: () => undefined,
      hasUnsavedChanges: () => false,
      onExitToStart: () => undefined,
    };
    createScreens(deps).render();
    const toggle = { enabled: () => true, toggle: () => true };
    createSettings({
      sound: toggle,
      music: toggle,
      tutorial: toggle,
      ambient: toggle,
      theme: { current: () => 'neon', set: () => undefined },
    });
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    const lines: string[] = [];
    const panel = createSavePanel({
      getParty: () => createParty(42),
      adoptLoaded: () => undefined,
      inBattle: () => false,
      interceptBusy: () => false,
      isGameOver: () => false,
      journal: (s) => lines.push(s),
      renderAll: () => undefined,
    });
    panel.save(1);
    expect(document.getElementById('btn-start-new')!.textContent).toBe('New Game');
    expect(document.getElementById('btn-start-continue')!.title).toBe('Load the latest saved game');
    expect(document.getElementById('settings-sound')!.textContent).toBe('Sound');
    expect(document.getElementById('slot-1')!.getAttribute('aria-label')).toMatch(/^D1 00:00 · seed 42 · 300 · \d+ op\. · /);
    expect(lines).toEqual(['Saved: slot 1.']);
    document.getElementById('scenario-dialog')!.remove(); // назви й описи віх — з ядра, п55.5
    // value радіокнопок складності — ідентифікатори пресету (DifficultyPreset), не текст
    expect(document.body.innerHTML.replace(/ value="[^"]*"/g, '')).not.toMatch(/[\u0400-\u04FF]/);
  });
});
