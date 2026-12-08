"""п38.3 (ADR-0275, рішення 3): значок вузла геосцени в акценті теми «Світанок» і «Латунь і пара».

Значок вузла — клітинка 3 аркуша assets/geo-icons.png (GEO_ICON_ORDER, src/core/render-core.ts): мальована вежа з
ціановим кільцем біля підніжжя. Ціанові пікселі (OKLCH: відтінок 150–260°, хрома ≥ 0,04) перераховує функція
themed генератора тем п28.4 (scripts/assets/theme_palette_t283.py, родина cy) — так само, як рамку вибору, радар і
сенсор палітри канви п31.2; альфа й решта пікселів (сірий метал, тінь) — як є. Аркуш неону не змінюється.

Запуск із кореня клону (python3 з PIL):
  python3 scripts/assets/theme_node_icon_t387.py          # записати assets/geo-node-{dawn,brass}.png (96 × 96)
  python3 scripts/assets/theme_node_icon_t387.py check    # код 1, якщо файли не збігаються з генератором
"""

import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import theme_palette_t283 as tp  # noqa: E402

SHEET = 'assets/geo-icons.png'
CELL = 96
NODE_COL = 3  # GEO_ICON_ORDER: scout, harvester, interceptor, node, hangar, gate
HUE = (150.0, 260.0)
MIN_CHROMA = 0.04


def node_cell():
    return Image.open(SHEET).convert('RGBA').crop((NODE_COL * CELL, 0, NODE_COL * CELL + CELL, CELL))


def recolor(img, theme):
    out = img.copy()
    px = out.load()
    memo = {}
    for y in range(CELL):
        for x in range(CELL):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            rgb = (r, g, b)
            if rgb not in memo:
                _, c, h = tp.to_oklch(rgb)
                memo[rgb] = tp.themed(rgb, 'cy', tp.THEMES[theme]) if c >= MIN_CHROMA and HUE[0] <= h <= HUE[1] else rgb
            px[x, y] = memo[rgb] + (a,)
    return out


def main():
    check = sys.argv[1:] == ['check']
    cell = node_cell()
    bad = 0
    for theme in ('dawn', 'brass'):
        path = 'assets/geo-node-%s.png' % theme
        img = recolor(cell, theme)
        if check:
            same = os.path.exists(path) and Image.open(path).convert('RGBA').tobytes() == img.tobytes()
            print(path, 'збігається' if same else 'НЕ збігається')
            bad += 0 if same else 1
        else:
            img.save(path, optimize=True)
            print(path, os.path.getsize(path), 'Б')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
