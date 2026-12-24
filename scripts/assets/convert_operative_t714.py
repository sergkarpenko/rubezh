#!/usr/bin/env python3
"""Т.714 (п74.7, ADR-0350): оперативник навприсядки — аркуш assets/operative-poses.webp із сирців Gemini.

Вхід — тека сирців (поза git, файли проєкту: t714/raw/) з файлами crouch-side.jpg, crouch-back.jpg і crouch-front.jpg:
дві фігури на хромакеї #00FF00 — «стоїть» і «навприсядки», зброя з правого боку малюнка. Масштаб — за фігурою, що
стоїть: її зріст дорівнює зросту кадру «стій» атласа, тож присівши боєць нижчий рівно настільки, наскільки намальовано.
Кадр — 128 × 128 (кадр атласа 96 і поле 16, як в units-poses.webp); ступні — на рядку ступнів кадру «стій».
Результат:
  assets/operative-poses.webp — 3 стовпці: бік, спина, обличчя (`crouchPose` у src/unit-aim.ts);
  scripts/assets/operative-t714-report.json — масштаб, межі фігури в просторі кадру атласа 96 і межі кадру «стій».
Запуск з кореня репозиторію: python3 scripts/assets/convert_operative_t714.py <тека сирців>
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else None
sys.argv = sys.argv[:1]  # convert_units_t133 читає свій аргумент під час імпорту
from convert_aim_t704 import FR, OUT_FR, ROOT, atlas  # noqa: E402
from convert_poses_t709 import bbox, cell, head_top  # noqa: E402
from convert_units_t133 import feet_x, matte, resize, split_figures  # noqa: E402

OUT = ROOT / 'assets/operative-poses.webp'
REPORT = Path(__file__).resolve().parent / 'operative-t714-report.json'
PAD = (OUT_FR - FR) // 2
# Півширина смуги довкола ступнів, де шукати маківку фігури, що стоїть: піднята зброя має лишитись поза смугою
HEAD = {'side': 0.11, 'back': 0.11, 'front': 0.11}


def crouch(name, idle):
    f = SRC / f'crouch-{name}.jpg'
    if not f.is_file():
        raise SystemExit(f'немає сирця {f}')
    img = matte(f)
    edge = np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])[:, 3]
    if (edge > 128).any():
        raise SystemExit(f'{f.name}: фігура торкається краю сирця')
    stand, low = split_figures(img, parts=2)
    left, top, right, bottom = bbox(idle[..., 3])
    scale = (bottom - top) / (stand.shape[0] - head_top(stand, feet_x(stand), HEAD[name]))
    x0, y0, x1, y1 = bbox(low[..., 3])
    # коліно й ступня стоять ширше за ступні «стій»: над ними — середина фігури
    x = PAD + feet_x(idle[top:bottom]) - (x0 + x1) / 2 * scale
    out = cell(resize(low, scale), round(x), round(PAD + bottom - y1 * scale), f'crouch-{name}')
    return out, {'scale': round(scale, 4), 'box': [v - PAD for v in bbox(out[..., 3])]}


def main():
    if SRC is None or not SRC.is_dir():
        raise SystemExit('чекаю теку сирців: crouch-side.jpg, crouch-back.jpg, crouch-front.jpg')
    idle = np.asarray(atlas.crop((0, 0, FR, FR)))
    sheet, report = [], {'stand': bbox(idle[..., 3])}
    for name in HEAD:
        img, report[name] = crouch(name, idle)
        sheet.append(img)
    Image.fromarray(np.concatenate(sheet, axis=1), 'RGBA').save(OUT, quality=90, alpha_quality=100, method=6)
    REPORT.write_text('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in report.items()) + '\n}\n', encoding='utf-8')
    print(OUT.name, OUT.stat().st_size, 'байтів', report)


if __name__ == '__main__':
    main()
