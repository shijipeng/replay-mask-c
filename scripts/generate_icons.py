#!/usr/bin/env python3
"""Generate extension icons — original art (wolf + moon + mask + stage), not copying any brand."""

from __future__ import annotations

import os

from PIL import Image, ImageDraw, ImageEnhance

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT, "icons")


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def draw_stage_gradient(draw: ImageDraw.ImageDraw, w: int, h: int) -> None:
    """Spotlit stage: deep purple → warm edge (show / 大师赛 vibe)."""
    top = (22, 10, 42)
    mid = (52, 28, 88)
    bot = (14, 8, 28)
    for y in range(h):
        t = y / max(h - 1, 1)
        if t < 0.55:
            k = t / 0.55
            r = int(lerp(top[0], mid[0], k))
            g = int(lerp(top[1], mid[1], k))
            b = int(lerp(top[2], mid[2], k))
        else:
            k = (t - 0.55) / 0.45
            r = int(lerp(mid[0], bot[0], k))
            g = int(lerp(mid[1], bot[1], k))
            b = int(lerp(mid[2], bot[2], k))
        draw.line([(0, y), (w, y)], fill=(r, g, b, 255))


def draw_blood_moon(img: Image.Image, cx: float, cy: float, r: float) -> None:
    """Moon with soft glow + subtle blood rim."""
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for i in range(6, 0, -1):
        alpha = 12 + i * 9
        rr = r + i * (r * 0.07)
        gd.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=(255, 210, 180, alpha))
    img.alpha_composite(glow)

    d = ImageDraw.Draw(img)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 236, 210, 255))
    # shadow bite → crescent
    bite_r = r * 0.95
    bx, by = cx - r * 0.42, cy - r * 0.18
    d.ellipse((bx - bite_r, by - bite_r, bx + bite_r, by + bite_r), fill=(28, 14, 52, 255))
    # thin blood arc on lit edge
    d.arc(
        (cx - r * 1.05, cy - r * 1.05, cx + r * 1.05, cy + r * 1.05),
        start=280,
        end=40,
        fill=(180, 40, 55, 255),
        width=max(2, int(r * 0.08)),
    )


def draw_howling_wolf(d: ImageDraw.ImageDraw, s: float) -> None:
    """Angular howling wolf — snout toward moon, pointy ears (reads at small sizes)."""
    # Silhouette: deep indigo (not flat black) so it reads on purple stage
    body_fill = (38, 24, 68, 255)
    body_edge = (90, 70, 130, 255)
    # main silhouette: narrow raised snout, wide chest
    pts = [
        (128 * s, 54 * s),
        (118 * s, 62 * s),
        (108 * s, 78 * s),
        (100 * s, 98 * s),
        (94 * s, 128 * s),
        (86 * s, 168 * s),
        (82 * s, 208 * s),
        (104 * s, 222 * s),
        (128 * s, 216 * s),
        (152 * s, 222 * s),
        (174 * s, 208 * s),
        (170 * s, 168 * s),
        (162 * s, 128 * s),
        (156 * s, 98 * s),
        (148 * s, 78 * s),
        (138 * s, 62 * s),
    ]
    d.polygon(pts, fill=body_fill, outline=body_edge, width=max(1, int(round(1.5 * s))))
    # ears — tall triangles
    ear_pts_l = [(102 * s, 88 * s), (88 * s, 52 * s), (112 * s, 78 * s)]
    ear_pts_r = [(154 * s, 88 * s), (168 * s, 52 * s), (144 * s, 78 * s)]
    d.polygon(ear_pts_l, fill=body_fill, outline=body_edge, width=max(1, int(round(1.5 * s))))
    d.polygon(ear_pts_r, fill=body_fill, outline=body_edge, width=max(1, int(round(1.5 * s))))
    # red eyes (werewolf)
    eye_r = max(2.5, 3.2 * s)
    for ex in (112 * s, 144 * s):
        ey = 108 * s
        d.ellipse((ex - eye_r, ey - eye_r, ex + eye_r, ey + eye_r), fill=(210, 45, 55, 255))


def draw_theatre_mask(d: ImageDraw.ImageDraw, s: float) -> None:
    """Gold comedy/tragedy hint — thin strokes, doesn't dominate."""
    gold = (220, 185, 95, 255)
    lw = max(2, int(round(2.4 * s)))
    cx, cy = 128 * s, 138 * s
    rx, ry = 36 * s, 20 * s
    d.arc((cx - rx, cy - ry, cx + rx, cy + ry), start=210, end=330, fill=gold, width=lw)
    d.arc((cx - 20 * s, cy - 4 * s, cx - 4 * s, cy + 12 * s), 210, 315, fill=gold, width=lw)
    d.arc((cx + 4 * s, cy - 4 * s, cx + 20 * s, cy + 12 * s), 225, 330, fill=gold, width=lw)


def draw_gold_frame(d: ImageDraw.ImageDraw, w: int, h: int, s: float) -> None:
    gold = (200, 165, 75, 255)
    pad = 4 * s
    lw = max(2, int(round(2.5 * s)))
    d.rounded_rectangle(
        (pad, pad, w - pad, h - pad),
        radius=int(22 * s),
        outline=gold,
        width=lw,
    )


def draw_floor_spot(d: ImageDraw.ImageDraw, s: float) -> None:
    gold = (190, 150, 65, 120)
    bbox = (24 * s, 188 * s, 232 * s, 278 * s)
    d.arc(bbox, start=0, end=180, fill=gold, width=max(2, int(round(3 * s))))


def draw_sparkles(d: ImageDraw.ImageDraw, s: float) -> None:
    """Tiny stage sparkles (upper left)."""
    gl = (235, 210, 140, 255)
    for cx, cy, r in ((44, 48, 2.2), (62, 38, 1.6), (52, 62, 1.4)):
        rr = r * s
        d.ellipse((cx * s - rr, cy * s - rr, cx * s + rr, cy * s + rr), fill=gl)


def render(size: int) -> Image.Image:
    src = 256
    im = Image.new("RGBA", (src, src), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Normalized scale for coordinates defined on a 256×256 artboard
    s = 1.0

    draw_stage_gradient(d, src, src)
    draw_floor_spot(d, s)
    draw_sparkles(d, s)

    # moon upper right
    draw_blood_moon(im, 182, 58, 30)

    draw_howling_wolf(d, s)
    draw_theatre_mask(d, s)
    draw_gold_frame(d, src, src, s)

    out = im.resize((size, size), Image.Resampling.LANCZOS)
    if size <= 48:
        out = ImageEnhance.Color(out).enhance(1.12)
        out = ImageEnhance.Contrast(out).enhance(1.06)
    return out


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for name, sz in (("icon16.png", 16), ("icon48.png", 48), ("icon128.png", 128)):
        path = os.path.join(OUT_DIR, name)
        render(sz).save(path, format="PNG", optimize=True)
        print("wrote", path)


if __name__ == "__main__":
    main()
