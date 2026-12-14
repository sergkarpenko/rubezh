// src/core/bot-p37-3.test.ts
// п37.3 (ADR-0273; 285 (в)–(е)): бот партії бере модулі зброї (`weaponMods`), «Гейзер» з ходом під лінію струменя
// (`tactics.jetLine`) і кидає шашку не лише собі під ноги (`tactics.smokeAllies`); важку броню перед боями з босами
// (285 (д)) переміряно й не взято (docs/reports/p37.3-bot.md). «Авто» гравця (`DemoSteps`) тактики не передає — бій гравця як до п37.3.

import { describe, expect, it } from 'vitest';
import { createGame, makeUnit, type GameMap, type GameState, type RNG, type Unit, type Vec2 } from './combat';
import { DemoSteps, botTurn, type BotTactics } from './ai-bot';
import { makeEnemy } from './enemies';
import { STEAM_GUN, WEAPONS, weaponWith } from './weapons';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, partyBotScienceStep, type PartyBotPolicy } from './party-bot';
import { createParty, type Party } from './save';
import { equipWeapon } from './workshop';

const minRoll: RNG = () => 0;
const openMap = (w = 20, h = 20): GameMap => ({ width: w, height: h, blocked: new Set<string>() });
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, extra: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...extra });
const battle = (units: Unit[]): GameState => createGame({ map: openMap(), units, rng: minRoll, startingSide: 'player' });
const types = (st: GameState, unitId: string): string[] => st.log.filter((e) => 'unitId' in e && e.unitId === unitId).map((e) => e.type);
const ALL: BotTactics = { smokeAllies: true, jetLine: true };

describe('п37.3 (285 (е)): шашка бота партії — на поранених своїх', () => {
  const mk = () => {
    const h = op('h', at(5, 5));
    const w = op('w', at(5, 8), { hp: 4 });
    const st = battle([h, w, makeEnemy('demon', 'x', 0, at(11, 8))]);
    st.items = { h: { medkit: false, grenade: false, smoke: true } };
    return st;
  };

  it('здоровий кидає хмару на пораненого напарника під обстрілом; без тактики — ні (як до п37.3)', () => {
    const st = mk();
    botTurn(st, undefined, false, false, ALL);
    const ev = st.log.find((e) => e.type === 'smoke');
    expect(ev && ev.type === 'smoke' ? [ev.unitId, ev.center] : null).toEqual(['h', at(5, 8)]);

    const st2 = mk();
    botTurn(st2);
    expect(st2.log.some((e) => e.type === 'smoke')).toBe(false);
  });

  it('рівність поранених у хмарі — та, що вкриває й кидача; поранений кидач без інших — собі під ноги', () => {
    const w1 = op('w1', at(5, 5), { hp: 4 });
    const w2 = op('w2', at(5, 7), { hp: 4 });
    const st = battle([w1, w2, makeEnemy('demon', 'x', 0, at(12, 6))]);
    st.items = { w1: { medkit: false, grenade: false, smoke: true } };
    botTurn(st, undefined, false, false, ALL);
    const ev = st.log.find((e) => e.type === 'smoke');
    expect(ev && ev.type === 'smoke' ? ev.center : null).toEqual(at(5, 6)); // хрест (5,6) вкриває обох

    // аудит PR п37.3: по одному пораненому в будь-якому хресті — той, що вкриває й кидача (перший — w2)
    const a2 = op('w2', at(5, 8), { hp: 4 });
    const st3 = battle([a2, op('w1', at(5, 5), { hp: 4 }), makeEnemy('demon', 'x', 0, at(12, 6))]);
    a2.ap = 0;
    st3.items = { w1: { medkit: false, grenade: false, smoke: true } };
    botTurn(st3, undefined, false, false, ALL);
    const ev3 = st3.log.find((e) => e.type === 'smoke');
    expect(ev3 && ev3.type === 'smoke' ? ev3.center : null).toEqual(at(5, 5));

    const s = op('s', at(5, 5), { hp: 4 });
    const st2 = battle([s, makeEnemy('demon', 'x', 0, at(10, 5))]);
    st2.items = { s: { medkit: false, grenade: false, smoke: true } };
    botTurn(st2, undefined, false, false, ALL);
    const ev2 = st2.log.find((e) => e.type === 'smoke');
    expect(ev2 && ev2.type === 'smoke' ? ev2.center : null).toEqual(at(5, 5));
  });

  it('аудит PR п37.3: рівність — менше ворогів у хмарі; у хмарі, без ворога не впритул чи поза дальністю — не кидає', () => {
    const throwAt = (units: Unit[]): Vec2 | null => {
      const st = battle([op('h', at(5, 5)), ...units]);
      st.items = { h: { medkit: false, grenade: false, smoke: true } };
      botTurn(st, undefined, false, false, ALL);
      const ev = st.log.find((e) => e.type === 'smoke');
      return ev && ev.type === 'smoke' ? ev.center : null;
    };
    const far = () => makeEnemy('demon', 'f', 1, at(5, 15));
    // ворог упритул до пораненого — у хресті його клітинки; (4,8) вкриває пораненого без ворога
    expect(throwAt([op('w', at(5, 8), { hp: 4 }), makeEnemy('demon', 'e', 0, at(6, 8)), far()])).toEqual(at(4, 8));
    expect(throwAt([op('w', at(5, 8), { hp: 4 }), makeEnemy('demon', 'e', 0, at(5, 9))])).toBeNull(); // лише впритул
    expect(throwAt([op('w', at(5, 13), { hp: 4 }), far()])).toBeNull(); // поза дальністю кидка (6)
    const inCloud = [op('w', at(5, 8), { hp: 4 }), far()];
    const st = battle([op('h', at(5, 5)), ...inCloud]);
    st.items = { h: { medkit: false, grenade: false, smoke: true } };
    st.smoke = [{ cells: [at(5, 8)], left: 3, side: 'player' }];
    botTurn(st, undefined, false, false, ALL);
    expect(st.log.some((e) => e.type === 'smoke')).toBe(false); // уже в хмарі
  });

  it('поранений у хмарі своєї сторони (кинув напарник) з неї не виходить — лише з тактикою', () => {
    const mk2 = () => {
      const w = op('w', at(5, 5), { hp: 4 });
      const st = battle([w, makeEnemy('demon', 'x', 0, at(17, 17))]);
      st.smoke = [{ cells: [at(5, 5), at(4, 5), at(6, 5), at(5, 4), at(5, 6)], left: 3, side: 'player' }];
      return { w, st };
    };
    const a = mk2();
    botTurn(a.st, undefined, false, false, ALL);
    expect(types(a.st, 'w')).not.toContain('move');
    expect(a.w.pos).toEqual(at(5, 5));
    const b = mk2();
    botTurn(b.st);
    expect(types(b.st, 'w')).toContain('move');
    const c = mk2(); // хмара ворогів — виходить
    c.st.smoke![0].side = 'alien';
    botTurn(c.st, undefined, false, false, ALL);
    expect(types(c.st, 'w')).toContain('move');
  });
});

