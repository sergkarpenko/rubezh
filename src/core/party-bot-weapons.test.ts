// п20.6 (ADR-0170; ADR-0165 п. 14): бот партії зі зброєю «Кузні» — виріб за дефіцитом за роллю, видача
// зі складу («Голка» снайперові, «Шквал» штурмовикові, «Град» решті); без поля `weapons` — як до п20.6.

import { describe, expect, it } from 'vitest';
import { createParty, type Party } from './save';
import type { SoldierRole } from './career';
import { readySoldiers } from './squad';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, botArmor, botWeapon, partyBotScienceStep, type PartyBotPolicy } from './party-bot';
import { WEAPONS } from './weapons';
import { equipWeapon, removeLostEquipment } from './workshop';

// Лише зброя: без найму вчених, протоколів, предметів і перехоплювачів (ізоляція кроку).
const W: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'w', weapons: true };

function party(roles: (SoldierRole | null)[], done: string[] = ['shotgun', 'mg', 'sniper']): Party {
  const p = createParty(42, 'норма');
  p.econ.money = 5000;
  p.roster.soldiers = p.roster.soldiers.slice(0, 3); // троє — по одному на роль
  p.research.completed.push(...(done as Party['research']['completed']));
  p.roster.soldiers.forEach((s, i) => (p.roster.careers[s.id].role = roles[i] ?? null));
  return p;
}
const weaponOf = (p: Party, i: number) => p.workshop.equipped[p.roster.soldiers[i].id]?.weapon ?? 'rifle';

describe('botWeapon: зброя за роллю', () => {
  it('снайпер — «Голка», штурмовик — «Шквал», медик і без ролі — «Град»', () => {
    const p = party(['sniper', 'assault', 'medic']);
    const s = p.roster.soldiers;
    expect([botWeapon(p, s[0]), botWeapon(p, s[1]), botWeapon(p, s[2])]).toEqual(['sniper', 'shotgun', 'mg']);
    p.roster.careers[s[2].id].role = null;
    expect(botWeapon(p, s[2])).toBe('mg');
  });

  it('рунник (п73.5, ADR-0340 п. 9): політика кампанії — «Грім» і легка броня; без протоколу «Грому» — «Град»', () => {
    const p = party(['runesmith', null, null], ['mg', 'launcher']);
    const s = p.roster.soldiers[0];
    expect(botWeapon(p, s, CAMPAIGN_POLICY.weaponRoles)).toBe('launcher');
    expect(botArmor(p, CAMPAIGN_POLICY, s)).toBe('light-armor');
    p.research.completed.splice(p.research.completed.indexOf('launcher'), 1);
    expect(botWeapon(p, s, CAMPAIGN_POLICY.weaponRoles)).toBe('mg');
  });

  // #1384 (ADR-0374 п. 6): «Гейзер» і «Шквал» у штурмовика коштували боту кампанії перемог
  it('штурмовик у політиці кампанії — «Грім»; без протоколу «Грому» — «Шквал», хоч «Гейзер» і відкрито', () => {
    const p = party(['assault', null, null], ['shotgun', 'mg', 'launcher', 'jet']);
    const s = p.roster.soldiers[0];
    expect(botWeapon(p, s, CAMPAIGN_POLICY.weaponRoles)).toBe('launcher');
    p.research.completed.splice(p.research.completed.indexOf('launcher'), 1);
    expect(botWeapon(p, s, CAMPAIGN_POLICY.weaponRoles)).toBe('shotgun');
  });

  it('протокол не завершено — null (лишається чинна зброя)', () => {
    const p = party(['sniper', 'assault', null], ['mg']);
    const s = p.roster.soldiers;
    expect([botWeapon(p, s[0]), botWeapon(p, s[1]), botWeapon(p, s[2])]).toEqual([null, null, 'mg']);
  });
});

