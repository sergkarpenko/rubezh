// src/ui/tutorial.ts (п24.5, ADR-0204; ADR-0200 п. 3, 6, 15): навчання — картки-підказки за першими подіями партії.
// Рішення власника 29.11.2026 (кнопками): тексти «А. Коротко», кнопка «Зрозуміло», дев'ять карток за аркушем
// (Вибір бійця, Масштаб — лише дотик, Хід, Укриття, Постріл, Дозор, Евакуація, Зонд, Кузня).
// Картка — поверх гри, гра не стоїть: одна за раз, дія, що її стосується, або «Зрозуміло» закриває,
// «Пропустити навчання» позначає показаними всі ключі навчання партії. Показано — ключ `tut-*` у `Party.hints`
// (сейв v6, необов'язкові ключі); тумблер «Навчання» — localStorage поза сейвом (як звук, ADR-0059).
// Чиста частина — `tutorialSignals` (факти → показати / закрито); DOM — `createTutorial`.
// п41.2 (ADR-0279): поради Куратора Яреми — ті самі картки геосцени з ключами `tut-adv-*` (правило — src/ui/advisor.ts);
// п41.3 (ADR-0279, «Вигляд»): застосунок передає `TutorialFacts.advisor` — поради видно гравцеві; картка поради — з портретом
// Куратора (assets/speakers.png) і підписом «Порада»; лічильник «N з M» — лише показані картки (`tutorialCount`).

import { OVERWATCH_AP_COST, type GameEvent } from '../core/combat';
import { TUT_KEYS, type HintFlags, type TutKey } from '../core/save';
import { ADVISOR_TEXTS, advisorSignal, type AdvisorFacts, type AdvisorKey } from './advisor';
import { tabsBottom } from './geo-tabs';
import { speakerHtml } from './story-card';
import { STORY_SPEAKERS } from './story-texts';
import { t as tr } from './i18n';
import { createIcon, type IconName } from './icons';

/** п41.3 (ADR-0279, «Вигляд»): портрет Куратора Яреми на картці поради — той самий кадр, що в сюжетній картці. */
const CURATOR_COL = STORY_SPEAKERS.curator.col;
export const ADVISOR_FACE = 48;

export { TUT_KEYS, type TutKey };

/** Ключ тумблера «Навчання» у localStorage (поза сейвом, ADR-0026). */
const TUTORIAL_STORE_KEY = 'rubezh.settings.tutorial';

export interface TutCard {
  title: string;
  touch: string; // текст на дотику (рішення власника «А. Коротко»)
  mouse: string; // з мишею: «тап» → «клік»
  target?: string; // селектор підсвітки (п41.2: порада без свого елемента — без підсвітки)
  battle: boolean; // картка бою (інакше — геосцени)
  touchOnly?: boolean;
  advisor?: boolean; // п41.2 (ADR-0279): порада Куратора Яреми
}

/** п41.2: картка поради — заголовок «Порада» (ADR-0279, «Вигляд»), текст власника, на дотику й з мишею однаковий. */
// п55.5б (Т.543): тексти карток — словником `guide`, гетерами (мовою інтерфейсу на мить звертання)
function advice(key: AdvisorKey, target?: string): TutCard {
  return {
    get title() {
      return tr('tut.advice');
    },
    get touch() {
      return ADVISOR_TEXTS[key];
    },
    get mouse() {
      return ADVISOR_TEXTS[key];
    },
    target,
    battle: false,
    advisor: true,
  };
}

type LessonKey = Exclude<TutKey, AdvisorKey>;
function lesson(key: LessonKey, card: Omit<TutCard, 'title' | 'touch' | 'mouse'>): TutCard {
  return {
    get title() {
      return tr(`${key}.title`);
    },
    get touch() {
      return tr(`${key}.touch`);
    },
    get mouse() {
      return tr(`${key}.mouse`);
    },
    ...card,
  };
}

