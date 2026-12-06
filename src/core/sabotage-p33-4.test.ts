// п33.4 (Т.346; ADR-0265 п. 5, рішення власника «Як радиш, схвалюю»): інцидент «Диверсія» — ядро й бот.
// Шостий тип від загрози 20; три заряди в центрах кутів мапи (крім кута загону); заряд — дія бійця на його клітинці;
// після третього — 5 ходів загону до вибуху; бійці поза зоною висадки гинуть; перемога — хоч один боєць евакуювався
// після третього заряду. У кампанії інцидент вимкнено прапорцем SABOTAGE_IN_PLAY до п33.5 (плитка, заряди, лічильник).
import { describe, expect, it } from 'vitest';
import { PLANT_AP_COST, blastIn, endTurn, evacuate, isImpassable, plantBlock, plantCharge, type GameState, type Unit } from './combat';
import { createGeoGame, type GeoEvent } from './geo';
import {
  INCIDENT_TYPES,
  SABOTAGE_IN_PLAY,
  SABOTAGE_THREAT,
  incidentsTick,
  regionCells,
  rollIncident,
  sabotageAllowed,
  type IncidentsState,
} from './incidents';
import {
  MISSION_CORNERS,
  SABOTAGE_FUSE,
  SQUAD_SPAWN,
  createIncidentMission,
  makeSoldier,
  missionOutcome,
  sabotageCharges,
  type Mission,
} from './mission';
import { autoBattle } from './ai-bot';
import { createRegions, REGION_IDS, type RegionId } from './regions';
import { createParty, deserializeParty, serializeParty } from './save';

function sabotageMission(seed = 5, region: RegionId = 'west', threat = SABOTAGE_THREAT): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type: 'диверсія', region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const squad = [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена'), makeSoldier('s3', 'Тарас'), makeSoldier('s4', 'Ліна')];
  return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat });
}

const fighters = (s: GameState): Unit[] => s.units.filter((u) => u.side === 'player' && u.alive && !u.civilian && !u.objective);
const killAliens = (s: GameState): void =>
  s.units
    .filter((u) => u.side === 'alien')
    .forEach((u) => {
      u.alive = false;
      u.hp = 0;
    });
// хід ворогів без дій — до наступного ходу загону
const skipRound = (s: GameState): void => {
  endTurn(s);
  endTurn(s);
};
// поставити бійця на клітинку (вільну від інших) — тест правил, а не шляху
const place = (s: GameState, u: Unit, x: number, y: number): void => {
  for (const o of s.units) if (o !== u && o.alive && o.pos.x === x && o.pos.y === y) o.pos = { x: 0, y: 19 - s.units.indexOf(o) };
  u.pos = { x, y };
};
// поза зоною висадки — на першу прохідну вільну клітинку середини мапи
const outOfZone = (s: GameState, us: Unit[]): void => {
  let k = 0;
  for (const u of us) {
    for (; k < 400; k++) {
      const c = { x: 5 + (k % 10), y: 8 + Math.floor(k / 10) };
      if (isImpassable(s.map, c) || s.units.some((o) => o.alive && o.pos.x === c.x && o.pos.y === c.y)) continue;
      u.pos = c;
      k++;
      break;
    }
  }
};
const plantAll = (s: GameState): void => {
  const f = fighters(s)[0];
  for (const c of s.sabotage!.charges) {
    place(s, f, c.x, c.y);
    f.ap = PLANT_AP_COST;
    plantCharge(s, f.id);
  }
};

