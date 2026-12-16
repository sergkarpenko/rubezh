// пR.2 (ADR-0037): журнал подій (ADR-0027: єдиний журнал з категоріями і
// фільтрами-вкладками) — винесено з main.ts без зміни поведінки. Тут —
// текстові перетворювачі подій ядра (geo/economy/combat → рядки журналу;
// П7: чисті функції для юніт-тестів), DOM-механіка журналу (записи,
// кеп 80, фільтри) і seen-трекінг прочитаних подів (drain*). Стан
// застосунку (party/mission) модуль знає лише через Deps-інтерфейс.

import { ACCUSE_THREAT, ACCUSE_TRUST, BETRAYAL_FINALE_LOST, RITE_THREAT, RITUAL_THREAT } from '../core/betrayal';
import { traitorWordUk } from './betrayal-texts';
import { NAMES_UK } from './i18n/uk/names';
import { LAST_STAND_LOST, SIEGE_ASSAULT_DAYS, SIEGE_DAYS, SIEGE_STORM_THREAT, SIEGE_STORM_TRUST } from '../core/siege';

import { ALLY_DISTRICT_GEN } from './story-texts';
import { REGION_NAMES, type RegionId, type TrustChange } from '../core/regions';
import { INCIDENT_WINDOW_MINUTES } from '../core/incidents';
import { INCIDENT_WORD } from './incidents-panel';
import { THREAT_BATTLE_LOST, THREAT_HEART_LOST, THREAT_PER_EXTRA_TURN, ngThreatShown, type CampaignState } from '../core/campaign'; // п30.6 (ADR-0251); п30.7 — вилазка
import type { GeoEvent } from '../core/geo';
import { missionTargets } from '../core/geo';
import { FIGHTER_MAX_HP, FIGHTER_REPAIR_COST } from '../core/intercept';
import type { EconomyEvent } from '../core/economy';
// П11.6 (ADR-0058): події науки і «Кузні» → журнал (категорія «База»).
import { projectName, type ResearchEvent } from '../core/research';
import { equipKeyItem, itemName, type WorkshopEvent } from '../core/workshop';
import type { WeaponModId } from '../core/weapons';
import { MODULES, ROOMS, moduleMaxLevel, roomMaxLevel } from '../core/base';
import { EVAC_AP_COST, type GameEvent, type ShotMode, type Unit } from '../core/combat';
import { SABOTAGE_FUSE } from '../core/mission'; // п33.5 (Т.347)
import { soundOrder } from './audio';
import { BROOD_IDS, broodCarrier, type BroodId } from '../core/broods';
import { BASE_KINDS, ENEMY_KINDS } from '../core/enemies';
import { claimHint, type Party } from '../core/save';
import { el } from './dom';
import { isFeminineName, isNeuterName, plural, probeNo, ticksText } from './text';
import { journalIcon } from './journal-icon';
import { esc } from './enemy-menu';
import { t as tr } from './i18n';
import { broodEffectOfText, broodEffectText, broodText, callsignText, rankText, unitNameText } from './core-names';
import type { LossRecord } from '../core/career';

// Підпис режиму пострілу в рядку (той самий, що в підказках вводу бою, п55.4д).
const modeText = (mode: ShotMode): string => tr(`in.mode.${mode}`);
// Рід імені для дієслова (`.m` / `.f` / `.n`; середній — лише там, де є ключ `.n`).
const gender = (name: string): 'm' | 'f' | 'n' => (isNeuterName(name) ? 'n' : isFeminineName(name) ? 'f' : 'm');

// ADR-0027: категорії записів єдиного журналу (фільтри-вкладки).
// П11.6 (ADR-0058): «База» — події науки (а з П11.6-серії — і цеху).
export type LogCat = 'geo' | 'econ' | 'battle' | 'base';
export type LogFilter = 'all' | LogCat;

// Залежності від шару застосунку (main.ts): джерела подій і назви юнітів.
export interface JournalDeps {
  geoLog(): readonly GeoEvent[]; // події геосцени (туман: knownDetected веде журнал)
  econLog(): readonly EconomyEvent[]; // події економіки
  battleLog(): readonly GameEvent[] | null; // події бою; null — бою нема
  researchLog(): readonly ResearchEvent[]; // П11.6: події науки (ADR-0058)
  workshopLog(): readonly WorkshopEvent[]; // П11.6: події цеху (ADR-0058)
  unitName(id: string): string; // назва юніта бою для тексту пострілів
  isMelee?(id: string): boolean; // п17.5: стрілець б'є впритул (гончак) — у дужках «кігті», а не режим
  cellSeen?(p: { x: number; y: number }): boolean; // п26.5: клітинку видно загону (поява з розриву в тумані — «ворог»)
  unitSeen?(id: string): boolean; // п29.3 (аудит PR #612): юніта видно загону (не в тумані й не невидимий привид)
  onGeoEvent(e: GeoEvent): void; // П7.5 (ADR-0032): анімації перехоплення з geo-подій
  // П11.7 (ADR-0059): звуки — там, де журнал уже бачить подію (без дублювання
  // умов); опціональні, щоб ізоляція звуку лишалась тривіальною (критерій 1).
  onBattleSound?(e: GameEvent): void; // постріл/влучання/смерть з подій бою
  onGeoSound?(e: GeoEvent): void; // виявлення НЛО, результат місії
  onResearchSound?(e: ResearchEvent): void; // п27.6: приміщення готове, протокол завершено
  party(): Party; // П9.2: прапорці підказок живуть у Party (сейв-сумісні, ADR-0026)
  isEvacOperative?(id: string): boolean; // Т.72: юніт із цим id — оперативник гравця в бою з клітинками висадки; без цієї залежності підказки немає
  onAdd?(): void; // Т.268 (ADR-0219): новий запис — значок журналу оновлює лічильник
  // п52.2 (ADR-0293): бюст юніта бою рядком HTML (оперативник — portraitHtml, ворог — обличчя атласу); null — без бюста (рядок текстом)
  unitFace?(id: string): string | null;
  // п52.2 (аудит): хвилина гри для роздільників — без партії (стартовий екран) null; без залежності — party().geo.minute
  minute?(): number | null;
}

// п52.2 (ADR-0293): бюст оперативника в плитці бою журналу
export interface JournalBust {
  name: string; // ім'я — рід підпису «цілий / ціла»
  face: string; // бюст рядком HTML (portraitHtml)
  ticks: number | null; // поранений — тіки лікарні; null — цілий
  dead: boolean;
  promoted: boolean; // нове звання в цьому бою
}

// п52.2 (ADR-0293): підсумок бою — плитка журналу (ходи, демони ✝, влучання, премія, бюсти)
export interface BattleSummary {
  title: string; // «Розвідник у «Шпилях» — зачищено ✓»
  cls: string; // win / lose / ''
  turns: number;
  killed: number;
  aliens: number;
  bonus: number | null; // премія; null — без премії
  squad: readonly JournalBust[];
  lines: readonly string[]; // повні рядки (поранені) — прихованим текстом плитки
  absorbResult: boolean; // рядки «Місію зачищено ✓» і «Премія за місію» геосцени й економіки — у плитку, не окремими записами
}

export interface Journal {
  add(text: string, cls?: string, cat?: LogCat, face?: string): void; // запис у журнал; face — бюст рядком HTML (п52.2)
  battleLine(text: string, cls?: string): void; // п52.2: рядок початку бою (висадка, виводки, погода) — у плитку бою
  endBattle(s: BattleSummary): void; // п52.2: бій скінчився — плитка бою з підсумком, постріли згорнуто
  setFilter(f: LogFilter): void; // перемикання вкладки-фільтра
  drainGeo(): void; // нові geo-події → журнал (+ анімації перехоплення)
  drainEcon(): void; // нові події економіки → журнал
  drainBattle(): void; // нові події бою → журнал
  drainResearch(): void; // П11.6: нові події науки → журнал («База»)
  drainWorkshop(): void; // П11.6: нові події цеху → журнал («База»)
  adopt(p: Party): void; // прийняти партію: seen-трекінг з точки входу (нової/завантаженої)
  resetBattle(): void; // новий бій: seenBattleLog = 0
  // Т.268 (ADR-0219): лічильник записів, доданих після останнього прочитання (значок журналу на дотику)
  unread(): number;
  markRead(): void;
  // Т.414 (ADR-0280): рядок журналу, написаний про цю подію геосцени, науки чи цеху (плашка зупинки часу); немає — undefined
  lineOf(e: object): string | undefined;
}

