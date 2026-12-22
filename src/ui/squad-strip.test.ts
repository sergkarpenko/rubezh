// @vitest-environment jsdom
// Т.130 (кандидат 127): смуга загону — дані карток і HTML (чисті функції).
import { describe, expect, it } from 'vitest';
import { makeUnit, type GameState, type Unit } from '../core/combat';
import { fighterLook } from '../core/render-core';
import report from '../../scripts/assets/p71-t676-report.json';
import { helmetSvg } from './avatar';
import { PORTRAIT_INSET } from './portrait';
import {
  CIVILIAN_CARD,
  civilianAvatarHtml,
  NPC_PORTRAIT_IDS,
  rgba,
  squadCardLabel,
  squadCards,
  squadOrder,
  squadStripHtml,
  SQUAD_AVATAR,
  SQUAD_CLIP_PREFIX,
  turretNo,
} from './squad-strip';
import { TECH_ID, makeCivilian, makeTechnomancer } from '../core/mission';
import { makeTurret } from '../core/assault';

const unit = (id: string, side: 'player' | 'alien', name = id): Unit => makeUnit({ id, side, name, pos: { x: 0, y: 0 } });

function state(units: Unit[], evacuated: Unit[] = []): GameState {
  return { units, evacuated } as unknown as GameState;
}

function dom(html: string): HTMLElement {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box;
}

describe('squadOrder / squadCards', () => {
  it('порядок висадки: лише оперативники, вороги поза смугою', () => {
    const st = state([unit('s3', 'player'), unit('a1', 'alien'), unit('s1', 'player')]);
    expect(squadOrder(st)).toEqual(['s3', 's1']);
  });

  it('загиблий лишається на місці (down, HP 0, AP 0), евакуйований — теж (evac), порядок той самий', () => {
    const s1 = unit('s1', 'player');
    const s2 = unit('s2', 'player');
    const s3 = unit('s3', 'player');
    const st = state([s1, s2, s3]);
    const order = squadOrder(st);
    s1.alive = false;
    st.units = [s1, s3]; // s2 евакуйовано: з поля — у evacuated
    st.evacuated = [s2];
    const cards = squadCards(st, order, 's3');
    expect(cards.map((c) => [c.id, c.status])).toEqual([
      ['s1', 'down'],
      ['s2', 'evac'],
      ['s3', 'ready'],
    ]);
    expect(cards[0]).toMatchObject({ hp: 0, ap: 0, selected: false });
    expect(cards[1]).toMatchObject({ ap: 0, selected: false });
    expect(cards[2]!.selected).toBe(true);
  });

  it('#639: HP картки — за чергою анімацій: влучання летить — HP до нього; смертельне — картка жива до кадру, AP 0', () => {
    const s1 = unit('s1', 'player');
    const s2 = unit('s2', 'player');
    const s3 = unit('s3', 'player');
    const st = state([s1, s2, s3]);
    const order = squadOrder(st);
    s1.hp = 4; // ядро вже застосувало влучання
    s2.hp = 0;
    s2.alive = false;
    s3.hp = 0;
    s3.alive = false; // смерть уже відіграно — у черзі HP немає
    const shown = new Map([
      ['s1', 7],
      ['s2', 3],
    ]);
    const cards = squadCards(st, order, 's2', {}, shown);
    expect(cards.map((c) => [c.id, c.status, c.hp, c.ap])).toEqual([
      ['s1', 'ready', 7, s1.ap],
      ['s2', 'ready', 3, 0],
      ['s3', 'down', 0, 0],
    ]);
    expect(cards[1]!.selected).toBe(true);
    // черга відіграла — стан ядра
    expect(squadCards(st, order, null).map((c) => [c.status, c.hp])).toEqual([
      ['ready', 4],
      ['down', 0],
      ['down', 0],
    ]);
  });

  // п30.5 (289 (а), аудит PR #624): поділок AP — з доктриною і не менше поточних AP
  it('п30.5: поділки AP — AP ходу з «Штурмом» (12 з 10) і не менше поточних (стимулятор понад максимум)', () => {
    const s1 = unit('s1', 'player');
    const s2 = unit('s2', 'player');
    s1.ap = 12;
    s2.ap = s2.maxAp + 3;
    const st = state([s1, s2]);
    st.doctrine = { ap: { s1: 2 } };
    const cards = squadCards(st, ['s1', 's2'], 's1');
    expect(cards.map((c) => [c.ap, c.maxAp])).toEqual([
      [12, s1.maxAp + 2],
      [s2.maxAp + 3, s2.maxAp + 3],
    ]);
    expect(dom(squadStripHtml(cards)).querySelectorAll('.sq-ap')[0]!.children.length).toBe(s1.maxAp + 2);
  });

  it('вибраний загиблий картку не підсвічує; id поза порядком — у кінці', () => {
    const s1 = unit('s1', 'player');
    s1.alive = false;
    const cards = squadCards(state([s1, unit('s9', 'player')]), ['s1'], 's1');
    expect(cards.map((c) => c.id)).toEqual(['s1', 's9']);
    expect(cards.some((c) => c.selected)).toBe(false);
  });
});

