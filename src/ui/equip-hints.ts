// ADR-0362 (п. 6, 8, 9, 11): підказки про спорядження — смужка шести слотів бійця й кнопка «Спорядити», що після тапу стає
// «Повернути». Правило видачі — план ядра (equip-plan.ts); тут — області кнопок, розмітка й останній тап. Місця показу —
// panels.ts («Загін»), loadout.ts (вікно висадки), profile.ts (лише смужка).
import type { Unit } from '../core/combat';
import { EQUIP_BUTTON_RULE, applyEquipPlan, equipPlan, type EquipStep } from '../core/equip-plan';
import { squadSize } from '../core/research';
import type { Party } from '../core/save';
import { readySoldiers } from '../core/squad';
import { isForgeWeapon, isWeaponMod } from '../core/weapons';
import { equipmentOf, isLootItem, unequipItem, type SoldierEquipment } from '../core/workshop';
import { t } from './i18n';
import { iconSvgHtml } from './icons';
import { attr } from './item-icon';

/** План кнопки «Загону»: усі боєготові в порядку ростера; вироби, зілля, дим і «Жайвір» — першим за розміром загону, глушник
 *  і «Кріт» — один на них. */
export function rosterPlan(party: Party): EquipStep[] {
  return equipPlan(party, readySoldiers(party.roster), { rule: EQUIP_BUTTON_RULE, squad: squadSize(party.research) });
}

/** План кнопки загону місії — усе всім, у порядку загону. Кнопка бійця дає його частку цього ж плану (`shareOf`). */
export function squadPlan(party: Party, squad: readonly Unit[]): EquipStep[] {
  return equipPlan(party, squad, { rule: EQUIP_BUTTON_RULE, squad: squad.length });
}

export const shareOf = (plan: readonly EquipStep[], soldierId: string): EquipStep[] => plan.filter((x) => x.soldierId === soldierId);

// T.39: лічильник на вкладці «Загін» і порада «видайте» — той самий план, що й кнопка «Загону» (ADR-0362 п. 9)
export const readyToIssue = (party: Party): number => rosterPlan(party).length;

// Слоти смужки зліва направо; `eye`, `armor`, `loot`, `weapon`, `mod` — і зони фігури у вікні висадки
const SLOTS = ['armor', 'eye', 'weapon', 'mod', 'loot', 'belt'] as const;
export type GearSlot = (typeof SLOTS)[number];
const BELT = ['medkit', 'grenade', 'charge', 'stim', 'shield', 'elixir', 'smoke', 'jammer', 'skylark', 'mole'] as const;

function slotOf(id: EquipStep['id']): GearSlot {
  if (id === 'armor' || id === 'light-armor') return 'armor';
  if (id === 'optics') return 'eye';
  if (isForgeWeapon(id)) return 'weapon';
  if (isWeaponMod(id)) return 'mod';
  return isLootItem(id) ? 'loot' : 'belt';
}

/** Слоти, в які план покладе річ цьому бійцеві; зброя з модулем зі складу заповнює два. */
export function slotsToFill(plan: readonly EquipStep[], soldierId: string): Set<GearSlot> {
  return new Set(shareOf(plan, soldierId).flatMap((x): GearSlot[] => (x.mod === undefined ? [slotOf(x.id)] : ['weapon', 'mod'])));
}

function issued(eq: SoldierEquipment | undefined, slot: GearSlot): boolean {
  if (eq === undefined) return false;
  if (slot === 'armor') return eq.armor || eq.light === true;
  if (slot === 'eye') return eq.optics;
  if (slot === 'belt') return BELT.some((k) => eq[k] === true);
  return eq[slot] !== undefined;
}

/** Стан смужки словами — її підпис і частина підпису бюста сітки «Загону». */
export function gearStripText(party: Party, soldierId: string, plan: readonly EquipStep[]): string {
  const eq = equipmentOf(party.workshop, soldierId);
  return t('gear.strip', { on: SLOTS.filter((s) => issued(eq, s)).length, up: slotsToFill(plan, soldierId).size });
}

