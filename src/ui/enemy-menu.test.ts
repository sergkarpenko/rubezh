// Т.131 (ADR-0120): меню на ворогові — дані картки, HTML і місце біля клітинки демона.
import { describe, expect, it } from 'vitest';
import { GRENADE_AP_COST, GRENADE_RANGE, calculateHitChance, createGame, makeUnit, type GameState, type Unit } from '../core/combat';
import {
  ANCHOR_FACE_STYLE,
  ENEMY_FACES,
  ENEMY_PORTRAIT_SIZE,
  FACE_SCALE,
  INTENT_TEXT,
  MENU_SHOTS,
  enemyFaceStyle,
  enemyPortraitCell,
  enemyMenuHtml,
  enemyMenuPlace,
  enemyMenuView,
} from './enemy-menu';
import { ENEMY_KINDS, ENEMY_NAMES, makeEnemy } from '../core/enemies';
import { FACE_ORDER, LOOK_AS } from '../core/render-core';
import { MACHINE_GUN, SHOTGUN } from '../core/weapons';
import { createIncidentMission } from '../core/mission';
import { createParty } from '../core/save';
import { objectiveOf } from '../core/objective';

function game(shooterAt: { x: number; y: number }, alienAt: { x: number; y: number }, blocked: string[] = []): GameState {
  const map = { width: 20, height: 20, blocked: new Set(blocked) };
  const s = makeUnit({ id: 's1', name: 'Олена', side: 'player', pos: shooterAt, firingAccuracy: 0.65 });
  const a = makeUnit({ id: 'a1', name: 'Демон Карх', side: 'alien', pos: alienAt, hp: 4 });
  return createGame({ map, units: [s, a], items: { s1: { medkit: false, grenade: true } } });
}
const unit = (st: GameState, id: string): Unit => st.units.find((u) => u.id === id)!;

describe('п17.2: меню на ворогові — типи ворогів (рішення власника «А. Окремий рядок»)', () => {
  const view = (kind: 'demon' | 'hound' | 'golem' | 'eye'): string => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    const e = makeEnemy(kind, 'a2', 0, { x: 6, y: 6 });
    st.units.push(e);
    return enemyMenuHtml(enemyMenuView(st, e, undefined));
  };
  it('п17.5 (рішення власника «А. Мініатюра типу»): у шапці — кадр «стій» свого ряду атласа', () => {
    for (const [kind, row] of [
      ['demon', 1],
      ['hound', 2],
      ['golem', 3],
      ['eye', 4],
    ] as const) {
      const h = view(kind);
      expect(h).toContain('<span class="em-face" data-kind="' + kind + '"');
      const y = -Math.round((row * 96 + 33) * FACE_SCALE);
      // п21.5: мініатюра — другий (запасний) шар під бюстом, зсунута в колі 40 px
      expect(enemyFaceStyle(kind, 'X')).toContain(',-11px ' + y + 'px');
      expect(h.indexOf('em-face')).toBeLessThan(h.indexOf('em-name')); // мініатюра — перед назвою
    }
    // п21.5 (ADR-0179): бюст — перший шар; ряд — тип, стовпець — місце імені в пулі по колу
    // п29.6 (ADR-0240): у кожного типу — свій ряд бюстів (FACE_ORDER; боси — у кінці, одне обличчя)
    for (const kind of FACE_ORDER) {
      const row = FACE_ORDER.indexOf(LOOK_AS[kind]);
      ENEMY_NAMES[kind].forEach((n, i) => {
        const name = ENEMY_KINDS[kind].name + ' ' + n;
        expect(enemyPortraitCell(kind, name)).toEqual({ col: i % ENEMY_FACES, row });
        const st = enemyFaceStyle(kind, name);
        expect(st).toMatch(/^background-image:url\([^)]*enemy-portraits[^)]*\),url\([^)]*units-atlas/);
        expect(st).toContain('background-size:160px 560px,448px 1088px;'); // п30.9 (ADR-0254): 11 рядів бюстів; п31.5 (Т.330): 13 рядів атласа; п31.6 (Т.331): 14; п36.8 (Т.374): 12 і 15; п63.4 (Т.617): 13 і 16; п70.4 (Т.669): 14 і 17
        expect(st).toContain('background-position:' + -(i % 4) * ENEMY_PORTRAIT_SIZE + 'px ' + -row * ENEMY_PORTRAIT_SIZE + 'px,');
      });
      expect(enemyPortraitCell(kind, ENEMY_KINDS[kind].name + ' Хтось')).toEqual({ col: 0, row }); // поза пулом
      if (ENEMY_NAMES[kind].length > 5)
        expect(enemyPortraitCell(kind, ENEMY_KINDS[kind].name + ' ' + ENEMY_NAMES[kind][5] + ' 2').col).toBe(1); // ім'я + коло (у боса одне ім'я)
    }
    expect(view('golem')).toMatch(/data-kind="golem" data-face="\d"/);
    // ворог без поля `kind` (демон ядра) — ряд демона
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    expect(enemyMenuView(st, unit(st, 'a1'), undefined).kind).toBe('demon');
  });

  it('демон — як раніше: шкода й дальність, без нових рядків', () => {
    const h = view('demon');
    expect(h).toContain('>Шкода 2–5 · дальність 12</div>');
    expect(h).not.toContain('Лише');
    expect(h).not.toContain('Броня');
    expect(enemyMenuView(game({ x: 2, y: 2 }, { x: 5, y: 2 }), makeEnemy('demon', 'a1', 0, { x: 1, y: 1 }), undefined)).toMatchObject({
      only: null,
      armor: 0,
    });
  });
  it('гончак — «впритул» замість дальності', () => {
    const h = view('hound');
    expect(h).toContain('>Гончак '); // п21.5: «Гончак <ім'я>» (ADR-0179)
    expect(h).toContain('>Шкода 3–6 · впритул</div>');
    expect(h).not.toContain('Лише');
  });
  it('голем — рядок броні', () => {
    const h = view('golem');
    expect(h).toContain('>Шкода 3–6 · дальність 8</div>');
    expect(h).toContain('<div class="em-line">Броня 2: −2 від влучання</div>');
  });
  it('око — рядок «Лише прицільний»', () => {
    const h = view('eye');
    expect(h).toContain('>Шкода 3–7 · дальність 16</div>');
    expect(h).toContain('<div class="em-line">Лише прицільний</div>');
    expect(h).not.toContain('Броня');
  });
});

