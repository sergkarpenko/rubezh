// @vitest-environment jsdom
// src/ui/workshop-panel.test.ts — п25.4 (ADR-0210): картки «Кузні» й «Алхімічної» на картині бази. Історія правил —
// П11.6 (замовлення, черга з одним активним, склад), П12.5 (числовий ефект до замовлення), Т.29 (ціни за пресетом),
// п18.5 («Пробивний заряд»), п19.4 (перехоплювач з вибором ангара), п22.7 (казан → «Алхімічна»), п23.2 (бонуси
// «Порт» і «Промзона»): ті самі правила, тепер — у картках. Справжнє ядро і справжня картина (createBaseView).
import { enemyFaceStyle } from './enemy-menu';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createParty, type Party } from '../core/save';
import { sciencePrice } from '../core/campaign';
import { HEAVY_ARMOR_AP_PENALTY, INTERCEPTOR_COST, LOOT_IDS, WORKSHOP_CATALOG, workshopTick } from '../core/workshop';
import { HEAL_AMOUNT } from '../core/combat';
import { REGION_IDS } from '../core/regions';
import { addFighter } from '../core/intercept';
import { ALL_FORGE_WEAPONS } from '../core/weapons';
import { createBaseView, type BaseViewDeps } from './base-view';
import { FORGE_GROUPS, brewBlockReason, brewTicksFor, forgeGroupOf, itemState, trophyListText } from './workshop-panel';
import { ticksText } from './text';

const BODY =
  '<section id="geo-panel"><div id="geo-stage"><div id="geo-view"><button id="geo-view-city"></button>' +
  '<button id="geo-view-base"></button></div><canvas id="geo"></canvas><div id="base-view" class="hidden"></div></div>' +
  '<div id="ictx" class="hidden"></div></section>';

let party: Party;
let busy: boolean;
let journal: ReturnType<typeof vi.fn>;
const q = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
// п44.2 (ADR-0284): склад — значки з числом; назва з числом — у aria-label значка
const chips = (sel: string): (string | null)[] => [...q(sel).querySelectorAll('.rc-chip')].map((c) => c.getAttribute('aria-label'));
const b = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
const sci = (spec: 'researcher' | 'alchemist' | 'mechanic', done: number, id = 'в1') => ({ id, name: 'Зінаїда', spec, done });

function view(): ReturnType<typeof createBaseView> {
  const v = createBaseView({
    getParty: () => party,
    busy: () => busy,
    journal: journal as BaseViewDeps['journal'],
    renderAll: () => v.render(),
    showFighters: vi.fn(),
    store: { read: () => 'base', write: () => {} },
  });
  v.place(false);
  return v;
}
const openForge = (): ReturnType<typeof createBaseView> => {
  const v = view();
  v.select(1);
  return v;
};

// п23.2 (ADR-0193): ціни й тіки пресета без бонусів «Порт» і «Промзона» (довіра нижче порога) — бонуси окремим тестом
function plain(p: Party): Party {
  p.campaign.regions.west.trust = 74;
  p.campaign.regions.east.trust = 74;
  return p;
}

beforeEach(() => {
  document.body.innerHTML = BODY;
  party = plain(createParty(42));
  busy = false;
  journal = vi.fn();
});

