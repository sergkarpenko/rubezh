// @vitest-environment jsdom
// Т.703 (ADR-0346): бій на весь екран — вибір гравця, межі виду під вікно, кнопка «Усе поле». Вигляд і вікна — e2e п27.7
import { beforeEach, describe, expect, it, vi } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { createGame, makeUnit, type GameState } from '../core/combat';
import { isZoomed } from './field-zoom';
import {
  LOW_QUERY,
  PORTRAIT_QUERY,
  SMALL_QUERY,
  createFullBattle,
  fitFullBattle,
  fullLimits,
  openField,
  toggleWhole,
  type FullField,
} from './full-battle';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const $ = (id: string): HTMLElement => document.getElementById(id)!;

const say = vi.fn();
let low = false;
let small = false; // малий портрет на дотику (ADR-0365 п. 12)
let turn: (() => void) | null = null;
let rotate: (() => void) | null = null; // зміна орієнтації
beforeEach(() => {
  say.mockClear();
  localStorage.clear();
  document.body.innerHTML = BODY;
  document.body.className = '';
  low = false;
  small = false;
  turn = null;
  rotate = null;
  window.matchMedia = ((q: string) => ({
    get matches() {
      return (q === LOW_QUERY && low) || (q === SMALL_QUERY && small);
    },
    addEventListener: (_: string, f: () => void) => {
      if (q === PORTRAIT_QUERY) rotate = f;
      else turn = f;
    },
  })) as unknown as typeof window.matchMedia;
});

