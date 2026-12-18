#!/usr/bin/env node
// scripts/mutation-shard.mjs — частина мутаційного прогону (ADR-0271, ADR-0317).
// Ділить файли `mutate` зі stryker.config.mjs на N частин і друкує шматки частини K через
// кому — для `npx stryker run --mutate "$(node scripts/mutation-shard.mjs N K)"`.
// Ціна мутанта дуже нерівна між файлами й рядками (пробний прогін 50255141895, 18.12.2026:
// мутант mission.ts — ≈ 6 с чистого часу без доплат, workshop.ts — ≈ 2,3 с; 28 мутантів з помилкою
// виконання одного шматка combat.ts дали частині 70 хв проти 20–43 у решти), тож частини
// рівняються не за байтами, а за записом `scripts/mutation-cost.json`: ціна мутантів кожного
// файла за кошиками по BUCKET_LINES рядків (поле `duration` звіту Stryker і доплата за
// тайм-аут і помилку) і розмір файла на час запису. Файл без запису (новий) важить як медіана
// мс на байт записаних. Файл ріжеться на шматки рядків (`файл:від-до`) з ціллю не більше
// CHUNK_BYTES і частки CHUNK_SHARE від ціни частини — дорогі місця розходяться по частинах
// (шматок між двома оголошеннями може вийти дорожчим за ціль).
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

/** Рядків у кошику запису: ціна в межах кошика вважається рівною на рядок. */
const BUCKET_LINES = 50;

/**
 * Доплата за мутанта з тайм-аутом і з помилкою виконання, мс чистого часу: їх тривалість
 * у звіті не містить очікування тайм-ауту й перезапусків процесу. Підбір за 10 частинами
 * пробного прогону 50255141895; за 20 частинами прогонів 50255141895 і 50266660348 стіна
 * частини ≈ 0,2 × ціна (у хвилинах; другий прогін — 0,22), похибка частини — до ± 20 хв (середня — 8 хв).
 */
const TIMEOUT_MS = 40_000;
const ERROR_MS = 340_000;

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

/**
 * Ціна кожного рядка файла, мс. Із запису: кошик запису лягає порівну на свої рядки; якщо число
 * рядків файла змінилось, кошики лягають на теперішні рядки пропорційно, а ціна масштабується
 * на зміну розміру. Без запису — байти рядка × медіана мс на байт записаних.
 */
function lineCosts(text, rec, medianPerByte) {
  const lines = text.split('\n');
  const bytes = lines.map((l) => Buffer.byteLength(l) + 1);
  if (!rec) return { lines, bytes, costs: bytes.map((b) => b * medianPerByte) };
  const n = lines.length;
  const nb = rec.buckets.length;
  const bucketOf =
    rec.lines === n
      ? (i) => Math.min(nb - 1, Math.floor(i / BUCKET_LINES))
      : (i) => Math.min(nb - 1, Math.floor((i * rec.lines) / n / BUCKET_LINES));
  const perBucket = new Array(nb).fill(0);
  for (let i = 0; i < n; i++) perBucket[bucketOf(i)] += 1;
  const scale = bytes.reduce((a, b) => a + b, 0) / rec.bytes;
  const costs = lines.map((_, i) => (rec.buckets[bucketOf(i)] / perBucket[bucketOf(i)]) * scale);
  return { lines, bytes, costs };
}

/**
 * Шматки файла: { unit: 'файл' чи 'файл:від-до', cost } (рядки з 1, межі включно). Шматок
 * закривається перед оголошенням верхнього рівня, коли набрав свою частку байтів чи ціни.
 */
function chunksOf(file, { lines, bytes, costs }, chunkCost) {
  const size = bytes.reduce((a, b) => a + b, 0);
  const cost = costs.reduce((a, b) => a + b, 0);
  const parts = Math.max(Math.ceil(size / CHUNK_BYTES), Math.ceil(cost / chunkCost));
  if (parts <= 1) return [{ unit: file, cost }];
  const chunks = [];
  let start = 1;
  let b = 0;
  let c = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    if (line > start && (b >= size / parts || c >= cost / parts) && TOP_LEVEL.test(lines[i])) {
      chunks.push({ unit: `${file}:${start}-${line - 1}`, cost: c });
      start = line;
      b = 0;
      c = 0;
    }
    b += bytes[i];
    c += costs[i];
  }
  chunks.push({ unit: `${file}:${start}-${lines.length}`, cost: c });
  return chunks;
}

