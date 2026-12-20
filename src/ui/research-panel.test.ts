// @vitest-environment jsdom
// src/ui/research-panel.test.ts — п25.4 (ADR-0210): картка «Лабораторії» на картині бази (штат бюстами, найм, протоколи
// в роботі, вкладки груп, плитки, обраний протокол). Історія правил — П11.6, T.39, Т.100, п18.5, п22.5, п22.7: числа
// з констант ядра, «Час ≈ …», плашки стану, ключові протоколи з трофеями, ціни за пресетом — ті самі, що в колишній
// панелі «Дослідження». Справжнє ядро і справжня картина (createBaseView) — клік по кнопці картки міняє стан гри.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createParty, type Party } from '../core/save';
import {
  BASE_LAB_SLOTS,
  HEAVY_PROJECTS,
  HIRE_SCIENTIST_PRICE,
  KEY_PROJECTS,
  PROJECTS,
  SCIENTIST_SALARY,
  scientistSalary,
  WEAPON_PROJECTS,
} from '../core/research';
import { GRENADE_DAMAGE, GRENADE_RANGE, HIT_CHANCE_CAP } from '../core/combat';
import { OPTICS_ACCURACY_BONUS } from '../core/workshop';
import { ALLY_SALARY_PCT, sciencePrice } from '../core/campaign';
import { createBaseView, type BaseViewDeps } from './base-view';
import { PROJECT_GROUPS, STAFF_AVATAR, projectState, startBlockReason } from './research-panel';
import { TECHNOMANCER_RING } from './portrait';
import { createIcon } from './icons';

const BODY =
  '<section id="geo-panel"><div id="geo-stage"><div id="geo-view"><button id="geo-view-city"></button>' +
  '<button id="geo-view-base"></button></div><canvas id="geo"></canvas><div id="base-view" class="hidden"></div></div>' +
  '<div id="ictx" class="hidden"></div></section>';

let party: Party;
let busy: boolean;
let journal: ReturnType<typeof vi.fn>;
const q = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
const b = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
const cardText = (): string => q('#bv-card').textContent!;
// п47.5 (Т.461, ADR-0287 п. 5): рядки штату й найму — значки з числами; рядок дослівно — aria-label значків
const cardLabels = (): string => [...q('#bv-card').querySelectorAll('[role="img"]')].map((e) => e.getAttribute('aria-label')).join('\n');
const tile = (id: string): HTMLButtonElement => b('rc-prj-' + id);

// Картина з відкритою карткою «Лабораторії» (місце 1).
function openLab(over: Partial<BaseViewDeps> = {}): ReturnType<typeof createBaseView> {
  const v = createBaseView({
    getParty: () => party,
    busy: () => busy,
    journal: journal as BaseViewDeps['journal'],
    renderAll: () => v.render(),
    showFighters: vi.fn(),
    store: { read: () => 'base', write: () => {} },
    ...over,
  });
  v.place(false);
  v.select(0);
  return v;
}

beforeEach(() => {
  document.body.innerHTML = BODY;
  party = createParty(42);
  busy = false;
  journal = vi.fn();
});

