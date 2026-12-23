// п71.2 (Т.675, ADR-0335 п. 3): великий малюнок ролі, спеціалізації чи навички у вікні підвищення; п71.3 (Т.676, п. 8) —
// аркуш Gemini assets/career-icons.png (клітинки 128 × 128 в один ряд, порядок — CAREER_PIC_IDS; конвертери —
// scripts/assets/convert_p71_t676.py і, клітинки 12–14 четвертої ролі, convert_p73_t695.py). Малюнок декоративний — назва в кнопці поруч.
import type { CareerBranch } from '../core/career';
import type { BattleRole } from '../core/combat';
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
  'runesmith',
  'bastion',
  'keeper',
] as const satisfies readonly (BattleRole | CareerBranch)[];

// Розмір — від рамки `.career-pic` (64 чи 56 px, squad.css), тому клітинка — відсотками.
export function careerPicHtml(id: BattleRole | CareerBranch): string {
  const cell = CAREER_PIC_IDS.indexOf(id);
  const n = CAREER_PIC_IDS.length;
  return (
    '<span class="career-pic" data-career="' +
    id +
    '" aria-hidden="true"><i style="background-image:url(' +
    careerIconsUrl +
    ');background-size:' +
    n * 100 +
    '% 100%;background-position:' +
    cell * (100 / (n - 1)) +
    '% 0"></i></span>'
  );
}
