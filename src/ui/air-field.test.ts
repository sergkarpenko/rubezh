// @vitest-environment jsdom
// п62.2 (Т.607, ADR-0322): поле перехоплення — еталонний тест (сід + виборі → той самий журнал `intercept_round`, що до
// Фази 62; зелений на всіх кроках фази), стан поля з журналу, відкриття й закриття, клавіші, кадри мапи, детермінізм.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../../index.html?raw';
import fieldSrc from './air-field.ts?raw';
import fxSrc from './air-fx.ts?raw';
import voiceSrc from './air-voice.ts?raw';
import { createGeoGame } from '../core/geo';
import {
  addFighter,
  createIntercept,
  fighterInBattle,
  fighterMaxHp,
  interceptRound,
  interceptTick,
  startIntercept,
  type InterceptChoice,
} from '../core/intercept';
import type { Anim } from '../core/render-core';
import { createParty, type Party } from '../core/save';
import { airFieldView, createAirField, type AirFieldDeps } from './air-field';
import { endClasses } from './air-fx';
import { createSound } from './audio';

const fieldHtml = /<section class="hidden" id="air-field"[\s\S]*?<\/section>/.exec(html)![0];

// Партія в бою з «збирачем» u1 (HP 5): машина вже на клітинці зонда — бій з першого тіку, як у intercept.test.ts.
function battleParty(seed: number, downed = 0): Party {
  const p = createParty(42);
  p.intercept = createIntercept(seed);
  p.intercept.fighters[0].pilot.downed = downed;
  p.geo = createGeoGame({ seed: 1, spawnChance: 0 });
  p.geo.probes.push({
    id: 'u1',
    kind: 'збирач',
    detected: true,
    status: 'летить',
    landedTicksLeft: 8,
    pos: { x: 8, y: 4 },
    target: { x: 15, y: 7 },
  });
  startIntercept(p.intercept, p.geo, 'u1');
  p.intercept.fighters[0].pos = { x: 8, y: 4 };
  interceptTick(p.intercept, p.geo);
  return p;
}

const SEQ: readonly InterceptChoice[] = ['далека', 'середня', 'впритул', 'середня', 'впритул', 'впритул', 'впритул', 'впритул'];
type Row = [InterceptChoice, boolean, number, boolean, number]; // вибір, влучила машина, урон, влучив зонд, урон
// Еталон — журнал ядра до Фази 62 (`main` `59c45d6`): сід 7 — машину пошкоджено в 3-му раунді, сід 11 — зонд збито в 6-му
const GOLDEN: Record<number, Row[]> = {
  7: [
    ['далека', true, 1, true, 1],
    ['середня', false, 0, false, 0],
    ['впритул', true, 3, true, 3],
  ],
  11: [
    ['далека', false, 0, false, 0],
    ['середня', false, 0, false, 0],
    ['впритул', false, 0, true, 1],
    ['середня', false, 0, false, 0],
    ['впритул', true, 3, true, 2],
    ['впритул', true, 2, false, 0],
  ],
};
const rows = (p: Party): Row[] =>
  p.intercept.log.flatMap((e) =>
    e.type === 'intercept_round' ? [[e.choice, e.fighterHit, e.fighterDamage, e.probeHit, e.probeDamage] as Row] : []
  );

let party: Party;
function mount(over: Partial<AirFieldDeps> = {}) {
  document.body.innerHTML = fieldHtml;
  const deps: AirFieldDeps = {
    getParty: () => party,
    hiddenUnder: () => false,
    blocked: () => false,
    journal: vi.fn(),
    renderAll: () => field.render(),
    reducedMotion: () => true, // «менше руху» — без ефектів, кнопки одразу (ефекти — окремий блок нижче)
    ...over,
  };
  const field = createAirField(deps);
  field.render();
  return field;
}
const $ = (id: string) => document.getElementById(id)!;
const btn = (c: InterceptChoice) => document.querySelector<HTMLButtonElement>(`#air-actions button.intercept-range[data-choice="${c}"]`)!;
const key = (k: string) => new KeyboardEvent('keydown', { key: k, cancelable: true });

