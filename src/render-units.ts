// src/render-units.ts — юніти бою й об'єкти на полі (п53.12, поділ render.ts):
// атлас спрайтів юнітів (П14.2/П14.3, ADR-0072), дуло й пози, об'єкти місій і лігва,
// значки намірів, HP, кільця й тіні, турель, цивільний, «Якір», генератор, заряди,
// коло ритуалу, аура й корона боса, оберіг, руна кур'єра, знак «заглушено».

import {
  ENEMY_LOOK,
  BOSS_FRAME,
  LOOK_AS,
  SHADOW_ALPHA,
  RING_DY,
  RING_RX,
  RING_RY,
  AURA_ALPHA,
  CROWN_DY,
  CROWN_H,
  CROWN_W,
  BREATH_SCALE,
  HP_BAR_H,
  HP_BAR_W,
  HP_BAR_Y,
  UNIT_DRAW,
  ATLAS_FEET_ROW,
  unitFrameOrigin,
  fighterLook,
  type WardAnim,
  type UnitFigure,
} from './core/render-core';
import type { EnemyKind } from './core/enemies';
import { ALIEN_STAND, ALIEN_STEP, OW_BOLT, SOLDIER_STAND, SOLDIER_STEP, SPRITE_SCALE, type UnitSprite } from './core/sprites';
import unitAtlasUrl from '../assets/units-atlas.png';
import missionObjectsUrl from '../assets/mission-objects.png';
import turretDawnUrl from '../assets/turret-dawn.png';
import turretBrassUrl from '../assets/turret-brass.png';
import turretNoonUrl from '../assets/turret-noon.png';
import turretLagoonUrl from '../assets/turret-lagoon.png';
import turretGardenUrl from '../assets/turret-garden.png';
import robotUrl from '../assets/robot.webp';
import robotDawnUrl from '../assets/robot-dawn.webp';
import robotBrassUrl from '../assets/robot-brass.webp';
import robotNoonUrl from '../assets/robot-noon.webp';
import robotLagoonUrl from '../assets/robot-lagoon.webp';
import robotGardenUrl from '../assets/robot-garden.webp';
import { type ThemeId } from './core/canvas-palette';
import { type LoadMetroAsset, drawPixelSprite, pal, themeOf } from './render-theme';
import { AIM_FRAME, AIM_PAD, aimPose, crouchPose, throwPose, tossSide, type AimStep, type Toss } from './unit-aim';
import { t as tr } from './ui/i18n'; // `t` у кадрах — прогрес анімації

// --- П14.2/П14.3 (ADR-0072): атлас спрайтів юнітів бою — згенеровані кадри ---
// Джерело — assets/units-atlas.png: з п17.5 (ADR-0152) 480 × 480 — сітка 5 × 5 кадрів 96 × 96, з п21.6
// (ADR-0180) 672 × 480 — ще два стовпці пострілу вгору / вниз (ATLAS_AIM_COL)
// (до п17.5 — 480 × 192, 5 × 2), порядок колонок idle → walk1 → walk2 → fire → death; ряди —
// оперативник, демон, гончак, голем, око (ATLAS_ROW); з п29.6 (ADR-0240) — 672 × 1056, ряди 5–10 нових типів Фази 29. П14.3: walk2 — окремий кадр (фідбек П14.2, константи кадрів
// 0/1/2/3/4); план — джерело правди чисел (style-references.md, Фаза 14).
// Т.133 (ADR-0122): кадри «мальовані» (аркуші Gemini, плавна альфа), геометрія та сама;
// стиль, промпти й конвертер — style-references.md, розділ «Т.133».
// Т.132 (ADR-0121): кадр 96 × 96 малюється 68 × 68 зі згладжуванням (масштаб не цілий),
// ноги — на UNIT_FEET_DY нижче центру клітинки, фігура росте вгору в межах клітинки
// (було 44 × 44 nearest-neighbor, ADR-0068); геометрія — UNIT_DRAW і unitFrameOrigin у ядрі.
export const ATLAS_FRAME = 96; // кадр атласу, px
export const ATLAS_UNIT = UNIT_DRAW; // сторона кадру на полі (Т.132: 68)
// п29.6 (ADR-0240): розмір атласа — 7 стовпців × 11 рядів (запасний шар бюста в меню на ворогові); п30.9 (ADR-0254) — 12 рядів;
// п31.5 (Т.330, ADR-0261 п. 6) — 13: ряд 12 — цивільний (CIVILIAN_ATLAS_ROW); п31.6 (Т.331) — 14: ряд 13 — техномант;
// п36.8 (Т.374) — 15: ряд 14 — «Культист»; п63.4 (Т.617) — 16: ряд 15 — «Мерехтун»;
// п70.4 (Т.669) — 17: ряд 16 — «Ткач»
export const UNIT_ATLAS_W = ATLAS_FRAME * 7;
export const UNIT_ATLAS_H = ATLAS_FRAME * 17;
// п31.5 (Т.330): цивільний «Порятунку» з аркуша Gemini (`scripts/assets/convert_p31_t330.py`) — натив праворуч, як оперативник;
// стовпці 0–2 — стоїть і крок, 3 — пригнувся (поза вогню, цивільний не стріляє), 4 — лежить. Без атласа — кодом.
export const CIVILIAN_ATLAS_ROW = 12;
// п31.6 (Т.331, ADR-0261 п. 6; 280 (е)): техномант «Ескорту» без статичного кадру — ряд з аркуша Gemini
// (`scripts/assets/convert_p31_t331.py`), розклад стовпців — як у цивільного. Без атласа — кадр аркуша місій, далі кодом.
export const TECHNOMANCER_ATLAS_ROW = 13;

export type UnitPose = 'idle' | 'walk' | 'fire' | 'death';

// Колонка атласа за позою: walk1 — кол. 1; walk2 (крок іншою ногою) — кол. 2
// (П14.3: окремий кадр, дубль walk1 у П14.2 замінено).
export const ATLAS_POSE_COL: Readonly<Record<UnitPose, number>> = {
  idle: 0,
  walk: 1,
  fire: 3,
  death: 4,
};
export const ATLAS_WALK2_COL = 2;

// п21.6 (ADR-0180; Supersedes ADR-0171 — промінь з центру на крутих): атлас 672 × 480 — стовпці 5 і 6:
// «постріл угору» і «постріл униз» (аркуші Gemini, `scripts/assets/convert_aim_t224.py`). Кадр бере
// стрілець, чия ціль круто вгорі / внизу; вигляди без кадрів (гончак — удар упритул,
// турель — силует кодом) лишають бічний кадр і промінь з центру бійця (ADR-0171); голем і око — з Т.226
// (ADR-0184), до того — з центру за рішенням власника «Два зараз, два пізніше».
// Т.704 (ADR-0347): кут — AimStep; довернуті пози — unit-aim.ts, а ці два стовпці — їхній сирець і запас, доки аркуш
// поз вантажиться (від діагоналі й крутіше).
type ShotAim = 'up' | 'down';
export const ATLAS_AIM_COL: Readonly<Record<ShotAim, number>> = { up: 5, down: 6 };

// Фідбек власника 2026-10-22 (юніт-атласи Gemini, PR #241): трасер бою стартує з ДУЛА
// стрільця, а не з центру клітинки. Т.132 (ADR-0121): якір — координати дулового спалаху
// в просторі кадру 96 × 96 fire у НАТИВНІЙ орієнтації (солдат вправо, демон вліво),
// виміряні по атласу скриптом конвертації (Т.133: `scripts/assets/units-t133-report.json`, поле muzzle);
// дзеркалення — x → 96 − x. Підказку
// передає ЛИШЕ бойовище (battle.ts); трасер перехоплення на геосцені — від центру.
// п17.5 (ADR-0152): атлас п'яти рядів — якір дула за типом ворога (`alien` — демон),
// поле muzzle звіту `scripts/assets/units-t194-report.json`; у гончака — край риски удару
// (трасера немає, якір лишається для повноти).
export type MuzzleKey = 'player' | 'alien' | Exclude<EnemyKind, 'demon'>;
export const MUZZLE_ANCHOR: Readonly<Record<MuzzleKey, { x: number; y: number }>> = {
  player: { x: 78, y: 45 }, // дуловий спалах АР-14 «Гарт» — правий край кадру fire (Т.134: нові аркуші)
  alien: { x: 4, y: 49 }, // дуло гармати демона — лівий край кадру fire (п17.5: новий аркуш)
  hound: { x: 14, y: 56 }, // край риски кігтів
  golem: { x: 10, y: 52 }, // дуло гармати-руки (п21.5, ADR-0179: латунний голем, `enemies-t223-report.json`)
  eye: { x: 26, y: 64 }, // кінець променя зі зіниці
  // п29.6 (ADR-0240): поле muzzle звіту `scripts/assets/p29-t293-report.json`
  swarm: { x: 40, y: 91 }, // кінчик жала трутня (жовта іскра, аудит PR #615)
  bomber: { x: 3, y: 55 }, // спалах заряду підривника (вибух упритул — трасера немає)
  shadow: { x: 12, y: 44 }, // дуло довгої гвинтівки привида
  caster: { x: 10, y: 48 }, // іскри руни-фокуса заклинача
  queen: { x: 35, y: 24 }, // кінчик жала на хвості матки над головою (аудит PR #615: не лапа)
  warden: { x: 2, y: 44 }, // край променя з кристала Вартового
  avatar: { x: 3, y: 40 }, // п31.5 (Т.330): Аватар на ногах — край променя з кристала (`p31-t330-report.json`)
  cultist: { x: 5, y: 46 }, // п36.8 (Т.374): кристал жезла культиста (`p36-t374-report.json`)
  blinker: { x: 9, y: 50 }, // п63.4 (Т.617): край розряду з рукавиць Мерехтуна (`p63-t617-report.json`)
  weaver: { x: 6, y: 50 }, // п70.4 (Т.669): кінець нитки з пускача Ткача (`p70-t669-report.json`)
};

