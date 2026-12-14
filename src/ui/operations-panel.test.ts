// @vitest-environment jsdom
// п28.2 (ADR-0228 п. 7; рішення власника Т.281 кнопками: «А. Рядок», «Тип + «Перехопити» з номерами», «А. Рядок + «До
// події»»): панель «Операції» під мапою — усі старти; рядки інцидентів (п23.6, ADR-0197) перенесено з панелі
// «Інциденти» середньої колонки — ті самі тексти, кнопки й умови.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INCIDENT_WINDOW_MINUTES, type Incident } from '../core/incidents';
import { PROBE_KINDS, TICK_MINUTES, advanceTime, detectedProbes, type Probe } from '../core/geo';
import { addFighter } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import { incidentBlockReason, incidentBtnId, incidentShare } from './incidents-panel';
import { INCIDENT_SCENE, missionSceneUrl } from './mission-scene';
import { hoursText, probeNo } from './text';
import { REGION_NAMES, regionOf } from '../core/regions';
import { missionBonus } from '../core/economy';
import { incidentOrder, probeOrder, renderOperations, type OperationsDeps } from './operations-panel';
import { gateEnemyCount, heartEnemyCount } from '../core/assault';
import { bonusEnemies } from '../core/campaign';

function incident(over: Partial<Incident> = {}): Incident {
  return {
    id: 'incident1',
    type: 'порятунок',
    region: 'west',
    pos: { x: 2, y: 3 },
    spawnedAt: 1440,
    expiresAt: 1440 + INCIDENT_WINDOW_MINUTES,
    ...over,
  };
}

function withIncidents(list: Incident[]): Party {
  const party = createParty(42);
  party.geo.minute = 1440;
  party.campaign.incidents.list = list;
  return party;
}

function deps(over: Partial<{ inBattle: boolean; gameOver: boolean }> = {}) {
  return {
    inBattle: () => over.inBattle ?? false,
    isGameOver: () => over.gameOver ?? false,
    journal: vi.fn(),
    renderAll: vi.fn(),
    launchMission: vi.fn(),
    launchGate: vi.fn(),
    launchSeal: vi.fn(),
    launchHeart: vi.fn(),
    launchSortie: vi.fn(),
    launchFinale: vi.fn(),
    launchIncident: vi.fn(),
    launchRite: vi.fn(),
    launchRitual: vi.fn(),
    launchStorm: vi.fn(),
    launchLastStand: vi.fn(),
  } satisfies OperationsDeps;
}

const rows = (): string[] => [...document.querySelectorAll('#ops > div')].map((r) => r.textContent ?? '');

beforeEach(() => {
  document.body.innerHTML = '<button id="btn-event" title="До події">До події</button><div id="ops"></div>';
});

describe('п28.2: панель «Операції» — порожній стан', () => {
  it('стартувати нічого — лише рядок; Т.414 (ADR-0280): «До події» — одна, у шапці, у рядку кнопки немає', () => {
    renderOperations(createParty(42), deps());
    expect(rows()).toEqual(['Операцій немає — сенсорна сітка стежить за небом. Рухайте час.']);
    expect(document.querySelector('#ops button')).toBeNull();
  });
});

