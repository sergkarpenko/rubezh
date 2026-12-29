// src/core/weaver-relay.test.ts
// п70.2 (Т.667; ADR-0333, рішення власника «Як радиш · фаза»): ядро Фази 70 — ворог «Ткач» (тенета 3 × 3 на 2 ходи загону,
// −4 AP тому, хто починає в них хід; один на бій, пул із загрози 24) і інцидент «Ретранслятор» (із загрози 22: зона 3 × 3
// посеред мапи, 3 ходи поспіль). Прапорці WEAVER_IN_PLAY і RELAY_IN_PLAY увімкнено з п70.3 (Т.668); склад і появу без
// новинок тести порівнюють параметром false.

import { aiStep } from './ai';
import { DemoSteps, alienPatrol, autoBattle, botTurn } from './ai-bot';
import { gateMix } from './assault';
import { beyondKinds } from './beyond';
import {
  WEB_AP,
  WEB_CAST_AP,
  WEB_RANGE,
  WEB_TURNS,
  castWeb,
  createGame,
  endTurn,
  evacuate,
  makeUnit,
  type GameMap,
  type GameState,
  type StatefulRng,
  type Unit,
  type Vec2,
} from './combat';
import { ENEMY_KINDS, ENEMY_ORDER, SOLO_KINDS, WEAVER_IN_PLAY, enemyMix, kindsForThreat, makeEnemy } from './enemies';
import { createGeoGame, type GeoEvent } from './geo';
import {
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  RELAY_IN_PLAY,
  RELAY_THREAT,
  incidentsTick,
  regionCells,
  relayAllowed,
  rollIncident,
  type IncidentsState,
} from './incidents';
import {
  RELAY_NEED,
  SHARD_CENTER,
  createIncidentMission,
  makeCivilian,
  makeGenerator,
  makeSoldier,
  missionOutcome,
  reachable,
  waveRule,
  type Mission,
} from './mission';
import { objectiveOf, objectiveWaves } from './objective';
import { REGION_IDS, createRegions, type RegionId } from './regions';
import { createParty, deserializeParty, serializeParty } from './save';
import { describe, expect, it } from 'vitest';

const openMap = (blocked: string[] = []): GameMap => ({ width: 20, height: 20, blocked: new Set(blocked) });
const kill = (us: Unit[]): void => us.forEach((u) => Object.assign(u, { alive: false, hp: 0 }));
const types = (s: GameState, from = 0): string[] => s.log.slice(from).map((e) => e.type);
const mulState = (s: GameState): unknown => (s.rng as StatefulRng).state;
const cheb = (a: Vec2, b: Vec2): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

