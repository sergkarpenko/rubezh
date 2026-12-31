// src/core/doctrine.test.ts — п30.3 (ADR-0248; ADR-0246 п. 12–13, EARS 3–4, 6, 10): доктрина загону (три варіанти,
// другий щабель після Брами), район-покровитель (подвоєний бонус, втрати довіри інших ×1,5) і дві угоди голів районів.
import { describe, expect, it } from 'vitest';
import {
  OVERWATCH_ACC_PENALTY,
  calculateHitChance,
  createGame,
  endTurn,
  fieldAid,
  makeUnit,
  moveUnit,
  setOverwatch,
  shotBonus,
  turnAp,
  type BattleDoctrine,
  type GameState,
  type RNG,
  type UnitItems,
  type UnitRole,
} from './combat';
import {
  DOCTRINE_ACCURACY,
  DOCTRINE_AID_BONUS,
  DOCTRINE_ASSAULT_AP,
  DOCTRINE_OVERWATCH,
  DOCTRINE_WINS,
  botDoctrine,
  deployDoctrine,
  doctrineTier,
} from './doctrine';
import { SHOTGUN, SNIPER_RIFLE, STEAM_GUN } from './weapons';
import { campaignTick, forgePrice } from './campaign';
import { hirePrice } from './economy';
import { forgeTicks } from './base';
import { radarRange } from './research';
import { PATRON_LOSS_PCT, TRUST_INCIDENT_LOST, bonusPct, patronOf, regionsTick, spiresRadarBonus } from './regions';
import { SAVE_VERSION_V7, createParty, deserializeParty, serializeParty, type Party } from './save';
import {
  DEAL_DAYS,
  PATRON_DAY,
  STORY_TRUST,
  botStoryOption,
  botStoryStep,
  chooseStory,
  currentStory,
  dealPair,
  migratedStory,
  storyChoices,
  storyTick,
} from './story';
import { settleConsumables } from './workshop';

const alwaysHit: RNG = () => 0;
const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);

function battle(doctrine?: BattleDoctrine, roles: Record<string, UnitRole> = {}, rng: RNG = alwaysHit): GameState {
  return createGame({
    map: { width: 12, height: 6, blocked: new Set() },
    rng,
    roles,
    ...(doctrine ? { doctrine } : {}),
    units: [
      makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
      makeUnit({ id: 's2', side: 'player', pos: { x: 3, y: 3 }, hp: 1, maxHp: 10 }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 }, hp: 10, maxHp: 10 }),
    ],
  });
}

// Партія, що вже виграла n місій (інциденти в Порту — подія журналу першої перемоги).
function withWins(n: number, seed = 7): Party {
  const p = createParty(seed);
  for (let i = 0; i < n; i++) p.geo.log.push({ type: 'incident_won', incidentId: 'i' + i, region: 'west', minute: 0 });
  return p;
}

// Голова черги — картка id (решту черги знято без наслідків).
function headAt(p: Party, id: string): void {
  storyTick(p, p.story);
  p.story.queue = p.story.queue.filter((e) => e.card === id);
  expect(currentStory(p.story)?.card).toBe(id);
}

