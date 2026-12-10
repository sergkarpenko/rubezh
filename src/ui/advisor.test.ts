// @vitest-environment jsdom
// п41.2 (ADR-0279): поради Куратора Яреми — факти зі стану партії, правило «перша подія — один раз», спільна з навчанням
// черга (одна картка за раз), «Пропустити навчання» і тумблер «Навчання», сейв без нової версії. Тексти — рішення
// власника дослівно; числа в текстах звіряються з константами ядра (зміна числа в коді — червоний тест, нова картка).
import { beforeEach, describe, expect, it } from 'vitest';
import { ASSAULT_THRESHOLDS, THREAT_MAX, THREAT_MISSION_WON, THREAT_PROBE_LEFT_DETECTED } from '../core/campaign';
import { spend } from '../core/economy';
import { TRUST_MISSION_WON, TRUST_PROBE_LEFT_DETECTED } from '../core/regions';
import { hireScientist, KEY_PROJECTS, SCIENTIST_SALARY } from '../core/research';
import { createParty, deserializeParty, hintsWithoutTutorial, serializeParty, TUT_KEYS, type Party } from '../core/save';
import { ADVISOR_TEXTS, advisorFacts, advisorSignal, type AdvisorFacts, type AdvisorKey } from './advisor';
import {
  ADVISOR_FACE,
  createTutorial,
  TUT_CARDS,
  tutorialComplete,
  tutorialCount,
  tutorialSignals,
  type TutorialFacts,
  type TutorialStore,
} from './tutorial';
import { STORY_SPEAKERS } from './story-texts';

const ADV: AdvisorKey[] = [
  'tut-adv-probe',
  'tut-adv-landing',
  'tut-adv-trophy',
  'tut-adv-lab',
  'tut-adv-wounded',
  'tut-adv-day',
  'tut-adv-credits',
];

const quiet = (over: Partial<AdvisorFacts> = {}): AdvisorFacts => ({
  probeFlying: false,
  probeLanded: false,
  missionDone: false,
  labEmpty: false,
  wounded: false,
  day: 1,
  spent: false,
  ...over,
});

const geoFacts = (advisor: AdvisorFacts | undefined, over: Partial<TutorialFacts> = {}): TutorialFacts => ({
  touch: false,
  inBattle: false,
  playerTurn: false,
  autoBusy: false,
  selected: null,
  enemySeen: false,
  coverPreview: false,
  zoomed: false,
  playerIds: new Set(),
  evacZone: false,
  battleEvents: [],
  probeDetected: false,
  interceptStarted: false,
  forgeShown: false,
  forgeOrdered: false,
  advisor,
  ...over,
});

const probe = (p: Party, status: 'летить' | 'приземлився' | 'збитий', detected = true): void => {
  p.geo.probes.push({ id: 'z1', kind: 'розвідник', pos: { x: 1, y: 1 }, target: { x: 2, y: 2 }, detected, status, landedTicksLeft: 0 });
};

