#!/usr/bin/env python3
"""п27.7 (Т.276, ADR-0226): тайли й підлога мапи штурму бази з аркуша Gemini (246 (е)).

Сирці — у теці (аргумент; типово assets-src/, поза git):
  t276-sheet.jpg — ряд із шести об'єктів на хромакеї #00FF00: скеля, стіна приміщення (¾ згори, уся клітинка),
      ґрати шахти ліфта, підлога кімнати (строго згори, уся клітинка), ящики, пульт (низькі перешкоди на плиті);
  t276-floor.jpg — картина підлоги коридорів 1024 × 1024 (1:1, строго згори).
Результат:
  assets/base-tiles.png — 288 × 48: кол. 0 — скеля, 1 — стіна приміщення (непрозорі, як стіна району ADR-0198),
      2 — ґрати шахти, 3 — підлога кімнати (непрозорі, безшовні згортанням країв), 4–5 — низькі перешкоди
      (більша сторона LOW_PX, по центру, низ на LOW_BOTTOM px від низу, як у районів);
  assets/base-floor.webp — підлога коридорів 1024 × 1024 (медіана й нічний відтінок — як підлоги районів);
  scripts/assets/base-tiles-t276-report.json — рамки, частка непрозорого, зелений відблиск, знята плита.
Gemini ставить обладнання на квадратну плиту (верх і темний перед) — конвертер знімає її заливкою від країв
плити (сусід відрізняється від сусіда менше за PLATE_STEP за кожним каналом), далі лишає найбільший компонент
(заклепки плити — окремі цятки). Матування й зменшення — з convert_units_t133.py, клітинки — з convert_districts_t243.py.
Запуск з кореня репозиторію: python3 scripts/assets/convert_base_tiles_t276.py [тека сирців]
"""

from collections import deque
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

from convert_units_t133 import matte, resize, split_figures
from convert_districts_t243 import FLOOR_MEDIAN, FLOOR_SIDE, FLOOR_TINT, GREEN_MAX, LOW_BOTTOM, LOW_PX, T, full_cell, green_max, info, place, seamless

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
TILES_OUT = ROOT / 'assets/base-tiles.png'
FLOOR_OUT = ROOT / 'assets/base-floor.webp'
REPORT = Path(__file__).resolve().parent / 'base-tiles-t276-report.json'

NAMES = ['rock', 'wall', 'shaft', 'room', 'crates', 'console']  # порядок стовпців = BASE_TILE_COL у src/render.ts
PLATE_STEP = 8
# рамка ґрат і підлоги кімнати в сирці — світлий антиаліас на хромакеї; відрізаємо по 3 %, як воду Порту
EDGE_CUT = 0.03
# Т.276 (стенд): світла сіра підлога кімнати й гучна скеля сперечались з бійцями — приглушуємо; підлога кімнати —
# з синім відтінком (синій вище; зелений не вище червоного — інакше перевірка відблиску), скеля — темніша за стіну приміщення (стіна читається як збудоване)
GAIN = {'rock': 0.7, 'wall': 0.95, 'shaft': 0.85, 'room': np.array([0.6, 0.6, 0.7])}


