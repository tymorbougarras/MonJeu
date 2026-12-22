"""What lives between the towns (see place_kit.py): herds, camps, old stones,
strange rocks, mills, wind turbines, and what floats along the coasts. Part of
it is found all over the world, most of it in one part only (Wild.ts says
where).

Small on purpose, and in the colours of the land: nothing here belongs to the
game, so nothing may look like it does. Each entry of WILD: name, model, how
many pictures it has when it moves."""

import math

from place_kit import Plot, both, door, windows
from place_works import _hill, smoke

# ------------------------------------------------------------------- beasts


def beast(coat, *, long=3, tall=2, neck=0, head=None, back=None, legs="black", horn=None, load=None, tail=None, wool=False):
    """One animal seen from the side and a little from above. Two pictures: a
    step, and the other. `neck`: how far its head is held over its back."""

    def model(f=0):
        p = Plot(long + 4, 3, tall + neck + 5)
        x = 1
        hip = 2 if tall > 1 else 1
        for i in range(long):
            for k in range(tall):
                top = k == tall - 1
                name = back if back and (top if not wool else (i + k) % 2) else coat
                p.dot(x + i, 1, hip + k, name, 0.66 if top else 0.44)
            p.cast(x + i, 1, hip)
        # The legs go in pairs.
        for i in (0, long - 1):
            step = (f == 1) * (1 if i == 0 else -1) if long > 2 else 0
            for k in range(1, hip):
                p.dot(x + i + step, 1, k, legs, 0.34)
        for k in range(1, neck + 1):
            p.dot(x + long - (0 if neck < 3 else 1) + (k > 1), 1, hip + tall - 1 + k, coat, 0.6)
        at = x + long - (0 if neck < 3 else 1) + (neck > 1)
        p.dot(at, 1, hip + tall - 1 + neck, head or coat, 0.54)
        p.dot(at + 1, 1, hip + tall - 1 + neck, head or coat, 0.44)
        if horn:
            p.dot(at, 1, hip + tall + neck, horn, 0.8)
            if horn == "wood":
                p.dot(at - 1, 1, hip + tall + neck + 1, horn, 0.7)
                p.dot(at + 1, 1, hip + tall + neck + 1, horn, 0.7)
        if load:
            p.dot(x + 1, 1, hip + tall, load, 0.7)
            p.dot(x + 1, 1, hip + tall + 1, load, 0.56)
        if tail:
            p.dot(x - 1, 1, hip + tall - 1, tail, 0.5)
        return p

    return model


def elephant(f=0):
    p = Plot(11, 4, 10)
    for i in range(6):
        for k in range(3):
            p.dot(1 + i, 2, 3 + k, "rock", (0.36, 0.5, 0.7)[k])
        p.cast(1 + i, 2, 3)
    for i in (1 + f, 3, 5 - f, 6):
        for k in (1, 2):
            p.dot(i, 2, k, "rock", 0.3)
    p.dot(0, 2, 4, "rock", 0.34)
    for k in range(4, 7):
        for i in (7, 8):
            p.dot(i, 2, k, "rock", 0.62)
    p.dot(6, 2, 5, "soot", 0.5)  # an ear
    p.dot(6, 2, 4, "soot", 0.4)
    for k in range(1 + f, 5):
        p.dot(9, 2, k, "rock", 0.5)
    p.dot(10, 2, 3, "white", 0.8)
    return p


def giraffe(f=0):
    p = Plot(7, 3, 12)
    for i in range(3):
        p.dot(1 + i, 1, 4, "hay", 0.6)
        p.dot(1 + i, 1, 3, "rust" if i % 2 else "hay", 0.46)
        p.cast(1 + i, 1, 3)
    for k in (1, 2):
        p.dot(1 + (f if k == 1 else 0), 1, k, "hay", 0.36)
        p.dot(3 - (f if k == 1 else 0), 1, k, "hay", 0.36)
    for k in range(4):
        p.dot(4 + (k > 1), 1, 5 + k, "rust" if k % 2 else "hay", 0.6)
    p.dot(5, 1, 9, "hay", 0.7)
    p.dot(6, 1, 9, "wood", 0.5)
    return p


def kangaroo(f=0):
    p = Plot(6, 3, 8)
    up = 1 if f else 0
    for x, z, l in ((2, 2, 0.5), (3, 2, 0.5), (3, 3, 0.62), (3, 4, 0.66), (4, 5, 0.6), (1, 1, 0.42), (0, 1, 0.36), (4, 3, 0.4)):
        p.dot(x, 1, z + up, "rust", l)
    p.dot(4, 1, 6 + up, "wood", 0.6)
    p.dot(3, 1, 1, "wood", 0.36)
    p.cast(2, 1, 2)
    p.cast(3, 1, 2)
    return p


def bird(coat, wing, legs="black"):
    """Ostriches, flamingos, penguins: upright, on two legs."""

    def model(f=0):
        p = Plot(5, 3, 8)
        p.dot(1, 1, 3, coat, 0.6)
        p.dot(2, 1, 3, wing, 0.44)
        p.dot(2, 1, 4, coat, 0.7)
        p.dot(1 + f, 1, 2, legs, 0.4)
        p.dot(1 + f, 1, 1, legs, 0.4)
        p.dot(3, 1, 5, coat, 0.7)
        p.dot(3, 1, 6, coat, 0.76)
        p.dot(4, 1, 6 - f * 3, wing, 0.5)
        p.cast(1, 1, 2)
        p.cast(2, 1, 2)
        return p

    return model


