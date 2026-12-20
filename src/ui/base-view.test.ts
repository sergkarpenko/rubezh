// @vitest-environment jsdom
// src/ui/base-view.test.ts — п25.3 (ADR-0209): картина бази, місця, картки, «Місто · База», вкладка «Вузол».
import { beforeEach, describe, expect, it, vi } from 'vitest';
import reportRaw from '../../scripts/assets/base-t257-report.json?raw';
import headsRaw from '../../scripts/assets/p66-t641-report.json?raw';
import { createParty, type Party } from '../core/save';
import { BASE_PLACES, BUILD_KINDS, BUILD_TICKS, ROOMS, baseTick, buildPrice } from '../core/base';
import {
  BASE_BG_H,
  BASE_BG_W,
  BASE_DOCK_RECT,
  BASE_PLACE_RECTS,
  HEAD_KINDS,
  ROOM_CELLS,
  buildLeftText,
  createBaseView,
  placeLabel,
  roomEffectText,
  roomTitle,
  ladderValue,
  type BaseViewDeps,
} from './base-view';

const BODY =
  '<section id="geo-panel"><div id="geo-head"></div><div id="geo-stage"><div id="geo-view"><button id="geo-view-city"></button>' +
  '<button id="geo-view-base"></button></div><canvas id="geo"></canvas><div id="base-view" class="hidden"></div></div>' +
  '<div id="ictx" class="hidden"></div></section>' +
  '<section id="base-panel" class="hidden"><div id="base-slot"></div></section>';

let party: Party;
let stored: string | null;
const q = <T extends HTMLElement = HTMLButtonElement>(sel: string): T => document.querySelector<T>(sel)!;

function deps(over: Partial<BaseViewDeps> = {}): BaseViewDeps {
  return {
    getParty: () => party,
    busy: () => false,
    journal: vi.fn(),
    renderAll: vi.fn(),
    showFighters: vi.fn(),
    store: { read: () => stored, write: (v) => void (stored = v) },
    ...over,
  };
}

function view(over: Partial<BaseViewDeps> = {}): ReturnType<typeof createBaseView> {
  const d = deps(over);
  const v = createBaseView({ ...d, renderAll: vi.fn(() => v.render()) as () => void, ...over });
  v.place(false);
  return v;
}

beforeEach(() => {
  document.body.innerHTML = BODY;
  party = createParty(42);
  party.econ.money = 1000;
  stored = null;
});

describe('п25.3: геометрія — зі звіту конвертера', () => {
  it('тло, 12 місць і док збігаються з scripts/assets/base-t257-report.json; клітинки атласа — 3 × 4 без повторів (Т.641)', () => {
    const r = JSON.parse(reportRaw) as { bg: number[]; places: number[][]; dock: number[] };
    expect([BASE_BG_W, BASE_BG_H]).toEqual(r.bg);
    expect(BASE_PLACE_RECTS.map((p) => [...p])).toEqual(r.places);
    expect([...BASE_DOCK_RECT]).toEqual(r.dock);
    expect(BASE_PLACE_RECTS).toHaveLength(BASE_PLACES);
    expect(new Set(Object.values(ROOM_CELLS)).size).toBe(11);
    // п66.4 (Т.641): порядок шапок у base-heads.webp — як у конвертері (звіт), по одній на кожен вид
    expect(Object.keys((JSON.parse(headsRaw) as { heads: Record<string, unknown> }).heads)).toEqual([...HEAD_KINDS]);
    expect(new Set(HEAD_KINDS)).toEqual(new Set(Object.keys(ROOM_CELLS).filter((k) => k !== 'scaffold')));
    // місця — в межах тла, рядами поверхів зліва направо
    for (const [x, y, w, h] of BASE_PLACE_RECTS) expect(x + w <= BASE_BG_W && y + h <= BASE_BG_H).toBe(true);
    expect(BASE_PLACE_RECTS[1][0]).toBeGreaterThan(BASE_PLACE_RECTS[0][0]);
    expect(BASE_PLACE_RECTS[4][1]).toBeGreaterThan(BASE_PLACE_RECTS[0][1]);
  });
});