export function createJournal(deps: JournalDeps): Journal {
  let logFilter: LogFilter = 'all';
  let seenGeoLog = 0;
  const knownDetected = new Set<string>();
  let seenBattleLog = 0;
  let seenEconLog = 0;
  let seenResearchLog = 0; // П11.6: seen-трекінг подій науки
  let seenRecruited = 0; // п25.3: новобранці «Казарм», про яких журнал уже написав (лічильник base.recruited)
  let seenWorkshopLog = 0; // П11.6: seen-трекінг подій цеху
  let unread = 0; // Т.268: нові записи, яких гравець ще не бачив
  const lines = new WeakMap<object, string>(); // Т.414: подія → її рядок (плашка зупинки часу)

  // п52.2 (ADR-0293): записи згруповано за добою — роздільник «Д1 · 11:00» над першим видимим записом групи
  // (атрибут data-sep, малює CSS: у textContent його немає). Нова група — нова доба або JOURNAL_GROUP_GAP хвилин гри без записів.
  let group: { id: number; day: number; last: number; label: string } | null = null;
  let groupNo = 0;
  function stamp(li: HTMLLIElement, at?: number): void {
    const m = at ?? (deps.minute ? deps.minute() : deps.party().geo.minute);
    if (m === null) return; // партії ще немає — запис без групи
    const day = Math.floor(m / 1440) + 1;
    if (group === null || group.day !== day || m - group.last >= JOURNAL_GROUP_GAP) {
      const hm = m % 1440;
      const label = tr('save.day', { day }) + ' · ' + String(Math.floor(hm / 60)).padStart(2, '0') + ':' + String(hm % 60).padStart(2, '0');
      group = { id: ++groupNo, day, last: m, label };
    }
    group.last = m;
    li.dataset.g = String(group.id);
    li.dataset.sep = group.label;
  }
  // Голова групи — перший видимий запис групи (над ним роздільник); після кожної зміни списку чи фільтра.
  function markHeads(): void {
    let prev: string | undefined;
    for (const li of el('log').children as HTMLCollectionOf<HTMLLIElement>) {
      if (li.style.display === 'none') {
        delete li.dataset.head;
        continue;
      }
      if (li.dataset.g !== prev) li.dataset.head = '1';
      else delete li.dataset.head;
      prev = li.dataset.g;
    }
  }
  // Запис: значок категорії з атласу Gemini (п52.4; span без тексту — textContent запису лишається рядком) і текст.
  function entry(cat: LogCat, cls: string, at?: number): HTMLLIElement {
    const li = document.createElement('li');
    if (cls) li.className = cls;
    li.dataset.cat = cat; // ADR-0027: категорія для фільтрів-вкладок журналу
    const ic = document.createElement('span');
    ic.className = 'j-ic';
    ic.setAttribute('aria-hidden', 'true');
    ic.append(journalIcon(cat, 20, 'j-ic-img'));
    li.append(ic);
    stamp(li, at);
    return li;
  }
  // Видимість запису за фільтром; поглинений плиткою бою (data-absorbed) — лише у своїй вкладці, не в «Усе»
  function shown(li: HTMLLIElement, f: LogFilter): boolean {
    return f === 'all' ? li.dataset.absorbed === undefined : li.dataset.cat === f;
  }
  function put(li: HTMLLIElement): void {
    if (!shown(li, logFilter)) li.style.display = 'none';
    const log = el('log');
    log.prepend(li);
    while (log.childElementCount > 80) log.removeChild(log.lastChild!);
    markHeads();
  }

  function journal(text: string, cls = '', cat: LogCat = 'geo', face?: string, at?: number, absorbedBy = false): void {
    const li = entry(cat, cls, at);
    if (absorbedBy) li.dataset.absorbed = '1';
    if (face !== undefined) {
      const f = document.createElement('span');
      f.className = 'j-face';
      f.setAttribute('aria-hidden', 'true');
      f.innerHTML = face;
      li.append(f);
    }
    li.append(document.createTextNode(text));
    put(li);
    unread = Math.min(unread + 1, 80); // не більше, ніж журнал тримає записів (кеп 80; аудит PR #587)
    deps.onAdd?.();
  }

  // п52.2 (ADR-0293): плитка бою — один запис журналу; рядки бою (бюст ➜ ворог, «промах ×N», роздільники ходів) — всередині.
  interface Tile {
    li: HTMLLIElement;
    head: HTMLElement;
    shots: HTMLDetailsElement;
    rows: HTMLElement;
    cur: HTMLElement | null; // рядки поточного ходу (група під роздільником «Хід N · …»)
    sr: string[]; // повні рядки, поглинуті плиткою (прихований текст)
    nShots: number;
    nHits: number;
    miss: { key: string; n: number; row: HTMLElement; text: string } | null; // останній рядок — промахи поспіль
    turn: string | null; // роздільник ходу, ще не поставлений (ставиться з першим рядком ходу)
  }
  let tile: Tile | null = null;
  let absorb = { geo: false, econ: false }; // наступні «Місію зачищено ✓» і «Премія за місію» — у щойно закриту плитку
  let lastTile: Tile | null = null;
  function openTile(): Tile {
    if (tile !== null) return tile;
    const li = entry('battle', 'j-battle j-live');
    const box = document.createElement('div');
    box.className = 'j-bt';
    const head = document.createElement('div');
    head.className = 'j-bh';
    const shots = document.createElement('details');
    shots.className = 'j-shots';
    shots.open = true;
    const sum = document.createElement('summary');
    const rows = document.createElement('div');
    rows.className = 'j-rows';
    shots.append(sum, rows);
    box.append(head, shots);
    li.append(box);
    tile = { li, head, shots, rows, cur: null, sr: [], nShots: 0, nHits: 0, miss: null, turn: null };
    // хід, з якого бій пішов у журнал: останній «turn» до цього місця логу; немає — перший хід загону
    const log = deps.battleLog() ?? [];
    let t: string | null = null;
    for (let i = Math.min(seenBattleLog, log.length) - 1; i >= 0 && t === null; i--) {
      const e = log[i];
      if (e.type === 'turn') t = turnLabel(e.turn, e.side);
    }
    tile.turn = t ?? turnLabel(1, 'player');
    put(li);
    unread = Math.min(unread + 1, 80);
    deps.onAdd?.();
    return tile;
  }
  function battleRow(e: GameEvent, msg: { text: string; cls: string }): void {
    const t = openTile();
    if (e.type === 'shot') {
      t.nShots += 1;
      if (e.hit) t.nHits += 1;
    }
    if (t.turn !== null) {
      // група ходу: роздільник згори, рядки ходу під ним (новіші — вище), групи — новіші вище
      const g = document.createElement('div');
      g.className = 'j-tg';
      const sep = document.createElement('div');
      sep.className = 'j-turn';
      sep.textContent = t.turn;
      const rows = document.createElement('div');
      g.append(sep, rows);
      t.rows.prepend(g);
      t.cur = rows;
      t.turn = null;
      t.miss = null;
    }
    const key = e.type === 'shot' ? e.shooterId + '>' + e.targetId + ':' + e.mode : '';
    if (e.type === 'shot' && !e.hit && t.miss !== null && t.miss.key === key) {
      // промахи одного стрільця по одній цілі поспіль — один рядок «промах ×N»
      t.miss.n += 1;
      const sr = t.miss.row.querySelector('.j-sr');
      if (sr !== null) sr.textContent = t.miss.text + ' ×' + t.miss.n;
      else t.miss.row.textContent = t.miss.text + ' ×' + t.miss.n;
      t.miss.row.dataset.v = tr('jl.miss') + ' ×' + t.miss.n;
      summarize(t);
      return;
    }
    const row = document.createElement('div');
    row.className = 'j-row' + (msg.cls ? ' ' + msg.cls : '');
    const a = e.type === 'shot' ? (deps.unitFace?.(e.shooterId) ?? null) : null;
    const b = e.type === 'shot' ? (deps.unitFace?.(e.targetId) ?? null) : null;
    if (e.type === 'shot' && a !== null && b !== null) {
      // бюст ➜ ворог −4: повний рядок — прихованим текстом (textContent рядка — як досі), видно — бюсти й шкоду
      row.classList.add('j-shot');
      if (!e.hit) row.classList.add('j-miss');
      row.dataset.v = msg.text.slice(msg.text.lastIndexOf(': ') + 2); // −4 / щит / оберіг / промах
      row.innerHTML =
        '<span class="j-sr">' +
        esc(msg.text) +
        '</span><span class="j-f" aria-hidden="true">' +
        a +
        '</span><i class="j-ar" aria-hidden="true"></i><span class="j-f" aria-hidden="true">' +
        b +
        '</span>';
    } else row.textContent = msg.text;
    (t.cur ?? t.rows).prepend(row);
    summarize(t);
    t.miss = e.type === 'shot' && !e.hit ? { key, n: 1, row, text: msg.text } : null;
  }
  // Підпис згорнутих рядків — «▸ N пострілів покроково» (без пострілів — подій); живою плиткою прихований,
  // але ведеться з кожним рядком: закриття плитки (вихід з бою) не міняє тексту журналу
  function summarize(t: Tile): void {
    const what = t.nShots > 0 ? tr('jl.shots', { n: t.nShots }) : tr('jl.events', { n: t.rows.querySelectorAll('.j-row').length });
    t.shots.querySelector('summary')!.textContent = tr('jl.stepwise', { what });
  }
  // Плитку закрито: постріли згорнуто під «▸ N пострілів покроково» (у вкладці «Бій» — розгорнуто).
  function closeTile(): Tile | null {
    const t = tile;
    if (t === null) return null;
    tile = null;
    t.li.classList.remove('j-live');
    summarize(t);
    t.shots.open = logFilter === 'battle';
    return t;
  }
  function endBattle(s: BattleSummary): void {
    const t = tile ?? openTile();
    closeTile();
    const stat = (v: string, label: string, cls = ''): string =>
      '<span' + (cls ? ' class="' + cls + '"' : '') + '><b>' + v + '</b>' + label + '</span>';
    const bust = (u: JournalBust): string =>
      '<span class="j-bust' +
      (u.dead ? ' dead' : u.ticks !== null ? ' hurt' : '') +
      '">' +
      u.face +
      '<small>' +
      (u.dead
        ? '✝'
        : (u.ticks !== null ? tr('jl.ticks', { n: u.ticks }) : tr(gender(u.name) === 'f' ? 'jl.unhurt.f' : 'jl.unhurt.m')) +
          (u.promoted ? ' · ▲' : '')) +
      '</small></span>';
    t.sr.push(...s.lines);
    t.head.innerHTML =
      '<div class="j-btitle' +
      (s.cls ? ' ' + s.cls : '') +
      '">' +
      esc(s.title) +
      '</div><div class="j-stats">' +
      stat(String(s.turns), tr('jl.stat.turns')) +
      stat(s.killed + '/' + s.aliens, tr('jl.stat.demons')) +
      stat(t.nHits + '/' + t.nShots, tr('jl.stat.hits')) +
      (s.bonus === null ? '' : stat('+' + s.bonus, tr('jl.stat.bonus'), 'j-prem')) +
      '</div>' +
      (s.squad.length > 0 ? '<div class="j-busts" aria-hidden="true">' + s.squad.map(bust).join('') + '</div>' : '') +
      '<span class="j-sr">' +
      t.sr.map(esc).join(' · ') +
      '</span>';
    t.li.className = 'j-battle'; // колір — лише заголовок (.j-btitle), не вміст плитки
    if (t.rows.childElementCount === 0) t.shots.hidden = true;
    lastTile = t;
    absorb = { geo: s.absorbResult, econ: s.absorbResult && s.bonus !== null };
  }
  // Рядок початку бою — у плитку, під роздільниками ходів (окрема група без підпису, найнижча)
  function battleLine(text: string, cls = ''): void {
    const t = openTile();
    if (t.cur === null) {
      t.cur = document.createElement('div');
      t.cur.className = 'j-tg j-pre';
      t.rows.prepend(t.cur);
    }
    const row = document.createElement('div');
    row.className = 'j-row' + (cls ? ' ' + cls : '');
    row.textContent = text;
    t.cur.prepend(row);
    summarize(t);
  }
  // Поглинути рядок у щойно закриту плитку (прихований текст): true — окремого запису не треба.
  function absorbed(kind: 'geo' | 'econ', text: string): boolean {
    if (!absorb[kind] || lastTile === null) return false;
    absorb[kind] = false;
    lastTile.sr.push(text);
    const sr = lastTile.head.querySelector(':scope > .j-sr');
    if (sr !== null) sr.textContent = lastTile.sr.join(' · ');
    return true;
  }

  // ADR-0027: перемикання фільтра журналу — активна вкладка підсвічується,
  // невідповідні записи ховаються (наявні і нові — одним правилом).
  function setLogFilter(f: LogFilter): void {
    logFilter = f;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#log-tabs button')) {
      b.classList.toggle('active', b.dataset.filter === f);
    }
    for (const li of el('log').children as HTMLCollectionOf<HTMLLIElement>) {
      li.style.display = shown(li, f) ? '' : 'none';
    }
    // п52.2 (ADR-0293): у вкладці «Бій» постріли розгорнуто; плитка бою, що йде, — розгорнута завжди
    for (const d of el('log').querySelectorAll<HTMLDetailsElement>('li.j-battle > .j-bt > .j-shots')) {
      d.open = f === 'battle' || d.closest('li')!.classList.contains('j-live');
    }
    markHeads();
  }

  // Geo-події → журнал (туман стратегічного шару: лише виявлені НЛО, як у 4.2).
  // П7: чистий фільтр туману; knownDetected веде журнал (probe_detected
  // додається до набору ДО перевірки probe_landed/probe_left у тому ж batch).
  function drainGeoLog(): void {
    const log = deps.geoLog();
    const p = deps.party();
    for (; seenGeoLog < log.length; seenGeoLog++) {
      const e = log[seenGeoLog];
      if (e.type === 'probe_detected') knownDetected.add(e.probeId);
      const msg = geoEventText(e, knownDetected, log, p.campaign); // п33.6: загроза — з множником щабля НГ+
      if (msg) {
        // п52.2 (ADR-0293): підсумок місії зонда — у плитці бою, не окремим записом
        const result = e.type === 'mission_won' || e.type === 'mission_evacuated' || e.type === 'mission_lost';
        // у «Усе» — лише в плитці; у вкладці «Геосцена» — окремим записом, як досі (ADR-0027)
        journal(msg.text, msg.cls, 'geo', undefined, e.minute, result && absorbed('geo', msg.text));
        lines.set(e, msg.text);
      }
      // П9.2: «Ремонт завершено» — подія ядра; підказка один раз за партію.
      if (e.type === 'fighter_repair_done' && claimHint(p.hints, 'repair')) {
        journal(tr('jl.hint.repair'));
      }
      // П7.5 (ADR-0032): події перехоплення — джерело анімацій трасерів повітряного
      // бою (сутово відображення: дії ядра вже застосовані; лог лише читається).
      deps.onGeoEvent(e);
      // П11.7 (ADR-0059): звук геоподій — drain-контур (умови не дублюємо).
      deps.onGeoSound?.(e);
    }
    maybeHints(p);
  }

  // П9.2 (Фаза 9): підказки по ходу — один раз за партію, прапорці в Party
  // (сейв-сумісні, ADR-0026). Перевірка стану після дрену подій покриває всі
  // шляхи, якими умова стає істинною: виявлення НЛО, завершення ремонту,
  // завантаження сейву. Туман не порушуємо: умови лише за виявленими НЛО.
  function maybeHints(p: Party): void {
    // «Можна перехопити»: виявлений НЛО у повітрі + боєготовий винищувач (п19.4: будь-який)
    if (
      p.intercept.fighters.some((f) => f.status === 'на базі' && f.hp === FIGHTER_MAX_HP) &&
      p.geo.probes.some((u) => u.detected && u.status === 'летить')
    ) {
      if (claimHint(p.hints, 'intercept')) {
        journal(tr('jl.hint.intercept'));
      }
    }
    // «Доступна місія»: приземлений/збитий виявлений НЛО — ціль місії (missionTargets)
    if (missionTargets(p.geo).length > 0) {
      if (claimHint(p.hints, 'mission')) {
        journal(tr('jl.hint.mission'));
      }
    }
  }

  // Бойові події (state.log) → журнал: постріли і смерті (туман не порушуємо:
  // події пишуться лише про реальні дії, а читач — гравець, який їх бачив).
  const warded = new Set<string>(); // п29.3: цілі «Оберегу» до найближчої події шкоди
  function drainBattleLog(): void {
    const log = deps.battleLog();
    if (!log) return;
    const batch: GameEvent[] = [];
    for (; seenBattleLog < log.length; seenBattleLog++) {
      const e = log[seenBattleLog];
      let msg = battleEventText(e, deps.unitName, deps.isMelee, deps.cellSeen, deps.unitSeen);
      // п29.3 (аудит PR #612): шкоду 0 після «Оберегу» — «оберіг», а не «щит» (витратник бійця)
      if (e.type === 'ward_hit') warded.add(e.unitId);
      if (msg !== null && warded.size > 0 && (e.type === 'shot' || e.type === 'grenade' || e.type === 'jet')) {
        const zero =
          e.type === 'shot'
            ? e.hit && e.damage === 0 && warded.has(e.targetId)
            : e.hits.some((h) => h.damage === 0 && warded.has(h.unitId));
        if (zero) msg = { ...msg, text: msg.text.split(tr('jl.shield')).join(tr('jl.ward')) };
      }
      if (e.type === 'shot' || e.type === 'grenade' || e.type === 'jet') warded.clear(); // п29.8: і струмінь
      if (e.type === 'turn' && tile !== null) {
        tile.turn = turnLabel(e.turn, e.side); // п52.2: роздільник «Хід N · загін / демони» — з першим рядком ходу
        tile.miss = null;
      }
      if (msg) battleRow(e, msg); // п52.2 (ADR-0293): рядки бою — у плитці бою
      // П11.7 (ADR-0059): постріл/влучання/смерть → звук (drain-контур журналу); п27.6 — пачкою в порядку `soundOrder`;
      // #816: подію з кадром черги анімацій озвучує кадр у мить старту (main.ts), журнал — лише решту
      batch.push(e);
      // Т.72: перше поранення чи смерть оперативника в бою з клітинками висадки — підказка «Можна евакуюватись», один раз за партію.
      const op = deps.isEvacOperative ?? (() => false);
      const evacHurt =
        (e.type === 'shot' && e.hit && e.damage > 0 && op(e.targetId)) ||
        (e.type === 'death' && op(e.unitId)) ||
        ((e.type === 'grenade' || e.type === 'jet') && e.hits.some((h) => h.damage > 0 && op(h.unitId)));
      if (evacHurt && claimHint(deps.party().hints, 'evac')) {
        journal(
          `Підказка: оперативника можна евакуювати із зони висадки — плитка «Евакуація» або клавіша V, ${EVAC_AP_COST} AP. Якщо евакуювати всіх, хто лишився на полі, премії за місію немає.`,
          '',
          'battle'
        );
      }
    }
    if (deps.onBattleSound) for (const e of soundOrder(batch)) deps.onBattleSound(e);
  }

  // П4.5: події економіки → журнал (дотації, премії, витрати).
  function drainEconLog(): void {
    const log = deps.econLog();
    for (; seenEconLog < log.length; seenEconLog++) {
      const e = log[seenEconLog];
      const msg = economyEventText(e);
      // п52.2 (ADR-0293): премія за бій — у плитці бою
      const inTile = (e.type === 'mission_bonus' || e.type === 'incident_bonus') && absorbed('econ', msg.text);
      journal(msg.text, msg.cls, 'econ', undefined, e.type === 'allowance' ? (e.day - 1) * 1440 : undefined, inTile);
    }
  }

  // П11.6 (ADR-0058): події науки → журнал (категорія «База»). Перетворювач —
  // чиста функція нижче (юніт-тести без DOM).
  function drainResearchLog(): void {
    const log = deps.researchLog();
    for (; seenResearchLog < log.length; seenResearchLog++) {
      const e = log[seenResearchLog];
      // п25.3 (рішення власника Т.257): готова «Казарма» з новобранцем — лічильник recruited плану бази виріс
      // (ядро видає новобранця лише за рівень, якого ще не було; після «Знести» і будівництва знову — ні)
      let recruit = false;
      if (e.type === 'built' && e.kind === 'barracks' && deps.party().base.recruited > seenRecruited) {
        seenRecruited += 1;
        recruit = true;
      }
      const msg = researchEventText(e, recruit);
      if (msg) {
        journal(msg.text, msg.cls, 'base');
        lines.set(e, msg.text); // Т.414
      }
      deps.onResearchSound?.(e); // п27.6 (ADR-0225)
    }
  }

  // П11.6 (ADR-0058): події цеху → журнал (категорія «База»). Перетворювач —
  // чиста функція нижче (юніт-тести без DOM).
  function drainWorkshopLog(): void {
    const log = deps.workshopLog();
    for (; seenWorkshopLog < log.length; seenWorkshopLog++) {
      const e = log[seenWorkshopLog];
      const msg = workshopEventText(e);
      if (msg) {
        journal(msg.text, msg.cls, 'base');
        lines.set(e, msg.text); // Т.414
      }
    }
  }

  // Прийняти партію: seen-трекінг підвинути до кінця логів (історію журналу
  // не відтворюємо — лише нові події), трекінг НЛО перебудувати з логу
  // (ADR-0006). Спільно для нової і завантаженої партії.
  function adopt(p: Party): void {
    seenGeoLog = p.geo.log.length;
    knownDetected.clear();
    for (const e of p.geo.log) if (e.type === 'probe_detected') knownDetected.add(e.probeId);
    seenEconLog = p.econ.log.length;
    seenResearchLog = p.research.log.length; // П11.6
    seenRecruited = p.base.recruited; // п25.3
    seenWorkshopLog = p.workshop.log.length; // П11.6
    group = null; // п52.2: нова чи завантажена партія — нова група записів
    tile = null;
    lastTile = null;
    absorb = { geo: false, econ: false };
  }

  return {
    add: journal,
    battleLine,
    endBattle,
    setFilter: setLogFilter,
    drainGeo: drainGeoLog,
    drainBattle: drainBattleLog,
    drainEcon: drainEconLog,
    drainResearch: drainResearchLog, // П11.6
    drainWorkshop: drainWorkshopLog, // П11.6
    adopt,
    resetBattle: () => {
      closeTile(); // п52.2: бій без підсумку (вихід) — плитку згорнуто як є
      seenBattleLog = 0;
      lastTile = null;
      absorb = { geo: false, econ: false };
    },
    unread: () => unread,
    markRead: () => {
      unread = 0;
    },
    lineOf: (e) => lines.get(e),
  };
}

