// src/core/workshop.ts
// П11.3 (Фаза 11): ядро «Цех і склад» (ADR-0058).
// ADR-0002: чисте ядро без DOM/Canvas. ADR-0003: жодного RNG — цех
// детермінований (черга фіксованого порядку, тики без випадковості).
// Патерн ізоляції шарів (як research.ts): geo.ts не знає про цех;
// workshopTick не підписаний на геосцену — 1 виклик = 1 тік геосцени
// (викликає шар застосунку у partyTick після researchTick), geo.rng
// не витягується — траєкторія геосцени з цехом і без нього байт-у-байт
// однакова.
// Виробництво — черга (ADR-0058): одне активне замовлення (перше в черзі),
// нові стають у кінець черги; оплата при замовленні (spend, у мінус
// неможливо); час виготовлення — тики геосцени; готовий предмет → склад
// (лічильники на Party). Замовлення вимагає завершеного проєкту науки —
// каталог цеху = предметні проєкти каталогу досліджень (дослідження
// відкриває виробництво; «Розширення лабораторії» слот відкриває,
// а предмета не виробляє).
// Множники пресетів (ADR-0033/0058) діють лише на коштовність (ціну);
// тики виготовлення — без множників. Числа балансу — КАНДИДАТИ, тунінг
// probe-симуляціями П11.8 (патерн П10.4), затверджує власник.

import { entryOf } from './lookup';
import { spend, type EconomyState } from './economy';
import { type DifficultyPreset, DEFAULT_PRESET, forgePrice, sciencePrice } from './campaign';
import {
  missingTrophies,
  spendTrophies,
  type KeyProjectId,
  type SquadProjectId,
  type ProjectId,
  type ResearchState,
  type TrophyCost,
} from './research';
import { HIT_CHANCE_CAP, type Unit, type UnitItems } from './combat';
import { addFighter, baseWhere, fighterById, MAX_FIGHTERS, type InterceptState } from './intercept';
import type { GeoState } from './geo';
import type { RegionId, Regions } from './regions';
import {
  isForgeWeapon,
  isWeaponMod,
  moduleFits,
  weaponWith,
  WEAPONS,
  WEAPON_MOD_NAMES,
  type ForgeWeaponId,
  type WeaponModId,
  type WeaponId,
} from './weapons';
import { bestLevel, scientistLevel } from './research';
import { alchemyLevel, brewLines, brewTicks, forgeTicks, type BasePlan } from './base';

// Предмети «Кузні» — завершені протоколи науки, крім «Розширення лабораторії».
// П12.6 (ADR-0064): ключі англійські (стабільні, збігаються з ProjectId),
// відображувані назви — поле name каталогу.
// п18.2 (ADR-0153 п. 10–11): ключові протоколи предмета не виробляють; «Пробивний
// заряд» має власний id і протокол, що його відкриває (`unlockedBy`).
// п29.8 (ADR-0242): модулі до зброї (WeaponModId) — вироби «Кузні» за протоколом «Збройові модулі».
// п29.9 (ADR-0243): «Легка броня» — виріб за протоколом броні (`unlockedBy: 'armor'`); ключ `armor` — «Важка броня»
// (колишня «Композитна»), «Глушник» — виріб за своїм протоколом `jammer`, «Димова шашка» — рецепт казана.
export type ItemId =
  | Exclude<ProjectId, 'lab-extension' | KeyProjectId | SquadProjectId | 'weapon-mods'>
  | 'breach-charge'
  | 'light-armor'
  | BrewItemId
  | WeaponModId;

// п22.5 (ADR-0182 п. 13; ADR-0187): витратники алхіміка — варить «Казан алхіміка», не «Кузня».
// п22.7 (ADR-0189, рішення власника «А. «Еліксир чемпіона»»): третій рецепт — «Стимулятор» і «Щит» в одному.
// п29.9 (ADR-0243, рішення власника «Шашка — казан, глушник — Кузня»): «Димова шашка» — четвертий рецепт.
// BREW_IDS — базові рецепти (без шашки); ALL_BREW_IDS — усі рецепти ядра (панелі з п29.10; бот кампанії — і шашку, п29.11).
export type BrewItemId = 'stim' | 'shield' | 'elixir' | 'smoke';
export const BREW_IDS: readonly BrewItemId[] = ['stim', 'shield', 'elixir'];
export const ALL_BREW_IDS: readonly BrewItemId[] = [...BREW_IDS, 'smoke'];
export function isBrewItem(id: string): id is BrewItemId {
  return (ALL_BREW_IDS as readonly string[]).includes(id);
}
// Рівень найкращого алхіміка в штаті, з якого рецепт доступний (рішення власника «А. Свій ефект + очко»).
export const BREW_LEVEL: Record<BrewItemId, number> = { stim: 1, shield: 2, elixir: 3, smoke: 1 };
export const FAST_BREW_LEVEL = 3; // алхімік рівня 3 варить удвічі швидше
export const CAULDRON_DOUBLE_LEVEL = 2; // «Казан алхіміка» II — дві порції за раз

export interface WorkshopItemDef {
  name: string; // відображувана назва предмета (ADR-0064 — мапа перейменувань)
  cost: number; // кредити за замовлення (кандидат, П11.8)
  ticks: number; // тики геосцени на виготовлення (кандидат, П11.8)
  unlockedBy?: ProjectId; // п18.2: протокол, що відкриває предмет (відсутній — протокол з тим самим id)
  trophies?: TrophyCost; // п18.2: трофеї, що списуються при замовленні разом із кредитами
  brewed?: boolean; // п22.5: варить «Казан алхіміка» (brewItem), «Кузня» не замовляє
}