describe('п25.4: картка «Лабораторії» — широка, вкладки груп і плитки', () => {
  it('широка картка; чотири вкладки; на вкладці — плитки своєї групи з назвою і станом; панелі «Дослідження» немає', () => {
    openLab();
    expect(q('#bv-card').classList.contains('wide')).toBe(true);
    expect(q('#bv-card').dataset.room).toBe('lab');
    expect(q('#base-view').classList.contains('wide-open')).toBe(true);
    expect([...document.querySelectorAll('.rc-tabs button')].map((x) => x.textContent!.replace(/\s*\d+$/, ''))).toEqual([
      'Протоколи',
      'Ключові',
      'Зброя',
      'Загін',
      'Арсенал', // п29.10 (ADR-0244): «Грім», «Гейзер», модулі, «Глушник»
    ]);
    expect(document.querySelectorAll('.rc-tile')).toHaveLength(PROJECTS.length);
    // п44.3 (ADR-0284, плитка Б): на плитці — картинка й ціна, назва й повний стан — у aria-label і підказці
    expect(tile('armor').textContent).toBe(sciencePrice(96, party.campaign.preset) + ' кр.');
    expect(tile('armor').getAttribute('aria-label')).toBe('Композитна броня, ' + sciencePrice(96, party.campaign.preset) + ' кр.');
    expect(tile('armor').querySelector('.itm-icon')?.getAttribute('data-item')).toBe('armor');
    expect(tile('grenade').getAttribute('aria-label')).toContain('після «Регенеративний гель»');
    expect(tile('grenade').textContent).toBe('🔒');
    expect(tile('grenade').classList.contains('lock')).toBe(true);
    b('rc-grp-2').click();
    expect(document.querySelectorAll('.rc-tile')).toHaveLength(WEAPON_PROJECTS.length);
    expect(b('rc-grp-2').getAttribute('aria-selected')).toBe('true');
    b('rc-grp-4').click(); // п29.10: «Арсенал»
    expect([...document.querySelectorAll('.rc-tile')].map((x) => x.id)).toEqual(HEAVY_PROJECTS.map((p) => 'rc-prj-' + p.id));
    b('rc-grp-1').click();
    expect([...document.querySelectorAll<HTMLElement>('.rc-tile')].map((x) => x.title)).toEqual(KEY_PROJECTS.map((d) => d.name));
    expect(tile('rift-anatomy').getAttribute('aria-label')).toContain('бракує трофеїв');
    expect(document.getElementById('research')).toBeNull();
  });

  it('лічильник на вкладці — скільки протоколів групи можна почати зараз', () => {
    openLab();
    // на старті: 300 кредитів, слоти вільні — «Протоколи» без передумов (4), «Зброя» — «Шквал», «Загін» — мережа I
    expect(b('rc-grp-0').textContent).toBe('Протоколи 4');
    expect(b('rc-grp-1').textContent).toBe('Ключові');
    expect(b('rc-grp-2').textContent).toBe('Зброя 1');
    expect(b('rc-grp-3').textContent).toBe('Загін 1');
  });

  it('обраний протокол — перший, який можна почати; тап по плитці міняє обраний: ефект, «Час ≈», «Дослідити — C кр.»', () => {
    openLab();
    expect(tile('armor').getAttribute('aria-pressed')).toBe('true');
    const s = party.roster.soldiers[0];
    expect(q('.rc-detail').textContent).toContain('Важка броня: −1 від кожного влучання і −2 AP'); // п29.9
    expect(q('.rc-detail').textContent).toContain('Час ≈ 14 діб, з двома — 7');
    expect(b('btn-start-0').textContent).toBe('Дослідити — 96 кр.');
    tile('optics').click();
    expect(tile('optics').classList.contains('sel')).toBe(true);
    expect(q('.rc-detail').textContent).toContain(
      Math.round(Math.min(HIT_CHANCE_CAP, s.firingAccuracy + OPTICS_ACCURACY_BONUS) * 100) + ' % замість'
    );
    expect(b('btn-start-1').textContent).toBe('Дослідити — 72 кр.');
    expect(document.getElementById('btn-start-0')).toBeNull(); // одна кнопка — обраного
    tile('grenade').click(); // передумова — кнопка вимкнена з причиною рядком
    expect(q('.rc-detail').textContent).toContain(
      'Пошкодження ' + GRENADE_DAMAGE[0] + '–' + GRENADE_DAMAGE[1] + ' у зоні хреста, дальність ' + GRENADE_RANGE
    );
    expect(b('btn-start-4').disabled).toBe(true);
    expect(q('.rc-detail .btn-why').textContent).toBe('спершу «Регенеративний гель»');
  });

  it('старт: протокол у роботі — смуга, «0 з 14 · зупинено: немає техномантів», плитка «у роботі 0 %»; третій — немає слота', () => {
    openLab();
    b('btn-start-0').click();
    expect(party.research.active.map((a) => a.id)).toEqual(['armor']);
    expect(q('.rc-run').textContent).toContain('Композитна броня');
    expect(q('.rc-run').textContent).toContain('0 з 14 · зупинено: немає техномантів');
    expect(q('.rc-run .sci-bar')).not.toBeNull();
    expect(tile('armor').getAttribute('aria-label')).toContain('у роботі 0 %');
    expect(tile('armor').textContent).toBe('0 %');
    tile('optics').click();
    b('btn-start-1').click();
    expect(cardText()).toContain('У роботі 2 з ' + BASE_LAB_SLOTS);
    tile('lab-extension').click();
    expect(b('btn-start-3').disabled).toBe(true);
    expect(q('.rc-detail .btn-why').textContent).toBe('немає вільного слота (2/2)');
  });

  it('час — від потоку штату: K = 1 — «Час ≈ 14 діб», дослідник рівня 3 — 5 діб; у роботі — ⌈(P − X) · A / потік⌉', () => {
    party.research.scientists.push({ id: 'в1', name: 'Зінаїда', spec: 'researcher', done: 0 });
    openLab();
    expect(q('.rc-detail').textContent).toContain('Час ≈ 14 діб');
    expect(cardText()).toContain('потік 1 за добу');
    party.research.scientists[0].done = 5; // рівень 3 — 3 очки
    b('rc-grp-0').click();
    expect(q('.rc-detail').textContent).toContain('Час ≈ 5 діб');
    b('btn-start-0').click();
    tile('optics').click();
    b('btn-start-1').click();
    party.research.active.find((p) => p.id === 'armor')!.invested = 6;
    b('rc-grp-0').click();
    // ⌈(14 − 6) · 2 / 3⌉ = 6
    expect(q('.rc-run').textContent).toContain('6 з 14 · ще ≈ 6 діб');
  });

  it('завершений — «✓ завершено», без кнопки; ефект — під плитками', () => {
    party.research.completed.push('medkit');
    openLab();
    tile('medkit').click();
    expect(tile('medkit').getAttribute('aria-label')).toContain('✓ завершено');
    expect(tile('medkit').textContent).toBe('✓');
    expect(q('.rc-detail').textContent).toContain('Лікує');
    expect(q('.rc-detail button')).toBeNull();
  });

  it('ключові: трофеїв досить — старт списує кредити й трофеї; бракує — причина з ядра', () => {
    party.research.trophies = { demon: 6, hound: 0, golem: 0, eye: 0 };
    openLab();
    b('rc-grp-1').click();
    tile('rift-anatomy').click();
    const i = PROJECTS.length;
    expect(b('btn-start-' + i).disabled).toBe(true);
    expect(q('.rc-detail').textContent).toContain('трофеї: демон 6, гончак 3');
    party.research.trophies = { demon: 7, hound: 3, golem: 0, eye: 0 };
    b('rc-grp-1').click();
    const money = party.econ.money;
    b('btn-start-' + i).click();
    expect(party.research.active.map((a) => a.id)).toEqual(['rift-anatomy']);
    expect(party.research.trophies).toEqual({ demon: 1, hound: 0, golem: 0, eye: 0 });
    expect(party.econ.money).toBe(money - sciencePrice(120, party.campaign.preset));
  });

  it('стани плитки й причини — з тих самих правил, що й startProject (перша умова зверху)', () => {
    const armor = PROJECTS[0];
    expect(projectState(party, armor)).toEqual({ text: '96 кр.', cls: '' });
    party.econ.money = 10;
    expect(startBlockReason(party, armor)).toBe('Бракує кредитів');
    party.research.active.push({ id: 'optics', invested: 7 });
    expect(projectState(party, PROJECTS[1])).toEqual({ text: 'у роботі 30 %', cls: 'run' });
    expect(startBlockReason(party, PROJECTS[1])).toBe('у роботі');
    // п29.10: + «Арсенал» (HEAVY_PROJECTS) — останньою вкладкою
    expect(PROJECT_GROUPS.flatMap((g) => g.defs)).toHaveLength(
      PROJECTS.length + KEY_PROJECTS.length + WEAPON_PROJECTS.length + 2 + HEAVY_PROJECTS.length
    );
  });
});

