// src/core/equip-plan.ts — план спорядження (ADR-0362 п. 6): кому що видати зі складу «Кузні». Одна чиста функція на
// двох споживачів: бота партії (party-bot.ts) і кнопку «Спорядити»; різняться вони таблицею правила й режимом.
// План — перелік чинних дій ядра (`equipItem`, `equipWeapon`, `fitWeaponMod`), а не нова дія: партію міняє лише
// `applyEquipPlan`. Речі зі складу план списує на копії тими самими діями, тож не видає більше, ніж є, і не обходить
// їхніх заборон. ADR-0002: без DOM; ADR-0003: без RNG — той самий вхід дає той самий перелік.

import type { SoldierRole } from './career';
import type { Unit } from './combat';
import type { Party } from './save';
import { careerOf } from './squad';
import { isForgeWeapon, moduleFits, type ForgeWeaponId, type WeaponModId } from './weapons';
import {
  SoldierItemIdOf,
  equipItem,
  equipWeapon,
  equipmentOf,
  itemUnlocked,
  stockOf,
  unequipItem,
  type BrewItemId,
  type FighterItemId,
  type ItemId,
  type LootItemId,
  type SoldierEquipment,
  type WorkshopState,
} from './workshop';

// п29.11: роль бійця для правила — роль кар'єри або `none` (звання без ролі).
export type BotRole = SoldierRole | 'none';

/** Таблиця правила: що кому за роллю і в якому порядку брати зі складу. Поле без значення — див. його функцію. */
export interface EquipRule {
  weaponRoles?: Partial<Record<BotRole, ForgeWeaponId>>; // роль → зброя замість типової (`botWeapon`)
  weaponMods?: Partial<Record<ForgeWeaponId, WeaponModId>>; // зброя → її модуль (`botWeaponMod`)
  lightArmor?: readonly BotRole[]; // ролі з легкою бронею, решті — важка (`botArmor`)
  brew?: readonly BrewItemId[]; // зілля й дим за пріоритетом
  loot?: readonly LootItemId[]; // вироби зі здобичі за пріоритетом
  // Другий прохід — у слоти, що після таблиці лишились порожніми в усіх бійців: інакше єдиний модуль дістався б першому
  // в черзі, а не тому, кому він за таблицею. Боту ці поля не потрібні.
  extraMods?: readonly WeaponModId[]; // будь-який модуль, що пасує зброї, — у цьому порядку
  extraLoot?: readonly LootItemId[];
}

/**
 * Таблиця кнопки «Спорядити» — вибір власника «Змішане, без важкої» (ADR-0362 п. 2 і 6): спершу як бот кампанії
 * (`CAMPAIGN_POLICY`), далі будь-який модуль, що пасує, і «Стрибок». Окрема константа, а не посилання на політику: зміна
 * бота кроком балансу не має мовчки міняти кнопку гравця — їхню рівність тримає тест.
 */
export const EQUIP_BUTTON_RULE: EquipRule = {
  weaponRoles: { medic: 'launcher', runesmith: 'launcher', none: 'launcher', assault: 'jet' },
  weaponMods: { sniper: 'scope', mg: 'mag', launcher: 'mag' },
  lightArmor: ['assault', 'sniper', 'medic', 'runesmith', 'none'],
  brew: ['elixir', 'stim', 'shield', 'smoke'],
  loot: ['cloak', 'rune', 'web', 'fuse', 'venom'],
  extraMods: ['long-barrel', 'scope', 'mag'],
  extraLoot: ['blink'],
};

/** Крок плану — одна дія ядра над бійцем: видача зі складу (`off` — зняти на склад, лише в режимі `replace`). */
export interface EquipStep {
  soldierId: string;
  id: Exclude<ItemId, FighterItemId>;
  mod?: WeaponModId; // зброя з модулем зі складу — одна видача
  off?: true;
}

// Групи слотів — бот видає їх у різних місцях свого кроку. `weapon` — зброя і модулі; `gear` — броня, око, гель, граната,
// заряд, глушник, «Жайвір» і «Кріт»; `brew` — зілля й дим; `loot` — вироби: останніми, бо «Вибухова суміш» дивиться на гранату й «Грім».
export type EquipGroup = 'weapon' | 'gear' | 'brew' | 'loot';
const EQUIP_GROUPS: readonly EquipGroup[] = ['weapon', 'gear', 'brew', 'loot'];

export interface EquipPlanOptions {
  rule: EquipRule;
  squad: number; // скільком першим бійцям — вироби, зілля, дим і «Жайвір»; глушник і «Кріт» — один на них (решта речей — усім)
  groups?: readonly EquipGroup[]; // немає — усі
  // Режим бота «із замінами»: інша зброя «Кузні» — на рольову, інша броня — на ту, що за таблицею, виріб, який бійцеві
  // нічого не дає, — на склад. Немає — лише порожні слоти й «Гарт»: виданого план не чіпає.
  replace?: boolean;
}

type EquipParty = Pick<Party, 'roster' | 'research' | 'workshop'>;

