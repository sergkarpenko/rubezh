// src/core/enemies.ts
// п17.2 (ADR-0149 п. 1–3, 8–12): типи ворогів — демон, гончак, голем, око.
// п29.2 (ADR-0236; ADR-0235 п. 9–11): «рій» трутнів (місце складу — зграя з трьох) і «підривник».
// п29.3 (ADR-0237; ADR-0235 п. 12–13): «привид» (невидимий до пострілу) і «заклинач» («Оберіг» і лікування).
// п29.5 (ADR-0239; ADR-0235 п. 17–18): два боси — «Матка гнізда» і «Вартовий Серця», поза ENEMY_ORDER.
// ADR-0002: чисте ядро без DOM/Canvas. ADR-0003: склад місії — окремий
// генератор від сіду місії (`ENEMY_MIX_SALT`), бойовий RNG не зсувається.
//
// Відсутній `Unit.kind` ≡ демон (ADR-0149 п. 9): демона ядро будує без поля,
// тож бій лише з демонами — байт-у-байт як до фази 17, крім імені (п21.5: з пулу, ADR-0179).

import {
  ALIEN_CUTTER,
  GRENADE_DAMAGE,
  isImpassable,
  isInside,
  makeUnit,
  mulberry32,
  type GameMap,
  type ShotProfile,
  type Unit,
  type Vec2,
  type Weapon,
} from './combat';
import { openCells } from './map';

export type EnemyKind =
  | 'demon'
  | 'hound'
  | 'golem'
  | 'eye'
  | 'swarm'
  | 'bomber'
  | 'shadow'
  | 'caster'
  | 'queen'
  | 'warden'
  | 'avatar'
  | 'cultist' // п36.7 (ADR-0270 п. 7): людина культу — лише в «Обряді» й фіналі «Зради в місті»
  | 'blinker'
  | 'weaver';

// Порядок — чотири типи Фази 17 за загрозою (ADR-0149 п. 3, ADR-0153 п. 14), далі нові типи Фази 29
// за загрозою (п29.2, ADR-0236): нові — в кінці, тож індекс чинного типу (сіль імен `enemyNameStart`,
// ряд портретів) і склад місії на загрозі, нижчій за найменший новий поріг, — як до п29.2.
// Вибір складу йде цим порядком серед доступних (`kindsForThreat` фільтрує за порогом).
// п63.2 (ADR-0323 п. 4, 18): «Мерехтун» — у кінці, із загрози 36: нижче порога склад, імена й ряди — як до п63.2.
// п70.2 (ADR-0333 п. 1, 4, 19): «Ткач» — у кінці, із загрози 24, у грі з п70.3 (WEAVER_IN_PLAY).
export const ENEMY_ORDER: readonly EnemyKind[] = [
  'demon',
  'hound',
  'golem',
  'eye',
  'swarm',
  'bomber',
  'shadow',
  'caster',
  'blinker',
  'weaver',
];

// п29.5 (ADR-0239; ADR-0235 п. 18): боси — окремі типи поза ENEMY_ORDER: у склад місій (`kindsForThreat`, `gateMix`)
// не потрапляють, чемпіонами не стають (ставляться після `applyBroods`), трофеїв не дають (не TROPHY_KINDS).
// п30.8 (ADR-0253): третій бос — «Аватар Голосу», фінал третьої мети «джерело Голосу».
export const BOSS_KINDS: readonly EnemyKind[] = ['queen', 'warden', 'avatar'];
export function isBoss(u: Pick<Unit, 'kind'>): boolean {
  return u.kind !== undefined && BOSS_KINDS.includes(u.kind);
}
// Друга стадія боса — `bossStage` (combat.ts: бій фіксує перехід позначкою `raged`).

// п29.2 (ADR-0236 п. 6): чотири типи Фази 17 — «по одному кожного» Брами й «Серця» (`gateMix`, ADR-0235 п. 9)
// і чотири обов'язкові лічильники трофеїв; хто дає трофей узагалі — `TROPHY_KINDS`.
export type BaseKind = 'demon' | 'hound' | 'golem' | 'eye';
export const BASE_KINDS: readonly BaseKind[] = ['demon', 'hound', 'golem', 'eye'];

