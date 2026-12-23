// src/core/doctrine.ts
// п30.3 (ADR-0248; ADR-0246 п. 12, рішення власника «Три, як в ADR» і «Три, вибір обов'язковий»): доктрина загону —
// одна на партію, обирається сюжетною карткою з трьома варіантами після DOCTRINE_WINS виграних місій; другий щабель
// тієї самої доктрини — з входом у другу мету (після перемоги над Брамою). Бонуси — постійні й числові, без нових дій
// бійця і без рукопашної (побажання власника після Т.191):
// «Штурм» — штурмовики +2 AP за хід; щабель 2 — «Шквал» +10 % точності.
// «Дозор» — снайпери й «Голка» +10 % точності; щабель 2 — дозор загону зі штрафом ×0,85 замість ×0,7.
// «Техномагія» — «Польова допомога» медика +2 HP (+5 замість +3); щабель 2 — медик без «Регенеративного гелю» дістає його на бій.
// Ядро бою знає лише числа (BattleDoctrine, combat.ts): їх готує deployDoctrine з ролей і зброї загону.
// ADR-0002: чисте ядро; ADR-0003: RNG не викликається.

import { entryOf } from './lookup';
import type { BattleDoctrine, Unit, UnitItems, UnitRole } from './combat';
import type { SoldierRole } from './career';
import { SHOTGUN, SNIPER_RIFLE } from './weapons';
import { careerOf, type Roster } from './squad';

export const DOCTRINE_IDS = ['assault', 'watch', 'techno'] as const;
export type DoctrineId = (typeof DOCTRINE_IDS)[number];

export const DOCTRINE_WINS = 3; // картка доктрини — після 3-ї виграної місії (mission_won чи incident_won)
export const DOCTRINE_ASSAULT_AP = 2; // «Штурм»: штурмовики +2 AP за хід
export const DOCTRINE_ACCURACY = 0.1; // «Дозор» (снайпери й «Голка»), «Штурм» II («Шквал»): +10 % точності
export const DOCTRINE_OVERWATCH = 0.85; // «Дозор» II: штраф дозору загону
export const DOCTRINE_AID_BONUS = 2; // «Техномагія»: «Польова допомога» +2 HP

/** Роль, якій служить доктрина (правило бота — доктрина найчисленнішої ролі загону). */
const DOCTRINE_ROLE: Record<DoctrineId, SoldierRole> = { assault: 'assault', watch: 'sniper', techno: 'medic' };

/** Щабель доктрини: 0 — не обрано; 1 — обрано; 2 — партія вже в другій меті. */
export function doctrineTier(c: { doctrine?: DoctrineId; second?: unknown }): 0 | 1 | 2 {
  if (c.doctrine === undefined) return 0;
  return c.second !== undefined ? 2 : 1;
}

/**
 * Числа доктрини на бій (null — доктрини немає чи вона в цьому загоні нічого не дає). Щабель 2 «Техномагії» дописує
 * «Регенеративний гель» (`medkit`) з позначкою gift у копію витратників бою (items) медикові без нього — settleConsumables його не лишає.
 */
export function deployDoctrine(
  c: { doctrine?: DoctrineId; second?: unknown },
  squad: readonly Unit[],
  roles: Record<string, UnitRole> | null | undefined,
  items?: Record<string, UnitItems>
): BattleDoctrine | null {
  const tier = doctrineTier(c);
  if (tier === 0) return null;
  const role = (u: Unit): SoldierRole | undefined => roles?.[u.id]?.role;
  const d: BattleDoctrine = {};
  const ap: Record<string, number> = {};
  const acc: Record<string, number> = {};
  for (const u of squad) {
    if (c.doctrine === 'assault') {
      if (role(u) === 'assault') ap[u.id] = DOCTRINE_ASSAULT_AP;
      if (tier === 2 && u.weapon.name === SHOTGUN.name) acc[u.id] = DOCTRINE_ACCURACY;
    } else if (c.doctrine === 'watch') {
      if (role(u) === 'sniper' || u.weapon.name === SNIPER_RIFLE.name) acc[u.id] = DOCTRINE_ACCURACY;
    } else if (tier === 2 && items !== undefined && role(u) === 'medic') {
      const own = entryOf(items, u.id); // п53.3: боєць без витратників запису не має
      if (!own?.medkit) items[u.id] = { ...(own ?? { grenade: false }), medkit: true, gift: true };
    }
  }
  if (Object.keys(ap).length > 0) d.ap = ap;
  if (Object.keys(acc).length > 0) d.acc = acc;
  if (c.doctrine === 'watch' && tier === 2) d.overwatch = DOCTRINE_OVERWATCH;
  if (c.doctrine === 'techno') d.aid = DOCTRINE_AID_BONUS;
  return Object.keys(d).length > 0 ? d : null;
}

/** Правило бота (ADR-0246 п. 15): доктрина найчисленнішої ролі живих бійців; нічия — порядок DOCTRINE_IDS.
 * п73.2 (ADR-0340 п. 9): рунників не рахує — доктрини для них немає. */
export function botDoctrine(roster: Pick<Roster, 'soldiers' | 'careers'>): DoctrineId {
  const count: Record<SoldierRole, number> = { assault: 0, sniper: 0, medic: 0, runesmith: 0 };
  for (const s of roster.soldiers) {
    const r = careerOf(roster, s.id)?.role;
    if (r) count[r] += 1;
  }
  return DOCTRINE_IDS.reduce((a, id) => (count[DOCTRINE_ROLE[id]] > count[DOCTRINE_ROLE[a]] ? id : a));
}
