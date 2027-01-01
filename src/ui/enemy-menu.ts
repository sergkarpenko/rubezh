// Т.131 (кандидат 128, рішення 4 дизайн-сесії Т.125): меню на ворогові.
// Тап по видимому демону без зведеного режиму — картка біля нього: назва, HP
// числом і смугою, відстань, зброя демона; кнопки пострілів з AP і шансом
// (стріляють одразу) і «Граната» (зводить гранату з епіцентром на демоні).
// п20.2–п20.5: шанс кнопок — з укриттям цілі від стрільця (ADR-0166), рядок укриття — під відстанню (ADR-0169).
// Чисті функції: стан бою → дані картки → HTML і місце; DOM чіпає src/ui/battle.ts.
// п17.2 (ADR-0149 п. 15; рішення власника «А. Окремий рядок»): ближній бій — «впритул»
// замість дальності; зброя з одним режимом — рядок «Лише …»; броня — рядок «Броня N: −N
// від влучання». Назва типу — в імені; п21.5 (ADR-0179): «Гончак Скрегіт» і бюст у шапці.
import {
  GRENADE_AP_COST,
  GRENADE_RANGE,
  calculateHitChance,
  shotBonus,
  shotCover,
  distance,
  hasLineOfSight,
  hasTerrainLine,
  weaponHasMode,
  CAST_RANGE,
  MEND_AMOUNT,
  WARD_AMOUNT,
  wardenShielded,
  type CoverLevel,
  type GameState,
  type ShotMode,
  type Unit,
  WEB_AP,
  WEB_TURNS,
} from '../core/combat';
import { BLINK_RANGE, ENEMY_NAMES, VOICE_DAMAGE, VOICE_EVERY, enemyKind, type EnemyKind } from '../core/enemies'; // п30.8: «Хвиля Голосу»
import { UNIT_ATLAS_H, UNIT_ATLAS_W, atlasRowOf } from '../render';
import { FACE_ORDER, LOOK_AS } from '../core/render-core';
import { coverMenuLine } from './cover-ui';
import { NEST_EVERY } from '../core/mission';
import { objectiveOf } from '../core/objective';
import type { BroodId } from '../core/broods';
import { broodEffectText, broodText, unitNameText, weaponNameText } from './core-names';
import { lang, t, type Key } from './i18n';
import { lootNote } from './loot-battle';
import { BATTLE_UK } from './i18n/uk/battle';
import unitAtlasUrl from '../../assets/units-atlas.png';
import enemyPortraitsUrl from '../../assets/enemy-portraits.png';

// Чому дія недоступна — ті самі перевірки, що й assertCanFire / throwGrenade ядра
// п20.4 (ADR-0168): 'mode' — режиму немає у зброї стрільця (перша перевірка assertCanFire після цілі)
export type MenuBlock = 'mode' | 'ap' | 'range' | 'los' | 'none' | null;

export interface EnemyMenuShot {
  mode: ShotMode;
  label: string;
  ap: number;
  chancePct: number;
  shots: number;
  block: MenuBlock;
}

export interface EnemyMenuView {
  id: string;
  kind: EnemyKind; // п17.5: тип — мініатюра з ряду атласа
  name: string;
  hp: number;
  maxHp: number;
  weapon: string;
  damage: readonly [number, number];
  weaponRange: number;
  only: ShotMode | null; // п17.2: єдиний режим зброї ворога (око — прицільний), інакше null
  armor: number; // п17.2: броня (голем — 2), 0 — без броні
  // п22.6 (ADR-0188): виводок і його особливість словами; null — без виводку; champion — вінець
  brood: { id: BroodId; name: string; effect: string } | null;
  champion: boolean;
  dmgBonus: number; // «Попіл»: + до шкоди — рядок «Шкода» показує з ним
  // п23.6 (ADR-0197): якір Розриву — замість рядка шкоди правило підкріплення; null — звичайний ворог
  anchor: { every: number; max: number; called: number } | null;
  // п26.5 (ADR-0217; ADR-0213 п. 19): наміри — рядки стану, як значки на полі (відступ, дозор); порожньо — рядків немає
  intent: ('watch' | 'retreat')[];
  ward: number; // п29.3 (ADR-0237 п. 5): «Оберіг» заклинача — скільки ще поглине; 0 — немає
  // п29.5 (ADR-0239): вузол щита «Серця»; Вартовий під щитом
  node: boolean;
  shielded: boolean;
  courier: boolean; // п51.3 (ADR-0291): кур'єр «Кур'єра Розриву» — без зброї, біжить до розлому
  // null — бійця не вибрано: картка лише з інформацією
  // п20.5: cover — укриття цілі від стрільця (undefined — укриття не діє: бій без `cover`, удар впритул)
  // п75.4: venom — «Отрута рою» бійця ще не вжита: рядок «+N шкоди»
  shooter: { dist: number; cover: CoverLevel | undefined; shots: EnemyMenuShot[]; grenade: MenuBlock | undefined; venom: string } | null;
}

