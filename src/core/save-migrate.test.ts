// п53.7 (Т.508): міграції сейва кроками v1 → v9 (п59.2: v9 — пілоти) — кожен крок окремо (SAVE_MIGRATIONS[N − 1]: v N → v N + 1)
// і ланцюжок migrateSave. Сумісність старих сейвів наскрізь (deserializeParty) — save-compat.test.ts та інші.
import { describe, expect, it } from 'vitest';
import { planFromModules } from './base';
import { RANK_ACCURACY_BONUS, RANK_HP_BONUS, rankOf } from './career';
import { createRegions } from './regions';
import { ASSAULT_THRESHOLDS, DEFAULT_PRESET } from './campaign';
import { createParty, migrateSave, SAVE_MIGRATIONS, SAVE_VERSION, serializeParty, type SaveData } from './save';

// Сейв нової партії (доба 3) як дані — вихідна точка для «старих» версій.
function v8(): SaveData {
  const d = JSON.parse(serializeParty(createParty(42), 'T')) as SaveData;
  d.state.geo.minute = 2 * 1440 + 90;
  return d;
}

// Крок vN → vN+1 з перевіркою чистоти: вхід після кроку — байт-у-байт той самий.
function step(from: number, d: SaveData): SaveData {
  const before = JSON.stringify(d);
  const out = SAVE_MIGRATIONS[from - 1]!(d);
  expect(JSON.stringify(d)).toBe(before);
  expect(out.version).toBe(from + 1);
  return out;
}

describe('п53.7: ланцюжок міграцій', () => {
  it('вісім кроків — від v1 до чинної версії', () => {
    expect(SAVE_MIGRATIONS).toHaveLength(SAVE_VERSION - 1);
    expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти й бронеплити
  });

  it('сейв чинної версії — той самий об’єкт, без кроків', () => {
    const d = v8();
    expect(migrateSave(d)).toBe(d);
  });

  it('сейв v1 проходить усі кроки до v8 — по черзі, жодного не пропускає', () => {
    const d = v8();
    d.version = 1;
    delete d.state.roster.careers;
    expect(migrateSave(d)).toEqual(SAVE_MIGRATIONS.reduce((x, f) => f(x), d));
    expect(migrateSave(d).state.roster.careers).toBeDefined();
  });
});

