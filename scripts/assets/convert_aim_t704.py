#!/usr/bin/env python3
"""Т.704 (ADR-0347): пози бійців і ворогів, довернуті до цілі, — з чинних кадрів атласа, без нових малюнків.

Вхід — assets/units-atlas.png (кадри «стій», «постріл» убік, угору, униз). Способи довороту (таблиця ROWS):
  bend — корпус зі зброєю повертається навколо пояса, ноги на місці, пояс гнеться плавно;
  gun  — «униз»: зброя вирізана й довернута навколо хвату, ноги — з кадру «угору» (там їх ніщо не закриває);
  spin — око й трутень летять: повертається вся фігура.
Кут кадру — крок 22,5° від −4 (рівно вниз) до 4 (рівно вгору), 0 — убік; натив — як в атласі.
Результат:
  assets/units-aim.webp — 18 стовпців × 13 рядів кадрів 128 × 128 (кадр атласа 96 і поле 16 довкола: ствол виходить
    за клітинку атласа); стовпці 0–8 — «постріл» (крок + 4), 9–17 — «наготові», без спалаху довкола дула (світний кінчик самої зброї лишається);
  scripts/assets/aim-t704-report.json — ряд, нахил ствола й точка дула кожного кадру (AIM_ROWS у src/unit-aim.ts).
Запуск з кореня репозиторію: python3 scripts/assets/convert_aim_t704.py (≈ 30 с; лише numpy і Pillow).
Новий ряд атласа чи змінений кадр — дописати ROWS і перезапустити.
"""

from pathlib import Path
import json

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ATLAS = ROOT / 'assets/units-atlas.png'
OUT = ROOT / 'assets/units-aim.webp'
REPORT = Path(__file__).resolve().parent / 'aim-t704-report.json'

FR, OUT_FR, PAD = 96, 128, 32  # кадр атласа; кадр виходу; поле робочого полотна
S = 4  # робочий масштаб: повороти рахуються вчетверо більшими
SIDE = FR + 2 * PAD
IDLE, FIRE, UP, DOWN = 0, 3, 5, 6  # стовпці атласа
MAX_BEND = 28  # більший згин ламає пояс
SNAP = 9  # ближче до чинного кадру — беремо його як є
RAISE = 1.5  # від цього кроку «наготові» — кадр «угору» / «униз», ближче — «стій» із легким нахилом
STEP = 22.5

# Ряд атласа: s — бік нативу (1 — праворуч); hip — пояс кадрів «угору» / «убік» (для spin — центр фігури);
# nu, nd — нахил ствола кадрів «угору» / «униз»; mz — дуло кадрів убік / угору / униз (MUZZLE_ANCHOR, MUZZLE_AIM);
# stand — пояс кадру «стій», коли зброя висить біля пояса кадру «убік»; up — менша межа згину кадру «угору»;
# flash — спалахи чи іскри (убік не потрібен): угору, униз; ready — чи є пози «наготові» (зброя в руках або око)
ROWS = {
    'player': dict(row=0, s=1, hip=((50, 62), (50, 62)), nu=47, nd=68, mz=((78, 45), (76, 26), (67, 86)), ready=True,
                   flash=([(68, 34), (66, 30), (76, 18), (84, 22), (72, 36)], [(64, 86), (72, 84), (76, 98), (64, 98)]),
                   gun=dict(at=(58, 64), legs=(2.5, 0), cut=64, poly=[(56, 58), (62, 59), (72, 82), (77, 98), (66, 98), (63, 88),
                                                                      (55, 72), (47, 68), (48, 66), (56, 70), (57, 66)])),
    'alien': dict(row=1, s=-1, hip=((49, 63), (49, 62)), nu=48, nd=50, mz=((4, 49), (17, 12), (38, 84)), ready=True,
                  flash=([(4, 2), (16, 2), (25, 19), (20, 25), (4, 16)], [(24, 86), (30, 82), (37, 91), (26, 102), (20, 96)]),
                  gun=dict(at=(62, 60), legs=(11, -1), cut=66, poly=[(62, 51), (69, 51), (71, 62), (64, 70), (52, 79), (43, 90),
                                                                     (34, 98), (26, 98), (36, 82), (46, 69), (56, 58)])),
    'golem': dict(row=3, s=-1, hip=((48, 63), (48, 63)), nu=50, nd=42, mz=((10, 52), (18, 24), (26, 85)), ready=True,
                  flash=([(12, 16), (20, 16), (28, 32), (21, 37), (12, 28)], [(16, 86), (28, 80), (36, 88), (30, 98), (16, 98)])),
    'eye': dict(row=4, s=-1, hip=((52, 68), (48, 64)), spin=(47, 70), nu=43, nd=47, mz=((26, 64), (32, 53), (31, 88)), ready=True),
    'swarm': dict(row=5, s=-1, hip=((48, 82), (48, 82)), spin=(48, 82), nu=45, nd=45, mz=((40, 91), (37, 81), (42, 88))),
    'shadow': dict(row=7, s=-1, hip=((50, 60), (52, 58)), stand=(52, 68), nu=42, nd=42, mz=((12, 44), (22, 27), (22, 83)), ready=True,
                   flash=([(18, 22), (26, 22), (31, 29), (26, 35), (18, 32)], [(16, 76), (26, 74), (31, 81), (26, 90), (14, 90)])),
    'caster': dict(row=8, s=-1, hip=((50, 60), (50, 60)), nu=45, nd=51, mz=((10, 48), (20, 17), (17, 91)), ready=True,
                   flash=([(12, 8), (28, 12), (34, 27), (28, 33), (12, 22)], [(8, 88), (22, 70), (30, 77), (24, 98), (8, 98)])),
    'queen': dict(row=9, s=-1, hip=None, nu=45, nd=45, mz=((35, 24), (44, 41), (28, 91))),
    'warden': dict(row=10, s=-1, hip=((54, 60), (52, 60)), up=10, nu=42, nd=58, mz=((2, 44), (12, 7), (13, 91))),
    'avatar': dict(row=11, s=-1, hip=((48, 60), (48, 60)), nu=45, nd=90, mz=((3, 40), (17, 12), (39, 91))),
    'cultist': dict(row=14, s=-1, hip=((48, 62), (50, 60)), nu=45, nd=42, mz=((5, 46), (15, 22), (15, 74)), ready=True),
    'blinker': dict(row=15, s=-1, hip=((46, 62), (48, 62)), nu=52, nd=35, mz=((9, 50), (18, 21), (8, 80)), ready=True,
                    flash=([(14, 16), (26, 16), (31, 29), (26, 35), (14, 32)], [(4, 68), (16, 70), (18, 80), (12, 86), (2, 86)])),
    'weaver': dict(row=16, s=-1, hip=((48, 62), (50, 62)), nu=42, nd=42, mz=((6, 50), (10, 26), (10, 84)), ready=True,
                   flash=([(4, 16), (12, 16), (26, 34), (20, 37), (4, 28)], [(4, 74), (20, 72), (24, 79), (8, 94), (4, 92)])),
}