// Каталог «Кузні» (ADR-0058): формат кредити / тики.
export const WORKSHOP_CATALOG: Record<ItemId, WorkshopItemDef> = {
  medkit: { name: 'Регенеративний гель', cost: 40, ticks: 12 },
  grenade: { name: 'Імпульсна граната', cost: 60, ticks: 16 },
  optics: { name: 'Кібернетичне око', cost: 50, ticks: 20 },
  // п29.9 (ADR-0243, рішення власника «Як в ADR»): «Композитна броня» стає важкою (ключ і склад — ті самі);
  // протокол броні відкриває й легку. Числа — probe п29.11 без змін (ADR-0245).
  armor: { name: 'Важка броня', cost: 60, ticks: 24 },
  'light-armor': { name: 'Легка броня', cost: 50, ticks: 20, unlockedBy: 'armor' },
  'gun-module': { name: 'Гарматний модуль перехоплювача', cost: 80, ticks: 32 },
  // п18.2 (ADR-0153 п. 11, ADR-0154; числа — перемір п18.6 без змін, ADR-0158)
  'breach-charge': { name: 'Пробивний заряд', cost: 50, ticks: 16, unlockedBy: 'rift-anatomy', trophies: { hound: 1 } },
  // п20.4 (ADR-0165 п. 6, 12; ADR-0168): зброя — виріб «Кузні» за своїм протоколом; не витратник
  shotgun: { name: WEAPONS.shotgun.name, cost: 60, ticks: 16 },
  sniper: { name: WEAPONS.sniper.name, cost: 70, ticks: 20 },
  mg: { name: WEAPONS.mg.name, cost: 80, ticks: 24 },
  // п29.8 (ADR-0242; рішення власника «Свій протокол кожній»; числа — probe п29.11 без змін, ADR-0245)
  launcher: { name: WEAPONS.launcher.name, cost: 90, ticks: 24 },
  jet: { name: WEAPONS.jet.name, cost: 70, ticks: 20 },
  scope: { name: WEAPON_MOD_NAMES.scope, cost: 40, ticks: 16, unlockedBy: 'weapon-mods' },
  mag: { name: WEAPON_MOD_NAMES.mag, cost: 40, ticks: 16, unlockedBy: 'weapon-mods' },
  'long-barrel': { name: WEAPON_MOD_NAMES['long-barrel'], cost: 40, ticks: 16, unlockedBy: 'weapon-mods' },
  // п29.9 (ADR-0243, рішення власника «Свій протокол глушнику»): виріб «Кузні» за протоколом `jammer`
  jammer: { name: 'Глушник', cost: 50, ticks: 16 },
  // п22.5 (рішення власника «А. Дія + пасивний щит»; числа — кандидати, probe п22.8)
  stim: { name: 'Стимулятор', cost: 30, ticks: 12, trophies: { demon: 1 }, brewed: true },
  shield: { name: 'Щит', cost: 40, ticks: 16, trophies: { hound: 1 }, brewed: true },
  // п22.7 (рішення власника «А. «Еліксир чемпіона»»: 1 трофей «чемпіон» + 60 кр., алхімік рівня 3; числа — probe п22.8)
  elixir: { name: 'Еліксир чемпіона', cost: 60, ticks: 16, trophies: { champion: 1 }, brewed: true },
  // п29.9 (ADR-0243): «Димова шашка» — 30 кр. + трофей демона, алхімік рівня 1 (як «Стимулятор»); probe п29.11 — без змін (ADR-0245)
  smoke: { name: 'Димова шашка', cost: 30, ticks: 12, trophies: { demon: 1 }, brewed: true },
};

// Предмети, які показують панелі «Кузні» і порада «Наступний крок». п18.2: «Пробивний
// заряд» — у каталозі, але в панелях до UI п18.5 не показується (рішення власника, ADR-0154).
// п20.4: без зброї «Кузні» (тип — щоб бот, «Наступний крок» і скрипти не потребували гілок зброї)
export const ITEM_IDS: Exclude<ItemId, ForgeWeaponId | WeaponModId>[] = ['medkit', 'grenade', 'optics', 'armor', 'gun-module'];

// п18.2: чи відкрито виробництво предмета (завершено протокол unlockedBy або протокол з тим самим id).
export function itemUnlocked(research: Pick<ResearchState, 'completed'>, id: ItemId): boolean {
  return research.completed.includes(WORKSHOP_CATALOG[id].unlockedBy ?? (id as ProjectId));
}

// п18.2: предмет за ключем запису екіпірування (ключ «charge» — «Пробивний заряд»).
export function equipKeyItem(k: ItemSlot): SoldierItemId {
  return k === 'charge' ? 'breach-charge' : k === 'light' ? 'light-armor' : k;
}

// Відображувана назва предмета за ключем (журнал, панелі, throw-тексти;
// невідомий ключ — як є).
export function itemName(id: ItemId): string {
  const def = entryOf(WORKSHOP_CATALOG, id); // п53.3: ключ поза типом (сейв, тест) — назва як є
  return def?.name ?? id;
}

// п19.3: назва замовлення черги «Кузні» (перехоплювач — не предмет каталогу).
export function orderName(o: Pick<WorkshopOrder, 'id'>): string {
  return o.id === 'interceptor' ? 'Перехоплювач' : itemName(o.id);
}

// Предмети, що екіпіруються на оперативника ростеру (ADR-0058). Гарматний
// модуль — озброєння перехоплювача, на оперативникові він не носиться
// (встановлення — intercept). п20.4: зброя — окремий слот (`SoldierEquipment.weapon`, equipWeapon).
export type SoldierItemId = Exclude<ItemId, 'gun-module' | ForgeWeaponId | WeaponModId>;

// п19.3 (ADR-0159 п. 13, ADR-0161): перехоплювач — замовлення в черзі «Кузні» поруч із предметами
// (одне активне); ціна — 200 × множник науки пресета (sciencePrice), виготовлення — 48 тіків (1 доба);
// після виготовлення — в ангар обраного регіону, не на склад. Дослідження не потрібне.
export const INTERCEPTOR_COST = 200;
export const INTERCEPTOR_TICKS = 48;

// п29.9 (ADR-0243; рішення власника «Як в ADR»; змінює ADR-0058 — «Композитна броня» +2 maxHp): броня двох видів,
// боєць носить одну. Легка — +1 maxHp і +2 maxAp; важка — броня 1 (мінус від кожного влучання, як у ворогів;
// з «Панцирем» сержанта — 2) і −2 maxAp. Числа — probe п29.11 без змін (ADR-0245): бот кампанії бере легку.
export const LIGHT_ARMOR_HP_BONUS = 1;
export const LIGHT_ARMOR_AP_BONUS = 2;
export const HEAVY_ARMOR = 1;
export const HEAVY_ARMOR_AP_PENALTY = 2;
// До п29.9 «Композитна броня» додавала бійцеві +2 maxHp (міграція сейву — migrateCompositeArmor)
export const COMPOSITE_HP_BONUS = 2;
export const OPTICS_ACCURACY_BONUS = 0.05; // «Кібернетичне око»: +0.05 точності (кап 0.95, ADR-0004)