describe('п28.2: рядки інцидентів (п23.6, з панелі «Інциденти»)', () => {
  it('рядок: тип, район, вікно, премія за пресетом і кнопка запуску з id інциденту; менше вікно — першим', () => {
    const party = withIncidents([incident(), incident({ id: 'incident2', type: 'якір', region: 'south', expiresAt: 1440 + 270 })]);
    const d = deps();
    renderOperations(party, d);
    expect(rows()).toEqual([
      // п30.5 (ADR-0250): премія — у кнопці «▶ Премія 140», а не в рядку
      '⚠Якір Розриву · «Нетрі» · вікно 4,5 год▶ Премія 140▶ Довіра +20▶ Трофеї ×2', // п24.4 (231 (в)): десяткова кома
      '⚠Порятунок цивільних · «Порт» · вікно 12 год▶ Премія 140▶ Довіра +20▶ Трофеї ×2',
    ]);
    const els = [...document.querySelectorAll('#ops .op-incident')];
    expect(els.map((e) => e.id)).toEqual(['incident-incident2', 'incident-incident1']);
    expect(els[0]!.classList.contains('anchor')).toBe(true);
    expect(els[1]!.classList.contains('rescue')).toBe(true);
    const b = document.getElementById('btn-incident-incident2') as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    b.click();
    expect(d.launchIncident).toHaveBeenCalledWith('incident2');
  });

  // п30.4 (ADR-0249; рішення власника «Перед боєм»): нагорода — кнопкою старту; пара — підпис у рядку
  it('нагорода: «Довіра» і «Трофеї» — той самий запуск з нагородою, ті самі умови; пара — підпис; район вийшов — без «Довіри»', () => {
    const party = withIncidents([
      incident({ pair: 'incident2' }),
      incident({ id: 'incident2', type: 'якір', region: 'south', pair: 'incident1' }),
    ]);
    const d = deps();
    renderOperations(party, d);
    // п30.5 (ADR-0250): пара — з районом другого; «без премії» — у підказці кнопки
    expect(rows()).toEqual([
      expect.stringContaining('«Порт» · вікно 12 год · пара з «Нетрі»: старт закриє її▶'),
      expect.stringContaining('«Нетрі» · вікно 12 год · пара з «Порт»: старт закриє її▶'),
    ]);
    expect(document.getElementById('btn-incident-incident1-trust')!.title).toBe('Перемога: довіра району +20 замість +10, без премії');
    expect(document.getElementById('btn-incident-incident1-trophy')!.title).toBe('Перемога: трофеї ×2 за ворогів місії, без премії');
    (document.getElementById('btn-incident-incident1-trust') as HTMLButtonElement).click();
    (document.getElementById('btn-incident-incident2-trophy') as HTMLButtonElement).click();
    expect(d.launchIncident.mock.calls).toEqual([
      ['incident1', 'довіра'],
      ['incident2', 'трофеї'],
    ]);
    renderOperations(party, deps({ inBattle: true }));
    expect((document.getElementById('btn-incident-incident1-trust') as HTMLButtonElement).disabled).toBe(true);
    // аудит PR #626 (4): вимкнена кнопка — без підказки нагороди
    expect(document.getElementById('btn-incident-incident1-trust')!.title).toBe('');
    expect(document.getElementById('btn-incident-incident1-trophy')!.title).toBe('');
    party.campaign.regions.south = { trust: 0, out: true }; // аудит PR #625 (2): довіра району, що вийшов, не росте
    renderOperations(party, deps());
    expect(document.getElementById('btn-incident-incident2-trust')).toBeNull();
    expect(document.getElementById('btn-incident-incident2-trophy')).not.toBeNull();
  });

  it('премія — за пресетом («легкий» 168, «складний» 126) у кнопці запуску', () => {
    for (const [preset, bonus] of [
      ['легкий', 168],
      ['складний', 126],
    ] as const) {
      const party = withIncidents([incident()]);
      party.campaign.preset = preset;
      renderOperations(party, deps());
      expect(document.querySelector('#ops .meta')!.textContent).toBe('· вікно 12 год');
      expect(document.getElementById(incidentBtnId(incident()))!.textContent).toBe('▶ Премія ' + bonus);
    }
  });

  it('кнопка вимкнена в бою, після поразки і без боєготових — з причиною', () => {
    const party = withIncidents([incident()]);
    renderOperations(party, deps({ inBattle: true }));
    expect((document.getElementById(incidentBtnId(incident())) as HTMLButtonElement).disabled).toBe(true);
    renderOperations(party, deps({ gameOver: true }));
    expect((document.getElementById('btn-incident-incident1') as HTMLButtonElement).title).toBe('Партію програно');
    for (const s of party.roster.soldiers) party.roster.hospital[s.id] = 10;
    expect(incidentBlockReason(party, false)).toBe('Усі оперативники поранені — чекайте одужання або вербуйте');
    renderOperations(party, deps());
    const b = document.getElementById('btn-incident-incident1') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe('Усі оперативники поранені — чекайте одужання або вербуйте');
    expect(document.querySelector('#incident-incident1 .btn-why')!.textContent).toBe(b.title); // Т.43: причина рядком
    party.roster.soldiers = [];
    expect(incidentBlockReason(party, false)).toBe('Ростер порожній — вербування оперативника за кредити');
  });

  it('останній загін без кредитів на вербування — попередження, як у місії зонда', () => {
    const party = withIncidents([incident()]);
    party.roster.soldiers = party.roster.soldiers.slice(0, 1);
    party.econ.money = 10;
    renderOperations(party, deps());
    expect(document.querySelector('#incident-incident1 .mission-warn')!.textContent).toBe(
      '⚠ Останній загін, а на вербування бракує (10 з 80): загине — банкрутство.'
    );
  });
});

