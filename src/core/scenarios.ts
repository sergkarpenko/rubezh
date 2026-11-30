// src/core/scenarios.ts
// Т.218 (відгук власника 27.11.2026: «тестувати полний цикл гри нереально, чи можна роботи спеціальні
// сейви, щоб відразу перевірить якісь кінцеві елементи»; рішення «7 віх, кнопка на старті»): сценарії
// для перевірки — бот партії кампанії (`CAMPAIGN_POLICY`) грає з фіксованого сіду до віхи і зупиняється
// перед своїм ходом (`simulateParty` з `until`). Партію збирають у мить вибору (≈ 0,05–0,35 с), а не
// зберігають готовим сейвом: формат і правила завжди поточні, нічого не старіє зі зміною версії сейва.
// Детерміновано (ADR-0003): той самий сід і код — той самий стан.
import { gateOpen } from './assault';
import type { DifficultyPreset } from './campaign';
import type { EnemyKind } from './enemies';
import { missionTargets } from './geo';
import { createMission } from './mission';
import { CAMPAIGN_POLICY, simulateParty } from './party-bot';
import { deserializeParty, serializeParty, type Party } from './save';
import { TRUST_BONUS_MIN } from './regions';

export type ScenarioId = 'kinds' | 'arsenal' | 'assault' | 'gate' | 'gate-retry' | 'edge' | 'fleet';

export interface Scenario {
  id: ScenarioId;
  title: string;
  desc: string;
  seed: number;
  preset: DifficultyPreset;
  until: (p: Readonly<Party>) => boolean;
}

// Межа загрози, з якої склад місії бере всі чотири типи ворогів (`kindsForThreat`, ADR-0155: 8 / 17 / 27).
const ALL_KINDS_THREAT = 27;
const EDGE_THREAT = 90;
const FORGE_PROTOCOLS = ['shotgun', 'mg', 'sniper'] as const;
const landed = (p: Readonly<Party>): boolean => missionTargets(p.geo).length > 0;
// Типи ворогів місії кожного приземленого зонда — склад, як у бою (`createMission` geo не змінює).
// Місія — 2–3 ворогів (`ALIENS_PER_KIND`), тож усі чотири типи разом — лише в штурмі й Брамі.
export function landedKinds(p: Readonly<Party>): Set<EnemyKind>[] {
  return missionTargets(p.geo).map(
    (u) =>
      new Set(
        createMission(p.geo, u.id, { threat: p.campaign.threat })
          .state.units.filter((x) => x.side === 'alien')
          .map((x) => x.kind ?? 'demon')
      )
  );
}

