#!/usr/bin/env python3
"""п75.5 (Т.724, ADR-0355): шість виробів зі здобичі — окремий аркуш assets/loot-icons.webp.

Сирці — у теці (аргумент; типово assets-src/, поза git), аркуші 2 × 2 (промпти — docs/design/style-references.md, «Т.724»):
  icons-a.png — хромакей #00FF00: «Вибухова суміш», «Тенета», «Плащ тіні», «Руна оберегу»;
  icons-b.png — хромакей #00FF00: «Стрибок» (ліворуч угорі), решта — запасні;
  venom.png   — хромакей #FF00FF (отрута зелена): «Отрута рою» (ліворуч угорі), решта — запасні.
Це знімки вкладки Gemini (1094 × 1092): кнопки сторінки праворуч угорі й заокруглені кути зафарбовуються тлом.
Результат: assets/loot-icons.webp — 576 × 96, без втрат, 96 кольорів з альфою, клітинки в порядку LOOT_IDS
(src/core/workshop.ts); assets/item-icons.png — ті самі пікселі, перепаковано zopfli (обидва разом — у гейті 60 КБ);
scripts/assets/p75-t724-report.json — розміри й вага.
Потрібні numpy, scipy, pillow, zopfli. Запуск з кореня репозиторію: python3 scripts/assets/convert_p75_t724.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image
from scipy.cluster.vq import kmeans2
import zopfli.png

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_units_t133 import resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
OUT = ROOT / 'assets/loot-icons.webp'
ITEMS = ROOT / 'assets/item-icons.png'
REPORT = Path(__file__).resolve().parent / 'p75-t724-report.json'
CELL = 96
FILL = 85  # чинні предмети — 88 (convert_items_t436.py): трохи менші заради ваги
COLORS = 96
LIMIT = 60 * 1024  # обидва аркуші разом — гейт ваги e2e/item-pics.scenario.ts
# Серпанок світіння навколо предмета (частка альфи, що стає прозорою) — без нього павутина й кристал чіткі на 20 px
HAZE = {'web': 0.45, 'blink': 0.35}
# виріб → (сирець, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу)
LOOT = {
    'venom': ('venom.png', 0),
    'fuse': ('icons-a.png', 0),
    'web': ('icons-a.png', 1),
    'cloak': ('icons-a.png', 2),
    'rune': ('icons-a.png', 3),
    'blink': ('icons-b.png', 0),
}


def unmix(path):
    # Світіння, дим і скло напівпрозорі: альфа — частка «не тла» з надлишку зеленого, колір — розмішаний назад з тла
    # (як unmix у convert_p39_t395.py). Пурпуровий хромакей — у негативі: тло стає зеленим, матування те саме.
    rgb = np.asarray(Image.open(path).convert('RGB')).astype(np.float32).copy()
    h, w = rgb.shape[:2]
    bg = np.median(rgb[h // 2 - 20 : h // 2 + 20, :40].reshape(-1, 3), axis=0)
    negative = bg[1] < 128
    rgb[: int(h * 0.07), int(w * 0.79) :] = bg  # кнопки «Змінити» і «⋯»
    c = int(h * 0.06)
    for ys in (slice(0, c), slice(h - c, h)):
        for xs in (slice(0, c), slice(w - c, w)):
            rgb[ys, xs] = bg
    rgb[:4] = rgb[-4:] = bg
    rgb[:, :4] = rgb[:, -4:] = bg
    if negative:
        rgb, bg = 255 - rgb, 255 - bg
    ex = rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2])
    alpha = np.clip(1.0 - (ex - 8.0) / (float(bg[1] - max(bg[0], bg[2])) - 40.0), 0.0, 1.0)
    col = np.clip((rgb - (1.0 - alpha[..., None]) * bg) / np.maximum(alpha, 1e-3)[..., None], 0, 255)
    col[..., 1] = np.minimum(col[..., 1], np.maximum(col[..., 0], col[..., 2]))
    alpha = np.where(alpha < 0.06, 0.0, alpha)
    return np.dstack([col, alpha * 255.0]), negative


def tame(s, item):
    # Напівпрозорі пікселі світіння й диму: розмішаний зелений лишається жовтизною чи бірюзою — зняти до кольору предмета
    r, g, b, a = (s[..., i].astype(np.float32) for i in range(4))
    if item == 'fuse':  # іскра — помаранчева
        cap = np.where(a < 235, r * 0.62, 255.0)
    elif item in ('web', 'cloak'):  # лілове світіння й дим
        cap = np.where(a < 235, np.minimum(r, b), 255.0)
    elif item == 'blink':  # рожеві іскри
        cap = np.where(a < 235, np.minimum(r, b) * 0.7, 255.0)
    else:
        return
    s[..., 1] = np.minimum(g, cap).astype(np.uint8)
    if item == 'cloak':  # темна тканина на темній плитці губилась на 20 px
        s[..., :3] = (255.0 * (s[..., :3] / 255.0) ** 0.8).astype(np.uint8)


def icon(item):
    name, quad = LOOT[item]
    img, negative = unmix(SRC / name)
    if item in HAZE:
        a = img[..., 3] / 255.0
        img[..., 3] = 255.0 * np.clip((a - HAZE[item]) / (0.9 - HAZE[item]), 0.0, 1.0)
    h, w = img.shape[0] // 2, img.shape[1] // 2
    q = img[(quad // 2) * h : (quad // 2 + 1) * h, (quad % 2) * w : (quad % 2 + 1) * w].copy()
    fig = split_figures(q, parts=1, grow=12)[0]
    s = resize(fig, min(FILL / fig.shape[0], FILL / fig.shape[1]))
    if negative:
        s[..., :3] = 255 - s[..., :3]
    tame(s, item)
    cell = np.zeros((CELL, CELL, 4), np.uint8)
    y, x = (CELL - s.shape[0]) // 2, (CELL - s.shape[1]) // 2
    cell[y : y + s.shape[0], x : x + s.shape[1]] = s
    cell[cell[..., 3] < 16] = 0
    return cell, [int(s.shape[1]), int(s.shape[0])]


def palette(img):
    # Спільна палітра шести клітинок: k-середніх у премножених RGBA (сталий старт — той самий результат), без розсіювання
    a = img[..., 3:].astype(np.float64)
    pre = np.dstack([img[..., :3] * (a / 255.0), a])
    solid = img[..., 3] > 0
    px = pre[solid]
    start = px[np.random.default_rng(1).choice(len(px), COLORS, replace=False)]
    centers, label = kmeans2(px, start, iter=40, minit='matrix')
    alpha = np.clip(centers[:, 3:].round(), 1, 255)
    rgb = np.clip(centers[:, :3] / alpha * 255.0, 0, 255).round()
    out = np.zeros(img.shape, np.uint8)
    out[solid] = np.hstack([rgb, alpha])[label].astype(np.uint8)
    return out


def main():
    cells = {item: icon(item) for item in LOOT}
    sheet = palette(np.hstack([c for c, _ in cells.values()]))
    Image.fromarray(sheet).save(OUT, 'WEBP', lossless=True, quality=100, method=6)
    before = np.asarray(Image.open(ITEMS).convert('RGBA'))
    ITEMS.write_bytes(zopfli.png.optimize(ITEMS.read_bytes()))
    if not np.array_equal(np.asarray(Image.open(ITEMS).convert('RGBA')), before):
        raise SystemExit('пікселі item-icons змінились')
    size = {'loot-icons.webp': OUT.stat().st_size, 'item-icons.png': ITEMS.stat().st_size}
    report = {i: {'source': LOOT[i][0], 'quadrant': LOOT[i][1], 'size': wh} for i, (_, wh) in cells.items()} | {'bytes': size}
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))
    if sum(size.values()) > LIMIT:
        raise SystemExit(f'{sum(size.values())} байтів — понад гейт {LIMIT}')


if __name__ == '__main__':
    main()
