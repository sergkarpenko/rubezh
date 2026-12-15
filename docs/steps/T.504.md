# Т.504 (п53.3): `no-unnecessary-condition` — зайві умови в `src`

- Фаза: 53
- Мета: правило `@typescript-eslint/no-unnecessary-condition` помилкою в блоці лінту з типами (`src` без тестів); розібрати 216 знахідок — мертві гілки прибрати, потрібні перевірки пояснити. Гру для гравця не змінено.
- Зроблено: більшість знахідок — не мертві гілки, а неправдиві типи: без `noUncheckedIndexedAccess` (`tsconfig.json` не чіпаємо) `rec[id]` і `xs[i]` мають тип `T`, хоча запису може не бути. Доступ, якого може не бути, — через функції з типом `T | undefined`: `src/core/lookup.ts` (`entryOf`, `itemAt`), `careerOf`, `hospitalTicks` (`squad.ts`), `equipmentOf` (`workshop.ts`; приватну стару перейменовано на `equipmentOrEmpty`), `.at(0)` / `.at(-1)`; приведення даних з диска — з `| null`; присвоєння в колбеку, якого tsc не бачить, — циклом (`ai-bot`), масивом (`scenarios`), обчисленням до колбеку (`base-view`). Мертве прибрано: `sel?.` у `battle.ts`, `?? ''` у `tab-icons.ts`, `def?.` в `itemUnlocked`, другий `?.` у `validArmor`, приведення `best as Vec2[]`. `parseSave` — блок-виняток (33 знахідки, недовірений JSON приведено до `SaveData`; знімає п53.8). Точкових винятків із причиною — 18: старий Safari без `MediaQueryList.addEventListener`, jsdom без `scrollIntoView`/`measureText`, стан, змінений викликом (`launchAssault`, прогін, `render()` вікна спорядження), тексти під чинне значення сталих, явна остання кнопка. `npm run lint` ≈ 11 → 15 с.
- Рішення власника: «схвалюю фазу» (ADR-0294) — без картки.
- PR: див. опис; тег `iter-T.504`.

## Уроки

- Т.504: анотація `const x: T | undefined = rec[k]` не допомагає — tsc звужує оголошений union до типу ініціалізатора, і лінт далі бачить `T`. Чесний тип дає лише функція з типом повернення `T | undefined` або `.at()` (→ `common.md`).
- Т.504: `.at(i)` замість `xs[i]` — лише для невід'ємного індексу: `.at(-1)` загортає на останній елемент, тож для індексу, що може стати −1 чи вийти за межі, — `itemAt` (→ `common.md`).
- Т.504: заміна `(ev.target as Element | null)?.closest?.()` на `instanceof Element` безпечна, а `changedTouches[0]` → `.item(0)` — ні: тести шлють `changedTouches` звичайним масивом без `item`.
