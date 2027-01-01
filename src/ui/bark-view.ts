// п61.3 (Т.595, ADR-0318 п. 1, 6, 7): показ реплік бою — хмарка над мовцем (шар DOM поверх канви, ≈ 1,5 с; «менше
// руху» — без анімації появи), той самий рядок у журналі бою, репліка на картці результату і тумблер «Репліки»
// (localStorage поза сейвом, як «Анімація»). Вибір репліки — `src/ui/barks.ts`; ядро не змінюється, тумблер лише
// ховає показ: межі дій, поява босів і кидки рахуються однаково (критерій 2а).

import { leftField } from './squad-strip';
import type { GameEvent, GameState, Unit } from '../core/combat';
import { missionOutcome, type MissionOutcome } from '../core/mission';
import { actionSpans, barkFor, logTurn, outcomeBark, speakingFoe, type Bark } from './barks';
import { unitNameText } from './core-names';
import type { Box } from './enemy-menu';
import { t } from './i18n';

export const BARKS_KEY = 'rubezh.settings.barks'; // '1' — увімк, '0' — вимк; типово — увімкнено
export const BARK_MS = 1500; // скільки хмарка на екрані (ADR-0318 п. 1)
const QUEUE_MAX = 3; // хід демонів — кілька дій: далі черги хмарки не відкладаються (рядки журналу — усі)
const GAP = 4; // px між хмаркою і клітинкою мовця

export interface BarkStore {
  read(): string | null;
  write(v: '1' | '0'): void;
}

const browserStore: BarkStore = {
  read: () => {
    try {
      return localStorage.getItem(BARKS_KEY);
    } catch {
      return null;
    }
  },
  write: (v) => {
    try {
      localStorage.setItem(BARKS_KEY, v);
    } catch {
      // приватний режим — тумблер живе до перезавантаження
    }
  },
};

export interface BarkViewDeps {
  state(): GameState | null; // стан бою; поза боєм — null
  seed(): number; // сід партії (ADR-0318 п. 5)
  seen(id: string): boolean; // юніт у полі зору загону (туман, ADR-0006)
  // клітинка мовця, поле й видима кнопка «Усе поле» в CSS px `#battle-stage`; поза видом — null
  place(id: string): { cell: Box; field: Box; fit?: Box } | null;
  calm(): boolean; // «менше руху»: хмарка без анімації появи
  callsign?(id: string): string | null; // позивний бійця (як на смузі загону й бюстах); немає — ім'я юніта
  // аудит PR #1033: хмарка — після анімацій своєї дії (хід демонів ядро застосовує одразу, кадри грають потім), над
  // кінцевою клітинкою мовця; бій закінчено (вікно результату) — хмарок більше немає, репліку несе картка
  busy?(): boolean;
  over?(): boolean;
  store?: BarkStore;
  timer?: (cb: () => void, ms: number) => void; // тести
}

export interface BarkView {
  enabled(): boolean;
  toggle(): boolean;
  /** Рядки реплік нових подій журналу бою `[from, to)`: індекс останньої події дії → рядок; ще й хмарки. */
  lines(log: readonly GameEvent[], from: number, to: number): ReadonlyMap<number, string>;
  /** Репліка картки результату (ADR-0318 п. 7) — та сама, що в хмарці останньої дії; вимкнено чи всі загинули — null. */
  result(state: GameState, outcome: MissionOutcome): string | null;
  clear(): void; // сховати хмарку й черги (вікно результату, кінець бою)
}

/** Місце хмарки: над клітинкою мовця, по центру; не вміщується згори — під нею; завжди в межах поля (критерій 2е).
 *  Кнопки «Усе поле» в куті поля не накриває — стає ліворуч від неї (п81.3). */
export function barkPlace(cell: Box, field: Box, w: number, h: number, fit?: Box): { left: number; top: number; below: boolean } {
  let left = Math.max(field.left, Math.min(cell.left + cell.width / 2 - w / 2, field.left + field.width - w));
  const above = cell.top - GAP - h;
  const below = above < field.top;
  const top = below ? Math.min(cell.top + cell.height + GAP, field.top + field.height - h) : above;
  const y = Math.max(field.top, top);
  if (fit !== undefined && y < fit.top + fit.height && y + h > fit.top) left = Math.max(field.left, Math.min(left, fit.left - GAP - w));
  return { left: Math.round(left), top: Math.round(y), below };
}

