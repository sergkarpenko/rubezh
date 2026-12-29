// src/core/cordon.test.ts
// п84.2 (Т.802; ADR-0371, вибір власника 29.12.2026; п84.4 — ADR-0372 і бот): ядро місії «Заслін» — десятий тип інциденту за прапорцем, генератор посеред
// мапи, три хвилі з двома ⚑ (один хибний), апарати від місії на один бій. EARS 1–18, 26.

import { describe, expect, it } from 'vitest';
import { DemoSteps, autoBattle, botTurn, larkSpot, moleSpot } from './ai-bot';
import {
  SKYLARK_VISION,
  createGame,
  distance,
  endTurn,
  evacuate,
  isImpassable,
  launchMole,
  launchSkylark,
  moveUnit,
  noteRifts,
  pendingRiftSpots,
  resolveAttack,
  sideSees,
  steamJet,
  throwGrenade,
  throwSmoke,
  unitAt,
  type GameEvent,
  type GameState,
  type ReinforceRule,
  type StatefulRng,
  type Unit,
  type Vec2,
} from './combat';
import { SOLO_KINDS, makeEnemy } from './enemies';
import { createGeoGame, type GeoEvent } from './geo';
import {
  CORDON_IN_PLAY,
  CORDON_THREAT,
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  cordonAllowed,
  incidentsTick,
  regionCells,
  rollIncident,
  type IncidentType,
  type IncidentsState,
} from './incidents';
import { useBlink } from './loot';
import { findPath } from './map';
import {
  ALIEN_SPAWN,
  CORDON_GENERATOR_HP,
  CORDON_WAVES,
  CORDON_WAVES_AFTER,
  DEFENSE_TURNS,
  GENERATOR_ARMOR,
  createIncidentMission,
  districtMap,
  makeSoldier,
  missionOutcome,
  reachable,
  textSeed,
  waveRule,
  type CreateMissionOptions,
  type Mission,
} from './mission';
import { objectiveOf, objectiveWaves } from './objective';
import { REGION_IDS, createRegions, type RegionId } from './regions';
import { SAVE_VERSION, createParty, deserializeParty, serializeParty } from './save';
import { WEAPONS } from './weapons';
import { createWorkshop, deployConsumables, equipItem, removeLostEquipment, settleConsumables } from './workshop';

const at = (x: number, y: number): Vec2 => ({ x, y });
const key = (c: Vec2): string => c.x + ',' + c.y;
const CENTER = at(10, 10);
const crew = (n: number): Unit[] =>
  ['Іван', 'Олена', 'Тарас', 'Ліна', 'Марко'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));

function mission(type: IncidentType, seed = 5, region: RegionId = 'west', opts: CreateMissionOptions = {}): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const list = [{ id: 'incident' + seed, type, region, pos: at(0, 0), spawnedAt: 0, expiresAt: 720 }];
  return createIncidentMission(geo, { list, nextId: seed + 1, day: 1 }, 'incident' + seed, {
    squad: crew(4),
    threat: CORDON_THREAT,
    ...opts,
  });
}
const cordon = (seed?: number, region?: RegionId, opts?: CreateMissionOptions): GameState => mission('заслін', seed, region, opts).state;
const seedOf = (seed: number): number => textSeed('incident' + seed + ':' + seed * 30);
const fighters = (s: GameState): Unit[] => s.units.filter((u) => u.side === 'player' && u.alive && !u.objective);
const foes = (s: GameState): Unit[] => s.units.filter((u) => u.side === 'alien' && u.alive);
const kill = (us: Unit[]): void => us.forEach((u) => Object.assign(u, { alive: false, hp: 0 }));
const round = (s: GameState): void => {
  endTurn(s);
  endTurn(s);
};
const of = <T extends GameEvent['type']>(s: GameState, type: T): Extract<GameEvent, { type: T }>[] =>
  s.log.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const rngState = (s: GameState): unknown => (s.rng as StatefulRng).state;
const first = (s: GameState): ReinforceRule => objectiveWaves(s)[0];
const pairOf = (w: ReinforceRule): Vec2[] => [w.cells![0], w.fake!];

// Арена: відкрите поле, загін у коробці стін 7 × 7 довкола генератора — краю мапи не бачить ніхто
function boxed(open: string[] = [], opts?: CreateMissionOptions): GameState {
  const s = cordon(5, 'west', opts);
  const box = new Set<string>();
  for (let y = 7; y <= 13; y++) for (let x = 7; x <= 13; x++) if (distance(at(x, y), CENTER) === 3) box.add(x + ',' + y);
  for (const c of open) box.delete(c);
  s.map = { width: 20, height: 20, blocked: box };
  return s;
}
// Лишає прохідними на краю мапи лише клітинки cells
function onlyEdge(s: GameState, cells: Vec2[]): void {
  const blocked = new Set(s.map.blocked);
  for (let i = 0; i < 20; i++) for (const c of [at(i, 0), at(i, 19), at(0, i), at(19, i)]) blocked.add(key(c));
  for (const c of cells) blocked.delete(key(c));
  s.map = { ...s.map, blocked };
}
// Хвиля вже попередила: справжня клітинка rift, хибна fake
function warned(s: GameState, rift: Vec2, fake: Vec2): ReinforceRule {
  const w = first(s);
  w.cells = Array.from({ length: w.count }, () => ({ ...rift }));
  w.fake = { ...fake };
  w.turns = w.warnAfter;
  return w;
}

