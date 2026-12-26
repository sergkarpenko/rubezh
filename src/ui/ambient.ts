// П14.8 (ADR-0073): обмежені ambient-анімації — «жива» картинка як уточнення
// правила idle → 0 перерисовок (ADR-0029): базовий режим лишається чинним —
// вимкнений тумблер або фоновий документ = 0 перерисовок. Ambient — суто шар
// відображення (ADR-0002/0037): стан ядра, лог і rng не чіпаються, подій
// логу не породжує (критерій П14.8: лог партії байт-у-байт однаковий з
// ambient і без). Детермінізм (ADR-0003): ефекти — чисті функції від
// wall-clock (performance.now) і позицій, жодного Math.random/geo.rng.
// Бюджет (ADR-0073 п.4):
// тротлер ≤ 10 fps, одночасних ефектів — не більше AMBIENT_MAX_EFFECTS
// (стала шару відображення). Фіксований перелік ефектів затверджено П14.8
// (ADR-0073 п.5); нові постійні цикли — лише через новий ADR:
//   wall-pulse   — пульсація ціанових кантів стін бою (повільна синусоїда);
//   radar-sweep  — безперервне повільне обертання радар-сектора геосцени
//                  у стані спокою (розвиток gscan П14.5);
//   hp-glow      — легке підсвічування HP-бейджів (П14.4) при частці
//                  hp/maxHp < AMBIENT_HP_FRACTION;
//   breath       — Т.132 (ADR-0121): «дихання» бійців у спокої — стискання фігури
//                  по висоті від ніг (BREATH_SCALE); не окремий малюнок, а параметр
//                  кадру юніта (battle.ts) — лічильник ефектів не займає.
//   weather      — п27.6 (ADR-0225): атмосфера поля бою за районом мапи; з п28.6 (ADR-0233) — погода місії за сідом
//                  (ясно, туман, дощ, злива) і риси району поверх неї — іскри й пара
//                  (Промзона), мерехтіння неону (Шпилі); декор поза лічильником AMBIENT_MAX_EFFECTS (власний бюджет —
//                  краплі й джерела); частинки — чисті функції від t і номера частинки; іскри й неон — сталий набір
//                  стін мапи, малюються лише видимі (туман не розкривається).
//   geo-lights   — п42.5 (Т.421, ADR-0281): вогні нічного міста — три кадри Gemini тієї самої картини
//                  геосцени, що по черзі проступають (накладання «lighter», удень гаснуть); один ефект.
//   region-breath — п42.5 (ADR-0281): межа району з довірою < 70 «дихає» (альфа рамки району); один ефект.
// city-flicker (мерехтіння вогнів міст) вимкнено у позафазній лінії
// «візуальні порівняння» (кандидат А «нічний супутник», 2026-10-22):
// вогні міст намальовані на картині геосцени (з п21.2 — мегаполіс) — рендер-хеш дублював би їх.
// З п42.5 вогні живуть кадрами Gemini тієї самої картини (geo-lights вище) — на своїх вікнах і дорогах.
// Стартовий екран цей шар не малює: його анімація — лише CSS (Т.126, ADR-0116), той самий тумблер.
// Тумблер — патерн звуку (ADR-0059; персист поза сейвом ADR-0026): ключ
// rubezh.settings.ambient у локальному сховищі, дефолт — увімкнено;
// зміна тумблера — без перезапуску застосунку. Т.143 (ADR-0124): системне «менше руху» —
// гейт поверх тумблера (0 кадрів і 0 ефектів), тумблер при цьому не змінюється.

import { cellHash, type TerrainCell, zoneOutlineSegments } from '../core/render-core';
import type { RegionId } from '../core/regions';
import { textSeed } from '../core/mission';
import { canvasPalette, drawGeoLights } from '../render';
import { RADAR_RANGE } from '../core/geo';
import { HP_BAR_H, HP_BAR_W, HP_BAR_Y } from '../core/render-core';
import type { Vec2 } from '../core/combat';
import { COMBAT_UK } from './i18n/uk/combat';

// --- Тумблер: localStorage ПОЗА сейвом (ADR-0073 п.3; патерн audio.ts) ---

export const AMBIENT_KEY = 'rubezh.settings.ambient'; // '1' — увімк, '0' — вимк

export interface AmbientStore {
  read(): string | null;
  write(v: '1' | '0'): void;
}

const browserStore: AmbientStore = {
  read: () => localStorage.getItem(AMBIENT_KEY),
  write: (v) => localStorage.setItem(AMBIENT_KEY, v),
};

// --- Бюджет ADR-0073 п.4: частота і ліміт ефектів ---

export const AMBIENT_FPS_MAX = 10; // частота ambient-шару, кадрів/с
export const AMBIENT_FRAME_MS = Math.ceil(1000 / AMBIENT_FPS_MAX); // ≥ 100 мс між репейнтами
export const AMBIENT_MAX_EFFECTS = 4; // ліміт одночасних ефектів (стала шару відображення)
export const AMBIENT_HP_FRACTION = 0.35; // hp-glow: підсвічування нижче цієї частки HP

