// #816 (фідбек власника 10.12.2026: «звук пострілу один, а промені йдуть і після»): звук події бою — на старті
// її кадру. animsFromEvents кладе подію в `sfx` кадру, AnimEngine кличе onStart, коли кадр стає активним.
import { describe, expect, it } from 'vitest';
import { AnimEngine, animsFromEvents, type Anim } from './render-core';
import { makeUnit, type GameEvent, type Unit } from './combat';

const unit = (id: string, side: 'player' | 'alien', x: number, y: number): Unit => makeUnit({ id, side, pos: { x, y } });
const sfx = (anims: readonly Anim[]): Array<[string, string[]]> => anims.map((a) => [a.kind, (a.sfx ?? []).map((e) => e.type)]);
const tagged = (anims: readonly Anim[]): GameEvent[] => anims.flatMap((a) => a.sfx ?? []);

describe('#816: звук події — на кадрі, що її показує', () => {
  it('хід демонів з кількома пострілами: кожен постріл — на свій трасер, а не пачкою на першому', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 6, 2);
    const a2 = unit('a2', 'alien', 6, 4);
    const events: GameEvent[] = [
      { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 3 },
      { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 },
      { type: 'shot', shooterId: 'a2', targetId: 's1', mode: 'snap', hit: true, damage: 2 },
    ];
    const anims = animsFromEvents(events, [s1, a1, a2]);
    expect(sfx(anims)).toEqual([
      ['tracer', ['shot']],
      ['dnum', []],
      ['tracer', ['shot']],
      ['dnum', []], // «промах»
      ['tracer', ['shot']],
      ['dnum', []],
    ]);
    expect(anims[0].sfx?.[0]).toBe(events[0]); // ті самі об'єкти логу — журнал їх уже не озвучує
    expect(anims[4].sfx?.[0]).toBe(events[2]);
  });

  it('смерть від пострілу: постріл — на трасер, смерть — на згасання силуета', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'death', unitId: 'a1', killerId: 's1' },
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 10 },
    ];
    expect(sfx(animsFromEvents(events, [s1, a1]))).toEqual([
      ['tracer', ['shot']],
      ['death', ['death']],
      ['dnum', []],
    ]);
  });

  it('граната з двома смертями: вибух — на кадр вибуху, кожна смерть — на свій кадр', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const a2 = unit('a2', 'alien', 6, 2);
    const events: GameEvent[] = [
      { type: 'death', unitId: 'a1', killerId: 's1' },
      { type: 'death', unitId: 'a2', killerId: 's1' },
      {
        type: 'grenade',
        unitId: 's1',
        center: { x: 5, y: 2 },
        hits: [
          { unitId: 'a1', damage: 9 },
          { unitId: 'a2', damage: 9 },
        ],
      },
    ];
    expect(sfx(animsFromEvents(events, [s1, a1, a2]))).toEqual([
      ['throw', []],
      ['boom', ['grenade']],
      ['death', ['death']],
      ['death', ['death']],
      ['dnum', []],
      ['dnum', []],
    ]);
  });

  it('Т.715: «Щит» від гранати і хмара шашки — теж після польоту, а не на замаху', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const center = { x: 3, y: 2 };
    const shielded: GameEvent[] = [
      { type: 'shield', unitId: 's1' },
      { type: 'grenade', unitId: 's1', center, hits: [{ unitId: 's1', damage: 0 }] },
      { type: 'smoke', unitId: 's1', center, cells: [center] },
    ];
    expect(sfx(animsFromEvents(shielded, [s1]))).toEqual([
      ['throw', []],
      ['boom', ['shield', 'grenade']],
      ['dnum', []],
      ['throw', []],
      ['smoke', ['smoke']],
    ]);
  });

  it('«Щит» (ядро пише раніше за постріл) — на трасер пострілу, що його спричинив', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 2 },
      { type: 'shield', unitId: 's1' },
      { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 0 },
    ];
    const anims = animsFromEvents(events, [s1, a1]);
    expect(sfx(anims)).toEqual([
      ['tracer', ['shot']],
      ['dnum', []],
      ['tracer', ['shield', 'shot']], // порядок звуку — soundOrder (постріл, потім щит)
      ['dnum', []],
    ]);
  });

  it('подія без кадру — з попереднім кадром; кожна подія пачки — рівно на одному кадрі', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'move', unitId: 'a1', from: { x: 7, y: 2 }, to: { x: 6, y: 2 } },
      { type: 'move', unitId: 'a1', from: { x: 6, y: 2 }, to: { x: 5, y: 2 } },
      { type: 'turn', turn: 2, side: 'player' },
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: false, damage: 0 },
    ];
    const anims = animsFromEvents(events, [s1, a1]);
    expect(sfx(anims)).toEqual([
      ['move', ['move', 'move', 'turn']],
      ['tracer', ['shot']],
      ['dnum', []],
    ]);
    expect(tagged(anims)).toHaveLength(events.length);
    expect(new Set(tagged(anims))).toEqual(new Set(events));
  });

  it('«Оберіг» і щит боса — на трасер наступного пострілу; хвіст без причини — на останній кадр пачки', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'ward_hit', unitId: 's1', absorbed: 2, left: 0 },
      { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 0 },
      { type: 'boss_shield', unitId: 'a1', absorbed: 3 },
    ];
    expect(sfx(animsFromEvents(events, [s1, a1]))).toEqual([
      ['tracer', ['ward_hit', 'shot']],
      ['dnum', ['boss_shield']], // причини в пачці немає — з останнім кадром, а не без звуку
    ]);
  });

  it('снаряд «Грому»: подія — на дугу (звук вибуху audio відкладає на SHELL_MS), смерть — на свій кадр', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'death', unitId: 'a1', killerId: 's1' },
      { type: 'grenade', unitId: 's1', center: { x: 5, y: 2 }, hits: [{ unitId: 'a1', damage: 9 }], shell: true },
    ];
    expect(sfx(animsFromEvents(events, [s1, a1]))).toEqual([
      ['shell', ['grenade']],
      ['boom', []],
      ['death', ['death']],
      ['dnum', []],
    ]);
  });

  it('подія без кадру на початку пачки — з першим кадром після неї', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'shield', unitId: 's1' },
      { type: 'turn', turn: 2, side: 'alien' },
      { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 },
    ];
    const anims = animsFromEvents(events, [s1, a1]);
    expect(tagged(anims)).toHaveLength(3);
    expect(anims[0].sfx?.map((e) => e.type)).toContain('shield');
    expect(anims[0].sfx?.map((e) => e.type)).toContain('shot');
  });

  it('пачка без кадрів — нічого не позначено (журнал озвучує сам)', () => {
    const events: GameEvent[] = [{ type: 'turn', turn: 2, side: 'alien' }];
    expect(animsFromEvents(events, [])).toEqual([]);
  });

  it('AnimEngine: onStart — раз на кадр, у мить, коли кадр став активним; voices — події кадрів у черзі', () => {
    const frames: Array<(now: number) => void> = [];
    const started: Array<[string, number | null]> = [];
    const eng = new AnimEngine({
      schedule: (cb) => frames.push(cb),
      cancel: () => {},
      draw: () => {},
      onStart: (a) => started.push([a.kind, a.start]),
    });
    const run = (now: number): void => {
      for (const cb of frames.splice(0)) cb(now);
    };
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 5, 2);
    const events: GameEvent[] = [
      { type: 'death', unitId: 'a1', killerId: 's1' },
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: false, damage: 0 },
    ];
    const anims = animsFromEvents(events, [s1, a1]); // трасер (150) → смерть (350)
    const other: GameEvent = { type: 'turn', turn: 1, side: 'player' };
    eng.push(...anims);
    expect(eng.voices(events[0])).toBe(true);
    expect(eng.voices(events[1])).toBe(true);
    expect(eng.voices(other)).toBe(false);
    run(0);
    expect(started).toEqual([['tracer', 0]]);
    run(100);
    expect(started).toHaveLength(1); // кадр триває — повторно не кличе
    run(150);
    expect(started).toEqual([
      ['tracer', 0],
      ['death', 150],
    ]);
    run(500);
    run(900);
    expect(started).toHaveLength(2);
    expect(eng.busy).toBe(false);
  });
});
