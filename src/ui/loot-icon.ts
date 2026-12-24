// п75.4 (Т.728, ADR-0352 п. 13): обличчя трофеїв з числами для «Мети» й ціни виробу (`trophyFacesHtml`) і порожня плитка
// «Здобич» кодом; самі вироби мальовані — item-icon.ts (п75.5). Чисті функції: дані → HTML.
import { TROPHY_KINDS } from '../core/enemies';
import type { TrophyCost } from '../core/research';
import { enemyText } from './core-names';
import { enemyFaceStyle } from './enemy-menu';
import { t } from './i18n';
import { lowerNoun } from './text';

// Порожня плитка «Здобич» (виробу бійцеві ще не дано): флакон із зіркою. Розмір задає обгортка.
export const LOOT_EMPTY_HTML =
  '<span class="loot-flask" style="color:#9fb0c8"><svg viewBox="0 0 96 96" aria-hidden="true">' +
  '<rect x="40" y="8" width="16" height="26" rx="3" fill="#281e34" stroke="currentColor" stroke-width="2"/>' +
  '<rect x="37" y="4" width="22" height="9" rx="3" fill="#966e46"/>' +
  '<circle cx="48" cy="60" r="33" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="3"/>' +
  '<path d="M48 40l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="currentColor"/></svg></span>';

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
