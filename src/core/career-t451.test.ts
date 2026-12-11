// src/core/career-t451.test.ts — Т.451 (п46.3, ADR-0286): живі мутанти career.ts (прогін п46.1 — 76,7 %).
// Пули позивних і біографій, назви й ефекти гілок — тексти власника: відбиток таблиць (main `ceb182c`) ловить
// випадково зіпсований рядок; навмисна правка тексту оновлює відбиток тим самим PR. Далі — межі звань, приростів,
// розвилок, відмінків і рядка втрати.
import { describe, expect, it } from 'vitest';
import { makeUnit } from './combat';
import {
  BIOGRAPHIES,
  BRANCH_EFFECTS,
  BRANCH_NAMES,
  CALLSIGNS,
  CAREER_TREE,
  HARDENED_HP_BONUS,
  RANK_NAMES,
  RANK_THRESHOLDS,
  SOLDIER_ROLES,
  TACTICIAN_AP_BONUS,
  applyBranchBonus,
  applyRankBonus,
  awaitingBranch,
  awaitingRole,
  branchOptions,
  lossLine,
  newCareer,
  pluralUk,
  rankOf,
  settleCareer,
  xpToNextRank,
  type SoldierCareer,
} from './career';

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const unit = (init: Partial<Parameters<typeof makeUnit>[0]> = {}) => makeUnit({ id: 's1', side: 'player', pos: { x: 0, y: 0 }, ...init });
const career = (over: Partial<SoldierCareer> = {}): SoldierCareer => ({ ...newCareer(0), ...over });

describe("Т.451: тексти кар'єри — відбиток таблиць", () => {
  it('позивні, біографії, звання, гілки — як у main', () => {
    expect([CALLSIGNS.length, new Set(CALLSIGNS).size, BIOGRAPHIES.length]).toEqual([60, 60, 12]);
    expect(fnv(CALLSIGNS.join('|'))).toBe('688a2b91');
    expect(fnv(BIOGRAPHIES.join('|'))).toBe('5b3b9062');
    expect(RANK_NAMES).toEqual(['Рекрут', 'Боєць', 'Сержант', 'Ветеран']);
    expect(fnv(JSON.stringify([BRANCH_NAMES, BRANCH_EFFECTS, CAREER_TREE]))).toBe('7e104ffa');
    expect(SOLDIER_ROLES).toEqual(['assault', 'sniper', 'medic']);
  });
});

describe('Т.451: новобранець за номером найму', () => {
  it('позивний з номером кола понад пул, біографія — по колу без номера', () => {
    expect(newCareer(0)).toEqual({ callsign: 'Крук', bio: BIOGRAPHIES[0], xp: 0, missions: 0, killsCounted: 0, role: null });
    expect(newCareer(59).callsign).toBe('Ґрафіт');
    expect(newCareer(60).callsign).toBe('Крук 2');
    expect(newCareer(61).callsign).toBe('Шрам 2');
    expect(newCareer(120).callsign).toBe('Крук 3');
    expect(newCareer(11).bio).toBe(BIOGRAPHIES[11]);
    expect(newCareer(12).bio).toBe(BIOGRAPHIES[0]);
    expect(newCareer(25).bio).toBe(BIOGRAPHIES[1]);
  });
});

