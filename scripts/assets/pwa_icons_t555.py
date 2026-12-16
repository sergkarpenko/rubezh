"""п56.6 (Т.555; ADR-0303 п. 7): значки встановленої гри — розлом зі стартового екрана (варіант Б макета t550/icons.jpg).

Квадрат навколо розлому з assets/start-bg.webp (1376 × 768, центр розлому ≈ (686, 232)), без Gemini:
- icon-180.png (apple-touch-icon), icon-192.png, icon-512.png — квадрат розлому на весь значок; кути заокруглює система;
- icon-512-maskable.png — розлом у безпечному колі маски (80 % діаметра), краї плавно сходять у темне тло старту #060a14
  (--bg теми «Неон», src/styles/theme.css) — без різкого краю, яку б форму не обрала система.

Запуск із кореня клону (python3 з PIL):
  python3 scripts/assets/pwa_icons_t555.py          # записати public/icons/*.png
  python3 scripts/assets/pwa_icons_t555.py check    # код 1, якщо файли не збігаються з генератором
"""

import io
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

SRC = 'assets/start-bg.webp'
OUT = 'public/icons'
CX, CY = 686, 232  # центр розлому на тлі старту
SIDE = 440  # сторона квадрата: розлом з рунами й хмарами довкола, верх — у межах малюнка (232 − 220 = 12 ≥ 0)
BG = (6, 10, 20)  # #060a14


def square():
    im = Image.open(SRC).convert('RGB')
    h = SIDE // 2
    return im.crop((CX - h, CY - h, CX + h, CY + h))


def maskable(size):
    # розлом займає 84 % значка; маска — коло з м'яким краєм, за ним — тло старту
    inner = round(size * 0.84)
    art = square().resize((inner, inner), Image.LANCZOS)
    mask = Image.new('L', (inner, inner), 0)
    pad = round(inner * 0.06)
    ImageDraw.Draw(mask).ellipse((pad, pad, inner - pad, inner - pad), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(inner * 0.04))
    out = Image.new('RGB', (size, size), BG)
    off = (size - inner) // 2
    out.paste(art, (off, off), mask)
    return out


def build():
    sq = square()
    files = {f'icon-{s}.png': sq.resize((s, s), Image.LANCZOS) for s in (180, 192, 512)}
    files['icon-512-maskable.png'] = maskable(512)
    return files


def main():
    check = sys.argv[1:] == ['check']
    bad = 0
    for name, im in build().items():
        path = f'{OUT}/{name}'
        if check:
            try:
                old = Image.open(path).convert('RGB')
            except FileNotFoundError:
                print(f'немає {path}')
                bad += 1
                continue
            if old.size != im.size or ImageChops.difference(old, im).getbbox() is not None:
                print(f'не збігається {path}')
                bad += 1
        else:
            buf = io.BytesIO()
            im.save(buf, 'PNG')
            with open(path, 'wb') as f:
                f.write(buf.getvalue())
            print(f'{path} {im.size[0]}×{im.size[1]} {len(buf.getvalue()) // 1024} КБ')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