// п41.2: підсвітка порад — елемент, про який порада (зонд — «Операції», загроза — чип шапки, вербування — заголовок «Ростера» з кнопкою, п42.2;
// дотація — мапа з районами, п42.3); трофеї — без підсвітки. п41.6 (Т.412, аудит PR #785): «Лабораторія» — її приміщення на картині
// бази, коли картину видно (вкладка «Вузол», «Місто · База»): картка стає повз нього, а не на нього; картину не видно —
// розміру немає, і картка стоїть, як без підсвітки
const ADVICE_TARGETS: Record<AdvisorKey, string | undefined> = {
  'tut-adv-probe': '#ops-panel',
  'tut-adv-landing': '#ops-panel',
  'tut-adv-trophy': undefined,
  'tut-adv-lab': '#base-view .bv-place[data-kind="lab"]',
  'tut-adv-wounded': '#status .panel-head', // п42.2 (ADR-0281): заголовок «Ростера» з кнопкою «＋ Вербувати» — підсвічується вся панель «Ростер»
  'tut-adv-day': '#threat',
  'tut-adv-credits': '#geo', // п42.3 (ADR-0281): панелі «Райони» немає — довіра районів на мапі
};

// п60.2 (Т.588, ADR-0316 п. 1, 5): у тексті картки {fitIcon} — значок кнопки «Усе поле» в рамці кнопки (як у
// «Як грати»); текст лишається текстовими вузлами (textContent), значок — окремий svg (aria-hidden) перед словом
const TEXT_ICONS: Readonly<Partial<Record<string, IconName>>> = { fitIcon: 'fitAll' };
function setTextWithIcons(p: Element, text: string): void {
  const parts = text.split(/\{(\w+Icon)\}/);
  p.replaceChildren(parts[0]);
  for (let i = 1; i < parts.length; i += 2) {
    const icon = TEXT_ICONS[parts[i]];
    const rest = parts[i + 1];
    if (icon === undefined) {
      p.append('{' + parts[i] + '}' + rest);
      continue;
    }
    // значок і перше слово назви — в одному nowrap (як glued у help.ts)
    const word = /^\S*/.exec(rest)![0];
    const glue = document.createElement('span');
    glue.className = 'nobr';
    glue.append(createIcon(icon, 'btn-word-icon'), word);
    p.append(glue, rest.slice(word.length));
  }
}

/** Тексти карток — рішення власника «А. Коротко» (аркуш Т.250); з мишею «тап» стає «клік». */
export const TUT_CARDS: Record<TutKey, TutCard> = {
  'tut-select': lesson('tut-select', {
    target: '#bsquad',
    battle: true,
  }),
  'tut-zoom': lesson('tut-zoom', {
    target: '#battle',
    battle: true,
    touchOnly: true,
  }),
  'tut-move': lesson('tut-move', {
    target: '#battle',
    battle: true,
  }),
  'tut-cover': lesson('tut-cover', {
    target: '#battle',
    battle: true,
  }),
  'tut-shot': lesson('tut-shot', {
    target: '#battle',
    battle: true,
  }),
  'tut-overwatch': lesson('tut-overwatch', {
    target: '#btn-ow',
    battle: true,
  }),
  'tut-evac': lesson('tut-evac', {
    target: '#btn-evac',
    battle: true,
  }),
  // п34.2 (Т.351, ADR-0267 Т3; 259 (д)): сюжет Куратора — навіщо, картка навчання — де кнопки
  'tut-geo': lesson('tut-geo', {
    target: '#ops-panel', // п28.2 (ADR-0228 п. 7): панель «Операції» під мапою
    battle: false,
  }),
  'tut-forge': lesson('tut-forge', {
    target: '#bv-card[data-room="forge"]', // п25.4: картка «Кузні» на картині бази (підсвітка — сама картка)
    battle: false,
  }),
  'tut-adv-probe': advice('tut-adv-probe', ADVICE_TARGETS['tut-adv-probe']),
  'tut-adv-landing': advice('tut-adv-landing', ADVICE_TARGETS['tut-adv-landing']),
  'tut-adv-trophy': advice('tut-adv-trophy', ADVICE_TARGETS['tut-adv-trophy']),
  'tut-adv-lab': advice('tut-adv-lab', ADVICE_TARGETS['tut-adv-lab']),
  'tut-adv-wounded': advice('tut-adv-wounded', ADVICE_TARGETS['tut-adv-wounded']),
  'tut-adv-day': advice('tut-adv-day', ADVICE_TARGETS['tut-adv-day']),
  'tut-adv-credits': advice('tut-adv-credits', ADVICE_TARGETS['tut-adv-credits']),
};

/** п41.2: чи все навчання вже пройдено (показано — true, закрито без показу — false, п41.3). Поради враховуються, лише коли застосунок їх показує (`advisor`, п41.3). */
export function tutorialComplete(h: HintFlags, advisor = false): boolean {
  return TUT_KEYS.every((k) => h[k] !== undefined || (!advisor && TUT_CARDS[k].advisor === true));
}

