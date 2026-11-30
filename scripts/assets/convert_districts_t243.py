#!/usr/bin/env python3
"""п23.7 (Т.243, ADR-0198): тайли й підлоги районів з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git):
  t243-west.jpg, t243-north.jpg, t243-east.jpg, t243-south.jpg — ряд об'єктів на хромакеї #00FF00:
      стіна (¾ згори, уся клітинка), три низькі перешкоди; у Порту (west) п'ятий — квадрат води;
  t243-floor-<район>.jpg — картина підлоги району 1024 × 1024 (1:1, строго згори).
Результат:
  assets/district-tiles.png — 240 × 192 (п26.5: стовпець 5 особливостей дописує convert_features_t266.py — після
      цього конвертера запустити і його, інакше бочки, балкони й ліхтарі зникнуть з поля): ряд за районом (DISTRICT_ROW у src/render.ts: west, north, east,
      south), кол. 0 — стіна (непрозора, край на темній основі, як metro-tiles ADR-0123; яскравість × WALL_GAIN), 1–3 — низькі
      (більша сторона LOW_PX, по центру, низ на LOW_BOTTOM px від низу, як low-cover ADR-0169), 4 — вода
      (лише Порт; непрозора, безшовна згортанням країв);
  assets/district-floor-<район>.webp — підлога 1024 × 1024, медіана яскравості — FLOOR_MEDIAN, нічний синій
      відтінок FLOOR_TINT (як metro-bg);
  scripts/assets/districts-t243-report.json — рамки, частка непрозорого, зелений відблиск, зрізані підставки.
Gemini малює під деякими низькими перешкодами темну «підставку» (смугу на всю ширину, часто відділену
щілиною) — конвертер зрізає її: суцільний ряд знизу (заповнення ≥ 0,97) довжиною 5–40 % висоти, над яким
заповнення (у межах 4 рядків) падає нижче 0,5. Матування і зменшення — з convert_units_t133.py (ADR-0122; потрібен scipy).
Перевірки (помилка — код 1): зелений відблиск, кількість фігур, стіна й вода заповнюють клітинку (≥ 0,9).
Запуск з кореня репозиторію: python3 scripts/assets/convert_districts_t243.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

from convert_units_t133 import matte, resize, split_figures

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
TILES_OUT = ROOT / 'assets/district-tiles.png'
REPORT = Path(__file__).resolve().parent / 'districts-t243-report.json'

T = 48
DISTRICTS = ['west', 'north', 'east', 'south']  # порядок рядів атласа = DISTRICT_ROW у src/render.ts
COLS = 5
LOW_PX = 42
LOW_BOTTOM = 2
GREEN_MAX = 8
WALL_BASE = (20, 26, 34)
# Т.243: світлий мармур Шпилів і латки дахів Нетрів на темній підлозі сперечались з бійцями — приглушуємо
WALL_GAIN = {'west': 1.0, 'north': 0.75, 'east': 1.0, 'south': 0.7}
FLOOR_SIDE = 1024
FLOOR_MEDIAN = 42.0  # медіана яскравості metro-bg.webp — 40; мальовані підлоги ≈ 50–52 → приглушуємо
# нічний синій відтінок metro-bg (середнє r : g : b ≈ 0,75 : 1 : 1,18): сірі підлоги Gemini без нього
# читались як туман (гейт e2e Т.44 «видимі клітинки кольорові» — розкид каналів > 12)
FLOOR_TINT = (0.75, 1.0, 1.18)
PLINTH_FILL, PLINTH_ABOVE = 0.97, 0.5
PLINTH_MIN, PLINTH_MAX = 0.05, 0.40


def green_max(sp):
    g = sp[..., 1].astype(int) - np.maximum(sp[..., 0], sp[..., 2]).astype(int)
    return int(g[sp[..., 3] > 0].max())


def cut_plinth(fig):
    """Зрізає темну підставку знизу; повертає (фігура, зрізано рядків)."""
    fill = (fig[..., 3] > 128).mean(axis=1)
    h = len(fill)
    y = h - 1
    while y >= 0 and fill[y] < PLINTH_FILL and h - y < 4:  # антиаліасний нижній рядок
        y -= 1
    top = y
    while top > 0 and fill[top - 1] >= PLINTH_FILL:
        top -= 1
    run = y - top + 1
    if not (PLINTH_MIN * h <= run <= PLINTH_MAX * h) or top == 0 or fill[max(0, top - 4) : top].min() >= PLINTH_ABOVE:
        return fig, 0
    keep = fig[:top]
    ys = np.where((keep[..., 3] > 128).any(axis=1))[0]
    xs = np.where((keep[..., 3] > 128).any(axis=0))[0]
    return keep[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy(), h - top


def place(cell, s, x, y):
    h, w = s.shape[:2]
    a = s[..., 3:4] / 255.0
    region = cell[y : y + h, x : x + w].astype(np.float32)
    ra = region[..., 3:4] / 255.0
    out_a = a + ra * (1 - a)
    rgb = (s[..., :3] * a + region[..., :3] * ra * (1 - a)) / np.maximum(out_a, 1e-6)
    cell[y : y + h, x : x + w] = np.dstack([rgb, out_a * 255]).clip(0, 255).astype(np.uint8)


def full_cell(fig, gain=1.0):
    """Стіна / вода — уся клітинка (ресайз окремо по осях), непрозора на темній основі."""
    a = fig[..., 3:4] / 255.0
    pre = np.dstack([fig[..., :3] * a, fig[..., 3:4]]).clip(0, 255).astype(np.uint8)
    small = np.asarray(Image.fromarray(pre, 'RGBA').resize((T, T), Image.LANCZOS)).astype(np.float32)
    sa = small[..., 3:4] / 255.0
    rgb = np.where(sa > 0, small[..., :3] / np.maximum(sa, 1e-6), 0)
    rgb[..., 1] = np.minimum(rgb[..., 1], np.maximum(rgb[..., 0], rgb[..., 2]))
    rgb = rgb * gain
    sp = np.dstack([rgb, small[..., 3:4]]).clip(0, 255).astype(np.uint8)
    base = np.zeros((T, T, 4), np.uint8)
    base[..., :3], base[..., 3] = WALL_BASE, 255
    place(base, sp, 0, 0)
    return base, green_max(sp)


def seamless(tile):
    """Вода тайлиться: проходи по x і по y — край змішується з копією, зсунутою на півтайла вздовж осі
    (шов копії — посередині, де її вага 0; зсув по обох осях одразу лишав риску, аудит PR #562)."""
    t = tile.astype(np.float32)
    c = np.abs(np.arange(T) + 0.5 - T / 2) / (T / 2)  # 0 у центрі, 1 на краю
    w = np.clip(c * 1.6 - 0.6, 0, 1)
    t = t * (1 - w[None, :, None]) + np.roll(t, T // 2, axis=1) * w[None, :, None]
    t = t * (1 - w[:, None, None]) + np.roll(t, T // 2, axis=0) * w[:, None, None]
    t[..., 3] = 255
    return t.clip(0, 255).astype(np.uint8)


def info(cell, name, src, green, plinth=0):
    op = cell[..., 3] > 128
    ys, xs = np.where(op)
    d = {
        'name': name,
        'srcWH': [int(src.shape[1]), int(src.shape[0])],
        'bbox': [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
        'opaque': round(float(op.mean()), 3),
        'greenMax': green,
    }
    if plinth:
        d['plinthCut'] = plinth
    return d


def main():
    atlas = np.zeros((T * len(DISTRICTS), T * COLS, 4), np.uint8)
    report = {'tiles': {}, 'floors': {}}
    for row, d in enumerate(DISTRICTS):
        parts = 5 if d == 'west' else 4
        figs = split_figures(matte(SRC / f't243-{d}.jpg'), parts=parts)
        cells = []
        wall, g = full_cell(figs[0], WALL_GAIN[d])
        cells.append(info(wall, 'wall', figs[0], g))
        atlas[row * T : (row + 1) * T, 0:T] = wall
        for i, fig in enumerate(figs[1:4], start=1):
            fig2, cut = cut_plinth(fig)
            h, w = fig2.shape[:2]
            sp = resize(fig2, LOW_PX / max(h, w))
            g = green_max(sp)
            cell = np.zeros((T, T, 4), np.uint8)
            sh, sw = sp.shape[:2]
            place(cell, sp, (T - sw) // 2, T - LOW_BOTTOM - sh)
            cells.append(info(cell, f'low{i}', fig, g, cut))
            atlas[row * T : (row + 1) * T, i * T : (i + 1) * T] = cell
        if d == 'west':
            # край квадрата води в сирці світліший (антиаліас на хромакеї) — 3 % з кожного боку відрізаємо
            wf = figs[4]
            m = max(2, round(min(wf.shape[:2]) * 0.03))
            water, g = full_cell(wf[m:-m, m:-m])
            water = seamless(water)
            cells.append(info(water, 'water', figs[4], g))
            atlas[row * T : (row + 1) * T, 4 * T : 5 * T] = water
        for c in cells:
            if c['greenMax'] > GREEN_MAX:
                raise SystemExit(f'{d} {c["name"]}: зелений відблиск {c["greenMax"]} > {GREEN_MAX}')
            if c['name'] in ('wall', 'water') and c['opaque'] < 0.9:
                raise SystemExit(f'{d} {c["name"]}: займає {c["opaque"]} клітинки (< 0,9)')
        report['tiles'][d] = cells
        # підлога району
        fl = Image.open(SRC / f't243-floor-{d}.jpg').convert('RGB').resize((FLOOR_SIDE, FLOOR_SIDE), Image.LANCZOS)
        arr = np.asarray(fl).astype(np.float32)
        med = float(np.median(arr.mean(axis=2)))
        k = min(1.0, FLOOR_MEDIAN / med)
        mean = arr.reshape(-1, 3).mean(axis=0)
        gains = np.array(FLOOR_TINT) * mean[1] / mean
        out = (arr * k * gains).clip(0, 255).astype(np.uint8)
        path = ROOT / f'assets/district-floor-{d}.webp'
        Image.fromarray(out, 'RGB').save(path, quality=80, method=6)
        report['floors'][d] = {'srcMedian': round(med, 1), 'scale': round(k, 3), 'tint': [round(float(g), 3) for g in gains], 'bytes': path.stat().st_size}
    atlas[atlas[..., 3] == 0] = 0
    Image.fromarray(atlas, 'RGBA').save(TILES_OUT, optimize=True)
    # звіт — рядок на тайл / підлогу (компактно: диф PR рахує рядки скриптів, ADR-0077)
    lines = ['{', ' "tiles": {']
    for i, d in enumerate(DISTRICTS):
        items = ',\n'.join('   ' + json.dumps(c, ensure_ascii=False) for c in report['tiles'][d])
        lines.append(f'  "{d}": [\n{items}\n  ]' + (',' if i < len(DISTRICTS) - 1 else ''))
    lines.append(' },')
    fl = ',\n'.join(f'  "{d}": ' + json.dumps(report['floors'][d], ensure_ascii=False) for d in DISTRICTS)
    lines.append(' "floors": {\n' + fl + '\n }')
    lines.append('}')
    REPORT.write_text('\n'.join(lines) + '\n')
    json.loads(REPORT.read_text())
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
