// П12.5 (Фаза 12, ADR-0065): зрозумілість розвитку — числові ефекти ДО дії.
// Хелпер шару відображення (ADR-0037): будує рядки «зараз → стане» і механіки
// витратників із КОНСТАНТ каталогів ядра (ADR-0058) — одне місце правди,
// текст ефекту не дублює числа руками. Ядро лише читається (ADR-0002);
// детермінізм: жодного RNG, усе відображення констант.

import {
  FUSE_DAMAGE,
  GRENADE_AP_COST,
  GRENADE_DAMAGE,
  GRENADE_RANGE,
  JAM_RADIUS,
  MOLE_AP,
  MOLE_RANGE,
  SKYLARK_AP,
  SKYLARK_RANGE,
  SKYLARK_TURNS,
  SKYLARK_VISION,
  SMOKE_TURNS,
  HEAL_AP_COST,
  HEAL_AMOUNT,
  HIT_CHANCE_CAP,
  STIM_AP_BONUS,
  VENOM_DAMAGE,
  WARD_AMOUNT,
  WEB_AP,
  WEB_TURNS,
  type ShotMode,
  type Unit,
} from '../core/combat';
import { BLINK_AP, BLINK_RANGE } from '../core/enemies';
import {
  BASE_LAB_SLOTS,
  BASE_SQUAD_SIZE,
  MAX_LAB_SLOTS,
  RADAR_RANGE_BASE,
  RADAR_RANGE_WIDE,
  SQUAD_PROJECTS,
  type KeyProjectId,
  type ProjectId,
  type SquadProjectId,
} from '../core/research';
import {
  HEAVY_ARMOR,
  HEAVY_ARMOR_AP_PENALTY,
  LIGHT_ARMOR_AP_BONUS,
  LIGHT_ARMOR_HP_BONUS,
  OPTICS_ACCURACY_BONUS,
  isLootItem,
  type ItemId,
  type LootItemId,
  type SoldierEquipment,
} from '../core/workshop';
import {
  AFTERBURNER_STEPS_PER_TICK,
  ARMOR_PLATES_HP,
  FIGHTER_STEPS_PER_TICK,
  GUN_MODULE_DAMAGE,
  MAST_SENSOR_RANGE,
} from '../core/intercept';
import { SENSOR_RANGE } from '../core/geo';
import { SPIRES_RADAR_BONUS } from '../core/regions';
import {
  BARREL_RANGE,
  isForgeWeapon,
  isWeaponMod,
  SCOPE_ACCURACY,
  WEAPONS,
  type ForgeWeaponId,
  type WeaponId,
  type WeaponModId,
} from '../core/weapons';
import { t, type Key } from './i18n';

// дробове число з десятковим знаком мови («0,5» / «0.5»)
const dec = (x: number): string => String(x).replace('.', t('newGame.decimal'));

// Частка у відсотках: 0.05 → «5%», 0.95 → «95%» (німецькою — «5 %», п56.5).
export function pct(x: number): string {
  return t('shell.pct', { n: Math.round(x * 100) });
}

// п29.9 (ADR-0243): «Важка броня» (колишня «Композитна»): броня і −AP; з поточними AP оперативника — «(AP 10 → 8)».
export function armorEffect(currentMaxAp?: number): string {
  // «+1 броні» — поверх «Панцира» сержанта виходить 2 (аудит PR #618)
  const base = t('fx.armor', { armor: HEAVY_ARMOR, pen: HEAVY_ARMOR_AP_PENALTY });
  return currentMaxAp === undefined ? base : base + t('fx.apChange', { from: currentMaxAp, to: currentMaxAp - HEAVY_ARMOR_AP_PENALTY });
}

// п29.9 (ADR-0243): «Легка броня»: +HP і +AP; з поточними AP — «(AP 10 → 12)».
export function lightArmorEffect(currentMaxAp?: number): string {
  const base = t('fx.lightArmor', { hp: LIGHT_ARMOR_HP_BONUS, ap: LIGHT_ARMOR_AP_BONUS });
  return currentMaxAp === undefined ? base : base + t('fx.apChange', { from: currentMaxAp, to: currentMaxAp + LIGHT_ARMOR_AP_BONUS });
}

// п29.10 (ADR-0244; 283 (а)): «AP X → Y» — від AP бійця без броні: максимум AP мінус надбавка легкої / плюс штраф
// важкої, яку він носить зараз (eq — його запис екіпірування; без запису — броні немає)
export function bareMaxAp(soldier: Pick<Unit, 'maxAp'>, eq?: Pick<SoldierEquipment, 'armor' | 'light'>): number {
  return soldier.maxAp - (eq?.light === true ? LIGHT_ARMOR_AP_BONUS : 0) + (eq?.armor === true ? HEAVY_ARMOR_AP_PENALTY : 0);
}