describe('п30.3: доктрина загону — картка (EARS 3)', () => {
  it('картка — після DOCTRINE_WINS виграних місій, три варіанти; вибір — до кінця партії, картка більше не приходить', () => {
    expect(DOCTRINE_WINS).toBe(3);
    const p = withWins(DOCTRINE_WINS - 1);
    storyTick(p, p.story);
    expect(p.story.seen).not.toContain('doctrine');
    p.geo.log.push({ type: 'incident_won', incidentId: 'ix', region: 'north', minute: 0 });
    headAt(p, 'doctrine');
    expect(storyChoices(p.story)).toEqual([{ doctrine: 'assault' }, { doctrine: 'watch' }, { doctrine: 'techno' }]);
    expect(chooseStory(p, p.story, 2)).toEqual({ doctrine: 'techno' });
    expect(p.campaign.doctrine).toBe('techno');
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'story_choice', card: 'doctrine', option: 2, doctrine: 'techno' });
    p.geo.log.push({ type: 'incident_won', incidentId: 'iy', region: 'north', minute: 0 });
    storyTick(p, p.story);
    expect(p.story.queue.some((e) => e.card === 'doctrine')).toBe(false);
  });

  it('картка без варіантів у каталозі й без районів у черзі — вибору немає (storyChoices — null)', () => {
    const p = createParty(7);
    p.story.queue = [{ card: 'start', choice: true }];
    expect(storyChoices(p.story)).toBeNull();
  });

  it('вибір обов’язковий: «Далі» на картці доктрини недоступне; невідомий варіант — помилка', () => {
    const p = withWins(DOCTRINE_WINS);
    headAt(p, 'doctrine');
    expect(() => chooseStory(p, p.story, 3)).toThrow('Невідомий варіант вибору: 3');
    expect(p.campaign.doctrine).toBeUndefined();
  });

  it('щабель: 0 — без доктрини, 1 — обрано, 2 — у другій меті; картка «doctrine-2» — лише з доктриною й другою метою', () => {
    expect(doctrineTier({})).toBe(0);
    expect(doctrineTier({ doctrine: 'watch' })).toBe(1);
    expect(doctrineTier({ doctrine: 'watch', second: { sealed: [] } })).toBe(2);
    const p = createParty(7);
    p.campaign.second = { sealed: [], victoryDay: null, score: null };
    storyTick(p, p.story);
    expect(p.story.seen).not.toContain('doctrine-2');
    p.campaign.doctrine = 'assault';
    storyTick(p, p.story);
    expect(p.story.queue.find((e) => e.card === 'doctrine-2')).toEqual({ card: 'doctrine-2' });
  });

  it('правило бота — доктрина найчисленнішої ролі; нічия — штурмовики; botStoryStep обирає її', () => {
    const p = withWins(DOCTRINE_WINS);
    expect(botDoctrine(p.roster)).toBe('assault'); // без ролей — нічия
    const ids = p.roster.soldiers.map((s) => s.id);
    p.roster.careers[ids[0]].role = 'medic';
    p.roster.careers[ids[1]].role = 'medic';
    p.roster.careers[ids[2]].role = 'sniper';
    expect(botDoctrine(p.roster)).toBe('techno');
    for (const id of ids.slice(3)) p.roster.careers[id].role = 'runesmith'; // п73.2 (ADR-0340 п. 9): рунників не рахує
    expect(botDoctrine(p.roster)).toBe('techno');
    headAt(p, 'doctrine');
    botStoryStep(p, p.story);
    expect(p.campaign.doctrine).toBe('techno');
  });
});

