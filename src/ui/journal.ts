// пR.2 (ADR-0037): журнал подій (ADR-0027: єдиний журнал з категоріями і
// фільтрами-вкладками) — винесено з main.ts без зміни поведінки. Тут —
// текстові перетворювачі подій ядра (geo/economy/combat → рядки журналу;
// П7: чисті функції для юніт-тестів), DOM-механіка журналу (записи,
// кеп 80, фільтри) і seen-трекінг прочитаних подів (drain*). Стан
// застосунку (party/mission) модуль знає лише через Deps-інтерфейс.

import { ACCUSE_THREAT, ACCUSE_TRUST, BETRAYAL_FINALE_LOST, RITE_THREAT, RITUAL_THREAT } from '../core/betrayal';
import { HEAD_FROM, HEAD_NOM, traitorWord } from './betrayal-texts';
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
import { BROOD_IDS, ENEMY_BROODS, broodCarrier, broodEffect, broodEffectOf, broodName, type BroodId } from '../core/broods';
import { BASE_KINDS, ENEMY_KINDS } from '../core/enemies';
import { claimHint, type Party } from '../core/save';
import { el } from './dom';
import { REGION_IN, byGender, plural, probeNo, ticksText } from './text';

// Підписи режимів пострілу (спільні для журналу і панелі керування боєм).
export const MODE_LABEL: Record<ShotMode, string> = { snap: 'швидкий', aimed: 'прицільний', auto: 'черга' };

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
}

export interface Journal {
  add(text: string, cls?: string, cat?: LogCat): void; // запис у журнал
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

  function journal(text: string, cls = '', cat: LogCat = 'geo'): void {
    const li = document.createElement('li');
    li.textContent = text;
    if (cls) li.className = cls;
    li.dataset.cat = cat; // ADR-0027: категорія для фільтрів-вкладок журналу
    if (logFilter !== 'all' && cat !== logFilter) li.style.display = 'none';
    const log = el('log');
    log.prepend(li);
    while (log.childElementCount > 80) log.removeChild(log.lastChild!);
    unread = Math.min(unread + 1, 80); // не більше, ніж журнал тримає записів (кеп 80; аудит PR #587)
    deps.onAdd?.();
  }

  // ADR-0027: перемикання фільтра журналу — активна вкладка підсвічується,
  // невідповідні записи ховаються (наявні і нові — одним правилом).
  function setLogFilter(f: LogFilter): void {
    logFilter = f;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#log-tabs button')) {
      b.classList.toggle('active', b.dataset.filter === f);
    }
    for (const li of document.querySelectorAll<HTMLLIElement>('#log li')) {
      li.style.display = f === 'all' || li.dataset.cat === f ? '' : 'none';
    }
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
        journal(msg.text, msg.cls);
        lines.set(e, msg.text);
      }
      // П9.2: «Ремонт завершено» — подія ядра; підказка один раз за партію.
      if (e.type === 'fighter_repair_done' && claimHint(p.hints, 'repair')) {
        journal('Підказка: перехоплювач відремонтований і знову боєготовий — можна перехоплювати.');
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
        journal('Підказка: виявлений зонд Розриву у повітрі можна перехопити — кнопка «Перехопити» в панелі «Операції» під мапою.');
      }
    }
    // «Доступна місія»: приземлений/збитий виявлений НЛО — ціль місії (missionTargets)
    if (missionTargets(p.geo).length > 0) {
      if (claimHint(p.hints, 'mission')) {
        journal('Підказка: зонд Розриву на землі — можна висадити загін, кнопка «Запустити місію» в панелі «Операції» під мапою.');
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
        if (zero) msg = { ...msg, text: msg.text.replace(/щит/g, 'оберіг') };
      }
      if (e.type === 'shot' || e.type === 'grenade' || e.type === 'jet') warded.clear(); // п29.8: і струмінь
      if (msg) journal(msg.text, msg.cls, 'battle');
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
      const msg = economyEventText(log[seenEconLog]);
      journal(msg.text, msg.cls, 'econ');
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
  }

  return {
    add: journal,
    setFilter: setLogFilter,
    drainGeo: drainGeoLog,
    drainBattle: drainBattleLog,
    drainEcon: drainEconLog,
    drainResearch: drainResearchLog, // П11.6
    drainWorkshop: drainWorkshopLog, // П11.6
    adopt,
    resetBattle: () => {
      seenBattleLog = 0;
    },
    unread: () => unread,
    markRead: () => {
      unread = 0;
    },
    lineOf: (e) => lines.get(e),
  };
}