// п29.9 (ADR-0243): протокол броні відкриває обидва види; п29.10 (ADR-0244) — «Кузня» показує обидва, текст — теж
// (до п29.10 — лише важку, аудит PR #618); тексти шашки й глушника (числа — з констант ядра)
// п55.4а (Т.529): тексти — функціями (сталі з `t()` обчислились би до вибору мови)
export const armorProjectEffect = (): string =>
  t('fx.armorProject', { armor: HEAVY_ARMOR, pen: HEAVY_ARMOR_AP_PENALTY, light: lightArmorEffect() });
const smokeEffect = (): string => t('fx.smoke', { n: SMOKE_TURNS });
const skylarkEffect = (): string => t('fx.skylark', { ap: SKYLARK_AP, range: SKYLARK_RANGE, t: SKYLARK_TURNS, r: SKYLARK_VISION });
const moleEffect = (): string => t('fx.mole', { ap: MOLE_AP, range: MOLE_RANGE, min: GRENADE_DAMAGE[0], max: GRENADE_DAMAGE[1] });
const jammerEffect = (): string => t('fx.jammer', { r: JAM_RADIUS });

// «Кібернетичне око»: +5% точності з капом; з поточною точністю — «(60% → 65%)».
export function opticsEffect(currentAccuracy?: number): string {
  const base = t('fx.optics', { pct: pct(OPTICS_ACCURACY_BONUS) });
  const cap = t('fx.opticsCap', { cap: pct(HIT_CHANCE_CAP) });
  if (currentAccuracy === undefined) return base + cap;
  return (
    base +
    t('fx.opticsNow', { from: pct(currentAccuracy), to: pct(Math.min(HIT_CHANCE_CAP, currentAccuracy + OPTICS_ACCURACY_BONUS)) }) +
    cap
  );
}

// «Регенеративний гель» (витратник): лікує +3 HP (4 AP), ціль поруч, по одній на місцію.
export function medkitEffect(): string {
  return t('fx.medkit', { hp: HEAL_AMOUNT, ap: HEAL_AP_COST });
}

// «Імпульсна граната» (витратник): пошкодження 3–5, дальність 6, зона хреста,
// уражає і своїх, 4 AP, по одній на місію.
export function grenadeEffect(): string {
  return t('fx.grenade', { min: GRENADE_DAMAGE[0], max: GRENADE_DAMAGE[1], range: GRENADE_RANGE, ap: GRENADE_AP_COST });
}

// «Розширення лабораторії»: слоти 2 → 3 (константи research.ts).
export function labSlotsEffect(): string {
  const n = MAX_LAB_SLOTS - BASE_LAB_SLOTS;
  return t('fx.labSlots', { n, from: BASE_LAB_SLOTS, to: MAX_LAB_SLOTS });
}

// «Гарматний модуль перехоплювача»: +2 пошкодження за раунд повітряного бою (intercept.ts).
export function gunModuleEffect(): string {
  return t('fx.gunModule', { n: GUN_MODULE_DAMAGE });
}

// п22.4 (ADR-0186, рішення власника «Як у кандидатах»): «Загін — 4 бійці замість 3» /
// «Загін — 5 бійців замість 4» — числа з порядку SQUAD_PROJECTS і BASE_SQUAD_SIZE.
export function squadProjectEffect(id: SquadProjectId): string {
  const n = BASE_SQUAD_SIZE + SQUAD_PROJECTS.findIndex((p) => p.id === id) + 1;
  return t('fx.squad', { n, prev: n - 1 });
}

// Ефект протоколу дослідження ДО старту; soldier — звідки береться «зараз»
// для покращень ростеру (перший оперативник загону; без ростеру — без «→»).
export function projectEffect(id: ProjectId, soldier?: Unit): string {
  switch (id) {
    case 'armor':
      return armorProjectEffect();
    case 'optics':
      return opticsEffect(soldier?.firingAccuracy);
    case 'medkit':
      return medkitEffect();
    case 'grenade':
      return grenadeEffect();
    case 'lab-extension':
      return labSlotsEffect();
    case 'gun-module':
      return gunModuleEffect();
    case 'tac-net-1':
    case 'tac-net-2':
      return squadProjectEffect(id);
    case 'rift-anatomy':
    case 'gate-bearing':
    case 'gate-key':
    case 'shotgun':
    case 'sniper':
    case 'mg':
    case 'launcher':
    case 'jet':
    case 'weapon-mods':
    case 'jammer':
      return keyProjectEffect(id);
  }
}