describe('п30.3: доктрина в бою (deployDoctrine і ядро бою)', () => {
  const squad = (): ReturnType<typeof makeUnit>[] => [
    makeUnit({ id: 's1', side: 'player', pos: { x: 0, y: 0 } }),
    makeUnit({ id: 's2', side: 'player', pos: { x: 1, y: 0 }, weapon: SNIPER_RIFLE }),
    makeUnit({ id: 's3', side: 'player', pos: { x: 2, y: 0 }, weapon: SHOTGUN }),
    makeUnit({ id: 's4', side: 'player', pos: { x: 3, y: 0 }, weapon: STEAM_GUN }),
  ];
  const roles: Record<string, UnitRole> = {
    s1: { role: 'assault', used: false },
    s2: { role: 'medic', used: false },
    s3: { role: 'sniper', used: false },
  };

  it('без доктрини — null (бій як до п30.3)', () => {
    expect(deployDoctrine({}, squad(), roles)).toBeNull();
  });

  it('«Штурм»: штурмовики +2 AP; щабель 2 — ще «Шквал» +10 % точності («Гейзеру» — нічого, ADR-0376 п. 8)', () => {
    expect(deployDoctrine({ doctrine: 'assault' }, squad(), roles)).toEqual({ ap: { s1: DOCTRINE_ASSAULT_AP } });
    expect(deployDoctrine({ doctrine: 'assault', second: {} }, squad(), roles)).toEqual({
      ap: { s1: DOCTRINE_ASSAULT_AP },
      acc: { s3: DOCTRINE_ACCURACY },
    });
    expect(deployDoctrine({ doctrine: 'assault' }, squad(), null)).toBeNull(); // штурмовиків немає — нічого
  });

  it('«Дозор»: снайпери й «Голка» +10 %; щабель 2 — штраф дозору ×0,85', () => {
    expect(deployDoctrine({ doctrine: 'watch' }, squad(), roles)).toEqual({ acc: { s2: DOCTRINE_ACCURACY, s3: DOCTRINE_ACCURACY } });
    expect(deployDoctrine({ doctrine: 'watch', second: {} }, squad(), roles)?.overwatch).toBe(DOCTRINE_OVERWATCH);
  });

  it('«Техномагія»: «Польова допомога» +2; щабель 2 — медик без «Регенеративного гелю» дістає його з позначкою gift', () => {
    const items: Record<string, UnitItems> = { s1: { medkit: false, grenade: true } };
    expect(deployDoctrine({ doctrine: 'techno' }, squad(), roles, items)).toEqual({ aid: DOCTRINE_AID_BONUS });
    expect(items.s2).toBeUndefined();
    expect(deployDoctrine({ doctrine: 'techno', second: {} }, squad(), roles, items)).toEqual({ aid: DOCTRINE_AID_BONUS });
    expect(items.s2).toEqual({ medkit: true, grenade: false, gift: true });
    const own: Record<string, UnitItems> = { s2: { medkit: true, grenade: false } };
    deployDoctrine({ doctrine: 'techno', second: {} }, squad(), roles, own);
    expect(own.s2).toEqual({ medkit: true, grenade: false }); // свій гель — без подарунка
  });

  it('AP за хід: на старті бою й на початку кожного свого ходу — maxAp + бонус', () => {
    const g = battle({ ap: { s1: 2 } });
    expect(g.units[0].ap).toBe(12);
    expect(g.units[1].ap).toBe(10);
    expect(turnAp(g, g.units[0])).toBe(12);
    g.units[0].ap = 0;
    endTurn(g);
    endTurn(g);
    expect(g.units[0].ap).toBe(12);
  });

  it('точність: бонус доктрини — у shotBonus і шансі', () => {
    const g = battle({ acc: { s1: DOCTRINE_ACCURACY } });
    expect(shotBonus(g, g.units[0])).toBeCloseTo(DOCTRINE_ACCURACY);
    expect(shotBonus(g, g.units[1])).toBe(0);
    expect(calculateHitChance(g.units[0], 'snap', undefined, undefined, shotBonus(g, g.units[0]))).toBeGreaterThan(
      calculateHitChance(g.units[0], 'snap')
    );
  });

  it('«Польова допомога» медика: +3 → +5', () => {
    const g = battle({ aid: DOCTRINE_AID_BONUS }, { s1: { role: 'medic', used: false } });
    expect(fieldAid(g, 's1', 's2')).toEqual({ healed: 3 + DOCTRINE_AID_BONUS });
  });

  it('дозор загону ×0,85 замість ×0,7: кидок між шансами влучає лише з доктриною', () => {
    const fire = (doctrine?: BattleDoctrine): boolean => {
      let roll = 0;
      const g = battle(doctrine, {}, () => roll);
      roll = calculateHitChance(g.units[0], 'snap') * ((OVERWATCH_ACC_PENALTY + DOCTRINE_OVERWATCH) / 2);
      g.units[2].pos = { x: 8, y: 1 };
      setOverwatch(g, 's1');
      endTurn(g);
      moveUnit(g, 'a1', [{ x: 7, y: 1 }]);
      const shot = g.log.find((e) => e.type === 'shot');
      return shot?.type === 'shot' && shot.hit;
    };
    expect(fire({ overwatch: DOCTRINE_OVERWATCH })).toBe(true);
    expect(fire()).toBe(false);
  });

  it('«Регенеративний гель» доктрини після бою не лишається при бійці; свій невикористаний — лишається', () => {
    const p = createParty(7);
    const id = p.roster.soldiers[0].id;
    const other = p.roster.soldiers[1].id;
    p.workshop.equipped[id] = { armor: false, optics: false, medkit: false, grenade: true };
    p.workshop.equipped[other] = { armor: false, optics: false, medkit: true, grenade: false };
    settleConsumables(p.workshop, [p.roster.soldiers[0], p.roster.soldiers[1]], {
      [id]: { medkit: true, grenade: true, gift: true },
      [other]: { medkit: true, grenade: false },
    });
    expect(p.workshop.equipped[id]?.medkit).toBe(false);
    expect(p.workshop.equipped[other]?.medkit).toBe(true);
  });
});

