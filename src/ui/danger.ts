// ADR-0362 п. 7: шкала небезпеки місії — три ромби біля назви у смузі брифінгу вікна висадки. Рівень — за сценою місії, +1,
// коли в загоні хтось без броні. Таблиця одна на всі рівні складності: числа переміру — в ADR.
import type { Unit } from '../core/combat';
import type { Party } from '../core/save';
import { equipmentOf } from '../core/workshop';
import { t } from './i18n';
import type { MissionSceneId } from './mission-scene';

type DangerLevel = 1 | 2 | 3;

// Сцени поза таблицею — без шкали (EARS 7)
const MISSION_DANGER: Readonly<Partial<Record<MissionSceneId, DangerLevel>>> = {
  'probe-scout': 1,
  'probe-harvester': 1,
  'inc-anchor': 1,
  rite: 1,
  'last-stand': 1,
  'inc-rescue': 2,
  'inc-defense': 2,
  'inc-escort': 2,
  'inc-nest': 2,
  'inc-sabotage': 2,
  'inc-courier': 2,
  'inc-shard': 2,
  'inc-relay': 2,
  'inc-cordon': 2,
  gate: 2,
  seal: 2,
  storm: 2,
  heart: 3,
  sortie: 3,
  finale: 3,
  ritual: 3,
};

/** Рівень небезпеки для загону місії; undefined — сцени немає в таблиці. */
export function missionDanger(party: Party, scene: MissionSceneId, squad: readonly Unit[]): DangerLevel | undefined {
  const base = MISSION_DANGER[scene];
  if (base === undefined) return undefined;
  const bare = squad.some((s) => {
    const eq = equipmentOf(party.workshop, s.id);
    return !eq?.armor && !eq?.light;
  });
  return Math.min(3, base + (bare ? 1 : 0)) as DangerLevel;
}

const DIAMOND = '<path d="M12 2.5l9.5 9.5-9.5 9.5L2.5 12z"/><path d="M12 7.5v6M12 16.2v.3"/>';

export function dangerHtml(level: DangerLevel): string {
  const label = t(`danger.${level}`);
  const svg = (i: number): string => `<svg viewBox="0 0 24 24" aria-hidden="true"${i <= level ? ' class="on"' : ''}>${DIAMOND}</svg>`;
  return `<span class="lo-danger" data-level="${level}" role="img" aria-label="${label}" title="${label}">${[1, 2, 3].map(svg).join('')}</span>`;
}
