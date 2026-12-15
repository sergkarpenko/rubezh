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
} from '../core/combat';
import { ENEMY_NAMES, VOICE_DAMAGE, VOICE_EVERY, enemyKind, type EnemyKind } from '../core/enemies'; // п30.8: «Хвиля Голосу»
import { UNIT_ATLAS_H, UNIT_ATLAS_W, atlasRowOf } from '../render';
import { FACE_ORDER, LOOK_AS } from '../core/render-core';
import { coverMenuLine } from './cover-ui';
import { NEST_EVERY } from '../core/mission';
import { objectiveOf } from '../core/objective';
import { broodEffect, broodName, type BroodId } from '../core/broods';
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
  shooter: { dist: number; cover: CoverLevel | undefined; shots: EnemyMenuShot[]; grenade: MenuBlock } | null;
}

// Порядок кнопок — як плитки й клавіші 1–3
export const MENU_SHOTS: readonly ShotMode[] = ['snap', 'aimed', 'auto'];
const SHOT_LABEL: Record<ShotMode, string> = { snap: 'Швидкий', aimed: 'Прицільний', auto: 'Черга' };
const BLOCK_TEXT: Record<Exclude<MenuBlock, null>, string> = {
  mode: 'немає в зброї', // п20.4: той самий підпис, що на плитці режиму
  ap: 'мало AP',
  range: 'далеко',
  los: 'немає лінії',
  none: 'без гранат', // той самий підпис, що на плитці гранати
};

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
    weapon: w.name,
    damage: w.damage,
    weaponRange: w.range,
    only: w.only?.length === 1 ? w.only[0] : null,
    armor: target.armor ?? 0,
    brood: target.brood === undefined ? null : { id: target.brood, name: broodName(target) ?? '', effect: broodEffect(target) ?? '' },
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
      label: SHOT_LABEL[mode],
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
  view.shooter = { dist, cover, shots, grenade };
  return view;
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hpColor(hp: number, maxHp: number): string {
  return hp >= maxHp ? '#7fe2a0' : hp > maxHp / 2 ? '#f5c86a' : '#ff7a7a';
}

// кнопка — два рядки: назва і «AP · шанс»; недоступна — вимкнена, замість другого рядка причина
// (кнопка вузька: 88 px тексту — виміри Т.131 з DejaVu Sans)
function button(action: string, label: string, ap: number, chance: string, block: MenuBlock): string {
  const meta = block === null ? ap + ' AP · ' + chance : BLOCK_TEXT[block];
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
// п30.9 (ADR-0254): 384 × 1056 — ряд 10 — Аватар Голосу. п36.8 (Т.374): 384 × 1152 — ряд 11 — «Культист».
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
    (v.champion ? '♛ Чемпіон · ' : '') +
    'Виводок «' +
    esc(v.brood.name) +
    '»' +
    (v.brood.effect !== '' ? ': ' + esc(v.brood.effect) : '') + // демон — лише вигляд, без особливості
    '</div>'
  );
}

// п51.3 (ADR-0291; рішення власника карткою п51.3): рядок картки кур'єра замість шкоди
export const COURIER_MENU_LINE = 'Не атакує · біжить до розлому';

// п23.6 (ADR-0197): обличчя якоря — вир кодом (CSS), без бюста з атласа
export const ANCHOR_FACE_STYLE =
  'background:radial-gradient(circle,#ffd1e6 0 18%,#ff2e88 19% 34%,#2a1030 35% 52%,#c45cff 53% 60%,#14141e 61%)';