describe('п30.3: район-покровитель (EARS 4)', () => {
  it('картка — на PATRON_DAY-й добі, варіанти — райони, що не вийшли', () => {
    expect(PATRON_DAY).toBe(8);
    const p = createParty(7);
    p.geo.minute = (PATRON_DAY - 1) * 1440 - 1;
    storyTick(p, p.story);
    expect(p.story.seen).not.toContain('patron');
    p.geo.minute += 1;
    p.campaign.regions.east = { trust: 0, out: true };
    headAt(p, 'patron');
    expect(storyChoices(p.story)).toEqual([{ patron: 'west' }, { patron: 'north' }, { patron: 'south' }]);
    chooseStory(p, p.story, 1);
    expect(patronOf(p.campaign.regions)).toBe('north');
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'story_choice', card: 'patron', option: 1, patron: 'north' });
  });

  it('подвоєний бонус: Порт ×0,6, Промзона ×0,5, Нетрі ×0,6, Шпилі +2; без покровителя — як раніше', () => {
    const p = createParty(7);
    const r = p.campaign.regions;
    const before = [
      forgePrice(100, 'норма', r),
      forgeTicks(8, undefined, undefined, r),
      hirePrice('норма', r),
      radarRange({ completed: [] }, r),
    ];
    expect(before).toEqual([80, 6, 80, 5]);
    for (const id of ['west', 'east', 'south', 'north'] as const) {
      for (const k of ['west', 'east', 'south', 'north'] as const) delete r[k].patron;
      r[id].patron = true;
      expect(bonusPct(r, id, 80)).toBe(60);
    }
    for (const k of ['west', 'east', 'south', 'north'] as const) delete r[k].patron;
    r.west.patron = true;
    expect(forgePrice(100, 'норма', r)).toBe(60);
    delete r.west.patron;
    r.east.patron = true;
    expect(forgeTicks(8, undefined, undefined, r)).toBe(4);
    delete r.east.patron;
    r.south.patron = true;
    expect(hirePrice('норма', r)).toBe(60);
    delete r.south.patron;
    r.north.patron = true;
    expect(spiresRadarBonus(r)).toBe(2);
    expect(radarRange({ completed: [] }, r)).toBe(6);
    r.north.trust = 50; // бонусу немає — немає й подвоєння
    expect(radarRange({ completed: [] }, r)).toBe(4);
  });

  it('втрати довіри інших районів — ×1,5 (вгору); покровитель і зростання — як раніше', () => {
    expect(PATRON_LOSS_PCT).toBe(150);
    const p = createParty(7);
    p.campaign.regions.west.patron = true;
    for (const r of ['west', 'east'] as const) p.geo.log.push({ type: 'incident_missed', incidentId: 'm' + r, region: r, minute: 0 });
    p.geo.log.push({ type: 'story_choice', card: 'x', option: 0, trust: -STORY_TRUST, region: 'north', minute: 0 });
    regionsTick(p.campaign.regions, p.geo.log, 0, 0);
    expect(p.campaign.regions.west.trust).toBe(100 + TRUST_INCIDENT_LOST);
    expect(p.campaign.regions.east.trust).toBe(100 - Math.ceil((-TRUST_INCIDENT_LOST * PATRON_LOSS_PCT) / 100)); // −23
    expect(p.campaign.regions.north.trust).toBe(100 - 15);
  });

  it('правило бота — район найвищої довіри (нічия — перший варіант)', () => {
    const p = createParty(7);
    p.geo.minute = (PATRON_DAY - 1) * 1440;
    headAt(p, 'patron');
    expect(botStoryOption(p, storyChoices(p.story)!)).toBe(0);
    p.campaign.regions.west.trust = 80;
    expect(botStoryOption(p, storyChoices(p.story)!)).toBe(1);
    botStoryStep(p, p.story);
    expect(patronOf(p.campaign.regions)).toBe('north');
  });
});

