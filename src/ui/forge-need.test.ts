// @vitest-environment jsdom
// ADR-0362 EARS 9: «кому бракує» в «Кузні» — бійці ростера з порожнім слотом, у який річ стає, без тих, кому вистачить складу й черги
import { beforeEach, describe, expect, it } from 'vitest';
import type { SoldierRole } from '../core/career';
import { createParty, type Party } from '../core/save';
import { LOOT_IDS, type ItemId, type SoldierEquipment } from '../core/workshop';
import { lackingSoldiers, needBustsHtml, needPillHtml } from './forge-need';

let party: Party;
const lack = (id: ItemId): number[] => lackingSoldiers(party, id).map((s) => party.roster.soldiers.indexOf(s));
const give = (i: number, eq: Partial<SoldierEquipment>): void => {
  const id = party.roster.soldiers[i]!.id;
  party.workshop.equipped[id] = { ...party.workshop.equipped[id], ...eq } as SoldierEquipment;
};
const order = (id: ItemId): void => void party.workshop.queue.push({ id, ticksLeft: 1 } as (typeof party.workshop.queue)[number]);

beforeEach(() => {
  party = createParty(42);
  party.roster.soldiers.splice(4); // четверо: 0–3
});

describe('кому бракує речі «Кузні»', () => {
  it('поясні речі й око: у кого цієї речі немає; поранений теж; спорядженому вона не потрібна', () => {
    party.roster.soldiers[2]!.hp = 1;
    give(1, { medkit: true });
    expect(lack('medkit')).toEqual([0, 2, 3]);
    for (const id of ['optics', 'grenade', 'breach-charge'] as const) expect(lack(id), id).toEqual([0, 1, 2, 3]);
  });

  it('склад і черга йдуть першим за ростером; більше, ніж треба, — нікому не бракує', () => {
    party.workshop.store.medkit = 1;
    order('medkit');
    expect(lack('medkit')).toEqual([2, 3]);
    order('grenade');
    party.workshop.store.medkit = 9;
    expect(lack('medkit')).toEqual([]);
    expect(lack('grenade')).toEqual([1, 2, 3]);
  });

  it('броня: на обох плитках — хто без жодної; легка на складі закриває й важку', () => {
    give(0, { armor: true });
    give(1, { light: true });
    expect([lack('armor'), lack('light-armor')]).toEqual([
      [2, 3],
      [2, 3],
    ]);
    party.workshop.store['light-armor'] = 1;
    expect([lack('armor'), lack('light-armor')]).toEqual([[3], [3]]);
  });

  it('виріб: на кожній плитці — хто без виробу; будь-який на складі займає слот', () => {
    give(0, { loot: 'cloak' });
    party.workshop.store.venom = 1;
    for (const id of LOOT_IDS) expect(lack(id), id).toEqual([2, 3]);
  });

  it('модуль: кована зброя без модуля, якій він пасує; «Гарту» модуль не потрібен', () => {
    give(0, { weapon: 'jet' });
    give(1, { weapon: 'mg' });
    give(2, { weapon: 'sniper', mod: 'scope' });
    expect([lack('scope'), lack('mag'), lack('long-barrel')]).toEqual([[1], [1], [0, 1]]);
    party.workshop.store['long-barrel'] = 1; // дістається першому — «Гейзеру»
    expect([lack('scope'), lack('mag'), lack('long-barrel')]).toEqual([[1], [1], [1]]);
    give(3, { weapon: 'sniper' });
    Object.assign(party.workshop.store, { 'long-barrel': 0, scope: 1, mag: 1 });
    expect([lack('scope'), lack('mag')]).toEqual([[], []]); // «Магазин» — кулемету, «Приціл» — снайперці
  });

  it('зброя: хто з «Гартом» і кому вона за роллю (правило «Спорядити»); і та, що на складі з модулем', () => {
    const role = (i: number, r: SoldierRole): void => void (party.roster.careers[party.roster.soldiers[i]!.id]!.role = r);
    role(0, 'sniper');
    role(1, 'sniper');
    role(2, 'assault');
    role(3, 'sniper');
    expect(lack('sniper')).toEqual([]); // не досліджено — правило її не кличе
    party.research.completed.push('sniper', 'shotgun');
    expect([lack('sniper'), lack('shotgun')]).toEqual([[0, 1, 3], [2]]);
    give(0, { weapon: 'shotgun' });
    expect(lack('sniper')).toEqual([1, 3]);
    party.workshop.modded = { sniper: { scope: 1 } };
    expect(lack('sniper')).toEqual([3]);
    // таблиця кнопки, не типова зброя: штурмовику — «Гейзер», медикові — «Грім», щойно їх досліджено
    role(1, 'medic');
    party.research.completed.push('jet', 'launcher');
    expect([lack('jet'), lack('launcher'), lack('shotgun')]).toEqual([[2], [1], []]);
  });

  it('глушник — один на загін; машинам бійці не потрібні', () => {
    expect(lack('jammer')).toEqual([0]);
    order('jammer');
    expect(lack('jammer')).toEqual([]);
    party.workshop.queue.pop();
    give(3, { jammer: true });
    expect(lack('jammer')).toEqual([]);
    for (const id of ['gun-module', 'armor-plates', 'sensor-mast', 'afterburner'] as const) expect(lack(id), id).toEqual([]);
  });

  it('п84.3 (#1354): «Кріт» — один на загін, як глушник; «Жайвір» — кожному', () => {
    expect([lack('mole'), lack('skylark')]).toEqual([[0], [0, 1, 2, 3]]);
    order('mole');
    expect(lack('mole')).toEqual([]); // замовлений — теж той один
    party.workshop.queue.pop();
    give(2, { mole: true });
    expect([lack('mole'), lack('skylark')]).toEqual([[], [0, 1, 2, 3]]);
  });

  it('число — на плитці, бюсти — в описі, у порядку ростера; нікому — нічого', () => {
    expect([needPillHtml(0), needBustsHtml([])]).toEqual(['', '']);
    document.body.innerHTML = needPillHtml(3) + needBustsHtml(lackingSoldiers(party, 'medkit').slice(1));
    expect(document.querySelector('.rc-need')!.textContent).toBe('3');
    const who = document.querySelector('.rc-who')!;
    expect([who.getAttribute('aria-label'), who.querySelectorAll('i > *').length]).toEqual(['Потрібне бійцям: 3', 3]);
  });
});
