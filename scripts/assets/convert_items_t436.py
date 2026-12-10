#!/usr/bin/env python3
"""п44.2 (Т.436, ADR-0284): картинки предметів «Кузні» й рецептів казана з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git): sheet1.jpg … sheet4.jpg — аркуші 2 × 2 (1024 × 1024) на
хромакеї #00FF00, предмети в ракурсі 3/4 (стиль С1; промпти — docs/design/style-references.md, «Т.436»):
  sheet1 — гель, граната, око, важка броня; sheet2 — (запасна легка броня), гарматний модуль, заряд, глушник;
  sheet3 — приціл, магазин, ствол, димова шашка; sheet4 — стимулятор, щит, еліксир, легка броня.
Результат: assets/item-icons.png — 1440 × 96 (палітра з альфою), 15 клітинок 96 × 96 у порядку ITEM_ICON_IDS (src/ui/item-icon.ts),
предмет — у квадраті FILL px по центру клітинки; scripts/assets/items-t436-report.json — розміри.
Запуск з кореня репозиторію: python3 scripts/assets/convert_items_t436.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_units_t133 import matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
OUT = ROOT / 'assets/item-icons.png'
REPORT = Path(__file__).resolve().parent / 'items-t436-report.json'
CELL = 96
FILL = 88
# id → (аркуш, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу); порядок = ITEM_ICON_IDS
CELLS = {
    'medkit': (1, 0),
    'grenade': (1, 1),
    'optics': (1, 2),
    'armor': (1, 3),
    'light-armor': (4, 3),
    'gun-module': (2, 1),
    'breach-charge': (2, 2),
    'jammer': (2, 3),
    'scope': (3, 0),
    'mag': (3, 1),
    'long-barrel': (3, 2),
    'stim': (4, 0),
    'shield': (4, 1),
    'elixir': (4, 2),
    'smoke': (3, 3),
}


def main():
    sheets = {i: matte(SRC / f'sheet{i}.jpg') for i in range(1, 5)}
    atlas = np.zeros((CELL, CELL * len(CELLS), 4), np.uint8)
    report = {}
    for k, (item, (sheet, q)) in enumerate(CELLS.items()):
        img = sheets[sheet]
        h, w = img.shape[0] // 2, img.shape[1] // 2
        quad = img[(q // 2) * h : (q // 2 + 1) * h, (q % 2) * w : (q % 2 + 1) * w].copy()
        fig = split_figures(quad, parts=1, grow=12)[0]
        s = resize(fig, min(FILL / fig.shape[0], FILL / fig.shape[1]))
        y = (CELL - s.shape[0]) // 2
        x = k * CELL + (CELL - s.shape[1]) // 2
        atlas[y : y + s.shape[0], x : x + s.shape[1]] = s
        report[item] = {'sheet': sheet, 'quadrant': q, 'size': [int(s.shape[1]), int(s.shape[0])]}
    atlas[atlas[..., 3] == 0] = 0
    # палітра 256 кольорів з альфою: 185 → ≈ 45 КБ без видимої різниці на 52 px (вага assets/ — гейт п44.5)
    img = Image.fromarray(atlas, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    img.save(OUT, optimize=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
