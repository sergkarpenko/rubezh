// @vitest-environment jsdom
// ADR-0362 (EARS 2–5, 13–14): області й числа кнопок «Спорядити», смужка слотів, «Повернути». ADR-0374 (EARS 1–7, 12–14):
// заміни на краще — ▲, число, порада, «Повернути».
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createParty, type Party } from '../core/save';
import { equipShare } from '../core/equip-plan';
import { squadSize } from '../core/research';
import { equipItem, equipWeapon, unequipItem, type ItemId } from '../core/workshop';
import type { ForgeWeaponId, WeaponModId } from '../core/weapons';
import {
  GEAR_ALL_ID,
  GEAR_SQUAD_ID,
  betterText,
  betterWeapon,
  fillsEmpty,
  gearButtonHtml,
  gearCount,
  gearFighterId,
  gearStripHtml,
  readyToIssue,
  rosterPlan,
  squadPlan,
  tapGear,
} from './equip-hints';
import { setLang, type Lang } from './i18n';

let party: Party;
const stock = (items: Partial<Record<ItemId, number>>): void => void Object.assign(party.workshop.store, items);
const ids = (): string[] => party.roster.soldiers.map((s) => s.id);
const parse = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box.firstElementChild as HTMLElement;
};
const button = (id: string, plan = rosterPlan(party)): HTMLButtonElement => parse(gearButtonHtml(party, id, plan)) as HTMLButtonElement;
// кольори рисок: u — бурштинова, o — блакитна, b — блакитна з ▲, «-» — темна
const strip = (id: string, plan = rosterPlan(party)): string =>
  [...parse(gearStripHtml(party, id, plan)).children].map((i) => ({ '': '-', up: 'u', on: 'o', 'on better': 'b' })[i.className]).join('');
// Спорядження, склад і показники бійців — без журналу «Кузні»
const state = (): string => {
  const { store, equipped, modded } = party.workshop;
  return JSON.stringify([store, equipped, modded ?? {}, party.roster.soldiers]);
};

beforeEach(() => {
  party = createParty(42);
});
afterEach(() => setLang('uk'));

describe('області планів', () => {
  it('кнопка «Загону»: без поранених, у порядку ростера; зілля й вироби — лише першим за розміром загону', () => {
    const all = ids();
    stock({ medkit: 9, stim: 9 });
    party.roster.hospital[all[0]!] = 100;
    const ready = all.slice(1);
    const plan = rosterPlan(party);
    const who = (id: string): string[] => plan.filter((x) => x.id === id).map((x) => x.soldierId);
    expect(who('medkit')).toEqual(ready);
    expect(who('stim')).toEqual(ready.slice(0, squadSize(party.research)));
    expect(ready.length).toBeGreaterThan(squadSize(party.research));
    expect([gearCount(party), readyToIssue(party)]).toEqual([plan.length, true]);
  });

  it('загін місії: усе — всім у його порядку; частка бійця — лише його видачі', () => {
    const squad = party.roster.soldiers.slice(1, 4);
    stock({ stim: 2 });
    const plan = squadPlan(party, squad);
    expect(plan.map((x) => x.soldierId)).toEqual([squad[0]!.id, squad[1]!.id]);
    expect(equipShare(plan, squad[1]!.id)).toEqual([{ soldierId: squad[1]!.id, id: 'stim' }]);
    expect(equipShare(plan, squad[2]!.id)).toEqual([]);
    stock({ stim: 9 }); // зілля — усьому загонові, хоч би скільки в ньому бійців
    expect(squadPlan(party, party.roster.soldiers).map((x) => x.soldierId)).toEqual(ids());
  });
});

