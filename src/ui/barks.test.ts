// п61.2 (Т.594, ADR-0318 п. 2–5, 7–8; критерії 1, 2, 2б, 2в, 2г, 2д, 9): словник реплік у трьох мовах і вибір
// репліки за сідом і подією — без DOM, без `Math.random()` і годинника.
import { afterEach, describe, expect, it } from 'vitest';
import type { GameEvent } from '../core/combat';
import { BARKS_UK } from './i18n/uk/barks';
import { BARKS_EN } from './i18n/en/barks';
import { BARKS_DE } from './i18n/de/barks';
import { hasKey, setLang, t, type Entry } from './i18n';
import {
  BARK_VARIANTS,
  barkFor,
  barkRoll,
  foeKey,
  killMissSpeaks,
  outcomeBark,
  squadKey,
  type BarkContext,
  type FoeBark,
  type SpeakingFoe,
  type SquadBark,
} from './barks';

const CYR = /[Ѐ-ӿ]/;
const SQUAD: readonly SquadBark[] = ['kill', 'miss', 'hurt', 'fallen', 'reinforce', 'win', 'retreat'];
const FOES: readonly SpeakingFoe[] = ['queen', 'warden', 'avatar', 'cultist'];
const FOE_EVENTS: readonly FoeBark[] = ['appear', 'half', 'death'];

afterEach(() => setLang('uk'));

type U = BarkContext['units'][number];
const op = (id: string, alive = true): U => ({ id, side: 'player', alive });
const foe = (id: string, kind?: U['kind'], alive = true): U => ({ id, side: 'alien', alive, kind });
const ctx = (units: readonly U[], over: Partial<BarkContext> = {}): BarkContext => ({ seed: 7, turn: 2, firstIndex: 10, units, ...over });

/** Перший сід, для якого вбивство чи промах дає репліку (або не дає) — щоб тест не залежав від одного числа. */
function seedWhere(speaks: boolean, unitId: string, event: string, turn = 2, index = 10): number {
  for (let s = 1; s < 1000; s++) if (killMissSpeaks(barkRoll(s, turn, index, unitId, event)) === speaks) return s;
  throw new Error('no seed');
}

describe('п61.2: словник реплік', () => {
  it('усі ключі подій бійців (3 варіанти), босів і культиста є в словнику', () => {
    for (const e of SQUAD) for (let v = 0; v < BARK_VARIANTS; v++) expect(hasKey(`bark.${e}.${v}`), `${e}.${v}`).toBe(true);
    for (const k of FOES) for (const e of FOE_EVENTS) expect(hasKey(foeKey(k, e)), `${k}.${e}`).toBe(true);
    expect(Object.keys(BARKS_UK)).toHaveLength(SQUAD.length * BARK_VARIANTS + FOES.length * FOE_EVENTS.length);
  });

  it('en і de — ті самі ключі, непорожні, без кирилиці й без {параметрів}; de — не копія en', () => {
    for (const dict of [BARKS_EN, BARKS_DE]) {
      expect(Object.keys(dict).sort()).toEqual(Object.keys(BARKS_UK).sort());
      for (const [k, v] of Object.entries(dict) as [string, Entry][]) {
        expect(typeof v, k).toBe('string');
        expect(v, k).not.toBe('');
        expect(v, k).not.toMatch(CYR);
        expect(v, k).not.toMatch(/[{}"<>&]/);
      }
    }
    for (const [k, v] of Object.entries(BARKS_DE)) expect(v, k).not.toBe((BARKS_EN as Readonly<Record<string, Entry>>)[k]);
  });

  it('варіанти однієї події різні в кожній мові', () => {
    for (const dict of [BARKS_UK, BARKS_EN, BARKS_DE] as Readonly<Record<string, Entry>>[]) {
      for (const e of SQUAD) expect(new Set([0, 1, 2].map((v) => dict[`bark.${e}.${v}`])).size, e).toBe(BARK_VARIANTS);
    }
  });

  it('мову змінено — репліка тією мовою (критерій 9)', () => {
    const key = squadKey('win', 0);
    expect(t(key)).toBe('Сектор чистий.');
    setLang('en');
    expect(t(key)).toBe('Sector clear.');
    setLang('de');
    expect(t(key)).toBe('Sektor sauber.');
  });
});

describe('п61.2: кидок репліки', () => {
  it('той самий ключ — те саме число; інший сід, хід, індекс, юніт чи подія — зазвичай інше', () => {
    const base = barkRoll(42, 3, 17, 's1', 'kill');
    expect(barkRoll(42, 3, 17, 's1', 'kill')).toBe(base);
    const others = [barkRoll(43, 3, 17, 's1', 'kill'), barkRoll(42, 4, 17, 's1', 'kill'), barkRoll(42, 3, 18, 's1', 'kill')];
    others.push(barkRoll(42, 3, 17, 's2', 'kill'), barkRoll(42, 3, 17, 's1', 'miss'));
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });

  it('частка вбивств і промахів з реплікою на фіксованих сідах — 25–40 % (критерій 2г)', () => {
    let spoke = 0;
    let all = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (let turn = 1; turn <= 6; turn++) {
        for (let index = 0; index < 30; index += 3) {
          for (const event of ['kill', 'miss']) {
            all++;
            if (killMissSpeaks(barkRoll(seed, turn, index, `s${seed % 4}`, event))) spoke++;
          }
        }
      }
    }
    expect(spoke / all).toBeGreaterThanOrEqual(0.25);
    expect(spoke / all).toBeLessThanOrEqual(0.4);
  });

  it('усі три варіанти трапляються', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) seen.add(squadKey('hurt', barkRoll(seed, 1, 0, 's1', 'hurt')));
    expect(seen.size).toBe(BARK_VARIANTS);
  });
});

