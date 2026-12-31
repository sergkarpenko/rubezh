// @vitest-environment jsdom
// Т.33: підсумок ходу демонів Розриву і картка результату бою (src/ui/battle-feedback.ts).
import { describe, expect, it } from 'vitest';
import { makeUnit, type GameEvent } from '../core/combat';
import { alienTurnSummary, bannerParts, resultBannerHtml, resultCardHtml, summarizeAlienTurn, turnStripHtml } from './battle-feedback';
import { makeGenerator } from '../core/mission';

const ivan = makeUnit({ id: 'p1', name: 'Іван', side: 'player', pos: { x: 1, y: 1 } });
const olena = makeUnit({ id: 'p2', name: 'Олена', side: 'player', pos: { x: 2, y: 1 }, alive: false });
const near = makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 1 } });
const far = makeUnit({ id: 'a2', side: 'alien', pos: { x: 15, y: 15 } });
const gone = makeUnit({ id: 'a3', side: 'alien', pos: { x: 6, y: 1 }, alive: false });
const units = [ivan, olena, near, far, gone];
const shot = (shooterId: string, targetId: string, hit: boolean, damage = 0): GameEvent => ({
  type: 'shot',
  shooterId,
  targetId,
  mode: 'snap',
  hit,
  damage,
});

describe('summarizeAlienTurn: підсумок ходу демонів Розриву', () => {
  it('ADR-0379 п. 11: Око стріляло лише по «Жайвору» — рядка «не атакували» і значка пострілів немає; був і постріл по загону — є', () => {
    const units = [makeUnit({ id: 's1', side: 'player', pos: { x: 1, y: 1 } }), makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 1 } })];
    const lark: GameEvent = { type: 'barrel_shot', shooterId: 'a1', pos: { x: 3, y: 3 }, mode: 'aimed', hit: false, lark: true };
    const only = alienTurnSummary([lark], units, new Set());
    expect(only.lines).toEqual(['Демонів у полі зору: 0']);
    expect(turnStripHtml(only, () => '')).not.toContain('ts-shots');
    const fire: GameEvent = { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 };
    expect(alienTurnSummary([lark, fire], units, new Set()).lines).toHaveLength(2);
    const barrel: GameEvent = { type: 'barrel_shot', shooterId: 'a1', pos: { x: 3, y: 3 }, mode: 'aimed', hit: false };
    expect(alienTurnSummary([barrel], units, new Set()).lines[0]).toBe('Демони не атакували.');
  });

  it('без пострілів — «Демони не атакували», у полі зору лише живі демони видимих клітинок', () => {
    const events: GameEvent[] = [{ type: 'move', unitId: 'a2', from: { x: 16, y: 15 }, to: { x: 15, y: 15 } }];
    expect(summarizeAlienTurn(events, units, new Set(['5,1', '6,1']))).toEqual(['Демони не атакували.', 'Демонів у полі зору: 1']);
  });

  it('п29.2 (аудит PR #611): вибух підривника — рядок вибухів і втрати HP загону без пострілів', () => {
    const events: GameEvent[] = [
      { type: 'death', unitId: 'a3', killerId: 'a3' },
      {
        type: 'grenade',
        unitId: 'a3',
        center: { x: 2, y: 1 },
        hits: [
          { unitId: 'p1', damage: 4 },
          { unitId: 'a1', damage: 4 },
        ],
        bomb: true,
      },
    ];
    expect(summarizeAlienTurn(events, units, new Set(['5,1']))).toEqual([
      'Вибухів підривників: 1',
      'Іван: −4 HP',
      'Демонів у полі зору: 1',
    ]);
  });

  it('ADR-0368: своя міна вразила бійця в ході демонів — у втратах, але не вибух підривника', () => {
    const hits = [
      { unitId: 'a1', damage: 4 },
      { unitId: 'p1', damage: 3 },
    ];
    const events: GameEvent[] = [{ type: 'grenade', unitId: 'p2', center: { x: 2, y: 1 }, hits, mine: true }];
    expect(summarizeAlienTurn(events, units, new Set(['5,1']))).toEqual(['Демони не атакували.', 'Іван: −3 HP', 'Демонів у полі зору: 1']);
  });

  it('постріли, втрати HP поіменно, загиблі за родом, дозор із результатом', () => {
    const events: GameEvent[] = [
      shot('p1', 'a3', true, 5), // дозор: влучання і знищення
      { type: 'death', unitId: 'a3', killerId: 'p1' },
      shot('p1', 'a1', false), // дозор: промах
      shot('p1', 'a1', true, 2), // дозор: влучання без знищення
      shot('a1', 'p1', true, 3),
      shot('a1', 'p1', true, 1),
      shot('a2', 'p1', false),
      shot('a2', 'p2', true, 9),
      { type: 'death', unitId: 'p2', killerId: 'a2' },
      shot('zz', 'p1', true, 1), // невідомий стрілець — пропускається
    ];
    expect(summarizeAlienTurn(events, units, new Set())).toEqual([
      'Пострілів по загону: 4, влучань: 3',
      'Іван: −4 HP',
      '✝ Олена загинула',
      'Дозор: Іван — влучання, демона знищено',
      'Дозор: Іван — промах',
      'Дозор: Іван — влучання',
      'Демонів у полі зору: 0',
    ]);
  });
});