// --- Чисті функції прогресу (детерміновані, без RNG — ADR-0003) ---
// t — wall-clock (performance.now); періоди — константи ефектів; нормування
// фази тримає функцію сталою на одному періоді (той самий t = той самий кадр).

const WALL_PULSE_MS = 4000; // wall-pulse: повільна пульсація кантів стін
const HP_GLOW_MS = 1000; // hp-glow: подих підсвічування бейджів
const SWEEP_MS = 6000; // radar-sweep: повний оберт сектора
export const BREATH_MS = 2400; // breath: вдих-видих (Т.132)

// Фаза у межах періоду (негативний wall-clock не ламає прогрес).
function phase(t: number, period: number): number {
  return ((t % period) + period) % period;
}

// wall-pulse: альфа ціанового канту — повільна синусоїда 0.10..0.24
// (легкий подих, не деренчання — «жива» картинка без шуму).
export function wallPulseAlpha(t: number): number {
  return 0.1 + 0.14 * (0.5 + 0.5 * Math.sin((2 * Math.PI * phase(t, WALL_PULSE_MS)) / WALL_PULSE_MS));
}

// hp-glow: альфа підсвічування бейджа — пульс 0.25..0.55 (помітніший за
// стіни: стан юніта — інформація, не декор).
export function hpGlowAlpha(t: number): number {
  return 0.25 + 0.3 * (0.5 + 0.5 * Math.sin((2 * Math.PI * phase(t, HP_GLOW_MS)) / HP_GLOW_MS));
}

// breath (Т.132): 0..1 — синусоїда BREATH_MS; фаза зсунута за клітинкою, щоб загін
// не «дихав» в унісон (детерміновано від позиції, без RNG).
export function breathAmount(t: number, at: Vec2): number {
  const shift = (at.x * 700 + at.y * 300) % BREATH_MS;
  return 0.5 + 0.5 * Math.sin((2 * Math.PI * phase(t + shift, BREATH_MS)) / BREATH_MS);
}

// radar-sweep: кут сектора розгортки — безперервний повний оберт (розвиток
// подієвого gscan П14.5, який видно лише між сканами на тік).
export function radarSweepAngle(t: number): number {
  return -Math.PI / 2 + (2 * Math.PI * phase(t, SWEEP_MS)) / SWEEP_MS;
}

// --- Малювальники ефектів: фіксований перелік П14.8 (ADR-0073 п.5) ---
// Чисті функції: ctx і сцена інжектуються, t — від викликача (facade) —
// у тестах мок-контекст записує потік викликів (детермінізм від t).
// Ліміти: не більше AMBIENT_MAX_EFFECTS одночасних ефектів на кадр
// (стіни — один ефект, розгортка — один, вогник/бейдж — по одному на ціль);
// порядок детермінований (стіни/розгортка перші, далі цілі в порядку сцени).
// Усі примітиви — у межах клітинок (урок П6.6); туман вирішує викликач:
// у сцену потрапляють лише намальовані юніти (battle.ts пропускає
// невидимих прибульців — ADR-0006), рельєф стін туман показує і так.

// Юніт бою з погляду ambient-шару: відображувана клітинка і HP (туман
// враховано на боці викликача; окремих знань про стан гри модуль не має).
export interface AmbientUnitView {
  at: Vec2;
  hp: number;
  maxHp: number;
}

// п27.6 (ADR-0225): атмосфера поля бою за районом; п28.6 (ADR-0233; рішення власника «Погода місії різна»): погода бою —
// за сідом місії (ясно, туман, дощ, злива), район задає лише ваги; іскри й пара «Промзони» та неон «Шпилів» — риси району
// поверх погоди. Штурм бази, Брама й «Серце Розриву» (без району) — без погоди й рис, як на `main`.
export type Sky = 'clear' | 'fog' | 'rain' | 'downpour';
export type DistrictFeature = 'sparks' | 'neon';
export const SKIES: readonly Sky[] = ['clear', 'fog', 'rain', 'downpour'];
/** п29.6 (ADR-0240; рішення власника «Так, рядком», кандидат 272 (в)): назва погоди в брифінгу. */
// п55.4б (Т.538): стала — українські назви для тестів; на екрані — словник `combat` (`sky.<id>`)
export const SKY_NAMES: Readonly<Record<Sky, string>> = {
  clear: COMBAT_UK['sky.clear'],
  fog: COMBAT_UK['sky.fog'],
  rain: COMBAT_UK['sky.rain'],
  downpour: COMBAT_UK['sky.downpour'],
};
/** Ваги погоди за районом, у відсотках у порядку SKIES (рішення власника 1 ADR-0233). */
export const SKY_WEIGHTS: Record<RegionId, readonly [number, number, number, number]> = {
  west: [30, 30, 30, 10], // Порт: морський туман і дощ над водою
  north: [50, 20, 20, 10], // Шпилі: ясніші — над смогом
  east: [35, 30, 25, 10], // Промзона: смог цехів
  south: [15, 25, 35, 25], // Нетрі: дощовіші
};