// п21.6 (ADR-0180): якір дула кадрів «угору» / «униз» у НАТИВНІЙ орієнтації (поле muzzle звіту
// `scripts/assets/aim-t224-report.json`); вигляд без запису — кадрів немає (гончак — удар упритул).
// Т.226 (ADR-0184): голем і око — з аркушів Gemini 28.11.2026.
export const MUZZLE_AIM: Readonly<Partial<Record<MuzzleKey, Readonly<Record<ShotAim, { x: number; y: number }>>>>> = {
  // п31.5 (Т.330; 214 (б), 218 (б)): кадри «униз» оперативника й демона — ствол майже вертикально (аркуші Gemini 05.12.2026)
  player: { up: { x: 76, y: 26 }, down: { x: 67, y: 86 } }, // кінчик бластера «Гарт» — угору-праворуч / униз біля носків
  alien: { up: { x: 17, y: 12 }, down: { x: 38, y: 84 } }, // дуло гармати демона — угору-ліворуч / униз біля носків
  golem: { up: { x: 18, y: 24 }, down: { x: 26, y: 85 } }, // дуло гармати-руки голема — угору-ліворуч / униз-ліворуч
  eye: { up: { x: 32, y: 53 }, down: { x: 31, y: 88 } }, // кінець променя зі зіниці — угору-ліворуч / униз-ліворуч
  // п29.6 (ADR-0240): поле aim звіту `scripts/assets/p29-t293-report.json`; підривник — без кадрів (вибух упритул)
  swarm: { up: { x: 37, y: 81 }, down: { x: 42, y: 88 } },
  shadow: { up: { x: 22, y: 27 }, down: { x: 22, y: 83 } },
  caster: { up: { x: 20, y: 17 }, down: { x: 17, y: 91 } },
  queen: { up: { x: 44, y: 41 }, down: { x: 28, y: 91 } },
  warden: { up: { x: 12, y: 7 }, down: { x: 13, y: 91 } },
  // п34.3 (Т.352, ADR-0267 В1): кадри з аркуша Gemini в одному чаті з кадрами ходу Т.330 — поле avatarAim звіту `p34-t352-report.json`;
  // «униз» — п38.2 (Т.386, ADR-0275 п. 2): промінь майже вертикально, поле avatarDown звіту `p38-t386-report.json`
  avatar: { up: { x: 17, y: 12 }, down: { x: 39, y: 91 } },
  // п36.8 (Т.374, ADR-0270 п. 7): кристал жезла культиста — поле cultist.aim звіту `p36-t374-report.json`
  cultist: { up: { x: 15, y: 22 }, down: { x: 15, y: 74 } },
  // п63.4 (Т.617, ADR-0323 п. 7): розряд з рукавиць Мерехтуна — поле blinker.aim звіту `p63-t617-report.json`
  blinker: { up: { x: 18, y: 21 }, down: { x: 8, y: 80 } },
  // п70.4 (Т.669, ADR-0333 п. 7): нитка з пускача Ткача — поле weaver.aim звіту `p70-t669-report.json`
  weaver: { up: { x: 10, y: 26 }, down: { x: 10, y: 84 } },
};

// п17.5: ряд атласа за типом ворога (ряд 0 — оперативник); без типу — демон.
// п29.6 (ADR-0240): атлас 672 × 1056 — ряди 5–10 нових типів Фази 29 з аркушів Gemini (`convert_p29_t293.py`);
// малюється ряд вигляду (LOOK_AS) — тип без своїх кадрів бере ряд чинного.
export const ATLAS_ROW: Readonly<Record<EnemyKind, number>> = {
  demon: 1,
  hound: 2,
  golem: 3,
  eye: 4,
  swarm: 5,
  bomber: 6,
  shadow: 7,
  caster: 8,
  queen: 9,
  warden: 10,
  avatar: 11, // п30.9 (ADR-0254): свій ряд з аркуша Gemini (`convert_p30_t308.py`)
  blinker: 15, // п63.4 (Т.617, ADR-0323 п. 7): свій ряд з аркуша Gemini (`convert_p63_t617.py`)
  weaver: 16, // п70.4 (Т.669, ADR-0333 п. 7): свій ряд з аркуша Gemini (`convert_p70_t669.py`)
  cultist: 14, // п36.8 (Т.374, ADR-0270 п. 7): свій ряд з аркуша Gemini (`convert_p36_t374.py`)
};
export function atlasRowOf(kind: EnemyKind | undefined): number {
  return ATLAS_ROW[LOOK_AS[kind ?? 'demon']];
}

function muzzleKey(side: 'player' | 'alien', kind?: EnemyKind): MuzzleKey {
  const look = kind === undefined ? 'demon' : LOOK_AS[kind]; // п29.6: якір вигляду (LOOK_AS)
  return side === 'player' || look === 'demon' ? side : look;
}

// п21.6: чи має вигляд кадри «угору» / «униз» (без них — бічний кадр, промінь з центру).
export function hasAimFrames(side: 'player' | 'alien', kind?: EnemyKind): boolean {
  return MUZZLE_AIM[muzzleKey(side, kind)] !== undefined;
}

// Запасний кадр атласа за кроком кута: від діагоналі — «угору» / «униз», ближче до горизонталі — бічний.
function atlasAim(step: AimStep | undefined): ShotAim | undefined {
  if (step === undefined || Math.abs(step) < 2) return undefined;
  return step > 0 ? 'up' : 'down';
}

// п21.6, Т.704: віддача — назад уздовж ствола (фігура осідає від пострілу вгору, підскакує від пострілу вниз).
// Повертає зсув у просторі екрана (до дзеркала — dx у нативі).
function recoilShift(side: 'player' | 'alien', flip: boolean, recoil: number, aim: AimStep = 0): { dx: number; dy: number } {
  const rad = (aim * Math.PI) / 8;
  return { dx: -Math.round(recoil * Math.cos(rad)) * facingSign(side, flip), dy: Math.round(recoil * Math.sin(rad)) };
}

// Точка дула на полі для центру клітинки стрільця (cx, cy); recoil — віддача, px (назад);
// kind — тип стрільця-ворога (п17.5; без нього — демон).
export function muzzlePoint(
  side: 'player' | 'alien',
  flip: boolean,
  cx: number,
  cy: number,
  recoil = 0,
  kind?: EnemyKind,
  aim?: AimStep // Т.704: кут до цілі; вигляд без кадрів пострілу під кутом — бічний якір
): { x: number; y: number } {
  const key = muzzleKey(side, kind);
  const step = hasAimFrames(side, kind) ? aim : undefined;
  const posed = aimPose(key, step, true)?.muzzle;
  const framed = atlasAim(step);
  const m = posed !== undefined ? { x: posed[0], y: posed[1] } : framed !== undefined ? MUZZLE_AIM[key]![framed] : MUZZLE_ANCHOR[key];
  const o = unitFrameOrigin(cx, cy);
  const r = recoilShift(side, flip, recoil, step);
  const mx = flip ? ATLAS_FRAME - m.x : m.x;
  return { x: o.x + Math.round((mx * UNIT_DRAW) / ATLAS_FRAME) + r.dx, y: o.y + Math.round((m.y * UNIT_DRAW) / ATLAS_FRAME) + r.dy };
}

// Напрям погляду: +1 — праворуч; нативи — солдат праворуч, демон ліворуч.
function facingSign(side: 'player' | 'alien', flip: boolean): 1 | -1 {
  const native = side === 'player' ? 1 : -1;
  return (flip ? -native : native) as 1 | -1;
}

// Юніт бою з погляду шару відображення: поза вогонь/смерть — надбудова над
// UnitSprite ядра (ядровий frame 0/1 лишається семантикою стій/крок, ADR-0031);
// step — фаза двокадрової ходьби атласа (walk1/walk2, П14.3); flip — дзеркало
// за напрямком (детерміновано у battle.ts, без RNG; ядро не зачіпається).
export interface UnitSpriteView extends UnitSprite {
  pose?: 'fire' | 'death';
  aim?: AimStep; // п21.6, Т.704 (ADR-0347): кут до цілі — у пострілі й стоячи (вигляд без таких поз — бічний кадр)
  crouch?: boolean; // Т.714 (ADR-0350): оперативник в укритті — навприсядки; лише стоячи, у пострілі й ході — чинні кадри
  toss?: Toss; // Т.715 (ADR-0351): оперативник кидає гранату, шашку чи «Тенета» — замах (ADR-0363: і доки їх зведено), «кинув»; важить більше за crouch
  step?: 1 | 2;
  flip?: boolean;
  maxHp: number; // П14.4: показник життя — частка hp/maxHp у смузі HP
  recoil?: number; // Т.132: віддача пострілу, px — фігура відходить назад від погляду
  breath?: number; // Т.132: «дихання» у спокої, 0..1 (ambient-шар; стискання по висоті від ніг)
  kind?: EnemyKind; // п17.5 (ADR-0152): тип ворога — ряд атласа; без поля — демон
  turret?: boolean; // п18.5 (ADR-0157): турель бази — власний силует кодом замість кадру атласа
  robot?: boolean; // ADR-0381 п. 35: «Борсук» — та сама башта, менша, на колісній базі (поле разом із `turret`)
  figure?: UnitFigure; // п23.6 (ADR-0197): цивільний «Порятунку» і якір Розриву — силуети кодом
  aura?: string; // п22.6 (ADR-0188): колір виводку — аура під ногами ворога
  crown?: boolean; // п22.6: чемпіон — вінець кольору виводку над головою
  // п26.5 (ADR-0217; ADR-0213 п. 19): наміри видимого ворога — око (дозор), стрілка (відступає); обидва — двома
  // значками згори вниз; без поля чи порожньо — значків немає
  intent?: readonly ('watch' | 'retreat')[];
  ward?: number; // п29.3 (ADR-0237 п. 5): «Оберіг» заклинача чи рунника (п73.3) — скільки шкоди ще поглине (бульбашка і число)
  cloak?: boolean; // п75.4 (ADR-0352 п. 20): боєць у «Плащі тіні» — напівпрозорий, з пунктирним контуром
  boss?: boolean; // п29.5 (ADR-0239): бос — подвійна золота рамка під ногами
  shielded?: boolean; // п29.5: Вартовий під щитом вузлів — золота бульбашка
  jammed?: boolean; // п29.10 (ADR-0244): голем чи трутень під «Глушником» — значок перешкод над клітинкою
  rune?: boolean; // п51.3 (ADR-0291): кур'єр «Кур'єра Розриву» — фіолетова руна над головою
  shard?: boolean; // п63.3 (Т.616, ADR-0323): носій «Уламка Розриву» — кристал над головою
  flash?: number; // п43.4 (ADR-0282): підсвічування силуета при влучанні, 0..1 — той самий кадр ще раз, «lighter»
  // п58.4 (ADR-0307 п. 4–5): зсув лише фігури кадру атласа, px екрана (відсмик при влучанні); кільце, тінь і смуга HP —
  // на місці; без атласа (фолбек матрицями, турель, фігури місій) зсуву немає
  shift?: { dx: number; dy: number };
  lift?: number; // п58.4: погойдування в ході — фігура над підлогою на lift px (≥ 0), тінь на місці й трохи меншає
  lean?: number; // ADR-0363: нахил у кидку навколо ніг, рад: + — вперед за поглядом, − — назад
  tilt?: number; // п58.4: падіння загиблого — нахил фігури назад від погляду навколо ніг, рад (≥ 0)
}