describe('resultCardHtml: картка результату бою', () => {
  it('п61.3 (ADR-0318 п. 7): репліка бійця — рядком під бюстами, екранована; без неї — рядка немає', () => {
    const base = { turns: 4, killed: 3, aliens: 3, bonus: 170, wounded: [], lost: [] };
    expect(resultCardHtml({ ...base, bark: 'Гарт: «<Чисто.>»' })).toContain('<div class="rbark">Гарт: «&lt;Чисто.>»</div>');
    expect(resultCardHtml({ ...base, bark: null })).not.toContain('rbark');
    expect(resultCardHtml(base)).not.toContain('rbark');
  });
  it('перемога: хід, демони, премія, поранені й загиблі', () => {
    const html = resultCardHtml({
      turns: 7,
      killed: 4,
      aliens: 4,
      bonus: 300,
      wounded: ['Іван — лікарня: 8 тіків'],
      lost: ['Олена — загинула'],
    });
    expect(html).toContain('<span>Ходів</span><b>7</b>');
    expect(html).toContain('<span>Демонів знищено</span><b>4 з 4</b>');
    expect(html).toContain('<span>Премія</span><b>+300 кр.</b>');
    expect(html).toContain('<div class="rwound r-sr">✚ Іван — лікарня: 8 тіків</div>');
    expect(html).toContain('<div class="lose r-sr">✝ Олена — загинула</div>');
  });

  // п43.3 (Т.428, ADR-0282, варіант А): плитки ⧗ ✝ ¤ і бюсти загону
  it('плитки: гліф і число — з data-атрибутів, рядок — підказкою', () => {
    const html = resultCardHtml({ turns: 4, killed: 3, aliens: 3, bonus: 170, wounded: [], lost: [] });
    expect(html).toContain('data-g="⧗" data-v="4" title="Ходів: 4"');
    expect(html).toContain('data-g="✝" data-v="3/3" title="Демонів знищено: 3 з 3"');
    expect(html).toContain('data-g="¤" data-v="+170" title="Премія: +170 кр."');
    expect(resultCardHtml({ turns: 4, killed: 0, aliens: 3, bonus: null, wounded: [], lost: [] })).toContain(
      'data-v="—" title="Премія: немає"'
    );
    expect(html).not.toContain('rbusts'); // без загону — без рядка бюстів
  });

  it('бюсти: цілий — позивний, поранений — «✚ N т», загиблий — ✝; видимі знаки не в textContent', () => {
    const html = resultCardHtml(
      {
        turns: 4,
        killed: 3,
        aliens: 3,
        bonus: 170,
        wounded: ['Іван — лікарня: 16 тіків'],
        lost: ['Втрата: рекрут «Крук»'],
        squad: [
          { id: 'p1', callsign: 'Шрам', ticks: 16, dead: false, title: '✚ Іван — лікарня: 16 тіків' },
          { id: 'p2', callsign: 'Крук', ticks: null, dead: true, title: '✝ Втрата: рекрут «Крук»' },
          { id: 'p3', callsign: 'Мла', ticks: null, dead: false, title: 'Ліна «Мла»' },
        ],
      },
      (id) => '<i data-id="' + id + '"></i>'
    );
    expect(html).toContain('<div class="rbusts" aria-hidden="true">');
    expect(html).toContain(
      'class="rb-bust rb-hurt" title="✚ Іван — лікарня: 16 тіків" data-c="✚ 16 т"><span class="rb-pt"><i data-id="p1">'
    );
    expect(html).toContain('class="rb-bust rb-dead" title="✝ Втрата: рекрут «Крук»" data-c="Крук">');
    expect(html).toContain('class="rb-bust rb-ok" title="Ліна «Мла»" data-c="Мла">');
    const box = document.createElement('div');
    box.innerHTML = html;
    expect(box.querySelector('.rbusts')!.textContent).toBe('');
    expect(box.textContent).toBe('Ходів4Демонів знищено3 з 3Премія+170 кр.✚ Іван — лікарня: 16 тіків✝ Втрата: рекрут «Крук»');
  });

  it('без премії — «немає»', () => {
    expect(resultCardHtml({ turns: 2, killed: 1, aliens: 4, bonus: null, wounded: [], lost: [] })).toContain('<b>немає</b>');
  });
});

