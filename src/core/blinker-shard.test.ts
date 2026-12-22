// src/core/blinker-shard.test.ts
// п63.2 (Т.615; ADR-0323, рішення власника «Як радиш · фаза»): ядро Фази 63 — ворог «Мерехтун» (стрибок крізь стіни у
// фланг, дозор по стрибку не стріляє, один на бій, пул із загрози 36) і інцидент «Уламок Розриву» (з загрози 28: уламок
// посеред мапи, носій −2 AP на хід, доніс до зони висадки — перемога, упав — уламок на його клітинці). Гравцеві
// видно з п63.3 (Т.616 увімкнув прапорці BLINKER_IN_PLAY і SHARD_IN_PLAY); тести задають їх явно.

import { aiStep } from './ai';
import { autoBattle, botTurn } from './ai-bot';
import { gateMix } from './assault';
import { beyondKinds } from './beyond';
import {
  SHARD_CARRY_AP,
  SHARD_PICK_AP,
  createGame,
  endTurn,
  makeUnit,
  pickShard,
  setOverwatch,
  shardBlock,
  shardCell,
  type GameMap,
  type GameState,
  type Unit,
} from './combat';
import {
  BLINK_AP,
  BLINK_RANGE,
  BLINKER_IN_PLAY,
  ENEMY_KINDS,
  ENEMY_ORDER,
  SOLO_KINDS,
  enemyMix,
  kindsForThreat,
  makeEnemy,
  shardMix,
} from './enemies';
import { createGeoGame, type GeoEvent } from './geo';
import {
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  SHARD_IN_PLAY,
  SHARD_THREAT,
  incidentsTick,
  regionCells,
  rollIncident,
  shardAllowed,
  type IncidentsState,
} from './incidents';
import { SHARD_CENTER, createIncidentMission, makeSoldier, missionOutcome, waveRule, type Mission } from './mission';
import { objectiveOf } from './objective';
import { createRegions, REGION_IDS, type RegionId } from './regions';
import { RuleError } from './rules';
import { createParty, deserializeParty, serializeParty } from './save';
import { describe, expect, it } from 'vitest';

const openMap = (blocked: string[] = []): GameMap => ({ width: 20, height: 20, blocked: new Set(blocked) });

