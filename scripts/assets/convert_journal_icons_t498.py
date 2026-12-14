#!/usr/bin/env python3
"""п52.4 (Т.498, ADR-0293): значки категорій журналу — з аркуша Gemini.

Сирець — аркуш 5 × 1 на хромакеї #00FF00 (1493 × 640, JPEG з Gemini; поза git), порядок зліва направо:
«Усе», «Геосцена», «Економіка», «Бій», «Вузол» (промпт — docs/steps/T.498.md).
Результат: assets/journal-icons.png — 320 × 64 (палітра з альфою), 5 клітинок 64 × 64 у порядку JOURNAL_ICON_IDS
(src/ui/journal-icon.ts); scripts/assets/journal-icons-t498-report.json — розміри.
Запуск з кореня репозиторію: python3 scripts/assets/convert_journal_icons_t498.py <аркуш> [вихідний png]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scipy import ndimage  # noqa: E402
from convert_units_t133 import matte  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'assets/journal-icons.png'
REPORT = Path(__file__).resolve().parent / 'journal-icons-t498-report.json'
IDS = ['all', 'geo', 'econ', 'battle', 'base']
CELL = 64
FILL = 62


def badges(path):
    # Значки — круглі медальйони, а сяйво «Вузла» смарагдове: хромакей по зеленому з'їв би його. Тому хромакей
    # лише знаходить медальйони (зв'язні компоненти), а альфа — коло, вписане в рамку медальйона (край 1,5 px),
    # об'єднане з хромакеєм поза колом (виступи латунного обідка); усередині кола — сирі кольори аркуша.
    raw = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    keyed = matte(path)
    mask = keyed[..., 3] > 128
    lbl, n = ndimage.label(ndimage.binary_dilation(mask, iterations=6))
    sizes = ndimage.sum(mask, lbl, range(1, n + 1))
    keep = sorted(np.argsort(sizes)[-len(IDS) :] + 1, key=lambda k: ndimage.center_of_mass(lbl == k)[1])
    if len(keep) != len(IDS):
        raise SystemExit(f'очікував {len(IDS)} медальйонів, знайшов {len(keep)}')
    figs = []
    for k in keep:
        ys, xs = np.where((lbl == k) & mask)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        h, w = y1 - y0, x1 - x0
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        rad = min(h, w) / 2 - 2
        dist = np.hypot(yy + 0.5 - h / 2, xx + 0.5 - w / 2)
        disc = np.clip(rad + 0.75 - dist, 0.0, 1.5) / 1.5
        own = (lbl[y0:y1, x0:x1] == k).astype(np.float32)
        ka = keyed[y0:y1, x0:x1, 3] / 255.0 * own
        alpha = np.maximum(disc, ka)
        rgb = np.where(disc[..., None] > 0, raw[y0:y1, x0:x1], keyed[y0:y1, x0:x1, :3])
        figs.append(np.dstack([rgb, alpha * 255.0]).clip(0, 255).astype(np.uint8))
    return figs


def resize(fig, scale):
    # Як convert_units_t133.resize, але без зняття зеленого відблиску: зелене тут — сяйво «Вузла», не хромакей.
    h, w = fig.shape[:2]
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    a = fig[..., 3:4] / 255.0
    pre = np.dstack([fig[..., :3] * a, fig[..., 3:4]]).clip(0, 255).astype(np.uint8)
    small = np.asarray(Image.fromarray(pre, 'RGBA').resize((nw, nh), Image.LANCZOS)).astype(np.float32)
    sa = small[..., 3:4] / 255.0
    rgb = np.where(sa > 0, small[..., :3] / np.maximum(sa, 1e-6), 0)
    return np.dstack([rgb, small[..., 3:4]]).clip(0, 255).astype(np.uint8)


def main():
    figs = badges(SRC)
    atlas = np.zeros((CELL, CELL * len(IDS), 4), np.uint8)
    report = {}
    for k, (cid, fig) in enumerate(zip(IDS, figs)):
        s = resize(fig, min(FILL / fig.shape[0], FILL / fig.shape[1]))
        y = (CELL - s.shape[0]) // 2
        x = k * CELL + (CELL - s.shape[1]) // 2
        atlas[y : y + s.shape[0], x : x + s.shape[1]] = s
        report[cid] = {'source': [int(fig.shape[1]), int(fig.shape[0])], 'size': [int(s.shape[1]), int(s.shape[0])]}
    atlas[atlas[..., 3] == 0] = 0
    img = Image.fromarray(atlas, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    img.save(OUT, optimize=True)
    if len(sys.argv) <= 2:
        REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