describe('«Заслін»: місце в кампанії (EARS 1, 2, 26)', () => {
  it('десятий тип, останній у переліку, поріг 15; у кампанії ввімкнено з п84.4', () => {
    expect(INCIDENT_TYPES).toHaveLength(10);
    expect(INCIDENT_TYPES.at(-1)).toBe('заслін');
    expect([CORDON_THREAT, CORDON_IN_PLAY]).toEqual([15, true]);
    expect([cordonAllowed(15), cordonAllowed(14), cordonAllowed(100, false)]).toEqual([true, false, false]);
  });

  it('дозвіл не зсуває кидків: поява, район, клітинка й парний — ті самі; перший у парі буває, другий — ніколи', () => {
    const regions = createRegions();
    let alone = 0;
    let paired = 0;
    for (let day = 2; day < 600; day++) {
      const a = rollIncident(31, day, regions, true, true);
      const b = rollIncident(31, day, regions, true, true, false, false, false, false, true);
      expect(a?.type).not.toBe('заслін');
      if (a === null) {
        expect(b).toBeNull();
        continue;
      }
      expect(b).toMatchObject({ region: a.region, pos: a.pos });
      expect(b?.second).toEqual(a.second);
      if (b?.type !== 'заслін') continue;
      if (b.second) paired++;
      else alone++;
    }
    expect(alone).toBeGreaterThan(0);
    expect(paired).toBeGreaterThan(0);
  });

  it('частка — рівна з дозволених: на загрозі 15 з п’яти типів — п’ята частина', () => {
    const count: Record<string, number> = {};
    let n = 0;
    for (let seed = 1; seed <= 60; seed++)
      for (let day = 2; day < 60; day++) {
        const r = rollIncident(seed, day, createRegions(), false, false, false, false, false, false, true);
        if (r === null) continue;
        n++;
        count[r.type] = (count[r.type] ?? 0) + 1;
      }
    expect(Object.keys(count).sort()).toEqual([...INCIDENT_TYPES.slice(0, 4), 'заслін'].sort());
    for (const c of Object.values(count)) expect(Math.abs(c / n - 0.2)).toBeLessThan(0.04);
  });

  it('incidentsTick: нижче 15 чи вимкнено — байт у байт; від 15 (типово ввімкнено) — з’являється', () => {
    const run = (threat: number, on?: boolean): GeoEvent[] => {
      const st: IncidentsState = { list: [], nextId: 1, day: 1 };
      const log: GeoEvent[] = [];
      for (let day = 2; day < 300; day++) {
        st.list = [];
        incidentsTick(st, log, createRegions(), 4242, day * 1440, day, threat, true, true, true, true, on);
      }
      return log;
    };
    const has = (log: GeoEvent[]): boolean => log.some((e) => e.type === 'incident_spawned' && e.incident === 'заслін');
    expect(run(14)).toEqual(run(14, false));
    for (const threat of [15, 60, 100]) expect(run(threat)).toEqual(run(threat, true));
    expect([has(run(100, false)), has(run(15))]).toEqual([false, true]);
  });

  it('сейв з інцидентом «Заслону» читається, тип зберігається; версія — 9', () => {
    const p = createParty(11);
    p.campaign.incidents.list = [
      { id: 'incident9', type: 'заслін', region: 'west', pos: regionCells('west')[0], spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES },
    ];
    p.campaign.incidents.nextId = 10;
    expect(SAVE_VERSION).toBe(9);
    expect(deserializeParty(serializeParty(p)).campaign.incidents.list.map((i) => i.type)).toEqual(['заслін']);
  });
});

describe('«Заслін»: поле (EARS 3, 5)', () => {
  it('генератор «Оборони» в центрі, загін — на клітинках поруч, вони ж — зона евакуації; ворогів і пасток немає', () => {
    for (const region of REGION_IDS)
      for (const seed of [1, 2, 3]) {
        const s = cordon(seed, region, { squad: crew(5) });
        const gen = s.units.find((u) => u.objective)!;
        expect(gen).toMatchObject({
          pos: CENTER,
          hp: CORDON_GENERATOR_HP,
          maxHp: CORDON_GENERATOR_HP,
          armor: GENERATOR_ARMOR,
          side: 'player',
        });
        expect(objectiveOf(s, 'defense')).toMatchObject({ id: gen.id, turns: DEFENSE_TURNS });
        expect(s.units).toHaveLength(6);
        const ring = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => at(10 + dx, 10 + dy))).filter((c) => distance(c, CENTER) === 1);
        expect(s.evacZone!.map(key).sort()).toEqual(ring.map(key).sort());
        for (const u of fighters(s)) expect(s.evacZone!.map(key)).toContain(key(u.pos));
        expect(new Set(s.units.map((u) => key(u.pos))).size).toBe(6);
        expect([s.traps, s.reinforce]).toEqual([undefined, undefined]);
      }
  });

  it('квадрат 5 × 5 вільний від стін, перешкод, води, бочок і балконів; решта мапи — мапа району того самого сіду', () => {
    const cleared = new Set<string>();
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 40; seed++) {
        const { map } = cordon(seed, region);
        const raw = districtMap(region, seedOf(seed));
        for (const layer of ['blocked', 'low', 'water', 'barrels', 'balconies'] as const) {
          const near = (k: string): boolean => distance(at(...(k.split(',').map(Number) as [number, number])), CENTER) <= 2;
          const was = [...(raw[layer] ?? [])];
          expect([...(map[layer] ?? [])]).toEqual(was.filter((k) => !near(k)));
          expect(map[layer] === undefined).toBe(raw[layer] === undefined);
          if (was.some(near)) cleared.add(layer);
        }
        expect([map.vision, map.lit, map.lamps]).toEqual([raw.vision, raw.lit, raw.lamps]);
      }
    expect([...cleared].sort()).toEqual(['balconies', 'barrels', 'blocked', 'low']); // розчищати було що; вода лежить лише біля південного краю
  });

  it('з кожного краю, де може відкритись розрив, є дорога до генератора — на мапах усіх районів', () => {
    let picked = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 30; seed++) {
        const s = cordon(seed, region);
        // дорогою демонів — без діагоналей повз кути, у зворотний бік так само прохідною
        expect(reachable(s.map, ALIEN_SPAWN[0], [at(10, 9)])).toBe(true);
        if (seed > 6) continue;
        const w = first(s);
        const cells = [...w.pick(s, 1), ...(w.fake ? [w.fake] : [])];
        picked += cells.length;
        for (const c of cells) expect(reachable(s.map, c, [at(10, 9)])).toBe(true);
      }
    expect(picked).toBeGreaterThan(40); // з 48: 4 райони × 6 сідів × 2 клітинки; на решті мап досить дороги з зони ворогів: `pick` бере лише досяжне з неї
  });

  it('бойового RNG побудова не чіпає; той самий сід — той самий бій', () => {
    expect(rngState(cordon())).toEqual(rngState(mission('порятунок').state));
    const play = (): string => {
      const s = cordon(7, 'east');
      autoBattle(s, 60);
      return JSON.stringify([s.log, s.units, rngState(s)]);
    };
    expect(play()).toBe(play());
  });
});

