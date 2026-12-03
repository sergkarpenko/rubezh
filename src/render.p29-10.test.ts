// src/render.p29-10.test.ts
// п29.10 (ADR-0244; рішення власника «Ефекти кодом, зброя — Gemini»): кадри снаряда «Грому», струменя «Гейзера», появи
// хмари шашки й хвилі глушника (події бою → черга анімацій, малювання кадру, «менше руху»), статична хмара і значок
// заглушеного на полі, напис «оберіг» над ціллю (280 (а)), звуки нових дій і істот.
import { describe, expect, it } from 'vitest';
import {
  JAM_MS,
  SHELL_MS,
  SMOKE_MS,
  animsFromEvents,
  calmAnim,
  carriesHp,
  makeDNumAnim,
  makeJamAnim,
  makeJetAnim,
  makeShellAnim,
  makeSmokeAnim,
  pendingHp,
  type Anim,
} from './core/render-core';
import { JAM_RADIUS, makeUnit, type GameEvent, type Unit } from './core/combat';
import { makeEnemy } from './core/enemies';
import { JAM_ALT, JAM_COLOR, SMOKE_COLOR, drawAnimFrame, drawJammedMark, drawSmokeCloud, drawUnitSprite, initPixelSprites } from './render';
import { battleSounds, shotSound, soundOrder } from './ui/audio';

type Call = { m: string; args: unknown[] };
function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[]; sets: { p: string; v: unknown }[] } {
  const calls: Call[] = [];
  const sets: { p: string; v: unknown }[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) => (typeof p === 'string' ? (...args: unknown[]) => void calls.push({ m: p, args }) : undefined),
      set: (_t, p, v) => {
        sets.push({ p: String(p), v });
        return true;
      },
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, sets };
}
const unit = (id: string, side: 'player' | 'alien', x: number, y: number): Unit => makeUnit({ id, side, pos: { x, y } });
const at = (a: Anim): Anim => ({ ...a, start: 0 }) as Anim; // прогрес задає now = t × dur
const draw = (a: Anim, t: number): ReturnType<typeof ctxRec> => {
  const r = ctxRec();
  drawAnimFrame(r.ctx, at(a), t * a.dur, 48, 8, 960, 960);
  return r;
};

