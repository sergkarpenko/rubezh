// src/core/mission.test.ts
// Юніт-тести зв'язку шарів (ітерація 5.0). Запуск: npx vitest
// Логіка всіх сценаріїв попередньо перевірена в пісочниці.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { RIFLE, isBlocked, evacuate, makeUnit, type GameMap } from './combat';
import { enemyName } from './enemies';
import { regionOf } from './regions';
import { advanceTime, createGeoGame, missionTargets, type GeoState, type Probe } from './geo';
import {
  ALIEN_SPAWN,
  SQUAD_SPAWN,
  completeMission,
  connectedMap,
  COURIER_TURNS,
  courierAp,
  createMission,
  districtMap,
  makeSoldier,
  missionLanding,
  missionOutcome,
  missionSeed,
  mirrorZone,
  SPAWN_CELLS,
  type Mission,
} from './mission';

// п26.4 (ADR-0216): зона висадки місії зонда — кут за сідом місії (missionLanding), віддзеркалені клітинки.
const landed = (geo: GeoState, id: string, cells: readonly { x: number; y: number }[]) =>
  mirrorZone(cells, SQUAD_SPAWN[0], missionLanding(missionSeed(geo, id)).squad);

// Т.14: генератор мап справжній, доки тест не підставить свій (gen.fake), — так
// перевіряється перебір сідів бойовища: на 8 % перешкод справжній генератор
// незв'язної мапи не дає, і без підстановки цей код не виконується.
const gen = vi.hoisted(() => ({
  fake: null as ((seed: number) => GameMap) | null,
  relief: null as (() => { blocked: Set<string>; low: Set<string>; water: Set<string> }) | null,
}));
// п23.3: рельєф району — справжній, доки тест не підставить свій (gen.relief).
vi.mock('./district-map', async (importOriginal) => {
  const real = await importOriginal<typeof import('./district-map')>();
  return {
    ...real,
    districtRelief: (...args: Parameters<typeof real.districtRelief>) => (gen.relief ? gen.relief() : real.districtRelief(...args)),
  };
});
vi.mock('./map', async (importOriginal) => {
  const real = await importOriginal<typeof import('./map')>();
  return { ...real, makeTestMap: (seed: number, w?: number, h?: number) => (gen.fake ? gen.fake(seed) : real.makeTestMap(seed, w, h)) };
});

// Геопартія з вручну «посадженим» НЛО (спавн вимкнено) — для точкових сценаріїв.
function mkGeo(probeId: string, detected = true, status: Probe['status'] = 'приземлився'): GeoState {
  const g = createGeoGame({ seed: 9, spawnChance: 0 });
  g.probes.push({
    id: probeId,
    kind: 'розвідник',
    pos: { ...g.base },
    target: { ...g.base },
    detected,
    status,
    landedTicksLeft: 8,
  });
  return g;
}

