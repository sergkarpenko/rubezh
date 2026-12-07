#!/usr/bin/env node
// scripts/mutation-shard.mjs — частина мутаційного прогону (ADR-0271).
// Ділить файли `mutate` зі stryker.config.mjs на N частин з близьким обсягом (жадібно за
// розміром файла: найбільший — у найлегшу частину) і друкує файли частини K через кому —
// для `npx stryker run --mutate "$(node scripts/mutation-shard.mjs N K)"`. Розбиття
// детерміноване: ті самі файли — ті самі частини.
// Запуск: node scripts/mutation-shard.mjs <усього частин> <номер частини, з 1>
import { globSync, statSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import config from '../stryker.config.mjs';

const [total, index] = process.argv.slice(2).map(Number);
if (!Number.isInteger(total) || !Number.isInteger(index) || total < 1 || index < 1 || index > total) {
  console.error('Запуск: node scripts/mutation-shard.mjs <усього частин> <номер частини, з 1>');
  process.exit(2);
}

const include = config.mutate.filter((p) => !p.startsWith('!'));
const exclude = config.mutate.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
const files = [...new Set(include.flatMap((p) => globSync(p)))]
  .filter((file) => !exclude.some((p) => matchesGlob(file, p)))
  .map((file) => ({ file, size: statSync(file).size }))
  .sort((a, b) => b.size - a.size || a.file.localeCompare(b.file));

const shards = Array.from({ length: total }, () => ({ size: 0, files: [] }));
for (const { file, size } of files) {
  // Найлегша частина; за рівності — з меншим номером
  const target = shards.reduce((best, shard) => (shard.size < best.size ? shard : best));
  target.size += size;
  target.files.push(file);
}

const mine = shards[index - 1].files.sort();
if (mine.length === 0) {
  console.error(`Частина ${index} з ${total} порожня: файлів для мутацій ${files.length}`);
  process.exit(1);
}
console.log(mine.join(','));
