"""Build resources/atlases/unit-atlas.png: SovNation's mobile-unit sprites.

One 13-tile cell per atlas column (order = UNIT_ORDER in UnitPass.ts), drawn
at SCALE art pixels per map tile so units can carry real detail. The unit
shader samples by UV, so the resolution is free.

Sprites are grayscale; unit.frag.glsl recolours the bands with the owner's
colours:
  230 H highlight          -> territory colour lightened
  180 T territory colour
  130 M mid (territory/border blend)
  100 C centre accent      (warship: blinks black when retreating)
   70 B border colour
   30 K ink outline        -> border colour darkened
Ships and planes are drawn TOP-DOWN, bow/nose pointing RIGHT; the shader
rotates them to their heading (UnitPass passes it in the hash byte).

Readability from afar comes first: every type has its own silhouette and
its own dominant band, so a glance tells them apart even at a few pixels:
  transport   slim hull, pointed bow, rounded stern, deck full of troops;
              small like a trade ship, no far badge
  trade ship  long pale hull (H) under coloured containers
  warship     dark, low, sharp (B), turrets with long guns, tall mast
  carrier     very long flat deck with an island and parked jets
  planes      cargo: fat body; fighter: small dart;
              transport plane: high wing, big tail
  army        a banner on a pole above a shield
Bombs and trains are the original sprites scaled up.

The HUD copies in resources/sprites/ are written too.

Run: python3 scripts/sovnation/unit_atlas.py [--preview out.png]
"""

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/atlases/unit-atlas.png"
CELL_TILES = 13
SCALE = 3
CELL = CELL_TILES * SCALE

BANDS = {"H": 230, "T": 180, "M": 130, "C": 100, "B": 70, "K": 30}










# ---------------------------------------------------------------------------
# Top-down ships and planes (bow / nose pointing RIGHT). The unit shader
# rotates them to their heading, so they must fit in the cell's inscribed
# circle (radius 19 px around the centre).
# ---------------------------------------------------------------------------

from PIL import ImageDraw


