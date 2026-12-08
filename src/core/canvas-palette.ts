// src/core/canvas-palette.ts — палітра канви за темою (п31.2, ADR-0261 п. 2; рішення власника п31.1 «1 · Повний»,
// макет Б): лінії й рамки клітинок, підсвітки (хід, висадка й евакуація, дозор), туман і порожні клітинки, тло кадру
// поля бою; на мапі геосцени — назви районів, межі й сенсор. Чиста таблиця без DOM і без читання CSS: шар
// відображення обирає палітру за темою і передає її в рендер (ядро — детерміноване, як і було).
// «Неон + латунь» — кольори байт у байт як до п31.2 (тест палітри). «Світанок» і «Латунь і пара» — ті самі кольори,
// перераховані генератором тем п28.4 (scripts/assets/theme_palette_t283.py, функція themed: родина ціану, бурштину
// чи тла повертається в OKLCH на відтінок теми): тло кадру дорівнює змінній --bg теми (CSS-тло канви — rgb(var(--bg)),
// край у кадрі тряски не видно). Відступ від генератора — зона висадки й зона ходу: колір акценту теми (--accent),
// бо синій і зелений неону генератор повертає в рожевий і зелений (макет Б — підсвітки в акценті).
// п38.3 (ADR-0275, рішення 3): у палітрі й знаки бою й мапи — трасер і пунктир ролі, число HP бійця, щит укриття, сенсор
// турелі, вогні ангара, вежа вузла (неон — як до п38.3; теми — генератор п28.4, родина ціану; стовп і брама вежі — тла).
// Не змінюються темою: картина підлоги й тайли, кадри фігур, портрети, кольори бійців, кільця ворогів і боса, шкала HP.

/** Тема кольору (п28.4, ADR-0231); тип живе в ядрі, бо за нею обирається палітра канви. */
export type ThemeId = 'neon' | 'dawn' | 'brass';

export interface CanvasPalette {
  bg: string; // тло кадру поля бою й мапи (= CSS-тло канви, --bg теми)
  terrainOpen: readonly string[]; // фолбек без ассетів: відкрита клітинка, 4 відтінки за хешем
  terrainBlocked: readonly string[];
  terrainOpenFog: readonly string[];
  terrainBlockedFog: readonly string[];
  grid: string; // сітка поля у фолбеку
  fogEdge: string; // м'який край туману
  tileFog: string; // приглушення клітинок туману поверх картини
  fogHatch: string; // штрих туману
  fogBorder: string; // межа зору
  darkFog: string; // «Нетрі»: темніший туман
  fogTint: string | null; // відтінок туману теми (накладання 'color' після знебарвлення); неон — без нього
  geoCellA: string; // фолбек мапи: вода
  geoCellB: string; // фолбек мапи: квартали
  geoGrid: string; // сітка мапи
  zone: string; // рамки висадки й евакуації
  reachFill: string; // зона ходу
  reachOutline: string;
  selectRing: string; // рамка вибраного бійця
  owFlash: string; // кільце дозору
  radar: string; // імпульс сканування мапи
  radarFrame: string; // рамка радара вузла
  sensorFrame: string; // рамка сенсора ангара
  sweepEdge: string; // промінь розгортки радара
  sweepTrail: string; // слід сектора розгортки
  wallPulse: string; // пульс канту стін (ambient поля бою): «r,g,b», альфа — за часом
  trustHigh: string; // назва району з довірою ≥ 70
  trustMid: string; // довіра 40–69 (низька — червона в усіх темах)
  regionOut: string; // назва району, що вийшов
  regionLabelBg: string; // плашка назви району
  regionOutFill: string; // заливка району, що вийшов
  regionBorder: string; // межі районів
  // п38.3 (ADR-0275, рішення 3): знаки бою й мапи в акценті теми — неон байт у байт як до п38.3, теми — генератор п28.4
  tracer: string; // трасер своїх, пунктир ролі (хвіст перехоплювача й пил смерті — ціан в усіх темах)
  hpNum: string; // число HP бійця
  coverShield: string; // щит укриття в прев'ю ходу
  turretSensor: string; // сенсор башти турелі
  hangarLight: string; // вогні ангара (фолбек без аркуша значків)
  hangarEdge: string; // кант склепіння ангара (фолбек)
  nodeBeacon: string; // вежа вузла (піксельний фолбек): маяк
  nodeEdge: string; // ребра-канти
  nodeFill: string; // стовп
  nodeWall: string; // брама
}

