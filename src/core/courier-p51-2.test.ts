// п51.2 (Т.487; ADR-0291, рішення власника «Кур'єр Розриву · фаза»): інцидент «Кур'єр Розриву» — ядро.
// Сьомий тип від загрози 25; гончак-кур'єр (HP 12, броня 1, без атаки) з верхнього краю зони ворогів щохід біжить до
// розлому — зони 3 × 3 протилежного кута; AP — за довжиною шляху (≈ 6 ходів). Убили — перемога, дійшов — поразка.
// У кампанії інцидент вимкнено прапорцем COURIER_IN_PLAY до п51.3 (назва, брифінг, розлом і руна на полі).
import { describe, expect, it } from 'vitest';
import { endTurn, evacuate, type GameState, type Unit } from './combat';
import { aiStep } from './ai';
import { createGeoGame, type GeoEvent } from './geo';
import {
  COURIER_IN_PLAY,
  COURIER_THREAT,
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  courierAllowed,
  regionCells,
  incidentsTick,
  rollIncident,
  type IncidentsState,
} from './incidents';
import {
  ALIEN_SPAWN,
  COURIER_ARMOR,
  COURIER_HP,
  COURIER_ID,
  COURIER_STARTS,
  COURIER_TURNS,
  INCIDENT_ALIENS,
  courierAp,
  createIncidentMission,
  makeSoldier,
  missionOutcome,
  riftZone,
  type Mission,
} from './mission';
import { createRegions, REGION_IDS, type RegionId } from './regions';
import { deserializeParty, serializeParty, createParty } from './save';

function courierMission(seed = 5, region: RegionId = 'west', threat = COURIER_THREAT, n = 3): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type: "кур'єр", region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const squad = ['Іван', 'Олена', 'Тарас', 'Ліна', 'Марко'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
  return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat });
}

const courierOf = (s: GameState): Unit => s.units.find((u) => u.id === COURIER_ID)!;
const fighters = (s: GameState): Unit[] => s.units.filter((u) => u.side === 'player' && u.alive);
const kill = (us: Unit[]): void => us.forEach((u) => Object.assign(u, { alive: false, hp: 0 }));
const inZone = (u: Unit, zone: { x: number; y: number }[]): boolean => zone.some((c) => c.x === u.pos.x && c.y === u.pos.y);
// хід загону без дій, хід ворогів — ШІ до кінця
function enemyRound(s: GameState): void {
  endTurn(s);
  for (let k = 0; k < 300 && aiStep(s); k++);
  endTurn(s);
}

describe("п51.2: поява «Кур'єра Розриву» — сьомий тип від загрози 25", () => {
  it('тип — сьомий у переліку, поріг — 25; у кампанії до п51.3 вимкнено', () => {
    expect(INCIDENT_TYPES).toEqual(['порятунок', 'якір', 'оборона', 'ескорт', 'гніздо', 'диверсія', "кур'єр"]);
    expect(COURIER_THREAT).toBe(25);
    expect(COURIER_IN_PLAY).toBe(false);
    expect(courierAllowed(40)).toBe(false);
    expect(courierAllowed(24, true)).toBe(false);
    expect(courierAllowed(25, true)).toBe(true);
  });

  it("без дозволу «Кур'єра» розіграш той самий, що й до п51.2 (ті самі кидки й типи)", () => {
    const regions = createRegions();
    for (let day = 2; day < 200; day++)
      for (const nest of [false, true])
        for (const sab of [false, true]) {
          const a = rollIncident(31, day, regions, nest, true, sab);
          expect(rollIncident(31, day, regions, nest, true, sab, false)).toEqual(a);
          expect(a?.type).not.toBe("кур'єр");
        }
  });

  it("з дозволом — рівною часткою (1/7 з «Гніздом» і «Диверсією»); парний — ніколи не «Кур'єр»", () => {
    const regions = createRegions();
    let n = 0;
    let hits = 0;
    for (let day = 2; day < 2102; day++) {
      const r = rollIncident(77, day, regions, true, true, true, true);
      if (r === null) continue;
      n++;
      if (r.type === "кур'єр") hits++;
      if (r.second) expect(['порятунок', 'якір', 'оборона', 'ескорт']).toContain(r.second.type);
    }
    expect(hits / n).toBeGreaterThan(1 / 7 - 0.04);
    expect(hits / n).toBeLessThan(1 / 7 + 0.04);
  });

  it('incidentsTick: лише з прапорцем і загрозою від 25; без прапорця (типово) — ніколи', () => {
    const run = (threat: number, on?: boolean): string[] => {
      const st: IncidentsState = { list: [], nextId: 1, day: 1 };
      const log: GeoEvent[] = [];
      const types: string[] = [];
      for (let day = 2; day < 300; day++) {
        st.list = [];
        incidentsTick(st, log, createRegions(), 4242, day * 1440, day, threat, true, on);
        types.push(...st.list.map((i) => i.type));
      }
      return types;
    };
    expect(run(24, true)).not.toContain("кур'єр");
    expect(run(25, true)).toContain("кур'єр");
    expect(run(60)).not.toContain("кур'єр");
  });

  it("сейв з інцидентом «Кур'єра» читається, тип зберігається", () => {
    const p = createParty(11);
    const inc = p.campaign.incidents;
    inc.list = [
      { id: 'incident9', type: "кур'єр", region: 'west', pos: regionCells('west')[0], spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES },
    ];
    inc.nextId = 10;
    expect(deserializeParty(serializeParty(p)).campaign.incidents.list.map((i) => i.type)).toContain("кур'єр");
  });
});

