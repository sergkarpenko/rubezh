// #816: склейка звуків бою з чергою анімацій (`createBattleVoice`) — кожна подія звучить рівно раз: кадр, що її взяв,
// на своєму старті, або журнал (подія без кадру) після синхронного коду дії; результат місії — після черги.
import { describe, expect, it } from 'vitest';
import { createBattleVoice } from './audio';
import type { GameEvent } from '../core/combat';
import type { GeoEvent } from '../core/geo';
import type { Anim } from '../core/render-core';
import { makeTracerAnim } from '../core/render-core';

function rig() {
  const voiced = new Set<GameEvent>();
  const played: string[] = [];
  const deferred: Array<() => void> = [];
  let busy = false;
  const voice = createBattleVoice({
    voices: (e) => voiced.has(e),
    busy: () => busy,
    defer: (cb) => deferred.push(cb),
    battle: (e) => played.push(e.type),
    geo: (e) => played.push(e.type),
  });
  const tick = (): void => {
    for (const cb of deferred.splice(0)) cb();
  };
  return { voice, voiced, played, tick, setBusy: (b: boolean) => (busy = b) };
}

const shot: GameEvent = { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 };
const shield: GameEvent = { type: 'shield', unitId: 's1' };
const turn: GameEvent = { type: 'turn', turn: 2, side: 'player' };

describe('#816: createBattleVoice', () => {
  it('подія з кадром — лише на старті кадру (дрен до чи після постановки кадру), без кадру — після дії', () => {
    const r = rig();
    r.voice.drained(shield);
    r.voice.drained(shot); // дрен журналу — раніше за push кадрів
    r.voice.drained(turn);
    const a: Anim = { ...makeTracerAnim('alien', { x: 0, y: 0 }, { x: 1, y: 0 }, false), sfx: [shield, shot] };
    r.voiced.add(shield).add(shot); // AnimEngine.push
    r.tick();
    expect(r.played).toEqual(['turn']); // кадр ще не почався — постріл не звучить
    r.voice.started(a);
    expect(r.played).toEqual(['turn', 'shot', 'shield']); // soundOrder: постріл, потім «Щит»
  });

  it('без кадрів (без rAF) — усі події пачки звучать з журналу, рівно раз', () => {
    const r = rig();
    r.voice.drained(shot);
    r.voice.drained(shield);
    r.tick();
    r.tick();
    expect(r.played).toEqual(['shot', 'shield']);
  });

  it('перемога чи поразка, поки черга грає, — після неї; інші події геосцени — одразу', () => {
    const r = rig();
    r.setBusy(true);
    const won: GeoEvent = { type: 'mission_won' } as GeoEvent;
    const detected: GeoEvent = { type: 'probe_detected' } as GeoEvent;
    r.voice.geo(won);
    r.voice.geo(detected);
    expect(r.played).toEqual(['probe_detected']);
    r.setBusy(false);
    r.voice.idle();
    r.voice.idle();
    expect(r.played).toEqual(['probe_detected', 'mission_won']);
    r.voice.geo({ type: 'mission_lost' } as GeoEvent); // черга порожня — одразу
    expect(r.played).toEqual(['probe_detected', 'mission_won', 'mission_lost']);
  });
});
