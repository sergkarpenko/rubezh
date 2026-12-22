// п53.8 (Т.509): перевірка сейва — поля старих форматів до міграцій (checkSource) на межах таблиці версій і одна
// перевірка чинного формату після міграцій (checkCurrent). Кожен випадок — сейв, що завантажується, і одне псування.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import { createRegions, REGION_OF, type RegionId } from './regions';
import { CAMPAIGN_POLICY, simulateParty } from './party-bot';
import { createParty, deserializeParty, SAVE_VERSION, serializeParty, slotMeta, type Party } from './save';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- сирий JSON сейва

// Сейв партії (доба 3) у форматі версії v: поля новіших версій прибрано, як у сейві тієї версії.
function save(v: number): J {
  const d = JSON.parse(serializeParty(createParty(42), 'T')) as J;
  const st = d.state;
  st.geo.minute = 2 * 1440 + 90;
  const c = st.campaign;
  if (v < 8) delete st.story;
  if (v < 7) {
    delete st.base;
    st.modules = {};
  }
  if (v < 6) delete c.incidents;
  if (v < 4) {
    delete c.regions;
    delete c.trustCursor;
    const fighter = { ...st.intercept.fighters[0] };
    delete fighter.id;
    delete fighter.region;
    st.intercept.fighter = fighter;
    delete st.intercept.fighters;
  }
  if (v < 3) for (const k of ['threat', 'threatCursor', 'defeatDay']) delete c[k];
  if (v < 2) delete st.roster.careers;
  d.version = v;
  return d;
}

const load = (d: J): unknown => deserializeParty(JSON.stringify(d));
const ERR = 'Пошкоджені дані збереження: ';
const REGIONS = createRegions();
// Перша клітинка району на мапі районів.
function cellOf(id: RegionId): { x: number; y: number } {
  const y = REGION_OF.findIndex((row) => row.includes(id));
  return { x: REGION_OF[y]!.indexOf(id), y };
}

describe('п53.8: сейв кожної версії без псування завантажується', () => {
  for (let v = 1; v <= SAVE_VERSION; v++)
    it(`v${v}`, () => {
      expect(() => load(save(v))).not.toThrow();
      expect(slotMeta(JSON.stringify(save(v)))).toMatchObject({ seed: 42, day: 3, minute: 2 * 1440 + 90 });
    });
});

describe('п53.8: обгортка сейва', () => {
  it('версія — ціле 1..чинна', () => {
    for (const version of [0, SAVE_VERSION + 1, 1.5, String(SAVE_VERSION), null])
      expect(() => load({ ...save(SAVE_VERSION), version })).toThrow(
        'Невідома версія збереження: ' + String(version) + ' (очікується ' + SAVE_VERSION + ')'
      );
  });

  it('кампанія — об’єкт; з v3 — обов’язкова, у v1–v2 без неї — «триває» і «норма»', () => {
    for (const v of [1, 8]) expect(() => load({ ...save(v), state: { ...save(v).state, campaign: 5 } })).toThrow(ERR + 'кампанія');
    for (const v of [1, 2]) {
      const d = save(v);
      delete d.state.campaign;
      expect(() => load(d)).not.toThrow();
    }
    for (const v of [3, 8]) {
      const d = save(v);
      delete d.state.campaign;
      expect(() => load(d)).toThrow(ERR + 'загроза кампанії');
    }
  });
});

