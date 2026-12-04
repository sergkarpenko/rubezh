#!/usr/bin/env python3
"""п30.9 (Т.308, ADR-0254): Аватар Голосу, бюсти Аватара й Провідниці, тайли й підлога «того боку» з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), хромакей #00FF00, фігури обличчям ПРАВОРУЧ:
  avatar-pose.jpg  — 1376 × 768, п'ять поз Аватара (idle, walk1, walk2, fire, death);
  avatar-aim.jpg   — 1376 × 768, три пози: «стій», «постріл угору», «постріл униз»;
  busts.jpg        — 1376 × 768, два бюсти: 1) Аватар Голосу, 2) Провідниця;
  beyond-tiles.jpg — 1376 × 768, п'ять об'єктів: стіна-кристали, три низькі перешкоди, безодня;
  beyond-floor.jpg — 1024 × 1024, підлога «того боку».
Результат:
  assets/units-atlas.png     — 672 × 1152: ряди 0–10 без змін, байт у байт (перевірка); ряд 11 — Аватар
                               (ATLAS_ROW.avatar у src/render.ts), стовпці 0–4 — пози, 5–6 — постріл угору / униз;
  assets/enemy-portraits.png — 384 × 1056: ряди 0–9 без змін (перевірка), ряд 10 — Аватар (лише стовпець 0, як боси);
  assets/speakers.png        — 1280 × 160: стовпці 0–6 без змін (перевірка), стовпець 7 (запасний каптур Голосу) —
                               Провідниця на тлі людей #0F1A2E;
  assets/beyond-tiles.png    — 240 × 48: BEYOND_TILE_COL у src/render.ts (стіна, три низькі перешкоди, безодня);
  assets/beyond-floor.webp   — 1024 × 1024, підлога «того боку» (cover, як підлога району);
  scripts/assets/p30-t308-report.json — масштаби, якорі дула (MUZZLE_ANCHOR, MUZZLE_AIM), рамки тайлів.
Пози й постріл — build_pose / build_aim з convert_p29_t293.py; бюсти — crop_bust з convert_portraits_t222.py; тайли й
підлога — функції convert_districts_t243.py (стіна й безодня — уся клітинка, перешкоди — без підставки).
Стовпець 7 мовців пише й старий convert_speakers_t272.py (стовпці 0–7): після нього — знову цей конвертер.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p30_t308.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import convert_districts_t243 as dist  # noqa: E402
import convert_p29_t293 as p29  # noqa: E402
import convert_portraits_t222 as por  # noqa: E402
from convert_units_t133 import FR, matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
FACES = ROOT / 'assets/enemy-portraits.png'
SPEAKERS = ROOT / 'assets/speakers.png'
TILES_OUT = ROOT / 'assets/beyond-tiles.png'
FLOOR_OUT = ROOT / 'assets/beyond-floor.webp'
REPORT = Path(__file__).resolve().parent / 'p30-t308-report.json'

AVATAR_ROW = 11  # = ATLAS_ROW.avatar
OLD_ROWS = 11  # ряди 0–10: оперативник, вісім типів, матка, Вартовий
FACE_ROW = 10  # = FACE_ORDER.indexOf('avatar')
OLD_FACE_ROWS = 10
SPEAKER_CELL = 160
GUIDE_COL = 7  # = STORY_SPEAKERS.guide.col
HUMAN_BG = (15, 26, 46)  # #0F1A2E — тло мовців-людей (convert_speakers_t272.py)
T = dist.T
TILE_NAMES = ['wall', 'low1', 'low2', 'low3', 'abyss']  # порядок стовпців = BEYOND_TILE_COL у src/render.ts
WALL_GAIN = 0.85  # кристали на темній підлозі яскраві — трохи приглушуємо, як мармур Шпилів (Т.243)
FLOOR_MEDIAN = 42.0  # як підлоги районів (медіана metro-bg ≈ 40)

p29.SRC = SRC
p29.TYPES['avatar'] = (AVATAR_ROW, 86, 0.85, 9)  # висота «стій» — трохи вища за Вартового (84)
p29.NO_FRONT.add('avatar')  # промінь з кристала в грудях — угору майже над ним, як у Вартового


def units(report):
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * 7 or old.shape[0] not in (FR * OLD_ROWS, FR * (OLD_ROWS + 1)):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * (OLD_ROWS + 1), FR * 7, 4), np.uint8)
    atlas[: FR * OLD_ROWS] = old[: FR * OLD_ROWS]
    frames, info = p29.build_pose('avatar')
    for col, fr in enumerate(frames):
        atlas[AVATAR_ROW * FR : (AVATAR_ROW + 1) * FR, col * FR : (col + 1) * FR] = fr
    aims, info['aim'] = p29.build_aim('avatar', atlas)
    for a, fr in aims.items():
        c = p29.aim.AIM_COL[a]
        atlas[AVATAR_ROW * FR : (AVATAR_ROW + 1) * FR, c * FR : (c + 1) * FR] = fr
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[: FR * OLD_ROWS], old[: FR * OLD_ROWS]):
        raise SystemExit('змінились ряди 0–10 атласа бійців')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)
    report['avatar'] = info


def busts(report):
    sheet = SRC / 'busts.jpg'
    # бюст Аватара — як боси Фази 29 (тло #1E0F24, клітинка 96)
    cell, info = p29.busts(sheet, 2)[0]
    oldf = np.asarray(Image.open(FACES).convert('RGB'))
    faces = np.zeros((por.CELL * (OLD_FACE_ROWS + 1), por.CELL * 4, 3), np.uint8)
    faces[: por.CELL * OLD_FACE_ROWS] = oldf[: por.CELL * OLD_FACE_ROWS]
    faces[FACE_ROW * por.CELL : (FACE_ROW + 1) * por.CELL, 0 : por.CELL] = cell
    if not np.array_equal(faces[: por.CELL * OLD_FACE_ROWS], oldf[: por.CELL * OLD_FACE_ROWS]):
        raise SystemExit('змінились ряди 0–9 бюстів ворогів')
    Image.fromarray(faces, 'RGB').save(FACES, optimize=True)
    report['avatarBust'] = info
    # Провідниця — як мовці Т.272 (клітинка 160, тло людей)
    img = matte(sheet)
    por.PER_SHEET = 2
    cuts = por.cuts_of(img[..., 3] > 128)
    bust, binfo = por.crop_bust(img[:, cuts[1] : cuts[2]])
    sp = resize(bust, SPEAKER_CELL / bust.shape[0])[:SPEAKER_CELL, :SPEAKER_CELL]
    green = dist.green_max(sp)
    if green > dist.GREEN_MAX:
        raise SystemExit(f'Провідниця: зелений відблиск {green} > {dist.GREEN_MAX}')
    a = sp[..., 3:4].astype(np.float32) / 255.0
    rgb = (sp[..., :3] * a + np.array(HUMAN_BG, np.float32) * (1 - a)).clip(0, 255).astype(np.uint8)
    old = np.asarray(Image.open(SPEAKERS).convert('RGB'))
    out = old.copy()
    out[:, GUIDE_COL * SPEAKER_CELL : (GUIDE_COL + 1) * SPEAKER_CELL] = rgb
    if not np.array_equal(out[:, : GUIDE_COL * SPEAKER_CELL], old[:, : GUIDE_COL * SPEAKER_CELL]):
        raise SystemExit('змінились стовпці 0–6 мовців')
    Image.fromarray(out, 'RGB').save(SPEAKERS, optimize=True)
    report['guideBust'] = {'split': cuts[1:3], **binfo, 'greenMax': green}


def even_rows(tile):
    """Аудит PR #630: магентова смуга світла в нижній половині безодні у вертикальному розломі читалась стосом смуг —
    яскравість кожного рядка тайла вирівнюється до середньої (текстура лишається, смуги — ні)."""
    t = tile.astype(np.float32)
    rows = t[..., :3].mean(axis=(1, 2))
    k = np.clip(rows.mean() / np.maximum(rows, 1e-6), 0.25, 4.0)
    t[..., :3] *= k[:, None, None]
    return t.clip(0, 255).astype(np.uint8)


def tiles(report):
    figs = split_figures(matte(SRC / 'beyond-tiles.jpg'), parts=len(TILE_NAMES))
    atlas = np.zeros((T, T * len(TILE_NAMES), 4), np.uint8)
    cells = []
    wall, g = dist.full_cell(figs[0], WALL_GAIN)
    cells.append(dist.info(wall, 'wall', figs[0], g))
    atlas[:, 0:T] = wall
    for i, fig in enumerate(figs[1:4], start=1):
        fig2, cut = dist.cut_plinth(fig)
        h, w = fig2.shape[:2]
        sp = resize(fig2, dist.LOW_PX / max(h, w))
        cell = np.zeros((T, T, 4), np.uint8)
        sh, sw = sp.shape[:2]
        dist.place(cell, sp, (T - sw) // 2, T - dist.LOW_BOTTOM - sh)
        cells.append(dist.info(cell, TILE_NAMES[i], fig, dist.green_max(sp), cut))
        atlas[:, i * T : (i + 1) * T] = cell
    # безодня — як вода Порту: край квадрата світліший від антиаліасу — 3 % з кожного боку відрізаємо, шви змішуємо
    af = figs[4]
    m = max(2, round(min(af.shape[:2]) * 0.03))
    abyss, g = dist.full_cell(af[m:-m, m:-m])
    abyss = even_rows(dist.seamless(abyss))
    cells.append(dist.info(abyss, 'abyss', af, g))
    atlas[:, 4 * T : 5 * T] = abyss
    for c in cells:
        if c['greenMax'] > dist.GREEN_MAX:
            raise SystemExit(f'{c["name"]}: зелений відблиск {c["greenMax"]} > {dist.GREEN_MAX}')
        if c['name'] in ('wall', 'abyss') and c['opaque'] < 0.9:
            raise SystemExit(f'{c["name"]}: займає {c["opaque"]} клітинки (< 0,9)')
    atlas[atlas[..., 3] == 0] = 0
    Image.fromarray(atlas, 'RGBA').save(TILES_OUT, optimize=True)
    report['tiles'] = cells
    fl = Image.open(SRC / 'beyond-floor.jpg').convert('RGB').resize((dist.FLOOR_SIDE, dist.FLOOR_SIDE), Image.LANCZOS)
    arr = np.asarray(fl).astype(np.float32)
    med = float(np.median(arr.mean(axis=2)))
    k = min(1.0, FLOOR_MEDIAN / med)
    out = (arr * k).clip(0, 255).astype(np.uint8)  # фіолетова підлога вже кольорова — нічного відтінку не треба
    Image.fromarray(out, 'RGB').save(FLOOR_OUT, quality=80, method=6)
    spread = out.reshape(-1, 3).mean(axis=0)
    report['floor'] = {'srcMedian': round(med, 1), 'scale': round(k, 3), 'meanRGB': [round(float(v), 1) for v in spread], 'bytes': FLOOR_OUT.stat().st_size}


def main():
    report = {}
    units(report)
    busts(report)
    tiles(report)
    # запис — рядком на ключ (багаторядковий звіт роздував би диф)
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    a = report['avatar']
    print(json.dumps({'muzzle': a['muzzle'], 'walkIoU': a['walkIoU'], 'aim': {d: a['aim'][d]['muzzle'] for d in ('up', 'down')}, 'floor': report['floor']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
