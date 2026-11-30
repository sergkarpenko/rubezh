// @vitest-environment jsdom
// src/ui/next-step.test.ts
// Т.43: рядок «Наступний крок». Тексти — дослівно з рішення власника
// 15.11.2026; стан готується правкою партії createParty(42).

import { describe, expect, it, vi } from 'vitest';
import { TICK_MINUTES, type Probe, type ProbeStatus } from '../core/geo';
import { FIGHTER_MAX_HP } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import { NEXT_STEP, NEXT_STEP_PREFIX, nextStep, nextStepText, renderNextStep, showStepTarget } from './next-step';

const GEO = { inBattle: false, gameOver: false };
const text = (p: Party): string | null => nextStepText(p, GEO);

function addProbe(p: Party, status: ProbeStatus, detected = true, landedTicksLeft = 8): void {
  const id = 'u' + p.geo.probes.length;
  p.geo.probes.push({ id, kind: 'розвідник', pos: { x: 1, y: 1 }, target: { x: 1, y: 1 }, status, detected, landedTicksLeft } as Probe);
}
// п23.8: інцидент у «Порту» з вікном ticksLeft тіків від поточної хвилини
function addIncident(p: Party, ticksLeft = 8, region: 'west' | 'east' = 'west'): void {
  const id = 'incident' + p.campaign.incidents.nextId++;
  const m = p.geo.minute;
  p.campaign.incidents.list.push({ id, type: 'якір', region, pos: { x: 1, y: 4 }, spawnedAt: m, expiresAt: m + ticksLeft * TICK_MINUTES });
}
function woundAll(p: Party): void {
  for (const s of p.roster.soldiers) p.roster.hospital[s.id] = 10;
}

describe('Т.43: вісім рядків «Наступний крок» — дослівно', () => {
  it('8. нова партія: рухайте час', () => {
    expect(text(createParty(42))).toBe('Наступний крок: рухайте час — сенсорна сітка шукає зонди');
  });

  it('1. зонд приземлився: вікно в годинах — з ядра, найменше з кількох', () => {
    const p = createParty(42);
    addProbe(p, 'приземлився', true, 5);
    expect(text(p)).toBe('Наступний крок: зонд приземлився — запустіть місію (вікно 2,5 год)'); // п24.4 (231 (в)): десяткова кома
    addProbe(p, 'приземлився', true, 2);
    expect(text(p)).toBe('Наступний крок: зонд приземлився — запустіть місію (вікно 1 год)');
  });

  it('2. збитий зонд чекає', () => {
    const p = createParty(42);
    addProbe(p, 'збитий');
    expect(text(p)).toBe('Наступний крок: збитий зонд чекає — запустіть місію');
  });

  it('3. зонд у повітрі, перехоплювач на базі з повним HP', () => {
    const p = createParty(42);
    addProbe(p, 'летить');
    expect(text(p)).toBe('Наступний крок: зонд у повітрі — перехопіть або чекайте приземлення');
  });

  it('4. немає боєготових', () => {
    const p = createParty(42);
    woundAll(p);
    expect(text(p)).toBe('Наступний крок: немає боєготових — вербуйте або чекайте одужання');
  });

  it('5. протокол завершено, предмета ще немає, кредитів вистачає (ціна пресета)', () => {
    const p = createParty(42, 'легкий'); // броня 60 × 0,5 = 30, з бонусом «Порт» (п23.2) ×0,8 — 24
    p.research.completed.push('armor');
    p.econ.money = 24;
    expect(text(p)).toBe('Наступний крок: протокол завершено — замовте предмет у «Кузні»');
    p.econ.money = 23;
    expect(text(p)).toBe('Наступний крок: рухайте час — сенсорна сітка шукає зонди');
    p.campaign.regions.west.trust = 74; // без бонусу — ціна пресета
    p.econ.money = 29;
    expect(text(p)).toBe('Наступний крок: рухайте час — сенсорна сітка шукає зонди');
    p.econ.money = 30;
    expect(text(p)).toBe('Наступний крок: протокол завершено — замовте предмет у «Кузні»');
  });

  it('6. на складі є спорядження', () => {
    const p = createParty(42);
    p.workshop.store.armor = 1;
    expect(text(p)).toBe('Наступний крок: на складі є спорядження — видайте оперативникам');
  });

  it('7. перехоплювач пошкоджений і кредитів на ремонт вистачає (50); без кредитів — рядок 8', () => {
    const p = createParty(42);
    p.intercept.fighters[0].hp = 1;
    p.econ.money = 50;
    expect(text(p)).toBe('Наступний крок: перехоплювач пошкоджений — замовте ремонт');
    p.econ.money = 49;
    expect(text(p)).toBe('Наступний крок: рухайте час — сенсорна сітка шукає зонди');
  });
});

