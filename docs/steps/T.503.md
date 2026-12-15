# Т.503 (п53.2): лінт з типами — вичерпність `switch`, зайві приведення, `complexity` 40

- Фаза: 53
- Мета: правила ESLint з типами в `src` (без тестів) — `switch-exhaustiveness-check`, `no-unnecessary-type-assertion`, `complexity` 40; виправити знахідки. Гру для гравця не змінено.
- Зроблено: блок `eslint.config.js` з `parserOptions.projectService` (наявний `tsconfig.json` не змінено); 7 `switch` вичерпні без `default` (звуки — групи `SOUND_GROUP` і функція рецепта на групу; протоколи, бонус місця приміщення бота, журнал міста — явні гілки); 35 приведень і `!` прибрано (`--fix`, три непотрібні імпорти типів — слідом); 17 функцій понад 40 — `eslint-disable-next-line complexity` з кроком, що зніме (`parseSave` — п53.8, `drawBattle`, `clickCell`, `drawAnimFrame` — п53.11, `drawNightTerrain` — п53.12), решта — виняток ADR-0294. `npm run lint` 7,9 → 11,1 с.
- Рішення власника: «схвалюю фазу» (ADR-0294) — без картки.
- PR: див. опис; тег `iter-T.503`.

## Уроки

- Т.503: `switch-exhaustiveness-check` типово (без `considerDefaultExhaustiveForUnions`) скаржиться й на `switch` з `default`, тож ланцюжок «частина гілок + `default` → наступна функція» (звуки) треба ділити типом: група — значення переліку, тип групи виводиться з нього, кожен `switch` — повний (→ `common.md`).
- Т.503: тести поза блоком лінту з типами — у них 410 зайвих приведень і дві функції `broken` складністю 151 і 190; разом з ними PR вийшов би за ліміт `pr-size` (→ `steps.md`).
- Т.503: аудит Opus — 0 / 0 / 4; виправлено 2 (неточні формулювання), 2 — до відома: `drawNightTerrain` знімає п53.12 лише якщо поділ торкнеться самої функції (дописати в план п53.12); `projectService` бере для ядра `tsconfig.json` з DOM — на ці правила не впливає, DOM у ядрі ловить `tsc -p tsconfig.core.json`.