describe('«Заслін»: три хвилі (EARS 4, 5, 9)', () => {
  it('3, 2 і 3; за п’ятого бійця +1, «НГ+» — у першій; брифінг рахує ворогів усіх хвиль', () => {
    const counts = (n: number, ngEnemies?: number): [number[], number] => {
      const m = mission('заслін', 5, 'west', { squad: crew(n), ...(ngEnemies !== undefined ? { ngEnemies } : {}) });
      return [objectiveWaves(m.state).map((w) => w.count), m.briefing.aliens];
    };
    expect([CORDON_WAVES, CORDON_WAVES_AFTER, CORDON_GENERATOR_HP]).toEqual([[3, 2, 3], [1, 3, 5], 25]); // ADR-0372 п. 3
    expect(counts(4)).toEqual([[3, 2, 3], 8]);
    expect(counts(5)).toEqual([[4, 2, 3], 9]);
    expect(counts(5, 2)).toEqual([[6, 2, 3], 11]);
  });

  it('⚑ — у кінці 1, 3 і 5-го ходу демонів, поява — на початку наступного; id не повторюються', () => {
    const s = boxed();
    const seen: string[] = [];
    for (let turn = 1; turn <= 7; turn++) {
      const n = foes(s).length;
      endTurn(s);
      const came = foes(s).length - n;
      const flags = of(s, 'reinforce_warn').length;
      endTurn(s);
      seen.push(came + '/' + (of(s, 'reinforce_warn').length - flags));
    }
    expect(seen).toEqual(['0/1', '3/0', '0/1', '2/0', '0/1', '3/0', '0/0']);
    expect(new Set(s.units.map((u) => u.id)).size).toBe(s.units.length);
    expect(objectiveWaves(s).every((w) => w.done && w.fake === undefined)).toBe(true);
  });

  it('у хвилях немає зграї, привида, заклинача, Мерехтуна, Ткача й чемпіона — на загрозі 100', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = cordon(seed, 'north', { threat: 100 });
      for (const w of objectiveWaves(s))
        for (let k = 0; k < w.count; k++) {
          const u = w.make(k, at(0, 0));
          kinds.add(u.kind ?? 'demon');
          expect(u.champion).toBeUndefined();
        }
    }
    for (const k of ['swarm', ...SOLO_KINDS]) expect(kinds).not.toContain(k);
    expect(kinds.size).toBeGreaterThan(3);
  });
});