describe('п25.3: тексти карток (числа — з констант ядра)', () => {
  it('назва з рівнем, ефект за рівнем, час будівництва годинами', () => {
    expect(roomTitle('boiler', 2)).toBe('Котельня II');
    expect(roomTitle('forge', 1)).toBe('Кузня');
    expect(roomEffectText('boiler', 2)).toBe('«Кузня» −40 % часу замовлення; біля «Кузні» — ще −10 %');
    expect(roomEffectText('alchemy', 2)).toContain('дві порції за раз');
    // п66.2 (ADR-0327): рівень III і нові приміщення — числа з ядра
    expect(roomEffectText('alchemy', 3)).toContain('три порції за раз');
    expect(roomEffectText('boiler', 3)).toBe('«Кузня» −60 % часу замовлення; біля «Кузні» — ще −10 %');
    expect(roomEffectText('post', 3)).toBe('турель у штурмі вузла, 20 HP');
    expect(roomEffectText('range', 2)).toBe('кожен уцілілий боєць місії — ще +2 досвіду');
    expect(roomEffectText('generator', 1)).toBe('+15 кр. за добу; біля «Котельні» — ще +5');
    expect(roomTitle('barracks', 3)).toBe('Казарма III');
    expect(roomEffectText('infirmary', 3)).toBe('одужання −75 % (межа)');
    expect(roomEffectText('infirmary', 2)).toBe('одужання −50 %; біля «Казарми» — ще −10 %');
    expect(roomEffectText('infirmary', 1)).toBe('одужання −25 %; біля «Казарми» — ще −10 %');
    expect(roomEffectText('barracks', 2)).toBe('найм −20 % (разом до −30 %), новобранець за рівень');
    expect(roomEffectText('post', 2)).toBe('турель у штурмі вузла, 16 HP');
    expect(roomEffectText('sensor', 2)).toBe('радар бази +1 за рівень; на першому поверсі — ще +1 (разом до +2)');
    expect(roomEffectText('lab', 2)).toBe('+1 слот лабораторії (четвертий)');
    expect(buildLeftText(BUILD_TICKS)).toBe('24 год');
    expect(buildLeftText(37)).toBe('18,5 год');
  });
});