// п75.2 (ADR-0352 п. 1, 3): типи, що дають трофей свого типу за виграну місію, — усі десять типів складу місій
// порядком `ENEMY_ORDER`; боси й культист — ні. Порядок переліку — порядок трофеїв у текстах («чемпіон» — останній).
export type TrophyKind = BaseKind | 'swarm' | 'bomber' | 'shadow' | 'caster' | 'blinker' | 'weaver';
export const TROPHY_KINDS: readonly TrophyKind[] = [...BASE_KINDS, 'swarm', 'bomber', 'shadow', 'caster', 'blinker', 'weaver'];
export function isTrophyKind(k: string): k is TrophyKind {
  return (TROPHY_KINDS as readonly string[]).includes(k);
}

// Один профіль на всі три режими: у зброї з `only` профілі недоступних режимів
// дорівнюють дозволеному (ADR-0149 п. 10) — дозор бере `modes.snap` за чинним правилом.
function sameModes(p: ShotProfile): Weapon['modes'] {
  return { auto: { ...p }, snap: { ...p }, aimed: { ...p } };
}

// Гончак: удар «Кігті» лише впритул (Чебишев 1), 3 AP, один удар; шанс 85 % —
// точність 0,85 × модифікатор 1 (формула ADR-0004 без змін).
export const HOUND_CLAWS: Weapon = {
  name: 'Кігті',
  damage: [3, 6],
  range: 1,
  modes: sameModes({ apCost: 3, accuracyMod: 1, shots: 1 }),
  only: ['snap'],
};

// Голем: гармата з режимами різака, коротша дальність.
export const GOLEM_CANNON: Weapon = {
  name: 'Гармата',
  damage: [3, 6],
  range: 8,
  modes: {
    auto: { ...ALIEN_CUTTER.modes.auto },
    snap: { ...ALIEN_CUTTER.modes.snap },
    aimed: { ...ALIEN_CUTTER.modes.aimed },
  },
};

// Око: промінь на 16 клітинок, лише прицільний постріл (профіль прицільного різака).
export const EYE_BEAM: Weapon = {
  name: 'Промінь',
  damage: [3, 7],
  range: 16,
  modes: sameModes(ALIEN_CUTTER.modes.aimed),
  only: ['aimed'],
};

// п29.2 (ADR-0236 п. 2, рішення власника «Легкий рій»): жало трутня — шкода 1–3 на 5 клітинок, лише швидкий
// постріл за 2 AP; точність юніта 0,55 × модифікатор 1.
export const SWARM_STING: Weapon = {
  name: 'Жало',
  damage: [1, 3],
  range: 5,
  modes: sameModes({ apCost: 2, accuracyMod: 1, shots: 1 }),
  only: ['snap'],
};

// п29.2 (ADR-0236 п. 3, рішення власника «Швидкий, як гончак»): заряд підривника — не постріл, а вибух
// (`detonate` у combat.ts: хрест із п'яти клітинок, шкода гранати); зброя — для меню на ворогові
// (шкода й дальність «впритул»). Підривник не стріляє і не стає в дозор (`assertCanFire`, `setOverwatch`).
export const BOMBER_CHARGE: Weapon = {
  name: 'Заряд',
  damage: [GRENADE_DAMAGE[0], GRENADE_DAMAGE[1]],
  range: 1,
  modes: sameModes({ apCost: 1, accuracyMod: 1, shots: 1 }),
  only: ['snap'],
};

// п29.3 (ADR-0237 п. 1, рішення власника «Пізня снайперка»): гвинтівка привида — 3–6 на 10 клітинок,
// швидкий і прицільний постріл (профілі різака демона); точність юніта 0,6.
export const SHADOW_RIFLE: Weapon = {
  name: 'Тихий ствол',
  damage: [3, 6],
  range: 10,
  modes: { auto: { ...ALIEN_CUTTER.modes.snap }, snap: { ...ALIEN_CUTTER.modes.snap }, aimed: { ...ALIEN_CUTTER.modes.aimed } },
  only: ['snap', 'aimed'],
};

