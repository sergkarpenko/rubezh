// @vitest-environment jsdom
// п21.4 (Т.222, ADR-0178; EARS 4 Фази 21): мальований бюст оперативника й техноманта (ростер і штат — panels.test.ts,
// research-panel.test.ts; смуга загону — тут).
import { describe, expect, it } from 'vitest';
import { makeUnit, type GameState } from '../core/combat';
import { SOLDIER_NAMES } from '../core/squad';
import { createResearch, hireScientist } from '../core/research';
import { createEconomy } from '../core/economy';
import { isFeminineName } from './text';
import {
  OPERATIVE_FACES,
  PORTRAITS_PER_GENDER,
  PORTRAIT_INSET,
  bigPortraitHtml,
  bigPortraitUrl,
  portraitCell,
  portraitHtml,
  portraitKey,
  watchBigPortrait,
} from './portrait';
import opsReportRaw from '../../scripts/assets/portraits-t739-report.json?raw';
import bigReportRaw from '../../scripts/assets/portraits-t746-report.json?raw';
import { helmetSvg } from './avatar';
import { SQUAD_AVATAR, SQUAD_CLIP_PREFIX, squadCards, squadStripHtml } from './squad-strip';

const dom = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box;
};

describe('portraitCell', () => {
  const key = (id: string): string => portraitKey(portraitCell(id)!);
  const keys = (from: number, to: number, step = 1): string[] => {
    const out: string[] = [];
    for (let n = from; n <= to; n += step) out.push(key('s' + n));
    return out;
  };

  it('оперативник s<N>: стать бюста — за іменем пулу, для всіх імен і на другому колі пулу', () => {
    const female = (id: string): boolean => {
      const c = portraitCell(id)!;
      return c.sheet === 'ops' ? c.row === 1 : c.col >= PORTRAITS_PER_GENDER;
    };
    SOLDIER_NAMES.forEach((name, i) => {
      expect(female('s' + (i + 1)), name).toBe(isFeminineName(name));
      expect(female('s' + (i + 1 + SOLDIER_NAMES.length)), name + ' 2').toBe(isFeminineName(name));
    });
  });

  it('п77.3 (ADR-0357 п. 5): s1–s8 — чинні клітинки, далі Ч1–Ч12 і Ж1–Ж12 нового аркуша, з s33 — друге коло', () => {
    expect(keys(1, 8)).toEqual(['0,0', '4,0', '1,0', '5,0', '2,0', '6,0', '3,0', '7,0']);
    expect(keys(9, 31, 2)).toEqual(Array.from({ length: 12 }, (_, i) => 'ops:' + i + ',0'));
    expect(keys(10, 32, 2)).toEqual(Array.from({ length: 12 }, (_, i) => 'ops:' + i + ',1'));
    expect(new Set(keys(1, 2 * OPERATIVE_FACES)).size).toBe(32);
    expect(keys(33, 64)).toEqual(keys(1, 32));
  });

  it('п77.3: клітинки нового аркуша — у порядку кандидатів конвертера (звіт)', () => {
    const report = JSON.parse(opsReportRaw) as { cells: { candidate: string; cell: [number, number] }[] };
    // чи файл аркуша — той самий, що у звіті, звіряє «вага assets» в e2e/item-pics.scenario.ts
    const byCell = new Map(report.cells.map((c) => ['ops:' + c.cell.join(','), c.candidate]));
    expect(byCell.size).toBe(24);
    for (let i = 1; i <= 12; i++) {
      expect(byCell.get(key('s' + (7 + 2 * i)))).toBe('Ч' + i);
      expect(byCell.get(key('s' + (8 + 2 * i)))).toBe('Ж' + i);
    }
  });

  it('п77.3 (ADR-0357 п. 12): клітинка кожного техноманта — як до нових облич, по 4 на стать', () => {
    const got = Array.from({ length: 10 }, (_, i) => key('в' + (i + 1)));
    expect(got).toEqual(['4,1', '0,1', '5,1', '1,1', '6,1', '2,1', '7,1', '3,1', '4,1', '0,1']);
  });

  it('техномант в<N>: ряд 1, стать — за іменем штату (Зінаїда, Ярослав, …; «Микола» і «Любов» — явним переліком)', () => {
    const female = ['Зінаїда', 'Меланія', 'Дарія', 'Оксана', 'Ірина', 'Любов'];
    const econ = createEconomy();
    econ.money = 10_000;
    const r = createResearch();
    for (let i = 0; i < 12; i++) hireScientist(econ, r);
    for (const s of r.scientists) {
      const c = portraitCell(s.id)!;
      expect(c.row).toBe(1);
      expect(c.col >= PORTRAITS_PER_GENDER).toBe(female.includes(s.name));
    }
  });

  it('турель, ворог, порожній чи нульовий номер — без бюста', () => {
    for (const id of ['t1', 'd1', 'x', 's0', 'в0', 'sx']) expect(portraitCell(id)).toBeNull();
  });
});

