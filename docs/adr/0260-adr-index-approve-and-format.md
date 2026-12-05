# 0260. Реєстр ADR `docs/adr-index.md`: клас `approve`, гейт формату й рівень `tools`

- Статус: accepted (мерж PR власником = «схвалюю» — конвенція ADR-0052)
- Дата: 2026-12-05
- Доповнює: ADR-0094 (клас PR — `scripts/pr-class.sh`), ADR-0130 і ADR-0133 (`format:check` і lint-staged для кореневих `.md`), ADR-0146 (рівень зміни — `scripts/ci-scope.sh`), ADR-0109 (маска `format:check` = маска lint-staged), ADR-0012 (зміна `package.json` — з ADR і авторизацією власника)
- Автор: Claude Code (Т.323, issues #667 і #668 — знахідки аудиту PR #666; умовне «схвалюю» власника 05.12.2026 кнопкою на старті потоку, ADR-0259)

## Контекст

- Т.322 переніс таблицю реєстру ADR з `AGENTS.md` у `docs/adr-index.md`. Доти правка реєстру була правкою `AGENTS.md`: клас `approve`, рівень `tools`, `format:check` і lint-staged (ADR-0130).
- Після переносу файл підпав під загальні правила `docs/**`: `pr-class.sh` дає `auto`, `ci-scope.sh` — рівень `docs` (у CI без `format:check`), а `.prettierignore` з рядком `docs/` ховає його від Prettier навіть за явного шляху: `npx prettier --check docs/adr-index.md` з навмисною поломкою — код 0.
- Таблиця реєстру широка; ADR-0130 додав `AGENTS.md` у гейт саме через зсув її рядків.

## Рішення

1. `scripts/pr-class.sh`: `docs/adr-index.md` — `approve` з причиною «реєстр ADR», як `docs/adr/**`; випадок самоперевірки.
2. `scripts/ci-scope.sh`: `docs/adr-index.md` — рівень `tools` (лінт, формат і `tsc` скриптів, без тестів гри), як кореневі `.md`; випадок самоперевірки.
3. `.prettierignore`: `docs/` → `docs/*` і `!docs/adr-index.md`. Виняток через `!` не діє, коли виключено саму теку (`docs/`), тому маска дітей. Інші файли `docs/` лишаються поза Prettier (`npx prettier --file-info`: `docs/workflow.md`, `docs/adr/*.md`, `docs/prototypes/README.md` — `ignored: true`).
4. `package.json`, лише скрипти й lint-staged (залежності без змін): `format` і `format:check` охоплюють `docs/adr-index.md`; lint-staged — ключ `docs/adr-index.md`: `prettier --write` (маска з `/` — без `matchBase`, ADR-0133).

## Наслідки

- Перевірка Т.323: зайві пробіли в рядку таблиці — `npm run format:check` код 1 з `docs/adr-index.md` у переліку; той самий файл у індексі — `npx lint-staged` повертає його байт у байт до відформатованого; без поломки — `format:check` код 0. Самоперевірки: `ci-scope.sh` 45 випадків, `pr-class.sh` 66.
- PR, що лише додає рядок у реєстр, — клас `approve` і рівень `tools`: легкою зміною (ADR-0146) не буває. Новий ADR і так `approve`, тож для кроків з ADR нічого не змінюється.
- Відхилено: прибрати `docs/` з `.prettierignore` повністю — Prettier почав би форматувати архіви, звіти й `workflow.md`, ширше за задачу; окремий `.prettierignore` чи `--ignore-path` для одного файла — другий список винятків замість одного рядка; перенести реєстр у корінь — змінює рішення Т.322 про місце файла.
