"""Generate the app icon, tray icon and installer icon from one vector-like drawing."""

import struct
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
ASSETS.mkdir(exist_ok=True)

SIZE = 1024
SS = 2
W = SIZE * SS


def s(value):
    return int(round(value * SS))


def rounded_mask(size, box, radius):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius, fill=255)
    return mask


def vertical_gradient(size, top, bottom, box=None):
    img = Image.new("RGBA", (size, size))
    pixels = img.load()
    y0, y1 = (box[1], box[3]) if box else (0, size - 1)
    for y in range(size):
        t = min(1.0, max(0.0, (y - y0) / max(1, y1 - y0)))
        r = round(top[0] + (bottom[0] - top[0]) * t)
        g = round(top[1] + (bottom[1] - top[1]) * t)
        b = round(top[2] + (bottom[2] - top[2]) * t)
        for x in range(size):
            pixels[x, y] = (r, g, b, 255)
    return img


# --- Background: warm coral rounded square with a soft diagonal gradient -------------
bg = Image.new("RGBA", (W, W), (0, 0, 0, 0))
pix = bg.load()
for y in range(W):
    for x in range(W):
        t = (x + y) / (2 * W)
        # top-left #FFAE80 -> bottom-right #DE482E
        r = round(255 + (222 - 255) * t)
        g = round(174 + (72 - 174) * t)
        b = round(128 + (46 - 128) * t)
        pix[x, y] = (r, g, b, 255)

shape_box = (s(36), s(36), s(988), s(988))
bg.putalpha(rounded_mask(W, shape_box, s(240)))

# Warm glow in the top-left corner.
glow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse((s(-260), s(-330), s(640), s(560)), fill=(255, 239, 207, 92))
glow = glow.filter(ImageFilter.GaussianBlur(s(125)))
glow.putalpha(Image.composite(glow.getchannel("A"), Image.new("L", (W, W), 0), bg.getchannel("A")))
bg = Image.alpha_composite(bg, glow)

# Cool coral shade in the lower-right corner.
shade = Image.new("RGBA", (W, W), (0, 0, 0, 0))
sd = ImageDraw.Draw(shade)
sd.ellipse((s(520), s(590), s(1240), s(1260)), fill=(128, 24, 12, 72))
shade = shade.filter(ImageFilter.GaussianBlur(s(140)))
shade.putalpha(Image.composite(shade.getchannel("A"), Image.new("L", (W, W), 0), bg.getchannel("A")))
bg = Image.alpha_composite(bg, shade)

# Gentle top edge highlight.
rim = Image.new("RGBA", (W, W), (0, 0, 0, 0))
rim_mask = rounded_mask(W, shape_box, s(240))
inner_mask = rounded_mask(W, (s(42), s(42), s(982), s(982)), s(234))
rim_edge = Image.composite(rim_mask, Image.new("L", (W, W), 0), inner_mask)
# outline only
outline = Image.new("L", (W, W), 0)
ImageDraw.Draw(outline).rounded_rectangle(shape_box, s(240), outline=255, width=s(5))
outline = Image.composite(outline, Image.new("L", (W, W), 0), rim_mask)
rim.putalpha(outline.point(lambda a: int(a * 0.38)))
bg = Image.alpha_composite(bg, rim)

# --- Calendar card shadow -------------------------------------------------------------
card_box = (s(190), s(232), s(834), s(850))
shadow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rounded_rectangle(
    (card_box[0], card_box[1] + s(24), card_box[2], card_box[3] + s(24)), s(118), fill=(84, 27, 11, 120)
)
shadow = shadow.filter(ImageFilter.GaussianBlur(s(26)))
# only inside the rounded square
shadow.putalpha(Image.composite(shadow.getchannel("A"), Image.new("L", (W, W), 0), bg.getchannel("A")))
bg = Image.alpha_composite(bg, shadow)

# --- Binder rings ---------------------------------------------------------------------
rings = Image.new("RGBA", (W, W), (0, 0, 0, 0))
rd = ImageDraw.Draw(rings)
for x in (s(320), s(646)):
    rd.rounded_rectangle((x, s(154), x + s(58), s(342)), s(29), fill=(59, 34, 26, 255))
    # subtle highlight on each ring
    rd.rounded_rectangle((x + s(12), s(170), x + s(21), s(326)), s(6), fill=(255, 238, 214, 78))
bg = Image.alpha_composite(bg, rings)

# --- Calendar card --------------------------------------------------------------------
card_mask = Image.new("L", (W, W), 0)
ImageDraw.Draw(card_mask).rounded_rectangle(card_box, s(116), fill=255)
card = vertical_gradient(W, (255, 252, 245), (250, 236, 216))
# soft highlight at the top of the card
card_glow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
ImageDraw.Draw(card_glow).ellipse((s(160), s(170), s(900), s(540)), fill=(255, 255, 255, 90))
card_glow = card_glow.filter(ImageFilter.GaussianBlur(s(80)))
card = Image.alpha_composite(card, card_glow)
card.putalpha(card_mask)
bg = Image.alpha_composite(bg, card)