describe('смужка (ADR-0362 п. 8)', () => {
  it('кожен слот — своя риска: броня, око, зброя, модуль, виріб, пояс', () => {
    const [a] = ids();
    const cases: [Partial<Record<ItemId, number>>, string][] = [
      [{}, '------'],
      [{ 'light-armor': 1 }, 'u-----'],
      [{ armor: 1 }, '------'], // важкої кнопка не дає
      [{ optics: 1 }, '-u----'],
      [{ cloak: 1 }, '----u-'],
      ...(['medkit', 'grenade', 'breach-charge', 'stim', 'shield', 'elixir', 'smoke', 'jammer'] as const).map(
        (id): [Partial<Record<ItemId, number>>, string] => [{ [id]: 1 }, '-----u']
      ),
    ];
    for (const [items, want] of cases) {
      party = createParty(42);
      stock(items);
      expect(strip(a!), JSON.stringify(items)).toBe(want);
      tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
      expect(strip(a!), 'видано ' + JSON.stringify(items)).toBe(want.replace('u', 'o'));
    }
  });

  it('«Жайвір»: на складі — кнопка дасть (п82.5, ADR-0366 п. 16), на поясі — видано', () => {
    const s = party.roster.soldiers[0]!;
    stock({ skylark: 1 });
    expect(strip(s.id)).toBe('-----u');
    equipItem(party.workshop, s, 'skylark');
    expect(strip(s.id)).toBe('-----o');
  });

  it('«Кріт»: на складі — кнопка дасть (п83.5, ADR-0368 п. 39, 43), на поясі — видано; другому, хоч на складі є ще, — ні', () => {
    const [s, next] = party.roster.soldiers;
    stock({ mole: 2 });
    expect([strip(s!.id), strip(next!.id)]).toEqual(['-----u', '------']);
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(party.workshop.equipped[s!.id]!.mole).toBe(true);
    expect([strip(s!.id), strip(next!.id)]).toEqual(['-----o', '------']);
  });

  it('важка броня — видано; «Гарт» — порожньо; модуль зі зброєю зі складу — обидві риски', () => {
    const s = party.roster.soldiers[0]!;
    party.research.completed.push('launcher');
    stock({ armor: 1 });
    equipItem(party.workshop, s, 'armor');
    expect(strip(s.id)).toBe('o-----');
    party.workshop.modded = { launcher: { mag: 1 } };
    expect(strip(s.id)).toBe('o-uu--');
    expect(rosterPlan(party)).toHaveLength(1); // зброя з модулем — одна видача
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(strip(s.id)).toBe('o-oo--');
  });

  it('пояс: видано частину, а план щось додає — бурштинова; річ дістанеться іншому — темна', () => {
    const [s, next] = party.roster.soldiers;
    stock({ medkit: 1, grenade: 1 });
    equipItem(party.workshop, s!, 'medkit');
    expect(strip(s!.id)).toBe('-----u');
    expect(strip(next!.id)).toBe('------'); // граната одна — першому
    const label = parse(gearStripHtml(party, s!.id, rosterPlan(party)));
    expect([label.getAttribute('role'), label.getAttribute('aria-label')]).toEqual([
      'img',
      'Спорядження: видано 1 з 6, можна видати ще: 1, є краще: 0',
    ]);
  });
});

describe('кнопка (ADR-0362 п. 9, 11)', () => {
  it('порожній план: кнопки «Загону» й загону місії вимкнені з підказкою, кнопки бійця немає', () => {
    for (const id of [GEAR_ALL_ID, GEAR_SQUAD_ID]) {
      const b = button(id, []);
      expect([b.disabled, b.title, b.querySelector('b')]).toEqual([
        true,
        'Спорядити: на складі нічого для порожніх слотів і нічого кращого',
        null,
      ]);
    }
    expect(gearButtonHtml(party, gearFighterId('s1'), [])).toBe('');
  });

  it('число — видачі плану; у бійця — лише в підказці; off вимикає', () => {
    stock({ medkit: 2 });
    const plan = rosterPlan(party);
    const [all, squad, one] = [GEAR_ALL_ID, GEAR_SQUAD_ID, gearFighterId('s1')].map((id) => button(id, plan));
    expect([all!.textContent, squad!.textContent, one!.textContent]).toEqual(['2', 'Спорядити2', '']);
    expect([all, squad, one].map((b) => b!.title)).toEqual([
      'Видати боєготовим зі складу й замінити на краще: 2',
      'Видати загонові зі складу й замінити на краще: 2',
      'Видати бійцеві зі складу й замінити на краще: 2',
    ]);
    expect([all, squad, one].map((b) => [b!.disabled, b!.getAttribute('aria-label') === b!.title])).toEqual([
      [false, true],
      [false, true],
      [false, true],
    ]);
    expect((parse(gearButtonHtml(party, GEAR_ALL_ID, plan, true)) as HTMLButtonElement).disabled).toBe(true);
  });

  // ADR-0362 п. 11 і ADR-0374 п. 13 — дослівно; українські підказки — у тесті вище
  it.each<[Lang, string[]]>([
    [
      'en',
      [
        'Equip1',
        'Issue to the squad from storage and swap in better gear: 1',
        'Issue to this fighter from storage and swap in better gear: 1',
        'Issue to fit operatives from storage and swap in better gear: 1',
        'Equip: nothing in storage for empty slots and nothing better',
        'Undo',
        'Put back as it was: 1',
      ],
    ],
    [
      'de',
      [
        'Ausrüsten1',
        'Trupp aus dem Lager ausrüsten und gegen Besseres tauschen: 1',
        'Kämpfer aus dem Lager ausrüsten und gegen Besseres tauschen: 1',
        'Einsatzfähige aus dem Lager ausrüsten und gegen Besseres tauschen: 1',
        'Ausrüsten: nichts für leere Plätze und nichts Besseres im Lager',
        'Rückgängig',
        'Vorherigen Stand wiederherstellen: 1',
      ],
    ],
  ])('слова й підказки кнопки: %s', (lang, want) => {
    setLang(lang);
    stock({ medkit: 1 });
    const squad = button(GEAR_SQUAD_ID);
    const before = [
      squad.textContent,
      squad.title,
      button(gearFighterId('s1')).title,
      button(GEAR_ALL_ID).title,
      button(GEAR_ALL_ID, []).title,
    ];
    tapGear(party, GEAR_SQUAD_ID, () => rosterPlan(party));
    expect([...before, button(GEAR_SQUAD_ID).textContent, button(GEAR_SQUAD_ID).title]).toEqual(want);
  });
});

