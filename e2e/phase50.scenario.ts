// e2e/phase50.scenario.ts — п50.5 (Т.483): гейти Фази 50 «Звук і вади» (ADR-0290). Пуск «Грому» гучний, але не вищий за
// shot-snap (п50.2), вибух «Диверсії» — окремий звук `fuse` (п50.2), тема ночі не змінюється опівночі (п50.3).
// Модулі збираються Vite в IIFE, як у sound-peak.scenario.ts. Гру не змінює.
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build, type Rollup } from 'vite';

async function bundle(file: string, name: string): Promise<string> {
  const out = (await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: { entry: fileURLToPath(new URL(`../src/ui/${file}`, import.meta.url)), name, formats: ['iife'] },
    },
  })) as Rollup.RollupOutput[];
  return out[0].output[0].code;
}

test('п50.2: пуск «Грому» гучний (≤ shot-snap), «Диверсія» — окремий звук fuse', async ({ page }) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: await bundle('audio.ts', 'Aud') });
  const r = await page.evaluate(async () => {
    type Sound = { play(name: string): void };
    const aud = (window as unknown as { Aud: { SOUND_NAMES: string[]; createSound(d: unknown): Sound } }).Aud;
    const render = async (name: string): Promise<Float32Array> => {
      const rate = 44100;
      const ctx = new OfflineAudioContext(1, rate * 3, rate);
      aud.createSound({ makeContext: () => ctx, store: { read: () => '1', write: () => {} } }).play(name);
      return (await ctx.startRendering()).getChannelData(0).slice();
    };
    const peak = (d: Float32Array): number => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const names = aud.SOUND_NAMES;
    const [shell, fuse, snap] = await Promise.all([render('shell'), render('fuse'), render('shot-snap')]);
    let diff = 0;
    for (let i = 0; i < shell.length; i++) diff += Math.abs(shell[i] - fuse[i]);
    return { names, shell: peak(shell), fuse: peak(fuse), snap: peak(snap), diff };
  });
  expect(r.names).toContain('shell');
  expect(r.names).toContain('fuse');
  // 0,5 — нижня межа «гучного» пуску: рецепт до п50.2 (нині `fuse`) давав ≈ 0,3
  expect(r.shell, 'пуск «Грому» не тихий').toBeGreaterThan(0.5);
  expect(r.shell, 'пуск «Грому» не вищий за shot-snap').toBeLessThanOrEqual(r.snap + 1e-6);
  expect(r.fuse).toBeGreaterThan(0.1);
  expect(r.diff, 'fuse і shell звучать по-різному').toBeGreaterThan(1);
});

test('п50.3: тема ночі не змінюється опівночі (геосцена)', async ({ page }) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: await bundle('music.ts', 'Mus') });
  const r = await page.evaluate(() => {
    const m = (window as unknown as { Mus: { geoThemeIndex(min: number): number; DAY_FROM: number; DAY_TO: number } }).Mus;
    const bad: string[] = [];
    const nights: number[] = [];
    for (let day = 1; day <= 6; day++) {
      const dusk = (day - 1) * 1440 + m.DAY_TO;
      const theme = m.geoThemeIndex(dusk);
      nights.push(theme);
      for (let t = dusk; t < dusk + 1440 - m.DAY_TO + m.DAY_FROM; t++) if (m.geoThemeIndex(t) !== theme) bad.push(String(t));
      if (m.geoThemeIndex(dusk + 1440 - m.DAY_TO + m.DAY_FROM) !== 1) bad.push('ranok' + day);
    }
    if (m.geoThemeIndex(0) !== m.geoThemeIndex(m.DAY_TO)) bad.push('first-night'); // перша ніч партії — тема доби 1
    return { bad, nights };
  });
  expect(r.bad).toEqual([]);
  for (let i = 1; i < r.nights.length; i++) expect(r.nights[i], 'сусідні ночі — різні теми').not.toBe(r.nights[i - 1]);
});
