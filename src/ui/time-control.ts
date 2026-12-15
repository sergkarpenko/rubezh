// src/ui/time-control.ts
// Т.43 (огляд Т.30, знахідка 8; рішення власника 15.11.2026): кнопки часу
// «До події» і «+1 доба» зупиняються на подіях. Модуль лише читає стан партії
// до і після одного тіку та вирішує, чи зупинитись; сам тік (partyTick у
// main.ts) викликається так само, як від кліку «+1 тік», тож детермінізм
// (ADR-0003) не зачеплено. Ядро про зупинки не знає (ADR-0002).

import { hospitalTicks } from '../core/squad';
import type { Party } from '../core/save';

// Найдовший прогін однієї кнопки: 1 доба = 48 тіків по 30 хв.
export const MAX_RUN_TICKS = 48;

// «event» — кнопка «До події» (усі дев'ять подій; п25.3 — і готове приміщення бази); «day» — «+1 доба» (зонди, штурм вузла — п18.5, новий інцидент — п23.6).
export type RunMode = 'event' | 'day';

export type StopEvent =
  'probe_detected' | 'probe_landed' | 'project_completed' | 'produced' | 'recovered' | 'repair_done' | 'assault' | 'incident' | 'built';

// п18.5 (ADR-0157; рішення власника «А. Два вікна + зупинка»): штурм вузла і програний штурм
// (без боєготових бою немає — лише рядок журналу) зупиняють обидві кнопки.
// п23.6 (ADR-0197): новий інцидент району (вікно 12 год) зупиняє обидві кнопки, як виявлений зонд.
const DAY_STOPS: ReadonlySet<StopEvent> = new Set<StopEvent>(['probe_detected', 'probe_landed', 'assault', 'incident']);

// Відбиток стану перед тіком: довжини журналів і перелік поранених.
export interface TickSnapshot {
  geoLog: number;
  researchLog: number;
  workshopLog: number;
  hospital: string[];
  campaignStatus: string;
}

export function takeSnapshot(party: Party): TickSnapshot {
  return {
    geoLog: party.geo.log.length,
    researchLog: party.research.log.length,
    workshopLog: party.workshop.log.length,
    hospital: Object.keys(party.roster.hospital),
    campaignStatus: party.campaign.status,
  };
}

// Т.414 (ADR-0280): події зупинки разом з їхніми джерелами — записами журналів ядра (рядок про кожен пише журнал
// застосунку) і id оперативників, що одужали (рядка журналу про одужання немає); з них — плашка зупинки часу.
export interface StopFacts {
  events: StopEvent[];
  sources: object[]; // записи geo / research / workshop log у порядку журналів
  recovered: string[]; // id оперативників, що повернулися зі шпиталю в загін
}

export function stopFacts(party: Party, before: TickSnapshot): StopFacts {
  const events: StopEvent[] = [];
  const sources: object[] = [];
  const add = (ev: StopEvent, src: object): void => {
    if (!events.includes(ev)) events.push(ev);
    sources.push(src);
  };
  for (const e of party.geo.log.slice(before.geoLog)) {
    if (e.type === 'probe_detected') add('probe_detected', e);
    else if (e.type === 'probe_landed') {
      if (party.geo.probes.some((u) => u.id === e.probeId && u.detected)) add('probe_landed', e);
    } else if (e.type === 'fighter_repair_done') add('repair_done', e);
    else if (e.type === 'base_assault' || e.type === 'assault_lost') add('assault', e);
    // п36.7: «Обряд» — як інцидент; #778: «Штурм району» облоги — так само (інакше «+1 доба» проскакує вікно 12 год)
    else if (e.type === 'incident_spawned' || e.type === 'rite_spawned' || e.type === 'storm_spawned') add('incident', e);
  }
  // порядок подій — як до Т.414: наука (протокол, приміщення), цех, одужання
  const sci = party.research.log.slice(before.researchLog);
  for (const e of sci) if (e.type === 'project_completed') add('project_completed', e);
  // п25.3 (рішення власника Т.257 «Зупиняти + рядок «Казарми»»): готове приміщення бази — лише «До події», як виріб «Кузні»
  for (const e of sci) if (e.type === 'built') add('built', e);
  // п19.6 (рішення власника «А. Додати тут»): готовий перехоплювач — та сама зупинка «Кузні», що й предмет
  for (const e of party.workshop.log.slice(before.workshopLog)) {
    if (e.type === 'produced' || e.type === 'interceptor_produced') add('produced', e);
  }
  const inRoster = new Set(party.roster.soldiers.map((s) => s.id));
  const recovered = before.hospital.filter((id) => hospitalTicks(party.roster, id) === undefined && inRoster.has(id));
  if (recovered.length > 0) events.push('recovered');
  return { events, sources, recovered };
}

