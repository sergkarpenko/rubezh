// ESLint 9+ flat config — П10, ADR-0015
// Суворі типи: жодних any (AGENTS.md)
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import localRules from './scripts/eslint-no-shadow-fn.mjs';

export default tseslint.config(
  { ignores: ['dist/', 'docs/prototypes/', 'node_modules/'] },
  ...tseslint.configs.recommended,
  prettier,
  {
    // Т.431 (п43.6, урок Т.420): локальне ім'я не затінює функцію зовнішньої області — tsc такого не ловить.
    files: ['src/**/*.ts', 'scripts/**/*.{ts,mjs}', 'e2e/**/*.ts'],
    plugins: { local: localRules },
    rules: { 'local/no-shadow-fn': 'error' },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error', // AGENTS.md: суворі типи
    },
  },
  {
    // Т.503 (п53.2, ADR-0294): лінт з типами для src — вичерпність switch, зайві приведення типів і (Т.504) зайві умови;
    // complexity 40 — нова функція понад поріг є помилкою, наявні 17 — точкові винятки (5 — з кроком, що їх зніме, 12 — виняток ADR-0294).
    // Тип береться з наявного tsconfig.json (projectService), сам tsconfig.json не змінюється.
    // Тести поза блоком: у них 410 зайвих приведень і дві «broken» складністю > 40 (вимір Т.503) — окремим кроком.
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      complexity: ['error', 40],
      // Т.504 (п53.3): зайва умова — помилка. Доступ за id чи індексом, якого може не бути, — через entryOf / itemAt
      // (src/core/lookup.ts), careerOf, hospitalTicks, equipmentOf або .at(); потрібну перевірку, якої типи не бачать
      // (старий Safari, jsdom, зміна стану у виклику), — точковий виняток із причиною.
      '@typescript-eslint/no-unnecessary-condition': 'error',
    },
  },
  {
    // ADR-0079: правила ядра з AGENTS.md — у лінті, а не в увазі агента.
    // Діють і на тести ядра: тести — на фіксованому RNG і фіксованих мітках часу.
    // «Ядро без DOM» (ADR-0002) перевіряє компіляція: tsconfig.core.json без lib.dom.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'ADR-0003: у ядрі випадковість — лише через ін’єктований RNG (mulberry32), не Math.random().',
        },
        {
          object: 'Date',
          property: 'now',
          message: 'ADR-0003: ядро не читає годинник — час приходить аргументом (той самий сід + дії = той самий результат).',
        },
        {
          object: 'performance',
          property: 'now',
          message: 'ADR-0003: ядро не читає годинник — час приходить аргументом.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'ADR-0003: new Date() без аргументів читає годинник — у ядрі заборонено; мітку часу передає шар відображення.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../*'],
              message: 'ADR-0002/0038: ядро не імпортує нічого поза src/core (шар відображення залежить від ядра, не навпаки).',
            },
          ],
        },
      ],
    },
  }
);
