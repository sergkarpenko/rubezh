#!/usr/bin/env python3
"""Т.733 (п76.2, ADR-0356 рішення 8): фігура бійця вікна «Спорядження перед вильотом» — assets/operative-figure.webp.

Вхід — тека сирців (поза git, файли проєкту: t710/raw/): player-front.jpg — дві фігури оперативника обличчям на хромакеї
#00FF00; береться ліва, «наготові» — та сама, що й кадр «обличчям» аркуша units-poses.webp.
Результат: фігура сирця без зменшення (289 × 589), обрізана по краю, WebP з альфою, до 40 960 байтів (рішення 9).
Запуск з кореня репозиторію: python3 scripts/assets/convert_figure_t733.py <тека сирців>
"""

from pathlib import Path
import sys

import numpy as np
from PIL import Image

if len(sys.argv) != 2:
    raise SystemExit('потрібна тека сирців: python3 scripts/assets/convert_figure_t733.py <тека>')
SRC = Path(sys.argv[1]) / 'player-front.jpg'
sys.argv = sys.argv[:1]  # convert_units_t133 читає свій аргумент під час імпорту
from convert_units_t133 import matte, split_figures  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / 'assets/operative-figure.webp'
LIMIT = 40 * 1024
MAX_H = 600

fig = Image.fromarray(np.clip(split_figures(matte(SRC), parts=2)[0], 0, 255).astype(np.uint8), 'RGBA')
if fig.height > MAX_H:
    raise SystemExit(f'фігура {fig.size} вища за {MAX_H} px')
fig.save(OUT, 'WEBP', quality=85, method=6)
size = OUT.stat().st_size
if size > LIMIT:
    raise SystemExit(f'{OUT.name}: {size} байтів — понад {LIMIT}')
print(OUT.name, fig.size, size, 'байтів')