describe('«Заслін»: два ⚑, один хибний (EARS 6–12)', () => {
  it('дві прохідні клітинки краю, яких не бачить загін, не ближче 8; порядок у події й на полі не каже, де справжня', () => {
    let realFirst = 0;
    let far = 0;
    let n = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 12; seed++) {
        const s = cordon(seed, region);
        const rng = rngState(s);
        round(s);
        expect(rngState(s)).toEqual(rng); // бойового RNG вибір клітинок не чіпає
        const w = first(s);
        const [e] = of(s, 'reinforce_warn');
        // «Північ» удень відкрита: буває, що загін із центру бачить увесь край чи весь, крім кількох клітинок поруч
        const hidden: Vec2[] = [];
        for (let y = 0; y < 20; y++)
          for (let x = 0; x < 20; x++) {
            const c = at(x, y);
            if ((x % 19 && y % 19) || isImpassable(s.map, c) || sideSees(s, 'player', c) || !reachable(s.map, ALIEN_SPAWN[0], [c]))
              continue;
            hidden.push(c);
          }
        if (w.fake === undefined) {
          expect(region).toBe('north');
          expect(e?.twin).toBeUndefined();
          expect(e?.cells).toEqual(w.cells); // другої клітинки немає — ⚑ один, жодної — ⚑ чекає
          if (e) expect(hidden.every((c) => distance(c, e.cells[0]) < 3)).toBe(true);
          else expect(hidden).toEqual([]);
          continue;
        }
        n++;
        const pair = pairOf(w);
        for (const c of pair) {
          expect(c.x === 0 || c.y === 0 || c.x === 19 || c.y === 19).toBe(true);
          expect(isImpassable(s.map, c)).toBe(false);
          expect(sideSees(s, 'player', c)).toBe(false);
        }
        const gap = distance(pair[0], pair[1]);
        expect(gap).toBeGreaterThanOrEqual(3);
        if (gap >= 8) far++;
        else expect(hidden.every((c) => distance(c, pair[0]) < 8)).toBe(true); // дальшої справді немає
        expect(e.twin).toBe(true);
        expect(e.cells.map(key).sort()).toEqual(pair.map(key).sort());
        expect(e.cells[0].y - e.cells[1].y || e.cells[0].x - e.cells[1].x).toBeLessThan(0); // рядками мапи
        expect(pendingRiftSpots(s, 'player')).toEqual(e.cells);
        expect(pendingRiftSpots(s)).toHaveLength(w.count); // поява — зі справжньої, з усіма юнітами
        if (key(e.cells[0]) === key(w.cells![0])) realFirst++;
      }
    expect([n >= 40, far > n * 0.9]).toEqual([true, true]);
    expect(realFirst).toBeGreaterThan(n * 0.25);
    expect(realFirst).toBeLessThan(n * 0.75);
  }, 30_000);

  it('ворог у тумані на клітинці ⚑ знаків не зсуває', () => {
    const s = boxed();
    warned(s, at(0, 5), at(19, 14));
    s.units.push(makeEnemy('demon', 'x1', 0, at(0, 5)));
    expect(pendingRiftSpots(s, 'player')).toEqual([at(0, 5), at(19, 14)]);
  });

  it.each([
    ['справжню', at(0, 5)],
    ['хибну', at(19, 14)],
  ])('«Жайвір» побачив %s клітинку — лишається справжній розрив чинним показом, і коли апарат згас', (_, over) => {
    const s = boxed();
    const w = warned(s, at(0, 5), at(19, 14));
    const u = fighters(s)[0];
    launchSkylark(s, u.id, at(over.x === 0 ? 1 : 18, over.y));
    expect(of(s, 'rift_known')).toEqual([{ type: 'rift_known', pos: at(0, 5), fake: at(19, 14) }]);
    expect(w.fake).toBeUndefined();
    const shown = pendingRiftSpots(s, 'player');
    expect(shown).toHaveLength(w.count);
    expect(shown[0]).toEqual(at(0, 5));
    delete s.skylarks;
    noteRifts(s);
    expect(pendingRiftSpots(s, 'player')).toEqual(shown);
    expect(of(s, 'rift_known')).toHaveLength(1);
  });

  it('апарат, що обох клітинок не бачить, нічого не розкриває', () => {
    const s = boxed();
    warned(s, at(0, 5), at(19, 14));
    launchSkylark(s, fighters(s)[0].id, at(SKYLARK_VISION + 1, 5));
    expect([of(s, 'rift_known'), pendingRiftSpots(s, 'player')]).toEqual([[], [at(0, 5), at(19, 14)]]);
  });

  it('боєць побачив клітинку на ходу — розкрито, хоч він пішов далі, за стіну', () => {
    const s = boxed(['7,10']); // двері на захід: з рядка 10 видно (0, 10)
    const u = fighters(s)[0];
    for (const f of fighters(s)) f.pos = at(12, 12); // решта дверей не бачить
    s.units = s.units.filter((x) => x === u || x.objective);
    u.pos = at(8, 9);
    warned(s, at(0, 10), at(19, 2));
    noteRifts(s);
    expect(of(s, 'rift_known')).toEqual([]);
    moveUnit(s, u.id, [at(8, 10), at(8, 11)]);
    expect(sideSees(s, 'player', at(0, 10))).toBe(false);
    expect(s.log.slice(-3).map((e) => e.type)).toEqual(['move', 'rift_known', 'move']);
  });

  it('загиблий ворог відкрив лінію — постріл, граната, струмінь, вибух «Крота» і «Стрибок» розкривають одразу', () => {
    const arena = (): { s: GameState; u: Unit; foe: Unit } => {
      const s = boxed(['7,10']);
      const u = fighters(s)[0];
      s.units = s.units.filter((x) => x === u || x.objective);
      u.pos = at(9, 10);
      const foe = Object.assign(makeEnemy('demon', 'x1', 0, at(7, 10)), { hp: 1 });
      s.units.push(foe);
      warned(s, at(0, 10), at(19, 2));
      noteRifts(s);
      expect(of(s, 'rift_known')).toEqual([]);
      return { s, u, foe };
    };
    const known = (s: GameState): string[] => s.log.slice(-1).map((e) => e.type);
    const shot = arena();
    Object.assign(shot.u, { firingAccuracy: 1, ap: 99 });
    for (let i = 0; i < 9 && shot.foe.alive; i++) resolveAttack(shot.s, shot.u.id, shot.foe.id, 'snap');
    expect(known(shot.s)).toEqual(['rift_known']);
    const bomb = arena();
    bomb.s.items![bomb.u.id].grenade = true;
    throwGrenade(bomb.s, bomb.u.id, at(7, 10));
    expect(known(bomb.s)).toEqual(['rift_known']);
    const jet = arena();
    jet.u.weapon = WEAPONS.jet;
    steamJet(jet.s, jet.u.id, at(-1, 0));
    expect(known(jet.s)).toEqual(['rift_known']);
    const mine = arena();
    mine.foe.pos = at(6, 10);
    noteRifts(mine.s);
    launchMole(mine.s, mine.u.id, at(7, 10));
    endTurn(mine.s);
    first(mine.s).done = false; // хвиля стоїть: дивимось лише на вибух під ворогом
    mine.s.log.length = 0;
    first(mine.s).fake = at(19, 2);
    moveUnit(mine.s, mine.foe.id, [at(7, 10)]);
    expect(mine.s.log.map((e) => e.type)).toEqual(['move', 'death', 'grenade', 'rift_known']);
    const blink = arena();
    blink.s.units = blink.s.units.filter((x) => x !== blink.foe);
    blink.u.pos = at(9, 9);
    blink.s.items![blink.u.id].loot = 'blink';
    useBlink(blink.s, blink.u.id, at(9, 10));
    expect(known(blink.s)).toEqual(['rift_known']);
  });

  it('привида, що закривав лінію, бачив лише боєць поруч; той евакуювався — лінія відкрилась, розкрито', () => {
    const s = boxed(['7,9']);
    const [u, mate] = fighters(s);
    s.units = s.units.filter((x) => x === u || x === mate || x.objective);
    u.pos = at(10, 9);
    mate.pos = at(9, 10);
    s.units.push(makeEnemy('shadow', 'x1', 0, at(8, 9)));
    warned(s, at(0, 9), at(19, 2));
    noteRifts(s);
    expect(of(s, 'rift_known')).toEqual([]);
    evacuate(s, mate.id);
    expect(s.log.slice(-2).map((e) => e.type)).toEqual(['evac_unit', 'rift_known']);
  });

  it('«Димова шашка» сховала ворога, що закривав лінію, — розкрито', () => {
    const s = boxed(['7,9']);
    const [u, mate] = fighters(s);
    s.units = s.units.filter((x) => x === u || x === mate || x.objective);
    s.map = { ...s.map, vision: 2, lit: new Set(['0,9']) }; // ніч: демона у дверях бачить лише той, хто поруч
    u.pos = at(10, 9);
    mate.pos = at(9, 11);
    s.items![mate.id].smoke = true;
    s.units.push(makeEnemy('demon', 'x1', 0, at(7, 9)));
    warned(s, at(0, 9), at(19, 2));
    noteRifts(s);
    expect(of(s, 'rift_known')).toEqual([]);
    throwSmoke(s, mate.id, at(9, 12));
    expect(s.log.slice(-2).map((e) => e.type)).toEqual(['smoke', 'rift_known']);
  });

  it('ніхто не глянув — хвиля виходить зі справжньої клітинки, хибний ⚑ зникає з її появою, рядка про розкриття немає', () => {
    const s = boxed();
    round(s);
    const [rift] = first(s).cells!;
    endTurn(s);
    expect(pendingRiftSpots(s, 'player')).toEqual([]);
    expect(first(s).fake).toBeUndefined();
    expect(of(s, 'reinforce')[0].pos).toEqual(rift);
    expect(of(s, 'rift_known')).toEqual([]);
  });

  it('немає клітинки за 8 — хибна за 3; немає й за 3 — ⚑ один, справжній, чинною подією й показом', () => {
    const near = boxed();
    onlyEdge(near, [at(0, 5), at(0, 8), at(0, 7)]);
    const rifts = new Set<string>();
    for (let i = 0; i < 40; i++) {
      delete first(near).fake;
      const [rift] = first(near).pick(near, 1);
      const { fake } = first(near);
      rifts.add(key(rift) + (fake ? '>' + key(fake) : ''));
    }
    expect([...rifts].sort()).toEqual(['0,5>0,8', '0,7', '0,8>0,5']);
    const one = boxed();
    onlyEdge(one, [at(0, 5), at(0, 6), at(0, 7)]);
    round(one);
    const w = first(one);
    expect(w.fake).toBeUndefined();
    expect(of(one, 'reinforce_warn')).toEqual([{ type: 'reinforce_warn', cells: w.cells }]);
    expect(pendingRiftSpots(one, 'player')).toHaveLength(3);
    expect(pendingRiftSpots(one, 'player')).toEqual(pendingRiftSpots(one));
  });

  it('рівно 8 — уже досить: хибна буває і за 8, і далі', () => {
    const s = boxed();
    onlyEdge(s, [at(0, 2), at(0, 10), at(0, 17)]);
    const pairs = new Set<string>();
    for (let i = 0; i < 80; i++) pairs.add(key(first(s).pick(s, 1)[0]) + '>' + key(first(s).fake!));
    expect([...pairs].sort()).toEqual(['0,10>0,2', '0,17>0,2', '0,2>0,10', '0,2>0,17']); // від (0, 10) до (0, 17) — лише 7
  });

  it('хибна — своїм кидком: з місця справжньої її не вгадати; хвилі одного бою виходять з різних місць', () => {
    const byRift = new Map<string, Set<string>>();
    let same = 0;
    let firstCell = 0;
    const cells = [2, 5, 8, 11, 14, 17].flatMap((y) => [at(0, y), at(19, y)]);
    for (let seed = 1; seed <= 60; seed++) {
      const s = cordon(seed);
      s.map = boxed().map;
      onlyEdge(s, cells);
      const rifts = objectiveWaves(s).map((w) => key(w.pick(s, 1)[0]));
      if (rifts[0] === rifts[1] && rifts[1] === rifts[2]) same++;
      const fake = first(s).fake!;
      const far = cells.filter((c) => distance(c, at(...(rifts[0].split(',').map(Number) as [number, number]))) >= 8);
      far.sort((a, b) => a.y - b.y || a.x - b.x);
      if (key(far[0]) === key(fake)) firstCell++;
      byRift.set(rifts[0], (byRift.get(rifts[0]) ?? new Set()).add(key(fake)));
    }
    expect(same).toBeLessThan(6); // випадково — 1 з 144
    expect(firstCell).toBeLessThan(25); // випадково — 1 з 6–9
    const kinds = [...byRift.values()].map((f) => f.size);
    expect(kinds.reduce((a, b) => a + b, 0) / kinds.length).toBeGreaterThan(2.5); // ≈ 5 боїв на справжню клітинку
  });

  it('хибна клітинка кидків самої хвилі не зсуває: розрив і склад — як у хвилі без неї', () => {
    for (let salt = 1; salt <= 12; salt++) {
      const run = (twin: boolean): unknown => {
        const s = boxed();
        const w = waveRule(s, 7, 'ash', 60, 3, 0, 1, salt, twin);
        return [w.pick(s, 1), [0, 1, 2].map((k) => w.make(k, at(0, k)).kind)];
      };
      expect(run(true)).toEqual(run(false));
    }
  });

  it('загін бачить увесь край — розрив на найдальшій від найближчого бійця клітинці, ⚑ один, без «?» (ADR-0372, EARS 1)', () => {
    const s = boxed();
    s.map = { ...s.map, blocked: new Set() };
    onlyEdge(s, [at(0, 10), at(10, 0), at(19, 0), at(4, 19)]);
    const [a, ...rest] = fighters(s);
    a.pos = at(12, 3); // до (19, 0) — 7, до (10, 0) — 3, до (4, 19) від решти — 8
    rest.forEach((u, i) => (u.pos = at(9, 9 + i)));
    for (const c of [at(0, 10), at(10, 0), at(19, 0), at(4, 19)]) expect(sideSees(s, 'player', c), key(c)).toBe(true);
    const cells = new Set<string>();
    for (let i = 0; i < 20; i++) cells.add(key(first(s).pick(s, 1)[0]));
    expect([...cells]).toEqual(['0,10']); // за 9 від (9, 9…11)
    round(s);
    expect(first(s).fake).toBeUndefined();
    expect(of(s, 'reinforce_warn')).toEqual([{ type: 'reinforce_warn', cells: first(s).cells }]);
    expect(first(s).cells![0]).toEqual(at(0, 10));
    endTurn(s);
    expect(of(s, 'reinforce')[0].pos).toEqual(at(0, 10));
  });

  it('найдальших кілька — буває кожна; зайнята й недосяжна — ні; невидима є — правило не діє (ADR-0372, EARS 1–2)', () => {
    const s = boxed();
    s.map = { ...s.map, blocked: new Set() };
    onlyEdge(s, [at(0, 10), at(19, 10), at(8, 0)]);
    [at(9, 10), at(9, 11), at(10, 11), at(10, 8)].forEach((pos, i) => (fighters(s)[i].pos = pos));
    const picks = (): string[] => [...new Set(Array.from({ length: 40 }, () => key(first(s).pick(s, 1)[0])))].sort();
    expect(picks()).toEqual(['0,10', '19,10']); // по 9; до (8, 0) — 8
    s.units.push(makeEnemy('demon', 'x1', 0, at(19, 10), 1));
    expect(picks()).toEqual(['0,10']);
    s.map = { ...s.map, low: new Set(['1,9', '1,10', '1,11']) }; // ящики огляду не закривають, а дороги не дають
    expect(sideSees(s, 'player', at(0, 10))).toBe(true);
    expect(picks()).toEqual(['8,0']);
    s.units.pop();
    s.map = { ...s.map, low: undefined, blocked: new Set([...s.map.blocked, ...Array.from({ length: 12 }, (_, i) => i + 3 + ',3')]) };
    expect(sideSees(s, 'player', at(8, 0))).toBe(false);
    expect(picks()).toEqual(['8,0']);
  });

  it('найближчий боєць — живий, і це не генератор (ADR-0372 п. 4)', () => {
    const s = boxed();
    s.map = { ...s.map, blocked: new Set() };
    onlyEdge(s, [at(0, 10), at(10, 19)]);
    [at(10, 8), at(11, 8), at(12, 8), at(10, 17)].forEach((pos, i) => (fighters(s)[i].pos = pos));
    fighters(s)[3].alive = false;
    for (const c of [at(0, 10), at(10, 19)]) expect(sideSees(s, 'player', c), key(c)).toBe(true);
    // від (10, 8): до (10, 19) — 11, до (0, 10) — 10; від генератора — 9 і 10, від загиблого — 2 і 10
    expect(first(s).pick(s, 1)).toEqual([at(10, 19)]);
  });

  it('вільної досяжної клітинки краю немає зовсім — ⚑ пробує знову в кінці кожного наступного ходу демонів', () => {
    const s = boxed();
    const box = s.map;
    onlyEdge(s, []);
    round(s);
    round(s);
    expect(of(s, 'reinforce_warn')).toEqual([]);
    s.map = box;
    round(s);
    expect(of(s, 'reinforce_warn')).toHaveLength(2); // перша хвиля, що чекала, і друга — у свій строк
  });

  it('в інших боях хвиля, як і раніше, чекає невидимої клітинки (ADR-0372, EARS 3)', () => {
    const s = boxed();
    s.map = { ...s.map, blocked: new Set() };
    onlyEdge(s, [at(0, 10)]);
    expect(sideSees(s, 'player', at(0, 10))).toBe(true);
    const plain = waveRule(s, 7, 'ash', 0, 1, 0, 1, 0x1234);
    expect(plain.pick(s, 1)).toEqual([]);
    expect(waveRule(s, 7, 'ash', 0, 1, 0, 1, 0x1234, true).pick(s, 1)).toEqual([at(0, 10)]);
  });

  it('боєць розриву на видимій йому клітинці не дає, «Жайвір» — дає (в «Обороні» — ні) і розкриває його одразу', () => {
    const s = boxed(['7,10']);
    fighters(s)[0].pos = at(9, 10);
    onlyEdge(s, [at(0, 10), at(19, 10)]);
    expect(sideSees(s, 'player', at(0, 10))).toBe(true);
    for (let i = 0; i < 20; i++) expect(first(s).pick(s, 1)).toEqual([at(19, 10)]);
    const seal = boxed();
    onlyEdge(seal, [at(0, 10), at(19, 10)]);
    seal.skylarks = [at(1, 10), at(18, 10)].map((pos, i) => ({ pos, side: 'player' as const, by: 's' + (i + 1), left: 9 }));
    const plain = waveRule(seal, 7, 'ash', 0, 1, 0, 1, 0x1234);
    expect(plain.pick(seal, 1)).toEqual([]);
    round(seal);
    expect(seal.log.map((e) => e.type)).toEqual(['turn', 'reinforce_warn', 'turn', 'rift_known']);
    expect(seal.skylarks).toHaveLength(2);
  });

  it('EARS 11: в «Обороні», «Ретрансляторі» й підкріпленні зонда другої клітинки немає', () => {
    for (const type of ['оборона', 'ретранслятор'] as const) {
      const { state } = mission(type, 5, 'west', { threat: 60 });
      for (let i = 0; i < 6; i++) round(state);
      expect(of(state, 'reinforce_warn').length).toBeGreaterThan(0);
      for (const w of objectiveWaves(state)) expect([w.twin, w.fake]).toEqual([undefined, undefined]);
      for (const e of of(state, 'reinforce_warn')) expect('twin' in e).toBe(false);
    }
  });

  it('у боях бота хибний ⚑ не переживає погляду загону: після кожної дії обидві клітинки або невидимі, або розкрито', () => {
    let hidden = 0;
    let known = 0;
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 5; seed++) {
        const s = cordon(seed, region, { squad: crew(5), threat: 40 });
        for (const u of fighters(s)) Object.assign(u, { hp: 30, maxHp: 30, firingAccuracy: 0.9 });
        const demo = new DemoSteps(40);
        for (let over = false; !over;) {
          over = demo.step(s).over;
          for (const w of objectiveWaves(s)) {
            if (w.fake === undefined) continue;
            hidden++;
            expect(pairOf(w).some((c) => sideSees(s, 'player', c))).toBe(false);
          }
        }
        known += of(s, 'rift_known').length;
      }
    expect(hidden).toBeGreaterThan(30); // бот пускає «Жайвора», щойно з'явилась пара
    expect(known).toBeGreaterThan(40);
  }, 30_000);
});