// п78.2 (Т.746, ADR-0358 п. 18–22, EARS 12): що файл — той, який записав конвертер, звіряє «вага assets» в e2e/item-pics.scenario.ts
describe('великі портрети: assets/portraits/', () => {
  const { faces } = JSON.parse(bigReportRaw) as {
    faces: { file: string; sheet: 'base' | 'ops'; cell: [number, number]; own: number; other: number }[];
  };
  const files = Object.keys(import.meta.glob('../../assets/portraits/*')).map((f) => f.slice(f.lastIndexOf('/') + 1));

  it('кожне з 32 облич s1–s32 має файл: стать — за іменем пулу, номер — за порядком найму у своїй статі', () => {
    const byCell = new Map(faces.map((f) => [portraitKey({ sheet: f.sheet, col: f.cell[0], row: f.cell[1] }), f.file]));
    const got = Array.from({ length: 2 * OPERATIVE_FACES }, (_, i) => byCell.get(portraitKey(portraitCell('s' + (i + 1))!)));
    const want = Array.from({ length: 2 * OPERATIVE_FACES }, (_, i) => {
      const sex = isFeminineName(SOLDIER_NAMES[i % SOLDIER_NAMES.length]!) ? 'f' : 'm';
      return 'op-' + sex + String(Math.floor(i / 2) + 1).padStart(2, '0') + '.webp';
    });
    expect(got).toEqual(want);
    expect([...files].sort()).toEqual([...want].sort());
  });

  it('bigPortraitUrl — файл, який звіт конвертера записав для клітинки малого бюста; друге коло — ті самі; інші — null', () => {
    const byCell = new Map(faces.map((f) => [portraitKey({ sheet: f.sheet, col: f.cell[0], row: f.cell[1] }), f.file]));
    for (let n = 1; n <= 64; n++) {
      const id = 's' + n;
      expect(bigPortraitUrl(id), id).toContain('/portraits/' + byCell.get(portraitKey(portraitCell(id)!))!);
    }
    for (const id of ['в1', 'в2', 't1', 's0']) expect(bigPortraitUrl(id), id).toBeNull();
  });

  it('файл не завантажився — на його місці чинна клітинка бюста, під нею шолом (ADR-0358 EARS 13)', () => {
    const box = dom(bigPortraitHtml('s12'));
    watchBigPortrait(box, 's12');
    expect(box.querySelector('.bp .pt')).toBeNull();
    box.querySelector('.bp > img')!.dispatchEvent(new Event('error'));
    expect(box.querySelector('.bp > img')).toBeNull();
    expect(box.querySelector<HTMLElement>('.bp > .pt')!.dataset.portrait).toBe(portraitKey(portraitCell('s12')!));
    expect(box.querySelector('.bp > .pt > svg.avatar')).not.toBeNull();
    expect(dom(bigPortraitHtml('в1')).querySelector('.bp > .pt')).not.toBeNull();
    const small = dom(bigPortraitHtml('s12', 96)); // меншій рамці — свій розмір запасного бюста
    watchBigPortrait(small, 's12', 96);
    small.querySelector('.bp > img')!.dispatchEvent(new Event('error'));
    expect(small.querySelector<HTMLElement>('.bp > .pt')!.style.width).toBe('96px');
    expect(dom(bigPortraitHtml('в1', 96)).querySelector<HTMLElement>('.bp > .pt')!.style.width).toBe('96px');
  });

  it('те саме обличчя, що мала клітинка: PSNR зі своєю — від 30 дБ, з рештою 31 — до 22 (міряє конвертер)', () => {
    expect(faces).toHaveLength(32);
    for (const f of faces) {
      expect(f.own, f.file).toBeGreaterThanOrEqual(30);
      expect(f.other, f.file).toBeLessThanOrEqual(22);
    }
  });
});