// Сіди й доби — скан сідів 1–30 на «нормі» (Т.218); доба — коли бот доходить до віхи.
// п22.2 (ADR-0183): гілки «Сержанта» й «Ветерана» в бота змінили партії — «За крок до перемоги» і «На межі поразки» — нові сіди (скан 1–30).
// п22.5 (ADR-0187): дослідники за рівнем пришвидшили науку бота — «Штурм бази», «За крок до перемоги» і «Два перехоплювачі» — нові сіди,
// доби «Повного арсеналу» і «Перед Брамою» — 20-та і 23-тя (скан 1–30).
// п23.2 (ADR-0193): сенсор ангара і бонуси довіри змінили партії — «Нові типи ворогів», «Штурм бази», «За крок до перемоги»,
// «На межі поразки» — нові сіди, «Перед Брамою» — 29-та доба (скан 1–40, «На межі поразки» — 1–120 «складного»);
// «Два перехоплювачі, район на межі» стала недосяжною (довіра з двома перехоплювачами не падає нижче 40 на 60 сідах
// кожного пресету) — віха «Два перехоплювачі, район без бонусу» (рішення власника «Район без бонусу»).
export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'kinds',
    title: 'Нові типи ворогів',
    desc: 'Зонд приземлився: у місії три різні типи, серед них голем і око; усі чотири разом — у «Штурмі бази» і «Перед Брамою» (19-та доба)',
    seed: 3, // п23.2 (ADR-0193): до п23.2 сід 6, 22-га
    preset: 'норма',
    until: (p) => p.campaign.threat >= ALL_KINDS_THREAT && landedKinds(p).some((k) => k.size === 3 && k.has('golem') && k.has('eye')),
  },
  {
    id: 'arsenal',
    title: 'Повний арсенал',
    desc: 'Протоколи «Шквалу», «Града» і «Голки» завершено, зонд приземлився — вікно спорядження (25-та доба)',
    seed: 3, // п22.8 (ADR-0190): бот з «Тактичною мережею» і казаном — 20-та → 25-та
    preset: 'норма',
    until: (p) => FORGE_PROTOCOLS.every((id) => p.research.completed.includes(id)) && landed(p),
  },
  {
    id: 'assault',
    title: 'Штурм бази',
    desc: 'Загроза дійшла до порогу — штурм почнеться з першим рухом часу; на полі — усі чотири типи ворогів (36-та доба)',
    // п23.3 (ADR-0194): мапи районів — штурм на «нормі» (скан 1–120) у сідів 4, 9, 42, 61, 63, 79, 83, 116; чотири типи на полі — лише сід 83, 53-тя;
    // до п23.3 сід 28, 39-та
    // п25.6 (ADR-0212): бот будує базу — штурм за 60 діб на «нормі» (скан 1–120) у сідів 9, 31, 42, 86; чотири типи — лише сід 86, 36-та; до п25.6 — сід 83, 53-тя
    seed: 86, // п23.2 (ADR-0193): штурм з чотирма типами — сіди 28, 49, 108 зі 120; до п23.2 сід 42, 28-ма; п22.8 (ADR-0190): до п22.8 сід 4, до п22.6 — 10
    preset: 'норма',
    until: (p) => p.campaign.assaultPending === true,
  },
  {
    id: 'gate',
    title: 'Перед Брамою',
    desc: '«Ключ брами» завершено — фінальна місія доступна вперше (30-та доба)',
    seed: 7, // п25.2 (ADR-0208): будівництво «Алхімічної» за добу зсунуло партії — на сіді 5 ключ і Брама в одному кроці бота
    preset: 'норма',
    until: (p) => gateOpen(p),
  },
  {
    id: 'gate-retry',
    title: 'За крок до перемоги',
    desc: 'Перша спроба Брами програна, друга доступна — бот на ній перемагає (30-та доба)',
    seed: 21, // п23.3 (ADR-0194): скан 1–40 — сіди 2, 4, 11, 19, 21, 30; до п23.3 сід 9; п23.2 (ADR-0193): до п23.2 сід 13; п22.8 (ADR-0190): до п22.8 сід 16, до п22.6 — 6
    preset: 'норма',
    until: (p) => gateOpen(p) && p.campaign.gateReadyAt !== undefined,
  },
  {
    id: 'edge',
    title: 'На межі поразки',
    desc: 'Пресет «складний». Загроза 90+: третій штурм бази почнеться з першим рухом часу; на 100 — поразка (20-та доба)',
    // п22.8 (ADR-0190): на «нормі» сіди 1–40 загрози 90 не досягають — «складний»; сід 37 — п'ятеро боєготових і 1098 кредитів
    // (сід 20 — порожній ростер, штурм програно без бою; аудит PR #554); до п22.8 сід 18, до п22.6 — 21
    // п23.2 (ADR-0193): з сенсором і бонусами загрози 90 на «складному» досягає лише сід 86 зі 120 (до п23.2 — сід 37, 40-ва)
    // п23.3 (ADR-0194): з мапами районів загрози 90 на «складному» досягає лише сід 97 зі 120 (57-ма; до п23.3 — сід 86, 36-та)
    // п25.5 (ADR-0211): з мапою штурму за планом бази сід 97 виграє — загрози 90 за 60 діб досягає лише сід 9 зі 120
    // (20-та доба, четверо боєготових, 5 кредитів; до п25.5 — сід 97, 57-ма)
    seed: 9,
    preset: 'складний',
    until: (p) => p.campaign.threat >= EDGE_THREAT,
  },
  {
    id: 'fleet',
    title: 'Два перехоплювачі, район без бонусу',
    desc: 'Другий перехоплювач куплено; довіра району нижче 75 — його бонус не діє (23-тя доба)',
    seed: 5, // п23.2 (рішення власника «Район без бонусу»): до п23.2 — «район на межі», довіра ≤ 30, сід 25
    preset: 'норма',
    until: (p) => p.intercept.fighters.length >= 2 && Object.values(p.campaign.regions).some((r) => !r.out && r.trust < TRUST_BONUS_MIN),
  },
];

// Горизонт пошуку віхи: усі віхи — до 50-ї доби; далі — помилка (віху зламала зміна правил чи бота).
const SCENARIO_MAX_DAYS = 60;

// Сейв (рядок формату ADR-0026) партії сценарію; немає віхи до горизонту — помилка українською.
export function scenarioSave(id: ScenarioId): string {
  const sc = SCENARIOS.find((s) => s.id === id);
  if (sc === undefined) throw new Error('Невідомий сценарій: ' + id);
  return buildScenarioSave(sc);
}

// Збірка сейва за описом сценарію (окремо — для тесту віхи, якої немає).
export function buildScenarioSave(sc: Scenario): string {
  let found: Readonly<Party> | null = null;
  simulateParty(sc.seed, sc.preset, {
    policy: CAMPAIGN_POLICY,
    maxDays: SCENARIO_MAX_DAYS,
    until: (p) => {
      if (!sc.until(p)) return false;
      found = p;
      return true;
    },
  });
  if (found === null) throw new Error(`Сценарій «${sc.title}»: віхи не досягнуто за ${SCENARIO_MAX_DAYS} діб`);
  return serializeParty(found as Party);
}

// Партія сценарію — через сейв: стан той самий, що після «Завантажити».
export function scenarioParty(id: ScenarioId): Party {
  return deserializeParty(scenarioSave(id));
}