// п52.2 (ADR-0293): групи журналу — нова доба або 2 години гри без записів
export const JOURNAL_GROUP_GAP = 120;

// п52.2 (ADR-0293): роздільник ходу в плитці бою
function turnLabel(turn: number, side: 'player' | 'alien'): string {
  return tr(side === 'player' ? 'jl.turn.player' : 'jl.turn.alien', { n: turn });
}

// Ураження вибуху, струменя чи «Хвилі Голосу»: «−4 Ім'я, щит Ім'я».
function hitList(hits: readonly { unitId: string; damage: number }[], who: (id: string) => string): string {
  return hits.map((h) => (h.damage > 0 ? '−' + h.damage : tr('jl.shield')) + ' ' + who(h.unitId)).join(', ');
}

// П7: чистий перетворювач події бою → рядок журналу; null — не для гравця.
// п17.5 (рішення власника «А. Удар без трасера, «(кігті)»»): удар гончака — «(кігті)» замість режиму.
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function battleEventText(
  e: GameEvent,
  name: (id: string) => string,
  melee: (id: string) => boolean = () => false,
  seen: (p: { x: number; y: number }) => boolean = () => true, // п26.5 (ADR-0217): поза оглядом — без імені
  unitSeen: (id: string) => boolean = () => true // п29.3 (аудит PR #612): невидимий чи в тумані — «ворог» / без рядка
): { text: string; cls: string } | null {
  if (e.type === 'shot') {
    const how = melee(e.shooterId) ? tr('jl.claws') : modeText(e.mode);
    const res = e.hit ? (e.damage > 0 ? '−' + e.damage : tr('jl.shield')) : tr('jl.miss'); // п22.5: шкода 0 — лише «Щит»
    return { text: tr('jl.shot', { a: name(e.shooterId), b: name(e.targetId), how, res }), cls: '' };
  }
  if (e.type === 'death') {
    const dead = name(e.unitId);
    // п23.6 (аудит PR #561): якір не «загинув», а знищений — як у банері «ЯКІР ЗНИЩЕНО ✓»
    // п29.4 (аудит PR #613): генератор «Оборони» — так само «знищено»
    if (e.unitId === 'anchor' || e.unitId === 'gen') return { text: tr('jl.destroyed', { name: dead }), cls: 'lose' };
    return { text: tr(`jl.died.${gender(dead)}`, { name: dead }), cls: 'lose' };
  }
  // П11.4 (ADR-0058): події нових бойових дій з витратниками
  if (e.type === 'heal') {
    return { text: tr('jl.heal', { a: name(e.unitId), b: name(e.targetId), n: e.healed }), cls: 'win' };
  }
  if (e.type === 'grenade') {
    const who = (id: string): string => (unitSeen(id) ? name(id) : tr('jl.foe')); // п29.3: невидимий привид у зоні — без імені
    const hits = e.hits.length > 0 ? hitList(e.hits, who) : tr('jl.zoneEmpty');
    const at = { x: e.center.x, y: e.center.y, hits };
    // п26.4 (ADR-0216): вибух бочки «Промзони» — свій рядок
    if (e.barrel) return { text: tr('jl.barrelBlast', at), cls: '' };
    // п29.2 (ADR-0236 п. 3): вибух підривника — свій рядок (у тумані — без клітинки)
    if (e.bomb) {
      const where = seen(e.center) ? tr('jl.bombAt', { name: name(e.unitId), x: e.center.x, y: e.center.y }) : tr('jl.bombFog');
      return { text: '✹ ' + where + ': ' + hits, cls: '' };
    }
    // п29.8 (ADR-0242): снаряд «Грому» — свій рядок
    if (e.shell) return { text: tr('jl.shell', { ...at, name: name(e.unitId) }), cls: '' };
    return { text: tr('jl.grenade', { ...at, name: name(e.unitId) }), cls: '' };
  }
  // п29.8 (ADR-0242): струмінь «Гейзера»
  if (e.type === 'jet') {
    const who = (id: string): string => (unitSeen(id) ? name(id) : tr('jl.foe'));
    const hits = e.hits.length > 0 ? hitList(e.hits, who) : tr('jl.lineEmpty');
    return { text: tr('jl.jet', { name: name(e.unitId), hits }), cls: '' };
  }
  // п26.4 (ADR-0216): постріл по бочці, ⚑ підкріплення і поява з розриву
  if (e.type === 'barrel_shot')
    return {
      text: tr('jl.barrelShot', { name: name(e.shooterId), mode: modeText(e.mode), res: e.hit ? tr('jl.hit') : tr('jl.miss') }),
      cls: '',
    };
  if (e.type === 'reinforce_warn') return { text: tr('jl.reinforceWarn'), cls: 'lose' };
  if (e.type === 'reinforce') {
    // Т.319 (#642): видимість — з події (мить появи); старий лог без поля — як досі, за клітинкою
    if (!(e.seen ?? seen(e.pos))) return { text: tr('jl.reinforceFog'), cls: 'lose' };
    const who = name(e.unitId);
    return { text: tr(`jl.reinforce.${gender(who)}`, { name: who }), cls: 'lose' };
  }
  // п16.4 (ADR-0147, рішення власника «А»): дії ролей; «Точний постріл» — мітка перед звичайним рядком пострілу
  if (e.type === 'dash') return { text: tr('jl.dash', { name: name(e.unitId), n: e.bonus }), cls: '' };
  if (e.type === 'precise_shot') return { text: tr('jl.precise', { name: name(e.shooterId) }), cls: '' };
  // п18.5 (ADR-0157; кандидат 181 а): витрачений «Пробивний заряд» — мітка перед рядком пострілу
  // п22.5 (ADR-0187): витратники казана; «Щит» — мітка перед рядком влучання з шкодою 0
  if (e.type === 'stim') return { text: tr('jl.stim', { name: name(e.unitId), n: e.bonus }), cls: '' };
  if (e.type === 'shield') return { text: tr('jl.shieldItem', { name: name(e.unitId) }), cls: 'win' };
  // п29.3 (ADR-0237 п. 4–5): привид розкрився пострілом; «Оберіг» і лікування заклинача
  if (e.type === 'unveil') return { text: tr('jl.unveil', { name: name(e.unitId) }), cls: 'lose' };
  // п29.3 (аудит PR #612): чари, яких загін не бачить (обидва в тумані чи невидимі), — без рядка; один — «ворог»
  const nm2 = (id: string): string => (unitSeen(id) ? name(id) : tr('jl.foe'));
  if ((e.type === 'ward' || e.type === 'mend') && !unitSeen(e.unitId) && !unitSeen(e.targetId)) return null;
  if (e.type === 'ward') return { text: tr('jl.wardSet', { a: nm2(e.unitId), b: nm2(e.targetId), n: e.amount }), cls: '' };
  if (e.type === 'ward_hit') {
    if (!unitSeen(e.unitId)) return null;
    const ward = { name: name(e.unitId), n: e.absorbed };
    return { text: e.left > 0 ? tr('jl.wardLeft', { ...ward, left: e.left }) : tr('jl.wardBroken', ward), cls: '' };
  }
  if (e.type === 'mend') return { text: tr('jl.heal', { a: nm2(e.unitId), b: nm2(e.targetId), n: e.healed }), cls: '' };
  if (e.type === 'charge') return { text: tr('jl.charge', { a: name(e.shooterId), b: name(e.targetId) }), cls: '' };
  if (e.type === 'field_aid') {
    return { text: tr('jl.aid', { a: name(e.unitId), b: name(e.targetId), n: e.healed }), cls: 'win' };
  }
  // Т.75 (рішення власника 19.11.2026): рядок евакуації — без роду, як рядок під полем бою
  if (e.type === 'evac_unit') {
    return { text: tr('jl.evac', { name: name(e.unitId) }), cls: '' };
  }
  // п23.6 (ADR-0197; рішення власника «Так, ці тексти»): підкріплення якоря Розриву
  if (e.type === 'anchor_call') return { text: tr('jl.anchorCall', { name: name(e.anchorId) }), cls: 'lose' };
  // п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): виклик зграї, друга стадія боса, щит Вартового
  if (e.type === 'nest_call') return { text: tr('jl.nestCall', { name: nm2(e.unitId), n: e.spawned.length }), cls: 'lose' };
  // п30.8 (ADR-0253): «Хвиля Голосу» Аватара — шкода кожному бійцю, якого він бачить
  if (e.type === 'voice_wave') {
    const hits = hitList(e.hits, name);
    return { text: tr('jl.voice', { name: unitSeen(e.unitId) ? name(e.unitId) : tr('jl.voiceFog'), hits }), cls: 'lose' };
  }
  if (e.type === 'boss_stage') return unitSeen(e.unitId) ? { text: tr('jl.bossStage', { name: name(e.unitId) }), cls: 'lose' } : null;
  if (e.type === 'boss_shield')
    return unitSeen(e.unitId) ? { text: tr('jl.bossShield', { name: name(e.unitId), n: e.absorbed }), cls: '' } : null;
  // п29.9 (ADR-0243): «Димова шашка» і «Глушник» (вигляд і звук — п29.10); кидає й вмикає лише боєць загону — його видно;
  // заглушених у тумані не називаємо
  if (e.type === 'smoke') return { text: tr('jl.smoke', { name: name(e.unitId), x: e.center.x, y: e.center.y }), cls: '' };
  if (e.type === 'smoke_end') return { text: tr('jl.smokeEnd'), cls: '' };
  if (e.type === 'jam') {
    const seenTargets = e.targets.filter(unitSeen);
    const who = seenTargets.length > 0 ? seenTargets.map(name).join(', ') : tr('jl.jamNone');
    return { text: tr('jl.jam', { name: name(e.unitId), who }), cls: '' };
  }
  if (e.type === 'jammed') return unitSeen(e.unitId) ? { text: tr('jl.jammed', { name: name(e.unitId) }), cls: 'win' } : null;
  // п33.5 (Т.347; рішення власника): «Диверсія» — заряд і вибух (загиблі — далі рядками death)
  // п55.4г: ті самі речення, що рядок під полем бою (`in.plant.*`), зі значком
  if (e.type === 'charge_planted' && e.ritual)
    return { text: '✹ ' + tr('in.plant.circleDone', { n: e.left }), cls: e.left === 0 ? 'win' : '' }; // п36.7
  if (e.type === 'charge_planted')
    return e.left > 0
      ? { text: '✹ ' + tr('in.plant.done', { name: name(e.unitId), n: e.left }), cls: '' }
      : { text: '✹ ' + tr('in.plant.last', { name: name(e.unitId), n: SABOTAGE_FUSE }), cls: 'win' };
  if (e.type === 'blast')
    return e.killed.length > 0
      ? { text: tr('jl.blast', { names: e.killed.map(name).join(', ') }), cls: 'lose' }
      : { text: tr('jl.blastNone'), cls: 'win' };
  return null; // move / turn / overwatch — не для журналу бою
}

