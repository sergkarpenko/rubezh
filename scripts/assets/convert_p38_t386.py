#!/usr/bin/env python3
"""п38.2 (Т.386, ADR-0275 п. 1): сім сцен без псевдолітер — правка Gemini поточних сцен («прибрати написи», решта як є).

Плюс ADR-0275 п. 2: кадр пострілу Аватара вниз — промінь майже вертикально (як в оперативника й демона).

Сирці — у теці (аргумент; типово assets-src/t386/, поза git):
  <id>.jpg       — 1344 × 756, кожна сцена окремою правкою Gemini (опора — поточний assets/<тека>/<id>.webp; промпти —
                   docs/design/style-references.md, «Т.386»);
  avatar-aim.jpg — 3 пози Аватара (стій, постріл угору, постріл униз), хромакей #00FF00, обличчям ПРАВОРУЧ — продовження
                   чату аркуша Т.330 / Т.352; береться лише третя поза (кадр «угору» Т.352 лишається).
Результат: assets/scenes/<id>.webp і assets/missions/<id>.webp — 688 × 384, як були (обрізка темних країв і 16:9 —
convert_scenes_t359.py; яскравість не вища за середню незмінених сцен віх × 1,05 — darken_to з convert_missions_t360.py);
assets/units-atlas.png — змінено лише ряд 11 (ATLAS_ROW.avatar), стовпець 6 (ATLAS_AIM_COL.down); решта — піксель у піксель
(перевірка); масштаб і ступні — з кадру «стій» атласа (build_aim з convert_p29_t293.py, як convert_p34_t352.py);
scripts/assets/p38-t386-report.json — обрізка й яскравість сцен, якір дула avatarDown (MUZZLE_AIM.avatar.down у src/render.ts).
Запуск з кореня репозиторію: python3 scripts/assets/convert_p38_t386.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_missions_t360 import BRIGHT_TOL, darken_to, mean_lum  # noqa: E402
from convert_scenes_t359 import cover, trim_dark  # noqa: E402
import convert_p29_t293 as p29  # noqa: E402
from convert_units_t133 import FR  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src/t386'
REPORT = Path(__file__).resolve().parent / 'p38-t386-report.json'
UNITS = ROOT / 'assets/units-atlas.png'
AVATAR_ROW = 11  # = ATLAS_ROW.avatar
ROWS = 15  # ряди атласа після Т.374 (культист — ряд 14)
SCENES = {
    'gate-bearing': 'scenes',
    'inc-escort': 'missions',
    'probe-scout': 'missions',
    'rite': 'missions',
    'ritual': 'missions',
    'betrayal': 'scenes',
    'betrayal-finale-lost': 'scenes',
}


def beam_core(fr, top):
    """Яскраве ядро магентового променя (R > 200, B > 150, G < 170) у рядках від top: {рядок: x-и}, лише рядки з ≥ 2 px
    (поодинока іскра — не промінь)."""
    a = fr.astype(int)
    m = (a[..., 3] > 0) & (a[..., 0] > 200) & (a[..., 2] > 150) & (a[..., 1] < 170)
    rows = {}
    for y in range(top, fr.shape[0]):
        xs = np.where(m[y])[0]
        if len(xs) >= 2:
            rows[y] = xs
    return rows


def avatar_down():
    """Кадр «униз» Аватара: build_aim з аркуша avatar-aim.jpg, у атлас — лише стовпець ATLAS_AIM_COL.down."""
    p29.SRC = SRC
    p29.TYPES['avatar'] = (AVATAR_ROW, 86, 0.85, 5)  # як convert_p34_t352.py
    p29.NO_FRONT.add('avatar')
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[:2] != (FR * ROWS, FR * 7):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = old.copy()
    frames, info = p29.build_aim('avatar', atlas)
    c = p29.aim.AIM_COL['down']
    cell = (slice(AVATAR_ROW * FR, (AVATAR_ROW + 1) * FR), slice(c * FR, (c + 1) * FR))
    atlas[cell] = frames['down']
    atlas[atlas[..., 3] == 0] = 0
    keep = np.ones(atlas.shape[:2], bool)
    keep[cell] = False
    if not np.array_equal(atlas[keep], old[keep]):
        raise SystemExit('змінились клітинки атласа поза кадром «униз» Аватара')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    # Дуло — кінець променя: aim.muzzle відкидає смугу ступнів (FEET_BAND) у межах фігури «стій», а вертикальний промінь
    # закінчується саме там (аудит PR #741: {36, 84} — лівий край ореолу). Тож — найнижчий рядок ядра променя, x — медіана
    # ядра в останніх 8 рядках (у самому низу — сплеск об землю, ширший ліворуч);
    # вісь — медіана x ядра в рядку плечей (третина висоти «стій»), щоб тест перевіряв вертикальність.
    ib = info['idleBox']
    shoulder = ib[1] + (ib[3] - ib[1]) // 3
    core = beam_core(frames['down'], shoulder)
    tip = max(core)
    last = np.concatenate([xs for y, xs in core.items() if y > tip - 8])
    muzzle = {'x': int(round(float(np.median(last)))), 'y': tip}
    first = min(core)
    down = {**info['down'], 'muzzle': muzzle, 'muzzleAim': info['down']['muzzle'], 'beamTop': {'x': int(round(float(np.median(core[first])))), 'y': first}}
    return {'row': info['row'], 'col': c, 'scale': info['scale'], 'anchorX': info['anchorX'], 'idleBox': ib, 'size': [FR, FR], **down}


def main():
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted((ROOT / 'assets/scenes').glob('*.webp')) if p.stem not in SCENES]
    target = float(np.mean(ref)) * BRIGHT_TOL
    report = {'reference_mean': round(float(np.mean(ref)), 2), 'target': round(target, 2), 'scenes': {}}
    for scene, folder in SCENES.items():
        img = Image.open(SRC / (scene + '.jpg')).convert('RGB')
        lum = np.asarray(img.convert('L'), dtype=np.float32)
        pic, crop = cover(img, trim_dark(lum, (0, 0, *img.size)))
        before = mean_lum(pic)
        pic, gamma = darken_to(pic, target)
        pic.save(ROOT / 'assets' / folder / (scene + '.webp'), 'WEBP', quality=80, method=6)
        report['scenes'][scene] = {'folder': folder, 'size': list(img.size), 'out': list(pic.size), 'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma}
    report['avatarDown'] = avatar_down()
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print('сцен:', len(report['scenes']), 'ціль яскравості:', report['target'], 'дуло «униз» Аватара:', report['avatarDown']['muzzle'])


if __name__ == '__main__':
    main()
