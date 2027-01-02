// Т.130 (кандидат 127, рішення 3 дизайн-сесії Т.125): смуга загону в бою.
// Картка бійця — аватар «шолом» (ADR-0118), ім'я, HP числом і смугою, AP
// поділками, риска кольору бійця; вибраний — рамка і світіння його кольору.
// Клік по картці — те саме, що тап по бійцю на полі (src/ui/input.ts).
// Чисті функції: стан бою → дані карток → HTML; DOM чіпає лише src/ui/battle.ts.
import { entryOf } from '../core/lookup';
import { turnAp, type GameState, type Unit } from '../core/combat';
import { rankOf, type SoldierCareer } from '../core/career';
import { fighterLook } from '../core/render-core';
import { PORTRAIT_INSET, portraitHtml } from './portrait';
import { ROLE_INFO, chevronHtml } from './roles';
import { byGender } from './text';
import { weaponIconHtml, weaponIdOf } from './weapon-icon';
import type { WeaponId } from '../core/weapons';
import { callsignText, unitNameText } from './core-names';
import { t } from './i18n';
import { TECH_ID } from '../core/mission';
import npcPortraitsUrl from '../../assets/npc-portraits.png';

export type SquadCardStatus = 'ready' | 'down' | 'evac';

export interface SquadCardView {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  ap: number;
  maxAp: number;
  status: SquadCardStatus;
  selected: boolean;
  // п16.4 (ADR-0147 п. 6): позивний замість імені, звання (шеврон) і значок ролі; без кар'єри — ім'я
  callsign?: string;
  rank?: number;
  roleGlyph?: string;
  // п20.5 (ADR-0169; EARS 9): зброя бійця — мальована іконка в рядку імені; поза каталогом — без іконки
  weapon?: WeaponId;
  // п22.7 (ADR-0189; рішення власника «А. Плитка «Стимул»»): витратники казана — true є, false витрачено, без поля — не було
  stim?: boolean;
  shield?: boolean;
  // п23.6 (ADR-0197): цивільний «Порятунку» — аватар-силует замість шолома, без зброї
  civilian?: true;
  // п27.7 (ADR-0226, 246 (в)): турель штурму — на телефоні компактна картка (аватар і смуга HP), 9 карток вміщаються
  turret?: true;
  robot?: true; // ADR-0381 п. 35: «Борсук» — картка бійця (ходить, тож AP видно) зі своїм значком
  // п31.3 (ADR-0261 п. 3): броня бійця (> 0) — щит із числом у куті портрета; номер турелі — на компактній картці
  armor?: number;
  turretNo?: number;
}

// Префікс id кліпа аватара в смузі: той самий боєць є й у ростері (`av-cp-<id>`).
export const SQUAD_CLIP_PREFIX = 'sq-cp-';
// п20.5: ширина іконки зброї на картці, CSS px (42 × 14)
export const SQUAD_WEAPON_W = 42;
// п21.4 (ADR-0178): сторона аватара (бюст у кільці) на картці смуги загону, CSS px — рішення власника «Б. Більші»
export const SQUAD_AVATAR = 32;
// п23.6 (ADR-0197): колір картки цивільного — колір обличчя силуету
export const CIVILIAN_CARD = '#d8b98a';

// Хто вийшов сам: бійці й цивільні — у evacuated, «Борсук» — окремо (ADR-0381 п. 24)
export const leftField = (state: Pick<GameState, 'evacuated' | 'robotOut'>): Unit[] => [
  ...(state.evacuated ?? []),
  ...(state.robotOut ? [state.robotOut] : []),
];

// Порядок карток — порядок висадки (перші id оперативників у стані бою);
// загиблий лишається в units, евакуйований переходить у evacuated — картка
// не міняє місця. Невідомі порядку id (не мали б з'являтись) — у кінці.
export function squadOrder(state: GameState): string[] {
  const ids = state.units.filter((u) => u.side === 'player').map((u) => u.id);
  for (const u of leftField(state)) if (!ids.includes(u.id)) ids.push(u.id);
  return ids;
}