describe('п28.2: порядок рядків — фінали, інциденти, зонди на землі, збиті, у повітрі', () => {
  const probe = (id: string, status: Probe['status'], landedTicksLeft = 0): Probe =>
    ({ id, kind: 'розвідник', status, landedTicksLeft, detected: true, pos: { x: 1, y: 1 }, target: { x: 1, y: 1 } }) as Probe;

  it('probeOrder: на землі за вікном, далі збиті, далі в повітрі; рівні — у порядку виявлення', () => {
    const list = [
      probe('a', 'летить'),
      probe('b', 'приземлився', 9),
      probe('c', 'збитий'),
      probe('d', 'приземлився', 3),
      probe('e', 'летить'),
    ];
    expect(probeOrder(list).map((u) => u.id)).toEqual(['d', 'b', 'c', 'a', 'e']);
    expect(list.map((u) => u.id)).toEqual(['a', 'b', 'c', 'd', 'e']); // вхід не змінюється
  });

  it('incidentOrder: менше вікно першим, рівні — у порядку появи', () => {
    const list = [incident({ id: 'x', expiresAt: 900 }), incident({ id: 'y', expiresAt: 600 }), incident({ id: 'z', expiresAt: 600 })];
    expect(incidentOrder(list).map((i) => i.id)).toEqual(['y', 'z', 'x']);
  });

  it('у DOM: інцидент вище за зонд у повітрі; рядок зонда — значок ✈ і «Перехопити»', () => {
    const party = createParty(42);
    for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'летить'); i++) advanceTime(party.geo, 1);
    party.campaign.incidents.list = [incident({ spawnedAt: party.geo.minute, expiresAt: party.geo.minute + 600 })];
    renderOperations(party, deps());
    const kinds = [...document.querySelectorAll('#ops > .op')].map((r) => r.className);
    expect(kinds[0]).toBe('op op-incident rescue has-thumb');
    expect(kinds.at(-1)).toBe('op op-air');
    expect(document.querySelector('#ops .op-air .op-ico')!.textContent).toBe('✈');
    expect(document.querySelector('#ops .op-air button.intercept')!.textContent).toBe('✦ Перехопити');
  });

  it('аудит PR #602: Брама — вище за інцидент (фінали першими)', () => {
    const party = withIncidents([incident()]);
    party.research.completed.push('gate-key');
    renderOperations(party, deps());
    expect([...document.querySelectorAll('#ops > .op')].map((r) => r.className)).toEqual([
      'op op-final has-thumb',
      'op op-incident rescue has-thumb',
    ]);
    expect(document.querySelector('#ops > .op button')!.id).toBe('btn-gate');
  });

  it('аудит PR #602: «✦ N» вимкнені в бою і після банкрутства; ніхто не на базі — причина в рядку', () => {
    const party = createParty(42);
    for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'летить'); i++) advanceTime(party.geo, 1);
    addFighter(party.intercept, party.geo, 'east');
    for (const over of [{ inBattle: true }, { gameOver: true }]) {
      renderOperations(party, deps(over));
      const chase = [...document.querySelectorAll<HTMLButtonElement>('#ops [id^="btn-chase-"]')];
      expect(chase).toHaveLength(2);
      expect(chase.every((b) => b.disabled)).toBe(true);
    }
    for (const f of party.intercept.fighters) f.status = 'ремонт';
    renderOperations(party, deps());
    expect(document.querySelector('#ops .op-air')!.textContent).toContain('перехоплювач у ремонті');
    expect(document.querySelector('#ops .op-air button')).toBeNull();
  });

  it('два перехоплювачі: «Перехопити» і «✦ N» на кожен боєготовий; пошкоджений — без своєї кнопки', () => {
    const party = createParty(42);
    for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'летить'); i++) advanceTime(party.geo, 1);
    const u = detectedProbes(party.geo).find((p) => p.status === 'летить')!;
    addFighter(party.intercept, party.geo, 'east');
    addFighter(party.intercept, party.geo, 'south');
    party.intercept.fighters[1]!.hp = 1;
    renderOperations(party, deps());
    const ids = [...document.querySelectorAll('#op-probe-' + u.id + ' button')].map((b) => b.id || b.textContent);
    // п42.4 (Т.420): «✦ Перехопити» — з id (меню дій тапом по ангару натискає її)
    expect(ids).toEqual(['btn-intercept-' + u.id, 'btn-chase-1-' + u.id, 'btn-chase-3-' + u.id]);
  });
});

