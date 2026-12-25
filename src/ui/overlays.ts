// src/ui/overlays.ts — вікна поверх гри (п53.12, поділ main.ts): перелік вікон, перевірка
// «відкрите вікно» для пробілу й Esc, безпечна кнопка Esc кожного вікна і селектор пастки фокусу.
// Код перенесено з main.ts без змін.

import { el } from './dom';

// Т.43: вікна поверх гри — поки хоч одне відкрите, пробіл час не рухає.
// Т.128 (ADR-0117): «Збереження» — вікно save-dialog з пункту «Меню» (було вкладкою «Система»)
export const OVERLAY_IDS = [
  'help-screen',
  'game-menu',
  'settings-dialog',
  'save-dialog',
  'new-game-dialog',
  'scenario-dialog', // Т.218: «Сценарії для перевірки»
  'exit-confirm',
  'campaign-victory',
  'campaign-defeat', // п18.5 (ADR-0157): екран поразки
  'evac-confirm',
  'role-dialog', // п16.4 (ADR-0147): вікно вибору ролі — Esc і клік поза ним його не закривають
  'loadout-dialog', // п20.4 (ADR-0168): «Спорядження перед вильотом»
  'profile-dialog', // ADR-0358: профіль бійця — над ростером і вікном спорядження; і картка новобранця
  'story-card', // п27.3 (ADR-0222): сюжетна картка — Esc і клік поза нею не закривають (вибір чи «Далі»)
  'air-field', // п62.2 (ADR-0322 п. 1): поле перехоплення — Esc лише після кінця бою («На мапу»)
];
// Т.73: одна перевірка «відкрите вікно» (той самий OVERLAY_IDS, що й в обробнику пробілу main.ts)
export function overlayOpen(): boolean {
  return OVERLAY_IDS.some((id) => !el(id).classList.contains('hidden'));
}
// Т.414 (ADR-0280): журнал поза боєм — вікно поверх гри (клас ставить src/ui/log-badge.ts)
export function logModalOpen(): boolean {
  return document.body.classList.contains('log-modal');
}
// Т.73: безпечна кнопка кожного вікна для Esc — у порядку, в якому Esc перебирає вікна (таблиця плану);
// екрана перемоги кампанії (campaign-victory) тут немає — Esc його не закриває
export const OVERLAY_ESC_CLOSE: Record<string, string> = {
  'profile-dialog': 'btn-profile-close', // ADR-0358: перед вікном спорядження, бо стоїть над ним
  'loadout-dialog': 'btn-deploy-cancel', // п20.4: Esc — «Скасувати», бій не починається
  'evac-confirm': 'btn-evac-no',
  'exit-confirm': 'btn-exit-no',
  'settings-dialog': 'settings-close',
  'save-dialog': 'btn-save-close',
  'help-screen': 'btn-help-close',
  'game-menu': 'btn-menu-close',
  'new-game-dialog': 'btn-new-game-cancel',
  'scenario-dialog': 'btn-scenario-cancel', // Т.218
  'air-field': 'btn-air-close', // п62.2: останнім — вікна поверх поля закриваються першими; поки бій іде, кнопка вимкнена
};
// Т.75: елементи, на які Tab ставить фокус (пастка фокусу у вікні)
// Т.218: і `summary` («Додатково» в «Новій партії»)
export const FOCUSABLE = 'button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])';