/** Погода місії: хеш рядка брифінгу (зонд чи інцидент і хвилина старту) у шарі відображення — `geo.rng` і RNG бою
 *  не викликаються (ядро байт-у-байт); той самий сід — та сама погода. Старші біти FNV-1a (урок п28.5). */
export function missionSky(briefing: { readonly probeId: string; readonly minute: number; readonly region?: RegionId }): Sky | undefined {
  if (briefing.region === undefined) return undefined;
  const roll = (textSeed('sky:' + briefing.probeId + ':' + briefing.minute) >>> 16) % 100;
  const w = SKY_WEIGHTS[briefing.region];
  let acc = 0;
  for (let i = 0; i < SKIES.length - 1; i++) {
    acc += w[i];
    if (roll < acc) return SKIES[i];
  }
  return SKIES[SKIES.length - 1]; // ваги — сто відсотків: решта — злива
}

/** Риса району поверх погоди: «Промзона» — іскри й пара, «Шпилі» — мерехтіння неону; Порт і Нетрі — без рис. */
export function districtFeature(region: RegionId | undefined): DistrictFeature | undefined {
  if (region === 'east') return 'sparks';
  if (region === 'north') return 'neon';
  return undefined;
}

// Сцена бою: клітинки (стіни — blocked) і намальовані юніти.
export interface AmbientBattleScene {
  cell: number; // BCELL
  cw: number;
  ch: number;
  cells: readonly TerrainCell[];
  units: readonly AmbientUnitView[];
  sky?: Sky; // п28.6: погода місії; без поля — без погоди
  feature?: DistrictFeature; // п28.6: риса району поверх погоди
  day?: number; // #1207: сила дня поля 0..1 — удень неон стін гасне, як трубки підлоги й вивіски (ADR-0344)
}

// --- п27.6 (ADR-0225): погода. Частинка №i — чиста функція від (i, t); без RNG (ADR-0003) ---

export const RAIN_DROPS = 110; // крапель на кадр: дощ (п28.6 — у будь-якому районі)
export const DOWNPOUR_DROPS = 170; // злива
const RAIN_LEN = 14; // px — довжина краплі
export const WEATHER_EMITTERS = 12; // джерел іскор чи вогнів неону на кадрі (бюджет)
// Стіна-джерело — за хешем клітинки (набір мапи сталий): неон — дві третини стін (у «Шпилях» колон 11–14),
// іскри — кожна п'ята (у «Промзоні» стін 46–60) і всі бочки
const isEmitterWall = (c: TerrainCell, w: DistrictFeature): boolean =>
  w === 'neon' ? cellHash(c.x, c.y) % 3 !== 0 : cellHash(c.x, c.y) % 5 === 0;

/** Крапля №i на кадрі t: відрізок у межах канви (падає з нахилом, циклічно по висоті). */
export function rainDrop(i: number, t: number, cw: number, ch: number): { x1: number; y1: number; x2: number; y2: number } {
  const h = cellHash(i, 7);
  const v = 0.45 + ((h >>> 8) % 40) / 100; // px/мс
  const span = ch + RAIN_LEN * 2;
  const y = ((((h >>> 4) % 997) / 997) * span + t * v) % span;
  const x0 = ((h % 1009) / 1009) * (cw + ch * 0.25);
  const x = x0 - y * 0.25; // нахил вітру
  const y1 = y - RAIN_LEN * 2;
  return { x1: x, y1, x2: x - RAIN_LEN * 0.25, y2: y1 + RAIN_LEN };
}

/** Джерела іскор чи неону — сталий набір мапи (аудит PR #595: не перескакують, коли відкривається туман): стіни за
 *  хешем клітинки, для іскор — і всі бочки; малюються лише видимі, бочки першими, до WEATHER_EMITTERS. */
export function weatherEmitters(cells: readonly TerrainCell[], w: DistrictFeature): TerrainCell[] {
  const barrel = (c: TerrainCell): boolean => w === 'sparks' && c.feature === 'barrel';
  const pick = cells.filter((c) => c.visible && (barrel(c) || (c.blocked && isEmitterWall(c, w))));
  return [...pick].sort((a, b) => (barrel(a) ? 0 : 1) - (barrel(b) ? 0 : 1)).slice(0, WEATHER_EMITTERS);
}

const SPARK_MS = 1600; // період іскор джерела
const SPARK_BURST = 800; // мс — політ іскор на початку періоду
const SPARKS = 10;
const STEAM_MS = 2600;
const NEON_MS = 3200;