// п30.7 (ADR-0252): рядок вилазки третьої мети «по той бік»
describe('п30.7: вилазка «по той бік»', () => {
  it('рядок і кнопка «▶ Вилазка N з 3»; повтор після поразки — рядка немає; немає боєготових — кнопка вимкнена', () => {
    const party = createParty(42);
    party.campaign.third = { sorties: 1 };
    const d = deps();
    renderOperations(party, d);
    expect(rows()[0]).toBe('◎По той бік · вилазка 2 · третя мета · 6 ворогів · без евакуації · ліміт 12 ходів▶ Вилазка 2 з 3');
    (document.getElementById('btn-sortie') as HTMLButtonElement).click();
    expect(d.launchSortie).toHaveBeenCalledTimes(1);
    party.campaign.third = { sorties: 1, sortieReadyAt: party.geo.minute + 1 };
    renderOperations(party, deps());
    expect(document.getElementById('btn-sortie')).toBeNull();
    party.campaign.third = { sorties: 0 };
    party.roster.soldiers = [];
    renderOperations(party, deps());
    expect((document.getElementById('btn-sortie') as HTMLButtonElement).disabled).toBe(true);
  });
});

// п30.8 (ADR-0253): фінал третьої мети «джерело Голосу»
describe('п30.8: фінал «джерело Голосу»', () => {
  it('після трьох вилазок — рядок і кнопка фіналу; повтор після поразки і третя перемога — рядка немає', () => {
    const party = createParty(42);
    party.campaign.third = { sorties: 3 };
    const d = deps();
    renderOperations(party, d);
    expect(rows()[0]).toBe(
      '◎Джерело Голосу · фінал третьої мети · Аватар Голосу і 6 ворогів · без евакуації · ліміт 12 ходів▶ Фінал: джерело Голосу'
    );
    expect(document.getElementById('btn-sortie')).toBeNull();
    (document.getElementById('btn-finale') as HTMLButtonElement).click();
    expect(d.launchFinale).toHaveBeenCalledTimes(1);
    party.campaign.third = { sorties: 3, finaleReadyAt: party.geo.minute + 1 };
    renderOperations(party, deps());
    expect(document.getElementById('btn-finale')).toBeNull();
    party.campaign.third = { sorties: 2 };
    renderOperations(party, deps());
    expect(document.getElementById('btn-finale')).toBeNull();
  });
});

