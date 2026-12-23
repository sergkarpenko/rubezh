// п71.2 (Т.675, ADR-0335 п. 3): великий малюнок ролі, спеціалізації чи навички у вікні підвищення; п71.3 (Т.676, п. 8) —
// аркуш Gemini assets/career-icons.png (клітинки 128 × 128 в один ряд, порядок — CAREER_PIC_IDS; конвертер —
// scripts/assets/convert_p71_t676.py). Малюнок декоративний — назва в кнопці поруч.
import type { CareerBranch } from '../core/career';
import type { BattleRole } from '../core/combat';
import { iconSvgHtml } from './icons';
import careerIconsUrl from '../../assets/career-icons.png';

export const CAREER_PIC_IDS = [
  'assault',
  'sniper',
  'medic',
  'breakthrough',
  'plating',
  'hunter',
  'sentinel',
  'surgeon',
  'rescuer',
  'hardened',
  'tactician',
] as const satisfies readonly (BattleRole | CareerBranch)[];

// Розмір — від рамки `.career-pic` (64 чи 56 px, squad.css), тому клітинка — відсотками.
export function careerPicHtml(id: BattleRole | CareerBranch): string {
  const box = '<span class="career-pic" data-career="' + id + '" aria-hidden="true"><i';
  const cell = (CAREER_PIC_IDS as readonly string[]).indexOf(id);
  // п73.2 (ADR-0340 п. 20): рунник і його спеціалізації — заглушкою кодом до аркуша п73.4 (клітинок лишається 11)
  if (cell < 0) return box + '>' + iconSvgHtml('ward', 'career-pic-stub') + '</i></span>';
  const n = CAREER_PIC_IDS.length;
  return (
    box +
    ' style="background-image:url(' +
    careerIconsUrl +
    ');background-size:' +
    n * 100 +
    '% 100%;background-position:' +
    cell * (100 / (n - 1)) +
    '% 0"></i></span>'
  );
}
