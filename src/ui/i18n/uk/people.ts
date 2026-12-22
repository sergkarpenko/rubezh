// п55.3в (Т.537, ADR-0301 п. 10): імена й позивні, що лежать у сейві рядками, — оперативники, техноманти, позивні й
// біографії кар'єри. Сейв не змінюється: інтерфейс знаходить рядок у пулі ядра й показує рядок того самого індексу
// пулу мови інтерфейсу (`pooled` у `src/ui/i18n.ts`); рядок поза пулом — як є. Українські пули — самі пули ядра.

import { SOLDIER_NAMES } from '../../../core/squad';
import { SCIENTIST_NAMES } from '../../../core/research';
import { BIOGRAPHIES, CALLSIGNS } from '../../../core/career';
import { ENEMY_NAMES } from '../../../core/enemies';
import { CHAMPION_NAMES } from '../../../core/broods';

export const PEOPLE_UK = {
  soldier: SOLDIER_NAMES,
  scientist: SCIENTIST_NAMES,
  callsign: CALLSIGNS,
  bio: BIOGRAPHIES,
  // п55.4а (Т.529): імена ворогів у бою («<Тип> <ім'я>», `enemyName` ядра) і чемпіонів (`CHAMPION_NAMES`); боси з одним
  // іменем («Матка гнізда») — цілою назвою в каталозі (`boss.*`)
  'enemy.demon': ENEMY_NAMES.demon,
  'enemy.hound': ENEMY_NAMES.hound,
  'enemy.golem': ENEMY_NAMES.golem,
  'enemy.eye': ENEMY_NAMES.eye,
  'enemy.swarm': ENEMY_NAMES.swarm,
  'enemy.bomber': ENEMY_NAMES.bomber,
  'enemy.shadow': ENEMY_NAMES.shadow,
  'enemy.caster': ENEMY_NAMES.caster,
  'enemy.cultist': ENEMY_NAMES.cultist,
  'enemy.blinker': ENEMY_NAMES.blinker,
  'enemy.weaver': ENEMY_NAMES.weaver,
  champion: CHAMPION_NAMES,
} as const satisfies Readonly<Record<string, readonly string[]>>;
