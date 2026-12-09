// src/render.cells.test.ts — #765: множини відкритих і заблокованих клітинок рельєфу кешуються між кадрами
// (cellSets); кадр із кешу малюється так само, як перший, зміна рельєфу кеш скидає.
import { describe, expect, it } from 'vitest';
import type { TerrainCell } from './core/render-core';
import { cellSets, drawNightTerrain, initBaseTiles, initMetroMap, initMetroTiles } from './render';

const grid = (blocked: (x: number, y: number) => boolean): TerrainCell[] =>
  Array.from({ length: 36 }, (_, i) => ({ x: i % 6, y: Math.floor(i / 6), blocked: blocked(i % 6, Math.floor(i / 6)), visible: true }));
const wallsAt = (x: number, y: number): boolean => x === 0 || (x === 3 && y > 1);

function recCtx(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, p) => (p === 'canvas' ? { width: 192, height: 192 } : (...args: unknown[]) => calls.push(String(p) + JSON.stringify(args))),
    set: (_t, p, v) => {
      calls.push(String(p) + '=' + JSON.stringify(v));
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('#765: cellSets — кеш між кадрами', () => {
  it('рельєф той самий (нові об’єкти клітинок) — ті самі множини; зміна стіни — нові', () => {
    const a = cellSets(grid(wallsAt));
    expect([...a.walls].sort()).toEqual(['0,0', '0,1', '0,2', '0,3', '0,4', '0,5', '3,2', '3,3', '3,4', '3,5']);
    expect(a.open.size).toBe(26);
    const b = cellSets(grid(wallsAt));
    expect(b.open).toBe(a.open);
    expect(b.walls).toBe(a.walls);
    const c = cellSets(grid((x, y) => wallsAt(x, y) && !(x === 3 && y === 5)));
    expect(c.walls).not.toBe(a.walls);
    expect(c.walls.has('3,5')).toBe(false);
    expect(c.open.has('3,5')).toBe(true);
    const d = cellSets(grid(wallsAt).slice(0, 30)); // інший розмір мапи
    expect(d.open.size + d.walls.size).toBe(30);
  });

  it('штурм бази: кадр із кешу — ті самі виклики, що й перший; після зміни рельєфу — як без кешу', () => {
    const img = { width: 320, height: 32 } as unknown as CanvasImageSource;
    initMetroMap((_u, onLoad) => onLoad({ width: 1024, height: 1024 } as unknown as CanvasImageSource));
    initMetroTiles((_u, onLoad) => onLoad(img));
    initBaseTiles((_u, onLoad) => onLoad(img));
    const frame = (cells: TerrainCell[]): string[] => {
      const r = recCtx();
      drawNightTerrain(r.ctx, 192, 192, cells, 32, 1, undefined, false, true);
      return r.calls;
    };
    const first = frame(grid(wallsAt));
    expect(frame(grid(wallsAt))).toEqual(first);
    const changed = (x: number, y: number): boolean => wallsAt(x, y) || (x === 5 && y === 5);
    const afterChange = frame(grid(changed));
    expect(afterChange).not.toEqual(first);
    cellSets(grid(() => false)); // кеш на інший рельєф — кадр рахується з нуля
    expect(frame(grid(changed))).toEqual(afterChange);
  });
});