describe('п29.10: події бою → кадри нових ефектів', () => {
  it('снаряд «Грому» (подія grenade з shell) — дуга від стрільця до епіцентру перед вибухом; зміна HP — на вибуху', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const a1 = unit('a1', 'alien', 6, 2);
    a1.hp = 3;
    a1.maxHp = 8;
    const ev: GameEvent[] = [{ type: 'grenade', unitId: 's1', center: { x: 6, y: 2 }, hits: [{ unitId: 'a1', damage: 5 }], shell: true }];
    const anims = animsFromEvents(ev, [s1, a1]);
    expect(anims.map((x) => x.kind)).toEqual(['shell', 'boom', 'dnum']);
    expect(anims[0].kind === 'shell' && [anims[0].from, anims[0].to, anims[0].dur]).toEqual([{ x: 2, y: 2 }, { x: 6, y: 2 }, SHELL_MS]);
    expect(carriesHp(anims[0])).toBe(false);
    expect(anims[1].kind === 'boom' && anims[1].hpFx).toEqual([{ unitId: 'a1', before: 8, after: 3 }]);
    // зі смертю: дуга, вибух, згасання, число
    const a2 = unit('a2', 'alien', 6, 2);
    a2.hp = 0;
    a2.alive = false;
    const dead: GameEvent[] = [
      { type: 'death', unitId: 'a2', killerId: 's1' },
      { type: 'grenade', unitId: 's1', center: { x: 6, y: 2 }, hits: [{ unitId: 'a2', damage: 5 }], shell: true },
    ];
    expect(animsFromEvents(dead, [s1, a2]).map((x) => x.kind)).toEqual(['shell', 'boom', 'death', 'dnum']);
    expect(pendingHp(animsFromEvents(dead, [s1, a2])).get('a2')).toBe(5);
  });

  it('шашка — кадр появи лише на видимих клітинках; глушник — хвиля радіуса з іскрами на видимих заглушених', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const g = makeEnemy('golem', 'g1', 0, { x: 4, y: 2 });
    const h = makeEnemy('golem', 'g2', 0, { x: 5, y: 3 });
    const cells = [
      { x: 6, y: 2 },
      { x: 7, y: 2 },
    ];
    const vis = new Set(['2,2', '4,2', '6,2']);
    const ev: GameEvent[] = [
      { type: 'smoke', unitId: 's1', center: { x: 6, y: 2 }, cells },
      { type: 'jam', unitId: 's1', targets: ['g1', 'g2'] },
    ];
    const anims = animsFromEvents(ev, [s1, g, h], vis);
    expect(anims.map((x) => x.kind)).toEqual(['smoke', 'jam']);
    // аудит PR #619: шашка гравця — на всіх клітинках (клітинку хмари видно лише впритул, видимість — після кидка)
    expect(anims[0].kind === 'smoke' && anims[0].cells).toEqual(cells);
    expect(anims[1].kind === 'jam' && [anims[1].at, anims[1].radius, anims[1].targets]).toEqual([
      { x: 2, y: 2 },
      JAM_RADIUS,
      [{ x: 4, y: 2 }],
    ]);
    expect(animsFromEvents([ev[0]], [s1], new Set(['2,2'])).map((x) => x.kind)).toEqual(['smoke']);
    // чужа шашка — лише видимі клітинки; цілком у тумані — кадру немає
    const a9 = unit('a9', 'alien', 9, 9);
    const alien: GameEvent = { type: 'smoke', unitId: 'a9', center: { x: 6, y: 2 }, cells };
    expect(animsFromEvents([alien], [s1, a9], vis).map((x) => (x.kind === 'smoke' ? x.cells : x.kind))).toEqual([[{ x: 6, y: 2 }]]);
    expect(animsFromEvents([alien], [s1, a9], new Set(['2,2']))).toEqual([]);
  });

  it('280 (а): шкоду 0 поглинув «Оберіг» — число з позначкою ward («оберіг»); «Щит» — без неї («щит»)', () => {
    const s1 = unit('s1', 'player', 2, 2);
    const c = makeEnemy('demon', 'a1', 0, { x: 5, y: 2 });
    const warded: GameEvent[] = [
      { type: 'ward_hit', unitId: 'a1', absorbed: 4, left: 0 },
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 0 },
    ];
    const n = animsFromEvents(warded, [s1, c]).find((a) => a.kind === 'dnum');
    expect(n?.kind === 'dnum' && n.ward).toBe(true);
    const plain: GameEvent[] = [{ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 0 }];
    const m = animsFromEvents(plain, [s1, c]).find((a) => a.kind === 'dnum');
    expect(m?.kind === 'dnum' && m.ward).toBeUndefined();
    const r1 = draw({ ...makeDNumAnim({ x: 5, y: 2 }, 0, false), ward: true }, 0.5);
    expect(r1.calls.some((x) => x.m === 'fillText' && x.args[0] === 'оберіг')).toBe(true);
    const r2 = draw(makeDNumAnim({ x: 5, y: 2 }, 0, false), 0.5);
    expect(r2.calls.some((x) => x.m === 'fillText' && x.args[0] === 'щит')).toBe(true);
  });
});