/** Неон джерела: яскравість 0..1 — повільний пульс з короткими провалами «мерехтіння» (за хешем клітинки). */
export function neonLevel(c: Pick<TerrainCell, 'x' | 'y'>, t: number): number {
  const h = cellHash(c.x, c.y);
  const p = phase(t + (h % NEON_MS), NEON_MS);
  const flick = (h >>> 5) % 4; // у якому вікні періоду провали
  const inGap = (p > 400 + flick * 600 && p < 470 + flick * 600) || (p > 560 + flick * 600 && p < 600 + flick * 600);
  if (inGap) return 0.15;
  return 0.75 + 0.25 * Math.sin((2 * Math.PI * p) / NEON_MS);
}

// п28.6: туман — пасма, що повільно пливуть упоперек поля (чисті функції від t і номера пасма), поверх легкого серпанку
export const FOG_BANDS = 7;
const FOG_MS = 60000; // мс — пасмо перетинає поле
/** Пасмо туману №i на кадрі t: центр і півосі еліпса (пливе зліва направо, циклічно). */
export function fogBand(i: number, t: number, cw: number, ch: number): { x: number; y: number; rx: number; ry: number } {
  const h = cellHash(i, 11);
  const rx = cw * (0.28 + ((h >>> 3) % 20) / 100);
  const span = cw + rx * 2;
  const v = span / (FOG_MS * (0.8 + ((h >>> 9) % 40) / 100));
  const x = ((((h % 997) / 997) * span + t * v) % span) - rx;
  const y = ((i + 0.5) / FOG_BANDS) * ch + (((h >>> 13) % 30) - 15) * (ch / 400);
  return { x, y, rx, ry: ch * (0.07 + ((h >>> 17) % 5) / 100) };
}

