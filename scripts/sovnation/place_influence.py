"""What the influences leave on the land (places/Influences.ts): the boom before
a port under embargo and the goods that pile up behind it, the camp of the
mercenaries, the barricades of a guerrilla. All of it small, on the tools of
place_kit.py. Nothing here carries a flag: nobody knows who sent it.
"""

import math

from place_kit import Plot
from place_works import smoke


def _bob(f, late=0):
    """One pixel up, then down, slowly."""
    return (0, 1, 1, 0)[(f + late) % 4]


# ----------------------------------------------------------------- embargo


def boom_float(f=0):
    """A drum on the water, bordeaux with a cream band, a small mast on it."""
    p = Plot(7, 5, 9)
    up = _bob(f)
    for y, half in ((1, 1), (2, 2), (3, 2)):
        for x in range(3 - half, 4 + half):
            p.dot(x, y, 2 + up, "bordeaux", 0.72 if x + y < 5 else 0.56)
    for x in range(1, 6):
        lit = 0.62 - 0.08 * x
        p.dot(x, 4, 2 + up, "white", lit + 0.16)
        p.dot(x, 4, 1 + up, "bordeaux", lit)
        if up:
            p.dot(x, 4, 1, "bordeaux", lit - 0.14)
    for z in (3, 4):
        p.dot(3, 2, z + up, "steel", 0.5)
    p.dot(3, 2, 5 + up, "lamp", 0.6)
    # The water it stirs.
    p.dot(0 if f % 4 < 2 else 1, 4, 0, "white", 0.62)
    p.dot(6 if f % 4 < 2 else 5, 4, 0, "white", 0.5)
    return p


def boom_cork(f=0):
    """One of the small floats that hold the rope between the drums."""
    p = Plot(4, 3, 3)
    up = _bob(f, 1)
    for x, lit in ((0, 0.74), (1, 0.62), (2, 0.5)):
        p.dot(x, 1, 1 + up, "white", lit)
        p.dot(x, 1, up, "bordeaux", lit - 0.16)
    return p


def _case(p, x, y, z=0, w=5, d=2, h=3, material="wood"):
    """A nailed case: a pale lid, a frame of planks round a darker face."""

    def face(i, k):
        edge = i in (x, x + w - 1) or k in (z, z + h - 1)
        return (material, 0.5) if edge else (material, 0.26)

    p.box(x, y, z, w, d, h, material, material, light=0.76, rim=0.06, front=face)


def heap(stage):
    """Goods nobody can ship: cases, then sacks, then a tarpaulin on top."""

    def model(f=0):
        p = Plot(18, 10, 12)
        _case(p, 1, 2)
        _case(p, 7, 3)
        if stage > 0:
            _case(p, 13, 2, 0, 4)
            _case(p, 4, 2, 3)
            for x, y in ((1, 7), (3, 8), (5, 7), (15, 7)):
                p.box(x, y, 0, 3, 2, 1, "sand", "sand", rim=0.2, light=0.6)
        if stage > 1:
            _case(p, 10, 3, 3)
            p.box(8, 7, 0, 6, 2, 2, "copper", "copper", light=0.5, rim=0.12)
            p.box(3, 2, 6, 7, 2, 1, "canvas", "canvas", light=0.7, rim=0.16)
            p.dot(4, 4, 5, "canvas", 0.4)
            p.dot(8, 4, 5, "canvas", 0.4)
        return p

    return model


