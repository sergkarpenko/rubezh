#!/usr/bin/env python3
"""п31.6 (Т.331, ADR-0261 п. 6): техномант «Ескорту» без статичного кадру — ряд 13 атласа бійців з аркуша Gemini.

Сирець — у теці (аргумент; типово assets-src/, поза git), 1376 × 768, хромакей #00FF00, фігура обличчям ПРАВОРУЧ:
  technomancer-pose.jpg — п'ять поз техноманта (стоїть, крок, крок, пригнувся, лежить) — 280 (е).
Результат (решта клітинок — байт у байт, перевіряється):
  assets/units-atlas.png — 672 × 1344: ряд 13 — техномант (TECHNOMANCER_ATLAS_ROW у src/render.ts, натив — праворуч,
                           як оперативник і цивільний), стовпці 0–4; стовпці 5–6 порожні;
  scripts/assets/p31-t331-report.json.
Повторний запуск на вже зміненому атласі дає той самий результат.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p31_t331.py [тека]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import convert_p29_t293 as p29  # noqa: E402
from convert_units_t133 import FR  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
UNITS = ROOT / 'assets/units-atlas.png'
REPORT = Path(__file__).resolve().parent / 'p31-t331-report.json'

TECH_ROW = 13  # = TECHNOMANCER_ATLAS_ROW
ROWS = 14
# висота фігури ≈ 58 px — як чинний кадр техноманта на аркуші місій (MISSION_OBJECT_COL.technomancer), вищий за цивільного
p29.TYPES['technomancer'] = (TECH_ROW, 58, 0.85, 9)


def cell(atlas, row, col):
    return atlas[row * FR : (row + 1) * FR, col * FR : (col + 1) * FR]


def box(fr):
    ys, xs = np.where(fr[..., 3] > 40)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def main():
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * 7 or old.shape[0] not in (FR * 13, FR * ROWS):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * ROWS, FR * 7, 4), np.uint8)
    atlas[: FR * 13] = old[: FR * 13]
    keep = atlas.copy()
    # build_row дзеркалить у натив ворога — повертаємо праворуч, як цивільного (convert_p31_t330.py)
    frames, info = p29.build_pose('technomancer')
    for col, fr in enumerate(frames):
        cell(atlas, TECH_ROW, col)[:] = fr[:, ::-1]
    atlas[atlas[..., 3] == 0] = 0
    mask = np.ones(atlas.shape[:2], bool)
    mask[TECH_ROW * FR :] = False
    if not np.array_equal(atlas[mask], keep[mask]):
        raise SystemExit('змінились клітинки атласа бійців поза кроком')
    info['bbox'] = [list(box(cell(atlas, TECH_ROW, c))) for c in range(5)]
    report = {'technomancer': {k: info[k] for k in ('scale', 'anchorX', 'centred', 'bbox', 'walkIoU')}}
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
