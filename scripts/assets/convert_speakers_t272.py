#!/usr/bin/env python3
"""п27.3 (Т.272, ADR-0222): портрети семи мовців сюжетних карток з двох аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), 1376 × 768, по чотири бюсти в ряд на хромакеї #00FF00:
  t272-city-a.jpg — Куратор «Рубежу», Головна техномантка, голова Порту, голова Шпилів;
  t272-city-b.jpg — голова Промзони, голова Нетрів, Голос Розриву (маска), Голос Розриву (каптур, запасний).
Результат:
  assets/speakers.png — 1280 × 160, клітинки 160 × 160 у порядку аркушів зліва направо (стовпці 0–7);
                        клітинка непрозора — бюст на темному тлі (люди — #0F1A2E, як аватар «шолом»;
                        Голос Розриву — #1E0F24, як бюсти ворогів);
  scripts/assets/speakers-t272-report.json — межі поділу, рамки кадрування, зелений відблиск.
Поділ і кадр — як convert_portraits_t222.py (ADR-0178); матування й зменшення — convert_units_t133.py (ADR-0122;
потрібен scipy). Перевірка (помилка — код 1): зелений відблиск (g - max(r, b) > GREEN_MAX на пікселях бюста).
Запуск з кореня репозиторію: python3 scripts/assets/convert_speakers_t272.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

from convert_portraits_t222 import crop_bust, cuts_of
from convert_units_t133 import matte, resize

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
OUT = ROOT / 'assets/speakers.png'
REPORT = Path(__file__).resolve().parent / 'speakers-t272-report.json'

CELL = 160
SHEETS = [('t272-city-a.jpg', 0), ('t272-city-b.jpg', 4)]
PER_SHEET = 4
HUMAN_BG = (15, 26, 46)  # #0F1A2E
RIFT_BG = (30, 15, 36)  # #1E0F24
RIFT_FROM = 6  # стовпці 6–7 — Голос Розриву
GREEN_MAX = 8


def flatten(sp, bg):
    a = sp[..., 3:4].astype(np.float32) / 255.0
    rgb = sp[..., :3] * a + np.array(bg, np.float32) * (1 - a)
    return rgb.clip(0, 255).astype(np.uint8)


def main():
    atlas = np.zeros((CELL, CELL * 8, 3), np.uint8)
    report = []
    for name, col0 in SHEETS:
        img = matte(SRC / name)
        cuts = cuts_of(img[..., 3] > 128)
        for i in range(PER_SHEET):
            col = col0 + i
            bust, info = crop_bust(img[:, cuts[i] : cuts[i + 1]])
            sp = resize(bust, CELL / bust.shape[0])[:CELL, :CELL]
            g = sp[..., 1].astype(int) - np.maximum(sp[..., 0], sp[..., 2]).astype(int)
            green = int(g[sp[..., 3] > 0].max())
            if green > GREEN_MAX:
                raise SystemExit(f'{name} бюст {i + 1}: зелений відблиск {green} > {GREEN_MAX}')
            bg = RIFT_BG if col >= RIFT_FROM else HUMAN_BG
            atlas[:, col * CELL : (col + 1) * CELL] = flatten(sp, bg)
            report.append({'sheet': name, 'col': col, 'split': cuts[i : i + 2], **info, 'greenMax': green})
    Image.fromarray(atlas, 'RGB').save(OUT, optimize=True)
    REPORT.write_text('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in report) + '\n]\n')  # рядок на бюст
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
