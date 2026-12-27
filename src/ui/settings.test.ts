// @vitest-environment jsdom
// П12.3 (ADR-0065/0059): тести вікна «Налаштування» — відкриття/зміна/закриття,
// збереження між сесіями сховища (localStorage поза сейвом, ADR-0026),
// фолбек-міграція rubezh.sound → rubezh.settings.sound (вибір користувача
// не губиться), контракт «тихо» на зламаному сховищі (ADR-0059). Тумблер —
// справжній аудіо-модуль (єдине джерело стану); jsdom без WebAudio —
// typeof-гейт no-op. Перехід екранів — без rAF (ADR-0029).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSound, SOUND_KEY, type SoundStore } from './audio';
// П14.8 (ADR-0073): тумблер «Анімація» — справжній ambient-модуль (єдине
// джерело стану, патерн звуку); jsdom без rAF — typeof-гейт no-op.
import type { ThemeId } from './theme';
import { AMBIENT_KEY, createAmbient, type AmbientStore } from './ambient';
import {
  createSettings,
  MOTION_NOTE,
  SETTINGS_NOTE,
  SOUND_NOTE,
  AMBIENT_NOTE,
  THEME_NOTE,
  TUTORIAL_NOTE,
  themeSwatchColors,
  type SettingsAmbient,
  type SettingsSound,
  type SettingsTheme,
} from './settings';

// Скелет — той самий id, що й в index.html (контент генерує модуль).
const SKELETON = '<section id="settings-dialog" class="hidden"></section>';

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const btn = (id: string): HTMLButtonElement => $(id) as HTMLButtonElement;
const visible = (id: string): boolean => !$(id).classList.contains('hidden');

let rafCalls = 0;

// Мок-тумблер (стан без сховища) — для перевірки, що вікно лише читає/перемикає.
const mockSound = (on: boolean): SettingsSound & { set(v: boolean): void } => {
  const s = {
    value: on,
    enabled: () => s.value,
    toggle: () => {
      s.value = !s.value;
      return s.value;
    },
    set: (v: boolean) => {
      s.value = v;
    },
  };
  return s;
};

// П14.8: мок-тумблер ambient — той самий контракт, що й звук.
const mockAmbient = (on: boolean): SettingsAmbient & { set(v: boolean): void } => {
  const s = {
    value: on,
    enabled: () => s.value,
    toggle: () => {
      s.value = !s.value;
      return s.value;
    },
    set: (v: boolean) => {
      s.value = v;
    },
  };
  return s;
};

// П14.8: справжній ambient-модуль у вікні — deps без rAF (typeof-гейт jsdom:
// 0 кадрів; тумблер працює без планувальника).
const ambientNoRaf = (store?: AmbientStore) =>
  createAmbient({
    hasRaf: () => false,
    schedule: () => 0,
    cancel: () => {},
    now: () => 0,
    visible: () => true,
    active: () => true,
    repaint: () => {},
    store,
  });

// Сховище, що кидає (приватний режим) — контракт «тихо» (ADR-0059).
const boomStore = (): SoundStore => {
  const boom = (): never => {
    throw new Error('storage blocked');
  };
  return { read: boom, write: boom };
};

beforeEach(() => {
  document.body.innerHTML = SKELETON;
  localStorage.clear();
  rafCalls = 0;
  vi.stubGlobal('requestAnimationFrame', () => {
    rafCalls++;
  });
});