describe('Т.43: пріоритети і межі умов', () => {
  it('приземлений зонд без боєготових — рядок 4, не 1; невиявлений зонд не рахується', () => {
    const p = createParty(42);
    addProbe(p, 'приземлився', false);
    addProbe(p, 'летить', false);
    expect(text(p)).toContain('рухайте час');
    addProbe(p, 'приземлився');
    woundAll(p);
    expect(text(p)).toContain('немає боєготових');
  });

  it('порядок: приземлився → збитий → у повітрі', () => {
    const p = createParty(42);
    addProbe(p, 'летить');
    addProbe(p, 'збитий');
    expect(text(p)).toContain('збитий зонд чекає');
    addProbe(p, 'приземлився');
    expect(text(p)).toContain('зонд приземлився');
  });

  it('зонд у повітрі з пошкодженим або зайнятим перехоплювачем — не рядок 3', () => {
    const p = createParty(42);
    addProbe(p, 'летить');
    p.intercept.fighters[0].hp = 1;
    expect(text(p)).toContain('замовте ремонт');
    p.intercept.fighters[0].status = 'ремонт';
    expect(text(p)).toContain('рухайте час');
    p.intercept.fighters[0].status = 'погоня';
    p.intercept.fighters[0].hp = 4; // повний HP, але перехоплювач не на базі
    expect(text(p)).toContain('рухайте час');
  });

  it('зонд у повітрі без боєготових — рядок 3 раніше за рядок 4', () => {
    const p = createParty(42);
    addProbe(p, 'летить');
    woundAll(p);
    expect(text(p)).toContain('зонд у повітрі');
  });

  it('порядок: замовити → видати → ремонт', () => {
    const p = createParty(42);
    p.intercept.fighters[0].hp = 1;
    p.workshop.store.armor = 1;
    expect(text(p)).toContain('видайте оперативникам');
    p.research.completed.push('medkit');
    p.econ.money = 10_000;
    expect(text(p)).toContain('замовте предмет');
  });

  it('«замовте» не показується, коли предмет уже на складі, в черзі, в оперативника чи на перехоплювачі', () => {
    const p = createParty(42);
    p.econ.money = 10_000;
    p.research.completed.push('lab-extension'); // не предмет — замовляти нічого
    expect(text(p)).toContain('рухайте час');
    p.research.completed.push('optics', 'gun-module');
    expect(text(p)).toContain('замовте предмет');
    p.workshop.queue.push({ id: 'optics', ticksLeft: 5 });
    p.intercept.fighters[0].gunModule = true;
    expect(text(p)).toContain('рухайте час');
    p.workshop.queue = [];
    p.workshop.equipped[p.roster.soldiers[0].id] = { armor: false, optics: true, medkit: false, grenade: false };
    expect(text(p)).toContain('рухайте час');
    p.intercept.fighters[0].gunModule = false;
    expect(text(p)).toContain('замовте предмет');
  });

  it('без боєготових рядок 4 — раніше за 5, 6 і 7; збитий зонд без боєготових — теж рядок 4', () => {
    const p = createParty(42);
    woundAll(p);
    p.econ.money = 10_000;
    p.intercept.fighters[0].hp = 1;
    p.workshop.store.armor = 1;
    p.research.completed.push('medkit');
    addProbe(p, 'збитий');
    expect(text(p)).toContain('немає боєготових');
  });

  it('предмет уже на складі — не «замовте», а «видайте»', () => {
    const p = createParty(42);
    p.econ.money = 10_000;
    p.research.completed.push('armor');
    expect(text(p)).toContain('замовте предмет');
    p.workshop.store.armor = 1;
    expect(text(p)).toContain('видайте оперативникам');
  });

  it('банкрутство ще до тіку (боєготових немає, на вербування бракує) — рядок прихований, а не «вербуйте»', () => {
    const p = createParty(42);
    woundAll(p);
    p.econ.money = 80; // вербування на «нормі» — 100, з бонусом «Нетрі» (п23.2) — 80
    expect(text(p)).toContain('немає боєготових');
    p.econ.money = 79;
    expect(text(p)).toBeNull();
  });

  it('рядок прихований: бій, банкрутство, повітряний бій, кампанію завершено', () => {
    const p = createParty(42);
    expect(nextStepText(p, { inBattle: true, gameOver: false })).toBeNull();
    expect(nextStepText(p, { inBattle: false, gameOver: true })).toBeNull();
    p.intercept.fighters[0].status = 'бій';
    expect(text(p)).toBeNull();
    p.intercept.fighters[0].status = 'на базі';
    p.campaign.status = 'перемога';
    expect(text(p)).toBeNull();
  });
});

