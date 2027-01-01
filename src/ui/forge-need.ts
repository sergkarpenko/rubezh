// ADR-0362 EARS 9: «кому бракує» в «Кузні» — число на плитці речі й бюсти в її описі. Бракує бійцеві ростера (і пораненому),
// у кого слот порожній і річ у нього стає, а складу й черги «Кузні» на нього не вистачить. Це не план «Спорядити»: він
// каже, що видати зараз, а тут — чого ще замовити.
import type { Unit } from '../core/combat';
import { EQUIP_BUTTON_RULE, botWeapon } from '../core/equip-plan';
import type { Party } from '../core/save';
import { isForgeWeapon, isWeaponMod, moduleFits, type WeaponModId } from '../core/weapons';
import { LOOT_IDS, SoldierItemIdOf, equipmentOf, isFighterItem, isLootItem, type ItemId } from '../core/workshop';
import { t } from './i18n';
import { attr } from './item-icon';
import { portraitHtml } from './portrait';

const BUST = 20;

// Модулі від найвибагливішого до того, що пасує всякій зброї: так кожному з бійців черги дістається те, чого не жаль решті
const MODS: readonly WeaponModId[] = ['mag', 'scope', 'long-barrel'];

// Речі того самого слота: будь-яка з них закриває його, тож склад і черга рахуються разом
function sameSlot(id: ItemId): readonly ItemId[] {
  if (id === 'armor' || id === 'light-armor') return ['armor', 'light-armor'];
  if (isLootItem(id)) return LOOT_IDS;
  return isWeaponMod(id) ? MODS : [id];
}

// Чи порожній у бійця слот цієї речі й чи вона в нього стає
function wants(party: Party, s: Unit, id: ItemId): boolean {
  const eq = equipmentOf(party.workshop, s.id);
  if (isForgeWeapon(id)) return eq?.weapon === undefined && botWeapon(party, s, EQUIP_BUTTON_RULE.weaponRoles) === id;
  if (isWeaponMod(id)) return eq?.weapon !== undefined && eq.mod === undefined && moduleFits(eq.weapon, id);
  if (isLootItem(id)) return eq?.loot === undefined;
  if (id === 'armor' || id === 'light-armor') return !eq?.armor && !eq?.light;
  return !isFighterItem(id) && id !== 'robot' && !eq?.[SoldierItemIdOf(id)];
}

function supplyOf({ workshop }: Party, id: ItemId): number {
  const modded = isForgeWeapon(id) ? Object.values(workshop.modded?.[id] ?? {}).reduce((a, n) => a + n, 0) : 0;
  return workshop.store[id] + modded + workshop.queue.filter((o) => o.id === id).length;
}

/** Бійці, яким бракує речі, у порядку ростера: склад і черга дістаються першим, тож це останні з тих, кому вона потрібна. */
export function lackingSoldiers(party: Party, id: ItemId): Unit[] {
  const all = party.roster.soldiers;
  // глушник і «Кріт» (ADR-0371 п. 52) — один на загін, як їх видає «Спорядити»
  const one = id === 'jammer' || id === 'mole' ? id : undefined;
  const who = one === undefined ? all : all.some((s) => equipmentOf(party.workshop, s.id)?.[one]) ? [] : all.slice(0, 1);
  const left = new Map(sameSlot(id).map((x) => [x, supplyOf(party, x)]));
  return who.filter((s) => {
    const from = [...left].find(([x, n]) => n > 0 && wants(party, s, x));
    if (from !== undefined) left.set(from[0], from[1] - 1);
    return from === undefined && wants(party, s, id);
  });
}

const PERSON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.5-7.5 8-7.5s8 2.5 8 7.5z"/></svg>';

/** Число на плитці; підпис для читача екрана — в aria-label самої плитки. */
export const needPillHtml = (n: number): string => (n === 0 ? '' : `<span class="rc-need" aria-hidden="true">${PERSON}${n}</span>`);

export const needText = (n: number): string => t('forge.need', { n });

/** Бюсти в рядку назви обраної речі; тісно — вони заходять один на одного, а не переносять рядок. */
export function needBustsHtml(who: readonly Unit[]): string {
  if (who.length === 0) return '';
  const label = attr(needText(who.length));
  const busts = who.map((s) => `<i>${portraitHtml(s.id, BUST, 'need' + s.id)}</i>`).join('');
  return `<span class="rc-who" role="img" aria-label="${label}" title="${label}">${PERSON}${busts}</span>`;
}
