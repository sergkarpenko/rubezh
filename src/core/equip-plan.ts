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
 * бота кроком балансу не має мовчки міняти кнопку гравця. Різниться один рядок: штурмовикові в таблиці бота — «Грім» (#1384),
 * тут — «Гейзер» (ADR-0362 п. 6), а «Грім», що лишився, йому дає режим `better` (ADR-0374 п. 8). Решту рівності тримає тест.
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

/** Крок плану — одна дія ядра над бійцем: видача зі складу (`off` — зняти на склад: режим `replace` і скасування). */
export interface EquipStep {
  soldierId: string;
  id: Exclude<ItemId, FighterItemId>;
  mod?: WeaponModId; // зброя з модулем зі складу — одна видача
  off?: true;
  // ADR-0374 п. 10: зброя, якої до плану на складі немає (її звільнить заміна в іншого бійця), і модуль на неї — поза
  // часткою бійця (`equipShare`)
  freed?: true;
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
  // Режим кнопки «видає й міняє на краще» (ADR-0374 п. 7–8): «Грім», що лишився, — штурмовикам, копія з модулем — замість
  // голої. З `replace` не поєднується: то інше правило, ботове.
  better?: boolean;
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

// ADR-0374 п. 7–8: що штурмовикові міняють на «Грім» (`undefined` — «Гарт»). За виміром бота це єдина заміна однієї зброї
// «Кузні» іншою, що дала користь, тож таблиця ролей тут не міра: нова пара — лише після переміру.
const LAUNCHER_BEATS: readonly (ForgeWeaponId | undefined)[] = [undefined, 'shotgun', 'jet'];

// Чернетка плану: копії складу, виданого й бійців, на яких кроки одразу й виконуються, — кожен наступний бачить решту складу.
interface Draft extends EquipPlanOptions {
  party: EquipParty;
  workshop: WorkshopState;
  soldiers: readonly Unit[];
  first: readonly Unit[]; // перші `squad` бійців
  steps: EquipStep[];
  given: Map<string, EquipStep>; // боєць → зброя, яку він тримає з цього плану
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
    given: new Map(),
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

// Чи всі копії цієї зброї, що лежали на складі до плану, вже в руках бійців: тоді ще одна — звільнена заміною.
function onlyFreed(d: Draft, id: ForgeWeaponId, mod: WeaponModId | undefined): boolean {
  const taken = [...d.given.values()].filter((x) => x.id === id && x.mod === mod).length;
  return taken >= stockOf(d.party.workshop, id, mod);
}

// Копія зброї зі складу: спершу з модулем за таблицею, далі без модуля (`bare`), далі з іншим модулем (лише кнопка).
function takeWeapon(d: Draft, soldier: Unit, id: ForgeWeaponId, bare = true): boolean {
  const mods = [botWeaponMod(d.rule, id), undefined, ...(d.rule.extraMods ?? [])].filter((mod) => bare || mod !== undefined);
  const at = mods.findIndex((mod) => stockOf(d.workshop, id, mod) > 0);
  if (at < 0) return false;
  addStep(d, soldier, { id, mod: mods[at], ...(onlyFreed(d, id, mods[at]) ? { freed: true as const } : {}) });
  d.given.set(soldier.id, d.steps[d.steps.length - 1]);
  return true;
}

function planWeapon(d: Draft, soldier: Unit): void {
  const want = botWeapon(d.party, soldier, d.rule.weaponRoles);
  const held = worn(d, soldier)?.weapon;
  if (want === null || held === want || (held !== undefined && !d.replace)) return;
  takeWeapon(d, soldier, want);
}

// ADR-0374 п. 8, другий прохід: «Грім», що лишився після порожніх слотів усіх, — штурмовикові; «Гарт» без «Грому» бере
// зброю за таблицею, яку звільнили заміни перед ним.
function planLauncher(d: Draft, soldier: Unit): void {
  const swap = botRole(d.party, soldier) === 'assault' && LAUNCHER_BEATS.includes(worn(d, soldier)?.weapon);
  if (!swap || !takeWeapon(d, soldier, 'launcher')) planWeapon(d, soldier);
}

// ADR-0374 п. 7: та сама зброя з модулем замість голої — після окремих модулів, тож лише коли жоден із них не став.
function planModdedCopy(d: Draft, soldier: Unit): void {
  const eq = worn(d, soldier);
  if (eq?.weapon !== undefined && eq.mod === undefined) takeWeapon(d, soldier, eq.weapon, false);
}

// Модуль — на зброю «Кузні» без модуля: перший зі складу з тих, що назве `pick` для цієї зброї.
function planMod(d: Draft, soldier: Unit, pick: (weapon: ForgeWeaponId) => (WeaponModId | undefined)[]): void {
  const eq = worn(d, soldier);
  if (eq?.weapon === undefined || eq.mod !== undefined) return;
  const id = pick(eq.weapon).find((mod) => mod !== undefined && inStock(d, mod));
  if (id !== undefined) addStep(d, soldier, { id, ...(d.given.get(soldier.id)?.freed ? { freed: true as const } : {}) });
}

function planWeapons(d: Draft): void {
  for (const s of d.soldiers) planWeapon(d, s);
  if (d.better) for (const s of d.soldiers) planLauncher(d, s);
  for (const s of d.soldiers) planMod(d, s, (weapon) => [botWeaponMod(d.rule, weapon)]);
  for (const s of d.soldiers) planMod(d, s, (weapon) => (d.rule.extraMods ?? []).filter((mod) => moduleFits(weapon, mod)));
  if (d.better) for (const s of d.soldiers) planModdedCopy(d, s);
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
 * Частка бійця — кроки плану, які він може виконати сам, без замін в інших (ADR-0374 п. 10): її виконує кнопка бійця, за нею ж
 * позначки на його картці. Зброя — остання копія, яку план бере йому зі складу, без проміжних: проміжну план міг віддати
 * іншому. У плані без замін це всі кроки бійця.
 */
export function equipShare(steps: readonly EquipStep[], soldierId: string): EquipStep[] {
  const own = steps.filter((x) => x.soldierId === soldierId && !x.freed);
  const weapon = own.filter((x) => isForgeWeapon(x.id)).pop();
  return own.filter((x) => x === weapon || !isForgeWeapon(x.id));
}

/**
 * Скільки речей дістануть бійці від плану (ADR-0374 п. 11): підсумок, а не кроки — зброя бійця одна, хоч би скільки разів
 * план її міняв; окремий модуль і кожна інша річ — ще по одній. Для плану кнопки: у ньому немає `off`.
 */
export function equipCount(steps: readonly EquipStep[]): number {
  return new Set(steps.map((x) => x.soldierId + ':' + (isForgeWeapon(x.id) ? 'weapon' : x.id))).size;
}

// Крок, що скасує `step`: знята зброя вертається тією самою копією, з модулем; решта — зняти видане чи видати зняте.
function undoStep(workshop: WorkshopState, step: EquipStep): EquipStep {
  const { soldierId, id, off } = step;
  const eq = equipmentOf(workshop, soldierId);
  if (isForgeWeapon(id) && eq?.weapon !== undefined) return { soldierId, id: eq.weapon, mod: eq.mod };
  return off ? { soldierId, id } : { soldierId, id, off: true };
}

/**
 * Виконати план чинними діями ядра по одній, у його порядку. Кроки бійців, яких немає в `soldiers`, пропускаються; самій
 * кнопці бійця давати його частку (`equipShare`), а не план загону: у плані із замінами річ одному звільняє заміна в іншого.
 * Склад, що змінився після плану, — відмова ядра посеред видачі, тож план рахувати перед самим виконанням.
 *
 * Повертає план «Повернути» (ADR-0374 п. 12): виконаний одразу так само, він відновлює спорядження, склад і показники бійців.
 */
export function applyEquipPlan(workshop: WorkshopState, soldiers: readonly Unit[], steps: readonly EquipStep[]): EquipStep[] {
  const byId = new Map(soldiers.map((s) => [s.id, s]));
  const undo: EquipStep[] = [];
  for (const step of steps) {
    const soldier = byId.get(step.soldierId);
    if (soldier === undefined) continue;
    undo.unshift(undoStep(workshop, step));
    applyStep(workshop, soldier, step);
  }
  return undo;
}