function weaponLine(v: EnemyMenuView): string {
  // п29.5 (ADR-0239): вузол щита — без зброї; матка — нерухома, кличе зграю; Вартовий — промінь по лінії
  if (v.node) return '<div class="em-line em-anchor">Нерухомий, не стріляє · тримає щит Вартового Серця</div>';
  if (v.courier) return '<div class="em-line em-anchor">' + COURIER_MENU_LINE + '</div>'; // п51.3 (ADR-0291)
  const boss =
    v.kind === 'queen'
      ? '<div class="em-line">Нерухома · кличе зграю кожні ' + NEST_EVERY + ' ходи, лютуючи — щоходу</div>'
      : v.kind === 'warden'
        ? '<div class="em-line">Промінь б’є всіх бійців на лінії</div>'
        : v.kind === 'avatar' // п30.8 (ADR-0253)
          ? '<div class="em-line">Промінь б’є всіх бійців на лінії · «Хвиля Голосу» кожні ' +
            VOICE_EVERY +
            ' ходи: −' +
            VOICE_DAMAGE +
            ' кожному, кого бачить, лютуючи — щоходу</div>'
          : '';
  if (v.anchor !== null)
    return (
      '<div class="em-line em-anchor">Нерухомий, не стріляє · кличе демона кожні ' +
      v.anchor.every +
      ' ходи (' +
      v.anchor.called +
      ' з ' +
      v.anchor.max +
      ')</div>'
    );
  // п29.3 (ADR-0237 п. 2): заклинач не стріляє — замість шкоди його чари
  if (v.kind === 'caster')
    return (
      '<div class="em-line">Не стріляє · «Оберіг» ' +
      WARD_AMOUNT +
      ' і лікування +' +
      MEND_AMOUNT +
      ' своїм на ' +
      CAST_RANGE +
      ' клітинок</div>'
    );
  return (
    boss +
    '<div class="em-line" title="«' +
    esc(v.weapon) +
    '»">Шкода ' +
    (v.damage[0] + v.dmgBonus) +
    '–' +
    (v.damage[1] + v.dmgBonus) +
    (v.weaponRange === 1 ? ' · впритул' : ' · дальність ' + v.weaponRange) +
    '</div>'
  );
}

// п26.5 (ADR-0217): рядок стану під шкодою — той самий намір, що значок над ворогом
export const INTENT_TEXT: Record<'watch' | 'retreat', string> = {
  watch: '◉ У дозорі: стріляє по тих, хто рухається в його огляді',
  retreat: '↩ Відступає: поранений, ховається за укриття',
};
function intentLine(v: EnemyMenuView): string {
  return v.intent.map((k) => '<div class="em-line em-intent" data-intent="' + k + '">' + INTENT_TEXT[k] + '</div>').join('');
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
    esc(v.name) +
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
    (v.ward > 0 ? '<div class="em-line em-ward">◈ «Оберіг»: поглине ще ' + v.ward + '</div>' : '') + // п29.3
    (v.shielded ? '<div class="em-line em-ward">◈ Щит: шкоди не бере, поки стоять вузли щита</div>' : ''); // п29.5
  // п17.2: рядок єдиного режиму — для зброї на відстані (удар гончака вже «впритул»)
  if (v.only !== null && v.weaponRange > 1) html += '<div class="em-line">Лише ' + SHOT_LABEL[v.only].toLowerCase() + '</div>';
  if (v.armor > 0) html += '<div class="em-line">Броня ' + v.armor + ': −' + v.armor + ' від влучання</div>';
  const s = v.shooter;
  if (s === null) return html + '<div class="em-line em-hint">Виберіть бійця — тоді постріли.</div>';
  html += '<div class="em-line">Відстань ' + s.dist + '</div>';
  // п20.5 (рішення власника «А. З множником»): рядок укриття цілі від обраного бійця
  const coverLine = coverMenuLine(s.cover);
  if (coverLine !== null) html += '<div class="em-line em-cover" data-cover="' + s.cover + '">' + coverLine + '</div>';
  html += '<div class="em-acts">';
  for (const shot of s.shots) {
    html += button(shot.mode, shot.label, shot.ap, (shot.shots > 1 ? shot.shots + '×' : '') + '~' + shot.chancePct + '%', shot.block);
  }
  html += button('grenade', 'Граната', GRENADE_AP_COST, 'зона', s.grenade);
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
