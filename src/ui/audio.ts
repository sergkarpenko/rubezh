// П11.7 (ADR-0059): звуковий шар — WebAudio синтезом кодом: без аудіофайлів і
// залежностей (ADR-0012), суто відображення (ADR-0003): модуль не чіпає стан
// гри. Рецепти — детерміновані константи, шум — буфер з фіксованим LCG (жодного
// Math.random). AudioContext створюється ліниво при першому виклику звуку
// (autoplay policy: перший звук іде з жесту користувача — кліку); typeof-гейт
// як hasRaf (main.ts): jsdom (ADR-0013) і старі браузери без WebAudio — no-op
// без винятків (ADR-0063: headless-смок — нуль pageerror).

import { itemAt } from '../core/lookup';
import type { GameEvent, ShotMode, Unit } from '../core/combat';
import type { GeoEvent } from '../core/geo';
import { SFX_BEFORE_CAUSE, SHELL_MS, type Anim } from '../core/render-core';
import type { ResearchEvent } from '../core/research';
import { MACHINE_GUN, SHOTGUN, SNIPER_RIFLE } from '../core/weapons';

// Набір звуків (ADR-0059): постріли трьох режимів (різні сигнатури), влучання,
// смерть, рух (крок), виявлення НЛО, результат місії (перемога/поразка), клік UI.
// п27.6 (ADR-0225): зброя «Кузні», граната, бочка, турель; вороги за типом і поява з розриву; дії ролей і
// витратники; місто й база (будівництво, протокол, інцидент, сюжетна картка, виліт перехоплювача).
export type SoundName =
  | 'click'
  | 'move'
  | 'shot-snap'
  | 'shot-aimed'
  | 'shot-auto'
  | 'hit'
  | 'death'
  | 'detect'
  | 'win'
  | 'lose'
  | 'evac'
  | 'shot-shotgun'
  | 'shot-sniper'
  | 'shot-mg'
  | 'turret'
  | 'grenade'
  | 'barrel'
  | 'claws'
  | 'golem'
  | 'eye'
  | 'demon'
  | 'rift'
  | 'field-aid'
  | 'dash'
  | 'precise'
  | 'stim'
  | 'shield'
  | 'built'
  | 'protocol'
  | 'incident'
  | 'story'
  | 'launch'
  // п29.10 (ADR-0244): «Грім», «Гейзер», шашка, глушник; 280 (а): трутень, привид, «Оберіг» заклинача
  | 'shell'
  | 'fuse' // п50.2: вибух «Диверсії» — колишній звук снаряда (пуск «Грому» став гучнішим лише в «Громі», ADR-0290)
  | 'jet'
  | 'smoke'
  | 'jam'
  | 'drone'
  | 'ghost'
  | 'ward'
  | 'skylark' // ADR-0366 п. 18: запуск і зникнення «Жайвора»
  | 'skylark-end'
  | 'skylark-down' // ADR-0379 п. 20: «Жайвора» збито
  | 'sight' // і Погляд Розриву розкрився; його кінець — 'trap-off'
  | 'mole' // ADR-0368 п. 41: пуск «Крота»; «Пастку Розриву» помічено чи знято
  | 'trap'
  | 'trap-off';

// п27.6: перелік усіх звуків прив'язано до типу — нова назва без рецепта в переліку не компілюється (аудит PR #595);
// Т.503 (п53.2): значення — функція рецепта (base — playRecipeBase, p27 — playRecipe27, p29 — playRecipe29).
type SoundGroup = 'base' | 'p27' | 'p29';
const SOUND_GROUP = {
  click: 'base',
  move: 'base',
  'shot-snap': 'base',
  'shot-aimed': 'base',
  'shot-auto': 'base',
  hit: 'base',
  death: 'base',
  detect: 'base',
  win: 'base',
  lose: 'base',
  evac: 'base',
  'shot-shotgun': 'p27',
  'shot-sniper': 'p27',
  'shot-mg': 'p27',
  turret: 'p27',
  grenade: 'p27',
  barrel: 'p27',
  claws: 'p27',
  golem: 'p27',
  eye: 'p27',
  demon: 'p27',
  rift: 'p27',
  'field-aid': 'p27',
  dash: 'p27',
  precise: 'p27',
  stim: 'p27',
  shield: 'p27',
  shell: 'p29',
  fuse: 'p29',
  jet: 'p29',
  smoke: 'p29',
  jam: 'p29',
  drone: 'p29',
  ghost: 'p29',
  ward: 'p29',
  skylark: 'p29',
  'skylark-end': 'p29',
  'skylark-down': 'p29',
  sight: 'p29',
  mole: 'p29',
  trap: 'p29',
  'trap-off': 'p29',
  built: 'p27',
  protocol: 'p27',
  incident: 'p27',
  story: 'p27',
  launch: 'p27',
} as const satisfies Record<SoundName, SoundGroup>;
// Т.503 (п53.2): звуки групи — тип з того самого переліку, тож switch кожної групи вичерпний без default
// (лінт switch-exhaustiveness-check): нова назва без рецепта в своїй функції не проходить лінт.
type SoundOf<G extends SoundGroup> = { [K in SoundName]: (typeof SOUND_GROUP)[K] extends G ? K : never }[SoundName];
function inGroup<G extends SoundGroup>(name: SoundName, g: G): name is SoundOf<G> {
  return SOUND_GROUP[name] === g;
}
/** п27.6: усі звуки — для сторінки прослуховування і тестів (порядок — як у типі). */
export const SOUND_NAMES: readonly SoundName[] = Object.keys(SOUND_GROUP) as SoundName[];

