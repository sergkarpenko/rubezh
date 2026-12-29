// @vitest-environment jsdom
// п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): вікно «Спорядження перед вильотом» — вміст і контролер.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createParty, type Party } from '../core/save';
import { equipWeapon, itemName, type SoldierEquipment } from '../core/workshop';
import { chosenSquad, missionSquad } from '../core/squad';
import { RIFLE } from '../core/combat';
import { SHOTGUN, SNIPER_RIFLE, WEAPONS } from '../core/weapons';
import { INCIDENT_TYPES } from '../core/incidents';
import { REGION_NAMES, regionOf } from '../core/regions';
import { missionBonus } from '../core/economy';
import { missionDanger } from './danger';
import { itemEffect } from './effects';
import type { MissionSceneId } from './mission-scene';
import {
  INCIDENT_SCENE,
  MISSION_SCENE_IDS,
  briefHtml,
  LOADOUT_SLOTS,
  LOADOUT_TILE_PX,
  createLoadout,
  forgeItemFor,
  loadoutHtml,
  pickId,
  missionBrief,
  missionSceneUrl,
  weaponChoices,
  weaponPicks,
  zoneId,
  type LoadoutDeps,
} from './loadout';

let party: Party;
let deps: LoadoutDeps;
const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
// ADR-0356: зброя, модуль, броня й виріб — плитки зони фігури; tile відкриває зону бійця, якщо її плиток ще немає
const ZONES = { w: 'weapon', m: 'mod', a: 'armor', l: 'loot' } as const;
function openZone(kind: keyof typeof ZONES, unit: string): void {
  const zone = btn(zoneId(ZONES[kind], unit));
  if (zone.getAttribute('aria-expanded') !== 'true') zone.click();
}
function tile(kind: keyof typeof ZONES, unit: string, what: string): HTMLButtonElement {
  openZone(kind, unit);
  return btn('btn-lo-' + kind + '-' + unit + '-' + what);
}

beforeEach(() => {
  document.body.innerHTML = '<section class="hidden" id="loadout-dialog"></section>';
  party = createParty(42);
  deps = {
    box: document.getElementById('loadout-dialog')!,
    getParty: () => party,
    journal: vi.fn(),
    renderAll: vi.fn(),
    openProfile: vi.fn(),
    closed: vi.fn(),
    openForge: vi.fn(),
  };
});

// ADR-0364 п. 15: порожня зона без запасу — кнопка: плиток не відкриває, вікно закриває без висадки й просить «Кузню» на item
function expectForge(zone: HTMLButtonElement, item: string | undefined): void {
  vi.mocked(deps.openForge).mockClear();
  expect(zone.disabled).toBe(false);
  expect([zone.getAttribute('aria-expanded'), zone.getAttribute('aria-pressed')]).toEqual([null, null]);
  zone.click();
  expect(deps.openForge).toHaveBeenCalledExactlyOnceWith(item);
  expect([deps.box.classList.contains('hidden'), deps.box.innerHTML]).toEqual([true, '']);
}

describe('бюст у шапці картки (ADR-0358 EARS 1)', () => {
  it('кнопка профілю з іменем і позивним; тап просить профіль саме цього бійця, вікно й відкриті плитки лишаються', () => {
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    const s = chosenSquad(party.roster, 2)[0]!;
    const face = btn('btn-lo-face-' + s.id);
    expect(face.getAttribute('aria-label')).toBe(s.name + ' «' + party.roster.careers[s.id]!.callsign + '»');
    expect(face.getAttribute('aria-haspopup')).toBe('dialog');
    expect(face.querySelector('.pt')).not.toBeNull();
    face.click();
    expect(deps.openProfile).toHaveBeenCalledExactlyOnceWith(s.id, face.id);
    expect(deps.box.classList.contains('hidden')).toBe(false);
    btn('btn-lo-next').click(); // після гортання — профіль бійця, що тепер перед гравцем
    const next = deps.box.querySelector<HTMLElement>('.lo-card.on')!.dataset.unit!;
    expect(next).not.toBe(s.id);
    btn('btn-lo-face-' + next).click();
    expect(deps.openProfile).toHaveBeenLastCalledWith(next, 'btn-lo-face-' + next);
  });
});

describe('вміст вікна (рішення власника п20.4 «А. Як запропоновано»)', () => {
  it('заголовок, картка на бійця загону, «Гарт» обрано, кнопки «Висадити загін» і «Скасувати»', () => {
    const squad = missionSquad(party.roster);
    document.body.innerHTML = loadoutHtml(party, squad);
    expect(document.getElementById('loadout-title')!.textContent).toBe('Спорядження перед вильотом');
    expect(document.querySelectorAll('.lo-card')).toHaveLength(squad.length);
    for (const s of squad) {
      const card = document.querySelector('.lo-card[data-unit="' + s.id + '"]')!;
      const w = btn(zoneId('weapon', s.id));
      expect([w.textContent, w.getAttribute('aria-label')]).toEqual(['', 'Зброя: АР-14 «Гарт» — змінити']);
      expect(card.querySelector(':scope > .lo-note')!.textContent).toBe('АР-14 «Гарт»');
      expect([w.disabled, w.getAttribute('aria-expanded')]).toEqual([false, 'false']);
      expect(w.title).toBe('АР-14 «Гарт»: Шкода 3–6, дальність 12; усі три режими');
      expect(card.querySelector('img.lo-figure')!.getAttribute('src')).toContain('operative-figure');
    }
    expect(document.querySelector('.lo-card')!.textContent).toContain('на складі нічого');
    expect(document.querySelector('.lo-sheet')).toBeNull();
    // п52.3 (Т.497, ADR-0293 п. 4; макет t495/briefing): плитка — бюст, ім'я, смужка HP; підписи — лише для зчитувача;
    // склад порожній — два порожні гнізда замість рядка «на складі нічого»
    for (const s of squad) {
      const card = document.querySelector('.lo-card[data-unit="' + s.id + '"]')!;
      expect(card.querySelector('.lo-head .pt, .lo-head svg')).not.toBeNull();
      expect(card.querySelector('.lo-name b')!.textContent).toBe(s.name);
      expect((card.querySelector('.lo-hp > i') as HTMLElement).style.width).toBe('100%');
      expect(card.querySelectorAll('.lo-items .lo-slot')).toHaveLength(LOADOUT_SLOTS);
      expect([...card.querySelectorAll('.lo-row > .meta')]).toEqual([]);
    }
    expect(btn('btn-deploy').textContent).toBe('Висадити загін');
    expect(btn('btn-deploy-cancel').textContent).toBe('Скасувати');
    // п24.2 (ADR-0201; 220 (г)): картки — у смузі, що прокручується; кнопки — поза нею, закріплені внизу вікна
    const scroll = document.querySelector('.screen-dialog > .lo-carousel > .lo-cards')!;
    expect(scroll.querySelectorAll('.lo-card')).toHaveLength(squad.length);
    expect(scroll.querySelector('#btn-deploy')).toBeNull();
    expect(btn('btn-deploy').closest('.lo-actions')!.parentElement!.classList.contains('screen-dialog')).toBe(true);
  });

  it('зброя на вибір — «Гарт» і наявна на складі або при бійцеві; предмети — плитка-перемикач М1 (п45.2)', () => {
    const s = missionSquad(party.roster)[0];
    expect(weaponChoices(party, s)).toEqual(['rifle']);
    party.workshop.store.sniper = 2;
    party.workshop.store.medkit = 1;
    expect(weaponChoices(party, s)).toEqual(['rifle', 'sniper']);
    document.body.innerHTML = loadoutHtml(party, [s], null, { open: 'weapon' });
    expect(btn('btn-lo-w-' + s.id + '-sniper').title).toBe(
      'Гвинтівка «Голка»: Шкода 4–7, дальність 18; лише «Прицільний» — 6 AP, ×1,3 · на складі 2'
    );
    // п45.2 (Т.443, ADR-0285 М1): лише картинка і «×N» на складі; назва, дія і склад — у aria-label і підказці
    const gel = btn('btn-lo-i-' + s.id + '-medkit');
    expect(gel.textContent).toBe('×1');
    expect(gel.className).toBe('itm-tile gear-avail'); // ADR-0362: «Спорядити» видасть його цьому бійцеві
    expect(gel.getAttribute('aria-pressed')).toBe('false');
    expect(gel.getAttribute('aria-label')).toBe('Регенеративний гель — видати, на складі 1');
    const pic = gel.querySelector('.itm-icon')!;
    expect([pic.getAttribute('data-item'), pic.getAttribute('aria-hidden'), pic.getAttribute('title')]).toEqual(['medkit', 'true', null]);
    expect(pic.getAttribute('style')).toContain('width:' + LOADOUT_TILE_PX + 'px');
    expect(gel.title).toBe('Регенеративний гель · видати · на складі 1');
    expect(document.getElementById('btn-lo-i-' + s.id + '-armor')).toBeNull(); // немає на складі і не при бійцеві
  });
});

