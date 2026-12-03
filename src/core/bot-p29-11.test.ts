// src/core/bot-p29-11.test.ts
// п29.11 (ADR-0245; ADR-0235 п. 23, EARS 16): бот загону («Авто» і бот партії) з новим спорядженням — глушник, шашка,
// снаряд «Грому», струмінь «Гейзера» (без марного «Ривка» і «Стимулятора», 282 (б)); політика бота партії — зброя за
// роллю (`weaponRoles`), легка чи важка броня (`lightArmor`), глушник на загін.

import { describe, expect, it } from 'vitest';
import { createGame, makeUnit, type GameMap, type GameState, type RNG, type Unit, type Vec2 } from './combat';
import { botTurn, jetDirection } from './ai-bot';
import { makeEnemy } from './enemies';
import { LAUNCHER, STEAM_GUN } from './weapons';
import { CAMPAIGN_POLICY, botArmor, botWeapon, partyBotScienceStep, type PartyBotPolicy } from './party-bot';
import { createParty } from './save';
import { readySoldiers } from './squad';

const minRoll: RNG = () => 0;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, extra: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...extra });
const battle = (units: Unit[], map = openMap()): GameState => createGame({ map, units, rng: minRoll, startingSide: 'player' });
const types = (st: GameState, unitId: string): string[] => st.log.filter((e) => 'unitId' in e && e.unitId === unitId).map((e) => e.type);