// п20.6 (ADR-0170; ADR-0165 п. 14): зброя бота за роллю оперативника — снайпер «Голка», штурмовик
// «Шквал», решта (медик і ще без ролі) «Град»; протокол не завершено — null (лишається чинна зброя).
// п29.11 (ADR-0245): `weaponRoles` політики замінює типову зброю ролі; протокол заміни не завершено — типова.
export function botWeapon(
  party: Pick<Party, 'roster' | 'research'>,
  soldier: Unit,
  roles?: Partial<Record<BotRole, ForgeWeaponId>>
): ForgeWeaponId | null {
  const role = botRole(party, soldier);
  const alt = roles?.[role];
  if (alt !== undefined && itemUnlocked(party.research, alt)) return alt;
  const want: ForgeWeaponId = role === 'sniper' ? 'sniper' : role === 'assault' ? 'shotgun' : 'mg';
  return itemUnlocked(party.research, want) ? want : null;
}

function botRole(party: Pick<Party, 'roster'>, soldier: Unit): BotRole {
  return careerOf(party.roster, soldier.id)?.role ?? 'none';
}

// п29.11 (ADR-0245): броня бійця за політикою — легка для ролей `lightArmor`, інакше важка.
export function botArmor(party: Pick<Party, 'roster'>, rule: EquipRule, soldier: Unit): 'armor' | 'light-armor' {
  return rule.lightArmor?.includes(botRole(party, soldier)) ? 'light-armor' : 'armor';
}

// п37.3 (ADR-0273, 285 (в)): модуль за таблицею для зброї бійця, якщо пасує; інакше undefined. Протоколу тут не питаємо:
// модуль на складі буває лише після «Збройових модулів», а замовлення бота перевіряє протокол саме.
export function botWeaponMod(rule: EquipRule, weapon: ForgeWeaponId | undefined): WeaponModId | undefined {
  if (weapon === undefined) return undefined;
  const mod = rule.weaponMods?.[weapon];
  return mod !== undefined && moduleFits(weapon, mod) ? mod : undefined;
}

// п22.8: чи вже покриває спорядження бійця витратник казана (еліксир = стимулятор + щит).
export function brewCovered(eq: SoldierEquipment | undefined, id: BrewItemId): boolean {
  if (!eq) return false;
  if (id === 'smoke') return !!eq.smoke; // п29.11: еліксир шашки не містить
  if (eq.elixir) return true;
  return id === 'elixir' ? !!(eq.stim || eq.shield) : !!eq[id];
}

// п75.6 (ADR-0352 п. 7): чи дасть виріб щось цьому бійцеві — «Вибухова суміш» діє лише з гранатою чи «Громом».
export function lootFits(eq: SoldierEquipment | undefined, id: LootItemId): boolean {
  return id !== 'fuse' || eq?.grenade === true || eq?.weapon === 'launcher';
}

// Чернетка плану: копії складу, виданого й бійців, на яких кроки одразу й виконуються, — кожен наступний бачить решту складу.
interface Draft extends EquipPlanOptions {
  party: EquipParty;
  workshop: WorkshopState;
  soldiers: readonly Unit[];
  first: readonly Unit[]; // перші `squad` бійців
  steps: EquipStep[];
}

function copyEach<T extends object>(rec: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, { ...v }]));
}

function draftOf(party: EquipParty, soldiers: readonly Unit[], options: EquipPlanOptions): Draft {
  const { store, equipped, modded } = party.workshop;
  const units = soldiers.map((s) => ({ ...s }));
  return {
    ...options,
    party,
    workshop: { ...party.workshop, store: { ...store }, equipped: copyEach(equipped), modded: copyEach(modded ?? {}), log: [] },
    soldiers: units,
    first: units.slice(0, options.squad),
    steps: [],
  };
}

function applyStep(workshop: WorkshopState, soldier: Unit, step: EquipStep): void {
  if (step.off) unequipItem(workshop, soldier, step.id);
  else if (isForgeWeapon(step.id)) equipWeapon(workshop, soldier, step.id, step.mod);
  else equipItem(workshop, soldier, step.id);
}

function addStep(d: Draft, soldier: Unit, step: Omit<EquipStep, 'soldierId'>): void {
  const full: EquipStep = { soldierId: soldier.id, ...step };
  applyStep(d.workshop, soldier, full);
  d.steps.push(full);
}

function worn(d: Draft, soldier: Unit): SoldierEquipment | undefined {
  return equipmentOf(d.workshop, soldier.id);
}

function inStock(d: Draft, id: ItemId): boolean {
  return d.workshop.store[id] > 0;
}

// Зі складу — спершу зброя з модулем за таблицею, далі без модуля, далі з іншим модулем (лише кнопка).
function planWeapon(d: Draft, soldier: Unit): void {
  const want = botWeapon(d.party, soldier, d.rule.weaponRoles);
  const held = worn(d, soldier)?.weapon;
  if (want === null || held === want || (held !== undefined && !d.replace)) return;
  const mods = [botWeaponMod(d.rule, want), undefined, ...(d.rule.extraMods ?? [])];
  const at = mods.findIndex((mod) => stockOf(d.workshop, want, mod) > 0);
  if (at >= 0) addStep(d, soldier, { id: want, mod: mods[at] });
}