// Поза за станом юніта — чиста функція, детермінована (без RNG, ADR-0003):
// вогонь/смерть мають пріоритет (подієві кадри), двокадрова ходьба (step,
// П14.3) і кадр ходьби ядра — далі, інакше стій.
export function unitPose(u: Pick<UnitSpriteView, 'frame' | 'pose' | 'step'>): UnitPose {
  if (u.pose === 'fire' || u.pose === 'death') return u.pose;
  if (u.step === 1 || u.step === 2) return 'walk';
  return (u.frame ?? 0) === 1 ? 'walk' : 'idle';
}

// Ліниве завантаження атласа (ADR-0072 п.3): фабрика-завантажувач інжектиться
// (браузер: Image + onload; тести: мок, синхронний або «ніколи») — render.ts
// не знає DOM-глобалів (той самий патерн, що initPixelSprites). Невдача
// завантаження — тихий перехід на матриці ADR-0031 (onload не кликнувся —
// прапорець лишається зайнятим матрицями, тести від ассета не залежать).
export type LoadUnitAtlas = (url: string, onLoad: (img: CanvasImageSource) => void) => void;
let unitAtlasImg: CanvasImageSource | null = null;

// Реєстрація завантажувача (і скидання стану — як initPixelSprites: кожен
// тест ставить свій мок перед першим рендером).
export function initUnitAtlas(load: LoadUnitAtlas): void {
  unitAtlasImg = null;
  load(unitAtlasUrl, (img) => {
    unitAtlasImg = img;
  });
}

// Прапорець завантаженості (готовність атласа; фолбек — !isUnitAtlasReady).
export function isUnitAtlasReady(): boolean {
  return unitAtlasImg !== null;
}

// п29.6 (ADR-0240; рішення власника «Один аркуш Gemini»): фігури місій з аркуша (assets/mission-objects.png, 384 × 96,
// кадри 96 × 96 як в атласі бійців; конвертер scripts/assets/convert_p29_t293.py) — генератор «Оборони», вузол щита
// Вартового, лігво матки, техномант «Ескорту». Без аркуша, а також знищений чи загиблий — кодом, як на п29.4–п29.5.
// п31.5 (Т.330, ADR-0261 п. 6; 230 (а)): 576 × 96 — якір Розриву і зруйнований якір (`convert_p31_t330.py`).
// п39.5 (Т.395, ADR-0276 п. 6): 768 × 96 — стовпці 6–7: турель штурму і знищена турель (`convert_p39_t395.py`).
// п63.4 (Т.617, ADR-0323 п. 7): 960 × 96 — стовпці 8–9: уламок Розриву в купці уламків і окремо (`convert_p63_t617.py`).
export const MISSION_OBJECT_COL = {
  generator: 0,
  node: 1,
  lair: 2,
  technomancer: 3,
  anchor: 4,
  anchorBroken: 5,
  turret: 6,
  turretDead: 7,
  shard: 8, // п63.4 (Т.617, ADR-0323 п. 7): уламок Розриву на клітинці і той самий кристал окремо — над носієм
  shardLoose: 9,
} as const;
export type MissionObject = keyof typeof MISSION_OBJECT_COL;
let missionObjectsImg: CanvasImageSource | null = null;
// п39.5 (Т.395; ADR-0275 п. 3 — сенсор турелі в акценті теми): жива турель тем, крім чинної, — кадр
// з перефарбованими вогнями (assets/turret-<тема>.png 96 × 96, scripts/assets/theme_turret_t395.py); поки не
// завантажено — кадр неону з аркуша
const TURRET_URLS: Readonly<Record<Exclude<ThemeId, 'neon'>, string>> = {
  dawn: turretDawnUrl,
  brass: turretBrassUrl,
  noon: turretNoonUrl,
  lagoon: turretLagoonUrl,
  garden: turretGardenUrl,
};
const turretThemeImgs: Partial<Record<ThemeId, CanvasImageSource>> = {};
// ADR-0381 п. 36 (Т.851): «Борсук» — малюнок Gemini (scripts/assets/convert_p91_t851.py): robot.webp — цілий і знищений,
// robot-<тема>.webp — цілий з вогнями в акценті теми, як у турелі; поки не завантажено — кодом
const ROBOT_URLS: Readonly<Record<Exclude<ThemeId, 'neon'>, string>> = {
  dawn: robotDawnUrl,
  brass: robotBrassUrl,
  noon: robotNoonUrl,
  lagoon: robotLagoonUrl,
  garden: robotGardenUrl,
};
let robotImg: CanvasImageSource | null = null;
const robotThemeImgs: Partial<Record<ThemeId, CanvasImageSource>> = {};
export function initMissionObjects(load: LoadMetroAsset): void {
  missionObjectsImg = null;
  for (const id of Object.keys(turretThemeImgs) as ThemeId[]) delete turretThemeImgs[id];
  load(missionObjectsUrl, (img) => {
    missionObjectsImg = img;
  });
  for (const [id, url] of Object.entries(TURRET_URLS) as [ThemeId, string][])
    load(url, (img) => {
      turretThemeImgs[id] = img;
    });
  robotImg = null;
  for (const id of Object.keys(robotThemeImgs) as ThemeId[]) delete robotThemeImgs[id];
  load(robotUrl, (img) => {
    robotImg = img;
  });
  for (const [id, url] of Object.entries(ROBOT_URLS) as [ThemeId, string][])
    load(url, (img) => {
      robotThemeImgs[id] = img;
    });
}
// кадр фігури — та сама геометрія, що в бійця (unitFrameOrigin: ноги на UNIT_FEET_DY нижче центру клітинки)
export function drawMissionObject(ctx: CanvasRenderingContext2D, obj: MissionObject, cx: number, cy: number): boolean {
  if (missionObjectsImg === null) return false;
  const o = unitFrameOrigin(cx, cy);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(missionObjectsImg, MISSION_OBJECT_COL[obj] * ATLAS_FRAME, 0, ATLAS_FRAME, ATLAS_FRAME, o.x, o.y, UNIT_DRAW, UNIT_DRAW);
  ctx.restore();
  return true;
}
// п29.6: лігво матки — під маткою на LAIR_POS «Гнізда» (видно й у тумані, як точку евакуації «Ескорту»): бурштиновий
// еліпс кодом (і без аркуша) і кадр аркуша в 1,6 раза більший за кадр бійця — щоб виглядав з-під матки (аудит PR #615)
export const LAIR_COLOR = '#FFB454';
const LAIR_SCALE = 1.6;
export function drawLair(ctx: CanvasRenderingContext2D, pos: { x: number; y: number }, cell: number): void {
  const cx = pos.x * cell + cell / 2;
  const cy = pos.y * cell + cell / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(255,180,84,0.18)';
  ctx.strokeStyle = LAIR_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy + RING_DY, RING_RX + 14, RING_RY + 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (missionObjectsImg !== null) {
    const w = UNIT_DRAW * LAIR_SCALE;
    const o = unitFrameOrigin(cx, cy);
    const feet = o.y + UNIT_DRAW;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(missionObjectsImg, MISSION_OBJECT_COL.lair * ATLAS_FRAME, 0, ATLAS_FRAME, ATLAS_FRAME, cx - w / 2, feet - w, w, w);
  }
  ctx.restore();
}

// Т.714, Т.715: кадри навприсядки й кидка намальовано лише для оперативника
const operative = (u: UnitSpriteView): boolean => u.side === 'player' && u.figure === undefined;
function operativePose(u: UnitSpriteView): ReturnType<typeof crouchPose> {
  if (!operative(u)) return undefined;
  return u.toss !== undefined ? throwPose(u.toss, u.aim) : u.crouch === true ? crouchPose(u.aim) : undefined;
}

// Кадр з атласа: 96 × 96 → UNIT_DRAW × UNIT_DRAW (Т.132, ADR-0121), ноги на UNIT_FEET_DY
// нижче центру; згладжування увімкнене — масштаб 68/96 не цілий, без нього пікселі рвуться.
// П14.3: двокадрова ходьба — step 2 обирає колонку walk2; фліп за напрямком
// (flip) — дзеркало scale(-1,1) навколо центру кадру, детерміновано (без RNG;
// напрямок рахує викликач — battle.ts, ядро і розкладка кадрів без змін).
// Т.132: віддача (recoil) — зсув назад від погляду; дихання (breath) — лише в позі «стій».
function drawAtlasUnit(ctx: CanvasRenderingContext2D, u: UnitSpriteView, row: number, img: CanvasImageSource): void {
  const pose = unitPose(u);
  // Т.704 (ADR-0347): поза, довернута до цілі, — у пострілі й стоячи; рівно вгору й униз — спина й обличчя (Т.709,
  // ADR-0349); фігури місій (figure) у цьому ж атласі не цілять
  const step = u.figure === undefined && hasAimFrames(u.side, u.kind) ? u.aim : undefined;
  const fire = pose === 'fire';
  const own = pose === 'idle' ? operativePose(u) : undefined;
  const posed = own ?? (fire || pose === 'idle' ? aimPose(muzzleKey(u.side, u.kind), step, fire) : undefined);
  const aim = fire && posed === undefined ? atlasAim(step) : undefined;
  const col = aim !== undefined ? ATLAS_AIM_COL[aim] : pose === 'walk' && u.step === 2 ? ATLAS_WALK2_COL : ATLAS_POSE_COL[pose];
  const k = UNIT_DRAW / ATLAS_FRAME;
  const src =
    posed === undefined
      ? { img, sx: col * ATLAS_FRAME, sy: row * ATLAS_FRAME, size: ATLAS_FRAME, pad: 0 }
      : { ...posed, size: AIM_FRAME, pad: AIM_PAD };
  const o = unitFrameOrigin(u.cx, u.cy);
  // віддача — назад від РІДНОГО напрямку кадру: зсув рахується до дзеркала, і scale(-1,1)
  // сам перевертає його на екрані (аудит PR #445: зі знаком погляду дзеркальний боєць сіпався вперед)
  const r = recoilShift(u.side, false, u.recoil ?? 0, fire ? step : 0);
  const x = o.x + r.dx - src.pad * k;
  const y = o.y + r.dy - src.pad * k;
  const draw = (): void => ctx.drawImage(src.img, src.sx, src.sy, src.size, src.size, x, y, src.size * k, src.size * k);
  const breath = pose === 'idle' ? (u.breath ?? 0) : 0;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (u.shift !== undefined) ctx.translate(u.shift.dx, u.shift.dy); // п58.4: відсмик — у координатах екрана
  if (u.lift !== undefined && u.lift > 0) ctx.translate(0, -u.lift); // п58.4: погойдування
  if (u.flip === true) {
    ctx.translate(u.cx, u.cy);
    ctx.scale(-1, 1);
    ctx.translate(-u.cx, -u.cy);
  }
  const tilt = u.tilt !== undefined && u.tilt > 0 ? u.tilt : -(u.lean ?? 0);
  if (tilt !== 0) {
    // п58.4: падіння — поворот навколо ніг назад від рідного погляду кадру (до дзеркала, як віддача)
    const feet = o.y + (UNIT_DRAW * ATLAS_FEET_ROW) / 96;
    ctx.translate(u.cx, feet);
    ctx.rotate((u.side === 'player' ? -1 : 1) * tilt);
    ctx.translate(-u.cx, -feet);
  }
  if (breath > 0) {
    const feet = o.y + UNIT_DRAW; // низ кадру — точка опори
    ctx.translate(0, feet);
    ctx.scale(1, 1 - BREATH_SCALE * breath);
    ctx.translate(0, -feet);
  }
  draw();
  // п43.4 (ADR-0282): спалах на силуеті цілі — кадр поверх себе в режимі «lighter» (світлішає лише фігура) з ореолом
  const flash = u.flash ?? 0;
  if (flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alphaOf(ctx) * Math.min(1, flash);
    ctx.shadowColor = HIT_GLOW;
    ctx.shadowBlur = HIT_GLOW_BLUR;
    draw();
  }
  ctx.restore();
}
// п43.4: ореол підсвічування силуета — світло-рожевий, як спалах на макеті `t426/`
const HIT_GLOW = '#ffd0ec';
const HIT_GLOW_BLUR = 14;