describe('п25.4: картка «Кузні» — вкладки, плитки, обраний виріб', () => {
  // п29.10 (ADR-0244): «Спорядження» — дев'ять виробів (і легка броня та глушник), «Зброя» — п'ять, «Модулі» — три
  it('широка картка; «Спорядження» — десять виробів (з «Жайвором», «Кротом» і «Борсуком»), «Зброя» — п’ять з іконками, «Модулі»; панелі «Кузня» немає', () => {
    openForge();
    expect(q('#bv-card').dataset.room).toBe('forge');
    // Т.636 (варіант А власника): один ряд вкладок з картинками, «Перехоплювач» — четверта, за рискою
    expect([...document.querySelectorAll('.rc-ftabs button')].map((x) => x.textContent)).toEqual([
      'Спорядження',
      'Зброя',
      'Модулі',
      'Перехоплювач',
      'Здобич', // п75.4
    ]);
    expect(document.querySelectorAll('.rc-ftabs [role="tab"] .rc-tab-ic > *')).toHaveLength(5);
    expect(document.querySelectorAll('.rc-ftabs .rc-tab-sep + #rc-fgrp-3')).toHaveLength(1);
    expect(document.querySelectorAll('[role="tablist"]')).toHaveLength(1);
    expect(FORGE_GROUPS[0].ids).toEqual([
      'medkit',
      'grenade',
      'optics',
      'armor',
      'light-armor',
      'breach-charge',
      'jammer',
      'skylark',
      'mole',
      'robot',
    ]);
    expect(document.getElementById('interceptor-order')).toBeNull(); // одна «Замовити» — обраного виробу загону
    expect([...document.querySelectorAll('.rc-tile')].map((x) => x.id)).toEqual(FORGE_GROUPS[0].ids.map((id) => 'rc-itm-' + id));
    // п44.2 (ADR-0284, плитка Б): картинка й рядок стану — замок; назва й «не досліджено» — у підказці й aria-label
    expect(q('#rc-itm-medkit .rc-s').textContent).toBe('🔒 ' + WORKSHOP_CATALOG.medkit.cost + ' кр.'); // Т.636: і ціна
    // ADR-0362 EARS 9: і число бійців без гелю
    expect(q('#rc-itm-medkit').getAttribute('aria-label')).toBe(
      'Регенеративний гель, не досліджено, ' + WORKSHOP_CATALOG.medkit.cost + ' кр., Потрібне бійцям: ' + party.roster.soldiers.length
    );
    expect(q('#rc-itm-medkit').title).toBe('Регенеративний гель');
    expect(document.querySelectorAll('.rc-tile .itm-icon[aria-hidden="true"]')).toHaveLength(FORGE_GROUPS[0].ids.length);
    b('rc-fgrp-1').click();
    expect(document.querySelectorAll('.rc-tile')).toHaveLength(ALL_FORGE_WEAPONS.length);
    expect(document.querySelectorAll('.rc-tile .wpn-icon')).toHaveLength(ALL_FORGE_WEAPONS.length);
    // п29.10: склад — і зброя з модулем (`modded`)
    party.workshop.store.launcher = 1;
    party.workshop.modded = { jet: { scope: 2 } };
    b('rc-fgrp-0').click();
    expect(chips('#forge-store')).toEqual(['Гранатомет «Грім» 1', 'Паромет «Гейзер» + Приціл 2']);
    // п45.3 (ADR-0285, #826): де видати — підказкою рядка «Склад», не рядком під значками
    expect(q('#forge-store').title).toBe('Видача — перед вильотом і в ростері «Загону»');
    expect(q('#forge-store').textContent).not.toContain('видача');
    b('rc-fgrp-2').click();
    expect([...document.querySelectorAll('.rc-tile')].map((x) => x.id)).toEqual(['rc-itm-scope', 'rc-itm-mag', 'rc-itm-long-barrel']); // п65.3: «Бронеплити» — у «Перехоплювачі»
    expect(document.getElementById('workshop')).toBeNull();
  });

  // п75.4 (ADR-0352 п. 8, 13): п'ята вкладка — шість виробів; ціна в трофеях — обличчями, слова — aria-label
  it('«Здобич»: шість плиток без замків, ціна обличчям із числом, бракує трофеїв — словами; є — замовляється', () => {
    openForge();
    b('rc-fgrp-4').click();
    expect([...document.querySelectorAll('.rc-tile')].map((x) => x.id)).toEqual(LOOT_IDS.map((id) => 'rc-itm-' + id));
    expect(document.querySelectorAll('.rc-tile.lock')).toHaveLength(0);
    expect(document.querySelectorAll('.rc-tile .itm-icon[data-loot]')).toHaveLength(6);
    expect(document.querySelectorAll('#rc-fgrp-4 .itm-icon[data-loot]')).toHaveLength(1);
    b('rc-itm-cloak').click();
    const cost = q('.rc-detail .tr-faces');
    expect(cost.getAttribute('aria-label')).toBe('Трофеї: привид ' + WORKSHOP_CATALOG.cloak.trophies!.shadow);
    expect(cost.textContent).toBe('×' + WORKSHOP_CATALOG.cloak.trophies!.shadow);
    expect(q('.rc-detail .lack-face').getAttribute('style')).toBe(enemyFaceStyle('shadow', ''));
    expect(b('btn-order-cloak').disabled).toBe(true);
    expect(q('.rc-detail .btn-why').textContent).toContain('привид 0 з');
    party.research.trophies.shadow = WORKSHOP_CATALOG.cloak.trophies!.shadow;
    party.econ.money = 500;
    b('rc-fgrp-0').click();
    b('rc-fgrp-4').click();
    b('rc-itm-cloak').click();
    b('btn-order-cloak').click();
    expect(party.workshop.queue.map((o) => o.id)).toEqual(['cloak']);
    expect(party.research.trophies.shadow).toBe(0);
  });

  it('обраний — ефект числом до замовлення, час готовності, «Замовити — C кр.»; не досліджено — вимкнено без повтору причини', () => {
    openForge();
    // ADR-0366 п. 1: «Жайвір» без протоколу — першого дня обрано його, а не замкнений гель
    expect(q('.rc-detail').textContent).toContain('Жайвір');
    b('rc-itm-medkit').click();
    expect(q('.rc-detail').textContent).toContain('+' + HEAL_AMOUNT + ' HP');
    expect(q('.rc-detail').textContent).toContain('Готовність через ' + ticksText(WORKSHOP_CATALOG.medkit.ticks));
    expect(b('btn-order-medkit').disabled).toBe(true);
    expect(document.querySelector('.rc-detail .btn-why')).toBeNull(); // «не досліджено» — у плашці
    party.research.completed.push('armor');
    b('rc-itm-armor').click();
    const s = party.roster.soldiers[0];
    expect(q('.rc-detail').textContent).toContain('(AP ' + s.maxAp + ' → ' + (s.maxAp - HEAVY_ARMOR_AP_PENALTY) + ')'); // п29.9
    expect(b('btn-order-armor').textContent).toBe('Замовити — ' + WORKSHOP_CATALOG.armor.cost + ' кр.');
    expect(b('btn-order-armor').disabled).toBe(false);
  });

  // ADR-0362 EARS 9
  it('«кому бракує»: число — на плитці, бюсти саме цих бійців — у рядку назви; нікому — ні числа, ні бюстів', () => {
    const all = party.roster.soldiers;
    party.workshop.store.medkit = 1;
    openForge();
    b('rc-itm-medkit').click();
    expect(q('#rc-itm-medkit > .rc-need').textContent).toBe(String(all.length - 1));
    const busts = (): string[] =>
      [...document.querySelectorAll('.rc-detail .rc-name > .rc-who > i')].map((i) => i.querySelector('clipPath')!.id);
    expect(busts()).toEqual(all.slice(1).map((s) => 'need' + s.id + s.id)); // гель зі складу — першому
    party.workshop.store.medkit = all.length;
    b('rc-fgrp-1').click();
    b('rc-fgrp-0').click();
    b('rc-itm-medkit').click();
    expect(document.querySelector('#rc-itm-medkit > .rc-need')).toBeNull();
    expect(document.querySelector('.rc-who')).toBeNull();
    expect(q('#rc-itm-medkit').getAttribute('aria-label')).not.toContain('Потрібне');
  });

  it('замовлення — оплата одразу; черга: активне з тиками і «далі»; тики доводять до складу — «є 1»', () => {
    party.research.completed.push('medkit', 'armor');
    openForge();
    const before = party.econ.money;
    b('btn-order-medkit').click();
    expect(party.econ.money).toBe(before - WORKSHOP_CATALOG.medkit.cost);
    expect(q('#forge-queue').textContent).toBe('Регенеративний гель — ' + ticksText(WORKSHOP_CATALOG.medkit.ticks));
    b('rc-itm-armor').click();
    b('btn-order-armor').click();
    expect(q('#forge-queue').textContent).toContain('далі: Важка броня');
    party.workshop.queue.pop();
    for (let i = 0; i < WORKSHOP_CATALOG.medkit.ticks; i++) workshopTick(party.workshop);
    b('rc-itm-medkit').click();
    expect(q('#forge-queue').textContent).toBe('порожня — «Кузня» стоїть');
    expect(chips('#forge-store')).toEqual(['Регенеративний гель 1']);
    expect(q('#rc-itm-medkit .rc-s').textContent).toBe(WORKSHOP_CATALOG.medkit.cost + ' кр. · ×1');
  });

  it('склад на старті — «порожній»; у бою «Замовити» вимкнено; помилка ядра — у журнал без кидка', () => {
    party.research.completed.push('medkit');
    openForge();
    expect(q('#forge-store').textContent).toBe('порожній');
    expect(q('#forge-store').hasAttribute('title')).toBe(false);
    const order = b('btn-order-medkit');
    party.econ.money = 0;
    order.click();
    expect(journal).toHaveBeenCalledWith(expect.stringContaining('Недостатньо кредитів'), 'lose', 'base');
    expect(party.workshop.queue).toHaveLength(0);
    busy = true;
    b('rc-fgrp-0').click();
    expect(b('btn-order-medkit').disabled).toBe(true);
  });

  it('«легкий»: броня 30 — у кнопці й списанні', () => {
    party.campaign.preset = 'легкий';
    party.research.completed.push('armor');
    openForge();
    b('rc-itm-armor').click();
    expect(b('btn-order-armor').textContent).toBe('Замовити — 30 кр.');
    const before = party.econ.money;
    b('btn-order-armor').click();
    expect(party.econ.money).toBe(before - 30);
  });

  it('п18.5: «Пробивний заряд» — до протоколу «не досліджено»; без трофея — причина; з трофеєм — замовлення', () => {
    openForge();
    b('rc-itm-breach-charge').click();
    expect(q('.rc-detail').textContent).toContain('Атака по броньованій цілі — без броні (один раз)');
    expect(b('btn-order-breach-charge').disabled).toBe(true);
    party.research.completed.push('rift-anatomy');
    b('rc-itm-breach-charge').click();
    expect(q('.rc-detail .btn-why').textContent).toBe('Бракує трофеїв: гончак 0 з 1');
    party.research.trophies.hound = 1;
    b('rc-itm-breach-charge').click();
    b('btn-order-breach-charge').click();
    expect(party.workshop.queue.map((o) => o.id)).toEqual(['breach-charge']);
    expect(party.research.trophies.hound).toBe(0);
  });

  it('п23.2: з довірою 100 — ціна ×0,8 («Порт») і тіки ×0,75 («Промзона»); перехоплювач — так само', () => {
    party = createParty(42);
    party.research.completed.push('armor');
    openForge();
    b('rc-itm-armor').click();
    expect(b('btn-order-armor').textContent).toBe('Замовити — 48 кр.');
    expect(q('.rc-detail').textContent).toContain('Готовність через 18 тіків');
    b('btn-order-armor').click();
    expect(party.workshop.queue[0]).toMatchObject({ id: 'armor', ticksLeft: 18 });
    b('rc-fgrp-3').click();
    // Т.636: новий перехоплювач — перша плитка вкладки, обрана; опис — його
    expect(q('#rc-itm-interceptor').getAttribute('aria-pressed')).toBe('true');
    expect(q('#rc-itm-interceptor').textContent).toBe('160 кр. · є 1 з 3');
    expect(q('#interceptor-order').textContent).toContain('Новий перехоплювач36 тіків · є 1 з 3');
    expect(b('btn-order-interceptor').textContent).toBe('Замовити — 160 кр.'); // #1057: ціна — на кнопці
    // п44.2 (ADR-0284): у рядку перехоплювача — його готова картинка з «Ангара» (fighter-cards, перша клітинка)
    expect(q('#interceptor-order .rc-fighter').getAttribute('aria-hidden')).toBe('true');
    expect(q('#interceptor-order .rc-fighter').style.backgroundImage).toContain('fighter-cards');
  });

  it('itemState і forgeGroupOf — плашка й вкладка виробу', () => {
    expect(itemState(party, 'medkit')).toEqual({ text: 'не досліджено', cls: 'lock' });
    party.research.completed.push('medkit');
    party.workshop.store.medkit = 2;
    expect(itemState(party, 'medkit')).toEqual({ text: WORKSHOP_CATALOG.medkit.cost + ' кр. · є 2', cls: 'ok' });
    expect(forgeGroupOf('medkit')).toBe(0);
    expect(forgeGroupOf('sniper')).toBe(1);
    expect(forgeGroupOf('scope')).toBe(2);
    expect(forgeGroupOf('gun-module')).toBe(3);
    expect(forgeGroupOf('armor-plates')).toBe(3);
    expect(forgeGroupOf('interceptor')).toBe(3);
    expect(forgeGroupOf('medkit-xl' as never)).toBe(-1);
  });

  it('Т.636: повторний тап активної вкладки не скидає обраного; закрита плитка — ціна і в aria-label', () => {
    openForge();
    b('rc-fgrp-3').click();
    b('rc-itm-gun-module').click();
    expect(b('rc-itm-gun-module').getAttribute('aria-pressed')).toBe('true');
    b('rc-fgrp-3').click();
    expect(b('rc-itm-gun-module').getAttribute('aria-pressed')).toBe('true');
    b('rc-fgrp-0').click();
    b('rc-fgrp-3').click();
    expect(b('rc-itm-interceptor').getAttribute('aria-pressed')).toBe('true');
    const locked = [...document.querySelectorAll<HTMLElement>('.rc-tile.lock')];
    expect(locked.length).toBeGreaterThan(0);
    for (const x of locked) expect(x.getAttribute('aria-label')).toMatch(/не досліджено, \d+ кр\.$/);
  });
});

