// @vitest-environment jsdom
// ADR-0358 п. 4, 14 (EARS 6, 7): хто найкращий у бою і що показує його блок.
import { afterEach, describe, expect, it } from 'vitest';
import { newCareer } from '../core/career';
import { fighterLook } from '../core/render-core';
import { setLang } from './i18n';
import { bigPortraitUrl, portraitKey, portraitCell, watchBigPortrait } from './portrait';
import { bestFighter, bestHtml, type BattleFighter } from './result-best';
import { PROMO_FACE } from './roles';

const fighter = (id: string, over: Partial<BattleFighter> = {}): BattleFighter => ({
  id,
  name: 'Іван',
  career: newCareer(0),
  kills: 0,
  ticks: null,
  dead: false,
  title: 'рядок',
  ...over,
});
const show = (f: BattleFighter): HTMLElement => {
  document.body.innerHTML = bestHtml(f);
  return document.body.firstElementChild as HTMLElement;
};
afterEach(() => setLang('uk'));

describe('bestFighter', () => {
  it('найбільше вбивств; рівність — перший у порядку висадки; і загиблий', () => {
    const of = (...kills: number[]): string | undefined => bestFighter(kills.map((n, i) => fighter('s' + (i + 1), { kills: n })))?.id;
    expect([of(1, 3, 2), of(0, 2, 2), of(1, 1), of(0, 0, 1)]).toEqual(['s2', 's2', 's1', 's3']);
    expect(bestFighter([fighter('s1', { kills: 1 }), fighter('s2', { kills: 2, dead: true })])?.id).toBe('s2');
  });

  it('ніхто нікого не вбив — немає', () => {
    expect(bestFighter([fighter('s1'), fighter('s2')])).toBeNull();
    expect(bestFighter([])).toBeNull();
  });
});

describe('bestHtml', () => {
  it("портрет, ім'я й позивний, звання, «⚔ N», «★» з підказкою; колір бійця", () => {
    const c = { ...newCareer(0), xp: 5, role: 'sniper' as const };
    const box = show(fighter('s10', { kills: 3, career: c }));
    expect(box.className).toBe('rbest');
    expect(box.title).toBe('рядок');
    expect(box.style.getPropertyValue('--fc')).toBe(fighterLook('s10').color);
    expect(box.querySelector('.bp > img')!.getAttribute('src')).toBe(bigPortraitUrl('s10'));
    expect(box.querySelector('.rbest-name')!.textContent).toBe('Іван «' + c.callsign + '»');
    expect(box.querySelector('.rbest-rank')!.textContent).toBe(' Сержант ◎ снайпер');
    expect(box.querySelector('.rbest-kills')!.textContent).toBe('⚔ 3');
    const star = box.querySelector<HTMLElement>('.rbest-star')!;
    expect([star.textContent, star.title, star.getAttribute('aria-label')]).toEqual(['★', 'Найкращий у бою', 'Найкращий у бою']);
  });

  it('поранений — «✚ N т»; загиблий — свій клас, без тіків', () => {
    const hurt = show(fighter('s1', { kills: 1, ticks: 16 }));
    expect(hurt.className).toBe('rbest rbest-hurt');
    expect(hurt.querySelector('.rbest-kills')!.textContent).toBe('⚔ 1 ✚ 16 т');
    const dead = show(fighter('s1', { kills: 1, dead: true }));
    expect(dead.className).toBe('rbest rbest-dead');
    expect(dead.querySelector('.rbest-heal')).toBeNull();
  });

  it('англійською й німецькою', () => {
    setLang('en');
    expect(show(fighter('s1', { kills: 1 })).querySelector<HTMLElement>('.rbest-star')!.title).toBe('Best in battle');
    setLang('de');
    expect(show(fighter('s1', { kills: 1 })).querySelector<HTMLElement>('.rbest-star')!.title).toBe('Bester im Gefecht');
  });

  it('EARS 13: файл портрета не завантажився — малий бюст того самого бійця, 96 px', () => {
    const box = show(fighter('s12', { kills: 1 }));
    watchBigPortrait(document.body, 's12', PROMO_FACE);
    box.querySelector('.bp > img')!.dispatchEvent(new Event('error'));
    const pt = box.querySelector<HTMLElement>('.bp > .pt')!;
    expect([pt.dataset.portrait, pt.style.width]).toEqual([portraitKey(portraitCell('s12')!), '96px']);
  });
});
