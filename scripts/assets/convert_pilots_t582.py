#!/usr/bin/env python3
"""п59.3 (Т.582, ADR-0315 п. 4): бюсти шести пілотів перехоплювачів з аркуша Gemini.

Сирець — assets-src/pilots.png (поза git; аргумент — інший шлях): 3 × 2 плитки на темному тлі, у манері бюстів
assets/portraits.png. Порядок плиток — порядок позивних пілотів (останні шість CALLSIGNS у src/core/career.ts,
`pilotFace` у src/ui/pilot.ts): Оракул, Мангуст, Вектор, Сапсан, Шаман, Ґрафіт.
Результат — assets/pilot-portraits.png, 576 × 96 (клітинки 96 × 96, стовпець = обличчя).
Межі плиток шукаються за тлом аркуша; з плитки береться центрований квадрат.
Запуск з кореня репозиторію: python3 scripts/assets/convert_pilots_t582.py [аркуш]
"""

from pathlib import Path
import sys

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src/pilots.png'
OUT = ROOT / 'assets/pilot-portraits.png'
CELL = 96
COLS, ROWS = 3, 2


def runs(profile, bg):
    on = np.flatnonzero(np.abs(profile - bg) > 6)
    if on.size == 0:
        return []  # однотонний аркуш — main скаже, скільки плиток чекав
    cuts = np.flatnonzero(np.diff(on) > 1)
    starts = np.concatenate([[on[0]], on[cuts + 1]])
    ends = np.concatenate([on[cuts], [on[-1]]])
    return list(zip(starts.tolist(), ends.tolist()))


def main():
    sheet = Image.open(SRC).convert('RGB')
    grey = np.asarray(sheet.convert('L')).astype(np.float32)
    bg = float(grey[:10, :10].mean())
    xs, ys = runs(grey.mean(axis=0), bg), runs(grey.mean(axis=1), bg)
    if len(xs) != COLS or len(ys) != ROWS:
        raise SystemExit(f'чекав {COLS} × {ROWS} плиток, знайшов {len(xs)} × {len(ys)}')
    out = Image.new('RGB', (CELL * COLS * ROWS, CELL))
    for i in range(COLS * ROWS):
        (x0, x1), (y0, y1) = xs[i % COLS], ys[i // COLS]
        side = min(x1 - x0, y1 - y0) + 1
        left = x0 + (x1 - x0 + 1 - side) // 2
        top = y0 + (y1 - y0 + 1 - side) // 2
        tile = sheet.crop((left, top, left + side, top + side)).resize((CELL, CELL), Image.LANCZOS)
        out.paste(tile, (i * CELL, 0))
    out.save(OUT)
    print(OUT.relative_to(ROOT), out.size)


if __name__ == '__main__':
    main()
