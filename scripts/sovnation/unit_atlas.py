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
Ships and planes are drawn in side view facing RIGHT; the shader mirrors
them when they travel left.

Readability from afar comes first: every type has its own silhouette and
its own dominant band, so a glance tells them apart even at a few pixels:
  transport   squat landing barge, a row of helmets, tall bow ramp (T)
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

TRANSPORT = """
.......................KK.
......................KHK.
...KK.KK.KK.KK.KK.KK.KHTK.
..KHHKHHKHHKHHKHHKHHKKHTK.
..KCCKCCKCCKCCKCCKCCKKHTK.
KKKKKKKKKKKKKKKKKKKKKKHTKK
KHHHHHHHHHHHHHHHHHHHHHHHHK
KTTTTTTTTTTTTTTTTTTTTTTTTK
KTTMTTTTMTTTTMTTTTMTTTTTK.
.KBBBBBBBBBBBBBBBBBBBBBBK.
..KKKKKKKKKKKKKKKKKKKKKK..
"""

TRADE_SHIP = """
.KKKK..............................
.KMMK..............................
.KKKKK.............................
KHHHHK..KKKKKKKKKKKKKKKKKKKKKKK....
KHCHCK..KTTTKMMMKBBBKTTTKMMMKBK....
KHHHHK..KTTTKMMMKBBBKTTTKMMMKBK....
KHCHCKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK
KHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHK
.KHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHK.
..KBBBBBBBBBBBBBBBBBBBBBBBBBBBBBK..
...KKKKKKKKKKKKKKKKKKKKKKKKKKKKK...
"""

WARSHIP = """
.................K...................
................KTK..................
................KHK..................
...............KKKKK.................
..............KBBHBBK................
...KKK........KBBBBBK.......KKK......
KKKBBBK.....KKBBBBBBBKK....KBBBKKKKKK
..KBBBBK...KBBBBBBBBBBBK..KBBBBK.....
KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK
KCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCK.
.KTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTK..
..KBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBK...
...KKKKKKKKKKKKKKKKKKKKKKKKKKKKKK....
"""

AIRCRAFT_CARRIER = """
............................KKKK.......
............................KBTK.......
...........................KKBBKK......
....KK......KK.............KBHHBK......
...KHHK....KHHK............KBBBBK......
KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK
KCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCK
KHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHK
.KTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTK.
..KBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBK..
...KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK...
"""

# Long, low, rounded black cigar barely above the water: a sail (fin)
# with dive planes, a missile hatch row, a vertical rudder at the stern.
SUBMARINE = """
...............KKK.............
..............KBBBK............
.............KKBHBKK...........
.............KBBBBBK...........
.KK......KKKKKBBBBBKKKKKKKK....
KBK...KKKBBBBBBBBBBBBBBBBBBKKK.
KBBKKKBBBCBBCBBCBBBBBBBBBBBBBBK
KTBBBBBBBBBBBBBBBBBBBBBBBBBBBHK
KBK..KKKMMMMMMMMMMMMMMMMMMMMKK.
.KK.....KKKKKKKKKKKKKKKKKKKK...
"""

CARGO_PLANE = """
.KKK.....................
.KTTK....................
.KTTTK...................
.KTTTTKKKKKKKKKKKKKKKKK..
KHHHHHHHHHHHHHHHHHHHHHHKK
KTTTTTTTTTTTTTTTTTTTTTTCK
.KBBBBBBBBKMMMKBBBBBBBBK.
..KKKKKKKKKMMKKKKKKKKKK..
..........KMMK...........
..........KKKK...........
"""

FIGHTER_JET = """
KK.................
KTK................
KTTKKKKKKKKKK......
KHHHHHHHHHHHHKKK...
KTTTTTTTTTTTTCCCKK.
.KKBBBBMMMBBBBBBBK.
...KKKKKMMKKKKKKK..
........KK.........
"""

TRANSPORT_PLANE = """
KKK..........................
KTTK.........................
KTTTK.....KKKKKKKKKKK........
KTTTTK...KMMMMMMMMMMMK.......
KTTTTTKKKKKKKKKKKKKKKKKKKKK..
.KHHHHHHHHHHHHHHHHHHHHHHHHHKK
..KTTTTTTTTTTTTTTTTTTTTTTTCCK
...KBBBBBBBBBBBBBBBBBBBBBBBBK
....KKKKKKKKKKKKKKKKKKKKKKKK.
"""

