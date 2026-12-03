// @vitest-environment jsdom
// п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): вікно «Спорядження перед вильотом» — вміст і контролер.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createParty, type Party } from '../core/save';
import { missionSquad } from '../core/squad';
import { RIFLE } from '../core/combat';
import { SHOTGUN, SNIPER_RIFLE } from '../core/weapons';
import { createLoadout, loadoutHtml, weaponChoices, type LoadoutDeps } from './loadout';

let party: Party;
let deps: LoadoutDeps;
const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;

beforeEach(() => {
  document.body.innerHTML = '<section class="hidden" id="loadout-dialog"></section>';
  party = createParty(42);
  deps = {
    box: document.getElementById('loadout-dialog')!,
    getParty: () => party,
    journal: vi.fn(),
    renderAll: vi.fn(),
    closed: vi.fn(),
  };
});

describe('вміст вікна (рішення власника п20.4 «А. Як запропоновано»)', () => {
  it('заголовок, картка на бійця загону, «Гарт» обрано, кнопки «Висадити загін» і «Скасувати»', () => {
    const squad = missionSquad(party.roster);
    document.body.innerHTML = loadoutHtml(party, squad);
    expect(document.getElementById('loadout-title')!.textContent).toBe('Спорядження перед вильотом');
    expect(document.querySelectorAll('.lo-card')).toHaveLength(squad.length);
    for (const s of squad) {
      const w = btn('btn-lo-w-' + s.id + '-rifle');
      expect(w.textContent).toBe('АР-14 «Гарт»');
      expect(w.getAttribute('aria-pressed')).toBe('true');
      expect(w.title).toBe('Шкода 3–6, дальність 12; усі три режими');
    }
    expect(document.querySelector('.lo-card')!.textContent).toContain('Зброя:');
    expect(document.querySelector('.lo-card')!.textContent).toContain('на складі нічого');
    expect(btn('btn-deploy').textContent).toBe('Висадити загін');
    expect(btn('btn-deploy-cancel').textContent).toBe('Скасувати');
    // п24.2 (ADR-0201; 220 (г)): картки — у смузі, що прокручується; кнопки — поза нею, закріплені внизу вікна
    const scroll = document.querySelector('.screen-dialog > .lo-cards')!;
    expect(scroll.querySelectorAll('.lo-card')).toHaveLength(squad.length);
    expect(scroll.querySelector('#btn-deploy')).toBeNull();
    expect(btn('btn-deploy').closest('.lo-actions')!.parentElement!.classList.contains('screen-dialog')).toBe(true);
  });

  it('зброя на вибір — «Гарт» і наявна на складі або при бійцеві; предмети — «+ видати» / «− зняти»', () => {
    const s = missionSquad(party.roster)[0];
    expect(weaponChoices(party, s)).toEqual(['rifle']);
    party.workshop.store.sniper = 2;
    party.workshop.store.medkit = 1;
    expect(weaponChoices(party, s)).toEqual(['rifle', 'sniper']);
    document.body.innerHTML = loadoutHtml(party, [s]);
    expect(btn('btn-lo-w-' + s.id + '-sniper').title).toBe('Шкода 4–7, дальність 18; лише «Прицільний» — 6 AP, ×1,3 · на складі 2');
    expect(btn('btn-lo-i-' + s.id + '-medkit').textContent).toBe('+ видати: гель');
    expect(btn('btn-lo-i-' + s.id + '-medkit').title).toBe('Регенеративний гель · на складі 1');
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
    btn('btn-lo-w-' + s.id + '-shotgun').focus();
    btn('btn-lo-w-' + s.id + '-shotgun').click();
    expect(s.weapon).toBe(SHOTGUN);
    expect(document.activeElement?.id).toBe('btn-lo-w-' + s.id + '-shotgun'); // фокус — на ту саму кнопку після перемальовки
    expect(party.workshop.store.shotgun).toBe(0);
    expect(btn('btn-lo-w-' + s.id + '-shotgun').getAttribute('aria-pressed')).toBe('true');
    expect(deps.renderAll).toHaveBeenCalled();
    // інший боєць «Шквалу» вже не бачить — на складі нуль
    expect(document.getElementById('btn-lo-w-' + missionSquad(party.roster)[1].id + '-shotgun')).toBeNull();
    btn('btn-lo-w-' + s.id + '-shotgun').click(); // та сама зброя — нічого
    expect(deps.journal).not.toHaveBeenCalled();
    btn('btn-lo-i-' + s.id + '-grenade').click();
    expect(party.workshop.equipped[s.id]?.grenade).toBe(true);
    expect(btn('btn-lo-i-' + s.id + '-grenade').textContent).toBe('− зняти: граната');
    btn('btn-lo-i-' + s.id + '-grenade').click();
    expect(party.workshop.equipped[s.id]?.grenade).toBe(false);
    btn('btn-lo-w-' + s.id + '-rifle').click();
    expect(s.weapon).toBe(RIFLE);
    expect(go).not.toHaveBeenCalled();
    btn('btn-deploy').click();
    expect(go).toHaveBeenCalledTimes(1);
    expect(deps.box.classList.contains('hidden')).toBe(true);
    expect(deps.box.innerHTML).toBe('');
    expect(deps.closed).not.toHaveBeenCalled();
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
    const b = btn('btn-lo-w-' + s.id + '-sniper');
    party.workshop.store.sniper = 0; // склад змінився після рендеру
    b.click();
    expect(deps.journal).toHaveBeenCalledWith('✗ Зброї немає на складі: Гвинтівка «Голка»', 'lose');
    expect(s.weapon).not.toBe(SNIPER_RIFLE);
  });
});

