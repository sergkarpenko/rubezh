#!/usr/bin/env python3
"""п73.4 (Т.695, ADR-0340 п. 13 і 20): значки «Рунника», «Бастіону» й «Хранителя» — клітинки 12–14 аркуша підвищення.

Сирці — у теці (аргумент; типово assets-src/t695/, поза git; промпти — docs/design/style-references.md, «Т.695»):
  career-4.jpg, career-5.jpg — два аркуші 2 × 2 на хромакеї #00FF00; чверті, що йдуть у гру, — PICK (вибір власника).
Результат:
  assets/career-icons.png — 1792 × 128 (палітра з альфою), 14 клітинок 128 × 128 у порядку CAREER_PIC_IDS
                            (src/ui/career-pic.ts); перші 11 клітинок (convert_p71_t676.py) — піксель у піксель;
  scripts/assets/p73-t695-report.json — чверті й розміри.
Запуск з кореня репозиторію (потрібен scipy): python3 scripts/assets/convert_p73_t695.py [тека сирців]
"""

from io import BytesIO
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_units_t133 import matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src/t695'
ATLAS = ROOT / 'assets/career-icons.png'
REPORT = Path(__file__).resolve().parent / 'p73-t695-report.json'
CELL = 128
FILL = 120  # як у convert_p71_t676.py
OLD = 11  # клітинки аркуша до п73.4
# id → (аркуш, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу); порядок = CAREER_PIC_IDS
PICK = {
    'runesmith': (4, 0),
    'bastion': (4, 1),
    'keeper': (4, 2),
}


def icon(sheet, q):
    """Клітинка 128 × 128 (RGBA) з чверті аркуша й розмір фігури."""
    h, w = sheet.shape[0] // 2, sheet.shape[1] // 2
    quad = sheet[(q // 2) * h : (q // 2 + 1) * h, (q % 2) * w : (q % 2 + 1) * w].copy()
    fig = split_figures(quad, parts=1, grow=12)[0]
    s = resize(fig, min(FILL / fig.shape[0], FILL / fig.shape[1]))
    cell = np.zeros((CELL, CELL, 4), np.uint8)
    y, x = (CELL - s.shape[0]) // 2, (CELL - s.shape[1]) // 2
    cell[y : y + s.shape[0], x : x + s.shape[1]] = s
    cell[cell[..., 3] == 0] = 0
    return cell, [int(s.shape[1]), int(s.shape[0])]


def main():
    # Нові клітинки лягають у палітру чинного аркуша найближчим кольором — переквантування зсунуло б старі (урок Т.652).
    old = Image.open(ATLAS)
    if old.mode != 'P' or old.size not in ((CELL * OLD, CELL), (CELL * (OLD + len(PICK)), CELL)):
        raise SystemExit(f'несподіваний аркуш career-icons: {old.mode} {old.size}')
    head = np.asarray(old)[:, : CELL * OLD]
    pal = np.array(old.getpalette(), np.int32).reshape(-1, 3)
    trns = old.info['transparency']
    alpha = np.full(len(pal), 255, np.int32)
    alpha[: len(trns)] = np.frombuffer(trns, np.uint8)
    pal_rgba = np.column_stack([pal, alpha])
    clear = int(np.argmin(alpha))
    if alpha[clear] != 0:
        raise SystemExit('у палітрі немає прозорого кольору')
    sheets = {i: matte(SRC / f'career-{i}.jpg') for i in {s for s, _ in PICK.values()}}
    idx = [head]
    report = {}
    for cid, (sheet, q) in PICK.items():
        cell, size = icon(sheets[sheet], q)
        px = cell.reshape(-1, 4).astype(np.int32)
        near = np.argmin(((px[:, None, :] - pal_rgba[None, :, :]) ** 2 * np.array([1, 1, 1, 2])).sum(-1), axis=1).astype(np.uint8)
        near[px[:, 3] == 0] = clear
        idx.append(near.reshape(CELL, CELL))
        report[cid] = {'sheet': sheet, 'quadrant': q, 'size': size}
    out = Image.fromarray(np.concatenate(idx, axis=1), 'P')
    out.putpalette(old.getpalette())
    buf = BytesIO()
    out.save(buf, 'PNG', optimize=True, transparency=trns)
    # звірка — до запису: зіпсований аркуш не лягає на місце чинного
    if not np.array_equal(np.asarray(Image.open(buf).convert('RGBA'))[:, : CELL * OLD], np.asarray(old.convert('RGBA'))[:, : CELL * OLD]):
        raise SystemExit('чинні клітинки career-icons змінились')
    ATLAS.write_bytes(buf.getvalue())
    REPORT.write_text(json.dumps({'career': report}, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
