// п55.4в (Т.539, ADR-0301 п. 9): відмови дій бою — ядро віддає код (`RuleError`), інтерфейс — текст мовою гравця.
// Українською текст інтерфейсу дорівнює `message` ядра (той самий рядок, що до п55.4в); англійською — без кирилиці,
// з тими самими {параметрами}; інша помилка — її текст як є.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from './i18n';
import { RULES_UK } from './i18n/uk/rules';
import { RULES_EN } from './i18n/en/rules';
import { RULE_TEXT, RuleError, ruleText, type RuleCode, type RuleParams } from '../core/rules';
import { WEAPONS } from '../core/weapons';
import { createGame, makeUnit, moveUnit, roleActionRule, stimRule } from '../core/combat';
import { errorText, ruleUiText } from './rule-text';

const CYR = /[Ѐ-ӿ]/;
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const CODES = Object.keys(RULE_TEXT) as RuleCode[];
const SAMPLES: readonly RuleParams[] = [
  { weapon: WEAPONS.rifle.name, mode: 'snap', action: 'assault', roleOf: 'assault', n: 2 },
  { weapon: WEAPONS.shotgun.name, mode: 'aimed', action: 'sniper', roleOf: 'sniper', n: 3 },
  { weapon: 'Саморобка', mode: 'auto', action: 'medic', roleOf: 'medic', n: 0 },
];

afterEach(() => {
  setLang('uk');
});

describe('п55.4в: відмови дій бою', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(RULES_EN).sort()).toEqual(Object.keys(RULES_UK).sort());
    for (const [k, v] of Object.entries(RULES_EN)) {
      const u = (RULES_UK as Readonly<Record<string, string>>)[k]!;
      expect(v, k).not.toBe('');
      expect(v, k).not.toMatch(CYR);
      expect(params(v), k).toEqual(params(u));
      for (const s of [v, u]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('українською текст інтерфейсу — рівно `message` ядра для кожного коду й параметрів', () => {
    for (const code of CODES)
      for (const p of SAMPLES) {
        const e = new RuleError(code, p);
        expect(e.message).toBe(ruleText({ code, params: p }));
        expect(errorText(e), code).toBe(e.message);
        expect(ruleUiText(e), code).toBe(e.message);
      }
  });

  it('англійською — без кирилиці (назва зброї з каталогу перекладена; чужа — як є)', () => {
    setLang('en');
    for (const code of CODES) for (const p of SAMPLES.slice(0, 2)) expect(ruleUiText({ code, params: p }), code).not.toMatch(CYR);
    expect(ruleUiText({ code: 'role.other', params: { action: 'assault', roleOf: 'assault' } })).toBe(
      '‘Dash’ is the Assault role’s action'
    );
    expect(ruleUiText({ code: 'watch.weapon', params: { weapon: WEAPONS.jet.name } })).toBe(
      'The ‘Geyser’ steam gun cannot fire from overwatch'
    ); // лапки — лише в назві зброї, без подвійних
    expect(errorText(new Error('Невідомий юніт: x'))).toBe('Невідомий юніт: x'); // інваріант — як є
  });

  it('ядро кидає RuleError з кодом; плитки ролі й «Стимулу» — код відмови', () => {
    const map = { width: 6, height: 6, blocked: new Set<string>() };
    const s = makeUnit({ id: 's1', name: 'Олена', side: 'player', pos: { x: 1, y: 1 }, ap: 0 });
    const st = createGame({ map, units: [s] });
    st.units[0]!.ap = 0;
    let caught: unknown;
    try {
      moveUnit(st, 's1', [{ x: 1, y: 2 }]);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(RuleError);
    expect((caught as RuleError).code).toBe('move.ap');
    expect(roleActionRule(st, 's1', 'assault')?.code).toBe('role.none');
    expect(stimRule(st, 's1')?.code).toBe('stim.none');
    setLang('en');
    expect(errorText(caught)).toBe('Not enough action points');
  });
});