atlas = Image.open(ATLAS).convert('RGBA')
YY, XX = np.mgrid[0 : SIDE * S, 0 : SIDE * S].astype(np.float32)


def frame(row, col):
    """Кадр атласа на полотні з полем, ×S, з помноженою альфою."""
    cut = atlas.crop((col * FR, row * FR, (col + 1) * FR, (row + 1) * FR))
    a = np.asarray(cut).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    big = np.zeros((SIDE, SIDE, 4), np.float32)
    big[PAD : PAD + FR, PAD : PAD + FR] = a
    ch = [np.asarray(Image.fromarray(big[..., k]).resize((SIDE * S, SIDE * S), Image.BICUBIC)) for k in range(4)]
    return np.clip(np.stack(ch, -1), 0, 1)


def sample(img, x, y):
    x, y = np.clip(x, 0, img.shape[1] - 1.01), np.clip(y, 0, img.shape[0] - 1.01)
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    top = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    return top * (1 - fy) + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy


def ramp(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def turn(img, at, deg, belt=None):
    """Поворот на deg проти годинникової навколо at; belt — лише вище at, із плавним поясом цієї висоти."""
    px, py, rad = (at[0] + PAD) * S, (at[1] + PAD) * S, np.deg2rad(deg)
    dx, dy = XX - px, YY - py
    sx, sy = XX, YY
    for _ in range(1 if belt is None else 25):  # пояс: кут залежить від точки-джерела — ітерації
        t = rad if belt is None else rad * ramp((py + belt * S / 2 - sy) / (belt * S))
        nx, ny = px + np.cos(t) * dx - np.sin(t) * dy, py + np.sin(t) * dx + np.cos(t) * dy
        sx, sy = (nx, ny) if belt is None else (0.5 * sx + 0.5 * nx, 0.5 * sy + 0.5 * ny)
    return sample(img, sx, sy)


def turn_pt(p, at, deg):
    t = np.deg2rad(-deg)
    dx, dy = p[0] - at[0], p[1] - at[1]
    return at[0] + np.cos(t) * dx - np.sin(t) * dy, at[1] + np.sin(t) * dx + np.cos(t) * dy


def mask(points, blur=1.2):
    m = Image.new('L', (SIDE * S, SIDE * S), 0)
    ImageDraw.Draw(m).polygon([((x + PAD) * S, (y + PAD) * S) for x, y in points], fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(blur))).astype(np.float32)[..., None] / 255