describe('Т.451: звання й прирости', () => {
  it('rankOf і xpToNextRank — рівно на порогах і перед ними', () => {
    expect(RANK_THRESHOLDS).toEqual([0, 2, 5, 9]);
    expect([0, 1, 2, 4, 5, 8, 9, 30].map(rankOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([0, 1, 2, 4, 5, 8, 9, 30].map(xpToNextRank)).toEqual([2, 1, 3, 1, 4, 1, null, null]);
  });

  it('applyRankBonus: 0 і менше — без змін; 2 звання — +2 HP і +0,06 точності з округленням до сотих', () => {
    const u = unit({ hp: 7, maxHp: 10, firingAccuracy: 0.6 });
    applyRankBonus(u, 0);
    applyRankBonus(u, -1);
    expect([u.hp, u.maxHp, u.firingAccuracy]).toEqual([7, 10, 0.6]);
    applyRankBonus(u, 2);
    expect([u.hp, u.maxHp, u.firingAccuracy]).toEqual([9, 12, 0.66]);
    applyRankBonus(u, 1);
    expect(u.firingAccuracy).toBe(0.69);
    const tail = unit({ firingAccuracy: 0.123 });
    applyRankBonus(tail, 0); // 0 звань — без округлення точності
    expect(tail.firingAccuracy).toBe(0.123);
  });

  it('settleCareer: місія + вбивства цієї місії; перескок звань — повертає число кроків', () => {
    const u = unit({ kills: 3 });
    const c = career({ killsCounted: 0 });
    expect(settleCareer(u, c)).toBe(1); // xp 0 → 4: «Боєць»
    expect([c.xp, c.missions, c.killsCounted, u.maxHp]).toEqual([4, 1, 3, 11]);
    u.kills = 7;
    expect(settleCareer(u, c)).toBe(2); // 4 → 9: «Сержант» і «Ветеран»
    expect([c.xp, c.missions, c.killsCounted, u.maxHp, u.firingAccuracy]).toEqual([9, 2, 7, 13, 0.69]);
    expect(settleCareer(u, c)).toBe(0); // 9 → 10, найвище звання
    expect([c.xp, c.missions, u.maxHp]).toEqual([10, 3, 13]);
  });
});

describe("Т.451: розвилки кар'єри", () => {
  it('awaitingRole — з «Бійця» без ролі', () => {
    expect(awaitingRole(career({ xp: 1 }))).toBe(false);
    expect(awaitingRole(career({ xp: 2 }))).toBe(true);
    expect(awaitingRole(career({ xp: 2, role: 'medic' }))).toBe(false);
  });

  it('awaitingBranch — без ролі нічого; далі «Сержант», потім «Ветеран»', () => {
    expect(awaitingBranch(career({ xp: 9 }))).toBeNull();
    expect(awaitingBranch(career({ xp: 4, role: 'sniper' }))).toBeNull();
    expect(awaitingBranch(career({ xp: 5, role: 'sniper' }))).toBe('sergeant');
    expect(awaitingBranch(career({ xp: 9, role: 'sniper' }))).toBe('sergeant');
    expect(awaitingBranch(career({ xp: 8, role: 'sniper', branches: { sergeant: 'hunter' } }))).toBeNull();
    expect(awaitingBranch(career({ xp: 9, role: 'sniper', branches: { sergeant: 'hunter' } }))).toBe('veteran');
    expect(awaitingBranch(career({ xp: 9, role: 'sniper', branches: { sergeant: 'hunter', veteran: 'tactician' } }))).toBeNull();
  });

  it('branchOptions — спеціалізації ролі; без ролі — порожньо; «Ветеран» — навички', () => {
    expect(branchOptions(career({ role: 'medic' }), 'sergeant')).toEqual(['surgeon', 'rescuer']);
    expect(branchOptions(career({ role: 'assault' }), 'sergeant')).toEqual(['breakthrough', 'plating']);
    expect(branchOptions(career(), 'sergeant')).toEqual([]);
    expect(branchOptions(career(), 'veteran')).toEqual(['hardened', 'tactician']);
  });

  it('applyBranchBonus: «Панцир» — броня +1 (і поверх наявної), «Загартований» — HP, «Тактик» — AP, решта — нічого', () => {
    const a = unit();
    applyBranchBonus(a, 'plating');
    expect(a.armor).toBe(1);
    const b = unit({ armor: 2 });
    applyBranchBonus(b, 'plating');
    expect(b.armor).toBe(3);
    const h = unit({ hp: 6, maxHp: 10, ap: 4, maxAp: 10 });
    applyBranchBonus(h, 'hardened');
    expect([h.hp, h.maxHp, h.ap, h.maxAp, h.armor]).toEqual([6 + HARDENED_HP_BONUS, 10 + HARDENED_HP_BONUS, 4, 10, undefined]);
    const t = unit({ hp: 6, maxHp: 10, ap: 4, maxAp: 10 });
    applyBranchBonus(t, 'tactician');
    expect([t.hp, t.maxHp, t.ap, t.maxAp]).toEqual([6, 10, 4 + TACTICIAN_AP_BONUS, 10 + TACTICIAN_AP_BONUS]);
    for (const br of ['breakthrough', 'hunter', 'sentinel', 'surgeon', 'rescuer'] as const) {
      const u = unit();
      applyBranchBonus(u, br);
      expect(u).toEqual(unit());
    }
  });
});

describe('Т.451: відмінки й рядок втрати', () => {
  it('pluralUk — 1, 2–4, 5–20, 11–14, 21–24, 111–114', () => {
    const f = (n: number) => pluralUk(n, 'a', 'b', 'c');
    expect([0, 1, 2, 4, 5, 10, 11, 12, 14, 15, 21, 22, 24, 25, 101, 111, 112, 114, 122].map(f).join('')).toBe('cabbccccccabbcacccb');
  });

  it('lossLine — звання з малої, місії з фатальною, усі вбивства', () => {
    const u = unit({ kills: 1 });
    expect(lossLine(u, career({ xp: 5, missions: 0 }))).toBe('✝ Втрата: сержант «Крук» — 1 місія, 1 вбивство');
    u.kills = 12;
    expect(lossLine(u, career({ xp: 0, missions: 3, callsign: 'Оса' }))).toBe('✝ Втрата: рекрут «Оса» — 4 місії, 12 вбивств');
    u.kills = 2;
    expect(lossLine(u, career({ xp: 9, missions: 10, callsign: 'Хром' }))).toBe('✝ Втрата: ветеран «Хром» — 11 місій, 2 вбивства');
  });
});