// п29.3 (ADR-0237 п. 2, рішення власника «Як в ADR»): заклинач не стріляє — «Оберіг» і лікування
// (`castWard`, `castMend` у combat.ts); зброя — для меню на ворогові (шкоди немає, дальність чар).
export const CASTER_FOCUS: Weapon = {
  name: 'Чари',
  damage: [0, 0],
  range: 6,
  modes: sameModes({ apCost: 4, accuracyMod: 1, shots: 1 }),
  only: ['snap'],
};

// п29.5 (ADR-0239, рішення власника «Матка в лігві»): жало матки — 3–6 на 8 клітинок, режими різака.
export const QUEEN_STING: Weapon = {
  name: 'Жало матки',
  damage: [3, 6],
  range: 8,
  modes: {
    auto: { ...ALIEN_CUTTER.modes.auto },
    snap: { ...ALIEN_CUTTER.modes.snap },
    aimed: { ...ALIEN_CUTTER.modes.aimed },
  },
};

// п29.5 (ADR-0239, рішення власника «Понад сім, вузли»): промінь Вартового на 12 клітинок, лише прицільний;
// б'є всіх бійців на лінії (`resolveAttack`, combat.ts). п29.7 (ADR-0241, рішення власника «Слабший, супровід 5»):
// шкода 3–5 (було 4–7), раз за хід — ціна дорівнює AP Вартового (було 5 AP, двічі за хід).
const WARDEN_BEAM_AP = 10;
export const WARDEN_BEAM: Weapon = {
  name: 'Промінь Серця',
  damage: [3, 5],
  range: 12,
  modes: sameModes({ ...ALIEN_CUTTER.modes.aimed, apCost: WARDEN_BEAM_AP }),
  only: ['aimed'],
};

// п30.8 (ADR-0253, рішення власника «Хвиля Голосу»): своя стрільба Аватара — промінь, як у Вартового (12 клітинок,
// лише прицільний, б'є всіх бійців на лінії, раз за хід); особлива дія — «Хвиля Голосу» (combat.ts, `VoiceRule`).
const AVATAR_BEAM: Weapon = { ...WARDEN_BEAM, name: 'Промінь Голосу' };
export const AVATAR_ID = 'avatar';
export const VOICE_EVERY = 3; // «Хвиля Голосу» — кожен 3-й хід ворогів; на другій стадії — щоходу
export const VOICE_DAMAGE = 2; // шкоди кожному бійцю, якого бачить Аватар

// п36.7 (ADR-0270 п. 7; рішення власника «Як радиш, схвалюю»): жезл культиста — техномагічний постріл здалеку
// (не рукопашний): 2–5 на 10 клітинок, швидкий і прицільний постріл (профілі різака демона).
const CULTIST_STAFF: Weapon = {
  name: 'Жезл',
  damage: [2, 5],
  range: 10,
  modes: { auto: { ...ALIEN_CUTTER.modes.snap }, snap: { ...ALIEN_CUTTER.modes.snap }, aimed: { ...ALIEN_CUTTER.modes.aimed } },
  only: ['snap', 'aimed'],
};

// п63.2 (ADR-0323 п. 1, 10; рішення власника «Як радиш · фаза»): розряд Мерехтуна — техномагічний постріл на
// 4 клітинки (не рукопашний): шкода 2–5, швидкий і прицільний постріл (профілі різака демона). Числа — кандидати п63.5.
const BLINKER_ARC: Weapon = {
  name: 'Розряд',
  damage: [2, 5],
  range: 4,
  modes: { auto: { ...ALIEN_CUTTER.modes.snap }, snap: { ...ALIEN_CUTTER.modes.snap }, aimed: { ...ALIEN_CUTTER.modes.aimed } },
  only: ['snap', 'aimed'],
};
// п63.2 (ADR-0323 п. 2, 10): стрибок Мерехтуна — раз на свій хід, до BLINK_RANGE клітинок (Чебишев) крізь стіни за BLINK_AP.
export const BLINK_RANGE = 5;
export const BLINK_AP = 4;
// п63.2: Мерехтун у складі боїв (`kindsForThreat`, вилазки «по той бік»); п63.3 (Т.616): назва, тексти й картка є —
// увімкнено. Параметр `blinker` лишається для тестів «як до фази».
export const BLINKER_IN_PLAY = true;

