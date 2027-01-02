// п55.3в (Т.537, ADR-0301 п. 9–10): назви з ядра мовою інтерфейсу. Каталоги (предмети, зброя, протоколи, вороги,
// спеціалізації, звання, розвилки) — за ідентифікатором (`i18n/*/catalog.ts`); імена, позивні й біографії, що
// лежать у сейві рядками, — за індексом у пулі ядра (`pooled`, `i18n/*/people.ts`), рядок поза пулом — як є. Українською
// кожна функція віддає рівно той рядок, що й ядро (`itemName`, `projectName`, `missingTrophies` …).

import { hasKey, pooled, t, type Pool } from './i18n';
import { WORKSHOP_CATALOG, type ItemId, type WorkshopOrder } from '../core/workshop';
import type { WeaponId, WeaponModId } from '../core/weapons';
import { TROPHY_KINDS, ENEMY_KINDS, ENEMY_NAMES, type EnemyKind } from '../core/enemies';
import { CHAMPION_BROOD_MULT, ENEMY_BROODS, broodCarrier, type BroodId } from '../core/broods';
import { WEAPONS } from '../core/weapons';
import { BATTLE_UK } from './i18n/uk/battle';
import type { Unit } from '../core/combat';
import type { ProjectId, ScientistSpec, TrophyCost, TrophyStore } from '../core/research';
import type { CareerBranch } from '../core/career';
import { geoDay, type GeoState, type ProbeKind } from '../core/geo';
import type { DifficultyPreset } from '../core/campaign';
import { lowerNoun } from './text';

// ключ каталогу; ідентифікатор поза каталогом (сейв не звіряє чергу «Кузні» й протоколи з каталогом, п53.3) — як є,
// як `itemName` / `projectName` ядра
const known = (key: string, id: string): string => (hasKey(key) ? t(key) : id);
export const itemText = (id: ItemId): string => known(`item.${id}`, id);
// Копія зброї: назва, а з модулем — «зброя · модуль»
export const weaponCopyText = (p: { id: WeaponId; mod?: WeaponModId }): string =>
  weaponText(p.id) + (p.mod !== undefined ? ' · ' + itemText(p.mod) : '');
export const weaponText = (id: WeaponId): string => known(`weapon.${id}`, id);
export const projectText = (id: ProjectId): string => known(`project.${id}`, id);
export const enemyText = (kind: EnemyKind): string => t(`enemy.${kind}`);
export const specText = (spec: ScientistSpec): string => t(`spec.${spec}`);
export const branchText = (branch: CareerBranch): string => t(`branch.${branch}`);
/** Ефект розвилки кар'єри (`BRANCH_EFFECTS` ядра). */
export const branchFxText = (branch: CareerBranch): string => t(`branchFx.${branch}`);
/** Вид зонда словами (`ProbeKind` ядра — кириличний ідентифікатор). */
export const probeKindText = (kind: ProbeKind): string => (kind === 'збирач' ? t('probe.harvester') : t('probe.scout'));
/** Назва виводку (`ENEMY_BROODS[id].name`). */
export const broodText = (id: BroodId): string => t(`brood.${id}`);

const RANK_KEYS = ['rank.0', 'rank.1', 'rank.2', 'rank.3'] as const;
/** Звання за індексом (0 — «Рекрут»); поза переліком — найвище. */
export const rankText = (rank: number): string => t(RANK_KEYS[Math.min(Math.max(rank, 0), RANK_KEYS.length - 1)] ?? 'rank.0');

/** Назва замовлення «Кузні» (`orderName` ядра): перехоплювач або виріб. */
export const orderText = (o: Pick<WorkshopOrder, 'id'>): string => (o.id === 'interceptor' ? t('order.interceptor') : itemText(o.id));

/** «Бракує трофеїв: демон 0 з 6, …» (`missingTrophies` ядра) — мовою інтерфейсу; трофеїв досить — undefined. */
export function trophyLackText(trophies: TrophyStore, cost: TrophyCost | undefined): string | undefined {
  if (!cost) return undefined;
  const lacks = TROPHY_KINDS.filter((k) => (cost[k] ?? 0) > (trophies[k] ?? 0)).map((k) =>
    t('trophy.count', { name: lowerNoun(enemyText(k)), n: trophies[k] ?? 0, max: cost[k] ?? 0 })
  );
  const champ = trophies.champion ?? 0;
  if ((cost.champion ?? 0) > champ) lacks.push(t('trophy.count', { name: t('trophy.champion'), n: champ, max: cost.champion ?? 0 }));
  return lacks.length > 0 ? t('trophy.lack', { list: lacks.join(', ') }) : undefined;
}

// «<основа>[ N]»: основа з пулу — мовою інтерфейсу, номер кола — як є; основа поза пулом — null
function pooledRound(pool: Pool, s: string): string | null {
  const whole = pooled(pool, s);
  if (whole !== null) return whole;
  const m = /^(?<stem>.+)(?<round> \d+)$/.exec(s)?.groups;
  const base = m?.stem === undefined ? null : pooled(pool, m.stem);
  return base === null ? null : base + (m?.round ?? '');
}

// Ім'я з пулу з номером кола («Іван 2», `soldierName` ядра): основа — з пулу, номер — як є; поза пулом — як є.
const nameText = (pool: Pool, name: string): string => pooledRound(pool, name) ?? name;

