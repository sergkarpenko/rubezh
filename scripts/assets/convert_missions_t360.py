#!/usr/bin/env python3
"""п35.3 (Т.360, ADR-0268 п. 3): сцени 13 типів місій для смуги брифінгу з чотирьох аркушів Gemini 2 × 2.

Сирці — у теці (аргумент; типово assets-src/, поза git): missions-1.jpg … missions-4.jpg, чотири панелі 16:9 сіткою
2 × 2 (порядок — SHEETS: зліва вгорі, справа вгорі, зліва внизу, справа внизу; None — запасна панель, не береться).
Поділ, зрізання темних країв і обрізка до 16:9 — як у convert_scenes_t359.py (ті самі функції).
Тон світла: середня яскравість кожної сцени — не вища за середню 22 сцен віх (assets/scenes/*.webp) × BRIGHT_TOL;
світліша — затемнюється гамою, щоб смуга не вибивалась із сцен віх (у п35.2 фінальний аркуш вийшов світлішим).
Результат:
  assets/missions/<id>.webp — 688 × 384, якість 80 (id — MISSION_SCENE_IDS у src/ui/loadout.ts);
  scripts/assets/missions-t360-report.json — лінії поділу, рамки панелей, яскравість до й після.
Запуск з кореня репозиторію: python3 scripts/assets/convert_missions_t360.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_scenes_t359 import W, H, cover, split_line, trim_dark  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
OUT = ROOT / 'assets/missions'
REF = ROOT / 'assets/scenes'
REPORT = Path(__file__).resolve().parent / 'missions-t360-report.json'
BRIGHT_TOL = 1.05
LUMA = np.array([0.299, 0.587, 0.114], dtype=np.float32)  # ваги PIL 'L'

SHEETS = {
    'missions-1.jpg': ['probe-scout', 'probe-harvester', 'inc-rescue', 'inc-escort'],
    'missions-2.jpg': ['inc-anchor', 'inc-defense', 'inc-nest', 'inc-sabotage'],
    'missions-3.jpg': ['gate', 'seal', 'heart', None],
    'missions-4.jpg': ['sortie', 'finale', None, None],
}


def mean_lum(img):
    return float(np.asarray(img.convert('L'), dtype=np.float32).mean())


def darken_to(img, target):
    """Гама > 1, підібрана бінарним пошуком, — середня яскравість не вища за target."""
    if mean_lum(img) <= target:
        return img, 1.0
    a = np.asarray(img, dtype=np.float32) / 255.0
    lo, hi = 1.0, 3.0
    for _ in range(20):
        g = (lo + hi) / 2
        if (np.power(a, g) * LUMA).sum(axis=2).mean() * 255 > target:  # L тими самими вагами, що PIL 'L' (аудит PR #710)
            lo = g
        else:
            hi = g
    out = Image.fromarray(np.clip(np.power(a, hi) * 255 + 0.5, 0, 255).astype(np.uint8))
    return out, round(hi, 3)


def main():
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted(REF.glob('*.webp'))]
    target = float(np.mean(ref)) * BRIGHT_TOL
    OUT.mkdir(parents=True, exist_ok=True)
    report = {'reference_mean': round(float(np.mean(ref)), 2), 'target': round(target, 2), 'sheets': {}}
    for name, ids in SHEETS.items():
        img = Image.open(SRC / name).convert('RGB')
        lum = np.asarray(img.convert('L'), dtype=np.float32)
        sx, sy = split_line(lum, 0), split_line(lum, 1)
        iw, ih = img.size
        quads = [(0, 0, sx, sy), (sx, 0, iw, sy), (0, sy, sx, ih), (sx, sy, iw, ih)]
        sheet = {'size': [iw, ih], 'split': [sx, sy], 'panels': {}}
        for scene, q in zip(ids, quads):
            if scene is None:
                continue
            out, crop = cover(img, trim_dark(lum, q))
            before = mean_lum(out)
            out, gamma = darken_to(out, target)
            out.save(OUT / (scene + '.webp'), 'WEBP', quality=80, method=6)
            sheet['panels'][scene] = {'crop': list(crop), 'lum': round(before, 1), 'gamma': gamma, 'lum_out': round(mean_lum(out), 1)}
        report['sheets'][name] = sheet
    # рядок на аркуш — звіт не роздуває підрахунок розміру PR (pr-size.sh)
    lines = ['  ' + json.dumps(k, ensure_ascii=False) + ': ' + json.dumps(v, ensure_ascii=False) for k, v in report['sheets'].items()]
    head = '{"reference_mean": %s, "target": %s, "sheets": {\n' % (report['reference_mean'], report['target'])
    REPORT.write_text(head + ',\n'.join(lines) + '\n}}\n')
    print('сцен:', sum(len(s['panels']) for s in report['sheets'].values()), '· ціль яскравості', round(target, 1))


if __name__ == '__main__':
    main()
