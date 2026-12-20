#!/usr/bin/env python3
"""п67.4 (Т.652, ADR-0329 п. 1 другого переліку): значки «Сенсорної щогли» і «Форсажу» та машина з модулем слота з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), аркуші 2 × 2 на хромакеї #00FF00 (промпти —
docs/design/style-references.md, «Т.652»):
  icons.jpg    — значки в стилі item-icons (С1, 3/4): чверті за ICON_QUAD (решта — запасні варіанти);
  machines.jpg — гравідирижабль-перехоплювач носом праворуч: ліворуч угорі — зі щоглою готовий, праворуч угорі — зі щоглою
                 пошкоджений, ліворуч унизу — з форсажем готовий, праворуч унизу — з форсажем пошкоджений.
Результат (чинні клітинки — байт у байт, перевіряється):
  assets/item-icons.png     — 1632 × 96: клітинки 15–16 — 'sensor-mast', 'afterburner' (порядок ITEM_ICON_IDS, src/ui/item-icon.ts);
  assets/fighter-systems.png — 192 × 192: рядок 0 — щогла, рядок 1 — форсаж; стовпець 0 — готовий, 1 — пошкоджений
                              (картка «Ангара», як fighter-cards.png); scripts/assets/p67-t652-report.json — розміри.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p67_t652.py [тека сирців]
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
ITEMS = ROOT / 'assets/item-icons.png'
SYSTEMS = ROOT / 'assets/fighter-systems.png'
REPORT = Path(__file__).resolve().parent / 'p67-t652-report.json'
CELL = 96
ICON_FILL = 88  # як FILL у convert_items_t436.py
CARD_FILL = 90  # як CARD_FILL у convert_p39_t395.py
FLAME_FADE = 6  # полум'я форсажу на сирці доходить до краю аркуша — м'яке згасання альфи на лівих стовпцях кадру
OLD_ITEMS = 15  # клітинки item-icons до п67.4
ICON_QUAD = {'sensor-mast': 0, 'afterburner': 1}  # чверть icons.jpg: 0 — ліворуч угорі, 1 — праворуч угорі, 2, 3 — низ


def quadrant(img, q):
    h, w = img.shape[0] // 2, img.shape[1] // 2
    return img[(q // 2) * h : (q // 2 + 1) * h, (q % 2) * w : (q % 2 + 1) * w].copy()


def figure(quad, side):
    fig = split_figures(quad, parts=1, grow=12)[0]
    return resize(fig, min(side / fig.shape[0], side / fig.shape[1]))


def paste_center(cell, s):
    y = (cell.shape[0] - s.shape[0]) // 2
    x = (cell.shape[1] - s.shape[1]) // 2
    cell[y : y + s.shape[0], x : x + s.shape[1]] = s


def icons():
    # Чинні 15 клітинок лишаються байт у байт: індекси палітри старого аркуша копіюються як є, а нові клітинки
    # перекладаються в ту саму палітру (256 кольорів з альфою) найближчим кольором RGBA — переквантування всього
    # аркуша зсунуло б кольори старих предметів (до 44 на канал у третині пікселів).
    old = Image.open(ITEMS)
    if old.mode != 'P' or old.height != CELL or old.width not in (CELL * OLD_ITEMS, CELL * (OLD_ITEMS + len(ICON_QUAD))):
        raise SystemExit(f'несподіваний аркуш item-icons: {old.mode} {old.size}')
    pal = np.array(old.getpalette()[: 256 * 3], np.int32).reshape(-1, 3)
    trns = np.frombuffer(old.info['transparency'], np.uint8).astype(np.int32)
    alpha = np.full(len(pal), 255, np.int32)
    alpha[: len(trns)] = trns
    pal_rgba = np.column_stack([pal, alpha])
    clear = int(np.argmin(alpha))  # повністю прозорий індекс
    idx = np.full((CELL, CELL * (OLD_ITEMS + len(ICON_QUAD))), clear, np.uint8)
    idx[:, : CELL * OLD_ITEMS] = np.asarray(old)[:, : CELL * OLD_ITEMS]
    sheet = matte(SRC / 'icons.jpg')
    report = {}
    for k, (item, q) in enumerate(ICON_QUAD.items()):
        cell = np.zeros((CELL, CELL, 4), np.uint8)
        s = figure(quadrant(sheet, q), ICON_FILL)
        paste_center(cell, s)
        px = cell.reshape(-1, 4).astype(np.int32)
        px[px[:, 3] == 0, :3] = 0
        d = ((px[:, None, :] - pal_rgba[None, :, :]) ** 2 * np.array([1, 1, 1, 2])).sum(-1)
        near = np.argmin(d, axis=1).astype(np.uint8)
        near[px[:, 3] == 0] = clear
        idx[:, (OLD_ITEMS + k) * CELL : (OLD_ITEMS + k + 1) * CELL] = near.reshape(CELL, CELL)
        report[item] = {'quadrant': q, 'size': [int(s.shape[1]), int(s.shape[0])]}
    out = Image.fromarray(idx, 'P')
    out.putpalette(old.getpalette())
    out.info['transparency'] = old.info['transparency']
    out.save(ITEMS, optimize=True, transparency=old.info['transparency'])
    if not np.array_equal(np.asarray(Image.open(ITEMS))[:, : CELL * OLD_ITEMS], np.asarray(old)[:, : CELL * OLD_ITEMS]):
        raise SystemExit('чинні клітинки item-icons змінились')
    return report


def machines():
    sheet = matte(SRC / 'machines.jpg')
    out = np.zeros((CELL * 2, CELL * 2, 4), np.uint8)
    report = {}
    for q, name in enumerate(('mast', 'mastHurt', 'afterburner', 'afterburnerHurt')):
        s = figure(quadrant(sheet, q), CARD_FILL)
        if name.startswith('afterburner'):
            s = s.copy()
            ramp = (np.arange(1, FLAME_FADE + 1) / (FLAME_FADE + 1))[None, :]
            s[:, :FLAME_FADE, 3] = (s[:, :FLAME_FADE, 3] * ramp).astype(np.uint8)
        r, c = q // 2, q % 2
        paste_center(out[r * CELL : (r + 1) * CELL, c * CELL : (c + 1) * CELL], s)
        report[name] = {'size': [int(s.shape[1]), int(s.shape[0])]}
    out[out[..., 3] == 0] = 0
    Image.fromarray(out, 'RGBA').save(SYSTEMS, optimize=True)
    return report


def main():
    report = {'icons': icons(), 'machines': machines()}
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