// п70.2 (ADR-0333 п. 1, 9; рішення власника «Як радиш · фаза»): «Нитка» Ткача — 1–4 на 8 клітинок, один постріл за 4 AP;
// точність юніта 0,5 × модифікатор 1. Числа може уточнити п70.5 (ADR-0333 п. 12).
const WEAVER_THREAD: Weapon = {
  name: 'Нитка',
  damage: [1, 4],
  range: 8,
  modes: sameModes({ apCost: 4, accuracyMod: 1, shots: 1 }),
  only: ['snap'],
};
// п70.2 (ADR-0333 п. 4, 13, 19): Ткач у складі боїв (`kindsForThreat`, вилазки «по той бік») — увімкнено
// з п70.3 (Т.668); тести вимикають параметром `weaver`.
export const WEAVER_IN_PLAY = true;

export interface EnemyKindDef {
  name: string; // назва типу — перше слово імені «<назва> <ім'я>» (ENEMY_NAMES)
  hp: number;
  ap: number;
  accuracy: readonly number[]; // за порядком серед свого типу, циклічно
  weapon: Weapon;
  armor: number; // мінус від кожного влучання пострілу (ADR-0149 п. 5)
  fromThreat: number; // п18.3 (ADR-0153 п. 14): загроза кампанії, з якої тип з'являється
}

// Числа — ADR-0149 п. 2 («Помітна різниця»); probe п17.6 може їх змінити рішенням власника.
// Точність демона — баланс 3.6 (.50/.45/.40), циклічно за порядком серед демонів.
export const ENEMY_KINDS: Record<EnemyKind, EnemyKindDef> = {
  demon: { name: 'Демон', hp: 10, ap: 10, accuracy: [0.5, 0.45, 0.4], weapon: ALIEN_CUTTER, armor: 0, fromThreat: 0 },
  hound: { name: 'Гончак', hp: 7, ap: 14, accuracy: [0.85], weapon: HOUND_CLAWS, armor: 0, fromThreat: 8 },
  golem: { name: 'Голем', hp: 16, ap: 8, accuracy: [0.4], weapon: GOLEM_CANNON, armor: 2, fromThreat: 17 },
  eye: { name: 'Око', hp: 8, ap: 10, accuracy: [0.65], weapon: EYE_BEAM, armor: 0, fromThreat: 27 },
  // п29.2 (ADR-0236 п. 2–3): HP і AP — одного трутня (у зграї їх SWARM_SIZE); точність підривника — не стріляє
  swarm: { name: 'Трутень', hp: 3, ap: 12, accuracy: [0.55], weapon: SWARM_STING, armor: 0, fromThreat: 12 },
  bomber: { name: 'Підривник', hp: 6, ap: 14, accuracy: [0.5], weapon: BOMBER_CHARGE, armor: 0, fromThreat: 22 },
  // п29.3 (ADR-0237 п. 1–2): точність заклинача — не стріляє
  shadow: { name: 'Привид', hp: 7, ap: 12, accuracy: [0.6], weapon: SHADOW_RIFLE, armor: 0, fromThreat: 30 },
  caster: { name: 'Заклинач', hp: 8, ap: 10, accuracy: [0.5], weapon: CASTER_FOCUS, armor: 0, fromThreat: 34 },
  // п29.5 (ADR-0239): боси — поріг не діє (поза ENEMY_ORDER, `kindsForThreat` їх не бачить)
  queen: { name: 'Матка', hp: 40, ap: 10, accuracy: [0.5], weapon: QUEEN_STING, armor: 1, fromThreat: Infinity },
  // п29.7 (ADR-0241): HP Вартового 40 (було 60)
  warden: { name: 'Вартовий', hp: 40, ap: WARDEN_BEAM_AP, accuracy: [0.6], weapon: WARDEN_BEAM, armor: 2, fromThreat: Infinity },
  // п30.8 (ADR-0253, рішення власника «Аватар Голосу, HP 60»): HP 60, броня 2
  avatar: { name: 'Аватар', hp: 60, ap: WARDEN_BEAM_AP, accuracy: [0.6], weapon: AVATAR_BEAM, armor: 2, fromThreat: Infinity },
  // п36.7 (ADR-0270 п. 7): звичайний ворог поза ENEMY_ORDER — у склад місій за загрозою не потрапляє (лише cultMix)
  cultist: { name: 'Культист', hp: 8, ap: 10, accuracy: [0.55, 0.5], weapon: CULTIST_STAFF, armor: 0, fromThreat: Infinity },
  // п63.2 (ADR-0323 п. 1, 4, 10): «Мерехтун» — HP 6, AP 12, точність ≈ 0,55, без броні, із загрози 36
  blinker: { name: 'Мерехтун', hp: 6, ap: 12, accuracy: [0.55], weapon: BLINKER_ARC, armor: 0, fromThreat: 36 },
  // п70.2 (ADR-0333 п. 1, 4, 9): «Ткач» — HP 8, AP 10, без броні, із загрози 24; тенета — `castWeb` (combat.ts)
  weaver: { name: 'Ткач', hp: 8, ap: 10, accuracy: [0.5], weapon: WEAVER_THREAD, armor: 0, fromThreat: 24 },
};