// п18.2 (рішення власника «А. Повні», ADR-0154): ефекти ключових протоколів і заряду.
// Показ у панелях — UI п18.5 (до нього ключові протоколи й заряд у панелях сховано).
function keyEffect(id: KeyProjectId): string {
  if (id === 'rift-anatomy') return t('fx.riftAnatomy');
  if (id === 'gate-key') return t('fx.gateKey');
  // п23.6 (кандидат 225 б): з бонусом «Шпилів» (ADR-0193) обидва числа на SPIRES_RADAR_BONUS більші;
  // п30.5 (289 (б); ADR-0248): у покровителя-«Шпилів» бонус подвоєний
  return t('fx.gateBearing', {
    wide: RADAR_RANGE_WIDE,
    base: RADAR_RANGE_BASE,
    wide2: RADAR_RANGE_WIDE + SPIRES_RADAR_BONUS,
    base2: RADAR_RANGE_BASE + SPIRES_RADAR_BONUS,
    wide3: RADAR_RANGE_WIDE + 2 * SPIRES_RADAR_BONUS,
    base3: RADAR_RANGE_BASE + 2 * SPIRES_RADAR_BONUS,
  });
}

// п20.4 (ADR-0168): ефект протоколу й виробу зброї — числа з каталогу WEAPONS (weapons.ts); режим — єдиний (`only`).
const MODE_KEY = { snap: 'fx.mode.snap', aimed: 'fx.mode.aimed', auto: 'fx.mode.auto' } as const satisfies Record<ShotMode, Key>;
export function weaponEffect(id: WeaponId): string {
  const w = WEAPONS[id];
  // п29.8 (ADR-0242), ADR-0376 п. 13: «Гейзер» — струмінь, «Грім» — снаряди по площі, обидва понад постріл «Гарта»
  if (w.jet) return t('fx.jet', { range: w.jet.range, min: w.jet.damage[0], max: w.jet.damage[1], ap: w.jet.apCost });
  if (w.launcher)
    return t('fx.launcher', {
      min: GRENADE_DAMAGE[0],
      max: GRENADE_DAMAGE[1],
      range: w.launcher.range,
      ap: w.launcher.apCost,
      ammo: w.launcher.ammo,
    });
  const m = w.only?.[0];
  const mode =
    m === undefined
      ? t('fx.allModes')
      : t('fx.onlyMode', { mode: t(MODE_KEY[m]), ap: w.modes[m].apCost, mult: dec(w.modes[m].accuracyMod) }) +
        (w.modes[m].shots > 1 ? t('fx.bullets', { n: w.modes[m].shots }) : '');
  return t('fx.weapon', { min: w.damage[0], max: w.damage[1], range: w.range, mode });
}

// п29.8 (ADR-0242): протокол і модулі до зброї (тексти — до UI п29.10; числа з констант ядра).
export const weaponModsEffect = (): string => t('fx.weaponMods');
export function weaponModEffect(id: WeaponModId): string {
  if (id === 'scope') return t('fx.mod.scope', { n: dec(SCOPE_ACCURACY) });
  return id === 'mag' ? t('fx.mod.mag') : t('fx.mod.barrel', { n: BARREL_RANGE });
}

function keyProjectEffect(id: KeyProjectId | ForgeWeaponId | 'weapon-mods' | 'jammer'): string {
  if (id === 'weapon-mods') return weaponModsEffect();
  if (id === 'jammer') return t('fx.jammerProject');
  return isForgeWeapon(id) ? weaponEffect(id) : keyEffect(id);
}

// п75.3 (ADR-0352 п. 5): вироби зі здобичі
function lootEffect(id: LootItemId): string {
  switch (id) {
    case 'venom':
      return t('fx.venom', { n: VENOM_DAMAGE });
    case 'fuse':
      return t('fx.fuse', { n: FUSE_DAMAGE });
    case 'web':
      return t('fx.web', { ap: GRENADE_AP_COST, r: GRENADE_RANGE, t: WEB_TURNS, n: WEB_AP });
    case 'cloak':
      return t('fx.cloak');
    case 'rune':
      return t('fx.rune', { n: WARD_AMOUNT });
    case 'blink':
      return t('fx.blink', { ap: BLINK_AP, r: BLINK_RANGE });
  }
}