def trestle(f=0):
    """A barrier across a runway, a lamp at each end."""
    p = Plot(15, 4, 8)
    for i in range(15):
        stripe = "bordeaux" if (i // 3) % 2 else "white"
        for z, lit in ((4, 0.74), (3, 0.56), (2, 0.42)):
            p.dot(i, 3, z, stripe, lit)
        p.cast(i, 2, 2)
    for i in (2, 12):
        for dx, z in ((0, 1), (-1, 0), (1, 0)):
            p.dot(i + dx, 3, z, "slate", 0.4)
        p.dot(i, 3, 5, "slate", 0.6)
        p.dot(i, 3, 6, "lamp", 0.6)
    return p


# ------------------------------------------------------------- mercenaries


def grey_tents(f=0):
    """Two army tents of no army, cases of shells, a fire."""
    p = Plot(21, 12, 9)
    for x, y in ((0, 1), (12, 0)):
        mask = (p.x >= x) & (p.x < x + 8) & (p.y >= y) & (p.y < y + 6)
        off = abs(p.x - x - 3.5)
        lit = 0.74 - 0.05 * (p.x - x)
        p.solid(mask, (5.6 - off * 1.1).round().clip(1), 0, "canvas", "canvas", light=lit,
                front=lambda i, z, x=x: ("black", 0.4) if abs(i - x - 3.5) < 1 + (3 - z) * 0.3 and z < 4 else None)
    _case(p, 8, 6, 0, 3, 2, 2, "slate")
    _case(p, 9, 6, 2, 2, 1, 1, "slate")
    p.box(12, 9, 0, 3, 1, 1, "wood", "wood")
    p.dot(13, 9, 2, "fire", 0.7)
    p.dot(13, 9, 3 + f % 2, "fire", 0.9)
    p.dot(12 + f // 2 % 2, 9, 3, "fire", 0.6)
    return p


def grey_truck(f=0):
    """A lorry under its tarpaulin, nothing painted on it."""
    p = Plot(14, 7, 8)
    p.box(1, 1, 1, 8, 5, 2, "slate", "slate")
    mask = (p.x >= 1) & (p.x < 9) & (p.y >= 1) & (p.y < 6)
    p.solid(mask, 3 + (2.6 - abs(p.y - 3) * 0.6).round(), 3, "canvas", "canvas", light=0.7,
            front=lambda x, z: ("canvas", 0.34) if x % 3 == 0 else None)
    p.box(9, 1, 1, 4, 5, 3, "slate", "slate", light=0.62,
          front=lambda x, z: ("glass", 0.4) if z == 3 and x in (10, 11) else None)
    for x in (2, 3, 6, 7, 10, 11):
        p.dot(x, 6, 0, "black", 0.5)
        p.dot(x, 6, 1, "black", 0.66 if x % 2 == 0 else 0.4)
    return p


def grey_post(f=0):
    """Their guns: a mortar in a ring of sandbags."""
    p = Plot(13, 9, 8)
    for a in range(0, 360, 24):
        if 50 < a < 120:
            continue
        x, y = 6 + math.cos(math.radians(a)) * 5, 4 + math.sin(math.radians(a)) * 3
        p.box(int(x), int(y), 0, 2, 1, 2, "canvas", "canvas", rim=0.14)
    p.box(4, 4, 0, 4, 1, 1, "slate", "slate")
    for i in range(5):
        p.dot(5 + i * 0.7, 4, 1 + i * 0.9, "slate", 0.66)
        p.dot(6 + i * 0.7, 4, 1 + i * 0.9, "slate", 0.36)
    return p


# --------------------------------------------------------------- guerrilla


def _tyre(p, x, y, z=0):
    """Flat on the ground: a ring, a hole in it."""
    p.box(x, y, z, 4, 3, 1, "black", "black", light=0.7, rim=0.12)
    p.dot(x + 1, y + 1, z + 1, "black", 0.1)
    p.dot(x + 2, y + 1, z + 1, "black", 0.1)


def barricade(f=0):
    """Tyres, doors and planks across a road, some of it alight."""
    p = Plot(23, 9, 18)
    for x, y, z in ((0, 4, 0), (4, 3, 0), (1, 4, 1), (15, 4, 0), (18, 3, 0), (16, 3, 1), (17, 3, 2)):
        _tyre(p, x, y, z)
    # A cart on its side, its wheel in the air.
    p.box(8, 3, 0, 7, 3, 4, "wood", "wood", light=0.72, front=lambda x, z: ("wood", 0.28 if (x - 8) % 3 == 2 else 0.5))
    for a in range(0, 360, 40):
        p.dot(10 + math.cos(math.radians(a)) * 2, 6, 6 + math.sin(math.radians(a)) * 2, "hay", 0.44)
    for i in range(9):
        p.dot(4 + i, 7, 1 + i * 0.45, "hay", 0.6)
    for x, z in ((16, 4), (17, 4 + f % 2), (18, 4), (17, 5 + f // 2 % 2), (18, 5 - f % 2)):
        p.dot(x, 5, z, "fire", 0.8)
    smoke(p, 16, 4, 6, f, n=4, wide=1.0, material="soot", light=0.36)
    return p


def hideout(f=0):
    """A net and branches over a hole: they were here all along."""
    p = Plot(15, 10, 8)
    d = ((p.x + 0.5 - 7) / 6.6) ** 2 + ((p.y + 0.5 - 5) / 4.2) ** 2
    rough = ((p.x * 7 + p.y * 13) % 5) / 5
    top = (4 * (1 - d) * (0.8 + 0.4 * rough)).clip(0).round()
    p.solid(d < 1, top, 0, "olive", "olive", light=(0.6 - 0.05 * (p.x - 7) * 0.6 + 0.2 * (rough - 0.4)).clip(0.3, 0.8),
            front=lambda x, z: ("black", 0.3) if 5 <= x <= 8 and z < 2 else None)
    for x, y, z in ((2, 4, 2), (4, 7, 2), (9, 3, 4), (11, 6, 2), (7, 5, 4), (12, 4, 1)):
        p.dot(x, y, z + 1, "leaf2", 0.7)
        p.dot(x + 1, y, z + 1, "leaf", 0.5)
    for i in range(5):
        p.dot(12 + i * 0.4, 8, i, "wood", 0.6)
    p.dot(4, 9, 1, "fire", 0.7)
    p.dot(4, 9, 2 + f % 2, "fire", 0.9)
    return p


INFLUENCE = [
    ("boomfloat", boom_float, 4),
    ("boomcork", boom_cork, 4),
    ("heap", heap(0), 1),
    ("heap2", heap(1), 1),
    ("heap3", heap(2), 1),
    ("trestle", trestle, 1),
    ("greytents", grey_tents, 4),
    ("greytruck", grey_truck, 1),
    ("greypost", grey_post, 1),
    ("barricade", barricade, 8),
    ("hideout", hideout, 2),
]