/**
 * п41.3 (ADR-0279, «лише показані картки»; аудит PR #784): лічильник «N з M» — N — скільки карток навчання вже
 * показано в партії разом з поточною (ключ `true` у `Party.hints`; закрита дією до показу чи «Пропустити» — `false`,
 * у N не йде), M — скільки їх доступно на цьому вказівнику («Масштаб» — лише дотик). До п41.3 N був позицією в
 * переліку — перша картка геосцени підписувалась «7 з 8», ніби попередні пропущено.
 */
export function tutorialCount(h: HintFlags, cur: TutKey, touch: boolean): { shown: number; total: number } {
  const keys = TUT_KEYS.filter((k) => TUT_CARDS[k].touchOnly !== true || touch);
  const shown = keys.filter((k) => h[k] === true || k === cur).length;
  return { shown, total: keys.length };
}

/** Факти для правил карток — знімок стану бою й геосцени на момент перемальовки (збирає src/main.ts). */
export interface TutorialFacts {
  touch: boolean; // грубий вказівник (iPad, телефон)
  inBattle: boolean; // бій триває (результату ще немає)
  playerTurn: boolean;
  autoBusy: boolean; // авто-бій грає за гравця — карток бою немає
  selected: { ap: number; overwatch: boolean } | null; // вибраний боєць гравця
  enemySeen: boolean; // демон у полі зору гравця
  coverPreview: boolean; // щиток укриття в прев'ю ходу
  zoomed: boolean; // поле збільшене (п24.3)
  playerIds: ReadonlySet<string>; // юніти гравця в бою
  evacZone: boolean; // у бою є клітинки висадки
  battleEvents: readonly GameEvent[]; // нові події бою з минулого знімка
  probeDetected: boolean; // на геосцені є виявлений зонд
  interceptStarted: boolean; // нова погоня перехоплювача з минулого знімка
  forgeShown: boolean; // панель «Кузня» у вікні
  forgeOrdered: boolean; // у черзі «Кузні» є замовлення
  advisor?: AdvisorFacts; // п41.2: факти порад Яреми (немає — порад не показуємо)
}

export interface TutorialSignals {
  show: TutKey[]; // подія сталась — картка в чергу (якщо не показано)
  done: TutKey[]; // дія, що стосується картки, — закрити або позначити показаною
  close: TutKey[]; // аудит PR #569: закрити, якщо на екрані чи в черзі, але не позначати (хід ще не вчить укриття)
  drop: TutKey[]; // п41.2: прибрати з черги, не позначаючи; на екрані — лишити (порада, чия подія минула)
}

// Постріл чи граната бійця; міна «Кріт» (ADR-0368) вибухає під ворогом сама — не постріл
const firedBy = (e: GameEvent, ids: ReadonlySet<string>): boolean =>
  (e.type === 'shot' && ids.has(e.shooterId)) || (e.type === 'grenade' && e.mine !== true && ids.has(e.unitId));

/** Правила карток (таблиця аркуша Т.250): коли з'являється і що закриває, крім кнопки. */
export function tutorialSignals(f: TutorialFacts, advisorFirst = false): TutorialSignals {
  const show: TutKey[] = [];
  const done: TutKey[] = [];
  const close: TutKey[] = [];
  const drop: TutKey[] = [];
  if (f.inBattle) {
    done.push('tut-geo'); // зонд → місія: бій почався
    if (!f.autoBusy) {
      if (f.selected !== null) done.push('tut-select');
      if (f.zoomed) done.push('tut-zoom');
      for (const e of f.battleEvents) {
        if (e.type === 'move' && f.playerIds.has(e.unitId)) {
          done.push('tut-move');
          close.push('tut-cover');
          const s = f.selected;
          if (s !== null && !f.enemySeen && s.ap >= OVERWATCH_AP_COST && !s.overwatch) show.push('tut-overwatch');
        } else if (firedBy(e, f.playerIds)) done.push('tut-shot');
        else if (e.type === 'overwatch' && e.armed && f.playerIds.has(e.unitId)) done.push('tut-overwatch');
        else if (e.type === 'evac_unit') done.push('tut-evac');
        // Т.72: перше поранення чи загибель оперативника в бою з клітинками висадки (як рядок журналу «evac»)
        const hurt =
          (e.type === 'shot' && e.hit && e.damage > 0 && f.playerIds.has(e.targetId)) ||
          (e.type === 'death' && f.playerIds.has(e.unitId)) ||
          (e.type === 'grenade' && e.hits.some((h) => h.damage > 0 && f.playerIds.has(h.unitId)));
        if (hurt && f.evacZone) show.push('tut-evac');
      }
      if (f.playerTurn) {
        show.push('tut-select');
        if (f.touch) show.push('tut-zoom');
        if (f.selected !== null) show.push('tut-move');
        if (f.coverPreview) show.push('tut-cover');
        if (f.enemySeen) show.push('tut-shot');
      }
    }
  } else {
    if (f.interceptStarted) done.push('tut-geo');
    if (f.forgeOrdered) done.push('tut-forge');
    if (f.probeDetected) show.push('tut-geo');
    if (f.forgeShown) show.push('tut-forge');
    if (f.advisor !== undefined) {
      const a = advisorSignal(f.advisor, advisorFirst);
      show.push(...a.show);
      done.push(...a.done);
      drop.push(...a.drop);
    }
  }
  return { show, done, close, drop };
}

