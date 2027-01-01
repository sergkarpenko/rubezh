// пR.2 (ADR-0037): журнал подій (ADR-0027: єдиний журнал з категоріями і
// фільтрами-вкладками) — винесено з main.ts без зміни поведінки. Тут —
// текстові перетворювачі подій ядра (geo/economy/combat → рядки журналу;
// П7: чисті функції для юніт-тестів), DOM-механіка журналу (записи,
// кеп 80, фільтри) і seen-трекінг прочитаних подів (drain*). Стан
// застосунку (party/mission) модуль знає лише через Deps-інтерфейс.

import { ROBOT_ID } from '../core/robot';
import { ACCUSE_THREAT, ACCUSE_TRUST, BETRAYAL_FINALE_LOST, RITE_THREAT, RITUAL_THREAT } from '../core/betrayal';
import { LAST_STAND_LOST, SIEGE_ASSAULT_DAYS, SIEGE_DAYS, SIEGE_STORM_THREAT, SIEGE_STORM_TRUST } from '../core/siege';

import { type RegionId, type TrustChange } from '../core/regions';
import { INCIDENT_WINDOW_MINUTES } from '../core/incidents';
import { incidentWord } from './incidents-panel';
import { THREAT_BATTLE_LOST, THREAT_HEART_LOST, THREAT_PER_EXTRA_TURN, ngThreatShown, type CampaignState } from '../core/campaign'; // п30.6 (ADR-0251); п30.7 — вилазка
import type { GeoEvent } from '../core/geo';
import { missionTargets } from '../core/geo';
import { fighterMaxHp, pilotLevel, FIGHTER_REPAIR_COST } from '../core/intercept';
import { guardDoubleTap } from './double-tap';
import { pilotRankText } from './pilot';
import type { EconomyEvent } from '../core/economy';
// П11.6 (ADR-0058): події науки і «Кузні» → журнал (категорія «База»).
import type { ResearchEvent } from '../core/research';
import { equipKeyItem, type ItemId, type WorkshopEvent } from '../core/workshop';
import type { WeaponModId } from '../core/weapons';
import { moduleMaxLevel, roomMaxLevel } from '../core/base';
import { EVAC_AP_COST, WEB_AP, type GameEvent, type ShotMode, type Unit } from '../core/combat';
import { SABOTAGE_FUSE } from '../core/mission'; // п33.5 (Т.347)
import { soundOrder } from './audio';
import { BROOD_IDS, broodCarrier, type BroodId } from '../core/broods';
import { TROPHY_KINDS } from '../core/enemies';
import { claimHint, type Party } from '../core/save';
import { el } from './dom';
import { isFeminineName, isNeuterName, lowerNoun, probeNo, regionIn, regionName, ticksText } from './text';
import { headNom, traitorWord } from './betrayal-texts';
import { JOURNAL_ENTRY_ICON_PX, journalIcon } from './journal-icon';
import { esc } from './enemy-menu';
import { t as tr } from './i18n';
import {
  broodEffectOfText,
  broodEffectText,
  broodText,
  callsignText,
  enemyText,
  itemText,
  probeKindText,
  projectText,
  rankText,
  scientistNameText,
  unitNameText,
} from './core-names';
import type { LossRecord } from '../core/career';

// Підпис режиму пострілу в рядку (той самий, що в підказках вводу бою, п55.4д).
const modeText = (mode: ShotMode): string => tr(`in.mode.${mode}`);
// Рід імені для дієслова (`.m` / `.f` / `.n`; середній — лише там, де є ключ `.n`).
const gender = (name: string): 'm' | 'f' | 'n' => (isNeuterName(name) ? 'n' : isFeminineName(name) ? 'f' : 'm');

// ADR-0027: категорії записів єдиного журналу (фільтри-вкладки).
// П11.6 (ADR-0058): «База» — події науки (а з П11.6-серії — і цеху).
export type LogCat = 'geo' | 'econ' | 'battle' | 'base';
export type LogFilter = 'all' | LogCat;

// ADR-0364 п. 16: куди веде рядок журналу — «Кузня» на готовому виробі чи рядок зонда в «Операціях»
export type JournalTarget = { kind: 'forge'; item: ItemId | 'interceptor' } | { kind: 'probe'; id: string };

