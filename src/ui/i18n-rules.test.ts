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
import { ROOMS, buildRefusal, createBasePlan, demolishRoom, startBuild } from '../core/base';
import { createEconomy, spend } from '../core/economy';
import { baseWhere } from '../core/intercept';
import { createResearch, emptyTrophies, missingTrophies, projectName, trophyRefusal } from '../core/research';
import { createWorkshop, fitStockMod, itemName } from '../core/workshop';
import { loadFromSlot } from '../core/save';
import type { RuleNames } from '../core/rules';

const CYR = /[Ѐ-ӿ]/;
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const CODES = Object.keys(RULE_TEXT) as RuleCode[];
const SAMPLES: readonly RuleParams[] = [
  { name: 'Іван', weapon: WEAPONS.rifle.name, mode: 'snap', action: 'assault', roleOf: 'assault', n: 2 },
  { name: 'Олена', weapon: WEAPONS.shotgun.name, mode: 'aimed', action: 'sniper', roleOf: 'sniper', n: 3 },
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
      // «<» — лише в «Недостатньо кредитів: 10 < 25» (журнал, textContent; у підказці картки — esc)
      if (k !== 'rule.money.lack') for (const s of [v, u]) expect(s, k).not.toMatch(/["<>&]/);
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
    expect(ruleUiText({ code: 'skylark.used', params: { name: 'Олена' } })).toBe('Olena: the Skylark has already been launched.');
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

// п55.7б (Т.545): відмови поза боєм — ідентифікатор у параметрах, українська назва — від модуля ядра, що відмовляє
describe('п55.7б: відмови поза боєм', () => {
  const have = { ...emptyTrophies(), champion: 0 };
  const cost = { demon: 2, champion: 1 } as const;
  const OUT: readonly { p: RuleParams; names: RuleNames }[] = [
    {
      p: {
        mode: 'aimed',
        action: 'medic',
        roleOf: 'sniper',
        item: 'elixir',
        project: 'weapon-mods',
        room: 'alchemy',
        region: 'east',
        weapon: WEAPONS.sniper.name,
        n: 3,
        m: 50,
        id: '12',
        name: 'Іван',
        trophies: have,
        cost,
      },
      names: {
        item: itemName('elixir'),
        project: projectName('weapon-mods'),
        room: ROOMS.alchemy.name,
        where: baseWhere({ region: 'east' }),
        lack: missingTrophies(have, cost)!,
      },
    },
    {
      p: {
        mode: 'snap',
        action: 'assault',
        roleOf: 'medic',
        item: 'gun-module',
        project: 'lab-extension',
        room: 'lab',
        region: 'north',
        weapon: WEAPONS.shotgun.name,
        n: 1,
        m: 2,
        id: 'pool',
        name: 'Олена',
        trophies: have,
        cost: { golem: 1 },
      },
      names: {
        item: itemName('gun-module'),
        project: projectName('lab-extension'),
        room: ROOMS.lab.name,
        where: baseWhere({ region: 'north' }),
        lack: missingTrophies(have, { golem: 1 })!,
      },
    },
  ];

  it('українською — рівно `message` ядра; англійською — без кирилиці й без незаповнених {параметрів}', () => {
    for (const code of CODES)
      for (const { p, names } of OUT) {
        const e = new RuleError(code, p, names);
        expect(errorText(e), code).toBe(e.message);
        setLang('en');
        const en = errorText(e);
        setLang('uk');
        expect(en, code).not.toMatch(CYR);
        expect(en, code).not.toMatch(/\{\w+\}/);
      }
  });

  it('ядро кидає код: гроші, трофеї, будівництво, сейв — і текст англійською', () => {
    const econ = createEconomy();
    econ.money = 10;
    let caught: unknown;
    try {
      spend(econ, 25);
    } catch (e) {
      caught = e;
    }
    expect((caught as RuleError).code).toBe('money.lack');
    expect((caught as RuleError).message).toBe('Недостатньо кредитів: 10 < 25');
    const lack = trophyRefusal(have, cost);
    expect(lack?.code).toBe('trophy.lack');
    expect(lack?.message).toBe(missingTrophies(have, cost));
    const plan = createBasePlan();
    expect(buildRefusal(plan, { completed: [] }, 99, 'boiler')?.code).toBe('build.place');
    setLang('en');
    expect(errorText(caught)).toBe('Not enough credits: 10 < 25');
    expect(errorText(lack)).toMatch(/^Not enough trophies: /);
    // п75.2 (ADR-0352): нові типи трофеїв, зокрема без лічильника
    const loot = trophyRefusal({ ...have, swarm: 3 }, { swarm: 12, weaver: 4 });
    expect(errorText(loot)).toBe('Not enough trophies: drone 3 of 12, weaver 0 of 4');
    expect(() => startBuild(econ, { completed: [] } as never, plan, 99, 'boiler')).toThrow(RuleError);
  });

  // аудит PR #958: ідентифікатор у параметрах і назва в тексті ядра — з одного місця кидка
  it('кидок ядра: параметри узгоджені з українським текстом (модуль, знос, слот)', () => {
    const thrown = (f: () => unknown): RuleError => {
      try {
        f();
      } catch (e) {
        if (e instanceof RuleError) return e;
      }
      throw new Error('немає RuleError');
    };
    const fit = thrown(() => fitStockMod(createWorkshop(), 'jet', 'scope'));
    expect(fit.code).toBe('mod.fits');
    expect(fit.params).toMatchObject({ item: 'scope', weapon: WEAPONS.jet.name });
    expect(errorText(fit)).toBe(fit.message);
    const empty = thrown(() => fitStockMod(createWorkshop(), 'sniper', 'scope'));
    expect(empty.code).toBe('arms.noStockBare');
    const plan = createBasePlan();
    const free = plan.places.findIndex((r) => r === null);
    expect(thrown(() => demolishRoom(plan, createResearch(), free)).code).toBe('demolish.empty');
    const lab = plan.places.findIndex((r) => r?.kind === 'lab');
    const core = thrown(() => demolishRoom(plan, createResearch(), lab));
    expect(core.params.room).toBe('lab');
    expect(errorText(core)).toBe(core.message);
    const slot = thrown(() => loadFromSlot({ read: () => null, write: () => undefined, remove: () => undefined }, 2));
    expect(slot.message).toBe('Слот 2 порожній');
    setLang('en');
    expect(errorText(fit)).toBe('The “Scope” mod does not fit the ‘Geyser’ steam gun');
    expect(errorText(core)).toBe('The Lab cannot be demolished');
    expect(errorText(slot)).toBe('Slot 2 is empty');
  });
});
