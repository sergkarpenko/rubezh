// п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): вікно «Спорядження перед вильотом» — між «Запустити місію»
// (і «Атакувати Браму Розриву») та боєм. Картка на бійця загону: зброя — «Гарт» і наявна на складі
// «Кузні», предмети — «+ видати» / «− зняти»; «Висадити загін» запускає бій, «Скасувати» і Esc
// закривають вікно без бою (рішення власника п20.4 «А. Як запропоновано»). Штурм бази вікна не має.
// Без графіки (іконки зброї — п20.5). Дані ядра → HTML; DOM чіпає лише контролер нижче.
import type { Unit } from '../core/combat';
import { missionSquad } from '../core/squad';
import { squadSize } from '../core/research';
import {
  equipItem,
  equipWeapon,
  fitWeaponMod,
  itemName,
  removeWeaponMod,
  stockOf,
  unequipItem,
  type ItemSlot,
  type SoldierEquipment,
  type SoldierItemId,
} from '../core/workshop';
import { ALL_FORGE_WEAPONS, WEAPONS, WEAPON_MOD_IDS, moduleFits, type WeaponId, type WeaponModId } from '../core/weapons';
import type { Party } from '../core/save';
import { WEAPON_MOD_EFFECTS, armorEffect, bareMaxAp, lightArmorEffect, weaponEffect } from './effects';
import { EQUIP_ITEMS } from './panels';
import { weaponIconHtml } from './weapon-icon';

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Зброя на вибір бійцеві: «Гарт» завжди, зброя з «Кузні» — що вже при ньому або є на складі.
// п29.10 (ADR-0244): уся зброя «Кузні» («Грім» і «Гейзер» теж) — і та, що на складі лише з модулем
export function weaponChoices(party: Party, soldier: Unit): WeaponId[] {
  const held = party.workshop.equipped[soldier.id]?.weapon;
  return ['rifle', ...ALL_FORGE_WEAPONS.filter((id) => id === held || party.workshop.store[id] > 0 || storedMod(party, id) !== undefined)];
}

// Перший модуль, з яким зброя id лежить на складі (`modded`), — коли без модуля її немає.
function storedMod(party: Party, id: Exclude<WeaponId, 'rifle'>): WeaponModId | undefined {
  return WEAPON_MOD_IDS.find((m) => stockOf(party.workshop, id, m) > 0);
}

// п29.10 (рішення власника «Рядки в картці бійця»): модулі на вибір для зброї бійця — що пасують і є на складі (чи вже
// стоять); без зброї «Кузні» — порожньо.
export function modChoices(party: Party, soldier: Unit): WeaponModId[] {
  const eq = party.workshop.equipped[soldier.id];
  const w = eq?.weapon;
  if (w === undefined) return [];
  return WEAPON_MOD_IDS.filter((m) => moduleFits(w, m) && (eq?.mod === m || party.workshop.store[m] > 0));
}

// Броня бійця: без, легка чи важка (одна на бійця, equipItem ядра).
export type ArmorPick = 'none' | 'light' | 'heavy';
export function armorOf(eq: SoldierEquipment | undefined): ArmorPick {
  return eq?.armor === true ? 'heavy' : eq?.light === true ? 'light' : 'none';
}

function button(id: string, text: string, title: string, extra = '', icon = ''): string {
  return '<button type="button" id="' + id + '" title="' + esc(title) + '"' + extra + '>' + icon + esc(text) + '</button>';
}

// п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»): витратники казана — лише у вікні перед вильотом
// (картка ростера їх не показує — висота картки без змін). Еліксир уже містить стимулятор і щит.
export const BREW_EQUIP: [SoldierItemId, ItemSlot, string][] = [
  ['stim', 'stim', 'стимулятор'],
  ['shield', 'shield', 'щит'],
  ['elixir', 'elixir', 'еліксир'],
];
// п29.10: броня — свій рядок перемикачем; «Димова шашка» казана — поруч зі стимулятором
const LOADOUT_ITEMS = [
  ...EQUIP_ITEMS.filter(([, slot]) => slot !== 'armor' && slot !== 'light'),
  ...BREW_EQUIP,
  ['smoke', 'smoke', 'шашка'] as [SoldierItemId, ItemSlot, string],
];

// Видати зараз не можна: еліксир разом зі стимулятором чи щитом (equipItem ядра — той самий throw).
function clashes(eq: SoldierEquipment | undefined, slot: keyof SoldierEquipment): boolean {
  return (
    (slot === 'elixir' && (eq?.stim === true || eq?.shield === true)) || ((slot === 'stim' || slot === 'shield') && eq?.elixir === true)
  );
}