describe('«Повернути» (ADR-0362 EARS 13–14)', () => {
  // повний склад: зброя без модуля й модулі окремо, броня, вироби, зілля; у першого вже є гель, у другого — кована зброя
  function rich(): void {
    party.research.completed.push('launcher', 'mg');
    stock({ mg: 1, launcher: 2, mag: 2, scope: 1, optics: 2, 'light-armor': 3, medkit: 4, grenade: 1, fuse: 1, blink: 1, elixir: 1 });
    party.workshop.modded = { launcher: { mag: 1 } };
    const [a, b] = party.roster.soldiers;
    equipItem(party.workshop, a!, 'medkit');
    equipWeapon(party.workshop, b!, 'mg');
  }

  it('знімає рівно видане тим тапом: спорядження, склад і показники бійців — як були', () => {
    rich();
    const before = state();
    const n = rosterPlan(party).length;
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(rosterPlan(party)).toEqual([]);
    expect(state()).not.toBe(before);
    const undo = button(GEAR_ALL_ID);
    expect([undo.disabled, undo.title, undo.textContent]).toEqual([false, `Повернути, як було: ${n}`, '']);
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(state()).toBe(before);
    expect(button(GEAR_ALL_ID).title).toBe(`Видати боєготовим зі складу й замінити на краще: ${n}`);
  });

  it('стоїть лише на місці свого тапу; тап в іншому місці його замінює', () => {
    stock({ medkit: 1 });
    const id = gearFighterId('s1');
    tapGear(party, id, () => equipShare(rosterPlan(party), 's1'));
    expect(button(id, []).title).toBe('Повернути, як було: 1');
    expect(button(GEAR_SQUAD_ID).disabled).toBe(true);
    stock({ grenade: 1 }); // склад змінився — «Повернути» немає
    expect(gearButtonHtml(party, id, [])).toBe('');
    tapGear(party, GEAR_SQUAD_ID, () => rosterPlan(party));
    expect(gearButtonHtml(party, id, [])).toBe('');
    expect(button(GEAR_SQUAD_ID).textContent).toBe('Повернути');
  });

  it('лишається і з непорожнім планом, доки нічого не змінено: другий тап повертає, а не видає', () => {
    stock({ medkit: 2 });
    const [a, b] = party.roster.soldiers;
    tapGear(party, GEAR_SQUAD_ID, () => squadPlan(party, [a!]));
    const wider = squadPlan(party, [a!, b!]);
    expect(wider).toHaveLength(1);
    expect(button(GEAR_SQUAD_ID, wider).textContent).toBe('Повернути');
    tapGear(party, GEAR_SQUAD_ID, () => wider);
    expect([party.workshop.store.medkit, party.workshop.equipped]).toEqual([2, {}]);
  });

  it.each<[string, () => void]>([
    [
      'гель — іншому бійцеві, склад той самий',
      () => {
        const [a, b] = party.roster.soldiers;
        unequipItem(party.workshop, a!, 'medkit');
        equipItem(party.workshop, b!, 'medkit');
      },
    ],
    ['видача вручну', () => equipItem(party.workshop, party.roster.soldiers[1]!, 'grenade')],
    ['склад «Кузні»', () => stock({ optics: 1 })],
    ['зброя з модулем на складі', () => void (party.workshop.modded = { mg: { mag: 1 } })],
    ['ростер', () => void party.roster.soldiers.pop()],
    ['бій: досвід', () => void (party.roster.careers.s1!.xp += 1)],
    ['завантажений сейв', () => void (party = { ...party })],
  ])('зникає: %s', (_, change) => {
    stock({ medkit: 1, grenade: 1 });
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party).slice(0, 1));
    expect(button(GEAR_ALL_ID).title).toContain('Повернути');
    change();
    expect(button(GEAR_ALL_ID).title).not.toContain('Повернути');
  });

  it('не оживає: зняв видане й видав те саме руками — це вже його видача', () => {
    stock({ medkit: 1 });
    const [a] = party.roster.soldiers;
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    unequipItem(party.workshop, a!, 'medkit');
    expect(button(GEAR_ALL_ID).textContent).toBe('1');
    equipItem(party.workshop, a!, 'medkit');
    expect(button(GEAR_ALL_ID).disabled).toBe(true);
  });
});