describe('П12.3: вікно «Налаштування» — відкриття/зміна/закриття (ADR-0065)', () => {
  it('open/close/isOpen: перемикання класу, контент — секція «Звук» з тумблером', () => {
    const settings = createSettings({ sound: mockSound(true), ambient: mockAmbient(true) });
    expect(settings.isOpen()).toBe(false);
    settings.open();
    expect(visible('settings-dialog')).toBe(true);
    expect(settings.isOpen()).toBe(true);
    expect($('settings-dialog').textContent).toContain('Налаштування');
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true'); // підпис мігрував з топбара
    // Т.603 (рішення власника «А»): тумблер — role="switch" з назвою без «: увімк» і доріжкою (стан — aria-checked)
    expect(btn('settings-sound').getAttribute('role')).toBe('switch');
    expect(btn('settings-sound').textContent).toBe('Звук');
    expect(btn('settings-sound').querySelector('.settings-switch-track')?.getAttribute('aria-hidden')).toBe('true');
    settings.close();
    expect(visible('settings-dialog')).toBe(false);
    expect(settings.isOpen()).toBe(false);
  });

  it('Т.268 (254 (в)): відкривається з верху — фокус на «Закрити» без прокрутки, scrollTop 0', () => {
    const settings = createSettings({ sound: mockSound(true), ambient: mockAmbient(true) });
    const focus = vi.spyOn(btn('settings-close'), 'focus');
    $('settings-dialog').scrollTop = 40;
    settings.open();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect($('settings-dialog').scrollTop).toBe(0);
    expect(document.activeElement).toBe(btn('settings-close'));
  });

  it('тумблер: click перемикає через аудіо-модуль, підпис синхронізується', () => {
    const sound = mockSound(true);
    const toggle = vi.spyOn(sound, 'toggle');
    const settings = createSettings({ sound, ambient: mockAmbient(true) });
    settings.open();
    btn('settings-sound').click();
    expect(toggle).toHaveBeenCalledTimes(1); // єдине джерело стану — аудіо-модуль
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false');
    btn('settings-sound').click();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
    settings.close();
  });

  it('render(): зовнішня зміна стану відображається при наступному open', () => {
    const sound = mockSound(false);
    const settings = createSettings({ sound, ambient: mockAmbient(true) });
    settings.open();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false');
    settings.close();
    sound.set(true); // стан змінили поза вікном
    settings.open();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
  });

  it('відкриття/тумблер/закриття — без rAF-анімацій (0 викликів, ADR-0029)', () => {
    const settings = createSettings({ sound: mockSound(true), ambient: mockAmbient(true) });
    settings.open();
    btn('settings-sound').click();
    btn('settings-close').click();
    settings.open();
    settings.close();
    expect(rafCalls).toBe(0);
  });
});

describe('П12.3: персист поза сейвом і фолбек rubezh.sound (ADR-0026/0059)', () => {
  it('стан зберігається між сесіями сховища: ключ rubezh.settings.sound', () => {
    localStorage.setItem(SOUND_KEY, '0'); // минула сесія вимкнула звук
    const s1 = createSound({ makeContext: () => null }); // типова фабрика (browserStore)
    const w1 = createSettings({ sound: s1, ambient: mockAmbient(true) });
    w1.open();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false');
    btn('settings-sound').click(); // увімкнули — одразу в localStorage
    expect(localStorage.getItem(SOUND_KEY)).toBe('1');
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
    // «нова сесія браузера»: свіжі звук і вікно читають той самий ключ
    const s2 = createSound({ makeContext: () => null });
    const w2 = createSettings({ sound: s2, ambient: mockAmbient(true) });
    w2.open();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
  });

  it('фолбек-міграція rubezh.sound: вибір користувача не губиться, дублікат прибирається', () => {
    localStorage.setItem('rubezh.sound', '0'); // ключ топбара П11.7, нового нема
    const s = createSound({ makeContext: () => null });
    const w = createSettings({ sound: s, ambient: mockAmbient(true) });
    w.open();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false'); // фолбек прочитано
    expect(s.enabled()).toBe(false);
    btn('settings-sound').click(); // перший запис мігрує у новий формат
    expect(localStorage.getItem(SOUND_KEY)).toBe('1');
    expect(localStorage.getItem('rubezh.sound')).toBeNull(); // старий ключ не лишається
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
  });

  it('дефолт: обидва ключі відсутні — звук увімкнено', () => {
    const s = createSound({ makeContext: () => null });
    createSettings({ sound: s, ambient: mockAmbient(true) }).open();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('true');
  });

  it('зламане сховище — тихо: вікно працює, винятків нема (ADR-0059)', () => {
    const s = createSound({ makeContext: () => null, store: boomStore() });
    const w = createSettings({ sound: s, ambient: mockAmbient(true) });
    expect(() => w.open()).not.toThrow();
    expect(visible('settings-dialog')).toBe(true);
    expect(() => btn('settings-sound').click()).not.toThrow();
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false'); // у сесії тумблер працює
    expect(() => w.close()).not.toThrow();
    expect(visible('settings-dialog')).toBe(false);
  });
});

