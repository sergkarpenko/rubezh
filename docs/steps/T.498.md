# Т.498 (п52.4): значки категорій журналу з Gemini

- Фаза: 52
- Мета: 5 значків Gemini для наявних вкладок журналу («Усе», «Геосцена», «Економіка», «Бій», «Вузол») замість кодових значків п52.2 — у записах журналу й на вкладках-фільтрах (ADR-0293).
- Рішення власника: «Так, надсилай і завантажуй» (дозвіл на промпт і завантаження в Chrome на Mac mini) і варіант значків «А (верхній ряд)» карткою; фаза схвалена («Макети + Gemini · фаза»): мерж після зелених чеків і аудиту без невиправлених знахідок.
- Зроблено: атлас `assets/journal-icons.png` (320 × 64, клітинки 64 × 64: «Усе», «Геосцена», «Економіка», «Бій», «Вузол»; конвертер `scripts/assets/convert_journal_icons_t498.py`); `src/ui/journal-icon.ts` — значок клітинкою атласу; записи журналу — 20 px у кільці кольору категорії (кодом), вкладки — 18 px замість svg; `TAB_ICONS` прибрано. Знімки — файли проєкту `t498/`. Промпт Gemini (новий чат, модель «Авто»): «Generate an image (not text). Game UI icon sheet: exactly FIVE round badge icons in ONE horizontal row … on a flat pure chroma green #00FF00 background … hand-painted dark cyberpunk + techno-magic + steampunk … brass and dark steel rim, glowing accents … readable at 20 pixels … 1) ALL — stacked data cards, cyan; 2) GEOSCENE — radar globe, cyan-teal; 3) ECONOMY — brass coins with gold credit chip; 4) BATTLE — crosshair reticle over a burst, crimson (NO swords, NO blades, NO weapons held); 5) NODE — fortified radio tower outpost, emerald … NO text».
- PR: #902, клас `approve` (код гри); тег з рядка `Iter-Tag` — `iter-T.498`, ставить workflow `iter-tag` на merge-коміт.
- Аудит: субагент Opus — 0 високих / 0 середніх / 4 низькі; виправлено 3 (рядки PR і аудиту цього файла, тести клітинки атласу за порядком і запису «Економіки», урок про модель Gemini); не в цьому кроці 1: векторні іконки `all` і `econ` в `icons.ts` більше не вживаються — на гру не впливає, прибрати разом з гейтами п52.5.

## Уроки

- Т.498: у Gemini обирати модель «Авто»; якщо відповідь — переписаний промпт текстом, дописати «Generate this image now …» у тому самому чаті: картинка першої відповіді й друга — два варіанти для картки вибору за хвилину (→ `common.md`, «Браузер власника»).
- Т.498: смарагдове сяйво значка на хромакеї #00FF00 хромакей з'їдає (і `convert_units_t133.resize` знімає зелений відблиск) — для круглих медальйонів альфа — вписане коло, хромакей лише шукає медальйони й обідок поза колом (→ `ui.md`).
- Т.498: атрибут `data-icon` на новому елементі — це вхід `decorateIcons` (`tab-icons.ts`), який додає svg поверх; для власних даних — інша назва (`data-cell`), тест кличе обидва декоратори (→ `ui.md`).
