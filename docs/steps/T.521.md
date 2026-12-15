# Т.521 (п54.1): таблиця призначення тестів і злиття бота й ШІ

- Фаза: 54
- Мета: скласти таблицю «файл тесту з номером → тест модуля чи тема» для всіх 51 файла і злити 8 файлів бота й ШІ в `ai.test.ts` та `ai-bot.test.ts` (ADR-0299).
- Рішення власника: «схвалюю фазу» (план Фази 54, PR #930); клас `auto`, мерж після зелених чеків і чистого аудиту.
- PR: #931, клас `auto` (лише тести й документи), мітка `size-deviation`; тег `iter-T.521`.
- Аудит: субагент Opus (автор — Sonnet) — 0 / 3 середні / 5 низьких; виправлено: підсумок таблиці, номер PR, модель, формулювання лічби, коментарі, посилання у weapons; не виправлено: дублі допоміжних функцій у `ai-bot.test.ts` (відхилення від плану, лишено за розміром — окремий хвіст), скрипт-вимір (лічба — vitest json).
- Міра: 169 тестів у 10 файлах (`ai`, `ai-bot` і 8 зливаних) до і після; код гри не змінено. Файл тесту модуля `ai-bot` = 7 колишніх файлів у власних `describe` (їхні допоміжні функції лишились у межах свого `describe`, спільні не зводились — це п. «звести дублі» плану, перенесене на техблок п54.4 за потреби); `ai.test.ts` = `ai-t450`.

## Таблиця призначення (для п54.2 і п54.3)

Кількість `it` — за лічбою `grep` по `it(` (орієнтир; з розгорнутими `each` точніше дає vitest json до і після). «Тема» — модуля без `.ts` немає, ім'я файла — тема за ADR-0299 п. 1 без номера.

### Зроблено в цьому кроці (п54.1)

| Було | Стало | Тестів |
| --- | --- | --- |
| `ai-t450` | `ai.test.ts` | 25 |
| `ai-bot-p37-2` | `ai-bot.test.ts` | 10 |
| `ai-bot-t451` | `ai-bot.test.ts` | 34 |
| `bot-chain-t319`, `bot-p29-11`, `bot-p32-4`, `bot-p37-3`, `bot-p37-4` | `ai-bot.test.ts` (усі імпортують `./ai-bot`; `bot.ts` немає) | 3 + 12 + 5 + 14 + 11 |

### п54.2 — ядро (`src/core/`)

| Було | Стане | Тестів |
| --- | --- | --- |
| `betrayal-p36-7`, `betrayal-t450` | `betrayal.test.ts` (модуль) | 8 + 25 |
| `beyond-t450` | `beyond.test.ts` (модуль, тесту ще немає) | 7 |
| `bosses-p29-5` | `bosses.test.ts` (тема: боси, модуля немає) | 23 |
| `canvas-palette-t451` | `canvas-palette.test.ts` (модуль) | 3 |
| `career-t451` | `career.test.ts` (модуль) | 11 |
| `courier-p51-2`, `courier-p51-5` | `courier.test.ts` (тема: «Кур'єр», логіка в `objective`) | 15 + 4 |
| `district-map-t451` | `district-map.test.ts` (модуль) | 13 |
| `enemies-p29-3`, `enemies-p29` | `enemies.test.ts` (модуль) | 25 + 22 |
| `incidents-p29-4` | `incidents.test.ts` (модуль) | 23 |
| `reinforce-t319` | `reinforce.test.ts` (тема: підкріплення, імпортує лише `combat`) | 5 |
| `render-core.t430` | `render-core.test.ts` (модуль) | 12 |
| `ritual-rush-t493` | `ritual-rush.test.ts` (тема: «Спішний обряд», у `betrayal`/`ai-bot`) | 3 |
| `sabotage-p33-4` | `sabotage.test.ts` (тема: «Диверсія», логіка в `objective`) | 12 |
| `siege-p40-3`, `siege-t451` | `siege.test.ts` (модуль) | 6 + 26 |
| `tactics-p29-9` | `tactics.test.ts` (тема: тактики загону) | 27 |
| `weapons-p29-8` | `weapons.test.ts` (модуль) | 21 |

### п54.3 — інтерфейс і рендер

| Було | Стане | Тестів |
| --- | --- | --- |
| `ui/ambient-lights-t421` | `ui/ambient.test.ts` (імпортує `ambient`) | 8 |
| `ui/audio-p27` | `ui/audio.test.ts` (модуль) | 14 |
| `ui/betrayal-p36-7` | `ui/operations-panel.test.ts` («Операції» — «Обряд»; імпортує також `story-card`, `journal`) | 7 |
| `ui/siege-p40-3` | `ui/operations-panel.test.ts` («Операції» — «Штурм району») | 11 |
| `ui/courier-p51-3` | `ui/incidents-panel.test.ts` (імпортує `incidents-panel`, `enemy-menu`, `battle`) | 5 |
| `ui/gear-p29-10` | `ui/toolbar.test.ts` (плитка важкої зброї) | 8 |
| `ui/ng-texts-p33-6` | `ui/journal.test.ts` (загроза НГ+ у журналі й бою) | 4 |
| `ui/ritual-p36-7` | `ui/toolbar.test.ts` (бій «Обряду»; імпортує `toolbar`, `input`, `grid`) | 3 |
| `ui/sabotage-p33-5` | `ui/operations-panel.test.ts` або `ui/journal.test.ts` — уточнить п54.3 за змістом (імпортує `toolbar`, `journal`, `input`) | 7 |
| `render.p29-4`, `p29-5`, `p29-6`, `p31-5`, `p39-5` | `render.sprites.test.ts` / `render.kinds.test.ts` (фігури й кадри місій і босів: генератор, рамка боса, бюсти, якір, турель) | 3 + 10 + 6 + 6 + 4 |
| `render.p29-10`, `p31-6`, `p43-4`, `p34-3`, `p38-2` | `render.frames.test.ts` (кадри подій і ефектів; Аватар; сцени) | 8 + 11 + 15 + 2 + 4 |
| `render.p30-9` | `render.geo-icons.test.ts` або нова тема `render.beyond.test.ts` («той бік»: тайли, «Хвиля Голосу») | 11 |
| `render.p31-2`, `render.p38-3` | `render.palette.test.ts` (нова тема: палітра канви й знаки за темою) | 8 + 7 |
| `readme-p29` | `readme.test.ts` (тема: числа в README; модуля немає) | 20 |

Підсумок: 8 файлів злито (п54.1), 43 лишаються — 20 ядро (п54.2), 23 інтерфейс і рендер (п54.3). Остаточне ім'я теми render-файлів п54.3 підтверджує за змістом: таблиця — призначення, а не вирок.

## Уроки

- Злиття файлів тестів з різними допоміжними функціями — у власному `describe` на колишній файл: імена не стикаються, а лінт `local/no-shadow-fn` ловить затінення зовнішніх функцій (`open` у `ai-bot.test.ts`): перейменувати локальне.
- Звірка «до/після» — `npx vitest run <файли> --reporter=json --outputFile=…`, `numTotalTests`.
