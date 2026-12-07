#!/usr/bin/env python3
"""п34.3 (Т.352, ADR-0267 В1): кадри пострілу вгору / униз Аватара з нового аркуша Gemini — як кадри ходу Т.330.

Сирець — у теці (аргумент; типово assets-src/, поза git), хромакей #00FF00, фігури обличчям ПРАВОРУЧ:
  avatar-aim.jpg — 1376 × 768, три пози Аватара на ногах: «стій», «постріл угору», «постріл униз».
Результат:
  assets/units-atlas.png — 672 × 1344: змінено лише ряд 11 (ATLAS_ROW.avatar), стовпці 5–6 (ATLAS_AIM_COL);
                           решта клітинок — байт у байт (перевірка);
  scripts/assets/p34-t352-report.json — масштаб і якорі дула (MUZZLE_AIM.avatar у src/render.ts).
Масштаб і ступні — з кадру «стій» атласа (build_aim з convert_p29_t293.py), маска розділу фігур — 5, як Т.330.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p34_t352.py [тека сирців]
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
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
REPORT = Path(__file__).resolve().parent / 'p34-t352-report.json'
AVATAR_ROW = 11  # = ATLAS_ROW.avatar
ROWS = 14  # ряди атласа після Т.331 (техномант — ряд 13)

p29.SRC = SRC
p29.TYPES['avatar'] = (AVATAR_ROW, 86, 0.85, 5)  # як convert_p31_t330.py
p29.NO_FRONT.add('avatar')  # промінь з кристала в грудях — угору майже над ним, як у Вартового


def main():
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[:2] != (FR * ROWS, FR * 7):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = old.copy()
    aims, info = p29.build_aim('avatar', atlas)
    cols = []
    for a, fr in aims.items():
        c = p29.aim.AIM_COL[a]
        cols.append(c)
        atlas[AVATAR_ROW * FR : (AVATAR_ROW + 1) * FR, c * FR : (c + 1) * FR] = fr
    atlas[atlas[..., 3] == 0] = 0
    keep = np.ones(atlas.shape[:2], bool)
    for c in cols:
        keep[AVATAR_ROW * FR : (AVATAR_ROW + 1) * FR, c * FR : (c + 1) * FR] = False
    if not np.array_equal(atlas[keep], old[keep]):
        raise SystemExit('змінились клітинки атласа поза пострілом Аватара')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    REPORT.write_text(json.dumps({'avatarAim': info}, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'up': info['up']['muzzle'], 'down': info['down']['muzzle']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
