"""Everything a country builds besides its towns (see place_kit.py): farms,
airports, harbours, factories, forts, mines, and what stands around them.

Four pixels to a tile. Cores fit a plot of 27 by 15. Each entry of WORKS:
name, model, and how many pictures it has when it moves."""

import math

from place_kit import Plot, both, door, windows

# --------------------------------------------------------------------- bits


def smoke(p, x, y, z, f, *, frames=8, n=4, wide=1.0, material="smoke", light=0.62):
    """Puffs that rise and drift east with the wind, over `frames` pictures."""
    for i in range(n):
        t = ((f / frames + i / n) % 1.0) * n
        r = (0.8 + t * 0.55) * wide
        cx, cz = x + 0.5 + t * 2.1 + math.sin(i * 2.1 + t) * 0.6, z + 1.5 + t * 3.2
        fade = t / n
        for px in range(int(cx) - 4, int(cx) + 6):
            for pz in range(int(cz) - 4, int(cz) + 6):
                dx, dz = px - cx, pz - cz
                d = math.hypot(dx, dz)
                if d > r or (fade > 0.72 and (px + pz) % 2):
                    continue
                lit = light + 0.16 * (-dx + dz) / max(r, 1) * 0.6 - fade * 0.08
                p.dot(px, y + 1, pz, material, max(0.2, lit))


def drum(p, x, y, z=0, material="hazard"):
    p.box(x, y, z, 2, 2, 2, material, material, rim=0.16)


def crate(p, x, y, w=4, d=2, z=0, material="navy"):
    """A container, ribbed."""
    p.box(x, y, z, w, d, 2, material, material, front=lambda i, k: (material, 0.3 if (i - x) % 2 else 0.44))


