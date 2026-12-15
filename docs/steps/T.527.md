# Т.527 (п55.2): основа перекладу і перші екрани

- Фаза: 55
- Мета: модуль перекладу без бібліотеки, словники `uk` і `en` з одним типом ключів і перші екрани (стартовий, «Нова партія», «Сценарії» без описів віх, «Меню», підтвердження виходу, «Налаштування», «Збереження»); англійська — лише `?lang=en`, гравцеві перемикача немає до п55.7.
- Рішення власника: ADR-0301 (картка п55.1 «Як радиш · схвалюю»); «схвалюю фазу» — на картці плану Т.525. Нових рішень про гру й тексти крок не потребував: українські рядки ті самі.
- Зроблено: `src/ui/i18n.ts` (`t`, `{параметри}`, `plural` за `Intl.PluralRules`, `initLang(location.search)` до першого рендера, `<html lang>`), `src/ui/i18n/{uk,en}/start.ts` (77 ключів), храповик `src/i18n-ratchet.test.ts`: `main` `d7b3f47` — 3 472 кириличних літерали поза словником `uk` (рядки й шаблони, без позицій типу), після кроку — 3 374; після аудиту храповик рахує й регулярні вирази з кирилицею (розбирають текст гравця) — 3 377. Перелік винятків-ідентифікаторів (ADR-0301 п. 12) — на п55.7: доти вони в загальному числі. Сталі `PRESET_TEXT`, `*_NOTE`, `CONTINUE_FAILED_TEXT`, `SCENARIO_*_TEXT` лишились експортом — тепер це рядки словника `uk` (тести й README читають їх без правок).
- Звірка «українська — байт у байт» (ADR-0301 п. 13): (1) тимчасовий DOM-тест (не закомічено) — `innerHTML` стартового екрана, усіх діалогів, «Налаштувань», «Збереження» (порожні, пошкоджений і записаний слот) і рядки журналу збереження до і після кроку однакові; (2) скрипт `proto/uk-check.mjs` (не закомічено) — кожен рядок `uk` (для рядків з `{параметром}` — кожна частина між параметрами) є в джерелі `origin/main` — таблиця нижче, 77 з 77.
- Розмір збірки: JS 693 138 → 700 497 Б, gzip 219 350 → 221 863 Б (+1,1 % на ≈ 2,6 тис. символів англійської); оцінка повного словника — ≈ +11–12 % gzip, нижче порогу 20 % ADR-0301 п. 8 — обидві мови лишаються в загальній збірці.
- Не перекладено (за планом — далі): назви й описи віх «Сценаріїв» (ядро, п55.5), доба в рядку «Завантажено» (`geoClock` ядра, п55.3), тексти помилок ядра в журналі збереження (п55.3–п55.4), `<title>` і решта `index.html` (п55.7), мова браузера й `localStorage` (перемикач — п55.7).
- PR: #939, клас `approve` (код гри; мерж за «схвалюю фазу»); тег з рядка `Iter-Tag` — `iter-T.527`.
- Розмір: `pr-size` 635 рядків коду (ліміт 500; після аудиту — 716) — мітка `size-deviation` (ADR-0061): модуль, два словники, храповик і перші екрани — одна ділянка, поділ лишив би модуль без споживача.
- Аудит: субагент Opus — 0 високих / 0 середніх / 9 низьких; виправлено 9: храповик рахує регулярні вирази, `Object.hasOwn` у підстановці, `Intl.PluralRules` — по одному на мову, тест назв тем (`THEMES` = словник `uk`), тест заборонених символів у словниках, jsdom-тест перших екранів англійською, чотири англійські рядки («op.», «made moves», «Back to Start Screen», «toned down»), записи про перелік винятків і номер PR.

## Уроки

