#!/usr/bin/env python3
"""п77.3 (Т.739, ADR-0357 п. 10–13): 24 нові обличчя оперативників — assets/portraits-ops.webp.

Вхід: python3 scripts/assets/convert_portraits_t739.py <тека сирців> [тека клітинок-зразків]
  сирці (файли проєкту p77-1/raw/) — m1..m3.png, f1..f4.png: знімки аркушів Gemini, чотири бюсти в ряд на хромакеї #00FF00;
  клітинки-зразки (p77-1/cells/) — m01..m12.png і f01..f12.png, які бачив власник: клітинки до стиснення мають збігтися піксель у піксель.
Результат:
  assets/portraits-ops.webp — 1152 × 192, клітинки 96 × 96: ряд 0 — Ч1–Ч12, ряд 1 — Ж1–Ж12 (порядок — MEN і WOMEN);
                              клітинка непрозора — бюст на тлі аватара #0F1A2E (коло дає CSS); WebP якості 90 з точним
                              зменшенням кольору (-sharp_yuv): без нього блідли тонкі кольорові лінії на обличчях;
  scripts/assets/portraits-t739-report.json — межі поділу, кадр, зелений відблиск кожного бюста, вага, SHA-256 і PSNR аркуша.
Потрібен cwebp (пакет webp, перевірено 1.3.2): Pillow параметра sharp_yuv не має.
Поділ аркуша, тло й межа відблиску — з convert_portraits_t222.py. Кадр — за висотою голови, а не бюста (Gemini зрізав бюсти на
різній висоті): медіана голів аркуша дорівнює медіані чинних облич оперативників у assets/portraits.png; сторона не більша
за найкоротший бюст аркуша з полем над маківкою, щоб під зрізом не лишалось порожньої смуги.
Помилка (код 1): відблиск понад GREEN_MAX, порожня смуга під зрізом, розбіжність зі зразком, вага понад LIMIT, PSNR нижчий за PSNR_MIN;
тоді ні аркуш, ні звіт не змінюються.
"""

from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

if len(sys.argv) not in (2, 3):
    raise SystemExit('потрібна тека сирців: python3 scripts/assets/convert_portraits_t739.py <сирці> [клітинки-зразки]')
RAW = Path(sys.argv[1])
SAMPLES = Path(sys.argv[2]) if len(sys.argv) == 3 else None
sys.argv = sys.argv[:1]  # імпортовані конвертери читають свій аргумент під час імпорту
from convert_portraits_t222 import BG, CELL, GREEN_MAX, HEAD_BAND, PER_SHEET, TOP_PAD, cuts_of, flatten  # noqa: E402
from convert_units_t133 import matte, resize  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OLD = ROOT / 'assets/portraits.png'
OUT = ROOT / 'assets/portraits-ops.webp'
REPORT = Path(__file__).resolve().parent / 'portraits-t739-report.json'

QUALITY = 90
LIMIT = 72_000  # ADR-0357 п. 11
PSNR_MIN = 33.0  # ADR-0357, «Наслідки»
# (аркуш, бюст зліва направо від 1); номер кандидата — місце в переліку
MEN = [(sheet, bust) for sheet in ('m1', 'm2', 'm3') for bust in (1, 2, 3, 4)]
WOMEN = [('f1', 1), ('f1', 2), ('f1', 3), ('f2', 1), ('f2', 3), ('f2', 4), ('f3', 1), ('f3', 2), ('f3', 3), ('f3', 4), ('f4', 1), ('f4', 2)]


def span(mask):
    ys = np.where(mask.any(axis=1))[0]
    return int(ys.min()), int(ys.max())


