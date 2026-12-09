// e2e/sound-peak.scenario.ts — #768 (беклог 262 (в)): пік гучності кожного звуку (`SOUND_NAMES`, src/ui/audio.ts) не
// вищий за пік `shot-snap` — тестом, а не разовим заміром. Модуль звуку збирається Vite в IIFE і рендериться
// справжнім `createSound` в `OfflineAudioContext` Chromium (той самий спосіб, яким міряли в п27.6, ADR-0225). Гру не
// змінює.
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build, type Rollup } from 'vite';

// Збірка src/ui/audio.ts у глобальну змінну `Aud` (без запису на диск).
async function audioBundle(): Promise<string> {
  const out = (await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: { entry: fileURLToPath(new URL('../src/ui/audio.ts', import.meta.url)), name: 'Aud', formats: ['iife'] },
    },
  })) as Rollup.RollupOutput[];
  return out[0].output[0].code;
}

test('#768: пік кожного звуку — не вищий за shot-snap', async ({ page }) => {
  const code = await audioBundle();
  await page.goto('about:blank');
  await page.addScriptTag({ content: code });
  const peaks = await page.evaluate(async () => {
    type Sound = { play(name: string): void };
    const aud = (window as unknown as { Aud: { SOUND_NAMES: string[]; createSound(d: unknown): Sound } }).Aud;
    const out: Record<string, number> = {};
    out['#count'] = aud.SOUND_NAMES.length;
    for (const name of aud.SOUND_NAMES) {
      const rate = 44100;
      const ctx = new OfflineAudioContext(1, rate * 3, rate);
      const s = aud.createSound({ makeContext: () => ctx, store: { read: () => '1', write: () => {} } });
      s.play(name);
      const buf = await ctx.startRendering();
      const data = buf.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
      out[name] = peak;
    }
    return out;
  });
  const count = peaks['#count'];
  delete peaks['#count'];
  expect(Object.keys(peaks).length, 'кожен звук SOUND_NAMES відрендерено').toBe(count);
  const snap = peaks['shot-snap'];
  expect(snap).toBeGreaterThan(0.1); // рендер справжній, не тиша
  const louder = Object.entries(peaks).filter(([, p]) => p > snap + 1e-6);
  expect(louder, JSON.stringify(peaks)).toEqual([]);
});
