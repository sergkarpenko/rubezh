// @vitest-environment jsdom
// src/ui/siege-p40-3.test.ts — п40.3 (ADR-0277; рішення власника на картці п40.3): «Облога міста» в інтерфейсі — рядки
// «Операцій», «Мета кампанії» зі шкалою облоги, екран перемоги, журнал, банери бою, сюжетні картки, хвіст 393 (а).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { campaignTick } from '../core/campaign';
import { completeAssault, completeGate } from '../core/assault';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { completeLastStand, completeStorm, enterSiege, siegeDay } from '../core/siege';
import { geoDay } from '../core/geo';
import { REGION_IDS, REGION_NAMES } from '../core/regions';
import { storyTick } from '../core/story';
import { createStormMission } from '../core/mission';
import { createParty, type Party } from '../core/save';
import { renderOperations, type OperationsDeps } from './operations-panel';
import {
  endScore,
  firstVictoryText,
  goalNextText,
  renderEndScreens,
  renderGoalPanel,
  siegeBarHtml,
  victoryScore,
  victoryText,
} from './campaign-panel';
import { completeBetrayalFinale, enterBetrayal } from '../core/betrayal';
import { geoEventText } from './journal';
import { campaignBanner, evacConfirmText } from './battle';
import { STORY_TEXTS } from './story-texts';
import { stormAlpha } from './incidents-panel';
import { missionBrief } from './loadout';
import htmlRaw from '../../index.html?raw';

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
      '<section id="campaign-victory"><p id="campaign-victory-text"></p><span id="campaign-score"></span><div id="campaign-score-lines"></div><p id="campaign-first-score"></p><button id="btn-ng-plus"></button><button id="btn-hold-city"></button><button id="btn-betrayal"></button><button id="btn-siege"></button><div id="campaign-siege-bar"></div><button id="btn-continue"></button></section><section id="campaign-defeat"></section>';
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
  it('підказка «Меню» з журналом; кнопка «Облога міста» на екрані перемоги', () => {
    const html = htmlRaw;
    expect(html).toContain('title="Меню: збереження, налаштування, «Як грати», журнал, вихід на стартовий екран"');
    expect(html).toContain('<button id="btn-siege" class="btn-play-again hidden" disabled>Облога міста</button>');
  });
});