// [опис, з якої версії поле дозволене, псування, текст відмови до цієї версії]
const SINCE_CASES: readonly (readonly [string, number, (d: J) => void, string])[] = [
  [
    "гілки кар'єри",
    5,
    (d) => {
      const s = d.state.roster.soldiers[0];
      s.kills = 30;
      d.state.roster.careers[s.id] = { ...d.state.roster.careers[s.id], xp: 30, killsCounted: 30, role: 'assault', branches: {} };
    },
    "кар'єри оперативників",
  ],
  [
    '«поразка»',
    3,
    (d) => ((d.state.campaign.status = 'поразка'), (d.state.campaign.threat = 100), (d.state.campaign.defeatDay = 3)),
    'кампанія',
  ],
  ['штурми', 3, (d) => (d.state.campaign.assaults = 0), 'штурми і брама'],
  ['штурм чекає', 3, (d) => (d.state.campaign.assaultPending = false), 'штурми і брама'],
  ['брама', 3, (d) => (d.state.campaign.gateReadyAt = 0), 'штурми і брама'],
  ['замовлення перехоплювача', 4, (d) => d.state.workshop.queue.push({ id: 'interceptor', ticksLeft: 5, region: 'north' }), 'Кузня'],
  ['друга мета', 8, (d) => (d.state.campaign.second = {}), 'друга мета'],
  ['союзники', 8, (d) => (d.state.campaign.allies = ['curator']), 'союзники'],
  ['район-союзник', 8, (d) => (d.state.campaign.regions = { ...REGIONS, north: { trust: 100, out: false, ally: true } }), 'союзники'],
  ['покровитель', 8, (d) => (d.state.campaign.regions = { ...REGIONS, north: { trust: 100, out: false, patron: true } }), 'союзники'],
  ['доктрина', 8, (d) => (d.state.campaign.doctrine = 'assault'), 'доктрина'],
  ['третя мета', 8, (d) => (d.state.campaign.third = {}), 'третя мета'],
  ['«Зрада в місті»', 8, (d) => (d.state.campaign.betrayal = {}), '«Зрада в місті»'],
  ['«Облога міста»', 8, (d) => (d.state.campaign.siege = {}), '«Облога міста»'],
  ['щабель «Нової гри+»', 8, (d) => (d.state.campaign.ngPlus = 1), '«Нова гра+»'],
  ['частка загрози «Нової гри+»', 8, (d) => (d.state.campaign.threatCarry = 5), '«Нова гра+»'],
];

describe('п53.8: поле новішого формату у старшій версії — відмова (межа таблиці версій)', () => {
  for (const [what, since, spoil, msg] of SINCE_CASES)
    it(`${what}: до v${since} — «${msg}»`, () => {
      const before = save(since - 1);
      spoil(before);
      expect(() => load(before)).toThrow(ERR + msg);
    });

  it("гілки кар'єри у v2–v4 — відмова; у v1 кар'єри не читаються (careersV2)", () => {
    const [, , spoil] = SINCE_CASES[0]!;
    for (const v of [1, 2, 3, 4]) {
      const d = save(v);
      if (v === 1) d.state.roster.careers = {};
      spoil(d);
      if (v === 1) expect(() => load(d)).not.toThrow();
      else expect(() => load(d), `v${v}`).toThrow(ERR + "кар'єри оперативників");
    }
  });

  it('у своїй версії ті самі поля не відмовляють з цієї причини (гілки, «поразка», штурми, замовлення)', () => {
    for (const [, since, spoil] of SINCE_CASES.slice(0, 6)) {
      const d = save(since);
      spoil(d);
      expect(() => load(d)).not.toThrow();
    }
  });

  it('пара інцидентів — лише у v8; у v6–v7 відмова «інциденти», у v5 поле не читається', () => {
    const pair = (d: J): void => {
      const minute = d.state.geo.minute;
      const one = {
        type: 'оборона',
        region: 'north',
        pos: cellOf('north'),
        spawnedAt: minute,
        expiresAt: minute + INCIDENT_WINDOW_MINUTES,
      };
      d.state.campaign.incidents = {
        nextId: 3,
        day: 3,
        list: [
          { ...one, id: 'incident1', pair: 'incident2' },
          { ...one, id: 'incident2', pair: 'incident1', region: 'south', pos: cellOf('south') },
        ],
      };
    };
    for (const v of [5, 6, 7, 8]) {
      const d = save(v);
      pair(d);
      if (v === 6 || v === 7) expect(() => load(d), `v${v}`).toThrow(ERR + 'інциденти');
      else expect(() => load(d), `v${v}`).not.toThrow();
    }
  });
});

describe('п53.8: поля старих форматів, які читають кроки міграції', () => {
  it('перехоплювач v1–v3: `fighter` — об’єкт, `fighters` (якщо є) — коректний; ціле rngState', () => {
    for (const v of [1, 3]) {
      const spoils: ((d: J) => void)[] = [
        (d) => (d.state.intercept.fighter = null),
        (d) => (d.state.intercept.fighters = []),
        (d) => (d.state.intercept.rngState = 'x'),
        (d) => (d.state.intercept = null),
      ];
      for (const spoil of spoils) {
        const d = save(v);
        spoil(d);
        expect(() => load(d)).toThrow(ERR + 'перехоплення');
      }
    }
  });

  it('модулі v1–v6: рівні 0..найвищий, «Стенд» — слот понад «Розширення лабораторії»; поле `base` не читається', () => {
    for (const v of [1, 6]) {
      const bad = save(v);
      bad.state.modules = { stand: 9 };
      expect(() => load(bad)).toThrow(ERR + 'модулі бази');
      const stand = save(v);
      stand.state.modules = { stand: 1 };
      expect(() => load(stand)).toThrow(ERR + 'модулі бази');
      stand.state.research.slots = 4;
      stand.state.base = 'не читається';
      expect(() => load(stand)).not.toThrow();
    }
    const v7 = save(7);
    v7.state.modules = { stand: 9 }; // у v7 — поле чинного формату «план бази», не перевірка модулів
    expect(() => load(v7)).toThrow(ERR + 'план бази');
  });

  it('сюжетні картки читаються лише у v8: у v7 сміття пропускається, у v8 — відмова', () => {
    const v7 = save(7);
    v7.state.story = 'сміття';
    expect(() => load(v7)).not.toThrow();
    const v8 = save(8);
    v8.state.story = 'сміття';
    expect(() => load(v8)).toThrow(ERR + 'сюжетні картки');
  });
});