describe('п37.3 (285 (г)): «Гейзер» — хід під лінію струменя', () => {
  const mk = () => {
    const j = op('j', at(2, 2), { weapon: STEAM_GUN });
    const st = battle([j, makeEnemy('demon', 'a', 0, at(6, 7))]);
    return { j, st };
  };

  it('ворог не на лінії — хід у клітинку, звідки струмінь його накриє, і струмінь того ж півходу', () => {
    const { st } = mk();
    botTurn(st, undefined, false, false, ALL);
    const t = types(st, 'j');
    const k = t.indexOf('jet');
    expect(k).toBe(3); // найкоротший шлях під лінію — 3 клітинки, (3,4)
    expect(t.slice(0, k).every((x) => x === 'move')).toBe(true); // спершу хід (по клітинці), далі струмінь
    const jet = st.log.find((e) => e.type === 'jet');
    expect(jet && jet.type === 'jet' ? jet.hits.map((h) => h.unitId) : null).toEqual(['a']);
  });

  it('з дозором бота (`hold`) — теж під лінію (дозору в паромета немає); без тактики — на місці, як до п37.3', () => {
    const a = mk();
    botTurn(a.st, undefined, true, false, ALL);
    expect(types(a.st, 'j')).toContain('jet');
    const b = mk();
    botTurn(b.st, undefined, true);
    expect(types(b.st, 'j')).toEqual([]);
  });

  it('аудит PR п37.3: AP «Стимулятора» не йде на шашку для пораненого напарника замість струменя (282 (б))', () => {
    const j = op('j', at(5, 5), { weapon: STEAM_GUN });
    const st = battle([j, op('w', at(5, 9), { hp: 4 }), makeEnemy('demon', 'a', 0, at(7, 5))]);
    j.ap = 2;
    st.items = { j: { medkit: false, grenade: false, stim: true, smoke: true } };
    botTurn(st, undefined, false, false, ALL);
    expect(types(st, 'j')).not.toContain('stim');
  });

  it('«Авто» гравця (DemoSteps) тактики не має — той самий журнал, що й бій без неї', () => {
    const a = mk();
    const demo = new DemoSteps(1);
    while (!demo.step(a.st).over);
    const b = mk();
    botTurn(b.st, undefined, false, true); // «Авто» = з розвідкою, без тактики
    expect(a.st.log.filter((e) => 'unitId' in e && e.unitId === 'j')).toEqual(b.st.log.filter((e) => 'unitId' in e && e.unitId === 'j'));
  });
});

// Лише наука-цех: без найму вчених, протоколів, предметів, перехоплювачів і бази.
const ISO: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'iso', weapons: true };

function armed(): Party {
  const p = createParty(42, 'норма');
  p.econ.money = 5000;
  p.roster.soldiers = p.roster.soldiers.slice(0, 3);
  p.research.completed.push('sniper', 'mg', 'weapon-mods');
  p.roster.soldiers.forEach((s, i) => (p.roster.careers[s.id].role = i === 0 ? 'sniper' : null));
  return p;
}