describe('partyBotScienceStep: виріб і видача зброї', () => {
  it('черга порожня — одне замовлення за дефіцитом у порядку FORGE_WEAPONS; ціна — з резервом', () => {
    const p = party(['sniper', 'assault', null]);
    partyBotScienceStep(p, W);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['shotgun']);
    expect(p.econ.money).toBe(5000 - 48); // п23.2: «Шквал» 60 × 0,8 — бонус «Порт»
    partyBotScienceStep(p, W); // черга зайнята — нового замовлення немає
    expect(p.workshop.queue).toHaveLength(1);
  });

  it('склад покриває дефіцит — не замовляє; видає за роллю зі складу', () => {
    const p = party(['sniper', 'assault', null]);
    p.workshop.store.shotgun = 1;
    p.workshop.store.sniper = 1;
    p.workshop.store.mg = 1;
    partyBotScienceStep(p, W);
    expect(p.workshop.queue).toEqual([]);
    expect([weaponOf(p, 0), weaponOf(p, 1), weaponOf(p, 2)]).toEqual(['sniper', 'shotgun', 'mg']);
    expect(p.roster.soldiers.map((s) => s.weapon)).toEqual([WEAPONS.sniper, WEAPONS.shotgun, WEAPONS.mg]);
    expect([p.workshop.store.shotgun, p.workshop.store.sniper, p.workshop.store.mg]).toEqual([0, 0, 0]);
  });

  it('без `weapons` зброю, а без `equip` решту спорядження зі складу не видає', () => {
    const p = party(['sniper', 'assault', null]);
    Object.assign(p.workshop.store, { shotgun: 1, sniper: 1, mg: 1, 'light-armor': 3, optics: 3, medkit: 3, jammer: 1 });
    partyBotScienceStep(p, { ...W, weapons: false, equip: true, lightArmor: ['none'] });
    expect([weaponOf(p, 0), weaponOf(p, 1), weaponOf(p, 2)]).toEqual(['rifle', 'rifle', 'rifle']);
    expect(p.workshop.store).toMatchObject({ 'light-armor': 2, optics: 0, medkit: 0, jammer: 0 }); // `equip` — видає
    const q = party(['sniper', 'assault', null]);
    Object.assign(q.workshop.store, { shotgun: 1, sniper: 1, mg: 1, armor: 3, optics: 3, medkit: 3, jammer: 1 });
    partyBotScienceStep(q, { ...W, equip: false });
    expect([weaponOf(q, 0), weaponOf(q, 1), weaponOf(q, 2)]).toEqual(['sniper', 'shotgun', 'mg']);
    expect(q.workshop.store).toMatchObject({ armor: 3, optics: 3, medkit: 3, jammer: 1 });
  });

  it('роль змінила потребу: «Град» повертається на склад, коли новобранець стає снайпером', () => {
    const p = party([null, null, null]);
    p.workshop.store.mg = 1;
    partyBotScienceStep(p, W);
    expect(weaponOf(p, 0)).toBe('mg');
    p.roster.careers[p.roster.soldiers[0].id].role = 'sniper';
    p.workshop.store.sniper = 1;
    partyBotScienceStep(p, W);
    expect(weaponOf(p, 0)).toBe('sniper');
    // «Град» на складі — і видано тому, кому він за роллю (другому новобранцеві)
    expect([weaponOf(p, 1), p.workshop.store.mg]).toEqual(['mg', 0]);
  });

  it('#1384: штурмовикові з «Гейзером» чи «Шквалом» бот кампанії видає «Грім» зі складу, «Гейзера» не замовляє й не видає', () => {
    const w = { ...W, weaponRoles: CAMPAIGN_POLICY.weaponRoles };
    const p = party(['assault', 'assault', 'assault'], ['shotgun', 'mg', 'launcher', 'jet']);
    Object.assign(p.workshop.store, { jet: 2, shotgun: 1 });
    p.roster.soldiers.forEach((s, i) => equipWeapon(p.workshop, s, (['jet', 'shotgun', 'jet'] as const)[i]));
    p.workshop.store.launcher = 2;
    partyBotScienceStep(p, w);
    expect([weaponOf(p, 0), weaponOf(p, 1), weaponOf(p, 2)]).toEqual(['launcher', 'launcher', 'jet']);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['launcher']); // третьому — замовлення
    expect([p.workshop.store.jet, p.workshop.store.shotgun, p.workshop.store.launcher]).toEqual([1, 1, 0]);
  });

  it('озброєний за роллю — не в дефіциті (аудит PR #533): склад порожній, замовлення немає', () => {
    const p = party([null, null, null], ['mg']);
    p.workshop.store.mg = 3;
    partyBotScienceStep(p, W);
    expect([weaponOf(p, 0), weaponOf(p, 1), weaponOf(p, 2), p.workshop.store.mg]).toEqual(['mg', 'mg', 'mg', 0]);
    partyBotScienceStep(p, W);
    expect(p.workshop.queue).toEqual([]);
  });

  it('гроші нижче резерву — без замовлення; протокол не завершено — без замовлення і видачі', () => {
    const p = party(['sniper', 'assault', null]);
    p.econ.money = W.hireReserve + 47; // «Шквал» 60 × 0,8 = 48 (п23.2) — після оплати лишилось би менше резерву
    partyBotScienceStep(p, W);
    expect(p.workshop.queue.map((o) => o.id)).not.toContain('shotgun');
    const q = party(['sniper', 'assault', null], []);
    q.workshop.store.mg = 1;
    partyBotScienceStep(q, W);
    expect(q.workshop.queue).toEqual([]);
    expect([weaponOf(q, 0), weaponOf(q, 1), weaponOf(q, 2)]).toEqual(['rifle', 'rifle', 'rifle']);
  });

  it('у лікарні — не рахується в дефіцит і не отримує; зброя загиблого — на склад і далі іншому', () => {
    const p = party([null, null, null]);
    const [a, b] = p.roster.soldiers;
    p.roster.hospital[b.id] = 10;
    p.roster.hospital[p.roster.soldiers[2].id] = 10;
    expect(readySoldiers(p.roster)).toHaveLength(1);
    partyBotScienceStep(p, W);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['mg']); // дефіцит 1 — лише боєготовий
    p.workshop.queue = [];
    p.workshop.store.mg = 1;
    partyBotScienceStep(p, W);
    expect([weaponOf(p, 0), weaponOf(p, 1)]).toEqual(['mg', 'rifle']);
    removeLostEquipment(p.workshop, [a]);
    expect(p.workshop.store.mg).toBe(1);
  });

  it('без поля `weapons` — зброю не замовляє і не видає (політики до п20.6)', () => {
    const p = party(['sniper', 'assault', null]);
    p.workshop.store.mg = 1;
    partyBotScienceStep(p, { ...W, weapons: undefined });
    expect(p.workshop.queue).toEqual([]);
    expect(weaponOf(p, 2)).toBe('rifle');
    expect(CAMPAIGN_POLICY.weapons).toBe(true);
    expect(DEFAULT_PARTY_POLICY.weapons).toBeUndefined();
  });
});
