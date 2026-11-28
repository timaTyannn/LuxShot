"""Draws LuxShot's icon: the selection's corner brackets around Lux's four-point spark.

Writes src-tauri/icons/icon-source.png (1024 px; `npx tauri icon` makes the rest from it) and
src-tauri/icons/tray.png (64 px, thicker lines for the tray). Needs Pillow: `pip install pillow`.
"""
from pathlib import Path

from PIL import Image, ImageDraw

INK = (17, 17, 17, 255)
PAPER = (237, 232, 225, 255)
APRICOT = (224, 157, 105, 255)
OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "icons"


def spark(d: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """A four-point star: tips at r, the waist pulled in to 0.2 r by quadratic curves."""
    pts = []
    steps = 24
    tips = [(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)]
    for i in range(4):
        a, b = tips[i], tips[(i + 1) % 4]
        for s in range(steps):
            t = s / steps
            # control point at the centre: a curve hugging the centre
            x = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * cx + t**2 * b[0]
            y = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * cy + t**2 * b[1]
            pts.append((x, y))
    d.polygon(pts, fill=APRICOT)


def box(x0: float, y0: float, x1: float, y1: float) -> tuple[float, float, float, float]:
    """ImageDraw.rectangle wants x0 <= x1 and y0 <= y1."""
    return (min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))


def draw(size: int, line: float, arm: float, inset: float, star: float, radius: float) -> Image.Image:
    k = 4  # supersampling
    s = size * k
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, s - 1, s - 1), radius=radius * s, fill=INK)
    w = line * s
    a = arm * s
    i = inset * s
    for x0, y0, dx, dy in ((i, i, 1, 1), (s - i, i, -1, 1), (i, s - i, 1, -1), (s - i, s - i, -1, -1)):
        d.rectangle(box(x0, y0, x0 + dx * a, y0 + dy * w), fill=PAPER)
        d.rectangle(box(x0, y0, x0 + dx * w, y0 + dy * a), fill=PAPER)
    spark(d, s / 2, s / 2, star * s)
    return img.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    draw(1024, line=0.075, arm=0.25, inset=0.17, star=0.2, radius=0.22).save(OUT / "icon-source.png")
    draw(64, line=0.11, arm=0.3, inset=0.12, star=0.24, radius=0.2).save(OUT / "tray.png")
    print("written to", OUT)
