// @vitest-environment jsdom
// src/ui/journal.test.ts
// Тести модуля (ADR-0299): злито з journal, ng-texts-p33-6, sabotage-p33-5.

// Шапка колишнього journal:
// пR.2: юніт-тести журналу подій (src/ui/journal.ts, ADR-0027/ADR-0037).
// Перетворювачі EventText перенесено з main.test.ts без ослаблення тверджень;
// тут же — гілки DOM-механіки журналу (кеп 80, фільтри-вкладки, seen-трекінг
// drain*, adopt/resetBattle). DOM-флоу застосунку лишається у main.ui.test.ts.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type GeoEvent, advanceTime, missionTargets } from '../core/geo';
import { type GameEvent, PLANT_AP_COST, type GameState } from '../core/combat';
import type { EconomyEvent } from '../core/economy';
import type { ResearchEvent } from '../core/research';
import type { WorkshopEvent } from '../core/workshop';
import { addFighter } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import { baseTick, demolishRoom, startBuild } from '../core/base';
import {
  battleEventText,
  createJournal,
  JOURNAL_GROUP_GAP,
  economyEventText,
  geoEventText,
  callOf,
  researchEventText,
  workshopEventText,
  type Journal,
  type JournalDeps,
  type JournalTarget,
} from './journal';
import { THREAT_BATTLE_LOST, THREAT_HEART_LOST, ngThreatShown } from '../core/campaign';
import { campaignBanner, evacConfirmText, createBattleUI, incidentBanner, type BattleDeps, type BattleUIState } from './battle';
import { thirdNextText } from './campaign-panel';
import { SORTIE_OVER_CAP } from '../core/third-goal';
import { INCIDENT_WINDOW_MINUTES, SABOTAGE_IN_PLAY, SABOTAGE_THREAT, type Incident } from '../core/incidents';
import { SABOTAGE_FUSE } from '../core/mission';
import { INCIDENT_COLORS, SABOTAGE_COLOR, initPixelSprites } from '../render';
import { createInput } from './input';
import { TILE_KEY, TOOLBAR_ACTIONS, createToolbar } from './toolbar';
import { objectiveOf } from '../core/objective';
import { callsignText } from './core-names';

