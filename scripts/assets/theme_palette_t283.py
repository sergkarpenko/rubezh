"""п28.4 (ADR-0231): палітри тем «Світанок» і «Латунь і пара» з чинної «Неон + латунь» і рамка панелей під них.

Джерело — змінні `:root` у src/styles/theme.css (до Т.515 — у <style> index.html; канали «r g b»: accent / cy-* — ціан, action / am-* — бурштин,
bg / nk-* — тло, рамки й текст). Кожна родина повертається в OKLCH на свій відтінок теми, хрома множиться,
світлота лишається (множник світлоти — лише для акцентів, THEMES). Правило контрасту: темні змінні (світлота
OKLCH < 0,5) не світліші за чинні, світлі тла й тексту (nk) — не темніші; світлі акценти (cy, am) — не темніші за
чинні або за яскравість 0,475 (7 : 1 на темному тлі з яскравістю до 0,025 — тло панелей, плашок і бейджів), якщо
в чинній темі вони були яскравіші. Тоді пара «світлий акцент на темному тлі до 0,025» має контраст не нижчий, ніж
у чинній, або не нижчий за 7 : 1; пари «колір і тло одного правила CSS» перевіряє src/ui/theme.test.ts.

Запуск із кореня клону (звичайний python3; режим frame — ще numpy і PIL):
  python3 scripts/assets/theme_palette_t283.py               # переписати блоки тем у src/styles/theme.css
  python3 scripts/assets/theme_palette_t283.py frame         # ще й assets/panel-frame-{dawn,brass}.webp
  python3 scripts/assets/theme_palette_t283.py check         # код 1, якщо блоки тем не збігаються з генератором
  python3 scripts/assets/theme_palette_t283.py verify <rev>  # чинна тема (змінні :root) проти <style> index.html ревізії до п28.4; код 1 — різниця, 2 — без <rev>
"""

import math
import re
import sys

# Т.515 (п53.13): CSS — у src/styles/ за екранами, відступ правил — 0 (у <style> index.html був 6)
INDEX = 'src/styles/theme.css'
BEGIN = '/* п28.4: теми — генерує scripts/assets/theme_palette_t283.py, руками не правити */\n'
END = '/* п28.4: кінець тем */\n'

# центр відтінку OKLCH родини в чинній темі
CENTER = {'cy': 212, 'am': 75, 'nk': 262}
# тема: родина → (цільовий відтінок, множник хроми, множник світлоти)
THEMES = {
    'dawn': {'cy': (305, 1.15, 0.97), 'am': (38, 1.15, 0.97), 'nk': (318, 1.5, 1.0)},
    'brass': {'cy': (88, 0.95, 0.93), 'am': (55, 1.2, 0.93), 'nk': (62, 1.05, 1.0)},
}
FLOOR = 7 * (0.025 + 0.05) - 0.05  # яскравість кольору з контрастом 7 : 1 на темному тлі з яскравістю до 0,025


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def delin(x):
    x = max(0.0, min(1.0, x))
    return 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055


