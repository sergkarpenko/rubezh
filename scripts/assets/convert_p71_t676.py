#!/usr/bin/env python3
"""п71.3 (Т.676, ADR-0335 п. 8 і прохання власника 22.12.2026): картинки Фази 71 з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/t676/, поза git; промпти — docs/design/style-references.md, «Т.676»):
  career-1.jpg … career-3.jpg — значки вікна підвищення, 2 × 2 на хромакеї #00FF00 (порядок чвертей — CAREER);
  npc.jpg — чотири бюсти в ряд на хромакеї: двоє цивільних, техномант і запасний (не береться);
  defeat.jpg — сцена поразки 16:9.
Результат:
  assets/career-icons.png  — 1408 × 128 (палітра з альфою), перші 11 клітинок 128 × 128 з 14 у порядку
                             CAREER_PIC_IDS (src/ui/career-pic.ts); клітинки 12–14 (п73.4) цей запуск стирає —
                             після нього обов'язково convert_p73_t695.py;
  assets/npc-portraits.png — 288 × 96 (RGB на тлі аватара), клітинки c1, c2, tech у порядку NPC_PORTRAIT_IDS (src/ui/squad-strip.ts);
  assets/scenes/defeat.webp — 688 × 384, якість 80; scripts/assets/p71-t676-report.json — розміри.
Запуск з кореня репозиторію (потрібен scipy): python3 scripts/assets/convert_p71_t676.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_portraits_t222 import CELL as BUST, GREEN_MAX, crop_bust, cuts_of, flatten  # noqa: E402
from convert_scenes_t359 import H, W, trim_dark  # noqa: E402
from convert_units_t133 import matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src/t676'
REPORT = Path(__file__).resolve().parent / 'p71-t676-report.json'
CELL = 128
FILL = 120
# id → (аркуш, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу); порядок = CAREER_PIC_IDS
CAREER = {
    'assault': (1, 0),
    'sniper': (1, 1),
    'medic': (1, 2),
    'breakthrough': (1, 3),
    'plating': (2, 0),
    'hunter': (2, 1),
    'sentinel': (2, 2),
    'surgeon': (2, 3),
    'rescuer': (3, 0),
    'hardened': (3, 1),
    'tactician': (3, 2),
}
NPC = ('c1', 'c2', 'tech')


def career():
    sheets = {i: matte(SRC / f'career-{i}.jpg') for i in (1, 2, 3)}
    atlas = np.zeros((CELL, CELL * len(CAREER), 4), np.uint8)
    report = {}
    for k, (cid, (sheet, q)) in enumerate(CAREER.items()):
        img = sheets[sheet]
        h, w = img.shape[0] // 2, img.shape[1] // 2
        quad = img[(q // 2) * h : (q // 2 + 1) * h, (q % 2) * w : (q % 2 + 1) * w].copy()
        fig = split_figures(quad, parts=1, grow=12)[0]
        s = resize(fig, min(FILL / fig.shape[0], FILL / fig.shape[1]))
        y = (CELL - s.shape[0]) // 2
        x = k * CELL + (CELL - s.shape[1]) // 2
        atlas[y : y + s.shape[0], x : x + s.shape[1]] = s
        report[cid] = {'sheet': sheet, 'quadrant': q, 'size': [int(s.shape[1]), int(s.shape[0])]}
    atlas[atlas[..., 3] == 0] = 0
    img = Image.fromarray(atlas, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    img.save(ROOT / 'assets/career-icons.png', optimize=True)
    return report


def npc():
    img = matte(SRC / 'npc.jpg')
    cuts = cuts_of(img[..., 3] > 128)
    atlas = np.zeros((BUST, BUST * len(NPC), 3), np.uint8)
    report = {}
    for i, nid in enumerate(NPC):
        bust, info = crop_bust(img[:, cuts[i] : cuts[i + 1]])
        sp = resize(bust, BUST / bust.shape[0])[:BUST, :BUST]
        g = sp[..., 1].astype(int) - np.maximum(sp[..., 0], sp[..., 2]).astype(int)
        green = int(g[sp[..., 3] > 0].max())
        if green > GREEN_MAX:
            raise SystemExit(f'npc.jpg, бюст {nid}: зелений відблиск {green} > {GREEN_MAX}')
        atlas[:, i * BUST : (i + 1) * BUST] = flatten(sp)
        report[nid] = {'split': cuts[i : i + 2], **info, 'greenMax': green}
    Image.fromarray(atlas, 'RGB').save(ROOT / 'assets/npc-portraits.png', optimize=True)
    return report


def defeat():
    img = Image.open(SRC / 'defeat.jpg').convert('RGB')
    lum = np.asarray(img.convert('L')).astype(np.float32)
    x0, y0, x1, y1 = trim_dark(lum, (0, 0, img.width, img.height))
    w, h = x1 - x0, y1 - y0
    cw, ch = min(w, round(h * W / H)), min(h, round(w * H / W))
    x, y = x0 + (w - cw) // 2, y0 + (h - ch) // 2
    img.crop((x, y, x + cw, y + ch)).resize((W, H), Image.LANCZOS).save(ROOT / 'assets/scenes/defeat.webp', quality=80, method=6)
    return {'source': [img.width, img.height], 'crop': [x, y, x + cw, y + ch]}


def main():
    report = {'career': career(), 'npc': npc(), 'defeat': defeat()}
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