export const GOLEM_LIMIT = 1; // голем — не більше одного на місію (ADR-0149 п. 8)
// п29.2 (ADR-0236 п. 2): зграя трутнів — одне місце складу, SWARM_SIZE юнітів поруч; одна зграя на бій
export const SWARM_SIZE = 3;
export const SWARM_LIMIT = 1;
// п29.3 (ADR-0237 п. 1–2): привид і заклинач — по одному на бій
// п63.2 (ADR-0323 п. 3, 11): Мерехтун — теж один на бій
// п70.2 (ADR-0333 п. 3, 11): Ткач — так само
export const SOLO_KINDS: readonly EnemyKind[] = ['shadow', 'caster', 'blinker', 'weaver'];
// Сіль окремого генератора складу: `mulberry32(seed ^ ENEMY_MIX_SALT)` (ADR-0149 п. 12).
export const ENEMY_MIX_SALT = 0x9e3779b9;

// Тип юніта: відсутній `kind` — демон (і оперативник гравця, якщо спитати).
export function enemyKind(u: Pick<Unit, 'kind'>): EnemyKind {
  return u.kind ?? 'demon';
}

// п18.3 (ADR-0153 п. 14): типи, доступні на цій загрозі (пороги-кандидати 8 / 17 / 27,
// за темпом ≈ 1,6 на добу — ≈ 6 / 12 / 18-та доба, як ADR-0149 п. 3; перемір п18.6 — без змін, ADR-0158).
// п63.2 (ADR-0323 п. 4): blinker — Мерехтун у грі (BLINKER_IN_PLAY); вимкнено — склад як до п63.2 на будь-якій загрозі.
// п70.2 (ADR-0333 п. 4, 19): weaver — Ткач у грі (WEAVER_IN_PLAY), так само.
export function kindsForThreat(threat: number, blinker = BLINKER_IN_PLAY, weaver = WEAVER_IN_PLAY): EnemyKind[] {
  return ENEMY_ORDER.filter((k) => ENEMY_KINDS[k].fromThreat <= threat && (blinker || k !== 'blinker') && (weaver || k !== 'weaver'));
}

