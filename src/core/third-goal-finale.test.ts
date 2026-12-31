// src/core/third-goal-finale.test.ts — п30.8 (ADR-0253; ADR-0246 п. 18, EARS 9): фінал третьої мети «джерело Голосу» —
// Аватар Голосу (HP 60, броня 2, промінь, «Хвиля Голосу», друга стадія — хвиля щоходу), третій рядок рахунку, кінець
// кампанії, сейв v8.
import { describe, expect, it } from 'vitest';
import { THREAT_HEART_LOST, THREAT_PER_EXTRA_TURN, campaignTick, threatDelta } from './campaign';
import { completeGate } from './assault';
import { canEnterSecondGoal, completeHeart, completeSeal, enterSecondGoal, heartOpen } from './second-goal';
import {
  FINALE_ESCORT,
  FINALE_ESCORT_BY_PRESET,
  SORTIES,
  SORTIE_OVER_CAP,
  SORTIE_RETRY_MINUTES,
  SORTIE_TURN_LIMIT,
  canEnterThirdGoal,
  completeFinale,
  completeSortie,
  copyThird,
  enterThirdGoal,
  finaleEscort,
  finaleOpen,
  sortieOpen,
  validThird,
} from './third-goal';
import { BEYOND_SPAWN, createFinaleMission } from './beyond';
import { AVATAR_ID, BOSS_KINDS, ENEMY_KINDS, VOICE_DAMAGE, VOICE_EVERY, isBoss, makeEnemy } from './enemies';
import { createGame, endTurn, makeUnit, resolveAttack, type GameMap, type Unit, type Vec2 } from './combat';
import { makeSoldier, missionOutcome } from './mission';
import { REGION_IDS } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { objectiveOf } from './objective';

function tick(p: Party): void {
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
}

// Партія в третій меті після всіх вилазок (вилазки й «Серце» — через ядро).
function sortiesWon(minute = 9000): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  tick(p);
  p.geo.minute = 6000;
  completeHeart(p, 'перемога');
  enterThirdGoal(p);
  for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
  p.geo.minute = minute;
  return p;
}

function squad(n = 3) {
  return ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
}

describe('п30.8: фінал «джерело Голосу» відкривається після вилазок (EARS 9)', () => {
  it('до трьох вилазок фіналу немає; після — відкритий, вилазок більше немає', () => {
    const p = sortiesWon();
    expect(sortieOpen(p)).toBe(false);
    expect(finaleOpen(p)).toBe(true);
    const q = sortiesWon();
    q.campaign.third!.sorties = SORTIES - 1;
    expect(finaleOpen(q)).toBe(false);
    expect(() => createFinaleMission(q, { squad: squad() })).toThrow(/джерело Голосу/);
    expect(() => completeFinale(q, 'перемога', 3)).toThrow(/джерело Голосу/);
  });

  it('п32.2 (ADR-0263, правило 1): програний фінал — ходів понад ліміт не більше SORTIE_OVER_CAP', () => {
    const p = sortiesWon();
    completeFinale(p, 'поразка', SORTIE_TURN_LIMIT + 50);
    expect(p.geo.log.at(-1)).toEqual({ type: 'finale_lost', over: SORTIE_OVER_CAP, minute: 9000 });
    expect(threatDelta(p.geo.log, p.geo.log.length - 1)).toBe(THREAT_HEART_LOST + SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN);
  });

  it('поразка — finale_lost: +20 і ходи понад ліміт, повтор через добу; потім фінал знову відкритий', () => {
    const p = sortiesWon();
    const t0 = p.campaign.threat;
    completeFinale(p, 'поразка', SORTIE_TURN_LIMIT + 2);
    expect(p.geo.log.at(-1)).toEqual({ type: 'finale_lost', over: 2, minute: 9000 });
    expect(threatDelta(p.geo.log, p.geo.log.length - 1)).toBe(THREAT_HEART_LOST + 2 * THREAT_PER_EXTRA_TURN);
    tick(p);
    expect(p.campaign.threat).toBe(t0 + THREAT_HEART_LOST + 2 * THREAT_PER_EXTRA_TURN);
    expect(p.campaign.status).toBe('триває');
    expect(finaleOpen(p)).toBe(false);
    p.geo.minute = 9000 + SORTIE_RETRY_MINUTES;
    expect(finaleOpen(p)).toBe(true);
    // евакуації «по той бік» немає — про всяк випадок як поразка
    completeFinale(p, 'евакуйовано', 3);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'finale_lost', over: 0 });
  });

  it('перемога — «перемога», третій рядок рахунку і campaign_victory3; рахунки першої й другої лишаються; кінець кампанії', () => {
    const p = sortiesWon();
    completeFinale(p, 'поразка', 3);
    p.geo.minute += SORTIE_RETRY_MINUTES;
    const s1 = p.campaign.score;
    const s2 = p.campaign.second?.score;
    completeFinale(p, 'перемога', 4);
    const t = p.campaign.third!;
    expect(p.campaign.status).toBe('перемога');
    expect(t.score).toBeDefined();
    expect(t.victoryDay).toBe(Math.floor(p.geo.minute / 1440) + 1);
    expect(t.finaleReadyAt).toBeUndefined();
    expect(p.campaign.score).toBe(s1);
    expect(p.campaign.second?.score).toBe(s2);
    expect(p.geo.log.at(-1)).toEqual({ type: 'campaign_victory3', day: t.victoryDay, score: t.score!.total, minute: p.geo.minute });
    expect(threatDelta(p.geo.log, p.geo.log.length - 1)).toBe(0);
    // рішення власника «Кінець кампанії»: нової мети немає, місто заморожене
    expect(canEnterThirdGoal(p.campaign)).toBe(false);
    expect(canEnterSecondGoal(p.campaign)).toBe(false);
    expect(finaleOpen(p)).toBe(false);
    expect(heartOpen(p)).toBe(false);
    const threat = p.campaign.threat;
    p.geo.log.push({ type: 'day', day: 99, minute: p.geo.minute + 1440 });
    tick(p);
    expect(p.campaign.threat).toBe(threat);
  });
});