- Ім'я `t` для функції перекладу зіткнулось з правилом `local/no-shadow-fn` (урок Т.420): кожен файл, що імпортує `t`, має перейменувати локальні `t` (параметри стрілок, змінні циклів) — у п55.3–п55.7 рахувати це в обсяг кроку (п55.2) → `ui.md`.
- Сталі текстів, які імпортують тести й `readme.test.ts`, лишати експортом як посилання на рядок словника `uk` (`START_UK['…']`), а на екрані брати `t()` — тести з українськими очікуваннями не правляться (п55.2) → `ui.md`.
- Храповик бачить лише загальне число: PR може додати новий кириличний літерал і перенести інший — аудит кроків фази дивиться нові кириличні літерали в дифі, а не лише число (п55.2) → `common.md`.
- Звірку «байт у байт» найнадійніше робити знімком `innerHTML` тимчасовим DOM-тестом до і після кроку (`SNAP_OUT=… npx vitest run <файл>`; `git stash` для «до») — він ловить і порядок атрибутів, і пробіли (п55.2) → `common.md`.

## Звірка рядків `uk` з літералами `main` `d7b3f47`

«(частина)» — рядок з `{параметром}` або частина довшого літерала: на `main` є кожна його частина між параметрами.

| Ключ | Рядок | Файл на `main` |
| --- | --- | --- |
| `start.logo` | РУБІЖ | ui/screens.ts |
| `start.tagline` | Остання лінія оборони міста проти Розриву | ui/screens.ts |
| `start.new` | Нова партія | ui/screens.ts, main.ts |
| `start.continue` | Продовжити | ui/screens.ts, ui/save-panel.ts, main.ts |
| `start.continueTitle` | Завантажити останню збережену партію | ui/screens.ts |
| `start.noStorage` | Сховище недоступне — збереження вимкнено | main.ts |
| `start.noSaves` | Немає збережених партій | main.ts |
| `start.settings` | Налаштування | ui/screens.ts, ui/settings.ts, main.ts |
| `start.settingsTitle` | Налаштування гри — зберігаються у браузері | ui/screens.ts (частина) |
| `start.help` | Як грати | ui/screens.ts, main.ts |
| `start.version` | Версія {version} | ui/screens.ts |
| `start.scenarios` | Сценарії | ui/screens.ts, main.ts |
| `start.scenariosTitle` | Готові стани партії для перевірки: бот доводить партію до віхи | ui/screens.ts (частина) |
| `start.continueFailed` | Не вдалося завантажити збереження. Почніть нову гру. | ui/screens.ts |
| `start.scenarioBusy` | Бот веде партію… | ui/screens.ts |
| `start.scenarioFailed` | Сценарій не зібрано — віхи не досягнуто. Повідомте про це в репозиторії. | ui/screens.ts |
| `common.cancel` | Скасувати | ui/screens.ts, main.ts |
| `common.close` | Закрити | ui/screens.ts, ui/settings.ts, ui/save-panel.ts, main.ts |
| `newGame.title` | Нова партія | ui/screens.ts, main.ts |
| `newGame.difficulty` | Складність | ui/screens.ts (частина) |
| `newGame.easy` | Легкий | ui/screens.ts |
| `newGame.normal` | Норма | ui/screens.ts |
| `newGame.hard` | Складний | ui/screens.ts |
| `newGame.easyDesc` | Зондів менше (×0,7), бійці міцніші (HP ×1,2), наука вдвічі дешевша, дотація, премії й найм ×1,2 | ui/screens.ts |
| `newGame.normalDesc` | Базові числа гри | ui/screens.ts |
| `newGame.hardDesc` | Бійці слабші (HP ×0,9), дотація, премії, найм і ціни науки ×0,9 | ui/screens.ts |
| `newGame.chipProbes` | зонди | ui/screens.ts, main.ts |
| `newGame.chipHp` | HP бійців | ui/screens.ts |
| `newGame.chipScience` | ціни науки | ui/screens.ts |
| `newGame.chipEconomy` | дотація, премії й найм | ui/screens.ts |
| `newGame.decimal` | , | ui/screens.ts, ui/settings.ts, ui/save-panel.ts, main.ts, ui/theme.ts |
| `newGame.more` | Додатково | ui/screens.ts |
| `newGame.seed` | Сід | ui/screens.ts (частина) |
| `newGame.random` | Випадковий | ui/screens.ts |
| `newGame.randomTitle` | Випадковий сід партії | ui/screens.ts (частина) |
| `newGame.start` | Стартувати | ui/screens.ts |
| `scenarios.title` | Сценарії для перевірки | ui/screens.ts |
| `scenarios.hint` | Партію з фіксованого сіду до віхи доводить бот; ваші збереження не змінюються. | ui/screens.ts |
| `menu.title` | Меню | ui/screens.ts, ui/save-panel.ts, main.ts |
| `menu.save` | Збереження | ui/screens.ts, ui/settings.ts, ui/save-panel.ts, main.ts |
| `menu.saveTitle` | Зберегти, завантажити або видалити партію | ui/screens.ts (частина) |
| `menu.log` | Журнал | ui/screens.ts, main.ts |
| `menu.exit` | На стартовий екран | ui/screens.ts, main.ts |
| `exit.title` | Незбережені зміни | ui/screens.ts, main.ts |
| `exit.text` | Після останнього збереження були дії. Збереження — лише вручну: незбережений прогрес партії буде втрачено. | ui/screens.ts |
| `exit.yes` | Вийти без збереження | ui/screens.ts |
| `settings.sound` | Звук | ui/settings.ts, main.ts |
| `settings.music` | Музика | ui/settings.ts, main.ts (частина) |
| `settings.ambient` | Анімація | ui/settings.ts, main.ts |
| `settings.theme` | Тема | ui/settings.ts, main.ts |
| `settings.tutorial` | Навчання | ui/settings.ts, main.ts |
| `settings.on` | {name}: увімк | ui/settings.ts, main.ts |
| `settings.off` | {name}: вимк | ui/settings.ts, main.ts |
| `settings.themeNote` | Кольори інтерфейсу, ліній і підсвіток поля бою, назв на мапі. | ui/settings.ts |
| `settings.soundNote` | Синтезовані звукові ефекти. | ui/settings.ts |
| `settings.ambientNote` | Живі ефекти: стартовий екран, свічення стін, радар. | ui/settings.ts |
| `settings.tutorialNote` | Картки-підказки за першими подіями партії. | ui/settings.ts |
| `settings.note` | Зберігається в браузері, поза сейвом. | ui/settings.ts |
| `settings.motionNote` | Увімкнено системне «менше руху»: живі ефекти вимкнено, анімації бою — спокійні. | ui/settings.ts |
| `settings.theme.neon` | Неон + латунь | ui/theme.ts |
| `settings.theme.dawn` | Світанок | ui/theme.ts |
| `settings.theme.brass` | Латунь і пара | ui/theme.ts |
| `save.busy` | Під час бою збереження недоступне | ui/save-panel.ts |
| `save.noStorage` | Сховище недоступне (приватний режим?) — збереження вимкнено. | ui/save-panel.ts |
| `save.broken` | пошкоджений слот | ui/save-panel.ts |
| `save.save` | Зберегти | ui/screens.ts, ui/save-panel.ts |
| `save.load` | Завантажити | ui/screens.ts, ui/save-panel.ts, main.ts |
| `save.delete` | Видалити | ui/save-panel.ts |
| `save.auto` | Авто | ui/save-panel.ts, main.ts |
| `save.day` | Д{day} | ui/screens.ts, ui/save-panel.ts, main.ts |
| `save.meta` | {clock} · сід {seed} · {money} · {soldiers} опер. · {stamp} | ui/save-panel.ts |
| `save.saved` | Збережено: слот {slot}. | ui/save-panel.ts |
| `save.saveFailed` | ✗ Збереження не вдалось: {error} | ui/save-panel.ts |
| `save.autoEmpty` | Слот Авто порожній | ui/save-panel.ts |
| `save.loaded` | Завантажено: слот {slot} — {clock}, баланс {money}. | ui/save-panel.ts |
| `save.loadFailed` | ✗ Завантаження не вдалось: {error} | ui/save-panel.ts |
| `save.deleted` | Слот {slot} видалено. | ui/save-panel.ts |