def unplate(fig):
    """Знімає плиту під обладнанням; повертає (фігура, частка знятого)."""
    a = fig[..., 3] > 128
    h, w = a.shape
    full = a.mean(axis=1) > 0.95
    if not full.any():  # аудит PR #596: без плити заливка від країв стерла б однотонний об'єкт
        raise SystemExit('обладнання без плити (немає майже повного ряду) — конвертер розрахований на плиту Gemini')
    top = int(np.argmax(full))  # верхній край плити — перший майже повний ряд
    rgb = fig[..., :3].astype(int)
    seen = np.zeros((h, w), bool)
    q = deque()
    seeds = [(y, x) for y in range(top, h) for x in (0, 1, 2, w - 3, w - 2, w - 1)]
    seeds += [(y, x) for x in range(w) for y in (h - 3, h - 2, h - 1)]
    for y, x in seeds:
        if not seen[y, x]:
            seen[y, x] = True
            q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and yy >= top - 2 and a[yy, xx] and not seen[yy, xx]:
                if np.abs(rgb[yy, xx] - rgb[y, x]).max() < PLATE_STEP:
                    seen[yy, xx] = True
                    q.append((yy, xx))
    out = fig.copy()
    out[seen, 3] = 0
    lab, n = ndimage.label(out[..., 3] > 128)
    if n > 1:
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        out[(lab != 1 + int(np.argmax(sizes))) & (lab > 0), 3] = 0
    out[out[..., 3] <= 128, 3] = 0
    if not (out[..., 3] > 0).any() or seen.mean() > 0.8:
        raise SystemExit(f'плиту знято разом з об\'єктом (знято {seen.mean():.2f} фігури)')
    ys = np.where((out[..., 3] > 0).any(axis=1))[0]
    xs = np.where((out[..., 3] > 0).any(axis=0))[0]
    removed = float(seen.mean())
    return out[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy(), removed


def main():
    figs = split_figures(matte(SRC / 't276-sheet.jpg'), parts=len(NAMES))
    atlas = np.zeros((T, T * len(NAMES), 4), np.uint8)
    tiles = []
    for i, (name, fig) in enumerate(zip(NAMES, figs)):
        if name in ('rock', 'wall'):
            cell, g = full_cell(fig, GAIN[name])
            tiles.append(info(cell, name, fig, g))
        elif name in ('shaft', 'room'):
            m = max(2, round(min(fig.shape[:2]) * EDGE_CUT))
            cell, g = full_cell(fig[m:-m, m:-m], GAIN[name])
            cell = seamless(cell)
            tiles.append(info(cell, name, fig, g))
        else:
            obj, removed = unplate(fig)
            h, w = obj.shape[:2]
            sp = resize(obj, LOW_PX / max(h, w))
            g = green_max(sp)
            cell = np.zeros((T, T, 4), np.uint8)
            sh, sw = sp.shape[:2]
            place(cell, sp, (T - sw) // 2, T - LOW_BOTTOM - sh)
            d = info(cell, name, fig, g)
            d['plateRemoved'] = round(removed, 3)
            tiles.append(d)
        atlas[:, i * T : (i + 1) * T] = cell
    for c in tiles:
        if c['greenMax'] > GREEN_MAX:
            raise SystemExit(f'{c["name"]}: зелений відблиск {c["greenMax"]} > {GREEN_MAX}')
        if c['name'] in ('rock', 'wall', 'shaft', 'room') and c['opaque'] < 0.9:
            raise SystemExit(f'{c["name"]}: займає {c["opaque"]} клітинки (< 0,9)')
    atlas[atlas[..., 3] == 0] = 0
    Image.fromarray(atlas, 'RGBA').save(TILES_OUT, optimize=True)
    # підлога коридорів — як підлоги районів (convert_districts_t243.py)
    fl = Image.open(SRC / 't276-floor.jpg').convert('RGB').resize((FLOOR_SIDE, FLOOR_SIDE), Image.LANCZOS)
    arr = np.asarray(fl).astype(np.float32)
    med = float(np.median(arr.mean(axis=2)))
    k = min(1.0, FLOOR_MEDIAN / med)
    mean = arr.reshape(-1, 3).mean(axis=0)
    gains = np.array(FLOOR_TINT) * mean[1] / mean
    Image.fromarray((arr * k * gains).clip(0, 255).astype(np.uint8), 'RGB').save(FLOOR_OUT, quality=80, method=6)
    floor = {'srcMedian': round(med, 1), 'scale': round(k, 3), 'tint': [round(float(x), 3) for x in gains], 'bytes': FLOOR_OUT.stat().st_size}
    items = ',\n'.join('  ' + json.dumps(c, ensure_ascii=False) for c in tiles)
    REPORT.write_text('{\n "tiles": [\n' + items + '\n ],\n "floor": ' + json.dumps(floor) + '\n}\n')
    json.loads(REPORT.read_text())
    print(REPORT.read_text())


if __name__ == '__main__':
    main()