// п19.3: « N» — номер перехоплювача з поля fighter події (є, коли перехоплювачів ≥ 2), інакше порожньо.
function num(e: { fighter?: number }): string {
  return e.fighter !== undefined ? ' ' + e.fighter : '';
}

// п19.3: назва ангара (регіону) події вильоту чи повернення; без поля — north («Шпилі», вузол).
function hangarName(e: { region?: RegionId }): string {
  return REGION_NAMES[e.region ?? 'north'];
}

// п23.6: причина зміни довіри району — слова рядка журналу (зонди — як з п19.2)
const TRUST_REASON: Record<TrustChange['reason'], string> = {
  probe_left: 'зонд відлетів без бою',
  mission_won: 'місію зачищено',
  incident_won: 'інцидент розв’язано',
  incident_lost: 'інцидент провалено',
  incident_missed: 'інцидент пропущено',
  story_choice: 'рішення на сюжетній картці', // п27.3 (ADR-0222; рішення власника «Так, ці тексти»)
  rift_sealed: 'Розрив у районі закрито — район повернувся', // п27.4 (ADR-0223)
};

// П7: чистий фільтр туману; knownDetected веде викликаючий (probe_detected
// додається до набору ДО перевірки probe_landed/probe_left у тому ж batch).
// п30.5 (ADR-0250): log — для парного інциденту (п30.4): обидві появи йдуть у журнал одним рядком на першій.
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function geoEventText(
  e: GeoEvent,
  knownDetected: ReadonlySet<string>,
  log?: readonly GeoEvent[],
  ng: Pick<CampaignState, 'ngPlus'> = {} // п33.6 (Т.348): щабель «Нової гри+» — загроза з множником (ngThreatShown)
): { text: string; cls: string } | null {
  const th = (n: number): number => ngThreatShown(ng, n);
  switch (e.type) {
    case 'day':
      return { text: '— Доба ' + e.day + ' —', cls: '' };
    case 'probe_detected':
      return { text: 'Виявлено зонд Розриву ' + probeNo(e.probeId), cls: '' };
    case 'probe_landed':
      return knownDetected.has(e.probeId)
        ? { text: 'Зонд Розриву ' + probeNo(e.probeId) + ' приземлився — відкрито вікно місії', cls: '' }
        : null;
    case 'probe_left':
      return knownDetected.has(e.probeId) ? { text: 'Зонд Розриву ' + probeNo(e.probeId) + ' відлетів і зник', cls: '' } : null;
    case 'mission_won':
      return { text: 'Місію зачищено ✓', cls: 'win' };
    case 'mission_evacuated': // Т.75 (рішення власника 19.11.2026): у парі до «зачищено ✓» / «втрачено ✗»
      return { text: 'Загін евакуйовано ⇧', cls: '' };
    case 'mission_lost':
      return { text: 'Загін втрачено ✗', cls: 'lose' };
    // п19.3 (ADR-0161; рішення власника «А. Номер»): з полем fighter (перехоплювачів ≥ 2) — номер
    // і ангар; без нього — рядки як у v0.10.0.
    case 'intercept_start':
      return e.fighter !== undefined
        ? {
            text: '✦ Перехоплювач ' + e.fighter + ' піднявся з ангара «' + hangarName(e) + '» на зонд Розриву ' + probeNo(e.probeId),
            cls: '',
          }
        : { text: '✦ Перехоплення: перехоплювач піднявся на зонд Розриву ' + probeNo(e.probeId), cls: '' };
    case 'intercept_engage':
      return { text: '✦ Перехоплювач' + num(e) + ' зблизився із зондом Розриву ' + probeNo(e.probeId) + ' — повітряний бій', cls: '' };
    case 'intercept_break_off':
      return e.fighter !== undefined
        ? { text: '✦ Розрив контакту — перехоплювач ' + e.fighter + ' повертається в ангар', cls: '' }
        : { text: '✦ Розрив контакту — перехоплювач повернувся у вузол «Рубіж»', cls: '' };
    case 'intercept_aborted': {
      const by = e.fighter !== undefined ? ' (перехоплювач ' + e.fighter + ')' : '';
      return {
        text:
          e.reason === 'fighter_damaged'
            ? '✦ Перехоплювач' + num(e) + ' пошкоджений — вимушене переривання бою'
            : e.reason === 'probe_landed'
              ? '✦ Зонд Розриву ' + probeNo(e.probeId) + ' приземлився — перехоплення перервано' + by // Т.49: текст власника з номером зонда
              : '✦ Зонд Розриву ' + probeNo(e.probeId) + ' зник з трекінгу — перехоплення перервано' + by,
        cls: e.reason === 'fighter_damaged' ? 'lose' : '',
      };
    }
    case 'probe_shot_down':
      return { text: '✦ Зонд Розриву ' + probeNo(e.probeId) + ' збитий! На місці падіння — місія', cls: 'win' };
    case 'fighter_returned':
      return e.fighter !== undefined
        ? { text: '✦ Перехоплювач ' + e.fighter + ' повернувся в ангар «' + hangarName(e) + '»', cls: '' }
        : { text: '✦ Перехоплювач повернувся у вузол «Рубіж»', cls: '' };
    case 'fighter_repair_start':
      return { text: '✦ Ремонт перехоплювача' + num(e) + ' оплачено (−' + FIGHTER_REPAIR_COST + ')', cls: 'lose' };
    case 'fighter_repair_done':
      return { text: '✦ Ремонт перехоплювача' + num(e) + ' завершено — знову боєготовий', cls: 'win' };
    // п19.3 (рішення власника «А. Кілька в одному»)
    case 'fighter_assigned':
      return {
        text: '✦ Перехоплювач' + num(e) + ' перебазовано: ангар «' + REGION_NAMES[e.from] + '» → «' + REGION_NAMES[e.to] + '»',
        cls: '',
      };
    // п18.4 (ADR-0156; рішення власника «А. Мінімум»): штурм бази і фінал «Брама Розриву»
    case 'base_assault':
      return { text: '⚠ Штурм вузла «Рубіж»: загроза ' + e.threshold + ' — демони атакують базу.', cls: 'lose' };
    case 'assault_won':
      return { text: 'Штурм бази відбито ✓', cls: 'win' };
    case 'assault_lost':
      return {
        text:
          'Штурм бази не відбито ✗ — втрачено ' +
          (e.money > 0 ? plural(e.money, 'кредит', 'кредити', 'кредитів') + ' і ' : '') +
          'половину складу, загроза +' +
          th(10),
        cls: 'lose',
      };
    case 'gate_lost':
      return { text: 'Брама Розриву встояла ✗ — загроза +' + th(10) + ', повтор через добу', cls: 'lose' };
    case 'campaign_victory':
      return { text: '★ Браму Розриву закрито — перемога (рахунок ' + e.score + ')', cls: 'win' };
    // п27.4 (ADR-0223): друга мета — печаті районів і «Серце Розриву»
    case 'second_goal':
      return { text: '▶ Друга мета: закрийте Розрив у районах — загроза знову росте (' + e.threat + ')', cls: '' };
    case 'rift_sealed':
      return { text: '✓ Розрив у районі «' + REGION_NAMES[e.region] + '» закрито печаттю', cls: 'win' };
    case 'seal_lost':
      return {
        text: 'Печать у районі «' + REGION_NAMES[e.region] + '» не закрито ✗ — загроза +' + th(10) + ', повтор через добу',
        cls: 'lose',
      };
    case 'heart_open':
      return { text: '⚠ Усі печаті закрито — Серце Розриву відкрите', cls: '' };
    case 'heart_lost':
      return { text: 'Серце Розриву встояло ✗ — загроза +' + th(THREAT_HEART_LOST) + ', повтор через добу', cls: 'lose' }; // п30.6
    case 'campaign_victory2':
      return { text: '★ Серце Розриву знищено — друга перемога (рахунок ' + e.score + ')', cls: 'win' };
    // п30.7 (ADR-0252): третя мета «По той бік»
    case 'third_goal':
      return { text: '▶ Третя мета: вилазки по той бік Розриву — загроза знову росте (' + e.threat + ')', cls: '' };
    case 'sortie_won':
      return {
        text:
          '✓ Вилазку ' +
          e.n +
          ' по той бік виграно' +
          (e.over > 0 ? ' — понад ліміт ' + e.over + ' ход., загроза +' + th(e.over * THREAT_PER_EXTRA_TURN) : ''),
        cls: 'win',
      };
    case 'sortie_lost':
      return {
        text:
          'Загін загинув у вилазці ' +
          e.n +
          ' ✗ — загроза +' +
          th(THREAT_BATTLE_LOST + e.over * THREAT_PER_EXTRA_TURN) +
          ', повтор через добу',
        cls: 'lose',
      };
    // п30.8 (ADR-0253): фінал третьої мети «джерело Голосу»
    case 'finale_lost':
      return {
        text: 'Джерело Голосу встояло ✗ — загроза +' + th(THREAT_HEART_LOST + e.over * THREAT_PER_EXTRA_TURN) + ', повтор через добу',
        cls: 'lose',
      };
    case 'campaign_victory3':
      return { text: '★ Аватара Голосу знищено — третя перемога, кампанію завершено (рахунок ' + e.score + ')', cls: 'win' };
    // п36.7 (ADR-0270; рішення власника «Тексти як є · схвалюю»): «Зрада в місті»
    case 'betrayal_start':
      return { text: '⚠ Зрада в місті: культ веде хтось із голів районів', cls: 'lose' };
    case 'rite_spawned':
      return { text: '⚠ Обряд у районі «' + REGION_NAMES[e.region] + '» — вікно ' + INCIDENT_WINDOW_MINUTES / 60 + ' год', cls: '' };
    case 'rite_won':
      return { text: '✓ Обряд у «' + REGION_NAMES[e.region] + '» зірвано', cls: 'win' };
    case 'betrayal_clue':
      return { text: '✓ Слід знімає підозру ' + NAMES_UK[`headFrom.${e.region}`], cls: 'win' };
    case 'rite_lost':
    case 'rite_missed':
      return { text: '✗ Обряд у «' + REGION_NAMES[e.region] + '» не зірвано — загроза +' + th(RITE_THREAT), cls: 'lose' };
    case 'betrayal_ritual':
      return { text: '✗ Ритуал культу — загроза +' + th(RITUAL_THREAT), cls: 'lose' };
    case 'betrayal_accused':
      return e.right
        ? { text: '✓ Звинувачення влучне: ' + traitorWordUk(e.region) + ' — ' + NAMES_UK[`head.${e.region}`], cls: 'win' }
        : {
            text:
              '✗ Хибне звинувачення: ' +
              NAMES_UK[`head.${e.region}`] +
              ' — довіра ' +
              ALLY_DISTRICT_GEN[e.region] +
              ' −' +
              -ACCUSE_TRUST +
              ', загроза +' +
              th(ACCUSE_THREAT),
            cls: 'lose',
          };
    case 'betrayal_finale_lost':
      return { text: '✗ Ритуал не зірвано — загроза +' + th(BETRAYAL_FINALE_LOST) + ', повтор через добу', cls: 'lose' };
    case 'betrayal_victory':
      return { text: '★ Зраду викрито на ' + e.day + '-й добі', cls: 'win' };
    // п40.3 (ADR-0277; рішення власника на картці п40.3): «Облога міста»
    case 'siege_start':
      return { text: '⚑ Облога міста: втримати ' + SIEGE_DAYS + ' діб', cls: 'lose' };
    case 'storm_spawned':
      return { text: '⚠ Штурм району «' + REGION_NAMES[e.region] + '» — вікно ' + INCIDENT_WINDOW_MINUTES / 60 + ' год', cls: '' };
    case 'storm_won':
      return { text: '✓ Штурм у «' + NAMES_UK[`regionIn.${e.region}`] + '» відбито', cls: 'win' };
    case 'storm_lost':
    case 'storm_missed':
      return {
        text:
          '✗ Штурм у «' +
          NAMES_UK[`regionIn.${e.region}`] +
          '» не відбито — загроза +' +
          th(SIEGE_STORM_THREAT) +
          ', довіра −' +
          -SIEGE_STORM_TRUST,
        cls: 'lose',
      };
    case 'siege_assault':
      return { text: '⚔ Облога: штурм бази, доба ' + SIEGE_ASSAULT_DAYS[e.n - 1], cls: 'lose' };
    case 'last_stand_open':
      return { text: '◎ Остання оборона відкрита', cls: '' };
    case 'last_stand_lost':
      return { text: '✗ Остання оборона програна — загроза +' + th(LAST_STAND_LOST) + ', повтор через добу', cls: 'lose' };
    case 'siege_victory':
      return { text: '★ Місто втримано на ' + e.day + '-й добі', cls: 'win' };
    // п19.2 (ADR-0159 п. 11; рішення власника «А. Обидва напрями, і невиявлені», «А. …вийшов…»)
    // п23.6 (ADR-0197; рішення власника «Так, ці тексти»): причина з подій інциденту — свої слова
    case 'region_trust':
      return e.delta < 0
        ? { text: '▼ Довіра «' + REGION_NAMES[e.region] + '» −' + -e.delta + ' → ' + e.trust + ': ' + TRUST_REASON[e.reason], cls: 'lose' }
        : { text: '▲ Довіра «' + REGION_NAMES[e.region] + '» +' + e.delta + ' → ' + e.trust + ': ' + TRUST_REASON[e.reason], cls: 'win' };
    // п23.6 (ADR-0197; рішення власника «Так, ці тексти»): інциденти районів — без радара, як і на мапі
    case 'incident_spawned': {
      const other = e.pair === undefined ? undefined : log?.find((o) => o.type === 'incident_spawned' && o.incidentId === e.pair);
      if (other !== undefined && other.type === 'incident_spawned') {
        if (log!.indexOf(other) < log!.indexOf(e)) return null; // другий з пари — уже в рядку першого
        return {
          text:
            '⚠ Парний інцидент: «' +
            REGION_NAMES[e.region] +
            '» — ' +
            INCIDENT_WORD[e.incident] +
            ', «' +
            REGION_NAMES[other.region] +
            '» — ' +
            INCIDENT_WORD[other.incident] +
            ' — ' +
            INCIDENT_WINDOW_MINUTES / 60 +
            ' год, встигнете лише один',
          cls: '',
        };
      }
      return {
        text:
          '⚠ Інцидент у районі «' +
          REGION_NAMES[e.region] +
          '»: ' +
          INCIDENT_WORD[e.incident] +
          ' — ' +
          INCIDENT_WINDOW_MINUTES / 60 +
          ' год',
        cls: '',
      };
    }
    case 'incident_won':
      return { text: 'Інцидент у «' + REGION_NAMES[e.region] + '» розв’язано ✓', cls: 'win' };
    case 'incident_lost':
      return { text: 'Інцидент у «' + REGION_NAMES[e.region] + '» провалено ✗', cls: 'lose' };
    case 'incident_missed':
      // п30.4 (ADR-0249): пропущено, бо загін пішов на парний інцидент; п30.5 (ADR-0250, аудит PR #626 (5)): остаточний текст
      return {
        text: 'Інцидент у «' + REGION_NAMES[e.region] + '» пропущено' + (e.paired ? ' — загін пішов на парний' : '') + ' ✗',
        cls: 'lose',
      };
    case 'region_out':
      return { text: '✗ Район «' + REGION_NAMES[e.region] + '» вийшов — його частки дотації більше немає', cls: 'lose' };
    case 'probe_spawned':
    case 'probe_move':
      return null; // приховано туманом
    case 'intercept_move':
    case 'intercept_round':
    case 'campaign_defeat':
    case 'story_choice':
      return null; // у журнал міста не пишуться (до Т.503 — гілкою default)
  }
}

