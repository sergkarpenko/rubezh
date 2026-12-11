#!/usr/bin/env python3
"""п44.3 (Т.437, ADR-0284): картинки шести проєктів «Лабораторії» без свого предмета — з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/t437/, поза git): sheet1.jpg, sheet2.jpg — аркуші 2 × 2 (1024 × 1024) на
хромакеї #00FF00, стиль С1 як у п44.2 (промпти — docs/design/style-references.md, «Т.437»):
  sheet1 — розширення лабораторії, тактична мережа, анатомія Розриву, пеленг брами;
  sheet2 — ключ брами, збройові модулі (нижні дві чверті — запасні варіанти, не взято).
Результат: assets/project-icons.png — 576 × 96 (палітра з альфою), 6 клітинок 96 × 96 у порядку PROJECT_ICON_IDS
(src/ui/project-icon.ts); scripts/assets/projects-t437-report.json — розміри.
Запуск з кореня репозиторію: python3 scripts/assets/convert_projects_t437.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_units_t133 import matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src/t437'
OUT = ROOT / 'assets/project-icons.png'
REPORT = Path(__file__).resolve().parent / 'projects-t437-report.json'
CELL = 96
FILL = 88
# id → (аркуш, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу); порядок = PROJECT_ICON_IDS
CELLS = {
    'lab-extension': (1, 0),
    'tac-net': (1, 1),
    'rift-anatomy': (1, 2),
    'gate-bearing': (1, 3),
    'gate-key': (2, 0),
    'weapon-mods': (2, 1),
}


def main():
    sheets = {i: matte(SRC / f'sheet{i}.jpg') for i in (1, 2)}
    atlas = np.zeros((CELL, CELL * len(CELLS), 4), np.uint8)
    report = {}
    for k, (pid, (sheet, q)) in enumerate(CELLS.items()):
        img = sheets[sheet]
        h, w = img.shape[0] // 2, img.shape[1] // 2
        quad = img[(q // 2) * h : (q // 2 + 1) * h, (q % 2) * w : (q % 2 + 1) * w].copy()
        fig = split_figures(quad, parts=1, grow=12)[0]
        s = resize(fig, min(FILL / fig.shape[0], FILL / fig.shape[1]))
        y = (CELL - s.shape[0]) // 2
        x = k * CELL + (CELL - s.shape[1]) // 2
        atlas[y : y + s.shape[0], x : x + s.shape[1]] = s
        report[pid] = {'sheet': sheet, 'quadrant': q, 'size': [int(s.shape[1]), int(s.shape[0])]}
    atlas[atlas[..., 3] == 0] = 0
    # палітра 256 кольорів з альфою, як item-icons.png (вага assets/ — гейт п44.5)
    img = Image.fromarray(atlas, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    img.save(OUT, optimize=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