describe('п63.2: «Мерехтун» — тип і склад боїв', () => {
  it('числа ADR-0323 п. 1, 10: HP 6, AP 12, розряд на 4, точність 0,55, без броні, із загрози 36; один на бій', () => {
    expect(ENEMY_KINDS.blinker).toMatchObject({ name: 'Мерехтун', hp: 6, ap: 12, accuracy: [0.55], armor: 0, fromThreat: 36 });
    expect(ENEMY_KINDS.blinker.weapon.range).toBe(4);
    expect(ENEMY_KINDS.blinker.weapon.only).toEqual(['snap', 'aimed']);
    expect([BLINK_RANGE, BLINK_AP]).toEqual([5, 4]);
    expect(ENEMY_ORDER.indexOf('blinker')).toBe(8); // п70.2: десятий — Ткач
    expect(SOLO_KINDS).toContain('blinker');
    expect(BLINKER_IN_PLAY).toBe(true); // п63.3 (Т.616): увімкнено разом з назвою й карткою
    const u = makeEnemy('blinker', 'a1', 0, { x: 1, y: 1 });
    expect(u).toMatchObject({ kind: 'blinker', hp: 6, maxHp: 6, ap: 12, maxAp: 12, firingAccuracy: 0.55 });
    expect(u.armor).toBeUndefined();
  });

  it('нижче 36 склад той самий з Мерехтуном у грі й без нього (місія, Брама, вилазка «по той бік»)', () => {
    for (let t = 0; t < 36; t++) {
      expect(kindsForThreat(t, true)).toEqual(kindsForThreat(t, false));
      expect(beyondKinds(t, true)).toEqual(beyondKinds(t, false));
    }
    expect(beyondKinds(0, false)).toEqual(ENEMY_ORDER.filter((k) => k !== 'blinker' && k !== 'weaver')); // «увесь бестіарій» як до п63.2
    for (let seed = 0; seed < 50; seed++) {
      expect(enemyMix(kindsForThreat(35, true), 6, seed)).toEqual(enemyMix(kindsForThreat(35, false), 6, seed));
      expect(gateMix(beyondKinds(20, true), seed, 9)).toEqual(gateMix(beyondKinds(20, false), seed, 9));
    }
  });

  it('з 36 — у пулі місій і вилазок, не більше одного на бій', () => {
    let seen = 0;
    for (let seed = 0; seed < 300; seed++) {
      for (const kinds of [enemyMix(kindsForThreat(36, true), 8, seed), gateMix(beyondKinds(36, true), seed, 10)]) {
        const n = kinds.filter((k) => k === 'blinker').length;
        expect(n).toBeLessThanOrEqual(1);
        seen += n;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('у хвилю підкріплень Мерехтун не йде (як привид і заклинач)', () => {
    const s = createGame({ map: openMap(), units: [makeSoldier('s1', 'Іван')] });
    const rule = waveRule(s, 7, 'ash', 100, 1, 0, 1, 0x1234);
    const kinds = Array.from({ length: 200 }, (_, k) => rule.make(k, { x: 19, y: 19 }).kind ?? 'demon');
    expect(kinds).not.toContain('blinker');
    expect(kinds).not.toContain('shadow');
  });
});

describe('п63.2: стрибок Мерехтуна', () => {
  // Боєць у (10, 2) у дозорі; Мерехтун у (10, 9) — за 7 клітинок, з місця ціль поза дальністю 4. Між ними — безодня на
  // всю ширину (рядок 6, шар `water`: непрохідна, але прозора): пішки не дійти, бійця видно — стрибок крізь неї.
  const chasm = (): GameMap => ({ ...openMap(), water: new Set(Array.from({ length: 20 }, (_, x) => x + ',6')) });
  function arena(extra: Partial<Unit> = {}): { s: GameState; b: Unit; f: Unit } {
    const f = makeUnit({ id: 's1', side: 'player', pos: { x: 10, y: 2 } });
    const b = Object.assign(makeEnemy('blinker', 'a1', 0, { x: 10, y: 9 }), extra);
    const s = createGame({ map: chasm(), units: [f, b], cover: true });
    setOverwatch(s, f.id);
    endTurn(s);
    return { s, b, f };
  }

  it('стрибає не далі 5 клітинок на вільну прохідну клітинку, звідки ціль відкрита; дозор не стріляє; −4 AP', () => {
    const { s, b, f } = arena();
    const from = { ...b.pos };
    const at = s.log.length;
    expect(aiStep(s)).toBe(true);
    const e = s.log[at];
    expect(e).toEqual({ type: 'blink', unitId: 'a1', from, to: b.pos });
    expect(Math.max(Math.abs(b.pos.x - from.x), Math.abs(b.pos.y - from.y))).toBeLessThanOrEqual(BLINK_RANGE);
    expect(Math.max(Math.abs(b.pos.x - f.pos.x), Math.abs(b.pos.y - f.pos.y))).toBeLessThanOrEqual(b.weapon.range);
    expect(s.map.blocked.has(b.pos.x + ',' + b.pos.y)).toBe(false);
    expect(b.pos.y).toBeLessThan(6); // по той бік безодні
    expect(b.ap).toBe(b.maxAp - BLINK_AP);
    expect(f.overwatch).toBe(true); // дозор не витрачено — по стрибку не стріляли
    expect(s.log.slice(at).some((x) => x.type === 'shot')).toBe(false);
  });

  it('крізь непрозору стіну: бійця бачить інший ворог (огляд спільний) — стрибок на той бік стіни', () => {
    const f = makeUnit({ id: 's1', side: 'player', pos: { x: 10, y: 2 } });
    const b = makeEnemy('blinker', 'a1', 0, { x: 10, y: 9 });
    const eye = makeEnemy('demon', 'a2', 0, { x: 15, y: 3 });
    const wall = Array.from({ length: 20 }, (_, x) => x + ',6');
    const s = createGame({ map: openMap(wall), units: [f, b, eye], cover: true });
    endTurn(s);
    expect(aiStep(s)).toBe(true);
    expect(s.log.at(-1)).toMatchObject({ type: 'blink', unitId: 'a1' });
    expect(b.pos.y).toBeLessThan(6);
  });

  it('з flankCover («легкий», «норма») — лише на клітинку з власним укриттям: на голій мапі стрибка немає', () => {
    const { s } = arena();
    s.flankCover = true;
    for (let k = 0; k < 50 && aiStep(s); k++);
    expect(s.log.some((x) => x.type === 'blink')).toBe(false);
  });

  it('раз на хід: далі — постріл з нової клітинки, другого стрибка немає', () => {
    const { s } = arena();
    for (let k = 0; k < 50 && aiStep(s); k++);
    const blinks = s.log.filter((x) => x.type === 'blink');
    expect(blinks).toHaveLength(1);
    expect(s.log.some((x) => x.type === 'shot' && x.shooterId === 'a1')).toBe(true);
  });

  it('без видимого бійця, пораненим чи без AP на стрибок і постріл — не стрибає', () => {
    const quiet = (s: GameState): boolean => {
      for (let k = 0; k < 50 && aiStep(s); k++);
      return !s.log.some((x) => x.type === 'blink');
    };
    expect(quiet(arena({ hp: 3 }).s), 'поранений').toBe(true); // HP ≤ половини — поведінка демона (відступ)
    const low = arena();
    low.b.ap = BLINK_AP + 2; // на стрибок є, на постріл після нього (3 AP) — ні
    expect(quiet(low.s), 'AP').toBe(true);
    const far = arena();
    far.f.pos = { x: 1, y: 19 };
    far.s.map = openMap(['2,18', '2,19', '1,18', '0,18', '3,18', '3,19', '0,17', '1,17', '2,17', '3,17']);
    expect(quiet(far.s), 'не видно').toBe(true);
  });

  // п63.5 (ADR-0323 п. 19, лишено з п63.2): хмара «Димової шашки» (ADR-0243) — закривач огляду й лінії для обох
  // сторін, у хмарі видно лише впритул. Стрибок окремого правила для диму не має: ціль — лише видимий боєць, клітинка —
  // лише та, з якої ціль відкрита (`hasLineOfSight` зважає на хмару), тож у хмару Мерехтун стрибає лише впритул до бійця.
  describe('у диму', () => {
    const cloud = (s: GameState): void => {
      const cells = [3, 4, 5].flatMap((y) => Array.from({ length: 20 }, (_, x) => ({ x, y })));
      s.smoke = [{ cells, left: 2, side: 'player' }];
    };
    function smoky(blinkerY: number): { s: GameState; b: Unit; f: Unit } {
      const f = makeUnit({ id: 's1', side: 'player', pos: { x: 10, y: 2 } });
      const b = makeEnemy('blinker', 'a1', 0, { x: 10, y: blinkerY });
      const eye = makeEnemy('demon', 'a2', 0, { x: 16, y: 1 }); // бачить бійця поза хмарою
      const s = createGame({ map: openMap(), units: [f, b, eye], cover: true });
      cloud(s);
      endTurn(s);
      return { s, b, f };
    }
    const firstBlink = (s: GameState) => {
      for (let k = 0; k < 50 && aiStep(s); k++);
      return s.log.find((x) => x.type === 'blink');
    };

    it('боєць за хмарою: лінія з-за неї закрита, у хмарі (не впритул) ціль не відкрита — стрибка немає', () => {
      const { s } = smoky(9); // досяжні рядки 4–14: 4–5 — у хмарі, далі — за нею
      expect(firstBlink(s)).toBeUndefined();
    });

    it('у хмару — лише впритул до бійця', () => {
      const { s, b, f } = smoky(8); // досяжний рядок 3 — у хмарі, поруч із бійцем
      const e = firstBlink(s);
      expect(e).toMatchObject({ type: 'blink', unitId: 'a1', to: { y: 3 } });
      expect(e && e.type === 'blink' ? Math.max(Math.abs(e.to.x - f.pos.x), Math.abs(e.to.y - f.pos.y)) : -1).toBe(1);
      expect(b.alive).toBe(true);
    });

    it('боєць у хмарі не впритул до ворогів — невидимий, стрибка немає', () => {
      // край хмари (рядок 5), лінія до Мерехтуна вільна; поза дальністю розряду, у межах стрибка — ховає лише «впритул»
      const { s, f } = smoky(10);
      f.pos = { x: 10, y: 5 };
      s.units = s.units.filter((u) => u.id !== 'a2');
      expect(firstBlink(s)).toBeUndefined();
    });
  });

  it('той самий бій — той самий стрибок (без RNG і годинника)', () => {
    const run = (): string => {
      const { s } = arena();
      for (let k = 0; k < 50 && aiStep(s); k++);
      return JSON.stringify(s.log);
    };
    expect(run()).toBe(run());
  });
});

describe('п63.2: «Уламок Розриву» — поява', () => {
  it('восьмий тип, поріг 28, у кампанії увімкнено (п63.3)', () => {
    expect(INCIDENT_TYPES.indexOf('уламок')).toBe(7); // п70.2: дев'ятий — «Ретранслятор»
    expect(SHARD_THREAT).toBe(28);
    expect(SHARD_IN_PLAY).toBe(true);
    expect(shardAllowed(60)).toBe(true);
    expect(shardAllowed(60, false)).toBe(false);
    expect(shardAllowed(27, true)).toBe(false);
    expect(shardAllowed(28, true)).toBe(true);
  });

  it('дозвіл «Уламка» не зсуває кидків: поява, район, клітинка й парний — ті самі, міняється лише тип першого', () => {
    const regions = createRegions();
    let changed = 0;
    for (let day = 2; day < 200; day++) {
      const a = rollIncident(31, day, regions, true, true, true, true);
      const b = rollIncident(31, day, regions, true, true, true, true, true);
      expect(a?.type).not.toBe('уламок');
      if (a === null) {
        expect(b).toBeNull();
        continue;
      }
      expect(b).toMatchObject({ region: a.region, pos: a.pos });
      expect(b?.second).toEqual(a.second);
      if (b?.type !== a.type) changed++;
    }
    expect(changed).toBeGreaterThan(0);
  });

  it('incidentsTick: нижче 28 — байт-у-байт як без «Уламка»; від 28 — з’являється; другим у парі не буває', () => {
    const run = (threat: number, on: boolean): GeoEvent[] => {
      const st: IncidentsState = { list: [], nextId: 1, day: 1 };
      const log: GeoEvent[] = [];
      for (let day = 2; day < 300; day++) {
        st.list = [];
        incidentsTick(st, log, createRegions(), 4242, day * 1440, day, threat, true, true, on);
      }
      return log;
    };
    expect(run(27, true)).toEqual(run(27, false));
    expect(run(28, true).some((e) => e.type === 'incident_spawned' && e.incident === 'уламок')).toBe(true);
    for (let day = 2; day < 400; day++) {
      const r = rollIncident(77, day, createRegions(), true, true, true, true, true);
      if (r?.second) expect(INCIDENT_TYPES.slice(0, 4)).toContain(r.second.type);
    }
  });

  it('сейв з інцидентом «Уламка» читається, тип зберігається', () => {
    const p = createParty(11);
    p.campaign.incidents.list = [
      { id: 'incident9', type: 'уламок', region: 'west', pos: regionCells('west')[0], spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES },
    ];
    p.campaign.incidents.nextId = 10;
    expect(deserializeParty(serializeParty(p)).campaign.incidents.list.map((i) => i.type)).toEqual(['уламок']);
  });
});

describe('п63.2: бій «Уламка Розриву»', () => {
  function shardMission(seed = 5, region: RegionId = 'west', threat = SHARD_THREAT, n = 4): Mission {
    const geo = createGeoGame({ seed });
    geo.minute = seed * 30;
    const incidents: IncidentsState = {
      list: [{ id: 'incident' + seed, type: 'уламок', region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
      nextId: seed + 1,
      day: 1,
    };
    const squad = ['Іван', 'Олена', 'Тарас', 'Ліна', 'Марко'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
    return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat });
  }
  const fighter = (s: GameState, id = 's1'): Unit => s.units.find((u) => u.id === id)!;
  const kill = (us: Unit[]): void => us.forEach((u) => Object.assign(u, { alive: false, hp: 0 }));

  it('склад — звичайний, останнє місце — Мерехтун, інших Мерехтунів немає (і з 36)', () => {
    for (const threat of [28, 36, 60])
      for (let seed = 1; seed <= 20; seed++) {
        const kinds = shardMix(threat, 5, seed);
        expect(kinds).toHaveLength(5);
        expect(kinds.at(-1)).toBe('blinker');
        expect(kinds.filter((k) => k === 'blinker')).toHaveLength(1);
      }
    expect(shardMix(40, 0, 1)).toEqual([]);
  });

  it('уламок посеред мапи на прохідній клітинці; зона доставки — зона висадки; бій той самий за сідом', () => {
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 4; seed++) {
        const m = shardMission(seed, region);
        const o = objectiveOf(m.state, 'shard')!;
        expect(o.carrier).toBeUndefined();
        expect(o.zone).toEqual(m.state.evacZone);
        expect(m.state.map.blocked.has(o.pos.x + ',' + o.pos.y)).toBe(false);
        expect(Math.max(Math.abs(o.pos.x - SHARD_CENTER.x), Math.abs(o.pos.y - SHARD_CENTER.y))).toBeLessThanOrEqual(3);
        expect(m.state.units.filter((u) => u.kind === 'blinker')).toHaveLength(1);
        expect(m.briefing).toMatchObject({ incident: 'уламок' });
        expect(JSON.stringify(shardMission(seed, region).state.units)).toBe(JSON.stringify(m.state.units));
      }
  });

  it('підібрати: лише на клітинці уламка й за 2 AP; носій має −2 AP з наступного свого ходу', () => {
    const s = shardMission().state;
    const o = objectiveOf(s, 'shard')!;
    const f = fighter(s);
    expect(shardBlock(s, f)).toBe('cell');
    expect(() => pickShard(s, f.id)).toThrow(RuleError);
    f.pos = { ...o.pos };
    f.ap = SHARD_PICK_AP - 1;
    expect(shardBlock(s, f)).toBe('ap');
    f.ap = f.maxAp;
    expect(shardBlock(s, f)).toBeNull();
    pickShard(s, f.id);
    expect(f.ap).toBe(f.maxAp - SHARD_PICK_AP);
    expect(o.carrier).toBe(f.id);
    expect(s.log.at(-1)).toEqual({ type: 'shard_pick', unitId: f.id, pos: f.pos });
    expect(s.enemyZone).toEqual(o.zone); // бот загону без ворога в полі зору — до зони, за носієм
    expect(shardBlock(s, fighter(s, 's2'))).toBe('none'); // несе живий — іншому не підібрати
    endTurn(s);
    endTurn(s);
    expect(f.ap).toBe(f.maxAp - SHARD_CARRY_AP);
    expect(fighter(s, 's2').ap).toBe(fighter(s, 's2').maxAp);
  });

  it('носій упав — уламок на його клітинці, підібрати може інший', () => {
    const s = shardMission().state;
    const o = objectiveOf(s, 'shard')!;
    const f = fighter(s);
    f.pos = { ...o.pos };
    pickShard(s, f.id);
    f.pos = { x: o.pos.x - 1, y: o.pos.y };
    kill([f]);
    expect(shardCell(s)).toEqual(f.pos);
    const g = fighter(s, 's2');
    g.pos = { ...f.pos };
    expect(shardBlock(s, g)).toBeNull();
    pickShard(s, g.id);
    expect(o.carrier).toBe(g.id);
  });

  it('носій на клітинці зони висадки — перемога, хоч вороги живі; вороги вбиті — бій триває; загін загинув — поразка', () => {
    const s = shardMission().state;
    const o = objectiveOf(s, 'shard')!;
    const f = fighter(s);
    kill(s.units.filter((u) => u.side === 'alien'));
    expect(missionOutcome(s)).toBe('триває');
    f.pos = { ...o.pos };
    pickShard(s, f.id);
    expect(missionOutcome(s)).toBe('триває');
    f.pos = { ...o.zone[0] };
    expect(missionOutcome(s)).toBe('перемога');
    const lost = shardMission().state;
    kill(lost.units.filter((u) => u.side === 'player'));
    expect(missionOutcome(lost)).toBe('поразка');
  });

  it('бот: носій на зоні висадки далі не ходить', () => {
    const s = shardMission().state;
    const o = objectiveOf(s, 'shard')!;
    const f = fighter(s);
    f.pos = { ...o.pos };
    pickShard(s, f.id);
    f.pos = { ...o.zone[0] };
    f.ap = f.maxAp;
    botTurn(s);
    expect(f.pos).toEqual(o.zone[0]);
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('бот загону доводить бій «Уламка» до кінця без тупиків', () => {
    let won = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 3; seed++) {
        const m = shardMission(seed, region, 30);
        const r = autoBattle(m.state, 400);
        expect(r.outcome, region + seed).not.toBe('триває');
        if (r.outcome === 'перемога') won++;
      }
    expect(won).toBeGreaterThan(0);
  }, 60_000);
});
