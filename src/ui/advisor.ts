// src/ui/advisor.ts (п41.2, ADR-0279): поради Куратора Яреми — логіка «яку пораду час показати».
// Рішення власника 09.12.2026 кнопкою «Як радиш · фаза»: сім порад, кожна — один раз, на своїй першій події;
// вимикаються тумблером «Навчання» і кнопкою «Пропустити навчання»; правила гри й баланс не змінюються.
// Ключі порад — `tut-adv-*` у TUT_KEYS (`Party.hints`, без нової версії сейва), тож «Пропустити навчання» і
// `hintsWithoutTutorial` охоплюють їх без окремого коду. Ядро про поради не знає (ADR-0002): факти збирає
// `advisorFacts` зі стану партії лише читанням, правило — чиста `advisorSignal`. Черга й «одна картка за раз» —
// спільні з навчанням (`createTutorial`), вигляд картки (портрет, підпис «Порада», лічильник) — п41.3.
// «Перша подія» (аудит PR #784): факти накопичувальні (журнали, доба), тож на першому знімку партії — нової чи
// завантаженої — те, що вже сталося (місія, поранений, друга доба, витрата), позначаємо показаним без картки; інакше
// партія в розпалі, завантажена після оновлення, дала б кілька порад поспіль про події, що були давно.

import { geoDay } from '../core/geo';
import type { Party, TutKey } from '../core/save';
import { t } from './i18n';

/** Ключ поради Яреми (підмножина ключів навчання). */
export type AdvisorKey = Extract<TutKey, `tut-adv-${string}`>;

const ADVISOR_KEYS: readonly AdvisorKey[] = [
  'tut-adv-probe',
  'tut-adv-landing',
  'tut-adv-trophy',
  'tut-adv-lab',
  'tut-adv-wounded',
  'tut-adv-day',
  'tut-adv-credits',
];

/** Тексти порад 1–7 — рішення власника дослівно (ADR-0279, «Перелік»); числа — з коду ядра. п55.5б (Т.543): словником
 * (`tut-adv-*`), гетерами — мовою інтерфейсу на мить звертання. */
export const ADVISOR_TEXTS = {} as Record<AdvisorKey, string>;
for (const k of ADVISOR_KEYS) Object.defineProperty(ADVISOR_TEXTS, k, { get: () => t(k), enumerable: true });

/** Факти для порад — знімок партії на геосцені (лише читання стану, без RNG і годинника). */
export interface AdvisorFacts {
  probeFlying: boolean; // виявлений зонд у повітрі (порада 1)
  probeLanded: boolean; // виявлений зонд сів — місію можна запустити (порада 2)
  missionDone: boolean; // у журналі є результат місії чи інциденту (порада 3)
  labEmpty: boolean; // у «Лабораторії» немає жодного техноманта (порада 4)
  wounded: boolean; // хтось із загону одужує на базі (порада 5)
  day: number; // доба геосцени, 1.. (порада 6 — з другої доби)
  spent: boolean; // у журналі фінансів є витрата (порада 7): і наймання, і платня техномантам, штраф, втрата при штурмі
}

const MISSION_RESULTS: ReadonlySet<string> = new Set(['mission_won', 'mission_lost', 'mission_evacuated', 'incident_won', 'incident_lost']);

/** Факти порад зі стану партії; партію не змінює. */
export function advisorFacts(p: Party): AdvisorFacts {
  return {
    probeFlying: p.geo.probes.some((x) => x.detected && x.status === 'летить'),
    probeLanded: p.geo.probes.some((x) => x.detected && x.status === 'приземлився'),
    missionDone: p.geo.log.some((e) => MISSION_RESULTS.has(e.type)),
    labEmpty: p.research.scientists.length === 0,
    wounded: Object.keys(p.roster.hospital).length > 0,
    day: geoDay(p.geo),
    spent: p.econ.log.some((e) => e.type === 'spend'),
  };
}

export interface AdvisorSignals {
  show: AdvisorKey[]; // подія сталась — порада в чергу (якщо ще не показано)
  done: AdvisorKey[]; // порада вже не потрібна — позначити показаною, не показуючи
  drop: AdvisorKey[]; // подія минула, поки порада чекала в черзі, — прибрати, не позначаючи (покажеться на наступній)
}

/**
 * Правило порад: перша подія кожної — показати (порядок — перелік власника 1–7).
 * `first` — перший знімок партії (нової чи завантаженої): накопичені події 3, 5–7 сталися раніше — `done` без картки.
 */
export function advisorSignal(f: AdvisorFacts, first = false): AdvisorSignals {
  const show: AdvisorKey[] = [];
  const done: AdvisorKey[] = [];
  const drop: AdvisorKey[] = [];
  const past = first ? done : show;
  (f.probeFlying ? show : drop).push('tut-adv-probe');
  (f.probeLanded ? show : drop).push('tut-adv-landing');
  if (f.missionDone) past.push('tut-adv-trophy');
  // порада 4 — лише поки «Лабораторія» порожня: техноманта вже найнято — радити нема чого
  (f.labEmpty ? show : done).push('tut-adv-lab');
  if (f.wounded) past.push('tut-adv-wounded');
  if (f.day >= 2) past.push('tut-adv-day');
  if (f.spent) past.push('tut-adv-credits');
  return { show, done, drop };
}
