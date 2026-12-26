// п16.4 (ADR-0147, рішення власника Т.186 — усі «А»): шар відображення кар'єри й ролей —
// шеврон звання, значок і описи ролі, рядок ростера, вікно вибору ролі, плитка дії ролі.
// Чисті функції: дані ядра → рядки й HTML; DOM чіпають panels.ts, battle.ts і main.ts.
import {
  aidAmount,
  CAST_RANGE,
  dashBonus,
  FIELD_AID_AP_COST,
  PRECISE_AP_COST,
  preciseMult,
  ROLE_WARD_AP_COST,
  roleActionRule,
  wardAmount,
  type BattleRole,
  type RoleSpec,
  type GameState,
} from '../core/combat';
import {
  branchOptions,
  rankOf,
  ROLE_RANK,
  SERGEANT_RANK,
  VETERAN_RANK,
  xpToNextRank,
  type BranchTier,
  type CareerBranch,
  type SoldierCareer,
} from '../core/career';
import { careerPicHtml } from './career-pic';
import { iconSvgHtml, type IconName } from './icons';
import { branchFxText, branchText, callsignText, rankText, soldierNameText } from './core-names';
import { attr } from './item-icon';
import { bigPortraitHtml } from './portrait';
import { t } from './i18n';
import { lowerNoun } from './text';
import { ruleUiText } from './rule-text';
import type { RuleRef } from '../core/rules';

export interface RoleInfo {
  name: string; // «Штурмовик»
  action: string; // «Ривок» — назва дії ролі
  tile: string; // підпис плитки
  glyph: string; // значок ролі в тексті (ростер, картка смуги загону, журнал)
  icon: IconName; // іконка плитки дії
  ap: number; // ціна дії в AP
  desc: string; // опис дії у вікні вибору (рішення власника «А»)
}

const num = (x: number): string => String(x).replace('.', t('newGame.decimal'));

// п55.4а (Т.529): назви й описи — гетерами (мовою інтерфейсу на мить звертання, а не імпорту)
function roleInfo(role: BattleRole, glyph: string, icon: IconName, ap: number): RoleInfo {
  return {
    get name() {
      return t(`role.${role}.name`);
    },
    get action() {
      return t(`role.${role}.action`);
    },
    get tile() {
      return t(`role.${role}.tile`);
    },
    glyph,
    icon,
    ap,
    get desc() {
      return roleDesc(role);
    },
  };
}

export const ROLE_INFO: Record<BattleRole, RoleInfo> = {
  assault: roleInfo('assault', '»', 'dash', 0),
  sniper: roleInfo('sniper', '◎', 'precise', PRECISE_AP_COST),
  medic: roleInfo('medic', '✚', 'aid', FIELD_AID_AP_COST),
  runesmith: roleInfo('runesmith', '◆', 'ward', ROLE_WARD_AP_COST), // п73.2 (ADR-0340)
};

// п22.2 (ADR-0183): опис «Точного пострілу» з множником спеціалізації («Мисливець» — ×2).
// п22.2: опис дії ролі з числом спеціалізації (без спеціалізації — `ROLE_INFO[role].desc`).
export function roleDesc(role: BattleRole, spec?: RoleSpec): string {
  if (role === 'assault') return t('role.dashDesc', { n: dashBonus(spec) });
  if (role === 'sniper') return sniperDesc(spec);
  if (role === 'runesmith') return t('role.wardDesc', { n: wardAmount(spec), r: CAST_RANGE, ap: ROLE_WARD_AP_COST });
  return t('role.aidDesc', { n: aidAmount(spec), ap: FIELD_AID_AP_COST });
}

export function sniperDesc(spec?: RoleSpec): string {
  return t('role.preciseDesc', { mult: num(preciseMult(spec)), ap: PRECISE_AP_COST });
}

