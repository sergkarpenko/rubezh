// п75.4 (Т.728, ADR-0352 п. 14): тимчасові значки виробів зі здобичі кодом — флакон з обличчям ворога, з якого виріб зроблено;
// мальовані картинки — п75.5 (тоді значки переходять в аркуш `item-icons.png`, а цей файл — лише ціна й трофеї обличчями).
// Тут же — обличчя трофеїв з числами для «Мети» й ціни виробу (`trophyFacesHtml`). Чисті функції: дані → HTML.
import { TROPHY_KINDS, type EnemyKind } from '../core/enemies';
import { FACE_ORDER } from '../core/render-core';
import type { LootItemId } from '../core/workshop';
import type { TrophyCost } from '../core/research';
import { enemyText } from './core-names';
import { enemyFaceStyle } from './enemy-menu';
import { t } from './i18n';
import { lowerNoun } from './text';
import enemyPortraitsUrl from '../../assets/enemy-portraits.png';

// Чий трофей у флаконі й колір скла
const FLASK: Readonly<Record<LootItemId, readonly [EnemyKind, string]>> = {
  venom: ['swarm', '#78dc5a'],
  fuse: ['bomber', '#ff9632'],
  web: ['weaver', '#c8d2e6'],
  cloak: ['shadow', '#966ee6'],
  rune: ['caster', '#5ac8ff'],
  blink: ['blinker', '#ff5ac8'],
};

// Вміст значка: флакон на всю клітинку; null — порожня плитка «Здобич» (зірка замість обличчя). Розмір задає обгортка.
export function lootFlaskHtml(id: LootItemId | null): string {
  const [kind, color] = id === null ? [null, '#9fb0c8'] : FLASK[id];
  const row = kind === null ? 0 : (100 * FACE_ORDER.indexOf(kind)) / (FACE_ORDER.length - 1);
  return (
    '<span class="loot-flask" style="color:' +
    color +
    '"><svg viewBox="0 0 96 96" aria-hidden="true"><rect x="40" y="8" width="16" height="26" rx="3" fill="#281e34" stroke="currentColor" stroke-width="2"/>' +
    '<rect x="37" y="4" width="22" height="9" rx="3" fill="#966e46"/>' +
    '<circle cx="48" cy="60" r="33" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="3"/>' +
    (kind === null ? '<path d="M48 40l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="currentColor"/>' : '') +
    '</svg>' +
    (kind === null
      ? ''
      : '<i data-kind="' + kind + '" style="background-image:url(' + enemyPortraitsUrl + ');background-position:0 ' + row + '%"></i>') +
    '</span>'
  );
}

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
