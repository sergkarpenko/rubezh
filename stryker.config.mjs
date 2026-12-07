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