describe('п29.3: підсумок ходу — привид', () => {
  it('постріл із невидимості — свій рядок; невидимий привид у полі зору не рахується', () => {
    const shade = makeUnit({ id: 'a4', name: 'Привид Шелест', side: 'alien', pos: { x: 7, y: 1 }, kind: 'shadow' });
    const hidden = makeUnit({ id: 'a5', name: 'Привид Тихун', side: 'alien', pos: { x: 8, y: 1 }, kind: 'shadow' });
    shade.revealed = true;
    const events: GameEvent[] = [{ type: 'unveil', unitId: 'a4' }, shot('a4', 'p1', false)];
    expect(summarizeAlienTurn(events, [...units, shade, hidden], new Set(['5,1', '7,1', '8,1']))).toEqual([
      'Пострілів по загону: 1, влучань: 0',
      '◌ Привид Шелест вистрілив із невидимості',
      'Демонів у полі зору: 2',
    ]);
  });
});

describe('п29.4 (аудит PR #613): генератор у підсумку ходу демонів', () => {
  it('знищений генератор — «✝ Генератор знищено»', () => {
    const gen = makeGenerator({ x: 3, y: 3 });
    gen.alive = false;
    gen.hp = 0;
    const lines = summarizeAlienTurn([{ type: 'death', unitId: 'gen', killerId: 'a1' }], [gen], new Set());
    expect(lines).toContain('✝ Генератор знищено');
  });
});

describe('п43.2 (Т.427, ADR-0282): смуга «ХІД ДЕМОНІВ» — значки з числами й бюсти', () => {
  const dom = (html: string): HTMLElement => {
    const d = document.createElement('div');
    d.innerHTML = html;
    return d;
  };
  const portrait = (id: string): string => '<i data-id="' + id + '"></i>';

  it('структура — ті самі числа, що й рядки; бюсти поранених, загиблих і дозорних за id', () => {
    const events: GameEvent[] = [
      shot('p1', 'a1', false),
      shot('a1', 'p1', true, 3),
      shot('a2', 'p2', true, 9),
      { type: 'death', unitId: 'p2', killerId: 'a2' },
      { type: 'grenade', unitId: 'a3', center: { x: 1, y: 1 }, hits: [{ unitId: 'p1', damage: 2 }], bomb: true },
    ];
    const s = alienTurnSummary(events, units, new Set(['5,1']));
    expect(s).toMatchObject({ shots: 2, hits: 2, blasts: 1, seen: 1, unveiled: [] });
    expect(s.wounded).toEqual([{ id: 'p1', hp: 5, line: 'Іван: −5 HP', objective: false }]);
    expect(s.dead).toEqual([{ id: 'p2', line: '✝ Олена загинула', objective: false }]);
    expect(s.watch).toEqual([{ id: 'p1', hit: false, line: 'Дозор: Іван — промах' }]);
    expect(s.lines).toEqual(summarizeAlienTurn(events, units, new Set(['5,1'])));
    const strip = dom(turnStripHtml(s, portrait));
    const chips = [...strip.querySelectorAll<HTMLElement>('.ts-chip')].map((c) => [c.dataset.g, c.dataset.v, c.title]);
    expect(chips).toEqual([
      ['⌖', '2/2', 'Пострілів по загону: 2, влучань: 2'],
      ['✹', '1', 'Вибухів підривників: 1'],
      ['◉', '1', 'Демонів у полі зору: 1'],
    ]);
    const busts = [...strip.querySelectorAll<HTMLElement>('.ts-bust')].map((b) => [
      b.className,
      b.dataset.m,
      b.title,
      b.querySelector('i')!.dataset.id,
    ]);
    expect(busts).toEqual([
      ['ts-bust ts-hurt', '−5', 'Іван: −5 HP', 'p1'],
      ['ts-bust ts-dead', '✝', '✝ Олена загинула', 'p2'],
      ['ts-bust ts-wmiss', '✗', 'Дозор: Іван — промах', 'p1'],
    ]);
    expect(strip.textContent).toBe(''); // видимі знаки — з CSS: textContent смуги — лише рядки підсумку
  });

  it('без пострілів — «⌖ 0»; привиди з невидимості — значок ◌ з числом, імена — підказкою; дозор з влучанням — ✓', () => {
    const ghost = makeUnit({ id: 'a9', name: 'Привид <1>', side: 'alien', pos: { x: 9, y: 9 } });
    const events: GameEvent[] = [{ type: 'unveil', unitId: 'a9' } as GameEvent, shot('p1', 'a1', true, 2)];
    const s = alienTurnSummary(events, [...units, ghost], new Set());
    const strip = dom(turnStripHtml(s, portrait));
    const chips = [...strip.querySelectorAll<HTMLElement>('.ts-chip')].map((c) => [c.dataset.g, c.dataset.v, c.title]);
    expect(chips).toEqual([
      ['⌖', '0', 'Демони не атакували.'],
      ['◌', '1', '◌ Привид <1> вистрілив із невидимості'],
      ['◉', '0', 'Демонів у полі зору: 0'],
    ]);
    expect(strip.querySelector<HTMLElement>('.ts-whit')!.dataset.m).toBe('✓');
  });

  it('аудит PR #806: генератор «Оборони» — значок «✝» без бюста', () => {
    const gen = makeGenerator({ x: 3, y: 3 });
    const s = alienTurnSummary([{ type: 'death', unitId: gen.id, killerId: 'a1' }], [...units, gen], new Set());
    const strip = dom(turnStripHtml(s, portrait));
    expect(strip.querySelector('.ts-bust')).toBeNull();
    const obj = strip.querySelector<HTMLElement>('.ts-obj')!;
    expect([obj.dataset.v, obj.title]).toEqual(['✝', s.dead[0]!.line]);
  });
});

