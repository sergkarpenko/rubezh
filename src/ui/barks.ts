// п61.2 (Т.594, ADR-0318 п. 2–5, 7): вибір реплік бою — чиста функція без DOM, `Math.random()` і годинника. Вхід —
// події однієї дії (`GameEvent`, як їх віддає ядро) і стан юнітів після неї; вихід — не більше однієї репліки
// (хто говорить і ключ словника `bark.*`). «Говорити чи ні» для вбивства й промаху і номер варіанта — хеш від сіду
// партії, номера ходу, індексу події в журналі бою, id юніта й події (п. 5): генератор бою (`state.rng`) не
// споживається, тож тумблер «Репліки» не змінює перебіг бою. Показ (хмарка, журнал, тумблер) — п61.3.

import { RIFT_TRAP_ID, type GameEvent, type Side, type Unit } from '../core/combat';
import type { EnemyKind } from '../core/enemies';
import type { MissionOutcome } from '../core/mission';
import type { Key } from './i18n';

/** Події бійців загону (ADR-0318 п. 3), по 3 варіанти. */
export type SquadBark = 'kill' | 'miss' | 'hurt' | 'fallen' | 'reinforce' | 'win' | 'retreat';
/** Події боса й культиста: поява · половина HP (культист — поранення) · загибель. */
export type FoeBark = 'appear' | 'half' | 'death';

/** Хто говорить серед ворогів — три боси й культист (ADR-0318 п. 2); звичайні вороги мовчать. */
export type SpeakingFoe = Extract<EnemyKind, 'queen' | 'warden' | 'avatar' | 'cultist'>;
const SPEAKING_FOES: readonly EnemyKind[] = ['queen', 'warden', 'avatar', 'cultist'];

export const BARK_VARIANTS = 3;

/** Частка вбивств і промахів з реплікою — 1 з `KILL_MISS_EVERY` (≈ третина, ADR-0318 п. 4, критерій 2г). */
const KILL_MISS_EVERY = 3;

export interface Bark {
  readonly speakerId: string;
  readonly key: Key;
}

type BarkUnit = Pick<Unit, 'id' | 'side' | 'alive' | 'kind' | 'turret' | 'civilian' | 'objective'>;

export interface BarkContext {
  /** Сід партії. */
  readonly seed: number;
  /** Номер ходу бою. */
  readonly turn: number;
  /** Індекс першої події дії в журналі бою (індекс події `i` — `firstIndex + i`). */
  readonly firstIndex: number;
  /** Юніти бою після дії (порядок — як у стані бою). */
  readonly units: readonly BarkUnit[];
  /** Боси й культисти, яких загін побачив уперше цією дією (туман, ADR-0006) — рахує шар показу. */
  readonly spotted?: readonly string[];
  /** Бій закінчився цією дією. */
  readonly outcome?: MissionOutcome;
  /** Евакуйовані бійці (`state.evacuated` — ядро вилучає їх з поля): мовці репліки результату. */
  readonly evacuated?: readonly BarkUnit[];
}

/** Боєць загону: сторона гравця без турелей, цивільних і генераторів (ADR-0318 п. 2). */
function isSquad(u: BarkUnit): boolean {
  return u.side === 'player' && u.turret !== true && u.civilian !== true && u.objective !== true;
}

/** Бос чи культист — ті, хто говорить серед ворогів. */
export function speakingFoe(u: BarkUnit): SpeakingFoe | null {
  return u.side === 'alien' && u.kind !== undefined && SPEAKING_FOES.includes(u.kind) ? (u.kind as SpeakingFoe) : null;
}

/** 32-бітний хеш (FNV-1a з перемішуванням murmur3 fmix) рядка ключа репліки. */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Кидок репліки: те саме (сід, хід, індекс події, юніт, подія) — те саме число (ADR-0318 п. 5). */
export function barkRoll(seed: number, turn: number, index: number, unitId: string, event: string): number {
  return hash32(`${seed}|${turn}|${index}|${unitId}|${event}`);
}

/** Вбивство чи промах дає репліку — у ≈ третині випадків. */
export function killMissSpeaks(roll: number): boolean {
  return (roll >>> 16) % KILL_MISS_EVERY === 0;
}

const variant = (roll: number): number => roll % BARK_VARIANTS;

/** Ключ репліки бійця. */
export function squadKey(event: SquadBark, roll: number): Key {
  return `bark.${event}.${variant(roll)}` as Key;
}

/** Ключ репліки боса чи культиста — один рядок на подію. */
export function foeKey(kind: SpeakingFoe, event: FoeBark): Key {
  return `bark.${kind}.${event}` as Key;
}

/** Пріоритет у межах дії (ADR-0318 п. 4): менше — важливіше. */
const RANK = { foe: 0, outcome: 1, fallen: 2, reinforce: 3, hurt: 4, killMiss: 5 } as const;

interface Candidate {
  readonly rank: number;
  readonly index: number;
  readonly bark: Bark;
}

