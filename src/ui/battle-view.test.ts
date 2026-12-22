// @vitest-environment jsdom
// п24.2 (ADR-0201; 185 (в)): бій у полі зору — прокрутка після перемикання геосцена ↔ бій.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepBattleInView } from './battle-view';

// прямокутник елемента у вікні: top і висота (jsdom розкладки не рахує)
const place = (id: string, top: number, height: number): void => {
  const e = document.getElementById(id)!;
  e.getBoundingClientRect = () => ({
    top,
    bottom: top + height,
    left: 0,
    right: 100,
    width: 100,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
};

describe('keepBattleInView', () => {
  let scrollTo: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    document.body.innerHTML =
      '<header id="topbar"></header><section id="geo-panel"><div id="geo-head"></div></section>' +
      '<section id="battle-panel"><canvas id="battle"></canvas></section>';
    scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    Object.defineProperty(window, 'scrollY', { value: 1380, configurable: true });
    place('topbar', 0, 255);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('початок бою: поле вище за вікно (телефон, 185 (в)) — прокрутка до панелі бою', () => {
    place('battle-panel', -1100, 700);
    place('battle', -920, 342);
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 280, behavior: 'instant' }); // 1380 − 1100, шапка не липне
  });

  it('початок бою під липкою шапкою — панель під шапкою', () => {
    document.getElementById('topbar')!.style.position = 'sticky';
    place('battle-panel', -1100, 700);
    place('battle', -920, 342);
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 25, behavior: 'instant' }); // 1380 − 1100 − 255
  });

  it('#1083: шапка не липне, але є смуга під рядком стану (встановлена гра) — панель під смугою', () => {
    const real = window.getComputedStyle.bind(window);
    const spy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation((el, pseudo) => (pseudo === '::after' ? ({ height: '16px' } as CSSStyleDeclaration) : real(el, pseudo)));
    place('battle-panel', -1100, 700);
    place('battle', -920, 342);
    keepBattleInView(window, true);
    spy.mockRestore();
    expect(scrollTo).toHaveBeenCalledWith({ top: 264, behavior: 'instant' }); // 1380 − 1100 − 16
  });

  it('#1089: липкої шапки в бою немає (display: none, портрет телефона) — панель під смугою рядка стану', () => {
    const bar = document.getElementById('topbar')!;
    bar.style.position = 'sticky';
    bar.style.display = 'none';
    place('topbar', 0, 0);
    const real = window.getComputedStyle.bind(window);
    const spy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation((el, pseudo) => (pseudo === '::after' ? ({ height: '47px' } as CSSStyleDeclaration) : real(el, pseudo)));
    place('battle-panel', -1100, 700);
    place('battle', -920, 342);
    keepBattleInView(window, true);
    spy.mockRestore();
    expect(scrollTo).toHaveBeenCalledWith({ top: 233, behavior: 'instant' }); // 1380 − 1100 − 47, а не 1380 − 1100 − 0
  });

  it('поле вже все у вікні (сітка бою на комп’ютері) — без прокрутки', () => {
    place('battle-panel', 60, 700);
    place('battle', 96, 614);
    keepBattleInView(window, true);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('п39.2: поле у вікні, а тулбар дій — нижче за край (альбом 568 × 320) — прокрутка до панелі бою', () => {
    document.getElementById('battle-panel')!.insertAdjacentHTML('beforeend', '<div id="btoolbar"></div>');
    Object.defineProperty(window, 'innerHeight', { value: 320, configurable: true });
    place('battle-panel', 12, 400);
    place('battle', 40, 270);
    place('btoolbar', 40, 288);
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1392, behavior: 'instant' }); // 1380 + 12
  });

  it('#1180: поле й плитки у вікні, а картки загону — нижче за край (640 × 480, штурм) — прокрутка до панелі бою', () => {
    document.getElementById('battle-panel')!.insertAdjacentHTML('beforeend', '<div id="btoolbar"></div><div id="bsquad"></div>');
    Object.defineProperty(window, 'innerHeight', { value: 480, configurable: true });
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    place('battle-panel', 92, 440);
    place('battle', 110, 336);
    place('btoolbar', 110, 252);
    place('bsquad', 183, 297); // низ карток — рівно край вікна
    keepBattleInView(window, true);
    expect(scrollTo).not.toHaveBeenCalled();
    place('bsquad', 183, 344);
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 92, behavior: 'instant' });
  });

  it('п39.2: кінець бою — прокрутка до смуги «Мети» над заголовком «Геосцени», вниз до цілого пікселя', () => {
    document.getElementById('geo-panel')!.insertAdjacentHTML('beforebegin', '<section id="goal-panel"></section>');
    place('goal-panel', -300.4, 60);
    place('geo-head', -230.4, 30);
    keepBattleInView(window, false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1079, behavior: 'instant' }); // ⌊1380 − 300,4⌋
  });

  it('поле нижче за край вікна — прокрутка; верх сторінки не менший за 0', () => {
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    place('battle-panel', -10, 900);
    place('battle', 600, 342);
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('поле частково під липкою шапкою — прокрутка, панель під шапкою (аудит PR #566)', () => {
    document.getElementById('topbar')!.style.position = 'sticky';
    place('battle-panel', 100, 700);
    place('battle', 200, 342); // верх поля 200 < шапка 255
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1225, behavior: 'instant' }); // 1380 + 100 − 255
  });

  it('прокручена сторінка, поле нижче за край вікна — прокрутка вниз до панелі (аудит PR #566)', () => {
    Object.defineProperty(window, 'scrollY', { value: 500, configurable: true });
    place('battle-panel', 600, 700);
    place('battle', 700, 342);
    keepBattleInView(window, true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1100, behavior: 'instant' });
  });

  it('кінець бою: заголовок «Геосцени» поза вікном — прокрутка до нього; видно — без прокрутки', () => {
    place('geo-head', -400, 40);
    keepBattleInView(window, false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 980, behavior: 'instant' });
    scrollTo.mockClear();
    place('geo-head', 300, 40);
    keepBattleInView(window, false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('п24.4: кінець бою, заголовок «Геосцени» сховано (смуга вкладок в альбомі) — на початок сторінки', () => {
    place('geo-head', 0, 0);
    document.getElementById('geo-head')!.style.display = 'none';
    keepBattleInView(window, false);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('без панелей і шапки (інша сторінка) — нічого не робить', () => {
    document.body.innerHTML = '';
    keepBattleInView(window, true);
    keepBattleInView(window, false);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