describe('squadStripHtml', () => {
  it('картка: колір бійця, аватар з префіксом кліпа смуги, ім’я, HP, AP поділками, підпис', () => {
    const s = unit('s4', 'player', 'Олена');
    s.hp = 4;
    s.ap = 3;
    const box = dom(squadStripHtml(squadCards(state([s]), ['s4'], 's4')));
    const card = box.querySelector<HTMLButtonElement>('.sq-card')!;
    const color = fighterLook('s4').color;
    expect(card.dataset.unit).toBe('s4');
    expect(card.classList.contains('sel')).toBe(true);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(card.style.getPropertyValue('--c')).toBe(color);
    expect(card.getAttribute('aria-label')).toBe('Олена: HP 4/10 · AP 3/10');
    expect(card.title).toBe('Олена: HP 4/10 · AP 3/10 · Q — наступний боєць');
    expect(card.disabled).toBe(false);
    expect(box.querySelector('.sq-name')!.textContent).toBe('Олена');
    expect(box.querySelector('.sq-hpn')!.textContent).toBe('4/10');
    expect(box.querySelector<HTMLElement>('.sq-hp i')!.style.width).toBe('40%');
    expect(box.querySelectorAll('.sq-ap i')).toHaveLength(10);
    expect(box.querySelectorAll('.sq-ap i.on')).toHaveLength(3);
    // той самий боєць у ростері — `av-cp-s4`, у смузі — свій id кліпа (без дубля на сторінці)
    expect(box.querySelector('clipPath')!.id).toBe(SQUAD_CLIP_PREFIX + 's4');
    expect(dom(helmetSvg('s4')).querySelector('clipPath')!.id).toBe('av-cp-s4');
    expect(box.querySelector('.avatar')!.getAttribute('data-color')).toBe(color);
  });

  it('вибулі — вимкнена картка з підписом (за родом) і значком, без AP і числа HP', () => {
    const d = unit('s1', 'player', 'Олена');
    d.alive = false;
    const e = unit('s2', 'player', 'Тарас');
    const box = dom(squadStripHtml(squadCards(state([d], [e]), ['s1', 's2'], null)));
    const [cd, ce] = [...box.querySelectorAll<HTMLButtonElement>('.sq-card')];
    expect(cd!.disabled && ce!.disabled).toBe(true);
    expect(cd!.classList.contains('down')).toBe(true);
    expect(ce!.classList.contains('evac')).toBe(true);
    expect(cd!.querySelector('.sq-state')!.textContent).toBe('✝ Загинула');
    expect(cd!.querySelector('.sq-st-txt')!.textContent).toBe(' Загинула'); // на телефоні сховано — лишається ✝
    expect(ce!.querySelector('.sq-state')!.textContent).toBe('⇧ Евакуйовано');
    expect(cd!.getAttribute('aria-label')).toBe('Олена: загинула');
    expect(ce!.getAttribute('aria-label')).toBe('Тарас: евакуйовано');
    expect(ce!.title).toBe('Тарас: евакуйовано');
    expect(box.querySelectorAll('.sq-ap')).toHaveLength(0);
    expect(cd!.querySelector('.sq-hpn')!.textContent).toBe('');
    expect(cd!.querySelector<HTMLElement>('.sq-hp i')!.style.width).toBe('0%');
  });

  it('squadCardLabel чоловічого роду; rgba з #rrggbb', () => {
    expect(squadCardLabel({ id: 's1', name: 'Іван', hp: 0, maxHp: 10, ap: 0, maxAp: 10, status: 'down', selected: false })).toBe(
      'Іван: загинув'
    );
    expect(rgba('#8ee35b', 0.55)).toBe('rgba(142, 227, 91, 0.55)');
  });
});