def over(a, b):
    return b + a * (1 - b[..., 3:])


def swing_gun(img, legs_from, g, deg):
    m, below = mask(g['poly']), ramp((YY - (g['cut'] + PAD) * S) / (4 * S) + 0.5)[..., None]
    legs = np.roll(legs_from, (round(g['legs'][1] * S), round(g['legs'][0] * S)), (0, 1))
    return over(over(legs * below, img * (1 - m) * (1 - below)), turn(img * m, g['at'], deg))


def shrink(img):
    """Кадр виходу: вниз до 1×, непомножена альфа, 128 × 128."""
    ch = [np.asarray(Image.fromarray(img[..., k]).resize((SIDE, SIDE), Image.BOX)) for k in range(4)]
    a = np.stack(ch, -1)
    a[..., :3] = np.where(a[..., 3:] > 0, a[..., :3] / np.maximum(a[..., 3:], 1e-4), 0)
    k = PAD - (OUT_FR - FR) // 2
    a = (np.clip(a, 0, 1) * 255).round().astype(np.uint8)[k : k + OUT_FR, k : k + OUT_FR]
    a[a[..., 3] == 0] = 0
    return a


def pose(c, src, step, ready):
    """Кадр кроку step: (малюнок, дуло, нахил ствола). Крок → найближчий чинний кадр → доворот решти кута."""
    want, s = step * STEP, c['s']
    kinds = [(0, FIRE, c['mz'][0]), (c['nu'], UP, c['mz'][1]), (-c['nd'], DOWN, c['mz'][2])]
    if ready and abs(step) < RAISE:
        img = src[IDLE] if step == 0 else turn(src[IDLE], c.get('spin', c.get('stand', c['hip'][1])), s * want * 0.7, None if 'spin' in c else 7)
        return img, None, want * 0.7
    if ready and 'spin' in c:  # око: променя в кадрі «стій» немає — повертається він
        k = float(np.clip(want, -50, 50))
        return turn(src[IDLE], c['spin'], s * k), None, k
    native, col, mz = kinds[0] if abs(step) < RAISE else kinds[1 if step > 0 else 2]
    if col == DOWN and 'gun' not in c and c['hip'] and abs(want) - MAX_BEND < abs(want - native):
        native, col, mz = kinds[0]  # Аватар навскоси вниз: його «униз» — прямовисний, ближче — нахил бічного
    img, left = src[col], want - native
    if c['hip'] is None or abs(left) < SNAP:
        return img, mz, native
    if 'spin' in c:
        k = float(np.clip(left, -35, 35))
        return turn(img, c['spin'], s * k), turn_pt(mz, c['spin'], s * k), native + k
    if col == DOWN:  # зброя «униз» лежить поверх ніг: без вирізаної зброї — чинний кадр
        if 'gun' not in c:
            return img, mz, native
        k = float(np.clip(left, -30, 30))
        return swing_gun(img, src[UP], c['gun'], s * k), turn_pt(mz, c['gun']['at'], s * k), native + k
    lim = c.get('up', MAX_BEND) if col == UP else MAX_BEND
    k, hip = float(np.clip(left, -lim, lim)), c['hip'][0 if col == UP else 1]
    return turn(img, hip, s * k, 7), turn_pt(mz, hip, s * k), native + k


def main():
    sheet = np.zeros((OUT_FR * len(ROWS), OUT_FR * 18, 4), np.uint8)
    report = {}
    for y, (name, c) in enumerate(ROWS.items()):
        fire = {k: frame(c['row'], k) for k in (IDLE, FIRE, UP, DOWN)}
        clean = dict(fire)
        for k, pts in zip((UP, DOWN), c.get('flash', ())):
            clean[k] = fire[k] * (1 - mask(pts, 1.6))
        report[name] = {'row': y, 'ready': c.get('ready', False), 'muzzle': [], 'tilt': []}
        for step in range(-4, 5):
            for ready in (False, True)[: 2 if c.get('ready') else 1]:
                img, mz, tilt = pose(c, clean if ready else fire, step, ready)
                x = (step + 4 + (9 if ready else 0)) * OUT_FR
                sheet[y * OUT_FR : (y + 1) * OUT_FR, x : x + OUT_FR] = shrink(img)
                if not ready:
                    report[name]['muzzle'].append([round(float(v)) for v in mz])
                    report[name]['tilt'].append(round(float(tilt)))
    Image.fromarray(sheet, 'RGBA').save(OUT, quality=90, alpha_quality=100, method=6)
    lines = ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in report.items())  # вигляд — рядок
    REPORT.write_text('{\n' + lines + '\n}\n', encoding='utf-8')
    print(OUT.name, sheet.shape[1], '×', sheet.shape[0], OUT.stat().st_size, 'байтів')


if __name__ == '__main__':
    main()
