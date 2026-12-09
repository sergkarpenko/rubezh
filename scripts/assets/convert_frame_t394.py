"""п39.4 (ADR-0276 п. 4): тонка рамка панелей з кадру Gemini на хромакеї → assets/panel-frame.webp.

Джерело — Gemini_Generated_Image_*.jpeg (1344 × 756, рамка на чистому #00FF00 всередині й назовні).
Альфа — з «надлишку зеленого» g − max(r, b): чисте тло ≈ 240…255 → прозоре, ціан і метал (g ≤ max(r, b)) —
непрозорі; сяйво на зеленому — напівпрозоре. Зелений відблиск прибирається (g ≤ max(r, b)). Кадр обрізається
до непрозорих пікселів з полем 2 px. Теми «Світанок» і «Латунь» — далі тим самим скриптом п28.4:
  python3 scripts/assets/theme_palette_t283.py frame
Запуск із кореня клону: python3 scripts/assets/convert_frame_t394.py <кадр.jpeg>
"""

import sys

import numpy as np
from PIL import Image

T0, T1 = 40.0, 200.0  # надлишок зеленого: до T0 — непрозоре, від T1 — прозоре


def convert(src):
    a = np.asarray(Image.open(src).convert('RGB')).astype(np.float64)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    rb = np.maximum(r, b)
    excess = g - rb
    alpha = np.clip(1 - (excess - T0) / (T1 - T0), 0, 1)
    g2 = np.where(excess > 0, rb, g)  # прибрати зелений відблиск
    out = np.dstack([r, g2, b, alpha * 255]).round().clip(0, 255).astype(np.uint8)
    ys, xs = np.nonzero(alpha > 0.05)
    y0, y1 = max(ys.min() - 2, 0), min(ys.max() + 3, a.shape[0])
    x0, x1 = max(xs.min() - 2, 0), min(xs.max() + 3, a.shape[1])
    out = out[y0:y1, x0:x1]
    out[out[..., 3] == 0, :3] = 0
    Image.fromarray(out, 'RGBA').save('assets/panel-frame.webp', 'WEBP', quality=90, method=6)
    print('assets/panel-frame.webp', out.shape[1], 'x', out.shape[0])


if __name__ == '__main__':
    convert(sys.argv[1])