describe('Т.79: витратник закінчився — окремий текст', () => {
  const produced = (p: Party, id: 'medkit' | 'grenade'): void => {
    p.workshop.log.push({ type: 'produced', id });
  };
  it('гель уже виготовляли і його ніде немає — «поповніть запас»; ще не виготовляли — «замовте»', () => {
    const p = createParty(42);
    p.research.completed.push('medkit');
    p.econ.money = 10_000;
    expect(text(p)).toBe('Наступний крок: протокол завершено — замовте предмет у «Кузні»');
    produced(p, 'medkit');
    expect(text(p)).toBe('Наступний крок: витратник закінчився — поповніть запас у «Кузні»');
    expect(nextStep(p, GEO)?.target).toEqual({ tab: null, id: 'btn-order-medkit', room: { kind: 'forge', item: 'medkit' } });
    p.workshop.store.medkit = 1; // гель на складі — уже не «поповніть», а «видайте»
    expect(text(p)).toBe(NEXT_STEP.issue);
  });
  it('граната закінчилась — так само; без кредитів — «рухайте час»', () => {
    const p = createParty(42);
    p.research.completed.push('grenade');
    produced(p, 'grenade');
    p.econ.money = 47; // граната 60, з бонусом «Порт» (п23.2) — 48
    expect(text(p)).toBe(NEXT_STEP.time);
    p.econ.money = 48;
    expect(text(p)).toBe(NEXT_STEP.refill);
  });
  it('новий предмет — раніше за «видайте»; «поповніть» — нижче за «видайте» і «ремонт»', () => {
    const p = createParty(42);
    p.econ.money = 10_000;
    p.research.completed.push('medkit', 'armor');
    produced(p, 'medkit');
    p.workshop.store.optics = 1;
    expect(text(p)).toBe(NEXT_STEP.order); // броня ще не виготовлялась
    p.research.completed = ['medkit'];
    expect(text(p)).toBe(NEXT_STEP.issue);
    p.workshop.store.optics = 0;
    p.intercept.fighters[0].hp = 1;
    expect(text(p)).toBe(NEXT_STEP.repair);
    p.intercept.fighters[0].hp = FIGHTER_MAX_HP;
    expect(text(p)).toBe(NEXT_STEP.refill);
  });
  it('модуль і постійні предмети «поповніть» не дають навіть після виготовлення', () => {
    const p = createParty(42);
    p.econ.money = 10_000;
    p.research.completed.push('armor');
    p.workshop.log.push({ type: 'produced', id: 'armor' });
    expect(text(p)).toBe(NEXT_STEP.order);
    p.research.completed = ['medkit'];
    p.workshop.log.push({ type: 'produced', id: 'grenade' }); // виготовляли гранату, не гель
    expect(text(p)).toBe(NEXT_STEP.order);
  });
});