def lum(rgb):
    r, g, b = (lin(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def to_oklch(rgb):
    r, g, b = (lin(v) for v in rgb)
    l_ = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m_ = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s_ = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_, m_, s_ = (math.copysign(abs(v) ** (1 / 3), v) for v in (l_, m_, s_))
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    b2 = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return L, math.hypot(a, b2), math.degrees(math.atan2(b2, a)) % 360


def from_oklch(L, C, h):
    for _ in range(60):  # поза гамутом sRGB — стиснути хрому
        a, b = C * math.cos(math.radians(h)), C * math.sin(math.radians(h))
        l_, m_, s_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, (
            L - 0.0894841775 * a - 1.2914855480 * b
        ) ** 3
        rgb = (
            4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
            -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
            -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
        )
        if all(-1e-4 <= v <= 1 + 1e-4 for v in rgb):
            break
        C *= 0.95
    return tuple(round(delin(v) * 255) for v in rgb)


def family(name):
    return {'accent': 'cy', 'action': 'am', 'bg': 'nk'}.get(name, name[:2])


def themed(rgb, fam, params):
    L, C, h = to_oklch(rgb)
    hue, cf, lf = params[fam]
    h2, C2, L2 = (h - CENTER[fam] + hue) % 360, C * cf, min(0.995, L * lf)
    target = lum(rgb)
    if fam != 'nk' and L >= 0.5:
        target = min(target, FLOOR)
    for _ in range(300):  # правило контрасту — крок світлоти, доки не виконано
        c = from_oklch(L2, C2, h2)
        if L >= 0.5 and lum(c) < target:
            L2 = min(0.999, L2 + 0.004)
        elif L < 0.5 and lum(c) > target:
            L2 -= 0.002
        else:
            return c
    raise SystemExit('правило контрасту не виконано: %s' % (rgb,))


def tokens(html):
    root = html[html.index('\n:root {') : html.index('\n}', html.index('\n:root {'))]
    return [(n, tuple(int(v) for v in rgb.split())) for n, rgb in re.findall(r'(--[a-z0-9-]+): (\d+ \d+ \d+);', root)]


def blocks(toks):
    out = BEGIN
    for theme, params in THEMES.items():
        out += ":root[data-theme='%s'] {\n" % theme
        for n, rgb in toks:
            out += '  %s: %d %d %d;\n' % (n, *themed(rgb, family(n[2:]), params))
        out += '}\n'
    return out + END


def recolor_frame(theme):
    import numpy as np
    from PIL import Image

    p = THEMES[theme]
    a = np.asarray(Image.open('assets/panel-frame.webp').convert('RGBA')).astype(np.float64) / 255
    lin_ = np.where(a[..., :3] <= 0.04045, a[..., :3] / 12.92, ((a[..., :3] + 0.055) / 1.055) ** 2.4)
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
    lab = np.cbrt(lin_ @ M1.T) @ M2.T
    L, C = lab[..., 0], np.hypot(lab[..., 1], lab[..., 2])
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360
    blue = (h >= 150) & (h < 300)  # рамка — ціан і синювато-сірий метал; решта (тінь) — як є
    glow = blue & (C > 0.06)
    h2 = np.where(glow, h - CENTER['cy'] + p['cy'][0], np.where(blue, h - CENTER['nk'] + p['nk'][0], h))
    C2 = np.where(glow, C * p['cy'][1], np.where(blue, C * p['nk'][1], C))
    lab2 = np.stack([L, C2 * np.cos(np.radians(h2)), C2 * np.sin(np.radians(h2))], -1)
    lin2 = ((lab2 @ np.linalg.inv(M2).T) ** 3) @ np.linalg.inv(M1).T
    x = np.clip(lin2, 0, 1)
    srgb = np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)
    out = (np.concatenate([srgb, a[..., 3:]], -1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save('assets/panel-frame-%s.webp' % theme, 'WEBP', quality=90, method=6)


def canon(css):
    """Кольори — одним записом C(r,g,b,a), пробіли прибрано: звірка за значенням, а не за записом."""

    def rgb(m):
        return 'C(%d,%d,%d,%s)' % (*[int(float(x)) for x in m.groups()[:3]], m.group(4) or '1')

    def hx(m):
        h = m.group()[1:]
        h = ''.join(c * 2 for c in h) if len(h) == 3 else h
        return 'C(%d,%d,%d,1)' % tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))

    css = re.sub(r'rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)', rgb, css)
    css = re.sub(r'#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b(?![-\w])', hx, css)
    return re.sub(r'\s+', '', css)


def verify(rev):
    """Чинна тема = <style> index.html ревізії (до п28.4 — origin/main e59421e) з точністю до запису кольору."""
    import difflib
    import subprocess

    old = subprocess.run(['git', 'show', rev + ':index.html'], capture_output=True, text=True, check=True).stdout
    old = old[old.index('<style>') + 7 : old.index('</style>')]
    # увесь CSS гри в порядку каскаду (src/styles/index.css)
    order = re.findall(r"@import '\./([\w-]+\.css)';", open('src/styles/index.css', encoding='utf-8').read())
    html = ''.join(open('src/styles/' + f, encoding='utf-8').read() for f in order)
    toks = dict(tokens(html))
    if BEGIN in html:
        html = html[: html.index(BEGIN)] + html[html.index(END) + len(END) :]
    html = re.sub(r'\n {2}--[a-z0-9-]+: \d+ \d+ \d+;[^\n]*', '', html)
    html = re.sub(
        r'rgb\(var\((--[a-z0-9-]+)\)(?: / ([0-9.]+))?\)',
        lambda m: 'rgba(%d, %d, %d, %s)' % (*toks[m.group(1)], m.group(2) or '1'),
        html,
    )
    a = canon(re.sub(r'/\*.*?\*/', '', old, flags=re.S)).split('}')
    b = canon(re.sub(r'/\*.*?\*/', '', html, flags=re.S)).split('}')
    diff = [l for l in difflib.unified_diff(a, b, lineterm='', n=0) if l[:1] in '+-' and l[:3] not in ('+++', '---')]
    print('\n'.join(diff) if diff else 'чинна тема = ' + rev)
    return diff


def main():
    html = open(INDEX, encoding='utf-8').read()
    if sys.argv[1:2] == ['verify']:
        # Т.287 (271 (а)): розбіжність — код виходу 1, як у `check` (до Т.287 — завжди 0). Ревізія — явно і до п28.4
        # (e59421e): `main` після п28.4 сам має змінні тем, і звірка з ним — шум (аудит PR #609, С1)
        if len(sys.argv) < 3:
            print('використання: verify <rev> — ревізія до п28.4, напр. e59421e', file=sys.stderr)
            sys.exit(2)
        sys.exit(1 if verify(sys.argv[2]) else 0)
    new = blocks(tokens(html))
    if sys.argv[1:2] == ['check']:
        same = BEGIN in html and html[html.index(BEGIN) : html.index(END) + len(END)] == new
        print('блоки тем = генератор' if same else 'блоки тем розходяться з генератором')
        sys.exit(0 if same else 1)
    if BEGIN in html:
        html = html[: html.index(BEGIN)] + new + html[html.index(END) + len(END) :]
    else:  # перший запуск — одразу після блоку :root
        at = html.index('\n}\n', html.index('\n:root {')) + len('\n}\n')
        html = html[:at] + new + html[at:]
    open(INDEX, 'w', encoding='utf-8').write(html)
    if 'frame' in sys.argv[1:]:
        for theme in THEMES:
            recolor_frame(theme)
    print('теми:', ', '.join(THEMES), '— змінних у кожній:', len(tokens(html)))


if __name__ == '__main__':
    main()
