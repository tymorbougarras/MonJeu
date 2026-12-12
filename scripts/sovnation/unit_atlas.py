"""Build resources/atlases/unit-atlas.png: SovNation's mobile-unit sprites.

The atlas keeps OpenFront's layout (12 columns, one 13-tile cell per unit
type, see UnitPass.ts) but draws each cell at SCALE art pixels per map tile,
so the ships can carry real detail. The unit shader samples by UV, so the
resolution is free.

Sprites are grayscale; unit.frag.glsl recolours the bands with the owner's
colours:
  230 H highlight (boats only) -> territory colour lightened
  180 T territory colour
  130 M mid (territory/border blend)
  100 C centre accent (warship: blinks black when retreating)
   70 B border colour
   30 K ink outline (boats only) -> border colour darkened
Ships are drawn in side view facing RIGHT; the shader mirrors them when they
sail left. Non-boat sprites (bombs, trains…) are the original sprites scaled
up, so they look exactly as before.

The HUD copies in resources/sprites/ are written too.

Run: python3 scripts/sovnation/unit_atlas.py
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/atlases/unit-atlas.png"
CELL_TILES = 13
SCALE = 3
CELL = CELL_TILES * SCALE
COLS = 12

BANDS = {"H": 230, "T": 180, "M": 130, "C": 100, "B": 70, "K": 30}

# Landing craft: troops' helmets on deck, wheelhouse aft, bow ramp forward.
TRANSPORT = """
........K.K.K.K.K....
.KKK...KHKHKHKHKHK...
KHHHK..KMKMKMKMKMK...
KTCTKKKKKKKKKKKKKKKK.
KHHHHHHHHHHHHHHHHHHHK
KTTTTTTTTTTTTTTTTTTTK
KTTMTTMTTMTTMTTMTTTK.
.KBBBBBBBBBBBBBBBBK..
..KKKKKKKKKKKKKKKK...
"""

# Cargo ship: bridge and funnel aft, stacked containers, raked bow.
TRADE_SHIP = """
.KK......................
KHHK.....................
KCCK.....................
KKKKK..KKKKKKKKKKKKKK....
KHHHK..KHHKMMKHHKMMKK....
KTMTK..KTTKCCKTTKCCKK....
KKKKKKKKKKKKKKKKKKKKKKKKK
KHHHHHHHHHHHHHHHHHHHHHHHK
.KTTTTTTTTTTTTTTTTTTTTTK.
..KBBBBBBBBBBBBBBBBBBBK..
...KKKKKKKKKKKKKKKKKKK...
"""

# Destroyer: two gun turrets, bridge, mast with a pennant.
WARSHIP = """
...............KKK...............
..............KHHK...............
..............KK.................
..............KTK................
...........KKKKTKKKK.............
..........KHHHHHHHHHK............
.....KKK..KTTCCTTCCTK...KKKK.....
....KHHHK.KTTTTTTTTTK..KHHHHKKKK.
....KTCTKKKKKKKKKKKKKKKKTTCTK....
KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK
KHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHK
.KTTTTTTMTTTTTTTTTTTTMTTTTTTTTTK.
..KBBBBBBBBBBBBBBBBBBBBBBBBBBBK..
...KKKKKKKKKKKKKKKKKKKKKKKKKKK...
"""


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


def main() -> None:
    # The original 13px atlas is kept as the source of the non-boat sprites.
    src = Image.open(ROOT / "scripts/sovnation/unit-atlas-src.png").convert("RGBA")
    out = Image.new("RGBA", (CELL * COLS, CELL), (0, 0, 0, 0))
    for col in range(COLS):
        cell = src.crop((col * CELL_TILES, 0, (col + 1) * CELL_TILES, CELL_TILES))
        out.paste(cell.resize((CELL, CELL), Image.NEAREST), (col * CELL, 0))
    for col, rows in ((0, TRANSPORT), (1, TRADE_SHIP), (2, WARSHIP)):
        sprite = art(rows)
        blank = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
        out.paste(blank, (col * CELL, 0))
        x = col * CELL + (CELL - sprite.width) // 2
        y = (CELL - sprite.height) // 2
        out.paste(sprite, (x, y), sprite)
    out.save(OUT, optimize=True)
    print("wrote", OUT, out.size)
    # HUD copies (attack list etc.), one art pixel per pixel, tightly cropped.
    for name, rows in (
        ("transportship", TRANSPORT),
        ("tradeship", TRADE_SHIP),
        ("warship", WARSHIP),
    ):
        art(rows).save(ROOT / f"resources/sprites/{name}.png", optimize=True)


if __name__ == "__main__":
    main()