/** Шкода по юнітах у події (поранення — шкода > 0; `shield`, `ward_hit`, `boss_shield` шкоди не мають). */
function damaged(e: GameEvent): string[] {
  if (e.type === 'shot') return e.hit && e.damage > 0 ? [e.targetId] : [];
  if (e.type === 'grenade' || e.type === 'jet' || e.type === 'voice_wave') return e.hits.filter((h) => h.damage > 0).map((h) => h.unitId);
  // `blast` лише вбиває (смерті — подіями `death`), поранених не лишає
  return [];
}

/** Результат бою — репліка бійця: перемога чи евакуація й поразка. */
const outcomeEvent = (outcome: MissionOutcome): SquadBark | null =>
  outcome === 'перемога' ? 'win' : outcome === 'поразка' || outcome === 'евакуйовано' ? 'retreat' : null;

/**
 * Репліка однієї дії (гравця чи ворожого юніта): не більше однієї — за пріоритетом ADR-0318 п. 4 (бос чи культист >
 * перемога, евакуація чи поразка > упав товариш > підкріплення > поранений > вбив чи промах), з кількох мовців
 * однієї ваги — перший за порядком подій у журналі. Мовчить, якщо говорити нікому.
 */
export function barkFor(events: readonly GameEvent[], ctx: BarkContext): Bark | null {
  const byId = new Map(ctx.units.map((u) => [u.id, u]));
  const aliveSquad = ctx.units.find((u) => isSquad(u) && u.alive);
  const dead = new Set(events.flatMap((e) => (e.type === 'death' ? [e.unitId] : [])));
  const roll = (index: number, unitId: string, event: string): number =>
    barkRoll(ctx.seed, ctx.turn, ctx.firstIndex + index, unitId, event);
  const cands: Candidate[] = [];
  const squadLine = (rank: number, index: number, speaker: BarkUnit, event: SquadBark): void => {
    cands.push({ rank, index, bark: { speakerId: speaker.id, key: squadKey(event, roll(index, speaker.id, event)) } });
  };

  for (const id of ctx.spotted ?? []) {
    const u = byId.get(id);
    const kind = u ? speakingFoe(u) : null;
    // поява — після подій дії: загибель і половина HP того самого ходу важливіші (раз за бій)
    if (u && kind && u.alive) cands.push({ rank: RANK.foe, index: events.length, bark: { speakerId: id, key: foeKey(kind, 'appear') } });
  }

  events.forEach((e, i) => {
    if (e.type === 'death') {
      const u = byId.get(e.unitId);
      if (!u) return;
      const kind = speakingFoe(u);
      if (kind) cands.push({ rank: RANK.foe, index: i, bark: { speakerId: u.id, key: foeKey(kind, 'death') } });
      if (isSquad(u)) {
        const witness = ctx.units.find((w) => isSquad(w) && w.alive && w.id !== u.id);
        if (witness) squadLine(RANK.fallen, i, witness, 'fallen');
        return;
      }
      const killer = byId.get(e.killerId);
      if (u.side === 'alien' && killer && isSquad(killer) && killer.alive && killMissSpeaks(roll(i, killer.id, 'kill'))) {
        squadLine(RANK.killMiss, i, killer, 'kill');
      }
      return;
    }
    if (e.type === 'boss_stage') {
      const u = byId.get(e.unitId);
      const kind = u ? speakingFoe(u) : null;
      if (u && kind && !dead.has(u.id)) cands.push({ rank: RANK.foe, index: i, bark: { speakerId: u.id, key: foeKey(kind, 'half') } });
      return;
    }
    if (e.type === 'reinforce') {
      if (aliveSquad) squadLine(RANK.reinforce, i, aliveSquad, 'reinforce');
      return;
    }
    if (e.type === 'shot' && !e.hit) {
      const shooter = byId.get(e.shooterId);
      const target = byId.get(e.targetId);
      if (shooter && isSquad(shooter) && shooter.alive && target?.side === 'alien' && killMissSpeaks(roll(i, shooter.id, 'miss'))) {
        squadLine(RANK.killMiss, i, shooter, 'miss');
      }
    }
    for (const id of damaged(e)) {
      const u = byId.get(id);
      if (!u || !u.alive || dead.has(id)) continue;
      if (isSquad(u)) squadLine(RANK.hurt, i, u, 'hurt');
      else if (speakingFoe(u) === 'cultist')
        cands.push({ rank: RANK.foe, index: i, bark: { speakerId: id, key: foeKey('cultist', 'half') } });
    }
  });

  const end = ctx.outcome === undefined ? null : outcomeBark(ctx.outcome, ctx.units, ctx.seed, ctx.turn, ctx.evacuated);
  if (end) cands.push({ rank: RANK.outcome, index: events.length, bark: end });

  let best: Candidate | null = null;
  for (const c of cands) if (best === null || c.rank < best.rank || (c.rank === best.rank && c.index < best.index)) best = c;
  return best?.bark ?? null;
}

