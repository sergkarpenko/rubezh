// п71.2 (Т.675, ADR-0335 п. 3): великий малюнок ролі, спеціалізації чи навички у вікні підвищення. До аркуша Gemini
// (п71.3) — значки кодом (src/ui/icons.ts): аркуш міняє лише цей модуль. Малюнок декоративний — назва в кнопці поруч.
import type { CareerBranch } from '../core/career';
import type { BattleRole } from '../core/combat';
import { iconSvgHtml, type IconName } from './icons';

const CAREER_ICONS: Record<BattleRole | CareerBranch, IconName> = {
  assault: 'dash',
  sniper: 'precise',
  medic: 'aid',
  breakthrough: 'breakthrough',
  plating: 'plating',
  hunter: 'aimed',
  sentinel: 'ow',
  surgeon: 'surgeon',
  rescuer: 'medkit',
  hardened: 'hardened',
  tactician: 'tactician',
};

export function careerPicHtml(id: BattleRole | CareerBranch): string {
  return '<span class="career-pic" data-career="' + id + '">' + iconSvgHtml(CAREER_ICONS[id], 'career-pic-icon') + '</span>';
}