describe('journal: journal', () => {
  const evGeo = (e: Partial<GeoEvent> & { type: GeoEvent['type'] }): GeoEvent => e as GeoEvent;
  const evBattle = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
  const evResearch = (e: Partial<ResearchEvent> & { type: ResearchEvent['type'] }): ResearchEvent => e as ResearchEvent;
  const evWorkshop = (e: Partial<WorkshopEvent> & { type: WorkshopEvent['type'] }): WorkshopEvent => e as WorkshopEvent;
  // п57.2 (#952): імена загону для рядків «Кузні»
  const crew = (id: string): string => ({ s1: 'Олена', с1: 'Олена', с2: 'Іван' })[id] ?? id;

  function setupDom(): void {
    // Мінімальна розмітка журналу (index.html): вкладки фільтрів і список записів.
    document.body.innerHTML = `
    <div id="log-tabs">
      <button class="active" data-filter="all">Усе</button>
      <button data-filter="geo">Геосцена</button>
      <button data-filter="econ">Економіка</button>
      <button data-filter="battle">Бій</button>
      <button data-filter="base">База</button>
    </div>
    <ul id="log"></ul>`;
  }

  function makeDeps(over: Partial<JournalDeps> = {}): JournalDeps {
    return {
      geoLog: () => [],
      econLog: () => [],
      battleLog: () => null,
      researchLog: () => [],
      workshopLog: () => [],
      unitName: (id) => id,
      onGeoEvent: vi.fn(),
      party: () => createParty(42),
      ...over,
    };
  }

  beforeEach(() => {
    setupDom();
  });

  // п18.4 (ADR-0156; рішення власника «А. Мінімум»): рядки штурму бази і фіналу
  describe('п18.4: geoEventText — штурм бази і «Брама Розриву»', () => {
    const none = new Set<string>();
    it.each([
      [{ type: 'base_assault', threshold: 75, minute: 0 }, '⚠ Штурм вузла «Рубіж»: загроза 75 — демони атакують базу.', 'lose'],
      [{ type: 'assault_won', minute: 0 }, 'Штурм бази відбито ✓', 'win'],
      [
        { type: 'assault_lost', money: 42, minute: 0 },
        'Штурм бази не відбито ✗ — втрачено 42 кредити і половину складу, загроза +10',
        'lose',
      ],
      [{ type: 'assault_lost', money: 1, minute: 0 }, 'Штурм бази не відбито ✗ — втрачено 1 кредит і половину складу, загроза +10', 'lose'],
      [
        { type: 'assault_lost', money: 95, minute: 0 },
        'Штурм бази не відбито ✗ — втрачено 95 кредитів і половину складу, загроза +10',
        'lose',
      ],
      [{ type: 'assault_lost', money: 0, minute: 0 }, 'Штурм бази не відбито ✗ — втрачено половину складу, загроза +10', 'lose'],
      [{ type: 'gate_lost', minute: 0 }, 'Брама Розриву встояла ✗ — загроза +10, повтор через добу', 'lose'],
      [{ type: 'campaign_victory', day: 40, score: 777, minute: 0 }, '★ Браму Розриву закрито — перемога (рахунок 777)', 'win'],
      // п27.4 (ADR-0223): друга мета
      [{ type: 'second_goal', threat: 31, minute: 0 }, '▶ Друга мета: закрийте Розрив у районах — загроза знову росте (31)', ''],
      [{ type: 'rift_sealed', region: 'east', minute: 0 }, '✓ Розрив у районі «Промзона» закрито печаттю', 'win'],
      [{ type: 'seal_lost', region: 'west', minute: 0 }, 'Печать у районі «Порт» не закрито ✗ — загроза +10, повтор через добу', 'lose'],
      [{ type: 'heart_open', minute: 0 }, '⚠ Усі печаті закрито — Серце Розриву відкрите', ''],
      [{ type: 'heart_lost', minute: 0 }, 'Серце Розриву встояло ✗ — загроза +20, повтор через добу', 'lose'],
      [{ type: 'campaign_victory2', day: 50, score: 900, minute: 0 }, '★ Серце Розриву знищено — друга перемога (рахунок 900)', 'win'],
      // п30.7 (ADR-0252): третя мета
      [{ type: 'third_goal', threat: 40, minute: 0 }, '▶ Третя мета: вилазки по той бік Розриву — загроза знову росте (40)', ''],
      [{ type: 'sortie_won', n: 1, over: 0, minute: 0 }, '✓ Вилазку 1 по той бік виграно', 'win'],
      [{ type: 'sortie_won', n: 2, over: 3, minute: 0 }, '✓ Вилазку 2 по той бік виграно — понад ліміт 3 ход., загроза +3', 'win'],
      [{ type: 'sortie_lost', n: 3, over: 2, minute: 0 }, 'Загін загинув у вилазці 3 ✗ — загроза +12, повтор через добу', 'lose'],
      // п30.8 (ADR-0253): фінал третьої мети
      [{ type: 'finale_lost', over: 1, minute: 0 }, 'Джерело Голосу встояло ✗ — загроза +21, повтор через добу', 'lose'],
      [
        { type: 'campaign_victory3', day: 60, score: 1200, minute: 0 },
        '★ Аватара Голосу знищено — третя перемога, кампанію завершено (рахунок 1200)',
        'win',
      ],
      [
        { type: 'region_trust', region: 'south', delta: 25, trust: 25, reason: 'rift_sealed', minute: 0 },
        '▲ Довіра «Нетрі» +25 → 25: Розрив у районі закрито — район повернувся',
        'win',
      ],
    ] as const)('%o', (e, text, cls) => {
      expect(geoEventText(evGeo(e), none)).toEqual({ text, cls });
    });
  });

  // п19.2 (ADR-0159 п. 11; рішення власника «А. Обидва напрями, і невиявлені», «А. …вийшов…»)
  describe('п19.2: geoEventText — довіра і вихід регіону', () => {
    const none = new Set<string>();
    it.each([
      [
        { type: 'region_trust', region: 'north', delta: -30, trust: 70, reason: 'probe_left', minute: 0 },
        '▼ Довіра «Шпилі» −30 → 70: зонд відлетів без бою',
        'lose',
      ],
      [
        { type: 'region_trust', region: 'south', delta: -15, trust: 0, reason: 'probe_left', minute: 0 },
        '▼ Довіра «Нетрі» −15 → 0: зонд відлетів без бою',
        'lose',
      ],
      [
        { type: 'region_trust', region: 'east', delta: 10, trust: 80, reason: 'mission_won', minute: 0 },
        '▲ Довіра «Промзона» +10 → 80: місію зачищено',
        'win',
      ],
      [
        { type: 'region_trust', region: 'west', delta: 5, trust: 100, reason: 'mission_won', minute: 0 },
        '▲ Довіра «Порт» +5 → 100: місію зачищено',
        'win',
      ],
      [{ type: 'region_out', region: 'north', minute: 0 }, '✗ Район «Шпилі» вийшов — його частки дотації більше немає', 'lose'],
    ] as const)('%o', (e, text, cls) => {
      expect(geoEventText(evGeo(e), none)).toEqual({ text, cls });
    });
  });

  // п23.6 (ADR-0197; рішення власника «Так, ці тексти»; кандидат 227 а, г): інциденти районів і причина довіри
  describe('п23.6: geoEventText — інциденти районів', () => {
    const none = new Set<string>();
    it.each([
      [
        { type: 'incident_spawned', incidentId: 'incident1', incident: 'порятунок', region: 'west', pos: { x: 1, y: 2 }, minute: 0 },
        '⚠ Інцидент у районі «Порт»: порятунок цивільних — 12 год',
        '',
      ],
      [
        { type: 'incident_spawned', incidentId: 'incident2', incident: 'якір', region: 'south', pos: { x: 8, y: 7 }, minute: 0 },
        '⚠ Інцидент у районі «Нетрі»: якір Розриву — 12 год',
        '',
      ],
      [{ type: 'incident_won', incidentId: 'incident1', region: 'west', minute: 0 }, 'Інцидент у «Порт» розв’язано ✓', 'win'],
      [{ type: 'incident_lost', incidentId: 'incident1', region: 'east', minute: 0 }, 'Інцидент у «Промзона» провалено ✗', 'lose'],
      [{ type: 'incident_missed', incidentId: 'incident1', region: 'north', minute: 0 }, 'Інцидент у «Шпилі» пропущено ✗', 'lose'],
      [
        { type: 'incident_missed', incidentId: 'incident1', region: 'north', evacuated: true, minute: 0 },
        'Інцидент у «Шпилі» пропущено ✗',
        'lose',
      ],
      [
        { type: 'region_trust', region: 'west', delta: 10, trust: 90, reason: 'incident_won', minute: 0 },
        '▲ Довіра «Порт» +10 → 90: інцидент розв’язано',
        'win',
      ],
      [
        { type: 'region_trust', region: 'east', delta: -15, trust: 55, reason: 'incident_lost', minute: 0 },
        '▼ Довіра «Промзона» −15 → 55: інцидент провалено',
        'lose',
      ],
      [
        { type: 'region_trust', region: 'south', delta: -15, trust: 40, reason: 'incident_missed', minute: 0 },
        '▼ Довіра «Нетрі» −15 → 40: інцидент пропущено',
        'lose',
      ],
    ] as const)('%o', (e, text, cls) => {
      expect(geoEventText(evGeo(e), none)).toEqual({ text, cls });
    });

    // п30.5 (ADR-0250; рішення власника «Пунктир між значками»): пара — одним рядком на першій появі
    it('парний інцидент: один рядок на першій появі з обома районами, друга — без рядка; без журналу — як одиночний', () => {
      const a = evGeo({
        type: 'incident_spawned',
        incidentId: 'incident1',
        incident: 'порятунок',
        region: 'west',
        pos: { x: 1, y: 2 },
        minute: 0,
        pair: 'incident2',
      });
      const b = evGeo({
        type: 'incident_spawned',
        incidentId: 'incident2',
        incident: 'якір',
        region: 'south',
        pos: { x: 8, y: 7 },
        minute: 0,
        pair: 'incident1',
      });
      const log = [a, b];
      expect(geoEventText(a, none, log)).toEqual({
        text: '⚠ Парний інцидент: «Порт» — порятунок цивільних, «Нетрі» — якір Розриву — 12 год, встигнете лише один',
        cls: '',
      });
      expect(geoEventText(b, none, log)).toBeNull();
      expect(geoEventText(a, none)?.text).toBe('⚠ Інцидент у районі «Порт»: порятунок цивільних — 12 год');
      // аудит PR #626 (5): остаточний текст пропуску через парний
      expect(
        geoEventText(evGeo({ type: 'incident_missed', incidentId: 'incident2', region: 'south', paired: true, minute: 0 }), none)?.text
      ).toBe('Інцидент у «Нетрі» пропущено — загін пішов на парний ✗');
    });

    it('премія за інцидент — рядок економіки (кандидат 227 а)', () => {
      expect(economyEventText({ type: 'generator', day: 3, amount: 20 })).toEqual({ text: 'Ефірний генератор за добу 3: +20', cls: '' }); // п66.2
      expect(economyEventText({ type: 'incident_bonus', amount: 140 } as EconomyEvent)).toEqual({
        text: 'Премія за інцидент: +140',
        cls: 'win',
      });
    });

    it('аудит PR #561: знищений якір — «знищено», а не «загинув»', () => {
      expect(battleEventText(evBattle({ type: 'death', unitId: 'anchor', killerId: 's1' }), () => 'Якір Розриву')).toEqual({
        text: '✝ Якір Розриву знищено',
        cls: 'lose',
      });
      // п29.4 (аудит PR #613): генератор «Оборони» — теж «знищено»
      expect(battleEventText(evBattle({ type: 'death', unitId: 'gen', killerId: 'a1' }), () => 'Генератор')).toEqual({
        text: '✝ Генератор знищено',
        cls: 'lose',
      });
    });

    it('підкріплення якоря — рядок журналу бою', () => {
      const nm = (id: string): string => ({ anchor: 'Якір Розриву', a4: 'Демон Сажа' })[id] ?? id;
      expect(battleEventText(evBattle({ type: 'anchor_call', anchorId: 'anchor', unitId: 'a4', pos: { x: 16, y: 16 } }), nm)).toEqual({
        text: '✦ Якір Розриву покликав демона',
        cls: 'lose',
      });
    });

    // п26.4 (ADR-0216; рішення власника «Так, ці тексти»): підкріплення місії зонда й бочки «Промзони»
    it('п26.4: ⚑ підкріплення, поява з розриву, постріл по бочці і вибух бочки — рядки журналу бою', () => {
      const nm = (id: string): string => ({ s1: 'Олена', a5: 'Демон Сажа', a6: 'Око Вирг' })[id] ?? id;
      expect(battleEventText(evBattle({ type: 'reinforce_warn', cells: [{ x: 0, y: 7 }] }), nm)).toEqual({
        text: '⚑ Розрив на краю мапи: підкріплення наступного ходу',
        cls: 'lose',
      });
      expect(battleEventText(evBattle({ type: 'reinforce', unitId: 'a5', pos: { x: 0, y: 7 } }), nm)?.text).toBe(
        '✦ З розриву вийшов Демон Сажа'
      );
      expect(battleEventText(evBattle({ type: 'reinforce', unitId: 'a6', pos: { x: 0, y: 8 } }), nm)?.text).toBe(
        '✦ З розриву вийшло Око Вирг'
      );
      // п26.5 (ADR-0217): поява з розриву поза оглядом загону — без імені (туман не розкривається)
      const seen = (p: { x: number; y: number }): boolean => p.y === 7;
      expect(battleEventText(evBattle({ type: 'reinforce', unitId: 'a6', pos: { x: 0, y: 8 } }), nm, undefined, seen)).toEqual({
        text: '✦ З розриву вийшов ворог (у тумані)',
        cls: 'lose',
      });
      expect(battleEventText(evBattle({ type: 'reinforce', unitId: 'a5', pos: { x: 0, y: 7 } }), nm, undefined, seen)?.text).toBe(
        '✦ З розриву вийшов Демон Сажа'
      );
      // Т.319 (#642): видимість з події (мить появи) важить більше за клітинку в мить читання журналу
      expect(
        battleEventText(evBattle({ type: 'reinforce', unitId: 'a5', pos: { x: 0, y: 7 }, seen: false }), nm, undefined, seen)?.text
      ).toBe('✦ З розриву вийшов ворог (у тумані)');
      expect(
        battleEventText(evBattle({ type: 'reinforce', unitId: 'a6', pos: { x: 0, y: 8 }, seen: true }), nm, undefined, seen)?.text
      ).toBe('✦ З розриву вийшло Око Вирг');
      expect(battleEventText(evBattle({ type: 'barrel_shot', shooterId: 's1', pos: { x: 9, y: 4 }, mode: 'snap', hit: true }), nm)).toEqual(
        {
          text: 'Олена → бочка (швидкий): влучання',
          cls: '',
        }
      );
      expect(
        battleEventText(evBattle({ type: 'barrel_shot', shooterId: 's1', pos: { x: 9, y: 4 }, mode: 'snap', hit: false }), nm)?.text
      ).toBe('Олена → бочка (швидкий): промах');
      const boom = battleEventText(
        evBattle({ type: 'grenade', unitId: 's1', center: { x: 9, y: 4 }, hits: [{ unitId: 'a5', damage: 4 }], barrel: true }),
        nm
      );
      expect(boom).toEqual({ text: '✹ Вибух бочки в (9, 4): −4 Демон Сажа', cls: '' });
      // п29.2 (ADR-0236 п. 8): вибух підривника — ім'я й клітинка; у тумані — без імені й клітинки
      const bomb = evBattle({ type: 'grenade', unitId: 'a5', center: { x: 9, y: 4 }, hits: [{ unitId: 's1', damage: 5 }], bomb: true });
      expect(battleEventText(bomb, nm)).toEqual({ text: '✹ Демон Сажа вибухає в (9, 4): −5 Олена', cls: '' });
      expect(battleEventText(bomb, nm, undefined, () => false)).toEqual({ text: '✹ Вибух у тумані: −5 Олена', cls: '' });
    });
  });

  // п19.3 (ADR-0161; рішення власника «А. Номер», «А. З ангаром», «А. Кілька в одному»): з полем
  // fighter — номер і ангар; без нього (один перехоплювач) — рядки v0.10.0.
  describe('п19.3: geoEventText і workshopEventText — кілька перехоплювачів', () => {
    const none = new Set<string>();
    const p = { pos: { x: 13, y: 4 }, minute: 0 };
    it.each([
      [
        { type: 'intercept_start', probeId: 'probe7', ...p, fighter: 2, region: 'east' },
        '✦ Перехоплювач 2 піднявся з ангара «Промзона» на зонд Розриву №7',
        '',
      ],
      [{ type: 'intercept_start', probeId: 'probe7', ...p }, '✦ Перехоплення: перехоплювач піднявся на зонд Розриву №7', ''],
      [
        { type: 'intercept_engage', probeId: 'probe7', ...p, fighter: 3 },
        '✦ Перехоплювач 3 зблизився із зондом Розриву №7 — повітряний бій',
        '',
      ],
      [{ type: 'intercept_engage', probeId: 'probe7', ...p }, '✦ Перехоплювач зблизився із зондом Розриву №7 — повітряний бій', ''],
      [
        { type: 'intercept_break_off', probeId: 'probe7', minute: 0, fighter: 2 },
        '✦ Розрив контакту — перехоплювач 2 повертається в ангар',
        '',
      ],
      [{ type: 'intercept_break_off', probeId: 'probe7', minute: 0 }, '✦ Розрив контакту — перехоплювач повернувся у вузол «Рубіж»', ''],
      [
        { type: 'intercept_aborted', probeId: 'probe7', reason: 'fighter_damaged', ...p, fighter: 2 },
        '✦ Перехоплювач 2 пошкоджений — вимушене переривання бою',
        'lose',
      ],
      [
        { type: 'intercept_aborted', probeId: 'probe7', reason: 'probe_landed', ...p, fighter: 1 },
        '✦ Зонд Розриву №7 приземлився — перехоплення перервано (перехоплювач 1)',
        '',
      ],
      [
        { type: 'intercept_aborted', probeId: 'probe7', reason: 'probe_lost', ...p, fighter: 3 },
        '✦ Зонд Розриву №7 зник з трекінгу — перехоплення перервано (перехоплювач 3)',
        '',
      ],
      [
        { type: 'intercept_aborted', probeId: 'probe7', reason: 'probe_lost', ...p },
        '✦ Зонд Розриву №7 зник з трекінгу — перехоплення перервано',
        '',
      ],
      [{ type: 'fighter_returned', ...p, fighter: 2, region: 'east' }, '✦ Перехоплювач 2 повернувся в ангар «Промзона»', ''],
      [{ type: 'fighter_returned', ...p, fighter: 1, region: 'north' }, '✦ Перехоплювач 1 повернувся в ангар «Шпилі»', ''],
      [{ type: 'fighter_returned', ...p }, '✦ Перехоплювач повернувся у вузол «Рубіж»', ''],
      [{ type: 'fighter_repair_start', minute: 0, fighter: 2 }, '✦ Ремонт перехоплювача 2 оплачено (−50)', 'lose'],
      [{ type: 'fighter_repair_done', minute: 0, fighter: 2 }, '✦ Ремонт перехоплювача 2 завершено — знову боєготовий', 'win'],
      [{ type: 'fighter_repair_done', minute: 0 }, '✦ Ремонт перехоплювача завершено — знову боєготовий', 'win'],
      [
        { type: 'fighter_assigned', from: 'east', to: 'south', minute: 0, fighter: 2 },
        '✦ Перехоплювач 2 перебазовано: ангар «Промзона» → «Нетрі»',
        '',
      ],
      [{ type: 'fighter_assigned', from: 'north', to: 'west', minute: 0 }, '✦ Перехоплювач перебазовано: ангар «Шпилі» → «Порт»', ''],
    ] as const)('%o', (e, text, cls) => {
      expect(geoEventText(evGeo(e), none)).toEqual({ text, cls });
    });

    it.each([
      [{ type: 'interceptor_order', region: 'east', ticks: 48 }, '⚑ Кузня: замовлено «Перехоплювач» для ангара «Промзона» — 48 тіків', ''],
      [{ type: 'interceptor_produced', fighter: 2, region: 'east' }, '⚑ Кузня: перехоплювач 2 виготовлено → ангар «Промзона» ✓', 'win'],
      [{ type: 'gun_module_installed', fighter: 2 }, '⚑ Кузня: гарматний модуль встановлено на перехоплювач 2', ''],
      [{ type: 'gun_module_removed', fighter: 3 }, '⚑ Кузня: гарматний модуль знято з перехоплювача 3 → склад', ''],
    ] as const)('%o', (e, text, cls) => {
      expect(workshopEventText(evWorkshop(e))).toEqual({ text, cls });
    });
  });

  describe('geoEventText: фільтр туману стратегічного журналу (4.2)', () => {
    const known = new Set(['u1']);

    it('доба і виявлення — видно завжди', () => {
      expect(geoEventText(evGeo({ type: 'day', day: 2, minute: 0 }), known)).toEqual({ text: '— Доба 2 —', cls: '' });
      expect(geoEventText(evGeo({ type: 'probe_detected', probeId: 'u2', pos: { x: 1, y: 1 }, minute: 5 }), known)).toEqual({
        text: 'Виявлено зонд Розриву №2',
        cls: '',
      });
    });

    it('приземлення/відліт видно лише для раніше виявлених НЛО', () => {
      expect(geoEventText(evGeo({ type: 'probe_landed', probeId: 'u1', pos: { x: 2, y: 2 }, minute: 9 }), known)?.text).toContain(
        'приземлився'
      );
      expect(geoEventText(evGeo({ type: 'probe_landed', probeId: 'uX', pos: { x: 2, y: 2 }, minute: 9 }), known)).toBe(null);
      expect(geoEventText(evGeo({ type: 'probe_left', probeId: 'u1', minute: 30 }), known)?.text).toContain('відлетів');
      expect(geoEventText(evGeo({ type: 'probe_left', probeId: 'uX', minute: 30 }), known)).toBe(null);
    });

    it('спавн і рух НЛО приховано туманом; результати місій з класами win/lose', () => {
      expect(geoEventText(evGeo({ type: 'probe_spawned', probeId: 'u3', kind: 'розвідник', pos: { x: 0, y: 0 }, minute: 1 }), known)).toBe(
        null
      );
      expect(geoEventText(evGeo({ type: 'probe_move', probeId: 'u1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, minute: 2 }), known)).toBe(
        null
      );
      expect(geoEventText(evGeo({ type: 'mission_won', probeId: 'u1', minute: 60 }), known)).toEqual({
        text: 'Місію зачищено ✓',
        cls: 'win',
      });
      expect(geoEventText(evGeo({ type: 'mission_lost', probeId: 'u1', minute: 60 }), known)).toEqual({
        text: 'Загін втрачено ✗',
        cls: 'lose',
      });
    });

    it('події перехоплення: старт/зближення/розрив/збиття/ремонт/повернення', () => {
      expect(geoEventText(evGeo({ type: 'intercept_start', probeId: 'u1', minute: 1 }), known)?.text).toContain('Перехоплення');
      expect(geoEventText(evGeo({ type: 'intercept_engage', probeId: 'u1', minute: 2 }), known)?.text).toContain('повітряний бій');
      expect(geoEventText(evGeo({ type: 'intercept_break_off', minute: 3 }), known)?.text).toContain('Розрив контакту');
      expect(geoEventText(evGeo({ type: 'probe_shot_down', probeId: 'u1', minute: 4 }), known)).toEqual({
        text: '✦ Зонд Розриву №1 збитий! На місці падіння — місія',
        cls: 'win',
      });
      expect(geoEventText(evGeo({ type: 'fighter_returned', minute: 5 }), known)?.text).toContain('повернувся у вузол «Рубіж»');
      expect(geoEventText(evGeo({ type: 'fighter_repair_start', minute: 6 }), known)).toEqual({
        text: '✦ Ремонт перехоплювача оплачено (−50)',
        cls: 'lose',
      });
      expect(geoEventText(evGeo({ type: 'fighter_repair_done', minute: 7 }), known)).toEqual({
        text: '✦ Ремонт перехоплювача завершено — знову боєготовий',
        cls: 'win',
      });
    });

    it('переривання перехоплення: пошкодження — lose, зникнення НЛО — нейтральний', () => {
      expect(geoEventText(evGeo({ type: 'intercept_aborted', reason: 'fighter_damaged', minute: 1 }), known)).toEqual({
        text: '✦ Перехоплювач пошкоджений — вимушене переривання бою',
        cls: 'lose',
      });
      expect(geoEventText(evGeo({ type: 'intercept_aborted', reason: 'probe_lost', probeId: 'u1', minute: 2 }), known)).toEqual({
        text: '✦ Зонд Розриву №1 зник з трекінгу — перехоплення перервано',
        cls: '',
      });
    });

    it('Т.75: місія з результатом «евакуйовано» — рядок «Загін евакуйовано ⇧» (рішення власника)', () => {
      expect(geoEventText(evGeo({ type: 'mission_evacuated', probeId: 'u3', minute: 9 }), known)).toEqual({
        text: 'Загін евакуйовано ⇧',
        cls: '',
      });
    });

    it('Т.49: перехоплення перервало приземлення зонда — власний текст, без «зник з трекінгу»', () => {
      expect(geoEventText(evGeo({ type: 'intercept_aborted', reason: 'probe_landed', probeId: 'u7', minute: 3 }), known)).toEqual({
        text: '✦ Зонд Розриву №7 приземлився — перехоплення перервано',
        cls: '',
      });
    });
  });

  describe('battleEventText: події бою → журнал', () => {
    const name = (id: string): string => (id === 's1' ? 'Гарт' : 'Морок');

    it('постріл: влучання з пошкодженням / промах', () => {
      expect(
        battleEventText(evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'aimed', hit: true, damage: 4 }), name)
      ).toEqual({
        text: 'Гарт → Морок (прицільний): −4',
        cls: '',
      });
      expect(
        battleEventText(evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'auto', hit: false, damage: 0 }), name)?.text
      ).toContain('промах');
    });

    it('П11.4: лікування — клас win; граната — ураження списком, порожня зона — «нікого»', () => {
      // п17.5 (рішення власника «(кігті)»): удар гончака — «кігті» замість режиму
      expect(
        battleEventText(
          evBattle({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 5 }),
          name,
          (id) => id === 'a1'
        )?.text
      ).toBe(name('a1') + ' → ' + name('s1') + ' (кігті): −5');
      expect(battleEventText(evBattle({ type: 'heal', unitId: 's1', targetId: 's1', healed: 3 }), name)).toEqual({
        text: '✚ Гарт лікує Гарт: +3 HP',
        cls: 'win',
      });
      expect(
        battleEventText(
          evBattle({
            type: 'grenade',
            unitId: 's1',
            center: { x: 8, y: 2 },
            hits: [
              { unitId: 'a1', damage: 4 },
              { unitId: 's1', damage: 4 },
            ],
          }),
          name
        )?.text
      ).toBe('✦ Гарт кидає гранату в (8, 2): −4 Морок, −4 Гарт');
      expect(battleEventText(evBattle({ type: 'grenade', unitId: 's1', center: { x: 5, y: 6 }, hits: [] }), name)?.text).toBe(
        '✦ Гарт кидає гранату в (5, 6): у зоні нікого'
      );
    });

    it('смерть — клас lose; рух/хід/дозор — не для журналу', () => {
      expect(battleEventText(evBattle({ type: 'death', unitId: 'a1', killerId: 's1' }), name)).toEqual({
        text: '✝ Морок загинув',
        cls: 'lose',
      });
      // Т.7: рід дієслова — за іменем («Олена загинула», не «загинув»)
      expect(battleEventText(evBattle({ type: 'death', unitId: 's2', killerId: 'a1' }), () => 'Олена')?.text).toBe('✝ Олена загинула');
      // п21.7 (кандидат 213 а): «Око» — середній рід
      expect(battleEventText(evBattle({ type: 'death', unitId: 'a3', killerId: 's1' }), () => 'Око Зір')?.text).toBe('✝ Око Зір загинуло');
      expect(battleEventText(evBattle({ type: 'move', unitId: 's1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 } }), name)).toBe(null);
      expect(battleEventText(evBattle({ type: 'turn', turn: 2, side: 'alien' }), name)).toBe(null);
      expect(battleEventText(evBattle({ type: 'overwatch', unitId: 's1', armed: true }), name)).toBe(null);
    });

    it('Т.75: евакуація оперативника — рядок «⇧ Евакуйовано: …» без роду (рішення власника)', () => {
      expect(battleEventText(evBattle({ type: 'evac_unit', unitId: 's1' }), name)).toEqual({ text: '⇧ Евакуйовано: Гарт', cls: '' });
      expect(battleEventText(evBattle({ type: 'evac_unit', unitId: 's2' }), () => 'Олена')?.text).toBe('⇧ Евакуйовано: Олена');
    });
  });

  describe('п22.5 (ADR-0187): рядки модулів бази, казана, «Стимулятора» і «Щита»', () => {
    const nm = (id: string): string => ({ s1: 'Вовк', a1: 'Демон Сажа' })[id] ?? id;
    it('модуль бази: рівень римською лише в модулів з кількома рівнями', () => {
      expect(researchEventText(evResearch({ type: 'module', id: 'boiler', level: 2 }))).toEqual({
        text: '⚑ Модуль бази: «Котельня» II ✓', // п25.2: старі події сейвів v6 — назвами приміщень
        cls: 'win',
      });
      expect(researchEventText(evResearch({ type: 'module', id: 'stand', level: 1 }))?.text).toBe('⚑ Модуль бази: «Лабораторія II» ✓');
    });
    it('п25.2 (ADR-0208): будівництво, готовність і знесення приміщення; рівень — римською лише з кількома рівнями', () => {
      expect(researchEventText(evResearch({ type: 'build', kind: 'infirmary', level: 2, place: 5 }))).toEqual({
        text: '⚒ Будівництво: «Лазарет» II — готове за добу',
        cls: '',
      });
      expect(researchEventText(evResearch({ type: 'built', kind: 'sensor', level: 1, place: 2 }))).toEqual({
        text: '⚑ Приміщення готове: «Радарна» I ✓',
        cls: 'win',
      });
      expect(researchEventText(evResearch({ type: 'built', kind: 'lab', level: 2, place: 0 }))?.text).toBe(
        '⚑ Приміщення готове: «Лабораторія» II ✓'
      );
      expect(researchEventText(evResearch({ type: 'demolish', kind: 'post', place: 9 }))).toEqual({
        text: '⚒ Знесено: «Оборонний пост»',
        cls: '',
      });
    });
    it('казан: варіння і готове, ×2 — лише з двома порціями', () => {
      expect(workshopEventText(evWorkshop({ type: 'brew', id: 'shield', ticks: 16, count: 2 }))?.text).toMatch(
        /^⚑ Алхімічна: вариться «Щит» ×2 — /
      );
      expect(workshopEventText(evWorkshop({ type: 'brew', id: 'stim', ticks: 12, count: 1 }))?.text).toMatch(
        /^⚑ Алхімічна: вариться «Стимулятор» — /
      );
      expect(workshopEventText(evWorkshop({ type: 'brewed', id: 'stim', count: 1 }))).toEqual({
        text: '⚑ Алхімічна: зварено «Стимулятор» → склад ✓',
        cls: 'win',
      });
      expect(workshopEventText(evWorkshop({ type: 'brewed', id: 'shield', count: 2 }))?.text).toBe(
        '⚑ Алхімічна: зварено «Щит» ×2 → склад ✓'
      );
    });
    it('бій: «Стимулятор», «Щит», поглинуте влучання і граната — «щит» замість «−0»', () => {
      expect(battleEventText(evBattle({ type: 'stim', unitId: 's1', bonus: 3 }), nm)?.text).toBe('» Вовк: «Стимулятор» +3 AP');
      expect(battleEventText(evBattle({ type: 'shield', unitId: 's1' }), nm)).toEqual({
        text: '◈ Вовк: «Щит» поглинув влучання',
        cls: 'win',
      });
      expect(
        battleEventText(evBattle({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 0 }), nm)?.text
      ).toBe('Демон Сажа → Вовк (швидкий): щит');
      const g = evBattle({
        type: 'grenade',
        unitId: 's1',
        center: { x: 1, y: 1 },
        hits: [
          { unitId: 'a1', damage: 4 },
          { unitId: 's1', damage: 0 },
        ],
      });
      expect(battleEventText(g, nm)?.text).toBe('✦ Вовк кидає гранату в (1, 1): −4 Демон Сажа, щит Вовк');
    });
  });

  describe('economyEventText: події економіки → журнал (П4.5, ADR-0021)', () => {
    it('дотація, премія і витрати — рядки з класами кольорів журналу', () => {
      expect(economyEventText({ type: 'allowance', day: 3, amount: 100 } as EconomyEvent)).toEqual({
        text: 'Дотація за добу 3: +100',
        cls: '',
      });
      expect(economyEventText({ type: 'mission_bonus', kind: 'розвідник', amount: 150 } as EconomyEvent)).toEqual({
        text: 'Премія за місію (розвідник): +150',
        cls: 'win',
      });
      expect(economyEventText({ type: 'spend', amount: 100 } as EconomyEvent)).toEqual({ text: 'Витрати: −100', cls: 'lose' });
    });

    it('премія за збиття у повітрі (П7.6, ADR-0032) — клас win', () => {
      expect(economyEventText({ type: 'shot_down_bonus', kind: 'розвідник', amount: 200 } as EconomyEvent)).toEqual({
        text: 'Збиття у повітрі (розвідник): +200',
        cls: 'win',
      });
    });
  });

  describe('Journal (createJournal): запис і кеп журналу', () => {
    it('add: нові записи догори (prepend), категорія у dataset.cat, клас кольору', () => {
      const j = createJournal(makeDeps());
      j.add('перший');
      j.add('другий', 'lose', 'battle');
      const items = document.querySelectorAll<HTMLLIElement>('#log li');
      expect(items).toHaveLength(2);
      expect(items[0].textContent).toBe('другий'); // prepend: найновіші догори
      expect(items[0].className).toBe('lose');
      expect(items[0].dataset.cat).toBe('battle');
      expect(items[1].dataset.cat).toBe('geo'); // дефолтна категорія
    });

    it('add: кеп 80 записів — найстаріші (у кінці) видаляються', () => {
      const j = createJournal(makeDeps());
      for (let i = 1; i <= 82; i++) j.add('запис ' + i);
      const log = document.getElementById('log')!;
      expect(log.childElementCount).toBe(80);
      expect(log.firstElementChild!.textContent).toBe('запис 82');
      expect(log.lastElementChild!.textContent).toBe('запис 3'); // 1 і 2 відпали
    });
  });

  describe('Journal: лічильник нових записів (Т.268, ADR-0219)', () => {
    it('unread рахує записи після markRead; onAdd кличеться на кожен запис', () => {
      const onAdd = vi.fn();
      const j = createJournal({ ...makeDeps(), onAdd });
      expect(j.unread()).toBe(0);
      j.add('перший');
      j.add('другий', '', 'econ');
      expect(j.unread()).toBe(2);
      expect(onAdd).toHaveBeenCalledTimes(2);
      j.markRead();
      expect(j.unread()).toBe(0);
      j.add('третій');
      expect(j.unread()).toBe(1);
      for (let i = 0; i < 120; i++) j.add('ще ' + i);
      expect(j.unread()).toBe(80); // не більше, ніж журнал тримає (кеп 80)
    });
  });

  describe('Journal: фільтри-вкладки (ADR-0027)', () => {
    it('setFilter: активна вкладка підсвічується, невідповідні записи ховаються', () => {
      const j = createJournal(makeDeps());
      j.add('гео-запис', '', 'geo');
      j.add('економ-запис', '', 'econ');
      j.setFilter('econ');
      const tabs = document.querySelectorAll<HTMLButtonElement>('#log-tabs button');
      expect(tabs[0].classList.contains('active')).toBe(false); // «Усе»
      expect(tabs[2].classList.contains('active')).toBe(true); // «Економіка»
      const items = document.querySelectorAll<HTMLLIElement>('#log li');
      expect(items[0].style.display).toBe(''); // econ видно (prepend: він догори)
      expect(items[1].style.display).toBe('none'); // geo приховано
    });

    it('setFilter("all"): усі вкладки деактивовані крім «Усе», усі записи видно; новий запис під активним фільтром ховається', () => {
      const j = createJournal(makeDeps());
      j.add('гео', '', 'geo');
      j.setFilter('battle');
      j.add('бій', '', 'battle');
      j.add('гео-новий', '', 'geo');
      const items = document.querySelectorAll<HTMLLIElement>('#log li');
      expect(items[0].style.display).toBe('none'); // «гео-новий» — приховано одразу
      expect(items[1].style.display).toBe(''); // «бій» — видно (prepend: він другий)
      j.setFilter('all');
      expect(document.querySelector<HTMLButtonElement>('#log-tabs button.active')!.dataset.filter).toBe('all');
      for (const li of document.querySelectorAll<HTMLLIElement>('#log li')) expect(li.style.display).toBe('');
    });
  });

  describe('Journal: drain* — seen-трекінг подій', () => {
    it('drainGeo: події → журнал; probe_detected поповнює туман ДО перевірки landed того ж batch; onGeoEvent для кожної', () => {
      const onGeoEvent = vi.fn();
      const geoLog: GeoEvent[] = [
        evGeo({ type: 'probe_detected', probeId: 'u1', pos: { x: 1, y: 1 }, minute: 5 }),
        evGeo({ type: 'probe_landed', probeId: 'u1', pos: { x: 2, y: 2 }, minute: 9 }),
        evGeo({ type: 'probe_landed', probeId: 'uX', pos: { x: 3, y: 3 }, minute: 10 }), // невиявлений — туман
      ];
      const j = createJournal(makeDeps({ geoLog: () => geoLog, onGeoEvent }));
      j.drainGeo();
      const items = document.querySelectorAll('#log li');
      expect(items).toHaveLength(2); // detected + landed(u1); landed(uX) приховано туманом
      expect(items[0].textContent).toContain('приземлився'); // prepend: остання подія догори
      expect(onGeoEvent).toHaveBeenCalledTimes(3); // анімації читають усі події, не лише журнал
      j.drainGeo(); // повторний виклик — без нових подій (seen-трекінг)
      expect(document.querySelectorAll('#log li')).toHaveLength(2);
    });

    it('drainEcon: події економіки → журнал з категорією econ', () => {
      const econLog: EconomyEvent[] = [
        { type: 'allowance', day: 1, amount: 100 } as EconomyEvent,
        { type: 'spend', amount: 50 } as EconomyEvent,
      ];
      const j = createJournal(makeDeps({ econLog: () => econLog }));
      j.drainEcon();
      const items = document.querySelectorAll<HTMLLIElement>('#log li');
      expect(items).toHaveLength(2);
      expect(items[0].dataset.cat).toBe('econ');
      expect(items[0].textContent).toBe('Витрати: −50');
    });

    it('drainBattle: null — нічого; події бою з іменами юнітів, move пропускається', () => {
      const j = createJournal(makeDeps());
      j.drainBattle();
      expect(document.querySelectorAll('#log li')).toHaveLength(0);
      const battleLog: GameEvent[] = [
        evBattle({ type: 'move', unitId: 's1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 } }),
        evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 3 }),
      ];
      const j2 = createJournal(makeDeps({ battleLog: () => battleLog, unitName: (id) => (id === 's1' ? 'Гарт' : 'Морок') }));
      j2.drainBattle();
      const items = document.querySelectorAll<HTMLLIElement>('#log li');
      expect(items).toHaveLength(1); // move — не для журналу, але seen просунуто
      expect(items[0].dataset.cat).toBe('battle');
      expect(items[0].textContent).toContain('Гарт → Морок');
      j2.drainBattle(); // seen-трекінг: другий виклик нічого не додає
      expect(document.querySelectorAll('#log li')).toHaveLength(1);
    });

    it('п27.6 (аудит PR #595): звук пачки — постріл раніше за смерть, яку він спричинив (порядок soundOrder)', () => {
      const battleLog: GameEvent[] = [
        evBattle({ type: 'death', unitId: 'a1', killerId: 's1' }),
        evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 9 }),
      ];
      const onBattleSound = vi.fn();
      const j = createJournal(makeDeps({ battleLog: () => battleLog, onBattleSound }));
      j.drainBattle();
      expect(onBattleSound.mock.calls.map((c) => (c[0] as GameEvent).type)).toEqual(['shot', 'death']);
      j.drainBattle();
      expect(onBattleSound).toHaveBeenCalledTimes(2);
    });

    it('п75.3 (аудит PR #1236): ворога в тумані не видає й звук — тенета бійця, стрибок Мерехтуна, «Оберіг» і лікування заклинача', () => {
      const battleLog: GameEvent[] = [
        evBattle({ type: 'web_caught', unitId: 'a1', own: true }),
        evBattle({ type: 'web_caught', unitId: 's1' }),
        evBattle({ type: 'blink', unitId: 'a1', from: { x: 1, y: 1 }, to: { x: 2, y: 2 } }),
        evBattle({ type: 'ward', unitId: 'a1', targetId: 'a2', amount: 4 }),
        evBattle({ type: 'mend', unitId: 'a1', targetId: 'a2', healed: 2 }),
        evBattle({ type: 'blink', unitId: 's1', from: { x: 1, y: 1 }, to: { x: 2, y: 2 }, own: true }),
      ];
      const heard = (seen: boolean): string[] => {
        const onBattleSound = vi.fn();
        const deps = makeDeps({ battleLog: () => battleLog, onBattleSound, cellSeen: () => seen, unitSeen: (id) => seen || id === 's1' });
        createJournal(deps).drainBattle();
        return onBattleSound.mock.calls.map((c) => (c[0] as GameEvent).type + ':' + c[0].unitId);
      };
      expect(heard(true)).toEqual(['web_caught:a1', 'web_caught:s1', 'blink:a1', 'ward:a1', 'mend:a1', 'blink:s1']);
      expect(heard(false)).toEqual(['web_caught:s1', 'blink:s1']);
    });

    it('ADR-0379 п. 11: видимість рядка — на місце його події в журналі, а не на кінець пачки', () => {
      const ward = evBattle({ type: 'ward', unitId: 'a1', targetId: 'a2', amount: 4 });
      const hop = evBattle({ type: 'blink', unitId: 'a1', from: { x: 1, y: 1 }, to: { x: 2, y: 2 } });
      const battleLog: GameEvent[] = [ward, hop, ward, hop];
      const asked: number[] = [];
      const lit = (_: unknown, at: number): boolean => (asked.push(at), at < 2); // апарат загону світив лише перші дві події
      createJournal(makeDeps({ battleLog: () => battleLog, unitName: () => 'Морок', unitSeen: lit, cellSeen: lit })).drainBattle();
      expect([...new Set(asked)]).toEqual([0, 1, 2, 3]);
      expect(document.querySelectorAll('#log .j-row')).toHaveLength(2);
    });

    it('п61.3 (ADR-0318 п. 1): репліка — рядком плитки бою після рядків своєї дії; раз на подію; у «N подій» не рахується', () => {
      const battleLog: GameEvent[] = [
        evBattle({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 5 }),
        evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: false, damage: 0 }),
      ];
      const battleBarks = vi.fn((_log: readonly GameEvent[], from: number) => new Map(from === 0 ? [[0, 'Гарт: «Зачепило!»']] : []));
      const j = createJournal(makeDeps({ battleLog: () => battleLog, unitName: (id) => (id === 's1' ? 'Гарт' : 'Морок'), battleBarks }));
      j.drainBattle();
      j.drainBattle();
      expect(battleBarks).toHaveBeenCalledWith(battleLog, 0, 2);
      const rows = [...document.querySelectorAll<HTMLElement>('#log .j-row')];
      expect(rows.map((r) => r.textContent)).toEqual(['Гарт → Морок (швидкий): промах', 'Гарт: «Зачепило!»', 'Морок → Гарт (швидкий): −5']);
      expect(rows[1].classList.contains('j-bark')).toBe(true);
      expect(document.querySelectorAll('#log .j-bark')).toHaveLength(1);
    });

    it('п17.5: drainBattle з isMelee — удар гончака «(кігті)», постріл бійця — режимом', () => {
      const battleLog: GameEvent[] = [
        evBattle({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 5 }),
        evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: false, damage: 0 }),
      ];
      const j = createJournal(
        makeDeps({ battleLog: () => battleLog, unitName: (id) => (id === 's1' ? 'Гарт' : 'Гончак Скрегіт'), isMelee: (id) => id === 'a1' })
      );
      j.drainBattle();
      const texts = [...document.querySelectorAll<HTMLElement>('#log .j-row')].map((li) => li.textContent); // п52.2: рядки плитки бою
      expect(texts).toEqual(['Гарт → Гончак Скрегіт (швидкий): промах', 'Гончак Скрегіт → Гарт (кігті): −5']);
    });

    it('П11.7 (ADR-0059): drain викликає хуки звуку для кожної події один раз (seen-трекінг)', () => {
      const onBattleSound = vi.fn();
      const onGeoSound = vi.fn();
      const battleLog: GameEvent[] = [
        evBattle({ type: 'move', unitId: 's1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 } }),
        evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 3 }),
      ];
      const geoLog: GeoEvent[] = [evGeo({ type: 'probe_detected', probeId: 'u1', pos: { x: 1, y: 1 }, minute: 5 })];
      const j = createJournal(makeDeps({ battleLog: () => battleLog, geoLog: () => geoLog, onBattleSound, onGeoSound }));
      j.drainBattle();
      j.drainGeo();
      // звук бачить усі події (move включно) — фільтрує мапінг у аудіо-модулі
      expect(onBattleSound.mock.calls.map((c) => c[0].type)).toEqual(['move', 'shot']);
      expect(onGeoSound).toHaveBeenCalledTimes(1);
      j.drainBattle(); // другий дрен — без повторних звуків
      j.drainGeo();
      expect(onBattleSound).toHaveBeenCalledTimes(2);
      expect(onGeoSound).toHaveBeenCalledTimes(1);
    });
  });

  // п68.3 (ADR-0331 п. 4): запис «оберіть навичку» — лише коли збиття підняло звання, а навичку ще не обрано
  describe('п68.3: Journal — нове звання пілота', () => {
    it('збиття з 2 на 3 — ««…» — Пілот: оберіть навичку в «Ангарі»»; сейв зі званням — без запису; обрана — без запису', () => {
      const party = createParty(42);
      const f = party.intercept.fighters[0];
      f.pilot.downed = 2;
      const j = createJournal(makeDeps({ geoLog: () => party.geo.log, party: () => party }));
      j.adopt(party);
      const shot = (): void => {
        f.pilot.downed += 1;
        party.geo.log.push(evGeo({ type: 'probe_shot_down', probeId: 'u' + f.pilot.downed, pos: { x: 1, y: 1 }, minute: 5 }));
        j.drainGeo();
      };
      const rankUps = (): string[] =>
        [...document.querySelectorAll('#log li')].map((li) => li.textContent ?? '').filter((s) => s.includes('оберіть навичку'));
      shot(); // 3 — Пілот
      expect(rankUps()).toHaveLength(1);
      expect(rankUps()[0]).toMatch(/^«.+» — Пілот: оберіть навичку в «Ангарі»$/);
      shot(); // 4 — те саме звання
      expect(rankUps()).toHaveLength(1);
      // завантажений Ас без навичок — запис лише на наступному підвищенні
      f.pilot.downed = 10;
      j.adopt(party);
      shot();
      expect(rankUps()).toHaveLength(1);
      // Ас з обраними ★ і ★★ стає Легендою — запис про «Легенду»
      f.pilot.downed = 14;
      f.pilot.skills = ['accuracy', 'evasion'];
      j.adopt(party);
      shot(); // 15 — Легенда
      expect(rankUps()).toHaveLength(2);
      expect(rankUps()[0]).toContain('Легенда');
    });

    it('кілька машин — за полем fighter; запис називає звання, яке пропонує «Ангар» (найраніше без навички)', () => {
      const party = createParty(42);
      const f1 = party.intercept.fighters[0];
      const f2 = { ...f1, id: 2, pilot: { callsign: f1.pilot.callsign, downed: 7 } };
      party.intercept.fighters.push(f2);
      const j = createJournal(makeDeps({ geoLog: () => party.geo.log, party: () => party }));
      j.adopt(party);
      f2.pilot.downed = 8; // Курсант без вибору ★ став Асом
      party.geo.log.push(evGeo({ type: 'probe_shot_down', probeId: 'u9', pos: { x: 1, y: 1 }, minute: 5, fighter: 2 } as GeoEvent));
      j.drainGeo();
      const li = [...document.querySelectorAll('#log li')].map((x) => x.textContent ?? '').filter((s) => s.includes('оберіть навичку'));
      expect(li).toHaveLength(1);
      expect(li[0]).toMatch(/ — Пілот: оберіть навичку/);
    });
  });

  describe('Journal: adopt/resetBattle', () => {
    it('adopt: seen-трекінг до кінця логів (без відтворення історії), knownDetected перебудовується', () => {
      const party = createParty(42);
      party.geo.log.push(evGeo({ type: 'probe_detected', probeId: 'uA', pos: { x: 1, y: 1 }, minute: 1 }));
      party.econ.log.push({ type: 'spend', amount: 10 } as EconomyEvent);
      const j = createJournal(makeDeps({ geoLog: () => party.geo.log, econLog: () => party.econ.log }));
      j.adopt(party);
      j.drainGeo();
      j.drainEcon();
      expect(document.querySelectorAll('#log li')).toHaveLength(0); // історію не відтворюємо
      // нові події після adopt — у журнал; knownDetected з логу: landed(uA) видно
      party.geo.log.push(evGeo({ type: 'probe_landed', probeId: 'uA', pos: { x: 2, y: 2 }, minute: 2 }));
      party.econ.log.push({ type: 'allowance', day: 1, amount: 100 } as EconomyEvent);
      j.drainGeo();
      j.drainEcon();
      const items = document.querySelectorAll('#log li');
      expect(items).toHaveLength(2);
      expect(items[1].textContent).toContain('приземлився');
    });

    it('п25.3 (рішення власника Т.257): готова «Казарма» з новобранцем — рядок про нього; знову збудована після «Знести» — ні', () => {
      const p = createParty(42);
      p.econ.money = 2000;
      const deps = makeDeps({ party: () => p, researchLog: () => p.research.log });
      const j = createJournal(deps);
      j.adopt(p);
      const build = (): void => {
        startBuild(p.econ, p.research, p.base, 4, 'barracks');
        while (p.base.build !== null) baseTick(p.base, p.research, p.roster);
        j.drainResearch();
      };
      build();
      expect(document.querySelector('#log li')!.textContent).toBe('⚑ Приміщення готове: «Казарма» I ✓ — новобранець у ростері');
      demolishRoom(p.base, p.research, 4);
      build();
      expect(document.querySelector('#log li')!.textContent).toBe('⚑ Приміщення готове: «Казарма» I ✓');
      // нова партія через adopt того самого журналу — лічильник з її плану (аудит PR #576): у неї вже видано двох
      // новобранців («Казарму» II знесли), тож нові I і II — без них; без adopt журнал (лічильник 1) написав би про новобранця
      const q = createParty(7);
      q.base.recruited = 2;
      q.econ.money = 2000;
      j.adopt(q);
      deps.party = () => q;
      deps.researchLog = () => q.research.log;
      startBuild(q.econ, q.research, q.base, 4, 'barracks');
      while (q.base.build !== null) baseTick(q.base, q.research, q.roster);
      j.drainResearch();
      expect(document.querySelector('#log li')!.textContent).toBe('⚑ Приміщення готове: «Казарма» I ✓');
      startBuild(q.econ, q.research, q.base, 4, 'barracks');
      while (q.base.build !== null) baseTick(q.base, q.research, q.roster);
      j.drainResearch();
      expect(document.querySelector('#log li')!.textContent).toBe('⚑ Приміщення готове: «Казарма» II ✓');
    });

    it('п27.6 (ADR-0225): кожна нова подія науки йде і в звук (приміщення готове, протокол)', () => {
      const p = createParty(42);
      p.econ.money = 2000;
      const onResearchSound = vi.fn();
      const j = createJournal(makeDeps({ party: () => p, researchLog: () => p.research.log, onResearchSound }));
      j.adopt(p);
      startBuild(p.econ, p.research, p.base, 4, 'barracks');
      while (p.base.build !== null) baseTick(p.base, p.research, p.roster);
      j.drainResearch();
      expect(onResearchSound.mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual(['build', 'built']);
      j.drainResearch(); // повторний дрен — без нових подій
      expect(onResearchSound).toHaveBeenCalledTimes(2);
    });

    it('resetBattle: наступний бій (новий лог) дренується з початку', () => {
      const log1: GameEvent[] = [evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 3 })];
      const j = createJournal(makeDeps({ battleLog: () => log1 }));
      j.drainBattle();
      expect(document.querySelectorAll('#log li')).toHaveLength(1);
      j.resetBattle();
      j.drainBattle();
      expect(document.querySelectorAll('#log li')).toHaveLength(2); // той самий лог знову
    });
  });

  describe('Journal: підказки по ходу (П9.2, один раз за партію)', () => {
    // Виявлений НЛО у стані «летить» у geo-стані партії (туман: detected = true).
    function flyingProbe(p: ReturnType<typeof createParty>, id: string): void {
      p.geo.probes.push({
        id,
        kind: 'розвідник',
        pos: { x: 1, y: 1 },
        target: { x: 2, y: 2 },
        detected: true,
        status: 'летить',
        landedTicksLeft: 0,
      });
    }

    it('«Можна перехопити»: виявлений НЛО у повітрі + боєготовий винищувач — підказка один раз', () => {
      const p = createParty(42);
      flyingProbe(p, 'u1');
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => p.geo.log }));
      j.drainGeo();
      const hints = [...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'));
      expect(hints).toHaveLength(1);
      expect(hints[0].textContent).toContain('Перехопити');
      j.drainGeo(); // другий дрен — підказка не дублюється (прапорець у Party)
      expect([...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'))).toHaveLength(1);
      expect(p.hints.intercept).toBe(true);
    });

    it('«Можна перехопити» не показується, поки винищувач не боєготовий', () => {
      const p = createParty(42);
      p.intercept.fighters[0].hp = 2; // пошкоджений — перехоплення недоступне
      flyingProbe(p, 'u1');
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => p.geo.log }));
      j.drainGeo();
      expect([...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'))).toHaveLength(0);
      expect(p.hints.intercept).toBe(false);
    });

    // п19.4: перший пошкоджений, другий боєготовий — підказка є (умова — будь-який перехоплювач)
    it('«Можна перехопити» з двома: боєготовий другий — підказка показується', () => {
      const p = createParty(42);
      addFighter(p.intercept, p.geo, 'east');
      p.intercept.fighters[0].hp = 2;
      flyingProbe(p, 'u1');
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => p.geo.log }));
      j.drainGeo();
      expect(p.hints.intercept).toBe(true);
    });

    it('«Доступна місія»: приземлений виявлений НЛО — підказка один раз', () => {
      const p = createParty(42);
      p.geo.probes.push({
        id: 'u2',
        kind: 'збирач',
        pos: { x: 3, y: 3 },
        target: { x: 3, y: 3 },
        detected: true,
        status: 'приземлився',
        landedTicksLeft: 8,
      });
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => p.geo.log }));
      j.drainGeo();
      const hints = [...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'));
      expect(hints).toHaveLength(1);
      expect(hints[0].textContent).toContain('Запустити місію');
      j.drainGeo();
      expect([...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'))).toHaveLength(1);
    });

    it('невиявлений НЛО — підказок немає (туман стратегічного шару)', () => {
      const p = createParty(42);
      p.geo.probes.push({
        id: 'u3',
        kind: 'розвідник',
        pos: { x: 1, y: 1 },
        target: { x: 2, y: 2 },
        detected: false,
        status: 'летить',
        landedTicksLeft: 0,
      });
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => p.geo.log }));
      j.drainGeo();
      expect(document.querySelectorAll('#log li')).toHaveLength(0);
    });

    it('«Ремонт завершено»: подія fighter_repair_done — підказка один раз за партію', () => {
      const p = createParty(42);
      const geoLog: GeoEvent[] = [
        evGeo({ type: 'probe_detected', probeId: 'u1', pos: { x: 1, y: 1 }, minute: 5 }),
        evGeo({ type: 'fighter_repair_done', minute: 60 }),
      ];
      // виявленого НЛО немає — лише подія ремонту веде до підказки про ремонт
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => geoLog }));
      j.drainGeo();
      const hints = [...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'));
      expect(hints).toHaveLength(1);
      expect(hints[0].textContent).toContain('ремонтований');
      expect(p.hints.repair).toBe(true);
      geoLog.push(evGeo({ type: 'fighter_repair_done', minute: 120 })); // другий ремонт
      j.drainGeo();
      expect([...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'))).toHaveLength(1);
    });

    it('adopt: прапорці підказок ідуть із партією — завантажена партія підказку не дублює', () => {
      const p = createParty(42);
      flyingProbe(p, 'u1');
      p.hints.intercept = true; // у сейві підказку вже показано
      const j = createJournal(makeDeps({ party: () => p, geoLog: () => p.geo.log }));
      j.adopt(p);
      j.drainGeo();
      expect([...document.querySelectorAll('#log li')].filter((li) => li.textContent?.startsWith('Підказка'))).toHaveLength(0);
    });
  });

  // П11.6 (ADR-0058): події науки → журнал (категорія «База», seen-трекінг).
  describe('researchEventText: перетворювач подій науки (П11.6)', () => {
    it('найм/звільнення/точки/завершення — з прапорцем ⚑', () => {
      expect(researchEventText(evResearch({ type: 'hire', name: 'Зінаїда' }))).toEqual({
        text: '⚑ Техноманта вербовано: Зінаїда',
        cls: 'win',
      });
      expect(researchEventText(evResearch({ type: 'fire', name: 'Ярослав' }))).toEqual({
        text: '⚑ Техноманта звільнено: Ярослав',
        cls: '',
      });
      expect(researchEventText(evResearch({ type: 'points', day: 3, amount: 2 }))).toEqual({
        text: '⚑ Потік: +2 (доба 3)',
        cls: 'win',
      });
      expect(researchEventText(evResearch({ type: 'project_completed', id: 'medkit' }))).toEqual({
        text: '⚑ Протокол завершено: Регенеративний гель ✓',
        cls: 'win',
      });
    });

    it('зарплата і невиплата — клас lose (гроші й втрати)', () => {
      expect(researchEventText(evResearch({ type: 'salary', day: 2, amount: 40 }))).toEqual({
        text: '⚑ Утримання техномантів (доба 2): −40',
        cls: 'lose',
      });
      expect(researchEventText(evResearch({ type: 'salary_shortfall', day: 4, fired: ['Оксана', 'Левко'] }))?.text).toContain(
        'звільнено Оксана, Левко'
      );
    });
  });

  describe('drainResearch: seen-трекінг подій науки (П11.6)', () => {
    it('нові події → журнал категорією «base»; повторний дрен — без дублів', () => {
      const p = createParty(42);
      p.research.log.push(evResearch({ type: 'hire', name: 'Зінаїда' }), evResearch({ type: 'project_started', id: 'medkit' }));
      const j = createJournal(makeDeps({ researchLog: () => p.research.log }));
      j.drainResearch();
      const lis = [...document.querySelectorAll<HTMLLIElement>('#log li')];
      expect(lis).toHaveLength(2);
      expect(lis.every((li) => li.dataset.cat === 'base')).toBe(true);
      expect(lis[0].textContent).toContain('Протокол розпочато');
      j.drainResearch(); // повторний дрен — нових подій нема
      expect(document.querySelectorAll('#log li')).toHaveLength(2);
    });

    it('adopt: seen підвинуто до кінця логу науки — історію не відтворюємо', () => {
      const p = createParty(42);
      p.research.log.push(evResearch({ type: 'hire', name: 'Меланія' }));
      const j = createJournal(makeDeps({ researchLog: () => p.research.log }));
      j.adopt(p);
      j.drainResearch();
      expect(document.querySelectorAll('#log li')).toHaveLength(0); // старі події — не в журнал
      p.research.log.push(evResearch({ type: 'fire', name: 'Меланія' }));
      j.drainResearch();
      expect(document.querySelectorAll('#log li')).toHaveLength(1);
      expect(document.querySelector('#log li')!.textContent).toContain('звільнено');
    });

    it('фільтр «base» ховає чужі категорії (вкладка «База»)', () => {
      const p = createParty(42);
      p.research.log.push(evResearch({ type: 'points', day: 1, amount: 1 }));
      const j = createJournal(makeDeps({ researchLog: () => p.research.log }));
      j.drainResearch();
      j.add('Дотація за добу 1: +75', '', 'econ');
      j.setFilter('base');
      const lis = [...document.querySelectorAll('#log li')] as HTMLLIElement[];
      expect(lis.find((li) => li.textContent?.includes('Потік'))!.style.display).toBe('');
      expect(lis.find((li) => li.textContent?.includes('Дотація'))!.style.display).toBe('none');
    });
  });

  // П11.6 (ADR-0058): події цеху → журнал (категорія «База», seen-трекінг).
  describe('workshopEventText: перетворювач подій цеху (П11.6)', () => {
    it('замовлення/виготовлення/екіпірування — з прапорцем ⚑', () => {
      expect(workshopEventText(evWorkshop({ type: 'order', id: 'medkit', ticks: 12 }))).toEqual({
        text: '⚑ Кузня: замовлено «Регенеративний гель» — 12 тіків',
        cls: '',
      });
      expect(workshopEventText(evWorkshop({ type: 'produced', id: 'armor' }))).toEqual({
        text: '⚑ Кузня: виготовлено «Важка броня» → склад ✓',
        cls: 'win',
      });
      expect(workshopEventText(evWorkshop({ type: 'equip', soldierId: 'с1', id: 'optics' }), crew)?.text).toBe(
        '⚑ Кузня: Олена — споряджено «Кібернетичне око»'
      );
      expect(workshopEventText(evWorkshop({ type: 'unequip', soldierId: 'с1', id: 'medkit' }), crew)?.text).toBe(
        '⚑ Кузня: Олена — знято «Регенеративний гель» → склад'
      );
    });

    it('Т.49, Т.101: гарматний модуль встановлено і знято — рядки кузні дослівно (варіант А власника)', () => {
      expect(workshopEventText(evWorkshop({ type: 'gun_module_installed' }))).toEqual({
        text: '⚑ Кузня: гарматний модуль встановлено на перехоплювач',
        cls: '',
      });
      expect(workshopEventText(evWorkshop({ type: 'gun_module_removed' }))).toEqual({
        text: '⚑ Кузня: гарматний модуль знято з перехоплювача → склад',
        cls: '',
      });
    });

    it('спорядження загиблого (Т.28): повернення на склад — без класу, втрата витратників — lose; назви з каталогу', () => {
      expect(workshopEventText(evWorkshop({ type: 'equipment_returned', soldierId: 'с2', items: ['armor', 'optics'] }), crew)).toEqual({
        text: '⚑ Кузня: Іван — спорядження повернуто на склад (Важка броня, Кібернетичне око)',
        cls: '',
      });
      expect(workshopEventText(evWorkshop({ type: 'equipment_lost', soldierId: 'с2', items: ['medkit', 'grenade'] }), crew)).toEqual({
        text: '✗ Іван: витратники втрачено в бою (Регенеративний гель, Імпульсна граната)',
        cls: 'lose',
      });
      // п18.2: ключ «charge» — назва «Пробивний заряд»
      expect(workshopEventText(evWorkshop({ type: 'equipment_lost', soldierId: 'с2', items: ['charge'] }), crew)?.text).toBe(
        '✗ Іван: витратники втрачено в бою (Пробивний заряд)'
      );
      // п18.5 (ADR-0157): трофеї — рядок журналу «Вузла», типи порядком ядра
      expect(researchEventText({ type: 'trophies', gained: { golem: 1, demon: 2 } })).toEqual({
        text: '⚑ Трофеї: демон +2, голем +1',
        cls: 'win',
      });
      // п75.2 (ADR-0352 п. 1): нові типи — після чотирьох чинних, «чемпіон» — останнім
      expect(researchEventText({ type: 'trophies', gained: { champion: 1, weaver: 1, bomber: 2, swarm: 6, eye: 1 } })?.text).toBe(
        '⚑ Трофеї: око +1, трутень +6, підривник +2, ткач +1, чемпіон +1'
      );
    });
  });

  describe('drainWorkshop: seen-трекінг подій цеху (П11.6)', () => {
    it('нові події → журнал категорією «base»; adopt ховає історію', () => {
      const p = createParty(42);
      let current = p; // застосунок перемкнувся на нову партію (як adoptParty в main.ts)
      p.workshop.log.push(evWorkshop({ type: 'order', id: 'medkit', ticks: 12 }));
      const j = createJournal(makeDeps({ workshopLog: () => current.workshop.log }));
      j.drainWorkshop();
      expect(document.querySelectorAll('#log li[data-cat="base"]')).toHaveLength(1);
      p.workshop.log.push(evWorkshop({ type: 'produced', id: 'medkit' }));
      j.drainWorkshop();
      expect(document.querySelectorAll('#log li[data-cat="base"]')).toHaveLength(2);
      const fresh = createParty(7);
      current = fresh;
      j.adopt(fresh); // нова партія — seen до кінця її (порожнього) логу
      fresh.workshop.log.push(evWorkshop({ type: 'order', id: 'armor', ticks: 24 }));
      j.drainWorkshop();
      expect(document.querySelectorAll('#log li[data-cat="base"]')).toHaveLength(3);
      expect(document.querySelector('#log li')!.textContent).toContain('Важка броня');
    });
  });

  // п57.2 (#952, рішення п57.1): ім'я оперативника на початку рядка; журнал пам'ятає загін сам
  describe('п57.2: імена в рядках «Кузні»', () => {
    it('без імені — запасне «оперативник»; модуль на зброї складу — «на складі», як до п57.2', () => {
      expect(workshopEventText(evWorkshop({ type: 'equip', soldierId: 's9', id: 'optics' }))?.text).toBe(
        '⚑ Кузня: оперативник — споряджено «Кібернетичне око»'
      );
      expect(workshopEventText(evWorkshop({ type: 'equipment_lost', soldierId: 's9', items: ['medkit'] }))?.text).toBe(
        '✗ оперативник: витратники втрачено в бою (Регенеративний гель)'
      );
      expect(workshopEventText({ type: 'mod_fit', weapon: 'jet', id: 'long-barrel' }, crew)?.text).toBe(
        '⚑ Кузня: на «Паромет «Гейзер»» на складі поставлено «Ствол»'
      );
    });

    it("загиблого вже нема в ростері — ім'я з пам'яті журналу; чужий id після adopt — «оперативник»", () => {
      const p = createParty(42);
      let current = p;
      const s = p.roster.soldiers[0];
      const j = createJournal(makeDeps({ workshopLog: () => current.workshop.log, party: () => current }));
      j.adopt(p);
      p.workshop.log.push(evWorkshop({ type: 'equip', soldierId: s.id, id: 'optics' }));
      j.drainWorkshop();
      expect(document.querySelector('#log li')!.textContent).toContain(`⚑ Кузня: ${s.name} — споряджено «Кібернетичне око»`);
      p.roster.soldiers = p.roster.soldiers.filter((u) => u.id !== s.id); // перма-смерть: ядро прибрало з ростеру раніше
      p.workshop.log.push(evWorkshop({ type: 'equipment_lost', soldierId: s.id, items: ['medkit'] }));
      j.drainWorkshop();
      expect(document.querySelector('#log li')!.textContent).toContain(`✗ ${s.name}: витратники втрачено в бою (Регенеративний гель)`);
      // найнятий після adopt: ім'я запам'ятовує злив, не adopt (аудит)
      const rookie = { ...p.roster.soldiers[0], id: 'sNew', name: 'Ярема' };
      p.roster.soldiers.push(rookie);
      p.workshop.log.push(evWorkshop({ type: 'equip', soldierId: 'sNew', id: 'optics' }));
      j.drainWorkshop();
      p.roster.soldiers = p.roster.soldiers.filter((u) => u.id !== 'sNew');
      p.workshop.log.push(evWorkshop({ type: 'equipment_returned', soldierId: 'sNew', items: ['optics'] }));
      j.drainWorkshop();
      expect(document.querySelector('#log li')!.textContent).toContain(
        '⚑ Кузня: Ярема — спорядження повернуто на склад (Кібернетичне око)'
      );
      const fresh = createParty(7);
      current = fresh;
      j.adopt(fresh); // нова партія — пам'ять імен лише її загону
      fresh.workshop.log.push(evWorkshop({ type: 'equipment_lost', soldierId: 'gone', items: ['medkit'] }));
      j.drainWorkshop();
      expect(document.querySelector('#log li')!.textContent).toContain('✗ оперативник: витратники');
    });
  });

  // Т.72 (рішення власника 18.11.2026): разова підказка «Можна евакуюватись» — після першого
  // поранення чи смерті оперативника в бою з клітинками висадки, один раз за партію.
  describe('Т.72: підказка «Можна евакуюватись» (один раз за партію)', () => {
    const HINT =
      'Підказка: оперативника можна евакуювати із зони висадки — плитка «Евакуація» або клавіша V, 2 AP. Якщо евакуювати всіх, хто лишився на полі, премії за місію немає.';
    const hints = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#log li')].filter((li) => li.textContent === HINT);
    const shot = (targetId: string, hit: boolean, damage: number): GameEvent =>
      evBattle({ type: 'shot', shooterId: 'x', targetId, mode: 'snap', hit, damage });
    const grenade = (hits: { unitId: string; damage: number }[]): GameEvent =>
      evBattle({ type: 'grenade', unitId: 'a1', center: { x: 1, y: 1 }, hits });
    // оперативники гравця в бою з клітинками висадки — s1, s2, s3; a1, a2 — чужі
    function setup(events: GameEvent[], over: Partial<JournalDeps> = {}) {
      const p = createParty(42);
      const j = createJournal(makeDeps({ party: () => p, battleLog: () => events, isEvacOperative: (id) => id.startsWith('s'), ...over }));
      return { p, j };
    }

    it('Т.72: перше влучання в оперативника — підказка один раз, у вкладці «Бій»; промах, влучання без шкоди і в чужого — без неї', () => {
      const events: GameEvent[] = [shot('s1', false, 0), shot('s1', true, 0), shot('a1', true, 3)];
      const { p, j } = setup(events);
      j.drainBattle();
      expect(hints()).toHaveLength(0);
      expect(p.hints.evac).toBe(false);
      events.push(shot('s1', true, 3));
      j.drainBattle();
      expect(hints()).toHaveLength(1);
      expect(hints()[0].dataset.cat).toBe('battle');
      expect(p.hints.evac).toBe(true);
      events.push(shot('s2', true, 4), evBattle({ type: 'death', unitId: 's2', killerId: 'a1' }));
      j.drainBattle();
      expect(hints()).toHaveLength(1);
    });

    it('Т.72: смерть оперативника і осколки гранати зі шкодою — теж підказка; граната без шкоди оперативнику — ні', () => {
      const g0 = setup([
        grenade([
          { unitId: 's1', damage: 0 },
          { unitId: 'a2', damage: 5 },
        ]),
      ]);
      g0.j.drainBattle();
      expect(hints()).toHaveLength(0);
      expect(g0.p.hints.evac).toBe(false);
      const g1 = setup([
        grenade([
          { unitId: 'a2', damage: 5 },
          { unitId: 's1', damage: 2 },
        ]),
      ]);
      g1.j.drainBattle();
      expect(hints()).toHaveLength(1);
      expect(g1.p.hints.evac).toBe(true);
      setupDom();
      const d = setup([evBattle({ type: 'death', unitId: 's3', killerId: 'a1' })]);
      d.j.drainBattle();
      expect(hints()).toHaveLength(1);
      expect(d.p.hints.evac).toBe(true);
    });

    it('п29.8: струмінь зі шкодою оперативнику — підказка; рядок струменя і снаряда «Грому» в журналі бою', () => {
      const jet = evBattle({ type: 'jet', unitId: 's2', cells: [{ x: 1, y: 1 }], hits: [{ unitId: 's1', damage: 4 }] });
      const g = setup([jet]);
      g.j.drainBattle();
      expect(hints()).toHaveLength(1);
      expect(g.p.hints.evac).toBe(true);
      expect(battleEventText(jet, (id) => id.toUpperCase())).toEqual({ text: '♨ S2 пускає струмінь пари: −4 S1', cls: '' });
      expect(battleEventText(evBattle({ type: 'jet', unitId: 's2', cells: [{ x: 1, y: 1 }], hits: [] }), (id) => id)?.text).toBe(
        '♨ s2 пускає струмінь пари: на лінії нікого'
      );
      const shell = evBattle({ type: 'grenade', unitId: 's2', center: { x: 3, y: 4 }, hits: [], shell: true });
      expect(battleEventText(shell, (id) => id)?.text).toBe('✦ s2 б’є снарядом у (3, 4): у зоні нікого');
    });

    it('Т.72: бій без клітинок висадки, без залежності або підказку вже показано — підказки немає', () => {
      const none = setup([shot('s1', true, 3)], { isEvacOperative: () => false });
      none.j.drainBattle();
      expect(hints()).toHaveLength(0);
      expect(none.p.hints.evac).toBe(false);
      const noDep = setup([shot('s1', true, 3)], { isEvacOperative: undefined });
      noDep.j.drainBattle();
      expect(hints()).toHaveLength(0);
      expect(noDep.p.hints.evac).toBe(false);
      const shown = setup([shot('s1', true, 3)]);
      shown.p.hints.evac = true; // показано раніше в цій партії (сейв)
      shown.j.drainBattle();
      expect(hints()).toHaveLength(0);
    });
  });

  describe('п29.3: рядки журналу бою — привид і заклинач', () => {
    const nm = (id: string): string => ({ a1: 'Заклинач Аркан', a2: 'Демон Сажа', a3: 'Привид Шелест' })[id] ?? id;
    it('unveil, ward, ward_hit, mend', () => {
      expect(battleEventText(evBattle({ type: 'unveil', unitId: 'a3' }), nm)).toEqual({
        text: '◌ Привид Шелест стріляє з невидимості',
        cls: 'lose',
      });
      expect(battleEventText(evBattle({ type: 'ward', unitId: 'a1', targetId: 'a2', amount: 4 }), nm)?.text).toBe(
        '◈ Заклинач Аркан ставить «Оберіг» на Демон Сажа (4)'
      );
      expect(battleEventText(evBattle({ type: 'ward_hit', unitId: 'a2', absorbed: 3, left: 1 }), nm)?.text).toBe(
        '◈ «Оберіг» Демон Сажа поглинув 3, лишилось 1'
      );
      expect(battleEventText(evBattle({ type: 'ward_hit', unitId: 'a2', absorbed: 1, left: 0 }), nm)?.text).toBe(
        '◈ «Оберіг» Демон Сажа поглинув 1 — розбито'
      );
      expect(battleEventText(evBattle({ type: 'mend', unitId: 'a1', targetId: 'a2', healed: 3 }), nm)).toEqual({
        text: '✚ Заклинач Аркан лікує Демон Сажа: +3 HP',
        cls: '',
      });
    });
  });

  describe('п29.3 (аудит PR #612): журнал без невидимих і без «щит» від «Оберегу»', () => {
    const nm = (id: string): string => ({ a1: 'Заклинач Аркан', a2: 'Демон Сажа', a3: 'Привид Шелест', s1: 'Олена' })[id] ?? id;
    const seenU = (id: string): boolean => id !== 'a3' && id !== 'a1';
    it('чари в тумані — без рядка; невидимий у зоні гранати — «ворог»', () => {
      expect(
        battleEventText(evBattle({ type: 'mend', unitId: 'a1', targetId: 'a3', healed: 3 }), nm, undefined, undefined, seenU)
      ).toBeNull();
      expect(
        battleEventText(evBattle({ type: 'ward', unitId: 'a1', targetId: 'a2', amount: 4 }), nm, undefined, undefined, seenU)?.text
      ).toBe('◈ ворог ставить «Оберіг» на Демон Сажа (4)');
      expect(
        battleEventText(evBattle({ type: 'ward_hit', unitId: 'a3', absorbed: 1, left: 3 }), nm, undefined, undefined, seenU)
      ).toBeNull();
      const g = evBattle({ type: 'grenade', unitId: 's1', center: { x: 1, y: 1 }, hits: [{ unitId: 'a3', damage: 3 }] });
      expect(battleEventText(g, nm, undefined, undefined, seenU)?.text).toBe('✦ Олена кидає гранату в (1, 1): −3 ворог');
    });
  });

  describe('п29.3 (аудит PR #612): шкода 0 після «Оберегу» — «оберіг»', () => {
    it('постріл і граната, повністю поглинуті «Оберегом», — «оберіг»; «Щит» бійця — як раніше', () => {
      const battleLog: GameEvent[] = [
        evBattle({ type: 'ward_hit', unitId: 'a1', absorbed: 3, left: 1 }),
        evBattle({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 0 }),
        evBattle({ type: 'ward_hit', unitId: 'a1', absorbed: 1, left: 0 }),
        evBattle({ type: 'grenade', unitId: 's1', center: { x: 1, y: 1 }, hits: [{ unitId: 'a1', damage: 0 }] }),
        evBattle({ type: 'shield', unitId: 's1' }),
        evBattle({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 0 }),
      ];
      const j = createJournal(makeDeps({ battleLog: () => battleLog }));
      j.drainBattle();
      const texts = [...document.querySelectorAll<HTMLElement>('#log .j-row')].map((li) => li.textContent ?? ''); // п52.2: рядки плитки бою
      expect(texts.filter((t) => t.includes('оберіг'))).toHaveLength(2);
      expect(texts.filter((t) => t.includes(': щит'))).toHaveLength(1); // постріл по бійцю зі «Щитом»
    });
  });

  // п29.8 (ADR-0242): модуль на зброї оперативника — рядки журналу «Кузні»
  describe('п29.8: workshopEventText — модулі до зброї', () => {
    it('поставлено і знято', () => {
      expect(workshopEventText({ type: 'mod_fit', soldierId: 's1', weapon: 'mg', id: 'mag' }, crew)).toEqual({
        text: '⚑ Кузня: Олена — на «Кулемет «Град»» поставлено «Магазин»',
        cls: '',
      });
      expect(workshopEventText({ type: 'mod_remove', soldierId: 's1', weapon: 'launcher', id: 'scope' }, crew)).toEqual({
        text: '⚑ Кузня: Олена — з «Гранатомет «Грім»» знято «Приціл» → склад',
        cls: '',
      });
    });
  });

  // п29.8 (аудит PR #617): модуль у рядках видачі й повернення; модуль на зброю на складі
  describe('п29.8: workshopEventText — зброя з модулем і склад', () => {
    it('« з «Магазин»» у рядках equip / unequip / equipment_returned; mod_fit / mod_remove на складі', () => {
      expect(workshopEventText({ type: 'equip', soldierId: 's1', id: 'mg', mod: 'mag' }, crew)?.text).toBe(
        '⚑ Кузня: Олена — споряджено «Кулемет «Град»» з «Магазин»'
      );
      expect(workshopEventText({ type: 'unequip', soldierId: 's1', id: 'mg', mod: 'mag' }, crew)?.text).toBe(
        '⚑ Кузня: Олена — знято «Кулемет «Град»» з «Магазин» → склад'
      );
      expect(workshopEventText({ type: 'equipment_returned', soldierId: 's1', items: ['launcher'], mod: 'scope' }, crew)?.text).toBe(
        '⚑ Кузня: Олена — спорядження повернуто на склад (Гранатомет «Грім» з «Приціл»)'
      );
      expect(workshopEventText({ type: 'mod_fit', weapon: 'jet', id: 'long-barrel' })?.text).toBe(
        '⚑ Кузня: на «Паромет «Гейзер»» на складі поставлено «Ствол»'
      );
      expect(workshopEventText({ type: 'mod_remove', weapon: 'jet', id: 'long-barrel' })?.text).toBe(
        '⚑ Кузня: з «Паромет «Гейзер»» на складі знято «Ствол» → склад'
      );
    });
  });

  describe('п29.9 (ADR-0243): battleEventText — «Димова шашка» і «Глушник»', () => {
    const nm = (id: string): string => ({ s1: 'Олена', g0: 'Голем Мідь', d0: 'Трутень Зум' })[id] ?? id;
    const seen = (id: string): boolean => id !== 'd0';
    it('шашка, розвіяна хмара, глушник (невидимі цілі — без імені), пропуск ходу — лише видимого', () => {
      const c = { x: 5, y: 6 };
      expect(battleEventText(evBattle({ type: 'smoke', unitId: 's1', center: c, cells: [c] }), nm)).toEqual({
        text: '☁ Олена кидає димову шашку в (5, 6)',
        cls: '',
      });
      expect(battleEventText(evBattle({ type: 'smoke_end', cells: [c] }), nm)?.text).toBe('☁ Хмара розвіялась');
      const jam = evBattle({ type: 'jam', unitId: 's1', targets: ['g0', 'd0'] });
      expect(battleEventText(jam, nm, undefined, undefined, seen)?.text).toBe('⌁ Олена вмикає глушник: Голем Мідь');
      expect(battleEventText(evBattle({ type: 'jam', unitId: 's1', targets: ['d0'] }), nm, undefined, undefined, seen)?.text).toBe(
        '⌁ Олена вмикає глушник: видимих цілей немає'
      );
      expect(battleEventText(evBattle({ type: 'jammed', unitId: 'g0' }), nm, undefined, undefined, seen)).toEqual({
        text: '⌁ Голем Мідь заглушено — пропускає хід',
        cls: 'win',
      });
      expect(battleEventText(evBattle({ type: 'jammed', unitId: 'd0' }), nm, undefined, undefined, seen)).toBeNull();
    });

    it('ADR-0366: запуск «Жайвора» — з іменем і клітинкою, зникнення — без', () => {
      const pos = { x: 5, y: 6 };
      expect(battleEventText(evBattle({ type: 'skylark', unitId: 's1', pos }), nm)).toEqual({
        text: '⌖ Олена запускає «Жайвора» над (5, 6)',
        cls: '',
      });
      expect(battleEventText(evBattle({ type: 'skylark_end', pos }), nm)?.text).toBe('⌖ «Жайвір» згас');
    });

    it('ADR-0368 п. 47: «Кріт» і «Пастка Розриву» — свої рядки; вибух і постріл не звуться гранатою й бочкою', () => {
      const pos = { x: 5, y: 6 };
      const hits = [{ unitId: 's1', damage: 4 }];
      const say = (e: Partial<GameEvent> & { type: GameEvent['type'] }) => battleEventText(evBattle(e as never), nm);
      expect(say({ type: 'mole', unitId: 's1', pos })?.text).toBe('⊛ Олена пускає «Крота» в (5, 6)');
      expect(say({ type: 'mole_lost', pos })?.text).toBe('⊛ «Крота» знищено вибухом у (5, 6)');
      expect(say({ type: 'grenade', unitId: 's1', center: pos, hits, mine: true })?.text).toBe('⊛ «Кріт» вибухає в (5, 6): −4 Олена');
      expect(say({ type: 'trap_seen', unitId: 's1', pos })?.text).toBe('◬ Олена помічає Пастку Розриву в (5, 6)');
      expect(say({ type: 'trap_seen', pos })?.text).toBe('◬ «Жайвір» помічає Пастку Розриву в (5, 6)');
      expect(say({ type: 'grenade', unitId: 'rift-trap', center: pos, hits, trap: true })).toEqual({
        text: '◬ Пастка Розриву спрацювала в (5, 6): −4 Олена',
        cls: 'lose',
      });
      expect(say({ type: 'barrel_shot', shooterId: 's1', pos, mode: 'snap', hit: true, trap: true })?.text).toBe(
        'Олена → Пастка Розриву (швидкий): влучання'
      );
      expect(say({ type: 'trap_cleared', pos })).toEqual({ text: '◬ Пастку Розриву знято', cls: 'win' });
    });

    it('спорядження загиблого: легка броня — на склад, шашка й глушник — втрачено', () => {
      expect(workshopEventText({ type: 'equipment_returned', soldierId: 's1', items: ['light-armor'] }, crew)?.text).toBe(
        '⚑ Кузня: Олена — спорядження повернуто на склад (Легка броня)'
      );
      expect(workshopEventText({ type: 'equipment_lost', soldierId: 's1', items: ['smoke', 'jammer'] }, crew)?.text).toBe(
        '✗ Олена: витратники втрачено в бою (Димова шашка, Глушник)'
      );
    });
  });

  describe('п30.8: рядок «Хвилі Голосу»', () => {
    const nm = (id: string): string => ({ avatar: 'Аватар Голосу', s1: 'Олена', s2: 'Іван' })[id] ?? id;
    it('видимий Аватар — з іменем; у тумані — «Голос із туману»; «Щит» — «щит»', () => {
      const e = evBattle({
        type: 'voice_wave',
        unitId: 'avatar',
        hits: [
          { unitId: 's1', damage: 2 },
          { unitId: 's2', damage: 0 },
        ],
      });
      expect(battleEventText(e, nm)).toEqual({ text: '◉ Аватар Голосу: «Хвиля Голосу» — −2 Олена, щит Іван', cls: 'lose' });
      expect(battleEventText(e, nm, undefined, undefined, (id) => id !== 'avatar')?.text).toBe(
        '◉ Голос із туману: «Хвиля Голосу» — −2 Олена, щит Іван'
      );
    });
  });

  // п52.2 (ADR-0293): журнал за макетом — групи за добою, плитка бою, «промах ×N», роздільники ходів
  describe('п52.2: групи записів, плитка бою', () => {
    const shot = (shooterId: string, targetId: string, damage: number | null): GameEvent =>
      evBattle({ type: 'shot', shooterId, targetId, mode: 'auto', hit: damage !== null, damage: damage ?? 0 });

    it('роздільник «Д1 · 06:00» — над першим записом групи; нова доба чи 2 год без записів — нова група', () => {
      const p = createParty(42);
      const j = createJournal(makeDeps({ party: () => p }));
      p.geo.minute = 360;
      j.add('a');
      j.add('b');
      p.geo.minute = 360 + JOURNAL_GROUP_GAP;
      j.add('c');
      p.geo.minute = 1440 + 30;
      j.add('d');
      const lis = [...document.querySelectorAll<HTMLLIElement>('#log > li')];
      expect(lis.map((li) => li.textContent)).toEqual(['d', 'c', 'b', 'a']); // значок — span атласу без тексту
      expect(lis.map((li) => li.dataset.head ?? '')).toEqual(['1', '1', '1', '']);
      expect(lis.map((li) => li.dataset.sep)).toEqual(['Д2 · 00:30', 'Д1 · 08:00', 'Д1 · 06:00', 'Д1 · 06:00']);
      const ic = lis[0].querySelector<HTMLElement>('.j-ic .j-ic-img'); // п52.4: клітинка атласу Gemini своєї категорії
      expect(ic?.dataset.cell).toBe('geo');
      expect(ic?.style.backgroundImage).toContain('journal-icons');
      expect(ic?.style.backgroundPosition).toBe('-28px 0px'); // «Геосцена» — друга клітинка (п65.2: значок 28 px)
      // фільтр: голова — перший видимий запис групи
      j.add('e', '', 'econ');
      const econ = document.querySelector<HTMLElement>('#log > li[data-cat="econ"] .j-ic-img');
      expect(econ?.dataset.cell).toBe('econ'); // запис — значок своєї категорії
      expect(econ?.style.backgroundPosition).toBe('-56px 0px');
      j.setFilter('geo');
      expect(lis[0].dataset.head).toBe('1');
    });

    it('бій — один запис: рядки висадки, роздільники ходів, «промах ×N», бюст ➜ ворог; кінець — підсумок і згортання', () => {
      const log: GameEvent[] = [];
      const j = createJournal(
        makeDeps({ battleLog: () => log, unitName: (id) => id, unitFace: (id) => '<span class="pt" data-id="' + id + '"></span>' })
      );
      j.battleLine('▶ Місія: висадка');
      log.push(shot('s1', 'a1', null), shot('s1', 'a1', null), shot('s1', 'a1', null), shot('s1', 'a1', 4));
      log.push(evBattle({ type: 'turn', turn: 1, side: 'alien' }), shot('a1', 's1', 2));
      j.drainBattle();
      expect(document.querySelectorAll('#log > li')).toHaveLength(1);
      const tile = document.querySelector<HTMLLIElement>('#log > li')!;
      expect(tile.classList.contains('j-live')).toBe(true);
      expect([...tile.querySelectorAll('.j-turn')].map((d) => d.textContent)).toEqual(['Хід 1 · демони', 'Хід 1 · загін']);
      const rows = [...tile.querySelectorAll<HTMLElement>('.j-row')];
      expect(rows.map((r) => r.textContent)).toEqual([
        'a1 → s1 (черга): −2',
        's1 → a1 (черга): −4',
        's1 → a1 (черга): промах ×3',
        '▶ Місія: висадка',
      ]);
      expect(rows.map((r) => r.dataset.v ?? '')).toEqual(['−2', '−4', 'промах ×3', '']);
      expect(rows[0].querySelectorAll('.pt')).toHaveLength(2); // бюст ➜ ворог
      expect(tile.querySelector('details')!.open).toBe(true);
      j.endBattle({
        title: 'Розвідник у «Шпилях» — зачищено ✓',
        cls: 'win',
        turns: 2,
        killed: 1,
        aliens: 1,
        bonus: 110,
        squad: [{ name: 'Олена', face: '<span class="pt"></span>', ticks: null, dead: false, promoted: true }],
        lines: ['✚ Іван поранений — лікарня: 6 тіків'],
        absorbResult: true,
      });
      expect(tile.classList.contains('j-live')).toBe(false);
      expect(tile.querySelector('details')!.open).toBe(false);
      expect(tile.querySelector('summary')!.textContent).toBe('▸ 5 пострілів покроково');
      expect([...tile.querySelectorAll('.j-stats > span')].map((s) => s.textContent)).toEqual([
        '2ходи',
        '1/1демони ✝',
        '2/5влучань',
        '+110премія',
      ]);
      expect(tile.querySelector('.j-bust small')!.textContent).toBe('ціла · ▲');
      expect(tile.textContent).toContain('Іван поранений — лікарня: 6 тіків'); // прихованим текстом
      j.setFilter('battle');
      expect(tile.querySelector('details')!.open).toBe(true); // у вкладці «Бій» — розгорнуто
    });

    it('підсумок місії зонда і премія — у плитці, не окремими записами; наступні — як досі', () => {
      const geo: GeoEvent[] = [];
      const econ: EconomyEvent[] = [];
      const j = createJournal(makeDeps({ geoLog: () => geo, econLog: () => econ, battleLog: () => [] }));
      j.battleLine('▶ Місія');
      j.endBattle({ title: 'т', cls: '', turns: 1, killed: 0, aliens: 1, bonus: 110, squad: [], lines: [], absorbResult: true });
      geo.push({ type: 'mission_won', probeId: 'u1', minute: 0 } as GeoEvent);
      econ.push({ type: 'mission_bonus', kind: 'розвідник', amount: 110, minute: 0 } as EconomyEvent);
      j.drainGeo();
      j.drainEcon();
      const visible = (): HTMLLIElement[] =>
        [...document.querySelectorAll<HTMLLIElement>('#log > li')].filter((li) => li.style.display !== 'none');
      expect(visible()).toHaveLength(1); // у «Усе» — лише плитка
      expect(visible()[0].textContent).toContain('Місію зачищено ✓');
      j.setFilter('econ'); // у своїй вкладці — окремим записом (ADR-0027)
      expect(visible().map((li) => li.textContent)).toEqual(['Премія за місію (розвідник): +110']);
      j.setFilter('all');
      geo.push({ type: 'mission_won', probeId: 'u2', minute: 0 } as GeoEvent);
      j.drainGeo();
      expect(visible()).toHaveLength(2);
    });

    it('аудит: без партії (стартовий екран) запис — без групи, без винятку; час групи — з події', () => {
      const geo: GeoEvent[] = [];
      const j = createJournal(
        makeDeps({
          geoLog: () => geo,
          minute: () => null,
          party: () => {
            throw new Error('немає партії');
          },
        })
      );
      j.add('✗ Сховище недоступне');
      expect(document.querySelector<HTMLLIElement>('#log > li')!.dataset.sep).toBeUndefined();
      const j2 = createJournal(makeDeps({ geoLog: () => geo, minute: () => 2000 }));
      geo.push({ type: 'probe_detected', probeId: 'u1', pos: { x: 0, y: 0 }, minute: 1380 } as GeoEvent);
      j2.drainGeo();
      expect(document.querySelector<HTMLLIElement>('#log > li')!.dataset.sep).toBe('Д1 · 23:00');
    });
  });
});