describe('П14.8 (ADR-0073): секція «Анімація» — тумблер ambient поза сейвом', () => {
  it('дефолт увімк; click перемикає через ambient-модуль, підпис і персист синхронізуються', () => {
    const ambient = ambientNoRaf(); // справжній модуль — єдине джерело стану
    const settings = createSettings({ sound: mockSound(true), ambient });
    settings.open();
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('true');
    expect(ambient.enabled()).toBe(true); // дефолт — увімкнено (ADR-0073 п.3)
    btn('settings-ambient').click();
    expect(ambient.enabled()).toBe(false); // стан змінив ambient-модуль, не вікно
    expect(localStorage.getItem(AMBIENT_KEY)).toBe('0'); // одразу в localStorage поза сейвом (ADR-0026)
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('false');
    btn('settings-ambient').click();
    expect(localStorage.getItem(AMBIENT_KEY)).toBe('1');
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('true');
  });

  it('персист між сесіями: минула сесія вимкнула — нова читає «0» (без перезапуску гри)', () => {
    localStorage.setItem(AMBIENT_KEY, '0');
    const w1 = createSettings({ sound: mockSound(true), ambient: ambientNoRaf() });
    w1.open();
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('false'); // вибір користувача пережив сесію
    // «нова сесія» з тим самим сховищем
    const w2 = createSettings({ sound: mockSound(true), ambient: ambientNoRaf() });
    w2.open();
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('false');
  });

  it('render(): зовнішня зміна стану ambient відображається при наступному open', () => {
    const ambient = mockAmbient(false);
    const settings = createSettings({ sound: mockSound(true), ambient });
    settings.open();
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('false');
    settings.close();
    ambient.set(true); // стан змінили поза вікном (toggle у ambient-модулі)
    settings.open();
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('true');
  });

  it('зламане сховище — тихо: вікно працює, винятків нема (контракт ADR-0059)', () => {
    const ambient = ambientNoRaf(boomStore());
    const w = createSettings({ sound: mockSound(true), ambient });
    expect(() => w.open()).not.toThrow();
    expect(() => btn('settings-ambient').click()).not.toThrow();
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('false'); // у сесії тумблер працює
  });

  it('вікно (відкриття/звук/закриття) — без rAF-анімацій; ambient-цикл не стартує без партії', () => {
    const ambient = createAmbient({
      hasRaf: () => true,
      schedule: () => {
        rafCalls++;
        return rafCalls;
      },
      cancel: () => {},
      now: () => 0,
      visible: () => true,
      active: () => true,
      repaint: () => {},
    });
    const settings = createSettings({ sound: mockSound(true), ambient });
    settings.open();
    btn('settings-sound').click(); // тумблер звуку — 0 rAF (П12.3)
    btn('settings-close').click();
    settings.open();
    settings.close();
    expect(rafCalls).toBe(0); // тумблер ambient не чіпали — цикл не заплановано
    ambient.enabled(); // стан читається без кадрів
  });
});

describe('Т.145: рядок-пояснення під тумблером «Анімація» за системного «менше руху»', () => {
  const note = (): HTMLElement => document.getElementById('settings-motion-note')!;

  it('«менше руху» — рядок видно, текст власника; підпис кнопки — вибір гравця', () => {
    const settings = createSettings({ sound: mockSound(true), ambient: mockAmbient(true), reducedMotion: () => true });
    settings.open();
    expect(note().classList.contains('hidden')).toBe(false);
    expect(note().textContent).toBe(MOTION_NOTE);
    expect(MOTION_NOTE).toBe('Увімкнено системне «менше руху»: живі ефекти вимкнено, анімації бою — спокійні.');
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('true');
  });

  it('без «менше руху» і без залежності — рядка не видно', () => {
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true), reducedMotion: () => false }).open();
    expect(note().classList.contains('hidden')).toBe(true);
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true) }).open();
    expect(note().classList.contains('hidden')).toBe(true);
  });

  it("render() при відкритому вікні — рядок з'являється і зникає за станом системи", () => {
    let reduce = false;
    const settings = createSettings({ sound: mockSound(true), ambient: mockAmbient(false), reducedMotion: () => reduce });
    settings.open();
    expect(note().classList.contains('hidden')).toBe(true);
    reduce = true;
    settings.render();
    expect(note().classList.contains('hidden')).toBe(false);
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('false');
    reduce = false;
    settings.render();
    expect(note().classList.contains('hidden')).toBe(true);
  });
});

// п24.5 (ADR-0204): секція «Навчання» — лише з залежністю; тумблер перемикає стан модуля навчання і підпис
describe('п24.5: тумблер «Навчання» у «Налаштуваннях»', () => {
  const stub = (): SettingsSound & { on: boolean } => {
    const s = {
      on: true,
      enabled: () => s.on,
      toggle: () => (s.on = !s.on),
    };
    return s;
  };
  it('без залежності секції немає; із нею — «Навчання: увімк» → «вимк»', () => {
    document.body.innerHTML = SKELETON;
    createSettings({ sound: stub(), ambient: stub() });
    expect(document.getElementById('settings-tutorial')).toBeNull();
    document.body.innerHTML = SKELETON;
    const tut = stub();
    const st = createSettings({ sound: stub(), ambient: stub(), tutorial: tut });
    st.open();
    // п48.3 (ADR-0288 C): опис розділу — підказка заголовка, не рядок у вікні
    expect($('settings-dialog').textContent).not.toContain('Картки-підказки за першими подіями партії.');
    expect([...document.querySelectorAll('#settings-dialog h3')].find((h) => h.textContent === 'Навчання')?.getAttribute('title')).toBe(
      TUTORIAL_NOTE
    );
    expect(btn('settings-tutorial').getAttribute('aria-checked')).toBe('true');
    btn('settings-tutorial').click();
    expect(tut.on).toBe(false);
    expect(btn('settings-tutorial').getAttribute('aria-checked')).toBe('false');
  });
});