describe('п29.10: малювання кадрів і статики', () => {
  it('снаряд — дуга з кулею й світінням; «менше руху» — пунктир траєкторії без кулі', () => {
    const a = makeShellAnim({ x: 2, y: 2 }, { x: 8, y: 2 });
    const r = draw(a, 0.5);
    const arc = r.calls.find((x) => x.m === 'arc');
    expect(arc).toBeDefined();
    expect(arc!.args[1] as number).toBeLessThan(2 * 48 + 24); // куля вище прямої лінії — дуга
    expect(r.sets.some((s) => s.p === 'shadowBlur' && s.v === 6)).toBe(true);
    const c = draw(calmAnim(a), 0.5);
    expect(c.calls.some((x) => x.m === 'setLineDash')).toBe(true);
    expect(c.calls.some((x) => x.m === 'arc')).toBe(false);
  });

  it('струмінь — клуби на клітинках до голови і ціанова вісь; «менше руху» — усі клітинки одразу', () => {
    const cells = [
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 5, y: 2 },
    ];
    const a = makeJetAnim({ x: 2, y: 2 }, cells);
    const early = draw(a, 0.1).calls.filter((x) => x.m === 'arc').length;
    const late = draw(a, 0.7).calls.filter((x) => x.m === 'arc').length;
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
    expect(draw(calmAnim(a), 0.1).calls.filter((x) => x.m === 'arc')).toHaveLength(late);
    expect(draw(a, 0.5).sets.some((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR)).toBe(true);
    expect(draw(makeJetAnim({ x: 2, y: 2 }, []), 0.5).calls).toEqual([]);
  });

  it('поява хмари — клуби, що ростуть і згасають; хвиля глушника — квадрат радіуса й іскри на цілях', () => {
    const s = makeSmokeAnim([{ x: 4, y: 4 }]);
    expect(s.dur).toBe(SMOKE_MS);
    const r = draw(s, 0.3);
    expect(r.calls.filter((x) => x.m === 'arc').length).toBe(5);
    expect(r.sets.some((x) => x.p === 'globalAlpha' && x.v === 0.7 * 0.7)).toBe(true);
    expect(draw(calmAnim(s), 0.3).calls.filter((x) => x.m === 'arc').length).toBe(5);
    const j = makeJamAnim({ x: 5, y: 5 }, JAM_RADIUS, [{ x: 6, y: 6 }]);
    expect(j.dur).toBe(JAM_MS);
    const jr = draw(j, 1);
    const rect = jr.calls.find((x) => x.m === 'strokeRect');
    expect(rect!.args[2]).toBe((JAM_RADIUS + 0.5) * 48 * 2);
    expect(jr.sets.some((x) => x.p === 'strokeStyle' && x.v === JAM_ALT)).toBe(true);
    expect(jr.calls.filter((x) => x.m === 'lineTo').length).toBe(4); // ламана іскри на одній цілі
    const calm = draw(calmAnim(j), 0);
    expect(calm.calls.find((x) => x.m === 'strokeRect')!.args[2]).toBe((JAM_RADIUS + 0.5) * 48 * 2);
  });

  it('статична хмара — сизе тло клітинок і клуби; без клітинок — нічого; значок заглушеного — коло з ламаною', () => {
    const r = ctxRec();
    drawSmokeCloud(r.ctx, [{ x: 1, y: 1 }], 48);
    expect(r.sets.some((s) => s.p === 'fillStyle' && s.v === SMOKE_COLOR)).toBe(true);
    expect(r.calls.filter((x) => x.m === 'fillRect')).toHaveLength(1);
    expect(r.calls.filter((x) => x.m === 'arc')).toHaveLength(10);
    const e = ctxRec();
    drawSmokeCloud(e.ctx, [], 48);
    expect(e.calls).toEqual([]);
    const m = ctxRec();
    drawJammedMark(m.ctx, 100, 100);
    expect(m.calls.filter((x) => x.m === 'arc')).toHaveLength(1);
    expect(m.sets.some((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR)).toBe(true);
    // через диспетчер: jammed — значок поверх спрайта, без поля — немає
    const view = {
      side: 'alien' as const,
      cx: 100,
      cy: 100,
      r: 8,
      hp: 5,
      maxHp: 5,
      selected: false,
      overwatch: false,
      kind: 'golem' as const,
    };
    const noop = ctxRec().ctx;
    initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => noop }) as never);
    const on = ctxRec();
    drawUnitSprite(on.ctx, { ...view, jammed: true });
    const off = ctxRec();
    drawUnitSprite(off.ctx, view);
    expect(on.sets.filter((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR).length).toBe(1);
    expect(off.sets.some((s) => s.p === 'strokeStyle' && s.v === JAM_COLOR)).toBe(false);
  });
});

describe('п29.10: звуки нових дій і істот (280 (а))', () => {
  it('снаряд — пуск і вибух; струмінь, шашка, глушник — свої; «Оберіг» — свій; трутень і привид — свій постріл', () => {
    const ev = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
    expect(battleSounds(ev({ type: 'grenade', hits: [], shell: true }))).toEqual(['shell', 'grenade']);
    expect(battleSounds(ev({ type: 'jet', hits: [] }))).toEqual(['jet']);
    expect(battleSounds(ev({ type: 'smoke' }))).toEqual(['smoke']);
    expect(battleSounds(ev({ type: 'jam' }))).toEqual(['jam']);
    expect(battleSounds(ev({ type: 'ward' }))).toEqual(['ward']);
    expect(battleSounds(ev({ type: 'boss_shield' }))).toEqual(['shield']);
    expect(shotSound('snap', makeEnemy('swarm', 'w1', 0, { x: 0, y: 0 }))).toBe('drone');
    expect(shotSound('snap', makeEnemy('shadow', 'h1', 0, { x: 0, y: 0 }))).toBe('ghost');
    // смерть від струменя звучить після нього (серія смертей перед подією jet)
    const jet = ev({ type: 'jet', unitId: 's1', cells: [], hits: [] });
    const death = ev({ type: 'death', unitId: 'a1', killerId: 's1' });
    expect(soundOrder([death, jet])).toEqual([jet, death]);
  });
});
