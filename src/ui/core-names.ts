// п55.3в (Т.537, ADR-0301 п. 9–10): назви з ядра мовою інтерфейсу. Каталоги (предмети, зброя, протоколи, вороги,
// спеціалізації, звання, розвилки) — за ідентифікатором (`i18n/*/catalog.ts`); імена, позивні й біографії, що
// лежать у сейві рядками, — за індексом у пулі ядра (`pooled`, `i18n/*/people.ts`), рядок поза пулом — як є. Українською
// кожна функція віддає рівно той рядок, що й ядро (`itemName`, `projectName`, `missingTrophies` …).

import { hasKey, pooled, t, type Pool } from './i18n';
import type { ItemId, WorkshopOrder } from '../core/workshop';
import type { WeaponId } from '../core/weapons';
import { BASE_KINDS, type EnemyKind } from '../core/enemies';
import type { ProjectId, ScientistSpec, TrophyCost, TrophyStore } from '../core/research';
import type { CareerBranch } from '../core/career';

// ключ каталогу; ідентифікатор поза каталогом (сейв не звіряє чергу «Кузні» й протоколи з каталогом, п53.3) — як є,
// як `itemName` / `projectName` ядра
const known = (key: string, id: string): string => (hasKey(key) ? t(key) : id);
export const itemText = (id: ItemId): string => known(`item.${id}`, id);
export const weaponText = (id: WeaponId): string => known(`weapon.${id}`, id);
export const projectText = (id: ProjectId): string => known(`project.${id}`, id);
export const enemyText = (kind: EnemyKind): string => t(`enemy.${kind}`);
export const specText = (spec: ScientistSpec): string => t(`spec.${spec}`);
export const branchText = (branch: CareerBranch): string => t(`branch.${branch}`);

const RANK_KEYS = ['rank.0', 'rank.1', 'rank.2', 'rank.3'] as const;
/** Звання за індексом (0 — «Рекрут»); поза переліком — найвище. */
export const rankText = (rank: number): string => t(RANK_KEYS[Math.min(Math.max(rank, 0), RANK_KEYS.length - 1)] ?? 'rank.0');

/** Назва замовлення «Кузні» (`orderName` ядра): перехоплювач або виріб. */
export const orderText = (o: Pick<WorkshopOrder, 'id'>): string => (o.id === 'interceptor' ? t('order.interceptor') : itemText(o.id));

/** «Бракує трофеїв: демон 0 з 6, …» (`missingTrophies` ядра) — мовою інтерфейсу; трофеїв досить — undefined. */
export function trophyLackText(trophies: TrophyStore, cost: TrophyCost | undefined): string | undefined {
  if (!cost) return undefined;
  const lacks = BASE_KINDS.filter((k) => (cost[k] ?? 0) > trophies[k]).map((k) =>
    t('trophy.count', { name: enemyText(k).toLowerCase(), n: trophies[k], max: cost[k] ?? 0 })
  );
  const champ = trophies.champion ?? 0;
  if ((cost.champion ?? 0) > champ) lacks.push(t('trophy.count', { name: t('trophy.champion'), n: champ, max: cost.champion ?? 0 }));
  return lacks.length > 0 ? t('trophy.lack', { list: lacks.join(', ') }) : undefined;
}

// Ім'я з пулу з номером кола («Іван 2», `soldierName` ядра): основа — з пулу, номер — як є; поза пулом — як є.
function nameText(pool: Pool, name: string): string {
  const whole = pooled(pool, name);
  if (whole !== null) return whole;
  const m = /^(?<stem>.+)(?<round> \d+)$/.exec(name)?.groups;
  const base = m?.stem === undefined ? null : pooled(pool, m.stem);
  return base === null ? name : base + (m?.round ?? '');
}

/** Ім'я оперативника (рядок сейва) мовою інтерфейсу; не з пулу — як є. */
export const soldierNameText = (name: string): string => nameText('soldier', name);
/** Ім'я техноманта (рядок сейва) мовою інтерфейсу; не з пулу — як є. */
export const scientistNameText = (name: string): string => nameText('scientist', name);
/** Позивний оперативника (рядок сейва); не з пулу — як є. */
export const callsignText = (callsign: string): string => nameText('callsign', callsign); // з номером кола, як `fromPool` ядра
/** Біографія оперативника (рядок сейва); не з пулу — як є. */
export const bioText = (bio: string): string => pooled('bio', bio) ?? bio;
