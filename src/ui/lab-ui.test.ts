// @vitest-environment jsdom
// п22.7 (ADR-0189; рішення власника «А. У чинних панелях», «А. «Еліксир чемпіона»», «А. Плитка «Стимул»», «А. Вкладки»):
// UI лабораторії — найм за спеціалізацією, рядок штату, «Модулі бази», «Казан алхіміка», витратники казана у вікні
// спорядження і смузі загону, вкладки «Як грати».
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { createParty, type Party } from '../core/save';
import { STIM_AP_BONUS, makeUnit, type GameState } from '../core/combat';
import { missionSquad } from '../core/squad';
import { nextLevelText, specEffectText } from './research-panel';
import { loadoutHtml } from './loadout';
import { squadCardLabel, squadCards, squadStripHtml } from './squad-strip';
import { createHelp } from './help';

let party: Party;
const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
const sci = (spec: 'researcher' | 'alchemist' | 'mechanic', done: number, id = 'в1') => ({ id, name: 'Зінаїда', spec, done });

beforeEach(() => {
  party = createParty(42);
});

describe('п22.7: тексти штату — з констант ядра', () => {
  it('ефекти й шлях до рівня', () => {
    expect(specEffectText(sci('researcher', 0))).toBe('+1 очко за добу');
    expect(specEffectText(sci('researcher', 5))).toBe('+3 очки за добу');
    expect(specEffectText(sci('mechanic', 2))).toBe('«Кузня» −20 % часу');
    // п29.10 (ADR-0244): «Димова шашка» — рецепт рівня 1 (ALL_BREW_IDS)
    expect(specEffectText(sci('alchemist', 0))).toBe('варить «Стимулятор», «Димова шашка»');
    expect(specEffectText(sci('alchemist', 5))).toBe('варить усі рецепти казана, удвічі швидше');
    expect(specEffectText(sci('alchemist', 0), 0)).toBe('варить «Стимулятор», «Димова шашка» (потрібна «Алхімічна»)');
    expect(nextLevelText(sci('researcher', 1))).toBe('до рівня 2 — ще 1 протокол');
    expect(nextLevelText(sci('researcher', 5))).toBe('найвищий рівень');
  });
});

describe('п22.7: вікно спорядження — витратники казана', () => {
  it('плитки «стимулятор / щит / еліксир» (п45.2 М1); з еліксиром стимулятора і щита не видати', () => {
    const squad = missionSquad(party.roster);
    const s = squad[0];
    party.workshop.store.stim = 1;
    party.workshop.store.shield = 1;
    party.workshop.store.elixir = 1;
    document.body.innerHTML = loadoutHtml(party, squad);
    for (const id of ['stim', 'shield', 'elixir']) {
      expect(btn('btn-lo-i-' + s.id + '-' + id).textContent).toBe('×1'); // п45.2 (ADR-0285 М1): картинка і «×N»
      expect(
        btn('btn-lo-i-' + s.id + '-' + id)
          .querySelector('.itm-icon')!
          .getAttribute('data-item')
      ).toBe(id);
    }
    party.workshop.equipped[s.id] = { armor: false, optics: false, medkit: false, grenade: false, elixir: true };
    party.workshop.store.elixir = 0;
    document.body.innerHTML = loadoutHtml(party, squad);
    expect(btn('btn-lo-i-' + s.id + '-elixir').textContent).toBe('✓'); // п45.2: видано — «✓» і рамка
    expect(btn('btn-lo-i-' + s.id + '-elixir').getAttribute('aria-label')).toBe('Еліксир чемпіона — при бійцеві, зняти на склад');
    expect(btn('btn-lo-i-' + s.id + '-stim')).toBeNull();
    expect(btn('btn-lo-i-' + s.id + '-shield')).toBeNull();
  });
});

describe('п22.7: смуга загону — значки ⚡ і ◈', () => {
  it('є — яскравий, витрачено — приглушений, не було — без значка; підпис для диктора', () => {
    const a = makeUnit({ id: 's1', side: 'player', name: 'Іван', pos: { x: 0, y: 0 } });
    const b = makeUnit({ id: 's2', side: 'player', name: 'Ольга', pos: { x: 1, y: 0 } });
    const st = { units: [a, b], items: { s1: { medkit: false, grenade: false, stim: true, shield: false } } } as unknown as GameState;
    const cards = squadCards(st, ['s1', 's2'], null);
    expect([cards[0].stim, cards[0].shield, cards[1].stim]).toEqual([true, false, undefined]);
    const box = document.createElement('div');
    box.innerHTML = squadStripHtml(cards);
    const its = [...box.querySelectorAll('[data-unit="s1"] .sq-it')].map((i) => i.className + ':' + i.textContent);
    expect(its).toEqual(['sq-it stim on:⚡', 'sq-it shield:◈']);
    expect(box.querySelectorAll('[data-unit="s2"] .sq-items').length).toBe(0);
    expect(squadCardLabel(cards[0])).toContain('· стимулятор · щит витрачено');
  });
});