// п26.5 (ADR-0217; ADR-0213 п. 19): значок наміру ворога кодом (лінії ADR-0114, без тексту) — темний кружок
// у верхньому лівому куті клітинки (місце знака дозору): око — у дозорі, стрілка — відступає.
const INTENT_R = 8;
export const INTENT_STEP = 18; // другий значок (відступ + дозор) — під першим, у лівому краї клітинки
export const INTENT_BG = 'rgba(8,12,20,0.85)';
export const INTENT_WATCH = '#ff2e88';
export const INTENT_RETREAT = '#ffb347';
export function drawIntentBadge(ctx: CanvasRenderingContext2D, x: number, y: number, intent: 'watch' | 'retreat'): void {
  const color = intent === 'watch' ? INTENT_WATCH : INTENT_RETREAT;
  ctx.save();
  ctx.fillStyle = INTENT_BG;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, INTENT_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (intent === 'watch') {
    ctx.moveTo(x - 5.5, y);
    ctx.quadraticCurveTo(x, y - 5.5, x + 5.5, y);
    ctx.quadraticCurveTo(x, y + 5.5, x - 5.5, y);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(x + 4.5, y);
    ctx.lineTo(x - 4.5, y);
    ctx.moveTo(x - 1, y - 3.5);
    ctx.lineTo(x - 4.5, y);
    ctx.lineTo(x - 1, y + 3.5);
    ctx.stroke();
  }
  ctx.restore();
}

