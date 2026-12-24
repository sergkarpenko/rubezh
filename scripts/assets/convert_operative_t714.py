#!/usr/bin/env python3
"""Т.714 (п74.7, ADR-0350), Т.715 (п74.8, ADR-0351): пози оперативника — аркуш assets/operative-poses.webp із сирців Gemini.

Вхід — тека сирців (поза git, файли проєкту: t714/raw/): crouch-<вигляд>.jpg — дві фігури на хромакеї #00FF00, «стоїть» і
«навприсядки»; throw-<вигляд>.jpg — три, «стоїть», «замах» із гранатою і «кинув» з порожньою рукою; вигляд — side, back,
front, зброя з правого боку малюнка. Масштаб — за фігурою, що стоїть: її зріст дорівнює зросту кадру «стій» атласа, тож
поза нижча чи вища рівно настільки, наскільки намальовано.
Кадр — 128 × 128 (кадр атласа 96 і поле 16, як в units-poses.webp); ступні — на рядку ступнів кадру «стій».
Результат:
  assets/operative-poses.webp — 3 стовпці: бік, спина, обличчя; ряди: навприсядки, замах, кинув (`crouchPose` і
    `throwPose` у src/unit-aim.ts);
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
PARTS = {'crouch': 2, 'throw': 3}  # фігур на сирці, перша — «стоїть»


def figures(f, parts):
    if not f.is_file():
        raise SystemExit(f'немає сирця {f}')
    img = matte(f)
    edge = np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])[:, 3]
    if (edge > 128).any():
        raise SystemExit(f'{f.name}: фігура торкається краю сирця')
    return split_figures(img, parts=parts)


def poses(kind, name, idle, mid):
    """Кадри одного сирця: усі фігури після «стоїть»; mid — де в сирці середина фігури, що має стати над ступнями «стій»."""
    stand, *figs = figures(SRC / f'{kind}-{name}.jpg', PARTS[kind])
    left, top, right, bottom = bbox(idle[..., 3])
    scale = (bottom - top) / (stand.shape[0] - head_top(stand, feet_x(stand), HEAD[name]))
    out = []
    for fig in figs:
        x = PAD + feet_x(idle[top:bottom]) - mid(fig) * scale
        y = PAD + bottom - bbox(fig[..., 3])[3] * scale
        out.append(cell(resize(fig, scale), round(x), round(y), f'{kind}-{name}'))
    return out, {'scale': round(scale, 4), 'box': [[v - PAD for v in bbox(o[..., 3])] for o in out]}


def middle(fig):
    """Навприсядки коліно й ступня стоять ширше за ступні «стій»: над ними — середина фігури."""
    x0, _, x1, _ = bbox(fig[..., 3])
    return (x0 + x1) / 2


def main():
    if SRC is None or not SRC.is_dir():
        raise SystemExit('чекаю теку сирців: crouch-<side|back|front>.jpg і throw-<side|back|front>.jpg')
    idle = np.asarray(atlas.crop((0, 0, FR, FR)))
    cols, report = [], {'stand': bbox(idle[..., 3])}
    for name in HEAD:
        low, crouch = poses('crouch', name, idle, middle)
        thrown, throw = poses('throw', name, idle, feet_x)  # ноги широко — середина між ступнями
        report[name] = {'scale': crouch['scale'], 'box': crouch['box'][0]}
        report[f'throw-{name}'] = {'scale': throw['scale'], 'windup': throw['box'][0], 'release': throw['box'][1]}
        cols.append(np.concatenate(low + thrown))
    Image.fromarray(np.concatenate(cols, axis=1), 'RGBA').save(OUT, quality=90, alpha_quality=100, method=6)
    REPORT.write_text('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in report.items()) + '\n}\n', encoding='utf-8')
    print(OUT.name, OUT.stat().st_size, 'байтів', report)


if __name__ == '__main__':
    main()