// Кнопки вікна й значки розвилки (порядок — ADR-0340 п. 11)
const ROLE_ORDER: readonly BattleRole[] = ['assault', 'sniper', 'medic', 'runesmith'];

// Шеврон звання кодом (ADR-0147 п. 6): 1–4 смужки за званням 0–3; підпис — aria-label.
export function chevronHtml(rank: number): string {
  let bars = '';
  for (let i = 0; i <= rank; i++) bars += '<i></i>';
  return '<span class="chev" role="img" aria-label="' + rankText(rank) + '" title="' + rankText(rank) + '">' + bars + '</span>';
}

// Ім'я й позивний одним рядком — підпис бюстів для читача екрана
export const whoText = (name: string, career: SoldierCareer | undefined): string =>
  soldierNameText(name) + (career ? ' ' + t('shell.quoted', { s: callsignText(career.callsign) }) : '');

// ADR-0358 п. 11: бюст бійця (ростер, вікно спорядження) — кнопка його профілю
export function faceButtonHtml(id: string, cls: string, name: string, career: SoldierCareer | undefined, face: string): string {
  return `<button type="button" class="${cls}" id="${id}" aria-label="${attr(whoText(name, career))}" aria-haspopup="dialog">${face}</button>`;
}

// Рядок досвіду в ростері: «досвід 6 · до «Ветеран» 3»; найвище звання — без «до …».
export function xpLine(career: SoldierCareer): string {
  const left = xpToNextRank(career.xp);
  const rank = rankOf(career.xp);
  return t('role.xp', { xp: career.xp }) + (left === null ? t('role.xpTop') : t('role.xpNext', { rank: rankText(rank + 1), left }));
}

// п22.3 (ADR-0185; рішення власника «А. Сходинки»): смуга шляху в картці ростера — рядок на звання:
// «✓» пройдені з обраною гілкою, «●» поточне, «○» наступна розвилка з ефектом обох гілок; під ними —
// рядок досвіду (`xpLine`). «Рекрут» рядка не має — лише наступна розвилка (роль).
const roleShort = (r: BattleRole): string => ROLE_INFO[r].glyph + ' ' + lowerNoun(ROLE_INFO[r].name);

// Обрана гілка звання (1 — роль, 2 — спеціалізація, 3 — навичка); null — ще не обрано.
export function chosenBranch(career: SoldierCareer, rank: number): string | null {
  if (rank === ROLE_RANK) return career.role === null ? null : roleShort(career.role);
  const b = rank === VETERAN_RANK ? career.branches?.veteran : career.branches?.sergeant;
  return b === undefined ? null : branchText(b);
}

// Варіанти розвилки звання з ефектом: «Прорив — «Ривок» +6 AP замість +4 · Панцир — броня 1».
// п47.5 (Т.461, ADR-0287 п. 4): розвилка ролі — значки дій ролей; рядок «роль — » штурмовик · …» дослівно —
// aria-label і title групи, слово ролі — title значка.
const roleForkText = (): string => t('role.fork', { list: ROLE_ORDER.map(roleShort).join(' · ') });

function forkText(career: SoldierCareer, rank: number): string {
  if (rank === ROLE_RANK)
    return (
      '<span class="p-roles" role="img" aria-label="' +
      roleForkText() +
      '" title="' +
      roleForkText() +
      '">' +
      ROLE_ORDER.map((r) => '<span title="' + roleShort(r) + '">' + iconSvgHtml(ROLE_INFO[r].icon, 'p-role-icon') + '</span>').join('') +
      '</span>'
    );
  const opts = branchOptions(career, rank === VETERAN_RANK ? 'veteran' : 'sergeant');
  if (opts.length === 0) return t('role.specFork');
  return opts.map((b) => '<b>' + branchText(b) + '</b> — ' + branchFxText(b)).join(' · ');
}

