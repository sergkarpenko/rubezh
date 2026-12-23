// e2e/fog.ts — гейт «туман читається» на пікселях канви бою (Т.44; Т.702, ADR-0344 п. 9 — сила дня).
import { expect, type Page } from '@playwright/test';
import { cellHash } from '../src/core/render-core';
import type { Vec2 } from '../src/core/combat';
import { battleDayLevel } from '../src/ui/daylight';
import type { CoreMirror } from './mirror';

// Клітинки туману — без стіни, декору, юніта і м'якого краю; видимі — так само прості. Центральна ділянка клітинки
// 24 × 24 px: середній розкид каналів max(R,G,B) − min(R,G,B) і середня яскравість. Пікселі від шрифту машини не залежать.
// Туман — сірий завжди: розкид ≤ 9 (до Т.44 — 13,6–18,3). Видиме: уночі — кольорове, розкид > 12; удень —
// у 1,8 раза світліше за туман (Т.702: денний камінь Шпилів — сірий, розкид 6–8, тож за кольором його від туману не
// відрізнити); світанок і смеркання — одне з двох: на малій силі дня кадр майже нічний, на великій — майже денний.
export async function expectFogReads(page: Page, mirror: CoreMirror, briefing: Parameters<typeof battleDayLevel>[0]): Promise<void> {
  const seen = mirror.seen();
  const st = mirror.state;
  const plain = (x: number, y: number): boolean =>
    !st.map.blocked.has(x + ',' + y) &&
    !st.map.low?.has(x + ',' + y) &&
    !st.map.water?.has(x + ',' + y) && // п23.3 (ADR-0194): вода Порту — своя заливка
    cellHash(x, y) % 37 > 2 &&
    !st.units.some((u) => u.pos.x === x && u.pos.y === y);
  const inSeen = (x: number, y: number): boolean => seen.has(x + ',' + y);
  const fogCells: Vec2[] = [];
  const seenCells: Vec2[] = [];
  for (let y = 0; y < st.map.height; y++)
    for (let x = 0; x < st.map.width; x++) {
      if (!plain(x, y)) continue;
      if (inSeen(x, y)) seenCells.push({ x, y });
      else if (!inSeen(x - 1, y) && !inSeen(x + 1, y) && !inSeen(x, y - 1) && !inSeen(x, y + 1)) fogCells.push({ x, y });
    }
  expect(fogCells.length).toBeGreaterThan(20);
  expect(seenCells.length).toBeGreaterThan(20);
  const measure = (cells: Vec2[]): Promise<{ spread: number; light: number }[]> =>
    page.evaluate((cs) => {
      const cv = document.getElementById('battle') as HTMLCanvasElement;
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
      return cs.map((c) => {
        let spread = 0;
        let light = 0;
        for (let y = c.y * 48 + 12; y < c.y * 48 + 36; y++)
          for (let x = c.x * 48 + 12; x < c.x * 48 + 36; x++) {
            const i = (y * cv.width + x) * 4;
            const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
            spread += Math.max(r, g, b) - Math.min(r, g, b);
            light += 0.2126 * r + 0.7152 * g + 0.0722 * b;
          }
        return { spread: spread / (24 * 24), light: light / (24 * 24) };
      });
    }, cells);
  const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
  await expect
    .poll(async () => Math.max(...(await measure(fogCells)).map((m) => m.spread)), { message: 'Т.44: туман знебарвлено' })
    .toBeLessThanOrEqual(9);
  const [seenPx, fogPx] = [await measure(seenCells), await measure(fogCells)];
  const ratio = mean(seenPx.map((m) => m.light)) / mean(fogPx.map((m) => m.light));
  const spread = mean(seenPx.map((m) => m.spread));
  const day = battleDayLevel(briefing);
  if (day >= 1) expect(ratio, 'Т.702: удень видиме світліше за туман').toBeGreaterThan(1.8);
  else if (day <= 0) expect(spread, 'Т.44: уночі видимі клітинки кольорові').toBeGreaterThan(12);
  else expect(spread > 12 || ratio > 1.8, `Т.702: світанок — видиме кольорове (${spread}) чи світліше за туман (${ratio})`).toBe(true);
}
