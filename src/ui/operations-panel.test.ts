// @vitest-environment jsdom
// src/ui/operations-panel.test.ts
// Тести модуля (ADR-0299): злито з operations-panel, betrayal-p36-7, siege-p40-3.

// Шапка колишнього operations-panel:
// п28.2 (ADR-0228 п. 7; рішення власника Т.281 кнопками: «А. Рядок», «Тип + «Перехопити» з номерами», «А. Рядок + «До
// події»»): панель «Операції» під мапою — усі старти; рядки інцидентів (п23.6, ADR-0197) перенесено з панелі
// «Інциденти» середньої колонки — ті самі тексти, кнопки й умови.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INCIDENT_WINDOW_MINUTES, type Incident } from '../core/incidents';
import { PROBE_KINDS, TICK_MINUTES, advanceTime, detectedProbes, type Probe, geoDay } from '../core/geo';
import { addFighter } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import { incidentBlockReason, incidentBtnId, incidentShare, stormAlpha } from './incidents-panel';
import { INCIDENT_SCENE, missionSceneUrl } from './mission-scene';
import { hoursText, probeNo } from './text';
import { REGION_NAMES, regionOf, REGION_IDS } from '../core/regions';
import { missionBonus } from '../core/economy';
import { incidentOrder, probeOrder, renderOperations, type OperationsDeps } from './operations-panel';
import { gateEnemyCount, heartEnemyCount, completeGate, completeAssault } from '../core/assault';
import { bonusEnemies, campaignTick } from '../core/campaign';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { completeBetrayalFinale, completeRite, enterBetrayal, type BetrayalState } from '../core/betrayal';
import { storyTick } from '../core/story';
import {
  firstVictoryText,
  goalNextText,
  victoryText,
  endScore,
  renderEndScreens,
  renderGoalPanel,
  siegeBarHtml,
  victoryScore,
} from './campaign-panel';
import { geoEventText } from './journal';
import { campaignBanner, evacConfirmText } from './battle';
import { storyView } from './story-card';
import { createRitualMission, createStormMission } from '../core/mission';
import { completeLastStand, completeStorm, enterSiege, siegeDay } from '../core/siege';
import { STORY_TEXTS } from './story-texts';
import { missionBrief } from './loadout';
import htmlRaw from '../../index.html?raw';