describe('enemyMenuView', () => {
  it('без бійця — картка лише з інформацією про демона', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    const a = unit(st, 'a1');
    const v = enemyMenuView(st, a, undefined);
    expect(v).toMatchObject({ id: 'a1', name: 'Демон Карх', hp: 4, maxHp: 10, weapon: a.weapon.name, weaponRange: a.weapon.range });
    expect(v.shooter).toBeNull();
    expect(enemyMenuHtml(v)).toContain('Виберіть бійця');
    expect(enemyMenuHtml(v)).not.toContain('<button');
  });

  it('п20.2 (ADR-0166): бій з укриттям — шанс кнопок з укриттям цілі (низька перешкода між ними — пів ×0,75)', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    st.cover = true;
    st.map = { ...st.map, low: new Set(['4,2']) };
    const s = unit(st, 's1');
    const v = enemyMenuView(st, unit(st, 'a1'), s);
    for (const shot of v.shooter!.shots) expect(shot.chancePct).toBe(Math.round(calculateHitChance(s, shot.mode, 'half') * 100));
    expect(enemyMenuHtml(v)).toContain('>Швидкий</span><span class="em-meta">3 AP · ~39%<'); // 0,65 × 0,8 × 0,75
  });

  it('постріли — у порядку плиток 1–3, AP і шанс з ядра; доступна граната', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    const s = unit(st, 's1');
    const v = enemyMenuView(st, unit(st, 'a1'), s);
    expect(v.shooter!.dist).toBe(3);
    expect(v.shooter!.shots.map((x) => x.mode)).toEqual([...MENU_SHOTS]);
    for (const shot of v.shooter!.shots) {
      expect(shot.ap).toBe(s.weapon.modes[shot.mode].apCost);
      expect(shot.shots).toBe(s.weapon.modes[shot.mode].shots);
      expect(shot.chancePct).toBe(Math.round(calculateHitChance(s, shot.mode) * 100));
      expect(shot.block).toBeNull();
    }
    expect(v.shooter!.grenade).toBeNull();
    const html = enemyMenuHtml(v);
    expect(html).not.toContain('disabled');
    expect(html).toContain('>Швидкий</span><span class="em-meta">3 AP · ~52%<');
    expect(html).toContain('>Черга</span><span class="em-meta">4 AP · 3×~33%<');
    expect(html).toContain('>Граната</span><span class="em-meta">' + GRENADE_AP_COST + ' AP · зона<');
    expect(html).toContain('HP 4/10');
    expect(html).toContain('width:40%');
  });

  it('причини: мало AP — для кожного режиму окремо; без гранати — «без гранат»', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    const s = unit(st, 's1');
    s.ap = 4; // швидкий 3 і черга 4 — так, прицільний 5 — ні
    st.items!.s1.grenade = false;
    const v = enemyMenuView(st, unit(st, 'a1'), s);
    expect(v.shooter!.shots.map((x) => x.block)).toEqual([null, 'ap', null]);
    expect(v.shooter!.grenade).toBe('none');
    s.ap = 3;
    st.items!.s1.grenade = true;
    expect(enemyMenuView(st, unit(st, 'a1'), s).shooter!.grenade).toBe('ap'); // граната 4 AP
    const html = enemyMenuHtml(enemyMenuView(st, unit(st, 'a1'), s));
    expect(html).toContain('data-act="aimed" disabled><span class="em-lbl">Прицільний</span><span class="em-meta">мало AP<');
    expect(html).toContain('data-act="snap"><span');
  });

  it('п20.4 (ADR-0168, аудит Vibe PR #531): режим, якого зброя стрільця не має, — «немає в зброї» (раніше за AP і дальність)', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    const s = unit(st, 's1');
    s.weapon = SHOTGUN;
    expect(enemyMenuView(st, unit(st, 'a1'), s).shooter!.shots.map((x) => x.block)).toEqual([null, 'mode', 'mode']);
    s.ap = 0;
    s.weapon = MACHINE_GUN;
    expect(enemyMenuView(st, unit(st, 'a1'), s).shooter!.shots.map((x) => x.block)).toEqual(['mode', 'mode', 'ap']);
    const html = enemyMenuHtml(enemyMenuView(st, unit(st, 'a1'), s));
    expect(html).toContain('data-act="snap" disabled><span class="em-lbl">Швидкий</span><span class="em-meta">немає в зброї<');
  });

  it('далеко і немає лінії — для пострілів і гранати; дальність гранати менша за дальність зброї', () => {
    const far = game({ x: 0, y: 0 }, { x: 19, y: 0 });
    const s = unit(far, 's1');
    expect(19).toBeGreaterThan(s.weapon.range);
    const v = enemyMenuView(far, unit(far, 'a1'), s);
    expect(v.shooter!.shots.every((x) => x.block === 'range')).toBe(true);
    expect(v.shooter!.grenade).toBe('range');
    // у дальності зброї, але далі за кидок
    const mid = game({ x: 0, y: 0 }, { x: GRENADE_RANGE + 1, y: 0 });
    const vm = enemyMenuView(mid, unit(mid, 'a1'), unit(mid, 's1'));
    expect(vm.shooter!.shots.every((x) => x.block === null)).toBe(true);
    expect(vm.shooter!.grenade).toBe('range');
    // стіна між бійцем і демоном
    const wall = game({ x: 2, y: 2 }, { x: 6, y: 2 }, ['4,2']);
    const vw = enemyMenuView(wall, unit(wall, 'a1'), unit(wall, 's1'));
    expect(vw.shooter!.shots.every((x) => x.block === 'los')).toBe(true);
    expect(vw.shooter!.grenade).toBe('los');
    expect(enemyMenuHtml(vw)).toContain('немає лінії');
  });

  it('назва демона в HTML екранується', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    unit(st, 'a1').name = '<b>"x"&';
    expect(enemyMenuHtml(enemyMenuView(st, unit(st, 'a1'), undefined))).toContain('&lt;b&gt;&quot;x&quot;&amp;');
  });
});

