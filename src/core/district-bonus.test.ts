// п23.2 (ADR-0192 п. 9–10, ADR-0193; EARS 1, 2 Фази 23): сенсор ангара і бонуси довіри районів.
import { describe, expect, it } from 'vitest';
import { advanceTime, createGeoGame, geoTick, SENSOR_RANGE, type GeoState, type Probe } from './geo';
import {
  bonusActive,
  createRegions,
  INDUSTRY_FORGE_TICKS_PCT,
  PORT_FORGE_PRICE_PCT,
  REGION_IDS,
  SLUMS_HIRE_PCT,
  SPIRES_RADAR_BONUS,
  TRUST_BONUS_MIN,
  type RegionId,
  type Regions,
} from './regions';
import { addFighter, createIntercept, hangarSensors } from './intercept';
import { createEconomy, hirePrice } from './economy';
import { forgePrice, sciencePrice, type DifficultyPreset } from './campaign';
import { createBasePlan, forgeTicks, planFromModules } from './base';
import { createResearch, radarRange, RADAR_RANGE_BASE, RADAR_RANGE_WIDE } from './research';
import { createRoster, hireSoldier, isBankrupt, missionRisksBankruptcy } from './squad';
import { createWorkshop, INTERCEPTOR_COST, INTERCEPTOR_TICKS, orderInterceptor, orderItem, WORKSHOP_CATALOG } from './workshop';

const PRESETS: DifficultyPreset[] = ['легкий', 'норма', 'складний'];

// Довіра одного району (решта — 100); out — район вийшов.
function regionsWith(id: RegionId, trust: number, out = false): Regions {
  const r = createRegions();
  r[id] = { trust, out };
  return r;
}

// Геосцена без спавну (шанс 0): зонд ставить тест.
function quietGeo(): GeoState {
  const geo = createGeoGame({ seed: 7 });
  geo.spawnChance = 0;
  return geo;
}

function landedProbe(geo: GeoState, x: number, y: number): Probe {
  const p: Probe = {
    id: 'probe' + geo.nextId++,
    kind: 'розвідник',
    pos: { x, y },
    target: { x, y },
    detected: false,
    status: 'приземлився',
    landedTicksLeft: 100,
  };
  geo.probes.push(p);
  return p;
}

describe('п23.2: поріг бонусу довіри (EARS 2)', () => {
  it('діє з довіри TRUST_BONUS_MIN (75) і вище; нижче, після виходу і без стану районів — не діє', () => {
    expect(TRUST_BONUS_MIN).toBe(75);
    for (const id of REGION_IDS) {
      expect(bonusActive(createRegions(), id)).toBe(true); // старт — довіра 100
      expect(bonusActive(regionsWith(id, 75), id)).toBe(true);
      expect(bonusActive(regionsWith(id, 74), id)).toBe(false);
      expect(bonusActive(regionsWith(id, 90, true), id)).toBe(false);
      expect(bonusActive(undefined, id)).toBe(false);
    }
  });
  it('бонус району не залежить від довіри інших районів', () => {
    const r = createRegions();
    for (const id of REGION_IDS) if (id !== 'south') r[id] = { trust: 0, out: true };
    expect(bonusActive(r, 'south')).toBe(true);
    expect(bonusActive(r, 'west')).toBe(false);
  });
});

describe('п23.2: Нетрі — найм оперативника ×0,8', () => {
  it('ціна найму за пресетом ×0,8 з одним округленням; нижче порога і без районів — як до п23.2', () => {
    expect(SLUMS_HIRE_PCT).toBe(80);
    expect(PRESETS.map((p) => hirePrice(p, createRegions()))).toEqual([96, 80, 72]);
    expect(PRESETS.map((p) => hirePrice(p, regionsWith('south', 74)))).toEqual([120, 100, 90]);
    expect(PRESETS.map((p) => hirePrice(p))).toEqual([120, 100, 90]);
  });
  it('hireSoldier списує ціну з бонусом; поріг банкрутства — та сама ціна', () => {
    const econ = createEconomy();
    const roster = createRoster(3);
    const before = econ.money;
    hireSoldier(econ, roster, 'норма', createRegions());
    expect(before - econ.money).toBe(80);
    roster.soldiers.length = 0;
    econ.money = 85; // між 80 (бонус) і 100 (без бонусу)
    expect(isBankrupt(econ, roster, 'норма', createRegions())).toBe(false);
    expect(isBankrupt(econ, roster, 'норма', regionsWith('south', 50))).toBe(true);
    expect(missionRisksBankruptcy(econ, roster, 3, 'норма', createRegions())).toBe(false);
    expect(missionRisksBankruptcy(econ, roster, 3, 'норма')).toBe(true);
  });
});

