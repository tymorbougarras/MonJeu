"""What towns are made of, from a cottage to a skyscraper (see place_kit.py).

Four pixels to a tile. Each entry of TOWN: name, model, and how many pictures
it has when it moves."""

from place_kit import Plot, both, door, windows


# ------------------------------------------------------------------- houses


def cottage(along="x", roof="roof", wall="wall", w=9, d=7, chimney=True):
    def model(f=0):
        p = Plot(w, d, 14)
        p.box(1, 1, 0, w - 2, d - 2, 4, roof, wall, front=both(door(w // 2), windows(2, 2, 2, 9)))
        p.gable(1, 1, 4, w - 2, d - 2, 3 if along == "x" else 4, roof, wall, along=along, over=1 if along == "x" else 0)
        if chimney:
            p.box(w - 4, 2, 5, 1, 1, 4, "brick", "brick")
        return p

    return model


def ell(f=0):
    """An L-shaped house, its porch roof lower."""
    p = Plot(11, 9, 14)
    p.box(1, 1, 0, 9, 4, 4, "roof2", "wall")
    p.gable(1, 1, 4, 9, 4, 3, "roof2", "wall", along="x", over=0)
    p.box(1, 4, 0, 5, 4, 4, "roof2", "wall", front=both(door(4), windows(2, 2, 2, 9)))
    p.gable(1, 3, 4, 5, 5, 3, "roof2", "wall", along="y")
    return p


def villa(f=0):
    """Four slopes, the owner's colour on the roof."""
    p = Plot(10, 8, 14)
    p.box(1, 1, 0, 8, 6, 4, "main", "wall", front=both(door(5), windows(2, 2, 2, 9)))
    p.hip(0, 0, 4, 10, 8, 4, "main", "wall")
    return p


def riad(w=9, d=8, h=5, court=True):
    """Dry countries: flat roofs, a terrace, a shaded court."""

    def model(f=0):
        p = Plot(w, d, 14)
        p.box(0, 0, 0, w, d, h, "flat", "wall", front=both(door(w // 2 - 1, 3), windows(1, 3, 3, 9)))
        # A parapet all round, and a room on the terrace.
        p.box(0, 0, h, w, 1, 1, "wall", "wall")
        p.box(0, 0, h, 1, d, 1, "wall", "wall")
        if court:
            p.box(3, 3, h, 3, 2, 0, "leaf", "wall", light=0.4)
        p.box(w - 4, 1, h, 3, 3, 3, "flat", "wall2", front=windows(w - 3, h + 1))
        return p

    return model


def pagoda_house(f=0):
    """The far east: a wide roof with a dark ridge and lifted corners."""
    p = Plot(11, 8, 14)
    p.box(2, 2, 0, 7, 5, 4, "roof", "wall", front=both(door(5, 3), windows(3, 2, 2, 9)))
    p.hip(0, 0, 4, 11, 8, 4, "roof", "roof")
    for x in (0, 10):
        p.dot(x, 8, 5, "roof2", 0.7)
    for i in range(4, 7):
        p.dot(i, 3, 9, "roof2", 0.8)
    return p


# -------------------------------------------------------------- town streets


def terrace(roofs, walls, h=7):
    """A row of narrow houses, each its own height, roof and door."""

    def model(f=0):
        n = len(roofs)
        p = Plot(n * 5 + 1, 8, 20)
        for i, (roof, wall) in enumerate(zip(roofs, walls)):
            tall = h + (i * 7 + n) % 3
            x = i * 5
            p.box(x, 0, 0, 5, 7, tall, roof, wall, front=both(door(x + 1 + i % 2 * 2, 2), windows(x + 1, 3, 2, 3)))
            p.gable(x, 0, tall, 5, 7, 3, roof, wall, along="y" if i % 2 else "x")
        return p

    return model


def shops(f=0):
    """Shops under awnings in the owner's colours."""
    p = Plot(15, 8, 20)
    p.box(0, 0, 0, 15, 7, 8, "flat", "wall2", front=windows(1, 5, 2, 9, 2))
    for i in range(15):
        p.dot(i, 8, 3, "main" if i // 2 % 2 else "white", 0.6)
        p.dot(i, 9, 2, "main" if i // 2 % 2 else "white", 0.42)
        if i % 5 != 2:
            p.dot(i, 8, 2, "glass", 0.4)
    p.box(9, 1, 8, 4, 3, 2, "steel", "steel")
    return p


def flats(w=13, d=9, h=13, wall="wall2", roof="flat", balcony=True):
    """A block of flats."""

    def model(f=0):
        p = Plot(w, d, h + 8)

        def front(x, z):
            if z < 2:
                return ("door", 0.3) if x == w // 2 else ("concrete", 0.36)
            if (z - 3) % 3 == 0 and x % 2 == 1 and x < w - 1:
                return "window", 0.45
            if balcony and (z - 3) % 3 == 2 and 3 <= x <= w - 4:
                return "white", 0.44
            return None

        p.box(0, 0, 0, w, d, h, roof, wall, front=front)
        p.box(w - 6, 2, h, 4, 4, 3, "concrete", "concrete")
        p.box(2, 3, h, 2, 2, 2, "steel", "steel")
        return p

    return model


def court(f=0):
    """Haussmann: four wings round a yard, a grey zinc roof."""
    p = Plot(19, 15, 20)
    h = 9
    front = both(door(9, 3), windows(1, 3, 2, 3))
    p.box(3, 3, 0, 13, 9, 0, "leaf", "stone", light=0.62)
    p.box(0, 0, 0, 19, 4, h, "roof2", "stone", front=windows(1, 3, 2, 3))
    p.gable(0, 0, h, 19, 4, 2, "roof2", "stone", along="x")
    for x in (0, 15):
        p.box(x, 3, 0, 4, 9, h, "roof2", "stone")
        p.gable(x, 3, h, 4, 9, 2, "roof2", "stone", along="y")
    p.box(0, 11, 0, 19, 4, h, "roof2", "stone", front=front)
    p.gable(0, 11, h, 19, 4, 3, "roof2", "stone", along="x")
    for x in (3, 9, 15):
        p.box(x, 13, h, 1, 1, 4, "brick", "brick")
    return p


# ------------------------------------------------------------------ business


def _curtain(x0, w, z0=3, a="glass"):
    """A glass wall: floors, a slanting reflection, a few panes lit."""

    def front(x, z):
        if z < z0:
            return "stone", 0.42
        if (z - z0) % 3 == 2:
            return a, 0.2
        k = (x - x0) / max(1, w - 1)
        if (x * 7 + z * 5) % 17 == 0:
            return "window", 0.5
        shine = (x - x0 + (z - z0) * 0.5) % (w + 7)
        return a, 0.76 if shine < 3 else 0.52 - 0.18 * k

    return front


def office(w=10, d=8, h=13, top="flat"):
    def model(f=0):
        p = Plot(w, d, h + 8)
        p.box(0, 0, 0, w, d, h, top, "glass", front=_curtain(0, w))
        p.box(2, 2, h, w - 6, d - 5, 3, "steel", "concrete")
        p.box(w - 3, 2, h, 2, 2, 1, "white", "steel")
        return p

    return model


def slab(f=0):
    """The owner's bank: stone ribs and a sign in the country's colour."""
    p = Plot(13, 9, 36)
    h = 16

    def front(x, z):
        if z < 3:
            return ("door", 0.4) if x in (5, 7) else ("stone", 0.42)
        if h - 4 <= z < h - 1:
            return ("main", 0.6) if z == h - 3 else ("stone", 0.5)
        if x % 3 == 0:
            return "stone", 0.46
        return ("window", 0.5) if (x * 5 + z * 3) % 7 == 0 else ("glass", 0.38)

    p.box(0, 0, 0, 13, 9, h, "flat", "stone", front=front)
    p.box(3, 2, h, 7, 4, 3, "stone", "stone")
    p.flag(6, 4, h + 3, 6, f)
    return p


def deco_tower(f=0):
    """Setbacks up to a gold spire."""
    p = Plot(15, 12, 62)

    def ribs(x, z):
        if z % 2 == 0 and x % 2 == 1:
            return ("window", 0.5) if (x * 3 + z * 7) % 5 < 2 else ("glass", 0.34)
        return None

    p.box(0, 0, 0, 15, 12, 7, "stone", "stone", front=ribs)
    p.box(2, 1, 7, 11, 9, 8, "stone", "stone", front=ribs)
    p.box(4, 2, 15, 7, 6, 6, "stone", "stone", front=ribs)
    p.box(5, 3, 21, 5, 4, 3, "gold", "stone", front=ribs)
    p.cone(7.5, 5, 24, 2.4, 5, "copper")
    p.mast(7, 5, 28, 5, "gold", "lamp" if f == 0 else None)
    return p


def glass_tower(f=0):
    """All glass, cut on a slant, with the owner's band of light."""
    p = Plot(13, 10, 58)
    w, d, h = 11, 9, 20
    glazing = _curtain(0, w)
    slant = h + (p.x * 0.9).round()

    def front(x, z):
        if z < 3:
            return "steel", 0.4
        if z % 12 == 11 and z < 12:
            return "main", 0.62
        return glazing(x, z)

    p.solid((p.x < w) & (p.y < d), slant, 0, "glass", "glass", front=front)
    p.mast(10, 4, 29, 4, "steel", "lamp" if f == 0 else None)
    return p


def twin_tower(f=0):
    """Two shafts and a bridge."""
    p = Plot(17, 10, 56)
    for x, h in ((0, 24), (10, 19)):
        p.box(x, 1, 0, 7, 8, h, "steel", "glass", front=_curtain(x, 7))
        p.box(x + 2, 3, h, 3, 3, 2, "white", "steel")
        p.mast(x + 3, 4, h + 3, 6, "steel", "lamp" if (f == 0) == (x == 0) else None)
    p.box(6, 4, 11, 5, 3, 3, "steel", "main")
    return p


def round_tower(f=0):
    """A round tower with a restaurant on top."""
    p = Plot(13, 13, 52)

    def rings(x, z):
        if z % 3 == 2:
            return "white"
        return "window" if (x * 5 + z * 3) % 13 == 0 else "glass"

    p.round(6.5, 6.5, 0, 4.6, 17, "flat", "glass", front=rings)
    p.round(6.5, 6.5, 17, 5.8, 3, "white", "gold")
    p.round(6.5, 6.5, 20, 3.4, 3, "steel", "steel")
    p.mast(6, 6, 23, 5, "white", "lamp" if f == 0 else None)
    return p


# ----------------------------------------------------------------- landmarks


def town_hall(f=0):
    """The heart of a small town: a clock tower and the country's flag."""
    p = Plot(19, 11, 36)
    p.box(0, 2, 0, 19, 8, 8, "roof", "stone", front=both(door(9, 4), windows(1, 2, 2, 3, 2)))
    p.hip(-0, 2, 8, 19, 8, 4, "roof", "stone")
    p.box(7, 4, 8, 5, 5, 10, "stone", "stone", front=both(lambda x, z: ("white", 0.7) if x == 9 and z in (14, 15) else None, windows(8, 10, 2, 99)))
    p.hip(6, 3, 18, 7, 7, 5, "copper", "stone")
    p.flag(9, 6, 23, 7, f, size=5)
    return p


def church(f=0):
    """A nave, a tall steeple."""
    p = Plot(17, 10, 38)
    p.box(4, 1, 0, 13, 7, 8, "roof2", "stone", front=windows(7, 3, 2, 99, 3))
    p.gable(4, 1, 8, 13, 7, 5, "roof2", "stone", along="x")
    p.box(0, 2, 0, 6, 6, 16, "stone", "stone", front=both(door(2, 3, 2), windows(2, 8, 99, 5, 2)))
    p.cone(3, 5, 16, 3.4, 12, "roof2")
    p.mast(2, 4, 27, 3, "gold")
    return p


def mosque(f=0):
    """A dome over a white hall, a slender minaret."""
    p = Plot(19, 12, 38)
    p.box(4, 1, 0, 15, 10, 7, "white", "white", front=both(door(11, 4), windows(5, 2, 2, 99, 2)))
    p.dome(11.5, 6, 7, 4.6, "copper", flat=1.1)
    for x in (6.5, 16.5):
        p.dome(x, 9, 7, 1.7, "copper")
    p.mast(11, 5, 12, 2, "gold")
    p.round(2, 9, 0, 1.7, 20, "white", "white", front=lambda x, z: "main" if z in (13, 14) else None)
    p.round(2, 9, 20, 2.3, 1, "white", "stone")
    p.round(2, 9, 21, 1.4, 4, "white", "white")
    p.cone(2, 9, 25, 1.8, 4, "copper")
    return p


def temple(f=0):
    """Three roofs one over the other."""
    p = Plot(17, 13, 34)
    p.box(0, 0, 0, 17, 13, 1, "stone", "stone")
    for z, m, h in ((1, 3, 5), (8, 4, 4), (14, 5, 4)):
        w, d = 17 - 2 * m, 13 - 2 * m
        p.box(m, m, z, w, d, h, "roof", "red", front=both(windows(m + 1, z + 1, 2, 99, 2, material="gold")))
        p.hip(m - 3, m - 3 if m > 3 else 0, z + h, w + 6, d + 6, 3, "roof", "roof2")
    p.mast(8, 6, 22, 4, "gold")
    return p


def capitol(f=0):
    """A great dome on columns: the capital of a large city."""
    p = Plot(27, 14, 44)
    cols = lambda x, z: ("stone", 0.55) if x % 2 else ("window", 0.2)
    p.box(0, 4, 0, 27, 9, 9, "stone", "stone", front=lambda x, z: cols(x, z) if 1 <= z < 8 else None)
    p.box(9, 2, 0, 9, 12, 11, "white", "stone", front=lambda x, z: cols(x, z) if 1 <= z < 8 else None)
    p.gable(9, 9, 11, 9, 5, 3, "white", "stone", along="y")
    p.round(13.5, 7, 11, 4.6, 5, "stone", "stone", front=lambda x, z: "window" if x % 2 else None)
    p.dome(13.5, 7, 16, 4.4, "copper", flat=1.3)
    p.round(13.5, 7, 21, 1.4, 3, "gold", "white")
    p.flag(13, 6, 24, 8, f, size=6)
    return p


def fountain(f=0):
    p = Plot(9, 9, 8)
    p.round(4.5, 4.5, 0, 4, 1, "stone", "stone")
    p.round(4.5, 4.5, 1, 3, 0, "water", "stone")
    p.mast(4, 4, 1, 3 + f % 2, "white")
    for x, y in ((2, 4), (6, 4), (4, 6), (4, 2)) if f % 2 else ((3, 3), (5, 5), (3, 5), (5, 3)):
        p.dot(x, y, 1 + f % 2, "white", 0.9)
    return p


def crane(f=0):
    """A tower crane, its jib swinging."""
    p = Plot(25, 5, 34)
    for z in range(26):
        p.dot(12, 3, z + 1, "hazard", 0.62 if z % 2 else 0.4)
        p.dot(13, 3, z + 1, "hazard", 0.36 if z % 2 else 0.5)
        p.cast(12, 2, z)
    reach = (11, 8, 3, -3, -8, -11, -8, 3)[f % 8]
    way = 1 if reach > 0 else -1
    for i in range(abs(reach) + 1):
        p.dot(12 + way * i, 3, 27, "hazard", 0.7)
        if i % 2 == 0:
            p.dot(12 + way * i, 3, 28, "hazard", 0.5)
    for i in range(1, 5 if abs(reach) > 5 else 3):
        p.dot(13 - way * i, 3, 27, "hazard", 0.45)
    p.box(12 - way * 4 + (0 if way > 0 else 0), 2, 25, 2, 1, 2, "concrete", "concrete")
    hook = 12 + way * max(2, abs(reach) - 2)
    for z in range(20, 27):
        p.dot(hook, 3, z, "black", 0.5)
    p.box(hook - 1, 2, 18, 3, 1, 1, "steel", "steel", shadow=False)
    p.box(11, 2, 24, 4, 2, 3, "white", "glass")
    return p


# ------------------------------------------------------------------ greenery


def _tree(r, material):
    def model(f=0):
        n = int(r * 2 + 2)
        p = Plot(n, n, 10)
        p.outline = "leaf2"
        p.tree(n / 2, n / 2, r, material)
        return p

    return model


def _fir(h, r=2.4):
    def model(f=0):
        p = Plot(6, 6, h + 4)
        p.outline = "leaf2"
        p.fir(3, 3, h, r)
        return p

    return model


def palm(f=0):
    p = Plot(9, 9, 14)
    p.outline = "leaf2"
    for z in range(8):
        p.dot(4 + z // 5, 5, z + 1, "wood", 0.55)
        p.cast(4, 4, z)
    for dx, dz in ((-3, -1), (-2, 1), (-1, 1), (0, 2), (1, 1), (2, 1), (3, -1), (-4, -2), (4, -2), (-2, -1), (2, -1), (0, 0), (0, -1)):
        p.dot(5 + dx, 5, 9 + dz, "leaf" if dz > 0 else "leaf2", 0.7 if dz > 0 else 0.5)
    return p


HOUSES = [
    ("cottage", cottage("x")),
    ("gabled", cottage("y", w=8, d=8)),
    ("cabin", cottage("y", "roof2", "wall2", 7, 7, False)),
    ("long", cottage("x", "roof", "wall2", 11, 7)),
    ("ell", ell),
    ("villa", villa),
]

TOWN = [
    *[(n, m, 1) for n, m in HOUSES],
    ("riad", riad(), 1),
    ("riad2", riad(11, 7, 4, False), 1),
    ("riad3", riad(8, 8, 7), 1),
    ("eastern", pagoda_house, 1),
    ("terrace", terrace(("roof", "roof2", "main"), ("wall", "wall2", "brick")), 1),
    ("terrace2", terrace(("roof2", "roof", "roof2"), ("brick", "wall", "wall2"), 8), 1),
    ("shops", shops, 1),
    ("flats", flats(), 1),
    ("flats2", flats(11, 9, 16, "brick"), 1),
    ("flats3", flats(16, 9, 11, "wall"), 1),
    ("court", court, 1),
    ("office", office(), 1),
    ("office2", office(9, 8, 17), 1),
    ("office3", office(14, 7, 10), 1),
    ("slab", slab, 4),
    ("deco", deco_tower, 2),
    ("glass", glass_tower, 2),
    ("twin", twin_tower, 2),
    ("roundtower", round_tower, 2),
    ("townhall", town_hall, 4),
    ("church", church, 1),
    ("mosque", mosque, 1),
    ("temple", temple, 1),
    ("capitol", capitol, 4),
    ("fountain", fountain, 2),
    ("crane", crane, 8),
    ("tree", _tree(2.0, "leaf"), 1),
    ("tree2", _tree(2.6, "leaf"), 1),
    ("bush", _tree(1.5, "leaf2"), 1),
    ("fir", _fir(8), 1),
    ("fir2", _fir(6, 2.0), 1),
    ("palm", palm, 1),
]
