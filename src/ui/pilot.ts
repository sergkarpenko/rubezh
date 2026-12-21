// п59.3 (Т.582, ADR-0314 п. 1–4, 8, 19): пілот і модулі в картці «Ангара» — бюст, позивний, звання зірками,
// «збито N / M» (на «Легенді» — «збито N»), смуга до наступного звання і значки модулів (`moduleIconHtml`).
// Чисті функції: перехоплювач → HTML; звання — з ядра (`pilotRank`, `pilotNextThreshold`), не зберігається.
import { CALLSIGNS, PILOT_CALLSIGN_POOL } from '../core/career';
import {
  PILOT_RANK_THRESHOLDS,
  fighterMaxHp,
  pilotExperience,
  pilotNextThreshold,
  pilotRank,
  type Fighter,
  type PilotSkill,
} from '../core/intercept';
import { helmetSvg } from './avatar';
import pilotPortraitsUrl from '../../assets/pilot-portraits.png';
import { callsignText, itemText } from './core-names';
import type { FighterItemId } from '../core/workshop';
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

// Рядок «Ас · збито 5 / 8»; «Легенда · збито 17» — без «/ M» (ADR-0314 п. 19). п68.2 (ADR-0331 кандидатне 1): звання й
// поріг — з досвіду (збиті плюс наставництво), «збито» — чесне. п68.3 (ADR-0331 кандидатне 8): з наставництвом —
// «збито 5 +2 / 8», на «Легенді» — «збито 17 +2».
export function pilotLine(downed: number, experience = downed): string {
  const next = pilotNextThreshold(experience);
  const k = experience - downed;
  const count =
    k > 0
      ? next === null
        ? t('pilot.downedMentorMax', { n: downed, k })
        : t('pilot.downedMentor', { n: downed, k, m: next })
      : next === null
        ? t('pilot.downedMax', { n: downed })
        : t('pilot.downed', { n: downed, m: next });
  return pilotRankText(pilotRank(experience)) + ' · ' + count;
}

// Аудит п68.2: базове HP машини — з «Живучістю» пілота, без бронеплит (поділки понад нього — плити; HP після зняття плит).
export function fighterBaseHp(f: Pick<Fighter, 'pilot'>): number {
  return fighterMaxHp({ pilot: f.pilot });
}

// п68.3 (ADR-0331 п. 1, 5): назва навички й її дія одним рядком — для кнопок вибору, чипів і підказок.
export function skillText(skill: PilotSkill): string {
  return t(('skill.' + skill) as 'skill.accuracy');
}
export function skillEffectText(skill: PilotSkill): string {
  return t(('skill.' + skill + '.effect') as 'skill.accuracy.effect');
}

// п68.3 (ADR-0331 п. 4: значки кодом): значок навички SVG у кольорі тексту — приціл, ухил стрілкою, щит з «+»,
// блискавка удару, гайковий ключ ремонту. decorative — поруч є назва (кнопка, чип); інакше — з назвою для читалок.
const SKILL_PATHS: Record<PilotSkill, string> = {
  accuracy: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" class="sk-fill"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  evasion: '<path d="M4 19c2-8 7-12 15-13"/><path d="M14 3l5 3-3 5"/>',
  toughness: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M12 9v6M9 12h6"/>',
  strike: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  quickRepair: '<path d="M15 4a5 5 0 0 0-5 6L4 16a2 2 0 0 0 3 3l6-6a5 5 0 0 0 6-5l-3 2-2-1-1-2z"/>',
};
export function skillIconHtml(skill: PilotSkill, size: number, decorative: boolean): string {
  const name = attr(skillText(skill));
  return (
    '<svg class="skill-icon" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" data-skill="' +
    skill +
    '"' +
    (decorative ? ' aria-hidden="true"' : ' role="img" aria-label="' + name + '"') +
    '>' +
    (decorative ? '' : '<title>' + name + '</title>') +
    SKILL_PATHS[skill] +
    '</svg>'
  );
}

// п68.3 (ADR-0331, критерій «чип навички»): обрані навички — чипами під рядком звання (типові до вибору — без чипа:
// поки вибір не зроблено, картка показує блок вибору).
export function skillChipsHtml(f: Fighter): string {
  const skills = f.pilot.skills ?? [];
  if (skills.length === 0) return '';
  return (
    '<div class="fc-skills">' +
    skills
      .map(
        (s) =>
          '<span class="fc-skill" title="' +
          attr(skillText(s) + ': ' + skillEffectText(s)) +
          '">' +
          skillIconHtml(s, 16, true) +
          attr(skillText(s)) +
          '</span>'
      )
      .join('') +
    '</div>'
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

// Блок пілота картки «Ангара»; mentor — п68.3 (ADR-0331 п. 3): позначка «★★ поруч: досвід ×2» під смугою.
export function pilotHtml(f: Fighter, mentor = false): string {
  const xp = pilotExperience(f.pilot); // п68.2 (ADR-0331): звання й смуга — з досвіду, як у ядрі й повітряному бою
  const rank = pilotRank(xp);
  const name = callsignText(f.pilot.callsign);
  const line = pilotLine(f.pilot.downed, xp);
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
    Math.round(pilotProgress(xp) * 100) +
    '%"></i></div>' +
    skillChipsHtml(f) +
    (mentor ? '<div class="meta fc-mentor">' + attr(t('pilot.mentor')) + '</div>' : '') +
    '</div>'
  );
}

// Значок модуля 24 px для кнопки-перемикача картки «Ангара»: гармата й модулі слота «система» — кадри item-icons.png
// (п67.4: щогла й форсаж — Gemini), плити — кодом.
export function moduleIconHtml(id: FighterItemId): string {
  return id === 'armor-plates' ? platesIconHtml(24, true) : itemIconHtml(id, 24, 'itm-icon', true);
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