describe('п22.7: «Як грати» — вкладки «Основи» / «Розвиток»', () => {
  it('«Розвиток» сховано до кліку; рядки Фази 22 з числами ядра; відкриття — знову «Основи»', () => {
    document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
    const help = createHelp({ storageOk: () => true, slotsEmpty: () => true });
    help.open();
    const growth = document.getElementById('help-growth')!;
    expect(growth.classList.contains('hidden')).toBe(true);
    btn('btn-help-tab-growth').click();
    expect(growth.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('help-basics')!.classList.contains('hidden')).toBe(true);
    expect(btn('btn-help-tab-growth').getAttribute('aria-selected')).toBe('true');
    const text = growth.textContent ?? '';
    // п25.6 (ADR-0212; рішення власника «Як у чернетці»): «Приміщення бази» (модулі) і «Казан» → стовпчик «База», «Варіння»
    for (const s of [
      'Шлях бійця',
      'Розмір загону',
      'Техноманти',
      'Варіння («Алхімічна»)',
      'База',
      'План',
      'Сусідство',
      'Штурм вузла',
      'Виводки',
      'Чемпіони',
    ])
      expect(text).toContain(s);
    expect(text).not.toContain('Приміщення бази');
    expect(text).not.toContain('Казан');
    // числа стовпчика «База» — з констант ядра (base.ts)
    expect(text).toContain('12 місць на 3 поверхах');
    expect(text).toContain('готове за добу, одне за раз; «Знести» — без повернення');
    expect(text).toContain('«Котельня» — «Кузня» −20 % часу за рівень');
    expect(text).toContain('«Казарма» — найм −10 % за рівень (до −30 %) і новобранець за рівень');
    expect(text).toContain('«Радарна» — радар +1 за рівень (до 7)');
    expect(text).toContain('«Оборонний пост» — турель у штурмі (12 / 16 / 20 HP)');
    // п66.3 (ADR-0327 п. 1–2): рівень III і нові приміщення
    expect(text).toContain('«Алхімічна» — алхімік варить, II — дві порції, III — три');
    expect(text).toContain('«Тир» — кожному уцілілому бійцю +1 / +2 досвіду за місію');
    expect(text).toContain('«Ефірний генератор» — +15 / +30 кр. за добу (біля «Котельні» ще +5)');
    expect(text).toContain(
      '«Котельня» біля «Кузні» — ще −10 %, «Алхімічна» біля «Лабораторії» — варіння −25 %, «Лазарет» біля «Казарми» — одужання ще −10 %, «Радарна» на першому поверсі — ще +1 (разом до +2)'
    );
    expect(text).toContain('ще дві біля загону (разом до 4)');
    expect(text).toContain('+' + STIM_AP_BONUS + ' AP за 0 AP, клавіша S');
    expect(text).toContain('«Тінь» — шанс по ній ×0,8');
    expect(text).toContain('із загрози 40 — у 50 % місій зонда, інциденту, печаті й «Серця» (не на штурмі й не в Брамі)');
    expect(text).toContain('(у «Тіні» шанс по ньому ×0,6)');
    expect(text).toContain('(демон — лише аурою)');
    help.close();
    help.open();
    expect(growth.classList.contains('hidden')).toBe(true);
  });
});

describe('п23.6 (ADR-0197): «Як грати» — вкладка «Місто»', () => {
  it('«Місто» сховано до кліку; рядки Фази 23 з числами ядра', () => {
    document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
    const help = createHelp({ storageOk: () => true, slotsEmpty: () => true });
    help.open();
    const city = document.getElementById('help-city')!;
    expect(city.classList.contains('hidden')).toBe(true);
    btn('btn-help-tab-city').click();
    expect(city.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('help-growth')!.classList.contains('hidden')).toBe(true);
    expect(btn('btn-help-tab-city').getAttribute('aria-selected')).toBe('true');
    const text = city.textContent ?? '';
    expect(text).toContain(
      'вікно 12 год. Розв’язаний — довіра району +10 і премія 140 кр. (інша нагорода й пари — вкладка «Рішення»); провалений, пропущений чи покинутий евакуацією — −15.'
    );
    expect(text).toContain('2 цивільних без зброї');
    expect(text).toContain('врятуйте хоча б 1.');
    expect(text).toContain('HP 12, броня 1; кожні 3 ходи демонів кличе демона (до 2 за бій)');
    expect(text).toContain('від 75: Порт — вироби «Кузні» −20 %, Шпилі — радар вузла +1');
    expect(text).toContain('бачить зонди на 2 клітинки довкола');
    expect(text).toContain('Воду не пройти, але стріляти над нею можна.');
    help.close();
    help.open();
    expect(city.classList.contains('hidden')).toBe(true);
  });
});
