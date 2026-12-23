// src/core/career.ts
// п16.2 (ADR-0147): кар'єра оперативника — позивний, біографія, досвід,
// звання з приростами, роль, рядок втрати.
// ADR-0002: чисте ядро без DOM; ADR-0003: без RNG — пули за порядковим
// номером найму, як пул імен (`SOLDIER_NAMES` у squad.ts).
//
// Звання не зберігається — обчислюється з досвіду (`rankOf`): у сейві немає
// двох джерел правди, міграція сейву v1 (save.ts) дає звання тим самим
// правилом. Прирости звання (HP, точність) пишуться в запис юніта ростеру
// в момент підвищення (`promote`) — ядро бою кар'єри не знає.

import type { BattleRole, RoleSpec, Unit } from './combat';

// Пули позивних і біографій (ADR-0147 п. 16; власник править у рев'ю PR п16.2).
// ADR-0283 (Issue #807): 60 позивних, як пул імен — без збігів з іменами ворогів (ENEMY_NAMES), темами й штатом.
export const CALLSIGNS = [
  'Крук',
  'Шрам',
  'Іскра',
  'Тінь',
  'Сокіл',
  'Байт',
  'Грім',
  'Рись',
  'Кремінь',
  'Мла',
  'Вольт',
  'Оса',
  'Пульс',
  'Ґлітч',
  'Хром',
  'Руна',
  'Вовк',
  'Шифр',
  'Кобра',
  'Імпульс',
  'Сова',
  'Чіп',
  'Лис',
  'Кварц',
  'Беркут',
  'Бінар',
  'Магма',
  'Орел',
  'Ртуть',
  'Фантом',
  'Тесла',
  'Гроза',
  'Сигма',
  'Вихор',
  'Плазма',
  'Нуль',
  'Мантра',
  'Комета',
  'Їжак',
  'Ехо',
  'Факел',
  'Пугач',
  'Скіф',
  'Титан',
  'Фенікс',
  'Сонар',
  'Сталь',
  'Цинк',
  'Квант',
  'Кіготь',
  'Тайфун',
  'Зубр',
  'Дизель',
  'Шершень',
  'Оракул',
  'Мангуст',
  'Вектор',
  'Сапсан',
  'Шаман',
  'Ґрафіт',
];

// п59.2 (ADR-0314 п. 19; аудит PR #1010): останні PILOT_CALLSIGN_POOL позивних — лише пілотам перехоплювачів
// (`pilotCallsign`), бійці беруть решту по колу з номером (`newCareer`) — збігу немає за будь-якого числа наймів.
export const PILOT_CALLSIGN_POOL = 6;
const SOLDIER_CALLSIGNS = CALLSIGNS.slice(0, CALLSIGNS.length - PILOT_CALLSIGN_POOL);

export const BIOGRAPHIES = [
  "Роки в диспетчерській метро — знає тунелі напам'ять.",
  'Майстерня дронів на Подолі, поки не прийшли зонди.',
  'Перший рій пережито в підвалі лікарні.',
  'Студентські роки — кібербезпека, тепер — фазові різаки.',
  'З ночі першої посадки не пропускає жодного сигналу.',
  'Мисливство в Карпатах навчило чекати й не промахуватись.',
  'Родина в евакуації, дім — на лінії з роєм.',
  "Кур'єрські маршрути нічним містом — найкраща школа руху.",
  'Шість років у швидкій — руки не тремтять.',
  "Імплант ока — пам'ять про першу зустріч із демоном.",
  'Аматорський страйкбол колись був грою.',
  'Справжнього імені не знає ніхто — і так краще.',
];

// Звання (ADR-0147 п. 1): індекс 0 — «Рекрут». Пороги досвіду — п16.2,
// остаточні числа підбирає probe п16.5 (ADR-0147 п. 2).
export const RANK_NAMES = ['Рекрут', 'Боєць', 'Сержант', 'Ветеран'] as const;
export const RANK_THRESHOLDS = [0, 2, 5, 9] as const;
export const RANK_HP_BONUS = 1; // +1 до maxHp і hp за кожне звання понад «Рекрут»
export const RANK_ACCURACY_BONUS = 0.03; // +0,03 до точності за кожне звання
export const MISSION_XP = 1; // досвід за пережиту місію (зокрема евакуацію)
export const KILL_XP = 1; // досвід за кожне вбивство в місії
// Звання, з якого оперативник обирає роль (ADR-0147 п. 1).
export const ROLE_RANK = 1;

// Роль — той самий тип, що в ядрі бою (combat.ts, п16.3): копію на місію дає deployRoles (squad.ts).
export type SoldierRole = BattleRole;
export const SOLDIER_ROLES: readonly SoldierRole[] = ['assault', 'sniper', 'medic', 'runesmith'];
// Ролі, які обирає бот партії; порядок — рівність у його правилі (ADR-0147 п. 12): штурмовик → снайпер → медик.
// п73.2 (ADR-0340 п. 19): без рунника до п73.5 — партії бота на сідах гейтів ті самі.
export const BOT_ROLES: readonly SoldierRole[] = ['assault', 'sniper', 'medic'];