describe('п25.3: картина — місця й картки', () => {
  it('12 місць і док; «Лабораторія» і «Кузня» з першої доби, решта — «+»', () => {
    view();
    expect(document.querySelectorAll('#base-view .bv-place')).toHaveLength(12);
    expect(q('#bv-place-0').getAttribute('aria-label')).toBe('Місце 1: Лабораторія I');
    expect(q('#bv-place-1').getAttribute('aria-label')).toBe('Місце 2: Кузня');
    // п41.6 (Т.412): вид приміщення — для підсвітки поради «Лабораторії»; порожнє місце — без нього
    expect(q('#bv-place-0').dataset.kind).toBe('lab');
    expect(q('#bv-place-1').dataset.kind).toBe('forge');
    expect(q('#bv-place-11').dataset.kind).toBeUndefined();
    expect(document.querySelectorAll('#base-view .bv-place.empty')).toHaveLength(10);
    expect(q('#bv-dock')).not.toBeNull();
  });

  it('вільне місце: шість видів з ціною; «Збудувати» — оплата одразу, риштування з часом, ефект після доби', () => {
    const v = view();
    q('#bv-place-6').click();
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('#bv-card .bv-tile')];
    expect(tiles.map((t) => t.id)).toEqual(BUILD_KINDS.map((k) => 'bv-build-' + k));
    // п66.3: мініатюра приміщення в кожній плитці — клітинка атласа (нові види до п66.4 — риштування)
    expect(tiles.every((t) => t.querySelector('.bv-tile-pic') !== null)).toBe(true);
    expect(q('#bv-build-range .bv-btn-s').textContent).toBe('+1 досвіду за місію');
    expect(q('#bv-build-generator .bv-btn-s').textContent).toBe('+15 кр. за добу');
    const price = buildPrice(party.base, party.research, 6, 'boiler', party.campaign.preset)!;
    expect(q('#bv-build-boiler .bv-btn-t').textContent).toBe('Котельня — ' + price + ' кр.');
    expect(q('#bv-build-boiler .bv-btn-s').textContent).toBe('«Кузня» −20 % часу');
    q('#bv-build-boiler').click();
    expect(party.econ.money).toBe(1000 - price);
    expect(party.base.build).toMatchObject({ place: 6, kind: 'boiler', level: 1, ticksLeft: BUILD_TICKS });
    expect(q('#bv-place-6').getAttribute('aria-label')).toBe('Місце 7: Будується: Котельня I · 24 год');
    expect(q('#bv-card').textContent).toContain('Готове через 24 год');
    // будівництво нового — у шапці клітинка риштування атласа (Т.641), а не шапка-картина
    expect(q('#bv-card .bv-head-pic > i:not(.head)').style.backgroundPosition).toBe('100% 66.667%');
    // інше вільне місце — причина «одне за раз» одним рядком, плитки вимкнені
    v.select(7);
    expect(q('#bv-card .btn-why').textContent).toBe('Уже йде будівництво «Котельня» — одне за раз');
    expect(q('#bv-build-post').disabled).toBe(true);
    expect(q('#bv-build-post .bv-btn-t').textContent).toBe('Оборонний пост'); // без ціни, поки будувати не можна
    while (party.base.build !== null) baseTick(party.base, party.research, party.roster, party.campaign.preset);
    v.select(6);
    expect(q('#bv-place-6').getAttribute('aria-label')).toBe('Місце 7: Котельня I');
    // аудит PR #1104: aria-label замінює вміст кнопки — ефект наступного рівня читалка чує в ньому ж
    expect(q('#bv-upgrade').getAttribute('aria-label')).toBe(
      'Покращити до II — ' + ROOMS.boiler.prices[1] + ' кр., ' + q('#bv-upgrade .bv-btn-s').textContent
    );
    // Т.644 (рішення власника «Б»): на екрані значок, рівень і ціна; повна назва — aria-label і підказка
    expect(q('#bv-upgrade .bv-btn-t').textContent).toBe('II · ' + ROOMS.boiler.prices[1] + ' кр.');
    expect(q('#bv-upgrade .bv-btn-t svg.bv-btn-i')).not.toBeNull();
    expect(q('#bv-upgrade').title).toBe('Покращити до II — ' + ROOMS.boiler.prices[1] + ' кр.');
  });

  it('кредитів бракує — плитка вимкнена, причина рядком над плитками; стан не змінюється', () => {
    party.econ.money = 110;
    view().select(3);
    expect(q('#bv-build-alchemy').disabled).toBe(false); // 100 кр.
    expect(q('#bv-build-boiler').disabled).toBe(true);
    expect(q('#bv-build-boiler').title).toBe('Недостатньо кредитів (ціна ' + ROOMS.boiler.prices[0] + ')');
    expect(q('#bv-card .btn-why').textContent).toBe('Недостатньо кредитів на частину приміщень (баланс 110)');
    expect(party.base.build).toBeNull();
  });

  it('п66.3: «Покращити до III» на рівні II; шапка-картинка й драбина I · II · III (поточний — cur, наступний — next)', () => {
    party.base.places[5] = { kind: 'post', level: 2 };
    const v = view();
    v.select(5);
    expect(q('#bv-upgrade').getAttribute('aria-label')).toBe(
      'Покращити до III — ' +
        buildPrice(party.base, party.research, 5, 'post', party.campaign.preset) +
        ' кр., турель у штурмі вузла, 20 HP'
    );
    expect(q('#bv-upgrade .bv-btn-s').textContent).toBe('турель у штурмі вузла, 20 HP');
    expect(q('#bv-card .bv-card-head.pic .bv-head-pic')).not.toBeNull();
    // п66.4 (Т.641): шапка — картина Gemini з base-heads.webp, «Оборонний пост» — восьма з десяти
    expect(q('#bv-card .bv-head-pic > i.head').style.backgroundPosition).toBe('0px 77.778%');
    const steps = [...document.querySelectorAll<HTMLElement>('#bv-card .bv-ladder > li')];
    expect(steps.map((s) => s.textContent)).toEqual(['I12 HP', 'II16 HP', 'III20 HP']);
    expect(steps.map((s) => s.className)).toEqual(['done', 'cur', 'next']);
    expect(steps[1].getAttribute('aria-current')).toBe('step');
    q('#bv-upgrade').click();
    expect(party.base.build).toMatchObject({ place: 5, kind: 'post', level: 3 });
    // покращення йде: шапка — картинка самого приміщення, драбина — від рівня II до III
    expect(q('#bv-card .bv-ladder li.next').textContent).toBe('III20 HP');
    while (party.base.build !== null) baseTick(party.base, party.research, party.roster, party.campaign.preset);
    v.select(5);
    expect(q('#bv-upgrade')).toBeNull(); // III — найвищий
    expect(q('#bv-demolish')).not.toBeNull();
  });

  it('п66.3: числа драбини — з ядра; «Радарна», «Тир» і «Генератор» — до II; «Кузня» без драбини', () => {
    expect([1, 2, 3].map((l) => ladderValue('boiler', l))).toEqual(['−20 %', '−40 %', '−60 %']);
    expect([1, 2, 3].map((l) => ladderValue('infirmary', l))).toEqual(['−25 %', '−50 %', '−75 %']);
    expect([1, 2, 3].map((l) => ladderValue('barracks', l))).toEqual(['−10 %', '−20 %', '−30 %']);
    expect([1, 2, 3].map((l) => ladderValue('alchemy', l))).toEqual(['×1', '×2', '×3']);
    expect([1, 2].map((l) => ladderValue('range', l))).toEqual(['+1 досв.', '+2 досв.']);
    expect([1, 2].map((l) => ladderValue('generator', l))).toEqual(['+15 кр.', '+30 кр.']);
    party.base.places[5] = { kind: 'generator', level: 1 };
    party.base.places[6] = { kind: 'sensor', level: 2 };
    const v = view();
    v.select(5);
    expect(document.querySelectorAll('#bv-card .bv-ladder > li')).toHaveLength(2);
    expect(q('#bv-upgrade').getAttribute('aria-label')).toMatch(/^Покращити до II — \d+ кр\., /);
    v.select(6);
    expect(q('#bv-upgrade')).toBeNull();
    v.select(1);
    expect(q('#bv-card .bv-ladder')).toBeNull();
    expect(q('#bv-card .bv-card-head.pic')).not.toBeNull(); // широка картка — шапка-картинка теж
  });

  it('«Знести» — з підтвердженням, кредити не повертаються; «Скасувати» лишає приміщення', () => {
    party.base.places[5] = { kind: 'post', level: 1 };
    const v = view();
    v.select(5);
    // Т.644 (рішення власника «Б»): «Знести» і «Скасувати» — значки без слова, назва в aria-label і title; підтвердження червоне
    expect(q('#bv-demolish').textContent).toBe('');
    expect(q('#bv-demolish').getAttribute('aria-label')).toBe('Знести');
    expect(q('#bv-demolish').title).toBe('Знести');
    expect(q('#bv-demolish').classList.contains('danger')).toBe(true);
    expect(q('#bv-demolish svg.bv-btn-i')).not.toBeNull();
    q('#bv-demolish').click();
    expect(q('#bv-demolish-yes').textContent).toBe('Знести без повернення');
    expect(q('#bv-demolish-yes').classList.contains('danger')).toBe(true);
    expect(q('#bv-demolish-no').getAttribute('aria-label')).toBe('Скасувати');
    expect(q('#bv-demolish-no').textContent).toBe('');
    q('#bv-demolish-no').click();
    expect(party.base.places[5]).not.toBeNull();
    q('#bv-demolish').click();
    q('#bv-demolish-yes').click();
    expect(party.base.places[5]).toBeNull();
    expect(party.econ.money).toBe(1000);
    expect(party.research.log.at(-1)).toEqual({ type: 'demolish', kind: 'post', place: 5 });
  });

  it('п25.4: «Лабораторія» і «Кузня» — широкі картки без «Знести»; «Покращити» «Лабораторії» — лише після протоколу', () => {
    view().select(0);
    expect(q('#bv-card').classList.contains('wide')).toBe(true);
    expect(q('#bv-demolish')).toBeNull();
    expect(q('#bv-upgrade')).toBeNull();
    expect(q('#bv-open')).toBeNull();
    party.research.completed.push('lab-extension');
    party.base.build = { place: 7, kind: 'post', level: 1, ticksLeft: 5 };
    view().select(0);
    expect(q('#bv-upgrade').disabled).toBe(true);
    expect(q('#bv-card .btn-why').textContent).toBe('Уже йде будівництво «Оборонний пост» — одне за раз');
    expect(q('#bv-card .btn-why').classList.contains('poor')).toBe(false); // п46.4: poor — лише причина в кредитах
    // п46.4 (ADR-0286, 236 (з)): без кредитів — коротко, ціна лишається на кнопці
    party.base.build = null;
    party.econ.money = 0;
    view().select(0);
    expect(q('#bv-upgrade').disabled).toBe(true);
    expect(q('#bv-card .bv-card-head ~ .btn-why').textContent).toBe('Бракує кредитів');
    expect(q('#bv-card .bv-card-head ~ .btn-why').classList.contains('poor')).toBe(true);
    expect(q('#bv-upgrade').getAttribute('aria-label')).toMatch(/^Покращити до II — \d+ кр\.$/);
    expect(q('#bv-upgrade').title).toBe('Бракує кредитів'); // аудит PR #1104: підказка вимкненої — причина, не назва
    view().select(1);
    expect(q('#bv-card').dataset.room).toBe('forge');
    expect(q('#bv-demolish')).toBeNull();
    view().select(4);
    expect(q('#bv-card').classList.contains('wide')).toBe(false);
    expect(q('#base-view').classList.contains('card-open'), 'Т.645: і звичайна картка — на місці картини').toBe(true);
  });

  it('док веде до «Перехоплювачів»; бій чи кінець гри — кнопки картки вимкнені', () => {
    const showFighters = vi.fn();
    view({ showFighters, busy: () => true }).select(4);
    expect(q('#bv-build-boiler').disabled).toBe(true);
    q('#bv-dock').click();
    expect(showFighters).toHaveBeenCalledTimes(1);
    expect(q('#bv-card').classList.contains('hidden')).toBe(true);
  });

  it('✕ (і повторний вибір місця — захист select) закривають картку; будь-яка картка — на місці картини, фокус на «✕» (Т.645)', () => {
    view();
    q('#bv-place-3').click();
    expect(q('#base-view').classList.contains('card-open')).toBe(true);
    expect(document.activeElement?.id, 'Т.645: фокус — на «✕» картки').toBe('bv-close');
    q('#bv-place-3').click();
    expect(q('#bv-card').classList.contains('hidden')).toBe(true);
    expect(q('#base-view').classList.contains('card-open')).toBe(false);
    q('#bv-place-1').click();
    expect(q('#base-view').classList.contains('card-open')).toBe(true);
    q('#bv-close').click();
    expect(q('#bv-card').classList.contains('hidden')).toBe(true);
    expect(q('#base-view').classList.contains('card-open')).toBe(false);
    expect(document.activeElement?.id, '#811: фокус — на закрите місце').toBe('bv-place-1');
  });

  it('підпис місця в будівництві покращення — новий рівень і години', () => {
    party.base.places[6] = { kind: 'boiler', level: 1 };
    party.base.build = { place: 6, kind: 'boiler', level: 2, ticksLeft: 3 };
    expect(placeLabel(party.base, 6)).toBe('Будується: Котельня II · 1,5 год');
  });
});

