// п55.3в (Т.537, ADR-0301 п. 10): імена й позивні, що лежать у сейві рядками, — оперативники, техноманти, позивні й
// біографії кар'єри. Сейв не змінюється: інтерфейс знаходить рядок у пулі ядра й показує рядок того самого індексу
// пулу мови інтерфейсу (`pooled` у `src/ui/i18n.ts`); рядок поза пулом — як є. Українські пули — самі пули ядра.

import { SOLDIER_NAMES } from '../../../core/squad';
import { SCIENTIST_NAMES } from '../../../core/research';
import { BIOGRAPHIES, CALLSIGNS } from '../../../core/career';

export const PEOPLE_UK = {
  soldier: SOLDIER_NAMES,
  scientist: SCIENTIST_NAMES,
  callsign: CALLSIGNS,
  bio: BIOGRAPHIES,
} as const satisfies Readonly<Record<string, readonly string[]>>;