// Події зупинки, що сталися після відбитка `before`.
// Приземлення невиявленого зонда подією не є (туман: гравець про нього не знає).
export function stopEvents(party: Party, before: TickSnapshot): StopEvent[] {
  return stopFacts(party, before).events;
}

export function shouldStop(mode: RunMode, events: StopEvent[]): boolean {
  return mode === 'event' ? events.length > 0 : events.some((e) => DAY_STOPS.has(e));
}

// Прогін часу: до MAX_RUN_TICKS тіків, зупинка після тіку з подією режиму або
// коли час далі не йде (`halted`: бій, повітряний бій, банкрутство) чи кампанію
// щойно завершено. Повертає число зроблених тіків.
// Т.414: `onStop` — зупинка на події режиму; отримує факти тіку, що зупинив прогін (плашка зупинки).
export function runTime(mode: RunMode, party: Party, tick: () => void, halted: () => boolean, onStop?: (facts: StopFacts) => void): number {
  let done = 0;
  while (done < MAX_RUN_TICKS && !halted()) {
    const before = takeSnapshot(party);
    tick();
    done++;
    if (party.campaign.status !== before.campaignStatus) break;
    const facts = stopFacts(party, before);
    if (shouldStop(mode, facts.events)) {
      onStop?.(facts);
      break;
    }
  }
  return done;
}

// Пробіл на геосцені = «До події» (рішення власника 15.11.2026: після кліку
// мишею фокус лишається на кнопці, і пробіл не має її повторювати; фокус із
// кнопки знімає обробник у main.ts). Т.98 (рішення власника 21.11.2026):
// кнопку, вибрану з клавіатури (`keyboardFocus`: після Tab чи N, до наступного
// натискання вказівника), пробіл натискає сам, як звичайна кнопка браузера.
// :focus-visible для цього не годиться: Chrome вмикає його вже на keydown
// пробілу і після кліку мишею. З поля вводу, переліку чи текстового поля
// пробіл лишається звичайним символом.
export function isSpaceForEvent(ev: KeyboardEvent, keyboardFocus = false): boolean {
  if (ev.code !== 'Space' && ev.key !== ' ') return false;
  if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  const t = ev.target;
  if (!(t instanceof HTMLElement)) return true;
  if (keyboardFocus && t instanceof HTMLButtonElement) return false;
  return !isTypingElement(t);
}

function isTypingElement(t: HTMLElement): boolean {
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

// Т.98 (рішення власника 21.11.2026): гарячі клавіші геосцени — за фізичною
// клавішею (ev.code, незалежно від розкладки), як клавіші бою: D — «+1 доба»,
// T — «+1 тік», N — «Наступний крок» (вкладка і фокус на кнопці дії, далі Enter
// чи пробіл). Без утримання і модифікаторів; з поля вводу не діють.
export type GeoHotkey = 'day' | 'tick' | 'next';

const GEO_HOTKEYS: Partial<Record<string, GeoHotkey>> = { KeyD: 'day', KeyT: 'tick', KeyN: 'next' };

export function geoHotkey(ev: KeyboardEvent): GeoHotkey | null {
  const key = GEO_HOTKEYS[ev.code];
  if (key === undefined) return null;
  if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return null;
  const t = ev.target;
  if (t instanceof HTMLElement && isTypingElement(t)) return null;
  return key;
}

// Т.414 (ADR-0280; рішення власника): L — журнал поза боєм, за фізичною клавішею, як D / T / N. Без утримання і
// модифікаторів (Ctrl+L — рядок адреси браузера); з поля вводу не діє.
export function isLogHotkey(ev: KeyboardEvent): boolean {
  if (ev.code !== 'KeyL') return false;
  if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return false;
  const t = ev.target;
  return !(t instanceof HTMLElement && isTypingElement(t));
}