// П4.5: чистий перетворювач події економіки → рядок журналу (для юніт-тестів).
export function economyEventText(e: EconomyEvent): { text: string; cls: string } {
  switch (e.type) {
    case 'allowance':
      return { text: 'Дотація за добу ' + e.day + ': +' + e.amount, cls: '' };
    case 'mission_bonus':
      return { text: 'Премія за місію (' + e.kind + '): +' + e.amount, cls: 'win' };
    // П7.6: премія за збиття НЛО у повітрі перехопленням (SHOT_DOWN_BONUS, ADR-0032).
    case 'shot_down_bonus':
      return { text: 'Збиття у повітрі (' + e.kind + '): +' + e.amount, cls: 'win' };
    // п23.4 (ADR-0195): премія за виграний інцидент району
    case 'incident_bonus':
      return { text: 'Премія за інцидент: +' + e.amount, cls: 'win' };
    // п27.2 (ADR-0221): кредити з вибору на сюжетній картці; п27.3 (ADR-0222): текст — рішення власника «Так, ці тексти»
    case 'story_bonus':
      return { text: 'Сюжетна картка: +' + e.amount, cls: 'win' };
    case 'spend':
      return { text: 'Витрати: −' + e.amount, cls: 'lose' };
  }
}

// П11.6 (ADR-0058): чистий перетворювач події науки → рядок журналу (для
// юніт-тестів); null — не для гравця. Утримання і штрафні звільнення — classe
// 'lose' (кредити й втрати), вербування/потік/завершення — 'win'.
// П12.6 (ADR-0064): термінологія Розриву — техноманти, потік, протоколи;
// назви протоколів — з каталогу ядра (ключі — не відображення).
// recruit — готова «Казарма» дала новобранця (рахує drainResearchLog за лічильником плану бази).
export function researchEventText(e: ResearchEvent, recruit = false): { text: string; cls: string } | null {
  switch (e.type) {
    case 'hire':
      return { text: '⚑ Техноманта вербовано: ' + e.name, cls: 'win' };
    case 'fire':
      return { text: '⚑ Техноманта звільнено: ' + e.name, cls: '' };
    case 'salary':
      return { text: '⚑ Утримання техномантів (доба ' + e.day + '): −' + e.amount, cls: 'lose' };
    case 'salary_shortfall':
      return { text: '✗ Не вистачило на утримання (доба ' + e.day + '): звільнено ' + e.fired.join(', '), cls: 'lose' };
    case 'points':
      return { text: '⚑ Потік: +' + e.amount + ' (доба ' + e.day + ')', cls: 'win' };
    case 'project_started':
      return { text: '⚑ Протокол розпочато: ' + projectName(e.id), cls: '' };
    case 'project_completed':
      return { text: '⚑ Протокол завершено: ' + projectName(e.id) + ' ✓', cls: 'win' };
    case 'trophies': {
      // п18.5 (ADR-0157): трофеї виграної місії — типи порядком BASE_KINDS, назви з ядра
      const parts = BASE_KINDS.filter((k) => (e.gained[k] ?? 0) > 0).map((k) => ENEMY_KINDS[k].name.toLowerCase() + ' +' + e.gained[k]);
      if ((e.gained.champion ?? 0) > 0) parts.push('чемпіон +' + e.gained.champion); // п22.6 (ADR-0188)
      return { text: '⚑ Трофеї: ' + parts.join(', '), cls: 'win' };
    }
    case 'module': // п22.5 (ADR-0187): модуль бази; рівень — римською, як «Тактична мережа I / II»
      return {
        text: '⚑ Модуль бази: «' + MODULES[e.id].name + '»' + (moduleMaxLevel(e.id) > 1 ? ' ' + ROMAN[e.level] : '') + ' ✓',
        cls: 'win',
      };
    case 'build': // п25.2 (ADR-0208): будівництво приміщення почато; рівень — римською, як модулі
      return { text: '⚒ Будівництво: «' + ROOMS[e.kind].name + '»' + roomLevelText(e.kind, e.level) + ' — готове за добу', cls: '' };
    case 'built': // аудит PR #575: «Казарма» — і новобранець (якщо рівень новий, base.ts — лічильник recruited)
      return {
        text:
          '⚑ Приміщення готове: «' +
          ROOMS[e.kind].name +
          '»' +
          roomLevelText(e.kind, e.level) +
          ' ✓' +
          (recruit ? ' — новобранець у ростері' : ''),
        cls: 'win',
      };
    case 'demolish':
      return { text: '⚒ Знесено: «' + ROOMS[e.kind].name + '»', cls: '' };
  }
}