/** Ім'я оперативника (рядок сейва) мовою інтерфейсу; не з пулу — як є. */
export const soldierNameText = (name: string): string => nameText('soldier', name);
/** Ім'я техноманта (рядок сейва) мовою інтерфейсу; не з пулу — як є. */
export const scientistNameText = (name: string): string => nameText('scientist', name);
/** Позивний оперативника (рядок сейва); не з пулу — як є. */
/** п55.7 (Т.532): годинник геосцени (`geoClock` ядра — «Д3 07:30») мовою інтерфейсу. */
export function clockText(geo: GeoState): string {
  const m = geo.minute % 1440;
  return t('top.clock', { day: geoDay(geo), hm: String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') });
}

/** п55.7 (Т.532): назва складності в рядку журналу («складність «норма»») мовою інтерфейсу. */
export const presetText = (p: DifficultyPreset): string =>
  t(p === 'легкий' ? 'preset.easy' : p === 'складний' ? 'preset.hard' : 'preset.normal');
export const callsignText = (callsign: string): string => nameText('callsign', callsign); // з номером кола, як `fromPool` ядра
/** Біографія оперативника (рядок сейва); не з пулу — як є. */
export const bioText = (bio: string): string => pooled('bio', bio) ?? bio;

// п55.4а (Т.529): імена й зброя в бою. Ядро кладе їх у стан бою рядками («Демон Вирг 2», «Турель 1», назва зброї) —
// інтерфейс розбирає рядок на ідентифікатор і показує мовою інтерфейсу; рядок не з ядра — як є.

const ENEMY_ORDER = Object.keys(ENEMY_KINDS) as EnemyKind[];
const BOSSES = ['queen', 'warden', 'avatar'] as const;
const POOLED_KINDS = ENEMY_ORDER.filter(
  (k): k is Exclude<EnemyKind, (typeof BOSSES)[number]> => !(BOSSES as readonly string[]).includes(k)
);

// «Турель 2», «Цивільний 1», «Вузол щита 3» — назва з номером (assault.ts, mission.ts)
// (український рядок — зі словника `uk`: той самий, що кладе ядро)
const NUMBERED = (['unit.turret', 'unit.civilian', 'unit.shieldNode'] as const).map(
  (key) => [BATTLE_UK[key].replace('{n}', ''), key] as const
);
const FIXED = (['unit.anchor', 'unit.generator', 'unit.technomancer'] as const).map((key) => [BATTLE_UK[key], key] as const);
const bossUk = (k: (typeof BOSSES)[number]): string => ENEMY_KINDS[k].name + ' ' + (ENEMY_NAMES[k][0] ?? '');

/** Ім'я ворога в бою (`enemyName` ядра, чемпіон — `CHAMPION_NAMES`) мовою інтерфейсу; не з пулів — null. */
function enemyNameOf(name: string): string | null {
  for (const k of BOSSES) {
    const round = name.startsWith(bossUk(k)) ? name.slice(bossUk(k).length) : null;
    if (round !== null && /^( \d+)?$/.test(round)) return t(`boss.${k}`) + round; // боси з номером кола (тести, сценарії)
  }
  for (const k of POOLED_KINDS) {
    const kind = ENEMY_KINDS[k].name;
    if (name === kind) return enemyText(k);
    if (!name.startsWith(kind + ' ')) continue;
    const rest = name.slice(kind.length + 1);
    const base = pooledRound(`enemy.${k}`, rest) ?? pooledRound('champion', rest);
    if (base !== null) return t('unit.name', { kind: enemyText(k), name: base });
  }
  return null;
}

/** Ім'я юніта бою (оперативник, ворог, турель, цивільний, вузол, якір) мовою інтерфейсу; рядок не з ядра — як є. */
export function unitNameText(name: string): string {
  if (name === WORKSHOP_CATALOG.robot.name) return t('item.robot'); // ADR-0381 п. 14: ім'я в бою — назва виробу
  const fixed = FIXED.find(([uk]) => uk === name);
  if (fixed !== undefined) return t(fixed[1]);
  for (const [prefix, key] of NUMBERED)
    if (name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length))) return t(key, { n: name.slice(prefix.length) });
  return enemyNameOf(name) ?? pooledRound('soldier', name) ?? name;
}

/** Назва зброї з об'єкта зброї юніта (`Weapon.name` — рядок сейва) мовою інтерфейсу; не з каталогів — як є. */
export function weaponNameText(name: string): string {
  const own = (Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]).find((id) => WEAPONS[id].name === name);
  if (own !== undefined) return weaponText(own);
  const kind = ENEMY_ORDER.find((k) => ENEMY_KINDS[k].weapon.name === name);
  return kind === undefined ? name : t(`eweapon.${kind}`);
}

/** Особливість виводку юніта словами (`broodEffect` ядра); демон без особливості — undefined. */
export function broodEffectText(u: Pick<Unit, 'brood' | 'champion' | 'kind'>): string | undefined {
  if (u.brood === undefined || !broodCarrier(u)) return undefined;
  return broodEffectOfText(u.brood, u.champion === true ? CHAMPION_BROOD_MULT : 1);
}

/** Особливість виводку (`broodEffectOf` ядра) мовою інтерфейсу. */
export function broodEffectOfText(brood: BroodId, m = 1): string {
  const d = ENEMY_BROODS[brood];
  if (d.damage > 0) return t('brood.damage', { n: d.damage * m });
  if (d.armor > 0) return t('brood.armor', { n: d.armor * m });
  return t('brood.evade', { n: Math.round((1 - d.evade) * m * 100) });
}