describe('п29.11: бот загону з тактичним спорядженням', () => {
  it('глушник — коли видно голема чи рій у радіусі 3; без них — не витрачає', () => {
    const s = op('s', at(5, 5));
    const st = battle([s, makeEnemy('golem', 'g', 0, at(7, 5))]);
    st.items = { s: { medkit: false, grenade: false, jammer: true } };
    botTurn(st);
    const jam = st.log.find((e) => e.type === 'jam');
    expect(jam && jam.type === 'jam' ? jam.targets : null).toEqual(['g']);
    expect(types(st, 's')[0]).toBe('jam'); // першою дією, до пострілів

    const d = op('d', at(5, 5));
    const st2 = battle([d, makeEnemy('demon', 'x', 0, at(7, 5))]);
    st2.items = { d: { medkit: false, grenade: false, jammer: true } };
    botTurn(st2);
    expect(types(st2, 'd')).not.toContain('jam');
    expect(st2.items.d.jammer).toBe(true);
  });

  it('шашка — поранений (HP ≤ половини) при ворогові не впритул кидає хмару на себе; здоровий — ні', () => {
    const w = op('w', at(5, 5), { hp: 4 });
    const st = battle([w, makeEnemy('demon', 'x', 0, at(10, 5))]);
    st.items = { w: { medkit: false, grenade: false, smoke: true } };
    botTurn(st);
    const ev = st.log.find((e) => e.type === 'smoke');
    expect(ev && ev.type === 'smoke' ? ev.center : null).toEqual(at(5, 5));

    const h = op('h', at(5, 5));
    const st2 = battle([h, makeEnemy('demon', 'x', 0, at(10, 5))]);
    st2.items = { h: { medkit: false, grenade: false, smoke: true } };
    botTurn(st2);
    expect(types(st2, 'h')).not.toContain('smoke');
  });

  it('поранений у своїй хмарі без видимого ворога лишається на місці (не йде шукати ворога)', () => {
    const w = op('w', at(5, 5), { hp: 4 });
    const st = battle([w, makeEnemy('demon', 'x', 0, at(15, 15))]);
    st.items = { w: { medkit: false, grenade: false, smoke: false } };
    st.smoke = [{ cells: [at(5, 5), at(4, 5), at(6, 5), at(5, 4), at(5, 6)], left: 3, side: 'player' }];
    botTurn(st);
    expect(types(st, 'w')).not.toContain('move');
    expect(w.overwatch).toBe(true);
  });

  it('аудит PR: поранений у своїй хмарі не виходить з неї, і коли ворога бачить напарник', () => {
    const w = op('w', at(5, 5), { hp: 4 });
    const st = battle([w, op('mate', at(5, 12)), makeEnemy('demon', 'x', 0, at(13, 9))]);
    st.items = { w: { medkit: false, grenade: false, smoke: true } };
    botTurn(st);
    expect(types(st, 'w')).toContain('smoke');
    expect(types(st, 'w')).not.toContain('move');
    expect(w.pos).toEqual(at(5, 5));
  });

  it('аудит PR: «Гейзер» без AP на струмінь не вживає «Стимулятор», коли першим спрацює глушник', () => {
    const j = op('j', at(5, 5), { weapon: STEAM_GUN });
    const st = battle([j, makeEnemy('golem', 'g', 0, at(7, 5))]);
    j.ap = 2;
    st.items = { j: { medkit: false, grenade: false, stim: true, jammer: true } };
    botTurn(st);
    expect(types(st, 'j')).not.toContain('stim');
  });

  it('«Грім»: снаряд у хрест, де найбільше ворогів і жодного свого; свій у зоні — інша клітинка', () => {
    const g = op('g', at(2, 5), { weapon: LAUNCHER });
    const st = battle([
      g,
      makeEnemy('demon', 'a', 0, at(8, 5)),
      makeEnemy('demon', 'b', 1, at(9, 5)),
      makeEnemy('demon', 'c', 2, at(8, 9)),
    ]);
    botTurn(st);
    const ev = st.log.find((e) => e.type === 'grenade' && e.unitId === 'g');
    expect(ev && ev.type === 'grenade' ? [ev.center, ev.shell] : null).toEqual([at(8, 5), true]);

    // свій поруч з першою парою — снаряд лише туди, де своїх немає
    const g2 = op('g2', at(2, 5), { weapon: LAUNCHER });
    const st2 = battle([
      g2,
      op('mate', at(7, 5)),
      makeEnemy('demon', 'a', 0, at(8, 5)),
      makeEnemy('demon', 'b', 1, at(9, 5)),
      makeEnemy('demon', 'c', 2, at(8, 9)),
    ]);
    botTurn(st2);
    const ev2 = st2.log.find((e) => e.type === 'grenade' && e.unitId === 'g2');
    expect(ev2 && ev2.type === 'grenade' ? ev2.center : null).toEqual(at(8, 9));
  });

  it('«Гейзер»: струмінь у напрямку з ворогом і без своїх', () => {
    const j = op('j', at(5, 5), { weapon: STEAM_GUN });
    const st = battle([j, op('mate', at(6, 5)), makeEnemy('demon', 'a', 0, at(7, 5)), makeEnemy('demon', 'b', 1, at(5, 7))]);
    expect(
      jetDirection(
        st,
        j,
        st.units.filter((u) => u.side === 'alien')
      )
    ).toEqual(at(0, 1));
    botTurn(st);
    const ev = st.log.find((e) => e.type === 'jet');
    expect(ev && ev.type === 'jet' ? ev.cells[0] : null).toEqual(at(5, 6));
  });

  it('«Гейзер» без ворога на лінії — без «Ривка» і «Стимулятора», хід до цілі (282 (б)); з дозором — на місці', () => {
    const mk = () => {
      const j = op('j', at(2, 2), { weapon: STEAM_GUN });
      const st = battle([j, makeEnemy('demon', 'a', 0, at(9, 6))]);
      j.ap = 3; // createGame дає повні AP — менше за струмінь
      st.roles = { j: { role: 'assault', used: false } };
      st.items = { j: { medkit: false, grenade: false, stim: true } };
      return { j, st };
    };
    const a = mk();
    botTurn(a.st);
    expect(types(a.st, 'j')).not.toContain('dash');
    expect(types(a.st, 'j')).not.toContain('stim');
    expect(types(a.st, 'j')).toContain('move');

    const b = mk();
    botTurn(b.st, undefined, true);
    expect(types(b.st, 'j')).toEqual([]);
    expect(b.j.pos).toEqual(at(2, 2));
  });

  it('«Гейзер» з ворогом на лінії, але без AP — «Ривок» штурмовика дає струмінь', () => {
    const j = op('j', at(5, 5), { weapon: STEAM_GUN });
    const st = battle([j, makeEnemy('demon', 'a', 0, at(7, 5))]);
    j.ap = 2;
    st.roles = { j: { role: 'assault', used: false } };
    botTurn(st);
    expect(types(st, 'j').slice(0, 2)).toEqual(['dash', 'jet']);
  });
});