def lamps(p, x, y, h, f, frames=4):
    p.mast(x, y, 0, h, "steel", "lamp" if f % frames < frames // 2 else None)


def barrel(p, x, y, w, d, rise, roof, wall, z=0, walls=2, front=None):
    """A half-round roof whose axis runs north to south: hangars."""
    u = (p.x - x + 0.5) / w * 2 - 1
    mask = (p.x >= x) & (p.x < x + w) & (p.y >= y) & (p.y < y + d)
    up = (abs(1 - u * u) ** 0.5) * rise
    top = z + walls + up.round()
    lit = 0.62 - 0.26 * u
    ribs = (p.y - y) % 3 == 0
    return p.solid(mask, top, z, roof, wall, light=lit - 0.07 * ribs, front=front)


# -------------------------------------------------------------------- farms


def farm(f=0):
    """The farmyard: a great barn in the owner's colour, a house, two silos."""
    p = Plot(27, 14, 26)
    p.box(9, 1, 0, 12, 9, 6, "barn", "wood", front=both(
        lambda x, z: ("white", 0.5) if z < 5 and x in (12, 17) else None,
        lambda x, z: ("white", 0.5) if z == 4 and 12 < x < 17 else None,
        lambda x, z: ("white", 0.42) if z < 4 and 12 < x < 17 and (x - 13 == z or 16 - x == z) else None,
        lambda x, z: ("door", 0.3) if z < 4 and 12 < x < 17 else None))
    p.gable(9, 1, 6, 12, 9, 4, "barn", "wood", along="x", over=1)
    for x, h in ((3.5, 13), (7, 10)):
        p.round(x, 4, 0, 1.9, h, "steel", "white", front=lambda i, z: ("steel" if z % 4 == 3 else None))
        p.dome(x, 4, h, 1.9, "steel")
    p.box(0, 8, 0, 8, 5, 4, "roof", "wall", front=both(door(3), windows(1, 2, 2, 9)))
    p.gable(0, 8, 4, 8, 5, 3, "roof", "wall", along="x")
    p.box(1, 10, 5, 1, 1, 3, "brick", "brick")
    for x, y in ((22, 9), (24, 9), (23, 7)):
        p.box(x, y, 0, 2, 2, 2, "hay", "hay", rim=0.14)
    p.tree(24.5, 3, 2.4, "leaf")
    # A tractor.
    p.box(21, 12, 1, 3, 1, 2, "red", "red")
    p.dot(21, 13, 0, "black", 0.4)
    p.dot(23, 13, 0, "black", 0.4)
    return p


def _fence(p, x, y, w, d, material="wood"):
    """Posts and a rail round a pen."""
    for i in range(w):
        for j in (0, d - 1):
            p.dot(x + i, y + j, 1, material, 0.5 if i % 2 else 0.34)
    for j in range(d):
        for i in (0, w - 1):
            p.dot(x + i, y + j, 1, material, 0.5 if j % 2 else 0.34)


def _beast(p, x, y, coat, spot=None):
    """One animal seen from above: a body, a head, a shadow."""
    p.dot(x, y, 1, coat, 0.6)
    p.dot(x + 1, y, 1, spot or coat, 0.5)
    p.dot(x + 2, y, 2, spot or coat, 0.4)
    p.cast(x + 1, y, 1)


def mas(f=0):
    """The Mediterranean: stone round a yard, warm tiles, cypresses, jars."""
    p = Plot(27, 14, 22)
    p.box(5, 1, 0, 14, 5, 5, "roof", "wall", front=windows(7, 3, 3, 9))
    p.gable(5, 1, 5, 14, 5, 2, "roof", "wall", along="x", over=1)
    p.box(5, 6, 0, 5, 6, 4, "roof", "wall2", front=both(door(7, 3, 2, "barn"), windows(5, 2, 4, 9)))
    p.gable(5, 6, 4, 5, 6, 2, "roof", "wall2", along="y", over=0)
    p.box(16, 1, 0, 5, 5, 9, "roof", "wall", front=both(windows(17, 3, 2, 3), door(18, 2, 1, "barn")))
    p.hip(15, 0, 9, 7, 7, 2, "roof", "wall")
    for x, y in ((12, 11), (14, 12), (16, 11)):
        p.dot(x, y, 1, "brick", 0.6)
        p.dot(x, y, 2, "brick", 0.8)
    p.round(20.5, 9.5, 0, 1.6, 2, "water", "stone")
    for x, y, h in ((2, 4, 9), (24.5, 5, 10), (24.5, 11, 8)):
        p.fir(x, y, h, 1.7, "leaf2")
    return p


def homestead(f=0):
    """The north: a log barn on stone, its hay loft, a well, firs."""
    p = Plot(27, 14, 22)
    p.box(9, 1, 0, 12, 8, 2, "stone", "stone")
    p.box(9, 1, 2, 12, 8, 4, "barn", "wood", front=both(
        lambda x, z: ("hay", 0.6) if 13 < x < 17 and z in (4, 5) else None,
        lambda x, z: ("wood", 0.3) if z % 2 else None))
    p.gable(9, 1, 6, 12, 8, 5, "barn", "wood", along="x", over=1)
    p.box(1, 6, 0, 7, 5, 4, "roof", "wall2", front=both(door(3, 2, 1, "white"), windows(1, 2, 2, 9, material="window")))
    p.gable(1, 6, 4, 7, 5, 3, "roof", "wall2", along="x")
    p.box(6, 7, 5, 1, 1, 4, "stone", "stone")
    for k in range(3):
        p.box(22, 9 + k, 0, 4 - k, 1, 1 + k, "wood", "wood")
    p.fir(24, 3, 9, 2.6, "leaf2")
    p.fir(4, 3, 8, 2.2, "leaf2")
    p.round(12, 11.5, 0, 1.5, 2, "water", "stone")
    return p


def ricefarm(f=0):
    """The far east: a swept roof, a granary on posts, sheaves to dry."""
    p = Plot(27, 14, 22)
    p.box(8, 1, 0, 13, 6, 4, "roof", "wood", front=both(
        lambda x, z: ("wall", 0.55) if z in (1, 2) and x % 3 else None,
        lambda x, z: ("barn", 0.4) if x in (8, 14, 20) else None))
    p.hip(6, 0, 4, 17, 9, 4, "roof", "wood")
    p.gable(9, 2, 7, 11, 4, 2, "roof", "barn", along="x")
    for x in (6, 22):
        p.dot(x, 8, 6, "roof", 0.8)
    for x in (1, 5):
        for z in range(3):
            p.dot(x, 10, z, "wood", 0.3)
    p.box(0, 6, 3, 7, 4, 3, "barn", "wall", front=windows(1, 5, 2, 9, material="wood"))
    p.gable(0, 6, 6, 7, 4, 3, "barn", "wall", along="x", over=0)
    for x in range(10, 21, 3):
        p.cone(x + 0.5, 11.5, 0, 1.6, 3, "hay")
    p.tree(24.5, 10, 2, "leaf", 3)
    p.tree(25, 5, 1.6, "leaf2", 3)
    return p


def kraal(f=0):
    """Africa: huts and granaries on legs round the pen of the herd."""
    p = Plot(27, 14, 16)
    for x, y, r in ((4, 4.5, 2.4), (11.5, 3.5, 2.2)):
        p.round(x, y, 0, r - 0.4, 3, "wall", "wall", front=lambda i, z, x=x: "barn" if i == int(x) and z < 2 else None)
        p.cone(x, y, 3, r + 0.7, 3, "roof")
    for x, y in ((19, 4.5), (24, 7)):
        for dx in (-1, 1):
            p.dot(x + dx - 0.5, y + 1, 1, "wood", 0.3)
        p.round(x, y, 2, 1.6, 3, "wall2", "wall2")
        p.cone(x, y, 5, 2.4, 2, "barn")
    _fence(p, 4, 7, 16, 7)
    for x, y, c, h in ((6, 9, "barn", "white"), (12, 9, "wood", "white"), (9, 11, "white", "wood"), (15, 11, "barn", "wood")):
        _beast(p, x, y, c, h)
    p.tree(23.5, 11.5, 2.2, "leaf", 3)
    return p


def ranch(f=0):
    """The steppe: two felt tents, a pen of horses, hay."""
    from place_world import _tent

    p = Plot(27, 14, 14)
    _tent(p, 5, 6, 4, 3, "barn")
    _tent(p, 14, 5, 3, 3, "barn")
    p.box(20, 2, 0, 4, 3, 2, "hay", "hay", rim=0.14)
    _fence(p, 9, 7, 17, 7)
    for x, y, c, h in ((11, 9, "barn", "black"), (17, 9, "wood", "black"), (14, 11, "white", "steel"), (20, 11, "barn", "black")):
        _beast(p, x, y, c, h)
    return p


def hacienda(f=0):
    """The Americas of the south: white arcades, long tiles, a bell, a palm."""
    p = Plot(27, 14, 24)
    p.box(4, 2, 0, 19, 6, 5, "roof", "white", front=lambda x, z: ("door", 0.34) if z < 3 and (x - 4) % 3 else ("white", 0.5))
    p.gable(4, 1, 5, 19, 7, 3, "roof", "white", along="x", over=1)
    p.box(11, 3, 6, 5, 4, 5, "barn", "white", front=lambda x, z: ("gold", 0.6) if x == 13 and z in (8, 9) else None)
    p.gable(11, 3, 11, 5, 4, 2, "barn", "white", along="x")
    _fence(p, 3, 10, 9, 4, "white")
    for x, y, c in ((5, 12, "wood"), (8, 11, "barn")):
        _beast(p, x, y, c, "white")
    p.round(14.5, 11, 0, 2, 1, "water", "stone")
    for x, y in ((1.5, 6), (25, 9)):
        for z in range(7):
            p.dot(x, y, z + 1, "wood", 0.5)
            p.cast(x, y, z)
        for dx, dz in ((-3, 5), (-2, 7), (0, 8), (2, 7), (3, 5), (-1, 7), (1, 7), (-2, 6), (2, 6)):
            p.dot(x + dx, y, dz + 1, "leaf2", 0.7 if dx < 1 else 0.45)
    return p


def oasis_farm(f=0):
    """The desert: mud walls round a palm garden, a wheel that lifts water."""
    p = Plot(27, 14, 20)
    p.box(2, 1, 0, 10, 6, 6, "wall", "wall", front=both(door(6, 3, 2, "barn"), lambda x, z: ("wood", 0.35) if z == 4 and x % 2 else None))
    for x in (2, 5, 8, 11):
        p.box(x, 1, 6, 1, 1, 1, "wall", "wall")
        p.box(x, 6, 6, 1, 1, 1, "wall", "wall")
    p.box(3, 2, 6, 4, 4, 4, "wall2", "wall2", front=door(4, 8, 1, "barn"))
    for i in range(13):
        p.dot(12 + i, 12, 1, "wall", 0.55)
        p.dot(12 + i, 12, 2, "wall", 0.72 if i % 2 else 0.5)
    for i in range(6):
        p.dot(25, 6 + i, 2, "wall", 0.6)
    p.box(13, 8, 0, 11, 2, 1, "leaf", "leaf", rim=0.2)
    p.box(13, 10, 0, 11, 1, 0, "water", "water")
    a = f * math.pi / 8
    for k in range(16):
        b = a + k * math.pi / 8
        p.dot(6 + math.cos(b) * 3, 12, 3.5 + math.sin(b) * 3, "wood", 0.62 if k % 2 else 0.4)
    for k in range(4):
        b = a + k * math.pi / 2
        p.dot(6 + math.cos(b) * 1.5, 12, 3.5 + math.sin(b) * 1.5, "wood", 0.5)
    for x, y, h in ((15, 5, 7), (20, 4, 9), (24, 6, 6)):
        for z in range(h):
            p.dot(x, y, z + 1, "wood", 0.5)
            p.cast(x, y, z)
        for dx, dz in ((-3, -1), (-2, 1), (0, 2), (2, 1), (3, -1), (-1, 1), (1, 1), (-2, 0), (2, 0)):
            p.dot(x + dx, y, h + dz, "leaf2", 0.7 if dx < 1 else 0.45)
    return p


def windmill(f=0):
    """Its four sails turn."""
    p = Plot(9, 8, 24)
    p.round(4.5, 4, 0, 3, 4, "wall", "wall", front=lambda x, z: "door" if x == 4 and z < 3 else None)
    p.round(4.5, 4, 4, 2.4, 6, "wall", "wall", front=lambda x, z: "window" if x == 4 and z == 7 else None)
    p.cone(4.5, 4, 10, 3.2, 3, "roof")
    a = f * math.pi / 8
    for k in range(4):
        b = a + k * math.pi / 2
        for r in range(1, 8):
            x, z = 4 + math.cos(b) * r, 11 + math.sin(b) * r
            p.dot(x, 7, z, "wood", 0.4)
            if r > 2:
                # The cloth, on one side of its spar.
                for side, lit in ((1, 0.86), (2, 0.66)):
                    p.dot(x - math.sin(b) * side, 7, z + math.cos(b) * side, "white", lit)
    return p


def greenhouse(f=0):
    p = Plot(13, 7, 8)
    p.box(0, 0, 0, 13, 6, 2, "glass", "glass", front=lambda x, z: "white" if x % 3 == 0 else None)
    p.gable(0, 0, 2, 13, 6, 2, "glass", "glass", along="x")
    for x in range(0, 13, 3):
        for y in range(6):
            p.dot(x, y, 3 + min(y, 5 - y) * 0.7, "white", 0.7)
    return p


def bales(f=0):
    p = Plot(9, 6, 5)
    for x, y in ((0, 0), (4, 1), (1, 3), (6, 3)):
        p.round(x + 1.5, y + 1.5, 0, 1.4, 2, "hay", "hay")
    return p


def cows(f=0):
    """Three of them, one lifts its head."""
    p = Plot(13, 7, 4)
    p.outline = "leaf2"
    for i, (x, y, c) in enumerate(((0, 1, "white"), (6, 4, "wood"), (9, 0, "white"))):
        p.box(x, y, 1, 3, 1, 1, c, c, light=0.62)
        p.dot(x + 1, y, 2, "black", 0.4)
        p.dot(x + 3, y, 2 if (f + i) % 3 else 1, c, 0.6)
    return p


def sheep(f=0):
    p = Plot(12, 7, 4)
    p.outline = "leaf2"
    for i, (x, y) in enumerate(((0, 1), (4, 4), (7, 1), (10, 4), (3, 0))):
        x += 1 if (f + i) % 4 == 0 else 0
        p.box(x, y, 1, 2, 1, 1, "white", "white", light=0.72)
        p.dot(x + 2, y, 1.6, "black", 0.4)
    return p


# ----------------------------------------------------------------- airports


def terminal(f=0):
    """A long glass hall under a wave of a roof, the tower beside it."""
    p = Plot(27, 13, 34)
    w = 21

    def front(x, z):
        if z < 2:
            return ("black", 0.4) if x % 5 == 2 else ("concrete", 0.4)
        return ("white", 0.5) if x % 4 == 0 else (("window", 0.5) if (x * 7 + z) % 6 == 0 else ("glass", 0.62 - 0.1 * (z % 3)))

    wave = 6 + (1.6 * abs(((p.x % 11) - 5) / 5.0 - 0) ** 1.5).round()
    mask = (p.x < w) & (p.y >= 2) & (p.y < 11)
    lit = 0.7 - 0.12 * ((p.x % 11) - 5) / 5 - 0.1 * (p.y % 3 == 2)
    p.solid(mask, 8 - (wave - 6), 0, "white", "glass", light=lit, front=front)
    for x in range(1, w, 2):
        p.dot(x, 11, 8, "sky", 0.6)
    p.box(4, 4, 8, 6, 3, 1, "sky", "sky")
    # The tower.
    p.round(23.5, 6.5, 0, 1.9, 16, "concrete", "stone")
    p.round(23.5, 6.5, 16, 3.3, 3, "white", "glass", front=lambda x, z: "window" if x % 2 else None)
    p.round(23.5, 6.5, 19, 2.6, 1, "sky", "sky")
    p.mast(23, 6, 20, 5, "steel", "lamp" if f % 4 < 2 else None)
    return p


def hangar(f=0):
    p = Plot(13, 11, 14)

    def front(x, z):
        if z < 5 and 2 <= x <= 10:
            return ("black", 0.3) if z < 4 else ("hazard", 0.5)
        return None

    barrel(p, 0, 0, 13, 10, 4, "steel", "sky", walls=4, front=front)
    return p


def _parked(p, cx, cy, way, tail="sky"):
    """An airliner on the ground, its nose to `way` (-1 west, 1 east)."""
    for i in range(13):
        x = cx + way * (6 - i)
        for y in (-1, 0, 1):
            if (i in (0, 12)) and y:
                continue
            p.dot(x, cy + y, 2, "white", (0.86, 0.7, 0.42)[y + 1])
        if 2 < i < 10 and i % 2:
            p.dot(x, cy + 1, 2, "window", 0.4)
        for k in range(4):
            p.cast(x, cy + 1, 2)
    for r in range(1, 6):
        for k in (0, 1) if r < 5 else (0,):
            x = cx + way * (1 - r * 0.7 - k)
            p.dot(x, cy - 1 - r, 2, "steel", 0.72)
            p.dot(x, cy + 1 + r, 2, "steel", 0.5)
            p.cast(x, cy - 1 - r, 2)
            p.cast(x, cy + 1 + r, 2)
    for k in (0, 1):
        x = cx + way * (-5 - k * 0.6)
        for s in (-2, -3, 2, 3):
            p.dot(x, cy + s, 2, tail, 0.6)
    for z in (3, 4, 5):
        p.dot(cx - way * 6, cy, z, tail, 0.66)
    p.dot(cx - way * 5, cy, 3, tail, 0.5)


def jet(f=0):
    p = Plot(14, 13, 7)
    _parked(p, 7, 6, 1)
    return p


def jet2(f=0):
    p = Plot(14, 13, 7)
    _parked(p, 6, 6, -1, "sky")
    return p


def radar(f=0):
    """A dish that turns."""
    p = Plot(9, 7, 16)
    p.box(1, 2, 0, 7, 4, 3, "concrete", "concrete", front=door(4, 2))
    p.box(3, 3, 3, 3, 2, 3, "steel", "steel")
    a = f * math.pi / 4
    wide = abs(math.cos(a))
    for i in range(-4, 5):
        x = 4 + i * max(0.25, wide)
        dz = (i * i) // 7
        for z in range(3):
            lit = 0.74 if math.sin(a) > 0 else 0.44
            p.dot(x, 5, 7 + z + (1 if dz else 0), "white" if z < 2 else "sky", lit)
    p.cast(4, 3, 8)
    return p


# -------------------------------------------------------------------- ports


def harbour(f=0):
    """Two warehouses in the owner's colour and the harbour master's tower."""
    p = Plot(27, 14, 26)
    for x, c in ((0, "navy"), (9, "red")):
        p.box(x, 2, 0, 9, 10, 6, c, "brick", front=both(lambda i, z, x=x: ("door", 0.3) if z < 4 and 2 <= i - x <= 6 else None, lambda i, z, x=x: ("white", 0.5) if z == 4 and 2 <= i - x <= 6 else None))
        p.gable(x, 2, 6, 9, 10, 3, c, "brick", along="y")
    p.box(19, 5, 0, 7, 7, 5, "flat", "white", front=both(door(22), windows(20, 2, 2, 9)))
    p.round(22.5, 8, 5, 2.2, 8, "white", "white", front=lambda x, z: "navy" if z in (8, 9) else None)
    p.round(22.5, 8, 13, 2.8, 2, "navy", "glass")
    p.mast(22, 7, 15, 5, "steel", "lamp" if f % 4 < 2 else None)
    crate(p, 19, 13, 4, 1, 0, "roof")
    return p


def gantry(f=0):
    """A quayside crane; its trolley runs out over the water and back."""
    p = Plot(13, 8, 30)
    for x in (1, 10):
        for y in (1, 6):
            for z in range(14):
                p.dot(x, y + 1, z + 1, "navy", 0.66 if x == 1 else 0.42)
                p.cast(x, y, z)
    for x in range(1, 11):
        p.dot(x, 7, 8, "navy", 0.6)
        p.dot(x, 2, 14, "navy", 0.6)
        p.dot(x, 7, 14, "navy", 0.5)
    for x in (5, 6):
        for y in range(-1, 14):
            p.dot(x, y, 16, "navy", 0.72 if x == 5 else 0.4)
    p.box(4, 3, 14, 4, 3, 3, "white", "glass")
    p.mast(6, 5, 17, 5, "navy", "lamp" if f % 4 < 2 else None)
    t = (0, 1, 2, 3, 3, 2, 1, 0)[f % 8]
    y = 5 + t * 2
    for z in range(9, 16):
        p.dot(6, y + 1, z, "black", 0.5)
    for i in range(4):
        p.dot(4 + i, y + 1, 9, "roof", 0.62)
        p.dot(4 + i, y + 1, 8, "roof", 0.42)
    return p


def stacks(seed):
    """Containers of every colour."""

    def model(f=0):
        p = Plot(13, 9, 12)
        paint = ("navy", "red", "roof", "copper", "white", "glass", "hazard", "rust")
        n = seed
        for r in range(3):
            for c in range(3):
                n = (n * 73 + 41) % 251
                for z in range(n % 4):
                    crate(p, c * 4, r * 3, 4, 2, z * 2, paint[(n + z * 3 + r) % 8])
        return p

    return model


def lighthouse(f=0):
    p = Plot(9, 8, 30)
    p.box(0, 3, 0, 9, 4, 3, "roof", "white", front=both(door(6), windows(1, 1, 2, 9)))
    p.round(4.5, 4, 3, 2, 13, "white", "white", front=lambda x, z: "red" if (z // 3) % 2 == 0 else None)
    p.round(4.5, 4, 16, 2.6, 1, "black", "black")
    p.round(4.5, 4, 17, 1.5, 2, "hazard" if f % 4 < 2 else "glass", "hazard" if f % 4 < 2 else "glass")
    p.cone(4.5, 4, 19, 2, 2, "red")
    return p


def barge(f=0):
    """A freighter at its berth."""
    p = Plot(23, 8, 12)
    p.outline = "ink"
    for i in range(23):
        half = 3 if 2 < i < 20 else (2 if 0 < i < 22 else 1)
        for y in range(4 - half, 4 + half):
            p.dot(i, y, 2, "wood", 0.55)
        for z in (0, 1):
            p.dot(i, 4 + half, z, "red" if z else "red", 0.42)
        p.dot(i, 4 - half, 2, "white", 0.7)
        p.dot(i, 3 + half, 2, "white", 0.5)
    for k, c in enumerate(("roof", "navy", "copper")):
        crate(p, 7 + k * 4, 2, 4, 2, 2, c)
        crate(p, 7 + k * 4, 4, 4, 2, 2 + (k % 2) * 2, ("glass", "hazard", "navy")[k])
    p.box(1, 2, 2, 4, 4, 4, "white", "white", front=windows(2, 4, 2, 9))
    p.box(2, 3, 6, 2, 2, 3, "navy", "red")
    return p


def boats(f=0):
    """Two small boats, bobbing."""
    p = Plot(12, 8, 8)
    for x, y, c in ((0, 1 + f // 2 % 2, "navy"), (6, 5 - f // 2 % 2, "white")):
        for i in range(6):
            half = 1 if 0 < i < 5 else 0
            for d in range(-half, half + 1):
                p.dot(x + i, y + d, 1, "wood" if d == 0 else c, 0.6)
            p.dot(x + i, y + half, 0, c, 0.4)
        p.box(x + 1, y - 1, 1, 2, 1, 2, "white", "white")
        p.mast(x + 3, y, 1, 4, "wood")
    return p


# ---------------------------------------------------------------- factories


def factory(f=0):
    """A saw-tooth roof with skylights, two striped chimneys smoking."""
    p = Plot(27, 14, 46)
    for x, h in ((3, 18), (9, 15)):
        p.round(x, 3, 0, 1.9, h, "brick", "brick", front=lambda i, z, h=h: "white" if h - 5 <= z < h - 3 else None)
    p.box(0, 4, 0, 26, 9, 6, "roof2", "brick", front=both(
        lambda x, z: ("door", 0.3) if z < 4 and 19 <= x <= 23 else None,
        lambda x, z: ("hazard", 0.5) if z == 4 and 19 <= x <= 23 else None,
        windows(1, 2, 3, 99, 2, x1=17)))
    for k in range(4):
        x = 1 + k * 6
        for y in range(4, 13):
            for i in range(5):
                p.dot(x + i, y, 7 + (4 - i) * 0.8, "glass" if i == 0 else "rust", (0.74, 0.62, 0.58, 0.54, 0.4)[i])
            p.dot(x - 1, y, 7, "ink", 0.3)
        for i in range(5):
            for z in range(int(1 + (4 - i) * 0.8)):
                p.dot(x + i, 13, 6 + z, "brick", 0.46)
    smoke(p, 2, 2, 18, f, wide=1.1)
    smoke(p, 8, 2, 15, (f + 4) % 8, wide=0.9)
    return p


def tanks(f=0):
    p = Plot(14, 9, 14)
    for x, y, r, h, c in ((2.7, 3, 2.2, 5, "white"), (11, 3, 2.5, 5, "steel"), (6.8, 6.5, 1.9, 3, "rust")):
        p.round(x, y, 0, r, h, c, c, front=lambda i, z: "rust" if z == 2 else None)
        p.dome(x, y, h, r, c, flat=0.3)
    return p


def hall(f=0):
    """A long workshop with roof vents."""
    p = Plot(17, 9, 14)
    p.box(0, 1, 0, 17, 7, 5, "roof2", "concrete", front=both(lambda x, z: ("door", 0.3) if z < 3 and x % 6 in (2, 3, 4) else None, lambda x, z: ("rust", 0.5) if z == 4 else None))
    p.gable(0, 1, 5, 17, 7, 2, "roof2", "concrete", along="x")
    for x in (3, 8, 13):
        p.box(x, 3, 7, 2, 2, 2, "steel", "steel")
    return p


def cooling(f=0):
    """A cooling tower, breathing steam."""
    p = Plot(11, 10, 40)
    for z in range(0, 14, 2):
        r = 3.3 + 1.5 * ((z - 9) / 9) ** 2
        p.round(5.5, 5, z, r, 2, "black" if z == 12 else "concrete", "concrete", front=lambda i, k: "rust" if k in (11,) else None)
    smoke(p, 5, 4, 13, f, wide=1.7, n=3, light=0.62)
    return p


# --------------------------------------------------------------- the forces


def silo(f=0, hatches=1):
    """Hatches in a concrete slab, one open over its missile, a gantry."""
    p = Plot(27, 14, 28)
    p.box(1, 1, 0, 25, 12, 1, "concrete", "concrete", light=0.6)
    at = ((8, 7.5), (18, 7.5)) if hatches == 1 else ((4.5, 7), (11, 7), (17.5, 7))
    for i, (x, y) in enumerate(at):
        p.round(x, y, 1, 3.7 if hatches == 1 else 2.9, 1, "hazard", "hazard")
        for k in range(-4, 5):
            for j in range(-4, 5):
                d = math.hypot(k, j)
                if d < (2.8 if hatches == 1 else 1.9):
                    p.dot(x + k, y + j, 2, "black", 0.35)
                elif d < (3.7 if hatches == 1 else 2.9) and (k * 2 + j) % 4 < 2:
                    p.dot(x + k, y + j, 2, "black", 0.4)
        if i % 2 == 0:
            # The missile's nose shows, and the lid stands open behind.
            p.round(x, y, 2, 1.5, 3, "white", "white")
            p.cone(x, y, 5, 1.7, 4, "red")
        else:
            p.round(x, y, 2, 2.8 if hatches == 1 else 2, 1, "steel", "steel")
            p.dot(x, y, 3, "lamp" if f % 4 < 2 else "black", 0.5)
    # The gantry.
    for z in range(17):
        for x in (23, 25):
            p.dot(x, 5, z + 1, "red" if (z // 3) % 2 else "white", 0.6 if x == 23 else 0.4)
        if z % 3 == 0:
            p.dot(24, 5, z + 1, "steel", 0.5)
        p.cast(24, 4, z)
    p.dot(24, 5, 19, "lamp" if f % 4 < 2 else "steel", 0.6)
    p.box(21, 8, 1, 5, 4, 4, "olive", "concrete", front=both(door(23, 3), windows(21, 2, 2, 9)))
    return p


def silo2(f=0):
    return silo(f, 2)


def bunker(f=0):
    """Half in the earth, grass on its back."""
    p = Plot(11, 8, 8)
    barrel(p, 0, 0, 11, 7, 3, "grass", "concrete", walls=1, front=lambda x, z: ("black", 0.3) if 4 <= x <= 6 and z < 3 else None)
    return p


def launcher(f=0):
    """A truck with four tubes raised."""
    p = Plot(13, 8, 14)
    p.box(0, 2, 1, 12, 4, 2, "leaf2", "leaf2", light=0.5)
    for x in (1, 4, 8, 10):
        p.dot(x, 7, 1, "black", 0.4)
        p.dot(x + 1, 7, 1, "black", 0.3)
    p.box(9, 2, 3, 3, 4, 2, "leaf2", "leaf2", front=lambda x, z: "window" if z == 4 else None)
    for k in range(2):
        for i in range(17):
            for q in (0, 1):
                p.dot(1 + i * 0.4 + q, 3 + k * 3, 4 + i * 0.5, "white" if i < 14 else "red", (0.78, 0.5)[q] - k * 0.06)
    for i in range(8):
        p.cast(i, 4, 4 + i)
    return p


def sam(f=0):
    """Two launchers behind banks of earth, their radar turning between."""
    p = Plot(27, 14, 22)
    p.box(1, 1, 0, 25, 12, 0, "asphalt", "asphalt", light=0.55)
    for x0 in (1, 18):
        for x in range(x0, x0 + 8):
            p.dot(x, 2, 1, "grass", 0.7)
            p.dot(x, 1, 0, "grass", 0.5)
        p.round(x0 + 4, 8, 0, 3.8, 1, "concrete", "concrete")
        p.box(x0 + 2, 7, 1, 4, 3, 2, "olive", "olive2")
        s = 1 if x0 == 1 else -1
        for k in range(3):
            for i in range(8):
                p.dot(x0 + 3.5 + s * (i * 0.55 - 1), 7 + k, 3 + i, "white" if i < 6 else "red", (0.8, 0.6, 0.44)[k])
                p.cast(x0 + 4, 8, 3 + i)
    # The radar.
    p.box(10, 5, 0, 7, 6, 4, "flat", "concrete", front=both(door(13, 3), windows(11, 2, 4, 9)))
    p.box(12, 7, 4, 3, 2, 3, "steel", "steel")
    a = f * math.pi / 4
    for i in range(-5, 6):
        x = 13 + i * max(0.2, abs(math.cos(a)))
        for z in range(4):
            p.dot(x, 9, 8 + z, "olive" if z == 3 else "white", 0.76 if math.sin(a) > 0 else 0.44)
    return p


def fort(f=0):
    """Ramparts, four towers, a keep under the country's flag."""
    p = Plot(27, 15, 30)
    wall = lambda x, z: ("black", 0.3) if z == 3 and x % 4 == 1 else None
    p.box(3, 2, 0, 21, 2, 6, "stone", "stone")
    p.box(2, 3, 0, 2, 9, 6, "stone", "stone")
    p.box(23, 3, 0, 2, 9, 6, "stone", "stone")
    p.box(4, 4, 0, 19, 8, 0, "soil", "soil", light=0.55)
    p.box(9, 4, 0, 9, 6, 9, "stone", "stone", front=both(door(13, 3), windows(10, 5, 2, 9)))
    for x in range(9, 18, 2):
        p.box(x, 9, 9, 1, 1, 1, "stone", "stone")
        p.box(x, 4, 9, 1, 1, 1, "stone", "stone")
    p.box(3, 11, 0, 21, 2, 6, "stone", "stone", front=both(lambda x, z: ("wood", 0.4) if 12 <= x <= 14 and z < 4 else None, wall))
    for x in range(3, 24, 2):
        p.box(x, 12, 6, 1, 1, 1, "stone", "stone")
    for x, y in ((2.6, 3), (24.4, 3), (2.6, 12), (24.4, 12)):
        p.round(x, y, 0, 2.6, 9, "stone", "stone", front=lambda i, z: "black" if z == 5 and i % 3 == 0 else None)
        p.cone(x, y, 9, 2.9, 4, "olive")
    p.flag(13, 6, 9, 9, f, size=6)
    return p


def watchtower(f=0):
    p = Plot(7, 6, 20)
    for x in (1, 5):
        for z in range(9):
            p.dot(x, 5, z, "wood", 0.55 if x == 1 else 0.36)
            p.cast(x, 4, z)
    for z in range(1, 9):
        p.dot(1 + (z if z < 5 else 9 - z), 5, z, "wood", 0.44)
    p.box(0, 1, 9, 7, 4, 3, "wood", "wood", front=lambda x, z: ("black", 0.3) if z == 11 and 0 < x < 6 else None)
    p.hip(0, 0, 12, 7, 6, 3, "olive", "olive")
    return p


def sandbags(f=0):
    """A gun pit."""
    p = Plot(12, 8, 8)
    for a in range(0, 360, 20):
        if 60 < a < 120:
            continue
        x, y = 5.5 + math.cos(math.radians(a)) * 5, 3.6 + math.sin(math.radians(a)) * 3
        p.box(int(x), int(y), 0, 2, 1, 2, "hay", "hay", rim=0.1)
    p.box(4, 3, 0, 4, 2, 2, "leaf2", "leaf2")
    for i in range(6):
        p.dot(7 + i * 0.7, 4, 2 + i * 0.6, "steel", 0.6)
    return p


def battery(f=0):
    """Coastal guns under concrete, their barrels over the parapet."""
    p = Plot(27, 14, 18)
    p.box(0, 1, 0, 27, 5, 3, "grass", "concrete")
    for x in (1, 14):
        p.box(x, 3, 0, 12, 8, 6, "concrete", "concrete", front=lambda i, z, x=x: ("black", 0.25) if 3 <= i - x <= 8 and 2 <= z < 5 else None)
        for i in range(x, x + 12):
            for y in range(3, 8):
                p.dot(i, y, 6, "grass", 0.62 if (i + y) % 3 else 0.5)
        p.box(x + 3, 9, 6, 6, 2, 1, "hazard", "hazard")
        for k in range(8):
            for q in (0, 1):
                p.dot(x + 5 + q, 11 + k * 0.6, 4 - k * 0.12, "steel", 0.7 if q == 0 else 0.4)
        p.dot(x + 5, 16, 3, "black", 0.3)
        p.dot(x + 6, 16, 3, "black", 0.3)
    p.flag(13, 5, 6, 7, f)
    return p


# ---------------------------------------------------------------- resources


def pumpjack(f=0):
    """The beam nods, eight pictures a stroke."""
    p = Plot(14, 7, 16)
    p.box(0, 3, 0, 13, 3, 1, "concrete", "concrete")
    for z in range(7):
        p.dot(6 - z * 0.35, 5, z + 1, "hazard", 0.6)
        p.dot(7 + z * 0.0, 5, z + 1, "hazard", 0.4)
        p.cast(6, 4, z)
    s = math.sin(f / 8 * 2 * math.pi) * 2.4
    for i in range(-6, 7):
        z = 8 + s * i / 6
        p.dot(6 + i, 5, z, "hazard", 0.7)
        p.dot(6 + i, 5, z - 1, "hazard", 0.42)
    for d in range(-2, 3):
        p.dot(12.5, 5, 8 + s + d - 1, "red", 0.55)
        p.dot(13, 5, 8 + s + d * 0.6 - 1, "red", 0.4)
    for z in range(1, int(6 + s)):
        p.dot(13, 5, z, "steel", 0.6)
    p.box(0, 3, 1, 3, 2, 3, "rust", "rust")
    for z in range(4, int(8 - s)):
        p.dot(1, 5, z, "steel", 0.5)
    return p


def oil(f=0):
    """A derrick with its flame, a pumpjack, storage tanks."""
    p = Plot(27, 14, 34)
    for z in range(22):
        k = 3.5 * (1 - z / 24)
        for s, l in ((-1, 0.66), (1, 0.4)):
            p.dot(5 + s * k, 6, z + 1, "steel", l)
        if z % 4 == 0:
            for i in range(int(-k), int(k) + 1):
                p.dot(5 + i, 6, z + 1, "steel", 0.5)
        else:
            p.dot(5 + ((z % 4) / 2 - 1) * k, 6, z + 1, "steel", 0.42)
        p.cast(5, 5, z)
    p.box(2, 5, 0, 7, 3, 3, "hazard", "red")
    p.dot(5, 6, 24, "lamp" if f % 4 < 2 else "steel", 0.6)
    for x, y in ((14, 2), (21, 2)):
        p.round(x, y + 1, 0, 2.9, 6, "white", "white", front=lambda i, z: "hazard" if z in (3, 4) else None)
        p.dome(x, y + 1, 6, 2.9, "white", flat=0.3)
    q = pumpjack(f)
    p.outline = "ink"
    for r in range(q.mat.shape[0]):
        for c in range(q.mat.shape[1]):
            if q.mat[r, c]:
                row, col = r - q.h - q.pad + 7 + p.h + p.pad, c + 12
                if 0 <= row < p.mat.shape[0] and 0 <= col < p.mat.shape[1]:
                    p.mat[row, col], p.lit[row, col] = q.mat[r, c], q.lit[r, c]
    return p


def flare(f=0):
    p = Plot(7, 6, 24)
    p.box(1, 2, 0, 5, 3, 2, "concrete", "concrete")
    p.mast(3, 3, 2, 12, "steel")
    for k, (dx, dz) in enumerate(((0, 0), (0, 1), (1, 1), (0, 2), (1, 2), (0, 3), (1, 3), (1, 4), (0, 4), (2, 3))):
        if (k + f) % 5:
            p.dot(3 + dx, 4, 15 + dz, "fire", 0.6)
    return p


def gas(f=0):
    """Great spheres, pipes, a flare."""
    p = Plot(27, 14, 26)
    for x, y in ((4, 3), (13, 3), (8, 9)):
        for a in (-3, 3):
            for z in range(3):
                p.dot(x + a, y + 2, z, "steel", 0.4)
        p.ball(x, y + 2, 1, 3.9, "white", "hazard")
    for x in range(12, 24):
        p.dot(x, 11, 1, "steel", 0.7)
        p.dot(x, 12, 1, "steel", 0.4)
        p.dot(x, 13, 1, "hazard", 0.55)
    p.box(19, 5, 0, 6, 5, 5, "hazard", "concrete", front=both(door(21), windows(20, 2, 2, 9)))
    p.mast(24, 3, 0, 15, "steel")
    for k, (dx, dz) in enumerate(((0, 0), (0, 1), (1, 1), (0, 2), (1, 2), (0, 3), (1, 3), (1, 4), (2, 3))):
        if (k + f) % 5:
            p.dot(24 + dx, 4, 16 + dz, "fire", 0.6)
    return p


def _hill(p, cx, cy, rx, ry, h, seed=3, material="rock"):
    d = ((p.x + 0.5 - cx) / rx) ** 2 + ((p.y + 0.5 - cy) / ry) ** 2
    rough = ((p.x * 7 + p.y * 13 + seed) % 5) / 5
    top = (h * (1 - d) * (0.8 + 0.3 * rough)).clip(0)
    lit = 0.56 - 0.24 * (p.x + 0.5 - cx) / rx - 0.12 * (p.y + 0.5 - cy) / ry + 0.16 * (rough - 0.4)
    return p.solid(d < 1, top.round(), 0, material, material, light=lit.clip(0.24, 0.86))


def goldmine(f=0):
    """A mountain with gold in it, the winding wheel turning over the shaft."""
    p = Plot(27, 14, 24)
    _hill(p, 9, 5, 9, 6, 11)
    for x, y, z in ((5, 6, 4), (9, 8, 5), (12, 6, 6), (7, 4, 8), (10, 5, 9), (13, 9, 2), (4, 8, 3)):
        p.dot(x, y + 1, z, "gold", 0.8 if (x + f) % 4 else 1.0)
        p.dot(x + 1, y + 1, z, "gold", 0.6)
    for z in range(4):
        for x in range(7, 12):
            if not (z == 3 and x in (7, 11)):
                p.dot(x, 11, z, "wood" if x in (7, 11) or z == 3 else "black", 0.4)
    for z in range(13):
        p.dot(19 - z * 0.12, 10, z + 1, "wood", 0.62)
        p.dot(23 + z * 0.0 - z * 0.12, 10, z + 1, "wood", 0.4)
        p.cast(21, 9, z)
    a = f * math.pi / 8
    for k in range(16):
        b = k * math.pi / 8
        p.dot(20 + math.cos(b) * 2.6, 10, 14 + math.sin(b) * 2.6, "steel", 0.6)
    for k in range(4):
        b = a + k * math.pi / 2
        p.dot(20 + math.cos(b) * 1.4, 10, 14 + math.sin(b) * 1.4, "steel", 0.8)
    p.box(18, 9, 0, 7, 4, 4, "hazard", "wood", front=both(door(21), windows(19, 2, 4, 9)))
    p.gable(18, 9, 4, 7, 4, 2, "hazard", "wood", along="x")
    for i in range(3):
        p.box(12 + i * 2, 13, 0, 2, 1, 1, "gold", "rust")
    return p


def grain(f=0):
    """A grain elevator: a row of white silos under a headhouse."""
    p = Plot(27, 13, 32)
    for i in range(5):
        p.round(3 + i * 4, 5, 0, 2.4, 15, "white", "white", front=lambda x, z: "barn" if z == 12 else None)
    p.box(1, 3, 15, 20, 4, 4, "roof2", "stone", front=windows(2, 17, 3, 9))
    p.box(21, 3, 0, 5, 6, 21, "stone", "stone", front=windows(22, 3, 2, 4))
    p.gable(21, 3, 21, 5, 6, 3, "barn", "stone", along="y")
    p.box(4, 9, 0, 10, 3, 3, "barn", "wood", front=door(7, 2, 3))
    p.box(17, 10, 1, 4, 2, 2, "hazard", "hazard")
    return p


def plantation(f=0):
    """A white house with a veranda among the palms."""
    p = Plot(27, 14, 24)
    p.box(7, 3, 0, 14, 8, 7, "barn", "white", front=both(door(13, 3, 2), windows(8, 2, 2, 3)))
    p.hip(5, 1, 7, 18, 11, 4, "barn", "white")
    for x in (6, 10, 17, 21):
        for z in range(6):
            p.dot(x, 13, z, "white", 0.62)
    for cx, cy in ((2, 8), (24, 7), (25, 12)):
        for z in range(9):
            p.dot(cx, cy, z, "wood", 0.5)
            p.cast(cx, cy, z)
        for dx, dz in ((-3, -1), (-2, 1), (-1, 1), (0, 2), (1, 1), (2, 1), (3, -1), (-2, -1), (2, -1), (0, 0)):
            p.dot(cx + dx, cy, 10 + dz, "leaf" if dz > 0 else "leaf2", 0.7 if dz > 0 else 0.5)
    p.box(1, 11, 0, 5, 2, 2, "hay", "wood")
    return p


def fishery(f=0):
    """Huts on stilts, nets drying, a boat drawn up."""
    p = Plot(27, 14, 18)
    for x, c, h in ((1, "navy", 5), (9, "roof2", 4), (17, "red", 5)):
        for k in (0, 5):
            for z in range(2):
                p.dot(x + k, 9, z, "wood", 0.3)
        p.box(x, 2, 1, 7, 6, h, c, "wood", front=both(door(x + 3, h - 1), lambda i, z, x=x: "window" if z == 4 and (i - x) in (1, 5) else None))
        p.gable(x, 2, 1 + h, 7, 6, 3, c, "wood", along="y", over=0)
    p.box(0, 9, 0, 26, 2, 1, "wood", "wood", light=0.62)
    for x in (2, 8, 14):
        p.mast(x, 11, 0, 5, "wood")
    for x in range(2, 15):
        dip = abs((x - 2) % 6 - 3) * 0.5
        for z in range(1, 5):
            if (x + z) % 2 == 0:
                p.dot(x, 12, z + dip * 0.4, "copper", 0.6)
    for i in range(7):
        p.dot(18 + i, 13, 1, "white", 0.6)
        p.dot(18 + i, 12, 1 if 0 < i < 6 else 2, "wood", 0.5)
    return p


def pit(f=0):
    """An open pit in steps, a coloured pond, a digger."""
    p = Plot(27, 14, 12)
    for x in range(20):
        for y in range(13):
            d = max(abs(x - 9.5) / 10, abs(y - 6.5) / 6.6)
            step = int(d * 5)
            r = math.hypot((x - 9.5) / 10, (y - 6.5) / 6.6)
            if r > 1.02:
                continue
            step = int(r * 4.6)
            edge = int(r * 4.6 + 0.35) != step
            if step == 0:
                p.dot(x, y + 1, 0, "copper", 0.72 if (x + y + f // 2) % 4 else 0.95)
            else:
                lit = (0.3, 0.38, 0.5, 0.62, 0.74)[min(step, 4)]
                p.dot(x, y + 1, 0, ("soil", "rust", "soil", "rock", "soil")[min(step, 4)], lit + (0.12 if edge else 0))
    p.box(20, 2, 0, 6, 5, 5, "hazard", "concrete", front=both(door(22), windows(21, 2, 2, 9)))
    p.box(21, 10, 1, 4, 3, 2, "hazard", "hazard")
    p.box(21, 10, 3, 2, 2, 2, "hazard", "glass")
    reach = (0, 1, 2, 1)[f // 2 % 4]
    for i in range(6):
        p.dot(20 - i, 12, 4 + (3 - abs(i - 3)) + reach * 0.5, "hazard", 0.6)
    return p


def sawmill(f=0):
    """The mill, its blade, and logs in piles."""
    p = Plot(27, 14, 20)
    p.box(0, 2, 0, 14, 8, 5, "barn", "wood", front=lambda x, z: ("black", 0.3) if 3 <= x <= 10 and z < 4 else None)
    p.gable(0, 2, 5, 14, 8, 4, "barn", "wood", along="x", over=0)
    for k in range(12):
        b = (k + f * 0.5) * math.pi / 6
        r = 2.4 if k % 2 else 1.9
        p.dot(7 + math.cos(b) * r, 11, 2.6 + math.sin(b) * r, "steel", 0.8 if k % 2 else 0.5)
    for i in range(4):
        p.dot(4 + i * 2, 11, 1, "wood", 0.7)
    for row, n in ((0, 4), (1, 3), (2, 2)):
        for i in range(n):
            x = 16 + row + i * 2.4
            for y in range(3, 9):
                p.dot(x, y, 1 + row * 2, "wood", 0.66)
                p.dot(x + 1, y, 1 + row * 2, "wood", 0.42)
            p.dot(x, 9, row * 2 + 1, "hay", 0.6)
            p.dot(x + 1, 9, row * 2 + 1, "hay", 0.45)
    for i in range(8):
        p.dot(17 + i, 12, 0, "hay", 0.6)
        p.dot(17 + i, 13, 0, "hay", 0.4)
    return p


def uranium(f=0):
    """A mill, yellow drums, a pond that glows."""
    p = Plot(27, 14, 34)
    p.box(9, 2, 0, 11, 7, 7, "flat", "concrete", front=both(door(11, 3, 2), windows(14, 3, 2, 9), lambda x, z: ("hazard", 0.5) if z == 6 else None))
    p.box(11, 3, 7, 4, 3, 3, "hazard", "rust")
    for z in range(0, 10, 2):
        r = 2.8 + 1.1 * ((z - 7) / 7) ** 2
        p.round(23, 5, z, r, 2, "black" if z == 8 else "concrete", "concrete")
    smoke(p, 22, 4, 10, f, wide=1.3, n=3, light=0.62)
    for x in range(8):
        for y in range(4, 11):
            r = math.hypot((x - 3.5) / 4, (y - 7) / 3.5)
            if r < 1:
                p.dot(x, y + 1, 0, "acid", 0.7 + 0.2 * ((x + y + f // 2) % 3 == 0))
            elif r < 1.25:
                p.dot(x, y + 1, 0, "rock", 0.5)
    for x, y in ((10, 11), (13, 11), (16, 11), (11, 12), (14, 12), (19, 10)):
        drum(p, x, y)
    return p


def logs(f=0):
    p = Plot(9, 6, 6)
    for row, n in ((0, 3), (1, 2)):
        for i in range(n):
            x = row * 1.2 + i * 2.5
            for y in range(0, 5):
                p.dot(x, y, 1 + row * 2, "wood", 0.66)
                p.dot(x + 1, y, 1 + row * 2, "wood", 0.42)
            p.dot(x, 5, row * 2 + 1, "hay", 0.6)
            p.dot(x + 1, 5, row * 2 + 1, "hay", 0.45)
    return p


def digger(f=0):
    p = Plot(11, 6, 10)
    p.box(4, 2, 1, 6, 3, 2, "hazard", "hazard")
    p.box(6, 2, 3, 3, 2, 2, "hazard", "glass")
    for x in range(4, 10):
        p.dot(x, 6, 1, "black", 0.4)
    s = (0, 1, 2, 1)[f // 2 % 4]
    for i in range(5):
        p.dot(4 - i, 4, 3 + (2 - abs(i - 2)) + s * (0.3 + i * 0.12), "hazard", 0.62)
    p.dot(0, 4, 2 + s, "steel", 0.5)
    return p


def bushes(f=0):
    """A row of coffee or cotton."""
    p = Plot(13, 5, 5)
    p.outline = "leaf2"
    for x in (2, 6.5, 11):
        p.dome(x, 2.5, 0, 1.8, "leaf")
        p.dot(x, 3, 2, "white", 0.8)
    return p


# ------------------------------------------------- built, broken, abandoned


def works(f=0):
    """A building going up: scaffolding, a slab, a crane over it."""
    p = Plot(25, 13, 34)
    p.box(4, 3, 0, 17, 8, 3, "concrete", "concrete", front=lambda x, z: ("black", 0.3) if x % 4 == 1 and z < 2 else None)
    p.box(4, 3, 3, 10, 5, 3, "concrete", "concrete", front=lambda x, z: ("black", 0.3) if x % 4 == 1 and z < 5 else None)
    for x in range(4, 21, 4):
        for z in range(10 if x < 14 else 6):
            p.dot(x, 12, z, "hazard", 0.5)
    for z in (3, 6, 9):
        for x in range(4, 13 if z > 5 else 21):
            p.dot(x, 12, z, "wood", 0.6)
    q = crane(f)
    for r in range(q.mat.shape[0]):
        for c in range(q.mat.shape[1]):
            if q.mat[r, c]:
                row, col = r - q.h + p.h + 3, c + 4
                if 0 <= row < p.mat.shape[0] and 0 <= col < p.mat.shape[1]:
                    p.mat[row, col], p.lit[row, col] = q.mat[r, c], q.lit[r, c]
    p.box(0, 10, 0, 3, 2, 1, "hay", "hay")
    p.box(22, 9, 0, 3, 3, 1, "brick", "brick")
    return p


def ruin(seed, smoking=True):
    """Broken walls, rubble, and smoke that rises for a while."""

    def model(f=0):
        p = Plot(25, 13, 36)
        n = seed
        for i in range(26):
            n = (n * 137 + 57) % 1009
            x, y = n % 23, (n // 23) % 11
            p.box(x, y, 0, 1 + n % 3, 1 + n % 2, 1 + n % 2, ("rock", "concrete", "brick", "black")[n % 4], "rock", light=0.4 + (n % 5) * 0.05)
        for x, w, h in ((3, 6, 9), (12, 4, 6), (19, 4, 11)):
            for i in range(w):
                n = (n * 137 + 57) % 1009
                tall = h - (n % 5) - abs(i - w // 2)
                for z in range(max(1, tall)):
                    hole = z % 4 == 2 and i % 2 == 1
                    p.dot(x + i, 7 + (x % 3), z, "black" if hole or z > tall - 2 else "concrete", 0.36)
                    p.cast(x + i, 6, z)
        if smoking:
            smoke(p, 6, 5, 6, f, wide=1.5, material="soot", light=0.6)
            smoke(p, 17, 6, 5, (f + 3) % 8, wide=1.2, material="soot", light=0.5)
            for x, y in ((5, 9), (16, 9), (20, 10)):
                if (x + f) % 3:
                    p.dot(x, y, 1, "fire", 0.6)
                    p.dot(x + 1, y, 2 + f % 2, "fire", 0.6)
                    p.dot(x + 1, y, 1, "fire", 0.6)
        return p

    return model


from place_town import crane  # noqa: E402  (the crane stands over `works`)

def owned(model, x, y, z, h):
    """The country's flag on it: the one touch of its colour."""

    def flying(f=0):
        p = model(f)
        p.flag(x, y, z, h, f, size=4)
        return p

    return flying


WORKS = [
    ("farm", owned(farm, 16, 6, 10, 5), 4),
    ("mas", owned(mas, 13, 4, 7, 5), 4),
    ("homestead", owned(homestead, 15, 4, 11, 4), 4),
    ("ricefarm", owned(ricefarm, 14, 3, 9, 5), 4),
    ("kraal", owned(kraal, 18, 9, 0, 9), 4),
    ("ranch", owned(ranch, 9, 9, 0, 8), 4),
    ("hacienda", owned(hacienda, 18, 4, 8, 5), 4),
    ("oasis_farm", owned(oasis_farm, 9, 3, 6, 7), 4),
    ("windmill", windmill, 4),
    ("greenhouse", greenhouse, 1),
    ("bales", bales, 1),
    ("cows", cows, 6),
    ("sheep", sheep, 8),
    ("terminal", owned(terminal, 3, 2, 11, 7), 4),
    ("hangar", hangar, 1),
    ("jet", jet, 1),
    ("jet2", jet2, 1),
    ("radar", radar, 8),
    ("harbour", owned(harbour, 7, 3, 10, 6), 4),
    ("gantry", gantry, 8),
    ("stacks", stacks(5), 1),
    ("stacks2", stacks(17), 1),
    ("lighthouse", lighthouse, 4),
    ("barge", barge, 1),
    ("boats", boats, 4),
    ("factory", owned(factory, 25, 12, 0, 9), 8),
    ("tanks", tanks, 1),
    ("hall", hall, 1),
    ("cooling", cooling, 8),
    ("silo", owned(silo, 1, 2, 3, 9), 4),
    ("silo2", owned(silo2, 1, 2, 3, 9), 4),
    ("bunker", bunker, 1),
    ("launcher", launcher, 1),
    ("sam", owned(sam, 13, 7, 4, 8), 8),
    ("fort", fort, 6),
    ("watchtower", watchtower, 1),
    ("sandbags", sandbags, 1),
    ("battery", battery, 6),
    ("pumpjack", pumpjack, 8),
    ("oil", owned(oil, 24, 12, 0, 8), 8),
    ("flare", flare, 5),
    ("gas", owned(gas, 2, 2, 0, 12), 8),
    ("goldmine", owned(goldmine, 24, 12, 0, 8), 4),
    ("grain", owned(grain, 20, 4, 13, 7), 4),
    ("plantation", owned(plantation, 14, 5, 11, 5), 4),
    ("fishery", owned(fishery, 14, 3, 8, 6), 4),
    ("pit", owned(pit, 2, 2, 0, 9), 8),
    ("sawmill", owned(sawmill, 24, 5, 0, 9), 4),
    ("uranium", owned(uranium, 25, 11, 0, 9), 8),
    ("logs", logs, 1),
    ("digger", digger, 8),
    ("bushes", bushes, 1),
    ("works", works, 8),
    ("ruin", ruin(7), 8),
    ("ruin2", ruin(211), 8),
    ("rubble", ruin(99, False), 1),
]
