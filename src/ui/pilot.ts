// п59.3 (Т.582, ADR-0314 п. 1–4, 8, 19): пілот і модулі в картці «Ангара» — бюст, позивний, звання зірками,
// «збито N / M» (на «Легенді» — «збито N»), смуга до наступного звання і значки модулів (`moduleIconHtml`).
// Чисті функції: перехоплювач → HTML; звання — з ядра (`pilotRank`, `pilotNextThreshold`), не зберігається.
import { CALLSIGNS, PILOT_CALLSIGN_POOL } from '../core/career';
import { PILOT_RANK_THRESHOLDS, pilotNextThreshold, pilotRank, type Fighter } from '../core/intercept';
import { helmetSvg } from './avatar';
import pilotPortraitsUrl from '../../assets/pilot-portraits.png';
import { callsignText, itemText } from './core-names';
import type { FighterItemId, SystemItemId } from '../core/workshop';
import { attr, itemIconHtml } from './item-icon';
import { t } from './i18n';
import { PORTRAIT_INSET } from './portrait';

const PILOT_STARS = PILOT_RANK_THRESHOLDS.length - 1; // ★★★ — три зірки

// Назва звання: Курсант / Пілот / Ас / Легенда.
const RANK_KEYS = ['pilot.rank.0', 'pilot.rank.1', 'pilot.rank.2', 'pilot.rank.3'] as const;
export function pilotRankText(rank: number): string {
  return t(RANK_KEYS[rank]);
}

// Зірки звання: досягнуті — ★, решта — ☆ (на Курсанті — ☆☆☆).
export function pilotStarsText(rank: number): string {
  return '★'.repeat(rank) + '☆'.repeat(PILOT_STARS - rank);
}

// Рядок «Ас · збито 5 / 8»; «Легенда · збито 17» — без «/ M» (ADR-0314 п. 19).
export function pilotLine(downed: number): string {
  const next = pilotNextThreshold(downed);
  return (
    pilotRankText(pilotRank(downed)) +
    ' · ' +
    (next === null ? t('pilot.downedMax', { n: downed }) : t('pilot.downed', { n: downed, m: next }))
  );
}

// Частка шляху від порогу поточного звання до наступного, 0..1; «Легенда» — повна смуга.
export function pilotProgress(downed: number): number {
  const next = pilotNextThreshold(downed);
  if (next === null) return 1;
  const from = PILOT_RANK_THRESHOLDS[pilotRank(downed)];
  return (downed - from) / (next - from);
}

// Номер бюста пілота: позивний — з хвоста пулу (`pilotCallsign` ядра), тож 0..PILOT_CALLSIGN_POOL-1; інакше null.
export function pilotFace(callsign: string): number | null {
  const i = CALLSIGNS.indexOf(callsign) - (CALLSIGNS.length - PILOT_CALLSIGN_POOL);
  return i >= 0 && i < PILOT_CALLSIGN_POOL ? i : null;
}

// Бюст пілота size × size (32 px): шолом кодом за id машини і поверх нього — мальований бюст з атласа
// assets/pilot-portraits.png (576 × 96, клітинки 96 × 96, стовпець — `pilotFace`; аркуш Gemini, ADR-0315 п. 4,
// конвертер scripts/assets/convert_pilots_t582.py). Позивний поза пулом пілотів — лише шолом (запасний вигляд, як `.pt`).
const PILOT_CELL = 96;
export function pilotBustHtml(f: Fighter, size: number, clip = 'fc-cp-'): string {
  const helmet = helmetSvg('p' + f.id, size, clip); // clip — префікс id кліпу: поле й «Ангар» в одному документі
  const face = pilotFace(f.pilot.callsign);
  if (face === null) return '<span class="fc-bust pt">' + helmet + '</span>';
  const inner = size - 2 * PORTRAIT_INSET;
  const k = inner / PILOT_CELL;
  return (
    '<span class="fc-bust pt" data-face="' +
    face +
    '">' +
    helmet +
    '<i style="inset:' +
    PORTRAIT_INSET +
    'px;background-image:url(' +
    pilotPortraitsUrl +
    ');background-size:' +
    +(PILOT_CELL * PILOT_CALLSIGN_POOL * k).toFixed(2) +
    'px ' +
    inner +
    'px;background-position:' +
    -+(face * inner).toFixed(2) +
    'px 0"></i></span>'
  );
}

