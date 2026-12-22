"""Build resources/atlases/status-atlas.png: the signs shown above country
names on the map (crown, traitor, alliance, nuke warnings…).

Each sign is the interface's icon of the same thing (icons_ui.py), in colours:
who knows one knows the other. It is brought down to a 32×32 pixel grid, shaded
(light top-left, dark bottom-right), outlined in ink, then scaled ×7 into the
256px cells of status-atlas-meta.json (16px padding). Palette: MUN'int gold,
bordeaux, cream, mauve; warning colours are kept for what must read at a
glance (alliance's green sleeves, nuke red) but softened.

Run: python3 scripts/sovnation/status_atlas.py
"""

import json
import math
from pathlib import Path

from icon_kit import GRID, Geo, Ink, circ, join, line, move, path, place, poly, rr, turn, zoom
from icons_game import bomb
from icons_game import trefoil as blades
from icons_ui import DRAW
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


# ---- from the kit's shapes to pixels ----------------------------------------------
FINE = 8  # each pixel is measured by 8×8 points


def pixels(shape: Geo) -> list[list[bool]]:
    """The pixels at least half covered by the shape; one is left free all
    around for the outline."""
    side = N * FINE
    k = (N - 2) / 46 * FINE
    mask = Image.new("1", (side, side), 0)
    d = ImageDraw.Draw(mask)
    polys = getattr(shape, "geoms", [shape])
    for p in polys:
        if p.is_empty or p.geom_type != "Polygon":
            continue
        for ring, ink in [(p.exterior, 1), *((h, 0) for h in p.interiors)]:
            d.polygon([((x - GRID / 2) * k + side / 2, (y - GRID / 2) * k + side / 2) for x, y in ring.coords], fill=ink)
    px = mask.load()
    half = FINE * FINE / 2
    return [
        [sum(px[x * FINE + i, y * FINE + j] for i in range(FINE) for j in range(FINE)) >= half for x in range(N)]
        for y in range(N)
    ]


def paint(img: Image.Image, shape: Geo, base, light=None, dark=None) -> None:
    """Lays a shape in one colour: lit from the top left."""
    on = pixels(shape)
    px = img.load()

    def has(x: int, y: int) -> bool:
        return 0 <= x < N and 0 <= y < N and on[y][x]

    for y in range(N):
        for x in range(N):
            if not on[y][x]:
                continue
            px[x, y] = base
            if light and not (has(x, y - 1) and has(x - 1, y)):
                px[x, y] = light
            elif dark and not (has(x, y + 1) and has(x + 1, y)):
                px[x, y] = dark


def outlined(img: Image.Image) -> Image.Image:
    """One pixel of ink around the whole, and in the gaps between two parts."""
    src, px = img.copy().load(), img.load()
    for y in range(N):
        for x in range(N):
            if src[x, y][3]:
                continue
            near = (
                src[x + dx, y + dy]
                for dx in (-1, 0, 1)
                for dy in (-1, 0, 1)
                if 0 <= x + dx < N and 0 <= y + dy < N
            )
            if any(c[3] and c != INK for c in near):
                px[x, y] = INK
    return img


def sign(*layers) -> Image.Image:
    """(shape, base, light, dark), from the back to the front."""
    img = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    for layer in layers:
        paint(img, *layer)
    return outlined(img)


def ui(name: str, wide: float = 46.0) -> Geo:
    """An interface icon, as large as the sign allows."""
    k = Ink("fill")
    DRAW[name](k)
    x0, y0, x1, y1 = k.ink.bounds
    k.ink = zoom(k.ink, wide / max(x1 - x0, y1 - y0))
    return place(k).ink


def below(shape: Geo, y: float) -> Geo:
    return shape.intersection(rr(-9, y, 66, 66))


def above(shape: Geo, y: float) -> Geo:
    return shape.intersection(rr(-9, -9, 66, 9 + y))


GOLDS = (GOLD, GOLD_LT, GOLD_DK)
BORDS = (BORD, BORD_LT, (70, 12, 28, 255))
CREAMS = (CREAM, (255, 252, 244, 255), CREAM_DK)
REDS = (RED, RED_LT, RED_DK)
GREENS = (GREEN, GREEN_LT, GREEN_DK)
SKIES = (SKY, SKY_LT, (70, 120, 170, 255))
MAUVES = (MAUVE, MAUVE_LT, (90, 36, 150, 255))


def crown():
    shape = join(
        path("M4 13 L14.6 23 L24 7.4 L33.4 23 L44 13 L39.4 42 H8.6 Z", r=0.6),
        circ(24, 6, 4.4), circ(4.4, 12.4, 3.8), circ(43.6, 12.4, 3.8),
    )
    gems = join(*(poly((x, 29.4), (x + 3, 33), (x, 36.6), (x - 3, 33), r=0) for x in (14.6, 24, 33.4)))
    return sign((shape, *GOLDS), (gems, BORD))