describe('контролер вікна', () => {
  it('відкрити → видати зброю й предмет → зняти → «Висадити загін» запускає бій і закриває вікно', () => {
    party.workshop.store.shotgun = 1;
    party.workshop.store.grenade = 1;
    const go = vi.fn();
    const lo = createLoadout(deps);
    lo.open(go);
    expect(deps.box.classList.contains('hidden')).toBe(false);
    expect(document.activeElement?.id).toBe('loadout-title');
    const s = missionSquad(party.roster)[0];
    tile('w', s.id, 'shotgun').focus();
    tile('w', s.id, 'shotgun').click();
    expect(s.weapon).toBe(SHOTGUN);
    expect(document.activeElement?.id).toBe('btn-lo-w-' + s.id + '-shotgun'); // фокус — на ту саму кнопку після перемальовки
    expect(party.workshop.store.shotgun).toBe(0);
    expect(tile('w', s.id, 'shotgun').getAttribute('aria-pressed')).toBe('true');
    expect(deps.renderAll).toHaveBeenCalled();
    // інший боєць «Шквалу» вже не бачить — на складі нуль
    btn('btn-lo-next').click();
    expect(tile('w', missionSquad(party.roster)[1].id, 'shotgun')).toBeNull();
    btn('btn-lo-prev').click();
    tile('w', s.id, 'shotgun').click(); // та сама зброя — нічого
    expect(deps.journal).not.toHaveBeenCalled();
    btn('btn-lo-i-' + s.id + '-grenade').click();
    expect(party.workshop.equipped[s.id]?.grenade).toBe(true);
    expect(btn('btn-lo-i-' + s.id + '-grenade').textContent).toBe('✓'); // п45.2: видано — «✓» і рамка (aria-pressed)
    expect(btn('btn-lo-i-' + s.id + '-grenade').getAttribute('aria-pressed')).toBe('true');
    expect(btn('btn-lo-i-' + s.id + '-grenade').getAttribute('aria-label')).toBe('Імпульсна граната — при бійцеві, зняти на склад');
    expect(btn('btn-lo-i-' + s.id + '-grenade').title).toBe('Імпульсна граната · зняти — на склад');
    expect(
      btn('btn-lo-i-' + s.id + '-grenade')
        .querySelector('.itm-icon')!
        .getAttribute('data-item')
    ).toBe('grenade');
    btn('btn-lo-i-' + s.id + '-grenade').click();
    expect(party.workshop.equipped[s.id]?.grenade).toBe(false);
    tile('w', s.id, 'rifle').click();
    expect(s.weapon).toBe(RIFLE);
    expect(go).not.toHaveBeenCalled();
    btn('btn-deploy').click();
    expect(go).toHaveBeenCalledTimes(1);
    expect(deps.box.classList.contains('hidden')).toBe(true);
    expect(deps.box.innerHTML).toBe('');
    expect(deps.closed).not.toHaveBeenCalled();
  });

  // п75.4 (ADR-0352 п. 7, 9), ADR-0356 рішення 4: виріб зі здобичі — плитками зони спини
  it('«Здобич»: без складу зона веде в «Кузню»; плитка видає виріб і показує ефект, інша — міняє, та сама — знімає; плитки лишаються', () => {
    const [a, c] = missionSquad(party.roster);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    const zone = (id = a.id): HTMLButtonElement => btn(zoneId('loot', id));
    expect([zone().disabled, zone().textContent, zone().getAttribute('aria-label')]).toEqual([false, '', 'Здобич: на складі нічого']);
    expectForge(zone(), 'venom'); // ADR-0364 п. 15
    party.workshop.store.web = 1;
    party.workshop.store.venom = 2;
    lo.open(vi.fn());
    expect([zone().disabled, zone().textContent]).toEqual([false, '×3']);
    expect(zone().getAttribute('aria-label')).toBe('Здобич: обрати виріб · на складі 3');
    expect(zone().querySelector<HTMLElement>('.itm-icon')!.dataset.item).toBe('cloak'); // бліда картинка порожньої зони
    zone().click();
    const tiles = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.lo-sheet button')];
    const effect = (): (string | null)[] => [...document.querySelectorAll('.lo-notes > .on')].map((n) => n.textContent);
    expect(tiles().map((b) => b.getAttribute('aria-label'))).toEqual(['Отрута рою — видати, на складі 2', 'Тенета — видати, на складі 1']);
    expect(tiles()[0].title).toContain(itemEffect('venom'));
    expect(document.activeElement).toBe(tiles()[0]);
    expect(effect()).toEqual([]);
    expect(document.querySelectorAll('.lo-card, .lo-pickrow, #btn-deploy').length).toBeGreaterThan(2);
    tiles()[1].focus(); // клік миші ставить фокус, .click() у jsdom — ні
    tiles()[1].click();
    expect(party.workshop.equipped[a.id]?.loot).toBe('web');
    expect(zone().querySelector<HTMLElement>('.itm-icon')!.dataset.item).toBe('web'); // п75.5: малюнок саме виданого виробу
    expect([zone().className, zone().textContent, zone().getAttribute('aria-label')]).toEqual([
      'lo-zone held',
      '',
      'Здобич: Тенета — змінити чи зняти',
    ]);
    expect(effect()).toEqual(['Тенета · ' + itemEffect('web')]);
    expect(document.activeElement).toBe(tiles()[1]);
    expect(tiles().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']); // «Тенет» на складі нуль, але вони при бійцеві
    tiles()[0].click(); // змінити — старий на склад
    expect([party.workshop.equipped[a.id]?.loot, party.workshop.store.web, party.workshop.store.venom]).toEqual(['venom', 1, 1]);
    expect(effect()).toEqual(['Отрута рою · ' + itemEffect('venom')]);
    tiles()[0].click(); // той самий — зняти
    expect(party.workshop.equipped[a.id]?.loot).toBeUndefined();
    expect(party.workshop.store.venom).toBe(2);
    // другий боєць: плитки — його, фокус — на виданому виробі, а не на першій плитці
    tile('l', a.id, 'web').click();
    btn('btn-lo-next').click();
    expect(tiles()).toEqual([]);
    tile('l', c.id, 'venom').click();
    expect([party.workshop.equipped[a.id]?.loot, party.workshop.equipped[c.id]?.loot]).toEqual(['web', 'venom']);
    btn('btn-lo-prev').click();
    zone().click();
    expect(document.activeElement?.id).toBe('btn-lo-l-' + a.id + '-web');
    expect(effect()).toEqual(['Тенета · ' + itemEffect('web')]); // ефект виданого — ще до торкання
    expect(deps.journal).not.toHaveBeenCalled();
  });

  // ADR-0356 рішення 4: плитки закриває тап поза ними, повторний тап по зоні, гортання або Esc — вікно лишається
  it('плитки вибору: одна зона за раз; закривають Esc, повторна зона, тап поза ними й гортання; фокус — на зоні', () => {
    const [a, b] = missionSquad(party.roster);
    Object.assign(party.workshop.store, { 'light-armor': 1, medkit: 1 });
    createLoadout(deps).open(vi.fn());
    const open = (): string[] => [...document.querySelectorAll<HTMLElement>('.lo-sheet')].map((e) => e.dataset.zone!);
    const key = (k: string): KeyboardEvent => {
      const ev = new KeyboardEvent('keydown', { key: k, bubbles: true });
      document.activeElement!.dispatchEvent(ev);
      return ev;
    };
    const escaped = vi.fn();
    document.addEventListener('keydown', escaped);
    const weapon = zoneId('weapon', a.id);
    btn(weapon).click();
    expect([open(), btn(weapon).getAttribute('aria-expanded'), document.activeElement?.id]).toEqual([
      ['weapon'],
      'true',
      'btn-lo-w-' + a.id + '-rifle', // лише «Гарт» — одна його плитка (рішення 3)
    ]);
    expect(document.querySelectorAll('.lo-sheet button')).toHaveLength(1);
    btn(zoneId('armor', a.id)).click();
    expect(open()).toEqual(['armor']);
    key('Escape');
    expect([open(), document.activeElement?.id, escaped.mock.calls.length]).toEqual([[], zoneId('armor', a.id), 0]);
    key('Escape'); // плитки закрито — Esc іде далі, до вікна (main.ts)
    expect(escaped).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', escaped);
    btn(weapon).click();
    btn(weapon).click();
    expect([open(), document.activeElement?.id]).toEqual([[], weapon]);
    btn(weapon).click();
    deps.box.click(); // тло вікна
    expect(open()).toEqual([]);
    btn(weapon).click();
    btn('btn-lo-i-' + a.id + '-medkit').click(); // річ на поясі — і закриває, і видає
    expect([open(), party.workshop.equipped[a.id]?.medkit]).toEqual([[], true]);
    btn(weapon).click();
    btn(pickId(a.id)).click(); // бюст показаного бійця лише закриває плитки — із загону не прибирає
    expect([open(), btn(pickId(a.id)).getAttribute('aria-pressed')]).toEqual([[], 'true']);
    btn(weapon).click();
    key('ArrowRight');
    expect([open(), document.activeElement?.id]).toEqual([[], zoneId('weapon', b.id)]);
    expect(deps.box.classList.contains('hidden')).toBe(false);
  });

  // ADR-0356 рішення 2, 3, EARS 5, 6, 8
  it('зони: порядок «око, броня, здобич, зброя, модуль, пояс»; порожня — «×N», без речей — кнопка в «Кузню»; око — одним тапом', () => {
    const [a] = missionSquad(party.roster);
    const zones = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.lo-card.on .lo-zone')];
    const view = (): string[] => zones().map((z) => [z.dataset.zone, z.className.split(' ')[1], z.textContent].join(' ').trim());
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(view()).toEqual(['eye empty', 'armor empty', 'loot empty', 'weapon held']);
    expect(zones().map((z) => z.getAttribute('aria-label'))).toEqual([
      'Кібернетичне око: на складі нічого',
      'Броня: на складі нічого',
      'Здобич: на складі нічого',
      'Зброя: АР-14 «Гарт» — змінити',
    ]);
    expect(zones().map((z) => z.disabled)).toEqual([false, false, false, false]); // ADR-0364 п. 15
    expect(zones().map((z) => z.querySelector<HTMLElement>('.itm-icon')?.dataset.item)).toEqual([
      'optics',
      'light-armor',
      'cloak',
      undefined,
    ]);
    lo.close();
    Object.assign(party.workshop.store, { optics: 1, armor: 2, 'light-armor': 1, web: 1, medkit: 1, sniper: 1, jet: 1 });
    lo.open(vi.fn());
    tile('w', a.id, 'sniper').click();
    expect(view()).toEqual(['eye none ×1', 'armor none ×3', 'loot none ×1', 'weapon held', 'mod empty']);
    expect(zones()[4].getAttribute('aria-label')).toBe('Модуль: на складі нічого');
    party.workshop.store.scope = 2;
    const eye = btn('btn-lo-i-' + a.id + '-optics');
    expect([eye.getAttribute('aria-label'), eye.getAttribute('aria-pressed')]).toEqual(['Кібернетичне око — видати, на складі 1', 'false']);
    eye.click();
    expect(party.workshop.equipped[a.id]?.optics).toBe(true);
    expect(view()).toEqual(['eye held', 'armor none ×3', 'loot none ×1', 'weapon held', 'mod none ×2']);
    expect(zones()[4].getAttribute('aria-label')).toBe('Модуль: обрати · на складі 2');
    expect(zones()[1].getAttribute('aria-label')).toBe('Броня: обрати · на складі 3');
    tile('m', a.id, 'scope').click();
    tile('a', a.id, 'heavy').click();
    expect(zones().map((z) => z.getAttribute('aria-label'))).toEqual([
      'Кібернетичне око — при бійцеві, зняти на склад',
      'Броня: Важка броня — змінити чи зняти',
      'Здобич: обрати виріб · на складі 1',
      'Зброя: Гвинтівка «Голка» · Приціл — змінити',
      'Модуль: Приціл — змінити чи зняти',
    ]);
    btn('btn-lo-i-' + a.id + '-optics').click();
    expect(party.workshop.equipped[a.id]?.optics).toBe(false);
    const order = [...document.querySelectorAll('.lo-card.on button:not(.lo-face, .gear-btn)')].map(
      (b) => (b as HTMLElement).dataset.zone ?? 'пояс'
    );
    expect(order).toEqual(['eye', 'armor', 'loot', 'weapon', 'mod', 'пояс']);
  });

  // п72.2 (ADR-0339 EARS 1): знятий і повернутий вузол починав би появу й наїзд картини заново
  it('дія у вікні лишає вузол смуги брифінгу на місці; нове відкриття — новий вузол', () => {
    party.workshop.store.grenade = 1;
    const lo = createLoadout(deps);
    const brief = (): HTMLElement => deps.box.querySelector<HTMLElement>('.lo-brief')!;
    lo.open(vi.fn(), { kind: 'gate' });
    const first = brief();
    const order = [...first.parentElement!.children].map((e) => e.className || e.id);
    let moved = 0;
    const watch = new MutationObserver(() => undefined);
    watch.observe(deps.box, { childList: true, subtree: true });
    const [a, b] = missionSquad(party.roster);
    btn('btn-lo-i-' + a.id + '-grenade').click();
    expect(btn('btn-lo-i-' + a.id + '-grenade').getAttribute('aria-pressed')).toBe('true');
    btn('btn-lo-next').click();
    btn('btn-lo-pick-' + b.id).click();
    expect(btn('btn-lo-pick-' + b.id).getAttribute('aria-pressed')).toBe('false');
    for (const m of watch.takeRecords()) for (const n of [...m.addedNodes, ...m.removedNodes]) if (n.contains(first)) moved++;
    expect(moved, 'смугу не знімали й не вставляли').toBe(0);
    expect(brief()).toBe(first);
    expect([...first.parentElement!.children].map((e) => e.className || e.id)).toEqual(order);
    expect(deps.box.querySelectorAll('#btn-deploy')).toHaveLength(1);
    lo.close();
    lo.open(vi.fn(), { kind: 'heart' });
    expect(brief()).not.toBe(first);
    expect(brief().dataset.scene).toBe('heart');
  });

  it('«Скасувати» — без бою, фокус повертає шар застосунку (closed)', () => {
    const go = vi.fn();
    const lo = createLoadout(deps);
    lo.open(go);
    btn('btn-deploy-cancel').click();
    expect(go).not.toHaveBeenCalled();
    expect(deps.closed).toHaveBeenCalledTimes(1);
    expect(deps.box.classList.contains('hidden')).toBe(true);
  });

  it('боєготових немає — помилка ядра в журнал, вікно не відкривається', () => {
    party.roster.soldiers = [];
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(deps.journal).toHaveBeenCalledWith('✗ Ростер порожній — немає кого відправити на місію', 'lose');
    expect(deps.box.classList.contains('hidden')).toBe(true);
  });

  it('відмова ядра при видачі — у журнал, стан без змін', () => {
    party.workshop.store.sniper = 1;
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    const s = missionSquad(party.roster)[0];
    const b = tile('w', s.id, 'sniper');
    party.workshop.store.sniper = 0; // склад змінився після рендеру
    b.click();
    expect(deps.journal).toHaveBeenCalledWith('✗ Зброї немає на складі: Гвинтівка «Голка»', 'lose');
    expect(s.weapon).not.toBe(SNIPER_RIFLE);
  });
});

// п29.10 (ADR-0244; рішення власника «Рядки в картці бійця»): модуль зброї «Кузні», броня перемикачем, шашка й глушник,
// «Грім» і «Гейзер» — і та зброя, що лежить на складі лише з модулем.
describe('п58.2 (ADR-0307 п. 1–2): вибір загону рядком бюстів', () => {
  const cards = (): string[] => [...document.querySelectorAll<HTMLElement>('.lo-card')].map((c) => c.dataset.unit!);
  it('рядок — усі оперативники ростеру, «Загін N / M», обрані — типовий загін; поранений сірий і вимкнений (EARS 1)', () => {
    const hurt = party.roster.soldiers[5].id;
    party.roster.hospital[hurt] = 4;
    createLoadout(deps).open(vi.fn());
    expect(document.querySelectorAll('.lo-pick')).toHaveLength(party.roster.soldiers.length);
    expect(document.querySelector('.lo-pick-cap')!.textContent).toBe('Загін 3 / 3 · торкніться, щоб замінити');
    const squad = missionSquad(party.roster, 3).map((s) => s.id);
    expect(cards()).toEqual(squad);
    for (const s of party.roster.soldiers) expect(btn(pickId(s.id)).getAttribute('aria-pressed')).toBe(String(squad.includes(s.id)));
    expect(btn(pickId(hurt)).disabled).toBe(true);
    expect(btn(pickId(hurt)).classList.contains('hurt')).toBe(true);
    expect(btn(pickId(hurt)).textContent).toContain('✚ 4');
    expect(btn(pickId(hurt)).title).toContain('лікарня');
    // загін повний — не обрані вимкнені
    expect(btn(pickId(party.roster.soldiers[3].id)).disabled).toBe(true);
    expect(btn(pickId(party.roster.soldiers[3].id)).title).toContain('загін повний');
  });

  it('торкання прибирає й додає (EARS 2); без жодного — «Висадити загін» вимкнена (EARS 3)', () => {
    const go = vi.fn();
    createLoadout(deps).open(go);
    const [a, b, c, d] = party.roster.soldiers.map((s) => s.id);
    btn(pickId(b)).focus();
    btn(pickId(b)).click(); // ADR-0354: торкання обраного показує його картку, торкання показаного — прибирає
    expect(cards()).toEqual([a, b, c]);
    btn(pickId(b)).click();
    expect(cards()).toEqual([a, c]);
    expect(document.activeElement?.id).toBe(pickId(b));
    expect(document.querySelector('.lo-pick-cap')!.textContent).toContain('Загін 2 / 3');
    btn(pickId(d)).click();
    expect(cards()).toEqual([a, c, d]);
    btn(pickId(d)).click(); // доданий — уже на картці, тож друге торкання прибирає
    btn(pickId(c)).click();
    btn(pickId(a)).click();
    expect(cards()).toEqual([]);
    expect(btn('btn-deploy').disabled).toBe(true);
    btn('btn-deploy').click();
    expect(go).not.toHaveBeenCalled();
  });

  it("висадка пам'ятає вибір у ростері; «Скасувати» — ні; без змін — поле не з'являється (EARS 4, 6а)", () => {
    const [a, b, c, d] = party.roster.soldiers.map((s) => s.id);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    btn('btn-deploy').click();
    expect(party.roster.pick).toBeUndefined();
    lo.open(vi.fn());
    btn(pickId(a)).click();
    btn('btn-deploy-cancel').click();
    expect(party.roster.pick).toBeUndefined();
    lo.open(vi.fn());
    expect(cards()).toEqual([a, b, c]); // скасоване не запам'ятовано
    btn(pickId(a)).click();
    btn(pickId(d)).click();
    btn('btn-deploy').click();
    expect(party.roster.pick).toEqual([b, c, d]);
    expect(chosenSquad(party.roster, 3).map((s) => s.id)).toEqual([b, c, d]);
    lo.open(vi.fn());
    expect(cards()).toEqual([b, c, d]); // наступне відкриття — той самий загін
  });
});

describe('ADR-0354: карусель бійців', () => {
  const shown = (): string[] => [...document.querySelectorAll<HTMLElement>('.lo-card.on')].map((c) => c.dataset.unit!);
  const current = (): string[] => [...document.querySelectorAll('.lo-pick[aria-current="true"]')].map((b) => b.id);
  const note = (): string => document.querySelector('.lo-card.on > .lo-note')!.textContent!;

  it('видно одну картку; стрілки й клавіші ← → гортають загін по колу, фокус лишається на стрілці', () => {
    const [a, b, c] = missionSquad(party.roster).map((s) => s.id);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect([shown(), current()]).toEqual([[a], [pickId(a)]]);
    btn('btn-lo-next').focus();
    btn('btn-lo-next').click();
    expect([shown(), current()]).toEqual([[b], [pickId(b)]]);
    expect(document.activeElement?.id).toBe('btn-lo-next');
    btn('btn-lo-prev').click();
    btn('btn-lo-prev').click();
    expect(shown()).toEqual([c]);
    btn('btn-lo-next').click();
    expect(shown()).toEqual([a]);
    const key = (k: string): boolean =>
      (document.getElementById('btn-deploy') ?? deps.box).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    key('ArrowLeft');
    expect(shown()).toEqual([c]);
    key('ArrowRight');
    expect(shown()).toEqual([a]);
    lo.close();
    key('ArrowRight');
    expect(deps.box.innerHTML).toBe('');
  });

  it('← → з фокусом у картці: фокус — на такій самій кнопці нової картки, а де її немає — на стрілці', () => {
    const [a, b, c] = missionSquad(party.roster).map((s) => s.id);
    Object.assign(party.workshop.store, { medkit: 2, web: 1 });
    createLoadout(deps).open(vi.fn());
    const right = (): boolean => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    btn('btn-lo-i-' + a + '-medkit').focus();
    btn('btn-lo-i-' + a + '-medkit').click();
    right();
    expect([shown(), document.activeElement?.id]).toEqual([[b], 'btn-lo-i-' + b + '-medkit']);
    btn('btn-lo-i-' + b + '-medkit').click(); // останній зі складу — у третього плитки немає
    right();
    expect([shown(), document.activeElement?.id]).toEqual([[c], 'btn-lo-next']);
    expect(deps.box.tabIndex, 'клік по тлу лишає фокус у вікні').toBe(-1);
    expect([btn('btn-lo-next').title, btn('btn-lo-next').getAttribute('aria-label')]).toEqual(['Наступний боєць · →', 'Наступний боєць']);
  });

  it('бюст: торкання обраного показує картку, показаного — прибирає (далі сусід), нового — додає й показує; один — стрілки вимкнені', () => {
    const [a, b, c, d] = party.roster.soldiers.map((s) => s.id);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    btn(pickId(c)).click();
    expect(shown()).toEqual([c]);
    btn('btn-deploy').click();
    expect(party.roster.pick, 'перегляд складу не міняє').toBeUndefined();
    lo.open(vi.fn());
    expect(shown(), 'нове відкриття — з першого').toEqual([a]);
    btn(pickId(c)).click();
    btn(pickId(c)).click(); // останнього прибрано — показано сусіда ліворуч
    expect(shown()).toEqual([b]);
    btn(pickId(d)).click();
    expect(shown()).toEqual([d]);
    btn(pickId(a)).click();
    btn(pickId(a)).click(); // першого — сусіда праворуч
    expect(shown()).toEqual([b]);
    expect([btn('btn-lo-prev').disabled, btn('btn-lo-next').disabled]).toEqual([false, false]);
    btn(pickId(b)).click();
    expect(shown()).toEqual([d]);
    expect([btn('btn-lo-prev').disabled, btn('btn-lo-next').disabled]).toEqual([true, true]);
    btn(pickId(d)).click();
    expect([shown(), current()]).toEqual([[], []]);
  });

  it('позначки на бюсті: зброя обраного і «✓N» виданих речей; без виданого — без «✓»', () => {
    const [a, b] = missionSquad(party.roster);
    Object.assign(party.workshop.store, { sniper: 1, scope: 1, 'light-armor': 1, grenade: 1, web: 1 });
    createLoadout(deps).open(vi.fn());
    const mark = (id: string): (string | undefined)[] => [
      btn(pickId(id)).querySelector('.lo-issued')?.textContent ?? undefined,
      btn(pickId(id)).querySelector<HTMLElement>('.wpn-icon')?.dataset.weapon,
    ];
    expect([mark(a.id), mark(b.id), mark(party.roster.soldiers[3].id)]).toEqual([
      [undefined, 'rifle'],
      [undefined, 'rifle'],
      [undefined, undefined],
    ]);
    tile('w', a.id, 'sniper').click();
    tile('m', a.id, 'scope').click();
    tile('a', a.id, 'light').click();
    btn('btn-lo-i-' + a.id + '-grenade').click();
    tile('l', a.id, 'web').click();
    expect([mark(a.id), mark(b.id)]).toEqual([
      ['✓5', 'sniper'],
      [undefined, 'rifle'],
    ]);
    expect(btn(pickId(a.id)).title).toContain('видано зі складу: 5');
    btn('btn-lo-i-' + a.id + '-grenade').click(); // знято — `false`, а не відсутнє поле
    expect(mark(a.id)[0]).toBe('✓4');
  });

  it('назва — один рядок: зброя в руках, після торкання — натиснута річ; гортання повертає зброю (ADR-0356 рішення 5)', () => {
    const [a] = missionSquad(party.roster);
    Object.assign(party.workshop.store, { sniper: 1, scope: 1, 'light-armor': 1, medkit: 1, web: 1 });
    createLoadout(deps).open(vi.fn());
    const weapon = WEAPONS.sniper.name + ' · ' + itemName('scope');
    const sheet = (): string | undefined => document.querySelector('.lo-notes > .on')?.textContent ?? undefined;
    expect(document.querySelectorAll('.lo-card.on > .lo-note')).toHaveLength(1);
    expect(note()).toBe('АР-14 «Гарт»');
    tile('w', a.id, 'sniper').click();
    expect([note(), sheet()]).toEqual([WEAPONS.sniper.name, WEAPONS.sniper.name]);
    tile('m', a.id, 'scope').click();
    expect([note(), sheet()]).toEqual([itemName('scope'), itemName('scope')]);
    tile('a', a.id, 'light').click();
    expect([note(), sheet()]).toEqual([itemName('light-armor'), itemName('light-armor')]);
    btn('btn-lo-i-' + a.id + '-medkit').click();
    expect(note()).toBe(itemName('medkit'));
    tile('l', a.id, 'web').click();
    expect(note()).toBe('Тенета');
    tile('a', a.id, 'none').click();
    expect([note(), sheet()]).toEqual([weapon, undefined]);
    btn('btn-lo-i-' + a.id + '-medkit').click();
    btn('btn-lo-next').click();
    btn('btn-lo-prev').click();
    expect(note()).toBe(weapon);
  });
});

// п85.3 (Т.812, ADR-0373): поверхня змаху вікна висадки — де він береться, що тисне і що їде; сам жест — swipe.test.ts,
// справжня розкладка — e2e/swipe-loadout.scenario.ts
describe('п85.3: swipe — поверхня змаху бійців', () => {
  const on = (): string => document.querySelector<HTMLElement>('.lo-card.on')!.dataset.unit!;
  const q = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;

  it('будь-де у вікні, крім ряду бюстів; поза вікном, у закритому вікні й з одним бійцем — ні', () => {
    const lo = createLoadout(deps);
    expect(lo.swipe(deps.box), 'вікно закрито').toBeNull();
    lo.open(vi.fn(), { kind: 'gate' });
    const [a, b, c] = missionSquad(party.roster).map((s) => s.id);
    expect(lo.swipe(deps.box), 'тло вікна').not.toBeNull();
    for (const sel of ['#loadout-title', '.lo-brief', '.lo-pick-cap', '.lo-cards', '.lo-card.on .lo-figure', '#btn-lo-prev', '#btn-deploy'])
      expect(lo.swipe(q(sel)), sel).not.toBeNull();
    for (const sel of ['.lo-pickrow', '#' + pickId(a!)]) expect(lo.swipe(q(sel)), sel).toBeNull();
    expect(lo.swipe(document.body), 'поза вікном').toBeNull();
    // перше торкання показує бійця, друге прибирає; після `b` перед гравцем уже `c`
    for (const id of [b!, b!, c!]) btn(pickId(id)).click();
    expect(btn('btn-lo-next').disabled).toBe(true);
    expect(lo.swipe(deps.box), 'один боєць').toBeNull();
    lo.close();
    expect(lo.swipe(deps.box), 'після закриття').toBeNull();
  });

  it('змах ліворуч — стрілка ›, праворуч — ‹, по колу; закрите тим часом вікно — нічого', () => {
    const [a, b, c] = missionSquad(party.roster).map((s) => s.id);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    const go = (dir: 1 | -1): void => lo.swipe(q('.lo-cards'))!.go(dir)!();
    go(1);
    expect(on()).toBe(b);
    go(-1);
    go(-1);
    expect(on()).toBe(c);
    btn(zoneId('weapon', c!)).focus();
    go(1);
    expect([on(), document.activeElement?.id], 'фокус — на стрілці, як від тапу').toEqual([a, 'btn-lo-next']);
    const late = lo.swipe(q('.lo-cards'))!.go(1)!;
    lo.close();
    late();
    expect(deps.box.innerHTML).toBe('');
  });

  it('їде картка перед гравцем, поруч — видима картка сусіда по колу, з нею — плитки вибору; після жесту стилів немає', () => {
    const [a, b, c] = missionSquad(party.roster).map((s) => s.id);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    openZone('w', a!);
    const card = (id: string | undefined): HTMLElement => q('.lo-card[data-unit="' + id + '"]');
    const rect = (left: number, width: number) => (): DOMRect => ({ left, width, right: left + width, top: 0, height: 100 }) as DOMRect;
    q('.lo-cards').getBoundingClientRect = rect(50, 300);
    q('.lo-sheet').getBoundingClientRect = rect(150, 200); // низьке вікно: плитки — праворуч
    const s = lo.swipe(q('.lo-cards'))!;
    expect(s.size).toBe(300);
    let stage = s.stage(1);
    expect(stage.width).toBe(306);
    stage.put(-120);
    expect(card(a).style.transform).toBe('translateX(-120px)');
    expect([card(b).style.transform, card(b).style.visibility]).toEqual(['translateX(186px)', 'visible']);
    expect(card(c).getAttribute('style')).toBeNull();
    expect(card(b).querySelectorAll('.lo-lines line').length, 'лінії зон сусіда').toBeGreaterThan(0);
    expect(q('.lo-sheet').style.transform).toBe('translateX(-120px)');
    expect(q('.lo-sheet').style.clipPath, 'плитки не налазять на стрілку ‹').toBe('inset(-24px 0px 0px 20px)');
    stage.end();
    stage = s.stage(-1);
    stage.put(40);
    expect(card(c).style.transform).toBe('translateX(-266px)');
    expect(q('.lo-sheet').style.clipPath, 'і на ›').toBe('inset(-24px 40px 0px 0px)');
    stage.end();
    expect(deps.box.querySelectorAll('.lo-card[style], .lo-sheet[style]')).toHaveLength(0);
    expect(document.querySelector('.lo-sheet'), 'сам рух плиток не закриває').not.toBeNull();
    s.go(1)!();
    expect([on(), document.querySelector('.lo-sheet')], 'боєць змінився — плитки закрито').toEqual([b, null]);
  });
});

describe('п29.10: модуль, броня, шашка й глушник у вікні спорядження', () => {
  it('зона «Модуль» — лише зі зброєю «Кузні» і модулем, що пасує; тап ставить, повторний — знімає, інший — міняє', () => {
    const s = missionSquad(party.roster)[0];
    party.workshop.store.launcher = 1;
    party.workshop.store.scope = 1;
    party.workshop.store.mag = 1;
    party.workshop.store['long-barrel'] = 1;
    expect(weaponChoices(party, s)).toEqual(['rifle', 'launcher']);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(btn(zoneId('mod', s.id))).toBeNull(); // у «Гарта» модулів немає
    tile('w', s.id, 'launcher').click();
    expect(party.workshop.equipped[s.id]?.weapon).toBe('launcher');
    tile('m', s.id, 'mag').click();
    expect(party.workshop.equipped[s.id]?.mod).toBe('mag');
    expect(tile('m', s.id, 'mag').getAttribute('aria-pressed')).toBe('true');
    // п44.4 (Т.438): картинка модуля замість назви; назва — у підказці кнопки й aria-label картинки
    expect(tile('m', s.id, 'mag').textContent).toBe('✓');
    expect(tile('m', s.id, 'mag').getAttribute('aria-label')).toBe(itemName('mag') + ' — при бійцеві, зняти на склад');
    expect(tile('m', s.id, 'mag').title.startsWith(itemName('mag') + ': ')).toBe(true);
    tile('m', s.id, 'scope').click(); // інший — міняє, магазин — на склад
    expect(party.workshop.equipped[s.id]?.mod).toBe('scope');
    expect(party.workshop.store.mag).toBe(1);
    tile('m', s.id, 'scope').click(); // той самий — знімає
    expect(party.workshop.equipped[s.id]?.mod).toBeUndefined();
    expect(party.workshop.store.scope).toBe(1);
    // зброя, що лежить лише з модулем, — видається з ним
    party.workshop.modded = { jet: { 'long-barrel': 1 } };
    lo.close();
    lo.open(vi.fn());
    expect(weaponChoices(party, s)).toEqual(['rifle', 'launcher', 'jet']);
    expect(tile('w', s.id, 'jet')).toBeNull(); // без модуля «Гейзера» на складі немає
    expect(tile('w', s.id, 'jet-long-barrel').getAttribute('aria-label')).toContain('· Ствол');
    expect(document.querySelector<HTMLElement>('#btn-lo-w-' + s.id + '-jet-long-barrel .lo-wmod')!.dataset.item).toBe('long-barrel');
    expect(tile('w', s.id, 'jet-long-barrel').title).toContain(' · на складі 1');
    tile('w', s.id, 'jet-long-barrel').click();
    expect(party.workshop.equipped[s.id]).toMatchObject({ weapon: 'jet', mod: 'long-barrel' });
    expect(party.workshop.store.launcher).toBe(1);
  });

  it('Т.319 (#648): кнопка на кожну копію зброї — без модуля і з кожним модулем; тап видає саме цю копію', () => {
    const s = missionSquad(party.roster)[0];
    party.workshop.store.mg = 1;
    party.workshop.modded = { mg: { scope: 1, mag: 2 } };
    expect(weaponPicks(party, s)).toEqual([{ id: 'rifle' }, { id: 'mg' }, { id: 'mg', mod: 'scope' }, { id: 'mg', mod: 'mag' }]);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(tile('w', s.id, 'mg').getAttribute('aria-label')).toBe(WEAPONS.mg.name);
    expect(tile('w', s.id, 'mg-scope').getAttribute('aria-label')).toBe(WEAPONS.mg.name + ' · ' + itemName('scope'));
    expect(tile('w', s.id, 'mg-mag').title).toContain(' · на складі 2');
    tile('w', s.id, 'mg-mag').click(); // маючи копію без модуля — береться копія з магазином
    expect(party.workshop.equipped[s.id]).toMatchObject({ weapon: 'mg', mod: 'mag' });
    expect(party.workshop.store.mg).toBe(1);
    expect(tile('w', s.id, 'mg-mag').getAttribute('aria-pressed')).toBe('true');
    tile('w', s.id, 'mg').click(); // інша копія — магазинна на склад
    expect(party.workshop.equipped[s.id]?.weapon).toBe('mg');
    expect(party.workshop.equipped[s.id]?.mod).toBeUndefined();
    expect(party.workshop.modded?.mg?.mag).toBe(2);
  });

  it('Т.319 (#648): заміна модуля й броні — атомарна: ядро відмовило — стан без змін', () => {
    const s = missionSquad(party.roster)[0];
    party.workshop.store.launcher = 1;
    party.workshop.store.mag = 1;
    party.workshop.store.scope = 1;
    party.workshop.store.armor = 1;
    party.workshop.store['light-armor'] = 1;
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    tile('w', s.id, 'launcher').click();
    tile('m', s.id, 'mag').click();
    tile('a', s.id, 'light').click();
    const scope = tile('m', s.id, 'scope');
    const heavy = tile('a', s.id, 'heavy');
    party.workshop.store.scope = 0; // склад змінився після рендеру
    party.workshop.store.armor = 0;
    const ap = s.maxAp;
    scope.click();
    heavy.click();
    expect(deps.journal).toHaveBeenCalledWith('✗ Модуля немає на складі: ' + itemName('scope'), 'lose');
    expect(deps.journal).toHaveBeenCalledWith('✗ Предмета немає на складі: ' + itemName('armor'), 'lose');
    expect(party.workshop.equipped[s.id]).toMatchObject({ weapon: 'launcher', mod: 'mag', light: true });
    expect(party.workshop.store.mag).toBe(0);
    expect(party.workshop.store['light-armor']).toBe(0);
    expect(s.maxAp).toBe(ap);
  });

  it('зона «Броня» — «без · легка · важка» з «AP X → Y» від AP без броні; перемикач міняє броню через склад', () => {
    const s = missionSquad(party.roster)[0];
    const bare = s.maxAp;
    party.workshop.store.armor = 1;
    party.workshop.store['light-armor'] = 1;
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(tile('a', s.id, 'none').getAttribute('aria-pressed')).toBe('true');
    expect(tile('a', s.id, 'none').textContent).toBe('без');
    // п44.4 (Т.438): легка й важка — картинки замість слів; назва — на початку підказки
    expect(tile('a', s.id, 'light').querySelector('.itm-icon')!.getAttribute('data-item')).toBe('light-armor');
    expect(tile('a', s.id, 'heavy').querySelector('.itm-icon')!.getAttribute('data-item')).toBe('armor');
    expect(tile('a', s.id, 'heavy').title.startsWith('Важка броня: ')).toBe(true);
    expect(tile('a', s.id, 'light').title).toContain('(AP ' + bare + ' → ' + (bare + 2) + ')');
    tile('a', s.id, 'light').click();
    expect(party.workshop.equipped[s.id]?.light).toBe(true);
    expect(s.maxAp).toBe(bare + 2);
    // у легкій — текст важкої все одно від AP без броні (283 (а))
    expect(tile('a', s.id, 'heavy').title).toContain('(AP ' + bare + ' → ' + (bare - 2) + ')');
    tile('a', s.id, 'heavy').click();
    expect(party.workshop.equipped[s.id]).toMatchObject({ armor: true });
    expect(party.workshop.equipped[s.id]?.light).toBeUndefined();
    expect(party.workshop.store['light-armor']).toBe(1);
    expect(s.maxAp).toBe(bare - 2);
    tile('a', s.id, 'heavy').click(); // та сама — зняти (ADR-0356 рішення 4)
    expect(party.workshop.equipped[s.id]?.armor).not.toBe(true);
    expect([s.maxAp, party.workshop.store.armor]).toEqual([bare, 1]);
    tile('a', s.id, 'heavy').click();
    tile('a', s.id, 'none').click(); // «без» — те саме
    expect(party.workshop.equipped[s.id]?.armor).not.toBe(true);
    expect([s.maxAp, party.workshop.store.armor]).toEqual([bare, 1]);
    // без броні на складі і на бійці — зона веде в «Кузню» (ADR-0364 п. 15); легку відкрито тим самим протоколом
    party.workshop.store.armor = 0;
    party.workshop.store['light-armor'] = 0;
    lo.close();
    lo.open(vi.fn());
    party.research.completed.push('armor');
    expectForge(btn(zoneId('armor', s.id)), 'light-armor');
  });

  it('шашка казана, глушник, «Жайвір» і «Кріт» «Кузні» — плитка-перемикач, як стимулятор', () => {
    const s = missionSquad(party.roster)[0];
    party.workshop.store.smoke = 1;
    party.workshop.store.jammer = 1;
    party.workshop.store.skylark = 1; // ADR-0366 п. 15
    party.workshop.store.mole = 1; // ADR-0368 п. 42
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    // п44.4: картинка замість слова («шашка», «глушник»)
    for (const id of ['smoke', 'jammer', 'skylark', 'mole']) {
      expect(btn('btn-lo-i-' + s.id + '-' + id).textContent).toBe('×1'); // п45.2: «×N» на складі
      expect(
        btn('btn-lo-i-' + s.id + '-' + id)
          .querySelector('.itm-icon')!
          .getAttribute('data-item')
      ).toBe(id);
    }
    btn('btn-lo-i-' + s.id + '-smoke').click();
    btn('btn-lo-i-' + s.id + '-jammer').click();
    btn('btn-lo-i-' + s.id + '-skylark').click();
    btn('btn-lo-i-' + s.id + '-mole').click();
    expect(party.workshop.equipped[s.id]).toMatchObject({ smoke: true, jammer: true, skylark: true, mole: true });
    expect(btn('btn-lo-i-' + s.id + '-smoke').textContent).toBe('✓');
    expect(btn('btn-lo-i-' + s.id + '-smoke').getAttribute('aria-pressed')).toBe('true');
  });
});

// п35.3 (Т.360, ADR-0268 п. 3; рішення власника «А · схвалюю»): смуга брифінгу — сцена типу місії, назва й район
describe('смуга брифінгу (п35.3)', () => {
  it('у кожного з 21 типу місій є файл сцени; кожен тип інциденту має свою сцену', () => {
    // п36.8 (Т.374): «Обряд» і «Зірвати ритуал»; п40.4 (Т.403): облога; п51.4 (Т.489): «Кур'єр Розриву»; п63.4 (Т.617): «Уламок Розриву»; п70.4 (Т.669): «Ретранслятор»; п84.5 (Т.805): «Заслін»
    expect(MISSION_SCENE_IDS).toHaveLength(21);
    for (const id of MISSION_SCENE_IDS) expect(missionSceneUrl(id), id).not.toBeNull();
    expect(new Set(INCIDENT_TYPES.map((t) => INCIDENT_SCENE[t])).size).toBe(INCIDENT_TYPES.length);
    expect(INCIDENT_SCENE["кур'єр"]).toBe('inc-courier');
    expect(INCIDENT_SCENE['уламок']).toBe('inc-shard');
    expect(INCIDENT_SCENE['ретранслятор']).toBe('inc-relay');
    expect(INCIDENT_SCENE['заслін']).toBe('inc-cordon');
  });

  it('п42.7 (Т.423): премія зонда — за типом і пресетом, як missionBonus; в інших місій премії в смузі немає', () => {
    const pos = { x: 3, y: 3 };
    party.geo.probes.push({ id: 'p8', kind: 'розвідник', pos, target: pos, detected: true, status: 'приземлився', landedTicksLeft: 4 });
    expect(missionBrief(party, { kind: 'probe', probeId: 'p8' })?.bonus).toBe(missionBonus('розвідник', party.campaign.preset));
    const hard = { ...party, campaign: { ...party.campaign, preset: 'складний' as const } };
    expect(missionBrief(hard, { kind: 'probe', probeId: 'p8' })?.bonus).toBe(99); // 110 × 0,9 (economy.test.ts)
    expect(missionBrief(party, { kind: 'gate' })?.bonus).toBeUndefined();
  });

  it('назва й район: зонд за видом і клітинкою, інцидент за типом, печать за районом, фінали без району', () => {
    const pos = { x: 3, y: 3 };
    party.geo.probes.push({ id: 'p9', kind: 'збирач', pos, target: pos, detected: true, status: 'приземлився', landedTicksLeft: 4 });
    expect(missionBrief(party, { kind: 'probe', probeId: 'p9' })).toEqual({
      scene: 'probe-harvester',
      title: 'Зонд-збирач',
      region: regionOf(pos),
      bonus: missionBonus('збирач', party.campaign.preset), // п42.7 (Т.423): премія за перемогу
    });
    party.geo.probes[party.geo.probes.length - 1].kind = 'розвідник';
    expect(missionBrief(party, { kind: 'probe', probeId: 'p9' })?.title).toBe('Зонд-розвідник');
    expect(missionBrief(party, { kind: 'probe', probeId: 'нема' })).toBeNull();
    party.campaign.incidents.list.push({ id: 'incident9', type: 'оборона', region: 'east', pos, spawnedAt: 0, expiresAt: 600 });
    expect(missionBrief(party, { kind: 'incident', incidentId: 'incident9' })).toEqual({
      scene: 'inc-defense',
      title: 'Оборона генератора',
      region: 'east',
    });
    // п84.3 (Т.803, ADR-0371 п. 41): «Заслін» видає апарати на бій — рядок у вікні висадки
    party.campaign.incidents.list.push({ id: 'incident10', type: 'заслін', region: 'east', pos, spawnedAt: 0, expiresAt: 600 });
    const cordon = missionBrief(party, { kind: 'incident', incidentId: 'incident10' });
    expect(cordon).toEqual({ scene: 'inc-cordon', title: 'Заслін', region: 'east', kit: true });
    document.body.innerHTML = briefHtml(cordon);
    const kit = document.querySelector('.lo-cap .lo-kit')!;
    expect(kit.textContent).toBe('⛭ На цей бій кожен має «Крота» й «Жайвора» від місії; свої не витрачаються.');
    document.body.innerHTML = briefHtml({ scene: 'inc-defense', title: 'Оборона генератора', region: 'east' });
    expect(document.querySelector('.lo-kit')).toBeNull();
    expect(missionBrief(party, { kind: 'incident', incidentId: 'нема' })).toBeNull();
    expect(missionBrief(party, { kind: 'seal', region: 'south' })).toEqual({ scene: 'seal', title: 'Печать', region: 'south' });
    expect(missionBrief(party, { kind: 'gate' })).toEqual({ scene: 'gate', title: 'Брама Розриву' });
    expect(missionBrief(party, { kind: 'heart' })).toEqual({ scene: 'heart', title: 'Серце Розриву' });
    expect(missionBrief(party, { kind: 'sortie' })).toEqual({ scene: 'sortie', title: 'Вилазка 1 по той бік' });
    expect(missionBrief(party, { kind: 'finale' })).toEqual({ scene: 'finale', title: 'Джерело Голосу' });
  });

  // п36.8 (Т.374, ADR-0270 п. 8): «Обряд» — район активного обряду, «Зірвати ритуал» — район зрадника; без стану — без району
  it('брифінг «Зради в місті»: сцени «Обряду» й «Зірвати ритуал», район — з обряду й зрадника', () => {
    expect(missionBrief(party, { kind: 'rite' })).toEqual({ scene: 'rite', title: 'Обряд' });
    expect(missionBrief(party, { kind: 'ritual' })).toEqual({ scene: 'ritual', title: 'Зірвати ритуал' });
    const p = { ...party, campaign: { ...party.campaign } };
    p.campaign.betrayal = { traitor: 'east', suspects: ['east', 'west'], clues: 2, day: 30, ritualDay: 30, riteDay: 31 };
    expect(missionBrief(p, { kind: 'ritual' })).toEqual({ scene: 'ritual', title: 'Зірвати ритуал', region: 'east' });
    expect(missionBrief(p, { kind: 'rite' })).toEqual({ scene: 'rite', title: 'Обряд' });
    p.campaign.betrayal.rite = { region: 'north', pos: { x: 3, y: 4 }, spawnedAt: 0, expiresAt: 720 };
    expect(missionBrief(p, { kind: 'rite' })).toEqual({ scene: 'rite', title: 'Обряд', region: 'north' });
    expect(missionSceneUrl('rite')).not.toBeNull();
    expect(missionSceneUrl('ritual')).not.toBeNull();
  });

  it('розмітка: сцена, назва, «район «…»» — під заголовком, над картками; без брифінгу смуги немає', () => {
    document.body.innerHTML = briefHtml({ scene: 'inc-nest', title: 'Гніздо Розриву', region: 'west' });
    const strip = document.querySelector('.lo-brief')!;
    expect(strip.classList.contains('has-scene')).toBe(true);
    expect(strip.querySelector('.lo-scene img')!.getAttribute('src')).toBe(missionSceneUrl('inc-nest'));
    expect(strip.querySelector('.lo-cap b')!.textContent).toBe('Гніздо Розриву');
    expect(strip.querySelector('.lo-cap span')!.textContent).toBe('район «' + REGION_NAMES.west + '»');
    document.body.innerHTML = briefHtml({ scene: 'gate', title: 'Брама Розриву' });
    expect(document.querySelector('.lo-cap span')).toBeNull();
    expect(briefHtml(null)).toBe('');
    // п42.7 (Т.423; рішення власника «У «Спорядженні»»): премія за перемогу — після району; п52.3 (Т.497, ADR-0293 п. 4):
    // значком «¤ +110», слова — для зчитувача (приховані) і в підказці
    document.body.innerHTML = briefHtml({ scene: 'probe-scout', title: 'Зонд-розвідник', region: 'west', bonus: 110 });
    // аудит PR #899: порядок у смузі — назва, район, премія
    expect(document.querySelector('.lo-cap')!.textContent).toBe(
      'Зонд-розвідник' + 'район «' + REGION_NAMES.west + '»' + '¤ Премія за перемогу: +110'
    );
    const bonus = document.getElementById('lo-bonus')!;
    expect(bonus.textContent).toBe('¤ Премія за перемогу: +110');
    expect(bonus.title).toBe('Премія за перемогу: 110');
    expect(bonus.querySelector('[aria-hidden]')!.textContent).toBe('¤');
    expect(bonus.querySelector('.sr-only')!.textContent).toBe(' Премія за перемогу:');
    const squad = missionSquad(party.roster);
    document.body.innerHTML = loadoutHtml(party, squad, { scene: 'heart', title: 'Серце Розриву' });
    expect(document.querySelector('#loadout-title + .lo-brief + .lo-pickbox + .lo-carousel')).not.toBeNull();
    document.body.innerHTML = loadoutHtml(party, squad);
    expect(document.querySelector('.lo-brief')).toBeNull();
  });

  it('контролер: open з місією — смуга; повторне відкриття без місії — без смуги', () => {
    const lo = createLoadout(deps);
    lo.open(vi.fn(), { kind: 'seal', region: 'north' });
    expect(deps.box.querySelector('.lo-brief .lo-cap b')!.textContent).toBe('Печать');
    lo.close();
    lo.open(vi.fn());
    expect(deps.box.querySelector('.lo-brief')).toBeNull();
  });
});

// ADR-0362 EARS 6–7: три ромби у смузі брифінгу
describe('шкала небезпеки', () => {
  const level = (): string | undefined => deps.box.querySelector<HTMLElement>('.lo-cap > .lo-danger')?.dataset.level;
  const bare = { armor: false, light: false } as unknown as SoldierEquipment;

  it('рівень — за сценою (таблиця п. 7), +1 — хоч один без броні, не більше 3; у таблиці всі сцени', () => {
    const squad = missionSquad(party.roster);
    const at = (s: string): string =>
      MISSION_SCENE_IDS.filter((id) => missionDanger(party, id, squad) === Number(s))
        .sort()
        .join(' ');
    const bareLevels = MISSION_SCENE_IDS.map((id) => missionDanger(party, id, squad)!);
    for (const s of squad) party.workshop.equipped[s.id] = { ...bare, armor: s !== squad[0], light: s === squad[0] };
    expect(at('1')).toBe('inc-anchor last-stand probe-harvester probe-scout rite');
    expect(at('2')).toBe(
      'gate inc-cordon inc-courier inc-defense inc-escort inc-nest inc-relay inc-rescue inc-sabotage inc-shard seal storm'
    );
    expect(at('3')).toBe('finale heart ritual sortie');
    expect(bareLevels).toEqual(MISSION_SCENE_IDS.map((id) => Math.min(3, missionDanger(party, id, squad)! + 1)));
    party.workshop.equipped[squad[2]!.id] = bare; // досить одного
    expect(missionDanger(party, 'gate', squad)).toBe(3);
    expect(missionDanger(party, 'gate', squad.slice(0, 2))).toBe(2);
    expect(missionDanger(party, 'gate', [])).toBe(2);
    expect(missionDanger(party, 'нова' as MissionSceneId, squad)).toBeUndefined();
  });

  it('видача, зняття й склад загону міняють рівень одразу, а сцена не малюється заново', () => {
    party.workshop.store['light-armor'] = 9;
    createLoadout(deps).open(vi.fn(), { kind: 'gate' });
    const scene = deps.box.querySelector('.lo-brief .lo-scene');
    const mark = deps.box.querySelector<HTMLElement>('.lo-danger')!;
    expect([level(), mark.getAttribute('aria-label'), mark.title]).toEqual(['3', 'Небезпека: висока', 'Небезпека: висока']);
    expect(deps.box.querySelectorAll('.lo-danger > svg.on')).toHaveLength(3);
    btn('btn-gear-squad').click();
    expect([level(), deps.box.querySelectorAll('.lo-danger').length]).toEqual(['2', 1]);
    expect(deps.box.querySelector('.lo-danger')!.getAttribute('aria-label')).toBe('Небезпека: середня');
    expect(deps.box.querySelectorAll('.lo-danger > svg.on')).toHaveLength(2);
    btn('btn-gear-squad').click(); // «Повернути»
    expect(level()).toBe('3');
    btn('btn-gear-squad').click();
    const spare = party.roster.soldiers.find((s) => party.workshop.equipped[s.id] === undefined)!;
    btn(pickId(chosenSquad(party.roster, 3)[0]!.id)).click(); // місце в повному загоні — новому, без броні
    btn(pickId(spare.id)).click();
    expect(level()).toBe('3');
    btn('btn-gear-' + spare.id).click();
    expect(level()).toBe('2');
    expect(deps.box.querySelector('.lo-brief .lo-scene')).toBe(scene);
  });

  it('вікно без місії — без ромбів', () => {
    createLoadout(deps).open(vi.fn());
    expect(deps.box.querySelector('.lo-danger')).toBeNull();
  });
});

// ADR-0362 (EARS 2–5, 13–14, 16–17): смужка на плитках загону, бурштинові зони й плитки, «Спорядити» загону й бійця
describe('«Спорядити» у вікні висадки', () => {
  const squad = (): string => btn('btn-gear-squad').textContent;
  const avail = (): string[] =>
    [...document.querySelectorAll<HTMLElement>('.lo-card.on .gear-avail')].map((e) => e.dataset.zone ?? e.id.replace(/.*-/, ''));
  const strips = (): (string | undefined)[] =>
    [...document.querySelectorAll<HTMLElement>('.lo-pick')].map((p) =>
      p.querySelector('.gear-strip') === null
        ? undefined
        : [...p.querySelectorAll('.gear-strip > i')].map((i) => i.className || '-').join(' ')
    );

  it('смужка — лише на обраних; зони й плитки світяться; кнопка — третьою в ряду дій, кнопка бійця — у шапці', () => {
    Object.assign(party.workshop.store, { optics: 1, 'light-armor': 1, cloak: 1, medkit: 1, armor: 2 });
    createLoadout(deps).open(vi.fn());
    const [a, b] = chosenSquad(party.roster, 3);
    expect(strips().slice(0, 2)).toEqual(['up up - - up up', '- - - - - -']);
    expect(strips().filter((x) => x === undefined)).toHaveLength(party.roster.soldiers.length - 3);
    expect(avail()).toEqual(['eye', 'armor', 'loot', 'medkit']);
    expect([...document.querySelectorAll('.lo-actions > button')].map((x) => x.id)).toEqual([
      'btn-deploy',
      'btn-deploy-cancel',
      'btn-gear-squad',
    ]);
    expect(squad()).toBe('Спорядити4');
    expect(btn('btn-gear-' + a!.id).closest('.lo-head')).not.toBeNull();
    expect(btn('btn-gear-' + b!.id)).toBeNull(); // важку броню кнопка не дає — бійцеві видавати нічого
  });

  it('загін: видає, стає «Повернути» і повертає; фокус лишається, вікно й склад оновлено', () => {
    Object.assign(party.workshop.store, { medkit: 2, scope: 1 });
    createLoadout(deps).open(vi.fn());
    const [a, b] = chosenSquad(party.roster, 3);
    btn('btn-gear-squad').focus();
    btn('btn-gear-squad').click();
    expect([a, b].map((s) => party.workshop.equipped[s!.id]?.medkit)).toEqual([true, true]);
    expect([squad(), avail(), document.activeElement?.id]).toEqual(['Повернути', [], 'btn-gear-squad']);
    expect(strips()[0]).toBe('- - - - - on');
    expect(deps.renderAll).toHaveBeenCalledTimes(1);
    btn('btn-gear-squad').click();
    expect([party.workshop.equipped, party.workshop.store.medkit, squad()]).toEqual([{}, 2, 'Спорядити2']);
    btn('btn-gear-squad').click();
    btn('btn-lo-i-' + a!.id + '-medkit').click(); // зняв руками — «Повернути» немає, знову «Спорядити»
    expect(squad()).toBe('Спорядити1');
    const note = (): string => document.querySelector('.lo-card.on .lo-note')!.textContent;
    expect(note()).toBe('Регенеративний гель');
    btn('btn-gear-squad').click(); // рядок картки — знову про зброю, не про торкнуту раніше річ
    expect(note()).not.toBe('Регенеративний гель');
  });

  it('боєць: лише його частка плану загону, решта — кнопці загону', () => {
    Object.assign(party.workshop.store, { medkit: 2, grenade: 1 });
    createLoadout(deps).open(vi.fn());
    const [a, b] = chosenSquad(party.roster, 3);
    btn('btn-lo-next').click();
    btn('btn-gear-' + b!.id).click();
    expect(party.workshop.equipped).toEqual({ [b!.id]: expect.objectContaining({ medkit: true, grenade: false }) });
    expect(btn('btn-gear-' + b!.id).title).toBe('Повернути, як було: 1');
    expect(squad()).toBe('Спорядити2');
    btn('btn-gear-' + b!.id).click();
    expect([party.workshop.equipped, party.workshop.store.medkit]).toEqual([{}, 2]);
    expect(btn('btn-gear-' + a!.id)).not.toBeNull();
  });

  it('зміна загону міняє план; без загону кнопка вимкнена', () => {
    party.workshop.store.medkit = 9;
    createLoadout(deps).open(vi.fn());
    const ids = chosenSquad(party.roster, 3).map((s) => s.id);
    expect(squad()).toBe('Спорядити3');
    btn(pickId(ids[0]!)).click();
    expect(squad()).toBe('Спорядити2');
    for (const id of ids.slice(1)) {
      if (btn(pickId(id)).getAttribute('aria-current') !== 'true') btn(pickId(id)).click();
      btn(pickId(id)).click();
    }
    expect([btn('btn-gear-squad').disabled, squad()]).toEqual([true, 'Спорядити']);
  });

  it('подвійний тап: другий клік того самого місця видане не знімає', () => {
    party.workshop.store.medkit = 1;
    createLoadout(deps).open(vi.fn());
    const tap = (): boolean =>
      btn('btn-gear-squad').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 5, clientY: 5 }));
    tap();
    tap();
    expect([squad(), party.workshop.store.medkit]).toEqual(['Повернути', 0]);
    document.dispatchEvent(new MouseEvent('click', { detail: 1, clientX: 90, clientY: 90 })); // зняти вартового
  });
});

