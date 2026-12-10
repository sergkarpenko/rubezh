"""п42.5 (Т.421, ADR-0281): кадри вогнів нічного міста з правок Gemini картини geo-map.webp.

Сирець — правка Gemini «та сама мапа, вогні ввімкнено» (16:9, інший розмір і можливий зсув у кілька
пікселів). Конвертер:
1. вирівнює сирець по assets/geo-map.webp: перебір масштабу (±4 %) і фазова кореляція зсуву
   за картами контурів (градієнт яскравості) — Gemini перемальовує дрібниці, але вулиці й квартали
   лишаються на місцях;
2. бере лише світло: max(0, сирець − картина) за яскравістю й теплотою, з порогом шуму JPEG і
   розмиттям 1 px (без «ореолу» від неточностей перемальовки);
3. пише кадр світла на чорному 1120 × 630 (webp) — гра накладає його «lighter», тож чорне нічого не
   додає; і звіт (зсув, масштаб, кореляція, частка світлих пікселів, вага).

Запуск: python3 scripts/assets/convert_geo_lights_t421.py <сирець> <вихід.webp> [поріг 18] [підсилення 1,3]
Кадри Т.421: geo-lights-1 — сирець «усе місто» (1,3), geo-lights-2 і -3 — «Шпилі» й «промзона» (1,8).
"""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

BASE = 'assets/geo-map.webp'
W, H = 1120, 630


def gray(im):
    return np.asarray(im.convert('L'), dtype=np.float32)


def edges(a):
    gx = np.zeros_like(a)
    gy = np.zeros_like(a)
    gx[:, 1:-1] = a[:, 2:] - a[:, :-2]
    gy[1:-1, :] = a[2:, :] - a[:-2, :]
    e = np.hypot(gx, gy)
    return (e - e.mean()) / (e.std() + 1e-6)


def phase_corr(a, b):
    """Зсув (dy, dx), на який треба зсунути b, щоб він ліг на a; і пікова сила."""
    fa = np.fft.fft2(a)
    fb = np.fft.fft2(b)
    r = fa * np.conj(fb)
    r /= np.abs(r) + 1e-9
    c = np.fft.ifft2(r).real
    iy, ix = np.unravel_index(np.argmax(c), c.shape)
    dy = iy if iy <= c.shape[0] // 2 else iy - c.shape[0]
    dx = ix if ix <= c.shape[1] // 2 else ix - c.shape[1]
    return dy, dx, float(c.max())


def place(src, scale, dx, dy):
    """Сирець, масштабований на scale (від «вписаного» 1120 × 630) і зсунутий на (dx, dy), у кадрі W × H."""
    sw, sh = src.size
    fit = W / sw
    tw, th = round(sw * fit * scale), round(sh * fit * scale)
    im = src.resize((tw, th), Image.LANCZOS)
    out = Image.new('RGB', (W, H))
    ox = round((W - tw) / 2 + dx)
    oy = round((H - th) / 2 + dy)
    out.paste(im, (ox, oy))
    return out


def align(src, base):
    eb = edges(gray(base))
    best = None
    for scale in np.arange(0.96, 1.0401, 0.004):
        cand = place(src, scale, 0, 0)
        dy, dx, peak = phase_corr(eb, edges(gray(cand)))
        if best is None or peak > best[0]:
            best = (peak, float(scale), dx, dy)
    peak, scale, dx, dy = best
    aligned = place(src, scale, dx, dy)
    a = edges(gray(base))
    b = edges(gray(aligned))
    corr = float((a * b).mean())
    return aligned, {'scale': round(scale, 4), 'dx': int(dx), 'dy': int(dy), 'peak': round(peak, 4), 'edgeCorr': round(corr, 4)}


def lights(aligned, base, thr, gain):
    a = np.asarray(aligned, dtype=np.float32)
    b = np.asarray(base, dtype=np.float32)
    la = a.mean(axis=2)
    lb = b.mean(axis=2)
    d = la - lb
    # вогонь — точка, що стала світлішою на thr і сама світла (≥ 70): перемальовані контури (сірі зсуви
    # ліній) дають менший приріст і темніші пікселі; дороги — теплий приріст (R − B) уздовж ліній
    win = np.clip((d - thr) / 30.0, 0, 1) * np.clip((la - 70) / 30.0, 0, 1)
    warm = (a[..., 0] - a[..., 2]) - (b[..., 0] - b[..., 2])
    road = np.clip((warm - 6) / 20.0, 0, 1) * np.clip(d / 12.0, 0, 1) * 0.6
    mask = np.maximum(win, road)
    light = np.clip(a - b * 0.6, 0, None) * mask[..., None]
    out = Image.fromarray(np.clip(light * gain, 0, 255).astype(np.uint8))
    out = out.filter(ImageFilter.GaussianBlur(0.5))
    frac = float((mask > 0.25).mean())
    return out, frac


def main():
    src = Image.open(sys.argv[1]).convert('RGB')
    dst = sys.argv[2]
    thr = float(sys.argv[3]) if len(sys.argv) > 3 else 18.0
    gain = float(sys.argv[4]) if len(sys.argv) > 4 else 1.3
    base = Image.open(BASE).convert('RGB')
    aligned, rep = align(src, base)
    out, frac = lights(aligned, base, thr, gain)
    out.save(dst, 'WEBP', quality=82, method=6)
    if dst.startswith('proto/'):
        aligned.save(dst.replace('.webp', '-aligned.png'))

    rep.update({'src': sys.argv[1].split('/')[-1], 'threshold': thr, 'gain': gain, 'lightFraction': round(frac, 4), 'bytes': os.path.getsize(dst)})
    print(json.dumps(rep, ensure_ascii=False))


if __name__ == '__main__':
    main()