def penguin(f=0):
    p = Plot(4, 3, 5)
    p.dot(1, 1, 1, "white", 0.6)
    p.dot(1, 1, 2, "white", 0.7)
    p.dot(0, 1, 2 - f, "black", 0.5)
    p.dot(2, 1, 1 + f, "black", 0.5)
    p.dot(1, 1, 3, "black", 0.6)
    p.dot(2, 1, 3, "hazard", 0.6)
    p.cast(1, 1, 1)
    return p


# ------------------------------------------------------------------- plants


def acacia(f=0):
    p = Plot(13, 8, 11)
    for k in range(6):
        p.dot(6 + (k > 3), 5, k + 1, "wood", 0.5)
    p.dot(5, 5, 5, "wood", 0.44)
    p.dot(4, 5, 6, "wood", 0.44)
    for x, y, r, h in ((4, 4, 2.6, 7), (8, 4, 3.4, 8)):
        p.dome(x, y, h, r, "leaf", flat=0.34)
    return p


def baobab(f=0):
    p = Plot(13, 9, 14)
    p.round(6.5, 6, 0, 2.1, 7, "wood", "wood", light=0.6)
    for x, z in ((3, 8), (4, 7), (9, 8), (10, 9), (6, 9), (7, 8), (2, 9)):
        p.dot(x, 6, z, "wood", 0.5)
    for x, y, r, h in ((2.5, 5, 1.6, 8), (6.5, 4, 2, 9), (10.5, 5, 1.6, 9)):
        p.dome(x, y, h, r, "leaf", flat=0.6)
    return p


def cactus(f=0):
    p = Plot(8, 5, 11)
    for k in range(8):
        p.dot(3, 3, k + 1, "leaf2", 0.72)
        p.dot(4, 3, k + 1, "leaf2", 0.46)
        p.cast(3, 3, k + 1)
    for x, z in ((1, 4), (2, 4), (1, 5), (1, 6), (5, 3), (6, 3), (6, 4), (6, 5)):
        p.dot(x, 3, z, "leaf2", 0.6)
    p.dot(3, 3, 9, "bloom", 0.7)
    return p


def blossom(f=0):
    """A tree in flower: the crowns of a cherry, a jacaranda, an ipê."""
    p = Plot(9, 9, 11)
    p.tree(4.5, 5, 2.9, "bloom")
    for x, y in ((1, 7), (7, 8), (4, 8), (2, 8)):
        p.dot(x, y, 0, "bloom", 0.62)
    return p


def birch(f=0):
    p = Plot(6, 6, 13)
    for k in range(5):
        p.dot(3, 4, k + 1, "black" if k == 2 else "white", 0.6)
    p.dome(3, 3, 5, 2.1, "leaf", flat=1.6)
    return p


def cypress(f=0):
    p = Plot(5, 5, 14)
    p.fir(2.5, 2.5, 10, 1.5, "leaf2")
    return p


def olive(f=0):
    p = Plot(7, 7, 8)
    p.tree(3.5, 4, 2.2, "olive2", 1)
    p.dot(2, 4, 3, "olive", 0.4)
    p.dot(5, 4, 4, "white", 0.55)
    return p


