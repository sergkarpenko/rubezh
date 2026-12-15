#!/usr/bin/env python3
"""п39.5 (Т.395, ADR-0276 п. 2, 6, 7): турель, перехоплювач і ангар з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), хромакей #00FF00:
  turret.jpg      — дві фігури збоку, обличчям ПРАВОРУЧ: турель і знищена турель (лише основа);
  interceptor.jpg — дві фігури 3/4 згори, носом ЛІВОРУЧ-УНИЗ: гравідирижабль готовий і пошкоджений;
  hangar.jpg      — одна фігура згори: ангар з тінню в манері картини геосцени (geo-map.webp).
Результат (решта клітинок — байт у байт, перевіряється):
  assets/mission-objects.png — 768 × 96: стовпці 6–7 — турель і знищена турель (MISSION_OBJECT_COL у src/render.ts),
                               низ фігури на рядку BOTTOM, як у бійця; обидві — одним масштабом (основа однакова);
  assets/geo-icons.png       — клітинка 4 (ангар, GEO_ICON_ORDER) — новий значок з напівпрозорою тінню;
  assets/fighter-cards.png   — 192 × 96: готовий і пошкоджений перехоплювач для картки «Ангара» (носом праворуч);
  scripts/assets/p39-t395-report.json — масштаби, розміри і кінчик ствола турелі «muzzle» (TURRET_BARREL і
                               TURRET_HEAD_DY у src/render-units.ts через unitFrameOrigin; тест — src/render.kinds.test.ts).
Кадри живої турелі тем «Світанок» і «Латунь» — після цього конвертера: python3 scripts/assets/theme_turret_t395.py.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p39_t395.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_units_t133 import BOTTOM, FR, MAX_W, matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
OBJECTS = ROOT / 'assets/mission-objects.png'
GEO = ROOT / 'assets/geo-icons.png'
CARDS = ROOT / 'assets/fighter-cards.png'
REPORT = Path(__file__).resolve().parent / 'p39-t395-report.json'

OLD_OBJ_COLS = 6  # генератор, вузол, лігво, техномант, якір, зруйнований якір
TURRET_COL = {'turret': 6, 'turretDead': 7}  # = MISSION_OBJECT_COL
TURRET_W = 76  # ширина турелі зі стволом у кадрі 96 (боєць «стій» — ≈ 40 × 59)
HANGAR_CELL = 4  # GEO_ICON_ORDER: scout, harvester, interceptor, node, hangar, gate
HANGAR_FILL = 92  # значок ангара з тінню — у квадраті 92 px клітинки 96
CARD_FILL = 90  # перехоплювач картки — у квадраті 90 px


def unmix(path):
    # Тінь на хромакеї — темно-зелена: звичайне матування (matte) бере її за тло. Тут альфа — частка «не тла» з
    # надлишку зеленого відносно тла аркуша (медіана кутів), колір — розмішаний назад з тла; ангар без тіні виглядав би
    # наліпкою на картині (ADR-0276 п. 7: «вид згори, тінь»).
    rgb = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    ex = g - np.maximum(r, b)
    h, w = ex.shape
    corners = np.concatenate([rgb[:16, :16].reshape(-1, 3), rgb[:16, -16:].reshape(-1, 3), rgb[-16:, :16].reshape(-1, 3), rgb[-16:, -16:].reshape(-1, 3)])
    bg = np.median(corners, axis=0)
    bg_ex = float(bg[1] - max(bg[0], bg[2]))
    alpha = np.clip(1.0 - (ex - 12.0) / (bg_ex - 24.0), 0.0, 1.0)
    a = np.maximum(alpha, 1e-3)[..., None]
    col = (rgb - (1.0 - alpha[..., None]) * bg) / a
    col = np.clip(col, 0, 255)
    col[..., 1] = np.minimum(col[..., 1], np.maximum(col[..., 0], col[..., 2]))  # без зеленого відблиску
    alpha = np.where(alpha < 0.04, 0.0, alpha)
    return np.dstack([col, alpha * 255.0])


def fit(fig, side):
    return resize(fig, min(side / fig.shape[0], side / fig.shape[1]))


def paste_center(cell, s):
    y = (cell.shape[0] - s.shape[0]) // 2
    x = (cell.shape[1] - s.shape[1]) // 2
    cell[y : y + s.shape[0], x : x + s.shape[1]] = s


def turret():
    ready, dead = split_figures(matte(SRC / 'turret.jpg'), parts=2, grow=15)
    scale = min(TURRET_W / ready.shape[1], MAX_W / dead.shape[1])
    old = np.asarray(Image.open(OBJECTS).convert('RGBA'))
    if old.shape[0] != FR or old.shape[1] not in (FR * OLD_OBJ_COLS, FR * (OLD_OBJ_COLS + len(TURRET_COL))):
        raise SystemExit(f'несподіваний розмір mission-objects: {old.shape}')
    out = np.zeros((FR, FR * (OLD_OBJ_COLS + len(TURRET_COL)), 4), np.uint8)
    out[:, : FR * OLD_OBJ_COLS] = old[:, : FR * OLD_OBJ_COLS]
    report = {}
    for name, fig in (('turret', ready), ('turretDead', dead)):
        s = resize(fig, scale)
        x = TURRET_COL[name] * FR + (FR - s.shape[1]) // 2
        out[BOTTOM - s.shape[0] : BOTTOM, x : x + s.shape[1]] = s
        report[name] = {'scale': round(scale, 4), 'size': [int(s.shape[1]), int(s.shape[0])]}
    # кінчик ствола: найправіший непрозорий стовпець кадру турелі і середина ствола в ньому
    cell = out[:, TURRET_COL['turret'] * FR : (TURRET_COL['turret'] + 1) * FR, 3]
    cols = np.where((cell > 128).any(axis=0))[0]
    tip_x = int(cols.max())
    ys = np.where(cell[:, tip_x - 2] > 128)[0]
    report['muzzle'] = [tip_x, int(round(ys.mean()))]
    out[out[..., 3] == 0] = 0
    if not np.array_equal(out[:, : FR * OLD_OBJ_COLS], old[:, : FR * OLD_OBJ_COLS]):
        raise SystemExit('чинні клітинки mission-objects змінились')
    Image.fromarray(out, 'RGBA').save(OBJECTS, optimize=True)
    return report


def interceptor():
    figs = split_figures(matte(SRC / 'interceptor.jpg'), parts=2, grow=15)
    sheet = np.zeros((FR, FR * 2, 4), np.uint8)
    report = {}
    for i, (name, fig) in enumerate(zip(('ready', 'hurt'), figs)):
        s = fit(fig[:, ::-1].copy(), CARD_FILL)  # носом праворуч — до тексту картки
        paste_center(sheet[:, i * FR : (i + 1) * FR], s)
        report[name] = {'size': [int(s.shape[1]), int(s.shape[0])]}
    sheet[sheet[..., 3] == 0] = 0
    Image.fromarray(sheet, 'RGBA').save(CARDS, optimize=True)
    return report


def hangar():
    fig = split_figures(unmix(SRC / 'hangar.jpg'), parts=1, grow=9)[0]
    s = fit(fig, HANGAR_FILL)
    old = np.asarray(Image.open(GEO).convert('RGBA'))
    if old.shape != (FR, FR * 6, 4):
        raise SystemExit(f'несподіваний розмір geo-icons: {old.shape}')
    out = old.copy()
    out[:, HANGAR_CELL * FR : (HANGAR_CELL + 1) * FR] = 0
    paste_center(out[:, HANGAR_CELL * FR : (HANGAR_CELL + 1) * FR], s)
    keep = np.ones(6, bool)
    keep[HANGAR_CELL] = False
    for i in np.where(keep)[0]:
        if not np.array_equal(out[:, i * FR : (i + 1) * FR], old[:, i * FR : (i + 1) * FR]):
            raise SystemExit(f'клітинка {i} geo-icons змінилась')
    Image.fromarray(out, 'RGBA').save(GEO, optimize=True)
    return {'size': [int(s.shape[1]), int(s.shape[0])]}


def main():
    report = {'turret': turret(), 'interceptor': interceptor(), 'hangar': hangar()}
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