/** Сховище тумблера (тести підставляють своє; помилки сховища — тихо, як у звуку). */
export interface TutorialStore {
  read(): string | null;
  write(v: string): void;
}

export interface TutorialDeps {
  hints(): HintFlags | null; // прапорці активної партії (null — партії немає)
  overlayOpen(): boolean; // вікно поверх гри — картку сховано
  // #646: нова картка геосцени підсвічує свій елемент — журнал, розгорнутий значком, лежить на місці «Операцій» і закрив би
  // підсвітку; застосунок його згортає (як клік по «Наступному кроку», аудит PR #602)
  reveal?(k: TutKey): void;
  store?: TutorialStore;
}

export interface Tutorial {
  observe(f: TutorialFacts | null): void; // правила → черга → картка; null — лише схов під вікнами
  current(): TutKey | null;
  queued(): readonly TutKey[];
  enabled(): boolean;
  toggle(): boolean; // тумблер «Навчання»; вимкнено — картку сховано, черга порожня
  skip(): void; // «Пропустити навчання»: усі ключі навчання партії — пройдено (непоказані — false, п41.3)
  reset(): void; // нова чи завантажена партія, вихід: черга і картка — порожні
  place(): void; // розмістити картку повз підсвічений елемент (resize)
}

const defaultStore = (): TutorialStore => ({
  read: () => localStorage.getItem(TUTORIAL_STORE_KEY),
  write: (v) => localStorage.setItem(TUTORIAL_STORE_KEY, v),
});