describe('enemyMenuPlace', () => {
  const field = { left: 10, top: 20, width: 400, height: 400 };
  const cellAt = (x: number, y: number) => ({ left: 10 + x * 20, top: 20 + y * 20, width: 20, height: 20 });

  it('праворуч від клітинки, центр по висоті', () => {
    expect(enemyMenuPlace(cellAt(2, 10), field, 200, 100)).toEqual({ left: 76, top: 180, side: 'right', covers: false });
  });
  it('біля правого краю — ліворуч; біля верху і низу — притиснута до меж поля', () => {
    expect(enemyMenuPlace(cellAt(15, 0), field, 200, 100)).toEqual({ left: 104, top: 20, side: 'left', covers: false });
    expect(enemyMenuPlace(cellAt(15, 19), field, 200, 100)).toEqual({ left: 104, top: 320, side: 'left', covers: false });
  });
  it('ні праворуч, ні ліворуч — під клітинкою, а внизу поля — над нею', () => {
    expect(enemyMenuPlace(cellAt(9, 2), field, 250, 100)).toEqual({ left: 75, top: 86, side: 'below', covers: false });
    expect(enemyMenuPlace(cellAt(9, 17), field, 250, 100)).toEqual({ left: 75, top: 254, side: 'above', covers: false });
  });
  it('ніде цілком — на ширшому боці, у межах поля', () => {
    const p = enemyMenuPlace(cellAt(12, 9), field, 250, 250);
    expect(p.side).toBe('left');
    expect(p.covers).toBe(true); // накриває клітинку демона — battle.ts пробує компактну картку
    expect(p.left).toBe(10);
    expect(p.top).toBe(85);
  });

  it('аудит PR #444: компактна картка на полях 330–400 px (вікно 1100 × 540, телефон) не накриває демона в жодній клітинці', () => {
    let covers = 0;
    for (let size = 330; size <= 400; size++) {
      const f = { left: 0, top: 0, width: size, height: size };
      const k = size / 20;
      for (let y = 0; y < 20; y++)
        for (let x = 0; x < 20; x++) {
          const cell = { left: x * k, top: y * k, width: k, height: k };
          // 224 × 167 — повна картка, 224 × 121 — компактна (виміри Т.131 у Chrome, Inter і DejaVu Sans)
          if (enemyMenuPlace(cell, f, 224, 167).covers && enemyMenuPlace(cell, f, 224, 121).covers) covers++;
        }
    }
    expect(covers).toBe(0);
  });
});