// п22.2 (ADR-0182 п. 1, 7; ADR-0183 — рішення власника «А. Підсилення дії ролі»):
// розвилка на кожному званні понад «Рекрута». «Боєць» — роль (як досі), «Сержант» —
// одна з двох спеціалізацій своєї ролі, «Ветеран» — одна з двох навичок.
export const SERGEANT_RANK = 2;
export const VETERAN_RANK = 3;
export type SergeantSpec = RoleSpec;
export type VeteranSkill = 'hardened' | 'tactician';
export type CareerBranch = SergeantSpec | VeteranSkill;
export type BranchTier = 'sergeant' | 'veteran';
// Каталог розвилок: порядок у переліку — рівність у правилі бота (ADR-0182 п. 7).
export const CAREER_TREE: {
  sergeant: Record<SoldierRole, readonly [SergeantSpec, SergeantSpec]>;
  veteran: readonly [VeteranSkill, VeteranSkill];
} = {
  sergeant: {
    assault: ['breakthrough', 'plating'],
    sniper: ['hunter', 'sentinel'],
    medic: ['surgeon', 'rescuer'],
    runesmith: ['bastion', 'keeper'],
  },
  veteran: ['hardened', 'tactician'],
};
// Назви й ефекти — тексти власника (кнопка п22.2); ефекти бою — константи combat.ts.
export const BRANCH_NAMES: Record<CareerBranch, string> = {
  breakthrough: 'Прорив',
  plating: 'Панцир',
  hunter: 'Мисливець',
  sentinel: 'Вартовий',
  surgeon: 'Хірург',
  rescuer: 'Рятівник',
  bastion: 'Бастіон',
  keeper: 'Хранитель',
  hardened: 'Загартований',
  tactician: 'Тактик',
};
export const BRANCH_EFFECTS: Record<CareerBranch, string> = {
  breakthrough: '«Ривок» +6 AP замість +4',
  plating: 'броня 1',
  hunter: '«Точний постріл» — шкода ×2',
  sentinel: 'дозор без штрафу точності',
  surgeon: '«Польова допомога» +5 HP',
  rescuer: '«Польова допомога» двічі за бій',
  bastion: '«Оберіг» поглинає 6',
  keeper: '«Оберіг» двічі за бій',
  hardened: '+2 HP',
  tactician: '+1 AP щоходу',
};
// Прирости гілки в запис юніта ростеру — у мить вибору, як прирости звання.
export const PLATING_ARMOR = 1; // «Панцир»: броня 1 (мінус від кожного влучання, мінімум 1 шкоди)
export const HARDENED_HP_BONUS = 2; // «Загартований»: maxHp і hp +2
export const TACTICIAN_AP_BONUS = 1; // «Тактик»: maxAp +1

export interface CareerBranches {
  sergeant?: SergeantSpec;
  veteran?: VeteranSkill;
}

export interface SoldierCareer {
  callsign: string;
  bio: string;
  xp: number; // очки досвіду за всю кар'єру
  missions: number; // пережиті місії (фатальна — лише в рядку втрати)
  // Вбивства, уже зараховані в досвід: знімок `kills` юніта після останньої
  // місії. `kills` накопичувальний, тож вбивства цієї місії — різниця
  // (ADR-0147 п. 10). Сейв робиться лише між місіями — знімок завжди чинний.
  killsCounted: number;
  role: SoldierRole | null; // роль обирається на званні «Боєць» (п16.3–п16.4)
  branches?: CareerBranches; // п22.2 (сейв v5): без поля — гілок не обрано
}

// Пул за порядковим номером (0-based), понад довжину — з номером кола:
// «Крук», …, «Шершень», «Крук 2»… (як імена, ADR-0147 п. 16; п59.2 — без шести позивних пілотів).
function fromPool(pool: readonly string[], index: number, numbered: boolean): string {
  const base = pool[index % pool.length];
  return numbered && index >= pool.length ? base + ' ' + (Math.floor(index / pool.length) + 1) : base;
}

// Кар'єра новобранця за порядковим номером найму (0-based).
export function newCareer(index: number): SoldierCareer {
  return {
    callsign: fromPool(SOLDIER_CALLSIGNS, index, true),
    bio: fromPool(BIOGRAPHIES, index, false),
    xp: 0,
    missions: 0,
    killsCounted: 0,
    role: null,
  };
}

// Звання за досвідом: найвищий поріг, якого досягнуто (0 — «Рекрут»).
export function rankOf(xp: number): number {
  let rank = 0;
  for (let r = 1; r < RANK_THRESHOLDS.length; r++) if (xp >= RANK_THRESHOLDS[r]) rank = r;
  return rank;
}