// п23.6 (ADR-0197; аудит PR #560): цивільні «Порятунку» в смузі загону — картки як у бійців (хід, евакуація),
// аватар — портрет (п71.3), силует кодом — запасний; колір картки — CIVILIAN_CARD, без зброї й кар'єри.
describe('п23.6: цивільні в смузі загону', () => {
  it('картка цивільного: силует (запасний) замість шолома, без іконки зброї; евакуйований — «Евакуйовано»', () => {
    const c1 = makeCivilian(0);
    const c2 = makeCivilian(1);
    const s1 = unit('s1', 'player', 'Іван');
    const st = state([s1, c1], [c2]);
    const cards = squadCards(st, squadOrder(st), 'c1');
    expect(cards.map((c) => [c.id, c.status, c.civilian ?? false, c.weapon ?? null])).toEqual([
      ['s1', 'ready', false, 'rifle'],
      ['c1', 'ready', true, null],
      ['c2', 'evac', true, null],
    ]);
    const box = dom(squadStripHtml(cards));
    const civ = box.querySelector('[data-unit="c1"]')!;
    expect(civ.querySelector('svg.sq-civ')).not.toBeNull();
    expect(civ.getAttribute('style')).toContain('--c:' + CIVILIAN_CARD);
    expect(civ.getAttribute('aria-label')).toBe('Цивільний 1: HP 6/6 · AP 10/10');
    expect(civ.querySelector('.wpn-icon')).toBeNull();
    expect(box.querySelector('[data-unit="c2"]')!.getAttribute('aria-label')).toBe('Цивільний 2: евакуйовано');
    expect(box.querySelector('[data-unit="s1"] svg.sq-civ')).toBeNull();
    expect(civilianAvatarHtml('c1', 32)).toContain('width="32"');
  });

  // п71.3 (Т.676): мальовані портрети — двоє різних цивільних і техномант «Ескорту»; силует лишається запасним під ними
  it('портрети: своя клітинка аркуша в кожного з цивільних і в техноманта; невідомий id — лише силует', () => {
    const units = [makeCivilian(0), makeCivilian(1), makeTechnomancer()];
    expect(NPC_PORTRAIT_IDS).toEqual(units.map((u) => u.id));
    expect(NPC_PORTRAIT_IDS, 'порядок клітинок аркуша — зі звіту конвертера').toEqual(Object.keys(report.npc));
    const st = state(units);
    const box = dom(squadStripHtml(squadCards(st, squadOrder(st), null)));
    const pics = [...box.querySelectorAll<HTMLElement>('.sq-card .pt[data-npc]')];
    expect(pics.map((p) => p.dataset.npc)).toEqual(['c1', 'c2', TECH_ID]);
    const art = pics.map((p) => p.querySelector<HTMLElement>('svg.sq-civ + i')!.style);
    const inner = SQUAD_AVATAR - 2 * PORTRAIT_INSET;
    expect(art.map((s) => s.backgroundPosition)).toEqual(['0px 0px', -inner + 'px 0px', -2 * inner + 'px 0px']);
    expect(art.every((s) => s.backgroundSize === 3 * inner + 'px ' + inner + 'px')).toBe(true);
    expect(civilianAvatarHtml('c9', 32)).toMatch(/^<svg class="sq-civ"/);
  });
});

describe('п27.7 (ADR-0226, 246 (в)): турелі штурму в смузі загону', () => {
  it('картка турелі — з ознакою turret і класом sq-turret (компактна на телефоні), назва — у підказці й aria-label', () => {
    const s1 = unit('s1', 'player', 'Іван');
    const t1 = makeTurret(0, { x: 1, y: 1 });
    const st = state([s1, t1]);
    const cards = squadCards(st, squadOrder(st), null);
    expect(cards.map((c) => [c.id, c.turret ?? false])).toEqual([
      ['s1', false],
      ['t1', true],
    ]);
    const box = dom(squadStripHtml(cards));
    const tc = box.querySelector('[data-unit="t1"]')!;
    expect(tc.classList.contains('sq-turret')).toBe(true);
    expect(tc.getAttribute('aria-label')).toBe('Турель 1: HP 12/12 · AP 10/10');
    expect(tc.getAttribute('title')).toContain('Турель 1');
    expect(box.querySelector('[data-unit="s1"]')!.classList.contains('sq-turret')).toBe(false);
  });
});