export type WorkshopEvent =
  | { type: 'order'; id: ItemId; ticks: number } // замовлення оплачено і поставлено в чергу
  | { type: 'produced'; id: ItemId } // предмет готовий → склад
  // п29.8: mod — модуль на зброї, що йде зі складу (з солдата) разом із нею
  | { type: 'equip'; soldierId: string; id: SoldierItemId | ForgeWeaponId; mod?: WeaponModId } // предмет (п20.4: і зброя) зі складу на солдата
  | { type: 'unequip'; soldierId: string; id: SoldierItemId | ForgeWeaponId; mod?: WeaponModId } // предмет (зброя) з солдата назад на склад
  | { type: 'equipment_lost'; soldierId: string; items: ItemSlot[] } // витратники загиблого зникли (до Т.28 — усі предмети)
  // броня, око (п20.4: і зброя; п29.8: з модулем; п29.9: і легка броня) загиблого — на склад (ADR-0091)
  | { type: 'equipment_returned'; soldierId: string; items: ('armor' | 'light-armor' | 'optics' | ForgeWeaponId)[]; mod?: WeaponModId }
  // п29.8: модуль зі складу на зброю солдата (без soldierId — на зброю на складі) і назад
  | { type: 'mod_fit'; soldierId?: string; weapon: ForgeWeaponId; id: WeaponModId }
  | { type: 'mod_remove'; soldierId?: string; weapon: ForgeWeaponId; id: WeaponModId }
  | { type: 'gun_module_installed'; fighter?: number } // модуль зі складу на винищувач (п19.3: id — коли їх ≥ 2)
  | { type: 'gun_module_removed'; fighter?: number } // модуль з винищувача назад на склад
  | { type: 'interceptor_order'; region: RegionId; ticks: number } // п19.3: перехоплювач замовлено
  | { type: 'interceptor_produced'; fighter: number; region: RegionId } // п19.3: перехоплювач — в ангарі
  // п18.4: половина складу — у програному штурмі бази; п29.8: і половина зброї з модулем (`modded`, лише за наявності)
  | {
      type: 'store_lost';
      lost: Partial<Record<ItemId, number>>;
      modded?: Partial<Record<ForgeWeaponId, Partial<Record<WeaponModId, number>>>>;
    }
  | { type: 'brew'; id: BrewItemId; ticks: number; count: number } // п22.5: казан алхіміка — варіння почато
  | { type: 'brewed'; id: BrewItemId; count: number }; // п22.5: зварено → склад

export interface WorkshopOrder {
  id: ItemId | 'interceptor'; // п19.3: 'interceptor' — перехоплювач (region — ангар призначення)
  ticksLeft: number; // тики геосцени до готовності
  region?: RegionId; // п19.3: лише для 'interceptor'
  count?: number; // п22.5: порцій варіння казана (без поля — 1)
}

// Екіпірування солдата ростеру (ADR-0058): броня і оптика — постійні
// покращення (по одному кожного типу), аптечка і граната — витратні
// (по одній на місію, списуються при використанні — П11.4). Поле true =
// предмет при солдатові. Екіпірування/зняття — лише на геосцені
// (панель під час бою недоступна — П11.6; ядро стану бою не знає).
export interface SoldierEquipment {
  armor: boolean; // «Важка броня» (п29.9; до п29.9 — «Композитна броня», міграція — migrateCompositeArmor)
  optics: boolean; // «Кібернетичне око»
  medkit: boolean; // «Регенеративний гель»
  grenade: boolean; // «Імпульсна граната»
  charge?: boolean; // п18.2: «Пробивний заряд» (витратник; поле лише за наявності — сейви без нього байт-у-байт)
  stim?: boolean; // п22.5: «Стимулятор» (витратник; поле лише за наявності)
  shield?: boolean; // п22.5: «Щит» (витратник; поле лише за наявності)
  elixir?: boolean; // п22.7: «Еліксир чемпіона» — у бою «Стимулятор» і «Щит» разом (поле лише за наявності)
  // п29.9 (ADR-0243): «Легка броня» (не разом із важкою), «Димова шашка» і «Глушник» (витратники, свій слот кожному);
  // поля — лише за наявності (сейв без них — як до п29.9)
  light?: boolean;
  smoke?: boolean;
  jammer?: boolean;
  // п20.4 (ADR-0165 п. 13, ADR-0168): зброя з «Кузні»; без поля — «Гарт» (у кожного, на складі не рахується)
  weapon?: ForgeWeaponId;
  mod?: WeaponModId; // п29.8 (ADR-0242): модуль на зброї з «Кузні» (лише разом із `weapon`; поле — лише за наявності)
}

// п20.4: слоти предметів (прапорці) — без слоту зброї.
export type ItemSlot = Exclude<keyof SoldierEquipment, 'weapon' | 'mod'>;

function emptyEquipment(): SoldierEquipment {
  return { armor: false, optics: false, medkit: false, grenade: false };
}

export interface WorkshopState {
  queue: WorkshopOrder[]; // черга виробництва: перше — активне замовлення
  store: Record<ItemId, number>; // склад: лічильники готових предметів
  equipped: Record<string, SoldierEquipment>; // id оперативника → екіпірування
  log: WorkshopEvent[]; // події «Кузні» для журналу (П11.6)
  brew: WorkshopOrder[]; // п22.5: черга «Казана алхіміка» (перше — активне), окрема від «Кузні»
  // п29.8 (ADR-0242): зброя з модулем на складі — лічильник за зброєю й модулем (у `store` — лише зброя без модуля);
  // без поля — такої немає (сейв без модулів — як до п29.8)
  modded?: Partial<Record<ForgeWeaponId, Partial<Record<WeaponModId, number>>>>;
}

// Порожній склад: усі предмети каталогу з нульовими лічильниками (мерж у сейві
// лишає валідні ключі майбутніх предметів).
export function emptyStore(): Record<ItemId, number> {
  return {
    medkit: 0,
    grenade: 0,
    optics: 0,
    armor: 0,
    'gun-module': 0,
    'breach-charge': 0,
    shotgun: 0,
    sniper: 0,
    mg: 0,
    launcher: 0,
    jet: 0,
    scope: 0,
    mag: 0,
    'long-barrel': 0,
    stim: 0,
    shield: 0,
    elixir: 0,
    'light-armor': 0,
    jammer: 0,
    smoke: 0,
  };
}

export function createWorkshop(): WorkshopState {
  return { queue: [], store: emptyStore(), equipped: {}, log: [], brew: [] };
}

