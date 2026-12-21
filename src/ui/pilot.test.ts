// п59.3 (Т.582, ADR-0314 п. 1, 8, 19): рядок пілота «Ангара» — звання, зірки, «збито N / M», смуга, бюст за позивним.
import { describe, expect, it } from 'vitest';
import { CALLSIGNS, PILOT_CALLSIGN_POOL } from '../core/career';
import type { Fighter } from '../core/intercept';
import {
  fighterBaseHp,
  pilotFace,
  pilotHtml,
  pilotLine,
  pilotProgress,
  pilotRankText,
  pilotStarsText,
  skillChipsHtml,
  skillEffectText,
  skillIconHtml,
  skillText,
} from './pilot';

describe('п59.3: пілот у картці «Ангара»', () => {
  it('звання за порогами 3 / 8 / 15 і зірки', () => {
    expect([0, 1, 2, 3].map(pilotRankText)).toEqual(['Курсант', 'Пілот', 'Ас', 'Легенда']);
    expect([0, 1, 2, 3].map(pilotStarsText)).toEqual(['☆☆☆', '★☆☆', '★★☆', '★★★']);
    expect(pilotLine(0)).toBe('Курсант · збито 0 / 3');
    expect(pilotLine(3)).toBe('Пілот · збито 3 / 8');
    expect(pilotLine(14)).toBe('Ас · збито 14 / 15');
    expect(pilotLine(15)).toBe('Легенда · збито 15');
    expect(pilotLine(7, 9)).toBe('Ас · збито 7 +2 / 15'); // п68.2: звання й поріг — з досвіду; п68.3: «+K» наставництва
    expect(pilotLine(14, 17)).toBe('Легенда · збито 14 +3');
  });

  it('смуга — шлях від порогу звання до наступного; «Легенда» — повна', () => {
    expect(pilotProgress(0)).toBe(0);
    expect(pilotProgress(5)).toBeCloseTo(0.4);
    expect(pilotProgress(8)).toBe(0);
    expect(pilotProgress(20)).toBe(1);
  });

  it('бюст — номер позивного в хвості пулу (0..5); позивний бійця — без бюста пілота', () => {
    const pool = CALLSIGNS.slice(-PILOT_CALLSIGN_POOL);
    expect(pool.map(pilotFace)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(pilotFace(CALLSIGNS[0])).toBeNull();
  });
});

describe('п68.3: навички пілота в картці «Ангара» (ADR-0331)', () => {
  const fighter = (pilot: Fighter['pilot'], armorPlates = false): Fighter =>
    ({ id: 1, region: 'north', status: 'на базі', hp: 4, armorPlates, pilot }) as unknown as Fighter;

  it("назви й дії п'яти навичок; значок — декоративний чи з назвою", () => {
    const all = ['accuracy', 'evasion', 'toughness', 'strike', 'quickRepair'] as const;
    expect(all.map(skillText)).toEqual(['Влучність', 'Ухил', 'Живучість', 'Удар', 'Швидкий ремонт']);
    expect(all.map(skillEffectText)).toEqual(['влучання +10 %', 'зонд влучає −10 %', '+1 HP машини', '+1 урону', 'ремонт 4 год замість 8']);
    expect(skillIconHtml('evasion', 20, true)).toContain('aria-hidden="true"');
    expect(skillIconHtml('evasion', 20, false)).toContain('aria-label="Ухил"');
  });

  it('чипи — лише обрані навички; без вибору — порожньо', () => {
    expect(skillChipsHtml(fighter({ callsign: 'x', downed: 9 }))).toBe('');
    const html = skillChipsHtml(fighter({ callsign: 'x', downed: 9, skills: ['evasion', 'toughness'] }));
    expect(html.match(/class="fc-skill"/g)).toHaveLength(2);
    expect(html).toContain('Ухил');
    expect(html).toContain('Живучість');
  });

  it('позначка наставництва — «★★ поруч: досвід ×2» лише з mentor', () => {
    const f = fighter({ callsign: 'x', downed: 1 });
    expect(pilotHtml(f)).not.toContain('fc-mentor');
    expect(pilotHtml(f, true)).toContain('★★ поруч: досвід ×2');
  });

  it('базове HP — 4, з «Живучістю» 5; плити не входять', () => {
    expect(fighterBaseHp(fighter({ callsign: 'x', downed: 9 }, true))).toBe(4);
    expect(fighterBaseHp(fighter({ callsign: 'x', downed: 9, skills: ['evasion', 'toughness'] }, true))).toBe(5);
  });
});