// п32.5 (ADR-0264): число супроводу «Серця» — за пресетом партії (HEART_ESCORT; п37.5 — 6 / 9 / 10)
describe('п32.5: «Серце Розриву» в «Операціях»', () => {
  it('рядок фіналу другої мети — супровід рівня партії', () => {
    for (const [preset, n] of [
      ['легкий', 6],
      ['норма', 9],
      ['складний', 10],
    ] as const) {
      const party = createParty(42, preset);
      party.campaign.second = { sealed: [], heartReadyAt: party.geo.minute, victoryDay: null, score: null };
      renderOperations(party, deps());
      expect(rows()[0]).toBe('◎Серце Розриву · фінал другої мети · ' + n + ' ворогів▶ Атакувати Серце Розриву');
      expect(document.getElementById('btn-heart')).not.toBeNull();
    }
  });
});

// п38.4 (Т.388, ADR-0275 п. 5; беклог 382 (а)): рядки «Брами» й «Серця» — число ворогів, яке рахує ядро для бою:
// з надбавкою за п'ятого бійця (extraEnemies) і «Новою грою+» (bonusEnemies); до п38.4 «Брама» — стала 6, «Серце» — без
// надбавки за п'ятого. Рядок і бій — одна функція (gateEnemyCount / heartEnemyCount у src/core/assault.ts).
describe('п38.4: число ворогів «Брами» й «Серця» в «Операціях» — як у ядрі', () => {
  // загін 5: «Тактична мережа I / II» і п'ятеро боєготових
  function fivePack(party: Party): void {
    party.research.completed.push('tac-net-1', 'tac-net-2');
    const s0 = party.roster.soldiers[0]!;
    for (let i = party.roster.soldiers.length; i < 5; i++) party.roster.soldiers.push({ ...s0, id: 's9' + i, name: 'Боєць ' + i });
  }

  it('Брама: 6 із загоном 4, 7 із загоном 5, 8 із загоном 5 на «Новій грі+ 2»', () => {
    const party = createParty(42);
    party.research.completed.push('gate-key');
    renderOperations(party, deps());
    expect(rows()[0]).toBe('◎Брама Розриву · фінальна місія · 6 ворогів▶ Атакувати Браму Розриву');
    fivePack(party);
    renderOperations(party, deps());
    expect(rows()[0]).toBe('◎Брама Розриву · фінальна місія · 7 ворогів▶ Атакувати Браму Розриву');
    expect(gateEnemyCount(party, 5)).toBe(7);
    party.campaign.ngPlus = 2;
    renderOperations(party, deps());
    expect(bonusEnemies(party)).toBe(1);
    expect(rows()[0]).toBe('◎Брама Розриву · фінальна місія · 8 ворогів▶ Атакувати Браму Розриву');
  });

  it('Серце: супровід пресету + 1 за п’ятого бійця (норма — 10), як у бою', () => {
    for (const [preset, n] of [
      ['легкий', 7],
      ['норма', 10],
      ['складний', 11],
    ] as const) {
      const party = createParty(42, preset);
      fivePack(party);
      party.campaign.second = { sealed: [], heartReadyAt: party.geo.minute, victoryDay: null, score: null };
      renderOperations(party, deps());
      expect(rows()[0]).toBe('◎Серце Розриву · фінал другої мети · ' + n + ' ворогів▶ Атакувати Серце Розриву');
      expect(heartEnemyCount(party, 5)).toBe(n);
    }
  });

  it('боєготових менше за місця загону — надбавки немає (рядок рахує тих, хто полетить)', () => {
    const party = createParty(42);
    party.research.completed.push('gate-key', 'tac-net-1', 'tac-net-2');
    party.roster.soldiers = party.roster.soldiers.slice(0, 4);
    renderOperations(party, deps());
    expect(rows()[0]).toContain('· 6 ворогів');
  });
});