# Hairline border on the card
border = Image.new("RGBA", (W, W), (0, 0, 0, 0))
ImageDraw.Draw(border).rounded_rectangle(card_box, s(116), outline=(92, 44, 25, 34), width=s(4))
bg = Image.alpha_composite(bg, border)

# --- Check mark -----------------------------------------------------------------------
check_layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
cd = ImageDraw.Draw(check_layer)
points = [(s(350), s(566)), (s(472), s(688)), (s(696), s(432))]
stroke = s(96)
cd.line(points, fill=(238, 87, 54, 255), width=stroke, joint="curve")
for px, py in points:
    cd.ellipse((px - stroke // 2, py - stroke // 2, px + stroke // 2, py + stroke // 2), fill=(238, 87, 54, 255))

# A soft top highlight on the check stroke gives it a little dimension.
highlight = Image.new("RGBA", (W, W), (0, 0, 0, 0))
hd = ImageDraw.Draw(highlight)
hd.line([(s(362), s(554)), (s(472), s(666)), (s(690), s(420))], fill=(255, 170, 137, 110), width=s(14), joint="curve")
highlight = highlight.filter(ImageFilter.GaussianBlur(s(4)))
highlight.putalpha(highlight.getchannel("A").point(lambda a: int(a * 0.75)))
check_layer = Image.alpha_composite(check_layer, Image.composite(highlight, Image.new("RGBA", (W, W), (0, 0, 0, 0)), check_layer.getchannel("A")))
bg = Image.alpha_composite(bg, check_layer)

# --- Export ---------------------------------------------------------------------------
icon = bg.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
icon.save(ASSETS / "icon.png")

# Multi-resolution ICO for Windows, tray and the installer.
ico_sizes = [(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)]
icon.save(ASSETS / "icon.ico", format="ICO", sizes=ico_sizes)

# A slightly simplified tray icon keeps the check legible at 16 px.
tray = icon.resize((256, 256), Image.Resampling.LANCZOS)
tray.save(ASSETS / "tray.png", format="PNG")
tray.save(ASSETS / "tray.ico", format="ICO", sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64)])

# macOS .icns. Electron-builder copies this file into the app bundle and sets
# CFBundleIconFile. Modern ICNS chunks can embed PNG data directly.
icns_entries = [
    ("icp4", 16),
    ("icp5", 32),
    ("icp6", 64),
    ("ic07", 128),
    ("ic08", 256),
    ("ic09", 512),
    ("ic10", 1024),
    ("ic11", 32),
    ("ic12", 64),
    ("ic13", 256),
    ("ic14", 512),
]
icns_chunks = []
for icns_type, icns_size in icns_entries:
    buffer = BytesIO()
    icon.resize((icns_size, icns_size), Image.Resampling.LANCZOS).save(
        buffer, format="PNG", optimize=True
    )
    payload = buffer.getvalue()
    icns_chunks.append(
        icns_type.encode("ascii") + struct.pack(">I", len(payload) + 8) + payload
    )
icns_body = b"".join(icns_chunks)
(ASSETS / "icon.icns").write_bytes(
    b"icns" + struct.pack(">I", len(icns_body) + 8) + icns_body
)


def render_template_icon(pixel_size):
    """Render the black/alpha calendar-and-check glyph for a macOS menu bar.

    Drawn at 1024 px from a 256-unit grid, then downsampled so the 16 pt and
    32 px (@2x) assets stay crisp on Retina displays. Template images must
    contain no colour: the system supplies the light or dark menu-bar tint.
    """
    source = 1024
    unit = source / 256

    def p(value):
        return int(round(value * unit))

    mask = Image.new("L", (source, source), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle(
        (p(24), p(42), p(232), p(232)),
        radius=p(44),
        outline=255,
        width=p(24),
    )
    draw.line([(p(46), p(104)), (p(210), p(104))], fill=255, width=p(22))
    for ring_x in (82, 174):
        draw.rounded_rectangle(
            (p(ring_x - 13), p(20), p(ring_x + 13), p(78)),
            radius=p(13),
            fill=255,
        )
    check = [(66, 160), (116, 210), (188, 126)]
    draw.line([(p(x), p(y)) for x, y in check], fill=255, width=p(32), joint="curve")
    for x, y in check:
        draw.ellipse((p(x - 16), p(y - 16), p(x + 16), p(y + 16)), fill=255)

    mask = mask.resize((pixel_size, pixel_size), Image.Resampling.LANCZOS)
    black = Image.new("L", (pixel_size, pixel_size), 0)
    return Image.merge("RGBA", (black, black, black, mask))


# Electron picks up the @2x file automatically when loading the base name.
render_template_icon(16).save(ASSETS / "trayTemplate.png", format="PNG", optimize=True)
render_template_icon(32).save(ASSETS / "trayTemplate@2x.png", format="PNG", optimize=True)

print("Generated:")
for p in sorted(ASSETS.glob("icon.*")) + sorted(ASSETS.glob("tray*")):
    print(f"  {p.relative_to(ROOT)} ({p.stat().st_size:,} bytes)")