describe('п37.3 (285 (в)): модулі зброї в боті партії', () => {
  const MODS: PartyBotPolicy = { ...ISO, weaponMods: { sniper: 'scope', mg: 'mag' } };

  it('зброя без модуля — замовлення модуля за дефіцитом після зброї; без `weaponMods` — ні', () => {
    const p = armed();
    p.workshop.store.sniper = 1;
    p.workshop.store.mg = 2;
    partyBotScienceStep(p, MODS); // видача зброї
    partyBotScienceStep(p, MODS);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['scope']);
    const q = armed();
    q.workshop.store.sniper = 1;
    q.workshop.store.mg = 2;
    partyBotScienceStep(q, ISO);
    partyBotScienceStep(q, ISO);
    expect(q.workshop.queue).toEqual([]);
  });

  it('модуль на складі — на зброю бійця: приціл снайперу, магазин «Граду»', () => {
    const p = armed();
    p.workshop.store.sniper = 1;
    p.workshop.store.mg = 2;
    p.workshop.store.scope = 1;
    p.workshop.store.mag = 2;
    partyBotScienceStep(p, MODS);
    const eq = p.roster.soldiers.map((s) => p.workshop.equipped[s.id]?.mod);
    expect(eq).toEqual(['scope', 'mag', 'mag']);
    expect(p.roster.soldiers[0].weapon).toEqual(weaponWith('sniper', 'scope'));
    expect(p.roster.soldiers[1].weapon.modes.auto.shots).toBe(WEAPONS.mg.modes.auto.shots + 1);
    expect([p.workshop.store.scope, p.workshop.store.mag]).toEqual([0, 0]);
  });

  it('аудит PR п37.3: модуль уже є, на складі, черга зайнята, грошей замало чи модуль не пасує — не замовляє', () => {
    const run = (prep: (p: Party) => void, policy = MODS): string[] => {
      const p = armed();
      p.roster.soldiers = p.roster.soldiers.slice(0, 1);
      p.workshop.store.sniper = 1;
      partyBotScienceStep(p, policy); // видача
      prep(p);
      partyBotScienceStep(p, policy);
      return p.workshop.queue.map((o) => o.id);
    };
    expect(run(() => {})).toEqual(['scope']);
    expect(run((p) => (p.workshop.equipped[p.roster.soldiers[0].id]!.mod = 'scope'))).toEqual([]);
    expect(run((p) => (p.workshop.store.scope = 1))).toEqual([]);
    expect(run((p) => p.workshop.queue.push({ ...p.workshop.queue[0], id: 'mg' } as never)).filter((id) => id === 'scope')).toEqual([]);
    expect(run((p) => (p.econ.money = 10))).toEqual([]);
    expect(run(() => {}, { ...ISO, weaponMods: { sniper: 'mag' } })).toEqual([]);
    // без `weapons` у політиці (зброю видав гравець) — модуль однаково замовляється (ранній вихід кроку науки)
    const q = armed();
    q.workshop.store.sniper = 1;
    equipWeapon(q.workshop, q.roster.soldiers[0], 'sniper');
    partyBotScienceStep(q, { ...DEFAULT_PARTY_POLICY, name: 'm', weaponMods: { sniper: 'scope' } });
    expect(q.workshop.queue.map((o) => o.id)).toEqual(['scope']);
  });

  it('протокол «Збройові модулі» не завершено — ні замовлення, ні модуля', () => {
    const p = armed();
    p.research.completed = p.research.completed.filter((id) => id !== 'weapon-mods');
    p.workshop.store.sniper = 1;
    p.workshop.store.mg = 2;
    partyBotScienceStep(p, MODS);
    partyBotScienceStep(p, MODS);
    expect(p.workshop.queue).toEqual([]);
  });

  it('зброя з модулем на складі видається першою і покриває дефіцит зброї', () => {
    const p = armed();
    p.workshop.modded = { sniper: { scope: 1 } };
    p.workshop.store.mg = 2;
    partyBotScienceStep(p, MODS);
    expect(p.workshop.equipped[p.roster.soldiers[0].id]).toMatchObject({ weapon: 'sniper', mod: 'scope' });
    expect(p.workshop.queue.map((o) => o.id)).not.toContain('sniper');
  });
});

describe('п37.3: політика кампанії', () => {
  it('CAMPAIGN_POLICY — модулі, «Гейзер» штурмовику, тактика шашки й струменя; протоколи — наприкінці переліку', () => {
    expect(CAMPAIGN_POLICY.weaponMods).toEqual({ sniper: 'scope', mg: 'mag', launcher: 'mag' });
    expect(CAMPAIGN_POLICY.weaponRoles?.assault).toBe('jet');
    expect(CAMPAIGN_POLICY.tactics).toEqual({ ...ALL, beamDodge: true, bomberFirst: true, courierHunt: true, ritualRush: true }); // п37.4: промінь і підривник; п51.5: кур'єр; Т.493: кола ритуалу
    expect(CAMPAIGN_POLICY.projects.slice(-2)).toEqual(['weapon-mods', 'jet']);
  });
});