// п29.10 (ADR-0244; рішення власника «Рядки в картці бійця»): модуль зброї «Кузні», броня перемикачем, шашка й глушник,
// «Грім» і «Гейзер» — і та зброя, що лежить на складі лише з модулем.
describe('п29.10: модуль, броня, шашка й глушник у вікні спорядження', () => {
  it('рядок «Модуль» — лише зі зброєю «Кузні» і модулем, що пасує; тап ставить, повторний — знімає, інший — міняє', () => {
    const s = missionSquad(party.roster)[0];
    party.workshop.store.launcher = 1;
    party.workshop.store.scope = 1;
    party.workshop.store.mag = 1;
    party.workshop.store['long-barrel'] = 1;
    expect(weaponChoices(party, s)).toEqual(['rifle', 'launcher']);
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(document.querySelector('#btn-lo-m-' + s.id + '-scope')).toBeNull(); // у «Гарта» модулів немає
    btn('btn-lo-w-' + s.id + '-launcher').click();
    expect(party.workshop.equipped[s.id]?.weapon).toBe('launcher');
    expect(document.querySelector('.lo-card')!.textContent).toContain('Модуль:');
    btn('btn-lo-m-' + s.id + '-mag').click();
    expect(party.workshop.equipped[s.id]?.mod).toBe('mag');
    expect(btn('btn-lo-m-' + s.id + '-mag').getAttribute('aria-pressed')).toBe('true');
    btn('btn-lo-m-' + s.id + '-scope').click(); // інший — міняє, магазин — на склад
    expect(party.workshop.equipped[s.id]?.mod).toBe('scope');
    expect(party.workshop.store.mag).toBe(1);
    btn('btn-lo-m-' + s.id + '-scope').click(); // той самий — знімає
    expect(party.workshop.equipped[s.id]?.mod).toBeUndefined();
    expect(party.workshop.store.scope).toBe(1);
    // зброя, що лежить лише з модулем, — видається з ним
    party.workshop.modded = { jet: { 'long-barrel': 1 } };
    lo.close();
    lo.open(vi.fn());
    expect(weaponChoices(party, s)).toEqual(['rifle', 'launcher', 'jet']);
    expect(btn('btn-lo-w-' + s.id + '-jet').title).toContain('на складі з модулем «Ствол» 1');
    btn('btn-lo-w-' + s.id + '-jet').click();
    expect(party.workshop.equipped[s.id]).toMatchObject({ weapon: 'jet', mod: 'long-barrel' });
    expect(party.workshop.store.launcher).toBe(1);
  });

  it('рядок «Броня» — «без · легка · важка» з «AP X → Y» від AP без броні; перемикач міняє броню через склад', () => {
    const s = missionSquad(party.roster)[0];
    const bare = s.maxAp;
    party.workshop.store.armor = 1;
    party.workshop.store['light-armor'] = 1;
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(btn('btn-lo-a-' + s.id + '-none').getAttribute('aria-pressed')).toBe('true');
    expect(btn('btn-lo-a-' + s.id + '-light').title).toContain('(AP ' + bare + ' → ' + (bare + 2) + ')');
    btn('btn-lo-a-' + s.id + '-light').click();
    expect(party.workshop.equipped[s.id]?.light).toBe(true);
    expect(s.maxAp).toBe(bare + 2);
    // у легкій — текст важкої все одно від AP без броні (283 (а))
    expect(btn('btn-lo-a-' + s.id + '-heavy').title).toContain('(AP ' + bare + ' → ' + (bare - 2) + ')');
    btn('btn-lo-a-' + s.id + '-heavy').click();
    expect(party.workshop.equipped[s.id]).toMatchObject({ armor: true });
    expect(party.workshop.equipped[s.id]?.light).toBeUndefined();
    expect(party.workshop.store['light-armor']).toBe(1);
    expect(s.maxAp).toBe(bare - 2);
    btn('btn-lo-a-' + s.id + '-heavy').click(); // та сама — без змін
    expect(party.workshop.store.armor).toBe(0);
    btn('btn-lo-a-' + s.id + '-none').click();
    expect(party.workshop.equipped[s.id]?.armor).not.toBe(true);
    expect(s.maxAp).toBe(bare);
    // без броні на складі і на бійці — рядка немає
    party.workshop.store.armor = 0;
    party.workshop.store['light-armor'] = 0;
    lo.close();
    lo.open(vi.fn());
    expect(document.querySelector('.lo-card')!.textContent).not.toContain('Броня:');
  });

  it('шашка казана і глушник «Кузні» — «+ видати» / «− зняти», як стимулятор', () => {
    const s = missionSquad(party.roster)[0];
    party.workshop.store.smoke = 1;
    party.workshop.store.jammer = 1;
    const lo = createLoadout(deps);
    lo.open(vi.fn());
    expect(btn('btn-lo-i-' + s.id + '-smoke').textContent).toBe('+ видати: шашка');
    expect(btn('btn-lo-i-' + s.id + '-jammer').textContent).toBe('+ видати: глушник');
    btn('btn-lo-i-' + s.id + '-smoke').click();
    btn('btn-lo-i-' + s.id + '-jammer').click();
    expect(party.workshop.equipped[s.id]).toMatchObject({ smoke: true, jammer: true });
    expect(btn('btn-lo-i-' + s.id + '-smoke').textContent).toBe('− зняти: шашка');
  });
});