describe('п53.8: після міграцій — одна перевірка чинного формату', () => {
  it('пошкоджене поле, яке міграції не чіпають, — та сама відмова в кожній версії', () => {
    const spoils: readonly (readonly [(d: J) => void, string])[] = [
      [(d) => (d.state.econ.money = 'x'), 'економіка'],
      [(d) => (d.state.hints = 5), 'підказки'],
      [(d) => (d.state.research.pool = null), 'наука'],
      [(d) => (d.state.workshop.store = null), 'Кузня'],
      [(d) => (d.state.workshop.queue = [null]), 'Кузня'], // Issue #917: елемент черги не замовлення
      [(d) => (d.state.workshop.queue = [5]), 'Кузня'],
      [(d) => (d.state.workshop.queue = [{ id: 'medkit' }]), 'Кузня'],
      [(d) => (d.state.workshop.queue = [{ id: 'medkit', ticksLeft: 1.5 }]), 'Кузня'],
      [(d) => (d.state.workshop.queue = [{ id: 5, ticksLeft: 1 }]), 'Кузня'],
      [(d) => (d.state.campaign.preset = 'x'), 'кампанія'],
      [(d) => (d.state.campaign.status = 'x'), 'кампанія'],
    ];
    for (let v = 1; v <= SAVE_VERSION; v++)
      for (const [spoil, msg] of spoils) {
        const d = save(v);
        spoil(d);
        expect(() => load(d), `v${v} ${msg}`).toThrow(ERR + msg);
      }
  });

  it('метадані слоту — з того самого розбору: пошкоджений старий сейв не дає метаданих', () => {
    const d = save(2);
    d.state.econ.money = 'x';
    expect(() => slotMeta(JSON.stringify(d))).toThrow(ERR + 'економіка');
    const v1 = save(1);
    v1.state.roster.soldiers[0].id = 'x1'; // кар'єри v1 виводить крок міграції з id найму
    expect(() => slotMeta(JSON.stringify(v1))).toThrow(ERR + 'ростер');
  });
});