export const CANVAS_PALETTES: Readonly<Record<ThemeId, CanvasPalette>> = {
  neon: {
    bg: '#060a14',
    terrainOpen: ['#0b1220', '#0d1424', '#0a1120', '#0c1322'],
    terrainBlocked: ['#2b3a55', '#30405e', '#27354e', '#2e3d5a'],
    terrainOpenFog: ['#05080f', '#060a12', '#04070d', '#050911'],
    terrainBlockedFog: ['#1a2233', '#1d2537', '#182030', '#1c2435'],
    grid: 'rgba(0,229,255,0.08)',
    fogEdge: 'rgba(11,18,32,0.4)',
    tileFog: 'rgba(5,8,15,0.55)',
    fogHatch: 'rgba(150,170,190,0.16)',
    fogBorder: 'rgba(125,215,255,0.6)',
    darkFog: 'rgba(2,3,8,0.45)',
    geoCellA: '#0a1120',
    geoCellB: '#0d1526',
    geoGrid: 'rgba(0,229,255,0.10)',
    zone: 'rgba(110,168,255,0.5)',
    selectRing: '#9adfff',
    owFlash: '#ffb347',
    radar: '#00e5ff',
    radarFrame: 'rgba(0,229,255,0.25)',
    sensorFrame: 'rgba(0,229,255,0.16)',
    sweepEdge: 'rgba(0,229,255,0.3)',
    sweepTrail: 'rgba(0,229,255,0.05)',
    wallPulse: '0,229,255',
    trustHigh: '#00e5ff',
    trustMid: '#ffb454',
    regionOut: '#7d8794',
    regionLabelBg: 'rgba(8, 12, 20, 0.7)',
    regionOutFill: 'rgba(5, 8, 14, 0.55)',
    regionBorder: 'rgba(255, 180, 84, 0.45)',
    reachFill: 'rgba(127,226,160,0.09)',
    reachOutline: 'rgba(127,226,160,0.75)',
    fogTint: null,
    tracer: '#00e5ff',
    hpNum: '#9adfff',
    coverShield: '#7fd8ff',
    turretSensor: '#00e5ff',
    hangarLight: '#00e5ff',
    hangarEdge: 'rgba(154,223,255,0.55)',
    nodeBeacon: '#00e5ff',
    nodeEdge: '#66d9ff',
    nodeFill: '#123c5e',
    nodeWall: '#0a1a2e',
  },
  dawn: {
    bg: '#110613',
    terrainOpen: ['#1b0b1f', '#1f0b22', '#1b091f', '#1d0b21'],
    terrainBlocked: ['#4a2c54', '#53305c', '#44284d', '#4f2e58'],
    terrainOpenFog: ['#0c050f', '#0f0612', '#0a050d', '#0d0611'],
    terrainBlockedFog: ['#2d1931', '#311c35', '#2a182f', '#2f1b33'],
    grid: 'rgba(209,179,253,0.08)',
    fogEdge: 'rgba(27,11,31,0.4)',
    tileFog: 'rgba(12,5,15,0.55)',
    fogHatch: 'rgba(177,162,199,0.16)',
    fogBorder: 'rgba(229,168,240,0.6)',
    darkFog: 'rgba(6,1,7,0.45)',
    geoCellA: '#1b091f',
    geoCellB: '#200c24',
    geoGrid: 'rgba(209,179,253,0.10)',
    zone: 'rgba(209,179,253,0.5)',
    selectRing: '#e9b7f1',
    owFlash: '#fca28a',
    radar: '#d1b3fd',
    radarFrame: 'rgba(209,179,253,0.25)',
    sensorFrame: 'rgba(209,179,253,0.16)',
    sweepEdge: 'rgba(209,179,253,0.3)',
    sweepTrail: 'rgba(209,179,253,0.05)',
    wallPulse: '209,179,253',
    trustHigh: '#d1b3fd',
    trustMid: '#fda28e',
    regionOut: '#8e8297',
    regionLabelBg: 'rgba(17, 8, 19, 0.7)',
    regionOutFill: 'rgba(11, 6, 14, 0.55)',
    regionBorder: 'rgba(253, 162, 142, 0.45)',
    reachFill: 'rgba(209,179,253,0.09)',
    reachOutline: 'rgba(209,179,253,0.75)',
    fogTint: 'rgba(150,90,160,0.45)',
    tracer: '#d1b3fd',
    hpNum: '#e9b7f1',
    coverShield: '#e5a9f0',
    turretSensor: '#d1b3fd',
    hangarLight: '#d1b3fd',
    hangarEdge: 'rgba(233,183,241,0.55)',
    nodeBeacon: '#d1b3fd',
    nodeEdge: '#e2a5fb',
    nodeFill: '#462668',
    nodeWall: '#230e30',
  },
  brass: {
    bg: '#110802',
    terrainOpen: ['#1c0f03', '#1f1103', '#1c0e02', '#1e1003'],
    terrainBlocked: ['#4e331b', '#56391d', '#482f18', '#52361b'],
    terrainOpenFog: ['#0d0602', '#100803', '#0b0502', '#0f0703'],
    terrainBlockedFog: ['#2e1e0f', '#312110', '#2c1c0e', '#302111'],
    grid: 'rgba(225,177,63,0.08)',
    fogEdge: 'rgba(28,15,3,0.4)',
    tileFog: 'rgba(13,6,2,0.55)',
    fogHatch: 'rgba(191,163,149,0.16)',
    fogBorder: 'rgba(192,187,111,0.6)',
    darkFog: 'rgba(6,2,0,0.45)',
    geoCellA: '#1c0e02',
    geoCellB: '#211103',
    geoGrid: 'rgba(225,177,63,0.10)',
    zone: 'rgba(225,177,63,0.5)',
    selectRing: '#c8c488',
    owFlash: '#fda268',
    radar: '#e1b13f',
    radarFrame: 'rgba(225,177,63,0.25)',
    sensorFrame: 'rgba(225,177,63,0.16)',
    sweepEdge: 'rgba(225,177,63,0.3)',
    sweepTrail: 'rgba(225,177,63,0.05)',
    wallPulse: '225,177,63',
    trustHigh: '#e1b13f',
    trustMid: '#ffa26c',
    regionOut: '#93847a',
    regionLabelBg: 'rgba(18, 10, 4, 0.7)',
    regionOutFill: 'rgba(12, 6, 3, 0.55)',
    regionBorder: 'rgba(255, 162, 108, 0.45)',
    reachFill: 'rgba(225,177,63,0.09)',
    reachOutline: 'rgba(225,177,63,0.75)',
    fogTint: 'rgba(160,110,60,0.45)',
    tracer: '#e1b13f',
    hpNum: '#c8c488',
    coverShield: '#c2bb71',
    turretSensor: '#e1b13f',
    hangarLight: '#e1b13f',
    hangarEdge: 'rgba(200,196,136,0.55)',
    nodeBeacon: '#e1b13f',
    nodeEdge: '#c9b860',
    nodeFill: '#5a2a10',
    nodeWall: '#2a1303',
  },
};