// --- Мінімальні структурні інтерфейси WebAudio (для моків у тестах) ---

export interface SoundParam {
  value: number;
  setValueAtTime(v: number, t: number): void;
  exponentialRampToValueAtTime(v: number, t: number): void;
}

export interface SoundNode {
  connect(dest: unknown): unknown;
}

export interface SoundOsc extends SoundNode {
  type: string;
  frequency: SoundParam;
  start(t: number): void;
  stop(t: number): void;
}

export interface SoundGain extends SoundNode {
  gain: SoundParam;
}

export interface SoundBuffer {
  getChannelData(ch: number): Float32Array;
}

export interface SoundBufferSource extends SoundNode {
  buffer: unknown;
  start(t: number): void;
  stop(t: number): void;
}

export interface SoundContext {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string; // 'running' | 'suspended' | ...
  readonly destination: unknown;
  resume(): Promise<void> | void;
  createOscillator(): SoundOsc;
  createGain(): SoundGain;
  createBuffer(channels: number, length: number, sampleRate: number): SoundBuffer;
  createBufferSource(): SoundBufferSource;
}

// --- Тумблер: localStorage ПОЗА сейвом (ADR-0059; ADR-0026 не зачіпається) ---

// Ключ стану тумблера: '1' — увімкнено, '0' — вимкнено; відсутній — дефолт
// «увімкнено» (рішення власника, сесія П11.7). Контракт «тихо» тримає фабрика:
// помилка читання/запису будь-якого адаптера — дефолт/мовчки пропущений персист
// (прецедент save-panel.ts; тумблер у сесії працює, без повідомлень у журнал).
// П12.3 (ADR-0065): формат розширювальний — ключі rubezh.settings.*; ключ
// топбара П11.7 rubezh.sound лишився фолбеком читання (вибір користувача
// мігрує без втрат), після першого запису прибирається (без дублікатів).
export const SOUND_KEY = 'rubezh.settings.sound';
const LEGACY_SOUND_KEY = 'rubezh.sound';

export interface SoundStore {
  read(): string | null;
  write(v: '1' | '0'): void;
}

const browserStore: SoundStore = {
  read: () => {
    const cur = localStorage.getItem(SOUND_KEY);
    return cur !== null ? cur : localStorage.getItem(LEGACY_SOUND_KEY); // фолбек-міграція
  },
  write: (v) => {
    localStorage.setItem(SOUND_KEY, v);
    try {
      localStorage.removeItem(LEGACY_SOUND_KEY); // мігрували — старий ключ не лишаємо
    } catch {
      /* тихо */
    }
  },
};

// typeof-гейт (патерн hasRaf, main.ts): без WebAudio — no-op, без винятків.
function browserContext(): SoundContext | null {
  const g = globalThis as { AudioContext?: unknown; webkitAudioContext?: unknown };
  const AC = g.AudioContext ?? g.webkitAudioContext;
  if (typeof AC !== 'function') return null;
  try {
    return new (AC as new () => SoundContext)();
  } catch {
    return null;
  }
}

// --- Чисті перетворювачі подій → звуки (юніт-тести без DOM і контексту) ---

const SHOT_SOUND: Record<ShotMode, SoundName> = { snap: 'shot-snap', aimed: 'shot-aimed', auto: 'shot-auto' };

/** п27.6: юніт бою за id — що звучить (сторона, тип ворога, турель, зброя); без нього — звук режиму, як до п27.6. */
export type SoundUnit = Pick<Unit, 'side' | 'kind' | 'turret' | 'weapon'>;
export type UnitLookup = (id: string) => SoundUnit | undefined;

/** Довідник юнітів бою для звуку (`main.ts` — юніти місії; без місії — порожній). */
export function unitLookup(units: readonly (SoundUnit & { id: string })[] | undefined): UnitLookup {
  return (id) => units?.find((u) => u.id === id);
}

// п27.6 (аудит PR #595): ядро пише смерті й «Щит» раніше за постріл чи вибух, що їх спричинив (fireOnce, blast) —
// черга анімацій це переставляє (`animsFromEvents`), звук пачки дрену — так само: серія `death` / `shield`
// перед наступною подією `shot` / `grenade` / `barrel_shot` звучить після неї. Лог не змінюється — нова послідовність.
export function soundOrder(events: readonly GameEvent[]): GameEvent[] {
  const out: GameEvent[] = [];
  let i = 0;
  while (i < events.length) {
    const e = events[i];
    if (!SFX_BEFORE_CAUSE.has(e.type)) {
      out.push(e);
      i++;
      continue;
    }
    let j = i;
    // п29.3 (аудит PR #612): «Оберіг» — у серії, як «Щит»: звук після пострілу
    // п29.5: щит Вартового — так само; #816: перелік серії — спільний з кадрами (`SFX_BEFORE_CAUSE`)
    const series = (t: GameEvent['type']): boolean => SFX_BEFORE_CAUSE.has(t);
    while (j < events.length && series(events[j].type)) j++;
    const cause = itemAt(events, j); // п53.3: серія могла дійти до кінця журналу
    // п29.10: і струмінь «Гейзера» (смерті від нього ядро пише раніше за подію jet)
    if (
      cause !== undefined &&
      // п30.8 (аудит PR #629): і «Хвиля Голосу» («Щит» бійця ядро пише раніше за подію voice_wave)
      (cause.type === 'shot' ||
        cause.type === 'grenade' ||
        cause.type === 'barrel_shot' ||
        cause.type === 'jet' ||
        cause.type === 'voice_wave')
    ) {
      out.push(cause, ...events.slice(i, j));
      i = j + 1;
    } else {
      out.push(...events.slice(i, j));
      i = j;
    }
  }
  return out;
}