describe('п23.2: Порт — вироби «Кузні» ×0,8', () => {
  it('forgePrice — sciencePrice ×0,8 одним округленням; без бонусу — sciencePrice', () => {
    expect(PORT_FORGE_PRICE_PCT).toBe(80);
    for (const p of PRESETS) {
      for (const base of [40, 50, 60, 70, 80, INTERCEPTOR_COST]) {
        expect(forgePrice(base, p)).toBe(sciencePrice(base, p));
        expect(forgePrice(base, p, regionsWith('west', 74))).toBe(sciencePrice(base, p));
      }
    }
    expect(forgePrice(60, 'норма', createRegions())).toBe(48);
    expect(forgePrice(INTERCEPTOR_COST, 'норма', createRegions())).toBe(160);
    expect(forgePrice(50, 'легкий', createRegions())).toBe(20); // 50 × 0,5 × 0,8
  });
  it('orderItem і orderInterceptor списують ціну з бонусом «Порт»', () => {
    const econ = createEconomy();
    econ.money = 1000;
    const research = createResearch();
    research.completed.push('medkit');
    const workshop = createWorkshop();
    orderItem(econ, workshop, research, 'medkit', 'норма', createBasePlan(), createRegions());
    expect(econ.money).toBe(1000 - 32); // 40 × 0,8
    const ic = createIntercept();
    orderInterceptor(econ, workshop, ic, 'east', 'норма', research, createBasePlan(), createRegions());
    expect(econ.money).toBe(1000 - 32 - 160);
  });
});

describe('п23.2: Промзона — тіки черги «Кузні» ×0,75', () => {
  it('після котла й механіка, вгору, не менше 1; без бонусу — як до п23.2', () => {
    expect(INDUSTRY_FORGE_TICKS_PCT).toBe(75);
    const r = createRegions();
    expect(forgeTicks(12, undefined, undefined, r)).toBe(9);
    expect(forgeTicks(INTERCEPTOR_TICKS, undefined, undefined, r)).toBe(36);
    expect(forgeTicks(1, undefined, undefined, r)).toBe(1);
    const boiler = planFromModules({ boiler: 1 });
    expect(forgeTicks(20, undefined, boiler)).toBe(16);
    expect(forgeTicks(20, undefined, boiler, r)).toBe(12); // 16 × 0,75
    expect(forgeTicks(21, undefined, boiler, r)).toBe(13); // ceil(21 × 0,8) = 17 → ceil(17 × 0,75) = 13
    expect(forgeTicks(20, undefined, boiler, regionsWith('east', 74))).toBe(16);
  });
  it('orderItem ставить у чергу тіки з бонусом, журнал — ті самі тіки', () => {
    const econ = createEconomy();
    const research = createResearch();
    research.completed.push('optics');
    const workshop = createWorkshop();
    const o = orderItem(econ, workshop, research, 'optics', 'норма', createBasePlan(), createRegions());
    expect(o.ticksLeft).toBe(15); // 20 × 0,75
    expect(workshop.log.at(-1)).toEqual({ type: 'order', id: 'optics', ticks: 15 });
    expect(WORKSHOP_CATALOG.optics.ticks).toBe(20);
  });
});

describe('п23.2: Шпилі — радар вузла +1', () => {
  it('4 → 5, з «Пеленгом брами» 6 → 7; нижче порога — без бонусу', () => {
    expect(SPIRES_RADAR_BONUS).toBe(1);
    const research = createResearch();
    expect(radarRange(research)).toBe(RADAR_RANGE_BASE);
    expect(radarRange(research, createRegions())).toBe(5);
    expect(radarRange(research, regionsWith('north', 74))).toBe(4);
    research.completed.push('gate-bearing');
    expect(radarRange(research)).toBe(RADAR_RANGE_WIDE);
    expect(radarRange(research, createRegions())).toBe(7);
  });
});