describe('п30.8: бій фіналу — Аватар Голосу і супровід', () => {
  it('Аватар — третій бос: HP 60, броня 2, промінь Вартового; поза складом місій', () => {
    expect(BOSS_KINDS).toEqual(['queen', 'warden', 'avatar']);
    const a = makeEnemy('avatar', AVATAR_ID, 0, { x: 1, y: 1 });
    expect(a).toMatchObject({ hp: 60, maxHp: 60, armor: 2, kind: 'avatar', name: 'Аватар Голосу' });
    expect(a.weapon.only).toEqual(['aimed']);
    expect(a.weapon.range).toBe(ENEMY_KINDS.warden.weapon.range);
    expect(isBoss(a)).toBe(true);
  });

  it('центр зони — Аватар, решта — супровід FINALE_ESCORT з бестіарію; без евакуації; «Хвиля Голосу» в стані', () => {
    const p = sortiesWon();
    const m = createFinaleMission(p, { squad: squad() });
    const aliens = m.state.units.filter((u) => u.side === 'alien');
    const boss = aliens.find((u) => u.kind === 'avatar') as Unit;
    expect(boss.pos).toEqual(BEYOND_SPAWN[0]);
    expect(boss.champion).toBeUndefined();
    expect(
      aliens.filter((u) => !isBoss(u) && u.kind !== 'swarm').length + Math.min(1, aliens.filter((u) => u.kind === 'swarm').length)
    ).toBe(FINALE_ESCORT);
    expect(m.state.evacZone).toBeUndefined();
    expect(m.state.objective).toEqual({ kind: 'voice', id: AVATAR_ID, every: VOICE_EVERY, damage: VOICE_DAMAGE, turns: 0 });
    expect(m.briefing).toMatchObject({ op: 'джерело', probeId: 'джерело', aliens: aliens.length });
    // детермінізм; із п'ятим бійцем — на одного супровідника більше
    expect(JSON.stringify(createFinaleMission(p, { squad: squad() }).state.units)).toBe(JSON.stringify(m.state.units));
    const five = createFinaleMission(p, { squad: squad(5) });
    const places = (u: Unit[]) =>
      u.filter((x) => x.side === 'alien' && !isBoss(x) && x.kind !== 'swarm').length +
      Math.min(1, u.filter((x) => x.kind === 'swarm').length);
    expect(places(five.state.units)).toBe(FINALE_ESCORT + 1);
  });

  // п37.5 (Т.382; рішення власника «Пакет · схвалюю»): супровід Аватара за пресетом партії — 5 / 6 / 7
  // Т.493 (ADR-0292): «складний» 7 → 6; п70.5 (ADR-0334): 6 → 7; п73.5 (ADR-0343): 5 / 7 / 8; п87.2 (ADR-0375): 5 / 9 / 10; п88.2 (ADR-0376): 5 / 10 / 11
  it('п37.5: супровід Аватара за пресетом — finaleEscort 5 / 10 / 11 (+1 з пʼятим бійцем), детерміновано', () => {
    expect(FINALE_ESCORT_BY_PRESET).toEqual({ легкий: 5, норма: 10, складний: 11 });
    expect(finaleEscort()).toBe(FINALE_ESCORT); // без пресета — «норма»
    const places = (u: Unit[]) =>
      u.filter((x) => x.side === 'alien' && !isBoss(x) && x.kind !== 'swarm').length +
      Math.min(1, u.filter((x) => x.kind === 'swarm').length);
    for (const preset of ['легкий', 'норма', 'складний'] as const) {
      const p = sortiesWon();
      p.campaign.preset = preset;
      const m = createFinaleMission(p, { squad: squad() });
      expect(places(m.state.units)).toBe(finaleEscort(preset));
      expect(places(createFinaleMission(p, { squad: squad(5) }).state.units)).toBe(finaleEscort(preset) + 1);
      expect(JSON.stringify(createFinaleMission(p, { squad: squad() }).state.units)).toBe(JSON.stringify(m.state.units));
    }
  });

  // п87.2 (ADR-0375 EARS 6): супровід — не в сейві, а з таблиці рівня на старті бою
  it('партія, збережена перед джерелом, бере чинне число супроводу за рівнем', () => {
    for (const preset of ['легкий', 'норма', 'складний'] as const) {
      const p = sortiesWon();
      p.campaign.preset = preset;
      const m = createFinaleMission(deserializeParty(serializeParty(p)), { squad: squad() });
      const crew = m.state.units.filter((u) => u.side === 'alien' && !isBoss(u));
      expect(crew.filter((u) => u.kind !== 'swarm').length + (crew.some((u) => u.kind === 'swarm') ? 1 : 0)).toBe(
        FINALE_ESCORT_BY_PRESET[preset]
      );
    }
  });

  it('загін загинув — поразка; Аватар і супровід мертві — перемога', () => {
    const p = sortiesWon();
    const m = createFinaleMission(p, { squad: squad() });
    for (const u of m.state.units) if (u.side === 'alien') u.alive = false;
    expect(missionOutcome(m.state)).toBe('перемога');
    for (const u of m.state.units) u.alive = u.side === 'alien';
    expect(missionOutcome(m.state)).toBe('поразка');
  });
});

