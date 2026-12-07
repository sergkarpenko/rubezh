// src/render.p29-6.test.ts
// п29.6 (ADR-0240): графіка першої половини Фази 29 — свої ряди атласа й бюсти нових істот і босів, фігури місій з
// аркуша (генератор, вузол щита, лігво, техномант) із запасом кодом, погода в брифінгу, вкладка «Вороги й місії».
import { afterEach, describe, expect, it } from 'vitest';
import { FACE_ORDER, LOOK_AS, unitFigure } from './core/render-core';
import {
  ATLAS_ROW,
  MISSION_OBJECT_COL,
  MUZZLE_ANCHOR,
  UNIT_ATLAS_H,
  UNIT_ATLAS_W,
  atlasRowOf,
  drawLair,
  drawMissionObject,
  drawUnitSprite,
  initMissionObjects,
} from './render';
import { BOSS_KINDS, ENEMY_ORDER, type EnemyKind } from './core/enemies';
import { makeUnit } from './core/combat';
import { TECH_ID, makeGenerator, makeTechnomancer } from './core/mission';
import { SKIES, SKY_NAMES, missionSky } from './ui/ambient';

type Call = { m: string; args: unknown[] };
function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) => (typeof p === 'string' ? (...args: unknown[]) => void calls.push({ m: p, args }) : undefined),
      set: () => true,
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}
const IMG = { tag: 'objects' } as unknown as CanvasImageSource;
const withObjects = (): void => initMissionObjects((_url, onLoad) => onLoad(IMG));
const noObjects = (): void => initMissionObjects(() => undefined);
const drawn = (calls: Call[]): unknown[][] => calls.filter((c) => c.m === 'drawImage' && c.args[0] === IMG).map((c) => c.args);

afterEach(noObjects);

describe('п29.6: свої кадри й бюсти нових типів', () => {
  it('кожен тип — свій ряд атласа (5–11 після чинних), вигляд — свій (LOOK_AS), розмір атласа 672 × 1440', () => {
    // п30.9 (ADR-0254): Аватар Голосу — свій ряд 11 (до п30.9 — вигляд Вартового)
    const kinds: EnemyKind[] = [...ENEMY_ORDER, 'queen', 'warden', 'avatar'];
    expect(BOSS_KINDS).toEqual(['queen', 'warden', 'avatar']);
    expect([LOOK_AS.avatar, atlasRowOf('avatar')]).toEqual(['avatar', 11]);
    // п36.8 (Т.374, ADR-0270 п. 7): «Культист» — свій ряд 14 і свій вигляд (до п36.8 — кадри привида)
    expect([LOOK_AS.cultist, atlasRowOf('cultist')]).toEqual(['cultist', 14]);
    expect(kinds.map((k) => LOOK_AS[k])).toEqual(kinds);
    expect(kinds.map((k) => atlasRowOf(k))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(atlasRowOf(undefined)).toBe(ATLAS_ROW.demon);
    expect([UNIT_ATLAS_W, UNIT_ATLAS_H]).toEqual([672, 1440]); // п31.5 (Т.330): ряд 12 — цивільний; п31.6 (Т.331): ряд 13 — техномант; п36.8: ряд 14 — культист
  });

  it('ряди бюстів — ENEMY_ORDER, далі боси; якір дула є в кожного нового типу', () => {
    expect(FACE_ORDER).toEqual([...ENEMY_ORDER, 'queen', 'warden', 'avatar', 'cultist']); // п30.9: бюст Аватара — ряд 10; п36.8: культиста — 11
    for (const k of ['swarm', 'bomber', 'shadow', 'caster', 'queen', 'warden', 'avatar', 'cultist'] as const) {
      const m = MUZZLE_ANCHOR[k];
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x).toBeLessThan(48); // натив ворога — ліворуч: дуло в лівій половині кадру
      expect(m.y).toBeGreaterThan(20);
      expect(m.y).toBeLessThan(96);
    }
  });
});

describe('п29.6: фігури місій з аркуша', () => {
  it('unitFigure: генератор, вузол щита, техномант — свої; цивільний і якір — як були', () => {
    expect(unitFigure(makeGenerator({ x: 3, y: 3 }))).toBe('generator');
    expect(unitFigure(makeTechnomancer())).toBe('technomancer');
    expect(makeTechnomancer().id).toBe(TECH_ID);
    const node = makeUnit({ id: 'n1', side: 'alien', pos: { x: 1, y: 1 } });
    node.anchor = true;
    node.node = true;
    expect(unitFigure(node)).toBe('node');
    node.node = undefined;
    expect(unitFigure(node)).toBe('anchor');
    const civ = makeUnit({ id: 'c1', side: 'player', pos: { x: 1, y: 1 } });
    civ.civilian = true;
    expect(unitFigure(civ)).toBe('civilian');
  });

  it('без аркуша — нічого (кодом малює викликач), лігво — лише еліпс; з аркушем — кадр свого стовпця', () => {
    const r = ctxRec();
    expect(drawMissionObject(r.ctx, 'generator', 100, 100)).toBe(false);
    expect(r.calls).toEqual([]);
    const lair = ctxRec();
    drawLair(lair.ctx, { x: 17, y: 17 }, 40);
    expect(lair.calls.map((c) => c.m)).toContain('ellipse');
    expect(lair.calls.some((c) => c.m === 'drawImage')).toBe(false);
    withObjects();
    for (const [obj, col] of Object.entries(MISSION_OBJECT_COL)) {
      const w = ctxRec();
      expect(drawMissionObject(w.ctx, obj as keyof typeof MISSION_OBJECT_COL, 100, 100)).toBe(true);
      expect(drawn(w.calls)).toHaveLength(1);
      expect(drawn(w.calls)[0]!.slice(1, 5)).toEqual([col * 96, 0, 96, 96]);
    }
  });

  it('спрайт: живий генератор, техномант і вузол — з аркуша; знищені — кодом; лігво — у клітинці LAIR', () => {
    withObjects();
    const v = { cx: 100, cy: 100, r: 8, maxHp: 8, selected: false, overwatch: false };
    for (const [side, figure] of [
      ['player', 'generator'],
      ['player', 'technomancer'],
      ['alien', 'node'],
    ] as const) {
      const live = ctxRec();
      drawUnitSprite(live.ctx, { ...v, side, figure, hp: 8 });
      expect(drawn(live.calls)).toHaveLength(1);
      const dead = ctxRec();
      drawUnitSprite(dead.ctx, { ...v, side, figure, hp: 0 });
      expect(drawn(dead.calls)).toEqual([]);
      expect(dead.calls.length).toBeGreaterThan(0); // запасний силует кодом
    }
    const l = ctxRec();
    drawLair(l.ctx, { x: 17, y: 17 }, 40);
    expect(drawn(l.calls)[0]!.slice(1, 3)).toEqual([MISSION_OBJECT_COL.lair * 96, 0]);
  });
});

describe('п29.6: погода в брифінгу (рішення власника «Так, рядком»)', () => {
  it('назва в кожної погоди; без району — погоди немає', () => {
    expect(SKIES.map((s) => SKY_NAMES[s])).toEqual(['ясно', 'туман', 'дощ', 'злива']);
    expect(missionSky({ probeId: 'p1', minute: 0 })).toBeUndefined();
    expect(SKIES).toContain(missionSky({ probeId: 'p1', minute: 0, region: 'west' }));
  });
});
