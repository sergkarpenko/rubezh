// src/core/new-game-plus.ts
// п33.2 (ADR-0265 п. 1–3; рішення власника на п33.2 — опис PR): «Нова гра+» — нова партія після третьої перемоги.
// Переходять три ветерани з найвищим званням (звання, досвід, роль, гілки; здоров'я повне, без спорядження) і вивчені
// протоколи, крім ключових («Анатомія Розриву», «Пеленг брами», «Ключ брами» — шлях до Брами й сюжетні картки);
// гроші, база, союзники, доктрина й наука (штат, пул, трофеї) — з нуля. Щабель — на 1 вище (не вище NG_PLUS_MAX);
// що він змінює в боях і загрозі — ngEnemies / ngThreatDelta (campaign.ts).
// Ростер — id s1..sN заново: ветерани першими, далі новобранці до STARTING_ROSTER_SIZE.
// ADR-0002: чисте ядро без DOM; ADR-0003: без кидків RNG — новий сід (наступний після сіду партії), порядок
// ветеранів — звання, далі досвід, далі місце в ростері.

import { NG_PLUS_MAX, ngTier, type CampaignState } from './campaign';
import { rankOf } from './career';
import { KEY_PROJECTS, LAB_EXTENSION_PROJECT, type ProjectId } from './research';
import { createParty, type Party } from './save';
import { STARTING_ROSTER_SIZE, recruitSoldier, type Roster } from './squad';
import type { SoldierCareer } from './career';
import { equipKeyItem, equipWeapon, unequipItem, type ItemSlot, type WorkshopState } from './workshop';
import type { Unit } from './combat';

// Глибока копія простих даних (юніт, кар'єра, «Кузня» — ті самі об'єкти, що й у сейві JSON).
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const NG_PLUS_VETERANS = 3; // ADR-0265 п. 2: три ветерани з найвищим званням

/** «Нова гра+» відкрита: кампанію виграно третьою перемогою (над Аватаром Голосу). */
export function canStartNewGamePlus(c: Pick<CampaignState, 'status' | 'third'>): boolean {
  return c.status === 'перемога' && c.third?.victoryDay !== undefined;
}

/** Щабель наступної «Нової гри+» (на 1 вище, не вище NG_PLUS_MAX). */
export function nextNgTier(c: Pick<CampaignState, 'ngPlus'>): number {
  return Math.min(NG_PLUS_MAX, ngTier(c) + 1);
}

/** Ветерани, що переходять: живі бійці ростеру за званням, далі досвідом, далі місцем у ростері — перші NG_PLUS_VETERANS. */
export function ngVeterans(party: Pick<Party, 'roster'>): Unit[] {
  const { soldiers, careers } = party.roster;
  const xp = (u: Unit): number => careers[u.id]?.xp ?? 0;
  return soldiers
    .map((u, i) => ({ u, i }))
    .sort((a, b) => rankOf(xp(b.u)) - rankOf(xp(a.u)) || xp(b.u) - xp(a.u) || a.i - b.i)
    .slice(0, NG_PLUS_VETERANS)
    .map((x) => x.u);
}

/** Протоколи, що переходять: вивчені, крім ключових (KEY_PROJECTS), у порядку вивчення. */
export function ngProtocols(party: Pick<Party, 'research'>): ProjectId[] {
  const key = new Set<string>(KEY_PROJECTS.map((p) => p.id));
  return party.research.completed.filter((id) => !key.has(id));
}

// Копія ветерана без спорядження: предмети й зброю «Кузні» знято тими самими функціями, що й на геосцені (прирости
// броні й ока повертаються), на копії «Кузні» попередньої партії; здоров'я — повне.
function strippedVeteran(src: Unit, workshop: WorkshopState): Unit {
  const u: Unit = clone(src);
  const eq = workshop.equipped[u.id];
  if (eq !== undefined) {
    for (const slot of Object.keys(eq) as (keyof typeof eq)[]) {
      if (slot === 'weapon' || slot === 'mod' || eq[slot] !== true) continue;
      unequipItem(workshop, u, equipKeyItem(slot as ItemSlot));
    }
    if (workshop.equipped[u.id]?.weapon !== undefined) equipWeapon(workshop, u, 'rifle');
  }
  u.hp = u.maxHp;
  u.ap = u.maxAp;
  return u;
}

/** Нова партія «Нової гри+» з виграної кампанії. Попередня партія не змінюється. Не та кампанія — throw. */
export function createNewGamePlus(prev: Party): Party {
  if (!canStartNewGamePlus(prev.campaign)) throw new Error('«Нова гра+» відкривається після третьої перемоги');
  const preset = prev.campaign.preset;
  const party = createParty(prev.seed + 1, preset);
  party.campaign.ngPlus = nextNgTier(prev.campaign);
  // протоколи: «Розширення лабораторії» дає слот, як і при вивченні (completeProject, research.ts)
  const protocols = ngProtocols(prev);
  party.research.completed = protocols;
  if (protocols.includes(LAB_EXTENSION_PROJECT)) party.research.slots += 1;
  // ростер: ветерани, далі новобранці до STARTING_ROSTER_SIZE; id — s1..sN заново (сюжетна картка «перша втрата»
  // шукає загиблого серед s1..s{hired}), імена й позивні новобранців — з пулу після найнятих у попередній партії
  // (не повторюють імен ветеранів)
  const workshop: WorkshopState = clone(prev.workshop);
  const roster = party.roster;
  roster.soldiers = [];
  roster.careers = {};
  roster.hospital = {};
  const add = (u: Unit, career: SoldierCareer): void => {
    u.id = 's' + (roster.soldiers.length + 1);
    roster.soldiers.push(u);
    roster.careers[u.id] = career;
  };
  for (const v of ngVeterans(prev)) add(strippedVeteran(v, workshop), clone(prev.roster.careers[v.id]));
  const pool: Roster = { soldiers: [], hired: prev.roster.hired, hospital: {}, careers: {} };
  while (roster.soldiers.length < STARTING_ROSTER_SIZE) {
    const u = recruitSoldier(pool, preset);
    add(u, pool.careers[u.id]);
  }
  roster.hired = roster.soldiers.length;
  // підказки й навчання гравець уже пройшов
  party.hints = { ...prev.hints };
  return party;
}