// п33.6 (Т.348; рішення власника): числа загрози в текстах «Нової гри+» — з множником щабля, округлені
// (ngThreatShown); щабель 0 — як досі, байт-у-байт.
describe('journal: ng-texts-p33-6', () => {
  describe('п33.6: загроза з множником щабля НГ+ у журналі й банерах', () => {
    it('ngThreatShown — ×1,1ⁿ з округленням; щабель 0, нуль і від’ємне — як є', () => {
      expect([10, 20, 1, 0, -1].map((n) => ngThreatShown({}, n))).toEqual([10, 20, 1, 0, -1]);
      expect([10, 20, 1, 0, -1].map((n) => ngThreatShown({ ngPlus: 1 }, n))).toEqual([11, 22, 1, 0, -1]);
      expect([10, 20].map((n) => ngThreatShown({ ngPlus: 2 }, n))).toEqual([12, 24]); // 12,1 і 24,2
      expect([10, 20].map((n) => ngThreatShown({ ngPlus: 3 }, n))).toEqual([13, 27]); // 13,31 і 26,62
    });

    it('журнал: Брама, печать і «Серце» — з множником на НГ+1, без щабля — як досі', () => {
      const gate = { type: 'gate_lost', minute: 0 } as never;
      expect(geoEventText(gate, new Set())?.text).toBe('Брама Розриву встояла ✗ — загроза +10, повтор через добу');
      expect(geoEventText(gate, new Set(), [], { ngPlus: 1 })?.text).toBe('Брама Розриву встояла ✗ — загроза +11, повтор через добу');
      const seal = { type: 'seal_lost', region: 'west', minute: 0 } as never;
      expect(geoEventText(seal, new Set(), [], { ngPlus: 1 })?.text).toContain('загроза +11, повтор через добу');
      const heart = { type: 'heart_lost', minute: 0 } as never;
      expect(geoEventText(heart, new Set(), [], { ngPlus: 1 })?.text).toContain(
        'загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_HEART_LOST)
      );
      const sortie = { type: 'sortie_lost', n: 1, over: 2, minute: 0 } as never;
      expect(geoEventText(sortie, new Set(), [], { ngPlus: 2 })?.text).toContain(
        'загроза +' + ngThreatShown({ ngPlus: 2 }, THREAT_BATTLE_LOST + 2)
      );
    });

    it('банер вилазки й фіналу — з множником на НГ+1', () => {
      expect(campaignBanner('вилазка', 'поразка')).toContain('загроза +' + THREAT_BATTLE_LOST);
      expect(campaignBanner('вилазка', 'поразка', { ngPlus: 1 })).toContain('загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_BATTLE_LOST));
      expect(campaignBanner('джерело', 'поразка', { ngPlus: 1 })).toContain('загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_HEART_LOST));
    });

    it('аудит PR #695: «Евакуювати останнього?» і «що далі» третьої мети — з множником на НГ+1', () => {
      const st = {} as never; // для Брами, печаті й «Серця» текст від стану бою не залежить
      expect(evacConfirmText(st, undefined, 'Гарт', 'брама')).toContain('загроза +10, повтор через добу');
      expect(evacConfirmText(st, undefined, 'Гарт', 'брама', { ngPlus: 1 })).toContain('загроза +11, повтор через добу');
      expect(evacConfirmText(st, undefined, 'Гарт', 'печать', { ngPlus: 1 })).toContain('загроза +11, повтор через добу');
      expect(evacConfirmText(st, undefined, 'Гарт', 'серце', { ngPlus: 1 })).toContain(
        'загроза +' + ngThreatShown({ ngPlus: 1 }, THREAT_HEART_LOST) + ', повтор через добу'
      );
      const p = createParty(42);
      p.campaign.third = { sorties: 0 };
      expect(thirdNextText(p)).toContain('за хід, до +' + SORTIE_OVER_CAP + '.');
      p.campaign.ngPlus = 1;
      expect(thirdNextText(p)).toContain('за хід, до +' + ngThreatShown({ ngPlus: 1 }, SORTIE_OVER_CAP) + '.');
      expect(ngThreatShown({ ngPlus: 1 }, SORTIE_OVER_CAP)).toBe(11);
    });
  });
});

// п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): «Диверсія» на сторінці — плитка «Заряд» (лише в «Диверсії»,
// причина під плиткою, клавіша C), заряди й «Вибух через N» на канві, рядки журналу, банер, вікно «Евакуювати
// останнього?», мета в рядку «Операції», значок, «Як грати».
describe('journal: sabotage-p33-5', () => {
  const ops: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) => {
        if (p === 'canvas') return { width: 960, height: 960 };
        if (p === 'measureText') return () => ({ width: 100 });
        return (...args: unknown[]) => {
          ops.push(String(p) + '(' + args.map((a) => String(a)).join(',') + ')');
        };
      },
      set: (_t, p, v) => {
        ops.push(String(p) + '=' + String(v));
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;

  function setupDom(): void {
    document.body.innerHTML = `
    <div id="bctx"><b id="bctx-kind">—</b><b id="bctx-turn">—</b><b id="bctx-relay" class="hidden"></b></div>
    <div id="bsquad"></div><div id="benemy" class="hidden"></div><div id="bresult"></div>
    <canvas id="battle" width="960" height="960"></canvas>
    <div id="binfo">—</div><div id="bturn" class="hidden"></div>
    <div id="btoolbar"></div>`;
    createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    proto.getContext = () => ctx;
  }

  interface Fixture {
    party: Party;
    ui: BattleUIState;
    battle: ReturnType<typeof createBattleUI>;
    input: ReturnType<typeof createInput>;
    binfo(): string;
  }

  // sabotage — місія інциденту «Диверсія»; інакше — місія зонда
  function makeFixture(sabotage: boolean): Fixture {
    const party = createParty(42);
    const ui: BattleUIState = {
      mission: null,
      battleResult: null,
      selectedId: null,
      fireMode: null,
      hoverPath: null,
      hoverAp: 0,
      tapCell: null,
      aimCell: null,
      menuId: null,
      view: { s: 1, ox: 0, oy: 0 },
      itemMode: null,
    };
    const deps: BattleDeps = {
      getParty: () => party,
      journal: vi.fn(),
      drainBattle: vi.fn(),
      resetBattleLog: vi.fn(),
      renderAll: vi.fn(),
      anim: { active: () => null, now: 0, push: vi.fn(), cancel: vi.fn(), queued: () => [] },
      hasRaf: () => false,
      stopAuto: vi.fn(),
      autoBusy: () => false,
      cancelGeoAnim: vi.fn(),
      ambient: { paintBattle: vi.fn() },
    };
    const battle = createBattleUI(ui, deps);
    const input = createInput(ui, battle, {
      renderAll: () => battle.renderBattle(),
      autoBusy: () => false,
      confirmLastEvac: vi.fn(),
      overlayOpen: () => false,
    });
    if (sabotage) {
      const m = party.geo.minute;
      const inc: Incident = {
        id: 'incident1',
        type: 'диверсія',
        region: 'west',
        pos: { x: 1, y: 1 },
        spawnedAt: m,
        expiresAt: m + INCIDENT_WINDOW_MINUTES,
      };
      party.campaign.incidents.list = [inc];
      party.campaign.incidents.nextId = 2;
      battle.launchIncident(inc.id);
    } else {
      for (let i = 0; i < 3000 && missionTargets(party.geo).length === 0; i++) advanceTime(party.geo, 1);
      battle.launch(missionTargets(party.geo)[0]!.id);
    }
    return { party, ui, battle, input, binfo: () => document.getElementById('binfo')!.textContent ?? '' };
  }

  const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
  const key = (f: Fixture, code: string): void => f.input.onKeyDown({ code, key: code } as KeyboardEvent);
  const fighters = (st: GameState) => st.units.filter((u) => u.side === 'player' && u.alive);

  beforeEach(() => {
    setupDom();
    ops.length = 0;
    initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => ctx }));
  });

  describe('п33.5: «Диверсія» в кампанії і тексти', () => {
    it('прапорець увімкнено; колір значка й зарядів — помаранчевий #FF6B35', () => {
      expect(SABOTAGE_IN_PLAY).toBe(true);
      expect(SABOTAGE_THREAT).toBe(20);
      expect(SABOTAGE_COLOR).toBe('#FF6B35');
      expect(INCIDENT_COLORS.диверсія).toBe(SABOTAGE_COLOR);
    });

    it('журнал: заряд, останній заряд, вибух із загиблими й без', () => {
      const name = (id: string): string => ({ s1: 'Гарт', s2: 'Олена' })[id] ?? id;
      const ev = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
      expect(battleEventText(ev({ type: 'charge_planted', unitId: 's1', pos: { x: 2, y: 2 }, left: 2 }), name)).toEqual({
        text: '✹ Гарт закладає заряд — лишилось 2',
        cls: '',
      });
      expect(battleEventText(ev({ type: 'charge_planted', unitId: 's1', pos: { x: 2, y: 2 }, left: 0 }), name)?.text).toBe(
        '✹ Гарт закладає останній заряд — вибух через ' + SABOTAGE_FUSE + ' ходів, усі до зони висадки!'
      );
      expect(battleEventText(ev({ type: 'blast', killed: ['s1', 's2'] }), name)).toEqual({
        text: '✹ Вибух! Загинули поза зоною висадки: Гарт, Олена',
        cls: 'lose',
      });
      expect(battleEventText(ev({ type: 'blast', killed: [] }), name)?.text).toBe('✹ Вибух — поза зоною висадки нікого');
    });

    it('банер перемоги, поразка й пропуск — як в інших інцидентах', () => {
      expect(incidentBanner('диверсія', 'перемога')).toBe('ДИВЕРСІЮ ВИКОНАНО ✓');
      expect(incidentBanner('диверсія', 'евакуйовано')).toBe(incidentBanner('якір', 'евакуйовано'));
      expect(incidentBanner('диверсія', 'поразка')).toBe(incidentBanner('якір', 'поразка'));
    });

    it('плитка «Заряд»: ціна, клавіша C', () => {
      const a = TOOLBAR_ACTIONS.find((x) => x.id === 'plant')!;
      expect(a).toMatchObject({ btnId: 'btn-plant', label: 'Заряд', icon: 'charge' });
      expect(a.hint).toBe(PLANT_AP_COST + ' AP · закласти заряд: боєць на клітинці заряду · клавіша C');
      expect(TILE_KEY.plant).toBe('C');
    });
  });

  describe('п33.5: «Диверсія» на сторінці бою', () => {
    it('місія зонда — плитки «Заряд» не видно, зарядів на канві немає', () => {
      const f = makeFixture(false);
      f.battle.renderBattle();
      expect(btn('btn-plant').hidden).toBe(true);
      expect(ops.some((o) => o.startsWith('fillText(Вибух через'))).toBe(false);
      const before = f.binfo();
      key(f, 'KeyC'); // поза «Диверсією» клавіша C нічого не робить
      expect(f.binfo()).toBe(before);
    });

    it('плитка видна; не на заряді / мало AP — причина; клавіша C закладає; останній заряд — «Вибух через 5» і число на зарядах', () => {
      const f = makeFixture(true);
      const st = f.ui.mission!.state;
      const s = objectiveOf(st, 'sabotage')!;
      const u = fighters(st)[0]!;
      f.ui.selectedId = u.id;
      f.battle.renderBattle();
      expect(btn('btn-plant').hidden).toBe(false);
      expect(btn('btn-plant').disabled).toBe(true);
      expect(btn('btn-plant').querySelector('.tb-cap')!.textContent).toBe('не на заряді');
      key(f, 'KeyC');
      expect(f.binfo()).toBe('Заряд — не на заряді');
      for (const [i, c] of s.charges.entries()) {
        u.pos = { ...c };
        u.ap = PLANT_AP_COST - 1;
        f.battle.renderBattle();
        expect(btn('btn-plant').querySelector('.tb-cap')!.textContent).toBe('мало AP');
        key(f, 'KeyC');
        expect(f.binfo()).toBe('Заряд — мало AP');
        expect(s.planted[i]).toBe(false);
        u.ap = PLANT_AP_COST;
        f.battle.renderBattle();
        expect(btn('btn-plant').disabled).toBe(false);
        key(f, 'KeyC');
        expect(s.planted[i]).toBe(true);
        expect(f.binfo()).toBe(
          i < 2
            ? u.name + ' закладає заряд — лишилось ' + (2 - i)
            : u.name + ' закладає останній заряд — вибух через ' + SABOTAGE_FUSE + ' ходів, усі до зони висадки!'
        );
      }
      ops.length = 0;
      f.battle.renderBattle();
      expect(btn('btn-plant').hidden).toBe(true); // після третього заряду закладати нічого
      expect(ops.filter((o) => o.startsWith('fillText(Вибух через ' + SABOTAGE_FUSE + ',')).length).toBe(1);
      expect(ops.filter((o) => o.startsWith('fillText(' + SABOTAGE_FUSE + ',')).length).toBe(3); // число на трьох зарядах
    });

    it('вікно «Евакуювати останнього?»: до третього заряду — пропуск, після — диверсію виконано', () => {
      const f = makeFixture(true);
      const st = f.ui.mission!.state;
      expect(evacConfirmText(st, 'диверсія', 'Гарт')).toBe(
        'Гарт — останній оперативник на полі. Місію буде завершено: інцидент пропущено, довіра району −15.'
      );
      objectiveOf(st, 'sabotage')!.armedAt = 0;
      expect(evacConfirmText(st, 'диверсія', 'Гарт')).toBe(
        'Гарт — останній оперативник на полі. Місію буде завершено: заряди закладено — диверсію виконано.'
      );
    });
  });
});