describe("п51.2: бій «Кур'єра Розриву» — кур'єр, розлом, результат", () => {
  it("кур'єр — гончак з HP 12, бронею 1, без зброї, на верхньому краї зони ворогів; охорона — звичайний склад", () => {
    const m = courierMission();
    const c = courierOf(m.state);
    expect(c).toMatchObject({ side: 'alien', kind: 'hound', courier: true, hp: COURIER_HP, maxHp: COURIER_HP, armor: COURIER_ARMOR });
    expect(c.firingAccuracy).toBe(0);
    expect(c.weapon.range).toBe(0);
    expect(COURIER_STARTS).toContainEqual(c.pos);
    const guard = m.state.units.filter((u) => u.side === 'alien' && !u.courier);
    expect(guard.length).toBe(INCIDENT_ALIENS);
    expect(m.briefing).toMatchObject({ incident: "кур'єр", aliens: INCIDENT_ALIENS + 1 });
    expect(m.state.courier).toEqual({ id: COURIER_ID, zone: riftZone() });
    expect(m.state.enemyZone).toEqual(riftZone());
  });

  it("AP кур'єра — довжина шляху до розлому / 6 з округленням; той самий сід — той самий бій", () => {
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 6; seed++) {
        const m = courierMission(seed, region);
        const c = courierOf(m.state);
        expect(c.maxAp).toBe(courierAp(m.state.map, c.pos, riftZone()));
        expect(JSON.stringify(courierMission(seed, region).state.units)).toBe(JSON.stringify(m.state.units));
      }
  });

  it("великий загін і НГ+: кур'єр стає на вільну клітинку біля зони ворогів, не на іншого юніта", () => {
    const geo = createGeoGame({ seed: 3 });
    const incidents: IncidentsState = {
      list: [{ id: 'i3', type: "кур'єр", region: 'east', pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
      nextId: 4,
      day: 1,
    };
    const squad = ['А', 'Б', 'В', 'Г', 'Д'].map((n, i) => makeSoldier('s' + (i + 1), n));
    const m = createIncidentMission(geo, incidents, 'i3', { squad, threat: 0, ngEnemies: 3 });
    const keys = m.state.units.map((u) => u.pos.x + ',' + u.pos.y);
    expect(new Set(keys).size).toBe(keys.length);
    const c = courierOf(m.state);
    expect(Math.max(Math.abs(c.pos.x - ALIEN_SPAWN[0].x), Math.abs(c.pos.y - ALIEN_SPAWN[0].y))).toBeLessThanOrEqual(2);
  });

  it("без охорони й з пасивним загоном кур'єр доходить до розлому за 5–7 ходів ворогів — поразка", () => {
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 8; seed++) {
        const s = courierMission(seed, region).state;
        kill(s.units.filter((u) => u.side === 'alien' && !u.courier));
        let t = 0;
        while (missionOutcome(s) === 'триває' && t < 20) {
          enemyRound(s);
          t++;
        }
        expect(missionOutcome(s), region + seed).toBe('поразка');
        expect(inZone(courierOf(s), riftZone())).toBe(true);
        expect(t, region + seed).toBeGreaterThanOrEqual(COURIER_TURNS - 1);
        expect(t, region + seed).toBeLessThanOrEqual(COURIER_TURNS + 1);
      }
  });

  it("кур'єр не атакує й не стає в дозор: боєць впритул цілий, кур'єр лише рухається", () => {
    const s = courierMission(7, 'north').state;
    kill(s.units.filter((u) => u.side === 'alien' && !u.courier));
    const c = courierOf(s);
    const f = fighters(s)[0];
    const hp = f.hp;
    f.pos = { x: c.pos.x, y: c.pos.y + 1 };
    for (let r = 0; r < 3; r++) enemyRound(s);
    expect(f.hp).toBe(hp);
    expect(c.overwatch).toBe(false);
    const own = s.log.filter((e) => 'unitId' in e && e.unitId === COURIER_ID).map((e) => e.type);
    expect(new Set(own)).toEqual(new Set(['move']));
  });

  it("кур'єра вбито — перемога, навіть коли охорона жива", () => {
    const s = courierMission().state;
    expect(missionOutcome(s)).toBe('триває');
    kill([courierOf(s)]);
    expect(s.units.some((u) => u.side === 'alien' && u.alive)).toBe(true);
    expect(missionOutcome(s)).toBe('перемога');
  });

  it("кур'єр на клітинці розлому — поразка; вбитий на ній — перемога", () => {
    const s = courierMission().state;
    courierOf(s).pos = { ...riftZone()[4] };
    expect(missionOutcome(s)).toBe('поразка');
    kill([courierOf(s)]);
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('загін вийшов — «евакуйовано» (як пропущений), загинув — поразка; поки є бійці — триває', () => {
    const a = courierMission().state;
    kill(fighters(a));
    expect(missionOutcome(a)).toBe('поразка');
    const b = courierMission().state;
    const [first, ...rest] = fighters(b);
    kill(rest);
    expect(missionOutcome(b)).toBe('триває');
    first.ap = first.maxAp;
    evacuate(b, first.id);
    expect(missionOutcome(b)).toBe('евакуйовано');
  });
});