describe('Т.703: чи бій на весь екран', () => {
  it('типово — лише в низькому альбомі; кнопка — туди й назад; вибір живе після перезавантаження, окремо для альбому', () => {
    const onChange = vi.fn();
    const full = createFullBattle({ onChange, say });
    expect(full.on()).toBe(false);
    $('btn-bfull').click();
    expect(full.on()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    low = true;
    turn!(); // поворот — кадр оновлено
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(full.on()).toBe(true);
    $('btn-bfull').click();
    expect(full.on()).toBe(false); // альбом — свій вибір
    const again = createFullBattle({ onChange, say });
    expect(again.on()).toBe(false);
    low = false;
    expect(again.on()).toBe(true);
  });

  it('клас на body — лише в бою; назва й стан кнопки — за режимом', () => {
    low = true;
    const full = createFullBattle({ onChange: () => {}, say });
    full.sync(false);
    expect(document.body.classList.contains('battle-full')).toBe(false);
    full.sync(true);
    expect(document.body.classList.contains('battle-full')).toBe(true);
    expect($('btn-bfull').title).toBe('Звичайний вигляд');
    $('btn-bfull').click();
    full.sync(true);
    expect(document.body.classList.contains('battle-full')).toBe(false);
    expect($('btn-bfull').getAttribute('aria-label')).toBe('На весь екран');
    // низький альбом, звичайний вигляд — остання плитка дій; на весь екран, на іншому вікні й поза боєм — у стрічці
    expect($('btoolbar').lastElementChild?.id).toBe('btn-bfull');
    expect(document.activeElement).not.toBe($('btn-bfull')); // фокус сам не переходить
    $('btn-bfull').focus();
    low = false;
    full.sync(true);
    expect($('btn-bfull').parentElement?.id).toBe('bctx');
    expect(document.activeElement).toBe($('btn-bfull')); // був на кнопці — лишився
    low = true;
    full.sync(false);
    expect($('btn-bfull').parentElement?.id).toBe('bctx');
  });

  const shown = (): boolean => document.body.classList.contains('battle-full');

  it('малий портрет на дотику — типово на весь екран; збережений вибір переважає в обидва боки', () => {
    small = true;
    const full = createFullBattle({ onChange: () => {}, say });
    full.sync(false);
    expect(shown()).toBe(false);
    full.sync(true);
    expect(shown()).toBe(true);
    expect($('btn-bfull').title).toBe('Звичайний вигляд');
    $('btn-bfull').click();
    full.sync(true);
    expect(shown()).toBe(false);
    expect($('btn-bfull').parentElement?.id).toBe('bctx'); // не в плитках, як у низькому альбомі
    full.sync(false);
    full.sync(true);
    expect(shown()).toBe(false); // наступний бій — у вибраному вигляді
    expect(localStorage.getItem('rubezh.settings.fullBattle')).toBe('0'); // ключ той самий, що й до ADR-0365
    small = false; // високий телефон: вибране «на весь екран» лишається
    localStorage.setItem('rubezh.settings.fullBattle', '1');
    const tall = createFullBattle({ onChange: () => {}, say });
    tall.sync(true);
    expect(shown()).toBe(true);
  });

  it('поріг: телефон у портреті до 830 px заввишки (ADR-0368 п. 53)', () => {
    expect(SMALL_QUERY).toMatch(/portrait.*max-width: 479px.*max-height: 830px/);
  });

  it('висота вікна, що перейшла 830 px посеред бою, вигляду не перемикає — лише наступний бій', () => {
    small = true;
    const full = createFullBattle({ onChange: () => {}, say });
    full.sync(true);
    small = false; // панелі браузера сховались — вікно вище
    full.sync(true);
    expect(shown()).toBe(true);
    full.sync(false);
    full.sync(true);
    expect(shown()).toBe(false);
    small = true; // і навпаки
    full.sync(true);
    expect(shown()).toBe(false);
  });

  it('поворот у портрет малого вікна вмикає вигляд на весь екран; без зміни типового — зайвого кадру немає', () => {
    low = true;
    localStorage.setItem('rubezh.settings.fullBattleLow', '0');
    const onChange = vi.fn(() => full.sync(true));
    const full = createFullBattle({ onChange, say });
    full.sync(true);
    expect(shown()).toBe(false); // боком — свій вибір
    [low, small] = [false, true];
    rotate!();
    turn!();
    expect(shown()).toBe(true);
    [low, small] = [true, false];
    rotate!();
    turn!();
    expect(shown()).toBe(false);
    onChange.mockClear();
    low = false; // портрет високого телефона — звичайний, як до ADR-0365; малий портрет не змінився
    rotate!();
    expect(onChange).not.toHaveBeenCalled();
    turn!();
    expect(shown()).toBe(false);
  });

  it('тап по вимкненій плитці (дотик ловить смуга дій) — її причина; повз плитку чи без причини — мовчить', () => {
    createFullBattle({ onChange: () => {}, say });
    const bar = $('btoolbar');
    bar.innerHTML =
      '<button disabled aria-label="Граната"><span class="tb-cap tb-why">без гранат</span></button><button disabled aria-label="Дозор"><span class="tb-cap">Дозор</span></button><button id="btn-end"></button>';
    const end = (): HTMLButtonElement => $('btn-end') as HTMLButtonElement;
    [...bar.children].forEach((b, i) => (b.getBoundingClientRect = () => new DOMRect(i * 50, 0, 50, 46)));
    const tap = (clientX: number): boolean => bar.dispatchEvent(new MouseEvent('click', { clientX, clientY: 20 }));
    tap(70);
    tap(120);
    expect(say).not.toHaveBeenCalled();
    tap(20);
    expect(say.mock.calls).toEqual([['Граната: без гранат']]);
    end().disabled = true; // хід демонів чи «Авто» — рядок підказки їхній
    tap(20);
    expect(say).toHaveBeenCalledTimes(1);
  });

  it('сховища немає (приватний режим) — вибір діє до перезавантаження', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const full = createFullBattle({ onChange: () => {}, say });
    $('btn-bfull').click();
    expect(full.on()).toBe(true);
    get.mockRestore();
    set.mockRestore();
  });
});