// Склад місії з n ворогів (ADR-0149 п. 8): перший — демон, решта — випадково
// з доступних типів avail (п18.3: набір — параметром, kindsForThreat); голем, що вже є, —
// перевибір з решти доступних. Генератор окремий від бойового RNG; лише демони —
// без витягання чисел. п29.2: зграя, що вже є (SWARM_LIMIT), — так само перевибір (`limitPool`).
export function enemyMix(avail: readonly EnemyKind[], n: number, seed: number): EnemyKind[] {
  const kinds: EnemyKind[] = [];
  if (n <= 0) return kinds;
  if (avail.length === 1) return Array.from({ length: n }, (): EnemyKind => 'demon');
  kinds.push('demon');
  const rng = mulberry32((seed ^ ENEMY_MIX_SALT) >>> 0);
  // ADR-0320 (Т.602): межа — n без першого демона, відома до входу
  Array.from({ length: n - 1 }).forEach(() => {
    const pool = limitPool(avail, kinds, GOLEM_LIMIT);
    kinds.push(pool[Math.floor(rng() * pool.length)]);
  });
  return kinds;
}

// п63.2 (ADR-0323 п. 5, 11): склад «Уламка Розриву» — n місць, останнє — гарантований Мерехтун (не понад число ворогів);
// решта — як у місії (`enemyMix` тим самим генератором) з типів загрози без Мерехтуна: інших Мерехтунів у бою немає.
export function shardMix(threat: number, n: number, seed: number): EnemyKind[] {
  if (n <= 0) return [];
  return [...enemyMix(kindsForThreat(threat, false), n - 1, seed), 'blinker'];
}

// Доступні типи без тих, що вичерпали ліміт на бій: голем — golemLimit (місія 1, Брама 2), зграя — SWARM_LIMIT,
// п29.3: привид і заклинач — по одному (SOLO_KINDS). Без них у складі — сам avail (той самий масив: для чотирьох
// типів Фази 17 витягання — як до п29.2).
export function limitPool(avail: readonly EnemyKind[], kinds: readonly EnemyKind[], golemLimit: number): readonly EnemyKind[] {
  const golems = kinds.filter((k) => k === 'golem').length;
  const swarms = kinds.filter((k) => k === 'swarm').length;
  const solo = (k: EnemyKind): boolean => SOLO_KINDS.includes(k) && kinds.includes(k);
  if (golems < golemLimit && swarms < SWARM_LIMIT && !kinds.some(solo)) return avail;
  return avail.filter((k) => !(k === 'golem' && golems >= golemLimit) && !(k === 'swarm' && swarms >= SWARM_LIMIT) && !solo(k));
}

// п21.5 (ADR-0179, рішення власника «А. Як запропоновано»): пул імен на тип — коротко,
// вигадані, без реальних культурних імен (`docs/design/setting.md`); по 8 — більше, ніж ворогів
// одного типу в бою (п22.4, з надбавкою за загін 5: місія — ≤ 5, штурм — демон + 5 випадкових ≤ 6, Брама — ≤ 5), тож у бою без повторів. Ім'я не закінчується на «-а»/«-я»:
// рід у текстах — за першим словом, назвою типу (`isFeminineName`, `isNeuterName` — «Око», п21.7, src/ui/text.ts).
export const ENEMY_NAMES: Readonly<Record<EnemyKind, readonly string[]>> = {
  demon: ['Вирг', 'Хрозз', 'Карх', 'Грумх', 'Тракз', 'Мохр', 'Згарр', 'Кхаш'],
  hound: ['Скрегіт', 'Рик', 'Хрип', 'Шкряб', 'Гарк', 'Клац', 'Вереск', 'Хрусь'],
  golem: ['Клепач', 'Поршень', 'Болт', 'Шатун', 'Клапан', 'Котел', 'Гвинт', 'Брязк'],
  eye: ['Зір', 'Відблиск', 'Спалах', 'Мерех', 'Блиск', 'Жар', 'Сяйв', 'Полиск'],
  // п29.2 (ADR-0236 п. 4, рішення власника «Трутень і Підривник»)
  swarm: ['Дзиж', 'Зум', 'Бзик', 'Жуж', 'Гуд', 'Дзінь', 'Шурх', 'Віз'],
  bomber: ['Ґніт', 'Запал', 'Гуркіт', 'Тріск', 'Шквар', 'Димок', 'Жарок', 'Гуп'],
  // п29.3 (ADR-0237 п. 3, рішення власника «Привид і «Оберіг»»)
  shadow: ['Шелест', 'Тьмак', 'Шепіт', 'Тихун', 'Сутінь', 'Мряк', 'Подих', 'Відгомін'],
  caster: ['Аркан', 'Шепотун', 'Гекс', 'Гліф', 'Ворожбит', 'Знак', 'Обряд', 'Заговір'],
  // п29.5 (ADR-0239, рішення власника «Матка і Вартовий»): бос — один на бій, ім'я — «Матка гнізда», «Вартовий Серця»
  queen: ['гнізда'],
  warden: ['Серця'],
  avatar: ['Голосу'], // п30.8 (ADR-0253): «Аватар Голосу»
  cultist: ['Попіл', 'Дим', 'Чад', 'Згар', 'Тлін', 'Морок', 'Пил', 'Смог'], // п36.7 (ADR-0270 п. 7)
  // п63.3 (Т.616, ADR-0323 п. 16; картка власника п63.3)
  blinker: ['Стриб', 'Миг', 'Морг', 'Шуг', 'Скок', 'Зблиск', 'Прочерк', 'Перескок'],
  // п70.3 (Т.668, ADR-0333 п. 6; картка власника п70.3)
  weaver: ['Джгут', 'Човник', 'Моток', 'Клубок', 'Кокон', 'Стібок', 'Петляр', 'Сукач'],
};