describe('п25.4: штат бюстами і найм', () => {
  it('три кнопки найму; клік наймає свою спеціалізацію — бюст з літерою й рівнем; «Бракує кредитів» без грошей', () => {
    openLab();
    expect(cardLabels()).toContain('Вербувати · ' + HIRE_SCIENTIST_PRICE + ' кр.');
    expect(['btn-hire-scientist', 'btn-hire-alchemist', 'btn-hire-mechanic'].map((id) => b(id).textContent)).toEqual([
      'Дослідник',
      'Алхімік',
      'Механік',
    ]);
    // п27.7 (ADR-0226, 245 (г)): іконка ADR-0117 «Техноманти» перед підписом — прикраса (aria-hidden), підпис — текст
    for (const id of ['btn-hire-scientist', 'btn-hire-alchemist', 'btn-hire-mechanic']) {
      const svg = b(id).querySelector('svg.btn-icon')!;
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.outerHTML).toBe(createIcon('tech', 'btn-icon').outerHTML); // і атрибути, не лише вміст
    }
    b('btn-hire-alchemist').click();
    expect(party.research.scientists.map((s) => s.spec)).toEqual(['alchemist']);
    const bust = q('.rc-bust');
    expect(bust.querySelector('.rc-lvl')!.textContent).toBe('А1');
    expect(bust.querySelector<HTMLElement>('.pt')!.style.width).toBe(STAFF_AVATAR + 'px');
    expect(bust.innerHTML).toContain(TECHNOMANCER_RING);
    expect(cardLabels()).toContain('Штат · 1 · утримання ' + SCIENTIST_SALARY + ' кр./добу');
    party.econ.money = 10;
    b('rc-grp-0').click();
    expect(b('btn-hire-scientist').disabled).toBe(true);
    expect(cardText()).toContain('Бракує кредитів');
  });

  it("тап по бюсту — ім'я, спеціалізація, ефект, шлях до рівня і «Звільнити»; звільнення — без повернення кредитів", () => {
    party.research.scientists.push({ id: 'в1', name: 'Зінаїда', spec: 'alchemist', done: 3 });
    openLab();
    expect(document.getElementById('sci-spec-в1')).toBeNull();
    b('rc-sci-в1').click();
    expect(b('rc-sci-в1').getAttribute('aria-expanded')).toBe('true');
    expect(q('#sci-spec-в1').textContent).toContain('Зінаїда · Алхімік 2 · варить «Стимулятор», «Щит»');
    expect(q('#sci-spec-в1').textContent).toContain('до рівня 3 — ще 2 протоколи');
    const money = party.econ.money;
    b('btn-fire-в1').click();
    expect(party.research.scientists).toHaveLength(0);
    expect(party.econ.money).toBe(money);
    expect(cardLabels()).toContain('немає — протоколи стоять');
  });
});