export function careerPathHtml(career: SoldierCareer): string {
  const rank = rankOf(career.xp);
  let html = '<div class="s-path">';
  for (let r = ROLE_RANK; r <= Math.min(VETERAN_RANK, rank + 1); r++) {
    if (r > rank) html += '<div class="p-next">○ ' + rankText(r) + ': ' + forkText(career, r) + '</div>';
    else
      html +=
        '<div class="' +
        (r === rank ? 'p-cur">● ' : 'p-done">✓ ') +
        rankText(r) +
        ' · ' +
        (chosenBranch(career, r) ?? t('role.waiting')) +
        '</div>';
  }
  return html + xpBarHtml(career) + '</div>';
}

// п47.5 (Т.461, ADR-0287 п. 4): досвід — смужка до наступного звання і «досвід/поріг» («0/2»); найвище звання —
// повна смужка й число досвіду. Рядок `xpLine` дослівно — aria-label і title.
export function xpBarHtml(career: SoldierCareer): string {
  const left = xpToNextRank(career.xp);
  const goal = left === null ? career.xp : career.xp + left;
  const pct = goal === 0 ? 100 : Math.round((100 * career.xp) / goal);
  const label = xpLine(career);
  return (
    '<div class="meta s-xp" role="img" aria-label="' +
    label +
    '" title="' +
    label +
    '"><span class="xp-bar"><i style="width:' +
    pct +
    '%"></i></span><span class="xp-num">' +
    (left === null ? String(career.xp) : career.xp + '/' + goal) +
    '</span></div>'
  );
}

// Роль у ростері: «◎ снайпер»; «Боєць» і вище без ролі — «роль не обрано»; «Рекрут» — нічого.
export function roleLabel(career: SoldierCareer): string {
  if (career.role !== null) return ROLE_INFO[career.role].glyph + ' ' + lowerNoun(ROLE_INFO[career.role].name);
  return rankOf(career.xp) >= 1 ? t('role.none') : '';
}

// ADR-0358: рядок «шеврон, звання, роль» профілю (cls `pf`) і найкращого в бою (`rbest`)
export const rankLineHtml = (c: SoldierCareer, cls: string): string =>
  `<div class="${cls}-rank">${chevronHtml(rankOf(c.xp))} ${rankText(rankOf(c.xp))} <span class="${cls}-role">${roleLabel(c)}</span></div>`;

// Заголовок вікна вибору ролі (EARS 4): «Підвищення: «Шрам» — Боєць. Оберіть роль».
export function roleDialogTitle(career: SoldierCareer): string {
  return t('role.promoteRole', { callsign: callsignText(career.callsign), rank: rankText(rankOf(career.xp)) });
}

// п71.2 (ADR-0335 п. 3): вміст кнопки вибору — великий малюнок, назва й опис
const pickHtml = (id: BattleRole | CareerBranch, name: string, desc: string): string =>
  careerPicHtml(id) + '<span class="role-pick-text"><b>' + name + '</b><span class="meta">' + desc + '</span></span>';

// ADR-0358 п. 13: портрет бійця ліворуч від заголовка — 96 × 96, у низькому вікні 64 × 64 (`.role-head`, squad.css)
export const PROMO_FACE = 96;
const dialogHtml = (id: string, title: string, note: string, picks: string): string =>
  `<div class="panel screen-dialog"><div class="role-head">${bigPortraitHtml(id, PROMO_FACE)}` +
  `<div class="role-head-text"><h2 id="role-dialog-title" tabindex="-1">${title}</h2><p class="meta">${note}</p></div></div>` +
  `<div class="role-picks">${picks}</div></div>`;

// Вміст вікна вибору ролі бійця id: заголовок, примітка, чотири кнопки «Роль — «Дія»» з описом.
export function roleDialogHtml(career: SoldierCareer, id: string): string {
  const picks = ROLE_ORDER.map(
    (r) =>
      '<button type="button" class="role-pick" data-role="' +
      r +
      '" id="btn-role-' +
      r +
      '">' +
      pickHtml(r, ROLE_INFO[r].name + ' — ' + t('shell.quoted', { s: ROLE_INFO[r].action }), ROLE_INFO[r].desc) +
      '</button>'
  ).join('');
  return dialogHtml(id, roleDialogTitle(career), t('role.dialogNote'), picks);
}