// П7: чистий перетворювач події бою → рядок журналу; null — не для гравця.
// п17.5 (рішення власника «А. Удар без трасера, «(кігті)»»): удар гончака — «(кігті)» замість режиму.
export function battleEventText(
  e: GameEvent,
  name: (id: string) => string,
  melee: (id: string) => boolean = () => false,
  seen: (p: { x: number; y: number }) => boolean = () => true, // п26.5 (ADR-0217): поза оглядом — без імені
  unitSeen: (id: string) => boolean = () => true // п29.3 (аудит PR #612): невидимий чи в тумані — «ворог» / без рядка
): { text: string; cls: string } | null {
  if (e.type === 'shot') {
    const how = melee(e.shooterId) ? 'кігті' : MODE_LABEL[e.mode];
    return {
      text:
        name(e.shooterId) + ' → ' + name(e.targetId) + ' (' + how + '): ' + (e.hit ? (e.damage > 0 ? '−' + e.damage : 'щит') : 'промах'), // п22.5: шкода 0 — лише «Щит»
      cls: '',
    };
  }
  if (e.type === 'death') {
    const dead = name(e.unitId);
    // п23.6 (аудит PR #561): якір не «загинув», а знищений — як у банері «ЯКІР ЗНИЩЕНО ✓»
    // п29.4 (аудит PR #613): генератор «Оборони» — так само «знищено»
    if (e.unitId === 'anchor' || e.unitId === 'gen') return { text: '✝ ' + dead + ' знищено', cls: 'lose' };
    return { text: '✝ ' + dead + ' ' + byGender(dead, 'загинув', 'загинула', 'загинуло'), cls: 'lose' };
  }
  // П11.4 (ADR-0058): події нових бойових дій з витратниками
  if (e.type === 'heal') {
    return { text: '✚ ' + name(e.unitId) + ' лікує ' + name(e.targetId) + ': +' + e.healed + ' HP', cls: 'win' };
  }
  if (e.type === 'grenade') {
    const who = (id: string): string => (unitSeen(id) ? name(id) : 'ворог'); // п29.3: невидимий привид у зоні — без імені
    const hits =
      e.hits.length > 0 ? e.hits.map((h) => (h.damage > 0 ? '−' + h.damage : 'щит') + ' ' + who(h.unitId)).join(', ') : 'у зоні нікого';
    // п26.4 (ADR-0216): вибух бочки «Промзони» — свій рядок
    if (e.barrel) return { text: '✹ Вибух бочки в (' + e.center.x + ', ' + e.center.y + '): ' + hits, cls: '' };
    // п29.2 (ADR-0236 п. 3): вибух підривника — свій рядок (у тумані — без клітинки)
    if (e.bomb) {
      const where = seen(e.center) ? name(e.unitId) + ' вибухає в (' + e.center.x + ', ' + e.center.y + ')' : 'Вибух у тумані';
      return { text: '✹ ' + where + ': ' + hits, cls: '' };
    }
    // п29.8 (ADR-0242): снаряд «Грому» — свій рядок
    if (e.shell) return { text: '✦ ' + name(e.unitId) + ' б’є снарядом у (' + e.center.x + ', ' + e.center.y + '): ' + hits, cls: '' };
    return { text: '✦ ' + name(e.unitId) + ' кидає гранату в (' + e.center.x + ', ' + e.center.y + '): ' + hits, cls: '' };
  }
  // п29.8 (ADR-0242): струмінь «Гейзера»
  if (e.type === 'jet') {
    const who = (id: string): string => (unitSeen(id) ? name(id) : 'ворог');
    const hits =
      e.hits.length > 0 ? e.hits.map((h) => (h.damage > 0 ? '−' + h.damage : 'щит') + ' ' + who(h.unitId)).join(', ') : 'на лінії нікого';
    return { text: '♨ ' + name(e.unitId) + ' пускає струмінь пари: ' + hits, cls: '' };
  }
  // п26.4 (ADR-0216): постріл по бочці, ⚑ підкріплення і поява з розриву
  if (e.type === 'barrel_shot')
    return { text: name(e.shooterId) + ' → бочка (' + MODE_LABEL[e.mode] + '): ' + (e.hit ? 'влучання' : 'промах'), cls: '' };
  if (e.type === 'reinforce_warn') return { text: '⚑ Розрив на краю мапи: підкріплення наступного ходу', cls: 'lose' };
  if (e.type === 'reinforce') {
    // Т.319 (#642): видимість — з події (мить появи); старий лог без поля — як досі, за клітинкою
    if (!(e.seen ?? seen(e.pos))) return { text: '✦ З розриву вийшов ворог (у тумані)', cls: 'lose' };
    const who = name(e.unitId);
    return { text: '✦ З розриву ' + byGender(who, 'вийшов', 'вийшла', 'вийшло') + ' ' + who, cls: 'lose' };
  }
  // п16.4 (ADR-0147, рішення власника «А»): дії ролей; «Точний постріл» — мітка перед звичайним рядком пострілу
  if (e.type === 'dash') return { text: '» ' + name(e.unitId) + ': «Ривок» +' + e.bonus + ' AP', cls: '' };
  if (e.type === 'precise_shot') return { text: '◎ ' + name(e.shooterId) + ': «Точний постріл»', cls: '' };
  // п18.5 (ADR-0157; кандидат 181 а): витрачений «Пробивний заряд» — мітка перед рядком пострілу
  // п22.5 (ADR-0187): витратники казана; «Щит» — мітка перед рядком влучання з шкодою 0
  if (e.type === 'stim') return { text: '» ' + name(e.unitId) + ': «Стимулятор» +' + e.bonus + ' AP', cls: '' };
  if (e.type === 'shield') return { text: '◈ ' + name(e.unitId) + ': «Щит» поглинув влучання', cls: 'win' };
  // п29.3 (ADR-0237 п. 4–5): привид розкрився пострілом; «Оберіг» і лікування заклинача
  if (e.type === 'unveil') return { text: '◌ ' + name(e.unitId) + ' стріляє з невидимості', cls: 'lose' };
  // п29.3 (аудит PR #612): чари, яких загін не бачить (обидва в тумані чи невидимі), — без рядка; один — «ворог»
  const nm2 = (id: string): string => (unitSeen(id) ? name(id) : 'ворог');
  if ((e.type === 'ward' || e.type === 'mend') && !unitSeen(e.unitId) && !unitSeen(e.targetId)) return null;
  if (e.type === 'ward') return { text: '◈ ' + nm2(e.unitId) + ' ставить «Оберіг» на ' + nm2(e.targetId) + ' (' + e.amount + ')', cls: '' };
  if (e.type === 'ward_hit') {
    if (!unitSeen(e.unitId)) return null;
    return {
      text: '◈ «Оберіг» ' + name(e.unitId) + ' поглинув ' + e.absorbed + (e.left > 0 ? ', лишилось ' + e.left : ' — розбито'),
      cls: '',
    };
  }
  if (e.type === 'mend') return { text: '✚ ' + nm2(e.unitId) + ' лікує ' + nm2(e.targetId) + ': +' + e.healed + ' HP', cls: '' };
  if (e.type === 'charge')
    return { text: '⚡ ' + name(e.shooterId) + ': «Пробивний заряд» — броню пробито (' + name(e.targetId) + ')', cls: '' };
  if (e.type === 'field_aid') {
    return { text: '✚ ' + name(e.unitId) + ': «Польова допомога» → ' + name(e.targetId) + ' +' + e.healed + ' HP', cls: 'win' };
  }
  // Т.75 (рішення власника 19.11.2026): рядок евакуації — без роду, як рядок під полем бою
  if (e.type === 'evac_unit') {
    return { text: '⇧ Евакуйовано: ' + name(e.unitId), cls: '' };
  }
  // п23.6 (ADR-0197; рішення власника «Так, ці тексти»): підкріплення якоря Розриву
  if (e.type === 'anchor_call') return { text: '✦ ' + name(e.anchorId) + ' покликав демона', cls: 'lose' };
  // п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): виклик зграї, друга стадія боса, щит Вартового
  if (e.type === 'nest_call') return { text: '✦ ' + nm2(e.unitId) + ' кличе зграю: трутнів ' + e.spawned.length, cls: 'lose' };
  // п30.8 (ADR-0253): «Хвиля Голосу» Аватара — шкода кожному бійцю, якого він бачить
  if (e.type === 'voice_wave') {
    const hits = e.hits.map((h) => (h.damage > 0 ? '−' + h.damage : 'щит') + ' ' + name(h.unitId)).join(', ');
    return { text: '◉ ' + (unitSeen(e.unitId) ? name(e.unitId) : 'Голос із туману') + ': «Хвиля Голосу» — ' + hits, cls: 'lose' };
  }
  if (e.type === 'boss_stage') return unitSeen(e.unitId) ? { text: '✹ ' + name(e.unitId) + ' лютує!', cls: 'lose' } : null;
  if (e.type === 'boss_shield')
    return unitSeen(e.unitId) ? { text: '◈ ' + name(e.unitId) + ': щит поглинув ' + e.absorbed + ' — тримають вузли', cls: '' } : null;
  // п29.9 (ADR-0243): «Димова шашка» і «Глушник» (вигляд і звук — п29.10); кидає й вмикає лише боєць загону — його видно;
  // заглушених у тумані не називаємо
  if (e.type === 'smoke')
    return { text: '☁ ' + name(e.unitId) + ' кидає димову шашку в (' + e.center.x + ', ' + e.center.y + ')', cls: '' };
  if (e.type === 'smoke_end') return { text: '☁ Хмара розвіялась', cls: '' };
  if (e.type === 'jam') {
    const seenTargets = e.targets.filter(unitSeen);
    const who = seenTargets.length > 0 ? seenTargets.map(name).join(', ') : 'видимих цілей немає';
    return { text: '⌁ ' + name(e.unitId) + ' вмикає глушник: ' + who, cls: '' };
  }
  if (e.type === 'jammed') return unitSeen(e.unitId) ? { text: '⌁ ' + name(e.unitId) + ' заглушено — пропускає хід', cls: 'win' } : null;
  // п33.5 (Т.347; рішення власника): «Диверсія» — заряд і вибух (загиблі — далі рядками death)
  if (e.type === 'charge_planted' && e.ritual) return { text: '✹ Коло зруйновано — лишилось ' + e.left, cls: e.left === 0 ? 'win' : '' }; // п36.7
  if (e.type === 'charge_planted')
    return e.left > 0
      ? { text: '✹ ' + name(e.unitId) + ' закладає заряд — лишилось ' + e.left, cls: '' }
      : {
          text: '✹ ' + name(e.unitId) + ' закладає останній заряд — вибух через ' + SABOTAGE_FUSE + ' ходів, усі до зони висадки!',
          cls: 'win',
        };
  if (e.type === 'blast')
    return e.killed.length > 0
      ? { text: '✹ Вибух! Загинули поза зоною висадки: ' + e.killed.map(name).join(', '), cls: 'lose' }
      : { text: '✹ Вибух — поза зоною висадки нікого', cls: 'win' };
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
export const TRUST_REASON: Record<TrustChange['reason'], string> = {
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
      return { text: '✓ Слід знімає підозру ' + HEAD_FROM[e.region], cls: 'win' };
    case 'rite_lost':
    case 'rite_missed':
      return { text: '✗ Обряд у «' + REGION_NAMES[e.region] + '» не зірвано — загроза +' + th(RITE_THREAT), cls: 'lose' };
    case 'betrayal_ritual':
      return { text: '✗ Ритуал культу — загроза +' + th(RITUAL_THREAT), cls: 'lose' };
    case 'betrayal_accused':
      return e.right
        ? { text: '✓ Звинувачення влучне: ' + traitorWord(e.region) + ' — ' + HEAD_NOM[e.region], cls: 'win' }
        : {
            text:
              '✗ Хибне звинувачення: ' +
              HEAD_NOM[e.region] +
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
      return { text: '✓ Штурм у «' + REGION_IN[e.region] + '» відбито', cls: 'win' };
    case 'storm_lost':
    case 'storm_missed':
      return {
        text: '✗ Штурм у «' + REGION_IN[e.region] + '» не відбито — загроза +' + th(SIEGE_STORM_THREAT) + ', довіра −' + -SIEGE_STORM_TRUST,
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
    default:
      return null; // probe_spawned / probe_move — приховано туманом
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
    return '«' + ENEMY_BROODS[b].name + '»' + (carrier ? (ids.length === 1 ? ': ' : ' ') + broodEffectOf(b) : '');
  };
  const lines = [ids.length === 1 ? '☠ Виводок ' + named(ids[0]) : '☠ Виводки: ' + ids.map(named).join(', ')];
  const c = aliens.find((u) => u.champion);
  if (c) lines.push('♛ Чемпіон: ' + c.name + ' — HP ' + c.maxHp + ', «' + broodName(c) + '» ' + broodEffect(c));
  return lines;
}

// п25.2: рівень приміщення римською (« II»); вид з одним рівнем — без рівня.
function roomLevelText(kind: Parameters<typeof roomMaxLevel>[0], level: number): string {
  return roomMaxLevel(kind) > 1 ? ' ' + ROMAN[level] : '';
}