describe('Т.703: межі й початок виду', () => {
  const MAP = { width: 960, height: 960 };
  const PAD = { left: 8, top: 60, right: 8, bottom: 70 };
  it('fullLimits: «усе поле» — між панелями, початок — мапа на все вікно, щільність множить px буфера', () => {
    const l = fullLimits(1194, 834, 2, MAP, PAD);
    expect(l.min).toBeCloseTo(((834 - 130) * 2) / 960);
    expect(l.start).toBeCloseTo((1194 * 2) / 960);
    expect(l.max).toBeCloseTo(l.start * 1.5);
    expect([l.corner, l.sink]).toEqual([112, 0]);
    const square = fullLimits(768, 900, 1, MAP, PAD); // вільно 752 × 770: кнопка накрила б кут — мапа під нею
    expect(square.sink).toBe(56);
    expect(square.min).toBeCloseTo((770 - 56) / 960);
    expect(fullLimits(100, 100, 1, MAP, PAD).min).toBeGreaterThan(0); // панелі вищі за вікно
    expect(l.pad).toEqual({ left: 16, top: 120, right: 16, bottom: 140 });
    expect(fullLimits(700, 500, 1, MAP, { left: 0, top: 0, right: 0, bottom: 0 }).max).toBeCloseTo((500 / 960) * 2.5);
  });

  function field(): { cv: HTMLCanvasElement; ui: FullField; st: GameState; size(w: number, h: number): void } {
    const cv = $('battle') as HTMLCanvasElement;
    const at = (o: HTMLElement, box: Record<string, () => number>): void => {
      for (const [k, get] of Object.entries(box)) Object.defineProperty(o, k, { get, configurable: true });
    };
    let [w, h] = [1000, 800];
    at(cv, { clientWidth: () => w, clientHeight: () => h, offsetLeft: () => 0, offsetTop: () => 0 });
    at($('bsquad'), { offsetTop: () => 8, offsetHeight: () => 46 });
    at($('btoolbar'), { offsetTop: () => h - 64, offsetHeight: () => 56 });
    const st = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 10, y: 10 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 's2', side: 'player', name: 'Тиша', pos: { x: 8, y: 10 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 1, y: 1 }, hp: 10, maxHp: 10 }),
      ],
    });
    const ui: FullField = { view: { s: 1, ox: 0, oy: 0 }, mission: { state: st }, selectedId: null };
    return {
      cv,
      ui,
      st,
      size: (nw, nh) => {
        [w, h] = [nw, nh];
      },
    };
  }

  it('без режиму, бою чи місця — нічого не міняє', () => {
    const { cv, ui } = field();
    expect(fitFullBattle(cv, ui)).toBe(false);
    document.body.classList.add('battle-full');
    expect(fitFullBattle(cv, { ...ui, mission: null })).toBe(false);
    expect(ui.limits).toBeUndefined();
  });

  it('вхід: буфер — вікно, загін — посередині між панелями; удруге — без змін; поворот — та сама точка посередині', () => {
    const { cv, ui, size } = field();
    document.body.classList.add('battle-full');
    expect(fitFullBattle(cv, ui)).toBe(true);
    expect([cv.width, cv.height]).toEqual([1000, 800]);
    const { limits } = ui;
    expect(limits!.pad.top).toBe(60); // низ загону 54 і проміжок 6
    expect(limits!.pad.bottom).toBe(70); // верх дій 736 — 64 від низу і проміжок 6
    expect(document.body.style.getPropertyValue('--bf-bottom')).toBe('70px');
    const mid = (): number => (ui.view.oy + (limits!.pad.top + cv.height - limits!.pad.bottom) / 2) / ui.view.s;
    expect(mid()).toBeCloseTo(10.5 * 48); // ряд загону
    const { view } = ui;
    expect(fitFullBattle(cv, ui)).toBe(true);
    expect(ui.view).toBe(view);
    expect(ui.limits).toBe(limits);
    size(800, 1000);
    fitFullBattle(cv, ui);
    expect([cv.width, cv.height]).toEqual([800, 1000]);
    expect(ui.view.s).toBeCloseTo(ui.limits!.start);
    expect(mid()).toBeCloseTo(10.5 * 48);
  });

  it('«Усе поле»: уся мапа, вдруге — назад до вибраного бійця; поворот «усього поля» — знову все поле', () => {
    const { cv, ui, size } = field();
    document.body.classList.add('battle-full');
    ui.selectedId = 's1';
    fitFullBattle(cv, ui);
    const start = ui.view;
    toggleWhole(cv, ui);
    expect(isZoomed(ui.view, ui.limits)).toBe(false);
    size(800, 1000);
    fitFullBattle(cv, ui);
    expect(isZoomed(ui.view, ui.limits)).toBe(false);
    size(1000, 800);
    fitFullBattle(cv, ui);
    toggleWhole(cv, ui);
    expect(ui.view).toEqual(start);
    delete ui.limits;
    toggleWhole(cv, ui);
    expect(ui.view).toEqual({ s: 1, ox: 0, oy: 0 }); // звичайний вигляд — як п24.3
  });

  it('openField: звичайно — уся канва, на весь екран — між панелями', () => {
    const { cv, ui } = field();
    expect(openField(cv)).toEqual({ left: 0, top: 0, width: 1000, height: 800 });
    document.body.classList.add('battle-full');
    fitFullBattle(cv, ui);
    expect(openField(cv, ui.limits)).toEqual({ left: 0, top: 60, width: 1000, height: 670 });
  });
});
