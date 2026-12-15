#!/usr/bin/env node
// scripts/mutation-scope.mjs — лишає у звіті частини мутаційного прогону лише її мутантів
// (ADR-0296). У режимі incremental Stryker переносить у свій звіт і мутантів зі звіту
// попереднього прогону, що лежать поза `--mutate` частини («щоб не загубились»), тож без
// цього кожна частина несла б увесь звіт і `mutation-merge.mjs` бачив би мутанта двічі.
// Межі ті самі, що в Stryker: шматок `файл:від-до` бере мутанта, що весь у рядках від..до.
// Запуск: node scripts/mutation-scope.mjs <mutation.json частини> <шматки через кому>
import { readFileSync, writeFileSync } from 'node:fs';

const [reportPath, unitsArg] = process.argv.slice(2);
if (!reportPath || !unitsArg) {
  console.error('Запуск: node scripts/mutation-scope.mjs <mutation.json частини> <шматки через кому>');
  process.exit(2);
}

/** Файл → діапазони рядків частини (null — файл увесь). */
const ranges = new Map();
for (const unit of unitsArg.split(',')) {
  const match = /^(.*):(\d+)-(\d+)$/.exec(unit);
  const file = match ? match[1] : unit;
  const list = ranges.get(file) ?? [];
  list.push(match ? { from: Number(match[2]), to: Number(match[3]) } : null);
  ranges.set(file, list);
}

const inScope = (file, { start, end }) =>
  (ranges.get(file) ?? []).some((range) => range === null || (start.line >= range.from && end.line <= range.to));

const report = JSON.parse(readFileSync(reportPath, 'utf8'));
let kept = 0;
let dropped = 0;
for (const [file, result] of Object.entries(report.files)) {
  const mine = result.mutants.filter((mutant) => inScope(file, mutant.location));
  dropped += result.mutants.length - mine.length;
  kept += mine.length;
  if (mine.length === 0) delete report.files[file];
  else result.mutants = mine;
}
writeFileSync(reportPath, JSON.stringify(report));
console.error(`Мутантів частини: ${kept}; поза частиною прибрано: ${dropped}`);
