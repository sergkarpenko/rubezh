// п53.10 (Т.512; звіт архітектури 14.12, п. 5): бій кампанії в інтерфейсі — таблиця `Record<MissionOp, …>` назви в
// контекст-стрічці й сцени поля замість тернарника на 11 рівнів у `drawBattle` і розкиданих порівнянь `op`. Новий
// режим (`MissionOp`) без рядка таблиці не компілюється — компілятор покаже, що доповнити. Тексти й вигляд — ті самі.
import type { MissionBriefing, MissionOp } from '../core/mission';
import { INCIDENT_SLUG } from './incidents-panel';
import { t } from './i18n';
import { probeKindText } from './core-names';

export interface OpView {
  readonly label: string; // ADR-0027 (П6.3): тип місії в контекст-стрічці бою (#bctx-kind)
  beyond: boolean; // п30.9: поле «по той бік» (вид тайлів 'beyond'), коли район бою не задано
  baseMap: boolean; // п40.3: мапа бази — штурм бази й «Остання оборона»
  noZone: boolean; // п30.7, п30.8, п36.7: без рамок висадки й евакуації (бій без евакуації)
}

// п55.4б (Т.538): латинський ідентифікатор бою кампанії — ключі словника `combat` (`op.<slug>`, `res.<slug>.*`, …)
export const OP_SLUG = {
  штурм: 'assault',
  брама: 'gate',
  серце: 'heart',
  печать: 'seal',
  вилазка: 'sortie',
  джерело: 'source',
  обряд: 'rite',
  ритуал: 'ritual',
  'штурм району': 'storm',
  'остання оборона': 'stand',
} as const satisfies Record<MissionOp, string>;

// назва — мовою інтерфейсу на момент читання (геттер: словник обирається після старту)
const view = (op: MissionOp, beyond: boolean, baseMap: boolean, noZone: boolean): OpView => ({
  get label() {
    return t(`op.${OP_SLUG[op]}`);
  },
  beyond,
  baseMap,
  noZone,
});

export const OP_VIEW: Record<MissionOp, OpView> = {
  штурм: view('штурм', false, true, false),
  брама: view('брама', false, false, false),
  серце: view('серце', false, false, false),
  печать: view('печать', false, false, false), // п27.4 (ADR-0223)
  вилазка: view('вилазка', true, false, true), // п30.7 (ADR-0252)
  джерело: view('джерело', true, false, true), // п30.8 (ADR-0253)
  обряд: view('обряд', false, false, false), // п36.7 (ADR-0270 п. 9; аудит PR #724)
  ритуал: view('ритуал', false, false, true),
  'штурм району': view('штурм району', false, false, false), // п40.3 (ADR-0277 п. 8)
  'остання оборона': view('остання оборона', false, true, false),
};

// Тип місії в контекст-стрічці: бій кампанії — з таблиці; місія інциденту — слово інциденту (п23.6); інакше — тип зонда.
export function battleKindLabel(b: Pick<MissionBriefing, 'op' | 'incident' | 'kind'>): string {
  if (b.op !== undefined) return OP_VIEW[b.op].label;
  return b.incident !== undefined ? t(`incidentWord.${INCIDENT_SLUG[b.incident]}`) : probeKindText(b.kind);
}
