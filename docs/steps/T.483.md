# Т.483 (п50.5): гейти e2e Фази 50

- Фаза: 50
- Мета: закріпити e2e зроблене в п50.2–п50.3 — пуск «Грому», окремий звук `fuse` і одну тему ночі.
- Рішення власника: ADR-0290 — «Раджу + пуск · фаза»; «схвалюю фазу». Гру не змінено.
- Зроблено: `e2e/phase50.scenario.ts` — (1) у справжньому `OfflineAudioContext` пік `shell` > 0,5 і ≤ `shot-snap`, `fuse` є в `SOUND_NAMES`, звучить інакше за `shell`; (2) `geoThemeIndex` зі збірки `music.ts`: кожна хвилина ночі 6 діб — одна тема, ранок о 06:00 — «Ранок», сусідні ночі — різні. Пік усіх звуків уже міряє `sound-peak.scenario.ts` — не дубльовано.
- PR: #881, клас `auto`; тег з рядка `Iter-Tag` — `iter-T.483`, ставить workflow `iter-tag` на merge-коміт.
- Аудит: Sonnet, 0 / 1 / 4 — виправлено 3 (номер PR і аудит, пояснення порогів, перша ніч партії), прийнято 2 (поріг різниці `fuse`/`shell`; уроки про IIFE зведе техблок).

## Уроки

- Т.483: локально e2e з `/opt/pw-browsers` — `E2E_CHROME=/opt/pw-browsers/chromium npx playwright test -c playwright.e2e.config.ts <файл> --trace off`; модуль `src/ui/*.ts` у e2e — `vite build` в IIFE і `addScriptTag` на `about:blank`.