// Контракт К6 (docs/design/contracts.md): сейв приходить ззовні (сховище браузера, файл імпорту), тож будь-яке
// псування дає або партію, або відмову `Error` українською — не `TypeError` посеред розбору. Сейви — нова партія
// у кожній версії формату (старі розбирають ще й кроки міграції) і партія бота після кількох діб (журнали, наука, Кузня, перехоплення); псування — 1–3 поля, по одному шляху на
// кожну форму поля (індекс масиву — перший елемент), значення — іншого типу чи видалене.
describe('контракт К6: пошкоджений сейв — лише відмова українською', () => {
  type Path = (string | number)[];
  function shapes(root: unknown): Path[] {
    const seen = new Set<string>();
    const out: Path[] = [];
    const walk = (v: unknown, pre: Path): void => {
      if (v === null || typeof v !== 'object') return;
      for (const [k, x] of Array.isArray(v) ? v.slice(0, 1).map((y, i) => [i, y] as const) : Object.entries(v)) {
        const p = [...pre, k];
        const shape = p.map((q) => (typeof q === 'number' ? '#' : q)).join('.');
        if (!seen.has(shape)) out.push(p);
        seen.add(shape);
        walk(x, p);
      }
    };
    walk(root, []);
    return out;
  }
  let played = '';
  simulateParty(7, 'норма', {
    policy: CAMPAIGN_POLICY,
    maxDays: 4,
    incidents: true,
    onTick: (p) => void (played = serializeParty(p as Party, 'T')),
  });
  const bases = [...Array.from({ length: SAVE_VERSION }, (_, i) => save(i + 1)), JSON.parse(played) as J].map((d) => ({
    d,
    paths: shapes(d),
  }));
  const DEL = Symbol('видалити');
  const junk = fc.constantFrom<unknown>(DEL, null, -1, 1.5, 'x', true, [], {}, [null], { x: null });

  it('контрприклади: перелік записів без масиву чи з `null` — відмова свого розділу, не TypeError', () => {
    const cases: [string, (st: J) => void, string][] = [
      ['журнал перехоплення', (st) => delete st.intercept.log, 'перехоплення'],
      ['зонд', (st) => (st.geo.ufos = [null]), 'гео-стан'],
      ['запис журналу геосцени', (st) => st.geo.log.push(7), 'гео-стан'],
      ['запис журналу економіки', (st) => st.econ.log.push(null), 'економіка'],
      ['проєкт науки', (st) => (st.research.active = [null]), 'наука'],
      ['запис журналу науки', (st) => (st.research.log = [null]), 'наука'],
      ['запис журналу Кузні', (st) => (st.workshop.log = [null]), 'Кузня'],
    ];
    for (const [what, spoil, msg] of cases) {
      const d = save(SAVE_VERSION);
      spoil(d.state);
      expect(() => load(d), what).toThrow(ERR + msg);
    }
    // у v1 кар'єри виводить крок міграції з полів оперативника — до перевірки чинного формату
    const v1 = save(1);
    v1.state.roster.soldiers = [null];
    expect(() => load(v1)).toThrow(ERR + 'ростер');
  });

  it('#1074 (#1070): поле оперативника іншого типу чи поза межами — відмова «ростер» у кожній версії', () => {
    const spoils: [string, (u: J) => void][] = [
      ['AP рядком', (u) => (u.ap = 'x')],
      ['AP понад максимум', (u) => (u.ap = u.maxAp + 1)],
      ['HP від’ємне', (u) => (u.hp = -5)],
      ['HP понад максимум', (u) => (u.hp = u.maxHp + 1)],
      ['maxHp null', (u) => (u.maxHp = null)],
      ['alive числом', (u) => (u.alive = 3)],
      ['мертвий з HP', (u) => (u.alive = false)],
      ['живий без HP', (u) => (u.hp = 0)],
      ['зброя порожня', (u) => (u.weapon = {})],
      ['режим зброї без числа', (u) => (u.weapon.modes.snap = { apCost: 'x' })],
      ['клітинка null', (u) => (u.pos = null)],
      ['клітинка дробом', (u) => (u.pos = { x: 1.5, y: 0 })],
      ['дозор числом', (u) => (u.overwatch = 1)],
      ['броня від’ємна', (u) => (u.armor = -1)],
      ['сторона ворога', (u) => (u.side = 'alien')],
      ['ціна пострілу 0 AP', (u) => (u.weapon.modes.auto.apCost = 0)],
      ['шкода навпаки', (u) => (u.weapon.damage = [9, 1])],
      ['дальність дробом', (u) => (u.weapon.range = 2.5)],
    ];
    for (let v = 1; v <= SAVE_VERSION; v++)
      for (const [what, spoil] of spoils) {
        const d = save(v);
        spoil(d.state.roster.soldiers[0]);
        expect(() => load(d), `v${v}: ${what}`).toThrow(ERR + 'ростер');
      }
    // поранений (HP нижче максимуму) і з витраченими AP — коректний запис
    const d = save(SAVE_VERSION);
    Object.assign(d.state.roster.soldiers[0], { hp: 1, ap: 0, armor: 2 });
    expect(() => load(d)).not.toThrow();
  });

  it('1–3 зіпсовані поля: партія або Error з кирилицею', async () => {
    await fc.assert(
      fc.property(fc.nat(bases.length - 1), fc.array(fc.tuple(fc.nat(), junk), { minLength: 1, maxLength: 3 }), (b, muts) => {
        const { d: base, paths } = bases[b]!;
        const d = structuredClone(base);
        for (const [i, v] of muts) {
          const p = paths[i % paths.length]!;
          const parent = p.slice(0, -1).reduce<J | undefined>((o, k) => (o !== null && typeof o === 'object' ? o[k] : undefined), d);
          if (parent === null || typeof parent !== 'object') continue;
          if (v === DEL) delete parent[p.at(-1)!];
          else parent[p.at(-1)!] = structuredClone(v);
        }
        try {
          deserializeParty(JSON.stringify(d));
        } catch (e) {
          expect((e as Error).constructor, String(e)).toBe(Error);
          expect((e as Error).message).toMatch(/^[А-ЯІЇЄҐ][а-яіїєґ’']+ /);
        }
      }),
      { seed: 20261219, numRuns: 1500 }
    );
  });
});