describe('п25.3: «Місто · База» і вкладка «Вузол»', () => {
  it('десктоп: типово «Місто»; «База» ховає мапу і показує картину, вибір — у сховищі; повітряний бій — мапа', () => {
    const v = view();
    expect(v.mode()).toBe('city');
    expect(q('#base-view').classList.contains('hidden')).toBe(true);
    q('#geo-view-base').click();
    expect(stored).toBe('base');
    expect(q('#base-view').classList.contains('hidden')).toBe(false);
    expect(q('#geo').classList.contains('bv-off')).toBe(true);
    expect(q('#geo-view-base').getAttribute('aria-pressed')).toBe('true');
    q('#ictx').classList.remove('hidden');
    v.render();
    expect(q('#geo').classList.contains('bv-off')).toBe(false);
    expect(q('#base-view').classList.contains('hidden')).toBe(true);
    q('#ictx').classList.add('hidden');
    q('#geo-view-city').click();
    expect(stored).toBe('city');
    expect(q('#base-view').classList.contains('hidden')).toBe(true);
  });

  it('збережене «База» — з першого показу; смуга вкладок переносить картину в #base-slot і назад', () => {
    stored = 'base';
    const v = view();
    expect(v.mode()).toBe('base');
    v.place(true);
    expect(q('#base-view').parentElement!.id).toBe('base-slot');
    expect(q('#base-view').classList.contains('hidden')).toBe(false);
    expect(q('#geo').classList.contains('bv-off')).toBe(false); // мапа — у своїй вкладці
    v.place(false);
    expect(q('#base-view').parentElement!.id).toBe('geo-stage');
  });

  it('недоступне сховище — «Місто» без помилки', () => {
    const v = createBaseView(
      deps({
        store: {
          read: () => {
            throw new Error('x');
          },
          write: () => {
            throw new Error('x');
          },
        },
      })
    );
    v.place(false);
    expect(v.mode()).toBe('city');
    expect(() => v.setMode('base')).not.toThrow();
  });
});