// Відкрита мапа без стін, крім переліку.
function openMap(walls: string[] = []): GameMap {
  return { width: 20, height: 20, blocked: new Set(walls) };
}
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, hp = 10): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp });

function voiceGame(units: Unit[], items?: Record<string, { shield?: boolean }>) {
  const s = createGame({ map: openMap(['10,8']), units, rng: () => 0.99, items: items as never });
  s.objective = { kind: 'voice', id: AVATAR_ID, every: VOICE_EVERY, damage: VOICE_DAMAGE, turns: 0 };
  return s;
}
// Хід загону і хід ворогів без дій — кінець ходу ворогів кличе хвилю.
function round(s: ReturnType<typeof voiceGame>): void {
  endTurn(s);
  endTurn(s);
}

describe('п30.8: «Хвиля Голосу» (рішення власника «Хвиля Голосу», «Дія щоходу»)', () => {
  it('кожен 3-й хід ворогів: −2 кожному бійцю, якого Аватар бачить; за стіною — ні; укриття і броня не рятують', () => {
    const a = makeEnemy('avatar', AVATAR_ID, 0, at(10, 10));
    const seen = op('s1', at(10, 14));
    seen.armor = 2;
    const hidden = op('s2', at(10, 6)); // за стіною (10, 8)
    const s = voiceGame([seen, hidden, a]);
    round(s);
    round(s);
    expect(s.log.some((e) => e.type === 'voice_wave')).toBe(false);
    round(s);
    expect(s.log.filter((e) => e.type === 'voice_wave')).toEqual([
      { type: 'voice_wave', unitId: AVATAR_ID, hits: [{ unitId: 's1', damage: 2 }] },
    ]);
    expect(seen.hp).toBe(8);
    expect(hidden.hp).toBe(10);
  });

  it('«Щит» поглинає хвилю; смерть — подія death слідом, убивство — Аватарові', () => {
    const a = makeEnemy('avatar', AVATAR_ID, 0, at(10, 10));
    const weak = op('s1', at(10, 14), 2);
    const shielded = op('s2', at(12, 12));
    const s = voiceGame([weak, shielded, a], { s2: { shield: true } });
    for (let i = 0; i < VOICE_EVERY; i++) round(s);
    const w = s.log.findIndex((e) => e.type === 'voice_wave');
    expect(s.log[w]).toMatchObject({
      hits: [
        { unitId: 's1', damage: 2 },
        { unitId: 's2', damage: 0 },
      ],
    });
    expect(s.log[w + 1]).toEqual({ type: 'death', unitId: 's1', killerId: AVATAR_ID });
    expect(weak.alive).toBe(false);
    expect(shielded.hp).toBe(10);
    expect(a.kills).toBe(1);
  });

  it('друга стадія (HP ≤ 30) — хвиля щоходу; мертвий Аватар — без хвилі', () => {
    const a = makeEnemy('avatar', AVATAR_ID, 0, at(10, 10));
    const s1 = op('s1', at(10, 14), 40);
    const s = voiceGame([s1, a]);
    a.hp = 30;
    // друга стадія фіксується після влучання — постріл бійця
    s1.ap = 10;
    resolveAttack(s, 's1', AVATAR_ID, 'snap');
    expect(a.raged).toBe(true);
    round(s);
    round(s);
    expect(s.log.filter((e) => e.type === 'voice_wave')).toHaveLength(2);
    a.alive = false;
    round(s);
    expect(s.log.filter((e) => e.type === 'voice_wave')).toHaveLength(2);
  });

  it('п32.2 (ADR-0263, правило 2): заглушений Аватар пропускає хід і «Хвилю Голосу» в його кінці; далі — як було', () => {
    const a = makeEnemy('avatar', AVATAR_ID, 0, at(10, 10));
    const s1 = op('s1', at(10, 14), 40);
    const s = voiceGame([s1, a]);
    a.raged = true; // друга стадія — хвиля щоходу
    a.jammed = true; // заглушений на свій наступний хід
    endTurn(s); // початок ходу ворогів: AP 0, подія jammed
    expect(a.ap).toBe(0);
    endTurn(s); // кінець ходу ворогів — хвилі немає
    expect(s.log.some((e) => e.type === 'voice_wave')).toBe(false);
    expect(objectiveOf(s, 'voice')?.turns).toBe(1);
    expect(objectiveOf(s, 'voice')?.jammed).toBeUndefined();
    round(s); // наступний хід ворогів — хвиля, як і раніше
    expect(s.log.filter((e) => e.type === 'voice_wave')).toHaveLength(1);
  });

  it('п32.2 (ADR-0263, правило 2): заглушений хід ворогів, кратний VOICE_EVERY, — хвилі немає, наступна — за лічильником', () => {
    const a = makeEnemy('avatar', AVATAR_ID, 0, at(10, 10));
    const s = voiceGame([op('s1', at(10, 14), 40), a]);
    for (let i = 1; i < VOICE_EVERY; i++) round(s);
    a.jammed = true;
    round(s); // VOICE_EVERY-й хід ворогів — Аватар заглушений
    expect(s.log.some((e) => e.type === 'voice_wave')).toBe(false);
    for (let i = 1; i < VOICE_EVERY; i++) round(s);
    expect(s.log.some((e) => e.type === 'voice_wave')).toBe(false);
    round(s); // 2·VOICE_EVERY-й хід ворогів
    expect(s.log.filter((e) => e.type === 'voice_wave')).toHaveLength(1);
  });

  it('промінь Аватара б’є і бійця на лінії за ціллю', () => {
    const a = makeEnemy('avatar', AVATAR_ID, 0, at(10, 10));
    const front = op('s1', at(10, 12), 20);
    const back = op('s2', at(10, 14), 20);
    const s = createGame({ map: openMap(), units: [front, back, a], rng: () => 0, startingSide: 'alien' });
    resolveAttack(s, AVATAR_ID, 's1', 'aimed');
    const shots = s.log.filter((e) => e.type === 'shot').map((e) => (e as { targetId: string }).targetId);
    expect(shots).toEqual(['s1', 's2']);
  });
});