describe('п33.4: поява «Диверсії» — шостий тип від загрози 20', () => {
  it('тип — шостий у переліку, поріг — 20; у кампанії до п33.5 вимкнено', () => {
    expect(INCIDENT_TYPES).toEqual(['порятунок', 'якір', 'оборона', 'ескорт', 'гніздо', 'диверсія']);
    expect(SABOTAGE_THREAT).toBe(20);
    expect(SABOTAGE_IN_PLAY).toBe(false);
    expect(sabotageAllowed(30)).toBe(false);
    expect(sabotageAllowed(19, true)).toBe(false);
    expect(sabotageAllowed(20, true)).toBe(true);
  });

  it("без дозволу «Диверсії» розіграш той самий, що й до п33.4 (перші чотири / п'ять типів, ті самі кидки)", () => {
    const regions = createRegions();
    for (let day = 2; day < 200; day++)
      for (const nest of [false, true])
        for (const pair of [false, true]) {
          const a = rollIncident(31, day, regions, nest, pair);
          const b = rollIncident(31, day, regions, nest, pair, false);
          expect(b).toEqual(a);
          expect(a?.type).not.toBe('диверсія');
          if (!nest) expect(a?.type).not.toBe('гніздо');
        }
  });

  it('з дозволом — «Диверсія» рівною часткою (1/5 без «Гнізда», 1/6 з ним); парний — ніколи не «Диверсія»', () => {
    const regions = createRegions();
    for (const [nest, share] of [
      [false, 1 / 5],
      [true, 1 / 6],
    ] as const) {
      let n = 0;
      let sab = 0;
      for (let day = 2; day < 1202; day++) {
        const r = rollIncident(77, day, regions, nest, true, true);
        if (r === null) continue;
        n++;
        if (r.type === 'диверсія') sab++;
        if (r.second) expect(['порятунок', 'якір', 'оборона', 'ескорт']).toContain(r.second.type);
      }
      expect(sab / n).toBeGreaterThan(share - 0.05);
      expect(sab / n).toBeLessThan(share + 0.05);
    }
  });

  it('incidentsTick: «Диверсія» — лише з прапорцем і загрозою від 20; без прапорця (як у кампанії) — ніколи', () => {
    const run = (threat: number, on?: boolean): string[] => {
      const st: IncidentsState = { list: [], nextId: 1, day: 1 };
      const log: GeoEvent[] = [];
      const types: string[] = [];
      for (let day = 2; day < 300; day++) {
        st.list = [];
        incidentsTick(st, log, createRegions(), 4242, day * 1440, day, threat, on);
        types.push(...st.list.map((i) => i.type));
      }
      return types;
    };
    expect(run(19, true)).not.toContain('диверсія');
    expect(run(20, true)).toContain('диверсія');
    expect(run(40)).not.toContain('диверсія');
  });

  it('сейв: інцидент «Диверсія» — save → load → save байт-у-байт', () => {
    const p = createParty(9);
    p.campaign.incidents = {
      list: [{ id: 'incident1', type: 'диверсія', region: 'west', pos: regionCells('west')[0], spawnedAt: 0, expiresAt: 720 }],
      nextId: 2,
      day: 1,
    };
    const json = serializeParty(p, 'T');
    const q = deserializeParty(json);
    expect(q.campaign.incidents.list.map((i) => i.type)).toEqual(['диверсія']);
    expect(serializeParty(q, 'T')).toBe(json);
  });
});