// BFS (4 напрямки): клітинки, досяжні з from по вільних клітинках.
function reachableCells(state: Mission['state'], from: { x: number; y: number }): Set<string> {
  const seen = new Set<string>([from.x + ',' + from.y]);
  const queue = [{ ...from }];
  while (queue.length > 0) {
    const p = queue.shift()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = { x: p.x + dx, y: p.y + dy };
      const k = n.x + ',' + n.y;
      if (n.x < 0 || n.y < 0 || n.x >= state.map.width || n.y >= state.map.height) continue;
      if (state.map.blocked.has(k) || seen.has(k)) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return seen;
}

describe('mission: валідація запуску', () => {
  it('неіснуючий НЛО → помилка', () => {
    expect(() => createMission(mkGeo('uX'), 'нема')).toThrow();
  });

  it('невиявлений НЛО → помилка', () => {
    expect(() => createMission(mkGeo('u1', false), 'u1')).toThrow();
  });

  it('НЛО у повітрі → помилка', () => {
    expect(() => createMission(mkGeo('u2', true, 'летить'), 'u2')).toThrow();
  });
});

describe('mission: структура', () => {
  it('розвідник: брифінг і 2 прибульці; солдати у зоні висадки з повними AP', () => {
    const m = createMission(mkGeo('uA'), 'uA');
    expect(m.briefing).toMatchObject({ probeId: 'uA', kind: 'розвідник', aliens: 2 });
    // п23.7 (ADR-0198): район бойовища — район посадки зонда (вид тайлів і підлоги)
    expect(m.briefing.region).toBe(regionOf(mkGeo('uA').probes[0].pos));
    const squad = m.state.units.filter((u) => u.side === 'player');
    expect(squad.length).toBe(3);
    expect(squad.every((u) => u.ap === 10)).toBe(true);
    expect(squad.map((u) => u.pos.x + ',' + u.pos.y).sort()).toEqual(
      landed(mkGeo('uA'), 'uA', SQUAD_SPAWN)
        .map((p) => p.x + ',' + p.y)
        .sort()
    );
  });

  it('збирач: 3 прибульці з «Імпульсним різаком», точність .50/.45/.40', () => {
    const g = mkGeo('uB');
    g.probes[0].kind = 'збирач';
    g.probes[0].landedTicksLeft = 16;
    const m = createMission(g, 'uB');
    const aliens = m.state.units.filter((u) => u.side === 'alien');
    expect(aliens.length).toBe(3);
    expect(aliens.every((u) => u.weapon.name === 'Фазовий різак')).toBe(true);
    expect(aliens.map((u) => u.firingAccuracy)).toEqual([0.5, 0.45, 0.4]);
    // Т.7 (ADR-0064): у журналі бою — «Демон …», як «демони Розриву» в решті текстів;
    // п21.5 (ADR-0179): після типу — ім'я з пулу за сідом місії
    expect(aliens.map((u) => u.name)).toEqual([0, 1, 2].map((i) => enemyName('demon', i, missionSeed(g, 'uB'))));
  });

  it('усі позиції унікальні, без перешкод, мапа 20×20', () => {
    const m = createMission(mkGeo('uC'), 'uC');
    const cells = m.state.units.map((u) => u.pos.x + ',' + u.pos.y);
    expect(new Set(cells).size).toBe(cells.length);
    expect(m.state.units.every((u) => !isBlocked(m.state.map, u.pos))).toBe(true);
    expect(m.state.map.width).toBe(20);
    expect(m.state.map.height).toBe(20);
  });

  it("бойовище зв'язне: точки висадки і НЛО досяжні з першої точки висадки", () => {
    const m = createMission(mkGeo('uD'), 'uD');
    const seen = reachableCells(m.state, SQUAD_SPAWN[0]);
    for (const t of [...SQUAD_SPAWN, ...ALIEN_SPAWN]) {
      expect(seen.has(t.x + ',' + t.y)).toBe(true);
    }
  });
});

describe('mission: детермінізм', () => {
  it('сід місії залежить від НЛО та хвилини геосцени', () => {
    const a = mkGeo('uA');
    a.minute = 600;
    const b = mkGeo('uA');
    b.minute = 630;
    const c = mkGeo('uB');
    c.minute = 600;
    expect(missionSeed(a, 'uA')).not.toBe(missionSeed(b, 'uA'));
    expect(missionSeed(a, 'uA')).not.toBe(missionSeed(c, 'uB'));
  });

  it('та сама траєкторія → ідентична місія (стан, мапа, брифінг)', () => {
    const a = mkGeo('uA');
    a.minute = 600;
    const b = mkGeo('uA');
    b.minute = 600;
    const snap = (m: Mission) =>
      JSON.stringify({
        briefing: m.briefing,
        units: m.state.units,
        blocked: [...m.state.map.blocked].sort(),
      });
    expect(snap(createMission(a, 'uA'))).toBe(snap(createMission(b, 'uA')));
  });

  it('запуск місії не витягає geo.rng: траєкторія геосцени не змінюється', () => {
    const run = (launch: boolean): string => {
      const g = createGeoGame({ seed: 5, spawnChance: 0 });
      advanceTime(g, 10);
      g.probes.push({
        id: 'probeM',
        kind: 'розвідник',
        pos: { ...g.base },
        target: { ...g.base },
        detected: true,
        status: 'приземлився',
        landedTicksLeft: 8,
      });
      if (launch) createMission(g, 'probeM');
      advanceTime(g, 100);
      return JSON.stringify(g.log);
    };
    expect(run(true)).toBe(run(false));
  });
});

describe('mission: результати', () => {
  it('перемога: усі прибульці мертві → НЛО вилучено, подія mission_won', () => {
    const g = mkGeo('uW');
    const m = createMission(g, 'uW');
    for (const a of m.state.units.filter((u) => u.side === 'alien')) {
      a.alive = false;
      a.hp = 0;
    }
    expect(missionOutcome(m.state)).toBe('перемога');
    completeMission(g, 'uW', 'перемога');
    expect(g.probes.some((u) => u.id === 'uW')).toBe(false);
    const won = g.log.find((e) => e.type === 'mission_won');
    expect(won).toMatchObject({ probeId: 'uW', minute: g.minute });
    expect(() => completeMission(g, 'uW', 'перемога')).toThrow(); // НЛО вже нема
  });

  it('поразка: загін мертвий → НЛО лишається, вікно тече далі', () => {
    const g = mkGeo('uL');
    const m = createMission(g, 'uL');
    for (const s of m.state.units.filter((u) => u.side === 'player')) {
      s.alive = false;
      s.hp = 0;
    }
    expect(missionOutcome(m.state)).toBe('поразка');
    completeMission(g, 'uL', 'поразка');
    expect(g.probes.some((u) => u.id === 'uL')).toBe(true);
    expect(g.log.some((e) => e.type === 'mission_lost' && e.probeId === 'uL')).toBe(true);
    advanceTime(g, 8); // вікно розвідника — 8 тіків
    expect(g.probes.some((u) => u.id === 'uL')).toBe(false);
    expect(g.log.some((e) => e.type === 'probe_left' && e.probeId === 'uL')).toBe(true);
  });

  it('бій не завершено → «триває»', () => {
    const m = createMission(mkGeo('uT'), 'uT');
    expect(missionOutcome(m.state)).toBe('триває');
  });
});

describe('mission: власний загін', () => {
  it('свій загін розміщується на перших точках висадки', () => {
    const g = mkGeo('uC');
    const sq = [makeSoldier('vet1', 'Марко'), makeSoldier('vet2', 'Дана')];
    const m = createMission(g, 'uC', { squad: sq });
    expect(m.state.units.filter((u) => u.side === 'player').length).toBe(2);
    expect(sq.map((u) => u.pos)).toEqual(landed(g, 'uC', SPAWN_CELLS.slice(0, 2)));
  });

  it('порожній, перевеликий або ворожий загін → помилка', () => {
    expect(() => createMission(mkGeo('uD'), 'uD', { squad: [] })).toThrow();
    expect(() =>
      createMission(mkGeo('uE'), 'uE', {
        squad: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => makeSoldier(id, id)), // п22.4: межа — 5
      })
    ).toThrow();
    const spy = makeUnit({ id: 'spy', side: 'alien', pos: { x: 0, y: 0 } });
    expect(() => createMission(mkGeo('uF'), 'uF', { squad: [makeSoldier('x', 'Іван'), spy] })).toThrow();
  });
});