beforeEach(() => {
  party = battleParty(11);
});

describe('п62.2: еталон — поле кличе той самий interceptRound', () => {
  for (const seed of [7, 11]) {
    it(`сід ${seed}: ядро напряму і кнопки поля дають той самий журнал intercept_round, що до Фази 62`, () => {
      const core = battleParty(seed);
      for (const c of SEQ)
        if (fighterInBattle(core.intercept))
          interceptRound(core.intercept, core.geo, c, core.econ, core.campaign.preset, core.roster, core.campaign.regions);
      expect(rows(core)).toEqual(GOLDEN[seed]);
      party = battleParty(seed);
      mount();
      for (const c of SEQ) if (fighterInBattle(party.intercept)) btn(c).click();
      expect(rows(party)).toEqual(GOLDEN[seed]);
      expect(party.intercept.log).toEqual(core.intercept.log);
    });
  }
});

it('еталон зі званням ★★★ «Легенда» (пороги pilotOdds): кнопки поля — той самий журнал, що ядро', () => {
  const core = battleParty(11, 15);
  for (const c of SEQ)
    if (fighterInBattle(core.intercept))
      interceptRound(core.intercept, core.geo, c, core.econ, core.campaign.preset, core.roster, core.campaign.regions);
  expect(rows(core)).toEqual([
    ['далека', false, 0, false, 0],
    ['середня', false, 0, false, 0],
    ['впритул', false, 0, false, 0],
    ['середня', true, 3, false, 0],
    ['впритул', true, 4, false, 0],
  ]);
  party = battleParty(11, 15);
  mount();
  for (const c of SEQ) if (fighterInBattle(party.intercept)) btn(c).click();
  expect(party.intercept.log).toEqual(core.intercept.log);
});

describe('п62.2: стан поля з журналу', () => {
  it('до першого вибору — «далека», раунд 0; далі — вибір останнього раунду; відступ відстані не міняє', () => {
    expect(airFieldView(party, 1)).toMatchObject({ round: 0, range: 'далека', probeKind: 'збирач', probeHp: 5, probeMax: 5, result: null });
    interceptRound(party.intercept, party.geo, 'впритул');
    expect(airFieldView(party, 1)).toMatchObject({ round: 1, range: 'впритул' });
  });

  it('шанс на кнопці — з урахуванням звання пілота (★ «Пілот» на «далекій» — 35 %, не 25 %)', () => {
    party = battleParty(11, 3);
    mount();
    expect(btn('далека').textContent).toBe('Далека 35\u00A0%');
    expect(btn('середня').textContent).toBe('Середня 55\u00A0%');
    expect(btn('впритул').textContent).toBe('Впритул 80\u00A0%');
    expect(btn('відступ').textContent).toBe('Відступ');
  });

  it('результат за останньою подією бою: збито, відступ, пошкоджено, зник з радара', () => {
    for (const c of SEQ) if (fighterInBattle(party.intercept)) interceptRound(party.intercept, party.geo, c);
    expect(airFieldView(party, 1)?.result).toBe('shot');
    party = battleParty(7);
    for (const c of SEQ) if (fighterInBattle(party.intercept)) interceptRound(party.intercept, party.geo, c);
    expect(airFieldView(party, 1)?.result).toBe('damaged');
    party = battleParty(11);
    interceptRound(party.intercept, party.geo, 'відступ');
    expect(airFieldView(party, 1)?.result).toBe('retreat');
    party = battleParty(11);
    party.geo.probes = [];
    interceptRound(party.intercept, party.geo, 'далека');
    expect(airFieldView(party, 1)).toMatchObject({ result: 'lost', probeKind: null });
  });

  it('машина без бою — поля немає', () => {
    expect(airFieldView(createParty(42), 1)).toBeNull();
  });
});

