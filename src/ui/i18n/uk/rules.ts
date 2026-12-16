// п55.4в (Т.539, ADR-0301 п. 9): відмови дій бою (`RuleError` ядра) — шаблони з ядра (`src/core/rules.ts`), не копія:
// українською гравець бачить той самий рядок, що й до п55.4в (ADR-0301 п. 13). Ключ — `rule.<код>`; назви режиму,
// дії ролі й ролі в родовому — `ruleMode.<режим>`, `ruleAction.<роль>`, `ruleRoleOf.<роль>`.

import { RULE_ACTION_UK, RULE_MODE_UK, RULE_ROLE_OF_UK, RULE_TEXT } from '../../../core/rules';

function keyed<P extends string, K extends string>(prefix: P, rec: Readonly<Record<K, string>>): Readonly<Record<`${P}.${K}`, string>> {
  return Object.fromEntries(Object.entries<string>(rec).map(([id, v]) => [prefix + '.' + id, v])) as Record<`${P}.${K}`, string>;
}

export const RULES_UK = {
  ...keyed('rule', RULE_TEXT),
  ...keyed('ruleMode', RULE_MODE_UK),
  ...keyed('ruleAction', RULE_ACTION_UK),
  ...keyed('ruleRoleOf', RULE_ROLE_OF_UK),
};
