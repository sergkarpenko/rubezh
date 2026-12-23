"""Т.702 (ADR-0344): денні картини з чинних нічних — підлоги чотирьох районів, атлас тайлів районів і мапа міста.

Нових сирців немає: вхід — нічні ассети репозиторію, тож конвертація відтворюється цілком. Рішення власника 23.12.2026 —
«Б · три схеми» (аркуш 1 `day-themes`, рядок Б): денний матеріал району замість світлої плівки, неонові трубки підлоги й вивіски мапи погашено.

1. Підлога: рельєф нічної картини (яскравість відносно розмитого тла) розкладається на тінь — тло — світло денного
   матеріалу району (MATERIAL), далі плями іржі, моху чи пилу; жовта розмітка й латунь лишаються, неон стає
   нейтральним матовим склом. Блоки стиснення webp нічних картин на світлому видно, тож перед розкладом — фільтр, що
   згладжує слабкий перепад і береже контури (`guided`).
2. Атлас тайлів: та сама розкладка 288 × 192 і та сама альфа; тіні підняті, колір насиченіший, вода Порту — світла.
3. Мапа міста: суша — денний бежево-сірий тон із зеленню, вода — за відтінком нічної картини (синє відносно червоного),
   неонові вивіски погашено. Береги збігаються з нічною картиною: світанок — змішування обох.

Запуск: python3 scripts/assets/convert_day_t702.py (з кореня репозиторію; тека виходу — необов'язковий аргумент).
Виходи: district-floor-<район>-day.webp, district-tiles-day.png, geo-map-day.webp.
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'assets'
FLOOR_QUALITY = 80
MAP_QUALITY = 84

# район: тінь, тло, світло матеріалу; колір плям і їхня сила; згладжування блоків webp; сід плям
MATERIAL = {
    'west': ((0.20, 0.21, 0.22), (0.55, 0.54, 0.50), (0.80, 0.78, 0.71), (0.47, 0.33, 0.22), 0.30, 0.006, 11),
    'north': ((0.17, 0.19, 0.23), (0.55, 0.56, 0.55), (0.84, 0.83, 0.78), (0.36, 0.50, 0.33), 0.30, 0.016, 12),
    'east': ((0.20, 0.17, 0.15), (0.60, 0.50, 0.38), (0.84, 0.74, 0.58), (0.38, 0.28, 0.21), 0.35, 0.006, 13),
    'south': ((0.18, 0.16, 0.13), (0.56, 0.44, 0.34), (0.78, 0.67, 0.53), (0.36, 0.47, 0.22), 0.55, 0.008, 14),
}
YELLOW = (0.86, 0.62, 0.16)  # розмітка й латунь
GLASS = (0.62, 0.70, 0.70)  # погашена неонова трубка
WATER = (0.24, 0.46, 0.54)


def rgb(c):
    return np.array(c, np.float32)


def lum(a):
    return a @ rgb((0.2126, 0.7152, 0.0722))


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def to_image(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def filtered(a, f):
    return np.asarray(to_image(a).filter(f), np.float32) / 255


def noise(n, cells, seed):
    """Плавний шум 0..1 з кількох октав (кількість клітинок на сторону)."""
    r = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    for k, c in enumerate(cells):
        im = Image.fromarray((r.random((c, c)) * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        out += np.asarray(im, np.float32) / 255 / 2**k
    out -= out.min()
    return out / out.max()


def box(a, r):
    p = np.pad(a.astype(np.float64), ((r + 1, r), (r + 1, r)), mode='edge').cumsum(0).cumsum(1)
    k = 2 * r + 1
    return (p[k:, k:] - p[:-k, k:] - p[k:, :-k] + p[:-k, :-k]) / k**2


def guided(a, r, eps):
    """Згладжування зі збереженням контурів (guided filter, картина — сама собі провідник)."""
    m = box(a, r)
    v = box(a * a, r) - m * m
    k = v / (v + eps * eps)
    return (box(k, r) * a + box(m * (1 - k), r)).astype(np.float32)


def neon(c):
    mx, mn = c.max(-1), c.min(-1)
    return step(mx - mn, 0.35, 0.6) * step(mx, 0.45, 0.7)


def floor_day(night, district):
    shade, mid, light, spot, spots, eps, seed = MATERIAL[district]
    n = night.shape[0]
    marble = district == 'north'
    # сіре світіння довкола трубок — теж неон: на денній плиті його немає
    glow = neon(night)
    off = np.maximum(glow, filtered(glow, ImageFilter.GaussianBlur(5)))
    level = guided(lum(night), 7, eps)
    level = level * (1 - off) + np.median(level) * off
    level = np.minimum(level, np.percentile(level, 97))
    d = level / (filtered(level, ImageFilter.GaussianBlur(60)) + 0.03)
    lo, md, hi = np.percentile(d, [2, 50, 97])
    t = np.clip(np.where(d < md, 0.5 * (d - lo) / (md - lo), 0.5 + 0.5 * (d - md) / (hi - md)), 0, 1)
    if marble:
        t = 0.47 + (t - 0.5) * 0.72
    grain = np.random.default_rng(seed + 50).normal(0, 1, (n, n)).astype(np.float32)
    t = np.clip(t + grain * 0.018, 0, 1)[..., None]
    out = np.where(
        t < 0.5,
        rgb(shade) + (rgb(mid) - rgb(shade)) * (t * 2) ** 0.62,
        rgb(mid) + (rgb(light) - rgb(mid)) * (t - 0.5) * 1.6,
    )
    out = out * (0.88 + 0.24 * noise(n, [5, 11, 23], seed)[..., None])
    p = step(noise(n, [9, 22, 60, 150], seed + 7), 0.55, 0.72)[..., None] * spots
    out = out * (1 - p) + out * rgb(spot) * 1.75 * p
    warm = (night[..., 0] - night[..., 2]) / (night.max(-1) + 0.08)
    y = step(warm, *((-0.02, 0.16) if marble else (0.12, 0.40)))[..., None]
    out = out * (1 - y) + rgb(YELLOW) * (0.55 + 0.6 * t) * y
    g = (glow * (1 - y[..., 0]))[..., None] * 0.75
    return out * (1 - g) + rgb(GLASS) * g


def tiles_day(night):
    g = np.clip(night**0.72 * rgb((1.14, 1.05, 0.93)), 0, 1)
    c = lum(g)[..., None]
    out = np.clip(c + (g - c) * 1.35, 0, 1) ** 0.88
    out[:48, 192:240] = np.clip(night[:48, 192:240] ** 0.62 * rgb((0.7, 1.25, 1.25)), 0, 1)  # вода Порту
    return out


def map_day(night):
    h, w = night.shape[:2]
    signs = step(night[..., 0] - night[..., 1], 0.10, 0.25) * step(night[..., 2] - night[..., 1], 0.03, 0.12)
    signs = np.maximum(signs, filtered(signs, ImageFilter.MaxFilter(3)))[..., None]
    base = night * (1 - signs) + np.median(lum(night)) * signs
    level = lum(base) + 1e-4
    # крива замість серпанку: медіана суші -> 0,55, чорні контури лишаються темними
    lit = np.clip(level ** (np.log(0.55) / np.log(0.17)), 0, 1)
    lit = lit * step(lit, 0, 0.30) ** 0.35
    hue = 1 + (base / level[..., None] - 1) * 0.56
    land = lit[..., None] * hue * rgb((1.22, 1.0, 0.84))
    c = lum(land)[..., None]
    land = (c + (land - c) * 0.75) * rgb((0.93, 1.0, 0.95))
    n = noise(w, [6, 14, 40], 5)[:h, :, None]
    green = 0.18 * step(n, 0.5, 0.7)
    land = land * (1 - green) + land * rgb((0.45, 0.55, 0.33)) * 1.6 * green
    # вода: синє відносно червоного, а не яскравість — темне море ліворуч і канали одним порогом
    soft = np.stack([filtered(night[..., k], ImageFilter.GaussianBlur(1)) for k in range(3)], -1)
    ratio = (soft[..., 2] - soft[..., 0]) / (soft[..., 2] + 0.01)
    sea = step(ratio, 0.30, 0.50) * step(-lum(soft), -0.16, -0.11)
    sea = filtered(sea, ImageFilter.MedianFilter(5))[..., None]
    water = rgb(WATER) * (0.9 + 0.25 * n) * (1 + 1.6 * np.clip(level - 0.075, 0, 0.12))[..., None]
    return land * (1 - sea) + water * sea


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ASSETS
    load = lambda p: np.asarray(Image.open(ASSETS / p).convert('RGB'), np.float32) / 255  # noqa: E731
    for d in MATERIAL:
        day = floor_day(load(f'district-floor-{d}.webp'), d)
        to_image(day).save(out / f'district-floor-{d}-day.webp', quality=FLOOR_QUALITY, method=6)
        print(d, 'медіана яскравості', round(float(np.median(lum(day))) * 255))
    atlas = Image.open(ASSETS / 'district-tiles.png').convert('RGBA')
    tiles = to_image(tiles_day(np.asarray(atlas, np.float32)[..., :3] / 255))
    tiles.putalpha(atlas.getchannel('A'))
    tiles.save(out / 'district-tiles-day.png', optimize=True)
    to_image(map_day(load('geo-map.webp'))).save(out / 'geo-map-day.webp', quality=MAP_QUALITY, method=6)
    for f in sorted(out.glob('*-day.*')):
        print(f.name, f.stat().st_size)


if __name__ == '__main__':
    main()
