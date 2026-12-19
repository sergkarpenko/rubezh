// src/core/economy.ts
// Фаза 4 (П4.2): економіка партії — баланс, надходження, витрати.
// ADR-0002: Чисте ядро логіки без DOM/Canvas
// ADR-0003: Детермінізм — жодного RNG: усі надходження детерміновані
// ADR-0021: Економіка: гроші, найм, лікарня, банкрутство
//
// Гроші — окремий стан партії (EconomyState) поруч із GeoState і Roster
// (патерн ізоляції ADR-0008): geo.ts нічого не знає про економіку; economy.ts
// читає лише час геосцени (geoDay) і не витягує geo.rng — траєкторія
// геосцени не залежить від грошей. Цикл шару застосунку (П4.5):
//   geoTick(geo) → economyTick(econ, geo) — на кожен тік геосцени;
//   після перемоги в місії — creditMissionBonus(econ, briefing.kind);
//   найм (П4.3, squad.ts) — spend(econ, HIRE_PRICE).
// Дотація нараховується за кожну ЗАВЕРШЕНУ добу (межа дня: geoDay зріс);
// премія — за тип НЛО лише за перемогу; списання — лише при достатку.

import { RuleError } from './rules';
import { geoDay, type GeoState, type ProbeKind } from './geo';
import { type DifficultyPreset, DEFAULT_PRESET, DIFFICULTY_MULTIPLIERS } from './campaign';
import { SLUMS_HIRE_PCT, TRUST_TOTAL_MAX, bonusActive, bonusPct, type Regions } from './regions';

export const START_MONEY = 300; // стартовий баланс партії (ADR-0021)
export const DAILY_ALLOWANCE = 75; // дотація за завершену добу геосцени (П8.6: 100 → 75)
export const HIRE_PRICE = 100; // базова ціна найму одного солдата (ADR-0021)

// П11.8 (тунінг за симуляціями, docs/reports/p11.8-tuning.md): ціна найму
// солдата синхронізована з economyMultiplier пресету (ADR-0058 «множники
// діють лише на коштовність»; досі flat 100 — виняток із часів П4.3).
// Вердикт власника 2026-10-18: комбо-B probe-гріду — «легкий» 120, «норма»
// 100, «складний» 90. Дефолт «норма» — старі виклики без змін траєкторій.
// п23.2 (ADR-0193): бонус «Нетрі» — ×0,8 (SLUMS_HIRE_PCT), одне округлення; без regions — як до п23.2.
// п25.2 (ADR-0208): hireCut — знижка «Казарми» у відсотках (hireCutPct плану бази), те саме одне округлення;
// 0 — як до п25.2.
export function hirePrice(preset: DifficultyPreset = DEFAULT_PRESET, regions?: Regions, hireCut = 0): number {
  const mult = DIFFICULTY_MULTIPLIERS[preset].economyMultiplier;
  const slums = bonusActive(regions, 'south');
  if (!slums && hireCut === 0) return Math.round(HIRE_PRICE * mult);
  const slumsPct = bonusPct(regions, 'south', SLUMS_HIRE_PCT); // п30.3 (ADR-0248): покровитель — ×0,6
  if (hireCut === 0) return Math.round((HIRE_PRICE * mult * slumsPct) / 100);
  return Math.round((HIRE_PRICE * mult * (slums ? slumsPct : 100) * (100 - hireCut)) / 10000);
}

// Премія за перемогу в місії за тип НЛО (ADR-0021): важча ціль — більша премія.
// П8.6 (тунінг за симуляціями, docs/reports/p8.6-tuning.md): премії знижено — у базовій
// лінії П8.5 дохід стабільно перевищував витрати (крива грошей монотонно зростала,
// «норма» 4649 на Д30). Нижчі премії роблять поразки відчутними (нуль премії при
// живих витратах на найм) — банкрутство настає при серії невдач, а не лише на старті.
export const MISSION_BONUS: Record<ProbeKind, number> = {
  розвідник: 110,
  збирач: 170,
};
// П7.6 (ADR-0032): премія за збиття НЛО у повітрі перехопленням — окрема стаття доходу,
// поверх премії за тактичну місію на місці падіння. П8.6: піднято (75/150 → 125/210) —
// кожне збиття відчутніше винагороджується; перехоплення лишається мінорною, але
// прибутковою статтєю (запусків ~2.8 за 30 діб — геометрія радара, geo.ts).
export const SHOT_DOWN_BONUS: Record<ProbeKind, number> = {
  розвідник: 125,
  збирач: 210,
};

// Т.7: фактичні суми за пресетом (множник економіки, ADR-0033/0058) — єдине
// джерело і для нарахувань нижче, і для текстів шару відображення (урок П9.1:
// числа в розмітці дрейфують; патерн hirePrice). Математика без змін.
// п19.2 (ADR-0159 п. 12): дотація — сума часток регіонів за довірою: округлення
// (75 × множник × Σ довір / 400); за повної довіри (400) — та сама формула, що й до фази 19.
// п30.2 (ADR-0247): pct — відсоток дотації від союзника-куратора (allowancePct); 100 — як раніше, одне округлення.
export function dailyAllowance(preset: DifficultyPreset = DEFAULT_PRESET, trust: number = TRUST_TOTAL_MAX, pct = 100): number {
  const base = DAILY_ALLOWANCE * DIFFICULTY_MULTIPLIERS[preset].economyMultiplier;
  if (pct !== 100) return Math.round((base * Math.max(0, Math.min(TRUST_TOTAL_MAX, trust)) * pct) / (TRUST_TOTAL_MAX * 100));
  if (trust >= TRUST_TOTAL_MAX) return Math.round(base);
  return Math.round((base * Math.max(0, trust)) / TRUST_TOTAL_MAX);
}