// п23.6 (ADR-0197; аудит PR #560): якір Розриву в меню на ворогові — правило підкріплення замість рядка
// шкоди, броня, обличчя-вир кодом; звичайний ворог — як раніше (anchor: null).
describe('п23.6: меню на якорі Розриву', () => {
  const anchorMission = () => {
    const party = createParty(42);
    party.campaign.incidents.list = [{ id: 'incident1', type: 'якір', region: 'north', pos: { x: 7, y: 3 }, spawnedAt: 0, expiresAt: 720 }];
    return createIncidentMission(party.geo, party.campaign.incidents, 'incident1');
  };
  it('рядок «Нерухомий, не стріляє · кличе демона кожні 3 ходи (покликано з 2)», броня 1, без «Шкода»', () => {
    const m = anchorMission();
    const a = m.state.units.find((u) => u.anchor === true)!;
    const v = enemyMenuView(m.state, a, undefined);
    expect(v.anchor).toEqual({ every: 3, max: 2, called: 0 });
    const html = enemyMenuHtml(v);
    expect(html).toContain('<div class="em-line em-rule em-anchor">Нерухомий, не стріляє · кличе демона кожні 3 ходи (0 з 2)</div>');
    expect(html).toContain('Броня 1: −1 від влучання');
    expect(html).not.toContain('Шкода');
    expect(html).toContain(ANCHOR_FACE_STYLE);
    objectiveOf(m.state, 'anchor')!.called = 1;
    expect(enemyMenuHtml(enemyMenuView(m.state, a, undefined))).toContain('(1 з 2)');
  });
  it('демон місії інциденту — звичайна картка (anchor: null)', () => {
    const m = anchorMission();
    const d = m.state.units.find((u) => u.side === 'alien' && u.anchor !== true)!;
    const v = enemyMenuView(m.state, d, undefined);
    expect(v.anchor).toBeNull();
    expect(enemyMenuHtml(v)).toContain('Шкода');
  });
});