describe('«Заслін»: апарати від місії (EARS 13, 14)', () => {
  it('кожен боєць має «Крота» й «Жайвора» — хоч би що він узяв; переданих витратників місія не змінює', () => {
    const items = { s1: { medkit: true, grenade: false, mole: true }, s2: { medkit: false, grenade: true, loot: 'rune' as const } };
    const copy = JSON.stringify(items);
    const s = cordon(5, 'west', { items });
    const kit = { mole: true, skylark: true, issued: true };
    expect(s.items).toEqual({
      s1: { medkit: true, grenade: false, ...kit },
      s2: { medkit: false, grenade: true, loot: 'rune', ...kit },
      s3: { medkit: false, grenade: false, ...kit },
      s4: { medkit: false, grenade: false, ...kit },
    });
    expect(JSON.stringify(items)).toBe(copy);
    expect(cordon(5, 'west').items!.s4).toEqual({ medkit: false, grenade: false, ...kit });
    const u = fighters(s)[0];
    launchMole(s, u.id, at(10, 7));
    u.ap = u.maxAp;
    expect(() => launchMole(s, u.id, at(10, 6))).toThrow('Крот'); // більше одного на бій не буває
  });

  it('після бою: свої апарати — ті самі, хоч би що боєць пускав; виданих немає; решта витратників — як завжди; склад не змінився', () => {
    const w = createWorkshop();
    Object.assign(w.store, { mole: 3, skylark: 3, grenade: 1, armor: 1 });
    const squad = crew(4);
    const [both, larkOnly, armored, bare] = squad;
    equipItem(w, both, 'mole');
    equipItem(w, both, 'skylark');
    equipItem(w, both, 'grenade');
    equipItem(w, larkOnly, 'skylark');
    equipItem(w, armored, 'armor');
    const store = { ...w.store };
    const before = structuredClone(w.equipped);
    const s = cordon(5, 'west', { squad, items: deployConsumables(w, squad) });
    for (const u of [both, larkOnly, armored]) {
      u.ap = 99;
      launchSkylark(s, u.id, u.pos);
      launchMole(s, u.id, at(u.pos.x + 2 * Math.sign(u.pos.x - 10), u.pos.y + 2 * Math.sign(u.pos.y - 10)));
    }
    throwGrenade(s, both.id, at(10, 6));
    expect([s.items![both.id].mole, s.items![both.id].skylark, s.items![bare.id].mole]).toEqual([false, false, true]);
    Object.assign(s.items![armored.id], { medkit: true, gift: true }); // «Техномагія»: гель на цей бій
    settleConsumables(w, squad, s.items);
    expect(w.equipped).toEqual({ ...before, [both.id]: { ...before[both.id], grenade: false } });
    expect(w.equipped[armored.id]).not.toHaveProperty('mole');
    expect(w.equipped).not.toHaveProperty(bare.id);
    expect(w.store).toEqual(store);
  });

  it('загиблий утрачує свої апарати разом із собою; в «Обороні» пущений — витрачено', () => {
    const w = createWorkshop();
    Object.assign(w.store, { mole: 1, skylark: 1 });
    const squad = crew(2);
    equipItem(w, squad[0], 'mole');
    equipItem(w, squad[1], 'skylark');
    const s = mission('оборона', 5, 'west', { squad, items: deployConsumables(w, squad) }).state;
    launchSkylark(s, squad[1].id, squad[1].pos);
    settleConsumables(w, [squad[1]], s.items);
    removeLostEquipment(w, [squad[0]]);
    expect([w.equipped, w.store.mole, w.store.skylark]).toEqual([{}, 0, 0]);
  });
});

