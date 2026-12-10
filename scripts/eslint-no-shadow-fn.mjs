// Правило лінту (Т.431, п43.6): локальне ім'я не затінює функцію зовнішньої області.
// Урок Т.420: локальна `const overlayOpen` у великому блоці ініціалізації `main.ts`
// тихо підмінила функцію модуля `overlayOpen` для всіх обробників того блоку —
// `tsc` мовчав, упали тести `main.ui`. Загальне `no-shadow` ловить і безпечні
// випадки (`b`, `u`, `_` у вкладених циклах), тож тут — лише функції: оголошення
// `function f`, `const f = () => …` / `function` у будь-якій зовнішній області
// та імпортоване ім'я, яке модуль викликає (`f(…)`). Без нових залежностей:
// правило — локальний плагін у `eslint.config.js`.

const FN_INIT = new Set(['ArrowFunctionExpression', 'FunctionExpression']);

function isCalled(variable) {
  return variable.references.some((ref) => {
    const parent = ref.identifier.parent;
    return parent != null && parent.type === 'CallExpression' && parent.callee === ref.identifier;
  });
}

/** Ім'я області — функція (для імпорту — та, яку модуль викликає)? */
function isFunctionBinding(variable) {
  return variable.defs.some((def) => {
    if (def.type === 'FunctionName') return def.node.type === 'FunctionDeclaration' || def.node.type === 'TSDeclareFunction';
    if (def.type === 'Variable') return def.node.init != null && FN_INIT.has(def.node.init.type);
    if (def.type === 'ImportBinding') return isCalled(variable);
    return false;
  });
}

/** @type {import('eslint').Rule.RuleModule} */
export const noShadowFn = {
  meta: {
    type: 'problem',
    docs: { description: "Локальне ім'я не затінює функцію зовнішньої області (урок Т.420)" },
    schema: [],
    messages: {
      shadow: "«{{name}}» затінює функцію з рядка {{line}}: тут виклик «{{name}}(…)» бере локальне ім'я — перейменуйте (урок Т.420).",
    },
  },
  create(context) {
    return {
      'Program:exit'(program) {
        /** @param {import('eslint').Scope.Scope} scope @param {Map<string, import('eslint').Scope.Variable>} outer */
        const visit = (scope, outer) => {
          const inner = new Map(outer);
          for (const v of scope.variables) {
            // `arguments` — без визначень у коді; лише типи (`<T>`, `type`, `interface`) значення не затінюють.
            if (v.defs.length === 0 || v.isValueVariable === false) continue;
            const def = v.defs[0];
            // ім'я самого виразу функції — не затінення
            const self = def.type === 'FunctionName' && def.node.type === 'FunctionExpression';
            const fn = outer.get(v.name);
            if (fn !== undefined && !self) {
              context.report({
                node: def.name,
                messageId: 'shadow',
                data: { name: v.name, line: String(fn.defs[0].name.loc.start.line) },
              });
            }
            if (isFunctionBinding(v)) inner.set(v.name, v);
            else inner.delete(v.name);
          }
          for (const child of scope.childScopes) visit(child, inner);
        };
        visit(context.sourceCode.getScope(program), new Map());
      },
    };
  },
};

export default { rules: { 'no-shadow-fn': noShadowFn } };