// Замовлення предмета в «Кузні» (ADR-0058): оплата кредитами ОДРУЧ при
// замовленні (недостатньо кредитів → помилка, черга не змінюється),
// предмет ставиться в кінець черги. Вимоги: предмет відомий, протокол
// завершений (дослідження відкриває виробництво). Порушення → throw
// з українським текстом, стан не змінюється. Множник пресету — лише
// на ціну; тики без множників (ADR-0033/0058).
// п22.5 (ADR-0187): тики — з «Паровим котлом» і механіком (forgeTicks, base.ts).
export function orderItem(
  econ: EconomyState,
  workshop: WorkshopState,
  research: ResearchState,
  id: ItemId,
  preset: DifficultyPreset = DEFAULT_PRESET,
  plan?: BasePlan, // п25.2 (ADR-0208): «Котельні» і сусідство з «Кузнею»
  regions?: Regions // п23.2 (ADR-0193): бонуси «Порт» (ціна) і «Промзона» (тіки)
): WorkshopOrder {
  const def = entryOf(WORKSHOP_CATALOG, id); // п53.3: ключ поза типом — throw з назвою, не падіння
  if (!def) throw new Error('Невідомий предмет: ' + id);
  if (def.brewed) throw new Error('«' + def.name + '» варить «Алхімічна», а не «Кузня»');
  if (!itemUnlocked(research, id)) {
    throw new Error('Предмет ще не досліджено: ' + itemName(id));
  }
  // п18.2 (EARS 3): трофеї — перевірка до оплати, списання разом із кредитами
  const lack = missingTrophies(research.trophies, def.trophies);
  if (lack !== undefined) throw new Error(lack);
  spend(econ, forgePrice(def.cost, preset, regions));
  spendTrophies(research.trophies, def.trophies);
  const ticks = forgeTicks(def.ticks, research, plan, regions);
  const order: WorkshopOrder = { id, ticksLeft: ticks };
  workshop.queue.push(order);
  workshop.log.push({ type: 'order', id, ticks });
  return order;
}

// п22.5 (ADR-0182 п. 13; ADR-0187): варіння витратника в «Казані алхіміка» — потрібні казан і
// алхімік рівня BREW_LEVEL у штаті; оплата кредитами й трофеями одразу; окрема черга (одне
// активне варіння). Алхімік рівня 3 — удвічі менше тиків (вгору), казан II — дві порції.
// Порушення → throw з українським текстом, стан не змінюється.
export function brewItem(
  econ: EconomyState,
  workshop: WorkshopState,
  research: ResearchState,
  plan: BasePlan, // п25.2 (ADR-0208): «Алхімічна» замість модуля «Казан алхіміка»
  id: BrewItemId,
  preset: DifficultyPreset = DEFAULT_PRESET
): WorkshopOrder {
  if (!isBrewItem(id)) throw new Error('Невідомий рецепт казана: ' + String(id));
  const def = WORKSHOP_CATALOG[id];
  if (alchemyLevel(plan) < 1) throw new Error('Немає приміщення «Алхімічна»');
  const level = bestLevel(research, 'alchemist');
  if (level === 0) throw new Error('Немає алхіміка в штаті');
  if (level < BREW_LEVEL[id]) throw new Error('«' + def.name + '» варить алхімік рівня ' + BREW_LEVEL[id]);
  const lack = missingTrophies(research.trophies, def.trophies);
  if (lack !== undefined) throw new Error(lack);
  spend(econ, sciencePrice(def.cost, preset));
  spendTrophies(research.trophies, def.trophies);
  // п25.2: сусідство «Алхімічної» з «Лабораторією» — ще × 0,75 після алхіміка рівня 3, вгору
  const ticks = brewTicks(level >= FAST_BREW_LEVEL ? Math.ceil(def.ticks / 2) : def.ticks, plan);
  const count = alchemyLevel(plan) >= CAULDRON_DOUBLE_LEVEL ? 2 : 1;
  const order: WorkshopOrder = { id, ticksLeft: ticks, ...(count > 1 ? { count } : {}) };
  workshop.brew.push(order);
  workshop.log.push({ type: 'brew', id, ticks, count });
  return order;
}

// п22.5: чи може штат зварити рецепт (для панелей і бота; джерело правди — brewItem).
export function canBrew(research: Pick<ResearchState, 'scientists'>, plan: BasePlan, id: BrewItemId): boolean {
  return alchemyLevel(plan) >= 1 && research.scientists.some((s) => s.spec === 'alchemist' && scientistLevel(s) >= BREW_LEVEL[id]);
}

// п19.3 (ADR-0161): перехоплювачів разом із замовленими в «Кузні» — не більше MAX_FIGHTERS.
export function interceptorCount(workshop: WorkshopState, intercept: InterceptState): number {
  return intercept.fighters.length + workshop.queue.filter((o) => o.id === 'interceptor').length;
}

// п19.3 (ADR-0159 п. 4, 13): замовлення перехоплювача в ангар регіону region — оплата одразу
// (sciencePrice, у мінус неможливо), у кінець черги; регіон — будь-який, і той, що вийшов
// (рішення власника «А. Кілька в одному»). Порушення → throw, стан не змінюється.
export function orderInterceptor(
  econ: EconomyState,
  workshop: WorkshopState,
  intercept: InterceptState,
  region: RegionId,
  preset: DifficultyPreset = DEFAULT_PRESET,
  research?: Pick<ResearchState, 'scientists'>, // п22.5: механік і котел — і для перехоплювача
  plan?: BasePlan, // п25.2: «Котельні» — і для перехоплювача
  regions?: Regions // п23.2 (ADR-0193): бонуси «Порт» і «Промзона» — і для перехоплювача
): WorkshopOrder {
  if (interceptorCount(workshop, intercept) >= MAX_FIGHTERS) {
    throw new Error('Перехоплювачів уже ' + MAX_FIGHTERS + ' разом із замовленими: більше не буває');
  }
  spend(econ, forgePrice(INTERCEPTOR_COST, preset, regions));
  const ticks = forgeTicks(INTERCEPTOR_TICKS, research, plan, regions);
  const order: WorkshopOrder = { id: 'interceptor', ticksLeft: ticks, region };
  workshop.queue.push(order);
  workshop.log.push({ type: 'interceptor_order', region, ticks });
  return order;
}

// Тік цеху разом із геосценою (прецедент repairTick): 1 виклик = 1 тік
// геосцени. Активне замовлення (перше в черзі) добирає тик; нуль →
// предмет на склад, наступне замовлення стає активним з наступного
// тіку. Без замовлень — no-op. Детермінізм: порядок фіксований, жодного RNG.
// п19.3: готовий перехоплювач — в ангар регіону замовлення (потрібні intercept і geo; без
// замовлень перехоплювача виклик без них — як до п19.3).
// п25.2 (ADR-0208): plan — черги варіння «Алхімічних» (brewLines); без плану — одна, як до п25.2.
export function workshopTick(workshop: WorkshopState, intercept?: InterceptState, geo?: GeoState, plan?: BasePlan): void {
  brewTick(workshop, brewLines(plan));
  const active = workshop.queue.at(0);
  if (!active) return;
  // аудит PR #522: перевірка до зміни стану — помилка не губить замовлення
  if (active.ticksLeft <= 1 && active.id === 'interceptor') {
    if (!intercept || !geo) throw new Error('workshopTick: для перехоплювача потрібні стан перехоплення і геосцена');
    if (intercept.fighters.length >= MAX_FIGHTERS) throw new Error('Перехоплювачів уже ' + MAX_FIGHTERS + ': більше не буває');
  }
  active.ticksLeft -= 1;
  if (active.ticksLeft <= 0) {
    if (active.id === 'interceptor') {
      workshop.queue.shift();
      const f = addFighter(intercept!, geo!, active.region!);
      workshop.log.push({ type: 'interceptor_produced', fighter: f.id, region: f.region });
      return;
    }
    workshop.queue.shift();
    workshop.store[active.id] += 1;
    workshop.log.push({ type: 'produced', id: active.id });
  }
}