// п27.5 (ADR-0224, рішення власника «Так, окремий «Музика»»): тумблер під «Звуком»; стан і персист — у модулі музики
describe('п27.5: тумблер «Музика» у «Налаштуваннях»', () => {
  it('без залежності — кнопки немає; з нею — одразу після «Звуку», підпис за станом, клік перемикає', () => {
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true) });
    expect(document.getElementById('settings-music')).toBeNull();
    const music = mockSound(true);
    const toggle = vi.spyOn(music, 'toggle');
    const settings = createSettings({ sound: mockSound(false), ambient: mockAmbient(true), music });
    settings.open();
    expect(btn('settings-sound').nextElementSibling).toBe(btn('settings-music'));
    expect(btn('settings-music').getAttribute('aria-checked')).toBe('true');
    btn('settings-music').click();
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(btn('settings-music').getAttribute('aria-checked')).toBe('false');
    expect(btn('settings-sound').getAttribute('aria-checked')).toBe('false'); // «Звук» — окремий тумблер, не змінився
    music.set(true);
    settings.render();
    expect(btn('settings-music').getAttribute('aria-checked')).toBe('true');
    settings.close();
  });
});

// п61.3 (ADR-0318 п. 6): тумблер «Репліки» — у розділі «Анімація», одразу після її тумблера; стан і персист — у src/ui/bark-view.ts
describe('п61.3: тумблер «Репліки» у «Налаштуваннях»', () => {
  it('без залежності — кнопки немає; з нею — після «Анімації», підпис за станом, клік перемикає', () => {
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true) });
    expect(document.getElementById('settings-barks')).toBeNull();
    const barks = mockSound(true);
    const toggle = vi.spyOn(barks, 'toggle');
    const settings = createSettings({ sound: mockSound(true), ambient: mockAmbient(true), barks });
    settings.open();
    expect(btn('settings-ambient').nextElementSibling).toBe(btn('settings-barks'));
    expect(btn('settings-barks').getAttribute('aria-checked')).toBe('true');
    btn('settings-barks').click();
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(btn('settings-barks').getAttribute('aria-checked')).toBe('false');
    expect(btn('settings-ambient').getAttribute('aria-checked')).toBe('true');
    settings.close();
  });
});

