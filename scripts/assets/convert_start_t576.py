#!/usr/bin/env python3
"""Т.576 (ADR-0310): нова підкладка стартового екрана, напис за мовою і значок встановленої гри — з сирців Gemini.

Сирці — у теці (перший аргумент; типово assets-src/), як у Т.221:
  t576-bg.jpg   — «світловий бар'єр через затоку» 16 : 9 (1344 × 756), без рун і літер;
  t576-logo.jpg — квадрат 1024 × 1024 на чорному: угорі «РУБІЖ», унизу «RUBIZH» (стиль «сталь і неон»);
  t576-icon.jpg — щит із лінією енергії на темно-синьому, квадрат на весь кадр (1024 × 1024).
Результат (ті самі імена й геометрія, що досі, ADR-0072, ADR-0116, ADR-0177, ADR-0303):
  assets/start-bg.webp    — 1376 × 768, WebP q82;
  assets/logo.webp        — «РУБІЖ» (українська), 1024 × 768 RGBA, обробка логотипа Т.221;
  assets/logo-latin.webp  — «RUBIZH» (англійська й німецька), так само;
  public/icons/icon-{180,192,512}.png — щит на весь значок (кути заокруглює система);
  public/icons/icon-512-maskable.png  — сирець 86 % сторони, м'яке коло ≈ 79 % (щит ≈ 69 % сторони — у безпечній зоні 80 %),
                                        поле — колір кутів сирця.
Потрібні PIL і numpy (обробка логотипа — функції convert_start_t221.py: модуль імпортується з порожнім argv,
його SRC / OUT підставляються, сирець половини пишеться як t221-logo.jpg у тимчасову теку).
Запуск з кореня репозиторію:
  python3 scripts/assets/convert_start_t576.py [тека сирців]
"""

import io
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'

# обробку логотипа (рамка літер, альфа за яскравістю, рампа краю) бере з Т.221 — один алгоритм для обох написів
sys.argv = sys.argv[:1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import convert_start_t221 as t221  # noqa: E402

SPLIT = 500  # межа між словами на сирці логотипа: тріщина верхнього слова сходить до ≈ 460, нижнього — від ≈ 540


def convert_bg() -> None:
    img = Image.open(SRC / 't576-bg.jpg').convert('RGB')
    assert abs(img.size[0] / img.size[1] - 16 / 9) < 0.02, img.size
    img.resize(t221.BG_SIZE, Image.LANCZOS).save(ROOT / 'assets/start-bg.webp', 'WEBP', quality=82, method=6)


def convert_logos(tmp: Path) -> dict:
    img = Image.open(SRC / 't576-logo.jpg').convert('RGB')
    w, h = img.size
    halves = {'logo.webp': img.crop((0, 0, w, SPLIT)), 'logo-latin.webp': img.crop((0, SPLIT, w, h))}
    report = {}
    t221.OUT = tmp
    for name, half in halves.items():
        # t221.convert_logo читає SRC/t221-logo.jpg і пише OUT/logo.webp — підставляє половину сирця
        tmp_src = tmp / 'src'
        tmp_src.mkdir(parents=True, exist_ok=True)
        half.save(tmp_src / 't221-logo.jpg', quality=97)
        t221.SRC = tmp_src
        report[name] = t221.convert_logo()
        (tmp / 'logo.webp').replace(ROOT / 'assets' / name)
    return report


def icon_square() -> Image.Image:
    im = Image.open(SRC / 't576-icon.jpg').convert('RGB')
    s = min(im.size)
    return im.crop((0, 0, s, s))


def corner_color(im: Image.Image) -> tuple[int, int, int]:
    s = im.size[0]
    k = max(4, s // 32)
    px = [im.getpixel((x, y)) for x in (k, s - k - 1) for y in (k, s - k - 1)]
    return tuple(sorted(p[c] for p in px)[1] for c in range(3))


def maskable(sq: Image.Image, size: int) -> Image.Image:
    # сирець — 86 % сторони, коло маски ≈ 79 %, щит (≈ 80 % сирця) ≈ 69 % — у безпечному колі 80 %; поле — колір кутів сирця
    bg = corner_color(sq)
    inner = round(size * 0.86)
    art = sq.resize((inner, inner), Image.LANCZOS)
    mask = Image.new('L', (inner, inner), 0)
    pad = round(inner * 0.04)
    ImageDraw.Draw(mask).ellipse((pad, pad, inner - pad, inner - pad), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(inner * 0.05))
    out = Image.new('RGB', (size, size), bg)
    off = (size - inner) // 2
    out.paste(art, (off, off), mask)
    return out


def convert_icons() -> None:
    sq = icon_square()
    files = {f'icon-{s}.png': sq.resize((s, s), Image.LANCZOS) for s in (180, 192, 512)}
    files['icon-512-maskable.png'] = maskable(sq, 512)
    for name, im in files.items():
        buf = io.BytesIO()
        im.save(buf, 'PNG', optimize=True)
        (ROOT / 'public/icons' / name).write_bytes(buf.getvalue())
        print(f'public/icons/{name} {im.size[0]}×{im.size[1]} {len(buf.getvalue()) // 1024} КБ')


def main() -> None:
    import json
    import tempfile

    convert_bg()
    with tempfile.TemporaryDirectory() as d:
        report = convert_logos(Path(d))
    convert_icons()
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