describe('Т.80: гарматний модуль на складі — «встановіть»', () => {
  it('текст дослівно; лише коли модуль на складі, не встановлено і перехоплювач на базі', () => {
    const p = createParty(42);
    p.workshop.store['gun-module'] = 1;
    expect(text(p)).toBe('Наступний крок: гарматний модуль на складі — встановіть на перехоплювач');
    expect(nextStep(p, GEO)?.target).toEqual({ tab: null, id: 'btn-gun-install' }); // п19.4: середня колонка
    p.intercept.fighters[0].status = 'ремонт';
    expect(text(p)).toBe(NEXT_STEP.time);
    p.intercept.fighters[0].status = 'на базі';
    p.intercept.fighters[0].gunModule = true;
    expect(text(p)).toBe(NEXT_STEP.time);
  });
  it('порядок: «видайте» → «встановіть» → «ремонт» → «поповніть»', () => {
    const p = createParty(42);
    p.econ.money = 10_000;
    p.workshop.store['gun-module'] = 1;
    p.workshop.store.optics = 1;
    expect(text(p)).toBe(NEXT_STEP.issue);
    p.workshop.store.optics = 0;
    p.intercept.fighters[0].hp = 1;
    p.research.completed.push('medkit');
    p.workshop.log.push({ type: 'produced', id: 'medkit' });
    expect(text(p)).toBe(NEXT_STEP.install);
    p.workshop.store['gun-module'] = 0;
    expect(text(p)).toBe(NEXT_STEP.repair);
    p.intercept.fighters[0].hp = FIGHTER_MAX_HP;
    expect(text(p)).toBe(NEXT_STEP.refill);
  });
  it('новий протокол («замовте») — раніше за «встановіть»', () => {
    const p = createParty(42);
    p.econ.money = 10_000;
    p.workshop.store['gun-module'] = 1;
    p.research.completed.push('armor');
    expect(text(p)).toBe(NEXT_STEP.order);
  });
});