// Досвід до наступного звання; null — найвище звання.
export function xpToNextRank(xp: number): number | null {
  const rank = rankOf(xp);
  return rank + 1 < RANK_THRESHOLDS.length ? RANK_THRESHOLDS[rank + 1] - xp : null;
}

// Прирости за `steps` нових звань — у запис юніта ростеру (ADR-0147 п. 10):
// maxHp і hp +1 (тики лікарні рахує applyMissionResult з різниці, вона не
// міняється), точність +0,03 з округленням до сотих (без хвоста 0.63000…01).
export function applyRankBonus(unit: Unit, steps: number): void {
  if (steps <= 0) return;
  unit.maxHp += RANK_HP_BONUS * steps;
  unit.hp += RANK_HP_BONUS * steps;
  unit.firingAccuracy = Math.round((unit.firingAccuracy + RANK_ACCURACY_BONUS * steps) * 100) / 100;
}

// Підсумок місії для уцілілого (зокрема евакуйованого): +1 місія, досвід за
// місію і вбивства цієї місії, прирости нових звань. Повертає кількість нових
// звань (0 — без підвищення; більше 1 — перескочив звання за одну місію).
// п66.2 (ADR-0327): bonusXp — досвід «Тиру» (rangeXp плану бази), поверх досвіду за місію.
export function settleCareer(unit: Unit, career: SoldierCareer, bonusXp = 0): number {
  const before = rankOf(career.xp);
  const missionKills = unit.kills - career.killsCounted;
  career.xp += MISSION_XP + bonusXp + KILL_XP * missionKills;
  career.missions += 1;
  career.killsCounted = unit.kills;
  const steps = rankOf(career.xp) - before;
  applyRankBonus(unit, steps);
  return steps;
}

// Оперативник чекає вибору ролі: звання «Боєць» або вище, ролі ще немає
// (ADR-0147 п. 13; вікно вибору — п16.4).
export function awaitingRole(career: SoldierCareer): boolean {
  return career.role === null && rankOf(career.xp) >= ROLE_RANK;
}

// п22.2: розвилка, що чекає вибору (null — нічого): спершу роль (`awaitingRole`),
// далі «Сержант» — спеціалізація ролі, далі «Ветеран» — навичка. Перескочив
// звання за місію — розвилки по черзі, нижча перша.
export function awaitingBranch(career: SoldierCareer): BranchTier | null {
  if (career.role === null) return null;
  const rank = rankOf(career.xp);
  if (rank >= SERGEANT_RANK && career.branches?.sergeant === undefined) return 'sergeant';
  if (rank >= VETERAN_RANK && career.branches?.veteran === undefined) return 'veteran';
  return null;
}

// Варіанти розвилки: спеціалізації своєї ролі або навички «Ветерана».
export function branchOptions(career: SoldierCareer, tier: BranchTier): readonly CareerBranch[] {
  if (tier === 'veteran') return CAREER_TREE.veteran;
  return career.role === null ? [] : CAREER_TREE.sergeant[career.role];
}

// Прирости гілки в запис юніта ростеру (у мить вибору; сейв несе юніт цілком).
// Решта гілок діє в бою через роль (`deployRoles`, squad.ts).
export function applyBranchBonus(unit: Unit, branch: CareerBranch): void {
  if (branch === 'plating') unit.armor = (unit.armor ?? 0) + PLATING_ARMOR; // п29.9: поверх важкої броні
  if (branch === 'hardened') {
    unit.maxHp += HARDENED_HP_BONUS;
    unit.hp += HARDENED_HP_BONUS;
  }
  if (branch === 'tactician') {
    unit.maxAp += TACTICIAN_AP_BONUS;
    unit.ap += TACTICIAN_AP_BONUS;
  }
}

// Відмінок іменника після числівника: 1 місія, 2 місії, 5 місій, 11 місій, 21 місія.
export function pluralUk(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

// п55.4г (Т.540, ADR-0301 п. 9): втрата даними — звання, позивний, місії й убивства; рядок мовою інтерфейсу будує UI
export interface LossRecord {
  rank: number;
  callsign: string;
  missions: number;
  kills: number;
}

export function lossRecord(unit: Unit, career: SoldierCareer): LossRecord {
  return { rank: rankOf(career.xp), callsign: career.callsign, missions: career.missions + 1, kills: unit.kills };
}

// Рядок втрати (ADR-0147 п. 14, EARS 7): без роду, звання з малої;
// місії — з фатальною (career.missions ще без неї), вбивства — усі за кар'єру.
export function lossLine(unit: Unit, career: SoldierCareer): string {
  const { rank, missions, kills } = lossRecord(unit, career);
  return (
    '✝ Втрата: ' +
    RANK_NAMES[rank].toLowerCase() +
    ' «' +
    career.callsign +
    '» — ' +
    missions +
    ' ' +
    pluralUk(missions, 'місія', 'місії', 'місій') +
    ', ' +
    kills +
    ' ' +
    pluralUk(kills, 'вбивство', 'вбивства', 'вбивств')
  );
}