describe('mission: наскрізний цикл', () => {
  it('НЛО летить до бази → виявлений → ціль місії; після перемоги НЛО нема на радарі', () => {
    const g = createGeoGame({ seed: 11, spawnChance: 0 });
    g.probes.push({
      id: 'probe8',
      kind: 'збирач',
      pos: { x: 3, y: 3 },
      target: { ...g.base },
      detected: false,
      status: 'летить',
      landedTicksLeft: 16,
    });
    let ticks = 0;
    while (missionTargets(g).length === 0 && ticks < 100) {
      advanceTime(g, 1);
      ticks++;
    }
    expect(missionTargets(g).map((u) => u.id)).toEqual(['probe8']);
    const m = createMission(g, 'probe8');
    // швидка перемога: прибульці «зачищені»
    for (const a of m.state.units.filter((u) => u.side === 'alien')) {
      a.alive = false;
      a.hp = 0;
    }
    expect(missionOutcome(m.state)).toBe('перемога');
    completeMission(g, 'probe8', 'перемога');
    expect(g.probes.length).toBe(0);
    expect(g.log.some((e) => e.type === 'mission_won' && e.probeId === 'probe8')).toBe(true);
  });
});

describe('mission: витратники загону (П11.4, ADR-0058)', () => {
  it('opts.items проходить у стан бою; без opts.items — поля items немає', () => {
    const squad = [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена')];
    const withItems = createMission(mkGeo('uI1'), 'uI1', {
      squad,
      items: { s1: { medkit: true, grenade: true } },
    });
    expect(withItems.state.items).toEqual({ s1: { medkit: true, grenade: true } });
    const bare = createMission(mkGeo('uI2'), 'uI2', { squad: [makeSoldier('s9', 'Тарас')] });
    expect(bare.state.items).toBeUndefined();
  });
});

// --- П15.2 (ADR-0075): третій результат місії «евакуйовано» ---

describe('mission: П15.2 — третій результат (ADR-0075)', () => {
  function killSide(state: Mission['state'], side: 'player' | 'alien'): void {
    for (const u of state.units.filter((x) => x.side === side)) {
      u.alive = false;
      u.hp = 0;
    }
  }

  it('EARS 3: часткова евакуація + загін загинув → «евакуйовано», НЛО лишається', () => {
    const g = mkGeo('uP1');
    const m = createMission(g, 'uP1');
    evacuate(m.state, 's1');
    killSide(m.state, 'player');
    expect(missionOutcome(m.state)).toBe('евакуйовано'); // не «поразка»: 1 евакуйований
    completeMission(g, 'uP1', 'евакуйовано');
    expect(g.log.filter((e) => e.type === 'mission_evacuated')).toEqual([{ type: 'mission_evacuated', probeId: 'uP1', minute: g.minute }]);
    expect(g.log.some((e) => e.type === 'mission_won' || e.type === 'mission_lost')).toBe(false); // без премій/поразки
    expect(g.probes.some((u) => u.id === 'uP1')).toBe(true); // НЛО лишається приземленим
  });

  it('EARS 3: повна евакуація → «евакуйовано» (порожнє поле ≠ поразка)', () => {
    const g = mkGeo('uP2');
    const m = createMission(g, 'uP2');
    evacuate(m.state, 's1');
    evacuate(m.state, 's2');
    evacuate(m.state, 's3');
    expect(missionOutcome(m.state)).toBe('евакуйовано');
    completeMission(g, 'uP2', 'евакуйовано');
    expect(g.log.filter((e) => e.type === 'mission_evacuated')).toHaveLength(1);
  });

  it('EARS 8: вікно посадки тікає чинною логікою; місію можна повторити новим загоном', () => {
    const g = mkGeo('uP3');
    const m = createMission(g, 'uP3');
    evacuate(m.state, 's1');
    killSide(m.state, 'player');
    completeMission(g, 'uP3', 'евакуйовано');
    expect(missionTargets(g).map((u) => u.id)).toEqual(['uP3']); // кандидат на повторну місію
    const m2 = createMission(g, 'uP3'); // новий загін за замовчуванням
    expect(m2.state.units.filter((u) => u.side === 'player')).toHaveLength(3);
    expect(m2.state.evacuated).toEqual([]); // новий бій — без евакуйованих
    advanceTime(g, 8); // вікно розвідника — 8 тіків; після евакуації тікає далі
    expect(g.probes.some((u) => u.id === 'uP3')).toBe(false);
    expect(g.log.some((e) => e.type === 'probe_left' && e.probeId === 'uP3')).toBe(true);
  });

  it('кутовий випадок (рішення власника №5): часткова евакуація + зачистка прибульців → ПЕРЕМОГА з пріоритетом', () => {
    const g = mkGeo('uP4');
    const m = createMission(g, 'uP4');
    evacuate(m.state, 's1');
    killSide(m.state, 'alien'); // останній солдат на полі знищив усіх прибульців
    expect(missionOutcome(m.state)).toBe('перемога'); // перемога має пріоритет над «евакуйовано»
    completeMission(g, 'uP4', 'перемога');
    expect(g.probes.some((u) => u.id === 'uP4')).toBe(false); // зачищено
    expect(g.log.some((e) => e.type === 'mission_won' && e.probeId === 'uP4')).toBe(true);
    expect(g.log.some((e) => e.type === 'mission_evacuated')).toBe(false);
  });

  it('часткова евакуація, бій триває → «триває»; EARS 4: без евакуйованих — чинна поразка', () => {
    const m = createMission(mkGeo('uP5'), 'uP5');
    evacuate(m.state, 's1');
    expect(missionOutcome(m.state)).toBe('триває'); // 2 живих на полі
    const m2 = createMission(mkGeo('uP6'), 'uP6');
    killSide(m2.state, 'player');
    expect(m2.state.evacuated?.length ?? 0).toBe(0);
    expect(missionOutcome(m2.state)).toBe('поразка'); // 0 евакуйованих — поразка 5.0 без змін
  });
});

// --- Т.14: прогалини за мутаційним прогоном ---

describe('mission: Т.14 — перебір сідів бойовища', () => {
  const open = (): GameMap => ({ width: 20, height: 20, blocked: new Set() });
  // Стіна x = 10 на всю висоту: зона висадки ціла, демони відрізані.
  const walled = (): GameMap => ({ width: 20, height: 20, blocked: new Set(Array.from({ length: 20 }, (_, y) => '10,' + y)) });
  afterEach(() => {
    gen.fake = null;
  });

  // п23.3 (ADR-0194): місія зонда бере districtMap; перебір сідів makeTestMap лишився у
  // connectedMap — мапи штурму бази і Брами (assault.ts).
  it("незв'язна мапа відкидається: сіди перебираються як seed, seed+1, … до першої зв'язної", () => {
    const seed = missionSeed(mkGeo('uS'), 'uS');
    const asked: number[] = [];
    gen.fake = (s) => {
      asked.push(s);
      return s === seed + 2 ? open() : walled();
    };
    expect(connectedMap(seed).blocked.size).toBe(0);
    expect(asked).toEqual([seed, seed + 1, seed + 2]);
  });

  it("50 сідів без зв'язної мапи → помилка, 51-ї спроби немає", () => {
    let calls = 0;
    gen.fake = () => {
      calls++;
      return walled();
    };
    expect(() => connectedMap(1)).toThrow('Не вдалося згенерувати');
    expect(calls).toBe(50);
  });
});

describe('mission: п23.3 — districtMap, перебір сідів рельєфу', () => {
  afterEach(() => {
    gen.relief = null;
  });
  // Стіна x = 10 на всю висоту — висадка відрізана від ворогів; вода по x = 10 — так само (не проходиться).
  const wall = (): Set<string> => new Set(Array.from({ length: 20 }, (_, y) => '10,' + y));

  it("50 незв'язних рельєфів → помилка з районом; вода теж рве зв'язність", () => {
    let calls = 0;
    gen.relief = () => {
      calls++;
      return { blocked: wall(), low: new Set(), water: new Set() };
    };
    expect(() => districtMap('east', 1)).toThrow('Не вдалося згенерувати зв’язне бойовище району east');
    expect(calls).toBe(50);
    gen.relief = () => ({ blocked: new Set(), low: new Set(), water: wall() });
    expect(() => districtMap('west', 1)).toThrow('району west');
  });

  it('рельєф без перешкод: стіни, вода й лави в чистих зонах прибрано; лави — не на стінах і воді', () => {
    gen.relief = () => ({
      blocked: new Set(['2,2', '5,5']),
      low: new Set(['17,17', '5,5', '6,6', '7,7']),
      water: new Set(['17,18', '7,7']),
    });
    const m = districtMap('north', 3);
    expect(m.blocked.has('2,2')).toBe(false);
    expect(m.blocked.has('5,5')).toBe(true);
    expect(m.water?.has('17,18')).toBe(false); // зона цивільних
    expect(m.water?.has('7,7')).toBe(true);
    expect(m.low?.has('17,17')).toBe(false);
    expect(m.low?.has('5,5')).toBe(false);
    expect(m.low?.has('7,7')).toBe(false);
    expect(m.low?.has('6,6')).toBe(true);
    gen.relief = () => ({ blocked: new Set(), low: new Set(), water: new Set() });
    expect(districtMap('north', 3).water).toBeUndefined(); // без води — поля немає
  });
});

describe('mission: Т.14 — сід, склад бою, причини відмов', () => {
  it('сід — FNV-1a рядка «id:хвилина»; роздільник розводить u1+23 і u12+3', () => {
    const at = (minute: number): GeoState => ({ ...mkGeo('u'), minute });
    expect(missionSeed(at(600), 'uA')).toBe(1749931695);
    expect(missionSeed(at(23), 'u1')).not.toBe(missionSeed(at(3), 'u12'));
  });

  it('типовий загін і демони: id та імена; стандартний солдат', () => {
    const m = createMission(mkGeo('uA'), 'uA');
    expect(m.state.units.map((u) => u.id + ' ' + u.name)).toEqual(['s1 Іван', 's2 Олена', 's3 Тарас', 'a1 Демон Карх', 'a2 Демон Грумх']);
    expect(makeSoldier('n1', 'Ніна')).toMatchObject({ id: 'n1', side: 'player', pos: { x: 0, y: 0 }, firingAccuracy: 0.6, weapon: RIFLE });
  });

  it('відмова запуску називає причину', () => {
    const noTarget = 'лише з приземленого виявленого зонду Розриву: ';
    expect(() => createMission(mkGeo('uX'), 'нема')).toThrow(noTarget + 'нема');
    expect(() => createMission(mkGeo('u1', false), 'u1')).toThrow(noTarget + 'u1');
    expect(() => createMission(mkGeo('u2', true, 'летить'), 'u2')).toThrow(noTarget + 'u2');
    expect(() => createMission(mkGeo('uD'), 'uD', { squad: [] })).toThrow('Загін не може бути порожнім');
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => makeSoldier(id, id));
    expect(() => createMission(mkGeo('uE'), 'uE', { squad: six })).toThrow('Максимум 5 оперативників у зоні висадки');
    const spy = makeUnit({ id: 'spy', side: 'alien', pos: { x: 0, y: 0 } });
    expect(() => createMission(mkGeo('uF'), 'uF', { squad: [spy] })).toThrow('лише оперативники гравця: spy');
  });

  it('стан бою без списку evacuated: загін мертвий → «поразка»', () => {
    const m = createMission(mkGeo('uO'), 'uO');
    delete m.state.evacuated;
    for (const u of m.state.units) if (u.side === 'player') u.alive = false;
    expect(missionOutcome(m.state)).toBe('поразка');
  });

  it('completeMission серед кількох зондів: невідомий → помилка без запису; перемога прибирає лише свій', () => {
    const g = mkGeo('uK');
    g.probes.push({ ...g.probes[0], id: 'uZ' });
    const logged = g.log.length;
    expect(() => completeMission(g, 'нема', 'поразка')).toThrow('Невідомий зонд Розриву: нема');
    expect(g.log).toHaveLength(logged);
    completeMission(g, 'uK', 'перемога');
    expect(g.probes.map((u) => u.id)).toEqual(['uZ']);
  });
});