// ADR-0374 (EARS 1, 5–7, 10, 14): ▲ на зоні й на кращій копії, кнопка бійця з самою заміною, «Повернути»
describe('«на складі є краще» у вікні висадки', () => {
  const HINT = 'На складі є краще: Гранатомет «Грім» · Магазин';
  const marks = (): string[] => [...document.querySelectorAll('.lo-better')].map((e) => e.closest('button')!.id);

  it('штурмовик зі «Шквалом»: ▲ на зоні й на плитці «Грому» з «Магазином», а не голого; заміна й «Повернути» — кнопкою бійця', () => {
    party.research.completed.push('launcher', 'shotgun');
    const [a, b, c] = chosenSquad(party.roster, 3);
    Object.assign(party.roster.careers[a!.id]!, { role: 'assault', xp: 2 });
    for (const s of [b, c]) Object.assign(party.roster.careers[s!.id]!, { role: 'sniper', xp: 2 });
    party.workshop.store.shotgun = 1;
    equipWeapon(party.workshop, a!, 'shotgun');
    createLoadout(deps).open(vi.fn());
    expect([marks(), btn('btn-gear-' + a!.id)]).toEqual([[], null]);
    party.workshop.store.launcher = 1;
    party.workshop.modded = { launcher: { mag: 1 } };
    createLoadout(deps).open(vi.fn());
    const zone = btn(zoneId('weapon', a!.id));
    expect(marks()).toEqual([zone.id]);
    expect([zone.title.endsWith('. ' + HINT), zone.getAttribute('aria-label')!.endsWith('. ' + HINT)]).toEqual([true, true]);
    expect(zone.classList.contains('gear-avail')).toBe(false); // пунктир — лише порожнє
    expect(document.querySelector('.lo-pick .gear-strip > .better')!.className).toBe('on better');
    zone.click();
    const best = 'btn-lo-w-' + a!.id + '-launcher-mag';
    expect(marks()).toEqual([zone.id, best]);
    expect([...document.querySelectorAll('.lo-weapon.better')].map((e) => e.id)).toEqual([best]);
    expect(btn(best).getAttribute('aria-label')).toBe('Гранатомет «Грім» · Магазин. ' + HINT);
    expect(btn(best).title.endsWith('. ' + HINT)).toBe(true);
    expect(btn('btn-lo-w-' + a!.id + '-launcher').getAttribute('aria-label')).toBe('Гранатомет «Грім»');
    expect(btn('btn-gear-' + a!.id).title).toBe('Видати бійцеві зі складу й замінити на краще: 1');
    btn('btn-gear-' + a!.id).click();
    expect(party.workshop.equipped[a!.id]).toMatchObject({ weapon: 'launcher', mod: 'mag' });
    expect([party.workshop.store.shotgun, marks(), btn('btn-gear-' + a!.id).title]).toEqual([1, [], 'Повернути, як було: 1']);
    btn('btn-gear-' + a!.id).click();
    expect(party.workshop.equipped[a!.id]).toMatchObject({ weapon: 'shotgun' });
    expect([party.workshop.modded, marks()]).toEqual([{ launcher: { mag: 1 } }, [zone.id]]);
  });

  it('кнопка бійця — лише те, що є на складі зараз: гель видає, а «Шквал», який звільнить інший, — ні (EARS 14)', () => {
    party.research.completed.push('launcher', 'shotgun');
    const [a, b, c] = chosenSquad(party.roster, 3);
    for (const s of [a, b, c]) Object.assign(party.roster.careers[s!.id]!, { role: s === c ? 'sniper' : 'assault', xp: 2 });
    party.workshop.store.shotgun = 1;
    equipWeapon(party.workshop, a!, 'shotgun');
    Object.assign(party.workshop.store, { launcher: 1, medkit: 3 });
    createLoadout(deps).open(vi.fn());
    expect(btn('btn-gear-squad').textContent).toBe('Спорядити5'); // «Грім» першому, його «Шквал» другому, три гелі
    btn('btn-lo-next').click();
    expect(btn('btn-gear-' + b!.id).title).toBe('Видати бійцеві зі складу й замінити на краще: 1');
    btn('btn-gear-' + b!.id).click();
    expect(party.workshop.equipped[b!.id]).toMatchObject({ medkit: true });
    expect(party.workshop.equipped[b!.id]!.weapon).toBeUndefined();
    expect(party.workshop.equipped[a!.id]).toMatchObject({ weapon: 'shotgun', medkit: false });
  });

  it('модуль лише на зброю-заміну: зона «Модуль» — порожня без пунктиру, смужка — бурштинова; кнопка бійця ставить обидва', () => {
    party.research.completed.push('launcher', 'shotgun');
    const [a, b, c] = chosenSquad(party.roster, 3);
    for (const s of [a, b, c]) Object.assign(party.roster.careers[s!.id]!, { role: s === a ? 'assault' : 'sniper', xp: 2 });
    party.workshop.store.shotgun = 1;
    equipWeapon(party.workshop, a!, 'shotgun');
    Object.assign(party.workshop.store, { launcher: 1, mag: 1 });
    createLoadout(deps).open(vi.fn());
    const zone = btn(zoneId('mod', a!.id));
    expect([zone.className, zone.title]).toEqual(['lo-zone empty', 'Модуль: на складі нічого']);
    expect(document.querySelector('.lo-pick .gear-strip > [data-slot="mod"]')!.className).toBe('up');
    btn('btn-gear-' + a!.id).click();
    expect(party.workshop.equipped[a!.id]).toMatchObject({ weapon: 'launcher', mod: 'mag' });
  });
});