// п69.3 (Т.662, ADR-0332 перелік п. 10; картка п69.3 «Тексти як є»): рядки ланки — позивними
describe('п69.3: geoEventText — ланка', () => {
  const p = { pos: { x: 13, y: 4 }, minute: 5 };
  const call = (id: number): string => ({ 1: 'Сапсан', 2: 'Грім' })[id] ?? String(id);
  it('зліт і зближення ланкою — обидва позивні; без поля wing — рядки як були', () => {
    const start: GeoEvent = { type: 'intercept_start', probeId: 'probe7', ...p, fighter: 1, region: 'north', wing: 2 };
    expect(geoEventText(start, new Set(), [], {}, call)?.text).toBe(
      '✦ Ланка «Сапсан» + «Грім» піднялася з ангара «Шпилі» на зонд Розриву №7'
    );
    const engage: GeoEvent = { type: 'intercept_engage', probeId: 'probe7', ...p, fighter: 1, wing: 2 };
    expect(geoEventText(engage, new Set(), [], {}, call)?.text).toBe(
      '✦ Ланка «Сапсан» + «Грім» зблизилася із зондом Розриву №7 — повітряний бій'
    );
    expect(geoEventText({ ...engage, wing: undefined }, new Set(), [], {}, call)?.text).toBe(
      '✦ Перехоплювач 1 зблизився із зондом Розриву №7 — повітряний бій'
    );
  });
  it('вихід ведучого — ведений із зближення ведучого', () => {
    const engage: GeoEvent = { type: 'intercept_engage', probeId: 'probe7', ...p, fighter: 1, wing: 2 };
    const out: GeoEvent = { type: 'wing_lead_out', probeId: 'probe7', ...p, minute: 6, fighter: 1 };
    expect(geoEventText(out, new Set(), [engage, out], {}, call)).toEqual({
      text: "✦ Ведучий «Сапсан» пошкоджений — іде на ремонт, ведений «Грім» б'ється далі",
      cls: 'lose',
    });
  });
  it('callOf — позивний машини партії; машини немає — номер', () => {
    const party = createParty(7);
    addFighter(party.intercept, party.geo, 'north');
    const f = party.intercept.fighters[1];
    expect(callOf(party)(2)).toBe(callsignText(f.pilot.callsign));
    expect(callOf(party)(9)).toBe('9');
  });
});

