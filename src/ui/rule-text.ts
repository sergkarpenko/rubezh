// п55.4в (Т.539, ADR-0301 п. 9): відмова дії бою (`RuleError` / `RuleRef` ядра) — текстом мовою інтерфейсу. Українською —
// той самий рядок, що `ruleText` ядра (словник `uk` будується з його шаблонів); назва зброї — `weaponNameText`.
// Інша помилка (інваріант ядра, помилка вводу) — її текст як є.

import { RuleError, type RuleRef } from '../core/rules';
import { t } from './i18n';
import { itemText, projectText, trophyLackText, unitNameText, weaponNameText } from './core-names';
import { fighterWhere } from './fighter-texts';

/** Текст відмови мовою інтерфейсу. */
export function ruleUiText(r: RuleRef): string {
  const p = r.params;
  return t(`rule.${r.code}`, {
    ...(p.name !== undefined ? { name: unitNameText(p.name) } : {}),
    ...(p.weapon !== undefined ? { weapon: weaponNameText(p.weapon) } : {}),
    ...(p.mode !== undefined ? { mode: t(`ruleMode.${p.mode}`) } : {}),
    ...(p.action !== undefined ? { action: t(`ruleAction.${p.action}`) } : {}),
    ...(p.roleOf !== undefined ? { roleOf: t(`ruleRoleOf.${p.roleOf}`) } : {}),
    ...(p.n !== undefined ? { n: p.n } : {}),
    ...(p.m !== undefined ? { m: p.m } : {}),
    ...(p.id !== undefined ? { id: p.id } : {}),
    // п55.7б (Т.545): поза боєм — назви за ідентифікатором
    ...(p.item !== undefined ? { item: itemText(p.item) } : {}),
    ...(p.project !== undefined ? { project: projectText(p.project) } : {}),
    ...(p.room !== undefined ? { room: t(`room.${p.room}`) } : {}),
    ...(p.region !== undefined ? { where: fighterWhere(p.region) } : {}),
    ...(p.trophies !== undefined ? { lack: trophyLackText(p.trophies, p.cost) ?? '' } : {}),
  });
}

/** Текст винятку для журналу й рядка підказки бою: відмова дії — мовою інтерфейсу, інше — `message`. */
export function errorText(e: unknown): string {
  if (e instanceof RuleError) return ruleUiText(e);
  return e instanceof Error ? e.message : String(e);
}