// Блок пілота картки «Ангара».
export function pilotHtml(f: Fighter): string {
  const rank = pilotRank(f.pilot.downed);
  const name = callsignText(f.pilot.callsign);
  const line = pilotLine(f.pilot.downed);
  return (
    '<div class="fc-pilot" id="fc-pilot-' +
    f.id +
    '">' +
    pilotBustHtml(f, 32) +
    '<div class="fc-pid"><div class="fc-call">' +
    attr(t('shell.quoted', { s: name })) +
    ' <span class="fc-stars" role="img" aria-label="' +
    attr(pilotRankText(rank)) +
    '">' +
    pilotStarsText(rank) +
    '</span></div><div class="meta fc-rank">' +
    line +
    '</div></div>' +
    '<div class="fc-xp" role="img" aria-label="' +
    attr(line) +
    '"><i style="width:' +
    Math.round(pilotProgress(f.pilot.downed) * 100) +
    '%"></i></div></div>'
  );
}

// Значок модуля 24 px для кнопки-перемикача картки «Ангара»: гарматний — кадр item-icons.png, плити й модулі слота — кодом.
export function moduleIconHtml(id: FighterItemId): string {
  if (id === 'gun-module') return itemIconHtml(id, 24, 'itm-icon', true);
  return id === 'armor-plates' ? platesIconHtml(24, true) : systemIconHtml(id, 24, true);
}

// п67.3 (ADR-0329): значки «Сенсорної щогли» (щогла з дугами сигналу) і «Форсажу» (сопло з полум'ям) — кодом-заглушкою
// до кадрів Gemini (п67.4); кольори — CSS теми (squad.css), як у плит.
const SYSTEM_SVG: Readonly<Record<SystemItemId, string>> = {
  'sensor-mast':
    '<path class="pl3" d="M8 21h8l-3-5h-2z"/><path class="pl1" d="M11.2 6h1.6v10h-1.6z"/><circle cx="12" cy="5" r="1.6"/>' +
    '<path class="arc" d="M8.5 8.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 0 0-7M6 11a8.5 8.5 0 0 1 0-12M18 11a8.5 8.5 0 0 0 0-12"/>',
  afterburner:
    '<path class="pl1" d="M3 8h9l3 2v4l-3 2H3z"/><path class="pl2" d="M15 10l3-1v6l-3-1z"/>' +
    '<path class="fl" d="M18 9.5q3 1 5 2.5q-2 1.5-5 2.5q1.5-2.5 0-5z"/><circle cx="6" cy="12" r="1"/>',
};

export function systemIconHtml(id: SystemItemId, size: number, decorative: boolean): string {
  const name = attr(itemText(id));
  return (
    '<svg class="plates-icon sys-icon" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24"' +
    (decorative ? ' aria-hidden="true"' : ' role="img" aria-label="' + name + '"') +
    '>' +
    (decorative ? '' : '<title>' + name + '</title>') +
    SYSTEM_SVG[id] +
    '</svg>'
  );
}

// Значок «Бронеплит» кодом (SVG): три накладені пластини з заклепками у бронзі (кадру в item-icons.png немає); кольори — CSS теми (squad.css).
export function platesIconHtml(size: number, decorative: boolean): string {
  const name = attr(itemText('armor-plates'));
  return (
    '<svg class="plates-icon" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24"' +
    (decorative ? ' aria-hidden="true"' : ' role="img" aria-label="' + name + '"') +
    '>' +
    (decorative ? '' : '<title>' + name + '</title>') +
    '<path class="pl1" d="M4 5h16l-1 5H5z"/><path class="pl2" d="M4 10.5h16l-1 5H5z"/><path class="pl3" d="M5 16h14l-2 4H7z"/>' +
    '<circle cx="7" cy="7.5" r="1"/><circle cx="17" cy="7.5" r="1"/><circle cx="7" cy="13" r="1"/><circle cx="17" cy="13" r="1"/></svg>'
  );
}
