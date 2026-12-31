// @vitest-environment jsdom
// ADR-0377 п. 9: коли бій на iPad у портреті стає «щільним». Вигляд і вікна — e2e/dense-battle.scenario.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { DENSE_QUERY, createDenseBattle } from './dense-battle';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1]!;
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const isDense = (): boolean => document.body.classList.contains('battle-dense');

let portrait = true;
let over = 0; // на скільки сторінка вища за вікно
const tiles = (n: number): void => {
  $('btoolbar').innerHTML = '<button></button>'.repeat(n) + '<button hidden></button>';
};

beforeEach(() => {
  document.body.innerHTML = BODY;
  document.body.className = '';
  portrait = true;
  over = 0;
  tiles(10);
  window.matchMedia = ((q: string) => ({ matches: q === DENSE_QUERY && portrait })) as unknown as typeof window.matchMedia;
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, get: () => 920 });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 920 + over });
});

describe('щільні панелі бою', () => {
  it('бій уміщається — вигляд звичайний; вищий за вікно — щільний', () => {
    const fit = createDenseBattle();
    const battle = {};
    fit(battle);
    expect(isDense()).toBe(false);
    over = 1;
    tiles(12);
    fit(battle);
    expect(isDense()).toBe(true);
    expect($('battle-stage').style.getPropertyValue('--tb-min')).toBe('572px'); // 12 × 44 + 11 × 4
  });

  it('два стовпчики плиток — висота за рядами', () => {
    tiles(13);
    $('btoolbar').style.display = 'grid';
    createDenseBattle()({});
    expect($('battle-stage').style.getPropertyValue('--tb-min')).toBe('332px'); // 7 × 44 + 6 × 4
    expect($('battle-stage').style.getPropertyValue('--tb-w')).toBe('144px'); // 64 + 6 + 64 і проміжок 10
  });

  it('довша підказка посеред бою вигляду не міняє: перевірка — лише коли змінились вікно, плитки чи загін', () => {
    const fit = createDenseBattle();
    const battle = {};
    fit(battle);
    over = 40;
    fit(battle);
    expect(isDense()).toBe(false);
    $('bsquad').innerHTML = '<button></button>';
    fit(battle);
    expect(isDense()).toBe(true);
  });

  it('вікно в портреті понижчало посеред бою — щільний', () => {
    const fit = createDenseBattle();
    const battle = {};
    fit(battle);
    over = 40;
    vi.stubGlobal('innerHeight', window.innerHeight - 40);
    fit(battle);
    expect(isDense()).toBe(true);
    vi.unstubAllGlobals();
  });

  it('бій закрито — вигляду на сторінці не лишається', () => {
    const fit = createDenseBattle();
    over = 100;
    fit({});
    expect(isDense()).toBe(true);
    fit(null);
    expect(isDense()).toBe(false);
  });

  it('увімкнений вигляд до кінця бою не вимикається; новий бій — наново', () => {
    const fit = createDenseBattle();
    const battle = {};
    over = 100;
    fit(battle);
    over = 0;
    tiles(9);
    fit(battle);
    expect(isDense()).toBe(true);
    fit({});
    expect(isDense()).toBe(false);
  });

  it('поворот: в альбомі щільного вигляду немає, у портреті — наново', () => {
    const fit = createDenseBattle();
    const battle = {};
    over = 100;
    fit(battle);
    portrait = false;
    fit(battle);
    expect(isDense()).toBe(false);
    portrait = true;
    over = 0;
    fit(battle);
    expect(isDense()).toBe(false);
    over = 100;
    portrait = false;
    fit(battle);
    portrait = true;
    fit(battle);
    expect(isDense()).toBe(true);
  });

  it('на весь екран — без щільного вигляду; назад — він лишається', () => {
    const fit = createDenseBattle();
    const battle = {};
    over = 100;
    fit(battle);
    document.body.classList.add('battle-full');
    over = 0;
    fit(battle);
    expect(isDense()).toBe(false);
    document.body.classList.remove('battle-full');
    fit(battle);
    expect(isDense()).toBe(true);
  });
});