// п22.5: тік казана — той самий виклик, що й «Кузня»; окрема черга не чекає на «Кузню».
// п25.2: перші lines замовлень черги варяться разом (кожна друга «Алхімічна» — ще одна черга).
function brewTick(workshop: WorkshopState, lines: number): void {
  const active = workshop.brew.slice(0, lines);
  for (const o of active) o.ticksLeft -= 1;
  for (const o of active) {
    if (o.ticksLeft > 0) continue;
    workshop.brew.splice(workshop.brew.indexOf(o), 1);
    const id = o.id as BrewItemId;
    const count = o.count ?? 1;
    workshop.store[id] += count;
    workshop.log.push({ type: 'brewed', id, count });
  }
}

// Екіпірування оперативника предметом зі складу (ADR-0058): списує лічильник
// складу, ставить предмет на оперативника. Броня/оптика — постійні покращення
// (по одному кожного типу; п29.9 — броня одна: легка чи важка, `armorBonus`),
// оптика +0.05 точності з капом 0.95
// (ADR-0004). Гель/граната — витратні, по одній на місію: оперативник несе
// не більше однієї кожної (ADR-0058). Порушення → throw з українським
// текстом, стан не змінюється. Гарматний модуль на оперативникові не носиться.
export function equipItem(workshop: WorkshopState, soldier: Unit, id: ItemId): void {
  if (id === 'gun-module') {
    throw new Error('Гарматний модуль перехоплювача — озброєння перехоплювача, на оперативникові не носиться');
  }
  if (isForgeWeapon(id)) return equipWeapon(workshop, soldier, id); // п20.4: зброя — свій слот
  if (isWeaponMod(id)) return fitWeaponMod(workshop, soldier, id); // п29.8: модуль — на зброю солдата
  const soldierId = SoldierItemIdOf(id);
  if (workshop.store[id] <= 0) {
    throw new Error('Предмета немає на складі: ' + itemName(id));
  }
  const eq = equipmentOrEmpty(workshop, soldier.id);
  if (eq[soldierId]) {
    throw new Error('Предмет уже при оперативникові: ' + itemName(id));
  }
  // п22.7 (ADR-0189): еліксир уже містить стимулятор і щит — разом з ними не видається
  if ((soldierId === 'elixir' && (eq.stim || eq.shield)) || ((soldierId === 'stim' || soldierId === 'shield') && eq.elixir))
    throw new Error('«Еліксир чемпіона» вже містить «Стимулятор» і «Щит» — разом їх не видати');
  // п29.9 (ADR-0243): боєць носить одну броню — легку або важку
  if ((soldierId === 'armor' && eq.light) || (soldierId === 'light' && eq.armor))
    throw new Error('Оперативник уже в броні: ' + itemName(eq.armor ? 'armor' : 'light-armor'));
  eq[soldierId] = true;
  workshop.store[id] -= 1;
  if (soldierId === 'armor' || soldierId === 'light') armorBonus(soldier, soldierId, 1);
  if (soldierId === 'optics') {
    soldier.firingAccuracy = Math.min(HIT_CHANCE_CAP, soldier.firingAccuracy + OPTICS_ACCURACY_BONUS);
  }
  workshop.equipped[soldier.id] = eq;
  workshop.log.push({ type: 'equip', soldierId: soldier.id, id });
}

// Зняття предмета з оперативника назад на склад (ADR-0058: екіпірування/
// зняття — лише на геосцені): повертає лічильник складу, прибирає покращення.
// Поранений оперативник при знятті броні не «оздоровлюється»: hp клемується
// новим maxHp. Предмета на оперативникові немає → throw.
export function unequipItem(workshop: WorkshopState, soldier: Unit, id: ItemId): void {
  if (id === 'gun-module') {
    throw new Error('Гарматний модуль перехоплювача — озброєння перехоплювача, на оперативникові не носиться');
  }
  if (isForgeWeapon(id)) {
    // п20.4: зняти зброю — повернути «Гарт»
    if (equipmentOf(workshop, soldier.id)?.weapon !== id) throw new Error('Зброї немає в оперативника: ' + itemName(id));
    return equipWeapon(workshop, soldier, 'rifle');
  }
  if (isWeaponMod(id)) {
    if (equipmentOf(workshop, soldier.id)?.mod !== id) throw new Error('Модуля немає на зброї оперативника: ' + itemName(id));
    return removeWeaponMod(workshop, soldier);
  }
  const soldierId = SoldierItemIdOf(id);
  const eq = equipmentOf(workshop, soldier.id);
  if (!eq || !eq[soldierId]) {
    throw new Error('Предмета немає на оперативникові: ' + itemName(id));
  }
  // п18.2, п22.5, п29.9: поле необов'язкового слоту — лише за наявності (аудит PR #513)
  if (OPTIONAL_SLOTS.includes(soldierId)) delete eq[soldierId];
  else eq[soldierId] = false;
  workshop.store[id] += 1;
  if (soldierId === 'armor' || soldierId === 'light') armorBonus(soldier, soldierId, -1);
  if (soldierId === 'optics') {
    soldier.firingAccuracy -= OPTICS_ACCURACY_BONUS;
  }
  // порожній запис екіпірування не тримаємо (чистий стан у сейві)
  if (isEmptyEquipment(eq)) {
    delete workshop.equipped[soldier.id];
  }
  workshop.log.push({ type: 'unequip', soldierId: soldier.id, id });
}

// п29.9 (ADR-0243): необов'язкові слоти запису екіпірування (поле — лише за наявності предмета)
const OPTIONAL_SLOTS: readonly ItemSlot[] = ['charge', 'stim', 'shield', 'elixir', 'light', 'smoke', 'jammer'];
// п29.9: витратники — зникають із загиблим (equipment_lost), невикористані лишаються після бою
const CONSUMABLE_SLOTS: readonly ItemSlot[] = ['medkit', 'grenade', 'charge', 'stim', 'shield', 'elixir', 'smoke', 'jammer'];