describe('п41.2: тексти порад — рішення власника дослівно, числа з ядра', () => {
  it('сім порад у порядку переліку 1–7, ключі — у TUT_KEYS після карток навчання', () => {
    expect(TUT_KEYS.slice(-7)).toEqual(ADV);
    expect(Object.keys(ADVISOR_TEXTS)).toEqual(ADV);
    for (const k of ADV) {
      expect(TUT_CARDS[k]).toMatchObject({
        title: 'Порада',
        touch: ADVISOR_TEXTS[k],
        mouse: ADVISOR_TEXTS[k],
        battle: false,
        advisor: true,
      });
    }
    expect(ADVISOR_TEXTS['tut-adv-probe']).toBe('Перехопіть зонд — збитий не відлетить. Відліт: загроза +6, довіра району −30.');
    expect(ADVISOR_TEXTS['tut-adv-landing']).toBe(
      'Зонд сів — запускайте місію, поки є вікно. Перемога: премія, трофеї, довіра +10, загроза −1.'
    );
    expect(ADVISOR_TEXTS['tut-adv-trophy']).toBe(
      'Трофей — за кожного ворога, вбитого у виграній місії. «Анатомії Розриву» треба 6 демонів і 3 гончаки.'
    );
    expect(ADVISOR_TEXTS['tut-adv-lab']).toBe('Протоколи ведуть до Брами. Найміть техноманта в «Лабораторії» (10 кр. за добу).');
    expect(ADVISOR_TEXTS['tut-adv-wounded']).toBe('Поранені одужують на базі. Коли боєготових мало, вербуйте в «Ростері».');
    expect(ADVISOR_TEXTS['tut-adv-day']).toBe(
      'Загроза росте щодоби. На 60, 75 і 90 — штурм бази, на 100 — поразка. Стримують її місії й перехоплення.'
    );
    expect(ADVISOR_TEXTS['tut-adv-credits']).toBe(
      'Дотація залежить від довіри районів. Без боєготових і без кредитів на вербування — поразка.'
    );
  });

  it('числа в текстах — ті самі, що в ядрі', () => {
    expect(ADVISOR_TEXTS['tut-adv-probe']).toContain(
      `загроза +${THREAT_PROBE_LEFT_DETECTED}, довіра району −${-TRUST_PROBE_LEFT_DETECTED}.`
    );
    expect(ADVISOR_TEXTS['tut-adv-landing']).toContain(`довіра +${TRUST_MISSION_WON}, загроза −${-THREAT_MISSION_WON}.`);
    const anatomy = KEY_PROJECTS.find((x) => x.id === 'rift-anatomy')!.trophies!;
    expect(anatomy).toEqual({ demon: 6, hound: 3 });
    expect(ADVISOR_TEXTS['tut-adv-lab']).toContain(`(${SCIENTIST_SALARY} кр. за добу)`);
    expect(ADVISOR_TEXTS['tut-adv-day']).toContain(
      `На ${ASSAULT_THRESHOLDS[0]}, ${ASSAULT_THRESHOLDS[1]} і ${ASSAULT_THRESHOLDS[2]} — штурм бази, на ${THREAT_MAX} — поразка.`
    );
  });
});

describe('п41.2: advisorFacts — факти зі стану партії, партію не змінює', () => {
  it('нова партія: «Лабораторія» порожня, доба 1, решти подій немає', () => {
    const p = createParty(42);
    const before = serializeParty(p);
    expect(advisorFacts(p)).toEqual(quiet({ labEmpty: true }));
    expect(serializeParty(p)).toBe(before);
  });

  it('зонд: лише виявлений; у повітрі й після посадки — різні факти; збитий — жоден', () => {
    const p = createParty(42);
    probe(p, 'летить', false);
    expect(advisorFacts(p).probeFlying).toBe(false);
    p.geo.probes.length = 0;
    probe(p, 'летить');
    expect(advisorFacts(p)).toMatchObject({ probeFlying: true, probeLanded: false });
    p.geo.probes[0].status = 'приземлився';
    expect(advisorFacts(p)).toMatchObject({ probeFlying: false, probeLanded: true });
    p.geo.probes[0].status = 'збитий';
    expect(advisorFacts(p)).toMatchObject({ probeFlying: false, probeLanded: false });
  });

  it('місія чи інцидент у журналі, техномант у штаті, поранений, друга доба, витрата', () => {
    const p = createParty(42);
    p.geo.log.push({ type: 'mission_lost', probeId: 'z1', minute: 0 });
    expect(advisorFacts(p).missionDone).toBe(true);
    const q = createParty(42);
    q.geo.log.push({ type: 'incident_won', incidentId: 'i1', region: 'west', minute: 0 });
    expect(advisorFacts(q).missionDone).toBe(true);
    hireScientist(p.econ, p.research);
    expect(advisorFacts(p)).toMatchObject({ labEmpty: false, spent: true }); // наймання — витрата кредитів
    const r = createParty(42);
    r.roster.hospital[r.roster.soldiers[0].id] = 3;
    r.geo.minute = 1440;
    spend(r.econ, 1);
    expect(advisorFacts(r)).toMatchObject({ wounded: true, day: 2, spent: true });
  });
});

