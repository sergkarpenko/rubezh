#!/usr/bin/env node
// scripts/mutation-shard.mjs — частина мутаційного прогону (ADR-0271).
// Ділить файли `mutate` зі stryker.config.mjs на N частин і друкує шматки частини K через
// кому — для `npx stryker run --mutate "$(node scripts/mutation-shard.mjs N K)"`.
// Ціна мутанта дуже нерівна між файлами (проба 07.12.2026: 2 403 мутанти combat.ts — понад
// 70 хв, 2 435 мутантів п'яти файлів з render-core.ts — 4,5 хв), тож файл понад CHUNK_BYTES
// ріжеться на шматки рядків (`файл:від-до`) і дорогі файли розходяться по різних частинах.
// Ріже лише перед рядком, що починає оголошення верхнього рівня: мутант не перетинає межу
// шматка, а такий Stryker не взяв би в жоден. Далі — жадібно за розміром: найбільший шматок —
// у найлегшу частину. Розбиття детерміноване: ті самі файли — ті самі частини.
// Запуск: node scripts/mutation-shard.mjs <усього частин> <номер частини, з 1>
import { globSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import config from '../stryker.config.mjs';

/** Найбільший шматок файла, байтів. */
const CHUNK_BYTES = 20_000;

/** Рядок, що починає оголошення верхнього рівня: перед ним шматок можна різати. */
const TOP_LEVEL = /^(export |function |async |const |let |class |interface |type |enum )/;

const [total, index] = process.argv.slice(2).map(Number);
if (!Number.isInteger(total) || !Number.isInteger(index) || total < 1 || index < 1 || index > total) {
  console.error('Запуск: node scripts/mutation-shard.mjs <усього частин> <номер частини, з 1>');
  process.exit(2);
}

/** Шматки файла: { unit: 'файл' чи 'файл:від-до', size } (рядки з 1, межі включно). */
function chunksOf(file, text, chunkBytes = CHUNK_BYTES) {
  const size = Buffer.byteLength(text);
  if (size <= chunkBytes) return [{ unit: file, size }];
  const lines = text.split('\n');
  const parts = Math.ceil(size / chunkBytes);
  const target = size / parts;
  const chunks = [];
  let start = 1;
  let bytes = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    if (line > start && bytes >= target && TOP_LEVEL.test(lines[i])) {
      chunks.push({ unit: `${file}:${start}-${line - 1}`, size: bytes });
      start = line;
      bytes = 0;
    }
    bytes += Buffer.byteLength(lines[i]) + 1;
  }
  chunks.push({ unit: `${file}:${start}-${lines.length}`, size: bytes });
  return chunks;
}

const include = config.mutate.filter((p) => !p.startsWith('!'));
const exclude = config.mutate.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
const units = [...new Set(include.flatMap((p) => globSync(p)))]
  .filter((file) => !exclude.some((p) => matchesGlob(file, p)))
  .sort()
  .flatMap((file) => chunksOf(file, readFileSync(file, 'utf8')))
  .sort((a, b) => b.size - a.size || a.unit.localeCompare(b.unit));

const shards = Array.from({ length: total }, () => ({ size: 0, units: [] }));
for (const { unit, size } of units) {
  // Найлегша частина; за рівності — з меншим номером
  const target = shards.reduce((best, shard) => (shard.size < best.size ? shard : best));
  target.size += size;
  target.units.push(unit);
}

const mine = shards[index - 1].units.sort();
if (mine.length === 0) {
  console.error(`Частина ${index} з ${total} порожня: шматків для мутацій ${units.length}`);
  process.exit(1);
}
console.log(mine.join(','));