// п52.3 (Т.497, ADR-0293 п. 3; рішення власника «Макети + Gemini · фаза»; макет t495/ops-1366)
describe('п52.3: мініатюра сцени, значки району, премії й вікна, смужка часу вікна', () => {
  const landed = (party: Party): Probe => {
    for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'приземлився'); i++) advanceTime(party.geo, 1);
    return detectedProbes(party.geo).find((u) => u.status === 'приземлився')!;
  };

  it('зонд на землі: «Зонд-<тип> №N», ⌖ район, ¤ +премія, ⧗ вікно, смужка — частка вікна; сцена — як у брифінгу', () => {
    const party = createParty(42);
    const u = landed(party);
    renderOperations(party, deps());
    const row = document.getElementById('op-probe-' + u.id)!;
    expect(row.classList.contains('has-thumb')).toBe(true);
    const scene = u.kind === 'збирач' ? 'probe-harvester' : 'probe-scout';
    expect(row.dataset.scene).toBe(scene);
    expect(row.querySelector('img.op-thumb')!.getAttribute('src')).toBe(missionSceneUrl(scene));
    expect(row.querySelector('.op-text b')!.textContent).toBe('Зонд-' + u.kind + ' ' + probeNo(u.id));
    const chips = [...row.querySelectorAll('.op-chip')].map((c) => c.textContent);
    expect(chips).toEqual([
      '⌖ район ' + REGION_NAMES[regionOf(u.pos)],
      '¤ премія +' + missionBonus(u.kind, party.campaign.preset),
      '⧗ вікно ' + hoursText((u.landedTicksLeft * TICK_MINUTES) / 60),
    ]);
    // слова — для зчитувача; на екрані — значок і число
    expect([...row.querySelectorAll('.op-chip .sr-only')].map((c) => c.textContent)).toEqual([' район', ' премія', ' вікно']);
    const pct = Math.round((u.landedTicksLeft / PROBE_KINDS[u.kind].landingTicks) * 100);
    expect((row.querySelector('.op-bar > i') as HTMLElement).style.width).toBe(pct + '%');
    expect(row.querySelector('button.mission')!.id).toBe('btn-mission-' + u.id);
  });

  it('збитий зонд — «· збитий», «⧗ місія без строку», без смужки', () => {
    const party = createParty(42);
    const u = landed(party);
    u.status = 'збитий';
    renderOperations(party, deps());
    const row = document.getElementById('op-probe-' + u.id)!;
    expect(row.querySelector('.op-text b')!.textContent).toBe('Зонд-' + u.kind + ' ' + probeNo(u.id) + ' · збитий');
    expect(row.querySelector('.op-chip.win')!.textContent).toBe('⧗ місія без строку');
    expect(row.querySelector('.op-bar')).toBeNull();
  });

  it('інцидент — мініатюра його сцени і смужка вікна; фінал — мініатюра без смужки', () => {
    const party = withIncidents([incident({ type: 'якір', spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES / 4 })]);
    party.research.completed.push('gate-key');
    renderOperations(party, deps());
    const inc = document.getElementById('incident-incident1')!;
    expect(inc.dataset.scene).toBe(INCIDENT_SCENE['якір']);
    const share = Math.round(incidentShare(party.campaign.incidents.list[0]!, party.geo.minute) * 100);
    expect((inc.querySelector('.op-bar > i') as HTMLElement).style.width).toBe(share + '%');
    const gate = document.querySelector<HTMLElement>('#ops .op-final')!;
    expect(gate.dataset.scene).toBe('gate');
    expect(gate.querySelector('.op-bar')).toBeNull();
    // текст рядка — як до п52.3 (значок лишається в тексті, CSS ховає його поруч із мініатюрою)
    expect(rows()[0]).toMatch(/^◎Брама Розриву · фінальна місія/);
  });
});