describe('portraitHtml', () => {
  it('шолом кодом під бюстом (запасний вигляд), кліп і колір — як у helmetSvg; спрайт атласа зі зсувом клітинки', () => {
    const box = dom(portraitHtml('s4', 24, 'p-'));
    const pt = box.querySelector<HTMLElement>('.pt')!;
    expect(pt.dataset.portrait).toBe('5,0');
    expect(pt.style.width).toBe('24px');
    expect(pt.querySelector('svg.avatar')!.outerHTML).toBe(dom(helmetSvg('s4', 24, 'p-')).innerHTML);
    const i = pt.querySelector<HTMLElement>('i')!;
    const inner = 24 - 2 * PORTRAIT_INSET;
    expect(i.style.inset).toBe(PORTRAIT_INSET + 'px');
    expect(i.style.backgroundSize).toBe(inner * 8 + 'px ' + inner * 2 + 'px');
    expect(i.style.backgroundPosition).toBe(-5 * inner + 'px 0px');
    expect(dom(portraitHtml('в2', 32)).querySelector<HTMLElement>('.pt i')!.style.backgroundPosition).toBe('0px -28px');
  });

  it('п77.3: обличчя з нового аркуша — та сама розмітка, спрайт 12 × 2 зі своїм файлом; решта — з чинного', () => {
    const pic = (id: string): CSSStyleDeclaration => dom(portraitHtml(id, 40)).querySelector<HTMLElement>('.pt i')!.style;
    const ops = pic('s12'); // Ж2
    expect(ops.backgroundImage).toContain('portraits-ops.webp');
    expect(ops.backgroundSize).toBe(36 * 12 + 'px ' + 36 * 2 + 'px');
    expect(ops.backgroundPosition).toBe('-36px -36px');
    expect(dom(portraitHtml('s12', 40, 'p-')).querySelector('svg.avatar')!.outerHTML).toBe(dom(helmetSvg('s12', 40, 'p-')).innerHTML);
    for (const id of ['s8', 's33', 'в9']) expect(pic(id).backgroundImage, id).toContain('portraits.png');
  });

  it('без клітинки (турель) — лише шолом', () => {
    expect(portraitHtml('t1')).toBe(helmetSvg('t1'));
  });
});

describe('смуга загону', () => {
  it('картка оперативника — бюст SQUAD_AVATAR px з кліпом смуги', () => {
    const s = { units: [makeUnit({ id: 's2', side: 'player', name: 'Олена', pos: { x: 0, y: 0 } })] } as unknown as GameState;
    const box = dom(squadStripHtml(squadCards(s, ['s2'], null)));
    const pt = box.querySelector<HTMLElement>('.pt')!;
    expect(pt.dataset.portrait).toBe('4,0');
    expect(pt.style.width).toBe(SQUAD_AVATAR + 'px');
    expect(pt.querySelector('clipPath')!.id).toBe(SQUAD_CLIP_PREFIX + 's2');
  });
});