describe('п19.4: перехоплювач у картці «Кузні» — вибір ангара', () => {
  // #1057 (варіант Б власника): спершу обрати ангар, потім «Замовити — N кр.»; тап по району кредитів не списує
  it('кнопка на кожен район — вибір без оплати; «Замовити» — замовлення в обраний ангар', () => {
    party = createParty(42);
    openForge();
    b('rc-fgrp-3').click();
    const ids = [...document.querySelectorAll('#interceptor-order .rc-hire button')].map((x) => x.id);
    expect(ids).toEqual(REGION_IDS.map((r) => 'btn-fighter-hangar-' + r));
    expect(q('#interceptor-order .sci-eff').textContent).toMatch(/^.* тіків · є 1 з 3$/);
    expect(b('btn-fighter-hangar-west').getAttribute('aria-pressed')).toBe('true'); // перший район, що не вийшов
    expect(b('btn-order-interceptor').textContent).toBe('Замовити — ' + INTERCEPTOR_COST * 0.8 + ' кр.');
    b('btn-fighter-hangar-south').click();
    expect(party.workshop.queue).toHaveLength(0);
    expect(party.econ.money).toBe(300);
    expect(b('btn-fighter-hangar-south').getAttribute('aria-pressed')).toBe('true');
    expect(b('btn-fighter-hangar-west').getAttribute('aria-pressed')).toBe('false');
    b('btn-order-interceptor').click();
    expect(party.workshop.queue.at(-1)).toMatchObject({ id: 'interceptor', region: 'south' });
    expect(party.econ.money).toBe(300 - INTERCEPTOR_COST * 0.8); // п23.2: бонус «Порт» ×0,8 (довіра 100)
    expect(b('btn-fighter-hangar-south').getAttribute('aria-pressed')).toBe('true'); // вибір тримається
    // #1109 (аудит PR #1113): машина в черзі вже займає свій ангар — «Порт» з чергою теж резерв, як «Шпилі» й «Нетрі»
    // (радар вузла з №1)
    party.workshop.queue.push({ id: 'interceptor', ticksLeft: 48, region: 'west' });
    b('rc-itm-armor-plates').click();
    b('rc-itm-interceptor').click(); // перемальовка з новим станом
    expect([...document.querySelectorAll('#interceptor-order .hg-gain')].map((x) => x.textContent)).toEqual([
      'резерв',
      'резерв',
      'сенсор +10',
      'резерв',
    ]);
    expect(q('#interceptor-order .rc-hire').getAttribute('aria-labelledby')).toBe('forge-hangar-lbl');
  });

  it('у бою (busy) — і вибір ангара, і «Замовити» вимкнені', () => {
    party = createParty(42);
    busy = true;
    openForge();
    b('rc-fgrp-3').click(); // вкладки — і в бою
    expect(REGION_IDS.every((r) => b('btn-fighter-hangar-' + r).disabled)).toBe(true);
    expect(b('btn-order-interceptor').disabled).toBe(true);
  });

  it('трьох разом із замовленими — «Замовити» вимкнено з причиною; бракує кредитів — теж; вийшов — «✗»', () => {
    party = createParty(42);
    party.campaign.regions.west.out = true;
    party.econ.money = 100;
    openForge();
    b('rc-fgrp-3').click(); // замовлення — у вкладці «Перехоплювач»
    // Т.636: плитки — новий перехоплювач і обидва модулі; «Замовити» одна — обраної плитки
    expect([...document.querySelectorAll('.rc-tile')].map((x) => x.id)).toEqual([
      'rc-itm-interceptor',
      'rc-itm-gun-module',
      'rc-itm-armor-plates',
      'rc-itm-sensor-mast', // п67.3 (ADR-0329): слот «система»
      'rc-itm-afterburner',
    ]);
    b('rc-itm-gun-module').click();
    expect(document.getElementById('btn-order-interceptor')).toBeNull();
    expect(document.querySelectorAll('#bv-card button.research')).toHaveLength(1);
    b('rc-itm-interceptor').click();
    expect(document.querySelectorAll('#bv-card button.research')).toHaveLength(1);
    expect(b('btn-order-interceptor').disabled).toBe(true);
    expect(b('btn-fighter-hangar-north').disabled).toBe(false); // вибір ангара — і без кредитів
    expect(b('btn-fighter-hangar-north').getAttribute('aria-pressed')).toBe('true'); // «Порт» вийшов — типово наступний
    expect(q('#interceptor-order .btn-why').textContent).toBe('Недостатньо кредитів (ціна 200)');
    expect(b('btn-fighter-hangar-west').textContent).toBe('Порт ✗ сенсор +15'); // #1109: другим рядком — що дасть ангар
    party.econ.money = 1000;
    addFighter(party.intercept, party.geo, 'east');
    party.workshop.queue.push({ id: 'interceptor', ticksLeft: 48, region: 'south' });
    b('rc-itm-armor-plates').click();
    b('rc-itm-interceptor').click(); // перемальовка з новим станом
    expect(b('btn-order-interceptor').disabled).toBe(true);
    expect(q('#interceptor-order .btn-why').textContent).toBe('Перехоплювачів уже 3 разом із замовленими');
  });
});