export function squadCards(
  state: GameState,
  order: string[],
  selectedId: string | null,
  careers: Readonly<Record<string, SoldierCareer>> = {},
  shownHp: ReadonlyMap<string, number> = new Map() // #639: HP, яке черга анімацій ще не відіграла (pendingHp, Т.218)
): SquadCardView[] {
  const byId = new Map<string, { u: GameState['units'][number]; status: SquadCardStatus }>();
  // п29.4 (ADR-0238): генератор «Оборони» — не боєць, картки в смузі не має
  for (const u of state.units) if (u.side === 'player' && u.objective !== true) byId.set(u.id, { u, status: u.alive ? 'ready' : 'down' });
  for (const u of leftField(state)) byId.set(u.id, { u, status: 'evac' });
  const ids = [...order.filter((id) => byId.has(id)), ...[...byId.keys()].filter((id) => !order.includes(id))];
  return ids.map((id) => {
    const { u, status: core } = byId.get(id)!;
    // #639: смертельне влучання ще летить — картка до його кадру жива, з HP до нього (вибулий — з кадром влучання)
    const shown = core === 'down' ? shownHp.get(id) : undefined;
    const status: SquadCardStatus = shown !== undefined && shown > 0 ? 'ready' : core;
    const c = entryOf(careers, id);
    const role = state.roles?.[id]?.role;
    const weapon = weaponIdOf(u.weapon);
    const it = state.items?.[id];
    const tNo = u.turret === true ? turretNo(u.name) : null;
    return {
      ...(it?.stim !== undefined ? { stim: it.stim } : {}),
      ...(it?.shield !== undefined ? { shield: it.shield } : {}),
      ...(c ? { callsign: c.callsign, rank: rankOf(c.xp) } : {}),
      ...(role ? { roleGlyph: ROLE_INFO[role].glyph } : {}),
      ...(weapon !== null ? { weapon } : {}),
      ...(u.civilian === true ? { civilian: true as const } : {}),
      ...(u.turret === true && !u.robot ? { turret: true as const } : {}),
      ...(u.robot ? { robot: true as const } : {}),
      ...(u.turret !== true && u.armor !== undefined && u.armor > 0 ? { armor: u.armor } : {}),
      ...(tNo !== null ? { turretNo: tNo } : {}),
      id,
      name: u.name,
      hp: status === 'down' ? 0 : (shown ?? shownHp.get(id) ?? u.hp),
      maxHp: u.maxHp,
      ap: status === 'ready' && u.alive ? u.ap : 0,
      // п30.5 (289 (а), аудит PR #624): поділок — AP ходу з доктриною («Штурм» +2) і не менше поточних AP («Ривок»,
      // «Стимулятор» дають понад максимум)
      maxAp: Math.max(turnAp(state, u), u.ap),
      status,
      selected: status === 'ready' && id === selectedId,
    };
  });
}

// п31.3: номер турелі — число в кінці назви («Турель 2» → 2, assault.ts); без числа — null
export function turretNo(name: string): number | null {
  const m = /(\d+)$/.exec(name);
  return m ? Number(m[1]) : null;
}

// п31.3 (ADR-0261 п. 3, макет набору 1): щит 18 × 20 px із числом броні — у куті портрета картки загону
export function armorShieldHtml(armor: number): string {
  return (
    '<svg class="sq-armor" width="18" height="20" viewBox="0 0 18 20" aria-hidden="true">' +
    '<path d="M9 1l7 2.6v5.6c0 4.6-3 8-7 9.8-4-1.8-7-5.2-7-9.8V3.6z" fill="rgb(var(--nk-16c))" stroke="rgb(var(--accent))" stroke-width="1.4"/>' +
    '<text x="9" y="13.6" text-anchor="middle" font-size="10" font-weight="700" fill="rgb(var(--accent))">' +
    armor +
    '</text></svg>'
  );
}