// п26.5 (ADR-0217; рішення власника «Так, ці тексти»): рядок наміру — як значок над ворогом; бонус балкона в шансі
describe('п26.5: рядок наміру і балкон у меню на ворогові', () => {
  it('дозор — «У дозорі», відступ — «Відступає», обидва — два рядки, без наміру — рядків немає', () => {
    const st = game({ x: 2, y: 2 }, { x: 8, y: 2 });
    const a = unit(st, 'a1');
    expect(enemyMenuView(st, a, undefined).intent).toEqual([]);
    expect(enemyMenuHtml(enemyMenuView(st, a, undefined))).not.toContain('em-intent');
    a.overwatch = true;
    const w = enemyMenuHtml(enemyMenuView(st, a, undefined));
    expect(w).toContain('data-intent="watch"');
    expect(w).toContain(INTENT_TEXT.watch);
    expect(INTENT_TEXT.watch).toBe('◉ У дозорі: стріляє по тих, хто рухається в його огляді');
    a.retreat = 'on';
    const both = enemyMenuHtml(enemyMenuView(st, a, undefined));
    expect(both).toContain(INTENT_TEXT.retreat);
    expect(both.indexOf(INTENT_TEXT.retreat)).toBeLessThan(both.indexOf(INTENT_TEXT.watch)); // аудит PR #585: обидва рядки
    expect(INTENT_TEXT.retreat).toBe('↩ Відступає: поранений, ховається за укриття');
  });

  it('стрілець на балконі — шанс кнопок з BALCONY_ACCURACY (як у ядрі)', () => {
    const st = game({ x: 2, y: 2 }, { x: 8, y: 2 });
    const s = unit(st, 's1');
    const before = enemyMenuView(st, unit(st, 'a1'), s).shooter!.shots[0].chancePct;
    st.map = { ...st.map, balconies: new Set(['2,2']) };
    const after = enemyMenuView(st, unit(st, 'a1'), s).shooter!.shots[0].chancePct;
    expect(after).toBe(Math.round(calculateHitChance(s, 'snap', undefined, undefined, 0.1) * 100));
    expect(after).toBeGreaterThan(before);
  });
});

describe('п29.3: меню на ворогові — «Оберіг» і заклинач', () => {
  it('«Оберіг» на ворогові — рядок із залишком; заклинач — рядок чар замість шкоди', () => {
    const st = game({ x: 2, y: 2 }, { x: 5, y: 2 });
    const d = makeEnemy('demon', 'a2', 0, { x: 6, y: 6 });
    st.units.push(d);
    expect(enemyMenuView(st, d, undefined).ward).toBe(0);
    expect(enemyMenuHtml(enemyMenuView(st, d, undefined))).not.toContain('Оберіг');
    d.ward = 3;
    expect(enemyMenuHtml(enemyMenuView(st, d, undefined))).toContain('◈ «Оберіг»: поглине ще 3');
    const c = makeEnemy('caster', 'a3', 0, { x: 7, y: 6 });
    st.units.push(c);
    const h = enemyMenuHtml(enemyMenuView(st, c, undefined));
    expect(h).toContain('Не стріляє · «Оберіг» 4 і лікування +3 своїм на 6 клітинок');
    expect(h).not.toContain('Шкода');
  });
});

// #1153 (рішення власника «Усі вороги»): на стислій картці (battle.css) лишається рядок особливого правила — em-rule
describe('#1153: рядок особливого правила ворога — em-rule', () => {
  const card = (kind: Parameters<typeof makeEnemy>[0]): string[] => {
    const foe = makeEnemy(kind, 'e', 0, { x: 5, y: 5 });
    const st = createGame({ map: { width: 20, height: 20, blocked: new Set() }, units: [foe] });
    return [...enemyMenuHtml(enemyMenuView(st, foe, undefined)).matchAll(/class="em-line em-rule[^>]*>([^<]*)/g)].map((m) => m[1]);
  };
  it.each([
    ['weaver', /^Тенета 3 × 3/],
    ['blinker', /^Стриб/],
    ['caster', /^Не стріляє/],
    ['queen', /^Нерухома/],
    ['warden', /^Промінь/],
    ['avatar', /^Промінь/],
  ] as const)('%s — один рядок правила', (kind, text) => {
    expect(card(kind)).toEqual([expect.stringMatching(text)]);
  });
  it('звичайний ворог — без рядка правила (шкода — не правило)', () => {
    expect(card('demon')).toEqual([]);
  });
});