describe('п29.11: політика бота партії — зброя за роллю, броня, глушник', () => {
  const ready = (seed = 7) => {
    const party = createParty(seed, 'норма');
    party.econ.money = 5000;
    return party;
  };

  it('weaponRoles замінює типову зброю ролі лише з завершеним протоколом', () => {
    const party = ready();
    const s = readySoldiers(party.roster)[0];
    party.roster.careers[s.id] = { ...(party.roster.careers[s.id] ?? { xp: 0, missions: 0 }), role: 'medic' } as never;
    party.research.completed.push('mg');
    expect(botWeapon(party, s, { medic: 'launcher' })).toBe('mg');
    party.research.completed.push('launcher');
    expect(botWeapon(party, s, { medic: 'launcher' })).toBe('launcher');
    expect(botWeapon(party, s)).toBe('mg');
  });

  it('lightArmor: легка за роллю, бот надіває її зі складу і міняє важку на легку', () => {
    const policy: PartyBotPolicy = {
      ...CAMPAIGN_POLICY,
      lightArmor: ['none'],
      workshopOrders: [],
      weapons: false,
      brew: undefined,
      base: undefined,
    };
    const heavy: PartyBotPolicy = { ...CAMPAIGN_POLICY, lightArmor: undefined };
    const party = ready();
    const [a] = readySoldiers(party.roster);
    expect(botArmor(party, policy, a)).toBe('light-armor');
    expect(botArmor(party, heavy, a)).toBe('armor');
    party.workshop.store.armor = 1;
    party.workshop.store['light-armor'] = 0;
    partyBotScienceStep(party, { ...heavy, workshopOrders: [], scientistsUpTo: 0, projects: [] });
    expect(party.workshop.equipped[a.id]?.armor).toBe(true);
    party.workshop.store['light-armor'] = 1;
    const ap = a.maxAp;
    partyBotScienceStep(party, { ...policy, scientistsUpTo: 0, projects: [] });
    expect(party.workshop.equipped[a.id]?.light).toBe(true);
    expect(party.workshop.equipped[a.id]?.armor).toBeFalsy();
    expect(party.workshop.store.armor).toBeGreaterThanOrEqual(1);
    expect(a.maxAp).toBeGreaterThan(ap);
    // політика без легкої — назад у важку (вона є на складі), легка — на склад
    partyBotScienceStep(party, { ...heavy, workshopOrders: [], scientistsUpTo: 0, projects: [] });
    expect(party.workshop.equipped[a.id]?.armor).toBe(true);
    expect(party.workshop.equipped[a.id]?.light).toBeFalsy();
    expect(party.workshop.store['light-armor']).toBe(1);
  });

  it('глушник: один на загін — замовлення за дефіцитом і видача першому бійцю загону', () => {
    const policy: PartyBotPolicy = {
      ...CAMPAIGN_POLICY,
      workshopOrders: ['jammer'],
      interceptorsUpTo: 0,
      scientistsUpTo: 0,
      projects: [],
      weapons: false,
      brew: undefined,
      base: undefined,
    };
    const party = ready();
    party.research.completed.push('jammer');
    partyBotScienceStep(party, policy);
    expect(party.workshop.queue.map((o) => o.id)).toEqual(['jammer']);
    party.workshop.queue = [];
    party.workshop.store.jammer = 2;
    partyBotScienceStep(party, policy);
    const squad = readySoldiers(party.roster);
    expect(squad.filter((s) => party.workshop.equipped[s.id]?.jammer).map((s) => s.id)).toEqual([squad[0].id]);
    expect(party.workshop.store.jammer).toBe(1);
    partyBotScienceStep(party, policy); // у загоні вже є — ні замовлення, ні другої видачі
    expect(party.workshop.queue).toEqual([]);
    expect(party.workshop.store.jammer).toBe(1);
  });
});