ARMY = """
.KK..............
.KHKKKKKKKKKKK...
.KHKTTTTTTTTTTK..
.KHKTHHTTTTTTTTK.
.KHKTTTTTTTTTTK..
.KHKMMMMMMMMMK...
.KHKKKKKKKKKK....
.KHK.............
KKHKKKKKK........
KBBBBBBBK........
KBTTTTTBK........
KBTHHHTBK........
KBTTTTTBK........
.KBTTTBK.........
..KBTBK..........
...KBK...........
....K............
"""

# Far-zoom badges (atlas row 1): a shaded disc in the owner's colours with
# a bold glyph, so units stay recognisable when the map is zoomed out and
# the side views shrink to slivers. 11x11 masks, drawn at 2 px per cell.
GLYPHS = {
    "transport": """
...X.X.X...
..XXXXXXX..
..XXXXXXX..
...........
X.........X
XXXXXXXXXXX
XXXXXXXXXXX
.XXXXXXXXX.
..XXXXXXX..
...........
...........
""",
    "trade": """
...........
.XXXXXXXXX.
.X..X.X..X.
.XXXXXXXXX.
.X..X.X..X.
.XXXXXXXXX.
...........
X.........X
XXXXXXXXXXX
.XXXXXXXXX.
...........
""",
    "warship": """
.....X.....
....XXX....
.....X.....
..XXXXXXX..
.....X.....
.....X.....
X....X....X
XX...X...XX
.XX..X..XX.
..XXXXXXX..
....XXX....
""",
    "submarine": """
...........
....XX.....
....XX.....
...XXXX....
.XXXXXXXXX.
XXXXXXXXXXX
.XXXXXXXXX.
...........
.X.X.X.X.X.
...........
...........
""",
    "carrier": """
.....X.....
....XXX....
.XXXXXXXXX.
.....X.....
....XXX....
...........
XXXXXXXXXXX
XXXXXXXXXXX
.XXXXXXXXX.
...........
...........
""",
    "cargo_plane": """
.....X.....
....XXX....
....XXX....
.XXXXXXXXX.
XXXXXXXXXXX
....XXX....
....XXX....
....XXX....
...XXXXX...
...........
...........
""",
    "fighter": """
.....X.....
.....X.....
....XXX....
....XXX....
...XXXXX...
..XXXXXXX..
.XXXXXXXXX.
XXX.XXX.XXX
....XXX....
...X...X...
...........
""",
    "transport_plane": """
.....X.....
....XXX....
XXXXXXXXXXX
XXXXXXXXXXX
....XXX....
...X...X...
...XX.XX...
...X...X...
....XXX....
...XXXXX...
...........
""",
    "army": """
.X.........
.XXXXXXX...
.XXXXXXXX..
.XXXXXXX...
.X.........
.X.........
.X..XXXXX..
.X..XXXXX..
.X...XXX...
.X....X....
...........
""",
}

BADGES = {
    0: "transport",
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
    """A 39 px shaded disc (T, lit H on top, B below, K rim) with a glyph."""
    img = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    c = (CELL - 1) / 2
    r = 17.5
    for y in range(CELL):
        for x in range(CELL):
            d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if d > r:
                continue
            if d > r - 2.2:
                g = BANDS["K"]
            elif y < c - 9 and d > r - 6:
                g = BANDS["H"]
            elif y > c + 8 and d > r - 6:
                g = BANDS["B"]
            else:
                g = BANDS["T"]
            img.putpixel((x, y), (g, g, g, 255))
    rows = [r for r in glyph.strip("\n").splitlines()]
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
    TRANSPORT,
    TRADE_SHIP,
    WARSHIP,
    AIRCRAFT_CARRIER,
    SUBMARINE,
    CARGO_PLANE,
    FIGHTER_JET,
    TRANSPORT_PLANE,
    3,  # atom bomb
    4,  # hydrogen bomb
    5,  # MIRV
    6,  # SAM missile
    7,  # shell
    8,  # MIRV warhead
    ARMY,
    9,  # train engine
    10,  # train carriage
    11,  # train carriage loaded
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
        sprite = art(entry)
        assert sprite.width <= CELL and sprite.height <= CELL, (col, sprite.size)
        x = col * CELL + (CELL - sprite.width) // 2
        y = (CELL - sprite.height) // 2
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
    for name, rows in (
        ("transportship", TRANSPORT),
        ("tradeship", TRADE_SHIP),
        ("warship", WARSHIP),
        ("aircraftcarrier", AIRCRAFT_CARRIER),
        ("submarine", SUBMARINE),
        ("cargoplane", CARGO_PLANE),
        ("fighterjet", FIGHTER_JET),
        ("transportplane", TRANSPORT_PLANE),
        ("army", ARMY),
    ):
        art(rows).save(ROOT / f"resources/sprites/{name}.png", optimize=True)


if __name__ == "__main__":
    main()