describe('п23.2: сенсор ангара (EARS 1)', () => {
  it('hangarSensors — ангари з перехоплювачем без повторів; «Шпилі» — вузол', () => {
    const geo = quietGeo();
    const ic = createIntercept();
    expect(hangarSensors(ic, geo)).toEqual([{ x: 8, y: 4 }]);
    addFighter(ic, geo, 'west');
    addFighter(ic, geo, 'west');
    expect(hangarSensors(ic, geo)).toEqual([
      { x: 8, y: 4 },
      { x: 2, y: 4 },
    ]);
    ic.fighters[1]!.status = 'ремонт'; // будь-який статус
    expect(hangarSensors(ic, geo)).toHaveLength(2);
  });
  it('зонд у радіусі 2 від ангара виявляється в тому самому тіку; за межею — ні; без сенсорів — як до п23.2', () => {
    expect(SENSOR_RANGE).toBe(2);
    const geo = quietGeo();
    const near = landedProbe(geo, 0, 6); // Порт: (2, 4) → Чебишев 2
    const far = landedProbe(geo, 0, 7); // Чебишев 3
    const free = quietGeo();
    const nearFree = landedProbe(free, 0, 6);
    geoTick(geo, 4, [{ x: 2, y: 4 }]);
    geoTick(free, 4);
    expect(near.detected).toBe(true);
    expect(far.detected).toBe(false);
    expect(nearFree.detected).toBe(false);
    const ev = geo.log.filter((e) => e.type === 'probe_detected');
    expect(ev).toEqual([{ type: 'probe_detected', probeId: near.id, pos: { x: 0, y: 6 }, minute: geo.minute }]);
  });
  it('сенсор Промзони: (13, 4) бачить (15, 2) і (11, 6) — нові клітинки поза радаром 4 лише 13–15', () => {
    const geo = quietGeo();
    const a = landedProbe(geo, 15, 2);
    const b = landedProbe(geo, 15, 7); // Чебишев 3 від (13, 4)
    advanceTime(geo, 1, 4, [{ x: 13, y: 4 }]);
    expect(a.detected).toBe(true);
    expect(b.detected).toBe(false);
  });
  it('нових клітинок за радара 4: Порт 20, Промзона 15; Шпилі й Нетрі — 0 (ADR-0192 п. 9)', () => {
    const geo = quietGeo();
    const count = (sensor: { x: number; y: number }, radar: number): number => {
      let n = 0;
      for (let y = 0; y < 9; y++)
        for (let x = 0; x < 16; x++) {
          const g = quietGeo();
          const p = landedProbe(g, x, y);
          geoTick(g, radar);
          if (p.detected) continue;
          geoTick(g, radar, [sensor]);
          if (p.detected) n += 1;
        }
      return n;
    };
    expect(count({ x: 2, y: 4 }, 4)).toBe(20);
    expect(count({ x: 13, y: 4 }, 4)).toBe(15);
    expect(count({ x: 8, y: 7 }, 4)).toBe(0);
    expect(count({ ...geo.base }, 4)).toBe(0);
    expect(count({ x: 2, y: 4 }, 5)).toBe(15);
    expect(count({ x: 13, y: 4 }, 5)).toBe(10);
  });
  it('сенсор не витягає geo.rng: за тих самих дій траєкторії зондів ті самі', () => {
    const a = createGeoGame({ seed: 11 });
    const b = createGeoGame({ seed: 11 });
    advanceTime(a, 300, 4);
    advanceTime(b, 300, 4, [
      { x: 2, y: 4 },
      { x: 13, y: 4 },
    ]);
    const strip = (g: GeoState) => g.log.filter((e) => e.type !== 'probe_detected');
    expect(strip(b)).toEqual(strip(a));
    expect(b.probes.map((p) => p.pos)).toEqual(a.probes.map((p) => p.pos));
  });
});
