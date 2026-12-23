"""п39.5 (Т.395; ADR-0275 п. 3 — сенсор турелі в акценті теми): кадр живої турелі Gemini у кожній темі, крім чинної.

Кадр — стовпець 6 аркуша assets/mission-objects.png (MISSION_OBJECT_COL.turret у src/render.ts, convert_p39_t395.py):
ціанові вогні сенсора й корпусу перераховує та сама функція, що значок вузла п38.3 (theme_node_icon_t387.recolor:
OKLCH-відтінок 150–260°, хрома ≥ 0,04 → родина cy генератора тем п28.4); метал, тінь і альфа — як є. Знищена турель
(стовпець 7) вогнів не має — лишається з аркуша. Аркуш неону не змінюється.

Запуск із кореня клону (python3 з PIL):
  python3 scripts/assets/theme_turret_t395.py          # записати assets/turret-<тема>.png (96 × 96)
  python3 scripts/assets/theme_turret_t395.py check    # код 1, якщо файли не збігаються з генератором
"""

import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import theme_node_icon_t387 as node  # noqa: E402

SHEET = 'assets/mission-objects.png'
CELL = node.CELL
TURRET_COL = 6  # = MISSION_OBJECT_COL.turret


def main():
    check = sys.argv[1:] == ['check']
    cell = Image.open(SHEET).convert('RGBA').crop((TURRET_COL * CELL, 0, TURRET_COL * CELL + CELL, CELL))
    bad = 0
    for theme in (*node.tp.THEMES, *node.tp.CURVES):
        path = 'assets/turret-%s.png' % theme
        img = node.recolor(cell, theme)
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