describe('п41.2: advisorSignal — перша подія кожної поради', () => {
  it('тиша — лише «Лабораторія» закрита (техномант уже є), зонди прибрано з черги', () => {
    expect(advisorSignal(quiet())).toEqual({ show: [], done: ['tut-adv-lab'], drop: ['tut-adv-probe', 'tut-adv-landing'] });
  });

  it('аудит PR #784: перший знімок партії — минулі події 3, 5–7 позначено без карток; зонд і порожня «Лабораторія» — показати', () => {
    const all = quiet({ probeFlying: true, missionDone: true, labEmpty: true, wounded: true, day: 5, spent: true });
    const s = advisorSignal(all, true);
    expect(s.show).toEqual(['tut-adv-probe', 'tut-adv-lab']);
    expect(s.done).toEqual(['tut-adv-trophy', 'tut-adv-wounded', 'tut-adv-day', 'tut-adv-credits']);
  });

  it('кожна подія — своя порада', () => {
    expect(advisorSignal(quiet({ probeFlying: true })).show).toEqual(['tut-adv-probe']);
    expect(advisorSignal(quiet({ probeLanded: true })).show).toEqual(['tut-adv-landing']);
    expect(advisorSignal(quiet({ missionDone: true })).show).toEqual(['tut-adv-trophy']);
    expect(advisorSignal(quiet({ labEmpty: true })).show).toEqual(['tut-adv-lab']);
    expect(advisorSignal(quiet({ wounded: true })).show).toEqual(['tut-adv-wounded']);
    expect(advisorSignal(quiet({ day: 2 })).show).toEqual(['tut-adv-day']);
    expect(advisorSignal(quiet({ spent: true })).show).toEqual(['tut-adv-credits']);
  });

  it('кілька подій разом — у порядку переліку 1–7', () => {
    const all = quiet({ probeFlying: true, probeLanded: true, missionDone: true, labEmpty: true, wounded: true, day: 3, spent: true });
    expect(advisorSignal(all).show).toEqual(ADV);
  });

  it('tutorialSignals: поради — лише на геосцені й лише з фактами порад', () => {
    expect(tutorialSignals(geoFacts(undefined)).show).toEqual([]);
    expect(tutorialSignals(geoFacts(quiet({ labEmpty: true }))).show).toEqual(['tut-adv-lab']);
    const s = tutorialSignals(geoFacts(quiet({ probeFlying: true }), { probeDetected: true }));
    expect(s.show).toEqual(['tut-geo', 'tut-adv-probe']); // спершу «де кнопки», потім «чому»
    expect(s.drop).toEqual(['tut-adv-landing']);
    expect(tutorialSignals(geoFacts(quiet({ spent: true }), { inBattle: true })).show).not.toContain('tut-adv-credits');
  });
});