// Залежності від шару застосунку (main.ts): джерела подій і назви юнітів.
export interface JournalDeps {
  geoLog(): readonly GeoEvent[]; // події геосцени (туман: knownDetected веде журнал)
  econLog(): readonly EconomyEvent[]; // події економіки
  battleLog(): readonly GameEvent[] | null; // події бою; null — бою нема
  researchLog(): readonly ResearchEvent[]; // П11.6: події науки (ADR-0058)
  workshopLog(): readonly WorkshopEvent[]; // П11.6: події цеху (ADR-0058)
  unitName(id: string): string; // назва юніта бою для тексту пострілів
  isMelee?(id: string): boolean; // п17.5: стрілець б'є впритул (гончак) — у дужках «кігті», а не режим
  robotAt?(): { x: number; y: number } | undefined; // клітинка «Борсука» в бою
  cellSeen?(p: { x: number; y: number }, at: number): boolean; // at — місце події в журналі бою; п26.5: клітинку видно загону (поява з розриву в тумані — «ворог»)
  unitSeen?(id: string, at: number): boolean; // п29.3 (аудит PR #612): юніта видно загону (не в тумані й не невидимий привид)
  onGeoEvent(e: GeoEvent): void; // П7.5 (ADR-0032): анімації перехоплення з geo-подій
  // П11.7 (ADR-0059): звуки — там, де журнал уже бачить подію (без дублювання
  // умов); опціональні, щоб ізоляція звуку лишалась тривіальною (критерій 1).
  onBattleSound?(e: GameEvent): void; // постріл/влучання/смерть з подій бою
  // п61.3 (ADR-0318 п. 1): репліки нових подій бою `[from, to)` — індекс останньої події дії → рядок (src/ui/bark-view.ts)
  battleBarks?(log: readonly GameEvent[], from: number, to: number): ReadonlyMap<number, string>;
  onGeoSound?(e: GeoEvent): void; // виявлення НЛО, результат місії
  onResearchSound?(e: ResearchEvent): void; // п27.6: приміщення готове, протокол завершено
  party(): Party; // П9.2: прапорці підказок живуть у Party (сейв-сумісні, ADR-0026)
  isEvacOperative?(id: string): boolean; // Т.72: юніт із цим id — оперативник гравця в бою з клітинками висадки; без цієї залежності підказки немає
  onAdd?(): void; // Т.268 (ADR-0219): новий запис — значок журналу оновлює лічильник
  // п52.2 (ADR-0293): бюст юніта бою рядком HTML (оперативник — portraitHtml, ворог — обличчя атласу); null — без бюста (рядок текстом)
  unitFace?(id: string): string | null;
  target?: { live(t: JournalTarget): boolean; go(t: JournalTarget): void }; // ADR-0364 п. 16: чи ціль ще є і перехід до неї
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
  filter(): LogFilter; // п58.3: поточний фільтр (бій вмикає «Бій» і повертає цей)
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
  // ADR-0364 п. 16: рядок з ціллю, що ще є, — кнопка, решта — текст; кличе renderAll
  syncTargets(): void;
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
  // п68.3 (ADR-0331 п. 4): звання пілотів, про які журнал уже знає (id машини → позивний і звання з досвіду), —
  // запис «оберіть навичку» лише на підвищенні після збиття, не при завантаженні сейву зі званнями
  const ranks = new Map<number, { callsign: string; level: number }>();
  let unread = 0; // Т.268: нові записи, яких гравець ще не бачив
  const lines = new WeakMap<object, string>(); // Т.414: подія → її рядок (плашка зупинки часу)
  // п57.2 (#952): id оперативника → ім'я. Журнал пам'ятає загін сам: загиблого ядро прибирає з ростеру
  // раніше, ніж журнал виводить equipment_lost / equipment_returned.
  const names = new Map<string, string>();
  const remember = (p: Party): void => {
    for (const s of p.roster.soldiers) names.set(s.id, s.name);
  };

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
    ic.append(journalIcon(cat, JOURNAL_ENTRY_ICON_PX, 'j-ic-img'));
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

  function journal(text: string, cls = '', cat: LogCat = 'geo', face?: string, at?: number, absorbedBy = false): HTMLLIElement {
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
    return li;
  }