def traitor():
    """The dagger."""
    blade = path("M16.8 18 H31.2 V34 C31.2 38 28 43 24 47 C20 43 16.8 38 16.8 34 Z")
    guard = path("M6 10 C16 13.4 32 13.4 42 10 V16 C32 20 16 20 6 16 Z", r=0.8)
    grip = join(rr(20.6, 3, 6.8, 10, 1), circ(24, 4.6, 4.6))
    return sign((blade, *CREAMS), (rr(22.4, 21, 3, 17, 1.4), CREAM_DK), (join(guard, grip), *BORDS))


def disconnected():
    """Zz: nobody plays this country any more."""

    def z(x: float, y: float, s: float, w: float) -> Geo:
        return line(f"M{x} {y} H{x + s} L{x} {y + s} H{x + s}", w, cap="square", corner="mitre")

    return sign((join(z(23, 5.4, 18.4, 5.6), z(5, 27, 13, 5)), *SKIES))


def shake(skin, sleeve):
    """Two hands that shake, out of green sleeves. All green, they were lost on
    a green country."""
    parts = sorted(ui("alliance").geoms, key=lambda p: min(p.bounds[0], GRID - p.bounds[2]))
    return sign((join(*parts[2:]), *skin), (join(*parts[:2]), *sleeve))


def alliance():
    return shake(CREAMS, GREENS)


def alliance_faded():
    """Behind the other one, which empties as the treaty runs out."""
    return shake(
        ((176, 170, 162, 255), (200, 194, 186, 255), (146, 140, 134, 255)),
        ((122, 152, 124, 255), (158, 182, 158, 255), (88, 112, 92, 255)),
    )


def alliance_request():
    """A letter with their seal."""
    sheet = rr(1.6, 8, 44.8, 32, 2)
    flap = line("M3 10 L24 27.4 L45 10", 2.2)
    return sign((sheet, *CREAMS), (flap.intersection(sheet), (150, 134, 122, 255)), (circ(24, 26.4, 7.2), *GREENS))


def target():
    rings = join(circ(21.4, 26.6, 20) - circ(21.4, 26.6, 13.6), circ(21.4, 26.6, 7.4))
    shaft = line("M22 26 L38 10", 4)
    tail = path("M34.4 13.6 V7.4 L40.4 1.2 L41.8 6.2 L46.8 7.6 L40.6 13.6 Z")
    return sign((circ(21.4, 26.6, 14), CREAM), (rings, *REDS), (join(shaft, tail).buffer(1.5), INK), (join(shaft, tail), *GOLDS))


def embargo():
    """Their ships do not come to us any more."""
    ship = ui("trade-ship", 44)
    bar = line("M5 4 L43 44", 6)
    return sign((below(ship, 28.6), *CREAMS), (above(ship, 28.6), *GOLDS), (bar.buffer(1.6), INK), (bar, *REDS))


def warhead(body, mark):
    """An atom bomb on its way."""
    # Its tail has no slots here: they would only make two ears of it.
    shape = turn(bomb(24, 46.6, 45, 29).buffer(1.6).buffer(-1.6), 38)
    x0, y0, x1, y1 = shape.bounds
    dx, dy = 24 - (x0 + x1) / 2, 24 - (y0 + y1) / 2
    k = 46 / max(x1 - x0, y1 - y0)
    disc = turn(blades(24, 30.6, 2.3, 4.2, 11.4), 38)
    return sign(*((zoom(move(s, dx, dy), k), *c) for s, c in ((shape, body), (disc, mark))))


def nuke_red():
    return warhead(REDS, (CREAM,))


def nuke_white():
    # The yellow and black of radiation: a white bomb was lost on the snow.
    return warhead(((244, 190, 48, 255), (255, 226, 122, 255), (176, 116, 20, 255)), ((52, 40, 30, 255),))


def doomsday():
    """The hourglass runs."""
    glass = path("M9 8 H39 V12 C39 19 32 21 29.4 24 C32 27 39 29 39 36 V40 H9 V36 C9 29 16 27 18.6 24 C16 21 9 19 9 12 Z")
    ends = join(rr(5, 1.4, 38, 7, 2), rr(5, 39.6, 38, 7, 2))
    sand = join(path("M13.4 13.4 H34.6 C33.4 17.6 28.4 19.6 25.6 23 H22.4 C19.6 19.6 14.6 17.6 13.4 13.4 Z"), rr(22.6, 22, 2.8, 12), path("M12.6 39.6 C14 34 20 33.4 24 30 C28 33.4 34 34 35.4 39.6 Z"))
    return sign((glass, *CREAMS), (sand, BORD), (ends, *GOLDS))


def verified():
    pts = []
    for i in range(24):
        r = 22.6 if i % 2 == 0 else 19.4
        a = i * math.pi / 12
        pts.append((24 + r * math.cos(a), 24 + r * math.sin(a)))
    return sign((poly(*pts, r=0.6), *MAUVES), (line("M13.6 24.6 L21 32 L34.6 16.6", 5.4), CREAM))


# ---- the bounty was drawn on the grid itself, on 22 Dec with the Influence: kept -------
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
