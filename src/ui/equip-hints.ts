// ADR-0362 (п. 6, 8, 9, 11), ADR-0374 (п. 10–13): підказки про спорядження — смужка шести слотів бійця, позначка ▲ «на складі
// є краще» й кнопка «Спорядити», що після тапу стає «Повернути». Правило видачі й замін — план ядра (equip-plan.ts); тут —
// області кнопок, розмітка й останній тап. Місця показу — panels.ts («Загін»), loadout.ts (вікно висадки), profile.ts (лише
// смужка).
import type { Unit } from '../core/combat';
import { EQUIP_BUTTON_RULE, applyEquipPlan, equipCount, equipPlan, equipShare, type EquipStep } from '../core/equip-plan';
import { squadSize } from '../core/research';
import type { Party } from '../core/save';
import { readySoldiers } from '../core/squad';
import { isForgeWeapon, isWeaponMod, type ForgeWeaponId, type WeaponModId } from '../core/weapons';
import { equipmentOf, isLootItem, type SoldierEquipment } from '../core/workshop';
import { weaponCopyText } from './core-names';
import { t } from './i18n';
import { iconSvgHtml } from './icons';
import { attr } from './item-icon';

/** План кнопки «Загону»: усі боєготові в порядку ростера; вироби, зілля, дим і «Жайвір» — першим за розміром загону, глушник
 *  і «Кріт» — один на них. `busy` — бій чи кінець партії: замін і позначок «краще» немає (ADR-0374 EARS 13). */
export function rosterPlan(party: Party, busy = false): EquipStep[] {
  return equipPlan(party, readySoldiers(party.roster), { rule: EQUIP_BUTTON_RULE, squad: squadSize(party.research), better: !busy });
}

/** План кнопки загону місії — усе всім, у порядку загону. Кнопка бійця дає його частку цього ж плану (`equipShare`). */
export function squadPlan(party: Party, squad: readonly Unit[]): EquipStep[] {
  return equipPlan(party, squad, { rule: EQUIP_BUTTON_RULE, squad: squad.length, better: true });
}

/** T.39: лічильник на вкладці «Загін» — те саме число, що й на кнопці «Загону» (ADR-0374 п. 11). */
export const gearCount = (party: Party): number => equipCount(rosterPlan(party));

/** Чи дає щось із кроків річ у слот, що зараз порожній («Гарт» — порожній слот зброї), а не лише міняє видане на краще. */
export function fillsEmpty(party: Party, steps: readonly EquipStep[]): boolean {
  return steps.some(({ soldierId, id }) => {
    const slot = slotOf(id);
    // решту слотів план не міняє: він кладе річ лише туди, де її немає
    return (slot !== 'weapon' && slot !== 'mod') || !issued(equipmentOf(party.workshop, soldierId), slot);
  });
}

/** Порада «видайте» — лише про порожні слоти, за планом кнопки «Загону» цілком (ADR-0374 п. 11). */
export const readyToIssue = (party: Party): boolean => fillsEmpty(party, rosterPlan(party));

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

export interface WeaponCopy {
  id: ForgeWeaponId;
  mod?: WeaponModId;
}

/** Краща зброя для бійця — копія, яку його частка бере зі складу замість виданої (ADR-0374 п. 10–11); немає — undefined. */
export function betterWeapon(party: Party, soldierId: string, plan: readonly EquipStep[]): WeaponCopy | undefined {
  if (equipmentOf(party.workshop, soldierId)?.weapon === undefined) return undefined;
  for (const { id, mod } of equipShare(plan, soldierId)) if (isForgeWeapon(id)) return { id, mod };
  return undefined;
}

/** Слоти, в які частка бійця покладе річ, крім заміни зброї; зброя з модулем замість «Гарту» заповнює два. */
export function slotsToFill(party: Party, soldierId: string, plan: readonly EquipStep[]): Set<GearSlot> {
  const eq = equipmentOf(party.workshop, soldierId);
  return new Set(
    equipShare(plan, soldierId).flatMap((x): GearSlot[] => {
      if (isForgeWeapon(x.id)) return eq?.weapon !== undefined ? [] : x.mod === undefined ? ['weapon'] : ['weapon', 'mod'];
      return isWeaponMod(x.id) && eq?.mod !== undefined ? [] : [slotOf(x.id)]; // модуль на зброю-заміну: слот і так видано
    })
  );
}

