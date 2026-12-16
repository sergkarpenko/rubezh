// п55.4в (Т.539, ADR-0301 п. 9): відмова дії бою (`RuleError` / `RuleRef` ядра) — текстом мовою інтерфейсу. Українською —
// той самий рядок, що `ruleText` ядра (словник `uk` будується з його шаблонів); назва зброї — `weaponNameText`.
// Інша помилка (інваріант ядра, помилка вводу) — її текст як є.

import { RuleError, type RuleRef } from '../core/rules';
import { t } from './i18n';
import { weaponNameText } from './core-names';

/** Текст відмови мовою інтерфейсу. */
export function ruleUiText(r: RuleRef): string {
  const p = r.params;
  return t(`rule.${r.code}`, {
    ...(p.weapon !== undefined ? { weapon: weaponNameText(p.weapon) } : {}),
    ...(p.mode !== undefined ? { mode: t(`ruleMode.${p.mode}`) } : {}),
    ...(p.action !== undefined ? { action: t(`ruleAction.${p.action}`) } : {}),
    ...(p.roleOf !== undefined ? { roleOf: t(`ruleRoleOf.${p.roleOf}`) } : {}),
    ...(p.n !== undefined ? { n: p.n } : {}),
  });
}

/** Текст винятку для журналу й рядка підказки бою: відмова дії — мовою інтерфейсу, інше — `message`. */
export function errorText(e: unknown): string {
  if (e instanceof RuleError) return ruleUiText(e);
  return e instanceof Error ? e.message : String(e);
}
