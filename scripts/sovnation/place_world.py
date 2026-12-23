"""The houses and the monuments of the world: every part of it builds its towns
its own way (see place_kit.py, and src/client/render/gl/places/Styles.ts for
who builds what, and in which colours).

A country's colour is only ever an accent here: a flag, a door, an awning."""

import math

from place_kit import Plot, both, door, windows

# ------------------------------------------------------------------- houses


def hall_house(w=9, d=6, h=4, rise=3, *, along="x", roof="roof", wall="wall", accent=True, over=1):
    """The plain house of most countries; its door in the country's colour."""

    def model(f=0):
        p = Plot(w, d, h + rise + 4)
        p.box(1, 1, 0, w - 2, d - 2, h, roof, wall, front=both(door(w // 2, 2, 1, "main" if accent else "door"), windows(2, 2, 2, 9)))
        p.gable(1, 1, h, w - 2, d - 2, rise, roof, wall, along=along, over=over if along == "x" else 0)
        return p

    return model


def canal(f=0):
    """Three narrow houses with stepped gables."""
    p = Plot(13, 7, 20)
    for i, (c, r, h) in enumerate((("brick", "roof", 9), ("wall2", "roof2", 11), ("wall", "roof", 8))):
        x = i * 4 + (i > 0)
        p.box(x, 0, 0, 4, 6, h, r, c, front=both(door(x + 1 + i % 2, 2, 1, "main" if i == 1 else "door"), windows(x + 1, 3, 2, 3)))
        for k, z in ((0, 1), (1, 2), (2, 2), (3, 1)):
            for q in range(z):
                p.dot(x + k, 6, h + 1 + q, "white" if q == z - 1 else c, 0.6)
    return p


def timber(f=0):
    """White plaster, black beams, a steep roof."""
    p = Plot(10, 7, 16)
    beams = lambda x, z: ("wood", 0.3) if z in (3, 6) or x in (1, 4, 8) or (z in (1, 4) and x in (3, 6)) else None
    p.box(1, 1, 0, 8, 5, 7, "roof", "white", front=both(door(5, 2, 2, "main"), beams))
    p.gable(1, 1, 7, 8, 5, 5, "roof", "white", along="x", over=1)
    return p


def chalet(f=0):
    """A wide low gable over balconies."""
    p = Plot(11, 8, 14)
    p.box(1, 1, 0, 9, 6, 6, "roof", "wood", front=both(lambda x, z: ("white", 0.5) if z < 2 else None, lambda x, z: ("main", 0.6) if z == 3 and x % 2 else None, windows(3, 4, 2, 9)))
    p.gable(0, 0, 6, 11, 8, 3, "roof", "wood", along="y")
    return p


def cubes(domed=False):
    """White cubes piled on a slope; blue domes."""

    def model(f=0):
        p = Plot(11, 8, 14)
        p.box(0, 0, 0, 6, 4, 6, "flat", "wall", front=windows(1, 3, 3, 9))
        p.box(5, 1, 0, 6, 5, 4, "flat", "wall", front=both(door(8, 2, 1, "door"), windows(6, 2, 4, 9)))
        p.box(1, 4, 0, 5, 4, 3, "flat", "wall", front=both(door(3, 2, 1, "main"), windows(1, 1, 9, 9)))
        if domed:
            p.dome(8, 3.5, 4, 2.4, "copper")
        else:
            p.box(1, 1, 6, 2, 2, 1, "copper", "copper")
        return p

    return model


def stacked(f=0):
    """A hillside of little boxes in every colour."""
    p = Plot(13, 9, 16)
    for x, y, w, h, c in ((0, 0, 5, 9, "wall"), (5, 0, 4, 11, "wall2"), (9, 1, 4, 8, "copper"), (1, 3, 4, 6, "brick"), (5, 4, 5, 5, "wall"), (9, 5, 4, 4, "roof"), (2, 6, 4, 3, "wall2")):
        p.box(x, y, 0, w, 3, h, "flat", c, front=windows(x + 1, h - 2, 2, 9))
    p.dot(7, 7, 6, "main", 0.7)
    return p


def mud(f=0):
    """Rounded mud brick, its beams sticking out."""
    p = Plot(9, 7, 14)
    p.box(0, 1, 0, 8, 5, 6, "wall", "wall", front=both(door(3, 3, 2), lambda x, z: ("wood", 0.35) if z == 4 and x % 2 else None))
    for x, y in ((0, 1), (7, 1), (0, 5), (7, 5), (4, 5)):
        p.box(x, y, 6, 1, 1, 1 + (x == 4), "wall", "wall")
    p.box(5, 1, 6, 3, 3, 3, "wall2", "wall2", front=door(6, 2, 1, "main"))
    return p


def hut(f=0):
    """A round hut under a cone of thatch."""
    p = Plot(7, 7, 12)
    p.round(3.5, 3.5, 0, 2.4, 3, "wall", "wall", front=lambda x, z: "door" if x == 3 and z < 2 else None)
    p.cone(3.5, 3.5, 3, 3.6, 3, "roof")
    return p


def huts(f=0):
    """A family's three huts round their yard."""
    p = Plot(16, 11, 9)
    for x, y, r in ((8, 2.5, 2.1), (2.8, 7, 2), (12.8, 7.5, 2.2)):
        p.round(x, y, 0, r - 0.3, 3, "wall", "wall", front=lambda i, z, x=x: "main" if i == int(x) and z < 2 else None)
        p.cone(x, y, 3, r + 0.7, 2, "roof")
    for i in range(3, 12, 2):
        p.dot(i, 10, 1, "wood", 0.4)
    return p


def stilt(f=0):
    """Teak on stilts, a steep swept roof."""
    p = Plot(10, 7, 16)
    for x in (1, 4, 8):
        for z in range(3):
            p.dot(x, 6, z, "wood", 0.3)
            p.cast(x, 5, z)
    p.box(1, 1, 3, 8, 4, 4, "roof", "wood", front=both(windows(2, 5, 2, 9), door(5, 6, 1, "main")))
    p.gable(1, 1, 7, 8, 4, 5, "roof", "wood", along="x", over=1)
    for x in (0, 9):
        p.dot(x, 3, 12, "gold", 0.7)
    return p


def _tent(p, cx, y, half, wall, door="main"):
    """A round felt tent: a drum with a band, a low roof, its smoke hole."""
    for z in range(wall):
        for x in range(-half, half + 1):
            band = z == wall - 1
            name = door if x == 0 and z < wall - 1 else "copper" if band else "white"
            p.dot(cx + x, y, z, name, 0.66 - 0.3 * (x + half) / (2 * half))
            p.cast(cx + x, y - 1, z)
    rise = max(2, half // 2 + 1)
    for k in range(rise + 1):
        w = int(round((half + 1) * (1 - (k / (rise + 1)) ** 1.6)))
        for x in range(-w, w + 1):
            lit = 0.86 - 0.32 * (x + w) / max(1, 2 * w)
            p.dot(cx + x, y, wall + k, "white", lit)
    p.dot(cx, y, wall + rise, "wood", 0.5)


def yurt(f=0):
    p = Plot(9, 6, 9)
    _tent(p, 4, 5, 3, 3)
    return p


def court_house(f=0):
    """Four low wings round a yard."""
    p = Plot(13, 11, 10)
    p.box(3, 3, 0, 7, 5, 0, "paving", "stone", light=0.6)
    p.box(0, 0, 0, 13, 3, 4, "roof", "wall")
    p.gable(0, 0, 4, 13, 3, 2, "roof", "wall", along="x")
    for x in (0, 10):
        p.box(x, 3, 0, 3, 5, 3, "roof", "wall")
        p.gable(x, 3, 3, 3, 5, 2, "roof", "wall", along="y")
    p.box(0, 8, 0, 13, 3, 3, "roof", "wall", front=both(door(6, 3, 1, "red"), windows(1, 1, 3, 9)))
    p.gable(0, 8, 3, 13, 3, 2, "roof", "wall", along="x")
    p.tree(6.5, 5.5, 1.4, "leaf2", 1)
    return p


def bungalow(f=0):
    """A low house, a car, a pool on the lawn."""
    p = Plot(14, 8, 9)
    p.box(0, 0, 0, 14, 8, 0, "grass", "grass", light=0.58, shadow=False)
    p.box(1, 1, 0, 8, 4, 3, "roof", "wall", front=both(door(4, 2, 1, "main"), windows(2, 1, 4, 9)))
    p.gable(1, 1, 3, 8, 4, 2, "roof", "wall", along="x", over=0)
    p.box(10, 2, 0, 3, 3, 0, "water", "water", light=0.74, shadow=False)
    p.box(8, 6, 0, 2, 1, 1, "main", "side")
    return p


def boxy(roof, wall):
    """The far north: a bright box on a rock, snow on its roof."""

    def model(f=0):
        p = Plot(7, 6, 11)
        p.box(1, 1, 0, 5, 4, 4, roof, wall, front=both(door(3, 2, 1, "white"), windows(2, 2, 2, 9, material="white")))
        p.gable(1, 1, 4, 5, 4, 3, roof, wall, along="y")
        return p

    return model


def haveli(f=0):
    """Carved sandstone round a terrace, a kiosk on the corner."""
    p = Plot(11, 8, 16)
    arches = lambda x, z: ("window", 0.35) if z in (1, 2, 5, 6) and x % 2 == 1 else None
    p.box(0, 1, 0, 11, 6, 8, "flat", "wall", front=both(door(5, 3, 1, "main"), arches))
    for x in (1.5, 9.5):
        p.round(x, 2.5, 8, 1.2, 2, "wall2", "wall2")
        p.dome(x, 2.5, 10, 1.7, "copper")
    return p


def longhouse(f=0):
    """A great thatched roof down to the ground."""
    p = Plot(13, 8, 13)
    p.box(1, 2, 0, 11, 4, 3, "roof", "wood", front=door(6, 2, 1, "main"))
    p.gable(1, 1, 3, 11, 6, 7, "roof", "roof", along="x", over=1)
    return p


def row(walls, h=8, roof="flat"):
    """A street of brownstones, each with its stoop and cornice."""

    def model(f=0):
        n = len(walls)
        p = Plot(n * 4, 7, 16)
        for i, c in enumerate(walls):
            x, tall = i * 4, h + (i * 5) % 3
            p.box(x, 0, 0, 4, 6, tall, roof, c, front=both(door(x + 1, 2, 1, "main" if i == 1 else "door"), lambda a, z, t=tall: ("white", 0.5) if z == t - 1 else None, windows(x + 1, 3, 2, 3)))
        return p

    return model


def windtower(f=0):
    """The gulf: a pale house cooled by its tower."""
    p = Plot(11, 8, 17)
    p.box(0, 0, 0, 11, 7, 5, "flat", "wall", front=both(door(3, 3, 1, "main"), windows(6, 2, 2, 9)))
    p.box(6, 1, 5, 4, 4, 7, "wall2", "wall2", front=lambda x, z: ("window", 0.3) if z >= 8 and z < 11 and x in (7, 8) else None)
    return p


# --------------------------------------------------------------- monuments


def clocktower(f=0):
    """A gothic hall on the river and its great clock."""
    p = Plot(27, 12, 44)
    ribs = lambda x, z: ("window", 0.4) if x % 2 and z % 4 in (1, 2) else None
    p.box(0, 4, 0, 19, 7, 9, "roof2", "wall2", front=ribs)
    p.gable(0, 4, 9, 19, 7, 3, "roof2", "wall2", along="x")
    for x in range(0, 19, 3):
        p.mast(x, 10, 9, 3, "wall2")
    p.box(20, 5, 0, 6, 6, 22, "wall2", "wall2", front=both(lambda x, z: ("white", 0.8) if 17 <= z <= 19 and 21 <= x <= 24 else None, lambda x, z: ("window", 0.35) if x in (21, 24) and z % 3 else None))
    p.dot(22, 11, 19, "black", 0.3)
    p.dot(23, 11, 19, "black", 0.3)
    p.cone(23, 8, 22, 3.6, 9, "copper")
    p.mast(22, 7, 31, 3, "gold")
    p.flag(9, 7, 11, 6, f)
    return p


def eiffel(f=0):
    """An iron tower on four feet."""
    p = Plot(17, 13, 42)
    for z in range(34):
        half = 7.5 * math.exp(-z / 11) + 0.4
        y = 8 + (1 - z / 34) * 3
        for s, l in ((-1, 0.62), (1, 0.3)):
            for t in range(3 if z < 8 else 2 if z < 20 else 1):
                p.dot(8 + s * half - s * t, y, z, "rust", l - 0.08 * t)
        if z % 3 == 0 and z > 8:
            for x in range(int(8 - half), int(8 + half) + 1):
                p.dot(x, y, z, "rust", 0.5 if (x + z) % 2 else 0.36)
        p.cast(8, 6, z)
    for z, half in ((8, 5), (9, 5), (16, 2), (17, 2)):
        for x in range(8 - half, 9 + half):
            p.dot(x, 10 - z * 0.06, z, "rust", 0.72 if z % 2 else 0.4)
    for x in range(4, 13):
        p.dot(x, 11, 7 - ((x - 8) ** 2) * 0.28, "rust", 0.44)
    p.mast(8, 6, 34, 3, "steel", "lamp" if f % 4 < 2 else "gold")
    p.dot(9, 7, 35, "main", 0.7)
    p.dot(10, 7, 35, "side", 0.7)
    return p


def belfry(f=0):
    """A guild hall with a stepped gable and a tall belfry."""
    p = Plot(17, 11, 40)
    p.box(0, 2, 0, 17, 8, 8, "roof", "brick", front=both(door(8, 3, 1), windows(1, 2, 2, 3, 2)))
    p.gable(0, 2, 8, 17, 8, 5, "roof", "brick", along="x")
    p.box(6, 3, 8, 5, 5, 14, "stone", "stone", front=both(windows(7, 10, 2, 5, 3), lambda x, z: ("gold", 0.8) if z in (19, 20) and x == 8 else None))
    p.cone(8.5, 5.5, 22, 3.4, 9, "roof2")
    p.flag(8, 5, 30, 5, f, size=4)
    return p


def castle(roof="roof2", wall="stone"):
    """Towers and pointed roofs on a rock."""

    def model(f=0):
        p = Plot(25, 14, 40)
        p.box(5, 3, 0, 15, 8, 9, roof, wall, front=both(door(12, 4, 2), windows(6, 3, 2, 3)))
        p.gable(5, 3, 9, 15, 8, 5, roof, wall, along="x")
        for x, y, r, h in ((4, 4, 2.4, 15), (20, 4, 2.8, 20), (12, 3, 2.2, 24), (4, 11, 2.2, 10), (21, 11, 2.2, 10)):
            p.round(x, y, 0, r, h, wall, wall, front=lambda i, z, x=x: "window" if i == int(x) and z % 5 == 3 else None)
            p.cone(x, y, h, r + 0.8, 7, roof)
        p.box(5, 11, 0, 16, 2, 5, wall, wall, front=lambda x, z: ("wood", 0.4) if 12 <= x <= 13 and z < 3 else None)
        p.flag(12, 3, 31, 5, f)
        return p

    return model


def basilica(f=0):
    """A great dome, a facade of columns, a bell tower."""
    p = Plot(24, 13, 36)
    p.box(4, 2, 0, 16, 9, 8, "roof", "wall", front=both(door(11, 4, 2), lambda x, z: ("stone", 0.62) if x % 2 == 0 and z < 6 else None, windows(5, 6, 2, 9)))
    p.gable(8, 7, 8, 8, 5, 3, "roof", "stone", along="y")
    p.round(12, 5, 8, 4.2, 4, "stone", "stone", front=lambda x, z: "window" if x % 2 else None)
    p.dome(12, 5, 12, 4.2, "roof2", flat=1.25)
    p.round(12, 5, 17, 1, 3, "stone", "stone")
    p.mast(11, 4, 20, 2, "gold")
    p.box(0, 5, 0, 4, 4, 18, "stone", "wall2", front=windows(1, 13, 2, 9, 3))
    p.cone(2, 7, 18, 2.8, 4, "roof")
    p.flag(21, 8, 0, 9, f)
    return p


def colosseum(f=0):
    """Three storeys of arches, one side fallen in."""
    p = Plot(25, 15, 20)
    cx, cy, a, b = 12.5, 7.5, 12, 7
    d = ((p.x + 0.5 - cx) / a) ** 2 + ((p.y + 0.5 - cy) / b) ** 2
    ring = (d <= 1) & (d > 0.42)
    tall = 11 - 4.0 * ((p.x > 15) & (p.y > 4)) - 1.0 * ((p.x + p.y) % 5 == 0) * (p.x > 14)
    arches = lambda x, z: ("black", 0.32) if z % 4 in (1, 2) and x % 2 else None
    p.solid(d <= 0.42, 0, 0, "soil", "soil", light=0.6)
    p.solid(ring & (p.y < 8), tall, 0, "stone", "wall2", front=arches)
    p.solid(ring & (p.y >= 8), tall, 0, "stone", "wall", front=arches)
    p.flag(20, 5, 10, 5, f, size=3)
    return p


def parthenon(f=0):
    """A temple on its steps."""
    p = Plot(23, 13, 20)
    p.box(0, 0, 0, 23, 13, 1, "white", "stone")
    p.box(1, 1, 1, 21, 11, 1, "white", "stone")
    p.box(2, 2, 2, 19, 9, 7, "stone", "stone", front=lambda x, z: ("white", 0.72) if x % 2 == 0 else ("window", 0.2))
    p.gable(2, 2, 9, 19, 9, 3, "white", "stone", along="x")
    p.flag(19, 11, 1, 9, f)
    return p


def grandmosque(f=0):
    """Domes upon domes between four minarets."""
    p = Plot(27, 15, 38)
    for x, y in ((2, 3), (25, 3)):
        p.round(x, y, 0, 1.2, 20, "white", "white", front=lambda i, z: "stone" if z in (9, 14) else None)
        p.cone(x, y, 20, 1.7, 6, "roof2")
    p.box(4, 2, 0, 19, 11, 7, "flat", "stone", front=both(door(13, 4, 1), windows(5, 2, 2, 3)))
    for x, y in ((8, 5), (19, 5), (8, 10), (19, 10)):
        p.dome(x, y, 7, 2.6, "roof2")
    p.round(13.5, 7.5, 7, 5, 4, "stone", "stone", front=lambda x, z: "window" if x % 2 else None)
    p.dome(13.5, 7.5, 11, 5, "roof2", flat=1.05)
    p.mast(13, 7, 16, 3, "gold")
    for x, y in ((2, 13), (25, 13)):
        p.round(x, y, 0, 1.2, 18, "white", "white", front=lambda i, z: "stone" if z in (8, 13) else None)
        p.cone(x, y, 18, 1.7, 6, "roof2")
    p.flag(13, 12, 7, 5, f, size=3)
    return p


def onion(f=0):
    """A cluster of striped onion domes."""
    p = Plot(21, 14, 42)
    p.box(2, 3, 0, 17, 9, 6, "roof", "brick", front=both(door(10, 3, 1), lambda x, z: ("white", 0.55) if z == 5 or x % 4 == 3 else None))
    for x, y, h, c, r in ((5, 4, 12, "copper", 2.6), (16, 4, 13, "gold", 2.6), (10.5, 5, 20, "roof2", 3), (4, 10, 8, "gold", 2.3), (17, 10, 9, "copper", 2.3), (10.5, 11, 10, "red", 2.5)):
        p.round(x, y, 0, r - 0.6, h, "white", "brick" if c != "gold" else "white", front=lambda i, z, x=x: "window" if i == int(x) and z % 4 == 2 else None)
        p.dome(x, y, h, r, c, flat=1.1)
        p.cone(x, y, h + r * 0.9, 1.3, 4, c)
        p.mast(x - 0.5, y - 0.5, h + r + 3, 2, "gold")
    p.flag(20, 11, 0, 9, f, size=0)
    return p


def stave(f=0):
    """Dark wood, roof upon roof, dragons at the ridges."""
    p = Plot(15, 11, 34)
    p.box(1, 2, 0, 13, 8, 4, "roof2", "wood", front=both(door(7, 3), windows(2, 2, 3, 9)))
    p.gable(0, 1, 4, 15, 10, 4, "roof2", "wood", along="x")
    p.box(3, 3, 7, 9, 5, 4, "roof2", "wood")
    p.gable(2, 2, 11, 11, 7, 4, "roof2", "wood", along="x")
    p.box(6, 4, 14, 3, 3, 4, "wood", "wood")
    p.cone(7.5, 5.5, 18, 2.8, 8, "roof2")
    for x, z in ((0, 9), (14, 9), (2, 16), (12, 16)):
        p.dot(x, 6, z, "gold", 0.6)
    p.dot(7, 6, 27, "main", 0.7)
    return p


def koutoubia(f=0):
    """A square tower over a court of arcades and green tiles."""
    p = Plot(23, 14, 34)
    p.box(5, 2, 0, 18, 11, 5, "copper", "wall", front=both(door(14, 4, 2, "wood"), lambda x, z: ("window", 0.3) if x % 3 == 0 and z in (1, 2) else None))
    p.box(8, 5, 0, 12, 5, 5, "paving", "wall", light=0.5)
    p.box(9, 6, 5, 10, 3, 0, "water", "water", light=0.7)
    for y in (2, 10):
        p.gable(5, y, 5, 18, 3, 2, "copper", "wall", along="x")
    p.box(0, 5, 0, 6, 6, 20, "wall2", "wall2", front=both(windows(2, 6, 2, 5, 2), lambda x, z: ("copper", 0.6) if z in (17, 18) else None))
    p.box(1, 6, 20, 4, 4, 4, "wall2", "wall2", front=windows(2, 21, 1, 9))
    p.dome(3, 8, 24, 1.8, "wall2")
    p.mast(2, 7, 26, 3, "gold")
    p.flag(20, 11, 5, 6, f, size=3)
    return p


def _pyramid(p, cx, y, r, h):
    """Two faces to the south, the west one in the sun, in courses."""
    for z in range(h):
        half = r * (1 - z / h)
        for x in range(int(round(cx - half)), int(round(cx + half)) + 1):
            east = x > cx + r * 0.22 * (1 - z / h)
            lit = (0.4 if east else 0.8) - 0.07 * (z % 2)
            p.dot(x, y + 1 + (1 - z / h) * 1.2, z, "wall2", lit)
            p.cast(x, y, z)


def pyramids(f=0):
    """Three of them, the greatest first."""
    p = Plot(27, 14, 22)
    _pyramid(p, 21, 5, 5, 9)
    _pyramid(p, 9, 9, 9, 17)
    _pyramid(p, 22, 11, 4, 7)
    p.flag(16, 12, 0, 6, f, size=3)
    return p


def burj(f=0):
    """A needle of glass in setbacks."""
    p = Plot(17, 12, 46)
    for x, y, w, d, h in ((1, 2, 5, 8, 12), (11, 2, 5, 8, 15), (4, 1, 5, 8, 21), (8, 2, 5, 7, 18), (5, 2, 6, 6, 27), (6, 3, 4, 4, 32)):
        p.box(x, y, 0, w, d, h, "steel", "glass", front=lambda i, z, x=x, w=w: ("white", 0.6) if i == x or (z % 6 == 5) else ("glass", 0.62 - 0.3 * (i - x) / w))
    p.mast(8, 4, 32, 7, "white", "lamp" if f % 4 < 2 else None)
    p.box(0, 10, 0, 17, 2, 1, "water", "water", light=0.74, shadow=False)
    p.dot(9, 6, 34, "main", 0.7)
    p.dot(10, 6, 34, "main", 0.6)
    return p


def iwan(f=0):
    """A tall arch of turquoise tiles before a dome."""
    p = Plot(23, 14, 34)
    p.box(1, 2, 0, 21, 9, 7, "flat", "wall", front=lambda x, z: ("copper", 0.45) if z in (1, 2, 3, 4) and x % 3 == 1 else None)
    p.round(11.5, 5, 7, 4.6, 4, "copper", "copper", front=lambda x, z: "white" if z == 9 else None)
    p.dome(11.5, 5, 11, 4.8, "copper", flat=1.25)
    p.mast(11, 4, 17, 2, "gold")

    def arch(x, z):
        inside = abs(x - 11) <= 2 and z < 9 - abs(x - 11)
        return ("window", 0.3) if inside else ("copper", 0.6) if (x + z) % 3 else ("wall", 0.5)

    p.box(7, 10, 0, 9, 2, 12, "wall", "copper", front=arch)
    for x in (7, 16):
        p.round(x, 11, 0, 1.2, 18, "copper", "wall2", front=lambda i, z: "copper" if z % 3 == 0 else None)
        p.dome(x, 11, 18, 1.4, "copper")
    p.flag(20, 9, 7, 5, f, size=3)
    return p


def taj(f=0):
    """White marble, a bulb of a dome, a long pool."""
    p = Plot(27, 15, 34)
    p.box(0, 0, 0, 27, 10, 1, "white", "stone")
    for x, y in ((1.5, 2), (25.5, 2), (1.5, 8), (25.5, 8)):
        p.round(x, y, 1, 1, 14, "white", "white", front=lambda i, z: "stone" if z % 5 == 0 else None)
        p.dome(x, y, 15, 1.4, "white")
    arch = lambda x, z: ("window", 0.35) if (abs(x - 13) <= 1 and z < 7) or (x in (8, 18) and z in (2, 3, 5, 6)) else None
    p.box(6, 1, 1, 15, 8, 8, "white", "white", front=arch)
    for x in (8, 19):
        p.dome(x, 6, 9, 1.9, "white")
    p.round(13.5, 5, 9, 3.6, 3, "white", "white")
    p.dome(13.5, 5, 12, 4.4, "white", flat=1.3)
    p.mast(13, 4, 18, 3, "gold")
    p.box(12, 11, 0, 3, 4, 0, "water", "water", light=0.7, shadow=False)
    for x in (10, 16):
        for y in (11, 14):
            p.fir(x, y, 4, 1, "leaf2")
    p.flag(23, 9, 1, 6, f, size=3)
    return p


def shikhara(f=0):
    """A carved tower like a mountain."""
    p = Plot(15, 11, 32)
    p.box(0, 2, 0, 15, 8, 2, "stone", "wall2")
    p.box(7, 3, 2, 7, 6, 5, "wall", "wall2", front=both(door(10, 6, 2), windows(8, 4, 5, 9)))
    p.gable(7, 3, 7, 7, 6, 2, "wall2", "wall", along="x")
    for z in range(0, 18, 2):
        r = 3.6 * (1 - (z / 20) ** 2)
        p.box(int(4 - r), int(6 - r * 0.8), 2 + z, max(1, int(2 * r)), max(1, int(1.7 * r)), 2, "wall", "wall2", front=lambda x, q: ("wall", 0.62) if (x + q) % 3 == 0 else None)
    p.dome(4, 5.5, 20, 1.6, "gold")
    p.flag(4, 5, 21, 5, f, size=3)
    return p


def wat(f=0):
    """Swept orange roofs, one over another, tipped with gold."""
    p = Plot(17, 12, 28)
    p.box(0, 1, 0, 17, 10, 1, "white", "stone")
    p.box(2, 3, 1, 13, 7, 6, "white", "white", front=both(door(8, 5, 1, "gold"), lambda x, z: ("gold", 0.55) if x % 3 == 0 else None))
    for z, m, h in ((7, 0, 4), (10, 2, 4), (13, 4, 4)):
        p.gable(m + 1, 2 + m // 2, z, 15 - 2 * m, 9 - m, h, "roof", "roof2", along="x")
        for x in (m + 1, 15 - m):
            p.dot(x, 6, z + h + 1, "gold", 0.8)
    p.flag(16, 10, 0, 9, f, size=0)
    p.dot(8, 7, 20, "main", 0.7)
    return p


def stupa(f=0):
    """A golden bell on white terraces."""
    p = Plot(21, 14, 34)
    p.box(0, 0, 0, 21, 14, 1, "white", "white")
    p.box(2, 2, 1, 17, 11, 2, "white", "stone")
    p.round(10.5, 7, 3, 6, 2, "gold", "gold")
    p.round(10.5, 7, 5, 5, 2, "gold", "gold")
    p.dome(10.5, 7, 7, 4.6, "gold", flat=1.1)
    p.cone(10.5, 7, 11, 2, 12, "gold")
    for x, y in ((3, 3), (18, 3), (3, 12), (18, 12)):
        p.dome(x, y, 3, 1.4, "gold")
        p.cone(x, y, 4, 1, 5, "gold")
    p.flag(10, 12, 3, 5, f, size=3)
    return p


def gate(f=0):
    """A red gatehouse under a double roof."""
    p = Plot(23, 12, 26)
    p.box(1, 2, 0, 21, 9, 6, "stone", "red", front=lambda x, z: ("black", 0.3) if x in (6, 7, 11, 12, 16, 17) and z < 4 else None)
    p.box(3, 3, 6, 17, 6, 4, "roof", "red", front=lambda x, z: ("gold", 0.6) if x % 3 == 0 else None)
    p.hip(1, 1, 10, 21, 10, 3, "gold", "roof")
    p.box(6, 4, 12, 11, 4, 3, "roof", "red")
    p.hip(4, 2, 15, 15, 8, 4, "gold", "roof")
    p.flag(11, 9, 6, 4, f, size=3)
    return p


def pagoda(f=0):
    """Six storeys, a roof to each."""
    p = Plot(13, 11, 40)
    p.box(0, 0, 0, 13, 11, 1, "stone", "stone")
    for i in range(6):
        half = 5 - i * 0.6
        z = 1 + i * 5
        for k in range(3):
            for x in range(int(round(6 - half + 1.5)), int(round(6 + half - 1.5)) + 1):
                p.dot(x, 8, z + k, "window" if x % 2 and k == 1 else "red", 0.62 - 0.05 * (x - 6 + half))
                p.cast(x, 6, z + k)
        for k in range(2):
            for x in range(int(round(6 - half + k)), int(round(6 + half - k)) + 1):
                lit = 0.72 - 0.07 * (x - 6 + half) * 0.8 - 0.14 * (k == 0)
                p.dot(x, 8, z + 3 + k, "roof", max(0.3, lit))
        for x in (6 - half, 6 + half):
            p.dot(round(x), 8, z + 4, "gold", 0.7)
    p.mast(6, 7, 31, 4, "gold")
    p.dot(7, 8, 33, "main", 0.7)
    return p


def himeji(f=0):
    """A white castle, its roofs like wings, on a stone base."""
    p = Plot(23, 14, 36)
    p.box(1, 1, 0, 21, 12, 5, "stone", "rock")
    for z, m, h in ((5, 3, 5), (11, 5, 4), (17, 7, 4)):
        w, d = 23 - 2 * m, 14 - m
        p.box(m, m // 2 + 1, z, w, d - m // 2 - 2, h, "roof", "white", front=windows(m + 1, z + 2, 2, 9))
        p.hip(m - 2, m // 2 - 1 if m > 3 else 0, z + h, w + 4, d - m // 2 + 1, 3, "roof", "roof")
    for x in (9, 13):
        p.dot(x, 6, 26, "gold", 0.8)
    p.flag(20, 11, 5, 6, f, size=3)
    return p


def torii(f=0):
    """A shrine behind its red gate."""
    p = Plot(15, 12, 18)
    p.box(3, 1, 0, 9, 5, 5, "roof2", "wood", front=windows(4, 2, 2, 9, 2))
    p.hip(1, 0, 5, 13, 7, 4, "roof2", "roof2")
    for x in (3, 11):
        for z in range(8):
            p.dot(x, 11, z, "red", 0.62 if x == 3 else 0.46)
            p.cast(x, 10, z)
    for x in range(2, 13):
        p.dot(x, 11, 6, "red", 0.5)
        p.dot(x, 11, 8, "red", 0.62)
    for x in range(1, 14):
        p.dot(x, 11, 9 + (x in (1, 13)), "black", 0.5)
    p.dot(7, 11, 7, "main", 0.7)
    return p


def djenne(f=0):
    """A mosque of mud, its towers bristling with beams."""
    p = Plot(25, 13, 24)
    beams = lambda x, z: ("wood", 0.35) if z % 4 == 3 and x % 2 else ("wall2", 0.36) if x % 4 == 0 else None
    p.box(1, 3, 0, 23, 9, 8, "wall", "wall", front=beams)
    for x in range(1, 24, 3):
        p.cone(x + 0.5, 11, 8, 1, 3, "wall")
    for x, h in ((3, 13), (11, 17), (19, 13)):
        p.box(x, 9, 0, 4, 4, h, "wall", "wall", front=beams)
        p.cone(x + 2, 11, h, 2.2, 4, "wall")
        p.dot(x + 1.5, 12, h + 4, "white", 0.8)
    p.flag(23, 6, 8, 5, f, size=3)
    return p


def thatched(f=0):
    """A great thatched hall in a ring of huts."""
    p = Plot(25, 14, 22)
    for x, y in ((3, 4), (21, 4), (3, 10), (22, 10)):
        p.round(x, y, 0, 2, 3, "wall", "wall", front=lambda i, z, x=x: "door" if i == x and z < 2 else None)
        p.cone(x, y, 3, 3, 2, "roof")
    p.round(12.5, 7, 0, 5, 5, "wall", "wall", front=lambda x, z: "main" if x == 12 and z < 4 else ("white" if (x + z) % 3 == 0 else None))
    p.cone(12.5, 7, 5, 6.8, 6, "roof")
    p.flag(12, 6, 10, 5, f)
    return p


def opera(f=0):
    """White sails by the water."""
    p = Plot(27, 12, 20)
    p.box(0, 2, 0, 27, 9, 2, "stone", "rust")
    for cx, y, r, h in ((9, 5, 7, 14), (13.5, 7, 6, 11), (18, 9, 5, 8), (24, 7, 4, 7)):
        # One shell: a sail, its hollow side to the east.
        for z in range(h):
            t = z / h
            back = cx - r * (1 - t) ** 0.6
            edge = cx - r * 0.12 + (t - 0.5) * 1.5
            for x in range(int(round(back)), int(round(edge)) + 1):
                k = (x - back) / max(1, edge - back)
                p.dot(x, y + 1, 2 + z, "white", 0.84 - 0.34 * k - 0.08 * ((x + z) % 4 == 0))
                p.cast(x, y, z)
            if z < h - 2:
                p.dot(edge + 1, y + 1, 2 + z, "window", 0.4)
    p.dot(1, 11, 3, "main", 0.7)
    p.dot(2, 11, 3, "main", 0.6)
    return p


def meeting(f=0):
    """A carved house, its gable to the sea."""
    p = Plot(17, 12, 24)
    p.box(2, 3, 0, 13, 7, 3, "roof", "wood", front=both(door(8, 3, 1), lambda x, z: ("red", 0.5) if x % 2 else ("white", 0.6)))
    p.gable(1, 1, 3, 15, 10, 9, "roof", "red", along="y")
    for i in range(8):
        p.dot(1 + i, 11, 3 + i * 1.15, "white", 0.7)
        p.dot(15 - i, 11, 3 + i * 1.15, "white", 0.55)
    p.mast(8, 10, 12, 3, "wood", "main")
    for x in (0, 16):
        p.mast(x, 11, 0, 6, "red")
    return p


def steppyramid(f=0):
    """Nine steps and a stair up to the temple."""
    p = Plot(25, 15, 24)
    for i in range(6):
        p.box(i * 2, i, i * 2, 25 - i * 4, 15 - i * 2, 2, "stone", "wall2", rim=0.16)
    for i in range(12):
        for x in (11, 12, 13):
            p.dot(x, 14 - i * 0.5 + 1, i + 1, "white" if x == 12 else "stone", 0.7 if i % 2 else 0.5)
    p.box(9, 5, 12, 7, 4, 4, "stone", "stone", front=lambda x, z: ("black", 0.3) if x == 12 and z < 15 else ("red", 0.5) if z == 15 else None)
    p.flag(12, 6, 16, 5, f)
    return p


def mission(f=0):
    """A white facade with bells, a red roof behind."""
    p = Plot(14, 11, 24)
    p.box(3, 0, 0, 8, 8, 7, "roof", "wall")
    p.gable(3, 0, 7, 8, 8, 3, "roof", "wall", along="y")
    p.box(0, 7, 0, 14, 3, 8, "wall", "wall", front=both(door(6, 4, 2, "wood"), windows(3, 5, 7, 9)))
    for x in (0, 11):
        p.box(x, 7, 8, 3, 3, 5, "wall", "wall", front=lambda i, z, x=x: ("black", 0.3) if i == x + 1 and z in (9, 10) else None)
        p.dome(x + 1.5, 8.5, 13, 1.8, "copper")
    p.dome(7, 9, 8, 2.4, "wall")
    p.mast(6, 8, 10, 3, "gold")
    p.dot(7, 10, 8, "main", 0.7)
    return p


def citadel(f=0):
    """Terraces cut in a green mountain."""
    p = Plot(27, 15, 26)
    cx, cy = 18, 4
    for i in range(6):
        w, d = 27 - i * 3, 15 - i * 2
        p.box(i, i, i * 2, w, d, 2, "grass", "rock", rim=0.12)
    for x, y, z in ((7, 7, 10), (11, 7, 10), (15, 8, 10), (6, 10, 8), (12, 11, 6), (17, 11, 6)):
        p.box(x, y, z, 3, 2, 2, "stone", "stone", front=lambda i, k: None)
        p.gable(x, y, z + 2, 3, 2, 1, "roof", "stone", along="x")
    d = ((p.x + 0.5 - cx) / 6) ** 2 + ((p.y + 0.5 - cy) / 4) ** 2
    top = (12 + 11 * (1 - d)).clip(12)
    p.solid(d < 1, top.round(), 12, "leaf2", "rock", light=(0.55 - 0.22 * (p.x - cx) / 6).clip(0.25, 0.8))
    p.flag(10, 6, 12, 5, f, size=3)
    return p


def christ(f=0):
    """Arms open on top of a green rock."""
    p = Plot(21, 13, 40)
    d = ((p.x + 0.5 - 10.5) / 10) ** 2 + ((p.y + 0.5 - 6.5) / 6.4) ** 2
    rough = ((p.x * 7 + p.y * 13) % 5) / 5
    top = (17 * (1 - d) * (0.85 + 0.2 * rough)).clip(0).round()
    p.solid(d < 1, top, 0, "leaf", "rock", light=(0.55 - 0.24 * (p.x - 10) / 10 + 0.12 * (rough - 0.4)).clip(0.22, 0.85))
    for z in range(12):
        half = 1 if z < 9 else 0
        for x in range(-half, half + 1):
            p.dot(10 + x, 7, 16 + z, "white", (0.86, 0.7, 0.46)[x + 1])
    for x in range(-6, 7):
        p.dot(10 + x, 7, 24, "white", 0.8 - x * 0.02)
        if abs(x) < 6:
            p.dot(10 + x, 7, 23, "white", 0.44)
    p.dot(10, 7, 26, "white", 0.8)
    p.dot(10, 7, 27, "white", 0.8)
    p.flag(17, 10, 2, 7, f, size=3)
    return p


def obelisk(f=0):
    """A white needle in a round garden."""
    p = Plot(17, 13, 40)
    p.round(8.5, 6.5, 0, 6, 0, "grass", "grass", light=0.6)
    p.round(8.5, 6.5, 0, 2.6, 1, "stone", "stone")
    p.box(7, 5, 1, 3, 3, 24, "white", "white", front=lambda x, z: ("stone", 0.4) if x == 9 else None)
    p.cone(8.5, 6.5, 25, 1.6, 4, "white")
    for a in range(0, 360, 45):
        x, y = 8.5 + math.cos(math.radians(a)) * 5, 6.5 + math.sin(math.radians(a)) * 5
        p.dome(x, y, 0, 1.2, "leaf")
    p.flag(14, 10, 0, 8, f, size=3)
    return p


def gerhall(f=0):
    """The khan's great tent between two others, banners flying."""
    p = Plot(25, 11, 18)
    _tent(p, 12, 7, 7, 5)
    p.dot(12, 7, 11, "gold", 0.8)
    p.dot(12, 7, 12, "gold", 0.6)
    _tent(p, 3, 10, 3, 3, "door")
    _tent(p, 21, 10, 3, 3, "door")
    p.flag(6, 9, 0, 11, f, size=3)
    p.flag(17, 9, 0, 11, f + 2, size=3)
    return p


NATIONS = [
    ("home", hall_house(), 1),
    ("home2", hall_house(7, 7, 4, 4, along="y", over=0, accent=False), 1),
    ("home3", hall_house(11, 6, 4, 3, roof="roof2", wall="wall2", accent=False), 1),
    ("home4", hall_house(8, 6, 5, 3, roof="roof2", wall="brick"), 1),
    ("canal", canal, 1),
    ("timber", timber, 1),
    ("chalet", chalet, 1),
    ("cubes", cubes(), 1),
    ("cubes2", cubes(True), 1),
    ("stacked", stacked, 1),
    ("mud", mud, 1),
    ("hut", hut, 1),
    ("huts", huts, 1),
    ("stilt", stilt, 1),
    ("yurt", yurt, 1),
    ("courthouse", court_house, 1),
    ("bungalow", bungalow, 1),
    ("boxred", boxy("white", "red"), 1),
    ("boxblue", boxy("white", "glass"), 1),
    ("boxgold", boxy("white", "gold"), 1),
    ("haveli", haveli, 1),
    ("longhouse", longhouse, 1),
    ("stoops", row(("brick", "wall2", "brick")), 1),
    ("stoops2", row(("wall", "wall2", "copper", "wall"), 6), 1),
    ("windtower", windtower, 1),
    ("clocktower", clocktower, 4),
    ("eiffel", eiffel, 4),
    ("belfry", belfry, 4),
    ("castle", castle(), 4),
    ("chateau", castle("copper", "brick"), 4),
    ("basilica", basilica, 4),
    ("colosseum", colosseum, 4),
    ("parthenon", parthenon, 4),
    ("grandmosque", grandmosque, 4),
    ("onion", onion, 1),
    ("stave", stave, 1),
    ("koutoubia", koutoubia, 4),
    ("pyramids", pyramids, 4),
    ("burj", burj, 4),
    ("iwan", iwan, 4),
    ("taj", taj, 4),
    ("shikhara", shikhara, 4),
    ("wat", wat, 1),
    ("stupa", stupa, 4),
    ("gate", gate, 4),
    ("pagoda", pagoda, 1),
    ("himeji", himeji, 4),
    ("torii", torii, 1),
    ("djenne", djenne, 4),
    ("thatched", thatched, 4),
    ("opera", opera, 1),
    ("meeting", meeting, 1),
    ("steppyramid", steppyramid, 4),
    ("mission", mission, 1),
    ("citadel", citadel, 4),
    ("christ", christ, 4),
    ("obelisk", obelisk, 4),
    ("gerhall", gerhall, 4),
]
