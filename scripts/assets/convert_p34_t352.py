#!/usr/bin/env python3
"""п34.3 (Т.352, ADR-0267 В1): кадри пострілу вгору / униз Аватара з нового аркуша Gemini — як кадри ходу Т.330.

Сирець — у теці (аргумент; типово assets-src/, поза git), хромакей #00FF00, фігури обличчям ПРАВОРУЧ:
  avatar-aim-raw.jpg — 1376 × 768, аркуш Gemini Т.352 як є: чотири фігури — «стій», крок (зайвий, Gemini додав сам),
                       «постріл угору», «постріл униз»; prep_sheet прибирає крок і пише avatar-aim.jpg;
  avatar-aim.jpg     — три пози: «стій», «постріл угору», «постріл униз» (якщо avatar-aim-raw.jpg немає — береться він).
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


def prep_sheet(raw, out):
    """Чотири фігури аркуша → три: прибрати другу (крок), решту поставити в ряд з проміжком 60 px, висоту не чіпати.

    Фігура — велика компонента зв'язності не-зеленого (> 2000 px); дрібні клапті диму — до фігури з найближчим
    центроїдом по x; межа фігури — 6 px навколо її пікселів (м'який край хромакею)."""
    from scipy import ndimage

    img = np.asarray(Image.open(raw).convert('RGB'))
    a = img.astype(int)
    fg = (a[..., 1] - np.maximum(a[..., 0], a[..., 2])) < 80
    lab, n = ndimage.label(fg)
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    cms = ndimage.center_of_mass(fg, lab, range(1, n + 1))
    mains = sorted((i + 1 for i in range(n) if sizes[i] > 2000), key=lambda k: cms[k - 1][1])
    if len(mains) != 4:
        raise SystemExit(f'{raw.name}: фігур {len(mains)}, а чекали 4')
    assign = np.zeros(n + 1, int)
    for i in range(1, n + 1):
        assign[i] = i if i in mains else min(mains, key=lambda k: abs(cms[k - 1][1] - cms[i - 1][1]))
    owner = assign[lab]
    dist, idx = ndimage.distance_transform_edt(lab == 0, return_indices=True)
    near = owner[idx[0], idx[1]]
    near[dist > 6] = 0
    sheet = np.zeros_like(img)
    sheet[...] = (0, 255, 0)
    x = 40
    for k in (mains[0], mains[2], mains[3]):
        m = near == k
        xs = np.where(m.any(axis=0))[0]
        x0, x1 = xs[0], xs[-1] + 1
        w = x1 - x0
        sheet[:, x : x + w] = np.where(m[:, x0:x1, None], img[:, x0:x1], sheet[:, x : x + w])
        x += w + 60
    Image.fromarray(sheet).save(out, quality=95)


def main():
    if (SRC / 'avatar-aim-raw.jpg').exists():
        prep_sheet(SRC / 'avatar-aim-raw.jpg', SRC / 'avatar-aim.jpg')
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