export function createBarkView(deps: BarkViewDeps): BarkView {
  const store = deps.store ?? browserStore;
  const timer = deps.timer ?? ((cb, ms) => void setTimeout(cb, ms));
  let on = store.read() !== '0';
  let battleLog: readonly GameEvent[] | null = null;
  let announced = new Set<string>(); // боси й культист, що вже з'явились у цьому бою
  let ended = false; // репліка результату — раз за бій
  let queue: Bark[] = [];
  let showing = 0; // номер показу: старий таймер не ховає нову хмарку

  function speakerName(id: string): string | null {
    const st = deps.state();
    const u = st === null ? undefined : [...st.units, ...leftField(st)].find((x) => x.id === id);
    return u === undefined ? null : (deps.callsign?.(id) ?? unitNameText(u.name));
  }

  function hide(): void {
    showing += 1;
    const box = document.getElementById('bbark');
    box?.classList.add('hidden');
    box?.classList.remove('bark-in');
  }

  function next(): void {
    hide();
    const box = document.getElementById('bbark');
    for (let bark = queue.shift(); bark !== undefined && box !== null; bark = queue.shift()) {
      const name = speakerName(bark.speakerId);
      const at = deps.place(bark.speakerId);
      if (name === null || at === null) continue; // мовець поза полем (евакуйований) чи поза видом — лише журнал
      box.textContent = t('jl.barkSay', { name, text: t(bark.key) });
      box.classList.remove('hidden');
      const p = barkPlace(at.cell, at.field, box.offsetWidth, box.offsetHeight, at.fit);
      box.style.left = p.left + 'px';
      box.style.top = p.top + 'px';
      box.dataset.side = p.below ? 'below' : 'above';
      if (!deps.calm()) {
        void box.offsetWidth; // та сама анімація для наступної хмарки — з початку
        box.classList.add('bark-in');
      }
      const no = showing;
      timer(() => {
        if (no === showing) pump();
      }, BARK_MS);
      return;
    }
  }

  let waiting = false; // чекаємо кінця анімацій дії
  function pump(): void {
    waiting = false;
    if (deps.over?.() === true) {
      clear();
      return;
    }
    if (deps.busy?.() === true) {
      waiting = true;
      timer(pump, 100);
      return;
    }
    next();
  }

  function say(bark: Bark): void {
    queue.push(bark);
    if (queue.length > QUEUE_MAX) queue = queue.slice(-QUEUE_MAX);
    if (!waiting && document.getElementById('bbark')?.classList.contains('hidden') !== false) pump();
  }

  function clear(): void {
    queue = [];
    hide();
  }

  function lines(log: readonly GameEvent[], from: number, to: number): ReadonlyMap<number, string> {
    const out = new Map<number, string>();
    if (log !== battleLog) {
      battleLog = log;
      announced = new Set();
      ended = false;
      clear();
    }
    const st = deps.state();
    if (st === null || from >= to) return out;
    const sideOf = (id: string): Unit['side'] | undefined => [...st.units, ...leftField(st)].find((u) => u.id === id)?.side;
    const spans = actionSpans(log, from, to, sideOf);
    const spotted = st.units.filter((u) => u.alive && speakingFoe(u) !== null && !announced.has(u.id) && deps.seen(u.id)).map((u) => u.id);
    for (const id of spotted) announced.add(id);
    const now = missionOutcome(st);
    const outcome = !ended && now !== 'триває' ? now : undefined;
    if (outcome !== undefined) ended = true;
    spans.forEach(([start, end], k) => {
      const last = k === spans.length - 1; // поява й результат — після подій останньої дії цієї пачки
      const bark = barkFor(log.slice(start, end), {
        seed: deps.seed(),
        turn: logTurn(log, end),
        firstIndex: start,
        units: st.units,
        spotted: last ? spotted : undefined,
        outcome: last ? outcome : undefined,
        evacuated: st.evacuated,
      });
      const name = bark === null ? null : speakerName(bark.speakerId);
      if (!on || bark === null || name === null) return;
      // аудит PR #1033: бос чи культист у тумані не говорить — ні хмарки, ні імені в журналі (ADR-0006)
      if (sideOf(bark.speakerId) === 'alien' && !deps.seen(bark.speakerId)) return;
      out.set(end - 1, t('jl.bark', { name, text: t(bark.key) }));
      say(bark);
    });
    return out;
  }

  function result(state: GameState, outcome: MissionOutcome): string | null {
    if (!on) return null;
    const bark = outcomeBark(outcome, state.units, deps.seed(), logTurn(state.log, state.log.length), state.evacuated);
    const name = bark === null ? null : speakerName(bark.speakerId);
    return bark === null || name === null ? null : t('jl.bark', { name, text: t(bark.key) });
  }

  return {
    enabled: () => on,
    toggle: () => {
      on = !on;
      store.write(on ? '1' : '0');
      if (!on) clear();
      return on;
    },
    lines,
    result,
    clear,
  };
}