/** Репліка результату — і в хмарці останньої дії, і на картці результату бою (ADR-0318 п. 7): перший живий боєць
 *  загону на полі, далі серед евакуйованих (ядро вилучає їх з поля); загинули всі — null. Кидок з індексом −1 —
 *  той самий в обох місцях. */
export function outcomeBark(
  result: MissionOutcome,
  units: readonly BarkUnit[],
  seed: number,
  turn: number,
  evacuated: readonly BarkUnit[] = []
): Bark | null {
  const event = outcomeEvent(result);
  const speaker = [...units, ...evacuated].find((u) => isSquad(u) && u.alive);
  if (!event || !speaker) return null;
  return { speakerId: speaker.id, key: squadKey(event, barkRoll(seed, turn, -1, speaker.id, event)) };
}

// Події без діяча (`actorOf`); нова подія без рядка тут чи в `actorOf` не компілюється
const NO_ACTOR = [
  'turn',
  'reinforce_warn',
  'reinforce',
  'rift_known',
  'shield',
  'ward_hit',
  'boss_stage',
  'boss_shield',
  'blast',
  'jammed',
  'smoke_end',
  'skylark_end',
  'rift_sight_end',
  'mole_lost',
  'trap_seen',
  'trap_cleared',
  'web_caught',
  'web_end',
  'relay_link',
  'relay_lost',
] as const satisfies readonly GameEvent['type'][];
type NoActorEvent = Extract<GameEvent, { type: (typeof NO_ACTOR)[number] }>;
const noActor = (e: GameEvent): e is NoActorEvent => (NO_ACTOR as readonly string[]).includes(e.type);

/** Хто діє в події (п61.3): межа дії в журналі бою — зміна діяча. Смерть належить тому, хто вбив (ядро пише `death`
 *  перед `shot`); події без діяча (`turn`, `reinforce`, щити, `boss_stage`, `blast`…), смерть без вбивці (вибух
 *  «Диверсії» пише `killerId === unitId`) і вибух підривника чи «Пастки Розриву» (ADR-0368; бочок від неї — теж) — наслідок дії, що його спричинила, — до поточної
 *  дії. */
function actorOf(e: GameEvent): string | null {
  if (e.type === 'death' && (e.killerId === e.unitId || e.killerId === RIFT_TRAP_ID)) return null;
  if (e.type === 'grenade' && (e.bomb === true || e.unitId === RIFT_TRAP_ID)) return null;
  if (noActor(e)) return null;
  switch (e.type) {
    case 'shot':
    case 'precise_shot':
    case 'charge':
    case 'barrel_shot':
      return e.shooterId;
    case 'death':
      return e.killerId;
    case 'anchor_call':
      return e.anchorId;
    case 'move':
    case 'overwatch':
    case 'heal':
    case 'grenade':
    case 'jet':
    case 'evac_unit':
    case 'dash':
    case 'field_aid':
    case 'stim':
    case 'unveil':
    case 'ward':
    case 'mend':
    case 'nest_call':
    case 'charge_planted':
    case 'voice_wave':
    case 'smoke':
    case 'jam':
    case 'skylark':
    case 'rift_sight':
    case 'mole':
    case 'blink':
    case 'shard_pick':
    case 'web':
    case 'loot':
      return e.unitId;
  }
}

/** Дії в журналі бою `[from, to)`: півінтервали `[start, end)`; новий хід (`turn`) чи інший діяч сторони, що ходить, —
 *  нова дія. Реакція іншої сторони (вогонь з дозору по тому, хто рушив) — у дії того, хто рушив (`sideOf`). Межі
 *  залежать лише від подій і сторін юнітів, тож ті самі сід і дії дають ті самі репліки (ADR-0318 п. 5, критерій 2). */
export function actionSpans(
  log: readonly GameEvent[],
  from: number,
  to: number,
  sideOf: (id: string) => Side | undefined = () => undefined
): [number, number][] {
  const spans: [number, number][] = [];
  let actor: string | null = null;
  let side: Side = 'player';
  for (let i = from - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === 'turn') {
      side = e.side;
      break;
    }
  }
  for (let i = from; i < to; i++) {
    const e = log[i];
    if (e.type === 'turn') side = e.side;
    const own = actorOf(e);
    const a = own !== null && (sideOf(own) ?? side) === side ? own : null;
    const last = spans.at(-1);
    if (last === undefined || e.type === 'turn' || (a !== null && actor !== null && a !== actor)) spans.push([i, i + 1]);
    else last[1] = i + 1;
    if (e.type === 'turn') actor = null;
    else if (a !== null) actor = a;
  }
  return spans;
}

/** Номер ходу бою на місці `end` журналу: останній `turn` перед ним; до першого — 1. */
export function logTurn(log: readonly GameEvent[], end: number): number {
  for (let i = Math.min(end, log.length) - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === 'turn') return e.turn;
  }
  return 1;
}