describe('bannerParts і resultBannerHtml: заголовок вікна результату (п43.3)', () => {
  it('до « — » — заголовок; наслідки (загроза, довіра, повтор, кредити) — видимим рядком', () => {
    expect(bannerParts('ЗАЧИЩЕНО ✓ — загін повернувся на базу (4 уцілілих)')).toEqual({
      head: 'ЗАЧИЩЕНО ✓',
      rest: 'загін повернувся на базу (4 уцілілих)',
      shown: false,
    });
    expect(bannerParts('ШТУРМ ВІДБИТО ✓')).toEqual({ head: 'ШТУРМ ВІДБИТО ✓', rest: '', shown: false });
    expect(bannerParts('РАЙОН НЕ ВТРИМАНО ✗ — загроза +10, довіра −15').shown).toBe(true);
    expect(bannerParts('ІНЦИДЕНТ ПРОВАЛЕНО ✗ — довіра району −15').shown).toBe(true);
    expect(bannerParts('БРАМА РОЗРИВУ ВСТОЯЛА ✗ — повтор через добу').shown).toBe(true);
    expect(bannerParts('ШТУРМ НЕ ВІДБИТО ✗ — втрачено 30 % кредитів і половину складу').shown).toBe(true);
    expect(bannerParts('ЗАГІН ВТРАЧЕНО ✗ — зонд Розриву лишається активним')).toMatchObject({ head: 'ЗАГІН ВТРАЧЕНО ✗', shown: false });
  });

  it('textContent банера — повний текст, як до п43.3; підказка — теж повний текст', () => {
    for (const b of [
      'ЗАЧИЩЕНО ✓ — загін повернувся на базу (4 уцілілих)',
      'РАЙОН НЕ ВТРИМАНО ✗ — загроза +10, довіра −15',
      'МІСТО ВТРИМАНО ✓',
    ]) {
      const box = document.createElement('div');
      box.innerHTML = resultBannerHtml(true, b);
      expect(box.textContent).toBe(b);
      expect(box.querySelector('.banner')!.getAttribute('title')).toBe(b);
    }
    const lose = document.createElement('div');
    lose.innerHTML = resultBannerHtml(false, 'РАЙОН НЕ ВТРИМАНО ✗ — загроза +10, довіра −15');
    expect(lose.querySelector('.banner.lose .rb-head')!.textContent).toBe('РАЙОН НЕ ВТРИМАНО ✗');
    expect(lose.querySelector('.rb-rest.rb-line')!.textContent).toBe(' — загроза +10, довіра −15');
    const win = document.createElement('div');
    win.innerHTML = resultBannerHtml(true, 'ЗАЧИЩЕНО ✓ — загін повернувся на базу (4 уцілілих)');
    expect(win.querySelector('.rb-rest.r-sr')).not.toBeNull();
  });
});
