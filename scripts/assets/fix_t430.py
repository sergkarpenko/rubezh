#!/usr/bin/env python3
"""п43.5 (Т.430, ADR-0282; беклог 295 (в), 230 (б)): дві правки готових ассетів бою — один раз, на місці.

1. assets/beyond-tiles.png, стовпець безодні (DISTRICT_WATER_COL = 4, x 192–239): рядки 14–21 тайла темніші за решту
   (≈ 6 проти ≈ 16 яскравості) — на полі «того боку» безодня мала темну смугу впоперек біля вихорів. Піксель смуги —
   не темніший за лінійну інтерполяцію рядків 13 і 22 того самого стовпця (світлі вихори лишаються).
2. assets/district-floor-south.webp, підлога «Нетрів» 1024 × 1024: чотири картонні коробки на підлозі схожі на
   низькі перешкоди — латки клону з сусідньої ділянки (зсув уздовж стику плит і бордюру), м'який край.
Повторний запуск не потрібен і не ідемпотентний (латка 2 клонує вже залатане). Запуск з кореня клону:
  python3 scripts/assets/fix_t430.py
"""
import numpy as np
from PIL import Image

TILE = 48
ABYSS_X = 4 * TILE


def fix_abyss(path: str) -> None:
    im = Image.open(path).convert('RGBA')
    a = np.asarray(im).astype(np.float32)
    top, bot = 13, 22
    for y in range(top + 1, bot):
        k = (y - top) / (bot - top)
        ref = a[top, ABYSS_X:ABYSS_X + TILE, :3] * (1 - k) + a[bot, ABYSS_X:ABYSS_X + TILE, :3] * k
        a[y, ABYSS_X:ABYSS_X + TILE, :3] = np.maximum(a[y, ABYSS_X:ABYSS_X + TILE, :3], ref)
    Image.fromarray(a.round().clip(0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)


# (x0, y0, x1, y1) коробки й зсуви джерел (dx, dy) — латка = середнє джерел (аудит PR #813: на бордюрі й тротуарі
# підсвітка міняється вздовж краю — одне джерело збоку давало пляму іншого відтінку, а зліва внизу — дугу люка)
BOXES = [
    ((96, 66, 174, 144), [(0, 84)]),  # над бордюром угорі ліворуч — джерело нижче, асфальт
    ((68, 358, 150, 442), [(0, 110)]),  # на краю плити ліворуч — уздовж вертикального стику
    ((314, 908, 436, 1016), [(-110, 0), (120, 0)]),  # на бордюрі внизу — уздовж бордюру, обабіч (люк лівіше x 198)
    ((496, 0, 566, 34), [(-75, 0), (75, 0)]),  # на тротуарі вгорі — уздовж тротуару, обабіч (ціан ліворуч, рожеве праворуч)
]
FEATHER = 10


def fix_floor(path: str) -> None:
    im = Image.open(path).convert('RGB')
    a = np.asarray(im).astype(np.float32)
    out = a.copy()
    for (x0, y0, x1, y1), shifts in BOXES:
        h, w = y1 - y0, x1 - x0
        yy, xx = np.mgrid[0:h, 0:w]
        edge = np.minimum.reduce([xx + 1, yy + 1, w - xx, h - yy]).astype(np.float32)
        m = np.clip(edge / FEATHER, 0, 1)[..., None]
        if y0 == 0:  # латка біля краю картини — край без пом'якшення зверху
            m = np.clip(np.minimum.reduce([xx + 1, h - yy, w - xx]).astype(np.float32) / FEATHER, 0, 1)[..., None]
        def take(xa: int, xb: int) -> np.ndarray:
            return sum(a[y0 + dy:y1 + dy, xa + dx:xb + dx] for dx, dy in shifts) / len(shifts)

        src = take(x0, x1)
        # тон латки підтягнуто до сусідніх стовпців картини ліворуч і праворуч — лінійно по X (підсвітка не дає шва)
        ring = 4
        left = (a[y0:y1, x0 - ring:x0] - take(x0 - ring, x0)).mean(axis=(0, 1)) if x0 >= ring else 0
        right = (a[y0:y1, x1:x1 + ring] - take(x1, x1 + ring)).mean(axis=(0, 1)) if x1 + ring <= a.shape[1] else 0
        k = (np.arange(w, dtype=np.float32) / max(1, w - 1))[None, :, None]
        src = src + left * (1 - k) + right * k
        out[y0:y1, x0:x1] = out[y0:y1, x0:x1] * (1 - m) + src * m
    Image.fromarray(out.round().clip(0, 255).astype(np.uint8), 'RGB').save(path, quality=86, method=6)


if __name__ == '__main__':
    fix_abyss('assets/beyond-tiles.png')
    fix_floor('assets/district-floor-south.webp')