// п23.4 (ADR-0192 п. 12, кандидат): премія за виграний інцидент — між розвідником і збирачем, × множник пресету.
export const INCIDENT_BONUS = 140;
export function incidentBonus(preset: DifficultyPreset = DEFAULT_PRESET): number {
  return Math.round(INCIDENT_BONUS * DIFFICULTY_MULTIPLIERS[preset].economyMultiplier);
}
export function creditIncidentBonus(state: EconomyState, preset: DifficultyPreset = DEFAULT_PRESET): void {
  const amount = incidentBonus(preset);
  state.money += amount;
  state.log.push({ type: 'incident_bonus', amount });
}

export function missionBonus(kind: ProbeKind, preset: DifficultyPreset = DEFAULT_PRESET): number {
  return Math.round(MISSION_BONUS[kind] * DIFFICULTY_MULTIPLIERS[preset].economyMultiplier);
}

export type EconomyEvent =
  | { type: 'allowance'; day: number; amount: number }
  | { type: 'mission_bonus'; kind: ProbeKind; amount: number }
  | { type: 'incident_bonus'; amount: number } // п23.4
  | { type: 'shot_down_bonus'; kind: ProbeKind; amount: number }
  | { type: 'story_bonus'; amount: number } // п27.2 (ADR-0221): кредити з вибору на сюжетній картці
  | { type: 'generator'; day: number; amount: number } // п66.2 (ADR-0327): «Ефірний генератор» за добу
  | { type: 'spend'; amount: number };

export interface EconomyState {
  money: number;
  lastAllowanceDay: number; // остання доба, за яку дотацію вже нараховано
  log: EconomyEvent[]; // надходження/витрати для панелі фінансів (П4.5)
}

export function createEconomy(preset: DifficultyPreset = DEFAULT_PRESET): EconomyState {
  const multipliers = DIFFICULTY_MULTIPLIERS[preset];
  return {
    money: Math.round(START_MONEY * multipliers.economyMultiplier),
    lastAllowanceDay: 0,
    log: [],
  };
}

// Тік економіки разом із геосценою: нарахувати дотацію за кожну добу,
// що завершилась з моменту останнього нарахування. День N завершено,
// коли geoDay(geo) > N (доба = 48 тіків). Повторний виклик без нових
// завершених діб — no-op (захист від подвійного нарахування).
// п19.2: trust — Σ довір регіонів (totalTrust); без нього — повна довіра.
export function economyTick(
  state: EconomyState,
  geo: GeoState,
  preset: DifficultyPreset = DEFAULT_PRESET,
  trust: number = TRUST_TOTAL_MAX,
  pct = 100 // п30.2: allowancePct кампанії
): void {
  const completedDays = geoDay(geo) - 1;
  const effectiveAllowance = dailyAllowance(preset, trust, pct);
  while (state.lastAllowanceDay < completedDays) {
    state.lastAllowanceDay += 1;
    state.money += effectiveAllowance;
    state.log.push({ type: 'allowance', day: state.lastAllowanceDay, amount: effectiveAllowance });
  }
}

// Премія за перемогу в місії за тип НЛО (поразка премії не дає — ADR-0021).
// Викликає шар застосунку один раз після mission_won; тип — із briefing.kind.
export function creditMissionBonus(state: EconomyState, kind: ProbeKind, preset: DifficultyPreset = DEFAULT_PRESET): void {
  const amount = missionBonus(kind, preset);
  state.money += amount;
  state.log.push({ type: 'mission_bonus', kind, amount });
}

// П7.6 (ADR-0032): премія за збиття НЛО у повітрі перехопленням — відрізняється від премії
// за тактичну місію (окрема стаття доходу, константи SHOT_DOWN_BONUS вище).
export function creditShotDownBonus(state: EconomyState, kind: ProbeKind, preset: DifficultyPreset = DEFAULT_PRESET): void {
  const baseAmount = SHOT_DOWN_BONUS[kind];
  const multipliers = DIFFICULTY_MULTIPLIERS[preset];
  const amount = Math.round(baseAmount * multipliers.economyMultiplier);
  state.money += amount;
  state.log.push({ type: 'shot_down_bonus', kind, amount });
}

// Списати гроші (найм у П4.3; сума валідується — ціла і додатна).
// Грошей менше суми → помилка: банкрутство відстежує окрема умова (П4.4),
// але списання в мінус неможливе за визначенням.
export function spend(state: EconomyState, amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error('Сума витрат має бути цілим числом більше 0');
  }
  if (state.money < amount) {
    throw new RuleError('money.lack', { n: state.money, m: amount });
  }
  state.money -= amount;
  state.log.push({ type: 'spend', amount });
}