describe('«Заслін»: бот і «Авто» (EARS 12, 25)', () => {
  const RIFT = at(3, 0);
  const FAKE = at(16, 19);
  const mole = (s: GameState): Vec2 | null => moleSpot(s, fighters(s)[0], foes(s));
  // Загін у коробці з проходом угорі; хвиля вже попередила двома ⚑ з «?»
  const pair = (rift = RIFT, fake = FAKE): GameState => {
    const s = boxed(['10,7']);
    warned(s, rift, fake);
    return s;
  };

  it('⚑ з «?» — «Жайвір» першою дією туди, звідки видно одну з двох клітинок; пару розкрито — другого не пускає', () => {
    const s = pair();
    const spot = larkSpot(s)!;
    expect([RIFT, FAKE].some((c) => distance(c, spot.pos) <= SKYLARK_VISION)).toBe(true);
    botTurn(s, undefined, 'cover', true);
    expect(s.log.filter((e) => 'unitId' in e)[0]).toMatchObject({ type: 'skylark', pos: spot.pos });
    expect(of(s, 'skylark')).toHaveLength(1);
    expect(of(s, 'rift_known')).toHaveLength(1);
    expect(larkSpot(s)).toBeNull();
  });

  it('одну клітинку видно, а звідти й другу — апарат стає там, де бачить обидві', () => {
    const s = pair(at(3, 0), at(11, 0));
    const { pos } = larkSpot(s)!;
    for (const c of [at(3, 0), at(11, 0)]) expect(distance(c, pos)).toBeLessThanOrEqual(SKYLARK_VISION);
  });

  it('пускає й тоді, коли ворога вже видно чи висить попередній апарат; не дістає ніхто чи апаратів немає — ні', () => {
    const s = pair();
    s.units.push(makeEnemy('demon', 'x1', 0, at(10, 4), 1));
    fighters(s)[0].pos = at(10, 8);
    expect(sideSees(s, 'player', at(10, 4))).toBe(true);
    s.skylarks = [{ pos: at(18, 2), side: 'player', by: 's2', left: 1 }];
    expect(larkSpot(s)).not.toBeNull();
    for (const u of fighters(s)) s.items![u.id].skylark = false;
    expect(larkSpot(s)).toBeNull();
    const far = pair();
    for (const u of fighters(far)) u.ap = 2;
    expect(larkSpot(far)).toBeNull();
  });

  it('пари немає — «Жайвора» не витрачає: ні до першого попередження, ні після розкриття', () => {
    const s = boxed();
    expect(larkSpot(s)).toBeNull();
    const known = pair();
    delete first(known).fake;
    expect(larkSpot(known)).toBeNull();
  });

  it('«Кріт» — лише на дорогу відомого розриву до генератора: з «?» і без ⚑ — жодного, після розкриття — від справжнього', () => {
    const s = pair();
    fighters(s)[0].pos = at(10, 8);
    expect(mole(s)).toBeNull();
    delete first(s).fake;
    const spot = mole(s)!;
    const road = findPath(s, RIFT, CENTER, undefined, { has: () => false })!;
    expect(road.map(key)).toContain(key(spot));
    const none = boxed(['10,7']);
    fighters(none)[0].pos = at(10, 8);
    expect(mole(none)).toBeNull(); // ворогів не видно, ⚑ немає: звідки вони прийдуть, загін не знає
  });

  it('туман чесний: яка з двох клітинок справжня, хід бота до розкриття не каже', () => {
    const play = (rift: Vec2, fake: Vec2): unknown => {
      const s = pair(rift, fake);
      s.items = {}; // без апаратів пари не розкриє ніхто
      botTurn(s, undefined, 'cover', true);
      expect(of(s, 'rift_known')).toEqual([]);
      const own = s.log.filter((e) => 'unitId' in e && fighters(s).some((u) => u.id === e.unitId));
      expect(own.length).toBeGreaterThan(0);
      return own;
    };
    expect(play(RIFT, FAKE)).toEqual(play(FAKE, RIFT));
    expect(larkSpot(pair(RIFT, FAKE))!.pos).toEqual(larkSpot(pair(FAKE, RIFT))!.pos);
  });

  it('з ⚑ одним, без «?», — апарат не потрібен, «Кріт» іде на дорогу одразу', () => {
    const s = pair();
    delete first(s).fake;
    fighters(s)[0].pos = at(10, 8);
    botTurn(s, undefined, 'cover', true);
    expect(of(s, 'skylark')).toEqual([]);
    expect(of(s, 'mole').length).toBeGreaterThan(0);
  });
});