describe('п25.3 (аудит PR #576): нова партія і стартовий екран', () => {
  it('reset закриває картку й підтвердження «Знести» попередньої партії', () => {
    party.base.places[5] = { kind: 'post', level: 1 };
    const v = view();
    v.select(5);
    q('#bv-demolish').click();
    expect(q('#bv-demolish-yes')).not.toBeNull();
    party = createParty(7);
    party.base.places[5] = { kind: 'post', level: 1 };
    v.reset();
    expect(q('#bv-card').classList.contains('hidden')).toBe(true);
    v.select(5);
    expect(q('#bv-demolish-yes')).toBeNull();
    expect(q('#bv-demolish')).not.toBeNull();
  });

  it('без партії (стартовий екран, поворот iPad) — place і render нічого не роблять і не падають', () => {
    const v = createBaseView(deps({ getParty: () => null }));
    expect(() => v.place(true)).not.toThrow();
    expect(document.querySelectorAll('#base-view .bv-place')).toHaveLength(0);
  });
});

describe('п25.4 (аудит PR #577): широкі картки — покращення, фокус, «Наступний крок», нова партія', () => {
  it('покращення «Лабораторії» — рядок будівництва над вмістом картки, найм і протоколи доступні', () => {
    party.research.completed.push('lab-extension');
    party.base.build = { place: 0, kind: 'lab', level: 2, ticksLeft: 40 };
    view().select(0);
    expect(q('#bv-card').classList.contains('wide')).toBe(true);
    expect(q('#bv-upgrading').textContent).toBe('Будується: Лабораторія II · готове через ' + buildLeftText(40));
    expect(q('#btn-hire-scientist').disabled).toBe(false);
    expect(q('#btn-start-0')).not.toBeNull();
    expect(q('#bv-upgrade')).toBeNull();
  });

  it('перемальовка щотіку повертає фокус на кнопку з тим самим id', () => {
    party.research.completed.push('medkit');
    const v = view();
    v.select(1);
    party.workshop.queue.push({ id: 'medkit', ticksLeft: 5 });
    q('#rc-fgrp-1').focus();
    v.render(); // рядок черги змінився — картку перебудовано
    expect(document.activeElement?.id).toBe('rc-fgrp-1');
    party.workshop.queue[0].ticksLeft = 4;
    v.render();
    expect(document.activeElement?.id).toBe('rc-fgrp-1');
  });

  it('openRoom: картка «Кузні» з вкладкою й обраним виробом; немає приміщення — false; reset скидає вкладку', () => {
    const v = view();
    expect(v.openRoom('forge', 'sniper')).toBe(true);
    expect(q('#bv-card').dataset.room).toBe('forge');
    expect(q('#rc-fgrp-1').getAttribute('aria-selected')).toBe('true');
    expect(q('#rc-itm-sniper').getAttribute('aria-pressed')).toBe('true');
    // п65.3 (ADR-0325): модуль перехоплювача — вкладка «Перехоплювач»; посилання «Ангара» — вона ж
    expect(v.openRoom('forge', 'armor-plates')).toBe(true);
    expect(q('#rc-fgrp-3').getAttribute('aria-selected')).toBe('true');
    expect(q('#rc-itm-armor-plates').getAttribute('aria-pressed')).toBe('true');
    expect(v.openRoom('forge', 'medkit')).toBe(true);
    expect(q('#rc-fgrp-0').getAttribute('aria-selected')).toBe('true');
    expect(q('#rc-fgrp-0').getAttribute('aria-selected')).toBe('true');
    expect(v.openRoom('forge', 'interceptor')).toBe(true);
    expect(q('#rc-fgrp-3').getAttribute('aria-selected')).toBe('true');
    expect(q('#btn-order-interceptor')).not.toBeNull();
    expect(v.openRoom('alchemy')).toBe(false);
    v.reset();
    expect(q('#bv-card').classList.contains('hidden')).toBe(true);
    v.select(1);
    expect(q('#rc-fgrp-0').getAttribute('aria-selected')).toBe('true');
  });

  it('«Дослідити» лишає обраним запущений протокол — другий клік не запускає наступний', () => {
    view().select(0);
    q('#btn-start-0').click();
    expect(q('#rc-prj-armor').getAttribute('aria-pressed')).toBe('true');
    expect(q('#btn-start-0')).toBeNull(); // у роботі — кнопки немає
    expect(party.research.active.map((a) => a.id)).toEqual(['armor']);
  });
});