describe('operations-panel: operations-panel', () => {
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

    it('п70.3 (Т.668): «Ретранслятор» — мета в рядку інциденту', () => {
      renderOperations(withIncidents([incident({ type: 'ретранслятор' })]), deps());
      expect(document.querySelector('#ops .op-incident')!.textContent).toContain('втримайте ретранслятор 3 ходи поспіль');
    });

    it('п84.3 (Т.803): «Заслін» — мета в рядку інциденту; «Оборона» — своя', () => {
      renderOperations(withIncidents([incident({ type: 'заслін' })]), deps());
      expect(document.querySelector('#ops .op-incident')!.textContent).toContain('втримайте генератор 8 ходів, три хвилі');
      renderOperations(withIncidents([incident({ type: 'оборона' })]), deps());
      expect(document.querySelector('#ops .op-incident')!.textContent).not.toContain('три хвилі');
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
        '◎Джерело Голосу · фінал третьої мети · Аватар Голосу і 10 ворогів · без евакуації · ліміт 12 ходів▶ Фінал: джерело Голосу'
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

  // п32.5 (ADR-0264): число супроводу «Серця» — за пресетом партії (HEART_ESCORT; п88.2 — 6 / 13 / 14)
  describe('п32.5: «Серце Розриву» в «Операціях»', () => {
    it('рядок фіналу другої мети — супровід рівня партії', () => {
      for (const [preset, n] of [
        ['легкий', 6],
        ['норма', 13],
        ['складний', 14],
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

    it('Серце: супровід пресету + 1 за п’ятого бійця (норма — 14), як у бою', () => {
      for (const [preset, n] of [
        ['легкий', 7],
        ['норма', 14],
        ['складний', 15],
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

    it('п58.2 (ADR-0307 EARS 6б): обраний загін 4 з 5 — на одного ворога менше', () => {
      const party = createParty(42);
      party.research.completed.push('gate-key');
      fivePack(party);
      party.roster.pick = party.roster.soldiers.slice(0, 4).map((s) => s.id);
      renderOperations(party, deps());
      expect(rows()[0]).toContain('· 6 ворогів');
      delete party.roster.pick;
      renderOperations(party, deps());
      expect(rows()[0]).toContain('· 7 ворогів');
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
});

// src/ui/betrayal-p36-7.test.ts — п36.7 (ADR-0270; рішення власника 07.12.2026 «Тексти як є · схвалюю»): «Зрада в
// місті» в інтерфейсі — рядки «Операцій», «Мета кампанії», екран перемоги, журнал, банери бою й картка сліду.
describe('operations-panel: betrayal-p36-7', () => {
  const DAY = 1440;
  const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);

  function inBetrayal(seed = 42): Party {
    const p = createParty(seed);
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    tick(p);
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    p.geo.minute = 9000;
    completeFinale(p, 'перемога', 5);
    enterBetrayal(p);
    p.campaign.threat = 10;
    return p;
  }
  function withRite(p: Party): void {
    while (p.campaign.betrayal!.rite === undefined) {
      p.geo.minute = geoDay(p.geo) * DAY;
      tick(p);
    }
  }
  function deps(): OperationsDeps {
    return {
      inBattle: () => false,
      isGameOver: () => false,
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
    };
  }
  const exposedTo = (p: Party, traitor: BetrayalState['traitor']): void => {
    const b = p.campaign.betrayal!;
    b.traitor = traitor;
    b.suspects = [traitor];
    b.clues = 3;
    delete b.accuse;
    delete b.rite;
    b.finaleReadyAt = p.geo.minute;
  };

  beforeEach(() => {
    document.body.innerHTML = '<button id="btn-event" title="До події">До події</button><div id="ops"></div>';
  });

  describe('п36.7: «Операції» — «Обряд» і фінал', () => {
    it('рядок «Обряду» з кнопкою «▶ Запустити місію»; рядок фіналу з «▶ Зірвати ритуал»', () => {
      const p = inBetrayal();
      withRite(p);
      const d = deps();
      renderOperations(p, d);
      const row = document.getElementById('op-rite')!;
      expect(row.textContent).toContain('Обряд · «');
      expect(row.textContent).toContain(' · культисти · перемога — слід');
      (document.getElementById('btn-rite') as HTMLButtonElement).click();
      expect(d.launchRite).toHaveBeenCalledTimes(1);
      exposedTo(p, 'south');
      renderOperations(p, d);
      expect(document.getElementById('op-rite')).toBeNull();
      const btn = document.getElementById('btn-ritual') as HTMLButtonElement;
      expect(btn.textContent).toBe('▶ Зірвати ритуал');
      expect(btn.parentElement!.textContent).toContain('Зірвати ритуал · «Нетрі» · 3 кола за 4 ходи · без евакуації');
      btn.click();
      expect(d.launchRitual).toHaveBeenCalledTimes(1);
    });

    // п36.9 (ADR-0272; рішення власника «Складному 5 · схвалюю»): на «складному» фінал — 5 ходів
    // Т.493 (ADR-0292): 5 → 4 ходи
    it('рядок фіналу на «складному» — «3 кола за 4 ходи»', () => {
      const p = inBetrayal();
      p.campaign.preset = 'складний';
      exposedTo(p, 'south');
      renderOperations(p, deps());
      expect(document.getElementById('btn-ritual')!.parentElement!.textContent).toContain('3 кола за 4 ходи · без евакуації');
    });
  });

  describe('п36.7: «Мета кампанії» й екран перемоги', () => {
    it('сліди й підозрювані; після викриття — зрадник і район ритуалу', () => {
      const p = inBetrayal();
      expect(goalNextText(p)).toBe('Зрада в місті: слідів 0 з 3. Підозрювані: Гнат, Ілона, Остап, Ганна.');
      exposedTo(p, 'east');
      expect(goalNextText(p)).toBe('Зрадник — бригадир Остап. Зірвіть ритуал у Промзоні.');
      exposedTo(p, 'north');
      expect(goalNextText(p)).toBe('Зрадниця — радниця Ілона. Зірвіть ритуал у Шпилях.');
    });
    it('четверта перемога: текст, рядок «Зраду викрито»', () => {
      const p = inBetrayal();
      exposedTo(p, 'east');
      completeBetrayalFinale(p, 'перемога');
      const day = p.campaign.betrayal!.victoryDay!;
      expect(victoryText(p)).toBe('Зрадника, бригадира Остапа, викрито, ритуал зірвано на ' + day + '-й добі.');
      expect(firstVictoryText(p)).toContain(' · Зраду викрито: ');
      expect(goalNextText(p)).toBe('Зраду викрито.');
    });
  });

  describe('п36.7: журнал і банери', () => {
    it('рядки подій «Зради»', () => {
      const t = (e: Parameters<typeof geoEventText>[0]): string | undefined => geoEventText(e, new Set())?.text;
      expect(t({ type: 'betrayal_start', threat: 0, minute: 0 })).toBe('⚠ Зрада в місті: культ веде хтось із голів районів');
      expect(t({ type: 'rite_spawned', region: 'west', pos: { x: 1, y: 1 }, minute: 0 })).toBe('⚠ Обряд у районі «Порт» — вікно 12 год');
      expect(t({ type: 'betrayal_clue', region: 'west', minute: 0 })).toBe('✓ Слід знімає підозру з боцмана Гната');
      expect(t({ type: 'rite_missed', region: 'west', minute: 0 })).toBe('✗ Обряд у «Порт» не зірвано — загроза +5');
      expect(t({ type: 'betrayal_ritual', minute: 0 })).toBe('✗ Ритуал культу — загроза +5');
      expect(t({ type: 'betrayal_accused', region: 'east', right: true, minute: 0 })).toBe(
        '✓ Звинувачення влучне: зрадник — бригадир Остап'
      );
      expect(t({ type: 'betrayal_accused', region: 'north', right: false, minute: 0 })).toBe(
        '✗ Хибне звинувачення: радниця Ілона — довіра Шпилів −20, загроза +10'
      );
      expect(t({ type: 'betrayal_finale_lost', minute: 0 })).toBe('✗ Ритуал не зірвано — загроза +20, повтор через добу');
      // Т.677 (ADR-0335 п. 9): число несе подія «складного»; запис без числа (старий сейв) — +20
      expect(t({ type: 'betrayal_finale_lost', threat: 10, minute: 0 })).toBe('✗ Ритуал не зірвано — загроза +10, повтор через добу');
      expect(geoEventText({ type: 'betrayal_finale_lost', threat: 10, minute: 0 }, new Set(), [], { ngPlus: 1 })?.text).toContain(
        'загроза +11,'
      );
      expect(t({ type: 'betrayal_victory', day: 52, score: 1, minute: 0 })).toBe('★ Зраду викрито на 52-й добі');
    });
    it('банери бою й евакуація останнього в «Обряді»', () => {
      expect(campaignBanner('обряд', 'перемога')).toBe('ОБРЯД ЗІРВАНО ✓ — ЗНАЙДЕНО СЛІД');
      expect(campaignBanner('обряд', 'поразка')).toBe('ОБРЯД НЕ ЗІРВАНО ✗ — загроза +5');
      expect(campaignBanner('ритуал', 'перемога')).toBe('РИТУАЛ ЗІРВАНО ✓ — ЗРАДУ ВИКРИТО');
      expect(campaignBanner('ритуал', 'поразка')).toBe('РИТУАЛ НЕ ЗІРВАНО ✗ — повтор через добу, загроза +20');
      // Т.677: банер — число пресета партії, з множником «Нової гри+»
      for (const [preset, n] of [
        ['легкий', 20],
        ['норма', 20],
        ['складний', 15],
      ] as const)
        expect(campaignBanner('ритуал', 'поразка', { preset })).toBe('РИТУАЛ НЕ ЗІРВАНО ✗ — повтор через добу, загроза +' + n);
      expect(campaignBanner('ритуал', 'поразка', { preset: 'складний', ngPlus: 1 })).toContain('загроза +17'); // 16,5 — округлено (ngThreatShown)
      const st = createRitualMission(createParty(1).geo, 'west', 10).state;
      expect(evacConfirmText(st, undefined, 'Іван', 'обряд')).toBe(
        'Іван — останній оперативник на полі. Місію буде завершено: обряд не зірвано — загроза +5.'
      );
    });
  });

  describe('п36.7: картка сліду', () => {
    it('текст з тим, з кого знято підозру, і підозрюваними; кнопки «Чекати слідів» і звинувачення', () => {
      const p = inBetrayal();
      withRite(p);
      completeRite(p, 'перемога');
      tick(p);
      p.story.queue = [];
      storyTick(p, p.story);
      p.story.queue = p.story.queue.filter((e) => e.card === 'betrayal-clue');
      const clue = [...p.geo.log].reverse().find((e) => e.type === 'betrayal_clue');
      expect(clue).toBeDefined();
      const v = storyView(p)!;
      expect(v.name).toBe('Ярема');
      expect(v.text).toMatch(/^Слід знімає підозру з(і)? .+\. Під підозрою: .+\. Схибимо — район образиться, загроза зросте\.$/);
      expect(v.buttons[0].label).toBe('Чекати слідів');
      expect(v.buttons.length).toBe(1 + p.campaign.betrayal!.suspects.length);
      expect(v.buttons[1].label).toMatch(/^Звинуватити: \S+ \(−20 довіри, \+10 загрози, якщо хибно\)$/);
    });
  });
});

// src/ui/siege-p40-3.test.ts — п40.3 (ADR-0277; рішення власника на картці п40.3): «Облога міста» в інтерфейсі — рядки
// «Операцій», «Мета кампанії» зі шкалою облоги, екран перемоги, журнал, банери бою, сюжетні картки, хвіст 393 (а).
describe('operations-panel: siege-p40-3', () => {
  const DAY = 1440;
  const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);

  function inSiege(seed = 42): Party {
    const p = createParty(seed);
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    tick(p);
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    p.geo.minute = 9000;
    completeFinale(p, 'перемога', 5);
    enterSiege(p);
    p.campaign.threat = 10;
    return p;
  }
  function nextDay(p: Party): void {
    p.geo.minute = geoDay(p.geo) * DAY;
    tick(p);
    if (p.campaign.assaultPending) completeAssault(p, 'перемога');
  }
  function toSiegeDay(p: Party, n: number): void {
    while (siegeDay(p.campaign.siege!, geoDay(p.geo)) < n) {
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      nextDay(p);
    }
  }
  function deps(): OperationsDeps {
    return {
      inBattle: () => false,
      isGameOver: () => false,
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
    };
  }

  beforeEach(() => {
    document.body.innerHTML = '<button id="btn-event" title="До події">До події</button><div id="ops"></div><div id="campaign-goal"></div>';
  });

  describe('п40.3: «Операції» — «Штурм району» і «Остання оборона»', () => {
    it('рядок штурму з вікном, генератором і числом ворогів; кнопка — launchStorm', () => {
      const p = inSiege();
      toSiegeDay(p, 3);
      const storm = p.campaign.siege!.storm!;
      const d = deps();
      renderOperations(p, d);
      const row = document.getElementById('op-storm')!;
      expect(row.textContent).toContain('Штурм району · «' + REGION_NAMES[storm.region] + '»');
      expect(row.textContent).toMatch(/вікно [\d,]+ год · втримайте генератор 8 ходів · \d+ ворогів/);
      (document.getElementById('btn-storm') as HTMLButtonElement).click();
      expect(d.launchStorm).toHaveBeenCalledTimes(1);
    });
    it('на 10-й добі — «▶ Остання оборона»; штурм бази чекає — кнопка вимкнена з причиною', () => {
      const p = inSiege();
      toSiegeDay(p, 10);
      const d = deps();
      renderOperations(p, d);
      const btn = document.getElementById('btn-last-stand') as HTMLButtonElement;
      expect(btn.textContent).toBe('▶ Остання оборона');
      expect(btn.parentElement!.textContent).toContain(
        'Остання оборона · вузол «Рубіж» · штурм і 2 хвилі · тримайте 8 ходів · без евакуації'
      );
      btn.click();
      expect(d.launchLastStand).toHaveBeenCalledTimes(1);
      p.campaign.assaultPending = true;
      renderOperations(p, d);
      const off = document.getElementById('btn-last-stand') as HTMLButtonElement;
      expect(off.disabled).toBe(true);
      expect(off.title).toBe('Спершу — штурм бази');
    });
  });

  describe('п40.3: «Мета кампанії» — шкала облоги', () => {
    it('доба й район штурму; шкала — 10 клітинок, ⚔ на 4-й і 8-й, ◎ на 10-й; поруч — район і вікно', () => {
      const p = inSiege();
      toSiegeDay(p, 3);
      const storm = p.campaign.siege!.storm!;
      expect(goalNextText(p)).toMatch(/^Облога: доба 3 з 10\. Штурм району — у «(Порту|Шпилях|Промзоні|Нетрях)»\.$/);
      renderGoalPanel(p);
      const box = document.getElementById('campaign-goal')!;
      expect(box.classList.contains('sieging')).toBe(true);
      const bar = box.querySelector('.goal-siege')!;
      expect(bar.querySelector('.siege-label')!.textContent).toBe('Облога: доба 3 з 10');
      const cells = [...bar.querySelectorAll('.siege-bar i')];
      expect(cells).toHaveLength(10);
      expect(cells.map((c) => c.textContent).join('')).toBe('⚔⚔◎');
      expect(cells[3].textContent).toBe('⚔');
      expect(cells[7].textContent).toBe('⚔');
      expect(cells.map((c) => c.className.split(' ')[0])).toEqual(['done', 'done', 'now', ...Array(7).fill('later')]);
      expect(bar.querySelector('.siege-storm')!.textContent).toMatch(new RegExp('^⚠ ' + REGION_NAMES[storm.region] + ' · [\\d,]+ год$'));
      completeStorm(p, 'перемога');
      renderGoalPanel(p);
      expect(document.querySelector('#campaign-goal .siege-storm')).toBeNull(); // штурму немає — і району поруч
    });
    it('«Остання оборона» відкрита, програна — нова спроба; виграна — «Місто втримано.»', () => {
      const p = inSiege();
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      expect(goalNextText(p)).toBe('Остання оборона відкрита — бій в «Операціях».');
      completeLastStand(p, 'поразка');
      expect(goalNextText(p)).toBe('Остання оборона — нова спроба через 24 год.');
      p.geo.minute += 30;
      expect(goalNextText(p)).toBe('Остання оборона — нова спроба через 23,5 год.');
      p.geo.minute -= 30;
      p.geo.minute = p.campaign.siege!.finaleReadyAt!;
      completeLastStand(p, 'перемога');
      expect(goalNextText(p)).toBe('Місто втримано.');
      renderGoalPanel(p);
      expect(document.getElementById('campaign-goal')!.classList.contains('sieging')).toBe(false);
    });
  });

  describe('п40.3: екран перемоги й рахунок', () => {
    it('текст перемоги, рядок «Місто втримано», шкала з 10 заповнених клітинок, рахунок облоги', () => {
      const p = inSiege();
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      completeLastStand(p, 'перемога');
      const s = p.campaign.siege!;
      expect(victoryText(p)).toBe('Місто втримано: десять діб облоги, остання оборона виграна на ' + s.victoryDay + '-й добі.');
      expect(firstVictoryText(p)).toContain(' · Місто втримано: ');
      expect(victoryScore(p)).toBe(s.score);
      expect(endScore(p)).toBe(s.score);
      const div = document.createElement('div');
      div.innerHTML = siegeBarHtml(p, false);
      expect([...div.querySelectorAll('.siege-bar i')].every((c) => c.classList.contains('done'))).toBe(true);
      expect(div.querySelector('.siege-storm')).toBeNull();
      expect(div.querySelector('.siege-label')).toBeNull(); // на екрані перемоги — лише шкала
    });
    it('після перемоги в облозі — «Тримати місто» і «Зрада в місті», «Облоги» немає; після «Зради» — «Облога» є', () => {
      document.body.innerHTML =
        '<section id="campaign-victory"><div id="campaign-victory-scene"></div><p id="campaign-victory-text"></p><span id="campaign-score"></span><div id="campaign-score-lines"></div><p id="campaign-first-score"></p><button id="btn-ng-plus"></button><button id="btn-hold-city"></button><button id="btn-betrayal"></button><button id="btn-siege"></button><div id="campaign-siege-bar"></div><button id="btn-continue"></button></section><section id="campaign-defeat"></section>';
      const p = inSiege();
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      completeLastStand(p, 'перемога');
      renderEndScreens(p, true, false);
      const shown = (id: string): boolean => !document.getElementById(id)!.classList.contains('hidden');
      expect(shown('btn-hold-city')).toBe(true);
      expect(shown('btn-betrayal')).toBe(true);
      expect(shown('btn-siege')).toBe(false);
      expect(document.querySelectorAll('#campaign-siege-bar .siege-bar i.done')).toHaveLength(10);
      // «Зрада» після облоги виграна — екран без шкали облоги
      p.geo.minute += DAY;
      enterBetrayal(p);
      const b = p.campaign.betrayal!;
      b.suspects = [b.traitor];
      b.finaleReadyAt = p.geo.minute;
      completeBetrayalFinale(p, 'перемога');
      renderEndScreens(p, true, false);
      expect(shown('campaign-siege-bar')).toBe(false);
      expect(shown('btn-siege')).toBe(false);
    });
  });

  describe('п40.3: журнал, банери, брифінг і підсвітка', () => {
    it('рядки подій облоги', () => {
      const t = (e: Parameters<typeof geoEventText>[0]): string | undefined => geoEventText(e, new Set())?.text;
      expect(t({ type: 'siege_start', threat: 0, minute: 0 })).toBe('⚑ Облога міста: втримати 10 діб');
      expect(t({ type: 'storm_spawned', region: 'west', pos: { x: 1, y: 1 }, minute: 0 })).toBe('⚠ Штурм району «Порт» — вікно 12 год');
      expect(t({ type: 'storm_won', region: 'west', minute: 0 })).toBe('✓ Штурм у «Порту» відбито');
      expect(t({ type: 'storm_missed', region: 'east', minute: 0 })).toBe('✗ Штурм у «Промзоні» не відбито — загроза +10, довіра −15');
      expect(t({ type: 'siege_assault', n: 2, merged: false, minute: 0 })).toBe('⚔ Облога: штурм бази, доба 8');
      expect(t({ type: 'last_stand_open', minute: 0 })).toBe('◎ Остання оборона відкрита');
      expect(t({ type: 'last_stand_lost', minute: 0 })).toBe('✗ Остання оборона програна — загроза +20, повтор через добу');
      expect(t({ type: 'siege_victory', day: 61, score: 1, minute: 0 })).toBe('★ Місто втримано на 61-й добі');
    });
    it('банери бою й евакуація останнього в «Штурмі району»', () => {
      expect(campaignBanner('штурм району', 'перемога')).toBe('ШТУРМ ВІДБИТО ✓');
      expect(campaignBanner('штурм району', 'поразка')).toBe('РАЙОН НЕ ВТРИМАНО ✗ — загроза +10, довіра −15');
      expect(campaignBanner('остання оборона', 'перемога')).toBe('МІСТО ВТРИМАНО ✓');
      expect(campaignBanner('остання оборона', 'поразка')).toBe('ОБОРОНУ ПРОРВАНО ✗ — повтор через добу, загроза +20');
      const st = createStormMission(createParty(1).geo, 'west').state;
      expect(evacConfirmText(st, 'оборона', 'Іван', 'штурм району')).toBe(
        'Іван — останній оперативник на полі. Місію буде завершено: штурм не відбито — загроза +10, довіра району −15.'
      );
    });
    it('брифінг: «Штурм району» з районом, «Остання оборона»; підсвітка району — 0,30 і 0,14 через тік', () => {
      const p = inSiege();
      toSiegeDay(p, 3);
      expect(missionBrief(p, { kind: 'storm' })).toEqual({
        scene: 'storm', // п40.4 (Т.403): своя сцена замість «Оборони»
        title: 'Штурм району',
        region: p.campaign.siege!.storm!.region,
      });
      expect(missionBrief(p, { kind: 'last-stand' })).toEqual({ scene: 'last-stand', title: 'Остання оборона' });
      expect([0, 30, 60, 90].map(stormAlpha)).toEqual([0.3, 0.14, 0.3, 0.14]); // пульс — через тік
    });
  });

  describe('п40.3: сюжетні картки облоги', () => {
    it('вхід, перший штурм бази, «Остання оборона» відкрита й програна, перемога — з текстами з картки', () => {
      const p = inSiege();
      p.story.queue = [];
      storyTick(p, p.story);
      expect(p.story.queue.map((e) => e.card)).toContain('siege');
      expect(STORY_TEXTS.siege.text).toBe(
        'Ви вбили мій Аватар, але не мене. Десять діб я битиму у ваше місто — район за районом, аж до вашого вузла.'
      );
      toSiegeDay(p, 10);
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      completeLastStand(p, 'поразка');
      p.geo.minute = p.campaign.siege!.finaleReadyAt!;
      completeLastStand(p, 'перемога');
      storyTick(p, p.story);
      const cards = p.story.queue.map((e) => e.card);
      for (const id of ['siege-assault', 'last-stand', 'last-stand-lost', 'victory-5']) expect(cards).toContain(id);
      expect(STORY_TEXTS['victory-5'].text).toBe('Десять діб — і місто стоїть. Розрив видихся об наші стіни. Місто втримано, «Рубіж».');
    });
  });

  describe('п40.3: хвости ADR-0277 п. 9 і кнопка входу', () => {
    it('підказка «Меню» (Т.575: журнал — окремим значком, у підказці «Меню» його немає); кнопка «Облога міста» на екрані перемоги', () => {
      const html = htmlRaw;
      expect(html).toContain('title="Меню: збереження, налаштування, «Як грати», вихід на стартовий екран"');
      expect(html).toContain('<button id="btn-siege" class="btn-play-again hidden" data-icon="probe" disabled>Облога міста</button>');
    });
  });
});