// Модуль — на зброю «Кузні» без модуля: перший зі складу з тих, що назве `pick` для цієї зброї.
function planMod(d: Draft, soldier: Unit, pick: (weapon: ForgeWeaponId) => (WeaponModId | undefined)[]): void {
  const eq = worn(d, soldier);
  if (eq?.weapon === undefined || eq.mod !== undefined) return;
  const id = pick(eq.weapon).find((mod) => mod !== undefined && inStock(d, mod));
  if (id !== undefined) addStep(d, soldier, { id });
}

function planWeapons(d: Draft): void {
  for (const s of d.soldiers) planWeapon(d, s);
  for (const s of d.soldiers) planMod(d, s, (weapon) => [botWeaponMod(d.rule, weapon)]);
  for (const s of d.soldiers) planMod(d, s, (weapon) => (d.rule.extraMods ?? []).filter((mod) => moduleFits(weapon, mod)));
}

// п29.11 (ADR-0245): інша броня на бійці (роль змінилась чи політика легкої броні) знімається на склад лише тоді, коли
// потрібна вже є.
function planArmor(d: Draft, soldier: Unit): void {
  const want = botArmor(d.party, d.rule, soldier);
  const other = want === 'armor' ? 'light-armor' : 'armor';
  const eq = worn(d, soldier);
  if (eq?.[SoldierItemIdOf(want)] || !inStock(d, want)) return;
  if (eq?.[SoldierItemIdOf(other)]) {
    if (!d.replace) return;
    addStep(d, soldier, { id: other, off: true });
  }
  addStep(d, soldier, { id: want });
}

function planGear(d: Draft): void {
  for (const s of d.soldiers) {
    planArmor(d, s);
    for (const id of ['optics', 'medkit', 'grenade', 'breach-charge'] as const)
      if (!worn(d, s)?.[SoldierItemIdOf(id)] && inStock(d, id)) addStep(d, s, { id });
  }
  // Один на загін, першому бійцеві, коли в загоні його ще немає: глушник — п29.11 (ADR-0245); «Кріт» — п83.5 (ADR-0368 п. 36,
  // 39), вибір власника за виміром: з міною в кожного «Авто» втрачало на 4–12 % менше бійців.
  for (const id of ['jammer', 'mole'] as const)
    if (d.first.length > 0 && inStock(d, id) && !d.first.some((s) => worn(d, s)?.[id])) addStep(d, d.first[0], { id });
  // п82.5 (ADR-0366 п. 16): «Жайвір» — кожному з перших `squad` бійців, поки є на складі
  for (const s of d.first) if (inStock(d, 'skylark') && !worn(d, s)?.skylark) addStep(d, s, { id: 'skylark' });
}

function planBrew(d: Draft): void {
  for (const s of d.first) for (const id of d.rule.brew ?? []) if (inStock(d, id) && !brewCovered(worn(d, s), id)) addStep(d, s, { id });
}

function planLoot(d: Draft): void {
  if (d.replace)
    for (const s of d.first) {
      const old = worn(d, s)?.loot;
      if (old !== undefined && !lootFits(worn(d, s), old)) addStep(d, s, { id: old, off: true });
    }
  for (const list of [d.rule.loot ?? [], d.rule.extraLoot ?? []])
    for (const s of d.first) {
      const eq = worn(d, s);
      const id = eq?.loot === undefined ? list.find((k) => inStock(d, k) && lootFits(eq, k)) : undefined;
      if (id !== undefined) addStep(d, s, { id });
    }
}

const PLAN: Readonly<Record<EquipGroup, (d: Draft) => void>> = { weapon: planWeapons, gear: planGear, brew: planBrew, loot: planLoot };

/**
 * План спорядження бійців зі складу: `soldiers` — черга (порядок ростера чи загону місії), одна річ — одному бійцеві.
 * Партії не змінює. Кожну групу слотів проходить по всій черзі; речі різних груп одна одної не витрачають, тож видане —
 * те саме, що й за проходу «боєць за бійцем».
 */
export function equipPlan(party: EquipParty, soldiers: readonly Unit[], options: EquipPlanOptions): EquipStep[] {
  const draft = draftOf(party, soldiers, options);
  for (const group of options.groups ?? EQUIP_GROUPS) PLAN[group](draft);
  return draft.steps;
}

/**
 * Виконати план чинними діями ядра по одній, у його порядку. Кроки бійців, яких немає в `soldiers`, пропускаються: частка
 * одного бійця в плані загону — той самий план із переліком з одного бійця. Це правда лише для плану без `replace`: там
 * річ одному бійцеві може звільнити заміна в іншого. Склад, що змінився після плану, — відмова ядра посеред видачі, тож план
 * рахувати перед самим виконанням.
 */
export function applyEquipPlan(workshop: WorkshopState, soldiers: readonly Unit[], steps: readonly EquipStep[]): void {
  const byId = new Map(soldiers.map((s) => [s.id, s]));
  for (const step of steps) {
    const soldier = byId.get(step.soldierId);
    if (soldier !== undefined) applyStep(workshop, soldier, step);
  }
}
