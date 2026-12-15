// п53.10 (Т.512; звіт архітектури 14.12, п. 5): бій кампанії в інтерфейсі — таблиця `Record<MissionOp, …>` назви в
// контекст-стрічці й сцени поля замість тернарника на 11 рівнів у `drawBattle` і розкиданих порівнянь `op`. Новий
// режим (`MissionOp`) без рядка таблиці не компілюється — компілятор покаже, що доповнити. Тексти й вигляд — ті самі.
import type { MissionBriefing, MissionOp } from '../core/mission';
import { INCIDENT_WORD } from './incidents-panel';

export interface OpView {
  label: string; // ADR-0027 (П6.3): тип місії в контекст-стрічці бою (#bctx-kind)
  beyond: boolean; // п30.9: поле «по той бік» (вид тайлів 'beyond'), коли район бою не задано
  baseMap: boolean; // п40.3: мапа бази — штурм бази й «Остання оборона»
  noZone: boolean; // п30.7, п30.8, п36.7: без рамок висадки й евакуації (бій без евакуації)
}

export const OP_VIEW: Record<MissionOp, OpView> = {
  штурм: { label: 'штурм бази', beyond: false, baseMap: true, noZone: false },
  брама: { label: 'Брама Розриву', beyond: false, baseMap: false, noZone: false },
  серце: { label: 'Серце Розриву', beyond: false, baseMap: false, noZone: false },
  печать: { label: 'печать Розриву', beyond: false, baseMap: false, noZone: false }, // п27.4 (ADR-0223)
  вилазка: { label: 'вилазка по той бік', beyond: true, baseMap: false, noZone: true }, // п30.7 (ADR-0252)
  джерело: { label: 'джерело Голосу', beyond: true, baseMap: false, noZone: true }, // п30.8 (ADR-0253)
  обряд: { label: 'Обряд', beyond: false, baseMap: false, noZone: false }, // п36.7 (ADR-0270 п. 9; аудит PR #724)
  ритуал: { label: 'Зірвати ритуал', beyond: false, baseMap: false, noZone: true },
  'штурм району': { label: 'Штурм району', beyond: false, baseMap: false, noZone: false }, // п40.3 (ADR-0277 п. 8)
  'остання оборона': { label: 'Остання оборона', beyond: false, baseMap: true, noZone: false },
};

// Тип місії в контекст-стрічці: бій кампанії — з таблиці; місія інциденту — слово інциденту (п23.6); інакше — тип зонда.
export function battleKindLabel(b: Pick<MissionBriefing, 'op' | 'incident' | 'kind'>): string {
  if (b.op !== undefined) return OP_VIEW[b.op].label;
  return b.incident !== undefined ? INCIDENT_WORD[b.incident] : b.kind;
}