function paintSky(ctx: CanvasRenderingContext2D, s: AmbientBattleScene, w: Sky, t: number): void {
  if (w === 'rain' || w === 'downpour') {
    const n = w === 'rain' ? RAIN_DROPS : DOWNPOUR_DROPS;
    ctx.strokeStyle = w === 'rain' ? 'rgba(185,215,255,0.42)' : 'rgba(165,195,245,0.48)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const d = rainDrop(i, t, s.cw, s.ch);
      ctx.moveTo(d.x1, d.y1);
      ctx.lineTo(d.x2, d.y2);
    }
    ctx.stroke();
    ctx.lineWidth = 1;
    return;
  }
  if (w !== 'fog') return; // ясно — без частинок
  // туман погоди — лише на видимих клітинках (аудит PR #607): туман війни, межа зору й темрява «Нетрів» — як без погоди
  const seen = s.cells.filter((c) => c.visible);
  if (seen.length === 0) return;
  ctx.save();
  ctx.beginPath();
  for (const c of seen) ctx.rect(c.x * s.cell, c.y * s.cell, s.cell, s.cell);
  ctx.clip();
  ctx.fillStyle = 'rgba(196,200,206,0.10)'; // серпанок майже без відтінку
  ctx.fillRect(0, 0, s.cw, s.ch);
  for (let i = 0; i < FOG_BANDS; i++) {
    const b = fogBand(i, t, s.cw, s.ch);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(1, b.ry / b.rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, b.rx);
    g.addColorStop(0, 'rgba(200,204,210,0.22)');
    g.addColorStop(1, 'rgba(200,204,210,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, b.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function paintFeature(ctx: CanvasRenderingContext2D, s: AmbientBattleScene, w: DistrictFeature, t: number): void {
  const em = weatherEmitters(s.cells, w);
  if (w === 'neon') {
    const night = 1 - Math.min(1, Math.max(0, s.day ?? 0));
    if (night <= 0) return;
    const colors = ['255,46,136', '0,229,255'];
    for (const c of em) {
      const k = neonLevel(c, t) * night;
      const col = colors[cellHash(c.x, c.y) % 2];
      ctx.fillStyle = 'rgba(' + col + ',' + (0.22 * k).toFixed(3) + ')';
      ctx.fillRect(c.x * s.cell - 4, c.y * s.cell - 4, s.cell + 8, s.cell + 8); // відсвіт на підлозі довкола
      ctx.shadowColor = 'rgba(' + col + ',1)';
      ctx.shadowBlur = 10 * k;
      ctx.strokeStyle = 'rgba(' + col + ',' + (0.95 * k).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.strokeRect(c.x * s.cell + 4, c.y * s.cell + 4, s.cell - 8, s.cell - 8); // контур вивіски на стіні
      ctx.shadowBlur = 0;
    }
    ctx.lineWidth = 1;
    return;
  }
  // іскри й пара: іскри сиплються з краю джерела дугою, пара — кільця, що здіймаються й тануть
  for (const c of em) {
    const h = cellHash(c.x, c.y);
    const cx = c.x * s.cell + s.cell / 2;
    const top = c.y * s.cell + s.cell * 0.2;
    const p = phase(t + (h % SPARK_MS), SPARK_MS);
    if (p < SPARK_BURST) {
      const k = p / SPARK_BURST;
      for (let i = 0; i < SPARKS; i++) {
        const dir = ((cellHash(h, i) % 200) - 100) / 100; // −1..1
        const x = cx + dir * s.cell * 1.1 * k;
        const y = top - s.cell * 0.6 * k + s.cell * 1.6 * k * k; // дуга: вгору й униз
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,176,64,' + (1 - k).toFixed(3) + ')' : 'rgba(255,230,140,' + (1 - k).toFixed(3) + ')';
        ctx.fillRect(Math.round(x), Math.round(y), 3, 3);
      }
    }
    const q = phase(t + (h % STEAM_MS) * 3, STEAM_MS) / STEAM_MS;
    ctx.fillStyle = 'rgba(220,230,240,' + (0.38 * (1 - q)).toFixed(3) + ')';
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      ctx.arc(cx + (k - 0.5) * s.cell * 0.3, top - s.cell * (0.4 + 0.3 * k) * q, 4 + s.cell * 0.3 * q, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.lineWidth = 1;
}

// Сцена геосцени: клітинка бази (центр розгортки). Терен — цілісна
// картина світу (кандидат А «нічний супутник»): ambient-шар про розклад
// не знає — вогні міст намальовані на самій карті.
// scanActive (фікс фідбеку валідації): подієвий скан-радар П14.5 грає —
// ambient-розгортку не малюємо (один сектор на кадр, без «другого радара»
// на тік/добу; між сканами сектор спокою знову видно).
export interface AmbientGeoScene {
  cell: number; // GCELL
  cw: number;
  ch: number;
  base: Vec2;
  scanActive?: boolean;
  range?: number; // п18.5 (ADR-0157): радіус радара в клітинках (radarRange; без поля — RADAR_RANGE)
  gate?: Vec2; // п18.5: клітинка відкритої Брами Розриву — пульс порталу
}

// Бій: wall-pulse (кванти стін) + hp-glow (бейджі поранених).
export function paintBattleAmbient(ctx: CanvasRenderingContext2D, s: AmbientBattleScene, t: number): void {
  let fx = 0; // лічильник одночасних ефектів (бюджет ADR-0073 п.4)
  if (s.cells.some((c) => c.blocked) && fx < AMBIENT_MAX_EFFECTS) {
    fx++; // wall-pulse — один ефект на всі стіни (пульс ціанового канту; п31.2 — колір теми)
    ctx.strokeStyle = 'rgba(' + canvasPalette().wallPulse + ',' + wallPulseAlpha(t).toFixed(3) + ')';
    ctx.lineWidth = 1;
    // Т.146 (ADR-0127): обвідка маси стін, а не кожної клітинки — на стику сусідніх стін
    // лінії немає; лінія 1 px усередині краю (зсув 0,5), увігнутий кут — подовження 1 px
    const walls = new Set(s.cells.filter((c) => c.blocked).map((c) => c.x + ',' + c.y));
    ctx.beginPath();
    for (const e of zoneOutlineSegments(walls)) {
      ctx.moveTo(e.x1 * s.cell + e.nx / 2, e.y1 * s.cell + e.ny / 2 - e.e1 / 2);
      ctx.lineTo(e.x2 * s.cell + e.nx / 2, e.y2 * s.cell + e.ny / 2 + e.e2 / 2);
    }
    ctx.stroke();
  }
  // п27.6 (ADR-0225): погода району — декор поза бюджетом інформаційних ефектів (аудит PR #595: інакше гасла б
  // підсвітка пораненого); власний бюджет — число крапель і WEATHER_EMITTERS
  // п28.6 (ADR-0233): погода місії, над нею — риса району (іскри видно й крізь дощ)
  if (s.sky !== undefined) paintSky(ctx, s, s.sky, t);
  if (s.feature !== undefined) paintFeature(ctx, s, s.feature, t);
  if (fx >= AMBIENT_MAX_EFFECTS) return;
  const glow = 'rgba(255,92,122,' + hpGlowAlpha(t).toFixed(3) + ')';
  for (const u of s.units) {
    if (fx >= AMBIENT_MAX_EFFECTS) break;
    if (u.maxHp <= 0 || u.hp / u.maxHp >= AMBIENT_HP_FRACTION) continue; // лише низький HP
    fx++; // hp-glow — по одному на пораненого юніта
    // геометрія бейджа — константи ядра render-core (HP_BAR_*): підсвічування смуги HP
    ctx.fillStyle = glow;
    ctx.fillRect(u.at.x * s.cell + (s.cell - HP_BAR_W) / 2, u.at.y * s.cell + s.cell / 2 + HP_BAR_Y, HP_BAR_W, HP_BAR_H);
  }
}

const NODE_GLOW_MS = 2400; // п59.4: період сяйва вузла «Рубіж» (як «дихання» району)
// Прозорість сяйва вузла: 0,25 … 0,65 за синусом періоду (без RNG)
export function nodeGlowAlpha(t: number): number {
  return 0.45 - 0.2 * Math.cos((phase(t, NODE_GLOW_MS) / NODE_GLOW_MS) * Math.PI * 2);
}
// п59.4 (ADR-0314 п. 7, 13): сяйво вузла «Рубіж» — кільце, що м'яко дихає (тапом — картина бази). Один ефект; рендер
// кличе його замість пульсу Брами, коли тієї немає: з розгорткою, вогнями й «диханням» районів — не більше
// AMBIENT_MAX_EFFECTS (дозвіл ADR-0073)
export function paintNodeGlowAmbient(ctx: CanvasRenderingContext2D, cell: number, at: Vec2, t: number): void {
  const col = canvasPalette().sweepEdge;
  ctx.globalAlpha = nodeGlowAlpha(t);
  ctx.strokeStyle = col;
  ctx.shadowColor = col;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(at.x * cell + cell / 2, at.y * cell + cell / 2, cell * 0.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}
// Геосцена: radar-sweep (розгортка у стані спокою; city-flicker вимкнено —
// вогні міст намальовані на картині геосцени; з п21.2 — мегаполіс, ADR-0176).
export function paintGeoAmbient(ctx: CanvasRenderingContext2D, s: AmbientGeoScene, t: number): void {
  let fx = 0; // лічильник одночасних ефектів (бюджет ADR-0073 п.4)
  const cx = s.base.x * s.cell + s.cell / 2;
  const cy = s.base.y * s.cell + s.cell / 2;
  // Фікс фідбеку валідації («сектор знизу обрізається»): зона сенсорної сітки
  // (RADAR_RANGE 4 від бази в центрі світу 16×8) виходить за нижню межу
  // світу — розгортка на повний радіус зоны різко обрізалась краєм канви і
  // промінь «зникав» на нижній дузі оберту. Радіус вписано у канву: коло
  // розгортки завжди повністю видиме, обертання без розривів. Суто
  // відображення (ADR-0073): зона виявлення у ядрі не змінюється; подієвий
  // gscan (короткий, 1200 мс) лишається на повному радіусі — там обріз
  // непомітний, а ambient-сектор обертається безперервно.
  // п18.5 (ADR-0157): радар 6 після «Пеленгу брами» — зона ширшає лише по горизонталі (світ 9 рядків),
  // тож розгортка — еліпс у межах канви: rx і ry вписані окремо; для радара 4 rx = ry (те саме коло).
  // Радар 4 — коло, як до п18.5 (байт-у-байт); ширший — горизонтальна піввісь до свого радіуса.
  const range = s.range ?? RADAR_RANGE;
  const maxR = Math.max(1, Math.min((RADAR_RANGE + 0.5) * s.cell, cx, cy, s.cw - cx, s.ch - cy));
  const rx = range > RADAR_RANGE ? Math.max(maxR, Math.min((range + 0.5) * s.cell, cx, s.cw - cx)) : maxR;
  const sx = rx / maxR; // розтяг по горизонталі (1 — коло)
  if (!s.scanActive && fx < AMBIENT_MAX_EFFECTS) {
    fx++; // radar-sweep — безперервна розгортка (розвиток подієвого gscan)
    const ang = radarSweepAngle(t);
    ctx.strokeStyle = canvasPalette().sweepEdge; // передній край — приглушений ціан «Рубіжу» (п31.2 — колір теми)
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * maxR * sx, cy + Math.sin(ang) * maxR);
    ctx.stroke();
    ctx.fillStyle = canvasPalette().sweepTrail; // слід сектора за променем (глибина розгортки)
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    if (sx === 1) ctx.arc(cx, cy, maxR, ang - Math.PI / 6, ang);
    else ctx.ellipse(cx, cy, rx, maxR, 0, ang - Math.PI / 6, ang);
    ctx.closePath();
    ctx.fill();
  }
  // п18.5 (ADR-0157): пульс Брами Розриву — кільце, що розходиться за 2 с (без RNG; лише під «Анімацією»)
  if (s.gate !== undefined && fx < AMBIENT_MAX_EFFECTS) {
    fx++;
    const k = (t % 2000) / 2000;
    ctx.strokeStyle = 'rgba(196,92,255,' + (0.6 * (1 - k)).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.gate.x * s.cell + s.cell / 2, s.gate.y * s.cell + s.cell / 2, s.cell * (0.3 + 0.35 * k), 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  if (fx >= AMBIENT_MAX_EFFECTS) return;
  // city-flicker вимкнено (кандидат А «нічний супутник»): вогні міст
  // намальовані на самій карті — рендер-хеш дублював би їх не на своїх місцях
}

// п42.5 (Т.421, ADR-0281 — «Анімації Gemini»): шари під значками геосцени — вогні нічного міста (кадри
// Gemini тієї самої картини, що плавно проступають) і «дихання» межі району з довірою нижче за 70.
// Вогні — поверх картини (удень гаснуть: рівень × (1 − сила дня)); межа — над пунктиром
// районів. Обидва — по одному ефекту: разом з розгорткою радара й пульсом Брами (paintGeoAmbient) — 4 ефекти
// = AMBIENT_MAX_EFFECTS; окремого лічильника в цих малювальників немає (кожен — рівно один ефект).
export const GEO_LIGHTS_PERIODS_MS = [14000, 9000, 11000] as const; // різні періоди — візерунок не повторюється щоциклу
export const REGION_BREATH_MS = 2400; // період «дихання» межі району
export const REGION_BREATH_TRUST = 70; // межа дихає, коли довіра нижча (як «жовта» довіра trustColor)

// Рівні трьох кадрів світла 0..1: кадр усього міста повільно проступає й гасне до 0,2, два набори вікон —
// у протифазі з іншими періодами (одні вікна гаснуть, інші запалюються).
export function geoLightsLevels(t: number): [number, number, number] {
  const [p0, p1, p2] = GEO_LIGHTS_PERIODS_MS;
  const w = (p: number, ph: number): number => 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / p + ph);
  return [0.2 + 0.8 * w(p0, 0), w(p1, 0), w(p2, Math.PI)];
}

// Непрозорість межі, що «дихає»: 0,2…0,75.
export function regionBreathAlpha(t: number): number {
  return 0.2 + 0.55 * (0.5 + 0.5 * Math.sin((2 * Math.PI * t) / REGION_BREATH_MS));
}

export interface AmbientGeoLights {
  cw: number;
  ch: number;
  day: number; // сила дня 0..1 (dayLevel): удень вогні гаснуть
}

export interface AmbientRegionEdge {
  x0: number; // прямокутник району в клітинках (regionRect)
  y0: number;
  x1: number;
  y1: number;
  color: string; // колір довіри (trustColor)
}

export function paintGeoLightsAmbient(ctx: CanvasRenderingContext2D, s: AmbientGeoLights, t: number): void {
  const k = 1 - Math.min(1, Math.max(0, s.day));
  if (k <= 0) return;
  drawGeoLights(
    ctx,
    s.cw,
    s.ch,
    geoLightsLevels(t).map((a) => a * k)
  );
}

export function paintRegionBreathAmbient(
  ctx: CanvasRenderingContext2D,
  cell: number,
  edges: readonly AmbientRegionEdge[],
  t: number
): void {
  if (edges.length === 0) return;
  ctx.save();
  ctx.globalAlpha = regionBreathAlpha(t);
  ctx.lineWidth = 2;
  for (const e of edges) {
    ctx.strokeStyle = e.color;
    // 2 px усередині межі — не перекриває пунктир сусіда
    ctx.strokeRect(e.x0 * cell + 2, e.y0 * cell + 2, (e.x1 - e.x0 + 1) * cell - 4, (e.y1 - e.y0 + 1) * cell - 4);
  }
  ctx.restore();
}

// --- Рушій ambient-шару: гейти + тротлер + тумблер (ADR-0073 п.2–4) ---

export interface AmbientDeps {
  hasRaf(): boolean; // typeof-гейт (патерн hasRaf у main.ts): jsdom/стаб П6.16 — 0 кадрів
  schedule(cb: (now: number) => void): unknown; // браузер: requestAnimationFrame
  cancel(h: unknown): void; // браузер: cancelAnimationFrame
  now(): number; // wall-clock ефектів (браузер: performance.now)
  visible(): boolean; // гейт видимості: document.visibilityState === 'visible'
  active(): boolean; // Т.58: партія на екрані; на стартовому екрані цикл не стартує (вкладка з фону, тумблер)
  repaint(): void; // перемальовка активної сцени (бій або геосцена) — вирішує викликач
  store?: AmbientStore; // тумблер: сховище поза сейвом (дефолт — localStorage)
  // Т.143 (ADR-0124, рішення власника): системне «менше руху» (prefers-reduced-motion: reduce) —
  // гейт, як вимкнений тумблер: 0 кадрів циклу і 0 ефектів; тумблер і його персист не змінюються.
  // Немає — «менше руху» не ввімкнено (тести без медіазапиту, jsdom).
  reducedMotion?(): boolean;
}

export interface Ambient {
  enabled(): boolean;
  toggle(): boolean; // новий стан; персист + старт/стоп циклу без перезапуску
  start(): void; // партія активна: запустити цикл (гейти всередині; повторний виклик — no-op)
  pause(): void; // документ у фоні: зупинити планування (0 перерисовок)
  resume(): void; // документ знову видимий: поновити цикл, якщо увімкнено
  // Малювальники ефектів поверх чинного кадру (викликає рендер сцени):
  // гейти тумблера, «менше руху» (ADR-0124) і typeof-rAF усередині — jsdom (стаб П6.16) — 0 викликів.
  paintBattle(ctx: CanvasRenderingContext2D, scene: AmbientBattleScene): void;
  paintGeo(ctx: CanvasRenderingContext2D, scene: AmbientGeoScene): void;
  // п42.5 (Т.421): вогні міста під значками і межі районів, що «дихають» (ті самі гейти)
  paintGeoLights(ctx: CanvasRenderingContext2D, scene: AmbientGeoLights): void;
  paintRegionBreath(ctx: CanvasRenderingContext2D, cell: number, edges: readonly AmbientRegionEdge[]): void;
  paintNodeGlow(ctx: CanvasRenderingContext2D, cell: number, at: Vec2): void; // п59.4: сяйво вузла «Рубіж» (ті самі гейти)
  breath(at: Vec2): number; // Т.132: дихання бійця 0..1; вимкнено, «менше руху» (ADR-0124) чи jsdom — 0
  // Т.143 (ADR-0124): «менше руху» змінилось — увімкнулось: зупинити цикл; вимкнулось: поновити
  // (ті самі гейти, що й старт). Перемальовку сцени без ефектів робить викликач.
  motionChanged(): void;
}

export function createAmbient(deps: AmbientDeps): Ambient {
  const store = deps.store ?? browserStore;
  // Помилки сховища — тихо (контракт audio.ts): читання → дефолт, запис — мовчки.
  const readState = (): string | null => {
    try {
      return store.read();
    } catch {
      return null;
    }
  };
  const writeState = (v: '1' | '0'): void => {
    try {
      store.write(v);
    } catch {
      /* тихо: у сесії тумблер працює, персист пропущено */
    }
  };
  let on = readState() !== '0'; // дефолт — увімкнено (ADR-0073 п.3)
  // Т.143 (ADR-0124): ефекти грають, лише коли тумблер увімкнено і «менше руху» не ввімкнено
  const live = (): boolean => on && !(deps.reducedMotion?.() ?? false);
  let handle: unknown = null; // активний rAF-хендл (null — цикл не планується)
  let lastFrame = -AMBIENT_FRAME_MS; // тротлер: час останнього репейнта

  // Кадр циклу: гейти спочатку (вимкнено/фоновий документ — цикл зупиняється,
  // 0 перерисовок — ADR-0029 як базовий режим), потім тротлер ≥ 100 мс.
  const frame = (now: number): void => {
    if (!live() || !deps.visible()) {
      handle = null; // далі не плануємо; pause/resume або тумблер розбудять
      return;
    }
    if (now - lastFrame >= AMBIENT_FRAME_MS) {
      lastFrame = now;
      deps.repaint();
    }
    handle = deps.schedule(frame);
  };

  function start(): void {
    if (handle !== null || !live() || !deps.hasRaf() || !deps.visible() || !deps.active()) return;
    lastFrame = -AMBIENT_FRAME_MS; // перший кадр — одразу; далі тротлер тримає інтервал
    handle = deps.schedule(frame);
  }

  function pause(): void {
    if (handle === null) return;
    deps.cancel(handle);
    handle = null;
  }

  return {
    enabled: () => on,
    toggle: () => {
      on = !on;
      writeState(on ? '1' : '0');
      if (on) start();
      else pause(); // вимкнено — 0 перерисовок (ADR-0029)
      return on;
    },
    start,
    pause,
    resume: start, // видимість повернулася — ті самі гейти, що й старт
    // Гейти малювальників: вимкнений тумблер, «менше руху» (ADR-0124) або середовище без rAF (jsdom,
    // стаб П6.16) — 0 Canvas-викликів; подієві кадри у браузері малюють
    // ambient тим самим t (без мерехтіння між циклами кадрів).
    paintBattle: (ctx, scene) => {
      if (!live() || !deps.hasRaf()) return;
      paintBattleAmbient(ctx, scene, deps.now());
    },
    paintGeo: (ctx, scene) => {
      if (!live() || !deps.hasRaf()) return;
      paintGeoAmbient(ctx, scene, deps.now());
    },
    paintGeoLights: (ctx, scene) => {
      if (!live() || !deps.hasRaf()) return;
      paintGeoLightsAmbient(ctx, scene, deps.now());
    },
    paintRegionBreath: (ctx, cell, edges) => {
      if (!live() || !deps.hasRaf()) return;
      paintRegionBreathAmbient(ctx, cell, edges, deps.now());
    },
    paintNodeGlow: (ctx, cell, at) => {
      if (!live() || !deps.hasRaf()) return;
      paintNodeGlowAmbient(ctx, cell, at, deps.now());
    },
    breath: (at) => (live() && deps.hasRaf() ? breathAmount(deps.now(), at) : 0),
    motionChanged: () => {
      if (live()) start();
      else pause();
    },
  };
}