// п31.3 (ADR-0261 п. 3, набір 1; EARS 3): щит із числом броні в куті портрета; номер турелі на компактній картці
describe('п31.3: щит броні й номер турелі в смузі загону', () => {
  it('броня > 0 — щит із числом у .sq-av; броні немає чи 0 — щита немає; підпис картки — з бронею (п34.2)', () => {
    const a = unit('s1', 'player', 'Іван');
    a.armor = 2;
    const b = unit('s2', 'player', 'Петро');
    b.armor = 0;
    const c = unit('s3', 'player', 'Олег');
    const st = state([a, b, c]);
    const cards = squadCards(st, squadOrder(st), null);
    expect(cards.map((x) => x.armor)).toEqual([2, undefined, undefined]);
    const box = dom(squadStripHtml(cards));
    const sh = box.querySelector('[data-unit="s1"] .sq-av .sq-armor')!;
    expect(sh.textContent).toBe('2');
    expect(sh.getAttribute('width')).toBe('18');
    expect(sh.getAttribute('height')).toBe('20');
    expect(box.querySelector('[data-unit="s2"] .sq-armor')).toBeNull();
    expect(box.querySelector('[data-unit="s3"] .sq-armor')).toBeNull();
    // п34.2 (Т.351, ADR-0267 Т6): броня числом — і в підписі картки
    expect(box.querySelector('[data-unit="s1"]')!.getAttribute('aria-label')).toBe('Іван: HP 10/10 · AP 10/10 · броня 2');
  });

  it('звання й броня разом — шеврон і щит в одному .sq-av; щит лишається на картці вибулого', () => {
    const a = unit('s1', 'player', 'Іван');
    a.armor = 1;
    const st = state([a]);
    const careers = { s1: { callsign: 'Крук', xp: 99999 } } as unknown as Parameters<typeof squadCards>[3];
    const box = dom(squadStripHtml(squadCards(st, squadOrder(st), null, careers)));
    const av = box.querySelector('[data-unit="s1"] .sq-av')!;
    expect(av.querySelector('.chev')).not.toBeNull();
    expect(av.querySelector('.sq-armor')!.textContent).toBe('1');
    a.alive = false;
    const down = dom(squadStripHtml(squadCards(st, squadOrder(st), null)));
    expect(down.querySelector('[data-unit="s1"]')!.classList.contains('down')).toBe(true);
    expect(down.querySelector('[data-unit="s1"] .sq-armor')!.textContent).toBe('1');
  });

  it('турель — номер з назви в .sq-tnum (щита броні турелі немає); боєць — без номера', () => {
    const t2 = makeTurret(1, { x: 1, y: 1 });
    t2.armor = 1;
    const s1 = unit('s1', 'player', 'Іван');
    const st = state([s1, t2]);
    const cards = squadCards(st, squadOrder(st), null);
    expect(cards.map((x) => x.turretNo)).toEqual([undefined, 2]);
    const box = dom(squadStripHtml(cards));
    expect(box.querySelector('[data-unit="t2"] .sq-av .sq-tnum')!.textContent).toBe('2');
    expect(box.querySelector('[data-unit="t2"] .sq-armor')).toBeNull();
    expect(box.querySelector('[data-unit="s1"] .sq-tnum')).toBeNull();
    expect(turretNo('Турель 12')).toBe(12);
    expect(turretNo('Турель')).toBeNull();
  });
});

// п34.2 (Т.351, ADR-0267 Т6; 217 (б)): броня числом — у підказці картки й для диктора; без броні — як досі
describe('п34.2: броня в підписі картки', () => {
  it('«· броня N» після AP, перед витратниками', () => {
    const c = { id: 's1', name: 'Іван', hp: 10, maxHp: 10, ap: 8, maxAp: 10, status: 'ready' as const, selected: false };
    expect(squadCardLabel(c)).toBe('Іван: HP 10/10 · AP 8/10');
    expect(squadCardLabel({ ...c, armor: 1, shield: true })).toBe('Іван: HP 10/10 · AP 8/10 · броня 1 · щит');
  });
});