describe('п70.2: «Ткач» — тип і склад боїв', () => {
  it('числа ADR-0333 п. 1, 9: HP 8, AP 10, постріл 1–4 на 8 за 4 AP, точність 0,5, без броні, із загрози 24', () => {
    const d = ENEMY_KINDS.weaver;
    expect(d).toMatchObject({ name: 'Ткач', hp: 8, ap: 10, accuracy: [0.5], armor: 0, fromThreat: 24 });
    expect(d.weapon).toMatchObject({ name: 'Нитка', damage: [1, 4], range: 8, only: ['snap'] });
    expect(d.weapon.modes.snap).toEqual({ apCost: 4, accuracyMod: 1, shots: 1 });
    expect([WEB_CAST_AP, WEB_RANGE, WEB_TURNS, WEB_AP]).toEqual([4, 8, 2, 4]);
    expect(ENEMY_ORDER.at(-1)).toBe('weaver');
    expect(SOLO_KINDS).toContain('weaver');
    expect(WEAVER_IN_PLAY).toBe(true); // п70.3
  });

  it('без прапорця — на жодній загрозі Ткача немає; з ним (типово) — нижче 24 склад той самий', () => {
    for (let t = 0; t <= 100; t++) {
      expect(kindsForThreat(t, true, false)).not.toContain('weaver');
      expect(beyondKinds(t, true, false)).not.toContain('weaver');
      expect(kindsForThreat(t).includes('weaver')).toBe(t >= 24);
      expect(beyondKinds(t).includes('weaver')).toBe(t >= 24);
      // решта переліку — у тому самому порядку: індекс типу (кидок складу) не зсувається
      expect(kindsForThreat(t).filter((k) => k !== 'weaver')).toEqual(kindsForThreat(t, true, false));
      expect(beyondKinds(t).filter((k) => k !== 'weaver')).toEqual(beyondKinds(t, true, false));
    }
    for (let seed = 0; seed < 50; seed++) {
      expect(enemyMix(kindsForThreat(23), 6, seed)).toEqual(enemyMix(kindsForThreat(23, true, false), 6, seed));
      expect(gateMix(beyondKinds(23), seed, 9)).toEqual(gateMix(beyondKinds(23, true, false), seed, 9));
    }
  });

  it('з 24 — у пулі місій і вилазок, не більше одного на бій', () => {
    let seen = 0;
    for (let seed = 0; seed < 300; seed++)
      for (const kinds of [enemyMix(kindsForThreat(24, true, true), 8, seed), gateMix(beyondKinds(24, true, true), seed, 10)]) {
        const n = kinds.filter((k) => k === 'weaver').length;
        expect(n).toBeLessThanOrEqual(1);
        seen += n;
      }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('п70.2: тенета Ткача', () => {
  function arena(fighters: Vec2[], weaver: Vec2, map = openMap()): { s: GameState; w: Unit; f: Unit[] } {
    const f = fighters.map((pos, i) => makeUnit({ id: 's' + (i + 1), side: 'player', pos }));
    const w = makeEnemy('weaver', 'a1', 0, weaver);
    const s = createGame({ map, units: [...f, w], cover: true });
    endTurn(s);
    return { s, w, f };
  }
  const covered = (s: GameState, u: Unit): boolean => s.webs![0].cells.some((c) => c.x === u.pos.x && c.y === u.pos.y);

  it('першою дією накриває найбільше видимих бійців за 4 AP, без кидка RNG; далі стріляє, як демон', () => {
    const { s, w, f } = arena(
      [
        { x: 3, y: 5 },
        { x: 9, y: 4 },
        { x: 11, y: 6 },
      ],
      { x: 10, y: 11 }
    );
    const rng = mulState(s);
    const at = s.log.length;
    expect(aiStep(s)).toBe(true);
    expect(mulState(s)).toBe(rng);
    expect(s.log[at]).toMatchObject({ type: 'web', unitId: 'a1', center: { x: 10, y: 5 } });
    expect(s.webs).toHaveLength(1);
    expect(s.webs![0].cells).toHaveLength(9);
    expect(f.map((u) => covered(s, u))).toEqual([false, true, true]);
    expect(w.ap).toBe(w.maxAp - WEB_CAST_AP);
    for (let k = 0; k < 20 && aiStep(s); k++);
    expect(types(s, at).filter((t) => t === 'web')).toHaveLength(1); // друге — лише коли перші зникли
    expect(types(s, at)).toContain('shot');
  });

  it('рівність — порядок рядків; клітинки — без стін і поза мапою', () => {
    const { s } = arena([{ x: 0, y: 0 }], { x: 5, y: 0 }, openMap(['1,1']));
    aiStep(s);
    expect(s.log.at(-1)).toMatchObject({ type: 'web', center: { x: 0, y: 0 } });
    expect(s.webs![0].cells).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ]);
  });

  it('центр — не далі 8 і з лінією вогню; кого не накрити — кидка немає', () => {
    const near = arena([{ x: 10, y: 1 }], { x: 10, y: 10 }); // за 9: центр за 8 накриває
    aiStep(near.s);
    expect(near.s.log.at(-1)).toMatchObject({ type: 'web', center: { y: 2 } });
    const far = arena([{ x: 10, y: 0 }], { x: 10, y: 10 }); // за 10: не дістати
    aiStep(far.s);
    expect(far.s.webs).toBeUndefined();
    const { s } = arena([{ x: 10, y: 4 }], { x: 10, y: 10 }, openMap(['10,8']));
    expect(() => castWeb(s, 'a1', { x: 10, y: 6 })).toThrow(); // за стіною
    expect(() => castWeb(s, 'a1', { x: 10, y: 1 })).toThrow(); // за 9
    expect(() => castWeb(s, 'a1', { x: 10, y: -1 })).toThrow();
    castWeb(s, 'a1', { x: 13, y: 7 });
    expect(() => castWeb(s, 'a1', { x: 13, y: 7 })).toThrow(); // попередні стоять
  });

  it('без AP на кидок чи без видимих бійців — не кидає; цивільний і генератор кидка не викликають', () => {
    const { s, w } = arena([{ x: 10, y: 5 }], { x: 10, y: 10 });
    w.ap = WEB_CAST_AP - 1;
    expect(() => castWeb(s, 'a1', { x: 10, y: 5 })).toThrow();
    for (let k = 0; k < 20 && aiStep(s); k++);
    expect(s.webs).toBeUndefined();
    const wv = makeEnemy('weaver', 'a1', 0, { x: 10, y: 10 });
    const civ = Object.assign(makeCivilian(0), { pos: { x: 10, y: 6 } });
    const g = createGame({ map: openMap(), units: [civ, makeGenerator({ x: 8, y: 6 }), wv], cover: true });
    endTurn(g);
    for (let k = 0; k < 20 && aiStep(g); k++);
    expect(types(g)).not.toContain('web');
  });

  it('два ходи загону −4 AP тим, хто починає в тенетах (і цивільному), потім зникають; вбитий Ткач строку не міняє', () => {
    const civ = Object.assign(makeCivilian(0), { pos: { x: 9, y: 5 } });
    const gen = makeGenerator({ x: 11, y: 5 });
    const { s, w, f } = arena(
      [
        { x: 10, y: 5 },
        { x: 15, y: 5 },
      ],
      { x: 10, y: 11 }
    );
    const fallen = Object.assign(makeUnit({ id: 's9', side: 'player', pos: { x: 10, y: 6 } }), { alive: false, hp: 0 });
    s.units.push(civ, gen, fallen);
    castWeb(s, w.id, { x: 10, y: 5 });
    kill([w]);
    const gaps = (): number[] => [f[0], f[1], civ].map((u) => u.maxAp - u.ap);
    let at = s.log.length;
    endTurn(s); // 1-й хід загону
    expect(gaps()).toEqual([WEB_AP, 0, WEB_AP]);
    expect(s.log.slice(at)).toEqual([
      { type: 'turn', turn: 2, side: 'player' },
      { type: 'web_caught', unitId: 's1' },
      { type: 'web_caught', unitId: civ.id }, // генератор не діє — без події
    ]);
    f[0].pos = { x: 10, y: 8 }; // вийшов — наступного ходу AP повні
    f[1].pos = { x: 10, y: 4 };
    endTurn(s);
    expect(s.webs).toHaveLength(1);
    endTurn(s); // 2-й хід загону
    expect(gaps()).toEqual([0, WEB_AP, WEB_AP]);
    at = s.log.length;
    endTurn(s); // кінець 2-го ходу — тенет немає
    expect(s.webs).toBeUndefined();
    expect(types(s, at)).toEqual(['web_end', 'turn']);
    endTurn(s);
    expect(gaps()).toEqual([0, 0, 0]);
    expect(s.log.filter((e) => e.type === 'web_caught')).toHaveLength(4); // лише на початку ходу загону
  });

  it('AP не нижче 0; ворогам тенета не шкодять; після зникнення Ткач кидає знову', () => {
    const { s, w, f } = arena([{ x: 10, y: 5 }], { x: 10, y: 9 });
    f[0].maxAp = 3;
    f[0].hp = f[0].maxHp = 500;
    w.firingAccuracy = 0;
    for (let k = 0; k < 20 && aiStep(s); k++);
    w.pos = { x: 10, y: 6 }; // Ткач у власних тенетах
    endTurn(s);
    expect(f[0].ap).toBe(0);
    endTurn(s);
    expect(w.ap).toBe(w.maxAp);
    const turns: number[] = [];
    for (let n = 0; n < 8; n++) {
      const at = s.log.length;
      if (s.activeSide === 'alien') for (let k = 0; k < 20 && aiStep(s); k++);
      if (types(s, at).includes('web')) turns.push(s.turn);
      endTurn(s);
    }
    expect(turns).toEqual([3, 5]); // перші — хід 1; щоразу через WEB_TURNS ходів
  });
});

describe('п70.2: «Ретранслятор» — поява', () => {
  it('дев’ятий тип, поріг 22, у кампанії — з п70.3', () => {
    expect(INCIDENT_TYPES).toHaveLength(10); // п84.2 (ADR-0371): десятий — «Заслін»
    expect(INCIDENT_TYPES[8]).toBe('ретранслятор');
    expect(RELAY_THREAT).toBe(22);
    expect(RELAY_IN_PLAY).toBe(true);
    expect([relayAllowed(60, false), relayAllowed(21), relayAllowed(22)]).toEqual([false, false, true]);
  });

  it('дозвіл не зсуває кидків: поява, район, клітинка й парний — ті самі; «Ретранслятор» — лише одиночний', () => {
    const regions = createRegions();
    let changed = 0;
    let alone = 0;
    for (let day = 2; day < 400; day++) {
      const a = rollIncident(31, day, regions, true, true, true, true, true);
      const b = rollIncident(31, day, regions, true, true, true, true, true, true);
      expect(a?.type).not.toBe('ретранслятор');
      if (a === null) {
        expect(b).toBeNull();
        continue;
      }
      expect(b).toMatchObject({ region: a.region, pos: a.pos });
      expect(b?.second).toEqual(b?.type === 'ретранслятор' ? undefined : a.second);
      if (b?.type === 'ретранслятор' && a.second !== undefined) alone++;
      if (b?.type === 'ретранслятор') changed++;
    }
    expect(changed).toBeGreaterThan(0);
    expect(alone).toBeGreaterThan(0); // EARS 17: доба з парою дає «Ретранслятор» самим
  });

  it('incidentsTick: вимкнено чи нижче 22 — байт-у-байт; від 22 з прапорцем — з’являється', () => {
    const run = (threat: number, on?: boolean): GeoEvent[] => {
      const st: IncidentsState = { list: [], nextId: 1, day: 1 };
      const log: GeoEvent[] = [];
      for (let day = 2; day < 300; day++) {
        st.list = [];
        incidentsTick(st, log, createRegions(), 4242, day * 1440, day, threat, true, true, true, on);
      }
      return log;
    };
    const has = (log: GeoEvent[]): boolean => log.some((e) => e.type === 'incident_spawned' && e.incident === 'ретранслятор');
    expect(run(21, true)).toEqual(run(21, false));
    for (const threat of [22, 60, 100]) expect(run(threat)).toEqual(run(threat, true));
    expect(has(run(100, false))).toBe(false);
    expect(has(run(22))).toBe(true);
  });

  it('сейв з інцидентом «Ретранслятора» читається, тип зберігається', () => {
    const p = createParty(11);
    p.campaign.incidents.list = [
      {
        id: 'incident9',
        type: 'ретранслятор',
        region: 'west',
        pos: regionCells('west')[0],
        spawnedAt: 0,
        expiresAt: INCIDENT_WINDOW_MINUTES,
      },
    ];
    p.campaign.incidents.nextId = 10;
    expect(deserializeParty(serializeParty(p)).campaign.incidents.list.map((i) => i.type)).toEqual(['ретранслятор']);
  });
});

function relayMission(seed = 5, region: RegionId = 'west', threat = RELAY_THREAT, n = 4): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type: 'ретранслятор', region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const squad = ['Іван', 'Олена', 'Тарас', 'Ліна', 'Марко'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
  return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat });
}