describe('п61.2: репліка дії (ADR-0318 п. 2–4)', () => {
  const shot = (shooterId: string, targetId: string, hit: boolean, damage = 0): GameEvent => ({
    type: 'shot',
    shooterId,
    targetId,
    mode: 'snap',
    hit,
    damage,
  });
  const death = (unitId: string, killerId: string): GameEvent => ({ type: 'death', unitId, killerId });

  it('та сама дія з тим самим сідом — та сама репліка (критерій 2)', () => {
    const units = [op('s1'), op('s2'), foe('a1')];
    const events = [shot('a1', 's1', true, 3)];
    expect(barkFor(events, ctx(units))).toEqual(barkFor(events, ctx(units)));
  });

  it('поранений боєць говорить завжди; шкода 0 (щит) — мовчить', () => {
    const units = [op('s1'), op('s2'), foe('a1')];
    expect(barkFor([shot('a1', 's2', true, 3)], ctx(units))?.speakerId).toBe('s2');
    expect(barkFor([{ type: 'shield', unitId: 's2' }, shot('a1', 's2', true, 0)], ctx(units))).toBeNull();
    const wave: GameEvent = { type: 'voice_wave', unitId: 'a1', hits: [{ unitId: 's1', damage: 2 }] };
    expect(barkFor([wave], ctx(units))?.key).toMatch(/^bark\.hurt\.[0-2]$/);
  });

  it('вбивство й промах — лише коли кидок випав; влучання без смерті — мовчить', () => {
    const units = [op('s1'), foe('a1', undefined, false)];
    const yes = seedWhere(true, 's1', 'kill');
    const no = seedWhere(false, 's1', 'kill');
    const kill = [shot('s1', 'a1', true, 5), death('a1', 's1')];
    expect(barkFor(kill, ctx(units, { seed: yes, firstIndex: 9 }))).toMatchObject({ speakerId: 's1' });
    expect(barkFor(kill, ctx(units, { seed: yes, firstIndex: 9 }))?.key).toMatch(/^bark\.kill\./);
    expect(barkFor(kill, ctx(units, { seed: no, firstIndex: 9 }))).toBeNull();
    const alive = [op('s1'), foe('a1')];
    for (let seed = 1; seed < 50; seed++) expect(barkFor([shot('s1', 'a1', true, 2)], ctx(alive, { seed }))).toBeNull();
    const missYes = seedWhere(true, 's1', 'miss');
    expect(barkFor([shot('s1', 'a1', false)], ctx(alive, { seed: missYes }))?.key).toMatch(/^bark\.miss\./);
  });

  it('упав товариш — говорить перший живий боєць; підкріплення — теж', () => {
    const units = [op('s1', false), op('s2'), op('s3'), foe('a1')];
    const fallen = barkFor([shot('a1', 's1', true, 9), death('s1', 'a1')], ctx(units));
    expect(fallen?.speakerId).toBe('s2');
    expect(fallen?.key).toMatch(/^bark\.fallen\./);
    const reinf: GameEvent = { type: 'reinforce', unitId: 'a2', pos: { x: 1, y: 1 } };
    expect(barkFor([reinf], ctx(units))?.key).toMatch(/^bark\.reinforce\./);
  });

  it('пріоритет: упав товариш > підкріплення > поранений; не більше однієї репліки', () => {
    const units = [op('s1', false), op('s2'), foe('a1')];
    const reinf: GameEvent = { type: 'reinforce', unitId: 'a2', pos: { x: 1, y: 1 } };
    const events = [shot('a1', 's2', true, 2), reinf, death('s1', 'a1')];
    expect(barkFor(events, ctx(units))?.key).toMatch(/^bark\.fallen\./);
    expect(barkFor([shot('a1', 's2', true, 2), reinf], ctx(units))?.key).toMatch(/^bark\.reinforce\./);
  });

  it('звичайний ворог і турель мовчать (критерій 2б)', () => {
    const units = [op('s1'), { id: 't1', side: 'player', alive: true, turret: true } as U, foe('a1', 'demon'), foe('a2', 'hound')];
    expect(barkFor([shot('a1', 't1', true, 3)], ctx(units))).toBeNull();
    expect(barkFor([{ type: 'boss_stage', unitId: 'a1' }], ctx(units))).toBeNull();
    expect(barkFor([], ctx(units, { spotted: ['a2'] }))).toBeNull();
    const dead = [op('s1'), foe('a1', 'demon', false)];
    const no = seedWhere(false, 's1', 'kill', 2, 10);
    expect(barkFor([death('a1', 's1')], ctx(dead, { seed: no }))).toBeNull();
  });

  it('бос: поява, половина HP, загибель — завжди і понад усе (критерій 2в)', () => {
    for (const kind of ['queen', 'warden', 'avatar'] as const) {
      const units = [op('s1'), foe('b', kind)];
      expect(barkFor([], ctx(units, { spotted: ['b'] }))).toEqual({ speakerId: 'b', key: foeKey(kind, 'appear') });
      expect(barkFor([shot('s1', 'b', true, 9), { type: 'boss_stage', unitId: 'b' }], ctx(units))).toEqual({
        speakerId: 'b',
        key: foeKey(kind, 'half'),
      });
      const dead = [op('s1', false), op('s2'), foe('b', kind, false)];
      const events = [death('s1', 'b'), death('b', 's2')];
      expect(barkFor(events, ctx(dead, { outcome: 'перемога' }))).toEqual({ speakerId: 'b', key: foeKey(kind, 'death') });
    }
  });

  it('культист: поява, поранення, загибель', () => {
    const units = [op('s1'), foe('c', 'cultist')];
    expect(barkFor([], ctx(units, { spotted: ['c'] }))?.key).toBe('bark.cultist.appear');
    expect(barkFor([shot('s1', 'c', true, 1)], ctx(units))?.key).toBe('bark.cultist.half');
    const dead = [op('s1'), foe('c', 'cultist', false)];
    expect(barkFor([shot('s1', 'c', true, 9), death('c', 's1')], ctx(dead))?.key).toBe('bark.cultist.death');
  });

  it('кінець бою в дії — репліка результату понад товариша; евакуація й поразка — одна група', () => {
    const units = [op('s1', false), op('s2'), foe('a1')];
    const events = [death('s1', 'a1')];
    expect(barkFor(events, ctx(units, { outcome: 'поразка' }))?.key).toMatch(/^bark\.retreat\./);
    expect(barkFor([], ctx(units, { outcome: 'евакуйовано' }))?.key).toMatch(/^bark\.retreat\./);
    expect(barkFor([], ctx(units, { outcome: 'перемога' }))?.key).toMatch(/^bark\.win\./);
    expect(barkFor([], ctx(units, { outcome: 'триває' }))).toBeNull();
  });
});

describe('п61.2: репліка картки результату (ADR-0318 п. 7, критерій 2д)', () => {
  it('говорить перший живий боєць; загинули всі — рядка немає', () => {
    const units = [op('s1', false), { id: 't', side: 'player', alive: true, turret: true } as U, op('s2')];
    const win = outcomeBark('перемога', units, 5, 4);
    expect(win?.speakerId).toBe('s2');
    expect(win?.key).toMatch(/^bark\.win\.[0-2]$/);
    expect(outcomeBark('перемога', units, 5, 4)).toEqual(win);
    expect(outcomeBark('евакуйовано', units, 5, 4)?.key).toMatch(/^bark\.retreat\./);
    expect(outcomeBark('поразка', [op('s1', false), foe('a1')], 5, 4)).toBeNull();
  });
});