const ROMAN = ['', 'I', 'II', 'III'];

// п29.8 (аудит PR #617): зброя з модулем — « з «Магазин»» у рядках видачі, зняття й повернення загиблого
const withMod = (mod: WeaponModId | undefined): string => (mod === undefined ? '' : ' з «' + itemName(mod) + '»');

// П11.6 (ADR-0058): чистий перетворювач події «Кузні» → рядок журналу (для
// юніт-тестів); null — не для гравця. Оперативник — за id (ростер журналу не
// відображає; ім'я видно в панелі ростеру). Виготовлення — 'win', втрата
// екіпірування загиблого — 'lose' (перма-смерть).
// П12.6 (ADR-0064): «Кузня»; назви предметів — з каталогу ядра.
export function workshopEventText(e: WorkshopEvent): { text: string; cls: string } | null {
  switch (e.type) {
    case 'order':
      return { text: '⚑ Кузня: замовлено «' + itemName(e.id) + '» — ' + ticksText(e.ticks), cls: '' };
    case 'produced':
      return { text: '⚑ Кузня: виготовлено «' + itemName(e.id) + '» → склад ✓', cls: 'win' };
    case 'equip':
      return { text: '⚑ Кузня: ' + e.soldierId + ' споряджено «' + itemName(e.id) + '»' + withMod(e.mod), cls: '' };
    case 'unequip':
      return { text: '⚑ Кузня: з ' + e.soldierId + ' знято «' + itemName(e.id) + '»' + withMod(e.mod) + ' → склад', cls: '' };
    case 'equipment_lost':
      return {
        text:
          '✗ Витратники ' +
          e.soldierId +
          ' втрачено разом із оперативником (' +
          e.items.map((k) => itemName(equipKeyItem(k))).join(', ') +
          ')',
        cls: 'lose',
      };
    case 'equipment_returned':
      return {
        text:
          '⚑ Кузня: спорядження ' +
          e.soldierId +
          ' повернуто на склад (' +
          e.items.map((k) => itemName(k)).join(', ') +
          withMod(e.mod) +
          ')',
        cls: '',
      };
    case 'gun_module_installed':
      return { text: '⚑ Кузня: гарматний модуль встановлено на перехоплювач' + num(e), cls: '' };
    case 'gun_module_removed':
      return { text: '⚑ Кузня: гарматний модуль знято з перехоплювача' + num(e) + ' → склад', cls: '' };
    // п19.3 (ADR-0161; рішення власника «А. З ангаром»)
    case 'interceptor_order':
      return { text: '⚑ Кузня: замовлено «Перехоплювач» для ангара «' + REGION_NAMES[e.region] + '» — ' + ticksText(e.ticks), cls: '' };
    case 'interceptor_produced':
      return { text: '⚑ Кузня: перехоплювач ' + e.fighter + ' виготовлено → ангар «' + REGION_NAMES[e.region] + '» ✓', cls: 'win' };
    case 'store_lost':
      return null; // п18.4: утрату складу називає рядок штурму (geoEventText, assault_lost)
    // п22.5 (ADR-0187): казан алхіміка; п27.7 (ADR-0226, 247 (а)): рядок — «Алхімічна», як приміщення бази
    case 'brew':
      return {
        text: '⚑ Алхімічна: вариться «' + itemName(e.id) + '»' + (e.count > 1 ? ' ×' + e.count : '') + ' — ' + ticksText(e.ticks),
        cls: '',
      };
    // п29.8 (ADR-0242): модуль на зброї оперативника
    case 'mod_fit':
      return {
        text: '⚑ Кузня: на «' + itemName(e.weapon) + '» ' + (e.soldierId ?? 'на складі') + ' поставлено «' + itemName(e.id) + '»',
        cls: '',
      };
    case 'mod_remove':
      return {
        text: '⚑ Кузня: з «' + itemName(e.weapon) + '» ' + (e.soldierId ?? 'на складі') + ' знято «' + itemName(e.id) + '» → склад',
        cls: '',
      };
    case 'brewed':
      return { text: '⚑ Алхімічна: зварено «' + itemName(e.id) + '»' + (e.count > 1 ? ' ×' + e.count : '') + ' → склад ✓', cls: 'win' };
  }
}

