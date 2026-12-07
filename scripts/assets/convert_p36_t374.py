#!/usr/bin/env python3
"""п36.8 (Т.374, ADR-0270 п. 7–8): «Зрада в місті» — сцени карток і брифінгу, кадри й бюст «Культиста» з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), рішення власника 07.12.2026 «Як радиш · схвалюю»:
  scenes-1.jpg  — 2 × 2: betrayal, betrayal-clue, accuse-wrong, betrayal-exposed (сцени карток);
  scenes-2.jpg  — 2 × 2: betrayal-finale-lost, victory-4 (сцени карток), rite, ritual (сцени брифінгу);
  scenes-3.jpg  — одна сцена 16:9: accuse-wrong (аудит PR: панель scenes-1 мала культистів у натовпі й прицілені
                  гвинтівки — перегенеровано без них; панель scenes-1 не береться);
  cultist-pose.jpg — 5 поз (стоїть, крок, крок, постріл, лежить), хромакей #00FF00, обличчям ПРАВОРУЧ;
  cultist-aim.jpg  — 3 пози: стоїть, постріл угору, постріл униз;
  cultist-bust.jpg — два бюсти, береться перший; він же — у стовпцях 1–3 (культист у масці, обличчя одне, а меню
                     бере стовпець за іменем — 8 імен, i % 4; аудит PR: порожні стовпці давали чорний квадрат).
Результат:
  assets/scenes/<id>.webp, assets/missions/<id>.webp — 688 × 384 (поділ, обрізка — convert_scenes_t359.py; яскравість
    не вища за середню сцен віх — darken_to з convert_missions_t360.py);
  assets/units-atlas.png — 672 × 1440: ряди 0–13 без змін (перевірка), ряд 14 — «Культист» (ATLAS_ROW.cultist),
    стовпці 0–4 — пози, 5–6 — постріл угору / униз;
  assets/enemy-portraits.png — 384 × 1152: ряди 0–10 без змін (перевірка), ряд 11 — «Культист» (FACE_ORDER), усі 4 стовпці;
  scripts/assets/p36-t374-report.json — панелі сцен, масштаби, якорі дула (MUZZLE_ANCHOR, MUZZLE_AIM у src/render.ts).
Запуск з кореня репозиторію: python3 scripts/assets/convert_p36_t374.py [тека сирців]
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
from convert_scenes_t359 import cover, split_line, trim_dark  # noqa: E402
from convert_units_t133 import FR  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
FACES = ROOT / 'assets/enemy-portraits.png'
REPORT = Path(__file__).resolve().parent / 'p36-t374-report.json'

CULT_ROW = 14  # = ATLAS_ROW.cultist
OLD_ROWS = 14  # ряди 0–13: оперативник, вісім типів, боси, Аватар, цивільний, техномант
FACE_ROW = 11  # = FACE_ORDER.indexOf('cultist')
OLD_FACE_ROWS = 11
# сцени: (аркуш, тека, id панелей зліва вгорі, справа вгорі, зліва внизу, справа внизу)
SHEETS = [
    ('scenes-1.jpg', ['scenes'] * 4, ['betrayal', 'betrayal-clue', None, 'betrayal-exposed']),
    ('scenes-2.jpg', ['scenes', 'scenes', 'missions', 'missions'], ['betrayal-finale-lost', 'victory-4', 'rite', 'ritual']),
]

p29.SRC = SRC
p29.TYPES['cultist'] = (CULT_ROW, 62, 0.85, 5)  # людина — заввишки як привид (62), чию гвинтівку заступає жезл


def scenes(report):
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted((ROOT / 'assets/scenes').glob('*.webp')) if not p.stem.startswith(('betrayal', 'accuse', 'victory-4'))]
    target = float(np.mean(ref)) * 1.05
    out = {'target': round(target, 2)}
    for name, dirs, ids in SHEETS:
        img = Image.open(SRC / name).convert('RGB')
        lum = np.asarray(img.convert('L'), dtype=np.float32)
        sx, sy = split_line(lum, 0), split_line(lum, 1)
        iw, ih = img.size
        quads = [(0, 0, sx, sy), (sx, 0, iw, sy), (0, sy, sx, ih), (sx, sy, iw, ih)]
        sheet = {'size': [iw, ih], 'split': [sx, sy]}
        for d, scene, q in zip(dirs, ids, quads):
            if scene is None:
                continue
            pic, crop = cover(img, trim_dark(lum, q))
            before = mean_lum(pic)
            pic, gamma = darken_to(pic, target)
            pic.save(ROOT / 'assets' / d / (scene + '.webp'), 'WEBP', quality=80, method=6)
            sheet[scene] = {'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma}
        out[name] = sheet
    # одна сцена на аркуш — без поділу, лише обрізка до 16:9
    img = Image.open(SRC / 'scenes-3.jpg').convert('RGB')
    lum = np.asarray(img.convert('L'), dtype=np.float32)
    pic, crop = cover(img, trim_dark(lum, (0, 0, *img.size)))
    before = mean_lum(pic)
    pic, gamma = darken_to(pic, target)
    pic.save(ROOT / 'assets/scenes/accuse-wrong.webp', 'WEBP', quality=80, method=6)
    out['scenes-3.jpg'] = {'size': list(img.size), 'accuse-wrong': {'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma}}
    report['scenes'] = out


def units(report):
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * 7 or old.shape[0] not in (FR * OLD_ROWS, FR * (OLD_ROWS + 1)):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * (OLD_ROWS + 1), FR * 7, 4), np.uint8)
    atlas[: FR * OLD_ROWS] = old[: FR * OLD_ROWS]
    frames, info = p29.build_pose('cultist')
    for col, fr in enumerate(frames):
        atlas[CULT_ROW * FR : (CULT_ROW + 1) * FR, col * FR : (col + 1) * FR] = fr
    aims, info['aim'] = p29.build_aim('cultist', atlas)
    for a, fr in aims.items():
        c = p29.aim.AIM_COL[a]
        atlas[CULT_ROW * FR : (CULT_ROW + 1) * FR, c * FR : (c + 1) * FR] = fr
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[: FR * OLD_ROWS], old[: FR * OLD_ROWS]):
        raise SystemExit('змінились ряди 0–13 атласа бійців')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    report['cultist'] = info


def busts(report):
    cell, info = p29.busts(SRC / 'cultist-bust.jpg', 2)[0]
    oldf = np.asarray(Image.open(FACES).convert('RGB'))
    if oldf.shape[0] not in (por.CELL * OLD_FACE_ROWS, por.CELL * (OLD_FACE_ROWS + 1)):
        raise SystemExit(f'несподіваний розмір бюстів: {oldf.shape}')
    faces = np.zeros((por.CELL * (OLD_FACE_ROWS + 1), por.CELL * 4, 3), np.uint8)
    faces[: por.CELL * OLD_FACE_ROWS] = oldf[: por.CELL * OLD_FACE_ROWS]
    for col in range(4):
        faces[FACE_ROW * por.CELL : (FACE_ROW + 1) * por.CELL, col * por.CELL : (col + 1) * por.CELL] = cell
    if faces[FACE_ROW * por.CELL :].reshape(por.CELL, 4, por.CELL, 3).max(axis=(0, 2, 3)).min() == 0:
        raise SystemExit('порожній стовпець бюста культиста')
    if not np.array_equal(faces[: por.CELL * OLD_FACE_ROWS], oldf[: por.CELL * OLD_FACE_ROWS]):
        raise SystemExit('змінились ряди 0–10 бюстів ворогів')
    Image.fromarray(faces, 'RGB').save(FACES, optimize=True)
    report['cultistBust'] = info


def main():
    report = {}
    scenes(report)
    units(report)
    busts(report)
    # рядок на ключ (багаторядковий звіт роздував би диф)
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    c = report['cultist']
    print(json.dumps({'muzzle': c['muzzle'], 'walkIoU': c['walkIoU'], 'aim': {d: c['aim'][d]['muzzle'] for d in ('up', 'down')}}, ensure_ascii=False))


if __name__ == '__main__':
    main()
