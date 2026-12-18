#!/usr/bin/env node
// scripts/mutation-shard.mjs — частина мутаційного прогону (ADR-0271, ADR-0317).
// Ділить файли `mutate` зі stryker.config.mjs на N частин і друкує шматки частини K через
// кому — для `npx stryker run --mutate "$(node scripts/mutation-shard.mjs N K)"`.
// Ціна мутанта дуже нерівна між файлами (прогін 50177242306, 17.12.2026: мутант combat.ts —
// ≈ 4 с, решти файлів — ≈ 0,6 с), тож частини рівняються не за байтами, а за записаною ціною:
// `scripts/mutation-cost.json` — чиста тривалість мутантів кожного файла (поле `duration`
// звіту Stryker) і розмір файла на час запису. Ціна шматка — його байти × мс на байт файла;
// файл без запису (новий) важить як медіана записаних. Файл ріжеться на шматки рядків
// (`файл:від-до`), щоб жоден шматок не був більшим за CHUNK_BYTES і за частку CHUNK_SHARE
// від ціни частини — дорогі файли розходяться по різних частинах.
// Ріже лише перед рядком, що починає оголошення верхнього рівня: мутант не перетинає межу
// шматка, а такий Stryker не взяв би в жоден. Далі — жадібно: найдорожчий шматок — у
// найлегшу частину. Розбиття детерміноване: ті самі файли й запис — ті самі частини.
// Запуск:
//   node scripts/mutation-shard.mjs <усього частин> <номер частини, з 1>
//   node scripts/mutation-shard.mjs --plan <усього частин>        — ціна всіх частин (stdout)
//   node scripts/mutation-shard.mjs --record <mutation.json> <файл запису> — новий запис ціни
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import config from '../stryker.config.mjs';

/** Найбільший шматок файла, байтів. */
const CHUNK_BYTES = 20_000;

/** Найдорожчий шматок — така частка середньої ціни частини. */
const CHUNK_SHARE = 1 / 3;

/** Запис ціни мутантів за файлами (ADR-0317). */
const COST_FILE = new URL('mutation-cost.json', import.meta.url);

/** Рядок, що починає оголошення верхнього рівня: перед ним шматок можна різати. */
const TOP_LEVEL = /^(export |function |async |const |let |class |interface |type |enum )/;

/** Файли, що мутуються, — за `mutate` зі stryker.config.mjs, за абеткою. */
function mutatedFiles() {
  const include = config.mutate.filter((p) => !p.startsWith('!'));
  const exclude = config.mutate.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
  return [...new Set(include.flatMap((p) => globSync(p)))].filter((file) => !exclude.some((p) => matchesGlob(file, p))).sort();
}

/** Шматки файла: { unit: 'файл' чи 'файл:від-до', size } (рядки з 1, межі включно). */
function chunksOf(file, text, parts) {
  const size = Buffer.byteLength(text);
  if (parts <= 1) return [{ unit: file, size }];
  const lines = text.split('\n');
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

/** Мс на байт кожного файла: із запису, без запису — медіана записаних (чи 1, якщо запису немає). */
function densities(files, record) {
  const known = files
    .filter((f) => record[f] && record[f].bytes > 0)
    .map((f) => record[f].ms / record[f].bytes)
    .sort((a, b) => a - b);
  const median = known.length === 0 ? 1 : known[Math.floor(known.length / 2)];
  return new Map(files.map((f) => [f, record[f] && record[f].bytes > 0 ? record[f].ms / record[f].bytes : median]));
}

/** Розбиття на частини: [{ cost, units: [шматок] }]; cost — оцінка, мс. */
function plan(total, record) {
  const files = mutatedFiles();
  const texts = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
  const density = densities(files, record);
  const fileCost = (f) => Buffer.byteLength(texts.get(f)) * density.get(f);
  const sum = files.reduce((acc, f) => acc + fileCost(f), 0);
  const chunkCost = (sum / total) * CHUNK_SHARE;
  const units = files
    .flatMap((f) => {
      const parts = Math.max(Math.ceil(Buffer.byteLength(texts.get(f)) / CHUNK_BYTES), Math.ceil(fileCost(f) / chunkCost));
      return chunksOf(f, texts.get(f), parts).map((c) => ({ unit: c.unit, cost: c.size * density.get(f) }));
    })
    .sort((a, b) => b.cost - a.cost || a.unit.localeCompare(b.unit));
  const shards = Array.from({ length: total }, () => ({ cost: 0, units: [] }));
  for (const { unit, cost } of units) {
    // Найлегша частина; за рівності — з меншим номером
    const target = shards.reduce((best, shard) => (shard.cost < best.cost ? shard : best));
    target.cost += cost;
    target.units.push(unit);
  }
  for (const shard of shards) shard.units.sort();
  return shards;
}

/** Запис із файла; немає файла — порожній (усі файли важать однаково за байт). */
function readRecord() {
  try {
    return JSON.parse(readFileSync(COST_FILE, 'utf8')).files ?? {};
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

/**
 * Новий запис зі звіту Stryker: сума `duration` мутантів файла і його розмір на час прогону.
 * Файл, якого у звіті немає (частина не дала звіту), лишає старий запис.
 */
function writeRecord(reportPath, outPath) {
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const files = { ...readRecord() };
  let missing = 0;
  for (const [name, file] of Object.entries(report.files)) {
    const key = name.replace(/^.*?(src\/core\/)/, '$1');
    let ms = 0;
    let mutants = 0;
    for (const m of file.mutants) {
      if (typeof m.duration !== 'number') continue;
      ms += m.duration;
      mutants += 1;
    }
    if (mutants === 0) {
      missing += 1;
      continue;
    }
    files[key] = { ms: Math.round(ms), mutants, bytes: Buffer.byteLength(file.source) };
  }
  const sorted = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((k) => [k, files[k]])
  );
  writeFileSync(outPath, `${JSON.stringify({ files: sorted }, null, 2)}\n`);
  console.log(`Запис ціни: файлів ${Object.keys(sorted).length}, у звіті без тривалостей ${missing} → ${outPath}`);
}

const args = process.argv.slice(2);
if (args[0] === '--record' && args.length === 3) {
  writeRecord(args[1], args[2]);
} else if (args[0] === '--plan' && args.length === 2 && Number.isInteger(Number(args[1])) && Number(args[1]) >= 1) {
  const shards = plan(Number(args[1]), readRecord());
  const sum = shards.reduce((acc, s) => acc + s.cost, 0);
  shards.forEach((s, i) => console.log(`Частина ${i + 1}: ${((s.cost / sum) * 100).toFixed(1)} % ціни, шматків ${s.units.length}`));
} else {
  const [total, index] = args.map(Number);
  if (args.length !== 2 || !Number.isInteger(total) || !Number.isInteger(index) || total < 1 || index < 1 || index > total) {
    console.error(
      'Запуск: node scripts/mutation-shard.mjs <усього частин> <номер частини, з 1>\n' +
        '       node scripts/mutation-shard.mjs --plan <усього частин>\n' +
        '       node scripts/mutation-shard.mjs --record <mutation.json> <файл запису>'
    );
    process.exit(2);
  }
  const mine = plan(total, readRecord())[index - 1].units;
  if (mine.length === 0) {
    console.error(`Частина ${index} з ${total} порожня`);
    process.exit(1);
  }
  console.log(mine.join(','));
}
