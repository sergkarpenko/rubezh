#!/usr/bin/env node
// scripts/mutation-merge.mjs — один звіт із частин мутаційного прогону (ADR-0271).
// Зливає mutation.json частин (файл, порізаний на шматки, — з кількох частин) у
// <тека>/mutation.json і <тека>/index.html — той самий вигляд, що дає HTML-звіт Stryker.
// Запуск: node scripts/mutation-merge.mjs <тека звіту> <mutation.json частини>...
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [outDir, ...inputs] = process.argv.slice(2);
if (!outDir || inputs.length === 0) {
  console.error('Запуск: node scripts/mutation-merge.mjs <тека звіту> <mutation.json частини>...');
  process.exit(2);
}

const reports = inputs.map((path) => JSON.parse(readFileSync(path, 'utf8')));
const merged = { ...reports[0], files: {}, testFiles: {} };

// Номери мутантів і тестів Stryker дає в межах одного прогону, тож у частинах вони
// повторюються. Тест — той самий за файлом і назвою: йому один номер на весь звіт;
// мутант — номер частини й свій номер.
const testIds = new Map();
reports.forEach((report, part) => {
  const local = new Map();
  for (const [file, { tests, ...rest }] of Object.entries(report.testFiles ?? {})) {
    const target = (merged.testFiles[file] ??= { ...rest, tests: [] });
    for (const test of tests) {
      // Рядок — на випадок двох тестів з однаковою назвою в одному файлі
      const key = `${file}\u0000${test.name}\u0000${test.location?.start.line ?? ''}`;
      if (!testIds.has(key)) {
        testIds.set(key, String(testIds.size));
        target.tests.push({ ...test, id: testIds.get(key) });
      }
      local.set(test.id, testIds.get(key));
    }
  }
  // Номер без тесту в цій частині відкидаємо: лишений, він міг би збігтися з чужим
  const remap = (ids) => ids?.map((id) => local.get(id)).filter((id) => id !== undefined);
  for (const [file, { mutants, ...rest }] of Object.entries(report.files)) {
    // Файл, порізаний на шматки рядків (scripts/mutation-shard.mjs), — у кількох частинах
    const target = (merged.files[file] ??= { ...rest, mutants: [] });
    if (target.source !== rest.source) {
      console.error(`Файл ${file}: різний сирець у частинах — прогін не з одного коміту`);
      process.exit(1);
    }
    for (const mutant of mutants) {
      target.mutants.push({
        ...mutant,
        id: `${part + 1}-${mutant.id}`,
        coveredBy: remap(mutant.coveredBy),
        killedBy: remap(mutant.killedBy),
      });
    }
  }
});

// Шматки файла не перетинаються: той самий мутант (місце й заміна) у двох частинах —
// розбиття зламане, бал вийшов би завищеним
for (const [file, { mutants }] of Object.entries(merged.files)) {
  const seen = new Set();
  for (const { mutatorName, replacement, location } of mutants) {
    const key = JSON.stringify([mutatorName, replacement, location]);
    if (seen.has(key)) {
      console.error(`Файл ${file}: мутант ${mutatorName} у ${location.start.line}:${location.start.column} — у двох частинах`);
      process.exit(1);
    }
    seen.add(key);
  }
}

// Конфіг у звіті — з першої частини; `mutate` — файли всіх частин
if (merged.config) merged.config = { ...merged.config, mutate: Object.keys(merged.files).sort() };

mkdirSync(outDir, { recursive: true });
const json = JSON.stringify(merged);
writeFileSync(join(outDir, 'mutation.json'), json);

const require = createRequire(import.meta.url);
const elements = readFileSync(require.resolve('mutation-testing-elements/dist/mutation-test-elements.js'), 'utf8');
// Рядки звіту з </script> чи <!-- розірвали б тег — розбиваємо «<» так само, як Stryker
const safeJson = json.replace(/</g, '<"+"');
writeFileSync(
  join(outDir, 'index.html'),
  `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Мутаційний прогін ядра</title>
<script>
${elements}
</script>
</head>
<body>
<mutation-test-report-app titlePostfix="Stryker"></mutation-test-report-app>
<script>
const app = document.querySelector('mutation-test-report-app');
app.report = ${safeJson};
function updateTheme() {
  document.body.style.backgroundColor = app.themeBackgroundColor;
}
app.addEventListener('theme-changed', updateTheme);
updateTheme();
</script>
</body>
</html>
`
);
console.error(`Звіт: ${Object.keys(merged.files).length} файлів з ${reports.length} частин — ${outDir}`);
