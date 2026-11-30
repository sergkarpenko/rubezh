#!/usr/bin/env python3
"""п26.5 (Т.266, ADR-0217): тайли особливостей районів з аркуша Gemini.

Сирець — один аркуш 16:9 на хромакеї #00FF00 (Gemini склав його сіткою 2 × 4): угорі зліва направо —
бочка «А» (барабан), бочка «Б» (газові балони), балкон «А» (латунні ґрати), балкон «Б» (мармур зі склом);
унизу — балкон «Б» ще раз (не береться), ліхтар «А» (чавунний), ліхтар «Б» (латунна клітка).
Результат — стовпець 5 атласа assets/district-tiles.png (240 × 192 → 288 × 192; стовпці 0–4 — без змін,
з чинного атласа): ряд «Шпилів» (north) — балкон (уся клітинка, непрозорий, яскравість × BALCONY_GAIN),
ряд «Промзони» (east) — бочка (більша сторона LOW_PX, низ на LOW_BOTTOM px, як низькі ADR-0198),
ряд «Нетрів» (south) — ліхтар (висота LAMP_PX, по центру, той самий низ); ряд Порту (west) — порожній.
Звіт — scripts/assets/features-t266-report.json. Матування — з convert_units_t133.py (потрібен scipy).
Запуск з кореня репозиторію: python3 scripts/assets/convert_features_t266.py <аркуш.jpg> [a|b]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

from convert_units_t133 import matte, resize
from convert_districts_t243 import GREEN_MAX, LOW_BOTTOM, LOW_PX, T, full_cell, green_max, info, place

ROOT = Path(__file__).resolve().parents[2]
SHEET = Path(sys.argv[1])
VARIANT = sys.argv[2] if len(sys.argv) > 2 else 'a'
ATLAS = ROOT / 'assets/district-tiles.png'
REPORT = Path(__file__).resolve().parent / 'features-t266-report.json'
COL = 5
ROWS = {'north': 1, 'east': 2, 'south': 3}  # DISTRICT_ROW у src/render.ts
LAMP_PX = 44
BALCONY_GAIN = 0.8  # балкон — підлога під бійцем: темніше за стіну, щоб фігура читалась


def figures(img):
    """Сім фігур аркуша: угорі чотири (за x), унизу три (за x)."""
    mask = img[..., 3] > 128
    lbl, n = ndimage.label(ndimage.binary_dilation(mask, iterations=5))
    sizes = ndimage.sum(mask, lbl, range(1, n + 1))
    keep = [k + 1 for k in np.argsort(sizes)[::-1][:7]]
    figs = []
    for k in keep:
        own = lbl == k
        ys, xs = np.where(own & mask)
        fig = img[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy()
        fig[..., 3] *= own[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        figs.append(((ys.min() + ys.max()) / 2, xs.min(), fig))
    mid = img.shape[0] / 2
    top = [f for _, _, f in sorted((f for f in figs if f[0] < mid), key=lambda f: f[1])]
    low = [f for _, _, f in sorted((f for f in figs if f[0] >= mid), key=lambda f: f[1])]
    if len(top) != 4 or len(low) != 3:
        raise SystemExit(f'очікував 4 + 3 фігури, знайшов {len(top)} + {len(low)}')
    return top, low


def standing(fig, px):
    """Об'єкт на підлозі: більша сторона (бочка) чи висота (ліхтар) — px, по центру, низ на LOW_BOTTOM."""
    h, w = fig.shape[:2]
    sp = resize(fig, px / max(h, w))
    cell = np.zeros((T, T, 4), np.uint8)
    sh, sw = sp.shape[:2]
    place(cell, sp, (T - sw) // 2, T - LOW_BOTTOM - sh)
    return cell, green_max(sp)


def main():
    top, low = figures(matte(SHEET))
    pick = 0 if VARIANT == 'a' else 1
    barrel, gb = standing(top[pick], LOW_PX)
    balcony, gc = full_cell(top[2 + pick], BALCONY_GAIN)
    lamp, gl = standing(low[1 + pick], LAMP_PX)
    old = np.asarray(Image.open(ATLAS).convert('RGBA'))[:, : T * COL]
    atlas = np.zeros((old.shape[0], T * (COL + 1), 4), np.uint8)
    atlas[:, : T * COL] = old
    report = {}
    for name, d, cell, src, g in (
        ('balcony', 'north', balcony, top[2 + pick], gc),
        ('barrel', 'east', barrel, top[pick], gb),
        ('lamp', 'south', lamp, low[1 + pick], gl),
    ):
        if g > GREEN_MAX:
            raise SystemExit(f'{name}: зелений відблиск {g} > {GREEN_MAX}')
        r = ROWS[d]
        atlas[r * T : (r + 1) * T, COL * T : (COL + 1) * T] = cell
        report[name] = info(cell, name, src, g)
    if report['balcony']['opaque'] < 0.9:
        raise SystemExit(f'балкон займає {report["balcony"]["opaque"]} клітинки (< 0,9)')
    atlas[atlas[..., 3] == 0] = 0
    Image.fromarray(atlas, 'RGBA').save(ATLAS, optimize=True)
    lines = ['{', f' "variant": "{VARIANT}",'] + [f' "{k}": ' + json.dumps(v, ensure_ascii=False) + ',' for k, v in report.items()]
    lines[-1] = lines[-1].rstrip(',')
    REPORT.write_text('\n'.join(lines + ['}']) + '\n')
    json.loads(REPORT.read_text())
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
