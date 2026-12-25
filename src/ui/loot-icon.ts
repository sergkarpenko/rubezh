// п75.4 (Т.728, ADR-0352 п. 13): обличчя трофеїв з числами для «Мети» й ціни виробу (`trophyFacesHtml`); самі вироби
// мальовані — item-icon.ts (п75.5). Чисті функції: дані → HTML.
import { TROPHY_KINDS } from '../core/enemies';
import type { TrophyCost } from '../core/research';
import { enemyText } from './core-names';
import { enemyFaceStyle } from './enemy-menu';
import { t } from './i18n';
import { lowerNoun } from './text';

// Трофеї обличчями: обличчя типу й число (`mark` — знак перед ним: «×» у ціні); «чемпіон» — ★. Назва типу — у підказці;
// слова цілком — `label` (aria-label рядка), самі значки читач екрана не читає.
export function trophyFacesHtml(list: TrophyCost, label: string, mark = ''): string {
  const chip = (name: string, face: string, n: number): string =>
    '<span class="lack-pic" title="' + name + '">' + face + mark + n + '</span>';
  return (
    '<span class="tr-faces" role="img" aria-label="' +
    label +
    '">' +
    TROPHY_KINDS.filter((k) => list[k] !== undefined)
      .map((k) => chip(lowerNoun(enemyText(k)), '<i class="lack-face" style="' + enemyFaceStyle(k, '') + '"></i>', list[k] ?? 0))
      .join('') +
    (list.champion === undefined ? '' : chip(t('trophy.champion'), '<i class="lack-face champ">★</i>', list.champion)) +
    '</span>'
  );
}