describe('заміна на краще (ADR-0374)', () => {
  const [A, B, C] = ['s1', 's2', 's3'];
  const role = (id: string, r: 'assault' | 'sniper' | 'medic'): void => void Object.assign(party.roster.careers[id]!, { role: r, xp: 2 });
  // зброя (з модулем) у руках бійця, повз склад
  function wear(id: string, weapon: ForgeWeaponId, mod?: WeaponModId): void {
    if (mod === undefined) party.workshop.store[weapon] += 1;
    else modded(weapon, mod);
    equipWeapon(
      party.workshop,
      party.roster.soldiers.find((s) => s.id === id)!,
      weapon,
      mod
    );
  }
  // копія з модулем на складі: `store` її не рахує
  function modded(weapon: ForgeWeaponId, mod: WeaponModId): void {
    party.workshop.modded = { ...party.workshop.modded, [weapon]: { [mod]: 1 } };
  }
  const label = (id: string): string => parse(gearStripHtml(party, id, rosterPlan(party))).getAttribute('aria-label')!;
  const copy = (id: string): string | undefined => {
    const c = betterWeapon(party, id, rosterPlan(party));
    return c && betterText(c);
  };
  // перший — штурмовик, решта — снайпери: «Грім» іде лише йому, а не бійцеві без ролі з порожнім слотом
  function cast(): void {
    party.research.completed.push('launcher', 'mg', 'shotgun', 'jet', 'sniper');
    for (const id of ids()) role(id, id === A ? 'assault' : 'sniper');
  }
  beforeEach(cast);

  it('штурмовик зі «Шквалом», «Грім» на складі: риска зброї з ▲, число 1, порада мовчить; тап міняє, «Повернути» вертає копію з модулем', () => {
    wear(A!, 'shotgun', 'scope');
    stock({ launcher: 1 });
    const before = state();
    expect([strip(A!), strip(B!)]).toEqual(['--bo--', '------']);
    expect(label(A!)).toBe('Спорядження: видано 2 з 6, можна видати ще: 0, є краще: 1');
    expect(copy(A!)).toBe('На складі є краще: Гранатомет «Грім»');
    expect([gearCount(party), readyToIssue(party), button(GEAR_ALL_ID).textContent]).toEqual([1, false, '1']);
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(party.workshop.equipped[A!]).toMatchObject({ weapon: 'launcher' });
    expect([party.workshop.store.shotgun, party.workshop.modded]).toEqual([0, { shotgun: { scope: 1 } }]);
    expect(strip(A!)).toBe('--o---');
    expect(button(GEAR_ALL_ID).title).toBe('Повернути, як було: 1');
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(state()).toBe(before);
    expect(strip(A!), 'гра вибору не пам’ятає').toBe('--bo--');
  });

  it('копія з модулем замість голої — будь-кому; назва — «зброя · модуль», темна риска модуля лишається темною', () => {
    party.research.completed = party.research.completed.filter((id) => id !== 'sniper'); // інакше копія — снайперові з «Гартом»
    wear(B!, 'sniper');
    modded('sniper', 'long-barrel');
    expect(strip(B!)).toBe('--b---');
    expect(copy(B!)).toBe('На складі є краще: Гвинтівка «Голка» · Ствол');
    expect([gearCount(party), readyToIssue(party)]).toEqual([1, false]);
  });

  it('модуль окремою річчю на зброю-заміну: гніздо порожнє — бурштинова риска, число 2 і порада; зайняте — блакитна, поради немає', () => {
    wear(A!, 'shotgun');
    stock({ launcher: 1, mag: 1 });
    expect(strip(A!)).toBe('--bu--');
    expect(label(A!)).toBe('Спорядження: видано 1 з 6, можна видати ще: 1, є краще: 1');
    expect([gearCount(party), readyToIssue(party)]).toEqual([2, true]);
    party = createParty(42);
    cast();
    wear(A!, 'shotgun', 'scope');
    stock({ launcher: 1, mag: 1 });
    expect(strip(A!)).toBe('--bo--');
    expect([gearCount(party), readyToIssue(party)]).toEqual([2, false]);
  });

  it('«Гарт» — порожній слот: «Грім» штурмовикові — бурштинова риска без ▲, порада є', () => {
    stock({ launcher: 1 });
    expect(strip(A!)).toBe('--u---');
    expect([copy(A!), gearCount(party), readyToIssue(party)]).toEqual([undefined, 1, true]);
  });

  it('▲ — лише тому, кому план дає; звільнене заміною в іншого — у числі загону, не в частці бійця', () => {
    role(C!, 'assault');
    party.research.completed = party.research.completed.filter((id) => id !== 'jet'); // тоді йому за таблицею «Шквал»
    wear(A!, 'shotgun');
    stock({ launcher: 1 }); // «Грім» — першому; його «Шквал» — третьому з «Гартом»
    const plan = rosterPlan(party);
    expect([strip(A!), strip(C!)]).toEqual(['--b---', '------']);
    expect(gearButtonHtml(party, gearFighterId(C!), equipShare(plan, C!))).toBe('');
    expect(button(gearFighterId(A!), equipShare(plan, A!)).title).toBe('Видати бійцеві зі складу й замінити на краще: 1');
    expect(button(GEAR_ALL_ID).textContent).toBe('2');
    expect([fillsEmpty(party, plan), fillsEmpty(party, equipShare(plan, A!))]).toEqual([true, false]);
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect([A, C].map((id) => party.workshop.equipped[id!]!.weapon)).toEqual(['launcher', 'shotgun']);
    expect([rosterPlan(party), button(GEAR_ALL_ID).title]).toEqual([[], 'Повернути, як було: 2']);
  });

  it('▲ не обіцяє зброї, яку лише звільнить інший: копія з модулем ще в руках першого', () => {
    role(B!, 'assault');
    party.research.completed = party.research.completed.filter((id) => id !== 'jet');
    wear(A!, 'shotgun', 'scope');
    wear(B!, 'shotgun');
    stock({ launcher: 1 }); // першому — «Грім»; другому — «Шквал · Приціл» першого, щойно той його здасть
    const plan = rosterPlan(party);
    expect(
      plan.some((x) => x.soldierId === B && x.id === 'shotgun' && x.mod === 'scope'),
      'план загону його дає'
    ).toBe(true);
    expect([copy(A!), copy(B!)]).toEqual(['На складі є краще: Гранатомет «Грім»', undefined]);
    expect([strip(B!), gearCount(party)]).toEqual(['--o---', 2]);
  });

  it('штурмовик із «Гартом»: «Гейзер», далі «Грім» — одна річ у числі', () => {
    stock({ jet: 1, launcher: 1 });
    expect(rosterPlan(party)).toHaveLength(2);
    expect(gearCount(party)).toBe(1);
    tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
    expect(button(GEAR_ALL_ID).title).toBe('Повернути, як було: 1');
  });

  it('бій чи кінець партії: замін і ▲ немає, порожні слоти — як були', () => {
    wear(A!, 'shotgun');
    stock({ launcher: 1, medkit: 1 });
    expect(strip(A!, rosterPlan(party))).toBe('--b--u');
    expect(strip(A!, rosterPlan(party, true))).toBe('--o--u');
  });

  it.each<[Lang, string, string]>([
    ['en', 'Better in storage: ', 'Gear: 1 of 6 issued, more available in storage: 0, better available: 1'],
    ['de', 'Besser im Lager: ', 'Ausrüstung: 1 von 6 ausgegeben, im Lager verfügbar: 0, Besseres: 1'],
  ])('тексти ▲: %s', (lang, hint, want) => {
    setLang(lang);
    wear(A!, 'jet');
    stock({ launcher: 1 });
    expect(copy(A!)!.startsWith(hint)).toBe(true);
    expect(label(A!)).toBe(want);
  });
});
