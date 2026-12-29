#!/usr/bin/env python3
"""Generate PLACEHOLDER brand assets for LINGORA (replace before release).

Draws a simple Premium Hybrid mark — deep-navy field, electric-purple /
cyan rings, white "L" — at the sizes Expo/store tooling expects:
  assets/icon.png           1024x1024 (iOS/Android store icon, opaque)
  assets/adaptive-icon.png  1024x1024 (Android adaptive foreground, alpha)
  assets/splash.png         1242x2688 (splash, contain on navy)
  assets/favicon.png        48x48
Requires Pillow (`pip install pillow`). These are deliberately simple and
labelled replaceable in assets/README.md; final artwork is a design task.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

NAVY = (11, 16, 38, 255)        # #0B1026
PURPLE = (124, 58, 237, 255)    # #7C3AED
CYAN = (6, 182, 212, 255)       # #06B6D4
WHITE = (255, 255, 255, 255)

ASSETS = Path(__file__).resolve().parent.parent / "assets"


def font(size: int) -> ImageFont.FreeTypeFont:
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def draw_mark(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int) -> None:
    """Rings + L centred at (cx, cy) with outer radius r."""
    width = max(8, r // 7)
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=PURPLE, width=width)
    inner = int(r * 0.78)
    draw.arc([cx - inner, cy - inner, cx + inner, cy + inner],
             start=300, end=140, fill=CYAN, width=width)
    # White L: vertical stem + foot.
    stem_w = max(10, r // 5)
    top, bottom = cy - int(r * 0.45), cy + int(r * 0.45)
    left = cx - int(r * 0.32)
    draw.rectangle([left, top, left + stem_w, bottom], fill=WHITE)
    draw.rectangle([left, bottom - stem_w, cx + int(r * 0.42), bottom], fill=WHITE)
    # Cyan dot (the "beyond limits" spark).
    dot = max(8, r // 9)
    dx, dy = cx + int(r * 0.42), cy - int(r * 0.45)
    draw.ellipse([dx - dot, dy - dot, dx + dot, dy + dot], fill=CYAN)


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)

    icon = Image.new("RGBA", (1024, 1024), NAVY)
    draw_mark(ImageDraw.Draw(icon), 512, 512, 330)
    icon.convert("RGB").save(ASSETS / "icon.png")

    adaptive = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    # Adaptive-icon safe zone is the centre ~66%; keep the mark inside it.
    draw_mark(ImageDraw.Draw(adaptive), 512, 512, 300)
    adaptive.save(ASSETS / "adaptive-icon.png")

    splash = Image.new("RGBA", (1242, 2688), NAVY)
    draw = ImageDraw.Draw(splash)
    draw_mark(draw, 621, 1150, 300)
    title = "LINGORA"
    tagline = "Learn Beyond Limits"
    for text, size, y, colour in (
        (title, 120, 1560, WHITE),
        (tagline, 52, 1720, (148, 163, 184, 255)),
    ):
        f = font(size)
        box = draw.textbbox((0, 0), text, font=f)
        draw.text(((1242 - (box[2] - box[0])) / 2, y), text, font=f, fill=colour)
    splash.convert("RGB").save(ASSETS / "splash.png")

    favicon = icon.resize((48, 48), Image.LANCZOS)
    favicon.save(ASSETS / "favicon.png")

    print(f"Wrote placeholder assets to {ASSETS}")


if __name__ == "__main__":
    main()