// Ефект предмета «Кузні» ДО замовлення (механіка витратників — у підказках).
// п22.5 (ADR-0187): витратники казана — тексти до UI п22.7 (числа з констант ядра).
// п22.7 (ADR-0189, рішення власника «А. «Еліксир чемпіона»»): обидва ефекти в одному витратнику («fx.elixir»)
// п29.10 (283 (а)): eq — екіпірування soldier: броня — «AP X → Y» від AP без броні (bareMaxAp)
export function itemEffect(id: ItemId, soldier?: Unit, eq?: SoldierEquipment): string {
  if (id === 'stim') return t('fx.stim', { n: STIM_AP_BONUS });
  if (id === 'shield') return t('fx.shield');
  if (id === 'elixir') return t('fx.elixir', { n: STIM_AP_BONUS });
  if (id === 'smoke') return smokeEffect(); // п29.9 (ADR-0243)
  if (id === 'jammer') return jammerEffect();
  if (id === 'skylark') return skylarkEffect(); // ADR-0366 п. 23
  if (id === 'mole') return moleEffect(); // ADR-0368 п. 47
  if (id === 'armor') return armorEffect(soldier === undefined ? undefined : bareMaxAp(soldier, eq));
  if (id === 'light-armor') return lightArmorEffect(soldier === undefined ? undefined : bareMaxAp(soldier, eq));
  if (isWeaponMod(id)) return weaponModEffect(id);
  if (isLootItem(id)) return lootEffect(id);
  if (id === 'armor-plates') return t('fx.armorPlates', { n: ARMOR_PLATES_HP }); // п59.2 (ADR-0314 п. 4)
  // п67.2 (ADR-0329 п. 5): ефект модуля слота «система»
  if (id === 'sensor-mast') return t('fx.sensorMast', { n: MAST_SENSOR_RANGE, m: SENSOR_RANGE });
  if (id === 'afterburner') return t('fx.afterburner', { n: AFTERBURNER_STEPS_PER_TICK, m: FIGHTER_STEPS_PER_TICK });
  if (id === 'robot') return ''; // ADR-0381 п. 37: плитки ще немає, її текст — з інтерфейсом робота
  return id === 'breach-charge' ? t('fx.breach') : projectEffect(id, soldier);
}

// T.39: «простий» текст ефекту для картки протоколу в панелі «Дослідження»
// (тексти затверджені в плані Т.39): числа — з тих самих констант ядра;
// «зараз → стане» — від першого оперативника загону (як у projectEffect),
// без ростеру — без порівняння.
const NUM_NOM = ['num.nom.1', 'num.nom.2', 'num.nom.3', 'num.nom.4', 'num.nom.5'] as const;
const NUM_GEN = ['num.gen.1', 'num.gen.2', 'num.gen.3', 'num.gen.4', 'num.gen.5'] as const;
const numWord = (keys: readonly Key[], n: number): string => {
  const k = keys.at(n - 1);
  return k === undefined ? String(n) : t(k);
};

export function plainProjectEffect(id: ProjectId, soldier?: Unit): string {
  switch (id) {
    case 'armor':
      // п29.10 (ADR-0244): обидва види, як armorProjectEffect
      return t('plain.armor', { armor: HEAVY_ARMOR, pen: HEAVY_ARMOR_AP_PENALTY, hp: LIGHT_ARMOR_HP_BONUS, ap: LIGHT_ARMOR_AP_BONUS });
    case 'optics':
      return soldier === undefined
        ? t('plain.optics', { n: Math.round(OPTICS_ACCURACY_BONUS * 100) })
        : t('plain.opticsNow', {
            to: Math.round(Math.min(HIT_CHANCE_CAP, soldier.firingAccuracy + OPTICS_ACCURACY_BONUS) * 100),
            from: Math.round(soldier.firingAccuracy * 100),
          });
    case 'medkit':
      return t('plain.medkit', { hp: HEAL_AMOUNT, ap: HEAL_AP_COST });
    case 'grenade':
      return t('plain.grenade', { min: GRENADE_DAMAGE[0], max: GRENADE_DAMAGE[1], range: GRENADE_RANGE });
    case 'lab-extension':
      return t('plain.lab', { nom: numWord(NUM_NOM, MAX_LAB_SLOTS), gen: numWord(NUM_GEN, BASE_LAB_SLOTS) });
    case 'gun-module':
      return t('plain.gun', { n: GUN_MODULE_DAMAGE });
    case 'tac-net-1':
    case 'tac-net-2':
      return squadProjectEffect(id);
    case 'rift-anatomy':
    case 'gate-bearing':
    case 'gate-key':
    case 'shotgun':
    case 'sniper':
    case 'mg':
    case 'launcher':
    case 'jet':
    case 'weapon-mods':
    case 'jammer':
      return keyProjectEffect(id);
  }
}