  let links: { li: HTMLLIElement; target: JournalTarget }[] = [];
  function link(li: HTMLLIElement, target: JournalTarget | undefined): void {
    if (target !== undefined) links.push({ li, target });
  }
  function syncTargets(live: (t: JournalTarget) => boolean = (t) => deps.target?.live(t) ?? false): void {
    links = links.filter((l) => l.li.isConnected); // записи за кепом 80
    for (const { li, target } of links) {
      const was = li.querySelector('.j-go');
      if (live(target) === (was !== null)) continue;
      if (was !== null) {
        was.replaceWith(...was.childNodes);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'j-go';
      b.append(li.lastChild!); // текст запису — останнім вузлом (journal)
      b.onclick = (ev) => {
        if (deps.target?.live(target) !== true) return;
        guardDoubleTap(ev); // під журналом — «Замовити», «Перехопити»: другий клік подвійного тапу натиснув би їх
        deps.target.go(target);
      };
      li.append(b);
    }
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
  // група ходу: роздільник згори, рядки ходу під ним (новіші — вище), групи — новіші вище
  function turnGroup(t: Tile): void {
    if (t.turn === null) return;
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
  // п61.3 (ADR-0318 п. 1): репліка — рядком у плитці бою, після рядків своєї дії; «промах ×N» нею переривається
  function barkRow(text: string): void {
    const t = openTile();
    turnGroup(t);
    const row = document.createElement('div');
    row.className = 'j-row j-bark';
    row.textContent = text;
    (t.cur ?? t.rows).prepend(row);
    summarize(t);
    t.miss = null;
  }
  function battleRow(e: GameEvent, msg: { text: string; cls: string }): void {
    const t = openTile();
    if (e.type === 'shot') {
      t.nShots += 1;
      if (e.hit) t.nHits += 1;
    }
    turnGroup(t);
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
    const what =
      t.nShots > 0 ? tr('jl.shots', { n: t.nShots }) : tr('jl.events', { n: t.rows.querySelectorAll('.j-row:not(.j-bark)').length });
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
      const msg = geoEventText(e, knownDetected, log, p.campaign, callOf(p)); // п33.6: загроза — з множником щабля НГ+
      if (msg) {
        // п52.2 (ADR-0293): підсумок місії зонда — у плитці бою, не окремим записом
        const result = e.type === 'mission_won' || e.type === 'mission_evacuated' || e.type === 'mission_lost';
        // у «Усе» — лише в плитці; у вкладці «Геосцена» — окремим записом, як досі (ADR-0027)
        link(journal(msg.text, msg.cls, 'geo', undefined, e.minute, result && absorbed('geo', msg.text)), geoTarget(e));
        lines.set(e, msg.text);
      }
      if (e.type === 'probe_shot_down') noteRankUp(p, e.fighter, e.minute);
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

  // п68.3 (ADR-0331 п. 4): збиття підняло звання пілота, а навичку цього звання ще не обрано — запис
  // ««Вектор» — Ас: оберіть навичку в «Ангарі»». Без поля fighter (одна машина) — перша. Машина, якої журнал ще не
  // бачив (куплена після прийняття партії), — від Курсанта.
  function noteRankUp(p: Party, fighterId: number | undefined, minute: number): void {
    const f = fighterId === undefined ? p.intercept.fighters[0] : p.intercept.fighters.find((x) => x.id === fighterId);
    if (f === undefined) return;
    const known = ranks.get(f.id);
    const before = known !== undefined && known.callsign === f.pilot.callsign ? known.level : 0;
    const level = pilotLevel(f.pilot);
    ranks.set(f.id, { callsign: f.pilot.callsign, level });
    const pending = (f.pilot.skills?.length ?? 0) + 1; // звання, яке пропонує блок вибору «Ангара» (найраніше без навички)
    if (level <= before || pending > level) return;
    journal(
      tr('pilot.rankUp', { name: tr('shell.quoted', { s: callsignText(f.pilot.callsign) }), rank: pilotRankText(pending) }),
      'win',
      'geo',
      undefined,
      minute
    );
  }

  // П9.2 (Фаза 9): підказки по ходу — один раз за партію, прапорці в Party
  // (сейв-сумісні, ADR-0026). Перевірка стану після дрену подій покриває всі
  // шляхи, якими умова стає істинною: виявлення НЛО, завершення ремонту,
  // завантаження сейву. Туман не порушуємо: умови лише за виявленими НЛО.
  function maybeHints(p: Party): void {
    // «Можна перехопити»: виявлений НЛО у повітрі + боєготовий винищувач (п19.4: будь-який)
    if (
      p.intercept.fighters.some((f) => f.status === 'на базі' && f.hp === fighterMaxHp(f)) &&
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
    const barks = deps.battleBarks?.(log, seenBattleLog, log.length);
    for (; seenBattleLog < log.length; seenBattleLog++) {
      const e = log[seenBattleLog];
      const at = seenBattleLog;
      let msg = battleEventText(
        e,
        deps.unitName,
        deps.isMelee,
        (p) => deps.cellSeen?.(p, at) ?? true,
        (id) => deps.unitSeen?.(id, at) ?? true,
        deps.robotAt?.()
      );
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
      const bark = barks?.get(seenBattleLog);
      if (bark !== undefined) barkRow(bark);
      // П11.7 (ADR-0059): постріл/влучання/смерть → звук (drain-контур журналу); п27.6 — пачкою в порядку `soundOrder`;
      // #816: подію з кадром черги анімацій озвучує кадр у мить старту (main.ts), журнал — лише решту
      // п75.3 (аудит PR #1236): подія, рядок якої сховав туман, не видає ворога й звуком
      if (msg !== null || !FOGGED.has(e.type)) batch.push(e);
      // Т.72: перше поранення чи смерть оперативника в бою з клітинками висадки — підказка «Можна евакуюватись», один раз за партію.
      const op = deps.isEvacOperative ?? (() => false);
      const evacHurt =
        (e.type === 'shot' && e.hit && e.damage > 0 && op(e.targetId)) ||
        (e.type === 'death' && op(e.unitId)) ||
        ((e.type === 'grenade' || e.type === 'jet') && e.hits.some((h) => h.damage > 0 && op(h.unitId)));
      if (evacHurt && claimHint(deps.party().hints, 'evac')) {
        journal(tr('main.evacHint', { ap: EVAC_AP_COST }), '', 'battle');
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
    remember(deps.party()); // п57.2 (аудит): живі — свіжим ростером щоразу; загиблі — з пам'яті
    for (; seenWorkshopLog < log.length; seenWorkshopLog++) {
      const e = log[seenWorkshopLog];
      const msg = workshopEventText(e, (id) => names.get(id) ?? tr('gj.someone'));
      if (msg) {
        link(journal(msg.text, msg.cls, 'base'), workshopTarget(e));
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
    names.clear(); // п57.2: імена — лише загону цієї партії
    remember(p);
    ranks.clear(); // п68.3: звання пілотів — з точки входу
    for (const f of p.intercept.fighters) ranks.set(f.id, { callsign: f.pilot.callsign, level: pilotLevel(f.pilot) });
    group = null; // п52.2: нова чи завантажена партія — нова група записів
    tile = null;
    lastTile = null;
    absorb = { geo: false, econ: false };
    syncTargets(() => false); // записи попередньої партії: той самий id зонда тут — інший зонд
    links = [];
  }

  return {
    add: journal,
    battleLine,
    endBattle,
    setFilter: setLogFilter,
    filter: () => logFilter,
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
    syncTargets: () => syncTargets(),
  };
}

// ADR-0364 п. 16: зонд — виявлено, приземлився, збитий; виріб «Кузні» — готовий (зварене — справа «Алхімічної»)
function geoTarget(e: GeoEvent): JournalTarget | undefined {
  const at = e.type === 'probe_detected' || e.type === 'probe_landed' || e.type === 'probe_shot_down';
  return at ? { kind: 'probe', id: e.probeId } : undefined;
}
function workshopTarget(e: WorkshopEvent): JournalTarget | undefined {
  if (e.type === 'produced') return { kind: 'forge', item: e.id };
  return e.type === 'interceptor_produced' ? { kind: 'forge', item: 'interceptor' } : undefined;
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

// Події, для яких `battleEventText` дає null лише тоді, коли загін ворога не бачить: ворог у тенетах бійця, стрибок
// Мерехтуна, «Оберіг» і лікування заклинача. (Решта подій без рядка звук має.)
const FOGGED: ReadonlySet<GameEvent['type']> = new Set(['web_caught', 'blink', 'ward', 'mend']);

// П7: чистий перетворювач події бою → рядок журналу; null — не для гравця.
// п17.5 (рішення власника «А. Удар без трасера, «(кігті)»»): удар гончака — «(кігті)» замість режиму.
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function battleEventText(
  e: GameEvent,
  name: (id: string) => string,
  melee: (id: string) => boolean = () => false,
  seen: (p: { x: number; y: number }) => boolean = () => true, // п26.5 (ADR-0217): поза оглядом — без імені
  unitSeen: (id: string) => boolean = () => true, // п29.3 (аудит PR #612): невидимий чи в тумані — «ворог» / без рядка
  robotAt: { x: number; y: number } = { x: 0, y: 0 } // ADR-0381 п. 35: де знищено «Борсука» — подія клітинки не має
): { text: string; cls: string } | null {
  if (e.type === 'shot') {
    const how = melee(e.shooterId) ? tr('jl.claws') : modeText(e.mode);
    const res = e.hit ? (e.damage > 0 ? '−' + e.damage : tr('jl.shield')) : tr('jl.miss'); // п22.5: шкода 0 — лише «Щит»
    return { text: tr('jl.shot', { a: name(e.shooterId), b: name(e.targetId), how, res }), cls: '' };
  }
  if (e.type === 'death' && e.unitId === ROBOT_ID) return { text: tr('jl.robotDown', robotAt), cls: 'lose' };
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
    // ADR-0368 п. 47: міна «Кріт» і «Пастка Розриву» — свої рядки
    if (e.mine) return { text: tr('jl.moleBlast', at), cls: '' };
    if (e.trap) return { text: tr('jl.trapBlast', at), cls: 'lose' };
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
      // ADR-0379 п. 17: Око по «Жайвору», боєць по Погляду Розриву
      text: tr(e.trap ? 'jl.trapShot' : e.lark ? 'jl.larkShot' : e.sight ? 'jl.sightShot' : 'jl.barrelShot', {
        name: name(e.shooterId),
        mode: modeText(e.mode),
        res: e.hit ? tr('jl.hit') : tr('jl.miss'),
      }),
      cls: '',
    };
  // ADR-0371 п. 45: пара ⚑ «Засліну» — свій рядок; один ⚑ — чинний
  if (e.type === 'reinforce_warn') return { text: tr(e.twin ? 'jl.riftTwin' : 'jl.reinforceWarn'), cls: 'lose' };
  if (e.type === 'rift_known') return { text: tr('jl.riftKnown'), cls: 'win' };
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
  // п63.3 (Т.616, ADR-0323 п. 19; картка власника п63.3): стрибок Мерехтуна — лише видимий (звідки чи куди), туман його не видає
  // п75.3 (ADR-0352 п. 16): вироби зі здобичі — свої рядки; ворога в тенетах бійця туман не видає
  if (e.type === 'loot') return { text: tr('jl.loot', { name: name(e.unitId), item: itemText(e.id), n: e.bonus }), cls: '' };
  if (e.type === 'blink' && e.own) return { text: tr('jl.blinkOwn', { name: name(e.unitId) }), cls: '' };
  if (e.type === 'web' && e.own) return { text: tr('jl.web', { name: name(e.unitId) }), cls: '' };
  if (e.type === 'web_caught' && e.own)
    return unitSeen(e.unitId) ? { text: tr('jl.webCaught', { name: name(e.unitId), ap: WEB_AP }), cls: 'win' } : null;
  if (e.type === 'unveil' && e.own) return { text: tr('jl.cloakOff', { name: name(e.unitId) }), cls: '' };
  if (e.type === 'blink') return seen(e.from) || seen(e.to) ? { text: tr('jl.blink', { name: name(e.unitId) }), cls: 'lose' } : null;
  if (e.type === 'shard_pick') return { text: tr('jl.shardPick', { name: name(e.unitId) }), cls: 'win' };
  // п70.3 (Т.668, ADR-0333 п. 6): тенета видно обом сторонам, а Ткача в тумані не названо; зв'язок «Ретранслятора»
  if (e.type === 'web') return { text: tr('jl.web', { name: unitSeen(e.unitId) ? name(e.unitId) : tr('jl.foe') }), cls: 'lose' };
  if (e.type === 'web_caught') return { text: tr('jl.webCaught', { name: name(e.unitId), ap: WEB_AP }), cls: 'lose' };
  if (e.type === 'web_end') return { text: tr('jl.webEnd'), cls: '' };
  if (e.type === 'relay_link') return { text: tr('jl.relayLink', { n: e.held, need: e.need }), cls: 'win' };
  if (e.type === 'relay_lost') return { text: tr('jl.relayLost'), cls: 'lose' };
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
  if (e.type === 'evac_unit' && e.unitId === ROBOT_ID) return { text: tr('jl.robotOut'), cls: '' };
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
  // ADR-0366 п. 23: запускає лише боєць загону
  if (e.type === 'skylark') return { text: tr('jl.skylark', { name: name(e.unitId), x: e.pos.x, y: e.pos.y }), cls: '' };
  if (e.type === 'skylark_end')
    return e.shot ? { text: tr('jl.larkDown', { x: e.pos.x, y: e.pos.y }), cls: 'lose' } : { text: tr('jl.skylarkEnd'), cls: '' };
  // ADR-0379 п. 13, 17: рядки знака гравець бачить завжди; заклинача, якого загін не бачить, не названо
  if (e.type === 'rift_sight') {
    const who = unitSeen(e.unitId) ? name(e.unitId) : tr('jl.foe');
    return { text: tr('jl.sight', { name: who, x: e.pos.x, y: e.pos.y }), cls: 'lose' };
  }
  if (e.type === 'rift_sight_end') return { text: tr('jl.sightEnd'), cls: e.shot ? 'win' : '' };
  // ADR-0368 п. 31, 47: свої міни гравець знає й у тумані; непоміченої пастки події не називають
  if (e.type === 'mole') return { text: tr('jl.mole', { name: name(e.unitId), x: e.pos.x, y: e.pos.y }), cls: '' };
  if (e.type === 'mole_lost') return { text: tr('jl.moleLost', { x: e.pos.x, y: e.pos.y }), cls: '' };
  if (e.type === 'trap_seen') {
    const at = { x: e.pos.x, y: e.pos.y };
    return { text: e.unitId === undefined ? tr('jl.trapSeenLark', at) : tr('jl.trapSeen', { ...at, name: name(e.unitId) }), cls: '' };
  }
  if (e.type === 'trap_cleared') return { text: tr('jl.trapCleared'), cls: 'win' };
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

// п69.3 (Т.662): позивний машини за id — для рядків ланки в журналі; машини вже немає — номер.
export function callOf(p: Pick<Party, 'intercept'>): (id: number) => string {
  return (id) => {
    const f = p.intercept.fighters.find((x) => x.id === id);
    return f === undefined ? String(id) : callsignText(f.pilot.callsign);
  };
}

// п19.3: « N» — номер перехоплювача з поля fighter події (є, коли перехоплювачів ≥ 2), інакше порожньо.
function num(e: { fighter?: number }): string {
  return e.fighter !== undefined ? ' ' + e.fighter : '';
}

// п19.3: назва ангара (регіону) події вильоту чи повернення; без поля — north («Шпилі», вузол).
function hangarName(e: { region?: RegionId }): string {
  return regionName(e.region ?? 'north');
}

// п23.6: причина зміни довіри району — слова рядка журналу (зонди — як з п19.2); п55.4е — ключі `gj.reason.*`
const trustReason = (r: TrustChange['reason']): string => tr(`gj.reason.${r}`);

// П7: чистий фільтр туману; knownDetected веде викликаючий (probe_detected
// додається до набору ДО перевірки probe_landed/probe_left у тому ж batch).
// п30.5 (ADR-0250): log — для парного інциденту (п30.4): обидві появи йдуть у журнал одним рядком на першій.
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function geoEventText(
  e: GeoEvent,
  knownDetected: ReadonlySet<string>,
  log?: readonly GeoEvent[],
  ng: Pick<CampaignState, 'ngPlus'> = {}, // п33.6 (Т.348): щабель «Нової гри+» — загроза з множником (ngThreatShown)
  call: (id: number) => string = String // п69.3 (Т.662): позивний машини для рядків ланки
): { text: string; cls: string } | null {
  const th = (n: number): number => ngThreatShown(ng, n);
  switch (e.type) {
    case 'day':
      return { text: tr('gj.day', { n: e.day }), cls: '' };
    case 'probe_detected':
      return { text: tr('gj.probeDetected', { no: probeNo(e.probeId) }), cls: '' };
    case 'probe_landed':
      return knownDetected.has(e.probeId) ? { text: tr('gj.probeLanded', { no: probeNo(e.probeId) }), cls: '' } : null;
    case 'probe_left':
      return knownDetected.has(e.probeId) ? { text: tr('gj.probeLeft', { no: probeNo(e.probeId) }), cls: '' } : null;
    case 'mission_won':
      return { text: tr('gj.missionWon'), cls: 'win' };
    case 'mission_evacuated': // Т.75 (рішення власника 19.11.2026): у парі до «зачищено ✓» / «втрачено ✗»
      return { text: tr('gj.missionEvac'), cls: '' };
    case 'mission_lost':
      return { text: tr('gj.missionLost'), cls: 'lose' };
    // п19.3 (ADR-0161; рішення власника «А. Номер»): з полем fighter (перехоплювачів ≥ 2) — номер
    // і ангар; без нього — рядки як у v0.10.0.
    case 'intercept_start':
      if (e.wing !== undefined && e.fighter !== undefined)
        // п69.3 (ADR-0332 перелік п. 10): ланка — позивними
        return {
          text: tr('gj.icStartWing', { lead: call(e.fighter), wing: call(e.wing), hangar: hangarName(e), no: probeNo(e.probeId) }),
          cls: '',
        };
      return e.fighter !== undefined
        ? { text: tr('gj.icStartN', { f: e.fighter, hangar: hangarName(e), no: probeNo(e.probeId) }), cls: '' }
        : { text: tr('gj.icStart', { no: probeNo(e.probeId) }), cls: '' };
    case 'intercept_engage':
      if (e.wing !== undefined && e.fighter !== undefined)
        return { text: tr('gj.icEngageWing', { lead: call(e.fighter), wing: call(e.wing), no: probeNo(e.probeId) }), cls: '' };
      return { text: tr('gj.icEngage', { num: num(e), no: probeNo(e.probeId) }), cls: '' };
    case 'wing_lead_out': {
      // п69.3 (картка п69.3): ведений — з останнього зближення ведучого (після виходу ядро ланку розв'язує)
      let wing: number | undefined;
      for (const x of log ?? []) if (x.type === 'intercept_engage' && x.fighter === e.fighter && x.minute <= e.minute) wing = x.wing;
      return {
        text: tr('gj.wingLeadOut', { lead: call(e.fighter ?? 0), wing: wing === undefined ? '?' : call(wing) }),
        cls: 'lose',
      };
    }
    case 'intercept_break_off':
      return e.fighter !== undefined ? { text: tr('gj.icBreakN', { f: e.fighter }), cls: '' } : { text: tr('gj.icBreak'), cls: '' };
    case 'intercept_aborted': {
      const by = e.fighter !== undefined ? tr('gj.icBy', { f: e.fighter }) : '';
      return {
        text:
          e.reason === 'fighter_damaged'
            ? tr('gj.icDamaged', { num: num(e) })
            : e.reason === 'probe_landed'
              ? tr('gj.icLanded', { no: probeNo(e.probeId), by }) // Т.49: текст власника з номером зонда
              : tr('gj.icLost', { no: probeNo(e.probeId), by }),
        cls: e.reason === 'fighter_damaged' ? 'lose' : '',
      };
    }
    case 'probe_shot_down':
      return { text: tr('gj.shotDown', { no: probeNo(e.probeId) }), cls: 'win' };
    case 'fighter_returned':
      return e.fighter !== undefined
        ? { text: tr('gj.returnedN', { f: e.fighter, hangar: hangarName(e) }), cls: '' }
        : { text: tr('gj.returned'), cls: '' };
    case 'fighter_repair_start':
      return { text: tr('gj.repairStart', { num: num(e), cost: FIGHTER_REPAIR_COST }), cls: 'lose' };
    case 'fighter_repair_done':
      return { text: tr('gj.repairDone', { num: num(e) }), cls: 'win' };
    // п19.3 (рішення власника «А. Кілька в одному»)
    case 'fighter_assigned':
      return { text: tr('gj.assigned', { num: num(e), from: regionName(e.from), to: regionName(e.to) }), cls: '' };
    // п18.4 (ADR-0156; рішення власника «А. Мінімум»): штурм бази і фінал «Брама Розриву»
    case 'base_assault':
      return { text: tr('gj.baseAssault', { n: e.threshold }), cls: 'lose' };
    case 'assault_won':
      return { text: tr('gj.assaultWon'), cls: 'win' };
    case 'assault_lost':
      return {
        text: tr('gj.assaultLost', { money: e.money > 0 ? tr('gj.assaultMoney', { n: e.money }) : '', th: th(10) }),
        cls: 'lose',
      };
    case 'gate_lost':
      return { text: tr('gj.gateLost', { th: th(10) }), cls: 'lose' };
    case 'campaign_victory':
      return { text: tr('gj.victory', { n: e.score }), cls: 'win' };
    // п27.4 (ADR-0223): друга мета — печаті районів і «Серце Розриву»
    case 'second_goal':
      return { text: tr('gj.secondGoal', { n: e.threat }), cls: '' };
    case 'rift_sealed':
      return { text: tr('gj.sealed', { region: regionName(e.region) }), cls: 'win' };
    case 'seal_lost':
      return { text: tr('gj.sealLost', { region: regionName(e.region), th: th(10) }), cls: 'lose' };
    case 'heart_open':
      return { text: tr('gj.heartOpen'), cls: '' };
    case 'heart_lost':
      return { text: tr('gj.heartLost', { th: th(THREAT_HEART_LOST) }), cls: 'lose' }; // п30.6
    case 'campaign_victory2':
      return { text: tr('gj.victory2', { n: e.score }), cls: 'win' };
    // п30.7 (ADR-0252): третя мета «По той бік»
    case 'third_goal':
      return { text: tr('gj.thirdGoal', { n: e.threat }), cls: '' };
    case 'sortie_won':
      return {
        text: tr('gj.sortieWon', {
          n: e.n,
          over: e.over > 0 ? tr('gj.sortieOver', { n: e.over, th: th(e.over * THREAT_PER_EXTRA_TURN) }) : '',
        }),
        cls: 'win',
      };
    case 'sortie_lost':
      return { text: tr('gj.sortieLost', { n: e.n, th: th(THREAT_BATTLE_LOST + e.over * THREAT_PER_EXTRA_TURN) }), cls: 'lose' };
    // п30.8 (ADR-0253): фінал третьої мети «джерело Голосу»
    case 'finale_lost':
      return { text: tr('gj.finaleLost', { th: th(THREAT_HEART_LOST + e.over * THREAT_PER_EXTRA_TURN) }), cls: 'lose' };
    case 'campaign_victory3':
      return { text: tr('gj.victory3', { n: e.score }), cls: 'win' };
    // п36.7 (ADR-0270; рішення власника «Тексти як є · схвалюю»): «Зрада в місті»
    case 'betrayal_start':
      return { text: tr('gj.betrayalStart'), cls: 'lose' };
    case 'rite_spawned':
      return { text: tr('gj.riteSpawned', { region: regionName(e.region), h: INCIDENT_WINDOW_MINUTES / 60 }), cls: '' };
    case 'rite_won':
      return { text: tr('gj.riteWon', { region: regionName(e.region) }), cls: 'win' };
    case 'betrayal_clue':
      return { text: tr('gj.clue', { head: tr(`headFrom.${e.region}`) }), cls: 'win' };
    case 'rite_lost':
    case 'rite_missed':
      return { text: tr('gj.riteLost', { region: regionName(e.region), th: th(RITE_THREAT) }), cls: 'lose' };
    case 'betrayal_ritual':
      return { text: tr('gj.ritual', { th: th(RITUAL_THREAT) }), cls: 'lose' };
    case 'betrayal_accused':
      return e.right
        ? { text: tr('gj.accuseRight', { traitor: traitorWord(e.region), head: headNom(e.region) }), cls: 'win' }
        : {
            text: tr('gj.accuseWrong', {
              head: headNom(e.region),
              gen: tr(`gj.gen.${e.region}`),
              trust: -ACCUSE_TRUST,
              th: th(ACCUSE_THREAT),
            }),
            cls: 'lose',
          };
    case 'betrayal_finale_lost':
      return { text: tr('gj.betrayalFinaleLost', { th: th(e.threat ?? BETRAYAL_FINALE_LOST) }), cls: 'lose' };
    case 'betrayal_victory':
      return { text: tr('gj.betrayalVictory', { n: e.day }), cls: 'win' };
    // п40.3 (ADR-0277; рішення власника на картці п40.3): «Облога міста»
    case 'siege_start':
      return { text: tr('gj.siegeStart', { n: SIEGE_DAYS }), cls: 'lose' };
    case 'storm_spawned':
      return { text: tr('gj.stormSpawned', { region: regionName(e.region), h: INCIDENT_WINDOW_MINUTES / 60 }), cls: '' };
    case 'storm_won':
      return { text: tr('gj.stormWon', { region: regionIn(e.region) }), cls: 'win' };
    case 'storm_lost':
    case 'storm_missed':
      return {
        text: tr('gj.stormLost', { region: regionIn(e.region), th: th(SIEGE_STORM_THREAT), trust: -SIEGE_STORM_TRUST }),
        cls: 'lose',
      };
    case 'siege_assault':
      return { text: tr('gj.siegeAssault', { n: String(SIEGE_ASSAULT_DAYS[e.n - 1]) }), cls: 'lose' };
    case 'last_stand_open':
      return { text: tr('gj.lastStandOpen'), cls: '' };
    case 'last_stand_lost':
      return { text: tr('gj.lastStandLost', { th: th(LAST_STAND_LOST) }), cls: 'lose' };
    case 'siege_victory':
      return { text: tr('gj.siegeVictory', { n: e.day }), cls: 'win' };
    // п19.2 (ADR-0159 п. 11; рішення власника «А. Обидва напрями, і невиявлені», «А. …вийшов…»)
    // п23.6 (ADR-0197; рішення власника «Так, ці тексти»): причина з подій інциденту — свої слова
    case 'region_trust':
      return e.delta < 0
        ? {
            text: tr('gj.trustDown', { region: regionName(e.region), d: -e.delta, trust: e.trust, reason: trustReason(e.reason) }),
            cls: 'lose',
          }
        : {
            text: tr('gj.trustUp', { region: regionName(e.region), d: e.delta, trust: e.trust, reason: trustReason(e.reason) }),
            cls: 'win',
          };
    // п23.6 (ADR-0197; рішення власника «Так, ці тексти»): інциденти районів — без радара, як і на мапі
    case 'incident_spawned': {
      const other = e.pair === undefined ? undefined : log?.find((o) => o.type === 'incident_spawned' && o.incidentId === e.pair);
      if (other !== undefined && other.type === 'incident_spawned') {
        if (log!.indexOf(other) < log!.indexOf(e)) return null; // другий з пари — уже в рядку першого
        return {
          text: tr('gj.incidentPair', {
            a: regionName(e.region),
            wa: incidentWord(e.incident),
            b: regionName(other.region),
            wb: incidentWord(other.incident),
            h: INCIDENT_WINDOW_MINUTES / 60,
          }),
          cls: '',
        };
      }
      return {
        text: tr('gj.incident', { region: regionName(e.region), word: incidentWord(e.incident), h: INCIDENT_WINDOW_MINUTES / 60 }),
        cls: '',
      };
    }
    case 'incident_won':
      return { text: tr('gj.incidentWon', { region: regionName(e.region) }), cls: 'win' };
    case 'incident_lost':
      return { text: tr('gj.incidentLost', { region: regionName(e.region) }), cls: 'lose' };
    case 'incident_missed':
      // п30.4 (ADR-0249): пропущено, бо загін пішов на парний інцидент; п30.5 (ADR-0250, аудит PR #626 (5)): остаточний текст
      return { text: tr('gj.incidentMissed', { region: regionName(e.region), paired: e.paired ? tr('gj.paired') : '' }), cls: 'lose' };
    case 'region_out':
      return { text: tr('gj.regionOut', { region: regionName(e.region) }), cls: 'lose' };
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
      return { text: tr('gj.allowance', { day: e.day, n: e.amount }), cls: '' };
    case 'mission_bonus':
      return { text: tr('gj.missionBonus', { kind: probeKindText(e.kind), n: e.amount }), cls: 'win' };
    // П7.6: премія за збиття НЛО у повітрі перехопленням (SHOT_DOWN_BONUS, ADR-0032).
    case 'shot_down_bonus':
      return { text: tr('gj.shotDownBonus', { kind: probeKindText(e.kind), n: e.amount }), cls: 'win' };
    // п23.4 (ADR-0195): премія за виграний інцидент району
    case 'incident_bonus':
      return { text: tr('gj.incidentBonus', { n: e.amount }), cls: 'win' };
    // п27.2 (ADR-0221): кредити з вибору на сюжетній картці; п27.3 (ADR-0222): текст — рішення власника «Так, ці тексти»
    case 'story_bonus':
      return { text: tr('gj.storyBonus', { n: e.amount }), cls: 'win' };
    // п66.2 (ADR-0327): «Ефірний генератор» за завершену добу
    case 'generator':
      return { text: tr('gj.generator', { day: e.day, n: e.amount }), cls: '' };
    case 'spend':
      return { text: tr('gj.spend', { n: e.amount }), cls: 'lose' };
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
      return { text: tr('gj.hire', { name: scientistNameText(e.name) }), cls: 'win' };
    case 'fire':
      return { text: tr('gj.fire', { name: scientistNameText(e.name) }), cls: '' };
    case 'salary':
      return { text: tr('gj.salary', { day: e.day, n: e.amount }), cls: 'lose' };
    case 'salary_shortfall':
      return { text: tr('gj.shortfall', { day: e.day, names: e.fired.map(scientistNameText).join(', ') }), cls: 'lose' };
    case 'points':
      return { text: tr('gj.points', { n: e.amount, day: e.day }), cls: 'win' };
    case 'project_started':
      return { text: tr('gj.projStart', { name: projectText(e.id) }), cls: '' };
    case 'project_completed':
      return { text: tr('gj.projDone', { name: projectText(e.id) }), cls: 'win' };
    case 'trophies': {
      // п18.5 (ADR-0157): трофеї виграної місії — типи порядком TROPHY_KINDS, назви з ядра
      const parts = TROPHY_KINDS.filter((k) => (e.gained[k] ?? 0) > 0).map((k) => lowerNoun(enemyText(k)) + ' +' + e.gained[k]);
      if ((e.gained.champion ?? 0) > 0) parts.push(tr('gj.trophyChampion', { n: e.gained.champion ?? 0 })); // п22.6 (ADR-0188)
      return { text: tr('gj.trophies', { list: parts.join(', ') }), cls: 'win' };
    }
    case 'module': // п22.5 (ADR-0187): модуль бази; рівень — римською, як «Тактична мережа I / II»
      return {
        text: tr('gj.module', { name: tr(`gj.module.${e.id}`), level: moduleMaxLevel(e.id) > 1 ? ' ' + ROMAN[e.level] : '' }),
        cls: 'win',
      };
    case 'build': // п25.2 (ADR-0208): будівництво приміщення почато; рівень — римською, як модулі
      return { text: tr('gj.build', { name: tr(`room.${e.kind}`), level: roomLevelText(e.kind, e.level) }), cls: '' };
    case 'built': // аудит PR #575: «Казарма» — і новобранець (якщо рівень новий, base.ts — лічильник recruited)
      return {
        text: tr('gj.built', {
          name: tr(`room.${e.kind}`),
          level: roomLevelText(e.kind, e.level),
          recruit: recruit ? tr('gj.recruit') : '',
        }),
        cls: 'win',
      };
    case 'demolish':
      return { text: tr('gj.demolish', { name: tr(`room.${e.kind}`) }), cls: '' };
  }
}

const ROMAN = ['', 'I', 'II', 'III'];

// п29.8 (аудит PR #617): зброя з модулем — « з «Магазин»» у рядках видачі, зняття й повернення загиблого
const withMod = (mod: WeaponModId | undefined): string => (mod === undefined ? '' : tr('gj.withMod', { mod: itemText(mod) }));

// П11.6 (ADR-0058): чистий перетворювач події «Кузні» → рядок журналу (для
// юніт-тестів); null — не для гравця. Оперативник — ім'ям з `who` (п57.2, #952: журнал пам'ятає
// імена загону; без імені — «оперативник»). Виготовлення — 'win', втрата
// екіпірування загиблого — 'lose' (перма-смерть).
// П12.6 (ADR-0064): «Кузня»; назви предметів — з каталогу ядра.
export function workshopEventText(
  e: WorkshopEvent,
  who: (id: string) => string = () => tr('gj.someone')
): { text: string; cls: string } | null {
  switch (e.type) {
    case 'order':
      return { text: tr('gj.order', { item: itemText(e.id), time: ticksText(e.ticks) }), cls: '' };
    case 'produced':
      return { text: tr('gj.produced', { item: itemText(e.id) }), cls: 'win' };
    case 'equip':
      return { text: tr('gj.equip', { who: who(e.soldierId), item: itemText(e.id), mod: withMod(e.mod) }), cls: '' };
    case 'unequip':
      return { text: tr('gj.unequip', { who: who(e.soldierId), item: itemText(e.id), mod: withMod(e.mod) }), cls: '' };
    case 'equipment_lost':
      return {
        text: tr('gj.equipLost', { who: who(e.soldierId), items: e.items.map((k) => itemText(equipKeyItem(k))).join(', ') }),
        cls: 'lose',
      };
    case 'equipment_returned':
      return {
        text: tr('gj.equipReturned', { who: who(e.soldierId), items: e.items.map((k) => itemText(k)).join(', '), mod: withMod(e.mod) }),
        cls: '',
      };
    case 'gun_module_installed':
      return { text: tr('gj.gunOn', { num: num(e) }), cls: '' };
    case 'gun_module_removed':
      return { text: tr('gj.gunOff', { num: num(e) }), cls: '' };
    case 'armor_plates_installed': // п59.2 (ADR-0314 п. 4)
      return { text: tr('gj.platesOn', { num: num(e) }), cls: '' };
    case 'armor_plates_removed':
      return { text: tr('gj.platesOff', { num: num(e) }), cls: '' };
    case 'system_installed': // п67.2 (ADR-0329, друга картка п. 3)
      return { text: tr('gj.systemOn', { num: num(e), item: itemText(e.id) }), cls: '' };
    case 'system_removed':
      return { text: tr('gj.systemOff', { num: num(e), item: itemText(e.id) }), cls: '' };
    // п19.3 (ADR-0161; рішення власника «А. З ангаром»)
    case 'interceptor_order':
      return { text: tr('gj.icOrder', { region: regionName(e.region), time: ticksText(e.ticks) }), cls: '' };
    case 'interceptor_produced':
      return { text: tr('gj.icProduced', { f: e.fighter, region: regionName(e.region) }), cls: 'win' };
    case 'robot_lost': // ADR-0381 п. 31: утрату робота називає підсумок бою
    case 'store_lost':
      return null; // п18.4: утрату складу називає рядок штурму (geoEventText, assault_lost)
    // п22.5 (ADR-0187): казан алхіміка; п27.7 (ADR-0226, 247 (а)): рядок — «Алхімічна», як приміщення бази
    case 'brew':
      return { text: tr('gj.brew', { item: itemText(e.id), count: e.count > 1 ? ' ×' + e.count : '', time: ticksText(e.ticks) }), cls: '' };
    // п29.8 (ADR-0242): модуль на зброї оперативника
    // п57.2 (#952): модуль на зброї складу (soldierId нема) — рядок «на складі», як до п57.2
    case 'mod_fit':
    case 'mod_remove': {
      const fit = e.type === 'mod_fit';
      const args = { weapon: itemText(e.weapon), item: itemText(e.id) };
      if (e.soldierId === undefined)
        return { text: tr(fit ? 'gj.modFitStore' : 'gj.modRemoveStore', { ...args, who: tr('gj.inStore') }), cls: '' };
      return { text: tr(fit ? 'gj.modFit' : 'gj.modRemove', { ...args, who: who(e.soldierId) }), cls: '' };
    }
    case 'brewed':
      return { text: tr('gj.brewed', { item: itemText(e.id), count: e.count > 1 ? ' ×' + e.count : '' }), cls: 'win' };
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
    rank: lowerNoun(rankText(l.rank)),
    callsign: callsignText(l.callsign),
    missions: tr('jl.loss.missions', { n: l.missions }),
    kills: tr('jl.loss.kills', { n: l.kills }),
  });
}

// п25.2: рівень приміщення римською (« II»); вид з одним рівнем — без рівня.
function roomLevelText(kind: Parameters<typeof roomMaxLevel>[0], level: number): string {
  return roomMaxLevel(kind) > 1 ? ' ' + ROMAN[level] : '';
}