def head_height(mask):
    """Від маківки до шиї — найвужчого рядка силуету під найширшим рядком голови."""
    y0, y1 = span(mask)
    width = np.convolve(mask.sum(axis=1).astype(float), np.ones(5) / 5, mode='same')
    head = y0 + int(np.argmax(width[y0 : y0 + (y1 - y0) // 2]))
    return head + int(np.argmin(width[head : y1 - max(4, (y1 - y0) // 10)])) - y0


def old_head_height():
    row = np.asarray(Image.open(OLD).convert('RGB')).astype(int)[:CELL]
    masks = [np.abs(row[:, x : x + CELL] - np.array(BG)).sum(axis=2) > 24 for x in range(0, 8 * CELL, CELL)]
    return float(np.median([head_height(m) for m in masks]))


def crop(sub, side):
    mask = sub[..., 3] > 128
    y0, y1 = span(mask)
    cx = int(np.where(mask[y0 : y0 + int(HEAD_BAND * (y1 - y0))])[1].mean())
    top, left = y0 - int(TOP_PAD * side), cx - side // 2
    out = np.zeros((side, side, 4), np.float32)
    sy0, sy1 = max(0, top), min(sub.shape[0], top + side)
    sx0, sx1 = max(0, left), min(sub.shape[1], left + side)
    out[sy0 - top : sy1 - top, sx0 - left : sx1 - left] = sub[sy0:sy1, sx0:sx1]
    return out, {'headTop': y0, 'bustH': y1 - y0, 'centerX': cx, 'side': side, 'emptyBottom': max(0, top + side - y1 - 1)}


def sheet_cells(name, old_head):
    img = matte(RAW / f'{name}.png')
    cuts = cuts_of(img[..., 3] > 128)
    subs = [img[:, cuts[i] : cuts[i + 1]] for i in range(PER_SHEET)]
    masks = [s[..., 3] > 128 for s in subs]
    heads = [head_height(m) for m in masks]
    shortest = min(y1 - y0 for y0, y1 in map(span, masks))
    side = int(min(float(np.median(heads)) * CELL / old_head, shortest / (1 - TOP_PAD) - 2))
    out = []
    for i, sub in enumerate(subs):
        bust, info = crop(sub, side)
        sp = resize(bust, CELL / side)[:CELL, :CELL]
        green = sp[..., 1].astype(int) - np.maximum(sp[..., 0], sp[..., 2]).astype(int)
        out.append((flatten(sp), {'sheet': name, 'bust': i + 1, 'split': cuts[i : i + 2], **info, 'headH': heads[i], 'greenMax': int(green[sp[..., 3] > 0].max())}))
    return out


def encode(atlas):
    with tempfile.TemporaryDirectory() as tmp:
        png, webp = Path(tmp) / 'sheet.png', Path(tmp) / 'sheet.webp'
        Image.fromarray(atlas, 'RGB').save(png)
        options = ['-preset', 'icon', '-q', str(QUALITY), '-m', '6', '-sharp_yuv']
        subprocess.run(['cwebp', '-quiet', *options, str(png), '-o', str(webp)], check=True)
        return webp.read_bytes()


def main():
    old_head = old_head_height()
    sheets = {name: sheet_cells(name, old_head) for name in sorted({s for s, _ in MEN + WOMEN})}
    atlas = np.zeros((CELL * 2, CELL * len(MEN), 3), np.uint8)
    cells = []
    for row, (letter, prefix, order) in enumerate((('Ч', 'm', MEN), ('Ж', 'f', WOMEN))):
        for col, (sheet, bust) in enumerate(order):
            cell, info = sheets[sheet][bust - 1]
            who = f'{letter}{col + 1}'
            if info['greenMax'] > GREEN_MAX:
                raise SystemExit(f"{who}: зелений відблиск {info['greenMax']} > {GREEN_MAX}")
            if info['emptyBottom'] > 0:
                raise SystemExit(f"{who}: порожня смуга під зрізом — {info['emptyBottom']} px")
            if SAMPLES is not None:
                sample = np.asarray(Image.open(SAMPLES / f'{prefix}{col + 1:02d}.png').convert('RGB'))
                if not np.array_equal(sample, cell):
                    raise SystemExit(f'{who}: клітинка відрізняється від зразка')
            atlas[row * CELL : (row + 1) * CELL, col * CELL : (col + 1) * CELL] = cell
            cells.append({'candidate': who, 'cell': [col, row], **info})
    data = encode(atlas)
    size = len(data)
    back = np.asarray(Image.open(BytesIO(data)).convert('RGB')).astype(float)
    psnr = round(float(10 * np.log10(255**2 / ((back - atlas) ** 2).mean())), 2)
    if size > LIMIT or psnr < PSNR_MIN:
        raise SystemExit(f'{OUT.name}: {size} байтів (межа {LIMIT}), PSNR {psnr} дБ (не менше {PSNR_MIN})')
    OUT.write_bytes(data)
    head = json.dumps({'bytes': size, 'sha256': sha256(data).hexdigest(), 'psnr': psnr, 'oldHeadH': old_head})
    rows = ',\n'.join('  ' + json.dumps(c, ensure_ascii=False) for c in cells)  # бюст — рядок: звіт рахує pr-size
    REPORT.write_text(head[:-1] + ', "cells": [\n' + rows + '\n]}\n')
    print(OUT.name, atlas.shape[1], '×', atlas.shape[0], size, 'байтів, PSNR', psnr, 'дБ;', 'зразки збігаються' if SAMPLES else 'зі зразками не звірено')


if __name__ == '__main__':
    main()