// Порядок кнопок — як плитки й клавіші 1–3
export const MENU_SHOTS: readonly ShotMode[] = ['snap', 'aimed', 'auto'];
const SHOT_LABEL = { snap: 'tb.snap', aimed: 'tb.aimed', auto: 'tb.auto' } as const satisfies Record<ShotMode, Key>;
// п20.4: «немає в зброї» — той самий підпис, що на плитці режиму; «без гранат» — що на плитці гранати
const BLOCK_TEXT = {
  mode: 'em.block.mode',
  ap: 'em.block.ap',
  range: 'em.block.range',
  los: 'em.block.los',
  none: 'em.block.none',
} as const satisfies Record<Exclude<MenuBlock, null>, Key>;

// п23.5: лічильник покликаних якорем — з мети бою «Якір»; в іншому бою — null
function anchorView(state: GameState): EnemyMenuView['anchor'] {
  const a = objectiveOf(state, 'anchor');
  return a === undefined ? null : { every: a.every, max: a.max, called: a.called };
}

export function enemyMenuView(state: GameState, target: Unit, shooter: Unit | undefined): EnemyMenuView {
  const w = target.weapon;
  const view: EnemyMenuView = {
    id: target.id,
    kind: enemyKind(target),
    name: target.name,
    hp: target.hp,
    maxHp: target.maxHp,
    weapon: weaponNameText(w.name),
    damage: w.damage,
    weaponRange: w.range,
    only: w.only?.length === 1 ? w.only[0] : null,
    armor: target.armor ?? 0,
    brood: target.brood === undefined ? null : { id: target.brood, name: broodText(target.brood), effect: broodEffectText(target) ?? '' },
    champion: target.champion === true,
    dmgBonus: target.dmgBonus ?? 0,
    anchor: target.anchor === true ? anchorView(state) : null,
    intent:
      target.anchor === true
        ? []
        : [...(target.retreat === 'on' ? ['retreat' as const] : []), ...(target.overwatch ? ['watch' as const] : [])],
    ward: target.ward ?? 0,
    node: target.node === true,
    shielded: wardenShielded(state, target),
    courier: target.courier === true,
    shooter: null,
  };
  if (shooter === undefined) return view;
  const dist = distance(shooter.pos, target.pos);
  const los = hasLineOfSight(state, shooter.pos, target.pos, shooter.side);
  const cover = shotCover(state, shooter, target);
  const shots = MENU_SHOTS.map((mode): EnemyMenuShot => {
    const p = shooter.weapon.modes[mode];
    // порядок причин — як у assertCanFire: режим зброї (п20.4), дальність, лінія, AP
    const block: MenuBlock = !weaponHasMode(shooter.weapon, mode)
      ? 'mode'
      : dist > shooter.weapon.range
        ? 'range'
        : !los
          ? 'los'
          : shooter.ap < p.apCost
            ? 'ap'
            : null;
    return {
      mode,
      label: t(SHOT_LABEL[mode]),
      ap: p.apCost,
      chancePct: Math.round(calculateHitChance(shooter, mode, cover, target.evade, shotBonus(state, shooter)) * 100), // п20.2: з укриттям цілі; п22.6: «Тінь»
      shots: p.shots,
      block,
    };
  });
  // граната: порядок — як у throwGrenade (предмет, AP, дальність, лінія кидка)
  const grenade: MenuBlock = !state.items?.[shooter.id]?.grenade
    ? 'none'
    : shooter.ap < GRENADE_AP_COST
      ? 'ap'
      : dist > GRENADE_RANGE
        ? 'range'
        : !hasTerrainLine(state, shooter.pos, target.pos) // п17.4: лінія кидка — лише рельєф
          ? 'los'
          : null;
  // ADR-0381 п. 20: робот гранат не кидає — рядка немає
  view.shooter = { dist, cover, shots, grenade: shooter.robot ? undefined : grenade, venom: lootNote(state, shooter, 'venom').trim() };
  return view;
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hpColor(hp: number, maxHp: number): string {
  return hp >= maxHp ? 'rgb(var(--ok-83))' : hp > maxHp / 2 ? 'rgb(var(--gold-85))' : 'rgb(var(--bad-73))';
}

// кнопка — два рядки: назва і «AP · шанс»; недоступна — вимкнена, замість другого рядка причина
// (кнопка вузька: 88 px тексту — виміри Т.131 з DejaVu Sans)
function button(action: string, label: string, ap: number, chance: string, block: MenuBlock): string {
  const meta = block === null ? ap + ' AP · ' + chance : t(BLOCK_TEXT[block]);
  return (
    '<button type="button" data-act="' +
    action +
    '"' +
    (block === null ? '' : ' disabled') +
    '><span class="em-lbl">' +
    label +
    '</span><span class="em-meta">' +
    meta +
    '</span></button>'
  );
}

// п17.5 (ADR-0152; рішення власника «А. Мініатюра типу»): кадр «стій» свого ряду атласа бійців —
// фігура (x 8–88, y 33–93 кадру 96) у 2/3 масштабу: 53 × 40 px; атлас 480 × 480 → 320 × 320
// (п21.6, ADR-0180: атлас 672 × 480 зі стовпцями пострілу вгору / вниз → 448 × 320; п29.6, ADR-0240: 672 × 1056 → 448 × 704; п30.9, ADR-0254: 672 × 1152 → 448 × 768).
// п21.5 (ADR-0179): це запасний шар під бюстом — видно, якщо атлас бюстів не завантажився;
// у колі 40 px фігуру зсунуто на FACE_SHIFT, щоб тулуб був по центру.
export const FACE_SCALE = 2 / 3;
const FACE_SHIFT = -6;
// п21.5 (ADR-0179; рішення власника «А. 4 на тип»): мальований бюст ворога з атласа
// assets/enemy-portraits.png (клітинки 96 × 96): ряд — тип (ENEMY_ORDER), стовпець —
// обличчя 0–3 за місцем імені в пулі типу (ENEMY_NAMES) по колу; ім'я поза пулом — обличчя 0.
// п29.6 (ADR-0240): 384 × 960 — ряди за FACE_ORDER (ENEMY_ORDER, далі боси з одним обличчям); тип — ряд вигляду (LOOK_AS).
// п30.9 (ADR-0254): 384 × 1056 — ряд 10 — Аватар Голосу. п36.8 (Т.374): 384 × 1152 — ряд 11 — «Культист». п63.4 (Т.617): 384 × 1248 — ряд 12 — «Мерехтун».
// п70.4 (Т.669): 384 × 1344 — ряд 13 — «Ткач».
export const ENEMY_PORTRAIT_SIZE = 40;
export const ENEMY_FACES = 4;
export function enemyPortraitCell(kind: EnemyKind, name: string): { col: number; row: number } {
  const i = ENEMY_NAMES[kind].indexOf(name.split(' ')[1] ?? '');
  return { col: Math.max(i, 0) % ENEMY_FACES, row: FACE_ORDER.indexOf(LOOK_AS[kind]) }; // п29.6: ряд вигляду
}
export function enemyFaceStyle(kind: EnemyKind, name: string): string {
  const c = enemyPortraitCell(kind, name);
  const atlas = ENEMY_PORTRAIT_SIZE * ENEMY_FACES;
  const x = -Math.round(8 * FACE_SCALE) + FACE_SHIFT;
  const y = -Math.round((atlasRowOf(kind) * 96 + 33) * FACE_SCALE);
  return (
    'background-image:url(' +
    enemyPortraitsUrl +
    '),url(' +
    unitAtlasUrl +
    ');background-size:' +
    atlas +
    'px ' +
    ENEMY_PORTRAIT_SIZE * FACE_ORDER.length +
    'px,' +
    UNIT_ATLAS_W * FACE_SCALE +
    'px ' +
    UNIT_ATLAS_H * FACE_SCALE +
    'px;background-position:' +
    -c.col * ENEMY_PORTRAIT_SIZE +
    'px ' +
    -c.row * ENEMY_PORTRAIT_SIZE +
    'px,' +
    x +
    'px ' +
    y +
    'px'
  );
}

// п22.6 (ADR-0188): рядок виводку під смугою HP; чемпіон — з вінцем «♛».
function broodLine(v: EnemyMenuView): string {
  if (v.brood === null) return '';
  return (
    '<div class="em-line em-brood" data-brood="' +
    v.brood.id +
    '">' +
    (v.champion ? t('em.champion') : '') +
    esc(t('em.brood', { name: v.brood.name })) +
    (v.brood.effect !== '' ? ': ' + esc(v.brood.effect) : '') + // демон — лише вигляд, без особливості
    '</div>'
  );
}

// п51.3 (ADR-0291; рішення власника карткою п51.3): рядок картки кур'єра замість шкоди
// (сталі `COURIER_MENU_LINE`, `INTENT_TEXT` — український рядок для тестів; на екрані — `t()`, п55.2)
export const COURIER_MENU_LINE = BATTLE_UK['em.courier'];

// п23.6 (ADR-0197): обличчя якоря — вир кодом (CSS), без бюста з атласа
export const ANCHOR_FACE_STYLE =
  'background:radial-gradient(circle,#ffd1e6 0 18%,#ff2e88 19% 34%,#2a1030 35% 52%,#c45cff 53% 60%,#14141e 61%)';
// #1153: рядок особливого правила ворога — клас em-rule: лишається й на стислій картці (battle.css)
function weaponLine(v: EnemyMenuView): string {
  // п29.5 (ADR-0239): вузол щита — без зброї; матка — нерухома, кличе зграю; Вартовий — промінь по лінії
  if (v.node) return '<div class="em-line em-rule em-anchor">' + t('em.node') + '</div>';
  if (v.courier) return '<div class="em-line em-rule em-anchor">' + t('em.courier') + '</div>'; // п51.3 (ADR-0291)
  const boss =
    v.kind === 'queen'
      ? '<div class="em-line em-rule">' + t('em.queen', { n: NEST_EVERY }) + '</div>'
      : v.kind === 'warden'
        ? '<div class="em-line em-rule">' + t('em.warden') + '</div>'
        : v.kind === 'avatar' // п30.8 (ADR-0253)
          ? '<div class="em-line em-rule">' + t('em.avatar', { n: VOICE_EVERY, dmg: VOICE_DAMAGE }) + '</div>'
          : v.kind === 'blinker' // п63.3 (Т.616, ADR-0323 п. 2): стрибок — над рядком шкоди
            ? '<div class="em-line em-rule">' + t('em.blinker', { n: BLINK_RANGE }) + '</div>'
            : v.kind === 'weaver' // п70.3 (Т.668, ADR-0333 п. 2): тенета — над рядком шкоди
              ? '<div class="em-line em-rule">' + t('em.weaver', { n: WEB_TURNS, ap: WEB_AP }) + '</div>'
              : '';
  if (v.anchor !== null)
    return (
      '<div class="em-line em-rule em-anchor">' +
      t('em.anchor', { every: v.anchor.every, called: v.anchor.called, max: v.anchor.max }) +
      '</div>'
    );
  // п29.3 (ADR-0237 п. 2): заклинач не стріляє — замість шкоди його чари
  if (v.kind === 'caster')
    return '<div class="em-line em-rule">' + t('em.caster', { ward: WARD_AMOUNT, mend: MEND_AMOUNT, range: CAST_RANGE }) + '</div>';
  return (
    boss +
    '<div class="em-line" title="' +
    esc(t('shell.quoted', { s: v.weapon })) +
    '">' +
    t('em.damage', { min: v.damage[0] + v.dmgBonus, max: v.damage[1] + v.dmgBonus }) +
    (v.weaponRange === 1 ? t('em.melee') : t('em.range', { n: v.weaponRange })) +
    '</div>'
  );
}

// п26.5 (ADR-0217): рядок стану під шкодою — той самий намір, що значок над ворогом
const INTENT_KEY = { watch: 'em.watch', retreat: 'em.retreat' } as const satisfies Record<'watch' | 'retreat', Key>;
export const INTENT_TEXT: Record<'watch' | 'retreat', string> = { watch: BATTLE_UK['em.watch'], retreat: BATTLE_UK['em.retreat'] };
// «Лише прицільний»: українською назва режиму малою (як було), англійською — як на плитці («Aimed only»)
function onlyLine(mode: ShotMode): string {
  const name = t(SHOT_LABEL[mode]);
  return t('em.only', { mode: lang() === 'uk' ? name.toLowerCase() : name });
}

function intentLine(v: EnemyMenuView): string {
  return v.intent.map((k) => '<div class="em-line em-intent" data-intent="' + k + '">' + t(INTENT_KEY[k]) + '</div>').join('');
}

export function enemyMenuHtml(v: EnemyMenuView): string {
  const pct = v.maxHp > 0 ? Math.round((v.hp / v.maxHp) * 100) : 0;
  let html =
    '<div class="em-head"><span class="em-face" data-kind="' +
    v.kind +
    '" data-face="' +
    enemyPortraitCell(v.kind, v.name).col +
    '"' +
    (v.brood !== null ? ' data-brood="' + v.brood.id + '"' : '') +
    (v.champion ? ' data-champion="1"' : '') +
    ' style="' +
    (v.anchor !== null || v.node ? ANCHOR_FACE_STYLE : enemyFaceStyle(v.kind, v.name)) +
    '"></span><span class="em-name">' +
    esc(unitNameText(v.name)) +
    '</span><span class="em-hpn">HP ' +
    v.hp +
    '/' +
    v.maxHp +
    '</span></div>' +
    '<div class="em-hp"><i style="width:' +
    pct +
    '%;background:' +
    hpColor(v.hp, v.maxHp) +
    '"></i></div>' +
    broodLine(v) +
    weaponLine(v) +
    intentLine(v) +
    (v.ward > 0 ? '<div class="em-line em-ward">' + t('em.ward', { n: v.ward }) + '</div>' : '') + // п29.3
    (v.shielded ? '<div class="em-line em-ward">' + t('em.shielded') + '</div>' : ''); // п29.5
  // п17.2: рядок єдиного режиму — для зброї на відстані (удар гончака вже «впритул»)
  if (v.only !== null && v.weaponRange > 1) html += '<div class="em-line">' + onlyLine(v.only) + '</div>';
  if (v.armor > 0) html += '<div class="em-line">' + t('em.armor', { n: v.armor }) + '</div>';
  const s = v.shooter;
  if (s === null) return html + '<div class="em-line em-hint">' + t('em.pickShooter') + '</div>';
  html += '<div class="em-line">' + t('em.dist', { n: s.dist }) + '</div>';
  // п20.5 (рішення власника «А. З множником»): рядок укриття цілі від обраного бійця
  const coverLine = coverMenuLine(s.cover);
  if (coverLine !== null) html += '<div class="em-line em-cover" data-cover="' + s.cover + '">' + coverLine + '</div>';
  if (s.venom !== '') html += '<div class="em-line em-rule em-loot">✦ ' + s.venom.replace(/\.$/, '') + '</div>';
  html += '<div class="em-acts">';
  for (const shot of s.shots) {
    html += button(
      shot.mode,
      shot.label,
      shot.ap,
      (shot.shots > 1 ? shot.shots + '×' : '') + '~' + t('shell.pct', { n: shot.chancePct }),
      shot.block
    );
  }
  if (s.grenade !== undefined) html += button('grenade', t('tb.grenade'), GRENADE_AP_COST, t('em.zone'), s.grenade);
  return html + '</div>';
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Місце картки в межах поля (координати контейнера поля, CSS px): праворуч від
// клітинки демона; не вміщується — ліворуч («перевертається»), далі — під нею чи над нею;
// поперек — центр на клітинці, притиснутий до меж поля. Ніде цілком (мале поле, демон у
// центрі) — на ширшому боці, притиснута до краю, covers: true — картка накриває клітинку
// демона, і battle.ts пробує компактну картку (аудит PR #444).
export type MenuSide = 'right' | 'left' | 'below' | 'above';
export function enemyMenuPlace(
  cell: Box,
  field: Box,
  w: number,
  h: number,
  gap = 6
): { left: number; top: number; side: MenuSide; covers: boolean } {
  const fr = field.left + field.width;
  const fb = field.top + field.height;
  const clampX = (x: number): number => Math.max(field.left, Math.min(x, fr - w));
  const clampY = (y: number): number => Math.max(field.top, Math.min(y, fb - h));
  const midY = clampY(cell.top + cell.height / 2 - h / 2);
  const midX = clampX(cell.left + cell.width / 2 - w / 2);
  const right = cell.left + cell.width + gap;
  const left = cell.left - gap - w;
  const below = cell.top + cell.height + gap;
  const above = cell.top - gap - h;
  let at: { left: number; top: number; side: MenuSide; covers: boolean };
  if (right + w <= fr) at = { left: right, top: midY, side: 'right', covers: false };
  else if (left >= field.left) at = { left, top: midY, side: 'left', covers: false };
  else if (below + h <= fb) at = { left: midX, top: below, side: 'below', covers: false };
  else if (above >= field.top) at = { left: midX, top: above, side: 'above', covers: false };
  else if (fr - right >= cell.left - gap - field.left) at = { left: clampX(right), top: midY, side: 'right', covers: true };
  else at = { left: clampX(left), top: midY, side: 'left', covers: true };
  return { left: Math.round(at.left), top: Math.round(at.top), side: at.side, covers: at.covers };
}