// п20.5: ширина іконки зброї на кнопці вікна, CSS px (48 × 16)
export const LOADOUT_WEAPON_W = 48;

// Вміст вікна для загону squad (ті самі бійці, що підуть у бій, — missionSquad).
export function loadoutHtml(party: Party, squad: readonly Unit[]): string {
  const cards = squad.map((s) => {
    const eq = party.workshop.equipped[s.id];
    const held: WeaponId = eq?.weapon ?? 'rifle';
    const career = party.roster.careers[s.id];
    const weapons = weaponChoices(party, s)
      .map((w) => {
        // аудит PR #619: зброя лише з модулем — «на складі з модулем «X» N» (видається з першим таким модулем)
        const only = w === 'rifle' || w === held || party.workshop.store[w] > 0 ? undefined : storedMod(party, w);
        const store =
          w === 'rifle' || w === held
            ? ''
            : only !== undefined
              ? ' · на складі з модулем «' + itemName(only) + '» ' + stockOf(party.workshop, w, only)
              : ' · на складі ' + party.workshop.store[w];
        return button(
          'btn-lo-w-' + s.id + '-' + w,
          WEAPONS[w].name,
          weaponEffect(w) + store,
          ' class="lo-weapon" aria-pressed="' + (w === held) + '"',
          weaponIconHtml(w, LOADOUT_WEAPON_W, 'wpn-icon', true) // п20.5: іконка зброї перед назвою (ADR-0169)
        );
      })
      .join('');
    // п29.10 (ADR-0244; рішення власника «Рядки в картці бійця»): модуль зброї «Кузні» і броня — свої рядки
    const mods = modChoices(party, s)
      .map((m) =>
        button(
          'btn-lo-m-' + s.id + '-' + m,
          itemName(m),
          WEAPON_MOD_EFFECTS[m] + (eq?.mod === m ? ' · зняти — на склад' : ' · на складі ' + party.workshop.store[m]),
          ' class="lo-weapon" aria-pressed="' + (eq?.mod === m) + '"'
        )
      )
      .join('');
    const armor = armorOf(eq);
    const bare = bareMaxAp(s, eq);
    const armors = (['none', 'light', 'heavy'] as const)
      .filter((a) => a === 'none' || a === armor || party.workshop.store[a === 'light' ? 'light-armor' : 'armor'] > 0)
      .map((a) =>
        button(
          'btn-lo-a-' + s.id + '-' + a,
          a === 'none' ? 'без' : a === 'light' ? 'легка' : 'важка',
          a === 'none'
            ? 'Без броні (AP ' + bare + ')'
            : (a === 'light' ? lightArmorEffect(bare) : armorEffect(bare)) +
                (a === armor ? '' : ' · на складі ' + party.workshop.store[a === 'light' ? 'light-armor' : 'armor']),
          ' class="lo-weapon" aria-pressed="' + (a === armor) + '"'
        )
      );
    const items = LOADOUT_ITEMS.flatMap(([item, slot, short]) => {
      if (eq?.[slot] === true) return [button('btn-lo-i-' + s.id + '-' + item, '− зняти: ' + short, itemName(item) + ' → склад')];
      if (party.workshop.store[item] > 0 && !clashes(eq, slot))
        return [
          button('btn-lo-i-' + s.id + '-' + item, '+ видати: ' + short, itemName(item) + ' · на складі ' + party.workshop.store[item]),
        ];
      return [];
    });
    return (
      '<div class="lo-card" data-unit="' +
      s.id +
      '"><div class="lo-head"><b>' +
      esc(s.name) +
      '</b>' +
      (career ? ' <span class="meta">«' + esc(career.callsign) + '»</span>' : '') +
      ' <span class="meta">HP ' +
      s.hp +
      '/' +
      s.maxHp +
      '</span></div><div class="lo-row"><span class="meta">Зброя:</span> ' +
      weapons +
      '</div>' +
      (mods === '' ? '' : '<div class="lo-row"><span class="meta">Модуль:</span> ' + mods + '</div>') +
      (armors.length > 1 ? '<div class="lo-row"><span class="meta">Броня:</span> ' + armors.join('') + '</div>' : '') +
      '<div class="lo-row"><span class="meta">Предмети:</span> ' +
      (items.length > 0 ? items.join('') : '<span class="meta">на складі нічого</span>') +
      '</div></div>'
    );
  });
  return (
    '<div class="panel screen-dialog"><h2 id="loadout-title" tabindex="-1">Спорядження перед вильотом</h2>' +
    // п24.2 (ADR-0201; 220 (г)): картки прокручуються, «Висадити загін» і «Скасувати» закріплені внизу вікна
    '<div class="lo-cards">' +
    cards.join('') +
    '</div><div class="lo-actions">' +
    button('btn-deploy', 'Висадити загін', 'Почати бій цим загоном') +
    button('btn-deploy-cancel', 'Скасувати', 'Закрити вікно без бою · Esc') +
    '</div></div>'
  );
}

