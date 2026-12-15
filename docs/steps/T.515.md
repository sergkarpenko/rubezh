# Т.515 (п53.13): CSS у файли за екранами

- Фаза: 53
- Мета: CSS гри (≈ 7 040 рядків у `<style>` `index.html`) — у `src/styles/` за екранами, порядок каскаду той самий (звіт архітектури 14.12, п. 7); гра для гравця не змінюється.
- Зроблено: 17 файлів — суцільні відрізки колишнього `<style>` у тому самому порядку (`theme`, `layout`, `battle`, `map-card`, `squad`, `battle-result`, `campaign`, `help`, `start`, `story`, `dialogs`, `journal`, `responsive`, `battle-phone`, `touch`, `geo-view`, `base-view`), відступ 6 → 0, Prettier переносив лише довгі значення; `src/styles/index.css` — `@import` у порядку каскаду, `index.html` — `<link rel="stylesheet">` на місці `<style>`. Зібраний CSS (`vite build`, lightningcss) — байт у байт той самий, що інлайн-`<style>` збірки `main`. Тести, що звіряють правила текстом, читають `CSS` з `src/styles/styles.ts` (файли за `index.css`); `styles.test.ts` — кожен файл підключено рівно раз, в `index.html` один `<link>` і жодного `<style>`. `theme_palette_t283.py` пише блоки тем у `src/styles/theme.css`.
- Рішення власника: «схвалюю фазу» на картці п53.1 (ADR-0294, ADR-0298) — крок плану, нового рішення про гру немає.
- PR: #923, клас `approve`; тег `iter-T.515`; `size-deviation` — переміщення CSS (≈ 7 040 рядків — і вилучені, і додані).
- Аудит: Opus, 0 / 0 / 3 — усе виправлено: ≈ 20 коментарів коду й тестів «CSS / палітра в index.html» → `src/styles/…`, `docs/agents/ui.md` (правила `@media` — у `src/styles/*.css`), `PR: #—`; у `index.css` дописано, що `.hidden` — наприкінці `base-view.css`. Vibe (`mistral-large-4-0`, vibe 3.1.3, ≈ 21 хв, $0,14): знахідок 1, підтверджених 1 (`PR: #—` — та сама, що в Opus, виправлено), унікальних підтверджених 0.

## Уроки

- Т.515: імпорт `.css` у vitest — порожній рядок і з `?raw`/`import.meta.glob` (плагін `vitest:css-disable`, опція `test.css`, а `vite.config.ts` не чіпаємо); тестам текст CSS — через `node:fs` динамічним імпортом за рядком (типів Node у `src` немає, ADR-0107), тека — `import.meta.dirname`: у середовищі jsdom `import.meta.url` імпортованого модуля — не шлях файла, а глобальний `URL` — не вузловий (→ `common.md`).
- Т.515: перенос CSS без зміни вигляду доводиться порівнянням зібраного CSS: `vite build` до і після, текст інлайн-`<style>` з `dist/index.html` проти `dist/assets/index-*.css` — lightningcss мінімізує обидва однаково (→ `ui.md`).
- Т.515: нове правило — у файл свого екрана; правило, що має перебити правило іншого файла тієї ж специфічності, — у файл нижче за списком `index.css` (→ `ui.md`).
