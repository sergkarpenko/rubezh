// @vitest-environment jsdom
// src/ui/cordon-p84-3.test.ts
// п84.3 (Т.803; ADR-0371 п. 19, 27, 37–46): інтерфейс і тексти «Засліну» — брифінг, журнал, звук, кадр розкриття пари ⚑,
// знак «?», значок на мапі міста.

import { afterEach, describe, expect, it } from 'vitest';
import { doubtfulRifts, endTurn, pendingRiftSpots, type GameEvent, type GameState, type Vec2 } from '../core/combat';
import { createGeoGame } from '../core/geo';
import { CORDON_THREAT, type IncidentType } from '../core/incidents';
import { DEFENSE_TURNS, createIncidentMission, makeSoldier, type Mission } from '../core/mission';
import { objectiveWaves } from '../core/objective';
import { RIFT_KNOWN_MS, animsFromEvents, makeRiftKnownAnim, makeTrapAnim, shownRifts, type RiftFlag } from '../core/render-core';
import { INCIDENT_COLORS, drawIncidentSprite, drawRiftMarker, drawTraps } from '../render';
import { drawAnimFrame } from '../render-fx';
import { battleSounds } from './audio';
import { INCIDENT_WIN, briefingLines } from './battle';
import { setLang, t } from './i18n';
import { battleEventText } from './journal';

const LANGS = ['uk', 'en', 'de'] as const;
afterEach(() => setLang('uk'));

function mission(type: IncidentType): Mission {
  const list = [{ id: 'incident5', type, region: 'west' as const, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }];
  const squad = ['Іван', 'Олена', 'Тарас'].map((name, i) => makeSoldier('s' + (i + 1), name));
  return createIncidentMission(createGeoGame({ seed: 5 }), { list, nextId: 6, day: 1 }, 'incident5', { squad, threat: CORDON_THREAT });
}
const at = (x: number, y: number): Vec2 => ({ x, y });