describe('«Заслін»: кінець бою (EARS 15–17)', () => {
  it('генератор цілий після 8-го ходу демонів — перемога, хоч вороги лишились', () => {
    const s = boxed();
    for (let turn = 1; turn <= DEFENSE_TURNS; turn++) {
      expect([turn, missionOutcome(s)]).toEqual([turn, 'триває']);
      round(s);
    }
    expect(foes(s).length).toBeGreaterThan(0);
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('ворогів немає — перемога лише після третьої хвилі', () => {
    const s = boxed();
    const got: string[] = [];
    for (let turn = 1; turn <= 6; turn++) {
      endTurn(s);
      kill(foes(s));
      got.push(missionOutcome(s));
      endTurn(s);
    }
    expect(got).toEqual(['триває', 'триває', 'триває', 'триває', 'триває', 'перемога']);
  });

  it('генератор знищено чи загін загинув — поразка; весь загін вийшов — евакуйовано', () => {
    const lost = cordon();
    kill(lost.units.filter((u) => u.objective));
    expect(missionOutcome(lost)).toBe('поразка');
    const dead = cordon();
    kill(fighters(dead));
    expect(missionOutcome(dead)).toBe('поразка');
    const out = cordon();
    for (const u of fighters(out)) evacuate(out, u.id);
    expect(missionOutcome(out)).toBe('евакуйовано');
  });

  it('бот і «Авто» доводять бій до кінця на мапах усіх районів — за 8 ходів кожної сторони', () => {
    const got = new Set<string>();
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 6; seed++) {
        const s = cordon(seed, region, { squad: crew(3 + (seed % 3)), threat: 15 + seed * 10 });
        const r = autoBattle(s, 60);
        got.add(r.outcome);
        expect(r.halfTurns).toBeLessThanOrEqual(2 * DEFENSE_TURNS);
        for (const u of s.units) if (u.alive) expect(unitAt(s, u.pos)).toBe(u);
      }
    expect([...got].sort()).toEqual(['перемога', 'поразка']);
  }, 30_000);

  it('стан бою без «Заслону» нових полів не має', () => {
    const g = createGame({ map: { width: 5, height: 5, blocked: new Set() }, units: crew(1) });
    expect('fake' in waveRule(g, 7, 'ash', 0, 1, 0, 1, 1)).toBe(false);
  });
});
