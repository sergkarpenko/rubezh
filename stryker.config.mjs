// stryker.config.mjs — мутаційне тестування ядра (ADR-0083): `npm run test:mutation`.
// Мутуються правила гри в src/core; вбивають мутантів тести без DOM
// (vitest.stryker.config.ts). Звіт — dist/mutation/index.html.
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  vitest: { configFile: 'vitest.stryker.config.ts' },
  mutate: [
    'src/core/**/*.ts',
    '!src/core/**/*.test.ts',
    // Оркестратор симуляцій балансу: у гру не входить, перевіряється лише повними
    // партіями, яких у мутаційному прогоні немає (vitest.stryker.config.ts).
    '!src/core/party-bot.ts',
    // Обв'язка симуляції перехоплень лише для тестів (у грі interceptBotStep не
    // викликається) і збірка сценаріїв віх через simulateParty: їх перевіряють лише
    // масові симуляції, яких у прогоні немає (ADR-0271).
    '!src/core/intercept-bot.ts',
    '!src/core/scenarios.ts',
    // Матриці пікселів і палітра без логіки: мутант тут — зіпсований піксель.
    '!src/core/sprites.ts',
  ],
  coverageAnalysis: 'perTest',
  // Початковий прогін тестів з інструментованим кодом: типових 5 хв не вистачило 07.12.2026
  // (ADR-0271); без повних партій він іде ≈ 1–2 хв, запас — на повільний раннер.
  dryRunTimeoutMinutes: 20,
  // Стеля купи V8 для процесів тест-раннера (Т.459, Issue #847). Типова стеля Node на
  // машині з 16 ГБ — ≈ 8 ГБ на кожен ізолят, а процес тест-раннера має два: свій і потік
  // vitest. Мутант, що зациклює накопичення (напр. масив у циклі), роздував процес до
  // 8+ ГБ, пам'ять раннера CI скінчувалась, і джоба частини 8 падала із «shutdown signal»
  // на ≈ 98 %. Зі стелею такий процес падає сам на ≈ 1,5 ГБ купи, Stryker робить ще одну спробу
  // і після другого краху позначає мутанта помилкою виконання (у бал не входить). Звичайний
  // процес тест-раннера в локальному прогоні частини 8 — ≤ 1,1 ГБ пам'яті.
  testRunnerNodeArgs: ['--max-old-space-size=1536'],
  // Пісочниця — поза репозиторієм: vitest 5 виключає лише node_modules і .git,
  // тож копії тестів у теці проєкту потрапили б у звичайний `npm test`.
  tempDirName: join(tmpdir(), 'rubezh-stryker'),
  cleanTempDir: 'always',
  ignorePatterns: ['dist', 'docs', 'e2e', '.husky', '.github'],
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'dist/mutation/index.html' },
  jsonReporter: { fileName: 'dist/mutation/mutation.json' },
  clearTextReporter: { reportTests: false, reportMutants: false, reportScoreTable: true },
  thresholds: { high: 90, low: 75, break: null },
};