class Pix:
    """A small band canvas: paint shapes in band letters, then ink-outline."""

    def __init__(self, w: int, h: int):
        self.w, self.h = w, h
        self.px: dict[tuple[int, int], str] = {}

    def _mask(self, draw_fn) -> list[tuple[int, int]]:
        m = Image.new("1", (self.w, self.h), 0)
        draw_fn(ImageDraw.Draw(m))
        return [(x, y) for y in range(self.h) for x in range(self.w) if m.getpixel((x, y))]

    def poly(self, pts, band: str) -> None:
        for p in self._mask(lambda d: d.polygon(pts, fill=1)):
            self.px[p] = band

    def rect(self, x0, y0, x1, y1, band: str) -> None:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.px[(x, y)] = band

    def ellipse(self, x0, y0, x1, y1, band: str) -> None:
        for p in self._mask(lambda d: d.ellipse((x0, y0, x1, y1), fill=1)):
            self.px[p] = band

    def dot(self, x, y, band: str) -> None:
        self.px[(x, y)] = band

    def outline(self) -> None:
        """Every painted pixel touching empty space becomes ink."""
        edge = [
            (x, y)
            for (x, y) in self.px
            if any((x + dx, y + dy) not in self.px for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        ]
        for p in edge:
            self.px[p] = "K"

    def shade(self, band_from: str, band_to: str, side: str = "top") -> None:
        """Light from above: the hull's top inner edge takes a lighter band."""
        for (x, y), b in list(self.px.items()):
            if b != band_from:
                continue
            ny = y - 1 if side == "top" else y + 1
            if self.px.get((x, ny)) == "K":
                self.px[(x, y)] = band_to

    def image(self) -> Image.Image:
        img = Image.new("RGBA", (self.w, self.h), (0, 0, 0, 0))
        for (x, y), b in self.px.items():
            if 0 <= x < self.w and 0 <= y < self.h and b in BANDS:
                g = BANDS[b]
                img.putpixel((x, y), (g, g, g, 255))
        return img


def transport() -> Image.Image:
    """Troop transport seen from above: a slim hull with a pointed bow and a
    rounded stern, in the owner's two colours, its deck full of troops."""
    p = Pix(29, 11)
    # Rounded stern (left), straight flanks, long pointed bow (right).
    p.ellipse(0, 0, 9, 10, "T")
    p.poly([(4, 0), (19, 0), (28, 5), (19, 10), (4, 10)], "T")
    p.outline()
    p.shade("T", "H")
    # Deck: a mid-band well with rows of helmets (the embarked army).
    p.poly([(4, 3), (18, 3), (21, 5), (18, 7), (4, 7)], "B")
    for x in range(5, 19, 2):
        p.dot(x, 4, "H")
        p.dot(x + 1, 6, "H")
    # Bridge at the stern, and the bow's keel line.
    p.rect(2, 4, 3, 6, "M")
    p.rect(22, 5, 26, 5, "M")
    return p.image()


def trade_ship() -> Image.Image:
    """Long pale hull, pointed bow, rows of coloured containers, aft bridge."""
    p = Pix(35, 13)
    p.poly([(1, 1), (25, 1), (34, 6), (25, 11), (1, 11), (0, 9), (0, 3)], "H")
    p.outline()
    cols = ["T", "M", "B", "C", "T", "B", "M", "C"]
    i = 0
    for x in range(9, 26, 3):
        for y in (2, 6):
            p.rect(x, y, x + 1, y + 3, cols[i % len(cols)])
            i += 1
    p.rect(2, 2, 6, 10, "H")  # bridge
    p.rect(2, 2, 6, 2, "K")
    p.rect(3, 5, 4, 7, "M")  # funnel
    return p.image()


def warship() -> Image.Image:
    """Slender dark destroyer: sharp bow, gun turrets fore and aft."""
    p = Pix(35, 13)
    p.poly([(1, 2), (21, 1), (34, 6), (21, 11), (1, 10), (0, 8), (0, 4)], "B")
    p.outline()
    p.shade("B", "M")
    p.rect(12, 4, 18, 8, "T")  # superstructure
    p.rect(14, 5, 16, 7, "H")  # mast / radar
    p.rect(15, 6, 15, 6, "K")
    for cx, gun in ((25, 1), (20, 1), (6, -1)):
        p.ellipse(cx - 2, 4, cx + 2, 8, "C")
        p.rect(cx - 1, 6, cx, 6, "H")
        for k in range(2, 6):
            p.dot(cx + gun * k, 5, "K")
            p.dot(cx + gun * k, 7, "K")
    return p.image()


def aircraft_carrier() -> Image.Image:
    """Wide flat deck, angled runway, island on the starboard side, jets."""
    p = Pix(37, 17)
    p.poly([(1, 3), (14, 1), (30, 2), (36, 6), (36, 11), (31, 15), (1, 15), (0, 12), (0, 5)], "M")
    p.outline()
    p.shade("M", "T")
    for x in range(4, 34, 4):  # centre-line dashes
        p.rect(x, 9, x + 1, 9, "H")
    for k in range(0, 14):  # angled deck line
        p.dot(4 + k, 12 - k * 7 // 14 - 2, "H")
    p.rect(20, 12, 25, 14, "T")  # island
    p.rect(22, 13, 23, 13, "H")
    p.rect(20, 12, 25, 12, "K")
    for jx, jy in ((29, 5), (32, 8), (29, 11)):  # parked jets
        p.dot(jx, jy, "B")
        p.dot(jx - 1, jy, "B")
        p.dot(jx - 1, jy - 1, "B")
        p.dot(jx - 1, jy + 1, "B")
        p.dot(jx - 2, jy, "B")
    return p.image()


def submarine() -> Image.Image:
    """Long black cigar, a sail with dive planes, missile hatches, X-tail."""
    p = Pix(33, 11)
    p.ellipse(1, 2, 32, 8, "B")
    p.poly([(0, 1), (3, 4), (3, 6), (0, 9), (2, 5)], "B")  # tail fins
    p.outline()
    p.shade("B", "M")
    p.rect(20, 4, 23, 6, "M")  # sail
    p.rect(21, 5, 22, 5, "H")
    p.rect(21, 2, 21, 3, "K")  # sail planes
    p.rect(21, 7, 21, 8, "K")
    for x in range(8, 18, 2):
        p.dot(x, 5, "C")
    return p.image()


def cargo_plane() -> Image.Image:
    """Fat fuselage, long swept wings with four engines, wide tailplane."""
    p = Pix(27, 33)
    p.poly([(11, 16), (17, 16), (13, 1), (10, 1)], "T")  # upper wing
    p.poly([(11, 16), (17, 16), (13, 31), (10, 31)], "T")  # lower wing
    p.poly([(0, 9), (3, 9), (6, 16), (3, 23), (0, 23)], "T")  # tailplane
    p.ellipse(0, 13, 26, 19, "H")  # fuselage
    p.outline()
    for y in (5, 10, 22, 27):
        p.rect(14, y, 16, y + 1, "M")
    p.rect(22, 15, 23, 17, "C")  # cockpit
    return p.image()


def fighter_jet() -> Image.Image:
    """Delta-wing dart with a bubble canopy and twin fins."""
    p = Pix(21, 19)
    p.poly([(20, 9), (5, 1), (3, 1), (5, 9), (3, 17), (5, 17)], "T")
    p.poly([(0, 5), (4, 7), (4, 11), (0, 13)], "T")  # tail
    p.rect(1, 8, 17, 10, "H")  # fuselage
    p.outline()
    p.rect(12, 9, 14, 9, "C")  # canopy
    p.dot(15, 9, "C")
    return p.image()


def transport_plane() -> Image.Image:
    """High straight wing with four propellers, T-tail, boxy body."""
    p = Pix(27, 35)
    p.rect(13, 1, 17, 33, "T")  # straight wing
    p.rect(0, 10, 3, 24, "T")  # T-tail
    p.ellipse(0, 14, 26, 20, "H")
    p.outline()
    for y in (6, 11, 23, 28):
        p.rect(18, y, 19, y + 1, "M")
        p.rect(20, y - 1, 20, y + 2, "K")  # spinning prop
    p.rect(22, 16, 23, 18, "C")
    return p.image()


def atom_bomb() -> Image.Image:
    """Fat bomb seen from above: rounded body, nose cap, two tail fins."""
    p = Pix(19, 11)
    p.poly([(0, 0), (5, 3), (5, 7), (0, 10), (2, 5)], "B")  # fins
    p.ellipse(3, 2, 18, 8, "T")
    p.outline()
    p.shade("T", "H")
    p.rect(14, 4, 16, 6, "M")  # nose cap
    p.rect(8, 4, 9, 6, "C")  # band
    return p.image()


def hydrogen_bomb() -> Image.Image:
    """Bigger, pale bomb with a dark double band and four fins."""
    p = Pix(27, 15)
    p.poly([(0, 0), (8, 4), (8, 10), (0, 14), (3, 7)], "B")
    p.ellipse(4, 2, 26, 12, "H")
    p.outline()
    p.rect(11, 3, 12, 11, "C")
    p.rect(15, 3, 16, 11, "C")
    p.rect(21, 5, 23, 9, "T")  # nose
    return p.image()


def mirv() -> Image.Image:
    """Long rocket whose fat head carries three warheads."""
    p = Pix(27, 13)
    p.poly([(0, 1), (6, 4), (6, 8), (0, 11), (2, 6)], "B")
    p.rect(3, 4, 18, 8, "T")  # body
    p.ellipse(15, 1, 26, 11, "M")  # bus
    p.outline()
    p.shade("T", "H")
    for y in (3, 6, 9):
        p.rect(20, y - 1, 22, y, "H")  # warheads
    p.rect(8, 5, 12, 7, "C")
    return p.image()


def sam_missile() -> Image.Image:
    """Thin interceptor dart with cruciform fins and a hot exhaust."""
    p = Pix(15, 7)
    p.poly([(1, 0), (4, 2), (4, 4), (1, 6)], "B")
    p.rect(2, 2, 13, 4, "T")
    p.outline()
    p.rect(12, 3, 13, 3, "H")
    p.rect(5, 3, 10, 3, "H")
    return p.image()


def mirv_warhead() -> Image.Image:
    """Small re-entry cone."""
    p = Pix(11, 7)
    p.poly([(0, 0), (10, 3), (0, 6)], "T")
    p.outline()
    p.rect(2, 3, 6, 3, "H")
    return p.image()


def army() -> Image.Image:
    """A marching formation seen from above: ranks of helmets behind a banner."""
    p = Pix(23, 19)
    p.poly([(2, 1), (17, 1), (21, 5), (21, 13), (17, 17), (2, 17), (0, 15), (0, 3)], "M")
    p.outline()
    for row, y in enumerate(range(4, 16, 3)):
        for x in range(3 + (row % 2), 17, 3):
            p.rect(x, y, x + 1, y + 1, "H")
            p.dot(x + 1, y + 1, "T")
    p.rect(18, 7, 20, 11, "T")  # banner
    p.rect(18, 8, 19, 9, "H")
    p.rect(20, 6, 20, 12, "K")  # pole
    return p.image()


def train_engine() -> Image.Image:
    """Locomotive from above: long roof, cab windows at the front."""
    p = Pix(15, 7)
    p.rect(0, 0, 14, 6, "T")
    p.outline()
    p.rect(1, 3, 10, 3, "H")
    p.rect(11, 1, 13, 5, "C")
    return p.image()


def train_carriage() -> Image.Image:
    p = Pix(13, 7)
    p.rect(0, 0, 12, 6, "M")
    p.outline()
    p.rect(1, 3, 11, 3, "H")
    return p.image()


def train_carriage_loaded() -> Image.Image:
    p = Pix(13, 7)
    p.rect(0, 0, 12, 6, "M")
    p.outline()
    p.rect(1, 1, 5, 5, "T")
    p.rect(7, 1, 11, 5, "B")
    return p.image()


TOPDOWN = {
    "transport": transport,
    "trade": trade_ship,
    "warship": warship,
    "carrier": aircraft_carrier,
    "submarine": submarine,
    "cargo": cargo_plane,
    "fighter": fighter_jet,
    "tplane": transport_plane,
}


# Far-zoom badges (atlas row 1): a shaded disc in the owner's colours with
# a bold glyph, so units stay recognisable when the map is zoomed out and
# the side views shrink to slivers. 11x11 masks, drawn at 2 px per cell.
GLYPHS = {
    "transport": """
...........
.XXXXXXXX..
.X.X.X.XXX.
.XXXXXXXXX.
.X.X.X.XXX.
.XXXXXXXXX.
.X.X.X.XXX.
.XXXXXXXX..
...........
...........
...........
""",
    "trade": """
...........
...........
XXXXXXXX...
X.X.X.XXXX.
XXXXXXXXXXX
X.X.X.XXXX.
XXXXXXXX...
...........
...........
...........
...........
""",
    "warship": """
...........
...........
XXXXXXX....
XXX.XXXXXX.
X.X.XXX.XXX
XXX.XXXXXX.
XXXXXXX....
...........
...........
...........
...........
""",
    "submarine": """
...........
...........
...........
X...XXX....
XXXXXXXXXX.
X.XXXXXXXXX
XXXXXXXXXX.
X..........
...........
...........
...........
""",
    "carrier": """
...........
XXXXXXXXX..
X.X.XXXXXX.
XXXXXXXXXXX
XXXXXX.XXXX
XXX.XXXXXXX
XXXXXXXXXX.
XXXXXXXXX..
...........
...........
...........
""",
    "cargo_plane": """
......X....
......XX...
......XX...
X.....XX...
XX..XXXXXX.
XXXXXXXXXXX
XX..XXXXXX.
X.....XX...
......XX...
......XX...
......X....
""",
    "fighter": """
...........
...XX......
...XXX.....
X..XXXX....
XX.XXXXXX..
XXXXXXXXXXX
XX.XXXXXX..
X..XXXX....
...XXX.....
...XX......
...........
""",
    "transport_plane": """
.......X...
.......X...
.......X...
XX.....X...
X..XXXXXXX.
XXXXXXXXXXX
X..XXXXXXX.
XX.....X...
.......X...
.......X...
.......X...
""",
    "army": """
...........
XXXXXXX.X..
X.X.X.XXXX.
XXXXXXXXXX.
X.X.X.XXXX.
XXXXXXXXXX.
X.X.X.XX...
XXXXXXX....
...........
...........
...........
""",
}

BADGES = {
    1: "trade",
    2: "warship",
    3: "carrier",
    4: "submarine",
    5: "cargo_plane",
    6: "fighter",
    7: "transport_plane",
    14: "army",
}


def badge(glyph: str) -> Image.Image:
    """A 39 px disc (T inside, B ring, K rim) with a glyph pointing right."""
    img = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    c = (CELL - 1) / 2
    r = 17.5
    for y in range(CELL):
        for x in range(CELL):
            d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if d > r:
                continue
            # Round symmetric shading: the badge turns with the unit.
            if d > r - 2.2:
                g = BANDS["K"]
            elif d > r - 5:
                g = BANDS["B"]
            else:
                g = BANDS["T"]
            img.putpixel((x, y), (g, g, g, 255))
    rows = [r for r in glyph.strip("\n").splitlines() if "X" in r]
    left = min(r.index("X") for r in rows)
    rows = [r[left : max(len(q.rstrip(".")) for q in rows)] for r in rows]
    ox = int(c - len(rows[0]) + 1)
    oy = int(c - len(rows) + 1)
    mask = set()
    for gy, row in enumerate(rows):
        for gx, ch in enumerate(row):
            if ch == "X":
                for dy in range(2):
                    for dx in range(2):
                        mask.add((ox + gx * 2 + dx, oy + gy * 2 + dy))
    # Ink outline around the glyph, then the glyph itself.
    for x, y in list(mask):
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if (nx, ny) not in mask:
                g = BANDS["K"]
                img.putpixel((nx, ny), (g, g, g, 255))
    for x, y in mask:
        g = BANDS["H"]
        img.putpixel((x, y), (g, g, g, 255))
    return img


# Atlas column order: must match UNIT_ORDER in UnitPass.ts.
# Entries are art strings, or ints = column of the original 12-cell atlas.
COLUMNS = [
    transport,
    trade_ship,
    warship,
    aircraft_carrier,
    submarine,
    cargo_plane,
    fighter_jet,
    transport_plane,
    atom_bomb,
    hydrogen_bomb,
    mirv,
    sam_missile,
    7,  # shell: a round dot, the original sprite
    mirv_warhead,
    army,
    train_engine,
    train_carriage,
    train_carriage_loaded,
]


def art(rows: str) -> Image.Image:
    lines = [r for r in rows.strip("\n").splitlines()]
    w = max(len(r) for r in lines)
    img = Image.new("RGBA", (w, len(lines)), (0, 0, 0, 0))
    for y, r in enumerate(lines):
        for x, ch in enumerate(r):
            if ch in BANDS:
                g = BANDS[ch]
                img.putpixel((x, y), (g, g, g, 255))
    return img


def build() -> Image.Image:
    src = Image.open(ROOT / "scripts/sovnation/unit-atlas-src.png").convert("RGBA")
    # Row 0: close-up sprites. Row 1: far-zoom badges (or the same sprite
    # for units that have none).
    out = Image.new("RGBA", (CELL * len(COLUMNS), CELL * 2), (0, 0, 0, 0))
    for col, entry in enumerate(COLUMNS):
        if col in BADGES:
            b = badge(GLYPHS[BADGES[col]])
            out.paste(b, (col * CELL, CELL), b)
        if isinstance(entry, int):
            cell = src.crop(
                (entry * CELL_TILES, 0, (entry + 1) * CELL_TILES, CELL_TILES)
            ).resize((CELL, CELL), Image.NEAREST)
            out.paste(cell, (col * CELL, 0))
            if col not in BADGES:
                out.paste(cell, (col * CELL, CELL))
            continue
        sprite = entry() if callable(entry) else art(entry)
        assert sprite.width <= CELL and sprite.height <= CELL, (col, sprite.size)
        x = col * CELL + (CELL - sprite.width) // 2
        y = (CELL - sprite.height) // 2
        if callable(entry):
            # Rotated sprites must stay inside the cell's inscribed circle.
            c = (CELL - 1) / 2
            for sy in range(sprite.height):
                for sx in range(sprite.width):
                    if sprite.getpixel((sx, sy))[3]:
                        d = ((x - col * CELL + sx - c) ** 2 + (y + sy - c) ** 2) ** 0.5
                        assert d <= 19.4, (col, sx, sy, d)
        out.paste(sprite, (x, y), sprite)
    return out


def preview(atlas: Image.Image, path: str) -> None:
    """Sprites in sample colours, near (x4) and far (one cell = 13-28 px)."""
    terr, border = (196, 92, 84), (92, 34, 40)

    def mix(a, b, t):
        return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

    def tint(g: int):
        if g > 210:
            return mix(terr, (255, 255, 255), 0.35)
        if g > 150:
            return terr
        if g > 115:
            return mix(terr, border, 0.5)
        if g > 85:
            return mix(terr, border, 0.25)
        if g > 50:
            return border
        return tuple(int(c * 0.35) for c in border)

    n = atlas.width // CELL
    sea = (34, 58, 92)
    col = Image.new("RGB", atlas.size, sea)
    px = atlas.load()
    cp = col.load()
    for y in range(atlas.height):
        for x in range(atlas.width):
            r, g, b, a = px[x, y]
            if a > 0:
                cp[x, y] = tint(r)
    near = Image.new("RGB", (CELL * 4 * 6, (CELL * 4 + 40) * ((n + 5) // 6)), sea)
    for i in range(n):
        cell = col.crop((i * CELL, 0, (i + 1) * CELL, CELL))
        far = col.crop((i * CELL, CELL, (i + 1) * CELL, CELL * 2))
        ox = (i % 6) * CELL * 4
        oy = (i // 6) * (CELL * 4 + 40)
        near.paste(cell.resize((CELL * 2, CELL * 2), Image.NEAREST), (ox, oy))
        near.paste(far.resize((CELL * 2, CELL * 2), Image.NEAREST), (ox + CELL * 2, oy))
        for k, size in enumerate((16, 22, 30)):
            near.paste(far.resize((size, size), Image.BOX), (ox + k * 40, oy + CELL * 4 + 6))
    near.save(path)


def main() -> None:
    atlas = build()
    if "--preview" in sys.argv:
        preview(atlas, sys.argv[sys.argv.index("--preview") + 1])
        return
    atlas.save(OUT, optimize=True)
    print("wrote", OUT, atlas.size)
    # HUD copies (attack list etc.), one art pixel per pixel, tightly cropped.
    for name, make in (
        ("transportship", transport),
        ("tradeship", trade_ship),
        ("warship", warship),
        ("aircraftcarrier", aircraft_carrier),
        ("submarine", submarine),
        ("cargoplane", cargo_plane),
        ("fighterjet", fighter_jet),
        ("transportplane", transport_plane),
        ("army", army),
    ):
        make().save(ROOT / f"resources/sprites/{name}.png", optimize=True)


if __name__ == "__main__":
    main()