// #918: точкові тести мутантів mission.ts — виходи «Остання оборона» («hold») й «Ескорт», AP кур'єра.
describe('missionOutcome: мета «hold» («Остання оборона»)', () => {
  const geo = (): GeoState => {
    const g = createGeoGame({ seed: 3, spawnChance: 0 });
    g.probes.push({
      id: 'p',
      kind: 'розвідник',
      pos: { ...g.base },
      target: { ...g.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 16,
    });
    return g;
  };
  const mk = (turns: number, waves: { done: boolean }[]) => {
    const m = createMission(geo(), 'p');
    m.state.objective = { kind: 'hold', turns, waves: waves as never };
    return m.state;
  };

  it('нікого з гравця немає — поразка; хід рівно `turns` — триває, наступний — перемога', () => {
    const st = mk(4, [{ done: false }]);
    expect(missionOutcome(st)).toBe('триває');
    st.turn = 4;
    expect(missionOutcome(st)).toBe('триває');
    st.turn = 5;
    expect(missionOutcome(st)).toBe('перемога');
    for (const u of st.units) if (u.side === 'player') u.alive = false;
    expect(missionOutcome(st)).toBe('поразка');
  });

  it('усі хвилі з’явились і ворогів на полі немає — перемога; одна хвиля попереду чи живий ворог — триває', () => {
    const st = mk(9, [{ done: true }, { done: false }]);
    for (const u of st.units) if (u.side === 'alien') u.alive = false;
    expect(missionOutcome(st)).toBe('триває'); // друга хвиля ще не з’явилась
    const done = mk(9, [{ done: true }, { done: true }]);
    expect(missionOutcome(done)).toBe('триває'); // хвилі скінчились, але вороги живі
    for (const u of done.units) if (u.side === 'alien') u.alive = false;
    expect(missionOutcome(done)).toBe('перемога');
  });
});

describe('missionOutcome: мета «Ескорт»', () => {
  it('техномант у зоні евакуації — перемога лише на клітинці зони (x і y разом)', () => {
    const g = createGeoGame({ seed: 3, spawnChance: 0 });
    g.probes.push({
      id: 'p',
      kind: 'розвідник',
      pos: { ...g.base },
      target: { ...g.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 16,
    });
    const m = createMission(g, 'p');
    const t = m.state.units.find((u) => u.side === 'player')!;
    const aliens = m.state.units.filter((u) => u.side === 'alien');
    t.pos = { x: 5, y: 5 };
    m.state.objective = { kind: 'escort', id: t.id, zone: [{ x: 5, y: 5 }] };
    expect(missionOutcome(m.state)).toBe('перемога');
    m.state.objective = { kind: 'escort', id: t.id, zone: [{ x: 5, y: 6 }] };
    expect(missionOutcome(m.state)).not.toBe('перемога');
    m.state.objective = {
      kind: 'escort',
      id: t.id,
      zone: [
        { x: 6, y: 5 },
        { x: 4, y: 4 },
      ],
    };
    expect(missionOutcome(m.state)).not.toBe('перемога');
    t.alive = false;
    expect(missionOutcome(m.state)).toBe('поразка');
    expect(aliens.length).toBeGreaterThan(0);
  });
});

describe('courierAp: шлях кур’єра до розлому', () => {
  const flat = (w: number, h: number, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });

  it('AP = відстань / COURIER_TURNS, округлено, не менше 1; вгору й вниз по мапі', () => {
    const m = flat(30, 30);
    expect(courierAp(m, { x: 0, y: 0 }, [{ x: 0, y: 0 }])).toBe(1); // відстань 0 → мінімум 1
    expect(courierAp(m, { x: 0, y: 12 }, [{ x: 0, y: 0 }])).toBe(Math.round(12 / COURIER_TURNS)); // вгору (y − 1)
    expect(courierAp(m, { x: 0, y: 0 }, [{ x: 0, y: 12 }])).toBe(Math.round(12 / COURIER_TURNS)); // вниз
    expect(courierAp(m, { x: 3, y: 3 }, [{ x: 9, y: 9 }])).toBe(Math.round(12 / COURIER_TURNS));
    expect(courierAp(m, { x: 9, y: 0 }, [{ x: 0, y: 0 }])).toBe(Math.round(9 / COURIER_TURNS)); // вліво (x − 1); 9/6 = 1,5 → 2 (не floor)
    expect(courierAp(m, { x: 0, y: 0 }, [{ x: 10, y: 0 }])).toBe(Math.round(10 / COURIER_TURNS)); // 10/6 = 1,67 → 2 (не floor)
  });

  it('обхід перешкод довший за пряму; недосяжний розлом — throw', () => {
    const wall = Array.from({ length: 4 }, (_, y) => '2,' + y); // стіна x=2, y 0..3 на мапі 5×5: обхід через y=4
    const m = flat(5, 5, wall);
    expect(courierAp(m, { x: 0, y: 0 }, [{ x: 4, y: 0 }])).toBe(Math.round(12 / COURIER_TURNS));
    const closed = flat(
      5,
      5,
      Array.from({ length: 5 }, (_, y) => '2,' + y)
    );
    expect(() => courierAp(closed, { x: 0, y: 0 }, [{ x: 4, y: 0 }])).toThrow("Розлом недосяжний для кур'єра");
  });
});
