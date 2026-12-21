// п59.3 (Т.582, ADR-0314 п. 1, 8, 19): рядок пілота «Ангара» — звання, зірки, «збито N / M», смуга, бюст за позивним.
import { describe, expect, it } from 'vitest';
import { CALLSIGNS, PILOT_CALLSIGN_POOL } from '../core/career';
import { pilotFace, pilotLine, pilotProgress, pilotRankText, pilotStarsText } from './pilot';

describe('п59.3: пілот у картці «Ангара»', () => {
  it('звання за порогами 3 / 8 / 15 і зірки', () => {
    expect([0, 1, 2, 3].map(pilotRankText)).toEqual(['Курсант', 'Пілот', 'Ас', 'Легенда']);
    expect([0, 1, 2, 3].map(pilotStarsText)).toEqual(['☆☆☆', '★☆☆', '★★☆', '★★★']);
    expect(pilotLine(0)).toBe('Курсант · збито 0 / 3');
    expect(pilotLine(3)).toBe('Пілот · збито 3 / 8');
    expect(pilotLine(14)).toBe('Ас · збито 14 / 15');
    expect(pilotLine(15)).toBe('Легенда · збито 15');
    expect(pilotLine(7, 9)).toBe('Ас · збито 7 / 15'); // п68.2: звання й поріг — з досвіду (наставництво)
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