// п26.5 (ADR-0217; ADR-0213 п. 14, 19–20): ⚑ розриву — клітинка, де наступного ходу з'явиться підкріплення:
// пурпурова пунктирна рамка й прапорець кодом; видно і в тумані (гравцеві про розрив сказано). doubt — один із пари
// «Засліну» (ADR-0371 п. 27): знак «?» у куті.
export const RIFT_COLOR = '#ff2e88';
export function drawRiftMarker(ctx: CanvasRenderingContext2D, gx: number, gy: number, cell: number, doubt = false): void {
  const x0 = gx * cell;
  const y0 = gy * cell;
  ctx.save();
  ctx.strokeStyle = RIFT_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(x0 + 3, y0 + 3, cell - 6, cell - 6);
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,46,136,0.18)';
  ctx.fillRect(x0 + 3, y0 + 3, cell - 6, cell - 6);
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x0 + cell * 0.38, y0 + cell * 0.78);
  ctx.lineTo(x0 + cell * 0.38, y0 + cell * 0.22);
  ctx.stroke();
  ctx.fillStyle = RIFT_COLOR;
  ctx.beginPath();
  ctx.moveTo(x0 + cell * 0.4, y0 + cell * 0.24);
  ctx.lineTo(x0 + cell * 0.7, y0 + cell * 0.34);
  ctx.lineTo(x0 + cell * 0.4, y0 + cell * 0.46);
  ctx.closePath();
  ctx.fill();
  if (doubt) {
    ctx.font = `bold ${Math.round(cell * 0.5)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#12060c';
    ctx.strokeText('?', x0 + cell * 0.74, y0 + cell * 0.7);
    ctx.fillStyle = '#ff7ab8';
    ctx.fillText('?', x0 + cell * 0.74, y0 + cell * 0.7);
  }
  ctx.restore();
}

function drawOverwatchMarker(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  // Т.132: верхній лівий кут клітинки для обох сторін — правий верхній зайняло число HP,
  // нижній край — смуга HP; більша фігура (68 px) стоїть по центру між ними.
  // п17.5 (рішення власника «Б. Без літери»): плашки літери типу ворога немає — знак у куті й у ворога
  drawPixelSprite(ctx, OW_BOLT, u.cx - OW_OFF, u.cy - OW_OFF, SPRITE_SCALE);
}

// Рамка вибору (доробка П6.12 за валідацією власника): кутові дужки по кутах
// спрайта — не перекривають силует (кільце навколо центру лягало на пікселі);
// кути матриць спрайтів прозорі — дужки лягають на чисте місце; нижні дужки
// перетинають кільце кольору бійця (Т.129) і малюються поверх нього.
// Т.132: фігура 68 px займає клітинку — дужки по кутах клітинки (±23), плече 7 px.
const OW_OFF = 16; // зсув знака дозору від центру — у кут клітинки
function drawSelectionBrackets(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const s = 23; // кут клітинки BCELL 48 (лінія 2 px — у межах клітинки)
  const arm = 7; // довжина плеча дужки
  ctx.strokeStyle = pal.selectRing;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s + arm);
  ctx.lineTo(cx - s, cy - s);
  ctx.lineTo(cx - s + arm, cy - s);
  ctx.moveTo(cx + s - arm, cy - s);
  ctx.lineTo(cx + s, cy - s);
  ctx.lineTo(cx + s, cy - s + arm);
  ctx.moveTo(cx + s, cy + s - arm);
  ctx.lineTo(cx + s, cy + s);
  ctx.lineTo(cx + s - arm, cy + s);
  ctx.moveTo(cx - s + arm, cy + s);
  ctx.lineTo(cx - s, cy + s);
  ctx.lineTo(cx - s, cy + s - arm);
  ctx.stroke();
  ctx.lineWidth = 1;
}

// П14.4 (фідбек прев'ю): показники життя юнітів — смуга HP і число HP у кутковій зоні
// клітини. Т.132 (ADR-0121, рішення власника): смуга — під ногами, ширина кільця
// (HP_BAR_* у ядрі: ambient-шар підсвічує по тих самих константах), число — плашка
// у верхньому правому куті клітинки. Колір смуги за часткою: зелений → бурштин →
// червоний; число — кольори сторін (ціан «Рубіжу» / світлий пурпур Розриву, ADR-0064).
// Ширина числа — оцінка 6px на символ (без measureText — мок-контексти jsdom, урок П6.14).
const HP_BACKING = 'rgba(5,8,15,0.75)'; // підкладка смуги
const HP_PLATE_BG = 'rgba(5,8,15,0.8)'; // плашка числа HP
// число свого — pal.hpNum (п38.3, ADR-0275: акцент теми; неон — ціан «Рубіжу» #9adfff, ADR-0064)
const HP_NUM_ALIEN = '#ff9ecb'; // світлий пурпур Розриву (ADR-0064)

// Колір заповнення смуги HP за часткою (детерміновано, без RNG).
function hpBarColor(hp: number, maxHp: number): string {
  const f = maxHp > 0 ? hp / maxHp : 0;
  return f > 0.5 ? '#7fe2a0' : f > 0.25 ? '#ffcf5c' : '#ff5c7a';
}

// Т.704: зброю піднято праворуч угору — там, де число HP (ствол турелі довгий — уже з першого кроку)
const raisedRight = (u: UnitSpriteView): boolean =>
  u.figure === undefined &&
  (u.turret === true
    ? u.hp > 0 && (u.aim ?? 0) >= 1
    : operativePose(u) !== undefined
      ? Math.abs(u.aim ?? 0) === 4 // Т.714: навприсядки ствол сягає плашки лише зі спини й обличчям
      : (u.aim ?? 0) >= 2 && aimPose(muzzleKey(u.side, u.kind), u.aim, false) !== undefined) &&
  facingSign(u.side, u.flip === true) === 1;

// Т.715: де плашка HP — у кидку навпроти руки: замахом боком рука з гранатою позаду, в решті кадрів — попереду чи праворуч
const badgeLeft = (u: UnitSpriteView): boolean =>
  u.toss !== undefined && operativePose(u) !== undefined
    ? (facingSign(u.side, u.flip === true) === 1) !== (u.toss === 'windup' && tossSide(u.aim) === 'side')
    : raisedRight(u);

function drawHpBadge(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  // смуга HP під ногами: темна підкладка з 1 px облямівкою + заповнення за часткою
  const x = u.cx - HP_BAR_W / 2;
  const y = u.cy + HP_BAR_Y;
  ctx.fillStyle = HP_BACKING;
  ctx.fillRect(x - 1, y - 1, HP_BAR_W + 2, HP_BAR_H + 2);
  const f = Math.max(0, Math.min(1, u.maxHp > 0 ? u.hp / u.maxHp : 0));
  ctx.fillStyle = hpBarColor(u.hp, u.maxHp);
  ctx.fillRect(x, y, u.hp > 0 ? Math.max(2, HP_BAR_W * f) : 0, HP_BAR_H);
  // число HP: плашка у верхньому правому куті клітинки (у межах BCELL 48); у позі «вогонь»
  // не малюється — вона накрила б ствол і спалах дула солдата (аудит PR #445)
  // Т.704: зброю піднято праворуч — плашка ліворуч, під знаком дозору чи наміру; два наміри — там місця немає
  const marks = Math.max(u.intent?.length ?? 0, u.overwatch ? 1 : 0);
  // #1196: у пострілі лишається тільки число «Оберегу» — з боку спини, щоб не накрити ствол і спалах
  const back = u.pose === 'fire' && facingSign(u.side, u.flip === true) === 1;
  const left = back || (u.pose !== 'fire' && badgeLeft(u) && marks < 2);
  // #1196: під числом HP — число «Оберегу» на такій самій плашці: у межах клітинки його не обрізає край поля
  // й не перетинає бульбашка сусіда
  const hpNum = u.side === 'player' ? pal.hpNum : HP_NUM_ALIEN;
  const plates = [
    ...(u.pose === 'fire' ? [] : [{ text: String(u.hp), color: hpNum, row: 0, w: 0 }]),
    // рядок той самий і в пострілі (під двома намірами — вищий, щоб лишитись у клітинці); «◈» запасного шрифту буває ширшим за цифру — 2 px запасу
    ...(u.ward !== undefined && u.ward > 0 ? [{ text: '◈' + u.ward, color: wardColor(u.side), row: back && marks > 1 ? 0 : 1, w: 2 }] : []),
  ];
  for (const { text, color, row, w: extra } of plates) {
    const w = text.length * 6 + 3 + extra;
    const px = left ? u.cx - 23 : u.cx + 24 - w - 1;
    const py = u.cy - 23 + (left ? marks * INTENT_STEP : 0) + row * 12;
    ctx.fillStyle = HP_PLATE_BG;
    ctx.fillRect(px, py, w, 11);
    ctx.fillStyle = color;
    ctx.font = '10px monospace';
    ctx.textBaseline = 'top';
    ctx.fillText(text, px + 1, py + 2);
  }
}

// Т.129 (ADR-0118): колір кільця за стороною — свій боєць за id, ворог — пурпур.
// п17.2 (ADR-0149 п. 15): ворог — колір свого типу (без типу — демон, пурпур).
export function unitRing(side: 'player' | 'alien', id: string, kind?: EnemyKind): string {
  return side === 'player' ? fighterLook(id).color : ENEMY_LOOK[kind ?? 'demon'].ring;
}

// п17.5 (ADR-0152; рішення власника «Б. Без літери»): тимчасову літеру типу ворога (п17.2)
// прибрано — тип видно з малюнка ряду атласа і кільця кольору типу.

// Т.129 (ADR-0118): кільце кольору бійця під ногами — еліпс 34 × 12 px біля
// низу клітинки, лінія 2 px зі світінням; малюється до силуету (ноги поверх)
// і до рамки вибору (нижні дужки лягають поверх кільця).
// Загиблому (hp 0) кільця немає.
const RING_GLOW = 6;

// Т.132 (ADR-0121): м'яка тінь під ногами — два напівпрозорі еліпси (без градієнта:
// мок-контексти тестів його не мають); малюється до кільця. Загиблому тіні немає.
const SHADOW = 'rgba(0,0,0,0.32)';
const SHADOW_LIFT_K = 0.06; // п58.4: частка, на яку меншає тінь за 1 px підйому фігури
function drawFootShadow(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.hp <= 0) return;
  ctx.fillStyle = SHADOW;
  const lift = Math.max(0, u.lift ?? 0); // п58.4: фігура над підлогою — тінь трохи меншає
  const k = 1 - SHADOW_LIFT_K * lift;
  for (const [rx, ry] of [
    [RING_RX + 3, RING_RY + 1],
    [RING_RX - 5, RING_RY - 2],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(u.cx, u.cy + RING_DY, rx * k, ry * k, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFootRing(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  drawFootShadow(ctx, u);
  if (u.ring === undefined || u.hp <= 0) return;
  ctx.strokeStyle = u.ring;
  ctx.lineWidth = 2;
  ctx.shadowColor = u.ring;
  ctx.shadowBlur = RING_GLOW;
  ctx.beginPath();
  ctx.ellipse(u.cx, u.cy + RING_DY, RING_RX, RING_RY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
}

// п18.5 (ADR-0157; рішення власника «А. Кодом»): турель бази — шестикутна основа, башта і ствол
// у бік погляду (flip) на висоті башти — нижче плашки HP у куті клітинки; трасер пострілу турелі
// стартує з кінчика ствола (turretMuzzle; підказку MuzzleHint.turret дає battle.ts).
// п39.5 (Т.395, ADR-0276 п. 6; рішення власника «Як радиш · схвалюю»): кадр Gemini з аркуша mission-objects
// (стовпці turret / turretDead, натив — праворуч, як оперативник); без аркуша — кодом, як було.
// Кінчик ствола кадру — (85, 58) у кадрі 96 (scripts/assets/p39-t395-report.json, «muzzle»): на полі
// unitFrameOrigin + 85 × 68/96 = cx + 26, cy − 47 + 58 × 68/96 = cy − 6 (кодом — та сама точка).
const TURRET_HEAD_DY = -6; // висота ствола — 6 px вище центру клітинки
const TURRET_BARREL = 26; // кінчик ствола — 26 px від центру по горизонталі
// Т.704 (ADR-0347): ствол повертається навколо кріплення до башти (точка кадру 96, натив) — кут той самий, що в бійців.
// Кадр турелі малює його нахиленим униз; ціль рівно збоку — кадр без змін.
// Кадр зі стволом: кріплення, кінчик і контур ствола — точки кадру 96, натив
interface GunFrame {
  pivot: { x: number; y: number };
  tip: { x: number; y: number };
  gun: readonly (readonly [number, number])[];
}
const TURRET: GunFrame = { pivot: { x: 55, y: 51 }, tip: { x: 85, y: 58 }, gun: [[57, 45], [64, 45], [90, 54], [90, 63], [79, 62], [57, 58]] }; // prettier-ignore
// кінчик ствола на полі, довернутого на rad над горизонталлю; o і size — кут і сторона кадру на полі
function gunTip(
  f: GunFrame,
  o: { x: number; y: number },
  size: number,
  flip: boolean,
  recoil: number,
  rad: number
): { x: number; y: number } {
  const k = size / ATLAS_FRAME;
  const len = Math.hypot(f.tip.x - f.pivot.x, f.tip.y - f.pivot.y) * k - recoil;
  const px = o.x + (flip ? ATLAS_FRAME - f.pivot.x : f.pivot.x) * k;
  return { x: Math.round(px + (flip ? -1 : 1) * len * Math.cos(rad)), y: Math.round(o.y + f.pivot.y * k - len * Math.sin(rad)) };
}
export function turretMuzzle(flip: boolean, cx: number, cy: number, recoil = 0, aim: AimStep = 0): { x: number; y: number } {
  const dir = flip ? -1 : 1;
  if (aim !== 0) return gunTip(TURRET, unitFrameOrigin(cx, cy), UNIT_DRAW, flip, recoil, (aim * Math.PI) / 8);
  return { x: cx + dir * (TURRET_BARREL - recoil), y: cy + TURRET_HEAD_DY };
}
// ADR-0381 п. 36 (Т.851): кадр «Борсука» — корпус завдовжки з клітинку, низ коліс — на ROBOT_BASE_DY нижче її центру
const ROBOT: GunFrame = { pivot: { x: 55, y: 25.5 }, tip: { x: 95, y: 25.5 }, gun: [[56, 20], [68, 20], [96, 21], [96, 30], [68, 30], [56, 33]] }; // prettier-ignore
const ROBOT_DRAW = 51;
const ROBOT_FEET = 84; // FEET конвертера
const ROBOT_BASE_DY = 21;
const robotOrigin = (cx: number, cy: number): { x: number; y: number } => ({
  x: cx - ROBOT_DRAW / 2,
  y: cy + ROBOT_BASE_DY - (ROBOT_FEET * ROBOT_DRAW) / ATLAS_FRAME,
});
export const robotMuzzle = (flip: boolean, cx: number, cy: number, recoil = 0, aim: AimStep = 0): { x: number; y: number } =>
  gunTip(ROBOT, robotOrigin(cx, cy), ROBOT_DRAW, flip, recoil, (aim * Math.PI) / 8);
// Доки малюнка не завантажено — кодом (п. 35): кадр турелі, зменшений навколо точки над клітинкою, на колісній базі
const ROBOT_TOP = { k: 0.8, dy: -34 };
// Без атласа і без RNG; загибла турель (hp 0) — лише основа, темніша.
const TURRET_BODY = '#5d6470';
const TURRET_EDGE = '#c9ced6';
function drawRobotSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (robotImg !== null) {
    const themed = u.hp > 0 ? robotThemeImgs[themeOf(pal)] : undefined;
    drawGunFrame(ctx, u, ROBOT, themed ?? robotImg, u.hp > 0 ? 0 : 1, robotOrigin(u.cx, u.cy), ROBOT_DRAW);
    return;
  }
  ctx.save();
  ctx.translate(u.cx, u.cy + ROBOT_TOP.dy);
  ctx.scale(ROBOT_TOP.k, ROBOT_TOP.k);
  ctx.translate(-u.cx, -u.cy - ROBOT_TOP.dy);
  drawTurretSprite(ctx, u);
  ctx.restore();
  const dead = u.hp <= 0;
  const dir = u.flip === true ? -1 : 1;
  const base = u.cy + ROBOT_BASE_DY; // низ коліс
  ctx.fillStyle = dead ? '#30353c' : '#4a515c';
  ctx.strokeStyle = dead ? '#6d737c' : TURRET_EDGE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(u.cx - 20, base - 6);
  ctx.lineTo(u.cx + 20, base - 6);
  ctx.lineTo(u.cx + (dir > 0 ? 20 : 15), base - 15);
  ctx.lineTo(u.cx - (dir > 0 ? 15 : 20), base - 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1;
  for (const dx of [-14, 0, 14]) {
    ctx.fillStyle = '#1c2026';
    ctx.beginPath();
    ctx.arc(u.cx + dx, base - 5.5, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = dead ? '#555' : pal.turretSensor;
    ctx.beginPath();
    ctx.arc(u.cx + dx, base - 5.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}
// Кадр col зі стволом f: віддача — назад від погляду (як у бійця), у знищеного (hp 0) ствола немає; дзеркало — навколо cx
function drawGunFrame(
  ctx: CanvasRenderingContext2D,
  u: UnitSpriteView,
  f: GunFrame,
  src: CanvasImageSource,
  col: number,
  o: { x: number; y: number },
  size: number
): void {
  const recoil = u.recoil ?? 0;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (u.flip === true) {
    ctx.translate(u.cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-u.cx, 0);
  }
  const draw = (x: number): void => ctx.drawImage(src, col * ATLAS_FRAME, 0, ATLAS_FRAME, ATLAS_FRAME, x, o.y, size, size);
  const aim = u.hp > 0 ? (u.aim ?? 0) : 0;
  if (aim === 0) draw(o.x - (u.hp > 0 ? recoil : 0));
  else {
    // Т.704: башта без ствола — на місці, ствол — той самий кадр, вирізаний і повернутий; віддача — вздовж ствола
    const k = size / ATLAS_FRAME;
    const gun = (): void => {
      f.gun.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(o.x + x * k, o.y + y * k) : ctx.lineTo(o.x + x * k, o.y + y * k)));
      ctx.closePath();
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x, o.y, size, size);
    gun();
    ctx.clip('evenodd');
    draw(o.x);
    ctx.restore();
    const px = o.x + f.pivot.x * k;
    const py = o.y + f.pivot.y * k;
    ctx.translate(px, py);
    ctx.rotate(-(aim * Math.PI) / 8 - Math.atan2(f.tip.y - f.pivot.y, f.tip.x - f.pivot.x));
    ctx.translate(-px - recoil, -py);
    ctx.beginPath();
    gun();
    ctx.clip();
    draw(o.x);
  }
  ctx.restore();
}
function drawTurretSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const flip = u.flip === true;
  const recoil = u.recoil ?? 0;
  if (missionObjectsImg !== null) {
    const themed = u.hp > 0 ? turretThemeImgs[themeOf(pal)] : undefined; // вогні — в акценті теми (ADR-0275 п. 3)
    const col = themed !== undefined ? 0 : MISSION_OBJECT_COL[u.hp > 0 ? 'turret' : 'turretDead']; // загибла — основа без башти
    drawGunFrame(ctx, u, TURRET, themed ?? missionObjectsImg, col, unitFrameOrigin(u.cx, u.cy), UNIT_DRAW);
    return;
  }
  const by = u.cy + 9; // центр основи — над кільцем (нижня дуга кільця лишається видимою)
  ctx.fillStyle = u.hp > 0 ? TURRET_BODY : '#3a3f47';
  ctx.strokeStyle = TURRET_EDGE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    const x = u.cx + Math.cos(a) * 13;
    const y = by + Math.sin(a) * 7;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (u.hp <= 0) {
    ctx.lineWidth = 1;
    return;
  }
  const m = turretMuzzle(flip, u.cx, u.cy, recoil, u.aim);
  const hx = u.cx - (flip ? -1 : 1) * recoil; // башта відходить з віддачею
  const hy = u.cy + TURRET_HEAD_DY;
  ctx.strokeStyle = TURRET_EDGE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(m.x, m.y);
  ctx.stroke();
  ctx.fillStyle = TURRET_BODY;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(hx, hy, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pal.turretSensor; // сенсор башти — акцент теми (п38.3; неон — ціан «Рубіжу»)
  ctx.beginPath();
  ctx.arc(hx + (flip ? -3 : 3), hy - 1, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
}

// п23.6 (ADR-0197; рішення власника «Кандидати ADR-0192»): цивільний «Порятунку» — силует без зброї
// кодом до аркуша п23.7: голова, тулуб і ноги в теплому світлі вікон, руки вздовж тіла; без атласа і RNG.
// Загиблий (hp 0) — сірий, лежить (тулуб поперек клітинки).
const CIVILIAN_BODY = '#d8b98a';
export const CIVILIAN_COAT = '#6f5a7a';
export function drawCivilianSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const dead = u.hp <= 0;
  const sq = 1 - BREATH_SCALE * (u.breath ?? 0); // дихання — стискання від ніг, як у бійців
  const foot = u.cy + 14;
  ctx.fillStyle = dead ? '#4a4d55' : CIVILIAN_COAT;
  ctx.strokeStyle = '#0A0A12';
  ctx.lineWidth = 1;
  if (dead) {
    ctx.fillRect(u.cx - 14, u.cy + 6, 22, 7);
    ctx.beginPath();
    ctx.arc(u.cx + 12, u.cy + 9, 4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const h = (y: number): number => foot - (foot - y) * sq;
  ctx.fillRect(u.cx - 4, h(u.cy + 4), 3, foot - h(u.cy + 4)); // ноги
  ctx.fillRect(u.cx + 1, h(u.cy + 4), 3, foot - h(u.cy + 4));
  ctx.beginPath(); // тулуб — пальто
  ctx.moveTo(u.cx - 7, h(u.cy + 5));
  ctx.lineTo(u.cx - 5, h(u.cy - 9));
  ctx.lineTo(u.cx + 5, h(u.cy - 9));
  ctx.lineTo(u.cx + 7, h(u.cy + 5));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = CIVILIAN_BODY; // голова і кисті
  ctx.beginPath();
  ctx.arc(u.cx, h(u.cy - 14), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(u.cx - 8, h(u.cy + 3), 2, 3);
  ctx.fillRect(u.cx + 6, h(u.cy + 3), 2, 3);
}

// п23.6 (ADR-0197): якір Розриву — вир кодом, як портал Брами (ADR-0157), у пурпурі Розриву: еліпс із
// внутрішнім кільцем і шістьма іскрами; HP-смуга — як у ворогів. Знищений (hp 0) — темний згаслий еліпс.
export const ANCHOR_COLOR = '#FF2E88';
export function drawAnchorSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const r = 15;
  const cy = u.cy - 2;
  const dead = u.hp <= 0;
  ctx.fillStyle = dead ? 'rgba(60,40,60,0.5)' : 'rgba(255,46,136,0.22)';
  ctx.beginPath();
  ctx.ellipse(u.cx, cy, r, r * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = dead ? '#5a4560' : ANCHOR_COLOR;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (dead) {
    ctx.lineWidth = 1;
    return;
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = GATE_COLOR;
  ctx.beginPath();
  ctx.ellipse(u.cx, cy, r * 0.55, r * 0.7, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffd1e6';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.fillRect(Math.round(u.cx + Math.cos(a) * r * 1.25) - 1, Math.round(cy + Math.sin(a) * r * 1.4) - 1, 2, 2);
  }
}

// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): генератор «Оборони» кодом до аркушів п29.6 — латунний
// корпус із бірюзовим ядром і кільцем; знищений — темний корпус без ядра.
export const GENERATOR_COLOR = '#4FE0C8';
export function drawGeneratorSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const w = 26;
  const h = 30;
  const x = Math.round(u.cx - w / 2);
  const y = Math.round(u.cy - h / 2 - 4);
  const dead = u.hp <= 0;
  ctx.fillStyle = dead ? '#2a2630' : '#6b5330';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = dead ? '#4a4450' : '#c9a24a';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 1;
  if (dead) return;
  ctx.fillStyle = 'rgba(79,224,200,0.28)';
  ctx.beginPath();
  ctx.arc(u.cx, y + h / 2, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GENERATOR_COLOR;
  ctx.stroke();
  ctx.fillStyle = GENERATOR_COLOR;
  ctx.beginPath();
  ctx.arc(u.cx, y + h / 2, 4, 0, Math.PI * 2);
  ctx.fill();
}

// п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): заряд «Диверсії» на полі кодом (ADR-0265 п. 6) — видно й у тумані,
// як точку «Ескорту». Незакладений — помаранчеве кільце пунктиром і темна бомба з ґнотом; закладений — бомба світиться,
// після останнього заряду на ній число ходів до вибуху (blastIn ядра).
export const SABOTAGE_COLOR = '#FF6B35';
export function drawSabotageCharge(
  ctx: CanvasRenderingContext2D,
  pos: { x: number; y: number },
  cell: number,
  planted: boolean,
  left?: number,
  k = 1 // масштаб числа, як у напису «Вибух через N» (аудит PR: на телефоні число не дрібніше за ≈ 12 CSS px)
): void {
  const cx = pos.x * cell + cell / 2;
  const cy = pos.y * cell + cell / 2;
  const r = cell * 0.2;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = SABOTAGE_COLOR;
  ctx.fillStyle = planted ? 'rgba(255,107,53,0.28)' : 'rgba(255,107,53,0.1)';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
  ctx.fill();
  if (!planted) ctx.setLineDash([5, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = planted ? SABOTAGE_COLOR : 'rgba(10,10,18,0.85)';
  ctx.beginPath(); // тіло бомби
  ctx.arc(cx - r * 0.15, cy + r * 0.2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath(); // ґніт
  ctx.moveTo(cx + r * 0.45, cy - r * 0.55);
  ctx.quadraticCurveTo(cx + r * 0.9, cy - r * 1.3, cx + r * 1.35, cy - r * 1.2);
  ctx.stroke();
  ctx.fillStyle = planted ? '#FFE08A' : SABOTAGE_COLOR; // іскра
  ctx.beginPath();
  ctx.arc(cx + r * 1.4, cy - r * 1.25, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  if (planted && left !== undefined) {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold ' + Math.ceil(Math.max(r * 1.3, 15 * k) - 1e-9) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(left), cx - r * 0.15, cy + r * 0.25);
  }
  ctx.restore();
}
// п36.7 (ADR-0270 п. 8; кодом до сцен п36.8): ритуальне коло фіналу «Зірвати ритуал» — фіолетове кільце з рунами
// (шість рисок по колу й трикутник усередині); зруйноване — тьмяне, розірване, без рун.
const RITUAL_COLOR = '#b26bff';
export function drawRitualCircle(ctx: CanvasRenderingContext2D, pos: { x: number; y: number }, cell: number, broken: boolean): void {
  const cx = pos.x * cell + cell / 2;
  const cy = pos.y * cell + cell / 2;
  const R = cell * 0.42;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = broken ? 'rgba(178,107,255,0.35)' : RITUAL_COLOR;
  ctx.fillStyle = broken ? 'rgba(40,20,60,0.25)' : 'rgba(178,107,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  if (broken) ctx.setLineDash([4, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!broken) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 0.72, cy + Math.sin(a) * R * 0.72);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
      const x = cx + Math.cos(a) * R * 0.6;
      const y = cy + Math.sin(a) * R * 0.6;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

// п36.7 (ADR-0270 п. 8): знак «Обряду» на мапі геосцени — фіолетове коло з трикутником і дугою залишку вікна
// (як дуга інциденту); share — частка вікна, що лишилась.
export function drawRiteSprite(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, share: number): void {
  const R = size * 0.42;
  ctx.save();
  ctx.lineWidth = Math.max(1.5, size * 0.07);
  ctx.fillStyle = 'rgba(20,8,32,0.85)';
  ctx.strokeStyle = RITUAL_COLOR;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
    const x = cx + Math.cos(a) * R * 0.5;
    const y = cy + Math.sin(a) * R * 0.5;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, share)));
  ctx.stroke();
  ctx.restore();
}

// п33.5: напис «Вибух через N» над зоною висадки (під нею, якщо зона біля верхнього краю); k — масштаб, як у плашки
// шляху (pathLabelScale: на зменшеній канві напис не дрібніший за 12 CSS px)
export function drawBlastLabel(
  ctx: CanvasRenderingContext2D,
  zone: readonly { x: number; y: number }[],
  cell: number,
  left: number,
  k = 1
): void {
  if (zone.length === 0) return;
  const xs = zone.map((c) => c.x);
  const ys = zone.map((c) => c.y);
  const x0 = Math.min(...xs) * cell;
  const x1 = (Math.max(...xs) + 1) * cell;
  const top = Math.min(...ys) * cell;
  const bottom = (Math.max(...ys) + 1) * cell;
  const text = tr('cv.blastIn', { n: left });
  ctx.save();
  ctx.font = 'bold ' + Math.ceil(15 * k - 1e-9) + 'px sans-serif';
  const w = ctx.measureText(text).width + 12 * k;
  const h = 22 * k;
  const x = Math.max(2, Math.min(ctx.canvas.width - w - 2, (x0 + x1) / 2 - w / 2));
  const y = top - h - 4 >= 0 ? top - h - 4 : bottom + 4;
  ctx.fillStyle = 'rgba(10,10,18,0.85)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = SABOTAGE_COLOR;
  ctx.lineWidth = Math.max(1, Math.round(k));
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = SABOTAGE_COLOR;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
  ctx.restore();
}

// п29.4 (ADR-0238): точка евакуації «Ескорту» — салатова пунктирна рамка навколо клітинок (видно й у тумані).
export const ESCORT_ZONE_COLOR = '#B8F36B';
export function drawEscortZone(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[], cell: number): void {
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = ESCORT_ZONE_COLOR;
  ctx.lineWidth = 2;
  for (const p of cells) ctx.strokeRect(p.x * cell + 3, p.y * cell + 3, cell - 7, cell - 7);
  ctx.restore();
}

export function drawSoldierSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  drawFootRing(ctx, u);
  // П14.2 (ADR-0072): атлас готовий — кадр з нього; інакше матриці ADR-0031.
  if (u.robot === true) drawRobotSprite(ctx, u);
  else if (u.turret === true) drawTurretSprite(ctx, u);
  else if (u.figure === 'civilian') {
    // п31.5 (Т.330): кадр з атласа (ряд цивільного), загиблий — кадр «лежить»; без атласа — кодом
    if (unitAtlasImg !== null) drawAtlasUnit(ctx, u.hp <= 0 ? { ...u, pose: 'death' } : u, CIVILIAN_ATLAS_ROW, unitAtlasImg);
    else drawCivilianSprite(ctx, u);
  } else if (u.figure === 'technomancer') {
    if (unitAtlasImg !== null) drawAtlasUnit(ctx, u.hp <= 0 ? { ...u, pose: 'death' } : u, TECHNOMANCER_ATLAS_ROW, unitAtlasImg);
    else if (u.hp <= 0 || !drawMissionObject(ctx, 'technomancer', u.cx, u.cy)) drawCivilianSprite(ctx, u); // п29.6
  } else if (u.figure === 'generator') {
    if (u.hp <= 0 || !drawMissionObject(ctx, 'generator', u.cx, u.cy)) drawGeneratorSprite(ctx, u); // п29.6
  } else {
    const a0 = alphaOf(ctx);
    if (u.cloak === true) ctx.globalAlpha = a0 * CLOAK_ALPHA; // п75.4: «Плащ тіні» — напівпрозорий, як привид
    if (unitAtlasImg !== null) drawAtlasUnit(ctx, u, 0, unitAtlasImg);
    else drawPixelSprite(ctx, (u.frame ?? 0) === 1 ? SOLDIER_STEP : SOLDIER_STAND, u.cx, u.cy, SPRITE_SCALE);
    if (u.cloak === true) ctx.globalAlpha = a0;
  }
  drawCloak(ctx, u);
  drawWard(ctx, u); // п73.3 (ADR-0340 п. 12): «Оберіг» рунника
  if (u.overwatch) drawOverwatchMarker(ctx, u);
  drawHpBadge(ctx, u); // П14.4: смуга HP + число у кутковій зоні (читабельність)
  if (u.selected) drawSelectionBrackets(ctx, u.cx, u.cy);
}

// п75.4 (ADR-0352 п. 20): «Плащ тіні» бійця — пунктирний овал навколо фігури, доки плащ не знято: напівпрозорість сама
// на темному полі губиться.
const CLOAK_ALPHA = 0.45;
export const CLOAK_COLOR = '#B48CFF';
function drawCloak(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.cloak !== true || u.hp <= 0) return;
  ctx.save();
  ctx.strokeStyle = CLOAK_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(u.cx, u.cy - 5, 17, 25, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// п22.6 (ADR-0188): аура виводку — напівпрозорий еліпс ширший за кільце, до тіні й кільця.
function drawAura(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.aura === undefined || u.hp <= 0) return;
  ctx.globalAlpha = AURA_ALPHA;
  ctx.fillStyle = u.aura;
  ctx.beginPath();
  ctx.ellipse(u.cx, u.cy + RING_DY, RING_RX + 6, RING_RY + 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

// п22.6: вінець чемпіона — три зубці кольору виводку з темним контуром, над головою фігури.
function drawCrown(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (!u.crown || u.hp <= 0) return;
  const x0 = u.cx - CROWN_W / 2;
  const y0 = u.cy - CROWN_DY;
  ctx.fillStyle = u.aura ?? '#FFB454';
  ctx.strokeStyle = '#0A0A12';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + CROWN_H);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x0 + CROWN_W / 4, y0 + CROWN_H / 2);
  ctx.lineTo(x0 + CROWN_W / 2, y0);
  ctx.lineTo(x0 + (CROWN_W * 3) / 4, y0 + CROWN_H / 2);
  ctx.lineTo(x0 + CROWN_W, y0);
  ctx.lineTo(x0 + CROWN_W, y0 + CROWN_H);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): рамка боса до аркушів п29.6 — два золоті еліпси ширші за кільце.
export function drawBossFrame(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (!u.boss || u.hp <= 0) return;
  ctx.strokeStyle = BOSS_FRAME;
  ctx.lineWidth = 2;
  for (const d of [5, 10]) {
    ctx.beginPath();
    ctx.ellipse(u.cx, u.cy + RING_DY, RING_RX + d, RING_RY + d / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// п29.5: щит Вартового — золота бульбашка (як «Оберіг», без числа: шкоди не бере зовсім).
export function drawBossShield(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (!u.shielded || u.hp <= 0) return;
  const a0 = alphaOf(ctx);
  ctx.globalAlpha = a0 * 0.2;
  ctx.fillStyle = BOSS_FRAME;
  ctx.beginPath();
  ctx.arc(u.cx, u.cy - 4, WARD_R + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = a0 * 0.95;
  ctx.strokeStyle = BOSS_FRAME;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.globalAlpha = a0;
}

export function drawAlienSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  drawAura(ctx, u);
  drawBossFrame(ctx, u); // п29.5
  drawFootRing(ctx, u);
  if (u.figure === 'anchor') {
    if (!drawMissionObject(ctx, u.hp <= 0 ? 'anchorBroken' : 'anchor', u.cx, u.cy)) drawAnchorSprite(ctx, u); // п31.5
  } else if (u.figure === 'node') {
    if (u.hp <= 0 || !drawMissionObject(ctx, 'node', u.cx, u.cy)) drawAnchorSprite(ctx, u); // п29.6: вузол щита
  } else {
    // п29.3 (ADR-0237 п. 6): привид — напівпрозорий, від прозорості виклику (згасання смерті, «менше руху» — аудит PR #612)
    const a0 = alphaOf(ctx);
    if (u.kind === 'shadow') ctx.globalAlpha = a0 * SHADOW_ALPHA;
    if (unitAtlasImg !== null)
      drawAtlasUnit(ctx, u, atlasRowOf(u.kind), unitAtlasImg); // п17.5: ряд за типом (п29.6: вигляду)
    else drawPixelSprite(ctx, (u.frame ?? 0) === 1 ? ALIEN_STEP : ALIEN_STAND, u.cx, u.cy, SPRITE_SCALE);
    ctx.globalAlpha = a0;
  }
  drawWard(ctx, u);
  drawBossShield(ctx, u); // п29.5
  drawCrown(ctx, u);
  if (u.intent !== undefined && u.intent.length > 0)
    u.intent.forEach((k, i) => drawIntentBadge(ctx, u.cx - OW_OFF, u.cy - OW_OFF + i * INTENT_STEP, k)); // п26.5: замість OW_BOLT
  else if (u.overwatch) drawOverwatchMarker(ctx, u);
  drawHpBadge(ctx, u); // П14.4: смуга HP + число у кутковій зоні (читабельність)
  if (u.selected) drawSelectionBrackets(ctx, u.cx, u.cy);
}

// п29.3 (аудит PR #612): поточна прозорість канви (мок-контексти тестів без числа — 1)
export function alphaOf(ctx: CanvasRenderingContext2D): number {
  const a = ctx.globalAlpha as unknown;
  return typeof a === 'number' ? a : 1;
}

// п73.3 (ADR-0340 п. 12): колір «Оберегу» за стороною цілі — своїм акцент теми (як трасер), ворогові — колір Заклинача.
const wardColor = (side: UnitSpriteView['side']): string => (side === 'player' ? pal.tracer : ENEMY_LOOK.caster.ring);

// п29.3 (ADR-0237 п. 5): «Оберіг» — бульбашка навколо фігури; число поглинання — під числом HP (`drawHpBadge`, #1196).
export const WARD_R = 30;
export function drawWard(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.ward === undefined || u.ward <= 0) return;
  const color = wardColor(u.side);
  const a0 = alphaOf(ctx);
  ctx.globalAlpha = a0 * 0.18;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(u.cx, u.cy - 4, WARD_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = a0 * 0.9;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = a0;
}

// п31.6 (Т.331, ADR-0261 п. 6; 284 (а)): «Оберіг» ставиться — бульбашка виростає з третини до WARD_R і спалахує
// контуром; за «менше руху» (ADR-0125) — на повний радіус одразу, лише проявляється. Число — уже статичним проходом.
export function drawWardFrame(ctx: CanvasRenderingContext2D, a: WardAnim, t: number, cell: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2 - 4; // як drawWard
  const calm = a.calm === true;
  const e = 1 - (1 - t) * (1 - t); // згасаюча швидкість росту
  const r = calm ? WARD_R : WARD_R * (0.35 + 0.65 * e);
  const color = wardColor(a.side);
  ctx.save();
  ctx.globalAlpha = 0.18 * (calm ? t : 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = calm ? 0.9 * t : 0.9;
  ctx.strokeStyle = color;
  ctx.lineWidth = calm ? 2 : 2 + 2 * (1 - t); // спалах контуру на появі
  ctx.stroke();
  ctx.restore();
}

// Диспетчер за стороною — єдина точка виклику з renderBattle.
export function drawUnitSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.side === 'player') drawSoldierSprite(ctx, u);
  else drawAlienSprite(ctx, u);
  if (u.jammed === true) drawJammedMark(ctx, u.cx, u.cy);
  if (u.rune === true && u.hp > 0) drawCourierRune(ctx, u.cx, u.cy - CROWN_DY);
  if (u.shard === true && u.hp > 0) drawShardCrystal(ctx, u.cx, u.cy - CROWN_DY, 6);
}

// п63.3 (Т.616, ADR-0323; картка власника п63.3): «Уламок Розриву» — блакитний кристал (як значок на мапі): на клітинці,
// поки ніхто не несе (видно й у тумані, як заряди «Диверсії»), і над головою носія.
// п63.4 (Т.617, ADR-0323 п. 7): кристал — кадри аркуша Gemini (MISSION_OBJECT_COL.shard / shardLoose); поки аркуш
// не завантажено — ромб кодом, як на п63.3
export const SHARD_COLOR = '#7FE3FF';
const SHARD_LOOSE_H = 60 / ATLAS_FRAME; // висота кристала в кадрі shardLoose (SHARD_H звіту `p63-t617-report.json`)
function drawShardCrystal(ctx: CanvasRenderingContext2D, x: number, y: number, h: number): void {
  if (missionObjectsImg !== null) {
    const side = (2 * h) / SHARD_LOOSE_H; // кристал у кадрі — 2h заввишки, як ромб кодом
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      missionObjectsImg,
      MISSION_OBJECT_COL.shardLoose * ATLAS_FRAME,
      0,
      ATLAS_FRAME,
      ATLAS_FRAME,
      x - side / 2,
      y - side / 2,
      side,
      side
    );
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.fillStyle = 'rgba(127,227,255,0.35)';
  ctx.strokeStyle = SHARD_COLOR;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.lineTo(x + h * 0.55, y);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x - h * 0.55, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - h * 0.55, y);
  ctx.lineTo(x + h * 0.55, y);
  ctx.stroke();
  ctx.restore();
}
export function drawShardOnCell(ctx: CanvasRenderingContext2D, at: { x: number; y: number }, cell: number): void {
  const cx = at.x * cell + cell / 2;
  const cy = at.y * cell + cell / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(127,227,255,0.18)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + cell * 0.28, cell * 0.3, cell * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (drawMissionObject(ctx, 'shard', cx, cy)) return; // п63.4: кристал у купці уламків — ноги кадру, як у фігур місій
  drawShardCrystal(ctx, cx, cy, cell * 0.32);
}

// п51.3 (ADR-0291; рішення власника карткою п51.3): «Кур'єр Розриву» — колір інциденту (рядок «Операцій», значок на
// мапі міста, розлом на полі); руна над кур'єром — ромб з рискою кодом; розлом — пунктирні рамки зони 3 × 3 і вир
// у центральній клітинці (видно й у тумані, як точку евакуації «Ескорту»).
export const COURIER_COLOR = '#B36BFF';
const RUNE_R = 7;
function drawCourierRune(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(10,10,18,0.85)';
  ctx.strokeStyle = COURIER_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - RUNE_R);
  ctx.lineTo(x + RUNE_R * 0.75, y);
  ctx.lineTo(x, y + RUNE_R);
  ctx.lineTo(x - RUNE_R * 0.75, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y - RUNE_R * 0.5);
  ctx.lineTo(x, y + RUNE_R * 0.5);
  ctx.moveTo(x - RUNE_R * 0.3, y - RUNE_R * 0.15);
  ctx.lineTo(x + RUNE_R * 0.3, y + RUNE_R * 0.15);
  ctx.stroke();
  ctx.restore();
}
export function drawCourierRift(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[], cell: number): void {
  if (cells.length === 0) return;
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = COURIER_COLOR;
  ctx.lineWidth = 2;
  for (const p of cells) ctx.strokeRect(p.x * cell + 3, p.y * cell + 3, cell - 7, cell - 7);
  ctx.setLineDash([]);
  const xs = cells.map((p) => p.x);
  const ys = cells.map((p) => p.y);
  const cx = ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * cell;
  const cy = ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * cell;
  ctx.fillStyle = 'rgba(179,107,255,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, cell * 0.42, cell * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, cell * 0.2, cell * 0.14, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// п70.3 (Т.668, ADR-0333 п. 7, 14; картка власника п70.3): зона «Ретранслятора» — синій пунктир по краю клітинок, тло
// густішає з рахунком (share — held / need), посередині (перша клітинка зони) — щогла з хвилями.
export const RELAY_COLOR = '#5C9DFF';
export function drawRelayMast(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number): void {
  ctx.beginPath(); // щогла з розпірками
  ctx.moveTo(cx, cy - h * 0.3);
  ctx.lineTo(cx - h * 0.26, cy + h * 0.5);
  ctx.moveTo(cx, cy - h * 0.3);
  ctx.lineTo(cx + h * 0.26, cy + h * 0.5);
  ctx.moveTo(cx - h * 0.16, cy + h * 0.2);
  ctx.lineTo(cx + h * 0.16, cy + h * 0.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - h * 0.34, h * 0.09, 0, Math.PI * 2);
  ctx.fill();
  for (const r of [0.24, 0.4])
    for (const side of [0, Math.PI]) {
      ctx.beginPath(); // хвилі обабіч
      ctx.arc(cx, cy - h * 0.34, h * r, side - 0.7, side + 0.7);
      ctx.stroke();
    }
}
export function drawRelayZone(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[], cell: number, share = 0): void {
  if (cells.length === 0) return;
  const inZone = new Set(cells.map((c) => c.x + ',' + c.y));
  ctx.save();
  ctx.fillStyle = RELAY_COLOR;
  ctx.strokeStyle = RELAY_COLOR;
  ctx.globalAlpha = 0.12 + 0.2 * Math.min(1, share);
  for (const c of cells) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([7, 4]);
  ctx.beginPath();
  for (const c of cells)
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      if (inZone.has(c.x + dx + ',' + (c.y + dy))) continue; // лише зовнішній край
      const x = (c.x + (dx === 1 ? 1 : 0)) * cell - dx * 2;
      const y = (c.y + (dy === 1 ? 1 : 0)) * cell - dy * 2;
      ctx.moveTo(x, y);
      ctx.lineTo(dx === 0 ? x + cell : x, dy === 0 ? y + cell : y);
    }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 2;
  drawRelayMast(ctx, (cells[0].x + 0.5) * cell, (cells[0].y + 0.5) * cell, cell * 0.8);
  ctx.restore();
}

// п70.3 (Т.668, ADR-0333 п. 7, 10; картка власника п70.3): тенета Ткача — світлі нитки з темним обводом на кожній клітинці
// `cells` (центр тенет може бути стіною). alpha і scale — для кадрів кидка й зникання.
export const WEB_COLOR = '#EDE4FF';
export function drawWeb(
  ctx: CanvasRenderingContext2D,
  cells: readonly { x: number; y: number }[],
  cell: number,
  alpha = 1,
  scale = 1
): void {
  if (cells.length === 0) return;
  const h = (cell / 2) * scale;
  ctx.save();
  ctx.globalAlpha = 0.16 * alpha;
  ctx.fillStyle = WEB_COLOR;
  for (const c of cells) ctx.fillRect((c.x + 0.5) * cell - h, (c.y + 0.5) * cell - h, h * 2, h * 2);
  ctx.beginPath();
  for (const c of cells) {
    const x = (c.x + 0.5) * cell;
    const y = (c.y + 0.5) * cell;
    ctx.moveTo(x - h, y - h);
    ctx.lineTo(x + h, y + h);
    ctx.moveTo(x + h, y - h);
    ctx.lineTo(x - h, y + h);
    for (const r of [h, h * 0.5]) {
      ctx.moveTo(x, y - r); // кільця сітки — ромби
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.lineTo(x, y - r);
    }
  }
  for (const [style, width, a] of [
    ['#1a1030', 3, 0.45],
    [WEB_COLOR, 1.3, 0.85],
  ] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.globalAlpha = a * alpha;
    ctx.stroke();
  }
  ctx.restore();
}
// п75.4 (ADR-0352 п. 5): тенета бійця — ловчі: прямі нитки 3 × 3 на клітинку з вузлами, ціан загону; у Ткача — діагоналі
// й ромби бузкові. Відрізняються і малюнком, не лише кольором.
export const OWN_WEB_COLOR = '#7DF9FF';
export function drawOwnWeb(
  ctx: CanvasRenderingContext2D,
  cells: readonly { x: number; y: number }[],
  cell: number,
  alpha = 1,
  scale = 1
): void {
  if (cells.length === 0) return;
  const h = (cell / 2) * scale;
  ctx.save();
  ctx.globalAlpha = 0.14 * alpha;
  ctx.fillStyle = OWN_WEB_COLOR;
  for (const c of cells) ctx.fillRect((c.x + 0.5) * cell - h, (c.y + 0.5) * cell - h, h * 2, h * 2);
  ctx.beginPath();
  for (const c of cells) {
    const x = (c.x + 0.5) * cell;
    const y = (c.y + 0.5) * cell;
    for (const k of [-2 / 3, 0, 2 / 3]) {
      ctx.moveTo(x + k * h, y - h);
      ctx.lineTo(x + k * h, y + h);
      ctx.moveTo(x - h, y + k * h);
      ctx.lineTo(x + h, y + k * h);
    }
  }
  for (const [style, width, a] of [
    ['#062028', 3.5, 0.5],
    [OWN_WEB_COLOR, 1.5, 0.9],
  ] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.globalAlpha = a * alpha;
    ctx.stroke();
  }
  ctx.fillStyle = '#FFFFFF';
  for (const c of cells) ctx.fillRect((c.x + 0.5) * cell - 1.5, (c.y + 0.5) * cell - 1.5, 3, 3);
  ctx.restore();
}
export const JAM_COLOR = '#7df9ff';
export const JAM_ALT = '#b48cff';

// Значок «заглушено»: темне коло з ламаною перешкод у правому верхньому куті клітинки.
export function drawJammedMark(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = cx + 15;
  const y = cy - 17;
  const a0 = alphaOf(ctx);
  ctx.fillStyle = 'rgba(10,14,24,0.85)';
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = JAM_COLOR;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 4, y + 1);
  ctx.lineTo(x - 2, y - 3);
  ctx.lineTo(x, y + 3);
  ctx.lineTo(x + 2, y - 3);
  ctx.lineTo(x + 4, y + 1);
  ctx.stroke();
  ctx.strokeStyle = JAM_ALT;
  ctx.beginPath();
  ctx.moveTo(x - 5, y + 5);
  ctx.lineTo(x + 5, y - 5);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = a0;
}

// п18.5 (ADR-0157; рішення власника «А. Кодом»): Брама Розриву на геосцені — пурпуровий портал
// у клітинці біля вузла: два кільця і шість іскор; `open` false (пауза після поразки) — приглушено.
export const GATE_COLOR = '#c45cff';
