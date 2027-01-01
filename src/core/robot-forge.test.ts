// «Борсук» — виріб «Кузні» (ADR-0381 п. 15, 37; EARS 2–4). Перемикач тут увімкнено підміною: вимкненим його тримає гра до
// кроку бота й балансу (robot.test.ts), а правила виробу мають бути готові до того, як його ввімкнуть.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEconomy } from './economy';
import { createGeoGame } from './geo';
import { createIntercept } from './intercept';
import { createRegions, type Regions } from './regions';
import { createResearch } from './research';
import type { RuleError } from './rules';
import { createParty, deserializeParty, serializeParty } from './save';
import { makeSoldier } from './mission';
import { ITEM_IDS, createWorkshop, equipItem, itemUnlocked, orderItem, unequipItem, workshopTick } from './workshop';

const sw = vi.hoisted(() => ({ on: true }));
vi.mock('./robot', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./robot')>()),
  get ROBOT_IN_PLAY() {
    return sw.on;
  },
}));
beforeEach(() => {
  sw.on = true;
});

describe('«Борсук»: виріб «Кузні»', () => {
  it('вимкнений — замовлення відмовлене без витрат; увімкнений — відкритий з першого дня без протоколу', () => {
    const [econ, w, research] = [createEconomy('норма'), createWorkshop(), createResearch()];
    const money = econ.money;
    sw.on = false;
    expect(itemUnlocked(research, 'robot')).toBe(false);
    expect(itemUnlocked(research, 'mole')).toBe(true); // решта відкритих — як були
    let refused: unknown;
    try {
      orderItem(econ, w, research, 'robot');
    } catch (e) {
      refused = (e as RuleError).code;
    }
    expect([refused, econ.money, w.queue]).toEqual(['forge.locked', money, []]);
    sw.on = true;
    expect(itemUnlocked(research, 'robot')).toBe(true);
    expect(ITEM_IDS).not.toContain('robot');
  });

  it('150 кр. з множником рівня, «Портом» і покровителем; 24 тіки — і на складі один', () => {
    const price = (preset: 'норма' | 'складний', regions?: Regions): number => {
      const [econ, w] = [createEconomy('норма'), createWorkshop()];
      const money = econ.money;
      expect(orderItem(econ, w, createResearch(), 'robot', preset, undefined, regions).ticksLeft).toBeLessThanOrEqual(24);
      return money - econ.money;
    };
    const patron = createRegions();
    patron.west.patron = true;
    expect([price('норма'), price('складний')]).toEqual([150, 135]);
    expect([price('норма', createRegions()), price('складний', createRegions())]).toEqual([120, 108]);
    expect([price('норма', patron), price('складний', patron)]).toEqual([90, 81]);

    const [w, geo] = [createWorkshop(), createGeoGame({ seed: 1 })];
    expect(orderItem(createEconomy('норма'), w, createResearch(), 'robot').ticksLeft).toBe(24);
    const ready = Array.from({ length: 25 }, () => {
      workshopTick(w, createIntercept(), geo);
      return w.store.robot;
    });
    expect([ready.indexOf(1), ready.at(-1)]).toEqual([23, 1]);
  });

  it('на бійці не носять', () => {
    const w = createWorkshop();
    w.store.robot = 1;
    const s = makeSoldier('s1', 'Іван');
    expect(() => equipItem(w, s, 'robot')).toThrow('не носять');
    expect(() => unequipItem(w, s, 'robot')).toThrow('не носять');
    expect([w.store.robot, w.equipped]).toEqual([1, {}]);
  });

  it('сейв без поля — нуль роботів; з роботом на складі — той самий склад', () => {
    const p = createParty(3);
    const d = JSON.parse(serializeParty(p));
    delete d.state.workshop.store.robot;
    expect(deserializeParty(JSON.stringify(d)).workshop.store.robot).toBe(0);
    p.workshop.store.robot = 2;
    p.workshop.log.push({ type: 'robot_lost' });
    expect(deserializeParty(serializeParty(p)).workshop).toEqual(p.workshop);
  });
});