// п29.9 (ADR-0243): прирости броні в записі юніта ростеру (sign 1 — надіти, −1 — зняти). Легка: +maxHp і +maxAp;
// важка: броня (поверх «Панцира» сержанта) і −maxAp. Знята броня не «оздоровлює»: hp — не вище нового maxHp.
function armorBonus(soldier: Unit, slot: 'armor' | 'light', sign: 1 | -1): void {
  if (slot === 'light') {
    soldier.maxHp += sign * LIGHT_ARMOR_HP_BONUS;
    soldier.hp = sign > 0 ? soldier.hp + LIGHT_ARMOR_HP_BONUS : Math.min(soldier.hp, soldier.maxHp);
    soldier.maxAp += sign * LIGHT_ARMOR_AP_BONUS;
    soldier.ap = Math.max(0, soldier.ap + sign * LIGHT_ARMOR_AP_BONUS);
    return;
  }
  const armor = (soldier.armor ?? 0) + sign * HEAVY_ARMOR;
  if (armor > 0) soldier.armor = armor;
  else delete soldier.armor;
  soldier.maxAp -= sign * HEAVY_ARMOR_AP_PENALTY;
  soldier.ap = Math.max(0, soldier.ap - sign * HEAVY_ARMOR_AP_PENALTY);
}

// п29.9 (ADR-0243, рішення власника «Як в ADR»: надіта «Композитна броня» стає важкою): сейв до п29.9 несе бійця
// в «Композитній» з +2 maxHp і без броні від неї. Відрізнити його від бійця у важкій можна за бронею юніта: у важкій
// вона на HEAVY_ARMOR більша за броню «Панцира» (`plating` — гілка «Сержанта» в кар'єрі). Мігрує лише запис, де
// броня юніта дорівнює броні «Панцира»: −2 maxHp (hp — не вище), +броня важкої, −2 maxAp. Склад — той самий ключ.
export function migrateCompositeArmor(workshop: WorkshopState, soldiers: Unit[], plating: (id: string) => number): void {
  for (const s of soldiers) {
    if (!equipmentOf(workshop, s.id)?.armor || (s.armor ?? 0) !== plating(s.id)) continue;
    s.maxHp -= COMPOSITE_HP_BONUS;
    s.hp = Math.min(s.hp, s.maxHp);
    armorBonus(s, 'armor', 1);
  }
}

// п20.4 (ADR-0165 п. 6, 13; ADR-0168): видати оперативникові зброю — «Гарт» (rifle) завжди є,
// решта — зі складу «Кузні». Попередня зброя з «Кузні» повертається на склад; зброя оперативника
// (`Unit.weapon`, яку бере бій і зберігає сейв) — об'єкт каталогу WEAPONS. Та сама зброя — throw,
// стан не змінюється. Події — ті самі `equip` / `unequip`, що в предметів (журнал «Кузні»).
// п29.8 (ADR-0242): mod — узяти зі складу зброю з цим модулем (`modded`); попередня зброя з модулем іде на склад
// разом із ним; `Unit.weapon` — зброя з модулем (`weaponWith`).
export function equipWeapon(workshop: WorkshopState, soldier: Unit, id: WeaponId, mod?: WeaponModId): void {
  if (!Object.prototype.hasOwnProperty.call(WEAPONS, id)) throw new Error('Невідома зброя: ' + id);
  if (mod !== undefined && (id === 'rifle' || !moduleFits(id, mod))) throw new Error('Модуль не ставиться на цю зброю: ' + id);
  const eq = equipmentOrEmpty(workshop, soldier.id);
  const current: WeaponId = eq.weapon ?? 'rifle';
  if (current === id && eq.mod === mod) throw new Error('Ця зброя вже в оперативника: ' + WEAPONS[id].name);
  if (id !== 'rifle' && stockOf(workshop, id, mod) <= 0)
    throw new Error(
      'Зброї немає на складі: ' + WEAPONS[id].name + (mod ? ' з модулем «' + itemName(mod) + '»' : current === id ? ' без модуля' : '')
    );
  if (current !== 'rifle') {
    addStock(workshop, current, eq.mod, 1);
    workshop.log.push({ type: 'unequip', soldierId: soldier.id, id: current, ...(eq.mod ? { mod: eq.mod } : {}) });
  }
  delete eq.mod;
  if (id === 'rifle') delete eq.weapon;
  else {
    addStock(workshop, id, mod, -1);
    eq.weapon = id;
    if (mod) eq.mod = mod;
    workshop.log.push({ type: 'equip', soldierId: soldier.id, id, ...(mod ? { mod } : {}) });
  }
  soldier.weapon = weaponWith(id, mod);
  if (isEmptyEquipment(eq)) delete workshop.equipped[soldier.id];
  else workshop.equipped[soldier.id] = eq;
}

// п29.8: скільки на складі зброї id з модулем mod (без mod — без модуля).
export function stockOf(workshop: WorkshopState, id: ForgeWeaponId, mod?: WeaponModId): number {
  return mod === undefined ? workshop.store[id] : (workshop.modded?.[id]?.[mod] ?? 0);
}

// Лічильник складу зброї з модулем (чи без) ± n; нульові записи `modded` прибираються (чистий сейв).
export function addStock(workshop: WorkshopState, id: ForgeWeaponId, mod: WeaponModId | undefined, n: number): void {
  if (mod === undefined) {
    workshop.store[id] += n;
    return;
  }
  const all = (workshop.modded ??= {});
  const per = (all[id] ??= {});
  const left = (per[mod] ?? 0) + n;
  if (left > 0) per[mod] = left;
  else delete per[mod];
  if (Object.keys(per).length === 0) delete all[id];
  if (Object.keys(all).length === 0) delete workshop.modded;
}

// п29.8 (ADR-0242; ADR-0235 п. 22, EARS 14; рішення власника «Лише «Кузня», знімається»): поставити модуль зі складу на
// зброю з «Кузні» оперативника — один модуль на зброю, модуль має пасувати зброї (`moduleFits`); зброя дістає бонус
// (`weaponWith`). Порушення — throw, стан не змінюється.
export function fitWeaponMod(workshop: WorkshopState, soldier: Unit, mod: WeaponModId): void {
  const eq = equipmentOf(workshop, soldier.id);
  const w = eq?.weapon;
  if (!eq || w === undefined) throw new Error('Модуль ставиться лише на зброю з «Кузні»');
  if (eq.mod !== undefined) throw new Error('На зброї вже модуль: ' + itemName(eq.mod));
  if (!moduleFits(w, mod)) throw new Error('Модуль «' + itemName(mod) + '» не ставиться на «' + WEAPONS[w].name + '»');
  if (workshop.store[mod] <= 0) throw new Error('Модуля немає на складі: ' + itemName(mod));
  workshop.store[mod] -= 1;
  eq.mod = mod;
  soldier.weapon = weaponWith(w, mod);
  workshop.log.push({ type: 'mod_fit', soldierId: soldier.id, weapon: w, id: mod });
}

