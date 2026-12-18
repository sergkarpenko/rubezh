// @vitest-environment jsdom
// п62.2 (Т.607, ADR-0322): поле перехоплення — еталонний тест (сід + виборі → той самий журнал `intercept_round`, що до
// Фази 62; зелений на всіх кроках фази), стан поля з журналу, відкриття й закриття, клавіші, кадри мапи, детермінізм.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../../index.html?raw';
import fieldSrc from './air-field.ts?raw';
import { createGeoGame } from '../core/geo';
import { createIntercept, fighterInBattle, interceptRound, interceptTick, startIntercept, type InterceptChoice } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import { airFieldView, createAirField, type AirFieldDeps } from './air-field';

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

  it('клавіші 1–3 і 0 — дії поля; під іншим вікном не діють', () => {
    let blocked = true;
    const field = mount({ blocked: () => blocked });
    expect(btn('далека').disabled).toBe(true);
    field.onKey(key('3'));
    expect(party.intercept.round).toBe(0);
    blocked = false;
    field.render();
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

  it('нова партія — поле старої не тримає', () => {
    const field = mount();
    party = createParty(42);
    field.render();
    expect(field.isOpen()).toBe(false);
    expect($('air-field').classList.contains('hidden')).toBe(true);
  });
});

it('п62.2 (ADR-0322, критерій 8): модуль поля без Math.random, state.rng і годинника', () => {
  const src = fieldSrc.replace(/\/\/.*$/gm, '');
  expect(src).not.toMatch(/Math\.random|\.rng\b|Date\.now|performance\.now|new Date/);
});
