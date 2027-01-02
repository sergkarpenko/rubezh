#!/usr/bin/env python3
"""п91.5 (Т.851, ADR-0381 п. 36): «Борсук» — фігура на полі (ціла й знищена) і значок предмета.

Сирці — у теці (аргумент; типово assets-src/, поза git), аркуші 2 × 2 на хромакеї #00FF00 — знімки вкладки Gemini
(промпти — docs/design/style-references.md, «Т.851»): figure.png — цілий робот збоку, стволом праворуч; wreck.png — той
самий аркуш зі знищеними; icon.png — 3/4 для плитки. Матування — unmix і palette з convert_p75_t724.py.
Результат (96 кольорів з альфою, без втрат):
  assets/robot.webp — 192 × 96: цілий і знищений в одному масштабі, низ коліс — рядок FEET;
  assets/robot-<тема>.webp — 96 × 96: цілий з вогнями в акценті теми, як турель бази (theme_node_icon_t387.recolor);
  assets/robot-icon.webp — 96 × 96.
Звіт — scripts/assets/p91-t851-report.json. Потрібні numpy, scipy, pillow, zopfli.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p91_t851.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import theme_node_icon_t387 as node  # noqa: E402
from convert_p75_t724 import CELL, palette, unmix  # noqa: E402
from convert_p82_t783 import cell_of  # noqa: E402
from convert_p83_t794 import framed  # noqa: E402
from convert_units_t133 import resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
REPORT = Path(__file__).resolve().parent / 'p91-t851-report.json'
LIMIT = 76 * 1024  # усі файли значків предметів разом — гейт e2e/item-pics.scenario.ts
QUAD = 2  # вибір власника; чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу
WIDTH = 94  # довжина корпуса в кадрі 96
ICON = 90  # значок — до 4 КБ, щоб Vite вписав його в код, як «Жайвора» й «Крота»
FEET = 84  # низ коліс, рядок кадру (ROBOT_FEET у src/render-units.ts)


def quarter(path, quad):
    img, _ = unmix(framed(path))
    h, w = img.shape[0] // 2, img.shape[1] // 2
    return img[(quad // 2) * h : (quad // 2 + 1) * h, (quad % 2) * w : (quad % 2 + 1) * w].copy()


def figures(src_dir, quad):
    # Знищений — правка того самого аркуша: місце й масштаб — за рамкою цілого, щоб корпус не стрибав у кадрі загибелі
    whole = quarter(src_dir / 'figure.png', quad)
    wreck = quarter(src_dir / 'wreck.png', quad)
    fig = split_figures(whole.copy(), parts=1, grow=12)[0]
    mask = whole[..., 3] > 128
    ys, xs = np.where(mask)
    y1 = int(ys.max()) + 1
    x0 = int(xs.min())
    scale = WIDTH / fig.shape[1]
    sheet = np.zeros((CELL, CELL * 2, 4), np.uint8)
    for i, src in enumerate((whole, wreck)):
        part = src[y1 - fig.shape[0] : y1, x0 : x0 + fig.shape[1]]
        s = resize(part, scale)
        x = i * CELL + (CELL - s.shape[1]) // 2
        sheet[FEET - s.shape[0] : FEET, x : x + s.shape[1]] = s
    sheet[sheet[..., 3] < 16] = 0
    return palette(sheet), [int(s.shape[1]), int(s.shape[0])]


def build(src_dir, quad, out_dir):
    save = lambda img, name: img.save(out_dir / name, 'WEBP', lossless=True, quality=100, method=6)  # noqa: E731
    sheet, size = figures(src_dir, quad)
    save(Image.fromarray(sheet), 'robot.webp')
    whole = Image.fromarray(sheet[:, :CELL])
    names = ['robot.webp', 'robot-icon.webp']
    for theme in (*node.tp.THEMES, *node.tp.CURVES):
        names.append(f'robot-{theme}.webp')
        save(node.recolor(whole, theme), names[-1])
    cell, icon_size = cell_of(framed(src_dir / 'icon.png'), quad, ICON)
    save(Image.fromarray(cell), 'robot-icon.webp')
    return {'quadrant': quad, 'figure': size, 'icon': icon_size, 'bytes': {n: (out_dir / n).stat().st_size for n in names}}


def main():
    report = build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src', QUAD, ROOT / 'assets')
    files = ('item-icons.png', 'loot-icons.webp', 'skylark-icon.webp', 'mole-icon.webp', 'robot-icon.webp')
    icons = sum((ROOT / 'assets' / f).stat().st_size for f in files)
    report['iconsBytes'] = icons
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))
    if icons > LIMIT:
        raise SystemExit(f'{icons} байтів — понад гейт {LIMIT}')


if __name__ == '__main__':
    main()
