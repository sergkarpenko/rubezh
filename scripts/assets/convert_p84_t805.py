#!/usr/bin/env python3
"""п84.5 (Т.805, ADR-0371 п. 38): сцена брифінгу «Засліну» з Gemini.

Сирець — у теці (аргумент; типово assets-src/, поза git):
  cordon-scene.jpg — одна сцена 16:9 (1344 × 756): площа під нічним дощем, загін кільцем довкола латунного генератора,
                ліворуч справжній розрив з демонами й три міни, праворуч блідий хибний — на нього світить «Жайвір»
                (промпт — docs/design/style-references.md, «Т.805»).
Результат: assets/missions/inc-cordon.webp — 688 × 384 (обрізка — convert_scenes_t359.py; яскравість не вища за середню
сцен віх × 1,05 — darken_to з convert_missions_t360.py); звіт scripts/assets/p84-t805-report.json.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p84_t805.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_missions_t360 import darken_to, mean_lum  # noqa: E402
from convert_scenes_t359 import cover, trim_dark  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
REPORT = Path(__file__).resolve().parent / 'p84-t805-report.json'


def main():
    # еталон яскравості — як у convert_p40_t403.py: середня сцен assets/scenes (нові сцени Т.403 — поза еталоном)
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted((ROOT / 'assets/scenes').glob('*.webp')) if not p.stem.startswith(('siege', 'last-stand', 'victory-5'))]
    target = float(np.mean(ref)) * 1.05
    img = Image.open(SRC / 'cordon-scene.jpg').convert('RGB')
    lum = np.asarray(img.convert('L'), dtype=np.float32)
    pic, crop = cover(img, trim_dark(lum, (0, 0, *img.size)))
    before = mean_lum(pic)
    pic, gamma = darken_to(pic, target)
    pic.save(ROOT / 'assets/missions/inc-cordon.webp', 'WEBP', quality=80, method=6)
    report = {'target': round(target, 2), 'cordon-scene.jpg': {'size': list(img.size), 'missions/inc-cordon': {'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma}}}
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    print(REPORT.read_text())


if __name__ == '__main__':
    main()
