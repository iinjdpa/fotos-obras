"""Genera los iconos PNG de la PWA con Pillow.

Uso:
    uv venv
    uv pip install pillow
    .venv\\Scripts\\python tools\\make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "src" / "assets"
OUT.mkdir(parents=True, exist_ok=True)

BG = (13, 17, 20, 255)
ACCENT = (47, 191, 134, 255)
WHITE = (234, 243, 247, 255)
RED = (255, 75, 75, 255)
SS = 4  # supermuestreo para bordes suaves


def render(size: int, pad: float) -> Image.Image:
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.19), fill=BG)

    def at(value: float) -> int:
        return int(S * (pad + value * (1 - 2 * pad)))

    stroke = max(2, int(S * 0.042 * (1 - 2 * pad)))

    x0, x1 = at(0.18), at(0.82)
    y0, y1 = at(0.30), at(0.78)
    draw.rounded_rectangle((x0, y0, x1, y1), radius=int(S * 0.08 * (1 - 2 * pad)), outline=WHITE, width=stroke)

    hx0, hx1 = at(0.34), at(0.50)
    hy0, hy1 = at(0.235), at(0.32)
    draw.rounded_rectangle((hx0, hy0, hx1, hy1), radius=max(2, int(S * 0.02)), fill=WHITE)

    cx, cy = at(0.50), at(0.55)
    r = int(S * 0.15 * (1 - 2 * pad))
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=WHITE, width=stroke)
    r2 = int(S * 0.075 * (1 - 2 * pad))
    draw.ellipse((cx - r2, cy - r2, cx + r2, cy + r2), fill=ACCENT)

    rx, ry = at(0.72), at(0.375)
    rr = int(S * 0.03 * (1 - 2 * pad))
    draw.ellipse((rx - rr, ry - rr, rx + rr, ry + rr), fill=RED)

    return img.resize((size, size), Image.LANCZOS)


TARGETS = [
    (512, 0.06, "icon-512.png"),
    (192, 0.06, "icon-192.png"),
    (512, 0.16, "icon-maskable-512.png"),
    (180, 0.06, "apple-touch-icon.png"),
]

for size, pad, name in TARGETS:
    path = OUT / name
    render(size, pad).save(path)
    print(f"escrito {path}")