// п22.3 (ADR-0185; тексти власника «Як на аркуші»): вікно вибору гілки за зразком вікна ролі.
// Заголовок: «Підвищення: «Сокіл» — Сержант. Оберіть спеціалізацію» / «… — Ветеран. Оберіть навичку».
export function branchDialogTitle(career: SoldierCareer, tier: BranchTier): string {
  return t(tier === 'veteran' ? 'role.promoteSkill' : 'role.promoteSpec', {
    callsign: callsignText(career.callsign),
    rank: rankText(tier === 'veteran' ? VETERAN_RANK : SERGEANT_RANK),
  });
}

// Примітка під заголовком: спеціалізація підсилює дію своєї ролі, навичка діє в кожному бою.
export function branchDialogNote(career: SoldierCareer, tier: BranchTier): string {
  if (tier === 'veteran' || career.role === null) return t('role.skillNote');
  return t('role.specNote', { action: ROLE_INFO[career.role].action });
}

// Вміст вікна бійця id: заголовок, примітка, дві кнопки «Назва» з ефектом гілки (каталог п22.2).
export function branchDialogHtml(career: SoldierCareer, tier: BranchTier, id: string): string {
  const picks = branchOptions(career, tier)
    .map(
      (b: CareerBranch) =>
        '<button type="button" class="role-pick" data-branch="' +
        b +
        '" id="btn-branch-' +
        b +
        '">' +
        pickHtml(b, branchText(b), branchFxText(b)) +
        '</button>'
    )
    .join('');
  return dialogHtml(id, branchDialogTitle(career, tier), branchDialogNote(career, tier), picks);
}

// Коротка причина під неактивною плиткою ролі (патерн Т.33) — за кодом відмови ядра (п55.4в).
function shortReason(r: RuleRef): string {
  if (r.code === 'role.none') return t('role.reason.noRole');
  if (r.code === 'role.used') return t('role.reason.used');
  if (r.code === 'role.noAimed') return t('role.reason.noAimed'); // п20.4 (рішення власника «А»)
  if (r.code === 'role.ap') return t('role.reason.ap');
  return t('role.reason.other');
}

export interface RoleTileView {
  role: BattleRole | null; // роль вибраного (null — немає вибраного чи ролі)
  label: string; // підпис плитки (aria-label)
  hint: string; // тултіп: опис дії + причина
  reason: string | null; // коротка причина під плиткою; null — доступна
}

// Стан плитки дії ролі для вибраного бійця: причина — з roleActionRule ядра (EARS 6).
export function roleTileView(state: GameState, selId: string | null): RoleTileView {
  const role = selId === null ? null : (state.roles?.[selId]?.role ?? null);
  if (selId === null) return { role: null, label: t('role.tile'), hint: t('role.hint'), reason: null };
  if (role === null) {
    return { role: null, label: t('role.tile'), hint: t('role.hint') + t('role.hintNoRole'), reason: t('role.reason.noRole') };
  }
  const info = ROLE_INFO[role];
  const spec = state.roles?.[selId]?.spec; // п22.2 (ADR-0183): число дії і «двічі» — за спеціалізацією
  const base = t('role.tileHint', {
    ap: info.ap,
    action: info.action,
    desc: roleDesc(role, spec),
    times: t(spec === 'rescuer' || spec === 'keeper' ? 'role.twice' : 'role.once'),
  });
  const block = roleActionRule(state, selId, role);
  return {
    role,
    label: info.tile,
    hint: block === null ? base : base + ' — ' + ruleUiText(block),
    reason: block === null ? null : shortReason(block),
  };
}
