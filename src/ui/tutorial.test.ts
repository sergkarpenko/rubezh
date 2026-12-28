// @vitest-environment jsdom
// п24.5 (ADR-0204; ADR-0200 п. 15; EARS 6 Фази 24): навчання — правила карток (таблиця аркуша Т.250: коли з'являється,
// що закриває), черга «одна за раз», «Зрозуміло», «Пропустити навчання», тумблер поза сейвом і контракт «тихо»,
// картки за зоною (бій / геосцена) і пристроєм (тап / клік, «Масштаб» лише на дотику), розміщення повз підсвітку.
// Тексти — рішення власника «А. Коротко»: звіряються дослівно.
import { beforeEach, describe, expect, it } from 'vitest';
import { CSS } from '../styles/styles';
import { OVERWATCH_AP_COST, type GameEvent } from '../core/combat';
import { defaultHints, type HintFlags } from '../core/save';
import { createTutorial, TUT_CARDS, TUT_KEYS, tutorialSignals, type TutorialFacts, type TutorialStore } from './tutorial';

const facts = (over: Partial<TutorialFacts> = {}): TutorialFacts => ({
  touch: false,
  inBattle: false,
  playerTurn: false,
  autoBusy: false,
  selected: null,
  enemySeen: false,
  coverPreview: false,
  zoomed: false,
  playerIds: new Set(['p1', 'p2']),
  evacZone: true,
  battleEvents: [],
  probeDetected: false,
  interceptStarted: false,
  forgeShown: false,
  forgeOrdered: false,
  ...over,
});
const battle = (over: Partial<TutorialFacts> = {}): TutorialFacts => facts({ inBattle: true, playerTurn: true, ...over });
const move: GameEvent = { type: 'move', unitId: 'p1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 } };

describe('п24.5: tutorialSignals — правила дев’яти карток (аркуш Т.250)', () => {
  it('старт бою: «Вибір бійця»; на дотику — ще «Масштаб»; з мишею — без нього', () => {
    expect(tutorialSignals(battle()).show).toEqual(['tut-select']);
    expect(tutorialSignals(battle({ touch: true })).show).toEqual(['tut-select', 'tut-zoom']);
  });

  it('вибір бійця закриває «Вибір бійця» і дає «Хід»; збільшене поле закриває «Масштаб»', () => {
    const s = tutorialSignals(battle({ selected: { ap: 10, overwatch: false }, zoomed: true }));
    expect(s.done).toEqual(expect.arrayContaining(['tut-select', 'tut-zoom']));
    expect(s.show).toContain('tut-move');
  });

  it('щиток у прев’ю — «Укриття»; демон у полі зору — «Постріл»; хід гравця закриває «Хід» і «Укриття»', () => {
    expect(tutorialSignals(battle({ coverPreview: true })).show).toContain('tut-cover');
    expect(tutorialSignals(battle({ enemySeen: true })).show).toContain('tut-shot');
    const s = tutorialSignals(battle({ battleEvents: [move] }));
    expect(s.done).toContain('tut-move');
    expect(s.close).toEqual(['tut-cover']); // аудит PR #569: хід закриває «Укриття», але не позначає показаним
    expect(s.done).not.toContain('tut-cover');
  });

  it('«Дозор»: після ходу, коли демонів не видно і AP вистачає на дозор; інакше — ні', () => {
    const ok = { ap: OVERWATCH_AP_COST, overwatch: false };
    expect(tutorialSignals(battle({ battleEvents: [move], selected: ok })).show).toContain('tut-overwatch');
    expect(tutorialSignals(battle({ battleEvents: [move], selected: ok, enemySeen: true })).show).not.toContain('tut-overwatch');
    expect(tutorialSignals(battle({ battleEvents: [move], selected: { ap: OVERWATCH_AP_COST - 1, overwatch: false } })).show).not.toContain(
      'tut-overwatch'
    );
    expect(tutorialSignals(battle({ battleEvents: [move], selected: { ap: 10, overwatch: true } })).show).not.toContain('tut-overwatch');
    const demonMove: GameEvent = { ...move, unitId: 'd1' };
    expect(tutorialSignals(battle({ battleEvents: [demonMove], selected: ok })).show).not.toContain('tut-overwatch');
    const armed: GameEvent = { type: 'overwatch', unitId: 'p1', armed: true };
    expect(tutorialSignals(battle({ battleEvents: [armed] })).done).toContain('tut-overwatch');
  });

  it('постріл чи граната гравця закривають «Постріл»; постріл демона — ні', () => {
    const shot = (shooterId: string): GameEvent => ({ type: 'shot', shooterId, targetId: 'x', mode: 'snap', hit: false, damage: 0 });
    expect(tutorialSignals(battle({ battleEvents: [shot('p1')] })).done).toContain('tut-shot');
    expect(tutorialSignals(battle({ battleEvents: [shot('d1')] })).done).not.toContain('tut-shot');
    const nade: GameEvent = { type: 'grenade', unitId: 'p2', center: { x: 0, y: 0 }, hits: [] };
    expect(tutorialSignals(battle({ battleEvents: [nade] })).done).toContain('tut-shot');
    const mine: GameEvent = { type: 'grenade', unitId: 'p1', center: { x: 1, y: 1 }, hits: [], mine: true }; // ADR-0368: «Кріт» — не постріл
    expect(tutorialSignals(battle({ battleEvents: [mine] })).done).not.toContain('tut-shot');
  });

  it('«Евакуація»: поранення чи загибель оперативника в бою з клітинками висадки; евакуація закриває', () => {
    const hit: GameEvent = { type: 'shot', shooterId: 'd1', targetId: 'p1', mode: 'snap', hit: true, damage: 3 };
    const death: GameEvent = { type: 'death', unitId: 'p2', killerId: 'd1' };
    const nade: GameEvent = { type: 'grenade', unitId: 'd1', center: { x: 0, y: 0 }, hits: [{ unitId: 'p1', damage: 2 }] };
    for (const e of [hit, death, nade]) expect(tutorialSignals(battle({ battleEvents: [e] })).show).toContain('tut-evac');
    expect(tutorialSignals(battle({ battleEvents: [hit], evacZone: false })).show).not.toContain('tut-evac'); // штурм бази
    expect(tutorialSignals(battle({ battleEvents: [{ ...hit, damage: 0 }] })).show).not.toContain('tut-evac');
    expect(tutorialSignals(battle({ battleEvents: [{ type: 'evac_unit', unitId: 'p1' }] })).done).toContain('tut-evac');
  });

  it('авто-бій і хід демонів — без нових карток бою; бій закриває «Зонд»', () => {
    expect(tutorialSignals(battle({ autoBusy: true, enemySeen: true })).show).toEqual([]);
    expect(tutorialSignals(battle({ playerTurn: false, enemySeen: true })).show).toEqual([]);
    expect(tutorialSignals(battle()).done).toContain('tut-geo');
  });

  it('геосцена: виявлений зонд — «Зонд», погоня закриває; «Кузня» у вікні — «Кузня», замовлення закриває', () => {
    expect(tutorialSignals(facts({ probeDetected: true })).show).toEqual(['tut-geo']);
    expect(tutorialSignals(facts({ interceptStarted: true })).done).toEqual(['tut-geo']);
    expect(tutorialSignals(facts({ forgeShown: true })).show).toEqual(['tut-forge']);
    expect(tutorialSignals(facts({ forgeOrdered: true })).done).toEqual(['tut-forge']);
    expect(tutorialSignals(facts({ enemySeen: true, coverPreview: true })).show).toEqual([]); // поза боєм — правил бою немає
  });
});

describe('п24.5: тексти карток — рішення власника «А. Коротко» дослівно', () => {
  it('дев’ять карток у порядку аркуша і сім порад Яреми (п41.2); з мишею «тап» → «клік»; «Масштаб» — лише дотик', () => {
    expect(TUT_KEYS.map((k) => TUT_CARDS[k].title)).toEqual([
      'Вибір бійця',
      'Масштаб',
      'Хід',
      'Укриття',
      'Постріл',
      'Дозор',
      'Евакуація',
      'Зонд',
      'Кузня',
      ...Array<string>(7).fill('Порада'), // п41.2 (ADR-0279): поради Яреми 1–7 — src/ui/advisor.test.ts
    ]);
    expect(TUT_CARDS['tut-move'].touch).toBe('Тап по клітинці — шлях і ціна в AP; повторний тап — хід.');
    expect(TUT_CARDS['tut-move'].mouse).toBe('Клік по клітинці — шлях і ціна в AP; повторний клік — хід.');
    expect(TUT_CARDS['tut-cover'].touch).toBe('Щиток у прев’ю — укриття: біля стіни чи ящика демон влучає рідше.');
    expect(TUT_CARDS['tut-overwatch'].touch).toBe('Дозор (O): боєць вистрілить у демона, що рушить у полі зору.');
    expect(TUT_CARDS['tut-evac'].touch).toBe('Пораненого можна вивести: на синій клітинці — «Евакуація» (V).');
    expect(TUT_CARDS['tut-forge'].touch).toBe('«Кузня» виготовляє предмети й зброю, відкриті протоколами; видача — перед вильотом.');
    expect(TUT_CARDS['tut-zoom'].touchOnly).toBe(true);
    for (const k of TUT_KEYS.filter((x) => TUT_CARDS[x].touchOnly !== true)) expect(TUT_CARDS[k].mouse).not.toMatch(/(^|\s)[Тт]ап/);
  });
});

describe('п24.5: createTutorial — черга, кнопки, тумблер, сейв-ключі', () => {
  let hints: HintFlags;
  let overlay = false;
  let mem: Map<string, string>;
  const store = (): TutorialStore => ({ read: () => mem.get('t') ?? null, write: (v) => void mem.set('t', v) });
  const make = () => createTutorial({ hints: () => hints, overlayOpen: () => overlay, store: store() });
  const card = (): string | null => {
    const b = document.getElementById('tut-card')!;
    return b.classList.contains('hidden') ? null : (b.dataset.tut ?? null);
  };
  const click = (id: string): void => (document.getElementById(id) as HTMLButtonElement).click();

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="bsquad"></div><canvas id="battle"></canvas><button id="btn-ow"></button><button id="btn-evac"></button>' +
      '<section class="panel" id="ops-panel"><h2>Операції</h2><div id="ops"></div></section>' +
      '<section class="panel"><div id="workshop"></div></section>' +
      '<div class="hidden" id="tut-card" role="status" aria-live="polite"></div>';
    hints = defaultHints();
    overlay = false;
    mem = new Map();
  });

  it('одна картка за раз: показ пише ключ у hints; «Зрозуміло» — наступна з черги', () => {
    const t = make();
    t.observe(battle({ touch: true }));
    expect(card()).toBe('tut-select');
    expect(hints['tut-select']).toBe(true);
    expect(hints['tut-zoom']).toBeUndefined(); // у черзі — ще не показано
    expect(t.queued()).toEqual(['tut-zoom']);
    // п41.3 (ADR-0279): лічильник — лише показані картки з поточною; M — усі на дотику, з порадами Яреми.
    // Бій закрив «Зонд» без показу (false) — у N не йде
    expect(hints['tut-geo']).toBe(false);
    expect(document.getElementById('tut-count')!.textContent).toBe('Навчання · 1 з 16');
    expect(document.getElementById('bsquad')!.classList.contains('tut-hl')).toBe(true);
    click('btn-tut-ok');
    expect(card()).toBe('tut-zoom');
    expect(document.getElementById('tut-count')!.textContent).toBe('Навчання · 2 з 16');
    expect(document.getElementById('bsquad')!.classList.contains('tut-hl')).toBe(false);
    expect(document.getElementById('battle')!.classList.contains('tut-hl')).toBe(true);
    expect(document.getElementById('tut-text')!.textContent).toBe(TUT_CARDS['tut-zoom'].touch.replace('{fitIcon}', ''));
    const fit = document.querySelector('#tut-text .nobr > svg.btn-word-icon')!; // п60.2: значок «Усе поле» перед словом
    expect(fit.getAttribute('aria-hidden')).toBe('true');
    expect(fit.nextSibling?.textContent?.charAt(0)).toBe('«');
  });

  it('#646: нова картка геосцени («Зонд») — reveal згортає журнал над «Операціями»; картки бою — без reveal', () => {
    const revealed: string[] = [];
    const t = createTutorial({ hints: () => hints, overlayOpen: () => overlay, store: store(), reveal: (k) => revealed.push(k) });
    t.observe(facts({ probeDetected: true }));
    expect(card()).toBe('tut-geo');
    expect(revealed).toEqual(['tut-geo']);
    t.observe(facts({ probeDetected: true })); // та сама картка на екрані — журнал, відкритий потім, не згортаємо
    expect(revealed).toEqual(['tut-geo']);
    t.observe(battle());
    expect(card()).toBe('tut-select');
    expect(revealed).toEqual(['tut-geo']); // картка бою — журнал у бою смугою, не згортаємо
  });

  it('дія закриває поточну картку; дія до показу — картку не показуємо (ключ — показано)', () => {
    const t = make();
    t.observe(battle());
    expect(card()).toBe('tut-select');
    t.observe(battle({ selected: { ap: 10, overwatch: true }, battleEvents: [move] }));
    expect(hints['tut-move']).toBe(false); // хід уже зроблено — «Хід» не потрібен (п41.3: false — не показано)
    expect(card()).toBeNull();
    expect(document.getElementById('tut-count')).not.toBeNull(); // розмітку лишаємо, картку сховано
    t.observe(battle({ selected: { ap: 10, overwatch: true } }));
    expect(card()).toBeNull(); // показаного не повторюємо
  });

  it('з мишею — текст «клік», лічильник без «Масштабу»; картка геосцени в бою не показується', () => {
    const t = make();
    t.observe(battle({ probeDetected: true, playerTurn: false }));
    expect(card()).toBeNull(); // зонд виявлено, але бій — «Зонд» не з'являється і не стоїть у черзі
    expect(t.queued()).toEqual([]);
    expect(hints['tut-geo']).toBe(false); // бій закриває «Зонд» (місія вже йде; п41.3: без показу — false)
    hints = defaultHints();
    const u = make();
    u.observe(facts({ probeDetected: true }));
    expect(card()).toBe('tut-geo');
    expect(document.getElementById('tut-count')!.textContent).toBe('Навчання · 1 з 15'); // п41.3: не «7 з 8»
    expect(document.querySelector('section.tut-hl')!.id).toBe('ops-panel'); // п28.2: панель «Операції» цілком
    click('btn-tut-ok');
    u.observe(battle({ selected: { ap: 10, overwatch: false } }));
    expect(card()).toBe('tut-move');
    expect(document.getElementById('tut-text')!.textContent).toBe(TUT_CARDS['tut-move'].mouse);
  });

  it('аудит PR #569: хід без щитка в прев’ю «Укриття» не позначає; щиток після ходу — картка є', () => {
    const t = make();
    t.observe(battle({ selected: { ap: 10, overwatch: true } }));
    t.observe(battle({ selected: { ap: 10, overwatch: true }, battleEvents: [move] }));
    expect(hints['tut-cover']).toBeUndefined();
    click('btn-tut-ok');
    t.observe(battle({ selected: { ap: 10, overwatch: true }, coverPreview: true }));
    expect(card()).toBe('tut-cover');
    t.observe(battle({ selected: { ap: 10, overwatch: true }, battleEvents: [move] }));
    expect(card()).toBeNull(); // хід закриває показану картку
    expect(hints['tut-cover']).toBe(true);
  });

  it('без фактів (null): картка ховається під вікном і повертається без правил', () => {
    const t = make();
    t.observe(facts({ probeDetected: true }));
    overlay = true;
    t.observe(null);
    expect(card()).toBeNull();
    overlay = false;
    t.observe(null);
    expect(card()).toBe('tut-geo');
  });

  it('кінець бою — картку бою закрито (показано), у геосцені її немає', () => {
    const t = make();
    t.observe(battle());
    expect(card()).toBe('tut-select');
    t.observe(facts({ forgeShown: true }));
    expect(card()).toBe('tut-forge');
    expect(t.queued()).toEqual([]);
  });

  it('«Пропустити навчання» — усі ключі пройдено (непоказані — false), черга порожня; reset — без змін у hints', () => {
    const t = make();
    t.observe(battle({ touch: true }));
    t.reset();
    expect(card()).toBeNull();
    expect(t.queued()).toEqual([]);
    expect(hints['tut-zoom']).toBeUndefined();
    t.observe(battle({ touch: true }));
    expect(card()).toBe('tut-zoom');
    click('btn-tut-skip');
    expect(card()).toBeNull();
    // п41.3: показані — true, пропущені — false; пройдено все
    for (const k of TUT_KEYS) expect(hints[k]).toBe(k === 'tut-select' || k === 'tut-zoom');
    t.observe(battle({ enemySeen: true, coverPreview: true }));
    expect(card()).toBeNull();
  });

  it('вікно поверх гри ховає картку; закрили — картка знову', () => {
    const t = make();
    t.observe(facts({ probeDetected: true }));
    overlay = true;
    t.observe(facts({ probeDetected: true }));
    expect(card()).toBeNull();
    expect(document.querySelector('.tut-hl')).toBeNull();
    overlay = false;
    t.observe(facts({ probeDetected: true }));
    expect(card()).toBe('tut-geo');
  });

  it('тумблер «Навчання»: вимкнено — карток немає і ключі не пишуться; стан у сховищі; зламане сховище — тихо', () => {
    const t = make();
    expect(t.enabled()).toBe(true); // типово увімкнено
    t.observe(facts({ probeDetected: true }));
    expect(t.toggle()).toBe(false);
    expect(mem.get('t')).toBe('off');
    expect(card()).toBeNull();
    t.observe(battle({ selected: { ap: 10, overwatch: false }, battleEvents: [move] }));
    expect(hints['tut-move']).toBeUndefined();
    expect(make().enabled()).toBe(false); // нова сесія — з сховища
    const broken = createTutorial({
      hints: () => hints,
      overlayOpen: () => false,
      store: {
        read: () => {
          throw new Error('немає сховища');
        },
        write: () => {
          throw new Error('немає сховища');
        },
      },
    });
    expect(broken.enabled()).toBe(true);
    expect(broken.toggle()).toBe(false);
  });

  it('без партії — нічого; без розмітки картки — правила працюють, DOM не потрібен', () => {
    const t = createTutorial({ hints: () => null, overlayOpen: () => false, store: store() });
    t.observe(battle());
    expect(t.current()).toBeNull();
    document.getElementById('tut-card')!.remove();
    const u = make();
    u.observe(battle());
    expect(u.current()).toBe('tut-select');
    u.place();
  });

  it('розміщення: знизу перекриває підсвічений елемент — клас top; над смугою вкладок — змінна --tut-bar', () => {
    const t = make();
    const rect = (y: number, h: number) => () =>
      ({ x: 0, y, top: y, bottom: y + h, left: 0, right: 400, width: 400, height: h }) as DOMRect;
    document.getElementById('battle')!.getBoundingClientRect = rect(400, 400);
    document.getElementById('tut-card')!.getBoundingClientRect = function (this: HTMLElement) {
      return (this.classList.contains('top') ? rect(8, 150) : rect(690, 150))();
    };
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    t.observe(battle());
    expect(document.getElementById('tut-card')!.classList.contains('top')).toBe(false); // підсвітка — смуга загону, не поле
    t.observe(battle({ selected: { ap: 10, overwatch: false } })); // вибір → «Хід» (підсвітка — поле)
    expect(card()).toBe('tut-move');
    expect(document.getElementById('tut-card')!.classList.contains('top')).toBe(true);
    document.body.classList.add('geo-tabbed');
    const bar = document.createElement('nav');
    bar.id = 'geo-tabs';
    bar.getBoundingClientRect = rect(780, 64);
    document.body.append(bar);
    t.place();
    expect(document.getElementById('tut-card')!.style.getPropertyValue('--tut-bar')).toBe('64px');
    // Т.765: сторінка дістає місце на висоту картки (+ 8), і коли картка вгорі; без картки — нуль, під вікном — лишається
    const room = (): string => document.body.style.getPropertyValue('--tut-room');
    Object.defineProperty(document.getElementById('tut-card')!, 'offsetHeight', { value: 150, configurable: true });
    t.place();
    expect(room()).toBe('158px');
    // аудит PR #569: підсвітка вища за вікно — однакове перекриття знизу й згори: картка лишається внизу
    document.getElementById('battle')!.getBoundingClientRect = rect(-200, 1400);
    t.place();
    expect(document.getElementById('tut-card')!.classList.contains('top')).toBe(false);
    // п39.4: згори перекриття менше лише трохи (141 проти 142 рядків, картка «Кузні» на 390 × 844) — лишається внизу
    document.getElementById('battle')!.getBoundingClientRect = rect(17, 815);
    t.place();
    expect(document.getElementById('tut-card')!.classList.contains('top')).toBe(false);
    // згори помітно менше (50 проти 142) — угору
    document.getElementById('battle')!.getBoundingClientRect = rect(108, 724);
    t.place();
    expect(document.getElementById('tut-card')!.classList.contains('top')).toBe(true);
    expect(room()).toBe('158px');
    overlay = true;
    t.observe(null);
    expect(card()).toBeNull();
    expect(room()).toBe('158px');
    t.skip();
    expect(room()).toBe('');
  });

  it('картку геосцени закрито під вікном (висадка), карток бою немає — місця під нею теж (аудит PR #1306)', () => {
    const room = (): string => document.body.style.getPropertyValue('--tut-room');
    const t = make();
    t.observe(facts({ probeDetected: true }));
    expect(card()).toBe('tut-geo');
    expect(room()).not.toBe('');
    overlay = true;
    t.observe(null);
    expect(room(), 'вікно поверх — місце лишається').not.toBe('');
    for (const k of TUT_KEYS) hints[k] ??= true;
    overlay = false;
    t.observe(battle());
    expect(t.current()).toBeNull();
    expect(room()).toBe('');
  });

  it('CSS: картка вище шапки (10) і смуги вкладок (9), нижче вікон (110); підсвітка без анімації', () => {
    const rule = CSS.match(/#tut-card \{[^}]*\}/)![0];
    const z = Number(rule.match(/z-index: (\d+)/)![1]);
    expect(z).toBeGreaterThan(10);
    expect(z).toBeLessThan(110);
    expect(rule).toContain('env(safe-area-inset-bottom');
    const hl = CSS.match(/\.tut-hl \{[^}]*\}/)![0];
    expect(hl).not.toMatch(/animation|transition/);
  });
});