describe('п53.7: кроки міграції', () => {
  it("v1 → v2: кар'єри з вбивств, прирости звань — у копіях оперативників", () => {
    const d = v8();
    d.version = 1;
    d.state.roster.careers = { junk: {} } as unknown as NonNullable<SaveData['state']['roster']['careers']>; // у v1 не читається
    const s1 = d.state.roster.soldiers[0]!;
    s1.kills = 5;
    const out = step(1, d);
    const c = out.state.roster.careers!;
    expect(Object.keys(c)).toEqual(d.state.roster.soldiers.map((s) => s.id));
    expect(c[s1.id]).toMatchObject({ xp: 5, killsCounted: 5 });
    const ranks = rankOf(5);
    expect(ranks).toBeGreaterThan(0);
    const m = out.state.roster.soldiers[0]!;
    expect(m).not.toBe(s1);
    expect(m.pos).not.toBe(s1.pos);
    expect(m.maxHp).toBe(s1.maxHp + RANK_HP_BONUS * ranks);
    expect(m.hp).toBe(s1.hp + RANK_HP_BONUS * ranks);
    expect(m.firingAccuracy).toBe(Math.round((s1.firingAccuracy + RANK_ACCURACY_BONUS * ranks) * 100) / 100);
    expect(out.state.roster.soldiers[1]).toEqual(d.state.roster.soldiers[1]); // 0 вбивств — без приростів
    const bad = v8();
    bad.version = 1;
    bad.state.roster.soldiers[0]!.id = 'x1';
    expect(() => SAVE_MIGRATIONS[0]!(bad)).toThrow('Пошкоджені дані збереження: ростер');
  });

  it('v2 → v3: без кампанії — «триває» і «норма»; загроза з доби, курсор — кінець журналу', () => {
    const d = v8();
    d.version = 2;
    delete d.state.campaign;
    const out = step(2, d);
    expect(out.state.campaign).toEqual({
      status: 'триває',
      preset: DEFAULT_PRESET,
      score: null,
      victoryDay: null,
      defeatDay: null,
      threat: 4, // доба 3: 2 × (3 − 1)
      threatCursor: d.state.geo.log.length,
    });
  });

  it('v2 → v3: кампанія зі статусом і рахунком — лишаються; поля, яких у v2 немає, не переносяться', () => {
    const d = v8();
    d.version = 2;
    const score = { missionsWon: 3 } as unknown as NonNullable<NonNullable<SaveData['state']['campaign']>['score']>;
    d.state.campaign = { status: 'перемога', preset: 'складний', score, victoryDay: 9, regions: createRegions() };
    d.state.geo.minute = 60 * 1440; // доба 61: загроза 99 → усі пороги штурму минули
    const out = step(2, d);
    const c = out.state.campaign!;
    expect(c).toMatchObject({
      status: 'перемога',
      preset: 'складний',
      score,
      victoryDay: 9,
      threat: 99,
      assaults: ASSAULT_THRESHOLDS.length,
    });
    expect(c.regions).toBeUndefined();
  });

  it('v3 → v4: довіра 100, курсор довіри — кінець журналу; один перехоплювач — перелік з id 1 у «Шпилях»', () => {
    const d = v8();
    d.version = 3;
    const ic = d.state.intercept!;
    const f = ic.fighters![0]!;
    ic.fighter = { hp: 3, pos: { x: 2, y: 5 }, status: f.status, targetId: null } as NonNullable<typeof ic.fighter>;
    ic.fighters = [{ ...f, id: 7, region: 'south' }];
    d.state.campaign!.regions!.west.trust = 7; // у v3 не читається
    d.state.campaign!.trustCursor = -1;
    const out = step(3, d);
    expect(out.state.campaign!.regions).toEqual(createRegions());
    expect(out.state.campaign!.trustCursor).toBe(d.state.geo.log.length);
    expect(out.state.intercept!.fighters).toEqual([
      { hp: 3, pos: { x: 2, y: 5 }, status: f.status, targetId: null, id: 1, region: 'north' },
    ]);
    expect(out.state.intercept!.fighters![0]!.pos).not.toBe(ic.fighter.pos);
    expect('fighter' in out.state.intercept!).toBe(false);
    // без `fighter` — перший запис переліку (урок Т.205)
    delete ic.fighter;
    expect(step(3, d).state.intercept!.fighters).toEqual([{ ...f, id: 1, region: 'north' }]);
    // без перехоплення — поля так і немає
    delete d.state.intercept;
    expect('intercept' in step(3, d).state).toBe(false);
  });

  it('v4 → v5: нових полів немає — змінюється лише версія', () => {
    const d = v8();
    d.version = 4;
    expect(step(4, d)).toEqual({ ...d, version: 5 });
  });

  it('v5 → v6: інцидентів немає, розіграш — з поточної доби', () => {
    const d = v8();
    d.version = 5;
    d.state.campaign!.incidents = { list: [], nextId: 9, day: 1 }; // у v5 не читається
    expect(step(5, d).state.campaign!.incidents).toEqual({ list: [], nextId: 1, day: 3 });
  });

  it('v6 → v7: план бази з модулів на типових місцях, поля `modules` немає', () => {
    const d = v8();
    d.version = 6;
    d.state.base = planFromModules({ cauldron: 1 }); // у v6 не читається
    d.state.modules = { stand: 1, boiler: 2 };
    const out = step(6, d);
    expect(out.state.base).toEqual(planFromModules({ stand: 1, boiler: 2 }));
    expect('modules' in out.state).toBe(false);
    delete d.state.modules;
    expect(step(6, d).state.base).toEqual(planFromModules(undefined));
  });

  it('v7 → v8: сюжетні картки виводить зібрана партія — поле `story` (у v7 не читається) прибрано', () => {
    const d = v8();
    d.version = 7;
    const out = step(7, d);
    expect('story' in out.state).toBe(false);
    expect({ ...out, state: { ...out.state, story: d.state.story } }).toEqual({ ...d, version: 8 });
  });
});