// п28.4 (ADR-0231): секція «Тема» — три кнопки, обрана — aria-pressed, клік перефарбовує одразу, вікно відкрите
describe('п28.4: перемикач теми у «Налаштуваннях»', () => {
  beforeEach(() => {
    document.body.innerHTML = SKELETON;
  });

  it('без залежності секції немає; з нею — після «Анімації», шість кнопок з назвами тем', () => {
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true) });
    expect(document.getElementById('settings-theme')).toBeNull();
    document.body.innerHTML = SKELETON;
    const themeDep: SettingsTheme = { current: () => 'neon', set: vi.fn() };
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true), theme: themeDep });
    const hs = [...document.querySelectorAll('#settings-dialog h3')].map((h) => h.textContent);
    expect(hs).toEqual(['Звук', 'Анімація', 'Тема']);
    document.body.innerHTML = SKELETON; // рішення власника: між «Анімацією» і «Навчанням»
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true), theme: themeDep, tutorial: mockSound(true) });
    expect([...document.querySelectorAll('#settings-dialog h3')].map((h) => h.textContent)).toEqual([
      'Звук',
      'Анімація',
      'Тема',
      'Навчання',
    ]);
    expect($('settings-theme').previousElementSibling?.getAttribute('title')).toBe(THEME_NOTE); // п48.3: опис — у підказці
    expect([...$('settings-theme').querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Неон + латунь',
      'Світанок',
      'Латунь і пара',
      'Полудень',
      'Лагуна',
      'Оранже\u00ADрея',
    ]);
  });

  // ADR-0365 п. 15: сітка боком ставить розділи за data-section; порядок розмітки (і обходу) — той самий
  it('кожен розділ — свій блок із заголовком, порядок — як у вікні', () => {
    createSettings({
      sound: mockSound(true),
      ambient: mockAmbient(true),
      theme: { current: () => 'neon', set: vi.fn() },
      tutorial: mockSound(true),
      lang: { current: () => 'uk', set: vi.fn() },
    });
    const sections = [...document.querySelectorAll<HTMLElement>('#settings-dialog .settings-section')];
    expect(sections.map((s) => [s.dataset.section, s.querySelectorAll('h3').length])).toEqual([
      ['lang', 1],
      ['sound', 1],
      ['ambient', 1],
      ['theme', 1],
      ['tutorial', 1],
    ]);
    expect($('settings-motion-note').closest<HTMLElement>('.settings-section')?.dataset.section).toBe('ambient');
  });

  it('обрана тема — aria-pressed; клік — set і нова позначка, вікно лишається відкритим', () => {
    let cur: ThemeId = 'neon';
    const themeDep: SettingsTheme = { current: () => cur, set: vi.fn((id) => (cur = id)) };
    const s = createSettings({ sound: mockSound(true), ambient: mockAmbient(true), theme: themeDep });
    s.open();
    const pressed = () => [...$('settings-theme').querySelectorAll('button')].map((b) => b.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['true', ...Array(5).fill('false')]);
    btn('settings-theme-brass').click();
    expect(themeDep.set).toHaveBeenCalledWith('brass');
    expect(pressed()).toEqual(['false', 'false', 'true', 'false', 'false', 'false']);
    expect(s.isOpen()).toBe(true);
    cur = 'dawn';
    s.open(); // відкриття синхронізує позначку зі станом модуля тем
    expect(pressed()).toEqual(['false', 'true', 'false', 'false', 'false', 'false']);
  });
});

// п48.3 (Т.467, ADR-0288 C; рішення власника «Усі 3 · місц. час · фаза»): описи під розділами прибрано, один рядок
// «Зберігається в браузері, поза сейвом.»; кнопки теми — зі смужкою кольорів своєї теми з палітри канви
describe('п48.3: «Налаштування» без описів, смужки тем', () => {
  beforeEach(() => {
    document.body.innerHTML = SKELETON;
  });

  it('під розділами немає абзаців-описів; рядок про збереження — один, перед «Закрити»', () => {
    const themeDep: SettingsTheme = { current: () => 'neon', set: vi.fn() };
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true), theme: themeDep, tutorial: mockSound(true) });
    const ps = [...document.querySelectorAll<HTMLElement>('#settings-dialog p')].filter((p) => !p.classList.contains('hidden'));
    expect(ps.map((p) => p.textContent)).toEqual([SETTINGS_NOTE]);
    expect(SETTINGS_NOTE).toBe('Зберігається в браузері, поза сейвом.');
    expect($('settings-dialog').textContent?.match(/поза сейвом/g)).toHaveLength(1);
    expect($('settings-note').nextElementSibling?.querySelector('#settings-close')).not.toBeNull();
    expect([...document.querySelectorAll('#settings-dialog h3')].map((h) => h.getAttribute('title'))).toEqual([
      SOUND_NOTE,
      AMBIENT_NOTE,
      THEME_NOTE,
      TUTORIAL_NOTE,
    ]);
    expect(AMBIENT_NOTE).toBe('Живі ефекти: стартовий екран, картини, свічення стін, радар.'); // п72.2: рядок — вибір власника
    expect($('settings-theme').hasAttribute('title')).toBe(false); // опис — лише на заголовку, не над кожною кнопкою
  });

  it('кожна кнопка теми — смужка трьох кольорів своєї палітри (aria-hidden), назва — текстом', () => {
    const themeDep: SettingsTheme = { current: () => 'dawn', set: vi.fn() };
    createSettings({ sound: mockSound(true), ambient: mockAmbient(true), theme: themeDep });
    const ids = ['neon', 'dawn', 'brass', 'noon', 'lagoon', 'garden'] as const;
    for (const id of ids) {
      const sw = $('settings-theme-' + id).querySelector<HTMLElement>('.theme-swatch')!;
      expect(sw.getAttribute('aria-hidden')).toBe('true');
      const style = sw.getAttribute('style') ?? '';
      const colors = themeSwatchColors(id);
      expect(colors).toHaveLength(3);
      for (const c of colors) expect(style).toContain(c);
    }
    expect(new Set(ids.map((id) => themeSwatchColors(id).join()))).toHaveProperty('size', 6); // у кожної теми своя смужка
  });
});