/** Чи перетинаються два прямокутники (по обох осях). */
function overlap(a: DOMRect, b: DOMRect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

export function createTutorial(deps: TutorialDeps): Tutorial {
  const store = deps.store ?? defaultStore();
  let on = true;
  try {
    on = store.read() !== 'off';
  } catch {
    on = true; // сховище недоступне — типово увімкнено
  }
  const queue: TutKey[] = [];
  let cur: TutKey | null = null;
  let touch = false;
  let inBattle = false;
  let advisorFresh = true; // п41.2: перший знімок порад партії — минулі події без карток (advisorSignal, first)
  const box = typeof document === 'undefined' ? null : document.getElementById('tut-card'); // node-тести main.ts — без DOM

  // п41.3: ключ є — картку пройдено (true — показано, false — закрито дією до показу чи «Пропустити»)
  const shown = (h: HintFlags, k: TutKey): boolean => h[k] !== undefined;
  // аудит PR #785: порада — лише коли застосунок передав факти порад (геосцена); на екрані результату бою (не бій, але
  // без фактів) порада з черги не виринає — подія могла минути, а `drop` без фактів не приходить
  let advisorLive = false;
  const fits = (k: TutKey): boolean =>
    TUT_CARDS[k].battle === inBattle && (TUT_CARDS[k].touchOnly !== true || touch) && (TUT_CARDS[k].advisor !== true || advisorLive);

  function unhighlight(): void {
    for (const e of document.querySelectorAll('.tut-hl')) e.classList.remove('tut-hl');
  }

  function target(k: TutKey): HTMLElement | null {
    const sel = TUT_CARDS[k].target;
    if (sel === undefined) return null;
    const t = document.querySelector<HTMLElement>(sel);
    // панель геосцени підсвічується цілком (заголовок і вміст)
    // п25.4 (аудит PR #577): картка приміщення на картині — сама, а не вся панель «Геосцена»
    // п41.6: приміщення на картині бази — теж саме (вся панель «База» накрила б картку будь-де)
    const own = t !== null && (t.id === 'bv-card' || t.classList.contains('bv-place'));
    return t !== null && !TUT_CARDS[k].battle && !own ? (t.closest<HTMLElement>('section.panel') ?? t) : t;
  }

  // Т.765: на вкладках картка внизу не має закривати останнього рядка назавжди — сторінка дістає під вмістом місце на її
  // висоту (touch.css, --tut-room): «Мапа» без «Ангара» коротша за вікно, і відгорнути «Операції» з-під картки було б нікуди
  function place(): void {
    if (box === null || cur === null || box.classList.contains('hidden')) return;
    placeBox(box, cur);
    // і коли картка вгорі: інакше прокрутка, що міняє місце картки, міняла б висоту сторінки
    document.body.style.setProperty('--tut-room', box.offsetHeight + 8 + 'px');
  }

  function placeBox(box: HTMLElement, cur: TutKey): void {
    // п24.4 (ADR-0203): на смузі вкладок геосцени картка — над смугою (z-index картки вищий)
    // п34.4: стовпчик смуги праворуч (альбом телефона) — 0, картка від низу вікна
    const bar = document.body.classList.contains('geo-tabbed') ? document.getElementById('geo-tabs') : null;
    box.style.setProperty('--tut-bar', tabsBottom(bar) + 'px');
    // п28.2: «Операції» під мапою — картка «Зонд» на вікнах до 1100 px іде вгору; там вона — під шапкою, а не на кнопках
    // часу (аудит PR #569 — той самий принцип для «Кузні»); шапку прокручено — від верху вікна
    const head = document.getElementById('topbar')?.getBoundingClientRect().bottom ?? 0;
    box.style.setProperty('--tut-head', Math.max(0, head) + 'px');
    const t = target(cur);
    box.classList.remove('top');
    const full = t?.getBoundingClientRect();
    if (full === undefined || (full.width === 0 && full.height === 0)) return;
    // аудит PR #569: підсвітка, вища за вікно, — лише її видима частина; угору — лише коли там перекриття менше (п39.4 — помітно, ≤ 90 %)
    // (інакше картка на 1366 × 768 ставала на кнопки часу в шапці)
    const top = Math.max(full.top, 0);
    const bottom = Math.min(full.bottom, window.innerHeight);
    const r = { left: full.left, right: full.right, top, bottom } as DOMRect;
    const down = overlap(box.getBoundingClientRect(), r);
    if (down === 0) return;
    box.classList.add('top');
    // п39.4: угору — лише коли перекриття там помітно менше (≤ 90 %): майже рівні перекриття (картка «Кузні» на 390 × 844 —
    // 141 проти 142 рядків) ставили навчання на «✕» картки приміщення, і різниця в 1–2 px рамки перемикала місце
    if (overlap(box.getBoundingClientRect(), r) > down * 0.9) box.classList.remove('top');
    // п44.2 (аудит PR #822): нижча картка «Кузні» з плитками-картинками на 390 × 844 — угорі навчання накривало «✕»
    // картки приміщення; «✕» має лишатись досяжним — тоді картка навчання внизу
    const close = t?.querySelector<HTMLElement>('#bv-close')?.getBoundingClientRect();
    if (close !== undefined && box.classList.contains('top') && overlap(box.getBoundingClientRect(), close) > 0)
      box.classList.remove('top');
  }

  function render(): void {
    if (box === null) return;
    unhighlight();
    box.style.removeProperty('--tut-bar');
    box.style.removeProperty('--tut-head');
    if (cur === null) document.body.style.removeProperty('--tut-room'); // під вікном місце лишається — прокрутка не стрибає
    if (cur === null || deps.overlayOpen()) {
      box.classList.add('hidden');
      return;
    }
    const c = TUT_CARDS[cur];
    box.innerHTML =
      '<h4><span id="tut-title"></span><small id="tut-count"></small></h4>' +
      (c.advisor === true
        ? '<div class="tut-advice">' + speakerHtml(CURATOR_COL, ADVISOR_FACE) + '<p id="tut-text"></p></div>'
        : '<p id="tut-text"></p>') +
      '<div class="tut-actions"><button type="button" id="btn-tut-skip">' +
      tr('tut.skip') +
      '</button>' +
      '<button type="button" id="btn-tut-ok">' +
      tr('tut.ok') +
      '</button></div>';
    box.querySelector('#tut-title')!.textContent = c.title;
    const h = deps.hints();
    const n = h === null ? { shown: 1, total: 1 } : tutorialCount(h, cur, touch);
    box.querySelector('#tut-count')!.textContent = tr('tut.count', { shown: n.shown, total: n.total });
    setTextWithIcons(box.querySelector('#tut-text')!, touch ? c.touch : c.mouse);
    box.dataset.tut = cur;
    box.querySelector<HTMLButtonElement>('#btn-tut-ok')!.onclick = () => {
      cur = null;
      next();
    };
    box.querySelector<HTMLButtonElement>('#btn-tut-skip')!.onclick = skip;
    box.classList.remove('hidden');
    target(cur)?.classList.add('tut-hl');
    place();
  }

  // наступна картка з черги, що пасує до поточної фокусної зони (бій / геосцена) і пристрою
  function next(): void {
    const h = deps.hints();
    if (cur === null && h !== null) {
      const i = queue.findIndex(fits);
      if (i >= 0) {
        cur = queue.splice(i, 1)[0];
        h[cur] = true; // показано — ключ у сейві (п24.5; контрольна точка — без нього, 224 (б))
        if (!TUT_CARDS[cur].battle) deps.reveal?.(cur);
      }
    }
    if (cur === null && box?.classList.contains('hidden') !== false) {
      if (box !== null) document.body.style.removeProperty('--tut-room'); // картку закрито під вікном (висадка)
      return; // нічого не показано й не було — картки не чіпаємо
    }
    render();
  }

  function observe(f: TutorialFacts | null): void {
    const h = deps.hints();
    const wasHidden = box?.classList.contains('hidden') !== false;
    if (f === null) {
      // без фактів (вимкнено чи все показано): лише показ / схов поточної картки під вікнами
      if (cur !== null && wasHidden !== deps.overlayOpen()) render();
      return;
    }
    touch = f.touch;
    if (!on || h === null) return;
    const prev = cur;
    inBattle = f.inBattle;
    advisorLive = f.advisor !== undefined;
    const sig = tutorialSignals(f, advisorFresh && !f.inBattle && f.advisor !== undefined);
    if (!f.inBattle && f.advisor !== undefined) advisorFresh = false;
    for (const k of sig.done) {
      if (cur === k) cur = null;
      const i = queue.indexOf(k);
      if (i >= 0) queue.splice(i, 1);
      h[k] ??= false; // дію вже зроблено — картка не потрібна (п41.3: false — не показано, лічильник її не рахує)
    }
    for (const k of sig.close) {
      if (cur === k) cur = null; // показано — ключ уже записано
      const i = queue.indexOf(k);
      if (i >= 0) queue.splice(i, 1); // ще не показано — ключ не пишемо: наступний щиток покаже картку
    }
    for (const k of sig.drop) {
      const i = queue.indexOf(k);
      if (i >= 0) queue.splice(i, 1);
    }
    for (const k of sig.show) if (!shown(h, k) && cur !== k && !queue.includes(k)) queue.push(k);
    if (cur !== null && !fits(cur)) cur = null; // фокусна зона змінилась (кінець бою, висадка) — картку показано, закрито
    if (cur === null) next();
    else if (cur !== prev || wasHidden !== deps.overlayOpen()) render();
    else if (box !== null && !box.classList.contains('hidden')) {
      // п41.6 (аудит PR #788): картину бази перемальовано (вибір місця, година будівництва) — кнопки місць нові, і
      // підсвітку «Лабораторії» ставимо знову; вкладку відкрив «Наступний крок» — картка стає повз неї
      const t = target(cur);
      if (t !== null && !t.classList.contains('tut-hl')) {
        unhighlight();
        t.classList.add('tut-hl');
        place();
      }
    }
  }

  function skip(): void {
    const h = deps.hints();
    if (h !== null) for (const k of TUT_KEYS) h[k] ??= false; // п41.3: пропущені — false, показані лишаються true
    queue.length = 0;
    cur = null;
    render();
  }

  function reset(): void {
    advisorFresh = true; // нова чи завантажена партія
    queue.length = 0;
    cur = null;
    render();
  }

  function toggle(): boolean {
    on = !on;
    try {
      store.write(on ? 'on' : 'off');
    } catch {
      // сховище недоступне — стан лише в сесії (як у звуку)
    }
    if (!on) reset();
    return on;
  }

  return { observe, current: () => cur, queued: () => queue, enabled: () => on, toggle, skip, reset, place };
}