// Колір смуги HP — та сама шкала, що в ростері (hpColor у panels.ts), але яскравіша для смуги
function hpBarColor(hp: number, maxHp: number): string {
  return hp >= maxHp ? 'rgb(var(--ok-83))' : hp > maxHp / 2 ? 'rgb(var(--gold-85))' : 'rgb(var(--bad-73))';
}

// #rrggbb → rgba(…, a): світіння вибраної картки кольору бійця
export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + a + ')';
}

export function squadCardLabel(c: SquadCardView): string {
  // п16.4: «Іван «Крук»» — ім'я з позивним (на картці — позивний, ім'я — у підписі для диктора й підказці)
  // п55.4а (Т.529): ім'я й позивний — мовою інтерфейсу; рід — за українським ім'ям ядра
  const name = unitNameText(c.name);
  const who = c.callsign === undefined ? name : name + ' ' + t('shell.quoted', { s: callsignText(c.callsign) });
  if (c.status === 'down' && c.robot) return who + ': ' + t('sq.downRobot');
  if (c.status === 'down') return who + ': ' + byGender(c.name, t('sq.downM'), t('sq.downF'));
  if (c.status === 'evac') return who + ': ' + t('sq.evac');
  // п34.2 (Т.351, ADR-0267 Т6): броня числом — і в підказці картки та для диктора
  const armor = c.armor !== undefined ? t('sq.armor', { n: c.armor }) : '';
  return who + ': HP ' + c.hp + '/' + c.maxHp + ' · AP ' + c.ap + '/' + c.maxAp + armor + itemsLabel(c);
}

// п22.7: «· стимулятор · щит витрачено» — для диктора й підказки картки
function itemsLabel(c: SquadCardView): string {
  const part = (v: boolean | undefined, name: string): string => (v === undefined ? '' : ' · ' + name + (v ? '' : t('sq.spent')));
  return part(c.stim, t('sq.stim')) + part(c.shield, t('sq.shield'));
}

// п22.7: значки ⚡ (стимулятор) і ◈ (щит) після поділок AP; витрачений — приглушений
const STIM_GLYPH = '⚡';
const SHIELD_GLYPH = '◈';
function itemsHtml(c: SquadCardView): string {
  const g = (v: boolean | undefined, glyph: string, k: string): string =>
    v === undefined ? '' : '<i class="sq-it ' + k + (v ? ' on' : '') + '" aria-hidden="true">' + glyph + '</i>';
  const html = g(c.stim, STIM_GLYPH, 'stim') + g(c.shield, SHIELD_GLYPH, 'shield');
  return html === '' ? '' : '<span class="sq-items">' + html + '</span>';
}

// п71.3 (Т.676): портрети тих, кого загін рятує, — аркуш Gemini, клітинки 96 × 96 в один ряд (конвертер —
// scripts/assets/convert_p71_t676.py): двоє цивільних «Порятунку» і техномант «Ескорту»; інший id — лише силует
export const NPC_PORTRAIT_IDS: readonly string[] = ['c1', 'c2', TECH_ID];

// п23.6 (ADR-0197): силует кодом у колі; п71.3 — запасний вигляд під портретом, як шолом під бюстом (portrait.ts)
export function civilianAvatarHtml(id: string, size: number): string {
  const silhouette =
    '<svg class="sq-civ" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.5" fill="#14141e" stroke="#d8b98a"/>' +
    '<path d="M6.5 21l1.2-7.5h8.6l1.2 7.5z" fill="#6f5a7a"/><circle cx="12" cy="9" r="3.4" fill="#d8b98a"/></svg>';
  const cell = NPC_PORTRAIT_IDS.indexOf(id);
  if (cell < 0) return silhouette;
  const inner = size - 2 * PORTRAIT_INSET;
  return (
    '<span class="pt" data-npc="' +
    id +
    '" style="width:' +
    size +
    'px;height:' +
    size +
    'px">' +
    silhouette +
    '<i style="inset:' +
    PORTRAIT_INSET +
    'px;background-image:url(' +
    npcPortraitsUrl +
    ');background-size:' +
    inner * NPC_PORTRAIT_IDS.length +
    'px ' +
    inner +
    'px;background-position:' +
    -cell * inner +
    'px 0"></i></span>'
  );
}