describe('п62.2: вікно поля', () => {
  it('відкривається само в бою: шкала на «далекій», чотири дії, «На мапу» сховано', () => {
    mount();
    expect($('air-field').classList.contains('hidden')).toBe(false);
    expect($('air-title').textContent).toBe('Повітряний бій · збирач №1');
    expect($('air-round').textContent).toBe('раунд 0');
    expect($('air-scale').querySelector('.on')?.textContent).toBe('далека');
    expect(document.querySelectorAll('#air-actions button')).toHaveLength(4);
    expect($('air-done').classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(btn('далека'));
  });

  it('п62.3: машина й зонд — кадри аркушів, HP смугами з бронеплитами, модулі, бюст і тло кодом', () => {
    const f = party.intercept.fighters[0];
    f.armorPlates = true;
    f.gunModule = true;
    f.hp = 6;
    mount();
    expect($('air-ship').classList.contains('hurt')).toBe(false);
    expect($('air-ship').style.backgroundImage).toContain('fighter-cards');
    expect($('air-probe-pic').dataset.cell).toBe('1'); // збирач — друга клітинка geo-icons
    const segs = $('air-fighter-hp').querySelectorAll('.air-hp s');
    expect(segs).toHaveLength(6);
    expect($('air-fighter-hp').querySelectorAll('.air-hp s.pl')).toHaveLength(2); // поділки понад базові 4 HP
    expect($('air-fighter-hp').textContent).toBe('HP 6/6');
    expect($('air-probe-hp').querySelectorAll('.air-hp s.on')).toHaveLength(5);
    expect($('air-mods').querySelectorAll('[role="img"]')).toHaveLength(2);
    expect($('air-bust').querySelector('.fc-bust')).not.toBeNull();
    const sky = $('air-sky').innerHTML;
    expect(sky).toContain('<svg');
    f.hp = 3;
    btn('середня').click(); // новий раунд — мерехтіння інше, машина пошкоджена
    expect($('air-ship').classList.contains('hurt')).toBe(true);
    expect($('air-sky').innerHTML).not.toBe(sky);
  });

  it('#1121: машина зі щоглою чи форсажем — кадр з fighter-systems (рядок модуля), значок модуля лишається', () => {
    const f = party.intercept.fighters[0];
    f.system = 'afterburner';
    mount();
    const ship = $('air-ship');
    expect(ship.style.backgroundImage).toContain('fighter-systems');
    expect(ship.classList.contains('sys-afterburner')).toBe(true);
    expect(ship.classList.contains('sys-mast')).toBe(false);
    expect($('air-mods').querySelectorAll('[role="img"]')).toHaveLength(1);
    f.hp = 1; // пошкоджена з модулем — стовпчик «пошкоджений» того самого рядка
    btn('середня').click();
    expect(ship.classList.contains('hurt')).toBe(true);
    expect(ship.classList.contains('sys-afterburner')).toBe(true);
    f.hp = fighterMaxHp(f);
    f.system = 'mast';
    btn('середня').click(); // новий раунд — перемальовано
    expect(ship.classList.contains('sys-mast')).toBe(true);
    expect(ship.classList.contains('sys-afterburner')).toBe(false);
    f.system = undefined;
    btn('середня').click();
    expect(ship.style.backgroundImage).toContain('fighter-cards');
    expect(ship.className).not.toMatch(/sys-/);
  });

  it('поки бій іде, «На мапу» не закриває; після кінця — рядок результату, і «На мапу» закриває поле', () => {
    const renderAll = vi.fn();
    const field = mount({ renderAll: () => (renderAll(), field.render()) });
    $('btn-air-close').click();
    expect(field.isOpen()).toBe(true);
    btn('відступ').click();
    expect(fighterInBattle(party.intercept)).toBeNull();
    expect(field.isOpen()).toBe(true);
    expect($('air-result').textContent).toBe('Відступ — зонд летить далі');
    expect($('air-done').classList.contains('hidden')).toBe(false);
    expect($('air-actions').classList.contains('hidden')).toBe(true);
    $('btn-air-close').click();
    expect(field.isOpen()).toBe(false);
    expect($('air-field').classList.contains('hidden')).toBe(true);
    expect(renderAll).toHaveBeenCalledTimes(2);
  });

  it('клавіші 1–3 і 0 — дії поля; під іншим вікном не діють, після його закриття — діють і без перемальовки', () => {
    let blocked = true;
    const field = mount({ blocked: () => blocked });
    field.onKey(key('3'));
    btn('впритул').click();
    expect(party.intercept.round).toBe(0);
    blocked = false; // вікно закрилось без renderAll (аудит PR #1046: «Збереження» після завантаження)
    field.onKey(new KeyboardEvent('keydown', { key: '3', repeat: true }));
    expect(party.intercept.round).toBe(0); // автоповтор затиснутої клавіші — не раунд
    field.onKey(key('3'));
    expect(party.intercept.round).toBe(1);
    expect(airFieldView(party, 1)?.range).toBe('впритул');
    field.onKey(key('0'));
    expect(airFieldView(party, 1)?.result).toBe('retreat');
  });

  it('під боєм загону поле сховане, але тримає бій', () => {
    let under = true;
    const field = mount({ hiddenUnder: () => under });
    expect($('air-field').classList.contains('hidden')).toBe(true);
    expect(field.isOpen()).toBe(true);
    under = false;
    field.render();
    expect($('air-field').classList.contains('hidden')).toBe(false);
  });

  it('кадри мапи бою: трасери й збиття — лише на полі, політ до ангара — після «На мапу»', () => {
    const field = mount();
    for (const c of SEQ) if (fighterInBattle(party.intercept)) btn(c).click();
    const at = (type: string) => party.geo.log.find((e) => e.type === type)!;
    expect(field.hold(at('intercept_round'))).toBe('drop');
    expect(field.hold(at('probe_shot_down'))).toBe('drop');
    expect(field.hold(at('fighter_returned'))).toBe('defer');
    expect(field.hold(at('intercept_engage'))).toBeNull();
    $('btn-air-close').click();
    expect(field.hold(at('fighter_returned'))).toBeNull();
  });

  it('відкладені кадри — після «На мапу», раз; нова партія — поле й кадри старої не тримає', () => {
    const field = mount();
    const fly = { kind: 'gtrail' } as unknown as Anim;
    field.park([fly]);
    expect(field.release()).toEqual([]);
    btn('відступ').click();
    $('btn-air-close').click();
    expect(field.release()).toEqual([fly]);
    expect(field.release()).toEqual([]);
    party = battleParty(7);
    field.render();
    field.park([fly]);
    party = createParty(42);
    field.render();
    expect(field.isOpen()).toBe(false);
    expect(field.release()).toEqual([]);
    expect($('air-field').classList.contains('hidden')).toBe(true);
  });

  it('повторний бій тієї ж машини — з «раунд 0 · далека», без результату першого', () => {
    interceptRound(party.intercept, party.geo, 'далека');
    interceptRound(party.intercept, party.geo, 'відступ');
    startIntercept(party.intercept, party.geo, 'u1');
    party.intercept.fighters[0].pos = { ...party.geo.probes[0].pos };
    interceptTick(party.intercept, party.geo);
    expect(airFieldView(party, 1)).toMatchObject({ round: 0, range: 'далека', result: null });
  });

  it('дві машини: журнал без тегу до другої машини не плутає бій другої', () => {
    interceptRound(party.intercept, party.geo, 'відступ'); // бій №1 без тегу (одна машина)
    const two = addFighter(party.intercept, party.geo, 'east');
    startIntercept(party.intercept, party.geo, 'u1', 2);
    two.pos = { ...party.geo.probes[0].pos };
    interceptTick(party.intercept, party.geo); // з двох машин події з тегом `fighter`
    expect(airFieldView(party, 2)).toMatchObject({ fighterId: 2, round: 0, range: 'далека', result: null, probeId: 'u1' });
  });
});

describe('п62.4: ефекти раунду', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const motion = () => mount({ reducedMotion: () => false });
  const pops = (unit: string) => [...document.querySelectorAll(`#air-stage .${unit} .air-pop`)].map((n) => n.textContent);

  it('раунд: трасери обох сторін, «−N» / «промах» над ціллю, рядок для читалки; кнопки вимкнені, поки йде ефект', () => {
    party = battleParty(7);
    const field = motion();
    btn('далека').focus();
    btn('далека').click(); // сід 7, 1-й раунд: обидві сторони влучили на 1
    expect(document.querySelectorAll('#air-fx .air-bolt')).toHaveLength(2);
    expect(pops('air-it')).toEqual(['\u22121']);
    expect(pops('air-me')).toEqual(['\u22121']);
    expect(document.querySelectorAll('#air-stage .air-flash')).toHaveLength(2);
    expect($('air-say').textContent).toBe('Раунд 1, далека. Машина: влучання −1; зонд: влучання −1');
    expect(btn('далека').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(btn('далека')); // аудит PR #1052: фокус лишається у вікні під час ефекту
    btn('середня').click();
    field.onKey(key('2'));
    expect(party.intercept.round).toBe(1); // клік і клавіша під час ефекту — не раунд
    vi.advanceTimersByTime(1100);
    expect(btn('далека').getAttribute('aria-disabled')).toBe('false');
    expect(document.activeElement).toBe(btn('далека')); // фокус — на щойно обрану дію
    btn('середня').click(); // 2-й раунд: обидві — промах; ефекти попереднього прибрано
    expect([...pops('air-it'), ...pops('air-me')]).toEqual(['промах', 'промах']);
    expect(document.querySelectorAll('#air-stage .air-flash')).toHaveLength(0);
    expect($('air-say').textContent).toBe('Раунд 2, середня. Машина: промах; зонд: промах');
  });

  it('збиття: вибух і падіння зонда, рядок результату й «На мапу» — після ефекту', () => {
    motion();
    for (const c of SEQ) {
      if (!fighterInBattle(party.intercept)) break;
      btn(c).click();
      vi.advanceTimersByTime(1100);
    }
    expect(document.querySelector('#air-stage .air-it .air-boom')).not.toBeNull();
    expect($('air-stage').classList.contains('end-down')).toBe(true);
    expect($('air-result').textContent).toBe('Зонд №1 збито');
    expect(document.activeElement).toBe($('btn-air-close'));
  });

  it('відступ: машина й зонд відходять, «На мапу» вимкнено 0,6 с; повторний бій — без класів кінця', () => {
    const field = motion();
    btn('відступ').click();
    expect($('air-say').textContent).toBe('Раунд 1: відступ');
    expect($('air-stage').className).toContain('end-leave');
    expect($('air-stage').className).toContain('end-gone');
    expect($('air-done').classList.contains('hidden')).toBe(true);
    $('btn-air-close').click();
    expect(field.isOpen()).toBe(true);
    vi.advanceTimersByTime(600);
    expect($('air-result').textContent).toBe('Відступ — зонд летить далі');
    $('btn-air-close').click();
    expect(field.isOpen()).toBe(false);
    startIntercept(party.intercept, party.geo, 'u1');
    party.intercept.fighters[0].pos = { ...party.geo.probes[0].pos };
    interceptTick(party.intercept, party.geo);
    field.render();
    expect($('air-stage').className).not.toMatch(/end-/);
    expect(document.querySelectorAll('#air-stage .air-fxn')).toHaveLength(0);
  });

  it('дим — з HP ≤ половини (і з бронеплитами); «менше руху» — кінцевий кадр з числами, кнопки одразу', () => {
    const f = party.intercept.fighters[0];
    f.hp = 3;
    mount();
    expect($('air-ship').classList.contains('smoke')).toBe(false); // 3 з 4 — більше половини
    f.armorPlates = true; // 3 з 6 — половина
    mount();
    expect($('air-ship').classList.contains('smoke')).toBe(true);
    f.armorPlates = false;
    f.hp = 2;
    mount();
    expect($('air-ship').classList.contains('smoke')).toBe(true);
    btn('далека').click(); // сід 11: обидві — промах, бій іде
    expect(document.querySelectorAll('#air-stage .air-pop')).toHaveLength(2);
    expect(btn('далека').disabled).toBe(false);
  });

  it('ефекти не міняють результату: журнал з ефектами — той самий, що ядро (сід 7)', () => {
    party = battleParty(7);
    motion();
    for (const c of SEQ) {
      if (!fighterInBattle(party.intercept)) break;
      btn(c).click();
      vi.advanceTimersByTime(1100);
    }
    expect(rows(party)).toEqual(GOLDEN[7]);
    expect($('air-stage').className).toContain('end-leave'); // пошкоджено — машина й зонд відходять
    expect($('air-stage').className).toContain('end-gone');
  });

  it('кінцеві класи: збито — падіння; відступ, пошкодження, зник з радара — машина й зонд відходять', () => {
    expect(endClasses('shot')).toEqual(['end-down']);
    for (const end of ['retreat', 'damaged', 'lost'] as const) expect(endClasses(end)).toEqual(['end-leave', 'end-gone']);
    expect(endClasses(null)).toEqual([]);
  });

  it('поле знову показано з-під бою загону — числа раунду лишаються, рух не повторюється', () => {
    let under = false;
    const field = mount({ reducedMotion: () => false, hiddenUnder: () => under });
    btn('далека').click();
    vi.advanceTimersByTime(1100);
    under = true;
    field.render();
    under = false;
    field.render();
    expect(document.querySelectorAll('#air-stage .air-pop')).toHaveLength(2);
    expect($('air-stage').classList.contains('air-still')).toBe(true);
    expect(btn('середня').getAttribute('aria-disabled')).toBe('false');
    btn('середня').click();
    expect($('air-stage').classList.contains('air-still')).toBe(false);
  });

  it('рішення власника «Прибери»: у стрічці погоні немає чипів «Раунд» і «Зонд»', () => {
    expect(html).not.toMatch(/ictx-round|ictx-probe/);
  });
});

describe('п62.5: звук і репліка пілота', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const bark = () => $('air-bark');
  const voiced = (over: Partial<AirFieldDeps> = {}) => {
    const sounds: string[] = [];
    const field = mount({ reducedMotion: () => false, sound: (n) => sounds.push(n), barks: () => true, ...over });
    return { field, sounds };
  };

  it('раунд: звуки — у мить ефекту, рівно одна репліка пілота ≈ 1,5 с; повтор поля — без звуку й репліки', () => {
    party = battleParty(7);
    let under = false;
    const { field, sounds } = voiced({ hiddenUnder: () => under });
    expect(sounds).toEqual([]);
    expect(bark().classList.contains('hidden')).toBe(true); // до першого раунду пілот мовчить
    btn('далека').click(); // сід 7, 1-й раунд: обидві сторони влучили — «поранений» важливіший за «влучив»
    expect(sounds).toEqual(['shot-auto']);
    expect(bark().classList.contains('hidden')).toBe(false);
    expect(bark().classList.contains('bark-in')).toBe(true);
    expect(bark().textContent).toMatch(/^(Мене зачепило!|Обшивка тріщить!|Тримаюся, тягну далі\.)$/);
    vi.advanceTimersByTime(300);
    expect(sounds).toEqual(['shot-auto', 'hit']);
    vi.advanceTimersByTime(300);
    expect(sounds).toEqual(['shot-auto', 'hit', 'hit']);
    vi.advanceTimersByTime(900);
    expect(bark().classList.contains('hidden')).toBe(true);
    under = true;
    field.render();
    under = false;
    field.render(); // поле знову показано — раунд той самий: ні звуку, ні хмарки
    expect(sounds).toHaveLength(3);
    expect(bark().classList.contains('hidden')).toBe(true);
    btn('середня').click(); // 2-й раунд: обидві — промах
    expect(sounds).toEqual(['shot-auto', 'hit', 'hit', 'shot-auto']);
    expect(bark().textContent).toMatch(/^(Мимо, заходжу ще\.|Вертлявий, гад\.|Не спіймав…)$/);
  });

  it('та сама партія тими самими виборами — ті самі репліки', () => {
    const play = () => {
      party = battleParty(11);
      voiced();
      const lines: string[] = [];
      for (const c of SEQ) {
        if (!fighterInBattle(party.intercept)) break;
        btn(c).click();
        lines.push(bark().textContent ?? '');
        vi.advanceTimersByTime(1500);
      }
      return lines;
    };
    const first = play();
    expect(first).toHaveLength(6);
    expect(first[5]).toMatch(/^(Зонд падає!|Мінус один над містом\.|Чисте небо\.)$/); // збив — понад усе
    expect(play()).toEqual(first);
  });

  it('збиття — barrel з вибухом; відступ — launch і своя репліка', () => {
    const { sounds } = voiced();
    for (const c of SEQ) {
      if (!fighterInBattle(party.intercept)) break;
      btn(c).click();
      vi.advanceTimersByTime(1500);
    }
    expect(sounds.slice(-3)).toEqual(['shot-auto', 'hit', 'barrel']);
    party = battleParty(7);
    const r = voiced();
    btn('відступ').click();
    expect(r.sounds).toEqual(['launch']);
    expect(bark().textContent).toMatch(/^(Виходжу з бою\.|Розриваю контакт\.|Іду на базу\.)$/);
  });

  it('«Репліки» вимкнено — хмарки немає, звук є; без «Звуку» поле нічого не грає (Sound.play мовчить сам)', () => {
    const { sounds } = voiced({ barks: () => false });
    btn('далека').click();
    expect(sounds).toEqual(['shot-auto']);
    expect(bark().classList.contains('hidden')).toBe(true);
  });

  it('«менше руху» — звуки одразу, хмарка без анімації появи', () => {
    party = battleParty(7);
    const { sounds } = voiced({ reducedMotion: () => true });
    btn('далека').click();
    expect(sounds).toEqual(['shot-auto', 'hit']); // два влучання в одну мить — один hit
    expect(bark().classList.contains('hidden')).toBe(false);
    expect(bark().classList.contains('bark-in')).toBe(false);
  });

  it('поле показано знову з-під бою загону — відкладені звуки раунду скасовано', () => {
    party = battleParty(7);
    let under = false;
    const { field, sounds } = voiced({ hiddenUnder: () => under });
    btn('далека').click();
    vi.advanceTimersByTime(100);
    under = true;
    field.render();
    under = false;
    field.render();
    vi.advanceTimersByTime(1500);
    expect(sounds).toEqual(['shot-auto']);
    expect(bark().classList.contains('hidden')).toBe(true);
  });

  it('«Звук» вимкнено — поле через Sound.play нічого не грає (критерій 5)', () => {
    party = battleParty(7);
    const makeContext = vi.fn(() => null);
    const snd = createSound({ makeContext, store: { read: () => '0', write: () => {} } });
    voiced({ sound: (n) => snd.play(n) });
    btn('далека').click();
    vi.advanceTimersByTime(1500);
    expect(makeContext).not.toHaveBeenCalled();
  });

  it('нова партія — хмарка й звуки, що ще не прозвучали, зникають', () => {
    party = battleParty(7);
    const { field, sounds } = voiced();
    btn('далека').click();
    party = battleParty(11);
    field.render();
    vi.advanceTimersByTime(1500);
    expect(sounds).toEqual(['shot-auto']);
    expect(bark().classList.contains('hidden')).toBe(true);
  });
});