describe('Т.79: куди веде клік по рядку', () => {
  // Т.97 (аудит Т.79): таблиця — по рядку на кожен ключ NEXT_STEP; новий ключ без
  // рядка таблиці валить тест «таблиця покриває всі ключі»
  type Key = keyof typeof NEXT_STEP;
  const ready = (): Party => {
    const p = createParty(42);
    p.econ.money = 10_000;
    return p;
  };
  const CASES: Record<Key, { party: () => Party; target: (p: Party) => object }> = {
    landed: {
      party: () => {
        const p = ready();
        addProbe(p, 'приземлився');
        return p;
      },
      target: (p) => ({ tab: 'base', id: 'btn-mission-' + p.geo.probes[0].id }),
    },
    incident: {
      party: () => {
        const p = ready();
        addIncident(p);
        return p;
      },
      target: () => ({ tab: null, id: 'btn-incident-incident1' }),
    },
    shotDown: {
      party: () => {
        const p = ready();
        addProbe(p, 'збитий');
        return p;
      },
      target: (p) => ({ tab: 'base', id: 'btn-mission-' + p.geo.probes[0].id }),
    },
    inAir: {
      party: () => {
        const p = ready();
        addProbe(p, 'летить');
        return p;
      },
      target: () => ({ tab: 'base', selector: '#probes button.intercept' }),
    },
    noReady: {
      party: () => {
        const p = ready();
        woundAll(p);
        return p;
      },
      target: () => ({ tab: 'squad', id: 'btn-hire' }),
    },
    order: {
      party: () => {
        const p = ready();
        p.research.completed.push('optics');
        return p;
      },
      target: () => ({ tab: null, id: 'btn-order-optics', room: { kind: 'forge', item: 'optics' } }),
    },
    issue: {
      party: () => {
        const p = ready();
        p.workshop.store.grenade = 1;
        const a = p.roster.soldiers[0];
        p.workshop.equipped[a.id] = { armor: false, optics: false, medkit: false, grenade: true };
        return p;
      },
      target: (p) => ({ tab: 'squad', id: 'btn-equip-' + p.roster.soldiers[1].id + '-grenade' }), // перший без гранати
    },
    install: {
      party: () => {
        const p = ready();
        p.workshop.store['gun-module'] = 1;
        return p;
      },
      target: () => ({ tab: null, id: 'btn-gun-install' }),
    },
    repair: {
      party: () => {
        const p = ready();
        p.intercept.fighters[0].hp = 1;
        return p;
      },
      target: () => ({ tab: null, id: 'btn-repair' }),
    },
    time: { party: () => createParty(42), target: () => ({ tab: null, id: 'btn-event' }) },
    refill: {
      party: () => {
        const p = ready();
        p.research.completed.push('medkit');
        p.workshop.log.push({ type: 'produced', id: 'medkit' });
        return p;
      },
      target: () => ({ tab: null, id: 'btn-order-medkit', room: { kind: 'forge', item: 'medkit' } }),
    },
  };
  it('таблиця покриває всі ключі NEXT_STEP', () => {
    expect(Object.keys(CASES).sort()).toEqual(Object.keys(NEXT_STEP).sort());
  });
  for (const key of Object.keys(CASES) as Key[]) {
    it('ціль рядка «' + key + '»', () => {
      const p = CASES[key].party();
      const step = nextStep(p, GEO)!;
      const want = NEXT_STEP[key];
      const hours = (8 * TICK_MINUTES) / 60; // addProbe і addIncident: вікно 8 тіків
      expect(step.text).toBe(
        key === 'incident' ? NEXT_STEP.incident('Порт', hours) : typeof want === 'string' ? want : (want as (h: number) => string)(hours)
      );
      expect(step.target).toEqual(CASES[key].target(p));
    });
  }
  it('Т.97: «запустіть місію» веде до зонда з найменшим вікном, а не до першого', () => {
    const p = createParty(42);
    addProbe(p, 'приземлився', true, 12);
    addProbe(p, 'збитий');
    addProbe(p, 'приземлився', true, 4);
    addProbe(p, 'приземлився', true, 4); // рівне вікно — перший з рівних
    const step = nextStep(p, GEO)!;
    expect(step.text).toBe(NEXT_STEP.landed((4 * TICK_MINUTES) / 60));
    expect(step.target).toEqual({ tab: 'base', id: 'btn-mission-u2' });
  });
  it('Т.97: збитий зонд — перший збитий серед цілей місій; невиявлений не рахується', () => {
    const p = createParty(42);
    addProbe(p, 'летить', false);
    addProbe(p, 'збитий', false);
    addProbe(p, 'збитий');
    expect(nextStep(p, GEO)?.target).toEqual({ tab: 'base', id: 'btn-mission-u2' });
  });
  it('п23.8: інцидент — після місій зондів і до зонда в повітрі; найменше вікно; без боєготових — ні', () => {
    const p = createParty(42);
    addIncident(p, 12, 'east');
    addIncident(p, 4);
    addIncident(p, 4, 'east'); // рівне вікно — перший з рівних
    expect(nextStep(p, GEO)).toEqual({
      text: 'Наступний крок: інцидент у районі «Порт» — запустіть місію (вікно 2 год)',
      target: { tab: null, id: 'btn-incident-incident2' },
    });
    addProbe(p, 'летить');
    expect(text(p)).toBe(NEXT_STEP.incident('Порт', 2)); // раніше за «перехопіть»
    addProbe(p, 'збитий');
    expect(text(p)).toBe(NEXT_STEP.shotDown); // місія зонда — раніше
    p.geo.probes = [];
    woundAll(p);
    expect(text(p)).toBe(NEXT_STEP.noReady);
  });
  it('без рядка — без цілі', () => {
    expect(nextStep(createParty(42), { inBattle: true, gameOver: false })).toBeNull();
  });
});