describe('п41.2: поради в черзі навчання — одна картка за раз, «Пропустити», тумблер', () => {
  let hints: Party['hints'];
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
      '<section class="panel" id="ops-panel"><h2>Операції</h2><div id="ops"></div></section>' +
      '<aside id="status"><section class="panel"><div class="panel-head"><h2 data-icon="roster">Ростер загону</h2><button id="btn-hire"></button></div></section></aside><span class="chip" id="threat"></span><div class="hidden" id="tut-card" role="status" aria-live="polite"></div>';
    hints = createParty(42).hints;
    overlay = false;
    mem = new Map();
  });

  it('п41.6 (Т.412, аудит PR #785): порада «Лабораторії» підсвічує її приміщення на картині бази, а не всю панель', () => {
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<section class="panel" id="base-panel"><div id="base-view"><button class="bv-place" data-kind="forge"></button>' +
        '<button class="bv-place" data-kind="lab"></button></div></section>'
    );
    const t = make();
    t.observe(geoFacts(quiet({ labEmpty: true })));
    expect(card()).toBe('tut-adv-lab');
    expect([...document.querySelectorAll('.tut-hl')].map((e) => e.getAttribute('data-kind'))).toEqual(['lab']);
    // аудит PR #788: картину бази перемальовано — нова кнопка «Лабораторії» знову підсвічена
    document.getElementById('base-view')!.innerHTML = '<button class="bv-place" data-kind="lab" id="lab2"></button>';
    t.observe(geoFacts(quiet({ labEmpty: true })));
    expect([...document.querySelectorAll('.tut-hl')].map((e) => e.id)).toEqual(['lab2']);
    click('btn-tut-ok');
    expect(document.querySelectorAll('.tut-hl')).toHaveLength(0);
  });

  it('старт: порада «Лабораторії» чекає, доки закриють сюжетну картку (вікно поверх гри), і показується один раз', () => {
    const t = make();
    overlay = true; // сюжетна картка Яреми відкрита
    t.observe(geoFacts(quiet({ labEmpty: true })));
    expect(card()).toBeNull();
    overlay = false;
    t.observe(geoFacts(quiet({ labEmpty: true })));
    expect(card()).toBe('tut-adv-lab');
    expect(document.getElementById('tut-text')!.textContent).toBe(ADVISOR_TEXTS['tut-adv-lab']);
    expect(document.getElementById('tut-title')!.textContent).toBe('Порада');
    // п41.3 (ADR-0279, «Вигляд»): портрет Куратора — кадр сюжетної картки (стовпець 0 assets/speakers.png), 48 px
    const face = document.querySelector<HTMLElement>('#tut-card .tut-advice .story-face')!;
    expect(face.dataset.speaker).toBe(String(STORY_SPEAKERS.curator.col));
    expect(face.style.width).toBe(ADVISOR_FACE + 'px');
    // аудит PR #784 (низька): лічильник поради — не «0 з 8», а показані з поточною; з мишею «Масштабу» немає
    expect(document.getElementById('tut-count')!.textContent).toBe('Навчання · 1 з 15');
    click('btn-tut-ok');
    expect(card()).toBeNull();
    t.observe(geoFacts(quiet({ labEmpty: true })));
    expect(card()).toBeNull(); // показано — більше не з'являється
    expect(hints['tut-adv-lab']).toBe(true);
  });

  it('аудит PR #784: завантажена партія в розпалі — поради про минулі події не сиплються; нова подія — порада', () => {
    const t = make();
    t.observe(geoFacts(quiet({ missionDone: true, wounded: true, day: 4, spent: true })));
    expect(card()).toBeNull();
    for (const k of ['tut-adv-trophy', 'tut-adv-wounded', 'tut-adv-day', 'tut-adv-credits'] as const) expect(hints[k]).toBe(false); // п41.3: пройдено без показу
    t.observe(geoFacts(quiet({ missionDone: true, wounded: true, day: 4, spent: true, probeFlying: true })));
    expect(card()).toBe('tut-adv-probe');
    t.reset(); // нова партія: знову перший знімок
    hints = createParty(42).hints;
    t.observe(geoFacts(quiet({ labEmpty: true })));
    expect(card()).toBe('tut-adv-lab');
    t.observe(geoFacts(quiet({ labEmpty: true, day: 2 })));
    expect(t.queued()).toEqual(['tut-adv-day']); // друга доба настала на очах — порада в черзі
  });

  it('п41.3: лічильник «N з M» — лише показані картки з поточною; «Масштаб» лише на дотику; картки бою — без портрета', () => {
    const h = createParty(42).hints;
    expect(tutorialCount(h, 'tut-adv-lab', false)).toEqual({ shown: 1, total: 15 });
    expect(tutorialCount(h, 'tut-adv-lab', true)).toEqual({ shown: 1, total: 16 });
    h['tut-adv-lab'] = true;
    h['tut-geo'] = false; // закрито дією до показу — у N не йде
    expect(tutorialCount(h, 'tut-adv-probe', false)).toEqual({ shown: 2, total: 15 });
    h['tut-forge'] = true;
    h['tut-zoom'] = true; // з мишею «Масштаб» не рахується ні в N, ні в M
    expect(tutorialCount(h, 'tut-adv-probe', false)).toEqual({ shown: 3, total: 15 });
    const t = make();
    t.observe(geoFacts(quiet({ probeFlying: true, labEmpty: true }), { probeDetected: true }));
    expect(card()).toBe('tut-geo');
    expect(document.querySelector('#tut-card .story-face')).toBeNull(); // картка «Зонд» — без портрета
    click('btn-tut-ok');
    expect(card()).toBe('tut-adv-probe'); // спершу «де кнопки», потім «чому»
    expect(document.getElementById('tut-count')!.textContent).toBe('Навчання · 2 з 15');
  });

  it('аудит PR #785: порада з черги не виринає на екрані результату бою (без фактів порад); на геосцені — нова подія', () => {
    const t = make();
    t.observe(geoFacts(quiet({ probeFlying: true }), { probeDetected: true }));
    expect(card()).toBe('tut-geo');
    t.observe(geoFacts(quiet({ probeLanded: true }), { probeDetected: true }));
    expect(t.queued()).toEqual(['tut-adv-landing']);
    t.observe(geoFacts(undefined, { inBattle: true })); // місію запущено, не закривши «Зонд»
    expect(card()).toBeNull();
    t.observe(geoFacts(undefined)); // екран результату: не бій, але факти порад не передаються
    expect(card()).toBeNull();
    expect(hints['tut-adv-landing']).toBeUndefined();
    t.observe(geoFacts(quiet({ missionDone: true }))); // геосцена: зонд уже не на землі — порада 2 зникає з черги
    expect(card()).toBe('tut-adv-trophy');
    expect(t.queued()).toEqual([]);
    expect(hints['tut-adv-landing']).toBeUndefined(); // покажеться на наступній посадці
  });

  it('порада 5 підсвічує панель «Ростер» цілком (заголовок з кнопкою вербування, п42.2)', () => {
    const t = make();
    t.observe(geoFacts(quiet()));
    t.observe(geoFacts(quiet({ wounded: true })));
    expect(card()).toBe('tut-adv-wounded');
    expect(document.getElementById('btn-hire')!.closest('section')!.classList.contains('tut-hl')).toBe(true);
  });

  it('техноманта найнято до показу — порада «Лабораторії» не з’являється, ключ — пройдено без показу (false)', () => {
    const t = make();
    t.observe(geoFacts(quiet()));
    expect(card()).toBeNull();
    expect(hints['tut-adv-lab']).toBe(false); // п41.3: пройдено без показу — у лічильник не йде
  });

  it('перший зонд: спершу «Зонд», потім порада 1 з підсвіткою «Операцій»; зонд сів, поки порада чекала, — її прибрано, далі порада 2', () => {
    const t = make();
    t.observe(geoFacts(quiet({ probeFlying: true }), { probeDetected: true }));
    expect(card()).toBe('tut-geo');
    expect(t.queued()).toEqual(['tut-adv-probe']);
    t.observe(geoFacts(quiet({ probeLanded: true }), { probeDetected: true }));
    expect(t.queued()).toEqual(['tut-adv-landing']); // порада 1 не показана — ключ не записано
    expect(hints['tut-adv-probe']).toBeUndefined();
    click('btn-tut-ok');
    expect(card()).toBe('tut-adv-landing');
    expect(document.getElementById('ops-panel')!.classList.contains('tut-hl')).toBe(true);
  });

  it('порада на екрані лишається, коли подія минула (зонд сів), — наступна в черзі', () => {
    const t = make();
    hints['tut-geo'] = true;
    t.observe(geoFacts(quiet({ probeFlying: true }), { probeDetected: true }));
    expect(card()).toBe('tut-adv-probe');
    t.observe(geoFacts(quiet({ probeLanded: true }), { probeDetected: true }));
    expect(card()).toBe('tut-adv-probe');
    expect(t.queued()).toEqual(['tut-adv-landing']);
  });

  it('«Пропустити навчання» позначає й поради; тумблер вимкнено — порад немає', () => {
    const t = make();
    t.observe(geoFacts(quiet({ labEmpty: true, day: 2 })));
    expect(card()).toBe('tut-adv-lab');
    click('btn-tut-skip');
    // п41.3: показана порада — true, пропущені — false (лічильник рахує лише показані)
    for (const k of ADV) expect(hints[k]).toBe(k === 'tut-adv-lab');
    t.observe(geoFacts(quiet({ spent: true, wounded: true })));
    expect(card()).toBeNull();

    hints = createParty(42).hints;
    const off = make();
    off.toggle();
    off.observe(geoFacts(quiet({ labEmpty: true })));
    expect(card()).toBeNull();
    expect(hints['tut-adv-lab']).toBeUndefined();
  });

  it('tutorialComplete: поради не тримають навчання «незавершеним», поки застосунок їх не показує', () => {
    const h = createParty(42).hints;
    for (const k of TUT_KEYS) if (TUT_CARDS[k].advisor !== true) h[k] = true;
    expect(tutorialComplete(h)).toBe(true);
    expect(tutorialComplete(h, true)).toBe(false);
    for (const k of ADV) h[k] = true;
    expect(tutorialComplete(h, true)).toBe(true);
  });
});

describe('п41.2: ключі порад у сейві — без нової версії', () => {
  it('показані поради переживають збереження; контрольна точка — без них', () => {
    const p = createParty(42);
    p.hints['tut-adv-lab'] = true;
    p.hints['tut-adv-day'] = true;
    const back = deserializeParty(serializeParty(p));
    expect(back.hints['tut-adv-lab']).toBe(true);
    expect(back.hints['tut-adv-day']).toBe(true);
    expect(back.hints['tut-adv-probe']).toBeUndefined();
    expect(hintsWithoutTutorial(p.hints)).toEqual({ intercept: false, mission: false, repair: false, evac: false });
  });
});
