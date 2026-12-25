// src/ui/app-state.ts — стан шару застосунку (п53.12, поділ main.ts): змінні модуля
// main.ts зведено в один явний об'єкт — той самий прийом, що стан бою `BattleUIState`
// (пR.2, ADR-0037). Шар відображення — не ядро: стан гри для сейва — лише `party`
// (ADR-0026), решта — стан вікон, курсори подій і посилання на DOM-модулі.
// Порядок оголошень (TDZ — урок у docs/workflow.md) більше не важить: об'єкт
// створюється першим, ще до завантаження ассетів і журналу.

import type { Party } from '../core/save';
import type { BaseView } from './base-view';
import type { GeoTabs } from './geo-tabs';
import type { LogBadge } from './log-badge';
import type { BattleLog } from './battle-log';
import type { FullBattle } from './full-battle';
import type { StepTarget } from './next-step';
import type { Screens } from './screens';
import type { StopBanner } from './stop-banner';

export interface AppState {
  faceNo: number; // п52.2: префікси clipPath бюстів журналу — унікальні
  gameOver: boolean; // банкрутство (ADR-0021): боєготових немає і грошей на найм немає; п18.3 — і поразка за загрозою
  fromScenario: boolean; // Т.361 (аудит PR #709): партія з «Сценаріїв» — слот «Авто» не пишеться
  partyOnScreen: boolean; // Т.58: партію показано (не стартовий екран) — лише тоді ambient-цикл стартує
  returning: boolean; // ADR-0358 п. 15: гравець повернувся з бою, вікна після бою ще йдуть — екран кінця кампанії після них
  victoryDismissed: boolean; // П8.3a: endless — гравець закрив екран перемоги і продовжує гру
  // П12.2 (ADR-0065): партія створюється лише вибором гравця на стартовому
  // екрані — до того її немає (стартовий екран живе без стану партії).
  party: Party | null;
  // П12.2 (ADR-0026): контрольна серіалізація на момент останнього створення/
  // збереження/завантаження; розбіжність = незбережені зміни (вихід — з
  // підтвердженням, сейв лише вручну). Детермінований стан (ADR-0003).
  checkpoint: string | null;
  // П12.2 (ADR-0065): каркас екранів — створюється лише у браузері (контент
  // будує DOM); твердження про null страхують шари-зв'язки до ініціалізації.
  screens: Screens | null;
  // Т.73: кнопка топбара («Меню»/«?»), що відкрила вікно; після закриття вікна фокус повертається на неї
  topbarOpener: HTMLButtonElement | null;
  // Смуга вкладок і значок журналу — посилання для renderAll; null до ініціалізації DOM (node-середовище тестів модулів).
  // п28.2: вкладок статус-колонки «Загін · Вузол» немає (ADR-0229).
  geoTabs: GeoTabs | null; // п24.4 (ADR-0203): смуга вкладок геосцени на дотику
  stopBanner: StopBanner | null; // Т.414 (ADR-0280): плашка зупинки часу під шапкою
  battleLog: BattleLog | null; // п58.3; Т.575 (ADR-0309 п. 2): фільтр «Бій» і кнопка журналу в бою
  fullBattle: FullBattle | null; // ADR-0346: бій на весь екран
  logBadge: LogBadge | null; // Т.268 (ADR-0219), п28.2 (ADR-0229), Т.575 (ADR-0309): журнал — значок у шапці, вікно поверх
  baseView: BaseView | null; // п25.3 (ADR-0209): картина бази «Місто · База» і вкладка «Вузол»
  stepTarget: StepTarget | null; // Т.79: ціль рядка «Наступний крок» з останнього renderAll
  tutBattle: { state: object; seen: number } | null; // курсор подій бою для карток навчання
  tutGeoSeen: number; // курсор подій геосцени (погоня перехоплювача)
  loadoutOpener: string | null; // id кнопки, що відкрила вікно спорядження (фокус після «Скасувати»)
  shownBattle: boolean; // п24.2: фокусна зона попереднього renderAll — бій чи геосцена
}

// Початковий стан — ті самі значення, що мали змінні модуля main.ts.
export function createAppState(): AppState {
  return {
    faceNo: 0,
    gameOver: false,
    fromScenario: false,
    partyOnScreen: false,
    returning: false,
    victoryDismissed: false,
    party: null,
    checkpoint: null,
    screens: null,
    topbarOpener: null,
    geoTabs: null,
    stopBanner: null,
    battleLog: null,
    fullBattle: null,
    logBadge: null,
    baseView: null,
    stepTarget: null,
    tutBattle: null,
    tutGeoSeen: 0,
    loadoutOpener: null,
    shownBattle: false,
  };
}