type Op = [string, ...unknown[]];
function rec(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get:
      (_t, p) =>
      (...a: unknown[]) =>
        void ops.push([String(p), ...a]),
    set: (_t, p, v) => (ops.push(['set ' + String(p), v]), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe('п84.3: тексти «Засліну»', () => {
  it('брифінг — два рядки «Засліну»; в «Обороні» їх немає; напис перемоги', () => {
    const own = [
      '⚑ Заслін — генератор посеред мапи, демони йдуть трьома хвилями з країв. З двох ⚑ один хибний: «Жайвір» чи погляд бійця покаже справжній.',
      '⛭ На цей бій кожен має «Крота» й «Жайвора» від місії; свої не витрачаються.',
    ];
    expect(briefingLines(mission('заслін'))).toEqual(expect.arrayContaining(own));
    for (const l of briefingLines(mission('оборона'))) expect(own).not.toContain(l);
    expect(INCIDENT_WIN['заслін']).toBe('ЗАСЛІН ВИСТОЯВ ✓');
  });

  it('журнал: пара ⚑, один ⚑ — чинний рядок, розкриття; звуки', () => {
    const text = (e: GameEvent): unknown => battleEventText(e, () => '');
    const cells = [at(0, 4), at(19, 6)];
    expect(text({ type: 'reinforce_warn', cells, twin: true })).toEqual({
      text: '⚑ Два розриви на краю мапи — один хибний',
      cls: 'lose',
    });
    expect(text({ type: 'reinforce_warn', cells })).toEqual({ text: t('jl.reinforceWarn'), cls: 'lose' });
    const known: GameEvent = { type: 'rift_known', pos: cells[0]!, fake: cells[1]! };
    expect(text(known)).toEqual({ text: '⚑ Хибний розрив зник: хвиля вийде з іншого', cls: 'win' });
    expect(battleSounds(known)).toEqual(['detect']);
  });

  it('усі рядки є трьома мовами, із числами ядра', () => {
    for (const l of LANGS) {
      setLang(l);
      const all = [
        t('brief.cordon'),
        t('brief.cordonKit'),
        t('ops.goal.cordon', { n: DEFENSE_TURNS }),
        t('ctx.cordon', { n: 1, all: 3, t: 2, turns: DEFENSE_TURNS }),
        t('jl.riftTwin'),
        t('jl.riftKnown'),
        t('in.riftDoubt'),
        t('help.cordon', { threat: CORDON_THREAT }),
      ];
      expect(new Set(all).size).toBe(all.length);
      for (const s of all) expect(s, l).not.toMatch(/[{}]|^(brief|ops|ctx|jl|in|help)\./);
      expect(all[3]).toMatch(/^⚑ 1 \/ 3 · .+ 2 \/ 8$/);
      expect(all[7]).toContain(String(CORDON_THREAT));
    }
  });
});

// ADR-0371 п. 44, 46 — дослівно
it('англійські й німецькі рядки — як у таблиці ADR', () => {
  const want = {
    en: [
      '⚑ Cordon — a generator mid-map; demons come in three waves from the edges. One of two ⚑ is false: a Skylark or a fighter’s sight shows the real one.',
      '⛭ For this battle everyone carries a mission-issued Mole and Skylark; your own are not spent.',
      '⚑ Two rifts at the map edge — one is false',
      '⚑ The false rift is gone: the wave comes from the other',
      'A rift? One of the two is false — look with a fighter or a Skylark.',
      '<b>Cordon</b> — from threat 15: a generator mid-map, three waves. One of two ⚑ is false — a Skylark shows the real one.',
    ],
    de: [
      '⚑ Riegel — Generator in der Kartenmitte, Dämonen kommen in drei Wellen vom Rand. Eines von zwei ⚑ ist falsch: Lerche oder Blick eines Kämpfers zeigt das echte.',
      '⛭ Für diesen Kampf trägt jeder Maulwurf und Lerche aus dem Einsatzbestand; eigene werden nicht verbraucht.',
      '⚑ Zwei Risse am Kartenrand — einer ist falsch',
      '⚑ Der falsche Riss ist weg: Die Welle kommt aus dem anderen',
      'Ein Riss? Einer der beiden ist falsch — mit Kämpfer oder Lerche nachsehen.',
      '<b>Riegel</b> — ab Bedrohung 15: Generator in der Mitte, drei Wellen. Eines von zwei ⚑ ist falsch — die Lerche zeigt das echte.',
    ],
  };
  for (const l of ['en', 'de'] as const) {
    setLang(l);
    const help = t('help.cordon', { threat: CORDON_THREAT });
    expect([t('brief.cordon'), t('brief.cordonKit'), t('jl.riftTwin'), t('jl.riftKnown'), t('in.riftDoubt'), help]).toEqual(want[l]);
  }
  expect(t('help.nest')).toContain('auch wenn Wachen bleiben.');
});

describe('п84.3: ⚑ зі знаком «?»', () => {
  it('клітинки «?» — пара, поки її не розрізнено, рядками мапи; решта боїв — нічого', () => {
    const s: GameState = mission('заслін').state;
    expect(doubtfulRifts(s)).toEqual([]);
    endTurn(s);
    endTurn(s);
    const w = objectiveWaves(s)[0]!;
    expect(doubtfulRifts(s)).toEqual(pendingRiftSpots(s, 'player'));
    expect(doubtfulRifts(s)).toHaveLength(2);
    [w.cells, w.fake] = [w.cells!.map(() => ({ ...w.fake! })), { ...w.cells![0]! }]; // справжня й хибна навпаки — перелік той самий
    expect(doubtfulRifts(s)).toEqual(pendingRiftSpots(s, 'player'));
    delete w.fake;
    expect(doubtfulRifts(s)).toEqual([]);
    expect(doubtfulRifts(mission('оборона').state)).toEqual([]);
  });

  it('знак — лише в сумнівного ⚑, решта малюнка та сама', () => {
    const draw = (doubt?: boolean): Op[] => {
      const r = rec();
      drawRiftMarker(r.ctx, 2, 3, 48, doubt);
      return r.ops;
    };
    const mark = (ops: Op[]): Op[] => ops.filter((o) => o[1] === '?');
    expect(mark(draw())).toEqual([]);
    expect(mark(draw(true)).map((o) => o[0])).toEqual(['strokeText', 'fillText']);
    expect(draw(true).filter((o) => o[0] === 'strokeRect')).toEqual(draw().filter((o) => o[0] === 'strokeRect'));
  });
});

describe('п84.3: кадр розкриття пари', () => {
  const s1 = makeSoldier('s1', 'Іван');
  const step = (unitId: string, x: number): GameEvent => ({ type: 'move', unitId, from: at(x, 5), to: at(x + 1, 5) });
  const known: GameEvent = { type: 'rift_known', pos: at(0, 4), fake: at(19, 6) };

  it('розкрито посеред шляху — хід лишається одним кадром, розкриття — після нього; наступний боєць — після розкриття', () => {
    const s2 = makeSoldier('s2', 'Олена');
    const log = [step('s1', 1), known, step('s1', 2), step('s1', 3), step('s2', 7)];
    const anims = animsFromEvents(log, [s1, s2]);
    expect(anims.map((a) => a.kind)).toEqual(['move', 'rift', 'move']);
    expect(anims[0]).toMatchObject({ path: [at(1, 5), at(2, 5), at(3, 5), at(4, 5)] });
    expect(anims[1]).toMatchObject({ fake: at(19, 6), dur: RIFT_KNOWN_MS });
    expect(animsFromEvents([known], [s1]).map((a) => a.kind)).toEqual(['rift']); // запуск «Жайвора», постріл, кінець ходу
  });

  it('без розкриття кадри ті самі, що й були', () => {
    const log = [step('s1', 1), step('s1', 2)];
    const alone = animsFromEvents([...log, known], [s1]);
    expect(animsFromEvents(log, [s1])).toEqual(alone.slice(0, -1));
  });

  it('доки кадр чекає в черзі, поле тримає старі ⚑; пішов чи його немає — нові', () => {
    const was: RiftFlag[] = [at(0, 4), at(19, 6)].map((pos) => ({ pos, doubt: true }));
    const now: RiftFlag[] = [{ pos: at(0, 4), doubt: false }];
    const wait = makeRiftKnownAnim(at(19, 6));
    expect(shownRifts(now, [wait], was)).toBe(was);
    expect(shownRifts(now, [{ ...wait, start: 0 }], was)).toBe(now);
    expect(shownRifts(now, [], was)).toBe(now);
  });

  it('хибний ⚑ гасне на своїй клітинці', () => {
    const alpha = (share: number): unknown => {
      const r = rec();
      drawAnimFrame(r.ctx, { ...makeRiftKnownAnim(at(19, 6)), start: 0 }, RIFT_KNOWN_MS * share, 48, 4);
      expect(r.ops.some((o) => o[0] === 'fillText' && o[1] === '?')).toBe(true);
      expect(r.ops.filter((o) => o[0] === 'strokeRect')).toEqual([['strokeRect', 19 * 48 + 3, 6 * 48 + 3, 42, 42]]);
      return r.ops.find((o) => o[0] === 'set globalAlpha')![1];
    };
    expect([alpha(0.25), alpha(0.75)]).toEqual([0.75, 0.25]);
  });
});

it('п84.3: значок на мапі міста — міна з шістьма променями, кістяний колір', () => {
  const r = rec();
  drawIncidentSprite(r.ctx, { cx: 24, cy: 24, size: 48, type: 'заслін', share: 0 });
  expect(INCIDENT_COLORS['заслін']).toBe('#E8E4D8');
  expect(r.ops.filter((o) => o[0] === 'arc')).toHaveLength(2);
  const rays = r.ops.slice(r.ops.map((o) => o[0]).lastIndexOf('arc')).filter((o) => o[0] === 'lineTo');
  expect(new Set(rays.map((o) => `${Math.round(o[1] as number)},${Math.round(o[2] as number)}`)).size).toBe(6);
});

it('п84.3 (#1352): кадр появи чи зникнення знака на парі — у тому самому розмірі, що й на полі', () => {
  const scale = (field: Parameters<typeof drawTraps>[1], trap: 'rift' | 'mole', gone?: true): Op[] => {
    drawTraps(rec().ctx, field, 48);
    const r = rec();
    drawAnimFrame(r.ctx, { ...makeTrapAnim(trap, at(3, 9), gone && { gone }), start: 0 }, 100, 48, 4);
    return r.ops.filter((o) => o[0] === 'scale');
  };
  const mine = { kind: 'mole', pos: at(3, 9) } as const;
  const sign = { kind: 'rift', pos: at(3, 9) } as const;
  expect(scale([mine], 'rift')).toEqual([['scale', 1.12, 1.12]]);
  expect(scale([sign], 'mole', true)).toEqual([['scale', 0.55, 0.55]]);
  expect(scale([{ kind: 'mole', pos: at(3, 10) }], 'rift')).toEqual([]);
  expect(scale([], 'rift')).toEqual([]);
});