function avatarHtml(c: SquadCardView): string {
  if (c.civilian === true) return civilianAvatarHtml(c.id, SQUAD_AVATAR);
  // п16.4: шеврон звання — у куті аватара (на вузькій картці не забирає місця в позивного)
  // п31.3: щит броні — у тому самому куті над шевроном; номер турелі видно лише на компактній картці (index.html)
  const extra =
    (c.rank !== undefined ? chevronHtml(c.rank) : '') +
    (c.armor !== undefined ? armorShieldHtml(c.armor) : '') +
    (c.turretNo !== undefined ? '<span class="sq-tnum" aria-hidden="true">' + c.turretNo + '</span>' : '');
  return extra !== ''
    ? '<span class="sq-av">' + portraitHtml(c.id, SQUAD_AVATAR, SQUAD_CLIP_PREFIX) + extra + '</span>'
    : portraitHtml(c.id, SQUAD_AVATAR, SQUAD_CLIP_PREFIX);
}

function cardHtml(c: SquadCardView): string {
  const col = c.civilian === true ? CIVILIAN_CARD : fighterLook(c.id).color; // п23.6: цивільний — теплий колір силуету
  const pct = c.maxHp > 0 ? Math.round((100 * Math.max(0, c.hp)) / c.maxHp) : 0;
  let foot: string;
  // Т.130 (рішення власника): картка вибулого лишається приглушеною з підписом; на телефоні — лише значок
  if (c.status === 'down')
    foot =
      '<span class="sq-state">✝<span class="sq-st-txt"> ' +
      (c.robot ? t('sq.downRobotCap') : byGender(c.name, t('sq.downMCap'), t('sq.downFCap'))) +
      '</span></span>';
  else if (c.status === 'evac') foot = '<span class="sq-state">⇧<span class="sq-st-txt"> ' + t('sq.evacCap') + '</span></span>';
  else {
    foot = '<span class="sq-ap">';
    for (let i = 0; i < c.maxAp; i++) foot += i < c.ap ? '<i class="on"></i>' : '<i></i>';
    foot += '</span>' + itemsHtml(c);
  }
  const label = squadCardLabel(c);
  return (
    '<button type="button" class="sq-card' +
    (c.turret === true ? ' sq-turret' : '') +
    (c.robot ? ' sq-robot' : '') +
    (c.selected ? ' sel' : '') +
    (c.status !== 'ready' ? ' ' + c.status : '') +
    '" data-unit="' +
    c.id +
    '" style="--c:' +
    col +
    ';--g:' +
    rgba(col, 0.55) +
    '" aria-pressed="' +
    c.selected +
    '" aria-label="' +
    label +
    '" title="' +
    label +
    (c.status === 'ready' ? t('sq.next') : '') +
    '"' +
    (c.status !== 'ready' ? ' disabled' : '') +
    '>' +
    avatarHtml(c) +
    '<span class="sq-body"><span class="sq-head"><span class="sq-name">' +
    (c.roleGlyph !== undefined ? '<span class="sq-role">' + c.roleGlyph + '</span>' : '') +
    (c.callsign !== undefined ? callsignText(c.callsign) : unitNameText(c.name)) +
    '</span>' +
    (c.weapon !== undefined ? weaponIconHtml(c.weapon, SQUAD_WEAPON_W, 'wpn-icon sq-wpn') : '') +
    '<span class="sq-hpn">' +
    (c.status === 'ready' ? c.hp + '/' + c.maxHp : '') +
    '</span></span><span class="sq-hp"><i style="width:' +
    pct +
    '%;background:' +
    hpBarColor(c.hp, c.maxHp) +
    '"></i></span>' +
    foot +
    '</span></button>'
  );
}

export function squadStripHtml(cards: SquadCardView[]): string {
  return cards.map(cardHtml).join('');
}