// п22.6 (ADR-0188): рядки старту бою про виводок і чемпіона (журнал бою, після рядка «▶ …»).
export function broodLines(units: readonly Unit[]): string[] {
  const aliens = units.filter((u) => u.side === 'alien' && u.brood !== undefined);
  if (aliens.length === 0) return [];
  const ids = BROOD_IDS.filter((b) => aliens.some((u) => u.brood === b));
  // особливість — лише в рядку, де в бою є її носій (п22.6: демони — лише вигляд, `broodCarrier`)
  const named = (b: BroodId): string => {
    const carrier = aliens.some((u) => u.brood === b && !u.champion && broodCarrier(u));
    return tr('jl.brood.name', { name: broodText(b) }) + (carrier ? (ids.length === 1 ? ': ' : ' ') + broodEffectOfText(b) : '');
  };
  const lines = [ids.length === 1 ? tr('jl.brood.one', { b: named(ids[0]) }) : tr('jl.brood.many', { list: ids.map(named).join(', ') })];
  const c = aliens.find((u) => u.champion);
  if (c?.brood !== undefined)
    lines.push(
      tr('jl.champion', { name: unitNameText(c.name), hp: c.maxHp, brood: broodText(c.brood), effect: String(broodEffectText(c)) })
    );
  return lines;
}

// п55.4г (Т.540): рядок втрати бійця мовою інтерфейсу (`lossLine` ядра — українською, для тестів ядра)
export function lossLineText(l: LossRecord): string {
  return tr('jl.loss', {
    rank: rankText(l.rank).toLowerCase(),
    callsign: callsignText(l.callsign),
    missions: tr('jl.loss.missions', { n: l.missions }),
    kills: tr('jl.loss.kills', { n: l.kills }),
  });
}

// п25.2: рівень приміщення римською (« II»); вид з одним рівнем — без рівня.
function roomLevelText(kind: Parameters<typeof roomMaxLevel>[0], level: number): string {
  return roomMaxLevel(kind) > 1 ? ' ' + ROMAN[level] : '';
}
