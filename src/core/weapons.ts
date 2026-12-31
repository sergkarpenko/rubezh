// src/core/weapons.ts
// п20.4 (ADR-0165 п. 5, 12; ADR-0168): каталог зброї оперативника — «Гарт» (стартова, у кожного),
// «Шквал», «Голка», «Град» (протокол і виріб у «Кузні», склад). ADR-0002: чисте ядро.
// Зброя з одним режимом — поле `only` (ADR-0149 п. 10): профілі недоступних режимів дорівнюють
// дозволеному, тож дозор (`modes.snap`) — один постріл профілем зброї × 0,7 за 3 AP (рішення власника
// п20.4 «А. Як є»). Відстань на шанс не впливає (ADR-0004 у цій частині чинний).
import { RIFLE, type ShotProfile, type Weapon } from './combat';

export type WeaponId = 'rifle' | 'shotgun' | 'sniper' | 'mg' | 'launcher' | 'jet';
// Зброя з «Кузні» (усе, крім стартового «Гарта»): ключі збігаються з протоколом і предметом каталогу.
export type ForgeWeaponId = Exclude<WeaponId, 'rifle'>;

function sameModes(p: ShotProfile): Weapon['modes'] {
  return { auto: { ...p }, snap: { ...p }, aimed: { ...p } };
}

// Числа — ADR-0165 п. 5 (рішення власника п20.1); назви — рішення власника п20.4 «А. Тип + назва».
export const SHOTGUN: Weapon = {
  name: 'Дробовик «Шквал»',
  damage: [4, 8],
  range: 6,
  modes: sameModes({ apCost: 3, accuracyMod: 1, shots: 1 }),
  only: ['snap'],
};

export const SNIPER_RIFLE: Weapon = {
  name: 'Гвинтівка «Голка»',
  damage: [4, 7],
  range: 18,
  modes: sameModes({ apCost: 6, accuracyMod: 1.3, shots: 1 }),
  only: ['aimed'],
};

export const MACHINE_GUN: Weapon = {
  name: 'Кулемет «Град»',
  damage: [3, 5],
  range: 12,
  // п20.6 (ADR-0170): ×0,45 → ×0,6 — рішення власника «В. Град ×0,6» після probe бота кампанії
  modes: sameModes({ apCost: 5, accuracyMod: 0.6, shots: 4 }),
  only: ['auto'],
};

// п29.8 (ADR-0242; ADR-0235 п. 19; рішення власника «3 снаряди + постріл»): гранатомет «Грім» — постріл по площі
// здалеку (`launchShell`: хрест гранати, шкода гранати, 6 AP, 3 снаряди на бій) і звичайний постріл, як у «Гарта»
// (і дозор). Числа — probe п29.11 без змін (ADR-0245).
export const LAUNCHER: Weapon = {
  ...RIFLE,
  name: 'Гранатомет «Грім»',
  launcher: { range: 10, ammo: 3, apCost: 6 },
};

// Паромет «Гейзер»: постріл і дозор «Гарта» (рішення власника «А. Постріл і дозор», ADR-0376 п. 7) і струмінь пари по
// лінії від бійця (`steamJet`; рішення власника «3 клітинки, 4–7, 4 AP», ADR-0242): `jet.range` клітинок в одному з
// восьми напрямків, шкода `jet.damage` усім на лінії (і своїм; броня діє).
export const STEAM_GUN: Weapon = {
  ...RIFLE,
  name: 'Паромет «Гейзер»',
  jet: { apCost: 4, range: 3, damage: [4, 7] },
};

export const WEAPONS: Readonly<Record<WeaponId, Weapon>> = {
  rifle: RIFLE,
  shotgun: SHOTGUN,
  sniper: SNIPER_RIFLE,
  mg: MACHINE_GUN,
  launcher: LAUNCHER,
  jet: STEAM_GUN,
};
// Зброя, яку показує інтерфейс («Як грати», іконки, панелі «Кузні» й протоколів) і видає бот партії. п29.8: «Грім» і
// «Гейзер» — лише в ядрі (`HEAVY_WEAPONS`): інтерфейс — з п29.10 (ADR-0244), бот партії — «Грім» з п29.11 (ADR-0245, `weaponRoles`).
export const WEAPON_IDS: readonly WeaponId[] = ['rifle', 'shotgun', 'sniper', 'mg'];
export const FORGE_WEAPONS: readonly ForgeWeaponId[] = ['shotgun', 'sniper', 'mg'];
export const HEAVY_WEAPONS: readonly ForgeWeaponId[] = ['launcher', 'jet'];
// Уся зброя «Кузні» — склад, видача, сейв.
export const ALL_FORGE_WEAPONS: readonly ForgeWeaponId[] = [...FORGE_WEAPONS, ...HEAVY_WEAPONS];

export function isForgeWeapon(id: string): id is ForgeWeaponId {
  return (ALL_FORGE_WEAPONS as readonly string[]).includes(id);
}

// --- п29.8 (ADR-0242; ADR-0235 п. 22; рішення власника «Приціл, магазин, ствол», «Лише «Кузня», знімається») ---

export type WeaponModId = 'scope' | 'mag' | 'long-barrel'; // «Ствол» — не 'barrel' (так звуть бочку «Промзони»)
export const WEAPON_MOD_IDS: readonly WeaponModId[] = ['scope', 'mag', 'long-barrel'];
export const WEAPON_MOD_NAMES: Readonly<Record<WeaponModId, string>> = { scope: 'Приціл', mag: 'Магазин', 'long-barrel': 'Ствол' };
export const SCOPE_ACCURACY = 0.1; // «Приціл»: + до точності пострілу (кап — HIT_CHANCE_CAP шансу)
export const BARREL_RANGE = 3; // «Ствол»: + до дальності пострілу й снаряда «Грому»
export const BARREL_JET_RANGE = 1; // «Ствол» «Гейзера»: + клітинка струменя, а дальність пострілу — як була (ADR-0376 п. 8)

export function isWeaponMod(id: string): id is WeaponModId {
  return (WEAPON_MOD_IDS as readonly string[]).includes(id);
}

// Чи ставиться модуль на зброю «Кузні»: приціл — на все, крім «Гейзера» (рішення власника, ADR-0376 п. 8); магазин — на «Град» (+1 постріл
// черги) і «Грім» (+1 снаряд); ствол — на всю.
export function moduleFits(weapon: ForgeWeaponId, mod: WeaponModId): boolean {
  if (mod === 'scope') return weapon !== 'jet';
  if (mod === 'mag') return weapon === 'mg' || weapon === 'launcher';
  return true;
}

// Зброя з модулем — новий об'єкт (каталог не змінюється); `mod` — для вікна спорядження й сейва. Без модуля — каталог.
export function weaponWith(id: WeaponId, mod?: WeaponModId): Weapon {
  const base = WEAPONS[id];
  if (mod === undefined || id === 'rifle' || !moduleFits(id, mod)) return base;
  const w: Weapon = { ...base, mod };
  if (mod === 'scope') w.accBonus = SCOPE_ACCURACY;
  if (mod === 'mag') {
    if (base.launcher) w.launcher = { ...base.launcher, ammo: base.launcher.ammo + 1 };
    else w.modes = sameModes({ ...base.modes.auto, shots: base.modes.auto.shots + 1 });
  }
  if (mod === 'long-barrel') {
    if (base.jet) w.jet = { ...base.jet, range: base.jet.range + BARREL_JET_RANGE };
    else w.range = base.range + BARREL_RANGE;
    if (base.launcher) w.launcher = { ...base.launcher, range: base.launcher.range + BARREL_RANGE };
  }
  return w;
}