describe('п25.4: картка «Алхімічної» — черги, склад, рецепти', () => {
  // «Алхімічна» I на місці 3 (поверх 1)
  function openAlchemy(level = 1, place = 2): void {
    party.base.places[place] = { kind: 'alchemy', level };
    view().select(place);
  }

  it('причини з ядра; з алхіміком і трофеєм — «Зварити» ставить варіння; рядок черги', () => {
    expect(brewBlockReason(party, 'stim')).toBe('Немає «Алхімічної» — збудуйте на вільному місці бази');
    openAlchemy();
    expect(q('#bv-card').dataset.room).toBe('alchemy');
    expect(q('#bv-card').textContent).toContain('Варіння · черг 1');
    expect(b('btn-brew-stim').disabled).toBe(true);
    expect(q('#brew-detail .btn-why').textContent).toBe('Немає алхіміка в штаті');
    party.research.scientists.push(sci('alchemist', 0));
    expect(brewBlockReason(party, 'shield')).toBe('«Щит» варить алхімік рівня 2');
    expect(brewBlockReason(party, 'stim')).toBe('Бракує трофеїв: демон 0 з 1');
    party.research.trophies.demon = 1;
    view().select(2);
    b('btn-brew-stim').click();
    expect(party.workshop.brew).toEqual([{ id: 'stim', ticksLeft: 12 }]);
    expect(q('#brew-line-0').textContent).toBe('Стимулятор — ' + ticksText(12));
    expect(chips('#brew-store')).toEqual(['Стимулятор 0', 'Щит 0', 'Еліксир чемпіона 0', 'Димова шашка 0']); // п29.10: і шашка
    expect(document.querySelectorAll('#brew-store .itm-icon, .rc-tile .itm-icon')).toHaveLength(8); // п44.2: картинки рецептів
    expect(document.getElementById('bv-demolish')).not.toBeNull(); // «Алхімічну» зносять
    expect(trophyListText({ champion: 1, demon: 2 })).toBe('демон 2, чемпіон 1');
    expect(trophyListText({ blinker: 2, swarm: 12, demon: 1 })).toBe('демон 1, трутень 12, мерехтун 2'); // п75.2 (ADR-0352)
  });

  it('п45.3 (ADR-0285, #826): рецепти — плитками (картинка й ціна), опис і «Зварити» — лише обраного', () => {
    openAlchemy();
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('.rc-alchemy .rc-tile')];
    expect(tiles.map((t) => t.id)).toEqual(['rc-brw-stim', 'rc-brw-shield', 'rc-brw-elixir', 'rc-brw-smoke']);
    expect(tiles.map((t) => t.querySelector('.rc-s')!.textContent)).toEqual(
      ['stim', 'shield', 'elixir', 'smoke'].map((id) => sciencePrice(WORKSHOP_CATALOG[id as 'stim'].cost, party.campaign.preset) + ' кр.')
    );
    expect(tiles[0].getAttribute('aria-label')).toBe(
      'Стимулятор, ' + tiles[0].querySelector('.rc-s')!.textContent + ' — Немає алхіміка в штаті'
    );
    // без алхіміка нічого не зварити — обрано перший; одна кнопка «Зварити»
    expect(tiles.map((t) => t.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(document.querySelectorAll('[id^="btn-brew-"]')).toHaveLength(1);
    expect(q('#brew-detail').textContent).toContain('Стимулятор');
    b('rc-brw-shield').click();
    expect(b('rc-brw-shield').getAttribute('aria-pressed')).toBe('true');
    expect(q('#brew-detail b').textContent).toBe('Щит');
    expect(q('#brew-detail .meta').textContent).toBe(
      ticksText(brewTicksFor(party, 'shield')) + ' · ×' + WORKSHOP_CATALOG.shield.trophies!.hound + ' · алхімік 2' // п75.4: ціна обличчями
    );
    expect(b('btn-brew-shield').disabled).toBe(true);
    // з алхіміком і трофеєм: обране гравцем лишається після перемальовки (аудит PR #832); у новому виді — перший,
    // який можна зварити
    party.research.scientists.push(sci('alchemist', 0));
    party.research.trophies.demon = 1;
    b('rc-brw-shield').click();
    expect(b('rc-brw-shield').getAttribute('aria-pressed')).toBe('true');
    expect(b('rc-brw-stim').getAttribute('aria-label')).not.toContain(' — ');
    view().select(2);
    expect(b('rc-brw-stim').getAttribute('aria-pressed')).toBe('true');
    b('btn-brew-stim').click();
    expect(party.workshop.brew).toEqual([{ id: 'stim', ticksLeft: 12 }]);
    expect(b('rc-brw-stim').getAttribute('aria-pressed')).toBe('true');
  });

  it('243 (б): дві «Алхімічні» — дві черги варіння окремими рядками; рівень II — «дві порції за раз»', () => {
    party.base.places[3] = { kind: 'alchemy', level: 2 };
    openAlchemy(1);
    expect(q('#bv-card').textContent).toContain('Варіння · черг 2');
    expect(q('#bv-card').textContent).toContain('дві порції за раз');
    party.workshop.brew.push({ id: 'stim', ticksLeft: 5 }, { id: 'shield', ticksLeft: 9, count: 2 }, { id: 'stim', ticksLeft: 12 });
    view().select(2);
    expect(q('#brew-line-0').textContent).toBe('1. Стимулятор — ' + ticksText(5));
    expect(q('#brew-line-1').textContent).toBe('2. Щит ×2 — ' + ticksText(9));
    expect(q('#bv-card').textContent).toContain('чекають ще 1');
  });

  it('час варіння в картці — як у brewItem: сусід «Лабораторії» −25 %, алхімік рівня 3 — удвічі', () => {
    party.research.scientists.push(sci('alchemist', 0));
    party.base.places[2] = { kind: 'alchemy', level: 1 };
    expect(brewTicksFor(party, 'stim')).toBe(WORKSHOP_CATALOG.stim.ticks);
    party.base.places[2] = null;
    party.base.places[4] = { kind: 'alchemy', level: 1 }; // поверх 2, під «Лабораторією»
    expect(brewTicksFor(party, 'stim')).toBe(Math.ceil(WORKSHOP_CATALOG.stim.ticks * 0.75));
  });
});