describe('п30.3: угоди голів районів', () => {
  it('пара — район найнижчої довіри і найдовіреніший інший; рівна довіра — угоди немає', () => {
    const p = createParty(7);
    expect(dealPair(p)).toBeNull();
    p.campaign.regions.south.trust = 60;
    p.campaign.regions.west.trust = 90;
    expect(dealPair(p)).toEqual(['south', 'north']);
  });

  it('дві угоди — з DEAL_DAYS; прийняти — +10 одному, −10 іншому (з ×1,5 покровительства); відмовити — без змін довіри', () => {
    expect(DEAL_DAYS).toEqual([12, 24]);
    const p = createParty(7);
    p.campaign.regions.south.trust = 60;
    p.geo.minute = (DEAL_DAYS[0] - 1) * 1440;
    headAt(p, 'deal-1');
    expect(p.story.queue[0]).toEqual({ card: 'deal-1', choice: true, regions: ['south', 'west'] });
    expect(storyChoices(p.story)).toEqual([{ deal: { gain: 'south', loss: 'west' } }, {}]);
    p.campaign.regions.east.patron = true;
    const at = p.geo.log.length;
    chooseStory(p, p.story, 0);
    regionsTick(p.campaign.regions, p.geo.log, at, p.geo.minute);
    expect(p.campaign.regions.south.trust).toBe(70);
    expect(p.campaign.regions.west.trust).toBe(100 - 15);
    // друга угода — на своїй добі; відмова не змінює довіри
    p.geo.minute = (DEAL_DAYS[1] - 1) * 1440;
    headAt(p, 'deal-2');
    const at2 = p.geo.log.length;
    chooseStory(p, p.story, 1);
    expect(p.geo.log.slice(at2)).toEqual([{ type: 'story_choice', card: 'deal-2', option: 1, minute: p.geo.minute }]);
  });

  it('бот приймає угоду, лише коли вона повертає бонус і не забирає його в іншого', () => {
    const p = createParty(7);
    const opts = [{ deal: { gain: 'south' as const, loss: 'west' as const } }, {}];
    p.campaign.regions.south.trust = 70;
    expect(botStoryOption(p, opts)).toBe(0);
    p.campaign.regions.south.trust = 50; // +10 не повертає бонусу
    expect(botStoryOption(p, opts)).toBe(1);
    p.campaign.regions.south.trust = 70;
    p.campaign.regions.west.trust = 80; // −10 забирає бонус у Порту
    expect(botStoryOption(p, opts)).toBe(1);
    p.campaign.regions.west.trust = 85;
    expect(botStoryOption(p, opts)).toBe(0); // 85 − 10 = 75 — бонус лишається
    p.campaign.regions.north.patron = true; // 85 − 15 = 70 — з покровительством уже ні
    expect(botStoryOption(p, opts)).toBe(1);
  });
});

describe('п30.3: аудит PR #624', () => {
  it('дві угоди не стають у чергу одним тіком: друга — після розв’язаної першої, з новою парою', () => {
    const p = createParty(7);
    p.campaign.regions.south.trust = 60;
    p.geo.minute = 30 * 1440;
    storyTick(p, p.story);
    expect(p.story.queue.filter((e) => e.card.startsWith('deal')).map((e) => e.card)).toEqual(['deal-1']);
    p.story.queue = p.story.queue.filter((e) => e.card === 'deal-1');
    const at = p.geo.log.length;
    chooseStory(p, p.story, 0);
    regionsTick(p.campaign.regions, p.geo.log, at, p.geo.minute);
    storyTick(p, p.story);
    expect(p.story.queue[0]).toEqual({ card: 'deal-2', choice: true, regions: ['south', 'north'] });
  });

  it('доктрину чи покровителя вже обрано — картка не приходить удруге (лише позначка показаної)', () => {
    const p = withWins(DOCTRINE_WINS);
    p.campaign.doctrine = 'watch';
    p.campaign.regions.east.patron = true;
    p.geo.minute = PATRON_DAY * 1440;
    storyTick(p, p.story);
    expect(p.story.seen).toEqual(expect.arrayContaining(['doctrine', 'patron']));
    expect(p.story.queue.some((e) => e.card === 'doctrine' || e.card === 'patron')).toBe(false);
  });

  it('правило «second» на картці з одним варіантом — єдиний варіант; угода для району-союзника — відмова', () => {
    const p = createParty(7);
    expect(botStoryOption(p, [{ patron: 'west' }], 'second')).toBe(0);
    p.campaign.regions.south.trust = 70;
    p.campaign.regions.south.ally = true;
    expect(botStoryOption(p, [{ deal: { gain: 'south', loss: 'west' } }, {}])).toBe(1);
  });

  it('п30.6 (ADR-0251): правило «third» — третій варіант (доктрина «Техномагія»), з двох — другий, з одного — єдиний', () => {
    const p = createParty(7);
    expect(botStoryOption(p, [{ doctrine: 'assault' }, { doctrine: 'watch' }, { doctrine: 'techno' }], 'third')).toBe(2);
    expect(botStoryOption(p, [{ deal: { gain: 'south', loss: 'west' } }, {}], 'third')).toBe(1);
    expect(botStoryOption(p, [{ patron: 'west' }], 'third')).toBe(0);
  });
});