// Зсув пулу за сідом місії і типом — ціла арифметика без RNG (ADR-0179 п. 2): бойовий RNG
// і генератор складу не зсуваються; той самий сід — ті самі імена.
export function enemyNameStart(kind: EnemyKind, seed: number): number {
  const h = Math.imul((seed ^ ENEMY_NAME_SALT) >>> 0, 0x85ebca6b) + Math.imul(ENEMY_ORDER.indexOf(kind) + 1, 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) % ENEMY_NAMES[kind].length;
}
const ENEMY_NAME_SALT = 0x5bd1e995;

// «<Тип> <ім'я>»: index — порядок серед свого типу від 0; пул вичерпано — ім'я + номер кола
// («Демон Вирг 2», як `scientistName`, src/core/research.ts).
export function enemyName(kind: EnemyKind, index: number, seed: number): string {
  const pool = ENEMY_NAMES[kind];
  const base = pool[(enemyNameStart(kind, seed) + index) % pool.length];
  const round = Math.floor(index / pool.length);
  return ENEMY_KINDS[kind].name + ' ' + base + (round > 0 ? ' ' + (round + 1) : '');
}

// Ворог типу kind: index — порядок серед свого типу від 0 (ім'я — `enemyName` за сідом місії,
// точність — за цим порядком). Демон — без полів kind і armor (як до фази 17; ім'я — з пулу, п21.5).
export function makeEnemy(kind: EnemyKind, id: string, index: number, pos: Vec2, seed = 0): Unit {
  const d = ENEMY_KINDS[kind];
  const u = makeUnit({
    id,
    side: 'alien',
    name: enemyName(kind, index, seed),
    pos: { ...pos },
    firingAccuracy: d.accuracy[index % d.accuracy.length],
    weapon: d.weapon,
  });
  if (kind === 'demon') return u;
  u.hp = d.hp;
  u.maxHp = d.hp;
  u.ap = d.ap;
  u.maxAp = d.ap;
  u.kind = kind;
  if (d.armor > 0) u.armor = d.armor;
  return u;
}

// Поле бою для зграї: мапа, клітинка загону (звідки рахувати досяжність) і клітинки, яких не займати.
export interface SwarmField {
  map: GameMap;
  from: Vec2;
  avoid: readonly Vec2[];
}