// п29.8 (ADR-0235 п. 22; аудит PR #617): модуль на зброю, що лежить на складі, — зброя без модуля і модуль зі складу
// стають зброєю з модулем (`modded`); подія — `mod_fit` без оперативника. Порушення — throw, стан не змінюється.
export function fitStockMod(workshop: WorkshopState, weapon: ForgeWeaponId, mod: WeaponModId): void {
  if (!moduleFits(weapon, mod)) throw new Error('Модуль «' + itemName(mod) + '» не ставиться на «' + WEAPONS[weapon].name + '»');
  if (workshop.store[weapon] <= 0) throw new Error('Зброї немає на складі: ' + WEAPONS[weapon].name + ' без модуля');
  if (workshop.store[mod] <= 0) throw new Error('Модуля немає на складі: ' + itemName(mod));
  workshop.store[weapon] -= 1;
  workshop.store[mod] -= 1;
  addStock(workshop, weapon, mod, 1);
  workshop.log.push({ type: 'mod_fit', weapon, id: mod });
}

// п29.8: зняти модуль зі зброї на складі — зброя й модуль окремо на склад. Такої зброї з модулем немає — throw.
export function stripStockMod(workshop: WorkshopState, weapon: ForgeWeaponId, mod: WeaponModId): void {
  if (stockOf(workshop, weapon, mod) <= 0)
    throw new Error('На складі немає «' + WEAPONS[weapon].name + '» з модулем «' + itemName(mod) + '»');
  addStock(workshop, weapon, mod, -1);
  workshop.store[weapon] += 1;
  workshop.store[mod] += 1;
  workshop.log.push({ type: 'mod_remove', weapon, id: mod });
}

// п29.8: зняти модуль зі зброї оперативника — модуль на склад, зброя — без бонусу. Модуля немає — throw.
export function removeWeaponMod(workshop: WorkshopState, soldier: Unit): void {
  const eq = equipmentOf(workshop, soldier.id);
  const w = eq?.weapon;
  const mod = eq?.mod;
  if (!eq || w === undefined || mod === undefined) throw new Error('На зброї оперативника немає модуля');
  delete eq.mod;
  workshop.store[mod] += 1;
  soldier.weapon = WEAPONS[w];
  workshop.log.push({ type: 'mod_remove', soldierId: soldier.id, weapon: w, id: mod });
}

// Т.319 (#648, аудит PR #619): заміна модуля на зброї оперативника одним кроком — mod уже стоїть — зняти; інший —
// старий на склад, новий зі складу. Перевірки — до змін: порушення — throw, стан не змінюється.
export function swapWeaponMod(workshop: WorkshopState, soldier: Unit, mod: WeaponModId): void {
  const eq = equipmentOf(workshop, soldier.id);
  const w = eq?.weapon;
  if (eq?.mod === mod) return removeWeaponMod(workshop, soldier);
  if (!eq || w === undefined) throw new Error('Модуль ставиться лише на зброю з «Кузні»');
  if (!moduleFits(w, mod)) throw new Error('Модуль «' + itemName(mod) + '» не ставиться на «' + WEAPONS[w].name + '»');
  if (workshop.store[mod] <= 0) throw new Error('Модуля немає на складі: ' + itemName(mod));
  if (eq.mod !== undefined) removeWeaponMod(workshop, soldier);
  fitWeaponMod(workshop, soldier, mod);
}

// Т.319 (#648): заміна броні оперативника одним кроком — чинна на склад, обрана (to) зі складу; 'none' — лише зняти.
// Перевірки — до змін: обраної немає на складі — throw, стан не змінюється.
export function swapArmor(workshop: WorkshopState, soldier: Unit, to: 'none' | 'light-armor' | 'armor'): void {
  const eq = equipmentOf(workshop, soldier.id);
  const cur = eq?.armor === true ? 'armor' : eq?.light === true ? 'light-armor' : 'none';
  if (cur === to) return;
  if (to !== 'none' && workshop.store[to] <= 0) throw new Error('Предмета немає на складі: ' + itemName(to));
  if (cur !== 'none') unequipItem(workshop, soldier, cur);
  if (to !== 'none') equipItem(workshop, soldier, to);
}

// Спорядження загиблого (Т.28, ADR-0091; змінює П11.3, ADR-0058): броня й око
// повертаються на склад (подія equipment_returned), витратники — гель і
// граната — зникають разом з оперативником (подія equipment_lost). Запис
// екіпірування вилучається. Порядок предметів у подіях — порядок ключів запису.
// Викликає шар застосунку після applyMissionResult з aftermath.lost.
export function removeLostEquipment(workshop: WorkshopState, lost: Unit[]): void {
  for (const soldier of lost) {
    const eq = equipmentOf(workshop, soldier.id);
    if (!eq) continue;
    const items = (Object.keys(eq) as (keyof SoldierEquipment)[]).filter((k): k is ItemSlot => k !== 'weapon' && eq[k] === true);
    const returned: ('armor' | 'light-armor' | 'optics' | ForgeWeaponId)[] = items
      .filter((k): k is 'armor' | 'light' | 'optics' => k === 'armor' || k === 'light' || k === 'optics')
      .map((k) => (k === 'light' ? 'light-armor' : k)); // п29.9: легка броня — на склад, як важка
    if (eq.weapon !== undefined) returned.push(eq.weapon); // п20.4: зброя загиблого — на склад, як броня (п29.8: з модулем)
    const gone = items.filter((k) => CONSUMABLE_SLOTS.includes(k));
    delete workshop.equipped[soldier.id];
    for (const k of returned) {
      if (isForgeWeapon(k)) addStock(workshop, k, eq.mod, 1);
      else workshop.store[k] += 1;
    }
    if (returned.length > 0)
      workshop.log.push({ type: 'equipment_returned', soldierId: soldier.id, items: returned, ...(eq.mod ? { mod: eq.mod } : {}) });
    if (gone.length > 0) workshop.log.push({ type: 'equipment_lost', soldierId: soldier.id, items: gone });
  }
}

// Порожній запис екіпірування (не тримаємо в сейві).
function isEmptyEquipment(eq: SoldierEquipment): boolean {
  return !eq.armor && !eq.optics && !eq.medkit && !eq.grenade && OPTIONAL_SLOTS.every((k) => !eq[k]) && eq.weapon === undefined;
}