export interface LoadoutDeps {
  box: HTMLElement; // #loadout-dialog
  getParty(): Party;
  journal(text: string, cls: string): void;
  renderAll(): void; // панелі (склад, ростер) після видачі
  closed(): void; // вікно закрито без бою — фокус назад
}

export interface Loadout {
  open(go: () => void): void; // відкрити перед боєм; «Висадити загін» — go()
  close(): void;
}

export function createLoadout(deps: LoadoutDeps): Loadout {
  let go: (() => void) | null = null;

  function act(f: () => void): void {
    try {
      f();
    } catch (e) {
      deps.journal('✗ ' + (e as Error).message, 'lose');
    }
    const focused = document.activeElement?.id;
    deps.renderAll();
    render();
    if (focused) document.getElementById(focused)?.focus();
  }

  function render(): void {
    if (go === null) return;
    const party = deps.getParty();
    let squad: Unit[];
    try {
      squad = missionSquad(party.roster, squadSize(party.research)); // п22.4: ті самі, що підуть у бій
    } catch (e) {
      deps.journal('✗ ' + (e as Error).message, 'lose');
      close();
      return;
    }
    deps.box.innerHTML = loadoutHtml(party, squad);
    for (const s of squad) {
      for (const w of weaponChoices(party, s)) {
        const b = document.getElementById('btn-lo-w-' + s.id + '-' + w) as HTMLButtonElement;
        b.onclick = () => {
          // п29.10: зброя, що лежить лише з модулем, — видається з ним
          const mod = w === 'rifle' || party.workshop.store[w] > 0 ? undefined : storedMod(party, w);
          if ((party.workshop.equipped[s.id]?.weapon ?? 'rifle') !== w) act(() => equipWeapon(party.workshop, s, w, mod));
        };
      }
      // п29.10: модуль — тап по стоїть знімає, по іншому — міняє (старий — на склад)
      for (const m of modChoices(party, s)) {
        const b = document.getElementById('btn-lo-m-' + s.id + '-' + m) as HTMLButtonElement;
        b.onclick = () =>
          act(() => {
            const cur = party.workshop.equipped[s.id]?.mod;
            if (cur !== undefined) removeWeaponMod(party.workshop, s);
            if (cur !== m) fitWeaponMod(party.workshop, s, m);
          });
      }
      // броня: зняти чинну (на склад), надіти обрану
      for (const a of ['none', 'light', 'heavy'] as const) {
        const b = document.getElementById('btn-lo-a-' + s.id + '-' + a) as HTMLButtonElement | null;
        if (b === null) continue;
        b.onclick = () =>
          act(() => {
            const cur = armorOf(party.workshop.equipped[s.id]);
            if (cur === a) return;
            if (cur !== 'none') unequipItem(party.workshop, s, cur === 'light' ? 'light-armor' : 'armor');
            if (a !== 'none') equipItem(party.workshop, s, a === 'light' ? 'light-armor' : 'armor');
          });
      }
      for (const [item, slot] of LOADOUT_ITEMS) {
        const b = document.getElementById('btn-lo-i-' + s.id + '-' + item) as HTMLButtonElement | null;
        if (b === null) continue;
        b.onclick = () => act(() => (party.workshop.equipped[s.id]?.[slot] === true ? unequipItem : equipItem)(party.workshop, s, item));
      }
    }
    (document.getElementById('btn-deploy') as HTMLButtonElement).onclick = () => {
      const run = go;
      close();
      run?.();
    };
    (document.getElementById('btn-deploy-cancel') as HTMLButtonElement).onclick = () => {
      close();
      deps.closed();
    };
  }

  function open(next: () => void): void {
    go = next;
    deps.box.classList.remove('hidden');
    render();
    if (go !== null) deps.box.querySelector<HTMLElement>('#loadout-title')?.focus();
  }

  function close(): void {
    go = null;
    deps.box.classList.add('hidden');
    deps.box.innerHTML = '';
  }

  return { open, close };
}
