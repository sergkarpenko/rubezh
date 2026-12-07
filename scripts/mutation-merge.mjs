#!/usr/bin/env node
// scripts/mutation-merge.mjs — один звіт із частин мутаційного прогону (ADR-0271).
// Зливає mutation.json частин (файли не перетинаються — scripts/mutation-shard.mjs) у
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
for (const report of reports) {
  for (const [file, value] of Object.entries(report.files)) {
    if (file in merged.files) {
      console.error(`Файл ${file} — у двох частинах: розбиття зламане`);
      process.exit(1);
    }
    merged.files[file] = value;
  }
  // Тести однакові в усіх частинах; беремо об'єднання, щоб посилання мутантів на тести знаходились
  Object.assign(merged.testFiles, report.testFiles ?? {});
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