// Вороги місії за складом: id 'a1'.., імена — з пулу типу за порядком серед свого типу і сідом місії.
// п29.2 (ADR-0236 п. 2): місце 'swarm' — зграя з SWARM_SIZE трутнів: перший на клітинці місця, решта —
// на вільних клітинках поруч (`swarmCells`, потрібне поле; без нього — лише перший); id — підряд за всіма
// юнітами, тож без зграї склад, id й імена — як до п29.2.
// ADR-0377 п. 7 (#1397): усі три — на клітинках, досяжних від загону: недосяжне місце трутень лишає, а решту клітинок шукають
// кільцями далі, доки не набереться три.
export function makeEnemies(kinds: readonly EnemyKind[], spawn: readonly Vec2[], seed = 0, field?: SwarmField): Unit[] {
  const seen: Record<EnemyKind, number> = {
    demon: 0,
    hound: 0,
    golem: 0,
    eye: 0,
    swarm: 0,
    bomber: 0,
    shadow: 0,
    caster: 0,
    queen: 0,
    warden: 0,
    avatar: 0,
    cultist: 0,
    blinker: 0,
    weaver: 0,
  };
  const out: Unit[] = [];
  const add = (k: EnemyKind, pos: Vec2): void => {
    out.push(makeEnemy(k, 'a' + (out.length + 1), seen[k]++, pos, seed));
  };
  kinds.forEach((k, i) => {
    if (k !== 'swarm' || field === undefined) {
      add(k, spawn[i]);
      return;
    }
    const open = openCells(field.map, field.from);
    const taken = [...spawn.slice(0, kinds.length), ...field.avoid, ...out.map((u) => u.pos)];
    const place = open.has(spawn[i].x + ',' + spawn[i].y) ? [spawn[i]] : [];
    for (const c of [...place, ...swarmCells(field.map, spawn[i], taken, SWARM_SIZE - place.length, open)]) add(k, c);
  });
  return out;
}

// п29.2: до count вільних клітинок біля center — кільцями Чебишева 1, потім 2; у кільці — рядками згори
// вниз, зліва направо (без RNG); у межах мапи, прохідні, не в taken. Менше вільних — менше клітинок.
// ADR-0377 п. 7: з open (склад бою) — лише клітинки з нього, кільцями на всю мапу; без нього («Гніздо») — два кільця, як було.
export function swarmCells(map: GameMap, center: Vec2, taken: readonly Vec2[], count: number, open?: ReadonlySet<string>): Vec2[] {
  const out: Vec2[] = [];
  const busy = (c: Vec2): boolean => [...taken, ...out].some((t) => t.x === c.x && t.y === c.y);
  const rings = open ? Math.max(map.width, map.height) : 2;
  for (let r = 1; r <= rings && out.length < count; r++)
    for (let dy = -r; dy <= r && out.length < count; dy++)
      for (let dx = -r; dx <= r && out.length < count; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const c = { x: center.x + dx, y: center.y + dy };
        if (isInside(map, c) && !isImpassable(map, c) && !busy(c) && (!open || open.has(c.x + ',' + c.y))) out.push(c);
      }
  return out;
}

// п36.7 (ADR-0270 п. 3, 7): склад «Обряду» й фіналу «Зірвати ритуал» — культисти з приборканими істотами Розриву
// (гончаки, трутні, заклинач). Перший — культист; далі навпереміну культист і істота, істоту — з CULT_BEASTS тим
// самим окремим генератором складу (ENEMY_MIX_SALT), ліміти — як у місії (зграя одна, заклинач один).
export const CULT_BEASTS: readonly EnemyKind[] = ['hound', 'swarm', 'caster'];
export function cultMix(n: number, seed: number): EnemyKind[] {
  const kinds: EnemyKind[] = [];
  const rng = mulberry32((seed ^ ENEMY_MIX_SALT) >>> 0);
  for (const k of Array.from({ length: n }, (_, k) => k)) {
    if (k % 2 === 0) kinds.push('cultist');
    else {
      const pool = limitPool(CULT_BEASTS, kinds, GOLEM_LIMIT);
      kinds.push(pool[Math.floor(rng() * pool.length)]);
    }
  }
  return kinds;
}
