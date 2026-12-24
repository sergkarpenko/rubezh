// @vitest-environment jsdom
// п18.5 (ADR-0157; EARS 10 Фази 18): мета кампанії в UI — чип загрози, панель «Мета кампанії»,
// екрани перемоги й поразки. Тексти — рішення власника дослівно; числа — з констант ядра.
import { beforeEach, describe, expect, it } from 'vitest';
import { ASSAULT_THRESHOLDS, campaignScore, campaignTick } from '../core/campaign';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import { completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { GATE_RETRY_MINUTES, completeGate } from '../core/assault';
import { createParty, type Party } from '../core/save';
import { PROJECT_CATALOG } from '../core/research';
import {
  assaultsText,
  defeatText,
  endScore,
  firstVictoryText,
  goalChain,
  goalLackText,
  goalNextText,
  nextKeyProject,
  renderEndScreens,
  renderGoalPanel,
  renderThreatChip,
  scoreLinesText,
  scoreNumber,
  threatLevel,
  threatTitle,
  trophiesText,
  victorySceneId,
  victoryScore,
  victoryText,
} from './campaign-panel';
import { enemyFaceStyle } from './enemy-menu';
import { sceneFileUrl, storySceneUrl } from './story-card';

function dom(): void {
  document.body.innerHTML = `
    <span id="threat"></span>
    <div id="campaign-goal"></div>
    <section id="campaign-victory" class="hidden"><div id="campaign-victory-scene"></div><p id="campaign-victory-text"></p><span id="campaign-score"></span><div id="campaign-score-lines"></div><p id="campaign-first-score" class="hidden"></p><button id="btn-ng-plus" class="hidden" disabled></button><button id="btn-hold-city" class="hidden" disabled></button><button id="btn-betrayal" class="hidden" disabled></button><button id="btn-siege" class="hidden" disabled></button><div id="campaign-siege-bar" class="hidden"></div><button id="btn-continue"></button></section>
    <section id="campaign-defeat" class="hidden"><div id="campaign-defeat-scene"></div><p id="campaign-defeat-text"></p><span id="campaign-defeat-score"></span><div id="campaign-defeat-lines"></div><p id="campaign-defeat-held" class="hidden"></p></section>`;
}

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
let p: Party;
beforeEach(() => {
  dom();
  p = createParty(42);
});

describe('п18.5: чип загрози (рішення власника «А. Шапка + панель»)', () => {
  it('рівень кольору — від першого і від останнього порога штурму', () => {
    expect(threatLevel(0)).toBe('');
    expect(threatLevel(ASSAULT_THRESHOLDS[0] - 1)).toBe('');
    expect(threatLevel(ASSAULT_THRESHOLDS[0])).toBe('warn');
    expect(threatLevel(ASSAULT_THRESHOLDS[2] - 1)).toBe('warn');
    expect(threatLevel(ASSAULT_THRESHOLDS[2])).toBe('crit');
    expect(threatLevel(100)).toBe('crit');
  });

  it('число, смужка з шириною за загрозою, три риски порогів, клас і підказка', () => {
    p.campaign.threat = 34;
    renderThreatChip(p);
    expect($('threat-num').textContent).toBe('34');
    expect($('threat').querySelector<HTMLElement>('.tbar i')!.style.width).toBe('34%');
    expect([...$('threat').querySelectorAll<HTMLElement>('.tbar s')].map((s) => s.style.left)).toEqual(['60%', '75%', '90%']);
    expect($('threat').className).toBe('chip');
    expect($('threat').title).toBe(threatTitle(34));
    expect(threatTitle(34)).toBe('Загроза Розриву 34 з 100: на 60, 75, 90 — штурм вузла, на 100 — поразка');
    p.campaign.threat = 75;
    renderThreatChip(p);
    expect($('threat').className).toBe('chip warn');
    p.campaign.threat = 100;
    renderThreatChip(p);
    expect($('threat').className).toBe('chip crit');
    expect($('threat').querySelector<HTMLElement>('.tbar i')!.style.width).toBe('100%');
  });
});

describe('п18.5: панель «Мета кампанії»', () => {
  it('старт: перший протокол — «Анатомія Розриву», бракує трофеїв; ланцюжок ◉ ○ ○ ○; трофеї нулі; штурми 0 з 3', () => {
    expect(nextKeyProject(p)?.id).toBe('rift-anatomy');
    expect(goalNextText(p)).toBe('Наступний крок до Брами: «Анатомія Розриву»');
    expect(goalLackText(p)).toBe('Бракує трофеїв: демон 0 з 6, гончак 0 з 3');
    expect(goalChain(p).map((s) => s.text + ':' + s.cls)).toEqual(['◉ Анатомія:now', '○ Пеленг:later', '○ Ключ:later', '○ Брама:later']);
    expect(trophiesText(p)).toBe('демон 0 · гончак 0 · голем 0 · око 0 · чемпіон 0'); // п22.7: + трофей «чемпіон»
    // п75.2 (ADR-0352): новий тип — у рядку з першого трофея (і з нулем після витрати), «чемпіон» — останнім
    const q = createParty(7);
    q.research.trophies = { ...q.research.trophies, demon: 2, weaver: 0, swarm: 3 };
    expect(trophiesText(q)).toBe('демон 2 · гончак 0 · голем 0 · око 0 · трутень 3 · ткач 0 · чемпіон 0');
    expect(assaultsText(p)).toBe('Штурми вузла: 0 з 3 (наступний — на загрозі 60)');
    renderGoalPanel(p);
    const lines = [...$('campaign-goal').children].map((c) => c.textContent);
    // порядок і вигляд — як у превʼю власника (аудит PR #516)
    expect(lines).toEqual([
      'Наступний крок до Брами: «Анатомія Розриву»',
      'Бракує трофеїв: демон 0 з 6, гончак 0 з 30/60/3', // #1166: слова — розгорнутій смузі, «0/6» біля облич — згорнутій
      '0000★0', // п75.4 (ADR-0352 п. 13): обличчя з числами; слова — aria-label
      'Ланцюжок: Анатомія→→→', // п71.2: словом — лише поточний крок, решта — картинки (назви — aria-label)
      'Штурми вузла: 0 з 3 (наступний — на загрозі 60)',
    ]);
    expect($('campaign-goal').lastElementChild!.classList.contains('meta')).toBe(true);
    const faces = $('campaign-goal').querySelector('.goal-trophies .tr-faces')!;
    expect(faces.getAttribute('aria-label')).toBe('Трофеї: демон 0 · гончак 0 · голем 0 · око 0 · чемпіон 0');
    expect([...faces.children].map((c) => (c as HTMLElement).title)).toEqual(['демон', 'гончак', 'голем', 'око', 'чемпіон']);
    expect([...faces.querySelectorAll('.lack-face:not(.champ)')].map((f) => f.getAttribute('style'))).toEqual(
      (['demon', 'hound', 'golem', 'eye'] as const).map((k) => enemyFaceStyle(k, ''))
    );
    // нові типи — лише здобуті, у порядку TROPHY_KINDS, чемпіон — останнім
    p.research.trophies = { ...p.research.trophies, demon: 12, weaver: 4, swarm: 3, champion: 1 };
    renderGoalPanel(p);
    const now = [...$('campaign-goal').querySelectorAll<HTMLElement>('.tr-faces > .lack-pic')].map((c) => c.title + ' ' + c.textContent);
    expect(now).toEqual(['демон 12', 'гончак 0', 'голем 0', 'око 0', 'трутень 3', 'ткач 4', 'чемпіон ★1']);
  });

  it('#1166: «Бракує» мініатюрами — обличчя й «зібрано/треба» лише трофеїв, яких бракує; слова — aria-label і title', () => {
    p.research.completed.push('rift-anatomy', 'gate-bearing');
    p.research.trophies = { demon: 1, hound: 2, golem: 0, eye: 1 };
    renderGoalPanel(p);
    const row = $('campaign-goal').querySelector<HTMLElement>('.goal-lack')!;
    const words = 'Бракує трофеїв: демон 1 з 4, голем 0 з 1, око 1 з 2';
    expect(row.title).toBe(words);
    expect(row.querySelector('.lack-words')!.textContent).toBe(words);
    expect(row.querySelector('.lack-pics')!.getAttribute('aria-label')).toBe(words);
    const pics = [...row.querySelectorAll('.lack-pic')];
    expect(pics.map((x) => x.textContent)).toEqual(['1/4', '0/1', '1/2']);
    expect(pics.map((x) => x.querySelector('.lack-face')!.getAttribute('style'))).toEqual(
      (['demon', 'golem', 'eye'] as const).map((k) => enemyFaceStyle(k, ''))
    );
  });

  it('п75.2 (ADR-0352): «Бракує» мініатюрами — і новий тип трофея, зокрема без лічильника', () => {
    // протоколів за нові трофеї немає — ціну підставлено на час тесту
    const def = PROJECT_CATALOG['rift-anatomy'];
    const cost = def.trophies;
    try {
      def.trophies = { swarm: 12, weaver: 4 };
      p.research.trophies.swarm = 5;
      renderGoalPanel(p);
      const pics = [...$('campaign-goal').querySelectorAll('.goal-lack .lack-pic')];
      expect(pics.map((x) => x.textContent)).toEqual(['5/12', '0/4']);
      expect(pics.map((x) => x.querySelector('.lack-face')!.getAttribute('style'))).toEqual([
        enemyFaceStyle('swarm', ''),
        enemyFaceStyle('weaver', ''),
      ]);
    } finally {
      def.trophies = cost;
    }
  });

  // п71.2 (Т.675, ADR-0335 п. 4)
  it('ланцюжок картинками: назва кожного кроку — в aria-label і title, видно слово лише поточного', () => {
    renderGoalPanel(p);
    const steps = [...$('campaign-goal').querySelectorAll<HTMLElement>('.chain-step')];
    expect(steps.map((s) => [s.getAttribute('aria-label'), s.title])).toEqual([
      ['◉ Анатомія', 'Анатомія'],
      ['○ Пеленг', 'Пеленг'],
      ['○ Ключ', 'Ключ'],
      ['○ Брама', 'Брама'],
    ]);
    expect(steps.map((s) => s.querySelector('.chain-name')?.textContent)).toEqual(['Анатомія', undefined, undefined, undefined]);
    expect(steps.slice(0, 3).map((s) => s.querySelector<HTMLElement>('[data-project]')!.dataset.project)).toEqual([
      'rift-anatomy',
      'gate-bearing',
      'gate-key',
    ]);
    expect(steps[3]!.querySelector('img')!.getAttribute('src')).toContain('gate');
  });

  it('ланцюжок другої й третьої мети: печаті — з назвами районів, далі — «Серце», вилазки й «Джерело»', () => {
    p.research.completed.push('rift-anatomy', 'gate-bearing', 'gate-key');
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    completeSeal(p, 'west', 'перемога');
    renderGoalPanel(p);
    const names = (): (string | undefined)[] =>
      [...$('campaign-goal').querySelectorAll('.chain-step')].map((s) => s.querySelector('.chain-name')?.textContent);
    expect(names()).toEqual([undefined, undefined, undefined, undefined, 'Порт', 'Шпилі', 'Промзона', 'Нетрі', undefined]);
    for (const id of ['north', 'east', 'south'] as const) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    expect(goalChain(p).map((s) => s.pic)).toEqual([
      ...['rift-anatomy', 'gate-bearing', 'gate-key', 'gate'],
      ...['seal', 'seal', 'seal', 'seal', 'heart', 'sortie', 'sortie', 'sortie', 'finale'],
    ]);
  });

  it('трофеїв досить — дослідити; у роботі — очки; другий крок після першого', () => {
    p.research.trophies = { demon: 6, hound: 3, golem: 1, eye: 0 };
    expect(goalNextText(p)).toBe(
      'Наступний крок до Брами: «Анатомія Розриву» — трофеїв досить, дослідіть у «Лабораторії» на картині бази.'
    );
    expect(goalLackText(p)).toBeNull();
    p.research.active.push({ id: 'rift-anatomy', invested: 7 });
    expect(goalNextText(p)).toBe('Наступний крок до Брами: «Анатомія Розриву» — у роботі, 7 з 20 очок потоку.');
    expect(goalLackText(p)).toBeNull(); // у роботі — трофеї вже списано
    p.research.active = [];
    p.research.completed.push('rift-anatomy');
    expect(goalNextText(p)).toBe('Наступний крок до Брами: «Пеленг брами»');
    expect(goalLackText(p)).toBe('Бракує трофеїв: голем 1 з 2, око 0 з 2');
    renderGoalPanel(p);
    expect($('campaign-goal').children).toHaveLength(5);
    expect(goalChain(p).map((s) => s.cls)).toEqual(['done', 'now', 'later', 'later']);
  });

  it('усі три протоколи: Брама відкрита; після поразки — пауза до повтору; перемога — зачинено', () => {
    p.research.completed.push('rift-anatomy', 'gate-bearing', 'gate-key');
    expect(nextKeyProject(p)).toBeNull();
    expect(goalChain(p).map((s) => s.text + ':' + s.cls)).toEqual(['✓ Анатомія:done', '✓ Пеленг:done', '✓ Ключ:done', '◉ Брама:now']);
    expect(goalLackText(p)).toBeNull();
    renderGoalPanel(p);
    expect($('campaign-goal').children).toHaveLength(4); // без рядка «Бракує»
    expect(goalNextText(p)).toBe('Брама Розриву відкрита — атакуйте її в «Операціях» або тапом по порталу на геосцені.');
    p.campaign.gateReadyAt = p.geo.minute + GATE_RETRY_MINUTES;
    expect(goalNextText(p)).toBe('Брама Розриву — нова спроба через 48 тіків.');
    p.campaign.status = 'перемога';
    expect(goalNextText(p)).toBe('Браму Розриву зачинено — кампанію виграно.');
    expect(goalChain(p).at(-1)).toMatchObject({ text: '✓ Брама', cls: 'done' });
    p.campaign.status = 'поразка';
    expect(goalNextText(p)).toBe('Брама Розриву недоступна.');
  });

  it('штурми: наступний поріг за лічильником; усі три — без «наступного»', () => {
    p.campaign.assaults = 1;
    expect(assaultsText(p)).toBe('Штурми вузла: 1 з 3 (наступний — на загрозі 75)');
    p.campaign.assaults = 3;
    expect(assaultsText(p)).toBe('Штурми вузла: 3 з 3');
  });
});

describe('п18.5: екрани кінця партії (рішення власника «А. Два вікна + зупинка»)', () => {
  const score = { probesShotDown: 3, missionsWon: 5, veteransAlive: 4, moneyLeft: 400, total: 1350 };

  it('розклад рахунку дослівно з превʼю власника', () => {
    expect(scoreLinesText(score)).toBe('зонди 3 × 100 · місії 5 × 150 · живі 4 × 50 · кредити 0,25 × 400');
  });

  it('перемога: доба, рахунок і розклад; поразки не видно', () => {
    p.campaign.status = 'перемога';
    p.campaign.victoryDay = 41;
    p.campaign.score = score;
    renderEndScreens(p, true, false);
    expect($('campaign-victory').classList.contains('hidden')).toBe(false);
    expect($('campaign-defeat').classList.contains('hidden')).toBe(true);
    // п33.2 (ADR-0265 п. 1): «Нова гра+» — лише після третьої перемоги
    expect($('btn-ng-plus').classList.contains('hidden')).toBe(true);
    expect(($('btn-ng-plus') as HTMLButtonElement).disabled).toBe(true);
    expect($('btn-hold-city').classList.contains('hidden')).toBe(true); // п33.3: лише після третьої перемоги
    expect($('btn-continue').classList.contains('hidden')).toBe(false);
    expect($('campaign-victory-text').textContent).toBe(
      'Брама Розриву зачинена на 41-й добі. «Грати далі» — друга мета: закрити Розрив у районах і знищити його Серце.'
    );
    expect($('campaign-score').textContent).toBe('1\u00a0350'); // «1 350», як у превʼю
    expect(scoreNumber(375)).toBe('375');
    expect(scoreNumber(1234567)).toBe('1\u00a0234\u00a0567');
    // п47.4 (Т.460, ADR-0287 п. 3): чотири плитки — значок, число, множник; частина рядка — aria-label і title
    const tiles = [...$('campaign-score-lines').querySelectorAll('.score-tile')];
    expect(tiles.map((t) => [t.querySelector('b')?.textContent, t.querySelector('i')?.textContent])).toEqual([
      ['3', '×100'],
      ['5', '×150'],
      ['4', '×50'],
      ['400', '×0,25'],
    ]);
    expect(tiles.map((t) => t.getAttribute('aria-label')).join(' · ')).toBe(scoreLinesText(score));
    expect(tiles.every((t) => t.getAttribute('role') === 'img' && t.getAttribute('title') === t.getAttribute('aria-label'))).toBe(true);
    expect(tiles.map((t) => t.querySelectorAll('svg').length)).toEqual([1, 1, 1, 1]);
    // П8.3a: «Грати далі» сховало екран — рахунок лишається
    renderEndScreens(p, false, false);
    expect($('campaign-victory').classList.contains('hidden')).toBe(true);
    expect($('campaign-score').textContent).toBe('1\u00a0350');
    expect(victoryText(p)).toBe(
      'Брама Розриву зачинена на 41-й добі. «Грати далі» — друга мета: закрити Розрив у районах і знищити його Серце.'
    );
  });

  it('поразка за загрозою — доба поразки; банкрутство — поточна доба і рахунок з поточного стану', () => {
    p.campaign.status = 'поразка';
    p.campaign.defeatDay = 38;
    p.campaign.score = score;
    renderEndScreens(p, false, true);
    expect($('campaign-defeat').classList.contains('hidden')).toBe(false);
    expect($('campaign-defeat-text').textContent).toBe('Загроза Розриву досягла 100 на 38-й добі.');
    expect($('campaign-defeat-score').textContent).toBe('1\u00a0350');
    const b = createParty(42);
    expect(defeatText(b)).toBe('Банкрутство — немає боєготових і кредитів на вербування.'); // превʼю дослівно
    expect(b.campaign.score).toBeNull();
    expect(endScore(b).total).toBeGreaterThan(0); // ядро рахунку банкрутства не фіксує — рахуємо зараз
    renderEndScreens(b, false, true);
    expect([...$('campaign-defeat-lines').querySelectorAll('.score-tile')].map((t) => t.getAttribute('aria-label')).join(' · ')).toBe(
      scoreLinesText(endScore(b))
    );
  });
});

// п27.4 (ADR-0223): друга мета в панелі «Мета кампанії» і на екранах кінця партії
describe('п27.4: друга мета — «що далі», ланцюжок, рахунок', () => {
  function second(): void {
    p.research.completed.push('rift-anatomy', 'gate-bearing', 'gate-key');
    completeGate(p, 'перемога');
    enterSecondGoal(p);
  }

  it('печаті: «що далі» й ланцюжок до «Серця»', () => {
    second();
    expect(goalNextText(p)).toBe(
      'Друга мета: закрийте Розрив у районах — печатей 0 з 4. Печать чекає в «Операціях»: Порт, Шпилі, Промзона, Нетрі.'
    );
    completeSeal(p, 'west', 'перемога');
    completeSeal(p, 'north', 'поразка');
    expect(goalNextText(p)).toBe('Друга мета: закрийте Розрив у районах — печатей 1 з 4. Печать чекає в «Операціях»: Промзона, Нетрі.');
    expect(goalChain(p).map((s) => s.text)).toEqual([
      '✓ Анатомія',
      '✓ Пеленг',
      '✓ Ключ',
      '✓ Брама',
      '✓ Порт',
      '○ Шпилі',
      '○ Промзона',
      '○ Нетрі',
      '○ Серце',
    ]);
    completeSeal(p, 'east', 'перемога');
    completeSeal(p, 'south', 'перемога');
    expect(goalNextText(p)).toBe('Друга мета: закрийте Розрив у районах — печатей 3 з 4. Нова спроба печаті — через добу після поразки.');
    p.geo.minute += 1440;
    completeSeal(p, 'north', 'перемога');
    expect(goalNextText(p)).toBe('Усі печаті закрито — Серце Розриву відкриється з плином часу.'); // аудит PR #592: до тіку кампанії
  });

  it('«Серце»: відкрите, повтор, друга перемога — рахунок і рядок першої перемоги', () => {
    second();
    const first = p.campaign.score!;
    for (const id of ['west', 'north', 'east', 'south'] as const) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    expect(goalNextText(p)).toBe('Серце Розриву відкрите — атакуйте його в «Операціях».');
    expect(goalChain(p).at(-1)).toMatchObject({ text: '◉ Серце', cls: 'now' });
    completeHeart(p, 'поразка');
    expect(goalNextText(p)).toBe('Серце Розриву — нова спроба через 48 тіків.');
    p.geo.minute += 1440;
    completeHeart(p, 'перемога');
    expect(goalNextText(p)).toBe('Серце Розриву знищено — місто вільне.');
    expect(goalChain(p).at(-1)).toMatchObject({ text: '✓ Серце', cls: 'done' });
    expect(victoryScore(p)).toBe(p.campaign.second!.score);
    expect(endScore(p)).toBe(p.campaign.second!.score);
    expect(firstVictoryText(p)).toBe('Брама Розриву — 1-а доба, рахунок ' + scoreNumber(first.total));
    renderEndScreens(p, true, false);
    expect($('campaign-victory-text').textContent).toBe(
      'Серце Розриву знищено на 2-й добі — місто вільне.' + ' «Грати далі» — третя мета: вилазки по той бік Розриву, до джерела Голосу.'
    );
    expect($('campaign-score').textContent).toBe(scoreNumber(p.campaign.second!.score!.total));
    expect($('campaign-first-score').classList.contains('hidden')).toBe(false);
  });

  // п30.7 (ADR-0252): третя мета — «що далі», ланцюжок вилазок, рахунок поразки — поточний
  it('третя мета: вилазки в «що далі» і ланцюжку, повтор після поразки', () => {
    second();
    for (const id of ['west', 'north', 'east', 'south'] as const) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    expect(goalNextText(p)).toBe(
      'Третя мета: вилазки по той бік — 0 з 3. Вилазка 1 чекає в «Операціях»: евакуації немає, понад 12 ходів — загроза +1 за хід, до +10.'
    );
    expect(goalChain(p).slice(-4)).toMatchObject([
      { text: '◉ Вилазка 1', cls: 'now' },
      { text: '○ Вилазка 2', cls: 'later' },
      { text: '○ Вилазка 3', cls: 'later' },
      { text: '○ Джерело', cls: 'later' }, // п30.8 (ADR-0253)
    ]);
    completeSortie(p, 'поразка', 4);
    expect(goalNextText(p)).toBe('Третя мета: вилазки по той бік — 0 з 3. Нова спроба — через 48 тіків.');
    expect(endScore(p)).toEqual(campaignScore(p.geo, p.roster, p.econ));
    p.geo.minute += 1440;
    for (let i = 0; i < 3; i++) completeSortie(p, 'перемога', 4);
    // п30.8 (ADR-0253): після вилазок — фінал «джерело Голосу»
    expect(goalNextText(p)).toBe(
      'Усі вилазки виграно. Фінал «джерело Голосу» чекає в «Операціях»: Аватар Голосу, евакуації немає, понад 12 ходів — загроза +1 за хід, до +10.'
    );
    expect(goalChain(p).slice(-2)).toMatchObject([
      { text: '✓ Вилазка 3', cls: 'done' },
      { text: '◉ Джерело', cls: 'now' },
    ]);
    // аудит PR #628: поразка в третій меті — вилазки в «що далі» й на екрані поразки, без «нової спроби»
    p.campaign.status = 'поразка';
    p.campaign.defeatDay = 9;
    expect(goalNextText(p)).toBe('Третя мета: вилазки по той бік — 3 з 3.');
    expect(defeatText(p)).toBe('Загроза Розриву досягла 100 на 9-й добі. Третя мета: вилазок 3 з 3, фінал «джерело Голосу» не взято.');
  });

  // п30.8 (ADR-0253; рішення власника «Кінець кампанії»): фінал — повтор, третя перемога, три рядки рахунку
  it('фінал третьої мети: повтор після поразки, третя перемога — рахунок, рядки Брами й «Серця», кінець кампанії', () => {
    second();
    for (const id of ['west', 'north', 'east', 'south'] as const) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    completeHeart(p, 'перемога');
    const heart = p.campaign.second!;
    enterThirdGoal(p);
    for (let i = 0; i < 3; i++) completeSortie(p, 'перемога', 4);
    completeFinale(p, 'поразка', 4);
    expect(goalNextText(p)).toBe('Усі вилазки виграно. Нова спроба фіналу — через 48 тіків.');
    p.geo.minute += 1440;
    completeFinale(p, 'перемога', 4);
    expect(goalNextText(p)).toBe('Аватара Голосу знищено — кампанію завершено.');
    expect(goalChain(p).at(-1)).toMatchObject({ text: '✓ Джерело', cls: 'done' });
    expect(victoryScore(p)).toBe(p.campaign.third!.score);
    expect(endScore(p)).toBe(p.campaign.third!.score);
    expect(firstVictoryText(p)).toBe(
      'Брама Розриву — 1-а доба, рахунок ' +
        scoreNumber(p.campaign.score!.total) +
        ' · Серце Розриву — ' +
        heart.victoryDay +
        '-а доба, рахунок ' +
        scoreNumber(heart.score!.total)
    );
    renderEndScreens(p, true, false);
    expect($('campaign-victory-text').textContent).toBe('Аватара Голосу знищено на 2-й добі — Розрив замовк, кампанію завершено.');
    expect($('btn-ng-plus').classList.contains('hidden')).toBe(false); // п33.2: після третьої перемоги — «Нова гра+»
    expect(($('btn-ng-plus') as HTMLButtonElement).disabled).toBe(false);
    expect($('btn-hold-city').classList.contains('hidden')).toBe(false); // п33.3: «Тримати місто» замість «Грати далі»
    expect(($('btn-hold-city') as HTMLButtonElement).disabled).toBe(false);
    expect($('btn-continue').classList.contains('hidden')).toBe(true);
    expect($('campaign-score').textContent).toBe(scoreNumber(p.campaign.third!.score!.total));
  });

  it('поразка в другій меті — печаті в причині, рахунок поточний, перша перемога — без рядка', () => {
    second();
    completeSeal(p, 'west', 'перемога');
    p.campaign.threat = 99;
    p.geo.log.push({ type: 'day', day: 2, minute: 1440 });
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    expect(defeatText(p)).toBe('Загроза Розриву досягла 100 на 1-й добі. Друга мета: печатей 1 з 4.');
    expect(endScore(p)).toEqual(campaignScore(p.geo, p.roster, p.econ));
    expect(firstVictoryText(p)).toBe('Брама Розриву — 1-а доба, рахунок ' + scoreNumber(p.campaign.score!.total));
  });
});

// п71.2 (Т.675, ADR-0335 п. 6): сцена екрана кінця — за перемогою, яку показує текст
describe('п71.2: сцени екранів кінця', () => {
  it('перша, друга, третя перемога, «Зрада», облога; поразка — своя сцена `defeat`', () => {
    const src = (id: string): string | null => $(id).querySelector('img')?.getAttribute('src') ?? null;
    p.research.completed.push('rift-anatomy', 'gate-bearing', 'gate-key');
    completeGate(p, 'перемога');
    const shown = (id: string): void => {
      expect(victorySceneId(p)).toBe(id);
      renderEndScreens(p, true, false);
      expect(src('campaign-victory-scene')).toBe(storySceneUrl(id));
    };
    shown('victory');
    expect(src('campaign-defeat-scene')).toBeNull(); // адресу ставить лише показаний екран
    const c = p.campaign;
    c.second = { victoryDay: 2 } as NonNullable<typeof c.second>;
    shown('victory-2');
    c.third = { victoryDay: 3 } as NonNullable<typeof c.third>;
    shown('victory-3');
    c.betrayal = { day: 3, victoryDay: 4, traitor: 'west' } as NonNullable<typeof c.betrayal>;
    shown('victory-4');
    c.siege = { day: 5, victoryDay: 9 } as NonNullable<typeof c.siege>;
    shown('victory-5');
    renderEndScreens(createParty(42), false, true);
    expect(sceneFileUrl('defeat')).not.toBeNull();
    expect(src('campaign-defeat-scene')).toBe(sceneFileUrl('defeat'));
    // п72.2 (ADR-0339 EARS 1): повторний рендер того самого екрана картини не перебудовує — поява не починається заново
    const lv = $('campaign-defeat-scene').firstElementChild;
    renderEndScreens(createParty(42), false, true);
    expect($('campaign-defeat-scene').firstElementChild).toBe(lv);
  });

  it('#1174: сцени немає, коли й з найнижчою екран довший за вікно; місце з’явилось — вона повертається', () => {
    p.research.completed.push('rift-anatomy', 'gate-bearing', 'gate-key');
    completeGate(p, 'перемога');
    const height = (id: string, content: number): void => {
      Object.defineProperty($(id), 'clientHeight', { configurable: true, value: 667 });
      Object.defineProperty($(id), 'scrollHeight', { configurable: true, value: content });
    };
    for (const [id, lost] of [
      ['campaign-victory', false],
      ['campaign-defeat', true],
    ] as const) {
      const scene = $(id + '-scene');
      scene.className = 'end-scene';
      const hidden = (content: number): boolean => {
        height(id, content);
        renderEndScreens(p, !lost, lost);
        return scene.classList.contains('no-room');
      };
      expect([hidden(667), hidden(668), hidden(667)], id).toEqual([false, true, false]);
    }
  });
});
