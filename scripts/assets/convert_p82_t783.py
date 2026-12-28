#!/usr/bin/env python3
"""п82.4 (Т.783, ADR-0366 п. 20–22): «Жайвір» — фігура над полем і значок предмета, кожен своїм файлом.

Сирці — у теці (аргумент; типово assets-src/, поза git), аркуші 2 × 2 на хромакеї #00FF00 — знімки вкладки Gemini
(промпти — docs/design/style-references.md, «Т.783»): figure.png — вигляд згори під кутом поля, icon.png — 3/4 для плитки.
Матування — unmix з convert_p75_t724.py (диски гвинтів і світіння ока напівпрозорі).
Результат: assets/skylark.webp і assets/skylark-icon.webp — 96 × 96, без втрат, 96 кольорів з альфою; чинні аркуші
предметів не змінюються. Звіт — scripts/assets/p82-t783-report.json.
Потрібні numpy, scipy, pillow, zopfli. Запуск з кореня репозиторію: python3 scripts/assets/convert_p82_t783.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_p75_t724 import CELL, palette, unmix  # noqa: E402
from convert_units_t133 import resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
REPORT = Path(__file__).resolve().parent / 'p82-t783-report.json'
LIMIT = 64 * 1024  # усі файли значків предметів разом — гейт e2e/item-pics.scenario.ts
# файл → (сирець, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу, найбільша сторона)
PICS = {
    'skylark.webp': ('figure.png', 0, 92),
    'skylark-icon.webp': ('icon.png', 0, 94),
}


def cell_of(path, quad, fill):
    img, _ = unmix(path)
    h, w = img.shape[0] // 2, img.shape[1] // 2
    q = img[(quad // 2) * h : (quad // 2 + 1) * h, (quad % 2) * w : (quad % 2 + 1) * w].copy()
    fig = split_figures(q, parts=1, grow=12)[0]
    s = resize(fig, fill / max(fig.shape[:2]))
    cell = np.zeros((CELL, CELL, 4), np.uint8)
    y, x = (CELL - s.shape[0]) // 2, (CELL - s.shape[1]) // 2
    cell[y : y + s.shape[0], x : x + s.shape[1]] = s
    cell[cell[..., 3] < 16] = 0
    # Напівпрозорі диски гвинтів: розмішування з зеленого тла лишає їх ліловими — повернути до сірого
    r, g, b, a = (cell[..., i].astype(np.float32) for i in range(4))
    cell[..., 1] = np.where(a < 235, np.maximum(g, (r + b) / 2), g).astype(np.uint8)
    return palette(cell), [int(s.shape[1]), int(s.shape[0])]


def main():
    report = {}
    for name, (src, quad, fill) in PICS.items():
        cell, size = cell_of(SRC / src, quad, fill)
        out = ROOT / 'assets' / name
        Image.fromarray(cell).save(out, 'WEBP', lossless=True, quality=100, method=6)
        report[name] = {'source': src, 'quadrant': quad, 'size': size, 'bytes': out.stat().st_size}
    icons = sum((ROOT / 'assets' / f).stat().st_size for f in ('item-icons.png', 'loot-icons.webp', 'skylark-icon.webp'))
    report['iconsBytes'] = icons
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))
    if icons > LIMIT:
        raise SystemExit(f'{icons} байтів — понад гейт {LIMIT}')


if __name__ == '__main__':
    main()