// Запис екіпірування солдата (створюється порожнім при першому зверненні).
function equipmentOrEmpty(workshop: WorkshopState, soldierId: string): SoldierEquipment {
  return workshop.equipped[soldierId] ?? emptyEquipment();
}

// п53.3: запис екіпірування оперативника за id — може бути відсутній (порожній запис не зберігається), тип це каже.
export function equipmentOf(workshop: Pick<WorkshopState, 'equipped'>, soldierId: string): SoldierEquipment | undefined {
  return workshop.equipped[soldierId];
}

// Гарматний модуль на перехоплювач (ADR-0058): один модуль, екіпірування на
// геосцені; +2 пошкодження за раунд повітряного бою, доки встановлено
// (застосовує interceptRound; зняття повертає модуль на склад). Модуль
// ставиться/знімається лише у вузлі «Рубіж» — перехоплювач у погоні, бою
// чи ремонті недоступний для обслуговування.
// п19.3: модуль — на кожен перехоплювач окремо (fighterId; без нього — перший).
function moduleTag(intercept: InterceptState, id: number): { fighter?: number } {
  return intercept.fighters.length >= 2 ? { fighter: id } : {};
}

export function installGunModule(workshop: WorkshopState, intercept: InterceptState, fighterId?: number): void {
  const f = fighterById(intercept, fighterId);
  if (f.status !== 'на базі') {
    throw new Error('Модуль встановлюється лише ' + baseWhere(f) + ': перехоплювач у польоті');
  }
  if (f.gunModule) {
    throw new Error('Гарматний модуль перехоплювача уже встановлено');
  }
  if (workshop.store['gun-module'] <= 0) {
    throw new Error('Предмета немає на складі: Гарматний модуль перехоплювача');
  }
  workshop.store['gun-module'] -= 1;
  f.gunModule = true;
  workshop.log.push({ type: 'gun_module_installed', ...moduleTag(intercept, f.id) });
}

export function removeGunModule(workshop: WorkshopState, intercept: InterceptState, fighterId?: number): void {
  const f = fighterById(intercept, fighterId);
  if (f.status !== 'на базі') {
    throw new Error('Модуль знімається лише ' + baseWhere(f) + ': перехоплювач у польоті');
  }
  if (!f.gunModule) {
    throw new Error('Гарматний модуль перехоплювача не встановлено');
  }
  f.gunModule = false;
  workshop.store['gun-module'] += 1;
  workshop.log.push({ type: 'gun_module_removed', ...moduleTag(intercept, f.id) });
}

// П11.4 (ADR-0058): витратники загону на місію — копія екіпірування в стан
// бою (id солдата → предмети). Ядро бою не знає про ростер/склад: список
// для GameState.items готує цех, дії списують прапорці вже у копії.
// Детермінізм: порядок фіксований за загоном, жодного RNG.
export function deployConsumables(workshop: WorkshopState, squad: Unit[]): Record<string, UnitItems> {
  const items: Record<string, UnitItems> = {};
  for (const soldier of squad) {
    delete soldier.shells; // п29.8 (ADR-0242): снаряди «Грому» — повні на кожен бій
    const eq = equipmentOf(workshop, soldier.id);
    if (eq?.medkit || eq?.grenade || eq?.charge || eq?.stim || eq?.shield || eq?.elixir || eq?.smoke || eq?.jammer) {
      items[soldier.id] = { medkit: eq.medkit, grenade: eq.grenade };
      if (eq.smoke) items[soldier.id].smoke = true; // п29.9: поля — лише за наявності
      if (eq.jammer) items[soldier.id].jammer = true;
      if (eq.charge) items[soldier.id].charge = true; // п18.2: поле лише за наявності заряду
      if (eq.stim || eq.elixir) items[soldier.id].stim = true; // п22.5; п22.7: еліксир — і стимулятор
      if (eq.shield || eq.elixir) items[soldier.id].shield = true; // п22.5; п22.7: еліксир — і щит
      if (eq.elixir) items[soldier.id].elixir = true; // п22.7: позначка — розрахунок після бою
    }
  }
  return items;
}

// П11.4 (ADR-0058): розрахунок витратників після місії — повертає істину в
// ростер: невикористані лишаються при солдатові («по одній на місію»),
// використані зникають (на склад не повертаються — витратник витрачено).
// Загиблих опрацьовує removeLostEquipment — сюди передаємо лише уцілілих.
// Порожній запис екіпірування не тримаємо (чистий стан у сейві, як в unequipItem).
export function settleConsumables(workshop: WorkshopState, survivors: Unit[], items: Record<string, UnitItems> | undefined): void {
  for (const soldier of survivors) {
    const eq = equipmentOf(workshop, soldier.id);
    if (!eq) continue;
    // п30.3 (ADR-0248): «Аптечка» доктрини — лише на бій, невикористана не лишається при бійці
    eq.medkit = (items?.[soldier.id]?.medkit ?? false) && items?.[soldier.id]?.gift !== true;
    eq.grenade = items?.[soldier.id]?.grenade ?? false;
    if (items?.[soldier.id]?.charge) eq.charge = true;
    else delete eq.charge; // п18.2: витрачений заряд зникає
    if (items?.[soldier.id]?.smoke) eq.smoke = true;
    else delete eq.smoke; // п29.9: витрачена шашка / глушник зникає, як заряд
    if (items?.[soldier.id]?.jammer) eq.jammer = true;
    else delete eq.jammer;
    // п22.5: використаний стимулятор / щит зникає, невикористаний лишається, як граната
    const it = items?.[soldier.id];
    if (eq.elixir) {
      // п22.7 (ADR-0189): еліксир лишається, лише коли обидві його частини не витрачено
      if (!(it?.elixir && it.stim && it.shield)) delete eq.elixir;
    } else {
      if (it?.stim) eq.stim = true;
      else delete eq.stim;
      if (it?.shield) eq.shield = true;
      else delete eq.shield;
    }
    if (isEmptyEquipment(eq)) delete workshop.equipped[soldier.id];
  }
}

// Ключ запису екіпірування за предметом каталогу (гарматний модуль відсіюється
// guard'ом у equipItem/unequipItem — звуження типу до SoldierItemId).
export function SoldierItemIdOf(id: SoldierItemId): ItemSlot {
  switch (id) {
    case 'armor':
      return 'armor';
    case 'optics':
      return 'optics';
    case 'medkit':
      return 'medkit';
    case 'grenade':
      return 'grenade';
    case 'breach-charge':
      return 'charge';
    case 'stim':
      return 'stim';
    case 'shield':
      return 'shield';
    case 'elixir':
      return 'elixir';
    case 'light-armor':
      return 'light';
    case 'smoke':
      return 'smoke';
    case 'jammer':
      return 'jammer';
  }
}