it('п62.2 (ADR-0322, критерій 8): модулі поля й ефектів без Math.random, state.rng і годинника', () => {
  for (const file of [fieldSrc, fxSrc, voiceSrc]) {
    const src = file.replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/Math\.random|\.rng\b|Date\.now|performance\.now|new Date/);
  }
});

// п69.3 (Т.662, ADR-0332): ланка на полі — ведучий з позначкою, ведений стислою карткою; після виходу ведучого — ведений
describe('п69.3: ланка на полі перехоплення', () => {
  function wingParty(seed: number, leadHp?: number): Party {
    const p = createParty(42);
    p.intercept = createIntercept(seed);
    addFighter(p.intercept, p.geo, 'north');
    p.geo = createGeoGame({ seed: 1, spawnChance: 0 });
    p.geo.probes.push({
      id: 'u1',
      kind: 'збирач',
      detected: true,
      status: 'летить',
      landedTicksLeft: 8,
      pos: { x: 8, y: 4 },
      target: { x: 15, y: 7 },
    });
    startIntercept(p.intercept, p.geo, 'u1', 1, { wing: true });
    for (const f of p.intercept.fighters) f.pos = { x: 8, y: 4 };
    interceptTick(p.intercept, p.geo);
    if (leadHp !== undefined) p.intercept.fighters[0].hp = leadHp;
    return p;
  }
  // сід, у якому ведучий з 1 HP виходить раніше, ніж зонд збито (раунди «далека»)
  function leadOutParty(): Party {
    for (let seed = 1; seed < 200; seed++) {
      const p = wingParty(seed, 1);
      interceptRound(p.intercept, p.geo, 'далека');
      if (p.intercept.log.some((e) => e.type === 'wing_lead_out')) return p;
    }
    throw new Error('немає сіду з виходом ведучого');
  }

  it('до першого раунду: ведучий з позначкою, ведений — стисла картка з HP і позначкою «ведений»', () => {
    party = wingParty(7);
    const v = airFieldView(party, 1)!;
    expect(v).toMatchObject({ fighterId: 1, leadId: 1, role: 'lead', wing: { id: 2, hp: 4, max: 4 } });
    mount();
    expect($('air-wing').classList.contains('hidden')).toBe(false);
    expect($('air-stage').classList.contains('air-pair')).toBe(true);
    expect($('air-pilot').textContent).toMatch(/^ведучий «/);
    expect($('air-wing-pilot').textContent).toMatch(/^ведений «/);
    expect($('air-wing-hp').textContent).toContain('HP 4/4');
    expect($('air-wing-bust').querySelector('.fc-bust')).not.toBeNull();
    expect($('air-wing').contains($('air-bark'))).toBe(true); // хмарка — біля веденого
  });

  it('без ланки — блоку веденого немає, хмарка під карткою машини', () => {
    mount();
    expect($('air-wing').classList.contains('hidden')).toBe(true);
    expect($('air-stage').classList.contains('air-pair')).toBe(false);
    expect($('air-wing').contains($('air-bark'))).toBe(false);
    expect(airFieldView(party, 1)).toMatchObject({ role: null, wing: null });
  });

  it('раунд ланки: трасер і число веденого, рядок читалки з веденим; ефекти не міняють результату', () => {
    vi.useFakeTimers();
    try {
      party = wingParty(7);
      const core = wingParty(7);
      mount({ reducedMotion: () => false });
      btn('далека').click();
      interceptRound(core.intercept, core.geo, 'далека');
      expect(party.intercept.log).toEqual(core.intercept.log);
      const e = party.intercept.log.filter((x) => x.type === 'intercept_round').at(-1)!;
      expect(e.type === 'intercept_round' && e.wingHit !== undefined).toBe(true);
      expect(document.querySelectorAll('#air-fx .air-bolt.wing')).toHaveLength(1);
      expect($('air-say').textContent).toMatch(/^Раунд 1, далека\. Машина: .*; ведений: .*; зонд: /);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ведучий вийшов: поле лишається відкритим, далі на полі — ведений без пари; кадри обох машин — поля', () => {
    party = leadOutParty();
    const field = mount();
    expect($('air-field').classList.contains('hidden')).toBe(false);
    // раунд виходу ще показує пару (ведучий з 0 HP)
    expect(airFieldView(party, 2)).toMatchObject({ fighterId: 1, role: 'lead', fighterHp: 0, wing: { id: 2 } });
    expect(fighterInBattle(party.intercept)!.id).toBe(2);
    btn('далека').click();
    const v = airFieldView(party, 2)!;
    expect(v).toMatchObject({ fighterId: 2, leadId: 1, role: 'wingman', wing: null });
    expect($('air-pilot').textContent).toMatch(/^ведений «/);
    expect($('air-wing').classList.contains('hidden')).toBe(true);
    expect(field.hold({ type: 'fighter_returned', minute: 0, fighter: 1 } as never)).toBe('defer');
    expect(field.hold({ type: 'intercept_round', fighter: 2 } as never)).toBe('drop');
    expect(field.hold({ type: 'intercept_round', fighter: 3 } as never)).toBeNull();
  });
});