describe('п30.8: сейв v8 з фіналом третьої мети', () => {
  it('save → load → save — байт у байт: повтор фіналу і третя перемога', () => {
    const p = sortiesWon();
    completeFinale(p, 'поразка', 2);
    let s = serializeParty(p);
    expect(serializeParty(deserializeParty(s))).toBe(s);
    expect(deserializeParty(s).campaign.third?.finaleReadyAt).toBe(9000 + SORTIE_RETRY_MINUTES);
    p.geo.minute += SORTIE_RETRY_MINUTES;
    completeFinale(p, 'перемога', 2);
    s = serializeParty(p);
    const q = deserializeParty(s);
    expect(q.campaign.status).toBe('перемога');
    expect(q.campaign.third).toEqual(p.campaign.third);
    expect(serializeParty(q)).toBe(s);
  });

  it('неузгоджений стан третьої перемоги — відмова', () => {
    const p = sortiesWon();
    completeFinale(p, 'перемога', 2);
    const base = JSON.parse(serializeParty(p));
    const bad = (mut: (t: Record<string, unknown>, c: Record<string, unknown>) => void) => {
      const d = JSON.parse(JSON.stringify(base));
      mut(d.state.campaign.third, d.state.campaign);
      return () => deserializeParty(JSON.stringify(d));
    };
    expect(bad((t) => delete t.score)).toThrow(/третя мета/);
    expect(bad((t) => delete t.victoryDay)).toThrow(/третя мета/);
    expect(bad((t) => (t.victoryDay = 0))).toThrow(/третя мета/);
    // аудит PR #629: третя перемога — не раніше за другу
    expect(bad((t, c) => (t.victoryDay = ((c.second as { victoryDay: number }).victoryDay ?? 1) - 1 || 0))).toThrow(/третя мета/);
    expect(bad((t) => ((t.score as Record<string, unknown>).total = 'x'))).toThrow(/третя мета/);
    expect(bad((t) => (t.sorties = SORTIES - 1))).toThrow(/третя мета/);
    expect(bad((t) => (t.finaleReadyAt = 10))).toThrow(/третя мета/);
    expect(bad((_t, c) => (c.status = 'триває'))).toThrow();
    const open = sortiesWon();
    expect(validThird({ sorties: SORTIES, finaleReadyAt: 5 }, { status: 'триває', second: open.campaign.second })).toBe(true);
    expect(validThird({ sorties: SORTIES - 1, finaleReadyAt: 5 }, { status: 'триває', second: open.campaign.second })).toBe(false);
    expect(validThird({ sorties: SORTIES, finaleReadyAt: -1 }, { status: 'триває', second: open.campaign.second })).toBe(false);
    expect(validThird({ sorties: SORTIES }, { status: 'перемога', second: open.campaign.second })).toBe(false);
  });

  it('copyThird: поля фіналу копіюються, рахунок — копією', () => {
    const p = sortiesWon();
    completeFinale(p, 'перемога', 2);
    const t = p.campaign.third!;
    const c = copyThird(t);
    expect(c).toEqual(t);
    expect(c.score).not.toBe(t.score);
    expect(copyThird({ sorties: 3, finaleReadyAt: 7 })).toEqual({ sorties: 3, finaleReadyAt: 7 });
  });
});