// п27.6 (ADR-0225): постріл звучить за стрільцем — ворог за типом (удар гончака — кігті), турель — своїм,
// оперативник — за зброєю «Кузні»; «Гарт» і стрілець без даних — звук режиму, як до п27.6.
export function shotSound(mode: ShotMode, shooter?: SoundUnit): SoundName {
  if (shooter === undefined) return SHOT_SOUND[mode];
  if (shooter.side === 'alien') {
    if (shooter.kind === 'hound') return 'claws';
    // п29.5 (аудит PR #614): боси до п29.6 звучать, як кадри, якими малюються (матка — голем, Вартовий — око)
    if (shooter.kind === 'golem' || shooter.kind === 'queen') return 'golem';
    if (shooter.kind === 'eye' || shooter.kind === 'warden' || shooter.kind === 'avatar') return 'eye'; // п30.8: Аватар — як Вартовий
    if (shooter.kind === 'swarm') return 'drone'; // п29.10 (280 (а), 276 (а)): трутень рою — дзижчання
    if (shooter.kind === 'shadow') return 'ghost'; // 277 (а): привид — шелест і тихий постріл
    return 'demon';
  }
  if (shooter.turret === true) return 'turret';
  if (shooter.weapon.name === SHOTGUN.name) return 'shot-shotgun';
  if (shooter.weapon.name === SNIPER_RIFLE.name) return 'shot-sniper';
  if (shooter.weapon.name === MACHINE_GUN.name) return 'shot-mg';
  return SHOT_SOUND[mode];
}

// Апарати загону й знаки Розриву (ADR-0366, ADR-0368, ADR-0379): подія — один звук
const DEVICE_SOUND: Partial<Record<GameEvent['type'], SoundName>> = {
  skylark: 'skylark',
  mole: 'mole',
  trap_seen: 'trap',
  trap_cleared: 'trap-off',
  rift_sight: 'sight',
  rift_sight_end: 'trap-off',
};

// Постріл — звук стрільця; влучання — додатковий «удар»; рух — «тупотіння» (серія кроків).
// п27.6: граната й бочка, дії ролей і витратники, поява з розриву; хід і дозор — без звуку.
export function battleSounds(e: GameEvent, look: UnitLookup = () => undefined): SoundName[] {
  if (e.type === 'shot') {
    const s = shotSound(e.mode, look(e.shooterId));
    return e.hit ? [s, 'hit'] : [s];
  }
  if (e.type === 'barrel_shot') return [shotSound(e.mode, look(e.shooterId))]; // вибух — наступною подією grenade
  if (e.type === 'grenade') return e.shell === true ? ['shell', 'grenade'] : [e.barrel === true ? 'barrel' : 'grenade']; // п29.10
  if (e.type === 'jet') return ['jet']; // п29.10 (ADR-0244)
  if (e.type === 'smoke') return ['smoke'];
  if (e.type === 'jam') return ['jam'];
  if (e.type === 'skylark_end') return [e.shot === true ? 'skylark-down' : 'skylark-end'];
  const own = DEVICE_SOUND[e.type];
  if (own !== undefined) return [own];
  if (e.type === 'death') return ['death'];
  if (e.type === 'move') return ['move'];
  if (e.type === 'evac_unit') return ['evac']; // Т.72: звук евакуації
  if (e.type === 'blast') return ['fuse', 'grenade']; // п33.5 (Т.347): вибух «Диверсії»; п50.2 — колишній звук снаряда й вибух
  if (e.type === 'heal' || e.type === 'field_aid') return ['field-aid'];
  if (e.type === 'dash') return ['dash'];
  if (e.type === 'precise_shot') return ['precise']; // далі — звичайна подія shot
  if (e.type === 'stim') return ['stim'];
  if (e.type === 'ward' || e.type === 'ward_hit') return ['ward']; // п29.10 (280 (а), 277 (а)): «Оберіг» — свій звук
  if (e.type === 'shield' || e.type === 'boss_shield') return ['shield']; // п29.5
  if (e.type === 'mend') return ['field-aid']; // п29.3: лікування заклинача
  if (e.type === 'reinforce' || e.type === 'anchor_call' || e.type === 'nest_call') return ['rift']; // п29.5: виклик зграї
  if (e.type === 'blink') return ['rift']; // п63.3 (Т.616, ADR-0323 п. 17): стрибок Мерехтуна — наявний звук розриву
  // п70.3 (Т.668, ADR-0333 п. 18): тенета й зв'язок «Ретранслятора» — наявні звуки
  if (e.type === 'web') return ['dash'];
  if (e.type === 'web_caught') return ['ward'];
  if (e.type === 'relay_link' || e.type === 'rift_known') return ['detect']; // ADR-0371: пару ⚑ розрізнено
  if (e.type === 'relay_lost') return ['jam'];
  if (e.type === 'voice_wave') return ['rift', 'hit']; // п30.8 (ADR-0253): «Хвиля Голосу» — чинні звуки (п30.9 звуків не міняв)
  return [];
}