describe('порожня зона без запасу — перехід до «Кузні» (ADR-0364 п. 15, EARS 12)', () => {
  it('тап закриває вікно без висадки: «Почати» не кличе, склад і бійці ті самі, фокус лишає переходу', () => {
    const go = vi.fn();
    const lo = createLoadout(deps);
    const [a] = missionSquad(party.roster);
    const before = JSON.stringify([party.workshop, party.roster]);
    lo.open(go);
    expectForge(btn('btn-lo-i-' + a.id + '-optics'), 'optics');
    expect([go, deps.closed, deps.journal].map((f) => vi.mocked(f).mock.calls.length)).toEqual([0, 0, 0]);
    expect(JSON.stringify([party.workshop, party.roster])).toBe(before);
  });

  it('подвійний тап: другий клік того самого місця не доходить до «Замовити», що вже під пальцем', () => {
    const lo = createLoadout(deps);
    const [a] = missionSquad(party.roster);
    lo.open(vi.fn());
    const under = document.body.appendChild(document.createElement('button'));
    under.onclick = vi.fn();
    const tap = (el: HTMLElement, x: number): boolean =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: 50 }));
    tap(btn(zoneId('armor', a.id)), 50);
    expect(deps.openForge).toHaveBeenCalledTimes(1);
    tap(under, 52);
    expect(under.onclick).not.toHaveBeenCalled();
    tap(under, 150); // інше місце — звичайний тап
    expect(under.onclick).toHaveBeenCalledTimes(1);
  });

  it('що показує «Кузня»: око — саме його й недослідженим; броня, здобич, модуль — першу відкриту; немає — без речі', () => {
    const [a] = missionSquad(party.roster);
    const item = (z: 'eye' | 'armor' | 'loot' | 'mod'): string | undefined => forgeItemFor(party, a, z);
    expect(party.research.completed).toEqual([]);
    party.econ.money = 0; // гроші й трофеї не важать
    expect([item('eye'), item('armor'), item('loot'), item('mod')]).toEqual(['optics', undefined, 'venom', undefined]);
    party.research.completed.push('armor', 'weapon-mods');
    expect([item('armor'), item('mod')]).toEqual(['light-armor', undefined]); // «Гарт» модулів не бере
    const mods = Object.fromEntries(
      (['sniper', 'jet'] as const).map((w) => {
        party.workshop.equipped[a.id] = { weapon: w } as SoldierEquipment;
        return [w, item('mod')];
      })
    );
    expect(mods).toEqual({ sniper: 'scope', jet: 'long-barrel' }); // приціл «Гейзеру» не пасує
  });

  it.each(['погоня', 'бій'] as const)('%s перехоплювача: зони без запасу вимкнені, як без бази; зі складом — діють', (status) => {
    party.intercept.fighters[0].status = status;
    party.workshop.store.web = 1;
    const [a] = missionSquad(party.roster);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    const zones = [btn('btn-lo-i-' + a.id + '-optics'), btn(zoneId('armor', a.id)), btn(zoneId('loot', a.id))];
    expect(zones.map((z) => z.disabled)).toEqual([true, true, false]);
    expect(zones.map((z) => z.getAttribute('aria-label'))).toEqual([
      'Кібернетичне око: на складі нічого',
      'Броня: на складі нічого',
      'Здобич: обрати виріб · на складі 1',
    ]);
    zones[0].click();
    expect(deps.openForge).not.toHaveBeenCalled();
    expect(deps.box.classList.contains('hidden')).toBe(false);
  });
});