/** Розбиття на частини: [{ cost, units: [шматок] }]; cost — оцінка, мс. */
function plan(total, record) {
  const files = mutatedFiles();
  const known = files
    .filter((f) => record[f])
    .map((f) => record[f].cost / record[f].bytes)
    .sort((a, b) => a - b);
  const medianPerByte = known.length === 0 ? 1 : known[Math.floor(known.length / 2)];
  const perFile = files.map((f) => [f, lineCosts(readFileSync(f, 'utf8'), record[f], medianPerByte)]);
  const sum = perFile.reduce((acc, [, l]) => acc + l.costs.reduce((a, b) => a + b, 0), 0);
  const chunkCost = (sum / total) * CHUNK_SHARE;
  const units = perFile.flatMap(([f, l]) => chunksOf(f, l, chunkCost)).sort((a, b) => b.cost - a.cost || a.unit.localeCompare(b.unit));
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

/**
 * Запис із файла: { файл: { cost, mutants, bytes, lines, buckets: [мс] } } (у файлі кошики —
 * рядком чисел через пробіл, щоб запис лишався коротким). Немає файла — порожній (усі файли
 * важать однаково за байт); зіпсований рядок запису — як файл без запису.
 */
function readRecord() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(COST_FILE, 'utf8')).files ?? {};
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
  const out = {};
  for (const [file, rec] of Object.entries(raw)) {
    const buckets = typeof rec?.buckets === 'string' ? rec.buckets.split(' ').map(Number) : [];
    const ok = rec?.bytes > 0 && Number.isInteger(rec.lines) && buckets.length > 0 && buckets.every((b) => Number.isFinite(b) && b >= 0);
    const cost = buckets.reduce((a, b) => a + b, 0);
    if (ok && cost > 0) out[file] = { ...rec, cost, buckets };
    else console.error(`Запис ціни ${file} зіпсовано — файл важить як новий`);
  }
  return out;
}

/** Ціна мутанта, мс: `duration` звіту і доплата за тайм-аут чи помилку виконання. */
function mutantCost(m) {
  const base = typeof m.duration === 'number' ? m.duration : 0;
  if (m.status === 'Timeout') return base + TIMEOUT_MS;
  if (m.status === 'RuntimeError') return base + ERROR_MS;
  return base;
}

/**
 * Новий запис зі звіту Stryker повного прогону всіх частин: ціна мутантів файла за кошиками
 * рядків, їх число, розмір і число рядків файла на час прогону. Файл, якого у звіті немає чи
 * в якого ціна 0, лишає старий запис; файли поза `mutate` із запису прибираються.
 */
function writeRecord(reportPath, outPath) {
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  if (!report.files) throw new Error(`${reportPath}: у звіті немає поля files`);
  const mutated = new Set(mutatedFiles());
  const old = readRecord();
  const files = Object.fromEntries(Object.entries(old).filter(([f]) => mutated.has(f)));
  for (const [name, file] of Object.entries(report.files)) {
    const key = name.replace(/^.*?(src\/core\/)/, '$1');
    if (!mutated.has(key)) continue;
    const lines = file.source.split('\n').length;
    const buckets = new Array(Math.ceil(lines / BUCKET_LINES)).fill(0);
    for (const m of file.mutants) {
      const b = Math.min(buckets.length - 1, Math.floor((m.location.start.line - 1) / BUCKET_LINES));
      buckets[b] += mutantCost(m);
    }
    const cost = buckets.reduce((a, b) => a + b, 0);
    if (cost === 0) continue;
    files[key] = { cost, mutants: file.mutants.length, bytes: Buffer.byteLength(file.source), lines, buckets };
  }
  const sorted = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((k) => {
        const r = files[k];
        const buckets = r.buckets.map(Math.round);
        const cost = buckets.reduce((a, b) => a + b, 0);
        return [k, { cost, mutants: r.mutants, bytes: r.bytes, lines: r.lines, buckets: buckets.join(' ') }];
      })
  );
  writeFileSync(outPath, `${JSON.stringify({ files: sorted }, null, 2)}\n`);
  console.log(`Запис ціни: файлів ${Object.keys(sorted).length} → ${outPath}`);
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
