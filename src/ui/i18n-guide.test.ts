// @vitest-environment jsdom
// п55.5б (Т.543, ADR-0301): словник навчання, порад Куратора, «Наступного кроку» й віх сценаріїв — ті самі ключі й
// параметри в обох мовах; картки, поради, рядки «Наступного кроку» й віхи англійською — без кирилиці.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, type Entry } from './i18n';
import { GUIDE_UK } from './i18n/uk/guide';
import { GUIDE_EN } from './i18n/en/guide';
import { TUT_CARDS, TUT_KEYS } from './tutorial';
import { ADVISOR_TEXTS } from './advisor';
import { NEXT_STEP, nextStepPrefix, renderNextStep } from './next-step';
import { scenarioDialogHtml, scenarioShortText } from './screens';
import { SCENARIOS } from '../core/scenarios';

const CYR = /[Ѐ-ӿ]/;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const UK: Readonly<Record<string, Entry>> = GUIDE_UK;
const EN: Readonly<Record<string, Entry>> = GUIDE_EN;

afterEach(() => setLang('uk'));

describe('п55.5б: словник навчання й порад uk / en', () => {
  it('ті самі ключі; рядки непорожні, en — без кирилиці, ті самі {параметри}; без «"<>&»', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(UK).sort());
    for (const [k, v] of Object.entries(EN)) {
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(s, k).not.toMatch(/["<>&]/);
      }
      expect(params(forms(v).join(' ')), k).toEqual(params(forms(UK[k]).join(' ')));
    }
    for (const [k, v] of Object.entries(UK)) for (const s of forms(v)) expect(s, k).not.toMatch(/["<>&]/);
  });

  it('англійською: картки навчання й поради, «Наступний крок» і віхи сценаріїв — без кирилиці', () => {
    setLang('en');
    const all: string[] = [nextStepPrefix()];
    // п60.2 (ADR-0316): {fitIcon} — місце значка «Усе поле» в пораді «Масштаб» (tutorial.ts ставить svg)
    expect(TUT_CARDS['tut-zoom'].touch.split('{fitIcon}')).toHaveLength(2);
    for (const k of TUT_KEYS) all.push(TUT_CARDS[k].title, TUT_CARDS[k].touch.replace('{fitIcon}', ''), TUT_CARDS[k].mouse);
    all.push(...Object.values(ADVISOR_TEXTS));
    for (const v of Object.values(NEXT_STEP)) {
      const s = typeof v === 'string' ? v : (v as (a: never, b: number) => string)('Port' as never, 1.5);
      expect(s.startsWith('Next step: '), s).toBe(true);
      all.push(s);
    }
    for (const s of SCENARIOS) all.push(scenarioShortText(s));
    for (const s of all) {
      expect(s).not.toMatch(CYR);
      expect(s).not.toMatch(/[{}]/);
    }
    expect(scenarioDialogHtml()).not.toMatch(CYR); // назви, описи (title, aria-label) і стислі описи віх
    expect(NEXT_STEP.incident('Port', 2)).toBe('Next step: an incident in the ‘Port’ district — launch the mission (window 2 h)');
    expect(NEXT_STEP.landed(1.5)).toBe('Next step: a probe has landed — launch the mission (window 1.5 h)');
    expect(TUT_CARDS['tut-adv-lab'].title).toBe('Advice');
    expect(TUT_CARDS['tut-move'].mouse).toBe('Click a cell — path and AP cost; click again — move.');
  });

  it('англійською: рядок «Наступного кроку» ділиться на префікс і решту, як українською', () => {
    setLang('en');
    const b = document.createElement('button');
    renderNextStep(b, NEXT_STEP.time);
    expect(b.querySelector('.ns-prefix')?.textContent).toBe('Next step: ');
    expect(b.querySelector('.ns-rest')?.textContent).toBe('advance time — the sensor grid is scanning for probes');
  });
});
