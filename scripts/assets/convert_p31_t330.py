#!/usr/bin/env python3
"""п31.5 (Т.330, ADR-0261 п. 6): нові аркуші Gemini Фази 31 «Більше графіки» — клітинки поверх чинних атласів.

Сирці — у теці (аргумент; типово assets-src/, поза git), 1376 × 768, хромакей #00FF00, фігури обличчям ПРАВОРУЧ:
  avatar-pose.jpg       — п'ять поз Аватара на ногах (idle, walk1, walk2, fire, death) — 295 (б);
  civilian-pose.jpg     — п'ять поз цивільного (стоїть, крок, крок, пригнувся, лежить) — 230 (а);
  boss-bust.jpg         — два бюсти: матка, Вартовий — 280 (г);
  weapons.jpg           — дві зброї: «Грім», «Гейзер» — 284 (б);
  anchor-incidents.jpg  — верхній ряд: якір, зруйнований якір; нижній — п'ять значків інцидентів у порядку
                          INCIDENT_TYPES (порятунок, якір, оборона, ескорт, гніздо) — 230 (а);
  beyond-walls.jpg      — три варіанти стіни «того боку» і безодня (безодню не беремо: рамка) — 295 (в).
Постріл угору / униз оперативника й демона (t224-soldier.jpg, t224-demon.jpg; 214 (б), 218 (б)) — чинний
convert_aim_t224.py на тій самій теці, ПІСЛЯ цього конвертера (він бере «стій» з атласа).
Результат (решта клітинок — байт у байт, перевіряється):
  assets/units-atlas.png      — 672 × 1248: ряд 11 (Аватар) стовпці 0–4 нові; ряд 12 — цивільний (CIVILIAN_ATLAS_ROW
                                у src/render.ts, натив — праворуч, як оперативник); ряд 6 (підривник) стовпець 0 —
                                рамка фігури по центру кадру (280 (б)); ряд 10 (Вартовий) стовпці 1–2 — висота як
                                у «стій» (280 (в));
  assets/enemy-portraits.png  — ряди 8–9 стовпець 0: бюсти матки й Вартового;
  assets/weapon-icons.png     — клітинки 4–5: «Грім», «Гейзер»;
  assets/mission-objects.png  — 576 × 96: стовпці 4–5 — якір і зруйнований якір (MISSION_OBJECT_COL); на ширшому
                                аркуші (з п39.5 — 768 × 96) стовпці понад 6 — без змін, байт у байт (перевірка, #760);
  assets/incident-icons.png   — 320 × 64: значки інцидентів, клітинка INCIDENT_ICON, порядок INCIDENT_TYPES;
  assets/beyond-tiles.png     — 384 × 48: стовпці 5–7 — варіанти стіни (BEYOND_WALL_COLS);
  scripts/assets/p31-t330-report.json.
Повторний запуск на вже зміненому атласі дає той самий результат (зсув і масштаб рахуються від чинних кадрів).
Запуск з кореня репозиторію: python3 scripts/assets/convert_p31_t330.py [тека]; далі
python3 scripts/assets/convert_aim_t224.py [тека]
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
from convert_t216 import GREEN_MAX, ICON_CH, ICON_CW, ICON_H, ICON_W, green_max, place  # noqa: E402
from convert_units_t133 import BOTTOM, FR, MAX_W, matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
FACES = ROOT / 'assets/enemy-portraits.png'
WEAPONS = ROOT / 'assets/weapon-icons.png'
OBJECTS = ROOT / 'assets/mission-objects.png'
INCIDENTS = ROOT / 'assets/incident-icons.png'
TILES = ROOT / 'assets/beyond-tiles.png'
REPORT = Path(__file__).resolve().parent / 'p31-t330-report.json'

AVATAR_ROW, BOMBER_ROW, WARDEN_ROW = 11, 6, 10  # = ATLAS_ROW у src/render.ts
CIVILIAN_ROW = 12  # = CIVILIAN_ATLAS_ROW
ROWS = 13
FACE_ROW = {'queen': 8, 'warden': 9}  # FACE_ORDER; боси — лише стовпець 0
WEAPON_CELL = {'launcher': 4, 'jet': 5}  # UI_WEAPON_IDS: «Грім», «Гейзер»
OBJ_COL = {'anchor': 4, 'anchorBroken': 5}  # = MISSION_OBJECT_COL
OBJ_COLS = 6
ANCHOR_H = 64  # висота якоря в кадрі 96 (вузол щита — 60)
ICON = 64  # клітинка значка інциденту
ICON_FILL = 60  # значок — у квадраті 60 px
INCIDENT_ORDER = ('порятунок', 'якір', 'оборона', 'ескорт', 'гніздо')  # = INCIDENT_TYPES
# аудит PR #676: звичайне матування (convert_units_t133.matte) бере за тло все, де g > max(r, b), і зрізає зелений канал —
# салатова стрілка «Ескорту» (#B8F36B) ставала напівпрозорою оливковою. Для значків тло — лише чистий хромакей: зелений
# переважає на KEY_LO..KEY_HI і червоний низький (салатовий і бірюзовий — непрозорі, зелений відблиск знімається лише на краю)
KEY_LO, KEY_HI = 110.0, 190.0
KEY_RED = 150.0


def icon_matte(path):
    rgb = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    key = np.clip((g - np.maximum(r, b) - KEY_LO) / (KEY_HI - KEY_LO), 0, 1) * np.clip((KEY_RED - r) / 60.0, 0, 1)
    g2 = np.where(key > 0, np.minimum(g, np.maximum(r, b)), g)
    return np.dstack([r, g2, b, (1 - key) * 255.0])


def icon_resize(fig, scale):
    # як resize з convert_units_t133.py, але зелений знімається лише на краю (альфа < 1): у салатовому він — колір
    h, w = fig.shape[:2]
    a = fig[..., 3:4] / 255.0
    pre = np.dstack([fig[..., :3] * a, fig[..., 3:4]]).clip(0, 255).astype(np.uint8)
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    small = np.asarray(Image.fromarray(pre, 'RGBA').resize(size, Image.LANCZOS)).astype(np.float32)
    sa = small[..., 3:4] / 255.0
    rgb = np.where(sa > 0, small[..., :3] / np.maximum(sa, 1e-6), 0)
    edge = sa[..., 0] < 0.98
    rgb[..., 1] = np.where(edge, np.minimum(rgb[..., 1], np.maximum(rgb[..., 0], rgb[..., 2])), rgb[..., 1])
    return np.dstack([rgb, small[..., 3:4]]).clip(0, 255).astype(np.uint8)
WALL_COLS = (5, 6, 7)  # = BEYOND_WALL_COLS (крім 0 — чинної стіни)
T = dist.T

p29.SRC = SRC
p29.TYPES['avatar'] = (AVATAR_ROW, 86, 0.85, 5)  # як convert_p30_t308.py; маска 5 — промінь торкався сусіда
p29.TYPES['civilian'] = (CIVILIAN_ROW, 54, 0.85, 9)  # трохи нижчий за оперативника (≈ 59)


def cell(atlas, row, col):
    return atlas[row * FR : (row + 1) * FR, col * FR : (col + 1) * FR]


def box(fr):
    ys, xs = np.where(fr[..., 3] > 40)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def shift_x(fr, dx):
    out = np.zeros_like(fr)
    if dx > 0:
        out[:, dx:] = fr[:, :-dx]
    elif dx < 0:
        out[:, :dx] = fr[:, -dx:]
    else:
        out[:] = fr
    return out


def units(report):
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * 7 or old.shape[0] not in (FR * 12, FR * ROWS):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * ROWS, FR * 7, 4), np.uint8)
    atlas[: old.shape[0]] = old
    keep = atlas.copy()
    # Аватар на ногах (295 (б)): пози 0–4; постріл угору / униз — чинні
    frames, info = p29.build_pose('avatar')
    for col, fr in enumerate(frames):
        cell(atlas, AVATAR_ROW, col)[:] = fr
    report['avatar'] = info
    # цивільний (230 (а)): build_row дзеркалить у натив ворога — повертаємо праворуч, як оперативник
    frames, info = p29.build_pose('civilian')
    for col, fr in enumerate(frames):
        cell(atlas, CIVILIAN_ROW, col)[:] = fr[:, ::-1]
    info['bbox'] = [list(box(cell(atlas, CIVILIAN_ROW, c))) for c in range(5)]
    report['civilian'] = {k: info[k] for k in ('scale', 'anchorX', 'centred', 'bbox', 'walkIoU')}
    # підривник у «стій» (280 (б)): кадр — по центру клітинки
    idle = cell(atlas, BOMBER_ROW, 0)
    x0, _, x1, _ = box(idle)
    dx = FR // 2 - round((x0 + x1) / 2)
    cell(atlas, BOMBER_ROW, 0)[:] = shift_x(idle.copy(), dx)
    report['bomberIdleShift'] = dx
    # Вартовий у кроці (280 (в)): висота кадрів кроку — як у «стій», ступні й центр на місці
    ib = box(cell(atlas, WARDEN_ROW, 0))
    scales = []
    for col in (1, 2):
        fr = cell(atlas, WARDEN_ROW, col).copy()
        x0, y0, x1, y1 = box(fr)
        k = (ib[3] - ib[1]) / (y1 - y0)
        scales.append(round(k, 3))
        if abs(k - 1) < 0.01:
            continue
        s = resize(fr[y0:y1, x0:x1], k)
        out = np.zeros_like(fr)
        cx = (x0 + x1) / 2
        x = min(max(int(round(cx - s.shape[1] / 2)), 0), FR - s.shape[1])
        h = min(s.shape[0], y1)
        out[y1 - h : y1, x : x + s.shape[1]] = s[s.shape[0] - h :]
        cell(atlas, WARDEN_ROW, col)[:] = out
    report['wardenWalkScale'] = scales
    atlas[atlas[..., 3] == 0] = 0
    # решта — без змін
    mask = np.ones(atlas.shape[:2], bool)
    for row, cols in ((AVATAR_ROW, range(5)), (CIVILIAN_ROW, range(7)), (BOMBER_ROW, [0]), (WARDEN_ROW, [1, 2])):
        for c in cols:
            mask[row * FR : (row + 1) * FR, c * FR : (c + 1) * FR] = False
    if not np.array_equal(atlas[mask], keep[mask]):
        raise SystemExit('змінились клітинки атласа бійців поза кроком')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)


def faces(report):
    out = p29.busts(SRC / 'boss-bust.jpg', 2)
    oldf = np.asarray(Image.open(FACES).convert('RGB'))
    f = oldf.copy()
    for (img, info), kind in zip(out, ('queen', 'warden')):
        r = FACE_ROW[kind]
        f[r * por.CELL : (r + 1) * por.CELL, 0 : por.CELL] = img
        report[kind + 'Bust'] = info
    mask = np.ones(f.shape[:2], bool)
    mask[8 * por.CELL : 10 * por.CELL, 0 : por.CELL] = False
    if not np.array_equal(f[mask], oldf[mask]):
        raise SystemExit('змінились бюсти поза маткою й Вартовим')
    Image.fromarray(f, 'RGB').save(FACES, optimize=True)


def weapons(report):
    atlas = np.asarray(Image.open(WEAPONS).convert('RGBA')).copy()
    if atlas.shape != (ICON_CH, ICON_CW * 6, 4):
        raise SystemExit(f'атлас зброї {atlas.shape}: очікував {ICON_CW * 6}×{ICON_CH}')
    keep = atlas[:, : 4 * ICON_CW].copy()
    figs = split_figures(matte(SRC / 'weapons.jpg'), parts=2)
    out = []
    for name, fig in zip(('launcher', 'jet'), figs):
        h, w = fig.shape[:2]
        sp = resize(fig, min(ICON_W / w, ICON_H / h))
        g = green_max(sp)
        if g > GREEN_MAX:
            raise SystemExit(f'зброя {name}: зелений відблиск {g} > {GREEN_MAX}')
        c = np.zeros((ICON_CH, ICON_CW, 4), np.uint8)
        sh, sw = sp.shape[:2]
        place(c, sp, (ICON_CW - sw) // 2, (ICON_CH - sh) // 2)
        c[c[..., 3] == 0] = 0
        i = WEAPON_CELL[name]
        atlas[:, i * ICON_CW : (i + 1) * ICON_CW] = c
        out.append({'name': name, 'srcWH': [int(w), int(h)], 'size': [int(sw), int(sh)], 'greenMax': g})
    if not np.array_equal(atlas[:, : 4 * ICON_CW], keep):
        raise SystemExit('чинні клітинки атласа зброї змінились')
    Image.fromarray(atlas, 'RGBA').save(WEAPONS, optimize=True)
    report['weapons'] = out


def rows_split(img):
    # два ряди аркуша: найширша порожня смуга рядків у середній третині висоти
    filled = (img[..., 3] > 128).any(axis=1)
    h = img.shape[0]
    best, start = (0, h // 2), None
    for y in range(h // 4, 3 * h // 4):
        if not filled[y]:
            start = y if start is None else start
            if y - start + 1 > best[0]:
                best = (y - start + 1, (start + y) // 2)
        else:
            start = None
    if best[0] < 4:
        raise SystemExit('anchor-incidents.jpg: не знайшов проміжку між рядами')
    return best[1]


def objects(report):
    img = p29.matte_clean(SRC / 'anchor-incidents.jpg')
    cut = rows_split(img)
    top = img[:cut].copy()
    bottom = icon_matte(SRC / 'anchor-incidents.jpg')[cut:].copy()
    # якір: кільце енергії навколо кристала — окремі шматки; розширена маска тримає фігуру разом
    figs = split_figures(top, parts=2, grow=25)
    old = np.asarray(Image.open(OBJECTS).convert('RGBA'))
    # #760 (395 (а), Т.404): з п39.5 аркуш ширший (турелі, стовпці 6–7) — стовпці понад OBJ_COLS лишаються байт у байт,
    # а не обрізаються; чужий розмір — стоп
    if old.shape[0] != FR or old.shape[1] % FR != 0 or (old.shape[1] != FR * 4 and old.shape[1] < FR * OBJ_COLS):
        raise SystemExit(f'атлас фігур місій {old.shape}')
    cols = max(OBJ_COLS, old.shape[1] // FR)
    atlas = np.zeros((FR, FR * cols, 4), np.uint8)
    atlas[:, : FR * 4] = old[:, : FR * 4]
    atlas[:, FR * OBJ_COLS :] = old[:, FR * OBJ_COLS :]
    scale = min(ANCHOR_H / figs[0].shape[0], MAX_W / figs[0].shape[1])
    rep = {}
    for name, fig in zip(('anchor', 'anchorBroken'), figs):
        s = resize(fig, min(scale, MAX_W / fig.shape[1]))
        g = green_max(s)
        if g > GREEN_MAX:
            raise SystemExit(f'{name}: зелений відблиск {g} > {GREEN_MAX}')
        x = OBJ_COL[name] * FR + (FR - s.shape[1]) // 2
        atlas[BOTTOM - s.shape[0] : BOTTOM, x : x + s.shape[1]] = s
        rep[name] = {'size': [int(s.shape[1]), int(s.shape[0])], 'greenMax': g}
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[:, : FR * 4], old[:, : FR * 4]) or not np.array_equal(
        atlas[:, FR * OBJ_COLS :], old[:, FR * OBJ_COLS :]
    ):
        raise SystemExit('змінились чинні фігури місій')
    Image.fromarray(atlas, 'RGBA').save(OBJECTS, optimize=True)
    report['objects'] = rep
    icons = split_figures(bottom, parts=len(INCIDENT_ORDER))
    out = np.zeros((ICON, ICON * len(INCIDENT_ORDER), 4), np.uint8)
    irep = []
    for i, (name, fig) in enumerate(zip(INCIDENT_ORDER, icons)):
        green_icon = name in ('оборона', 'ескорт')  # бірюзовий і салатовий: зелений — колір значка
        s = (icon_resize if green_icon else resize)(fig, ICON_FILL / max(fig.shape[:2]))
        g = green_max(s)
        if g > GREEN_MAX and not green_icon:
            raise SystemExit(f'значок {name}: зелений відблиск {g} > {GREEN_MAX}')
        sh, sw = s.shape[:2]
        place(out[:, i * ICON : (i + 1) * ICON], s, (ICON - sw) // 2, (ICON - sh) // 2)
        irep.append({'type': name, 'size': [int(sw), int(sh)], 'greenMax': g})
    out[out[..., 3] == 0] = 0
    Image.fromarray(out, 'RGBA').save(INCIDENTS, optimize=True)
    report['incidents'] = irep


def walls(report):
    figs = split_figures(matte(SRC / 'beyond-walls.jpg'), parts=4)
    old = np.asarray(Image.open(TILES).convert('RGBA'))
    if old.shape[0] != T or old.shape[1] not in (T * 5, T * 8):
        raise SystemExit(f'атлас «того боку» {old.shape}')
    atlas = np.zeros((T, T * 8, 4), np.uint8)
    atlas[:, : T * 5] = old[:, : T * 5]
    rep = []
    for col, fig in zip(WALL_COLS, figs[:3]):
        m = max(2, round(min(fig.shape[:2]) * 0.03))  # край квадрата — контур і антиаліас
        wall, g = dist.full_cell(fig[m:-m, m:-m], 0.85)
        c = dist.info(wall, f'wall{col}', fig, g)
        if c['greenMax'] > dist.GREEN_MAX or c['opaque'] < 0.9:
            raise SystemExit(f'стіна {col}: {c}')
        atlas[:, col * T : (col + 1) * T] = wall
        rep.append(c)
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[:, : T * 5], old[:, : T * 5]):
        raise SystemExit('змінились чинні тайли «того боку»')
    Image.fromarray(atlas, 'RGBA').save(TILES, optimize=True)
    report['walls'] = rep


def main():
    report = {}
    units(report)
    faces(report)
    weapons(report)
    objects(report)
    walls(report)
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    a = report['avatar']
    print(json.dumps({'avatarMuzzle': a['muzzle'], 'bomberIdleShift': report['bomberIdleShift'], 'wardenWalkScale': report['wardenWalkScale']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