// Геосцена: виявлення НЛО і результат місії (події читає журнал — ADR-0006 не
// порушується: undetected-події (probe_spawned/probe_move) звуку не мають).
// п27.6: виліт перехоплювача і новий інцидент району.
export function geoSounds(e: GeoEvent): SoundName[] {
  if (e.type === 'probe_detected') return ['detect'];
  if (e.type === 'mission_won') return ['win'];
  if (e.type === 'mission_lost') return ['lose'];
  if (e.type === 'intercept_start') return ['launch'];
  // п36.7: «Обряд» — звук інциденту; Т.422 (#783): і «Штурм району» облоги
  if (e.type === 'incident_spawned' || e.type === 'rite_spawned' || e.type === 'storm_spawned') return ['incident'];
  return [];
}

// п27.6: база — приміщення готове, протокол завершено (журнал науки, src/core/research.ts).
export function researchSounds(e: ResearchEvent): SoundName[] {
  if (e.type === 'built') return ['built'];
  if (e.type === 'project_completed') return ['protocol'];
  return [];
}

// --- Синтез (детерміновані параметри; ADR-0003 — без Math.random) ---

// Осцилятор з огинаючою гучності; from→to — експоненційне ковзання частоти.
// hold (п50.2) — гучність тримається рівною до t0 + hold, далі спадає до кінця dur (довгий чутний хвіст).
function note(c: SoundContext, t0: number, type: string, from: number, to: number | undefined, dur: number, vol: number, hold = 0): void {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.value = 0; // п27.6: до t0 — тиша (типова гучність 1 давала клацання на межі старту звуку зі зсувом серії)
  g.gain.setValueAtTime(vol, t0);
  if (hold > 0) g.gain.setValueAtTime(vol, t0 + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// Шумовий буфер кешується на контекст (п27.5: його бере й музика, src/ui/music.ts); заповнення — фіксований LCG (той самий
// буфер байт-у-байт для того самого контексту).
const noiseByCtx = new WeakMap<object, SoundBuffer>();

export function noiseBuffer(c: SoundContext): SoundBuffer {
  const cached = noiseByCtx.get(c);
  if (cached) return cached;
  const len = Math.floor(c.sampleRate * 0.25);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  let s = 0x2a2462; // фіксований стан LCG — детерміноване заповнення
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    data[i] = ((s / 0x3fffffff) * 2 - 1) * 0.6;
  }
  noiseByCtx.set(c, buf);
  return buf;
}

function noise(c: SoundContext, t0: number, dur: number, vol: number): void {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const g = c.createGain();
  g.gain.value = 0; // п27.6: до t0 — тиша (див. note)
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(g);
  g.connect(c.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

// Рецепти звуків (ADR-0059): сигнатури режимів пострілу різні — короткий
// (щільний шумовий спалах + квадрат), прицільний (довгий свист вниз), черга
// (коротші нижчі кулі-імпульси; зсув кулі черги — у play, стакато-циклом).
// Фікс фідбеку валідації П14.8 («звука не чутно»): гучності підняті —
// колишні 0.04–0.18 були нижче порогу чутності на колонках/iPad.
function playRecipe(c: SoundContext, name: SoundName, t: number): void {
  if (inGroup(name, 'p27')) playRecipe27(c, name, t);
  else if (inGroup(name, 'p29')) playRecipe29(c, name, t);
  else playRecipeBase(c, name, t);
}

function playRecipeBase(c: SoundContext, name: SoundOf<'base'>, t: number): void {
  switch (name) {
    case 'click':
      note(c, t, 'square', 660, 440, 0.05, 0.1);
      break;
    case 'move': // крок: короткий стук (подія move = одна клітинка шляху; серія
      // клітинок одного дрену звучить тупотінням — стакато-зсув у play)
      noise(c, t, 0.05, 0.14);
      note(c, t, 'triangle', 95, 65, 0.05, 0.1);
      break;
    case 'shot-snap':
      noise(c, t, 0.12, 0.34);
      note(c, t, 'square', 220, 90, 0.12, 0.2);
      break;
    case 'shot-aimed':
      note(c, t, 'sawtooth', 900, 240, 0.18, 0.18);
      break;
    case 'shot-auto':
      noise(c, t, 0.05, 0.3);
      note(c, t, 'square', 150, 80, 0.05, 0.18);
      break;
    case 'hit':
      note(c, t, 'triangle', 150, 55, 0.12, 0.3);
      break;
    case 'death':
      note(c, t, 'sawtooth', 300, 45, 0.35, 0.22);
      break;
    case 'detect': // дві висхідні ноти — «пінг» радара
      note(c, t, 'sine', 440, undefined, 0.09, 0.2);
      note(c, t + 0.1, 'sine', 660, undefined, 0.12, 0.2);
      break;
    case 'win': // трьохноття вгору
      note(c, t, 'triangle', 523.25, undefined, 0.14, 0.2);
      note(c, t + 0.12, 'triangle', 659.25, undefined, 0.14, 0.2);
      note(c, t + 0.24, 'triangle', 783.99, undefined, 0.18, 0.2);
      break;
    case 'lose': // дві ноти вниз
      note(c, t, 'sine', 392, undefined, 0.18, 0.2);
      note(c, t + 0.18, 'sine', 261.63, undefined, 0.24, 0.2);
      break;
    case 'evac': // Т.72: «підйом» — sine 220→880 за 0,3 с + тихий шум
      note(c, t, 'sine', 220, 880, 0.3, 0.2);
      noise(c, t, 0.3, 0.06);
      break;
  }
}

// п27.6 (ADR-0225): рецепти нових звуків — ті самі примітиви (осцилятор з ковзанням, шумовий буфер); пік кожного
// в офлайн-рендері не вищий за `shot-snap` (≈ 0,75).
function playRecipe27(c: SoundContext, name: SoundOf<'p27'>, t: number): void {
  switch (name) {
    case 'shot-shotgun': // «Шквал»: важкий глухий бах — довгий шум і низьке падіння
      noise(c, t, 0.22, 0.24);
      note(c, t, 'square', 120, 50, 0.2, 0.16);
      note(c, t, 'sine', 75, 38, 0.24, 0.2);
      break;
    case 'shot-sniper': // «Голка»: сухий тріск і довгий свист кулі
      noise(c, t, 0.04, 0.3);
      note(c, t, 'sawtooth', 1800, 300, 0.3, 0.12);
      note(c, t + 0.02, 'sine', 2400, 1100, 0.14, 0.06);
      break;
    case 'shot-mg': // «Град»: куля черги — нижча й важча за чергу «Гарта»
      noise(c, t, 0.06, 0.28);
      note(c, t, 'square', 110, 60, 0.06, 0.18);
      note(c, t, 'sine', 60, 40, 0.07, 0.16);
      break;
    case 'turret': // турель: механічний постріл і клацання сервоприводу
      noise(c, t, 0.06, 0.22);
      note(c, t, 'square', 300, 150, 0.08, 0.14);
      note(c, t + 0.07, 'triangle', 900, 700, 0.03, 0.08);
      break;
    case 'grenade': // вибух гранати
      noise(c, t, 0.5, 0.24);
      note(c, t, 'sine', 90, 30, 0.5, 0.26);
      note(c, t, 'square', 60, 30, 0.3, 0.08);
      break;
    case 'barrel': // вибух бочки «Промзони»: довший і нижчий, з тріском уламків
      noise(c, t, 0.8, 0.24);
      note(c, t, 'sine', 70, 25, 0.8, 0.28);
      note(c, t, 'sawtooth', 200, 40, 0.4, 0.08);
      noise(c, t + 0.15, 0.4, 0.1);
      break;
    case 'claws': // кігті гончака: два швидкі змахи замість пострілу
      noise(c, t, 0.05, 0.26);
      note(c, t, 'sawtooth', 1200, 400, 0.06, 0.08);
      noise(c, t + 0.08, 0.05, 0.24);
      note(c, t + 0.08, 'sawtooth', 1000, 350, 0.06, 0.07);
      break;
    case 'golem': // гармата голема і пара з клапана
      note(c, t, 'sine', 80, 35, 0.35, 0.24);
      note(c, t, 'square', 140, 60, 0.2, 0.12);
      noise(c, t, 0.12, 0.22);
      noise(c, t + 0.2, 0.6, 0.06);
      break;
    case 'eye': // промінь ока: висхідне мерехтливе гудіння
      note(c, t, 'sine', 700, 1400, 0.35, 0.12);
      note(c, t, 'sawtooth', 350, 700, 0.35, 0.06);
      note(c, t, 'square', 1400, 2800, 0.35, 0.03);
      break;
    case 'demon': // різак демона: рвучкий спадний скрегіт
      note(c, t, 'sawtooth', 500, 150, 0.16, 0.16);
      note(c, t, 'square', 250, 110, 0.14, 0.1);
      noise(c, t, 0.06, 0.15);
      break;
    case 'rift': // поява з розриву: низький висхідний гул
      note(c, t, 'sawtooth', 60, 240, 0.6, 0.12);
      note(c, t, 'sine', 120, 480, 0.6, 0.1);
      noise(c, t, 0.6, 0.06);
      break;
    case 'field-aid': // «Польова допомога» й гель: м'який висхідний дзвін
      note(c, t, 'sine', 523.25, undefined, 0.25, 0.12);
      note(c, t + 0.1, 'sine', 783.99, undefined, 0.25, 0.12);
      note(c, t + 0.2, 'sine', 1046.5, undefined, 0.3, 0.1);
      break;
    case 'dash': // «Ривок»: свист повітря
      noise(c, t, 0.25, 0.16);
      note(c, t, 'sine', 200, 900, 0.2, 0.1);
      break;
    case 'precise': // «Точний постріл»: три сигнали наведення (сам постріл — наступною подією)
      note(c, t, 'square', 1200, undefined, 0.03, 0.06);
      note(c, t + 0.06, 'square', 1200, undefined, 0.03, 0.06);
      note(c, t + 0.12, 'sine', 1800, undefined, 0.08, 0.08);
      break;
    case 'stim': // «Стимулятор»: шип ін'єкції і висхідний тон
      noise(c, t, 0.1, 0.12);
      note(c, t, 'triangle', 300, 900, 0.25, 0.12);
      break;
    case 'shield': // «Щит»: енергетичне гудіння
      note(c, t, 'sine', 220, 440, 0.3, 0.12);
      note(c, t, 'triangle', 440, 880, 0.3, 0.08);
      note(c, t, 'sine', 660, undefined, 0.3, 0.05);
      break;
    case 'built': // приміщення готове: два удари молота й акорд
      note(c, t, 'triangle', 330, 300, 0.12, 0.16);
      note(c, t + 0.12, 'triangle', 440, 400, 0.12, 0.14);
      note(c, t + 0.24, 'sine', 659.25, undefined, 0.35, 0.12);
      note(c, t + 0.24, 'sine', 880, undefined, 0.35, 0.08);
      break;
    case 'protocol': // протокол завершено: арпеджіо вгору
      note(c, t, 'sine', 440, undefined, 0.15, 0.12);
      note(c, t + 0.08, 'sine', 523.25, undefined, 0.15, 0.12);
      note(c, t + 0.16, 'sine', 659.25, undefined, 0.15, 0.12);
      note(c, t + 0.24, 'sine', 880, undefined, 0.3, 0.12);
      break;
    case 'incident': // інцидент району: коротка тривога
      note(c, t, 'square', 880, undefined, 0.1, 0.07);
      note(c, t + 0.12, 'square', 660, undefined, 0.1, 0.07);
      note(c, t + 0.24, 'square', 880, undefined, 0.1, 0.07);
      note(c, t + 0.36, 'square', 660, undefined, 0.14, 0.07);
      break;
    case 'story': // сюжетна картка: м'який дзвін
      note(c, t, 'sine', 392, undefined, 0.6, 0.12);
      note(c, t, 'sine', 587.33, undefined, 0.6, 0.08);
      note(c, t + 0.05, 'triangle', 783.99, undefined, 0.4, 0.05);
      break;
    case 'launch': // виліт перехоплювача: гул двигуна, що набирає силу
      note(c, t, 'sawtooth', 70, 200, 0.7, 0.1);
      noise(c, t, 0.7, 0.1);
      note(c, t, 'sine', 140, 400, 0.7, 0.08);
      break;
  }
}

// п29.10 (ADR-0244; 280 (а)): звуки другої половини Фази 29 — ті самі примітиви; піки не вищі за `shot-snap`.
function playRecipe29(c: SoundContext, name: SoundOf<'p29'>, t: number): void {
  switch (name) {
    case 'shell': // «Грім» (п50.2, ADR-0290): гучний «туп» пуску з гуркотом і довгий свист снаряда вниз — увесь у
      // слоті серії SHELL_MS (0,38 с), щоб вибух (звук гранати) звучав, як і раніше, коли дуга долітає
      noise(c, t, 0.14, 0.22);
      note(c, t, 'sine', 120, 40, 0.32, 0.28, 0.1); // гуркіт тримається 0,1 с
      note(c, t, 'square', 70, 35, 0.22, 0.08);
      noise(c, t + 0.06, 0.3, 0.08);
      note(c, t + 0.08, 'sine', 1800, 420, 0.3, 0.12, 0.16); // свист рівно до 0,24 с, далі стихає до кінця слота
      note(c, t + 0.08, 'triangle', 900, 210, 0.3, 0.05, 0.16);
      break;
    case 'fuse': // вибух «Диверсії» (п33.5): колишній звук снаряда «Грому» до п50.2 — гру поза рішенням не змінює
      note(c, t, 'sine', 110, 45, 0.18, 0.24);
      noise(c, t, 0.08, 0.2);
      note(c, t + 0.06, 'sine', 1400, 500, 0.3, 0.06);
      break;
    case 'jet': // «Гейзер»: шипіння пари з низьким рокотом котла
      noise(c, t, 0.55, 0.22);
      noise(c, t + 0.1, 0.4, 0.12);
      note(c, t, 'sawtooth', 90, 70, 0.5, 0.06);
      break;
    case 'smoke': // шашка: клацання запалу і довге м'яке шипіння
      note(c, t, 'square', 1500, 1200, 0.03, 0.06);
      noise(c, t + 0.04, 0.7, 0.1);
      break;
    case 'jam': // глушник: електричне дзижчання, що «ламається»
      note(c, t, 'square', 180, 120, 0.4, 0.07);
      note(c, t, 'sawtooth', 2400, 600, 0.35, 0.04);
      note(c, t + 0.12, 'square', 240, 90, 0.3, 0.06);
      break;
    case 'drone': // трутень рою: тонке дзижчання й короткий постріл
      note(c, t, 'sawtooth', 620, 540, 0.14, 0.08);
      note(c, t, 'square', 930, 800, 0.1, 0.04);
      noise(c, t, 0.04, 0.16);
      break;
    case 'ghost': // привид: шелест і приглушений спадний постріл
      noise(c, t, 0.18, 0.08);
      note(c, t + 0.04, 'triangle', 700, 180, 0.22, 0.12);
      note(c, t + 0.04, 'sine', 1400, 360, 0.18, 0.05);
      break;
    case 'ward': // «Оберіг» заклинача: дзвін кристала з тремтінням
      note(c, t, 'sine', 988, undefined, 0.35, 0.09);
      note(c, t, 'triangle', 1318.5, 1250, 0.3, 0.06);
      note(c, t + 0.06, 'sine', 1976, undefined, 0.25, 0.04);
      break;
    case 'skylark': // запуск: гвинти набирають оберти, коротка трель
      note(c, t, 'sawtooth', 140, 420, 0.45, 0.05);
      note(c, t, 'triangle', 280, 840, 0.45, 0.06);
      note(c, t + 0.3, 'sine', 1760, 2350, 0.08, 0.06);
      note(c, t + 0.4, 'sine', 2093, 2637, 0.1, 0.06);
      break;
    case 'skylark-end': // зникнення: та сама трель униз, гвинти спиняються
      note(c, t, 'sine', 2093, 1175, 0.12, 0.06);
      note(c, t + 0.08, 'triangle', 420, 110, 0.35, 0.06);
      break;
    case 'skylark-down': // збито: тріск влучання, гвинти захлинаються вниз, глухий удар об підлогу
      noise(c, t, 0.08, 0.14);
      note(c, t + 0.04, 'sawtooth', 420, 70, 0.4, 0.07);
      note(c, t + 0.04, 'triangle', 840, 120, 0.36, 0.05);
      note(c, t + 0.42, 'sine', 95, 45, 0.16, 0.16);
      noise(c, t + 0.42, 0.1, 0.08);
      break;
    case 'sight': // Погляд Розриву розкривається: дзвін пастки навпаки — здіймається й тремтить
      note(c, t, 'triangle', 220, 587, 0.4, 0.08);
      note(c, t + 0.1, 'sine', 311, 622, 0.4, 0.07);
      note(c, t + 0.3, 'sine', 1245, 1175, 0.25, 0.04);
      break;
    case 'mole': // пуск: гусениці торохтять, наприкінці бур входить у підлогу
      note(c, t, 'sawtooth', 70, 95, 0.55, 0.08);
      noise(c, t, 0.5, 0.05);
      note(c, t + 0.45, 'square', 260, 520, 0.2, 0.05);
      break;
    case 'trap': // помічено: тихий тривожний дзвін Розриву
      note(c, t, 'triangle', 622, 587, 0.3, 0.08);
      note(c, t + 0.1, 'sine', 311, 220, 0.35, 0.08);
      break;
    case 'trap-off': // знято: той самий дзвін розсипається вниз
      note(c, t, 'triangle', 587, 196, 0.3, 0.08);
      noise(c, t + 0.05, 0.12, 0.05);
      break;
  }
}

// --- Фабрика: тумблер, лінивий контекст, публічний API ---

// Точкові звуки — одразу, без серії бою; постріли — база пари «постріл → влучання»; довгі — свій слот серії
const POINT: ReadonlySet<SoundName> = new Set<SoundName>([
  'click',
  'detect',
  'win',
  'lose',
  'built',
  'protocol',
  'incident',
  'story',
  'launch',
]);
const SHOTS: ReadonlySet<SoundName> = new Set<SoundName>([
  'shot-snap',
  'shot-aimed',
  'shot-auto',
  'shot-shotgun',
  'shot-sniper',
  'shot-mg',
  'turret',
  'claws',
  'golem',
  'eye',
  'demon',
  'drone', // п29.10
  'ghost',
]);
const LONG: ReadonlySet<SoundName> = new Set<SoundName>(['grenade', 'barrel', 'rift', 'jet', 'smoke']);

export interface SoundDeps {
  makeContext(): SoundContext | null; // браузер: typeof-гейт; тести: мок
  store: SoundStore; // тумблер: localStorage поза сейвом (ADR-0026)
}

export interface Sound {
  play(name: SoundName): void; // точковий виклик (клік UI)
  battleEvent(e: GameEvent, look?: UnitLookup): void; // drain-контур журналу: події бою (п27.6: юніт за id — звук стрільця)
  geoEvent(e: GeoEvent): void; // drain-контур журналу: геосцена
  researchEvent(e: ResearchEvent): void; // п27.6: журнал науки — будівництво й протокол
  enabled(): boolean;
  toggle(): boolean; // новий стан (персиститься у сховище)
  context(): SoundContext | null; // п27.5: спільний контекст для музики (лінивий; null — звук вимкнено чи без WebAudio)
}

export function createSound(deps: Partial<SoundDeps> = {}): Sound {
  const makeContext = deps.makeContext ?? browserContext;
  const store = deps.store ?? browserStore;
  // Помилки сховища — тихо: читання → null (дефолт «увімкнено»), запис — мовчки.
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
  let on = readState() !== '0'; // дефолт — увімкнено (ADR-0059)
  let ctx: SoundContext | null = null;
  let noApi = false; // WebAudio відсутній — далі не пробуємо (один гейт)
  // Серія (фікс фідбеку валідації П14.8 — «звуки накладаються»; #816 — звуки одного кадру черги анімацій або
  // подій без кадру з одного дрену журналу): усі вони мають той самий currentTime — без розводки
  // постріли кількох стрільців, смерті і кроки зливаються в одночасну купу.
  // Кожен звук бою резервує слот серії (постріл/смерть/крок 0.12с; кулі
  // черги — щільніше, 0.09с, темп «тр-р-р»); влучання — в парі з пострілом,
  // свого слота не займає. Точкові звуки (клік UI, геосцена) — одразу, без
  // серії. Детерміновано: зсув залежить лише від порядку викликів дрену.
  let batchAt = -1; // currentTime серії — новий дрен починає зсув з нуля
  let batchNext = 0; // наступний вільний зсув серії, с
  let lastShot = 0; // база останнього пострілу (hit грає з ним в парі)
  const SHOT_SLOT = 0.12;
  const AUTO_SLOT = 0.09; // кулі черги — щільніший темп «тр-р-р»
  const SERIES_CAP = 64; // довгі серії — без нескінченного дрейфу зсуву
  const LONG_SLOT = 0.3; // п27.6: вибух, бочка, поява з розриву
  const SHELL_SLOT = SHELL_MS / 1000; // #816

  function context(): SoundContext | null {
    if (ctx) return ctx;
    if (noApi) return null;
    const c = makeContext();
    if (!c) {
      noApi = true;
      return null;
    }
    ctx = c;
    return c;
  }

  function play(name: SoundName): void {
    if (!on) return;
    const c = context();
    if (!c) return;
    // autoplay policy: контекст з жесту вже «running»; підвислий — тихо будимо (п27.6, 261 (а): і iOS 'interrupted')
    if (c.state !== 'running' && c.state !== 'closed') {
      try {
        void Promise.resolve(c.resume()).catch(() => {});
      } catch {
        /* тихо */
      }
    }
    // Точкові звуки поза боєм — без серії (клік UI, виявлення, результат місії; п27.6 — місто й база)
    if (POINT.has(name)) {
      playRecipe(c, name, c.currentTime);
      return;
    }
    if (batchAt !== c.currentTime) {
      batchAt = c.currentTime; // новий кадр чи дрен — нова серія
      batchNext = 0;
    }
    let base = batchNext;
    if (name === 'hit') {
      base = lastShot; // влучання — одночасно з пострілом, слот не займає
    } else if (SHOTS.has(name)) {
      lastShot = base;
    }
    playRecipe(c, name, c.currentTime + base);
    if (name === 'hit') return; // пара постріл→влучання — один слот серії
    // п27.6: кулі «Града» — щільно, як черга; вибухи й поява з розриву — довший слот
    // #816: снаряд «Грому» — вибух звучить, коли дуга (SHELL_MS) долітає і починається кадр вибуху
    const stride =
      name === 'shot-auto' || name === 'shot-mg'
        ? AUTO_SLOT
        : name === 'shell' || name === 'fuse'
          ? SHELL_SLOT
          : LONG.has(name)
            ? LONG_SLOT
            : SHOT_SLOT;
    batchNext = Math.min(SERIES_CAP, base + stride);
  }

  return {
    play,
    battleEvent: (e, look) => {
      for (const s of battleSounds(e, look)) play(s);
    },
    geoEvent: (e) => {
      for (const s of geoSounds(e)) play(s);
    },
    researchEvent: (e) => {
      for (const s of researchSounds(e)) play(s);
    },
    enabled: () => on,
    context: () => (on ? context() : null),
    toggle: () => {
      on = !on;
      writeState(on ? '1' : '0');
      return on;
    },
  };
}

// #816 (фідбек власника 10.12.2026: «звук пострілу один, а промені йдуть і після»): звуки бою — у мить старту кадру.
// Кадр черги несе події свого `sfx` (animsFromEvents) і озвучує їх на старті (`started`); подію, яку не взяв жоден
// кадр (без rAF, пачка без кадрів), журнал озвучує сам — після синхронного коду дії (`defer`: кадри дії стають
// у чергу в тому самому виклику, до чи після дрену). Звук результату місії, поки черга грає, — після неї (`idle`).
export interface BattleVoiceDeps {
  voices(e: GameEvent): boolean; // подію озвучить кадр черги (AnimEngine.voices)
  busy(): boolean; // черга анімацій бою ще грає
  defer(cb: () => void): void; // браузер — queueMicrotask
  battle(e: GameEvent): void;
  geo(e: GeoEvent): void;
}
export interface BattleVoice {
  drained(e: GameEvent): void; // подія бою з дрену журналу
  started(a: Anim): void; // кадр став активним
  geo(e: GeoEvent): void; // подія геосцени з дрену журналу
  idle(): void; // черга спорожніла чи скинута
}
export function createBattleVoice(deps: BattleVoiceDeps): BattleVoice {
  const unvoiced: GameEvent[] = [];
  const held: GeoEvent[] = [];
  const flush = (): void => {
    for (const e of unvoiced.splice(0)) if (!deps.voices(e)) deps.battle(e);
  };
  return {
    drained: (e) => {
      if (unvoiced.length === 0) deps.defer(flush);
      unvoiced.push(e);
    },
    started: (a) => {
      for (const e of soundOrder(a.sfx ?? [])) deps.battle(e);
    },
    geo: (e) => {
      if ((e.type === 'mission_won' || e.type === 'mission_lost') && deps.busy()) held.push(e);
      else deps.geo(e);
    },
    idle: () => {
      for (const e of held.splice(0)) deps.geo(e);
    },
  };
}