describe('п70.2: бій «Ретранслятора»', () => {
  const relay = (s: GameState) => objectiveOf(s, 'relay')!;
  const fighter = (s: GameState, id = 's1'): Unit => s.units.find((u) => u.id === id)!;
  const foes = (s: GameState): Unit[] => s.units.filter((u) => u.side === 'alien');
  const round = (s: GameState): void => {
    endTurn(s);
    endTurn(s);
  };

  it('зона: центр першим, прохідні клітинки 3 × 3 посеред мапи; вороги патрулюють до неї; бій той самий за сідом', () => {
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 4; seed++) {
        const m = relayMission(seed, region);
        const { zone, held, need } = relay(m.state);
        expect([held, need]).toEqual([0, RELAY_NEED]);
        expect(cheb(zone[0], SHARD_CENTER)).toBeLessThanOrEqual(3);
        expect(new Set(zone.map((c) => c.x + ',' + c.y)).size).toBe(zone.length);
        for (const c of zone) {
          expect(cheb(c, zone[0])).toBeLessThanOrEqual(1);
          const k = c.x + ',' + c.y;
          expect(m.state.map.blocked.has(k) || m.state.map.low?.has(k) || m.state.map.water?.has(k) || false).toBe(false);
        }
        for (const c of zone) expect(reachable(m.state.map, { x: 2, y: 2 }, [c])).toBe(true);
        expect(m.state.enemyZone).toEqual(zone);
        expect(alienPatrol(m.state)).toEqual(zone);
        expect(m.briefing).toMatchObject({ incident: 'ретранслятор', aliens: foes(m.state).length });
        expect(JSON.stringify(relayMission(seed, region).state.units)).toBe(JSON.stringify(m.state.units));
      }
  });

  it('рахунок наприкінці ходу ворогів: 3 поспіль — перемога, хоч вороги живі; кінець ходу загону не рахує', () => {
    const s = relayMission().state;
    fighter(s).pos = { ...relay(s).zone[1] };
    endTurn(s);
    expect(relay(s).held).toBe(0);
    endTurn(s);
    expect(s.log.filter((e) => e.type === 'relay_link')).toEqual([{ type: 'relay_link', held: 1, need: 3 }]);
    round(s);
    expect(missionOutcome(s)).toBe('триває');
    round(s);
    expect(relay(s).held).toBe(3);
    expect(foes(s).some((u) => u.alive)).toBe(true);
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('ворог у зоні (і невидимий привид) чи порожня зона — з нуля; подія зриву — лише коли було що зривати', () => {
    const s = relayMission().state;
    const f = fighter(s);
    f.pos = { ...relay(s).zone[1] };
    round(s);
    const ghost = makeEnemy('shadow', 'ghost', 0, relay(s).zone.at(-1)!);
    s.units.push(ghost);
    round(s);
    expect(relay(s).held).toBe(0);
    round(s);
    expect(types(s).filter((t) => t === 'relay_lost')).toHaveLength(1);
    kill([ghost]); // полеглий не заважає
    round(s);
    expect(relay(s).held).toBe(1);
    f.pos = { x: 0, y: 0 };
    round(s);
    expect(relay(s).held).toBe(0);
    expect(types(s).filter((t) => t === 'relay_lost')).toHaveLength(2);
    kill([f]);
    f.pos = { ...relay(s).zone[1] };
    round(s);
    expect(relay(s).held).toBe(0); // полеглий боєць зони не тримає
    s.units.push(Object.assign(makeCivilian(0), { pos: { ...relay(s).zone[1] } }), makeGenerator(relay(s).zone[0]));
    round(s);
    expect(relay(s).held).toBe(0); // цивільний і генератор — не бійці
  });

  it('вороги вбиті — бій триває; загін загинув — поразка; вийшов — евакуйовано', () => {
    const s = relayMission().state;
    kill(foes(s));
    expect(missionOutcome(s)).toBe('триває');
    kill(s.units.filter((u) => u.side === 'player'));
    expect(missionOutcome(s)).toBe('поразка');
    const out = relayMission().state;
    for (const u of out.units.filter((x) => x.side === 'player')) evacuate(out, u.id);
    expect(missionOutcome(out)).toBe('евакуйовано');
  });

  it('підкріплення: ⚑ після 2-го ходу ворогів, один ворог на початку 3-го — не Ткач і не інший з SOLO_KINDS', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = relayMission(seed, 'west', 100).state;
      const n = s.units.length;
      const ids = new Set(s.units.map((u) => u.id));
      round(s);
      expect(types(s)).not.toContain('reinforce_warn');
      round(s);
      expect(types(s).filter((t) => t === 'reinforce_warn')).toHaveLength(1);
      expect(s.units).toHaveLength(n);
      endTurn(s);
      expect(s.units).toHaveLength(n + 1);
      expect(ids.has(s.units.at(-1)!.id)).toBe(false);
      expect(SOLO_KINDS).not.toContain(s.units.at(-1)!.kind);
      for (let k = 0; k < 6; k++) endTurn(s);
      expect(s.units).toHaveLength(n + 1);
      expect(objectiveWaves(s)).toHaveLength(1);
    }
    const g = createGame({ map: openMap(), units: [makeSoldier('s1', 'Іван')] });
    const rule = waveRule(g, 7, 'ash', 100, 1, 0, 1, 0x1234);
    expect(Array.from({ length: 200 }, (_, k) => rule.make(k, { x: 19, y: 19 }).kind)).not.toContain('weaver');
  });

  it('бот без видимого ворога: один тримає центр зони в дозорі, решта — поруч; так само «Авто» з «Позицією»', () => {
    for (const auto of [false, true]) {
      const s = relayMission(3, 'east').state;
      s.units = s.units.filter((u) => u.side === 'player');
      objectiveWaves(s)[0].done = true;
      const demo = new DemoSteps(80, 'cover');
      if (auto) while (!demo.step(s).over);
      else
        for (let k = 0; k < 30 && missionOutcome(s) === 'триває'; k++) {
          botTurn(s, undefined, 'cover');
          endTurn(s);
        }
      const { zone } = relay(s);
      expect(missionOutcome(s)).toBe('перемога');
      expect(s.units.filter((u) => u.pos.x === zone[0].x && u.pos.y === zone[0].y)).toHaveLength(1);
      expect(types(s)).not.toContain('relay_lost');
      for (const u of s.units) expect(Math.min(...zone.map((z) => cheb(z, u.pos))), u.id).toBeLessThanOrEqual(2);
      expect(s.units.filter((u) => zone.some((z) => cheb(z, u.pos) === 0)).length).toBeLessThan(s.units.length);
      const at = s.log.map((e) => e.type).lastIndexOf('overwatch');
      expect(at).toBeGreaterThan(-1);
      const last = s.log
        .slice(0, at)
        .map((e) => e.type)
        .lastIndexOf('turn');
      expect(types(s, last).filter((t) => t === 'overwatch')).toHaveLength(s.units.length); // останній хід — усі в дозорі
    }
  });

  it('боєць у куті зони без нікого в центрі переходить у центр; той, хто поруч, до зони не йде', () => {
    const s = relayMission(3, 'east').state;
    const { zone } = relay(s);
    const mate = fighter(s, 's2'); // ходить першим: у зоні вже є свій
    s.units = [mate, fighter(s)];
    fighter(s).pos = { ...zone.at(-1)! };
    const ring = [-3, -2, 2, 3].flatMap((dy) => [-2, 0, 2].map((dx) => ({ x: zone[0].x + dx, y: zone[0].y + dy })));
    mate.pos = ring.find((c) => reachable(s.map, { x: 2, y: 2 }, [c]))!;
    const from = { ...mate.pos };
    botTurn(s);
    expect(mate.pos).toEqual(from);
    expect(fighter(s).pos).toEqual(zone[0]);
    expect(fighter(s).overwatch).toBe(true);
  });

  it('невидимий привид у куті зони бота не заводить у тупик: з центра його видно', () => {
    const s = relayMission(3, 'east').state;
    s.units = s.units.filter((u) => u.side === 'player');
    objectiveWaves(s)[0].done = true;
    const ghost = makeEnemy('shadow', 'ghost', 0, relay(s).zone.at(-1)!);
    ghost.maxAp = ghost.ap = 0; // стоїть і мовчить
    s.units.push(ghost);
    expect(autoBattle(s, 80).outcome).toBe('перемога');
    expect(ghost.alive).toBe(false);
  });

  it('бот доводить бій до кінця без тупиків, зокрема з Ткачем у складі', () => {
    let won = 0;
    let webs = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 3; seed++) {
        const s = relayMission(seed, region, 30).state;
        const last = s.units.map((u) => u.side).lastIndexOf('alien');
        s.units[last] = makeEnemy('weaver', s.units[last].id, 0, s.units[last].pos, seed);
        const r = autoBattle(s, 400, undefined, seed % 2 === 0 ? 'cover' : false);
        expect(r.outcome, region + seed).not.toBe('триває');
        if (r.outcome === 'перемога') won++;
        webs += types(s).filter((t) => t === 'web').length;
      }
    expect(won).toBeGreaterThan(0);
    expect(webs).toBeGreaterThan(0);
  }, 60_000);
});
