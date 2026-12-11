// п44.3 (ADR-0284; рішення власника «Як радиш · фаза»): картинка проєкту «Лабораторії». Проєкт, що відкриває предмет
// «Кузні», бере картинку предмета (item-icon.ts; «Композитна броня» — «Важка броня») чи іконку зброї (weapon-icon.ts);
// свою картинку мають шість (аркуш Gemini assets/project-icons.png, клітинка 96 × 96, порядок — PROJECT_ICON_IDS;
// конвертер — scripts/assets/convert_projects_t437.py); «Тактична мережа» — одна на I і II.
// Чисті функції: id проєкту → HTML. Картинка декоративна (aria-hidden): назва — у title і aria-label плитки.
import type { ProjectId } from '../core/research';
import { isForgeWeapon } from '../core/weapons';
import { hasItemIcon, itemIconHtml } from './item-icon';
import { weaponIconHtml } from './weapon-icon';
import projectIconsUrl from '../../assets/project-icons.png';

export const PROJECT_ICON_IDS = ['lab-extension', 'tac-net', 'rift-anatomy', 'gate-bearing', 'gate-key', 'weapon-mods'] as const;
export type ProjectIconId = (typeof PROJECT_ICON_IDS)[number];

// Клітинка власного аркуша: «Тактична мережа I» і «II» — одна; null — проєкт бере картинку предмета чи зброї.
export function projectIconCell(id: ProjectId): ProjectIconId | null {
  const key = id.startsWith('tac-net-') ? 'tac-net' : id;
  return (PROJECT_ICON_IDS as readonly string[]).includes(key) ? (key as ProjectIconId) : null;
}

// Картинка size × size CSS px (зброя 3 : 1 — ширина size + 12, як плитка «Кузні»); '' — картинки немає.
export function projectPicHtml(id: ProjectId, size: number): string {
  if (isForgeWeapon(id)) return weaponIconHtml(id, size + 12, 'wpn-icon', true);
  if (hasItemIcon(id)) return itemIconHtml(id, size, 'itm-icon', true);
  const cell = projectIconCell(id);
  if (cell === null) return '';
  return (
    '<span class="itm-icon" data-project="' +
    cell +
    '" aria-hidden="true" style="width:' +
    size +
    'px;height:' +
    size +
    'px;background-image:url(' +
    projectIconsUrl +
    ');background-size:' +
    size * PROJECT_ICON_IDS.length +
    'px ' +
    size +
    'px;background-position:' +
    -PROJECT_ICON_IDS.indexOf(cell) * size +
    'px 0"></span>'
  );
}
