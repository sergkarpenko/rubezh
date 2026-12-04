// п30.5 (ADR-0250; рішення власника «Як в ADR»): рядки рішень у «Ростері загону» і «Районах»
import { describe, expect, it } from 'vitest';
import { createCampaign } from '../core/campaign';
import { cityAlliesLine, squadDecisionLine } from './decisions';

describe('п30.5: рядок «Ростеру загону» — доктрина й клятва', () => {
  it('без доктрини й клятви — немає рядка', () => {
    expect(squadDecisionLine(createCampaign())).toBeNull();
  });
  it('доктрина I, після Брами — II з бонусом обох щаблів; клятва — через «·»', () => {
    const c = createCampaign();
    c.doctrine = 'assault';
    expect(squadDecisionLine(c)).toEqual({ text: 'Доктрина: «Штурм» I', title: 'Доктрина «Штурм»: штурмовики +2 AP за хід' });
    c.second = { sealed: [], victoryDay: null, score: null };
    c.allies = ['squad'];
    expect(squadDecisionLine(c)).toEqual({
      text: 'Доктрина: «Штурм» II · Клятва загону',
      title: 'Доктрина «Штурм»: штурмовики +2 AP за хід; другий щабель — «Шквал» +10 % точності\nКлятва загону: трофеї ×2 за ворога',
    });
  });
});

describe('п30.5: рядок «Районів» — союзники', () => {
  it('без союзників — немає рядка; загін — не тут', () => {
    const c = createCampaign();
    c.allies = ['squad'];
    expect(cityAlliesLine(c, c.regions)).toBeNull();
  });
  it('союзники міста іменами мовців, голова району — родовим, підказка — ефект', () => {
    const c = createCampaign();
    c.allies = ['rift', 'curator'];
    c.regions.east.ally = true;
    expect(cityAlliesLine(c, c.regions)).toEqual({
      text: 'Союзники: Ярема · Голос Розриву · голова Промзони',
      title: 'Ярема — дотація +25 %\nГолос Розриву — від загрози 30 доба +1 замість +2\nголова Промзони — бонус району за будь-якої довіри',
    });
    c.regions.east.out = true;
    expect(cityAlliesLine({ allies: ['technomancer'] }, c.regions)!.title).toBe(
      'Зоряна — утримання техномантів −50 %\nголова Промзони — бонус району за будь-якої довіри (район вийшов — не діє)'
    );
  });
});
