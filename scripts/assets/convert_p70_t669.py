#!/usr/bin/env python3
"""п70.4 (Т.669, ADR-0333 п. 7): «Ткач» і сцена «Ретранслятора» з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), хромакей #00FF00, фігури обличчям ПРАВОРУЧ:
  weaver-pose.jpg — 5 поз (стоїть, крок, крок, постріл, лежить);
  weaver-aim.jpg  — 3 пози: стоїть, постріл угору, постріл униз;
  weaver-bust.jpg — чотири бюсти (стовпець меню — за іменем);
  relay-scene.jpg — сцена брифінгу «Ретранслятора» 16:9.
Результат:
  assets/units-atlas.png      — 672 × 1632: ряди 0–15 без змін (перевірка), ряд 16 — «Ткач» (ATLAS_ROW.weaver);
  assets/enemy-portraits.png  — 384 × 1344: ряди 0–12 без змін (перевірка), ряд 13 — «Ткач» (FACE_ORDER);
  assets/missions/inc-relay.webp — 688 × 384 (обрізка й яскравість — як у convert_p63_t617.py);
  scripts/assets/p70-t669-report.json — масштаби, якорі дула (MUZZLE_ANCHOR, MUZZLE_AIM у src/render-units.ts).
Запуск з кореня репозиторію: python3 scripts/assets/convert_p70_t669.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import convert_p29_t293 as p29  # noqa: E402
import convert_portraits_t222 as por  # noqa: E402
from convert_missions_t360 import darken_to, mean_lum  # noqa: E402
from convert_scenes_t359 import cover, trim_dark  # noqa: E402
from convert_units_t133 import FR  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
FACES = ROOT / 'assets/enemy-portraits.png'
REPORT = Path(__file__).resolve().parent / 'p70-t669-report.json'

ROW = 16  # = ATLAS_ROW.weaver; ряди 0–15 — чинні
FACE_ROW = 13  # = FACE_ORDER.indexOf('weaver'); ряди 0–12 — чинні

p29.SRC = SRC
p29.TYPES['weaver'] = (ROW, 60, 0.85, 5)


def units(report):
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * 7 or old.shape[0] not in (FR * ROW, FR * (ROW + 1)):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * (ROW + 1), FR * 7, 4), np.uint8)
    atlas[: FR * ROW] = old[: FR * ROW]
    frames, info = p29.build_pose('weaver')
    for col, fr in enumerate(frames):
        atlas[ROW * FR :, col * FR : (col + 1) * FR] = fr
    aims, info['aim'] = p29.build_aim('weaver', atlas)
    for a, fr in aims.items():
        c = p29.aim.AIM_COL[a]
        atlas[ROW * FR :, c * FR : (c + 1) * FR] = fr
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[: FR * ROW], old[: FR * ROW]):
        raise SystemExit('змінились ряди 0–15 атласа бійців')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    report['weaver'] = info


def busts(report):
    oldf = np.asarray(Image.open(FACES).convert('RGB'))
    if oldf.shape[0] not in (por.CELL * FACE_ROW, por.CELL * (FACE_ROW + 1)):
        raise SystemExit(f'несподіваний розмір бюстів: {oldf.shape}')
    faces = np.zeros((por.CELL * (FACE_ROW + 1), por.CELL * 4, 3), np.uint8)
    faces[: por.CELL * FACE_ROW] = oldf[: por.CELL * FACE_ROW]
    report['weaverBust'] = []
    for col, (cell, info) in enumerate(p29.busts(SRC / 'weaver-bust.jpg', 4)):
        faces[FACE_ROW * por.CELL :, col * por.CELL : (col + 1) * por.CELL] = cell
        report['weaverBust'].append(info)
    Image.fromarray(faces, 'RGB').save(FACES, optimize=True)


def scene(report):
    # еталон яскравості — як у convert_p63_t617.py: середня сцен віх assets/scenes × 1,05
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted((ROOT / 'assets/scenes').glob('*.webp')) if not p.stem.startswith(('siege', 'last-stand', 'victory-5'))]
    target = float(np.mean(ref)) * 1.05
    img = Image.open(SRC / 'relay-scene.jpg').convert('RGB')
    lum = np.asarray(img.convert('L'), dtype=np.float32)
    pic, crop = cover(img, trim_dark(lum, (0, 0, *img.size)))
    before = mean_lum(pic)
    pic, gamma = darken_to(pic, target)
    pic.save(ROOT / 'assets/missions/inc-relay.webp', 'WEBP', quality=80, method=6)
    report['scene'] = {'target': round(target, 2), 'size': list(img.size), 'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma}


def main():
    report = {}
    units(report)
    busts(report)
    scene(report)
    # рядок на ключ (багаторядковий звіт роздував би диф)
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    w = report['weaver']
    print(json.dumps({'muzzle': w['muzzle'], 'walkIoU': w.get('walkIoU'), 'aim': {d: w['aim'][d]['muzzle'] for d in ('up', 'down')}}, ensure_ascii=False))


if __name__ == '__main__':
    main()