/** Смужка (ADR-0362 п. 8): блакитна — видано, бурштинова — кнопка цього місця покладе річ, темна — решта. */
export function gearStripHtml(party: Party, soldierId: string, plan: readonly EquipStep[]): string {
  const eq = equipmentOf(party.workshop, soldierId);
  const fill = slotsToFill(plan, soldierId);
  const label = attr(gearStripText(party, soldierId, plan));
  const pips = SLOTS.map((s) => `<i data-slot="${s}"${fill.has(s) ? ' class="up"' : issued(eq, s) ? ' class="on"' : ''}></i>`);
  return `<span class="gear-strip" role="img" aria-label="${label}">${pips.join('')}</span>`;
}

// Останній тап «Спорядити»: де, що видано і яким після нього лишились ростер, спорядження й склад. Лише в пам'яті сторінки
let last: { party: Party; id: string; steps: readonly EquipStep[]; after: string } | null = null;

const gearState = ({ roster, workshop }: Party): string =>
  JSON.stringify([roster.soldiers, roster.careers, workshop.equipped, workshop.store, workshop.modded]);

// Що зніме «Повернути» на місці кнопки id; null — там «Спорядити» (ADR-0362 EARS 13–14). Щойно стан розійшовся, тап забуто:
// ті самі речі, видані потім руками, «Повернути» не вертають
function undoOf(party: Party, id: string): readonly EquipStep[] | null {
  if (last !== null && (last.party !== party || last.after !== gearState(party))) last = null;
  return last?.id === id ? last.steps : null;
}

export const GEAR_ALL_ID = 'btn-gear-all';
export const GEAR_SQUAD_ID = 'btn-gear-squad';
export const gearFighterId = (soldierId: string): string => 'btn-gear-' + soldierId;

/** Кнопка місця id; plan — видачі саме цієї кнопки, off — вимкнено (бій, кінець партії). Бійцеві без видач кнопки немає. */
export function gearButtonHtml(party: Party, id: string, plan: readonly EquipStep[], off = false): string {
  const back = undoOf(party, id);
  const place = id === GEAR_ALL_ID ? 'all' : id === GEAR_SQUAD_ID ? 'squad' : 'one';
  const n = (back ?? plan).length;
  if (n === 0 && place === 'one') return '';
  const title = attr(back !== null ? t('gear.undoTitle', { n }) : n > 0 ? t(`gear.${place}`, { n }) : t('gear.none'));
  const word = place === 'squad' ? `<span>${t(back !== null ? 'gear.undo' : 'gear.equip')}</span>` : '';
  const count = back === null && n > 0 && place !== 'one' ? `<b>${n}</b>` : '';
  return (
    `<button type="button" id="${id}" class="gear-btn gear-${place}" title="${title}" aria-label="${title}"${off || n === 0 ? ' disabled' : ''}>` +
    `${iconSvgHtml(back !== null ? 'gearUndo' : 'gearEquip', 'gear-icon')}${word}${count}</button>`
  );
}

/** Тап кнопки: «Повернути», доки вона є, інакше — видати за планом, порахованим у цю мить. */
export function tapGear(party: Party, id: string, plan: () => readonly EquipStep[]): void {
  const back = undoOf(party, id);
  if (back !== null) {
    last = null;
    // з кінця: модуль, поставлений окремо, знімається до зброї — інакше пішов би на склад разом з нею
    for (const x of [...back].reverse())
      unequipItem(
        party.workshop,
        party.roster.soldiers.find((s) => s.id === x.soldierId)!,
        x.id
      );
    return;
  }
  const steps = plan();
  applyEquipPlan(party.workshop, party.roster.soldiers, steps);
  last = { party, id, steps, after: gearState(party) };
}
