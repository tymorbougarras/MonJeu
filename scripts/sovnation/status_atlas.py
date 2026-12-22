"""Build resources/atlases/status-atlas.png: the icons shown above country
names on the map (crown, traitor, alliance, nuke warnings…).

Each icon is drawn on a 32×32 pixel-art grid, outlined in ink, shaded
(light top-left, dark bottom-right), then scaled ×7 into the 256px cells of
status-atlas-meta.json (16px padding). Palette: MUN'int gold, bordeaux,
cream, mauve; warning colours are kept for what must read at a glance
(alliance green, nuke red) but softened.

Run: python3 scripts/sovnation/status_atlas.py
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
META = json.loads((ROOT / "resources/atlases/status-atlas-meta.json").read_text())
OUT = ROOT / "resources/atlases/status-atlas.png"
N = 32
SCALE = 7

INK = (28, 20, 36, 255)
GOLD = (215, 180, 106, 255)
GOLD_LT = (243, 227, 176, 255)
GOLD_DK = (150, 113, 52, 255)
BORD = (112, 22, 44, 255)
BORD_LT = (168, 48, 72, 255)
CREAM = (243, 236, 225, 255)
CREAM_DK = (206, 194, 178, 255)
MAUVE = (139, 63, 217, 255)
MAUVE_LT = (184, 132, 240, 255)
GREEN = (86, 178, 98, 255)
GREEN_LT = (150, 214, 150, 255)
GREEN_DK = (44, 112, 60, 255)
RED = (214, 64, 64, 255)
RED_LT = (240, 128, 112, 255)
RED_DK = (140, 30, 40, 255)
SKY = (120, 176, 226, 255)
SKY_LT = (190, 222, 246, 255)


def canvas():
    img = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def outline(img: Image.Image) -> Image.Image:
    """1px ink outline around every opaque shape (8-neighbourhood)."""
    src = img.copy()
    px, out = src.load(), img.load()
    for y in range(N):
        for x in range(N):
            if px[x, y][3]:
                continue
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < N and 0 <= ny < N and px[nx, ny][3] and px[nx, ny] != INK:
                        out[x, y] = INK
    return img


def shade(img: Image.Image, light, dark, base) -> None:
    """Pixels of colour `base` touching the outline become light on the
    top/left edge and dark on the bottom/right edge."""
    px = img.load()
    src = img.copy().load()
    for y in range(N):
        for x in range(N):
            if src[x, y] != base:
                continue
            up = y == 0 or src[x, y - 1][3] == 0 or src[x, y - 1] == INK
            left = x == 0 or src[x - 1, y][3] == 0 or src[x - 1, y] == INK
            down = y == N - 1 or src[x, y + 1][3] == 0 or src[x, y + 1] == INK
            right = x == N - 1 or src[x + 1, y][3] == 0 or src[x + 1, y] == INK
            if up or left:
                px[x, y] = light
            elif down or right:
                px[x, y] = dark


def crown():
    img, d = canvas()
    d.polygon([(4, 12), (10, 18), (16, 8), (22, 18), (28, 12), (26, 24), (6, 24)], fill=GOLD)
    d.rectangle([6, 23, 26, 26], fill=GOLD)
    for cx, cy in ((4, 10), (16, 6), (28, 10)):
        d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=GOLD)
    shade(img, GOLD_LT, GOLD_DK, GOLD)
    for cx in (10, 16, 22):
        d.rectangle([cx - 1, 21, cx + 1, 23], fill=BORD)
        img.putpixel((cx - 1, 21), BORD_LT)
    d.line([(7, 25), (25, 25)], fill=GOLD_DK)
    return outline(img)


def traitor():
    """A shield split in two by a crack: a broken alliance."""
    img, d = canvas()
    shield = [(6, 5), (26, 5), (26, 16), (16, 28), (6, 16)]
    d.polygon(shield, fill=BORD)
    shade(img, BORD_LT, (70, 12, 28, 255), BORD)
    crack = [(17, 4), (14, 11), (18, 15), (13, 22), (15, 29), (12, 29), (10, 22), (15, 15), (11, 11), (14, 4)]
    d.polygon(crack, fill=(0, 0, 0, 0))
    return outline(img)


def disconnected():
    """Pale-blue "Zz": the player is asleep / gone."""
    img, d = canvas()
    def z(x, y, s):
        d.rectangle([x, y, x + s, y + 2], fill=SKY)
        d.polygon([(x + s - 2, y + 3), (x + s, y + 3), (x + 2, y + s - 1), (x, y + s - 1)], fill=SKY)
        d.rectangle([x, y + s - 2, x + s, y + s], fill=SKY)
    z(14, 4, 13)
    z(4, 17, 9)
    shade(img, SKY_LT, (70, 120, 170, 255), SKY)
    return outline(img)


def rings(main, light, dark):
    """Two interlocked rings: an alliance."""
    img, d = canvas()
    d.ellipse([3, 8, 20, 25], outline=main, width=4)
    d.ellipse([12, 8, 29, 25], outline=main, width=4)
    # Interlock: the left ring passes over the right one at the top.
    d.arc([3, 8, 20, 25], 300, 360, fill=main, width=4)
    shade(img, light, dark, main)
    img.putpixel((15, 9), INK)
    img.putpixel((16, 24), INK)
    return outline(img)


def alliance():
    return rings(GREEN, GREEN_LT, GREEN_DK)


def alliance_faded():
    return rings((150, 186, 150, 255), (196, 220, 196, 255), (110, 140, 110, 255))


def alliance_request():
    """Envelope sealed with bordeaux wax."""
    img, d = canvas()
    d.rectangle([3, 8, 28, 25], fill=CREAM)
    shade(img, (255, 252, 244, 255), CREAM_DK, CREAM)
    d.line([(4, 9), (16, 18), (27, 9)], fill=CREAM_DK, width=1)
    d.line([(4, 24), (12, 16)], fill=CREAM_DK)
    d.line([(27, 24), (20, 16)], fill=CREAM_DK)
    d.ellipse([13, 15, 19, 21], fill=BORD)
    img.putpixel((15, 16), BORD_LT)
    img.putpixel((14, 17), BORD_LT)
    return outline(img)


def target():
    img, d = canvas()
    d.ellipse([3, 3, 28, 28], fill=RED)
    d.ellipse([8, 8, 23, 23], fill=CREAM)
    d.ellipse([12, 12, 19, 19], fill=RED)
    shade(img, RED_LT, RED_DK, RED)
    for x0, y0, x1, y1 in ((15, 0, 16, 6), (15, 25, 16, 31), (0, 15, 6, 16), (25, 15, 31, 16)):
        d.rectangle([x0, y0, x1, y1], fill=INK)
    return outline(img)


def embargo():
    """A gold coin crossed out."""
    img, d = canvas()
    d.ellipse([4, 4, 27, 27], fill=GOLD)
    shade(img, GOLD_LT, GOLD_DK, GOLD)
    d.ellipse([8, 8, 23, 23], outline=GOLD_DK)
    # Pixel "$"-like mark: an S with a bar.
    d.rectangle([15, 9, 16, 22], fill=GOLD_DK)
    d.rectangle([12, 11, 19, 12], fill=GOLD_DK)
    d.rectangle([12, 12, 13, 15], fill=GOLD_DK)
    d.rectangle([12, 15, 19, 16], fill=GOLD_DK)
    d.rectangle([18, 16, 19, 19], fill=GOLD_DK)
    d.rectangle([12, 19, 19, 20], fill=GOLD_DK)
    d.line([(5, 26), (26, 5)], fill=RED, width=3)
    return outline(img)


def trefoil(fg, light, dark, bg):
    img, d = canvas()
    d.ellipse([2, 2, 29, 29], fill=bg)
    for start in (-120, 0, 120):
        d.pieslice([5, 5, 26, 26], start - 30 - 90, start + 30 - 90, fill=fg)
    d.ellipse([12, 12, 19, 19], fill=bg)
    d.ellipse([14, 14, 17, 17], fill=fg)
    shade(img, light, dark, fg)
    return outline(img)


def nuke_red():
    return trefoil(RED, RED_LT, RED_DK, CREAM)


def nuke_white():
    return trefoil(CREAM, (255, 255, 255, 255), CREAM_DK, (60, 48, 70, 255))


def doomsday():
    """Hourglass: the doomsday clock is running."""
    img, d = canvas()
    d.rectangle([7, 3, 24, 6], fill=GOLD)
    d.rectangle([7, 25, 24, 28], fill=GOLD)
    shade(img, GOLD_LT, GOLD_DK, GOLD)
    d.polygon([(9, 7), (22, 7), (17, 16), (22, 24), (9, 24), (14, 16)], fill=CREAM)
    shade(img, (255, 252, 244, 255), CREAM_DK, CREAM)
    # Sand: bordeaux grains falling into the lower bulb.
    d.polygon([(11, 8), (20, 8), (17, 12), (14, 12)], fill=BORD)
    d.line([(15, 13), (15, 19)], fill=BORD)
    d.polygon([(10, 23), (21, 23), (18, 20), (13, 20)], fill=BORD)
    img.putpixel((12, 22), BORD_LT)
    return outline(img)


def verified():
    """Mauve rosette with a cream check."""
    img, d = canvas()
    pts = []
    import math
    for i in range(24):
        r = 14 if i % 2 == 0 else 12
        a = i * math.pi / 12
        pts.append((15.5 + r * math.cos(a), 15.5 + r * math.sin(a)))
    d.polygon(pts, fill=MAUVE)
    shade(img, MAUVE_LT, (90, 36, 150, 255), MAUVE)
    d.line([(9, 16), (14, 21), (23, 11)], fill=CREAM, width=3)
    return outline(img)


def bounty():
    """A gold coin in bordeaux sights: there is a price on this head."""
    img, d = canvas()
    d.ellipse([4, 4, 27, 27], outline=BORD, width=3)
    for x0, y0, x1, y1 in ((15, 1, 16, 7), (15, 24, 16, 30), (1, 15, 7, 16), (24, 15, 30, 16)):
        d.rectangle([x0, y0, x1, y1], fill=BORD)
    shade(img, BORD_LT, (70, 12, 28, 255), BORD)
    img = outline(img)
    d = ImageDraw.Draw(img)
    d.ellipse([8, 8, 23, 23], fill=INK)
    d.ellipse([9, 9, 22, 22], fill=GOLD)
    shade(img, GOLD_LT, GOLD_DK, GOLD)
    d.rectangle([15, 12, 16, 19], fill=GOLD_DK)
    img.putpixel((14, 13), GOLD_DK)
    d.rectangle([13, 19, 18, 19], fill=GOLD_DK)
    return img


ICONS = {
    "crown": crown,
    "traitor": traitor,
    "disconnected": disconnected,
    "alliance": alliance,
    "allianceRequest": alliance_request,
    "target": target,
    "embargo": embargo,
    "nukeRed": nuke_red,
    "nukeWhite": nuke_white,
    "allianceFaded": alliance_faded,
    "doomsdayClock": doomsday,
    "verified": verified,
    "bounty": bounty,
}


# OpenFront file names the HUD loads directly (<img>): overwritten with the
# same art so no old icon is left on screen.
LEGACY_FILES = {
    "crown": ["CrownIcon.svg"],
    "traitor": ["TraitorIcon.svg"],
    "disconnected": ["DisconnectedIcon.svg"],
    "alliance": ["AllianceIcon.svg"],
    "allianceFaded": ["AllianceIconFaded.svg"],
    "allianceRequest": ["AllianceRequestBlackIcon.svg", "AllianceRequestWhiteIcon.svg"],
    "target": ["TargetIcon.svg"],
    "embargo": ["EmbargoBlackIcon.svg", "EmbargoWhiteIcon.svg"],
    "nukeRed": ["NukeIconRed.svg"],
    "doomsdayClock": ["DoomsdayClockSkull.svg"],
}


def to_svg(img: Image.Image) -> str:
    px = img.load()
    rects = []
    for y in range(N):
        x = 0
        while x < N:
            c = px[x, y]
            if c[3] == 0:
                x += 1
                continue
            x0 = x
            while x < N and px[x, y] == c:
                x += 1
            rects.append(
                f'<rect x="{x0}" y="{y}" width="{x - x0}" height="1" '
                f'fill="#{c[0]:02x}{c[1]:02x}{c[2]:02x}"/>'
            )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" data-sov-pixel="1" '
        f'viewBox="0 0 {N} {N}" width="{N * 4}" height="{N * 4}" '
        'shape-rendering="crispEdges">' + "".join(rects) + "</svg>\n"
    )


def main() -> None:
    cell, pad, cols = META["cellSize"], META["pad"], META["cols"]
    assert N * SCALE == cell - 2 * pad, "art grid must fill the padded cell"
    out = Image.new("RGBA", (META["width"], META["height"]), (0, 0, 0, 0))
    for name, idx in META["icons"].items():
        art = ICONS[name]().resize((N * SCALE, N * SCALE), Image.NEAREST)
        x = (idx % cols) * cell + pad
        y = (idx // cols) * cell + pad
        out.paste(art, (x, y), art)
    out.save(OUT, optimize=True)
    print("wrote", OUT)
    # The HUD (player panel, leaderboard…) loads the same art by the old
    # file names.
    for name in META["icons"]:
        for legacy in LEGACY_FILES.get(name, []):
            (ROOT / "resources/images" / legacy).write_text(to_svg(ICONS[name]()))


if __name__ == "__main__":
    main()