// ADR-0364 п. 16, EARS 13: рядок про готову річ чи про зонд — кнопка, доки ціль є; решта — текст
describe('цілі рядків журналу (ADR-0364 п. 16)', () => {
  const at = { x: 1, y: 1, minute: 60 };
  const probe = { probeId: 'probe7', probeType: 'scout', ...at };
  let live: Set<string>;
  const key = (t: JournalTarget): string => (t.kind === 'probe' ? t.id : t.item);
  const go = vi.fn();
  function setup(geo: object[], shop: object[] = []): { j: Journal; geo: object[] } {
    document.body.innerHTML = '<div id="log-tabs"></div><ul id="log"></ul>';
    const j = createJournal({
      geoLog: () => geo as GeoEvent[],
      econLog: () => [],
      battleLog: () => null,
      researchLog: () => [],
      workshopLog: () => shop as WorkshopEvent[],
      unitName: (id) => id,
      onGeoEvent: vi.fn(),
      party: () => createParty(42),
      target: { live: (t) => live.has(key(t)), go },
    });
    j.drainGeo();
    j.drainWorkshop();
    j.syncTargets();
    return { j, geo };
  }
  const rows = (): HTMLLIElement[] => [...document.querySelectorAll<HTMLLIElement>('#log li')];
  const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('#log button')];

  beforeEach(() => {
    live = new Set(['probe7', 'medkit', 'interceptor', 'stim']);
    go.mockClear();
  });

  it('виявлено, приземлився, збитий, готовий виріб і перехоплювач — кнопки з тим самим текстом; решта рядків — текст', () => {
    const geo = [
      { type: 'probe_detected', ...probe },
      { type: 'probe_landed', ...probe },
      { type: 'probe_shot_down', ...probe, fighter: 1 },
      { type: 'probe_left', ...probe },
    ];
    const shop = [
      { type: 'produced', id: 'medkit', minute: 60 },
      { type: 'interceptor_produced', fighter: 2, region: 'north', minute: 60 },
      { type: 'brewed', id: 'stim', minute: 60 },
    ];
    live.clear();
    const { j } = setup(geo, shop);
    const plain = rows().map((li) => li.textContent);
    expect([plain.length, buttons().length]).toEqual([7, 0]);
    live = new Set(['probe7', 'medkit', 'interceptor', 'stim']);
    j.syncTargets();
    expect(rows().map((li) => li.textContent)).toEqual(plain);
    expect(buttons().map((b) => b.textContent)).toEqual(plain.filter((x) => !/зник|звар/i.test(x)));
    expect(buttons()).toHaveLength(5);
    for (const b of buttons()) b.click();
    expect(go.mock.calls.map(([t]) => key(t as JournalTarget)).sort()).toEqual(['interceptor', 'medkit', 'probe7', 'probe7', 'probe7']);
  });

  it('подвійний тап по рядку: другий клік того самого місця не доходить до кнопки, що вже під пальцем', () => {
    setup([{ type: 'probe_detected', ...probe }]);
    const under = document.body.appendChild(document.createElement('button'));
    under.onclick = vi.fn();
    const tap = (el: HTMLElement, x: number): boolean =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: 50 }));
    tap(buttons()[0], 50);
    expect(go).toHaveBeenCalledTimes(1);
    tap(under, 52);
    expect(under.onclick).not.toHaveBeenCalled();
    tap(under, 150);
    expect(under.onclick).toHaveBeenCalledTimes(1);
  });

  it('ціль зникла — рядок знов текст, тап по старій кнопці нікуди не веде; повернулась — знов кнопка', () => {
    const { j } = setup([{ type: 'probe_detected', ...probe }]);
    const text = rows()[0].textContent;
    const [old] = buttons();
    live.clear();
    old.click();
    j.syncTargets();
    expect([go.mock.calls.length, buttons().length, rows()[0].textContent]).toEqual([0, 0, text]);
    live.add('probe7');
    j.syncTargets();
    expect(buttons()).toHaveLength(1);
  });

  it('нова партія: записи попередньої лишаються текстом, хоч зонд із тим самим id є', () => {
    const { j, geo } = setup([{ type: 'probe_detected', ...probe }]);
    expect(buttons()).toHaveLength(1);
    const party = createParty(42);
    party.geo.log.push(...(geo as GeoEvent[]));
    j.adopt(party);
    j.syncTargets();
    expect(buttons()).toEqual([]);
    geo.push({ type: 'probe_landed', ...probe });
    j.drainGeo();
    j.syncTargets();
    expect(buttons()).toHaveLength(1);
  });
});