describe('п30.3: сейв (EARS 10)', () => {
  it('доктрина й покровитель — save → load → save байт у байт; без них — полів немає', () => {
    const p = createParty(7);
    expect(serializeParty(p, 'T')).not.toMatch(/doctrine|patron/);
    p.campaign.doctrine = 'watch';
    p.campaign.regions.south.patron = true;
    // #762: рішення — з показаними картками (картка покровителя вже не в черзі); у черзі — угода з парою районів
    p.story.seen.push('doctrine', 'patron', 'deal-1');
    p.story.queue.push({ card: 'deal-1', choice: true, regions: ['west', 'north'] });
    const json = serializeParty(p, 'T');
    const back = deserializeParty(json);
    expect(back.campaign.doctrine).toBe('watch');
    expect(back.campaign.regions.south.patron).toBe(true);
    expect(serializeParty(back, 'T')).toBe(json);
  });

  it('зіпсовані поля — відмова: невідома доктрина, два покровителі, угода не на парі, доктрина у v7', () => {
    const p = createParty(7);
    const base = JSON.parse(serializeParty(p, 'T'));
    const bad = (f: (d: typeof base) => void): (() => unknown) => {
      const d = JSON.parse(JSON.stringify(base));
      f(d);
      return () => deserializeParty(JSON.stringify(d));
    };
    expect(bad((d) => (d.state.campaign.doctrine = 'melee'))).toThrow('доктрина');
    expect(
      bad((d) => {
        d.state.campaign.regions.west.patron = true;
        d.state.campaign.regions.east.patron = true;
      })
    ).toThrow();
    expect(
      bad((d) => {
        d.state.campaign.regions.west.patron = 1;
      })
    ).toThrow();
    expect(
      bad((d) => {
        d.state.story.seen.push('deal-1');
        d.state.story.queue.push({ card: 'deal-1', choice: true, regions: ['west'] });
      })
    ).toThrow();
    expect(
      bad((d) => {
        d.state.story.seen.push('patron');
        d.state.story.queue.push({ card: 'patron', choice: true, regions: ['west', 'west'] });
      })
    ).toThrow();
    expect(
      bad((d) => {
        d.version = SAVE_VERSION_V7;
        d.state.campaign.doctrine = 'watch';
      })
    ).toThrow();
  });

  it('міграція сейва v7 тривалих рішень не «з’їдає» — картки приходять на наступному тіку (EARS 10)', () => {
    const p = withWins(DOCTRINE_WINS);
    p.geo.minute = (DEAL_DAYS[1] - 1) * 1440;
    p.campaign.regions.south.trust = 60;
    const s = migratedStory(p);
    expect(s.seen).not.toContain('doctrine');
    expect(s.seen).not.toContain('patron');
    expect(s.seen).not.toContain('deal-1');
    storyTick(p, s);
    expect(s.queue.map((e) => e.card)).toEqual(expect.arrayContaining(['doctrine', 'patron', 'deal-1']));
    expect(s.seen).not.toContain('deal-2'); // аудит PR #624: друга угода — після розв'язаної першої
  });

  it('тік кампанії з покровителем: пропущений інцидент в іншому районі — −23', () => {
    const p = createParty(7);
    p.campaign.regions.north.patron = true;
    p.geo.log.push({ type: 'incident_missed', incidentId: 'z', region: 'south', minute: 0 });
    tick(p);
    expect(p.campaign.regions.south.trust).toBe(77);
  });
});