describe('п25.4: бій, кінець гри, помилки ядра, пресет', () => {
  it('у бою — найм, звільнення й «Дослідити» вимкнені без рядків причин; вкладки й плитки працюють', () => {
    party.research.scientists.push({ id: 'в1', name: 'Зінаїда', spec: 'researcher', done: 0 });
    busy = true;
    openLab();
    b('rc-sci-в1').click();
    for (const id of ['btn-hire-scientist', 'btn-fire-в1', 'btn-start-0']) expect(b(id).disabled).toBe(true);
    expect(document.querySelector('.rc-detail .btn-why')).toBeNull();
    b('rc-grp-2').click();
    expect(b('rc-grp-2').getAttribute('aria-selected')).toBe('true');
  });

  it('ядро кидає (стан змінився поза карткою) — «✗ …» у журнал, без кидка', () => {
    openLab();
    const start = b('btn-start-0');
    party.econ.money = 0; // кнопку намальовано активною — гроші зникли
    start.click();
    expect(journal).toHaveBeenCalledWith(expect.stringMatching(/^✗ /), 'lose', 'base');
    expect(party.research.active).toHaveLength(0);
  });

  it('«легкий»: найм, утримання і протокол — за множником науки', () => {
    party.campaign.preset = 'легкий';
    openLab();
    expect(cardLabels()).toContain('Вербувати · ' + sciencePrice(HIRE_SCIENTIST_PRICE, 'легкий') + ' кр.');
    expect(cardLabels()).toContain('утримання ' + sciencePrice(SCIENTIST_SALARY, 'легкий') + ' кр./добу');
    // на екрані — числа біля значків: штат, утримання за добу, ціна найму
    expect([...document.querySelectorAll('#bv-card .rc-chip')].map((c) => c.textContent)).toEqual([
      '0',
      '−' + sciencePrice(SCIENTIST_SALARY, 'легкий') + '/доба',
      'протоколи',
      String(sciencePrice(HIRE_SCIENTIST_PRICE, 'легкий')),
    ]);
    expect(cardText()).not.toContain('утримання');
    expect(b('btn-start-0').textContent).toBe('Дослідити — ' + sciencePrice(96, 'легкий') + ' кр.');
  });

  it('п47.5 (Т.461): союзниця-техномантка — утримання в чипі й підписі за її відсотком', () => {
    party.campaign.allies = ['technomancer'];
    openLab();
    const salary = scientistSalary('норма', ALLY_SALARY_PCT);
    expect(document.querySelectorAll('#bv-card .rc-chip')[1].textContent).toBe('−' + salary + '/доба');
    expect(cardLabels()).toContain('Штат · 0 · утримання ' + salary + ' кр./добу');
  });

  it('«Покращити» «Лабораторії»: без «Розширення лабораторії» кнопки немає; після — у рядку заголовка з ціною', () => {
    openLab();
    expect(document.getElementById('bv-upgrade')).toBeNull();
    expect(document.getElementById('bv-demolish')).toBeNull();
    party.research.completed.push('lab-extension');
    b('rc-grp-0').click();
    expect(q('.bv-card-head #bv-upgrade').getAttribute('aria-label')).toContain('Покращити до II —');
    expect(b('bv-upgrade').title).toContain('четвертий');
  });
});
