#!/usr/bin/env python3
"""Т.709 (п74.2, ADR-0349): бійці й вороги зі спини й обличчям — аркуш assets/units-poses.webp із сирців Gemini.

Вхід — теки сирців (поза git, файли проєкту: p74-1/raw/ і теки наступних кроків) з файлами <вигляд>-back.jpg і
<вигляд>-front.jpg: дві фігури на хромакеї #00FF00 — «наготові» й «постріл», зброя з правого боку малюнка. Файл, що є в
кількох теках, береться з останньої (так перемальований малюнок заступає попередній); звідки взято кожен — у виводі.
Теки, якої немає, чи картинки з іншою назвою конвертер не приймає: інакше описка тихо лишила б старий малюнок.
Кадр — 128 × 128 (кадр атласа 96 і поле 16, як в units-aim.webp); зріст і ступні — як у кадру «стій» атласа.
Фігура, що виходить за кадр, — помилка, крім одного рядка над кадром у SPILL.
Результат:
  assets/units-poses.webp — 4 стовпці (спина: наготові, постріл; обличчя: наготові, постріл) × 13 рядів у порядку ROWS
    `convert_aim_t704.py`, вигляди поза HEAD — порожні ряди; колір сирців не підганяється (ADR-0349 п. 12);
  scripts/assets/poses-t709-report.json — точка дула (`poses` в AIM_ROWS, src/unit-aim.ts), кут осі спалаху від
    вертикалі (ADR-0349 п. 11: обличчям — до 15°; null — спалах круглий, кут ствола міряти на око), масштаб, рядок
    маківки `head` (у «стій» — `stand`) і межі фігури.
Запуск з кореня репозиторію: python3 scripts/assets/convert_poses_t709.py <тека сирців> [<тека> …]
Новий вигляд — рядок у HEAD і два сирці; аркуш щоразу збирається з усіх сирців.
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage, signal

SRC = [Path(p) for p in sys.argv[1:]]
sys.argv = sys.argv[:1]  # convert_units_t133 читає свій аргумент під час імпорту
from convert_aim_t704 import FR, OUT_FR, ROOT, ROWS, atlas  # noqa: E402
from convert_units_t133 import feet_x, matte, resize, split_figures  # noqa: E402

OUT = ROOT / 'assets/units-poses.webp'
REPORT = Path(__file__).resolve().parent / 'poses-t709-report.json'
PAD = (OUT_FR - FR) // 2
VIEWS = ('back', 'front')
# Де шукати маківку: півширина смуги довкола ступнів, частка висоти сирця (спина, обличчя). Піднята зброя має лишитись
# поза смугою, інакше фігура змаліє; 0,5 — уся ширина.
HEAD = {
    'player': (0.11, 0.5),
    'alien': (0.05, 0.5),
    'golem': (0.2, 0.5),
    'shadow': (0.05, 0.5),
    'caster': (0.07, 0.5),
    'queen': (0.5, 0.5),
    'warden': (0.5, 0.5),
    'avatar': (0.5, 0.5),
    'cultist': (0.04, 0.15),
    'blinker': (0.045, 0.5),
    'weaver': (0.05, 0.5),
}
SPILL = ('avatar-back, постріл',)  # кінчик променя: рядок пікселів над кадром зрізаємо; в інших кадрах вихід — помилка
LONG = 1.6  # спалах, менш видовжений за це, напрямку ствола не показує


def bbox(alpha):
    ys, xs = np.where(alpha > 128)
    return [int(v) for v in (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)]


def check_sources():
    names = {f'{k}-{v}.jpg' for k in HEAD for v in VIEWS}
    if not SRC:
        raise SystemExit('не задано жодної теки сирців')
    for d in SRC:
        if not d.is_dir():
            raise SystemExit(f'теки немає: {d}')
        odd = [f.name for f in d.iterdir() if f.suffix.lower() in ('.jpg', '.jpeg', '.png', '.webp') and f.name not in names]
        if odd:
            raise SystemExit(f'{d}: чекаю <вигляд>-back.jpg і <вигляд>-front.jpg для {", ".join(HEAD)}, а є {", ".join(sorted(odd))}')


def source(name):
    found = [d / name for d in SRC if (d / name).is_file()]
    if not found:
        raise SystemExit(f'немає сирця {name} у теках: {", ".join(map(str, SRC))}')
    print(name, '←', found[-1].parent)
    return found[-1]


def head_top(fig, fx, share):
    half = max(2, round(fig.shape[0] * share))
    band = fig[:, max(0, round(fx) - half) : round(fx) + half, 3]
    return int(np.where((band > 128).any(axis=1))[0].min())


def align(ready, fire):
    """Зсув «пострілу» до «наготові» — найбільший збіг масок (спалах — мала частка)."""
    a, b = ((f[..., 3] > 128).astype(np.float32) for f in (ready, fire))
    c = signal.fftconvolve(a, b[::-1, ::-1], mode='full')
    dy, dx = np.unravel_index(np.argmax(c), c.shape)
    return int(dx) - (b.shape[1] - 1), int(dy) - (b.shape[0] - 1)


def flash(ready, fire, dx, dy):
    """Спалах — яскраве в «пострілі», чого немає в «наготові»: центр у просторі «наготові» і кут осі від вертикалі (круглий — None)."""
    h, w = fire.shape[:2]
    under = np.zeros_like(fire)
    x0, y0 = max(0, dx), max(0, dy)  # спільний прямокутник у просторі «наготові»
    x1, y1 = min(ready.shape[1], dx + w), min(ready.shape[0], dy + h)
    under[y0 - dy : y1 - dy, x0 - dx : x1 - dx] = ready[y0:y1, x0:x1]
    diff = np.abs(fire[..., :3] * (fire[..., 3:] / 255) - under[..., :3] * (under[..., 3:] / 255)).max(axis=2)
    hot = (diff > 70) & (fire[..., 3] > 128) & (fire[..., :3].max(axis=2) > 170)
    hot = ndimage.binary_opening(hot, iterations=2)
    lbl, n = ndimage.label(ndimage.binary_dilation(hot, iterations=6))
    if n == 0:
        raise SystemExit('спалаху не знайдено')
    ys, xs = np.where((lbl == np.argmax(ndimage.sum(hot, lbl, range(1, n + 1))) + 1) & hot)
    (short, long), axes = np.linalg.eigh(np.cov(xs, ys))
    ax, ay = np.abs(axes[:, -1])
    tilt = round(float(np.degrees(np.arctan2(ax, ay)))) if long > short * LONG**2 else None
    return xs.mean() + dx, ys.mean() + dy, tilt


def cell(fig, x, y, name):
    out = np.zeros((OUT_FR, OUT_FR, 4), np.uint8)
    ys, xs = np.where(fig[..., 3] > 0)
    fig = fig[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    x, y = x + int(xs.min()), y + int(ys.min())
    if y == -1 and name in SPILL:
        print(f'УВАГА: {name} — зрізано 1 рядок за верхом кадру')
        fig, y = fig[1:], 0
    h, w = fig.shape[:2]
    if min(x, y) < 0 or x + w > OUT_FR or y + h > OUT_FR:
        raise SystemExit(f'{name}: фігура виходить за кадр {OUT_FR} × {OUT_FR}')
    out[y : y + h, x : x + w] = fig
    out[out[..., 3] == 0] = 0
    return out


def view(key, c, name, share):
    """Два кадри одного боку («наготові», «постріл») і рядок звіту."""
    img = matte(source(f'{key}-{name}.jpg'))
    edge = np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])[:, 3]
    if (edge > 128).any():  # Мерехтун зі спини: кінець блискавки, на полі не видно
        print(f'УВАГА: {key}-{name} торкається краю сирця — Gemini обрізав малюнок, глянути очима')
    figs = split_figures(img, parts=2)
    if c['s'] < 0:  # рідний бік ворогів в атласі — ліворуч: зброя лишається з боку, де була на сусідньому кроці
        figs = [f[:, ::-1].copy() for f in figs]
    ready, fire = figs
    idle = np.asarray(atlas.crop((0, c['row'] * FR, FR, (c['row'] + 1) * FR)))
    _, top, _, bottom = bbox(idle[..., 3])
    fx = feet_x(ready)
    scale = (bottom - top) / (ready.shape[0] - head_top(ready, fx, share))
    dx, dy = align(ready, fire)
    x = PAD + feet_x(idle[top:bottom]) - fx * scale
    y = PAD + bottom - ready.shape[0] * scale
    cells = [
        cell(resize(ready, scale), round(x), round(y), f'{key}-{name}, наготові'),
        cell(resize(fire, scale), round(x + dx * scale), round(y + dy * scale), f'{key}-{name}, постріл'),
    ]
    mx, my, tilt = flash(ready, fire, dx, dy)
    return cells, {
        'muzzle': [round(float(x + mx * scale - PAD)), round(float(y + my * scale - PAD))],
        'tilt': tilt,
        'head': head_top(cells[0], x + fx * scale, share * (ready.shape[0] * scale) / OUT_FR) - PAD,
        'scale': round(scale, 4),
        'box': [v - PAD for v in bbox(cells[0][..., 3])],
    }


def main():
    check_sources()
    sheet = np.zeros((OUT_FR * len(ROWS), OUT_FR * 4, 4), np.uint8)
    report = {}
    for row, (key, c) in enumerate(ROWS.items()):
        if key not in HEAD:
            continue
        stand = np.asarray(atlas.crop((0, c['row'] * FR, FR, (c['row'] + 1) * FR)))[..., 3]
        report[key] = {'row': row, 'stand': bbox(stand)[1]}
        for i, name in enumerate(VIEWS):
            cells, report[key][name] = view(key, c, name, HEAD[key][i])
            for k, img in enumerate(cells):
                left = (i * 2 + k) * OUT_FR
                sheet[row * OUT_FR : (row + 1) * OUT_FR, left : left + OUT_FR] = img
    Image.fromarray(sheet, 'RGBA').save(OUT, quality=90, alpha_quality=100, method=6)
    lines = ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in report.items())  # вигляд — рядок
    REPORT.write_text('{\n' + lines + '\n}\n', encoding='utf-8')
    print(OUT.name, sheet.shape[1], '×', sheet.shape[0], OUT.stat().st_size, 'байтів')


if __name__ == '__main__':
    main()