def bamboo(f=0):
    p = Plot(10, 7, 13)
    for i, (x, y, h) in enumerate(((1, 4, 8), (3, 3, 10), (5, 5, 8), (6, 3, 11), (8, 4, 9))):
        for k in range(h):
            p.dot(x + (k > h - 3 and i % 2), y, k + 1, "leaf" if k % 3 else "hay", 0.6)
        for d in (-1, 1, 2):
            p.dot(x + d, y, h - (d == 2), "leaf", 0.72 if d < 0 else 0.52)
        p.cast(x, y, h // 2)
    return p


# -------------------------------------------------------- the shared things


def turbine(f=0):
    """A tall white wind turbine, its blades going round."""
    p = Plot(17, 6, 28)
    for k in range(18):
        p.dot(8, 4, k + 1, "white", 0.62)
        if k < 7:
            p.dot(9, 4, k + 1, "white", 0.42)
        p.cast(8, 4, k)
    for b in range(3):
        a = 2 * math.pi * (b / 3 + f / 18)
        for r in range(1, 9):
            p.dot(8 + math.cos(a) * r, 4, 19 + math.sin(a) * r, "white", 0.84 if r < 6 else 0.6)
    p.dot(8, 4, 19, "steel", 0.4)
    return p


def panels(f=0):
    """Rows of solar panels, tilted south."""
    p = Plot(24, 15, 6)
    for row in range(3):
        for i in range(24):
            gap = i % 8 == 7
            for k in range(3):
                if gap:
                    continue
                shine = (i + row * 5) % 11 == k
                p.dot(i, row * 5 + 3, 3 - k, "white" if shine else "navy", 0.7 if shine else (0.62, 0.52, 0.42)[k])
            if not gap:
                p.cast(i, row * 5 + 2, 2)
    return p


def pylon(f=0):
    p = Plot(9, 5, 17)
    for k in range(13):
        w = 2 if k < 4 else 1 if k < 9 else 0
        p.dot(4 - w, 3, k + 1, "steel", 0.62)
        p.dot(4 + w, 3, k + 1, "steel", 0.36)
        if k % 3 == 1 and w:
            p.dot(4, 3, k + 1, "steel", 0.5)
        p.cast(4, 3, k)
    for z, r in ((8, 3), (11, 4)):
        for x in range(4 - r, 5 + r):
            p.dot(x, 3, z, "steel", 0.5)
        p.dot(4 - r, 3, z - 1, "glass", 0.7)
        p.dot(4 + r, 3, z - 1, "glass", 0.7)
    return p


def watertower(f=0):
    p = Plot(9, 8, 17)
    for x in (2, 6):
        for k in range(8):
            p.dot(x, 6, k + 1, "steel", 0.5)
    p.mast(4, 5, 0, 8, "steel")
    p.round(4.5, 4, 8, 3.4, 4, "white", "white")
    p.dome(4.5, 4, 12, 3.4, "main", flat=0.5)
    return p


def station(f=0):
    """Where cars stop on the highway: a roof over the pumps, a sign."""
    p = Plot(15, 8, 9)
    p.box(9, 1, 0, 6, 4, 4, "white", "white", front=windows(9, 1, tall=2))
    for x in (1, 6):
        p.box(x, 4, 0, 1, 1, 4, "steel", "steel")
        p.dot(x + 1, 5, 1, "red", 0.6)
        p.dot(x + 1, 5, 2, "white", 0.6)
    p.box(0, 2, 4, 8, 4, 1, "main", "white")
    p.dot(14, 7, 1, "steel", 0.5)
    p.dot(14, 7, 2, "steel", 0.5)
    p.dot(14, 7, 3, "main", 0.6)
    p.dot(14, 7, 4, "lamp", 0.7)
    return p


def bridge_tower(f=0):
    """One of the two that hold a great bridge, seen across the road."""
    p = Plot(11, 3, 17)
    for x in (0, 9):
        p.box(x, 0, 0, 2, 2, 16, "stone", "stone")
        p.dot(x, 0, 17, "lamp", 0.7)
    for z in (6, 13):
        p.box(1, 0, z, 9, 1, 1, "stone", "stone", shadow=False)
    return p


def camp(f=0):
    """Two tents round a fire."""
    p = Plot(17, 10, 8)
    for x, y in ((0, 1), (11, 2)):
        p.gable(x, y, 0, 6, 5, 4, "white", "hay", along="y", front=door(x + 2, 3, 2, "wood"))
    p.box(7, 7, 0, 3, 1, 1, "wood", "wood")
    p.dot(8, 7, 2, "fire", 0.7)
    p.dot(8, 7, 3 + (f % 2), "fire", 0.9)
    p.dot(7 + (f // 2) % 2, 7, 3, "fire", 0.6)
    return p


def chapel(f=0):
    """Alone in the fields, one bell."""
    p = Plot(10, 9, 15)
    p.box(1, 2, 0, 6, 6, 4, "roof", "wall", front=door(3, 3, 2))
    p.gable(1, 2, 4, 6, 6, 3, "roof", "wall", along="y")
    p.box(6, 4, 0, 3, 3, 8, "wall", "wall", front=windows(7, 5, 3, 9))
    p.hip(6, 4, 8, 3, 3, 3, "roof", "wall")
    p.mast(7, 5, 11, 2, "white")
    return p


def stadium(f=0):
    """An open ring of stands round a pitch, under four lamps."""
    p = Plot(27, 19, 13)
    cx, cy = 13.5, 9.5
    dist = ((p.x + 0.5 - cx) / 13.4) ** 2 + ((p.y + 0.5 - cy) / 9.4) ** 2
    out = (dist <= 1) & (dist > 0.42)
    up = 2 + ((dist - 0.42) / 0.58).clip(0, 1) * 4
    p.solid(dist <= 0.5, 0, 0, "grass", "grass", light=0.62)
    p.solid(out, up.round(), 0, lambda i, j: "main" if (i // 3) % 2 else "white", "concrete")
    for i in range(9, 18):
        for j in (7, 12):
            p.dot(i, j, 0, "white", 0.7)
    for j in range(7, 13):
        for i in (9, 13, 17):
            p.dot(i, j, 0, "white", 0.7)
    for x, y in ((3, 3), (23, 3), (3, 16), (23, 16)):
        p.mast(x, y, 0, 10, "steel")
        for d in (-1, 0, 1):
            p.dot(x + d, y + 1, 11, "window", 0.7)
    return p


def pitch(f=0):
    """The village plays football: two goals, some players."""
    p = Plot(21, 13, 4)
    p.solid((p.x < 21) & (p.y < 13), 0, 0, lambda i, j: "grass" if (i // 3) % 2 else "leaf", "grass", light=0.6)
    for i in range(21):
        for j in (0, 12):
            p.dot(i, j, 0, "white", 0.7)
    for j in range(13):
        for i in (0, 10, 20):
            p.dot(i, j, 0, "white", 0.7)
    run = (0, 1, 2, 1)[f % 4]
    for i, (x, y) in enumerate(((4, 4), (7, 8), (13, 3), (16, 9), (11, 6))):
        p.dot(x + (run if i % 2 else -run), y, 1, "main" if i % 2 else "white", 0.8)
    p.dot(9 + run * 2, 6 - run, 0, "white", 1)
    return p


def orchard_row(f=0):
    p = Plot(21, 14, 7)
    for j in range(3):
        for i in range(4):
            p.tree(2.5 + i * 5 + (j % 2), 2.5 + j * 4.5, 1.6, "leaf", 1)
            p.dot(2 + i * 5 + (j % 2), 2.5 + j * 4.5, 3, "bloom", 0.7)
    return p


def well(f=0):
    p = Plot(7, 6, 9)
    p.round(3.5, 4, 0, 2.2, 2, "water", "stone")
    for x in (1, 5):
        p.mast(x, 3, 0, 5, "wood")
    p.gable(0, 2, 5, 7, 3, 2, "roof", "wood", along="x")
    return p


def rocks(f=0):
    p = Plot(15, 9, 8)
    _hill(p, 5, 5, 4.4, 3.2, 5, 5)
    _hill(p, 11, 6, 3, 2.2, 3, 9)
    p.dot(8, 8, 0, "grass", 0.6)
    p.dot(1, 8, 0, "grass", 0.6)
    return p


def memorial(f=0):
    """Where a great battle was fought: a stone, an eternal flame, wreaths."""
    p = Plot(13, 9, 15)
    p.box(1, 2, 0, 11, 6, 1, "stone", "stone")
    p.box(3, 3, 1, 7, 4, 1, "stone", "stone")
    p.box(5, 4, 2, 3, 2, 9, "stone", "stone")
    p.hip(5, 4, 11, 3, 2, 2, "gold", "gold")
    p.dot(6, 8, 2, "fire", 0.7 + 0.2 * (f % 2))
    p.dot(6 + f % 2, 8, 3, "fire", 0.9)
    for x in (3, 9):
        p.dot(x, 7, 2, "red", 0.6)
        p.dot(x, 7, 1, "leaf2", 0.6)
    return p


def battlestone(f=0):
    """The stone of a named battle (Memorials.ts): a low, wide slab on two
    steps, one wreath hung in the middle of its face, a flame at its foot."""
    p = Plot(15, 8, 13)
    p.box(0, 1, 0, 15, 7, 1, "rock", "rock", light=0.62)
    p.box(2, 2, 1, 11, 4, 1, "concrete", "rock", light=0.6)

    def face(x, z):
        dx, dz = x - 7, z - 5
        far = abs(dx) + abs(dz)
        if max(abs(dx), abs(dz)) == 2 and far < 4:
            if (dx, dz) == (0, -2):
                return "red", 0.55
            return "leaf2", 0.72 if dx < dz else 0.42
        # The light runs down its west edge.
        return "concrete", 0.74 if x == 3 else 0.3 if x == 11 else 0.54

    # A flat gable: the middle stands a little higher.
    off = abs(p.x - 7)
    slab = (off <= 4) & (p.y >= 2) & (p.y <= 3)
    top = 8 + (off <= 3) * 1 + (off <= 1) * 1
    p.solid(slab, top, 2, "concrete", "concrete", light=0.86, front=face)
    for x, lit in ((6, 0.5), (7, 0.3), (8, 0.2)):
        p.dot(x, 6, 1, "copper", lit)
    p.dot(7, 6, 2, "fire", 0.72 + 0.2 * (f % 2))
    return p


def wreck(f=0):
    """A burnt-out tank, its gun hanging."""
    p = Plot(13, 8, 9)
    p.box(1, 3, 0, 9, 4, 2, "rust", "black")
    p.box(3, 4, 2, 4, 2, 2, "rust", "black")
    for i in range(4):
        p.dot(7 + i, 5, 3 - i * 0.5, "black", 0.5)
    for i in (1, 4, 7):
        p.dot(i, 7, 1, "black", 0.6)
    smoke(p, 5, 5, 4, f, n=3, wide=0.6, material="soot", light=0.4)
    return p


def crosses(f=0):
    p = Plot(17, 10, 5)
    for j in range(3):
        for i in range(5):
            x, y = 1 + i * 3 + j % 2, 2 + j * 3
            for k in range(3):
                p.dot(x, y, k, "white", 0.7)
            p.dot(x - 1, y, 2, "white", 0.7)
            p.dot(x + 1, y, 2, "white", 0.5)
            p.cast(x, y, 1)
    return p


def balloon(f=0):
    """A hot-air balloon, high over its shadow."""
    p = Plot(11, 6, 30)
    for dx in range(-5, 6):
        for dz in range(-6, 6):
            if dx * dx / 25 + dz * dz / (30 if dz > 0 else 38) > 1:
                continue
            band = ("red", "white", "bloom", "white")[(dx + 6) % 4]
            p.dot(5 + dx, 4, 20 + dz, band, 0.62 - dx * 0.05 + dz * 0.03)
    for k in (12, 13):
        p.dot(3 + (k == 12), 4, k, "wood", 0.4)
        p.dot(7 - (k == 12), 4, k, "wood", 0.4)
    for dx in (0, 1, 2):
        p.dot(4 + dx, 4, 10, "wood", 0.44)
        p.dot(4 + dx, 4, 11, "wood", 0.6)
    p.dot(5, 4, 12, "fire", 0.7 + 0.2 * (f % 2))
    for dx in range(-2, 3):
        p.cast(2 + dx, 2, 4)
        p.cast(2 + dx, 3, 4)
    return p


# ------------------------------------------- things of one part of the world


def standing_stones(f=0):
    p = Plot(21, 15, 9)
    for i in range(9):
        a = 2 * math.pi * i / 9
        x, y = 10 + math.cos(a) * 8, 8 + math.sin(a) * 5
        p.box(int(x), int(y), 0, 2, 1, 5, "rock", "rock")
        if i % 3 == 0:
            p.box(int(x) - 2, int(y), 5, 5, 1, 1, "rock", "rock")
    p.box(9, 8, 0, 3, 1, 3, "rock", "rock")
    return p


def old_tower(f=0):
    """What is left of a castle, ivy on it."""
    p = Plot(16, 11, 15)
    p.round(4.5, 5, 0, 3.4, 10, "stone", "stone", front=windows(4, 4, 9, 4, material="black"))
    p.box(8, 4, 0, 7, 2, 5, "stone", "stone", front=lambda x, z: ("black", 0.3) if x == 11 and z < 3 else None)
    p.box(13, 4, 5, 2, 2, 2, "stone", "stone")
    for x, y, z in ((2, 8, 3), (3, 8, 2), (3, 8, 4), (9, 6, 2), (10, 6, 3), (14, 6, 5)):
        p.dot(x, y, z, "leaf2", 0.6)
    for x, y in ((7, 9), (12, 9), (15, 8)):
        p.box(x, y, 0, 1, 1, 1, "rock", "rock")
    return p


def columns(f=0):
    """A temple nobody prays in any more."""
    p = Plot(19, 11, 13)
    p.box(1, 2, 0, 17, 8, 1, "stone", "stone")
    p.box(2, 3, 1, 15, 6, 1, "stone", "stone")
    for i, h in enumerate((8, 8, 8, 5, 7, 3)):
        p.round(3.5 + i * 2.6, 7, 2, 1, h, "white", "white")
    for i, h in enumerate((8, 8, 6, 8, 2)):
        p.round(3.5 + i * 3, 4, 2, 1, h, "white", "white")
    p.box(2, 6, 10, 8, 2, 1, "stone", "stone")
    return p


def sphinx(f=0):
    p = Plot(19, 9, 11)
    p.box(1, 3, 0, 13, 4, 4, "flat", "flat")
    p.box(12, 3, 0, 6, 1, 2, "flat", "flat")
    p.box(12, 6, 0, 6, 1, 2, "flat", "flat")
    p.box(11, 3, 4, 4, 4, 5, "flat", "flat", front=both(
        lambda x, z: ("sky", 0.5) if x in (11, 14) else None,
        lambda x, z: ("black", 0.4) if z == 7 and x in (12, 13) else None))
    return p


def black_tent(f=0):
    """The low tents of the desert, open on the lee side; a fire, jars."""
    p = Plot(19, 10, 7)
    u = (p.x - 7) / 8
    mask = (p.x < 15) & (p.y >= 1) & (p.y < 7)
    p.solid(mask, (3.6 - 1.6 * (u * u) + ((p.x % 5) == 2) * 0.9).clip(1, 5).round(), 0, lambda i, j: "red" if j == 3 else "black", "wood",
            light=0.66, front=lambda x, z: ("red", 0.5) if z == 2 and x % 2 else None)
    p.dot(17, 7, 1, "fire", 0.8)
    p.dot(17, 7, 2 + f % 2, "fire", 0.9)
    p.dot(16, 5, 1, "brick", 0.6)
    p.dot(17, 5, 1, "brick", 0.6)
    return p


def mesa(f=0):
    """A red table of rock, in layers."""
    p = Plot(27, 15, 14)
    ds = ((p.x + 0.5 - 13.5) / 13) ** 2 + ((p.y + 0.5 - 8) / 6.6) ** 2
    wob = 0.12 * (((p.x * 7 + p.y * 3) % 5) / 5)
    
    def strata(x, z):
        return "rust", 0.54 if z % 4 == 3 else 0.4 - 0.05 * ((x * 3 + z) % 3)

    p.solid(ds + wob <= 1, 3, 0, "rust", "rust", light=0.56, front=strata)
    p.solid(ds + wob <= 0.66, 9, 3, "rust", "rust", light=0.7, front=strata)
    p.solid(ds + wob <= 0.42, 10, 9, "flat", "rust", light=0.6, front=strata)
    return p


def red_dome(f=0):
    """Uluru: one great rounded rock."""
    p = Plot(29, 13, 12)
    u, v = (p.x + 0.5 - 14.5) / 14, (p.y + 0.5 - 7) / 5.6
    d = u * u * u * u + v * v
    up = ((1 - d).clip(0, 1) ** 0.4 * 8.5).round()
    light = 0.62 - 0.14 * u - 0.14 * v - 0.08 * ((p.x % 4) == 1)
    p.solid(d <= 1, up, 0, "rust", "rust", light=light, front=lambda x, z: ("rust", 0.36 + 0.03 * z))
    return p


def karst(f=0):
    """Tall green stones out of the plain."""
    p = Plot(23, 12, 21)
    for cx, cy, r, h in ((4, 5, 3.2, 11), (11, 4, 3.8, 17), (18, 6, 3.2, 12), (14, 8, 2.4, 7)):
        p.round(cx, cy, 0, r, h - 3, "rock", "rock", front=lambda x, z: "leaf2" if (x * 5 + z * 3) % 7 < 2 else None)
        p.dome(cx, cy, h - 3, r + 0.3, "leaf2", flat=1.1)
    return p


def chimneys(f=0):
    """Fairy chimneys: cones of pale stone in dark hats."""
    p = Plot(19, 11, 14)
    for cx, cy, r, h in ((3, 5, 2.4, 7), (8, 4, 3, 10), (13, 6, 2.4, 8), (16.5, 4, 2, 6), (6, 8.5, 1.8, 5)):
        p.cone(cx, cy, 0, r, h, "flat")
        p.dome(cx, cy, h - 1.5, 1.4, "rock", flat=0.8)
        p.dot(cx, cy + r, 1, "black", 0.4)
    return p


def geyser(f=0):
    """A steaming pool that blows every now and then."""
    p = Plot(15, 10, 24)
    d = ((p.x + 0.5 - 7) / 6.6) ** 2 + ((p.y + 0.5 - 5.5) / 4) ** 2
    p.solid(d <= 1, 0, 0, "flat", "flat", light=0.66)
    p.solid(d <= 0.6, 0, 0, "sky", "sky", light=0.72)
    p.solid(d <= 0.16, 0, 0, "navy", "navy", light=0.6)
    h = (0, 5, 12, 16, 14, 8, 3, 0)[f % 8]
    for k in range(h):
        w = 0 if k < h * 0.4 else 1 if k < h * 0.8 else 2
        for dx in range(-w, w + 1):
            if (dx + k + f) % 3 or w == 0:
                p.dot(7 + dx, 5, k + 1, "white" if k < h - 3 else "smoke", 0.8)
    smoke(p, 7, 5, max(1, h * 0.7), f, n=3, wide=0.8)
    return p


def igloo(f=0):
    p = Plot(13, 9, 8)
    p.dome(5.5, 4.5, 0, 4.2, "white", flat=0.9)
    p.box(9, 4, 0, 3, 3, 2, "white", "white", front=door(10, 2))
    for x, z in ((3, 2), (5, 3), (7, 2)):
        p.dot(x, 8, z, "sky", 0.7)
    return p


def chum(f=0):
    """The reindeer herders' tents of hides on poles."""
    p = Plot(17, 9, 14)
    for cx, h in ((4, 10), (12.5, 8)):
        p.cone(cx, 5, 0, 3.7, h, "wood")
        for d in (-1, 0, 1):
            p.dot(cx + d, 5, h + 1 + (d == 0), "black", 0.4)
        p.dot(cx - 0.5, 8.4, 1, "black", 0.3)
        p.dot(cx - 0.5, 8.4, 2, "black", 0.3)
    p.dot(8, 8, 1, "fire", 0.8)
    p.dot(8, 8, 2 + f % 2, "fire", 0.9)
    return p


def totem(f=0):
    p = Plot(13, 7, 15)
    for x, h in ((3, 11), (9, 8)):
        for k in range(h):
            name = ("red", "white", "black", "wood", "sky")[(k + x) % 5]
            p.dot(x, 4, k + 1, name, 0.66)
            p.dot(x + 1, 4, k + 1, name, 0.42)
            p.cast(x, 4, k)
        for d in (-2, -1, 2, 3):
            p.dot(x + d, 4, h - 2, "red" if d in (-2, 3) else "black", 0.6)
    return p


def moai(f=0):
    p = Plot(23, 9, 12)
    p.box(0, 4, 0, 23, 4, 1, "rock", "rock")
    for i in range(5):
        h = (7, 8, 6, 8, 7)[i]
        x = 1 + i * 4.4
        p.box(int(x), 5, 1, 3, 2, h, "rock", "rock", front=lambda a, z, x=int(x), h=h: ("black", 0.3) if z == h - 1 and a != x + 1 else ("rock", 0.62) if a == x + 1 and z > h - 4 else None)
        if i in (1, 3):
            p.box(int(x), 5, h + 1, 3, 2, 1, "rust", "rust")
    return p


def jungle_pyramid(f=0):
    """A small pyramid the forest is taking back."""
    p = Plot(21, 16, 17)
    for k in range(5):
        p.box(1 + k * 2, 1 + k, k * 2, 19 - k * 4, 14 - k * 2.5, 2, "stone", "stone", light=0.6, front=lambda x, z: ("stone", 0.16 if z % 2 else 0.3))
    for k in range(10):
        p.dot(10, 15 - k // 1.4, k + 1, "white", 0.7)
        p.dot(11, 15 - k // 1.4, k + 1, "white", 0.5)
    p.box(8, 6, 10, 5, 3, 3, "stone", "stone", front=door(10, 2, 1, "black"))
    for x, y, z in ((3, 14, 1), (5, 12, 3), (16, 13, 3), (17, 14, 1), (14, 10, 6)):
        p.dome(x, y - 1, z, 1.6, "leaf2")
    return p


def lost_temple(f=0):
    """Three towers of carved stone among the roots."""
    p = Plot(23, 13, 17)
    p.box(1, 5, 0, 21, 6, 3, "rock", "rock", front=windows(3, 1, 4, 9, material="black"))
    for cx, h in ((5, 7), (11.5, 10), (18, 7)):
        p.box(int(cx) - 2, 5, 3, 5, 4, h - 5, "rock", "rock", front=door(int(cx), 2, 1, "black"))
        p.dome(cx + 0.5, 7, h - 2, 2.3, "rock", flat=1.7)
    for x, y, z in ((2, 10, 2), (9, 10, 1), (15, 10, 3), (21, 9, 2)):
        p.dome(x, y, z, 1.4, "leaf2")
    return p


def flags(f=0):
    """Prayer flags from a white stupa to its poles."""
    p = Plot(23, 9, 13)
    p.box(9, 3, 0, 5, 4, 3, "white", "white")
    p.dome(11.5, 5, 3, 2.2, "white")
    p.mast(11, 5, 5, 4, "gold")
    for x in (1, 21):
        p.mast(x, 5, 0, 7, "wood")
    for side in (-1, 1):
        for i in range(9):
            sag = 9 - i * 0.55 - math.sin(i / 9 * math.pi) * 1.6
            name = ("sky", "white", "red", "leaf", "hazard")[i % 5]
            p.dot(11 + side * (i + 1), 5, sag, name, 0.7 if (i + f) % 2 else 0.54)
    return p


def shrine(f=0):
    """A red gate, two lanterns, a small altar under a bent roof."""
    p = Plot(15, 12, 12)
    p.box(5, 1, 0, 5, 4, 3, "wood", "white", front=door(7, 2))
    p.hip(3, 0, 3, 9, 6, 3, "roof", "roof")
    for x in (3, 11):
        p.mast(x, 9, 0, 6, "red")
    for x in range(2, 13):
        p.dot(x, 10, 7, "red", 0.7)
        if 2 < x < 12:
            p.dot(x, 10, 5, "red", 0.5)
    for x in (1, 13):
        p.dot(x, 11, 1, "stone", 0.6)
        p.dot(x, 11, 2, "window", 0.7)
    return p


def gopuram(f=0):
    """A little painted temple gate at the edge of the fields."""
    p = Plot(11, 8, 14)
    p.box(1, 2, 0, 9, 4, 3, "stone", "stone", front=door(4, 3, 3, "black"))
    for k in range(4):
        p.box(2 + k, 2, 3 + k * 2, 7 - 2 * k, 4 - k // 2, 2, "bloom" if k % 2 else "sky", ("red", "hazard", "sky", "bloom")[k])
    p.dot(5, 4, 12, "gold", 0.9)
    return p


def haystacks(f=0):
    p = Plot(15, 9, 8)
    for x, y, r, h in ((3, 4, 2.6, 5), (9, 3, 2.6, 5), (12, 6.4, 2.2, 4)):
        p.cone(x, y, 0, r, h, "hay")
        p.dot(x, y, h + 1, "wood", 0.5)
    return p


def racks(f=0):
    """Fish drying on wooden frames by the cold sea."""
    p = Plot(17, 10, 8)
    for y in (3, 7):
        for x in (1, 8, 15):
            p.mast(x, y, 0, 5, "wood")
        for x in range(1, 16):
            p.dot(x, y + 1, 5, "wood", 0.6)
            if x % 2:
                p.dot(x, y + 1, 4, "steel", 0.6)
                p.dot(x, y + 1, 3, "steel", 0.44)
    return p


def bothy(f=0):
    """The herdsman's stone hut, low under turf."""
    p = Plot(11, 8, 9)
    p.box(1, 2, 0, 9, 5, 3, "grass", "rock", front=both(door(4, 2), windows(7, 1, 9, 9)))
    p.gable(1, 2, 3, 9, 5, 3, "grass", "rock", along="x", over=1)
    p.box(8, 3, 4, 1, 1, 3, "rock", "rock")
    return p


# -------------------------------------------------------------- on the water


def sail(kind="white", two=False, lateen=False):
    def model(f=0):
        p = Plot(9, 4, 10)
        for i in range(7):
            p.dot(1 + i, 2, 1, "wood", 0.6 if i < 4 else 0.44)
            if 0 < i < 6:
                p.dot(1 + i, 2, 0, "wood", 0.3)
        p.mast(4, 1, 1, 6, "wood")
        for k in range(5):
            wide = 4 - (k * 4) // 5 if not lateen else 1 + k // 2
            for i in range(wide):
                p.dot(5 + i - (k if lateen else 0) // 3, 2, 3 + k, kind, 0.8 - i * 0.08)
        if two:
            for k in range(3):
                for i in range(2 - k // 2):
                    p.dot(3 - i, 2, 3 + k, kind, 0.66)
        # Its wake.
        p.dot(0, 2, 0 - f, "white", 0.7)
        p.dot(8, 3 - f, 0, "white", 0.7)
        return p

    return model


def canoe(f=0):
    p = Plot(8, 3, 4)
    for i in range(6):
        p.dot(1 + i, 1, 1 + (i in (0, 5)), "wood", 0.62)
    p.dot(3, 1, 2, "red", 0.7)
    p.dot(3, 1, 3, "brick", 0.5)
    p.dot(4 + f, 2, 1, "hay", 0.8)
    return p


def whale(f=0):
    """A back that rolls over, a spout, a tail, and nothing for a while."""
    p = Plot(17, 7, 13)
    if f in (1, 2, 3, 4):
        for i in range(9):
            h = (1, 2, 2, 3, 3, 2, 2, 1, 1)[i] - (f == 1) - (f == 4)
            for k in range(max(0, h)):
                p.dot(4 + i, 4, k, "navy", 0.5 if k < h - 1 else 0.72)
        p.dot(3, 4, 0, "white", 0.7)
        p.dot(13, 4, 0, "white", 0.7)
    if f in (2, 3):
        for k in range(3 + 2 * (f == 3)):
            p.dot(11, 4, 3 + k, "white", 0.9)
        for d in (-1, 1):
            p.dot(11 + d, 4, 5 + 2 * (f == 3), "smoke", 0.9)
            p.dot(11 + 2 * d, 4, 4 + 2 * (f == 3), "smoke", 0.9)
    if f in (5, 6):
        for k in range(4 if f == 5 else 2):
            p.dot(5, 4, k, "navy", 0.5)
        for d in (1, 2, 3):
            z = (4 if f == 5 else 2) + (d > 1)
            p.dot(5 - d, 4, z, "navy", 0.66)
            p.dot(5 + d, 4, z, "navy", 0.5)
        p.dot(3, 4, 0, "white", 0.7)
        p.dot(7, 4, 0, "white", 0.7)
    if f in (0, 7):
        for i in range(3):
            p.dot(4 + i * 3, 4, 0, "white", 0.6)
    return p


def dolphins(f=0):
    p = Plot(15, 6, 8)
    for n, x in enumerate((1, 7)):
        t = (f + n * 2) % 6
        z = (0, 2, 3, 2, 0, -9)[t]
        if z < 0:
            continue
        for i in range(4):
            p.dot(x + t + i, 3, z + (1 if i in (1, 2) else 0), "steel", 0.62 - 0.1 * i)
        p.dot(x + t + 1, 3, z + 2, "steel", 0.4)
        if z == 0:
            p.dot(x + t, 3, 0, "white", 0.9)
    return p


def iceberg(seed):
    def model(f=0):
        p = Plot(17, 9, 12)
        shapes = {1: ((5, 4, 4, 6), (10, 5, 4, 9), (13, 5, 2.6, 4)), 2: ((8, 4, 6.5, 4), (6, 4, 3, 8))}[seed]
        for cx, cy, r, h in shapes:
            p.round(cx, cy, 0, r, 1, "sky", "sky", light=0.8)
            p.cone(cx, cy, 1, r * 0.92, h, "white")
        return p

    return model


def beach(f=0):
    """Parasols on the sand, seen from above, and towels."""
    p = Plot(23, 11, 4)
    for i, (x, y) in enumerate(((3, 3), (11, 2), (18, 4), (7, 8), (15, 9))):
        name = ("red", "sky", "hazard", "bloom", "red")[i]
        for dx in range(-2, 3):
            for dz in range(-2, 3):
                if dx * dx + dz * dz > 5:
                    continue
                slice_ = int((math.atan2(dz, dx) / math.pi * 3 + 3.01)) % 2
                p.dot(x + dx, y - dz, 2, name if slice_ else "white", 0.62 - 0.04 * dx)
        p.dot(x, y, 2, "white", 0.9)
        for k in range(2):
            p.dot(x + 3 + k, y + 2, 0, ("white", "bloom", "sky")[i % 3], 0.7)
        p.cast(x + 1, y + 2, 1)
        p.cast(x, y + 2, 1)
    return p


def stilt_huts(f=0):
    """Huts over the lagoon, on one walkway."""
    p = Plot(25, 11, 11)
    for x in range(25):
        p.dot(x, 9, 1, "wood", 0.7)
        p.dot(x, 10, 1, "wood", 0.5)
    for i, x in enumerate((1, 9, 17)):
        for a in (x + 1, x + 5):
            p.mast(a, 6, 0, 2, "wood")
        p.box(x + 1, 3, 2, 5, 4, 3, "hay", "wood", front=door(x + 3, 4, 1))
        p.hip(x, 2, 5, 7, 6, 4, "hay", "hay")
        p.dot(x + 3, 8, 1, "wood", 0.6)
    return p


WILD = [
    # Beasts of the field, and of nowhere else than where they live.
    ("horse", beast("wood", long=3, tall=2, neck=1, tail="black"), 2),
    ("horse2", beast("white", long=3, tall=2, neck=1, tail="black"), 2),
    ("camel", beast("hay", long=3, tall=2, neck=2, load="red"), 2),
    ("cow", beast("white", long=4, tall=2, back="black", wool=True, head="black"), 2),
    ("ox", beast("wood", long=4, tall=2, head="black", horn="white"), 2),
    ("bison", beast("wood", long=4, tall=3, head="black"), 2),
    ("yak", beast("black", long=4, tall=2, horn="white", back="soot"), 2),
    ("buffalo", beast("black", long=4, tall=2, horn="white"), 2),
    ("goat", beast("white", long=2, tall=1, head="black", horn="black"), 2),
    ("ewe", beast("white", long=3, tall=1, head="black"), 2),
    ("deer", beast("rust", long=3, tall=2, neck=1, horn="wood"), 2),
    ("reindeer", beast("rock", long=3, tall=2, neck=1, horn="wood", head="white"), 2),
    ("moose", beast("wood", long=4, tall=3, neck=1, horn="wood"), 2),
    ("llama", beast("white", long=3, tall=2, neck=2, head="wood"), 2),
    ("zebra", beast("white", long=4, tall=2, neck=1, back="black", wool=True, head="black"), 2),
    ("bear", beast("wood", long=4, tall=2), 2),
    ("icebear", beast("white", long=4, tall=2, legs="white"), 2),
    ("elephant", elephant, 2),
    ("giraffe", giraffe, 2),
    ("kangaroo", kangaroo, 2),
    ("ostrich", bird("black", "white", "brick"), 2),
    ("flamingo", bird("bloom", "red", "brick"), 2),
    ("penguin", penguin, 2),
    ("acacia", acacia, 1),
    ("baobab", baobab, 1),
    ("cactus", cactus, 1),
    ("blossom", blossom, 1),
    ("birch", birch, 1),
    ("cypress", cypress, 1),
    ("olivetree", olive, 1),
    ("bamboo", bamboo, 1),
    ("turbine", turbine, 6),
    ("panels", panels, 1),
    ("pylon", pylon, 1),
    ("watertower", watertower, 1),
    ("station", station, 1),
    ("bridgetower", bridge_tower, 1),
    ("camp", camp, 4),
    ("chapel", chapel, 1),
    ("stadium", stadium, 1),
    ("pitch", pitch, 4),
    ("orchard", orchard_row, 1),
    ("well", well, 1),
    ("rocks", rocks, 1),
    ("memorial", memorial, 2),
    ("wreck", wreck, 8),
    ("crosses", crosses, 1),
    ("balloon", balloon, 2),
    ("stones", standing_stones, 1),
    ("oldtower", old_tower, 1),
    ("columns", columns, 1),
    ("sphinx", sphinx, 1),
    ("blacktent", black_tent, 2),
    ("mesa", mesa, 1),
    ("reddome", red_dome, 1),
    ("karst", karst, 1),
    ("chimneys", chimneys, 1),
    ("geyser", geyser, 8),
    ("igloo", igloo, 1),
    ("chum", chum, 2),
    ("totem", totem, 1),
    ("moai", moai, 1),
    ("junglepyramid", jungle_pyramid, 1),
    ("losttemple", lost_temple, 1),
    ("flags", flags, 2),
    ("shrine", shrine, 1),
    ("gopuram", gopuram, 1),
    ("haystacks", haystacks, 1),
    ("racks", racks, 1),
    ("bothy", bothy, 1),
    ("sailboat", sail("white", two=True), 2),
    ("dhow", sail("hay", lateen=True), 2),
    ("junk", sail("rust"), 2),
    ("canoe", canoe, 2),
    ("whale", whale, 8),
    ("dolphins", dolphins, 6),
    ("iceberg", iceberg(1), 1),
    ("iceberg2", iceberg(2), 1),
    ("beach", beach, 1),
    ("stilts", stilt_huts, 1),
    # The named battles.
    ("battlestone", battlestone, 2),
]