/** Підказка «є краще» (ADR-0374 п. 13). */
export const betterText = (copy: WeaponCopy): string => t('gear.better', { name: weaponCopyText(copy) });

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
  return t('gear.strip', {
    on: SLOTS.filter((s) => issued(eq, s)).length,
    up: slotsToFill(party, soldierId, plan).size,
    better: betterWeapon(party, soldierId, plan) === undefined ? 0 : 1,
  });
}

/** Смужка (ADR-0362 п. 8): блакитна — видано, бурштинова — кнопка цього місця покладе річ, темна — решта; блакитна з ▲ —
 *  на складі є краще (ADR-0374 п. 10). */
export function gearStripHtml(party: Party, soldierId: string, plan: readonly EquipStep[]): string {
  const eq = equipmentOf(party.workshop, soldierId);
  const fill = slotsToFill(party, soldierId, plan);
  const better = betterWeapon(party, soldierId, plan) !== undefined;
  const cls = (s: GearSlot): string => (fill.has(s) ? 'up' : !issued(eq, s) ? '' : s === 'weapon' && better ? 'on better' : 'on');
  const label = attr(gearStripText(party, soldierId, plan));
  const pips = SLOTS.map((s) => `<i data-slot="${s}"${cls(s) === '' ? '' : ` class="${cls(s)}"`}></i>`);
  return `<span class="gear-strip" role="img" aria-label="${label}">${pips.join('')}</span>`;
}

// Останній тап «Спорядити»: де, скільки речей дав, план «Повернути» і якими після нього лишились ростер, спорядження й склад.
// Лише в пам'яті сторінки
interface GearTap {
  party: Party;
  id: string;
  n: number;
  undo: readonly EquipStep[];
  after: string;
}
let last: GearTap | null = null;

const gearState = ({ roster, workshop }: Party): string =>
  JSON.stringify([roster.soldiers, roster.careers, workshop.equipped, workshop.store, workshop.modded]);

// Тап, який скасує «Повернути» на місці кнопки id; null — там «Спорядити» (ADR-0362 EARS 13–14). Щойно стан розійшовся, тап
// забуто: ті самі речі, видані потім руками, «Повернути» не вертають
function undoOf(party: Party, id: string): GearTap | null {
  if (last !== null && (last.party !== party || last.after !== gearState(party))) last = null;
  return last?.id === id ? last : null;
}

export const GEAR_ALL_ID = 'btn-gear-all';
export const GEAR_SQUAD_ID = 'btn-gear-squad';
export const gearFighterId = (soldierId: string): string => 'btn-gear-' + soldierId;

/** Кнопка місця id; plan — видачі й заміни саме цієї кнопки, off — вимкнено (бій, кінець партії). Без них кнопки бійця немає. */
export function gearButtonHtml(party: Party, id: string, plan: readonly EquipStep[], off = false): string {
  const back = undoOf(party, id);
  const place = id === GEAR_ALL_ID ? 'all' : id === GEAR_SQUAD_ID ? 'squad' : 'one';
  const n = back?.n ?? equipCount(plan);
  if (n === 0 && place === 'one') return '';
  const title = attr(back !== null ? t('gear.undoTitle', { n }) : n > 0 ? t(`gear.${place}`, { n }) : t('gear.none'));
  const word = place === 'squad' ? `<span>${t(back !== null ? 'gear.undo' : 'gear.equip')}</span>` : '';
  const count = back === null && n > 0 && place !== 'one' ? `<b>${n}</b>` : '';
  return (
    `<button type="button" id="${id}" class="gear-btn gear-${place}" title="${title}" aria-label="${title}"${off || n === 0 ? ' disabled' : ''}>` +
    `${iconSvgHtml(back !== null ? 'gearUndo' : 'gearEquip', 'gear-icon')}${word}${count}</button>`
  );
}

/** Тап кнопки: «Повернути», доки вона є, інакше — видати й замінити за планом, порахованим у цю мить. */
export function tapGear(party: Party, id: string, plan: () => readonly EquipStep[]): void {
  const back = undoOf(party, id);
  if (back !== null) {
    last = null;
    applyEquipPlan(party.workshop, party.roster.soldiers, back.undo);
    return;
  }
  const steps = plan();
  const undo = applyEquipPlan(party.workshop, party.roster.soldiers, steps);
  last = { party, id, n: equipCount(steps), undo, after: gearState(party) };
}
