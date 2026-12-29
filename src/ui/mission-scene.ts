// п52.3 (Т.497, ADR-0293 п. 3): сцени типів місій — спільні для смуги брифінгу (loadout.ts) і мініатюри рядка «Операцій»
// (operations-panel.ts); окремий модуль, бо panels.ts → operations-panel.ts, а loadout.ts → panels.ts (цикл імпорту).
import type { IncidentType } from '../core/incidents';

// п35.3 (Т.360, ADR-0268 п. 3): сцени 16:9 типів місій (з п84.5 — 21, MISSION_SCENE_IDS) — assets/missions/<id>.webp (Gemini, стиль «Б. Темний
// мальований»); смуга над картками бійців. Штурм бази вікна не має — сцени теж.
const MISSION_SCENE_FILES = import.meta.glob<string>('../../assets/missions/*.webp', { eager: true, query: '?url', import: 'default' });

export const INCIDENT_SCENE: Record<IncidentType, MissionSceneId> = {
  порятунок: 'inc-rescue',
  якір: 'inc-anchor',
  оборона: 'inc-defense',
  ескорт: 'inc-escort',
  гніздо: 'inc-nest',
  диверсія: 'inc-sabotage',
  "кур'єр": 'inc-courier', // п51.4 (Т.489, ADR-0291): сцена Gemini
  уламок: 'inc-shard', // п63.4 (Т.617, ADR-0323 п. 7): сцена Gemini
  ретранслятор: 'inc-relay', // п70.4 (Т.669, ADR-0333 п. 7): сцена Gemini
  заслін: 'inc-cordon', // п84.5 (Т.805, ADR-0371 п. 38): сцена Gemini
};
export const MISSION_SCENE_IDS = [
  'probe-scout',
  'probe-harvester',
  'inc-rescue',
  'inc-anchor',
  'inc-defense',
  'inc-escort',
  'inc-nest',
  'inc-sabotage',
  'inc-courier', // п51.4 (Т.489, ADR-0291): «Кур'єр Розриву»
  'inc-shard', // п63.4 (Т.617, ADR-0323 п. 7): «Уламок Розриву»
  'inc-relay', // п70.4 (Т.669, ADR-0333 п. 7): «Ретранслятор»
  'inc-cordon', // п84.5 (Т.805, ADR-0371 п. 38): «Заслін»
  'gate',
  'seal',
  'heart',
  'sortie',
  'finale',
  'rite', // п36.8 (Т.374, ADR-0270 п. 8): «Обряд» і «Зірвати ритуал»
  'ritual',
  'storm', // п40.4 (Т.403, ADR-0277 п. 7): «Штурм району» і «Остання оборона»
  'last-stand',
] as const;
export type MissionSceneId = (typeof MISSION_SCENE_IDS)[number];

export function isMissionScene(id: string): id is MissionSceneId {
  return (MISSION_SCENE_IDS as readonly string[]).includes(id);
}

export function missionSceneUrl(id: MissionSceneId): string | null {
  return MISSION_SCENE_FILES['../../assets/missions/' + id + '.webp'] ?? null;
}