describe('Т.97: renderNextStep — префікс окремим span (варіант В власника)', () => {
  it('префікс і решта — два span; textContent і aria-label — повний текст', () => {
    const b = document.createElement('button');
    b.classList.add('hidden');
    renderNextStep(b, NEXT_STEP.install);
    expect(b.classList.contains('hidden')).toBe(false);
    expect(b.textContent).toBe(NEXT_STEP.install);
    expect(b.getAttribute('aria-label')).toBe(NEXT_STEP.install);
    expect(b.querySelector('.ns-prefix')?.textContent).toBe(NEXT_STEP_PREFIX);
    expect(b.querySelector('.ns-rest')?.textContent).toBe('гарматний модуль на складі — встановіть на перехоплювач');
  });
  it('кожна порада починається з префікса', () => {
    for (const v of Object.values(NEXT_STEP))
      expect((typeof v === 'string' ? v : (v as (a: never, b: number) => string)(1 as never, 1)).startsWith(NEXT_STEP_PREFIX)).toBe(true);
  });
  it('null — рядок прихований і порожній; повторний виклик не дублює span', () => {
    const b = document.createElement('button');
    renderNextStep(b, NEXT_STEP.time);
    renderNextStep(b, NEXT_STEP.repair);
    expect(b.querySelectorAll('span')).toHaveLength(2);
    renderNextStep(b, null);
    expect(b.classList.contains('hidden')).toBe(true);
    expect(b.textContent).toBe('');
    expect(b.hasAttribute('aria-label')).toBe(false);
  });
  it('текст без префікса — один span решти', () => {
    const b = document.createElement('button');
    renderNextStep(b, 'інше');
    expect(b.querySelector('.ns-prefix')).toBeNull();
    expect(b.textContent).toBe('інше');
  });
});

describe('Т.79: showStepTarget — вкладка, підсвітка, фокус', () => {
  function setup(html: string): void {
    document.body.innerHTML = html;
  }
  it('id: перемикає вкладку, ставить клас і фокус', () => {
    setup('<button id="x">x</button>');
    const tabs: string[] = [];
    const r = showStepTarget({ tab: 'base', id: 'x' }, (id) => tabs.push(id));
    expect(tabs).toEqual(['base']);
    expect(r?.id).toBe('x');
    expect(document.activeElement?.id).toBe('x');
    expect(r?.classList.contains('step-target')).toBe(true);
  });
  it('селектор: перша активна кнопка, а якщо активних немає — перша; tab null — вкладку не чіпає', () => {
    setup('<div id="u"><button class="m" id="a" disabled>a</button><button class="m" id="b">b</button></div>');
    const tabs: string[] = [];
    expect(showStepTarget({ tab: null, selector: '#u button.m' }, (id) => tabs.push(id))?.id).toBe('b');
    expect(tabs).toEqual([]);
    (document.getElementById('b') as HTMLButtonElement).disabled = true;
    expect(showStepTarget({ tab: null, selector: '#u button.m' }, () => {})?.id).toBe('a');
  });
  it('прокрутка до центру без прокрутки фокусом; клас знімається після анімації і з втратою фокусу', () => {
    setup('<button id="x">x</button><button id="y">y</button>');
    const x = document.getElementById('x')!;
    const scroll = vi.fn();
    x.scrollIntoView = scroll;
    const focus = vi.spyOn(x, 'focus');
    showStepTarget({ tab: null, id: 'x' }, () => {});
    expect(scroll).toHaveBeenCalledWith({ block: 'center' });
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    x.dispatchEvent(new Event('animationend'));
    expect(x.classList.contains('step-target')).toBe(false);
    showStepTarget({ tab: null, id: 'x' }, () => {});
    expect(x.classList.contains('step-target')).toBe(true);
    document.getElementById('y')!.focus(); // фокус пішов — рамки немає
    expect(x.classList.contains('step-target')).toBe(false);
  });
  it('п24.4: reveal (вкладка смуги геосцени) — з кнопкою дії до прокрутки; кнопки немає — не викликається', () => {
    setup('<button id="x">x</button>');
    const x = document.getElementById('x')!;
    const calls: string[] = [];
    x.scrollIntoView = () => calls.push('scroll');
    showStepTarget(
      { tab: null, id: 'x' },
      () => {},
      (t) => calls.push('reveal:' + t.id)
    );
    expect(calls).toEqual(['reveal:x', 'scroll']);
    calls.length = 0;
    showStepTarget(
      { tab: null, id: 'nope' },
      () => {},
      (t) => calls.push('reveal:' + t.id)
    );
    expect(calls).toEqual([]);
  });
  it('кнопки немає — null, без винятку', () => {
    setup('');
    expect(showStepTarget({ tab: 'squad', id: 'nope' }, () => {})).toBeNull();
    expect(showStepTarget({ tab: 'squad', selector: '#nope' }, () => {})).toBeNull();
  });
});
