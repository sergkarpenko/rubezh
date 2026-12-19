#!/usr/bin/env python3
"""п63.4 (Т.617, ADR-0323 п. 7): «Мерехтун» і «Уламок Розриву» з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), хромакей #00FF00, фігури обличчям ПРАВОРУЧ:
  blinker-pose.jpg — 5 поз (стоїть, крок, крок, розряд, лежить);
  blinker-aim.jpg  — 3 пози: стоїть, розряд угору, розряд униз;
  blinker-bust.jpg — два бюсти, береться перший; він же — у стовпцях 1–3 (обличчя одне, а меню бере стовпець за іменем);
  shard.jpg        — два об'єкти: кристал уламка в купці уламків (на клітинці) і той самий кристал окремо (над носієм);
  shard-scene.jpg  — сцена брифінгу «Уламка Розриву» 16:9.
Результат:
  assets/units-atlas.png      — 672 × 1536: ряди 0–14 без змін (перевірка), ряд 15 — «Мерехтун» (ATLAS_ROW.blinker),
                                стовпці 0–4 — пози, 5–6 — розряд угору / униз;
  assets/enemy-portraits.png  — 384 × 1248: ряди 0–11 без змін (перевірка), ряд 12 — «Мерехтун» (FACE_ORDER), усі 4 стовпці;
  assets/mission-objects.png  — 960 × 96: стовпці 0–7 без змін (перевірка), 8 — уламок на клітинці, 9 — уламок окремо
                                (MISSION_OBJECT_COL у src/render-units.ts);
  assets/missions/inc-shard.webp — 688 × 384 (обрізка — convert_scenes_t359.py, яскравість — darken_to, як у Т.489);
  scripts/assets/p63-t617-report.json — масштаби, якорі дула (MUZZLE_ANCHOR, MUZZLE_AIM у src/render-units.ts).
Запуск з кореня репозиторію: python3 scripts/assets/convert_p63_t617.py [тека сирців]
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
from convert_units_t133 import BOTTOM, FR, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
FACES = ROOT / 'assets/enemy-portraits.png'
OBJECTS = ROOT / 'assets/mission-objects.png'
REPORT = Path(__file__).resolve().parent / 'p63-t617-report.json'

ROW = 15  # = ATLAS_ROW.blinker
OLD_ROWS = 15  # ряди 0–14: оперативник, вісім типів, боси, Аватар, цивільний, техномант, культист
FACE_ROW = 12  # = FACE_ORDER.indexOf('blinker')
OLD_FACE_ROWS = 12
OLD_OBJ_COLS = 8  # генератор, вузол, лігво, техномант, якір ×2, турель ×2
SHARD_H = {'shard': 46, 'shardLoose': 60}  # кристал у купці — нижчий за людину; окремий — на всю клітинку (малюється дрібно)

p29.SRC = SRC
p29.TYPES['blinker'] = (ROW, 58, 0.85, 5)  # худий біс — трохи нижчий за привида (62)


def units(report):
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * 7 or old.shape[0] not in (FR * OLD_ROWS, FR * (OLD_ROWS + 1)):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * (OLD_ROWS + 1), FR * 7, 4), np.uint8)
    atlas[: FR * OLD_ROWS] = old[: FR * OLD_ROWS]
    frames, info = p29.build_pose('blinker')
    for col, fr in enumerate(frames):
        atlas[ROW * FR : (ROW + 1) * FR, col * FR : (col + 1) * FR] = fr
    aims, info['aim'] = p29.build_aim('blinker', atlas)
    for a, fr in aims.items():
        c = p29.aim.AIM_COL[a]
        atlas[ROW * FR : (ROW + 1) * FR, c * FR : (c + 1) * FR] = fr
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[: FR * OLD_ROWS], old[: FR * OLD_ROWS]):
        raise SystemExit('змінились ряди 0–14 атласа бійців')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    report['blinker'] = info


def busts(report):
    cell, info = p29.busts(SRC / 'blinker-bust.jpg', 2)[0]
    oldf = np.asarray(Image.open(FACES).convert('RGB'))
    if oldf.shape[0] not in (por.CELL * OLD_FACE_ROWS, por.CELL * (OLD_FACE_ROWS + 1)):
        raise SystemExit(f'несподіваний розмір бюстів: {oldf.shape}')
    faces = np.zeros((por.CELL * (OLD_FACE_ROWS + 1), por.CELL * 4, 3), np.uint8)
    faces[: por.CELL * OLD_FACE_ROWS] = oldf[: por.CELL * OLD_FACE_ROWS]
    for col in range(4):
        faces[FACE_ROW * por.CELL : (FACE_ROW + 1) * por.CELL, col * por.CELL : (col + 1) * por.CELL] = cell
    if not np.array_equal(faces[: por.CELL * OLD_FACE_ROWS], oldf[: por.CELL * OLD_FACE_ROWS]):
        raise SystemExit('змінились ряди 0–11 бюстів ворогів')
    Image.fromarray(faces, 'RGB').save(FACES, optimize=True)
    report['blinkerBust'] = info


def shard(report):
    old = np.asarray(Image.open(OBJECTS).convert('RGBA'))
    if old.shape[0] != FR or old.shape[1] not in (FR * OLD_OBJ_COLS, FR * (OLD_OBJ_COLS + 2)):
        raise SystemExit(f'несподіваний розмір mission-objects: {old.shape}')
    atlas = np.zeros((FR, FR * (OLD_OBJ_COLS + 2), 4), np.uint8)
    atlas[:, : FR * OLD_OBJ_COLS] = old[:, : FR * OLD_OBJ_COLS]
    figs = split_figures(p29.matte_clean(SRC / 'shard.jpg'), parts=2, grow=25)  # іскри — до свого кристала
    out = {}
    for i, (name, fig) in enumerate(zip(SHARD_H, figs)):
        scale = min(SHARD_H[name] / fig.shape[0], (FR - 8) / fig.shape[1])
        s = resize(fig, scale)
        x = (OLD_OBJ_COLS + i) * FR + (FR - s.shape[1]) // 2
        top = BOTTOM - s.shape[0] if name == 'shard' else (FR - s.shape[0]) // 2  # окремий — по центру клітинки
        atlas[top : top + s.shape[0], x : x + s.shape[1]] = s
        g = s[..., 1].astype(int) - np.maximum(s[..., 0], s[..., 2]).astype(int)
        out[name] = {'scale': round(scale, 4), 'size': [int(s.shape[1]), int(s.shape[0])], 'top': int(top), 'greenMax': int(g[s[..., 3] > 0].max())}
        if out[name]['greenMax'] > p29.aim.GREEN_MAX:
            raise SystemExit(f'{name}: зелений відблиск {out[name]["greenMax"]} > {p29.aim.GREEN_MAX}')
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[:, : FR * OLD_OBJ_COLS], old[:, : FR * OLD_OBJ_COLS]):
        raise SystemExit('змінились стовпці 0–7 mission-objects')
    Image.fromarray(atlas, 'RGBA').save(OBJECTS, optimize=True)
    report['shard'] = out


def scene(report):
    # еталон яскравості — як у convert_p51_t489.py: середня сцен віх assets/scenes × 1,05
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted((ROOT / 'assets/scenes').glob('*.webp')) if not p.stem.startswith(('siege', 'last-stand', 'victory-5'))]
    target = float(np.mean(ref)) * 1.05
    img = Image.open(SRC / 'shard-scene.jpg').convert('RGB')
    lum = np.asarray(img.convert('L'), dtype=np.float32)
    pic, crop = cover(img, trim_dark(lum, (0, 0, *img.size)))
    before = mean_lum(pic)
    pic, gamma = darken_to(pic, target)
    pic.save(ROOT / 'assets/missions/inc-shard.webp', 'WEBP', quality=80, method=6)
    report['scene'] = {'target': round(target, 2), 'size': list(img.size), 'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma}


def main():
    report = {}
    units(report)
    busts(report)
    shard(report)
    scene(report)
    # рядок на ключ (багаторядковий звіт роздував би диф)
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    b = report['blinker']
    print(json.dumps({'muzzle': b['muzzle'], 'walkIoU': b.get('walkIoU'), 'aim': {d: b['aim'][d]['muzzle'] for d in ('up', 'down')}}, ensure_ascii=False))


if __name__ == '__main__':
    main()
