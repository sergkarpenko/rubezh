// @vitest-environment jsdom
// п71.3 (Т.676, ADR-0335 п. 8): малюнки вікна підвищення — клітинки аркуша assets/career-icons.png.
import { describe, expect, it } from 'vitest';
import report from '../../scripts/assets/p71-t676-report.json';
import { CAREER_TREE } from '../core/career';
import { CAREER_PIC_IDS, careerPicHtml } from './career-pic';

describe('п71.3: малюнки вікна підвищення', () => {
  it('своя клітинка в кожної ролі, спеціалізації й навички; малюнок схований від диктора', () => {
    const roles = Object.keys(CAREER_TREE.sergeant);
    const all = [...roles, ...Object.values(CAREER_TREE.sergeant).flat(), ...CAREER_TREE.veteran];
    expect([...CAREER_PIC_IDS].sort()).toEqual(all.sort());
    expect([...CAREER_PIC_IDS], 'порядок клітинок аркуша — зі звіту конвертера').toEqual(Object.keys(report.career));
    const pos = CAREER_PIC_IDS.map((id, i) => {
      const d = document.createElement('div');
      d.innerHTML = careerPicHtml(id);
      const box = d.firstElementChild as HTMLElement;
      expect(box.dataset.career).toBe(id);
      expect(box.getAttribute('aria-hidden')).toBe('true');
      const s = box.querySelector('i')!.style;
      expect(s.backgroundSize).toBe('1100% 100%');
      expect(parseFloat(s.backgroundPosition)).toBeCloseTo(i * 10); // 11 клітинок: крок 100 % / 10
      return s.backgroundPosition;
    });
    expect(new Set(pos).size).toBe(11);
  });
});