describe('п33.4: місія «Диверсії» — заряди, дія, відлік, вибух', () => {
  it('три заряди — центри кутів мапи, крім кута загону (зокрема кут ворогів); клітинки прохідні', () => {
    expect(sabotageCharges()).toEqual(MISSION_CORNERS.filter((c) => c.x !== SQUAD_SPAWN[0].x || c.y !== SQUAD_SPAWN[0].y));
    expect(sabotageCharges()).toEqual([
      { x: 17, y: 2 },
      { x: 2, y: 17 },
      { x: 17, y: 17 },
    ]);
    for (const region of REGION_IDS)
      for (let seed = 1; seed <= 6; seed++) {
        const s = sabotageMission(seed, region).state;
        expect(s.sabotage).toEqual({ charges: sabotageCharges(), planted: [false, false, false], fuse: SABOTAGE_FUSE });
        for (const c of s.sabotage!.charges) expect(isImpassable(s.map, c)).toBe(false);
      }
    expect(SABOTAGE_FUSE).toBe(5);
  });

  it('заряд — лише боєць на клітинці незакладеного заряду і з AP; дія знімає PLANT_AP_COST і не тягне RNG', () => {
    const s = sabotageMission().state;
    const f = fighters(s)[0];
    expect(plantBlock(s, f)).toBe('cell');
    expect(() => plantCharge(s, f.id)).toThrow('на його клітинці');
    place(s, f, 2, 17);
    f.ap = PLANT_AP_COST - 1;
    expect(plantBlock(s, f)).toBe('ap');
    expect(() => plantCharge(s, f.id)).toThrow('очок дій');
    f.ap = PLANT_AP_COST + 3;
    expect(plantBlock(s, f)).toBeNull();
    const twin = sabotageMission().state; // той самий бойовий потік без дії — наступний кидок збігається
    plantCharge(s, f.id);
    expect(s.rng()).toBe(twin.rng());
    expect(f.ap).toBe(3);
    expect(s.sabotage!.planted).toEqual([false, true, false]);
    expect(s.log.at(-1)).toEqual({ type: 'charge_planted', unitId: f.id, pos: { x: 2, y: 17 }, left: 2 });
    expect(plantBlock(s, f)).toBe('cell'); // уже закладено
    expect(blastIn(s)).toBeUndefined();
  });

  it('після третього заряду — «Вибух через 5…1», на початку 5-го ходу після нього бійці поза зоною гинуть', () => {
    const s = sabotageMission().state;
    killAliens(s);
    plantAll(s);
    const turn = s.turn;
    expect(s.sabotage!.blastTurn).toBe(turn + 5);
    expect(s.log.at(-1)).toMatchObject({ type: 'charge_planted', left: 0 });
    const [a, b, ...others] = fighters(s);
    place(s, b, SQUAD_SPAWN[0].x, SQUAD_SPAWN[0].y);
    outOfZone(s, [a, ...others]);
    const left: number[] = [];
    for (let i = 0; i < 5; i++) {
      left.push(blastIn(s) as number);
      expect(a.alive).toBe(true);
      skipRound(s);
    }
    expect(left).toEqual([5, 4, 3, 2, 1]);
    expect(s.turn).toBe(turn + 5);
    expect(a.alive).toBe(false); // поза зоною висадки
    expect(b.alive).toBe(true); // у зоні
    const blast = s.log.find((e) => e.type === 'blast');
    expect(blast).toEqual({ type: 'blast', killed: [a, ...others].map((u) => u.id) });
    expect(s.log.filter((e) => e.type === 'death' && e.unitId === a.id)).toHaveLength(1);
    expect(blastIn(s)).toBeUndefined();
    skipRound(s);
    expect(s.log.filter((e) => e.type === 'blast')).toHaveLength(1); // вибух — раз
    expect(missionOutcome(s)).toBe('триває'); // вцілілий у зоні — ще не евакуювався
    evacuate(s, b.id);
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('результат: бійці на полі — бій триває і без ворогів; евакуація до третього заряду — не перемога', () => {
    const s = sabotageMission().state;
    killAliens(s);
    expect(missionOutcome(s)).toBe('триває');
    const all = fighters(s);
    const early = all[0];
    place(s, early, SQUAD_SPAWN[0].x, SQUAD_SPAWN[0].y);
    evacuate(s, early.id);
    plantAll(s);
    for (const u of fighters(s)) {
      u.alive = false;
      u.hp = 0;
    }
    expect(missionOutcome(s)).toBe('евакуйовано'); // вийшов до відліку — як пропущений інцидент
  });

  it('результат: загін загинув — поразка; евакуація після третього заряду — перемога, решта може загинути', () => {
    const lost = sabotageMission().state;
    for (const u of fighters(lost)) {
      u.alive = false;
      u.hp = 0;
    }
    expect(missionOutcome(lost)).toBe('поразка');

    const s = sabotageMission().state;
    killAliens(s);
    plantAll(s);
    const [a, ...rest] = fighters(s);
    place(s, a, SQUAD_SPAWN[0].x, SQUAD_SPAWN[0].y);
    a.ap = 10;
    evacuate(s, a.id);
    outOfZone(s, rest);
    expect(missionOutcome(s)).toBe('триває'); // інші ще на полі
    for (let i = 0; i < 5; i++) skipRound(s);
    for (const u of rest) expect(u.alive).toBe(false);
    expect(missionOutcome(s)).toBe('перемога');
  });
});

describe('п33.4: бот грає «Диверсію»', () => {
  it('детермінізм: той самий сід — той самий журнал бою', () => {
    const a = sabotageMission(11, 'east').state;
    const b = sabotageMission(11, 'east').state;
    autoBattle(a, undefined, undefined, false);
    autoBattle(b, undefined, undefined, false);
    expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
  });

  it('20 сідів: бот закладає всі заряди й виходить до вибуху здебільшого; перемога — лише після трьох зарядів', () => {
    let won = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const m = sabotageMission(seed, REGION_IDS[seed % REGION_IDS.length]);
      const { outcome } = autoBattle(m.state, undefined, undefined, false);
      expect(outcome).not.toBe('триває');
      if (outcome === 'перемога') {
        won++;
        expect(m.state.sabotage!.planted).toEqual([true, true, true]);
        expect(m.state.evacuated!.length).toBeGreaterThan(0);
      }
    }
    // probe п33.4 (40 сідів, загін 4, загроза 20): 32 / 40 перемог; ціль балансу — п33.6
    expect(won).toBeGreaterThanOrEqual(14);
  });
});
