"""The thirteen wonders (engine-lib/game/Wonders.ts), larger and finer than any
building (see place_kit.py): what one goes to war for."""

import math

import numpy as np

from place_kit import SUN, Plot, both, door, windows


def polar(p, cx, cy):
    """Distance and angle of every pixel round a centre."""
    dx, dy = p.x + 0.5 - cx, p.y + 0.5 - cy
    return np.hypot(dx, dy), np.arctan2(dy, dx)


def pool(p, mask, f, z=0, seed=0, glint=0.05):
    """Water: darker in the middle, ripples that move with the frame `f`."""
    ripple = np.sin(p.x * 0.55 + p.y * 1.3 + seed + f * math.pi / 2)
    lit = 0.5 + 0.09 * np.where(ripple > 0.75, 1, 0) - 0.05 * np.where(ripple < -0.7, 1, 0)
    spark = (p.x * 7 + p.y * 13 + seed * 5 + f * 29) % 97 < 97 * glint
    lit = np.where(spark, 0.92, lit)
    p.solid(mask, z, z, "deep", "deep", light=lit, shadow=False)


def surf(p, mask, f, wide=2):
    """Foam where land drawn at sea meets the map's own water."""
    near = mask.copy()
    for _ in range(wide):
        near = near | np.roll(near, 1, 0) | np.roll(near, -1, 0) | np.roll(near, 1, 1) | np.roll(near, -1, 1)
    wave = np.sin(p.x * 0.7 + f * math.pi / 2) + np.sin(p.y * 0.9 + p.x * 0.2 - f * math.pi / 2)
    p.solid(near & ~mask & (wave > -0.2), 0, 0, "snow", "snow", light=np.where(wave > 0.8, 0.9, 0.62), shadow=False)


def columns(x0, dx=2, base=0, top=99, dark=("ink", 0.5), stone=("marble", 0.74), phase=0):
    """A colonnade on a south wall: pale shafts, the dark behind them."""

    def front(i, z):
        if z < base or z >= top:
            return stone
        return stone if (i - x0 + phase) % dx == 0 else dark

    return front


def crowd(p, spots, f):
    """People, a pixel or two each, who move about."""
    for i, (x, y, z, c) in enumerate(spots):
        step = (0, 1, 1, 0)[(f + i) % 4]
        p.dot(x + step, y, z + 1, c, 0.6)
        p.dot(x + step, y, z + 2, "clay", 0.8)


# ----------------------------------------------------------------- Carthage


def galley(p, x, y, f, flip=False, sail="purple", rigged=True):
    """A Punic warship under oars, its prow a horse's head: 13 pixels long."""
    s = -1 if flip else 1
    for i in range(-6, 7):
        z = (abs(i) > 4) + (abs(i) > 5)
        p.dot(x + s * i, y + 1, 0, "deep", 0.2)
        p.dot(x + s * i, y, z, "rust", 0.34)
        p.dot(x + s * i, y, z + 1, sail if abs(i) < 5 else "wood", 0.5)
        p.dot(x + s * i, y, z + 2, "wood", 0.72 if i % 2 else 0.58)
        if -4 <= i <= 4 and i % 2 == 0:
            back = (0, 1, 1, 0)[f % 4]
            p.dot(x + s * i, y + 1, 0, "marble", 0.62)
            p.dot(x + s * (i - back), y + 2, 0, "marble", 0.8)
    p.dot(x + s * 6, y, 5, "gold", 0.8)
    p.dot(x + s * 7, y, 5, "gold", 0.6)
    p.dot(x - s * 6, y, 5, "clay", 0.6)
    p.dot(x - s * 7, y, 6, "clay", 0.75)
    if not rigged:
        for i in range(-3, 4):
            p.dot(x + i, y, 4 + (i == 0), "marble", 0.7 if i % 2 else 0.5)
        return
    for i in range(-2, 4):
        for k in range(5):
            c = "marble" if k in (0, 2) else sail
            p.dot(x + i, y, 3 + k, c, 0.76 - 0.07 * (i + 2))
    p.dot(x, y, 8, "wood", 0.4)


def round_ship(p, x, y, f, c="main"):
    """A merchantman, round as a tub, under one striped sail."""
    for i in range(-4, 5):
        z = (abs(i) > 2) + (abs(i) > 3)
        p.dot(x + i, y + 1, 0, "deep", 0.2)
        p.dot(x + i, y, z, "wood", 0.36)
        p.dot(x + i, y, z + 1, "wood", 0.52)
        p.dot(x + i, y, z + 2, "wood", 0.74)
    for i in range(-3, 4):
        for k in range(5):
            if abs(i) == 3 and k in (0, 4):
                continue
            p.dot(x + i, y, 3 + k, c if (i + 3) % 2 else "marble", 0.8 - 0.07 * (i + 3))
    p.dot(x, y, 8, "wood", 0.4)
    p.dot(x, y, 9, c, 0.7)


def round_tower(p, x, y, r, h, roof, f=None, z=2):
    """A white tower under a pointed roof, slits and a purple band."""

    def front(i, k):
        if k == z + h - 1:
            return "purple", 0.62
        return ("ink", 0.4) if (i == int(x)) and (k - z) % 5 == 3 else None

    p.round(x, y, z, r, h, "marble", "marble", front=front, light=0.8)
    p.cone(x, y, z + h, r + 0.8, r + 3, roof)
    if f is not None:
        p.flag(int(x), int(y), z + h + int(r) + 3, 5, f, size=4)


def settle(p, ground=("paving", "sand", "deep", "grass")):
    """The shadows that fall on the wonder's own ground (the kit only draws
    those outside it)."""
    from place_kit import M

    on = p.shade & np.isin(p.mat, [M[g] for g in ground])
    p.lit[on] = np.maximum(p.lit[on] - 0.2, 0.1)


def punic_house(p, x, y, w, d, h, *, roof="marble", seed=0):
    p.box(x, y, 0, w, d, h, roof, "marble", front=both(windows(x + 1, 2, 2, 3, 1, 0.3, "ink"), door(x + w // 2, 2, 1, "purple")))
    p.box(x, y, h, w, 1, 1, "marble", "marble", light=0.8)
    p.box(x, y, h, 1, d, 1, "marble", "marble", light=0.8)
    if seed % 2:
        p.box(x + w - 3, y, h, 3, 2, 2, "clay", "marble")


def cypress(p, x, y, h=8):
    p.cone(x, y, 1, 1.6, h, "leaf2")


def carthage(f=0):
    """The round war harbour, ship sheds behind a ring of columns, the
    admiral's island in the middle under its tower; the merchants' basin
    before it, open to the sea; the temple of Eshmun over the town."""
    p = Plot(90, 78, 36)
    cx, cy = 34.0, 32.0
    r, a = polar(p, cx, cy)
    # The ground: one raised quay, of pale stone, all round the harbours.
    ground = (r <= 30.5) | ((p.x >= 10) & (p.x < 82) & (p.y >= 54) & (p.y < 77)) | ((p.x >= 50) & (p.x < 88) & (p.y >= 6) & (p.y < 62))
    corner = np.minimum(np.abs(p.x - 10), 99) + np.abs(p.y - 77)
    ground &= ~((p.x + p.y * 0.8 > 128) & (p.y < 62)) & (corner > 5) & ((p.x - 82) - (p.y - 77) * -1 < 0)
    ground &= ~((p.x > 80) & (p.y - (p.x - 80) < 8))
    basin = (p.x >= 18) & (p.x < 68) & (p.y >= 64) & (p.y < 74)
    mouth = (p.x >= 68) & (p.y >= 66) & (p.y < 72)
    canal = (p.x >= 30) & (p.x < 38) & (p.y >= 40) & (p.y < 65)
    inner = r <= 18.6
    water = basin | mouth | canal | inner
    tile = 0.5 + 0.07 * (((p.x // 3) + (p.y // 2)) % 2)
    p.solid(ground & ~water, 2, 0, "sand", "stone", light=tile, shadow=False)
    pool(p, water, f, 0, 1)
    # The quay's north faces, seen over the water.
    for i in range(p.w):
        for j in range(1, p.d - 1):
            if water[j, i] and not water[j - 1, i] and ground[j - 1, i]:
                p.dot(i, j, 1, "stone", 0.4)
                p.dot(i, j, 0, "stone", 0.16)
    # A white kerb round the war harbour.
    p.solid((r > 18.6) & (r <= 19.8) & ~canal, 2, 2, "marble", "marble", light=0.7, shadow=False)

    # ---- the town, on the right: houses, then the temple over them
    punic_house(p, 63, 7, 7, 5, 10, seed=1)
    punic_house(p, 72, 9, 8, 5, 7)
    for x, y, h in ((61, 14, 10), (84, 20, 10), (61, 21, 8)):
        cypress(p, x, y, h)
    # Three steps up to it.
    for i in range(3):
        p.box(64 + i, 15 + i, 2 + i * 2, 20 - 2 * i, 18 - 2 * i, 2, "marble", "stone", light=(0.5, 0.62, 0.74)[i])
    # The house of the god: six columns, a painted front, a red roof.
    p.box(67, 18, 8, 14, 10, 9, "marble", "marble", front=columns(68, 3, 9, 16, ("ink", 0.2)))
    for x in range(68, 81, 3):
        for z in range(9, 16):
            p.dot(x, 28, z + 1, "marble", 0.86)
            p.dot(x + 1, 28, z + 1, "marble", 0.5)
    p.box(73, 27, 8, 2, 1, 5, "gold", "gold")
    p.gable(67, 18, 17, 14, 10, 5, "clay", "marble", along="y", over=1, front=lambda i, z: ("purple", 0.62) if z == 17 else ("gold", 0.9) if 73 <= i <= 74 and z in (19, 20) else ("marble", 0.76))
    p.dot(74, 28, 25, "gold", 0.95)
    p.dot(73, 28, 25, "gold", 0.75)
    # The stair, down to the harbour.
    for i in range(8):
        p.box(71, 30 + i, 2, 6, 1, max(1, 6 - i), "marble", "stone", light=0.84 if i % 2 else 0.58, shadow=False)
    for x in (68, 79):
        p.box(x, 34, 2, 2, 2, 3, "marble", "stone")
        p.dot(x, 35, 6, "fire", 0.6 + 0.3 * ((f + x) % 2))
        p.dot(x + 1, 35, 6, "fire", 0.9 - 0.3 * ((f + x) % 2))
        p.dot(x + (f + x) % 2, 35, 7, "fire", 0.9)
    punic_house(p, 65, 42, 7, 5, 8, seed=1)
    punic_house(p, 80, 40, 6, 6, 11)
    punic_house(p, 74, 48, 8, 5, 6, seed=1)
    cypress(p, 64, 38, 8)
    cypress(p, 86, 34, 9)
    cypress(p, 84, 50, 8)

    # ---- the ring of sheds, its far half first
    count = 26
    turn = (a / (2 * math.pi) * count) % 1
    ridge = 1 - np.abs(turn * 2 - 1)
    side = np.where(turn < 0.5, -1.0, 1.0)
    lit = 0.56 + 0.26 * side * (-np.sin(a) * SUN[0] + np.cos(a) * SUN[1])
    lit = np.where(ridge > 0.8, 0.84, lit)
    lit = np.where(ridge < 0.16, 0.24, lit)
    gap = (p.x >= 26) & (p.x < 42) & (p.y > cy)
    sheds = (r > 20.5) & (r <= 28.6) & ~gap
    wall = (r > 28.6) & (r <= 30.5) & ~gap
    arcade = columns(0, 3, 3, 6, ("ink", 0.3), ("marble", 0.8))
    merlon = np.where((np.round(a * 26) % 2) == 0, 1, 0)

    def rampart(i, z):
        if z in (3, 4, 5) and i % 4 == 2:
            return "ink", 0.4
        if z == 8:
            return "purple", 0.6
        return "marble", 0.42

    def roofs(half):
        p.solid(sheds & half, 7 + np.round(ridge * 1.6), 2, "clay", "marble", light=lit, front=arcade)

    def walls(half):
        p.solid(wall & half, 10 + merlon, 2, "marble", "marble", light=0.8, front=rampart)

    walls(p.y < cy)
    roofs(p.y < cy)
    # The gate of the north, and the bridge to the island.
    p.box(29, 11, 2, 10, 2, 11, "marble", "marble", light=0.8, front=both(windows(33, 0, 1, 99, 8, 0.2, "ink", 34), lambda i, z: ("gold", 0.8) if z == 11 else ("purple", 0.6) if i in (30, 37) and 4 < z < 11 else None))
    for i in (29, 32, 35, 38):
        p.box(i, 12, 13, 1, 1, 1, "marble", "marble", light=0.86)
    p.box(33, 14, 2, 2, 11, 0, "wood", "wood", light=0.6, shadow=False)

    # ---- the admiral's island
    p.solid(r <= 9.8, 2, 0, "sand", "stone", light=0.62)
    p.solid((r <= 9.8) & (r > 8.8), 2, 2, "marble", "marble", light=0.8, shadow=False)
    back = (r <= 8.6) & (r > 3.4)
    turn2 = (a / (2 * math.pi) * 14) % 1
    side2 = np.where(turn2 < 0.5, -1.0, 1.0)
    lit2 = 0.56 + 0.26 * side2 * (-np.sin(a) * SUN[0] + np.cos(a) * SUN[1])
    lit2 = np.where(np.abs(turn2 - 0.5) < 0.12, 0.84, np.where(turn2 < 0.12, 0.26, lit2))
    p.solid(back & (p.y < cy + 1), 7, 2, "clay", "marble", light=lit2, front=arcade)
    p.solid(back & (p.y >= cy + 1), 7, 2, "clay", "marble", light=lit2, front=arcade)

    def lookout(i, z):
        if z in (8, 9, 10) and i in (32, 34, 36):
            return "ink", 0.3
        return ("purple", 0.62) if z == 12 else None

    p.round(cx + 0.5, cy + 0.5, 6, 4.4, 8, "marble", "marble", front=lookout, light=0.84)
    p.round(cx + 0.5, cy + 0.5, 14, 3.0, 5, "marble", "marble", front=lambda i, z: ("ink", 0.3) if z in (15, 16, 17) and i % 2 else None, light=0.84)
    p.cone(cx + 0.5, cy + 0.5, 19, 3.9, 5, "purple")
    p.flag(34, 32, 24, 7, f, size=7)

    # ---- the fleet on the water
    galley(p, 22, 29, f, rigged=False)
    galley(p, 48, 26, f + 1, True)
    galley(p, 24, 42, f + 1, sail="main", rigged=False)

    roofs(p.y >= cy)
    walls(p.y >= cy)
    # Two towers on the canal, a chain between them.
    round_tower(p, 27, 58, 3.4, 12, "purple", f)
    round_tower(p, 41, 58, 3.4, 12, "purple", f + 2)
    for i in range(30, 38):
        p.dot(i, 62, (4, 3, 2, 2, 2, 2, 3, 4)[i - 30], "gold", 0.7 if i % 2 else 0.36)

    # ---- the merchants' basin: halls of cloth and jars, and their ships
    for x, c in ((47, "purple"), (55, "gold"), (63, "purple")):
        p.box(x, 56, 2, 7, 4, 5, "clay", "marble", front=columns(x, 2, 2, 5, ("ink", 0.3), ("marble", 0.8)))
        p.gable(x, 56, 7, 7, 4, 2, "clay", "marble")
        for i in range(7):
            p.dot(x + i, 61, 5, c if i % 2 else "marble", 0.66)
    for i, (x, y) in enumerate(((13, 60), (14, 61), (15, 60), (14, 63), (18, 61), (19, 62), (54, 62), (55, 62), (62, 62), (63, 62), (13, 70), (14, 71))):
        p.dot(x, y, 3, ("clay", "purple", "gold")[i % 3], 0.4)
        p.dot(x, y, 4, ("clay", "purple", "gold")[i % 3], 0.7)
    for x, y in ((12, 66), (15, 67)):
        p.tree(x, y, 2.2, "leaf", 3)
    round_ship(p, 25, 71, f)
    round_ship(p, 44, 69, f + 1, "purple")
    round_ship(p, 58, 72, f + 2)
    # The light at the mouth.
    p.box(73, 57, 2, 7, 6, 3, "marble", "stone", light=0.74)
    p.round(76.5, 60, 5, 2.6, 9, "marble", "marble", front=lambda i, z: ("purple", 0.6) if z in (8, 9) else None, light=0.84)
    p.round(76.5, 60, 14, 1.8, 3, "marble", "marble", light=0.84)
    p.box(75, 59, 17, 3, 2, 1, "gold", "gold")
    for k, (x, z) in enumerate(((75, 19), (76, 19), (77, 19), (76, 20), (75 + f % 3, 20), (76, 21))):
        p.dot(x, 60, z, "fire", 0.9 if (f + k) % 2 else 0.62)
    crowd(p, ((40, 63, 2, "purple"), (51, 63, 2, "marble"), (59, 63, 2, "gold"), (69, 39, 2, "marble"), (76, 41, 2, "purple"), (60, 50, 2, "marble"), (58, 47, 2, "purple"), (21, 62, 2, "purple"), (70, 57, 2, "marble")), f)
    settle(p)
    return p


# ------------------------------------------------------------------- Europe


def eiffel(f=0):
    """The iron lady on her four curved feet, over the lawns, the trees and
    the fountains of the Champ de Mars; she sparkles at every hour."""
    p = Plot(58, 50, 74)
    cx, cy = 28, 15
    oval = ((p.x + 0.5 - 29) / 29) ** 2 + ((p.y + 0.5 - 25) / 25) ** 2 <= 1.0
    lawn = oval & (np.abs(p.x + 0.5 - 29) > 5)
    p.solid(oval, 1, 0, "paving", "stone", light=0.56, shadow=False)
    stripes = 0.52 + 0.1 * ((p.x // 3) % 2)
    beds = lawn & (np.abs(p.x + 0.5 - 29) < 17) & (p.y > 29) & (p.y % 9 != 2) & (p.y < 46)
    p.solid(beds, 1, 1, "grass", "grass", light=stripes, shadow=False)
    side = lawn & (np.abs(p.x + 0.5 - 29) > 19)
    p.solid(side, 1, 1, "grass", "grass", light=0.46, shadow=False)
    # The long pool, its jets.
    pond = (np.abs(p.x + 0.5 - 29) < 4) & (p.y > 31) & (p.y < 46)
    pool(p, pond, f, 1, 3)
    p.solid((np.abs(p.x + 0.5 - 29) < 5) & (np.abs(p.x + 0.5 - 29) >= 4) & (p.y > 30) & (p.y < 47), 2, 1, "marble", "marble", light=0.78, shadow=False)

    # The far trees.
    for x, y in ((9, 12), (5, 20), (14, 7), (49, 12), (53, 20), (44, 7), (4, 28), (54, 28)):
        p.tree(x, y, 3.2, "leaf2" if (x + y) % 2 else "leaf", 2)

    def half(z):
        return 14.5 * math.exp(-z / 15.0) + 0.5

    def leg(sx, sy, z0, z1, dim):
        for z in np.arange(z0, z1, 0.5):
            h, t = half(z), 5 if z < 15 else 3 if z < 30 else 2
            for u in range(t):
                x = cx + sx * (h - u)
                y = cy + sy * (h - 1) * 0.62
                brace = (int(z) + (u if sx < 0 else t - u)) % 4
                l = (0.74 if sx < 0 else 0.42) - dim
                if u == 0 or u == t - 1:
                    p.dot(x, y, 1 + z, "iron", l)
                else:
                    p.dot(x, y, 1 + z, "iron", l - 0.1 if brace < 2 else l + 0.1)
                p.cast(x, y, 1 + z)

    for sx in (-1, 1):
        leg(sx, -1, 0, 16, 0.2)

    def floor(z, w, tall):
        """A gallery all round, its lit windows under a pale rail."""
        h = half(z) + w
        n, y1 = int(round(h)), h * 0.62
        for y in range(int(y1) - 1, int(y1) + 1):
            for x in range(-n, n + 1):
                p.dot(cx + x, cy + y, z + tall, "iron", 0.92 if x < n * 0.6 else 0.62)
        for x in range(-n, n + 1):
            for k in range(tall):
                lamp = k == tall // 2 and (x + n) % 2 == 1
                l = 0.36 if k == 0 else 0.58 - 0.12 * (x > n * 0.5)
                p.dot(cx + x, cy + int(y1) + 1, z + k, "window" if lamp else "iron", 0.8 if lamp else l)
                p.cast(cx + x, cy + y1, z + k)

    # The great arch between the front feet, open to the lawns behind.
    for sx in (-1, 1):
        leg(sx, 1, 0, 16, 0)
    for x in np.arange(-10.5, 11, 0.5):
        top = 13.5 - (x * x) * 0.11
        for k in range(3):
            p.dot(cx + x, cy + 7 - k * 0.3, top - k, "iron", (0.72, 0.5, 0.3)[k])

    def body(z0, z1, spread):
        """Above the first floor the four feet are one lattice."""
        for z in np.arange(z0, z1, 0.5):
            h = half(z) + spread
            n = max(1, int(round(h)))
            y = cy + max(1, h * 0.5)
            for x in range(-n, n + 1):
                u = x / n
                k = int(z)
                if n > 2 and abs(x) < n - 1:
                    # Struts crossing, the dark behind them.
                    cross = (k + x) % 4 == 0 or (k - x) % 4 == 0
                    l = 0.5 if cross else 0.14
                else:
                    l = 0.76 if x < 0 else 0.36 if x > 0 else 0.56
                    if k % 3 == 0:
                        l -= 0.1
                p.dot(cx + x, y, z, "iron", l)
            p.cast(cx, cy, z)

    body(15, 30, 1.4)
    floor(15, 3, 4)
    body(20, 30, 0.9)
    floor(30, 1.6, 3)
    body(33, 59, 0.4)
    floor(58, 1.6, 3)
    for k in range(6):
        p.dot(cx, cy + 1, 61 + k, "steel", 0.7 if k % 2 else 0.5)
    p.dot(cx, cy + 1, 67, "lamp" if f % 4 < 2 else "gold", 0.9)
    for i in range(8):
        for k in range(4):
            p.dot(cx + 1 + i, cy + 1, 66 - k - ((i + f) % 4 == 0), "side" if k in (1, 2) else "main", 0.7 - 0.1 * ((i + f) % 4 == 1))
    # The sparkle.
    for k in range(9):
        z = (k * 23 + f * 17) % 54
        s = -1 if (k + f) % 2 else 1
        p.dot(cx + s * max(0, half(z) - 1), cy + max(1, (half(z) - 1) * 0.62), z, "gold", 0.98)
    # Jets, people, the near trees.
    for i, y in enumerate((34, 38, 42)):
        for sx in (-2, 1):
            t = (0, 1, 2, 1)[(f + i) % 4]
            for k in range(3 + t):
                p.dot(29 + sx, y, 1 + k, "snow", 0.6 + 0.08 * k)
    crowd(p, ((22, 28, 1, "red"), (33, 27, 1, "navy"), (39, 29, 1, "gold"), (17, 30, 1, "sky"), (23, 48, 1, "navy"), (35, 48, 1, "red")), f)
    for x, y in ((9, 35), (12, 41), (49, 35), (46, 41), (8, 30), (50, 30), (17, 46), (41, 46)):
        p.tree(x, y, 2.8, "leaf" if (x + y) % 2 else "leaf2", 2)
    settle(p, ("paving", "grass"))
    return p


def colosseum(f=0):
    """The arena, three storeys of arches, one side of the outer wall gone and
    the cells under the sand laid open; the arch of Constantine beside it."""
    p = Plot(66, 48, 30)
    cx, cy = 29.0, 23.0

    def oval(rx, ry):
        return ((p.x + 0.5 - cx) / rx) ** 2 + ((p.y + 0.5 - cy) / ry) ** 2

    p.solid((oval(29, 23) <= 1) | ((p.x > 48) & (p.y > 24) & (p.x + p.y < 108)), 1, 0, "paving", "stone", light=0.5 + 0.06 * ((p.x // 3 + p.y // 2) % 2), shadow=False)
    ang = np.arctan2((p.y + 0.5 - cy) / 19, (p.x + 0.5 - cx) / 25)
    # The outer wall stands on the north and west; it comes down in steps.
    fall = np.clip((ang + 0.35) / 1.5, 0, 1) * (ang > -0.35)
    fall = np.where(ang > 2.0, np.clip((2.7 - ang) / 0.7, 0, 1), fall)
    outer = (oval(25, 19) <= 1) & (oval(22.4, 16.4) > 1) & (fall < 0.62)
    outer_top = 20 - np.round(fall * 14)
    inner = (oval(22.4, 16.4) <= 1) & (oval(12.5, 7.6) > 1)
    deep = np.sqrt(oval(1, 1) * 1.0)
    steps = np.sqrt(((p.x + 0.5 - cx) / 22.4) ** 2 + ((p.y + 0.5 - cy) / 16.4) ** 2)
    t = np.clip((steps - 0.5) / 0.5, 0, 1)
    tiers = 3 + np.round(t * 10 / 2) * 2

    def arches(i, z):
        z -= 1
        if z >= 16:
            return ("ink", 0.36) if i % 4 == 1 and z == 17 else ("stone", 0.52)
        k = z % 5
        if k == 4:
            return "marble", 0.62
        return ("ink", 0.28 if k < 3 else 0.42) if i % 3 != 0 and not (k == 3 and i % 3 == 2) else ("stone", 0.5)

    seats = 0.56 - 0.16 * np.cos(ang) * -1 * 0.8 - 0.12 * np.sin(ang) * -1
    seats = seats + np.where(np.round(t * 10) % 2 == 0, 0.12, -0.08)
    aisle = np.abs((ang / (2 * math.pi) * 16) % 1 - 0.5) < 0.06
    seats = np.where(aisle, 0.28, seats)
    p.solid(outer & (p.y < cy), outer_top + 1, 1, "stone", "sand", light=0.78, front=arches)
    p.solid(inner & (p.y < cy), tiers, 1, "sand", "stone", light=seats)
    # The arena: half its floor, half the cells below.
    floor = oval(12.5, 7.6) <= 1
    p.solid(floor, 1, 1, "sand", "sand", light=0.72, shadow=False)
    cells = floor & (p.x > cx - 3)
    p.solid(cells, 1, 1, "stone", "stone", light=np.where((p.y % 3 == 0) | (p.x % 6 == 0), 0.66, 0.14), shadow=False)
    p.solid((oval(13.4, 8.5) <= 1) & ~floor & (p.y < cy), 3, 1, "marble", "stone", light=0.76)
    p.solid(inner & (p.y >= cy), tiers, 1, "sand", "stone", light=seats, front=arches)
    p.solid(outer & (p.y >= cy), outer_top + 1, 1, "stone", "sand", light=0.78, front=arches)
    # Broken edges, grass in the stones.
    for x, y, z in ((41, 38, 9), (17, 38, 8), (36, 40, 10), (48, 31, 11), (22, 40, 9)):
        p.dot(x, y, z, "leaf", 0.6)
        p.dot(x + 1, y, z, "leaf2", 0.5)
    # The owner's awning over a stand, and their flags.
    for x in range(20, 28):
        for k in range(3):
            p.dot(x, 12 + k, 13, "main" if (x // 2) % 2 else "side", 0.72 - 0.1 * k)
    for x, y in ((10, 12), (29, 5), (46, 11)):
        p.flag(x, y, 20, 5, f + x, size=5)
    # The arch of Constantine.
    def triple(i, z):
        a = i - 51
        if z > 8:
            return ("gold", 0.6) if z == 10 and 2 < a < 10 else ("marble", 0.6)
        if (5 <= a <= 7 and z < 7) or (a in (2, 10) and z < 5):
            return "ink", 0.26
        return ("marble", 0.66) if a % 4 == 0 else ("stone", 0.46)

    p.box(51, 36, 1, 13, 4, 12, "marble", "stone", light=0.8, front=triple)
    crowd(p, ((56, 42, 1, "red"), (49, 43, 1, "purple"), (60, 43, 1, "main"), (46, 45, 1, "gold"), (24, 23, 1, "red"), (20, 24, 1, "main")), f)
    # Umbrella pines.
    for x, y in ((57, 27), (62, 31), (4, 41), (9, 45)):
        for k in range(6):
            p.dot(x, y, 1 + k, "wood", 0.44)
        p.dome(x + 0.5, y, 6, 3.6, "leaf2", flat=0.55)
    settle(p, ("paving", "sand"))
    return p


def basil(f=0):
    """Nine domes, no two alike, round one tall tent of stone; behind them the
    red wall and its clock tower, under a little snow."""
    p = Plot(66, 40, 60)
    p.solid(((p.x - 33) / 34.0) ** 2 + ((p.y - 21) / 20.0) ** 2 <= 1, 1, 0, "paving", "stone", light=0.5 + 0.08 * ((p.x + p.y * 2) % 5 == 0), shadow=False)
    snowy = ((p.x - 33) / 34.0) ** 2 + ((p.y - 21) / 20.0) ** 2 <= 1
    p.solid(snowy & (np.sin(p.x * 0.31) + np.cos(p.y * 0.52 + p.x * 0.11) > 1.05), 1, 1, "snow", "snow", light=0.74, shadow=False)
    # The wall of the Kremlin, its swallow-tail merlons.
    p.box(2, 5, 1, 60, 3, 9, "brick", "red", light=0.5, front=lambda i, z: ("brick", 0.3) if z % 4 == 0 else ("ink", 0.3) if i % 9 == 4 and z in (6, 7) else None)
    for i in range(2, 62, 3):
        p.box(i, 7, 10, 2, 1, 2, "snow", "red", light=0.7)
    # The clock tower.
    p.box(4, 4, 1, 9, 6, 20, "brick", "red", front=lambda i, z: ("ink", 0.24) if 7 <= i <= 9 and z < 6 else ("marble", 0.6) if z in (12, 20) or i in (4, 12) and z % 3 == 0 else None)
    p.box(5, 4, 21, 7, 5, 9, "brick", "red", front=lambda i, z: ("marble", 0.6) if z == 29 else None)
    for dx in range(-2, 3):
        for dz in range(-2, 3):
            if dx * dx + dz * dz <= 5:
                edge = dx * dx + dz * dz >= 4
                p.dot(8 + dx, 9, 25 + dz, "gold" if edge else "ink", 0.8 if edge else 0.2)
    p.dot(8, 9, 25, "gold", 0.8)
    p.dot(8 + (f % 4 == 1) - (f % 4 == 3), 9, 25 + (f % 4 in (0, 2)) * (1 if f % 4 == 0 else -1), "gold", 0.95)
    p.cone(8.5, 6.5, 30, 3.6, 12, "jade")
    p.dot(8, 7, 43, "lamp", 0.9)
    p.dot(8, 7, 44, "lamp", 0.9)
    p.dot(7, 7, 43, "lamp", 0.7)
    p.dot(9, 7, 43, "lamp", 0.7)

    def bulb(x, y, z, r, a, b, way):
        """An onion of two colours: 0 swirls, 1 zigzags, 2 ribs, 3 scales."""
        n = int(r) + 2
        for k in range(-n, int(r * 2.1) + 2):
            v = k / r
            if v < 1:
                w = r * math.sqrt(max(0, 1 - v * v)) if v > -0.9 else 0
            else:
                w = r * max(0, (2.0 - v)) ** 2 * 0.32
            if v > 0.55:
                w = max(r * max(0, 1.9 - v) ** 2 * 0.52, 0) if v < 1.9 else 0
            for i in range(-int(round(w)), int(round(w)) + 1):
                u = i / max(w, 0.6)
                swirl = math.asin(max(-1, min(1, u))) * 2.6
                on = {
                    0: math.sin(swirl + k * 0.9) > 0,
                    1: (abs(((i + 40) % 4) - 2) + k) % 4 < 2,
                    2: int(round(swirl * 1.3 + 20)) % 2 == 0,
                    3: (k + (i % 2)) % 3 == 0,
                }[way]
                lit = 0.62 - 0.24 * u + 0.12 * min(v, 1)
                p.dot(x + i, y, z + r + k, a if on else b, lit)
                if i % 2 == 0:
                    p.cast(x + i, y, z + r + k)
        top = z + r + int(r * 1.9)
        for k in range(3):
            p.dot(x, y, top + k, "gold", 0.8)
        p.dot(x - 1, y, top + 2, "gold", 0.7)
        p.dot(x + 1, y, top + 2, "gold", 0.9)

    def chapel(x, y, r, h, dome, z0=1):
        def front(i, z):
            z -= z0
            if z in (h - 1, h - 5):
                return "marble", 0.62
            if h - 4 <= z <= h - 2 and (i - x) % 2 == 0:
                return "ink", 0.3
            if z == h // 2 - 1:
                return "jade", 0.5
            return ("marble", 0.5) if (i + z) % 4 == 0 else None

        p.round(x + 0.5, y, z0, r, h, "marble", "brick", front=front)
        bulb(x, y, z0 + h, *dome)

    # The gallery under them all.
    p.box(18, 12, 1, 36, 20, 5, "brick", "brick", light=0.42, front=lambda i, z: ("marble", 0.66) if z in (1, 5) else ("ink", 0.26) if i % 4 in (1, 2) else ("marble", 0.56))
    chapel(28, 14, 3.4, 13, (4.2, "jade", "gold", 1))
    chapel(46, 14, 3.4, 13, (4.2, "red", "marble", 0))
    chapel(21, 20, 3.4, 12, (4.4, "navy", "marble", 0))
    chapel(51, 20, 3.4, 12, (4.4, "gold", "jade", 3))
    # The tent of stone.
    p.box(30, 17, 6, 13, 9, 14, "brick", "brick", front=lambda i, z: ("marble", 0.62) if z in (10, 15, 19) else ("ink", 0.3) if i % 4 == 0 and z in (12, 13, 16, 17) else None)
    for z in range(20, 40):
        w = 5.4 * (1 - (z - 20) / 21.0) + 0.8
        for i in range(-int(round(w)), int(round(w)) + 1):
            edge = abs(i) >= int(round(w))
            name = "marble" if edge or (z % 5 == 0) else "gold" if (z * 2 + abs(i)) % 9 == 0 else "brick"
            p.dot(36 + i, 24, z, name, 0.66 - 0.28 * i / max(w, 1))
            p.cast(36 + i, 24, z)
    bulb(36, 24, 39, 2.6, "gold", "gold", 2)
    chapel(27, 28, 3.6, 10, (4.6, "red", "jade", 1))
    chapel(46, 28, 3.6, 10, (4.6, "jade", "marble", 2))
    chapel(36, 31, 3.0, 7, (3.8, "sky", "gold", 0))
    # The stair, the statue, the firs, those who come to look.
    p.box(32, 33, 1, 10, 3, 2, "marble", "marble", light=0.8)
    p.box(56, 28, 1, 5, 4, 3, "marble", "stone")
    p.dot(58, 30, 6, "copper", 0.6)
    p.dot(58, 30, 7, "copper", 0.7)
    p.dot(59, 30, 6, "copper", 0.4)
    p.dot(59, 30, 8, "copper", 0.7)
    for x, y in ((15, 14), (59, 13), (62, 20), (11, 30)):
        p.fir(x, y, 9, 2.8, "leaf2")
        p.dot(x - 1, y, 8, "snow", 0.8)
        p.dot(x - 1, y + 1, 5, "snow", 0.8)
    p.flag(16, 27, 1, 13, f, size=6)
    crowd(p, ((24, 36, 1, "navy"), (45, 37, 1, "red"), (51, 35, 1, "gold"), (13, 24, 1, "main"), (8, 26, 1, "navy")), f)
    settle(p, ("paving", "snow"))
    return p


# ------------------------------------------------------------- Africa, Orient


def camel(p, x, y, f, z=1):
    step = f % 2
    for i in range(4):
        p.dot(x + i, y, z + 2, "clay", 0.6)
    p.dot(x + 1, y, z + 3, "clay", 0.8)
    p.dot(x + 2, y, z + 3, "main", 0.6)
    p.dot(x + 4, y, z + 3, "clay", 0.7)
    p.dot(x + 4, y, z + 4, "clay", 0.8)
    p.dot(x + step, y, z, "clay", 0.4)
    p.dot(x + 3 - step, y, z, "clay", 0.4)
    p.dot(x + step, y, z + 1, "clay", 0.4)
    p.dot(x + 3 - step, y, z + 1, "clay", 0.4)


def date_palm(p, x, y, h=9, lean=0):
    for k in range(h):
        p.dot(x + lean * k / h, y, k + 1, "wood", 0.6 if k % 2 else 0.4)
        p.cast(x, y, k)
    x = x + lean
    for dx, dz in ((-4, -2), (-3, 0), (-2, 1), (-1, 2), (0, 2), (1, 2), (2, 1), (3, 0), (4, -2), (-2, -1), (2, -1), (-1, 0), (1, 0), (0, 1), (-3, -1), (3, -1)):
        p.dot(x + dx, y, h + 1 + dz, "leaf2" if dx > 0 else "leaf", 0.78 if dx < 1 else 0.44)
    p.dot(x, y, h, "gold", 0.6)


def pyramid(p, cx, cy, r, h, *, cased=0.0, seed=0):
    """Seen by a corner, one side in the sun and one in the shade, laid in
    courses; `cased`: how much of the top keeps its smooth white skin."""
    for z in np.arange(0, h + 0.01, 0.5):
        w = r * (1 - z / h)
        k = int(z)
        for x in np.arange(-int(w), int(w) + 1):
            y = cy + 0.42 * (w - abs(x))
            sunny = x < 0
            skin = z > h * (1 - cased) + (x * 7) % 3
            l = 0.82 if sunny else 0.22
            if not skin:
                l += -0.1 if k % 3 == 0 else 0.04 if k % 3 == 1 else 0
                l += 0.1 * ((x * 5 + k * 11 + seed) % 13 == 0) - 0.12 * ((x * 3 + k * 7 + seed) % 17 == 0)
            if abs(x) < 1:
                l += 0.12
            p.dot(cx + x, y, 1 + z, "marble" if skin else "sand", l)
            p.cast(cx + x, cy, z)


def pyramids(f=0):
    """The three of Giza, the second still capped with white, the Sphinx
    before them, a caravan, palms by the water."""
    p = Plot(86, 58, 40)
    p.solid(((p.x - 43) / 44.0) ** 2 + ((p.y - 29) / 30.0) ** 2 + 0.05 * np.sin(p.x * 0.4) + 0.04 * np.cos(p.y * 0.6 + p.x * 0.2) <= 0.97, 1, 0, "sand", "sand", light=0.4 + 0.08 * (np.sin(p.x * 0.35 + p.y * 0.9) > 0.8), shadow=False)
    pyramid(p, 58, 22, 23, 33, seed=3)
    pyramid(p, 28, 32, 25, 36, cased=0.3, seed=1)
    pyramid(p, 73, 32, 11, 16, seed=5)
    pyramid(p, 56, 38, 5, 7, seed=2)
    pyramid(p, 65, 41, 5, 7, seed=4)
    # The causeway and its small temple.
    p.box(27, 44, 1, 4, 8, 0, "paving", "paving", light=0.76, shadow=False)
    p.box(23, 45, 1, 12, 4, 4, "stone", "stone", front=columns(23, 2, 1, 4, ("ink", 0.3)))
    # The Sphinx, looking at the sun.
    for i in range(14):
        for k in range(4 if i > 2 else 2):
            p.dot(40 + i, 52, 1 + k, "sand", 0.66 - 0.05 * (k % 2) if k < 3 else 0.86)
    for i in range(7):
        p.dot(33 + i, 53, 1, "sand", 0.44)
        p.dot(33 + i, 53, 2, "sand", 0.8)
    for k in range(8):
        for i in range(6):
            wide = 1 <= i <= 4 or 2 <= k <= 6
            if wide:
                stripe = i in (0, 5) or k > 5
                p.dot(39 + i, 53, 4 + k, "gold" if stripe and (k % 2 == 0) else "navy" if stripe else "clay", 0.7 - 0.06 * i)
    p.dot(41, 53, 7, "ink", 0.3)
    p.dot(43, 53, 7, "ink", 0.3)
    p.dot(42, 53, 5, "clay", 0.36)
    p.dot(42, 53, 12, "gold", 0.9)
    # Water, palms, tents, the caravan.
    pond = ((p.x - 73) / 9.0) ** 2 + ((p.y - 49) / 4.2) ** 2 <= 1
    p.solid(((p.x - 73) / 10.5) ** 2 + ((p.y - 49) / 5.6) ** 2 <= 1, 1, 1, "grass", "grass", light=0.5, shadow=False)
    pool(p, pond, f, 1, 2)
    for x, y, h, lean in ((63, 48, 9, -1), (66, 52, 8, 1), (81, 47, 10, 1), (79, 53, 8, 0), (13, 47, 9, -1), (17, 50, 7, 1)):
        date_palm(p, x, y, h, lean)
    for x, y, c in ((8, 40, "red"), (13, 42, "main")):
        for k in range(4):
            for i in range(-(4 - k), 5 - k):
                p.dot(x + i, y, 1 + k, c if i % 2 else "marble", 0.7 - 0.05 * i)
    for i in range(3):
        camel(p, 50 + i * 7 + (f % 4 > 1), 55 - (i == 1), f + i)
    p.flag(36, 47, 1, 14, f, size=6)
    settle(p, ("sand",))
    return p


def djenne(f=0):
    """The great mosque of mud, bristling with beams, ostrich eggs on its
    towers; the Monday market at its feet."""
    p = Plot(74, 50, 46)
    p.solid(((p.x - 37) / 38.0) ** 2 + ((p.y - 25) / 26.0) ** 2 <= 1, 1, 0, "sand", "mud", light=0.44 + 0.06 * ((p.x * 3 + p.y * 5) % 7 == 0), shadow=False)
    # The platform.
    p.box(8, 14, 1, 58, 16, 3, "mud", "mud", light=0.66)

    def beams(x0, dx=4, rows=(9, 13, 17)):
        def front(i, z):
            if z in rows and (i - x0) % dx == 0:
                return "wood", 0.2
            if z + 1 in rows and (i - x0) % dx == 0:
                return "mud", 0.18
            return None

        return front

    # The roof of the prayer hall, its little vents.
    p.box(11, 16, 4, 52, 10, 15, "mud", "mud", light=0.76, front=beams(12, 5, (8, 12, 16)))
    for i in range(6):
        for j in range(2):
            p.dot(14 + i * 9, 18 + j * 4, 20, "clay", 0.8)
            p.dot(15 + i * 9, 18 + j * 4, 20, "clay", 0.4)
    # Buttresses, each with its cone.
    for i, x in enumerate(range(11, 63, 5)):
        p.box(x, 25, 4, 2, 2, 16, "mud", "mud", light=0.8, front=lambda a, z: ("mud", 0.62) if a % 2 else ("mud", 0.36))
        for k in range(4):
            p.dot(x + (k < 3), 26, 20 + k, "mud", 0.8 - 0.1 * (k % 2))
        p.dot(x, 26, 20, "mud", 0.8)
    # The three towers.
    for x, h in ((15, 33), (32, 40), (49, 33)):
        w = 10
        for z in range(h):
            t = z / h
            shrink = 0 if t < 0.55 else (t - 0.55) * 7.5
            a, b = x + shrink, x + w - shrink
            for i in range(int(round(a)), int(round(b))):
                u = (i + 0.5 - x - w / 2) / (w / 2)
                l = 0.62 - 0.26 * u
                name = "mud"
                if z % 5 == 3 and z > 4 and (i - x) % 3 == 1:
                    name, l = "wood", 0.2
                elif (i - x) % 5 == 4:
                    l -= 0.14
                if z < 9 and abs(i - x - w // 2 + 0.5) < 2 and z < 8 - abs(i - x - w // 2 + 0.5):
                    name, l = "ink", 0.26
                p.dot(i, 29, 4 + z, name, l)
                p.cast(i, 28, 4 + z)
            if z % 5 == 3 and z > 4:
                p.dot(int(round(a)) - 1, 29, 4 + z, "wood", 0.5)
                p.dot(int(round(b)), 29, 4 + z, "wood", 0.3)
        for k in range(4):
            p.dot(x + 4.5 + 0.5, 29, 4 + h + k, "mud", 0.8 - 0.15 * (k % 2))
        p.dot(x + 5, 29, 8 + h, "snow", 0.8)
        p.dot(x + 5, 29, 9 + h, "snow", 0.95)
    # The stair and the gate.
    for i in range(4):
        p.box(33, 29 + i, 1, 8, 1, 3 - i if i < 3 else 1, "mud", "mud", light=0.84 if i % 2 else 0.6)
    # The market.
    stalls = ((9, 38, "red"), (18, 41, "gold"), (28, 38, "sky"), (45, 38, "gold"), (54, 41, "main"), (62, 36, "purple"), (37, 45, "red"), (47, 46, "jade"), (23, 47, "main"))
    for x, y, c in stalls:
        for i in range(7):
            for j in range(3):
                p.dot(x + i - 3, y + j - 2, 5, c if i % 2 else "marble", 0.8 - 0.12 * j)
            p.dot(x + i - 3, y + 1, 4, c if i % 2 else "marble", 0.4)
        for i in (-3, 3):
            for k in range(1, 4):
                p.dot(x + i, y + 1, k, "wood", 0.4)
        for i in range(-2, 3):
            p.dot(x + i, y + 1, 1, ("clay", "leaf", "gold", "red", "clay")[i + 2], 0.66)
            p.cast(x + i, y, 4)
    crowd(p, ((14, 44, 1, "sky"), (24, 43, 1, "red"), (33, 41, 1, "gold"), (40, 40, 1, "purple"), (50, 42, 1, "marble"), (59, 39, 1, "jade"), (31, 47, 1, "main"), (42, 48, 1, "gold"), (67, 33, 1, "marble"), (6, 33, 1, "red"), (52, 36, 1, "sky"), (20, 36, 1, "gold")), f)
    date_palm(p, 4, 22, 11, 1)
    date_palm(p, 70, 24, 10, -1)
    p.flag(61, 17, 19, 10, f, size=6)
    settle(p, ("sand",))
    return p


def taj(f=0):
    """The white tomb at the end of its long pool, red gates on either side,
    cypresses doubled in the water."""
    p = Plot(74, 74, 50)
    cx = 37
    p.solid((p.x >= 3) & (p.x < 71) & (p.y >= 4) & (p.y < 74), 1, 0, "grass", "clay", light=0.5, shadow=False)
    paths = (np.abs(p.x + 0.5 - cx) < 9) | (np.abs(p.y - 52) < 2) | ((p.x % 16 == 5) & (p.y > 34)) | (p.y < 36) | (p.y > 71)
    p.solid(paths & (p.x >= 3) & (p.x < 71) & (p.y >= 4) & (p.y < 74), 1, 1, "clay", "clay", light=0.66 + 0.06 * ((p.x + p.y) % 2), shadow=False)
    p.solid((np.abs(p.x + 0.5 - cx) < 5.6) & (p.y >= 36) & (p.y < 72), 2, 1, "marble", "marble", light=0.8, shadow=False)
    pool(p, (np.abs(p.x + 0.5 - cx) < 4) & (p.y >= 37) & (p.y < 71), f, 1, 5, 0.03)
    # The dome upside down in the water.
    for k in range(10):
        w = (3, 3, 3, 3, 2, 2, 2, 1, 1, 0)[k]
        for i in range(-w, w + 1):
            if (k + f) % 4 != 3:
                p.dot(cx + i - 0.5, 41 + k, 1, "marble", 0.42 - 0.02 * k)
    p.box(cx - 8, 51, 1, 16, 3, 1, "marble", "marble", light=0.84, shadow=False)
    # The mosque and its answer, in red stone.
    for x in (4, 59):
        p.box(x, 14, 1, 11, 13, 9, "clay", "red", light=0.6, front=lambda i, z, x=x: ("marble", 0.62) if z == 9 or i in (x + 3, x + 7) and z < 8 else ("ink", 0.28) if x + 3 < i < x + 7 and z < 7 else ("ink", 0.3) if i in (x + 1, x + 9) and z in (3, 4, 5) else None)
        for dx, r in ((2, 1.8), (8.5, 1.8), (5.5, 2.8)):
            p.dome(x + dx, 20, 10, r, "marble", flat=1.2)
            p.dot(x + dx - 0.5, 20, 11 + int(r * 1.3), "gold", 0.8)
    # The terrace.
    p.box(16, 6, 1, 42, 27, 4, "marble", "marble", light=0.7, front=lambda i, z: ("stone", 0.36) if i % 3 == 0 and z in (2, 3) else None)

    def minaret(x, y):
        p.round(x, y, 5, 1.9, 22, "marble", "marble", light=0.86, front=lambda i, z: ("stone", 0.3) if z in (11, 18) else None)
        for z in (12, 19, 27):
            p.round(x, y, z, 2.6, 1, "marble", "marble", light=0.86)
        p.dome(x, y, 28, 2.0, "marble", flat=1.3)
        p.dot(x - 0.5, y, 31, "gold", 0.9)

    minaret(19, 9)
    minaret(55, 9)

    def front(i, z):
        a = abs(i + 0.5 - cx)
        z -= 5
        if a < 5.5:
            if a > 4.4 or z > 14:
                return "marble", 0.62
            if a < 3.4 and z < 11 - max(0, a - 1.2) * 1.5:
                return ("ink", 0.36) if a < 1.4 and z < 6 else ("sky", 0.16) if z > 6 else ("ink", 0.44)
            return ("jade", 0.7) if (i + z) % 5 == 0 else ("marble", 0.5)
        for base in (0, 7):
            if 6.6 < a < 9.4 and z - base < 5.4 - abs(a - 8) and z >= base + 1:
                return "ink", 0.42
        return ("jade", 0.76) if z == 6 and i % 3 == 0 else None

    p.box(cx - 11, 9, 5, 22, 18, 14, "marble", "marble", light=0.76, front=front)
    p.box(cx - 6, 25, 5, 12, 3, 17, "marble", "marble", light=0.86, front=front)
    for x in (cx - 11, cx - 6, cx + 5, cx + 10):
        p.mast(x, 27, 18 if abs(x - cx + 0.5) > 7 else 21, 3, "marble", "gold")
    for x, y in ((cx - 7.5, 13), (cx + 7.5, 13), (cx - 7.5, 21), (cx + 7.5, 21)):
        p.round(x, y, 19, 2.3, 3, "marble", "marble", light=0.8, front=lambda i, z: ("ink", 0.36) if i % 2 and z < 21 else None)
        p.dome(x, y, 22, 2.6, "marble", flat=1.15)
        p.dot(x - 0.5, y, 26, "gold", 0.8)
    p.round(cx, 17, 19, 5.4, 5, "marble", "marble", light=0.84, front=lambda i, z: ("jade", 0.66) if z == 22 and i % 2 else None)
    # The great bulb: it swells before it closes.
    for k in range(0, 34):
        z = k * 0.5
        v = z / 17
        w = 6.3 * (math.sin(math.pi * (0.32 + 0.5 * v)) if v < 0.5 else math.cos((v - 0.5) * math.pi) ** 0.62) if v < 1 else 0
        w = max(w, 0.5)
        for i in range(-int(round(w)), int(round(w))):
            u = (i + 0.5) / w
            p.dot(cx + i, 18, 24 + z, "marble", 0.86 - 0.36 * max(0, u + 0.25) ** 1.4 - 0.1 * (u < -0.8))
            p.cast(cx + i, 17, 24 + z)
    for k in range(5):
        p.dot(cx, 18, 41 + k, "gold", 0.9 if k % 2 else 0.66)
        p.dot(cx - 1, 18, 41 + k, "gold", 0.7 if k in (0, 2) else 0) if k in (0, 2) else None
    minaret(19, 31)
    minaret(55, 31)
    for i in range(4):
        for s in (-1, 1):
            p.cone(cx + s * 7.5 + 0.0, 40 + i * 9, 1, 1.7, 8, "leaf2")
    for x, y in ((8, 40), (8, 62), (15, 45), (15, 66), (59, 45), (59, 66), (66, 40), (66, 62), (23, 60), (51, 60)):
        p.tree(x, y, 2.6, "leaf" if (x + y) % 2 else "leaf2", 2)
    for x, y, c in ((11, 57, "red"), (12, 58, "bloom"), (62, 57, "gold"), (63, 58, "red"), (24, 44, "gold"), (49, 44, "red"), (10, 48, "gold"), (64, 48, "red")):
        p.dot(x, y, 2, c, 0.7)
        p.dot(x + 2, y, 2, c, 0.6)
    crowd(p, ((30, 47, 1, "red"), (43, 57, 1, "gold"), (29, 66, 1, "purple"), (44, 68, 1, "sky"), (37, 35, 1, "red")), f)
    p.flag(47, 34, 1, 9, f, size=5)
    settle(p, ("grass", "clay"))
    return p


# --------------------------------------------------------------- Asia, Pacific


def hills(p, height, colour, *, base=1):
    """Ground that rises by `height`, lit by its own slopes; `colour(i, j)`."""
    p.solid(height > 0.4, base + height, base, colour, "rock")


def wall_of_china(f=0):
    """It climbs from tower to tower over green ridges and goes on past the
    last of them; beacons burn on the heights."""
    p = Plot(96, 56, 52)
    d = ((p.x - 48) / 48.0) ** 2 + ((p.y - 30) / 26.0) ** 2
    d = d + 0.05 * np.sin(p.x * 0.33) + 0.05 * np.cos(p.y * 0.5 + p.x * 0.2)
    rise = np.zeros_like(p.x, float)
    for x, y, r, h in ((14, 26, 17, 11), (36, 17, 17, 17), (60, 25, 17, 12), (82, 15, 16, 20), (26, 42, 15, 7), (50, 40, 16, 6), (74, 40, 16, 8)):
        away = np.hypot(p.x - x, (p.y - y) * 1.2) / r
        rise = np.maximum(rise, h * np.clip(1.05 - away**1.4, 0, 1))
    rise *= np.clip((1 - d) * 3.2, 0, 1)

    def green(i, j):
        # Woods in clumps, not a dot here and there.
        n = math.sin(i * 0.42 + j * 0.2) + math.sin(j * 0.55 - i * 0.17) + 0.4 * math.sin(i * 1.7 + j * 2.1)
        return "leaf2" if n > 0.5 else "leaf" if n > -0.9 else "grass"

    p.solid(d < 1, 1 + np.round(rise), 0, green, "rock")
    # The way it goes: knots in plot pixels.
    knots = ((1, 38), (8, 33), (14, 25), (22, 30), (29, 27), (36, 16), (44, 22), (47, 32), (54, 36), (60, 25), (68, 30), (74, 24), (82, 14), (89, 20), (95, 19))
    line = []
    for (x0, y0), (x1, y1) in zip(knots, knots[1:]):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2)
        line += [(x0 + (x1 - x0) * t / n, y0 + (y1 - y0) * t / n) for t in range(n)]

    def ground(x, y):
        i, j = int(np.clip(round(x), 0, p.w - 1)), int(np.clip(round(y), 0, p.d - 1))
        return 1 + float(rise[j, i])

    # Smooth its climb, or it would break at each bump.
    zs = [ground(x, y) for x, y in line]
    zs = [sum(zs[max(0, i - 4) : i + 5]) / len(zs[max(0, i - 4) : i + 5]) for i in range(len(zs))]
    order = sorted(range(len(line)), key=lambda i: line[i][1])
    for i in order:
        x, y = line[i]
        z = zs[i]
        for k in range(-3, 5):
            p.dot(x, y + 2, z + k, "stone" if (k + int(x)) % 4 else "sand", 0.3 if k < 0 else 0.5)
            p.cast(x, y + 1, z + k)
        for w in range(-1, 2):
            p.dot(x, y + w, z + 4, "marble", 0.8 if int(x) % 3 else 0.66)
        crenel = int(x) % 2 == 0
        p.dot(x, y + 2, z + 5 + crenel, "stone", 0.86 if crenel else 0.6)
        p.dot(x, y + 2, z + 5, "stone", 0.7)
        if crenel:
            p.dot(x, y - 2, z + 6, "stone", 0.8)
        p.dot(x, y - 2, z + 5, "stone", 0.7)
    for n, (x, y) in enumerate(((82, 14), (36, 16), (60, 25), (14, 25))):
        z = int(ground(x, y)) + 1
        for k in range(10):
            for i in range(-3, 4):
                hole = k in (6, 7) and i % 2 == 0
                arch = k in (1, 2, 3) and i == 0
                p.dot(x + i, y + 4, z + k, "ink" if hole or arch else "stone", 0.3 if hole or arch else (0.66 if i < 2 else 0.4) - 0.08 * (k % 3 == 0))
                p.cast(x + i, y + 3, z + k)
        for j in range(-2, 5):
            for i in range(-3, 4):
                edge = i in (-3, 3) or j in (-2, 4)
                up = edge and (i + j) % 2 == 0
                p.dot(x + i, y + j, z + 10 + up, "stone" if edge else "marble", 0.9 if edge else 0.6)
        if n % 2 == 0:
            # A guard room, its roof with turned-up corners.
            for i in (-2, 0, 2):
                for k in range(11, 14):
                    p.dot(x + i, y + 1, z + k, "red", 0.6)
                    p.dot(x + i + 1, y + 1, z + k, "ink", 0.4)
            for k in range(4):
                for i in range(-4 + k, 5 - k):
                    p.dot(x + i, y + 1, z + 14 + k, "roof2" if k < 3 else "gold", 0.8 - 0.05 * (i + 4))
            for i in (-5, 5):
                p.dot(x + i, y + 1, z + 15, "roof2", 0.7)
        else:
            for k in range(6):
                w = (1, 2, 1, 1, 0, 0)[k]
                for i in range(-w, w + 1):
                    p.dot(x + i + (k > 2) * (f % 2), y + 1, z + 11 + k, "fire", 0.95 if (i + k + f) % 2 else 0.66)
    for x, y in ((30, 44), (36, 48), (46, 50), (66, 48), (60, 44), (84, 40), (22, 47), (12, 40), (74, 46)):
        p.fir(x, y, 8, 2.6, "leaf2")
    for x, y in ((41, 45), (52, 47), (71, 50), (27, 50), (18, 41)):
        p.tree(x, y, 2.6, "bloom" if x % 2 else "leaf", 2)
    p.flag(54, 36, int(ground(54, 36)) + 5, 10, f, size=7)
    return p


def fuji(f=0):
    """The mountain under its snow, the red pagoda on its spur, the gate in
    the lake, cherry trees in flower."""
    p = Plot(98, 62, 58)
    d = ((p.x - 49) / 49.0) ** 2 + ((p.y - 32) / 30.0) ** 2
    land = d + 0.035 * np.sin(p.x * 0.4) + 0.03 * np.cos(p.x * 0.21 + p.y * 0.6) < 0.97
    p.solid(land, 1, 0, "grass", "soil", light=0.5 + 0.06 * ((p.x * 3 + p.y * 7) % 9 == 0), shadow=False)
    lake = ((p.x - 60) / 25.0) ** 2 + ((p.y - 50) / 8.5) ** 2 + 0.08 * np.sin(p.x * 0.5) <= 1
    p.solid(((p.x - 60) / 27.0) ** 2 + ((p.y - 50) / 10.0) ** 2 + 0.08 * np.sin(p.x * 0.5) <= 1, 1, 1, "sand", "sand", light=0.6, shadow=False)
    pool(p, lake & land, f, 1, 4)
    cx, cy, h, r = 47.0, 24.0, 46.0, 41.0
    # Its two long slopes, drawn level by level: the snow runs down in tongues.
    for z in np.arange(0, h, 0.5):
        v = z / h
        w = 4.6 + (r - 4.6) * (1 - v) ** 1.75
        for x in np.arange(-int(w), int(w) + 1):
            u = x / w
            y = cy + 14 * (1 - v) ** 1.5 * math.sqrt(max(0, 1 - u * u))
            ridge = math.sin(x * 0.55 + math.sin(z * 0.11) * 2.2 + 3) + 0.5 * math.sin(x * 1.3 + z * 0.12)
            line = 0.6 + 0.085 * ridge
            snow = v > line
            lit = 0.64 - 0.34 * (u + 0.1) + 0.09 * (ridge > 0.6) - 0.08 * (ridge < -0.7)
            if snow:
                name, lit = "snow", min(0.95, lit + 0.16)
            elif v > 0.24 + 0.05 * ridge:
                name = "navy" if (int(x) + int(z) * 3) % 5 else "roof2"
                lit = lit * 0.9 + 0.1
            else:
                name = "leaf2" if (int(x) * 7 + int(z) * 5) % 4 else "leaf"
            p.dot(cx + x, y, 1 + z, name, lit)
            p.cast(cx + x, cy + 3, z * 0.6)
    # The crater's lip.
    for x in range(-4, 5):
        p.dot(cx + x, cy, h + 1 - (abs(x) < 3), "snow", 0.95 if abs(x) > 2 else 0.4)
    # A band of mist.
    for x in range(-30, 31):
        m = math.sin(x * 0.23 + f * 0.8) + math.sin(x * 0.6)
        if m > 0.45:
            p.dot(cx + x, cy + 13, 25 + round(m), "snow", 0.9)
            p.dot(cx + x + 1, cy + 13, 24 + round(m), "snow", 0.76)
    # The spur and its pagoda.
    spur = np.clip(11 * (1.05 - np.hypot((p.x - 14) / 14.0, (p.y - 38) / 11.0) ** 2), 0, 8) * land
    p.solid(spur > 0.5, 1 + np.round(spur), 1, lambda i, j: "leaf2" if (i * 5 + j * 3) % 4 == 0 else "leaf", "rock")
    x, y, z = 15, 40, 8
    for n in range(5):
        w = 7 - n
        for k in range(4):
            for i in range(-w + 2, w - 1):
                hole = i % 2 == 0 and k in (1, 2)
                p.dot(x + i, y, z + k, "marble" if hole else "red", 0.6 if hole else 0.62 - 0.05 * i / 2)
                p.cast(x + i, y, z + k)
        z += 4
        for k in range(3):
            for i in range(-w + k, w - k + 1):
                p.dot(x + i, y + 1 - k, z + k * 0.6, "roof2" if k else "gold" if i % 3 == 0 else "roof2", 0.8 - 0.045 * (i + w) if k else 0.4)
        p.dot(x - w - 1, y + 1, z + 1, "roof2", 0.8)
        p.dot(x + w + 1, y + 1, z + 1, "roof2", 0.5)
        z += 2
    for k in range(6):
        p.dot(x, y, z + k, "gold", 0.9 if k % 2 else 0.6)
    # The gate that stands in the water, and its reflection.
    gx, gy = 62, 52
    for k in range(11):
        for i in (-5, -4, 4, 5):
            p.dot(gx + i, gy, 1 + k, "red", 0.7 if i in (-5, 4) else 0.46)
    for i in range(-7, 8):
        p.dot(gx + i, gy, 9, "red", 0.5)
        p.dot(gx + i * 1.14, gy, 12 + (abs(i) > 5), "ink", 0.7)
        p.dot(gx + i, gy, 11, "red", 0.8)
    for k in range(5):
        for i in (-5, -4, 4, 5):
            if (k + f) % 3:
                p.dot(gx + i, gy + 2 + k, 1, "red", 0.4)
    # A boat with a square sail.
    for i in range(-3, 4):
        p.dot(80 + i, 49, 1 + (abs(i) > 2), "wood", 0.5)
    for k in range(5):
        for i in range(-2, 2):
            p.dot(80 + i, 49, 3 + k, "main" if k in (1, 3) else "marble", 0.74 - 0.05 * i)
    # Cherry trees, all in flower; petals on the water.
    for bx, by, br in ((27, 44, 3.4), (32, 49, 3.0), (24, 51, 3.2), (37, 41, 2.8), (6, 44, 3.0), (30, 56, 3.2), (43, 58, 2.8), (72, 40, 3.0), (80, 38, 3.2), (88, 43, 3.0), (54, 41, 2.6)):
        p.tree(bx, by, br, "bloom", 3)
        p.dot(bx - 1, by - 1, 6, "snow", 0.8)
    for k in range(9):
        p.dot(44 + (k * 11 + f * 2) % 34, 45 + (k * 5) % 10, 1, "bloom", 0.8)
    p.flag(24, 40, 6, 11, f, size=6)
    crowd(p, ((20, 53, 1, "red"), (35, 53, 1, "navy"), (40, 47, 1, "purple")), f)
    settle(p, ("grass", "sand"))
    return p


def sydney(f=0):
    """White shells on a pink point of rock, the harbour all round, a ferry
    and sails going by."""
    p = Plot(86, 58, 44)
    # The point, its steps and its quay.
    point = (p.x >= 12) & (p.x < 72) & (p.y >= 14) & (p.y < 46) & (p.x + p.y > 34) & (p.x - p.y < 50)
    surf(p, point, f)
    p.solid(point, 4, 0, "clay", "stone", light=0.8, front=lambda i, z: ("ink", 0.36) if z == 2 and i % 3 == 0 else None)
    p.solid(point & (p.y > 37) & (p.y < 45) & (p.x > 18) & (p.x < 66), 4, 4, "marble", "marble", light=0.62 + 0.14 * (p.y % 2), shadow=False)

    def shell(x, y, w, h, lean):
        """A sail of white tiles: a round back, a tip that leans over a glass
        mouth. `x` is its heel."""
        for z in np.arange(0, h, 0.5):
            v = z / h
            back = w * v**2.3
            lip = w * (0.66 + 0.44 * v**1.7)
            deep = 1.2 + 3.0 * (1 - v) * (w / 12)
            for i in range(int(round(back)), int(round(lip)) + 1):
                px = x + lean * i
                inside = i > lip - deep and v < 0.86
                if inside and i < lip - 0.5:
                    p.dot(px, y, 5 + z, "glass", 0.5 if (i + int(z)) % 3 == 0 else 0.2)
                else:
                    u = (i - back) / max(lip - back, 1)
                    rib = (i * 2 - int(z * 0.6 * lean * lean)) % 5 == 0
                    l = (0.95 if lean > 0 else 0.74) - 0.24 * u - 0.12 * rib
                    p.dot(px, y, 5 + z, "snow", l)
                p.cast(px, y - 4, 5 + z * 0.6)

    # Two halls, each three shells one over another and one that looks back.
    for x0, y, s in ((25, 27, 1.0), (20, 37, 0.94)):
        shell(x0 + 1, y - 2, 11 * s, 15 * s, -1)
        shell(x0 + 27 * s, y - 2, 13 * s, 15 * s, 1)
        shell(x0 + 13 * s, y - 1, 17 * s, 22 * s, 1)
        shell(x0, y, 19 * s, 29 * s, 1)
    # The little one, a restaurant.
    shell(61, 42, 7, 9, 1)
    shell(61, 42, 4, 6, -1)
    # The harbour: a green and cream ferry, two sails, the wake.
    for i in range(-6, 7):
        z = abs(i) > 5
        p.dot(20 + i, 52, 0, "snow", 0.9 if (i + f) % 3 else 0.6)
        p.dot(20 + i, 51, 1 + z, "jade", 0.4)
        p.dot(20 + i, 51, 2 + z, "jade", 0.6)
        if abs(i) < 5:
            p.dot(20 + i, 51, 3, "gold", 0.8)
            p.dot(20 + i, 51, 4, "ink" if i % 2 else "marble", 0.5)
            p.dot(20 + i, 51, 5, "marble", 0.86)
    p.dot(20, 51, 6, "red", 0.7)
    p.dot(20, 51, 7, "red", 0.7)
    for x, y, c in ((76, 26, "main"), (66, 52, "snow"), (8, 27, "main")):
        for i in range(-2, 3):
            p.dot(x + i, y, 1, "wood", 0.5)
        for k in range(8):
            for i in range(0, max(1, 4 - k // 2)):
                p.dot(x + i - 1, y, 2 + k, c, 0.84 - 0.12 * i)
    for x, y in ((67, 22), (69, 26), (15, 30), (14, 34)):
        p.tree(x, y, 2.4, "leaf2", 4)
    crowd(p, ((40, 44, 4, "red"), (48, 43, 4, "navy"), (55, 44, 4, "gold"), (32, 44, 4, "purple"), (26, 43, 4, "navy")), f)
    p.flag(69, 33, 4, 12, f, size=7)
    settle(p, ("clay", "marble", "deep"))
    return p


# --------------------------------------------------------------- the Americas


def liberty(f=0):
    """Green copper on a star of stone, in the bay; the torch never goes
    out."""
    p = Plot(62, 50, 78)
    isle = ((p.x - 31) / 25.0) ** 2 + ((p.y - 26) / 17.0) ** 2 < 1
    surf(p, isle, f)
    p.solid(isle, 2, 0, "grass", "stone", light=0.54, shadow=False)
    r, a = polar(p, 31, 26)
    r2 = np.hypot((p.x + 0.5 - 31) / 1.35, p.y + 0.5 - 26)
    star = r2 < 11.5 + 2.6 * np.abs(((a / math.pi * 5.5) % 1) * 2 - 1)
    p.solid(star, 6, 2, "stone", "sand", light=0.66, front=lambda i, z: ("sand", 0.3) if z == 4 and i % 3 == 0 else None)
    p.solid(r2 < 9, 6, 6, "grass", "grass", light=0.56, shadow=False)
    p.box(23, 21, 6, 17, 11, 4, "stone", "stone", light=0.78, front=lambda i, z: ("ink", 0.36) if i % 4 == 2 and z in (7, 8) else None)
    p.box(25, 22, 10, 13, 9, 13, "stone", "stone", light=0.82, front=lambda i, z: ("ink", 0.3) if 29 <= i <= 33 and 13 <= z <= 18 and i % 2 else ("sand", 0.64) if z in (11, 20) else None)
    p.box(24, 21, 23, 15, 11, 1, "marble", "marble", light=0.86)
    # The statue, fold by fold, from her feet to the crown.
    x0, y0, z0 = 31, 28, 24
    for z in np.arange(0, 25, 0.5):
        w = 5.4 - 0.05 * z if z < 14 else 4.7 - (z - 14) * 0.16
        for i in np.arange(-round(w), round(w) + 1):
            u = i / w
            fold = math.sin(i * 1.5 + z * 0.16 * (1 if i < 0 else 0.4))
            drape = z > 9 and abs((i + 3) - (z - 9) * 0.62) < 1.0
            l = 0.62 - 0.26 * u + 0.12 * (fold > 0.45) - 0.16 * (fold < -0.5) - 0.16 * drape
            p.dot(x0 + i, y0, z0 + z, "copper", l)
            p.cast(x0 + i, y0, z0 + z)
    # Her head under the crown.
    for k in range(6):
        w = (1.6, 2.2, 2.4, 2.4, 2.2, 1.6)[k]
        for i in np.arange(-round(w), round(w) + 1):
            p.dot(x0 + i, y0 + 1, z0 + 25 + k, "copper", 0.72 - 0.12 * i / w * 2)
    p.dot(x0 - 1, y0 + 1, z0 + 28, "copper", 0.2)
    p.dot(x0 + 1, y0 + 1, z0 + 28, "copper", 0.2)
    p.dot(x0, y0 + 1, z0 + 26, "copper", 0.3)
    for i in range(-3, 4):
        p.dot(x0 + i, y0 + 1, z0 + 31, "copper", 0.8)
    for i in range(-3, 4):
        for k in range(1, 4):
            p.dot(x0 + i * (1 + 0.36 * k), y0 + 1, z0 + 31 + k * (1.15 - abs(i) * 0.22), "copper", 0.86 - 0.05 * i)
    # The arm that holds the torch, up on the left.
    for k in range(19):
        x = x0 - 4.2 - k * 0.12
        for i in range(3 if k < 9 else 2):
            p.dot(x + i, y0, z0 + 19 + k, "copper", (0.8, 0.6, 0.4)[i])
    tx, tz = x0 - 7, z0 + 38
    for i in range(-2, 4):
        p.dot(tx + i, y0, tz, "copper", 0.76)
    for i in range(-1, 3):
        p.dot(tx + i, y0, tz + 1, "gold", 0.7)
    for k, (i, c) in enumerate(((0, 0.95), (1, 0.8), (-1, 0.6), (2, 0.6), (0, 0.8), (1, 0.95), (0, 0.9), (1, 0.7), (0, 0.8))):
        up = (0, 0, 0, 0, 1, 1, 2, 2, 3)[k]
        p.dot(tx + i + (up > 1) * (f % 2), y0, tz + 2 + up, "gold" if (k + f) % 3 else "fire", c)
    if f % 2:
        p.dot(tx, y0, tz + 6, "fire", 0.9)
    # The tablet, in the other arm.
    for k in range(8):
        for i in range(4):
            p.dot(x0 + 3 + i + k * 0.2, y0 + 1, z0 + 12 + k, "copper", 0.84 if i == 0 else 0.6 if k % 3 else 0.4)
    # Trees, the pier, the boat full of visitors.
    for x, y in ((11, 24), (14, 31), (18, 36), (45, 34), (50, 29), (52, 23), (40, 39), (24, 40)):
        p.tree(x, y, 2.4, "leaf" if x % 2 else "leaf2", 3)
    p.box(8, 28, 0, 5, 2, 2, "wood", "wood", light=0.7)
    for i in range(-7, 8):
        z = (abs(i) > 5) + (abs(i) > 6)
        p.dot(42 + i, 46, 0, "snow", 0.9 if (i + f) % 3 else 0.6)
        p.dot(42 + i, 45, 1 + z, "snow", 0.5)
        p.dot(42 + i, 45, 2 + z, "main", 0.6)
        if abs(i) < 6:
            p.dot(42 + i, 45, 3, "snow", 0.8)
            p.dot(42 + i, 45, 4, "ink" if i % 2 else "snow", 0.5)
            p.dot(42 + i, 45, 5, "snow", 0.9)
            if i % 2 == 0:
                p.dot(42 + i, 45, 6, ("red", "gold", "sky")[(i // 2) % 3], 0.7)
    p.flag(44, 22, 6, 14, f, size=7)
    settle(p, ("grass", "stone", "deep"))
    return p


def chichen(f=0):
    """The Castle of Kukulkan: nine terraces, four stairs, the feathered
    serpent down the side of one; the jungle comes up to the lawn."""
    p = Plot(82, 60, 54)
    d = ((p.x - 41) / 41.0) ** 2 + ((p.y - 31) / 29.0) ** 2
    d = d + 0.05 * np.sin(p.x * 0.45) + 0.04 * np.cos(p.y * 0.6 + p.x * 0.2)
    p.solid(d < 1, 1, 0, "grass", "soil", light=0.52 + 0.07 * ((p.x * 5 + p.y * 3) % 8 == 0), shadow=False)
    p.solid((np.abs(p.x - 41) < 4) & (p.y > 40) & (d < 0.98), 1, 1, "sand", "sand", light=0.66, shadow=False)
    for x, y, r in ((8, 26, 4), (14, 16, 4.6), (24, 9, 4.2), (36, 5, 4), (50, 6, 4.2), (62, 11, 4.6), (70, 18, 4.4), (75, 28, 4.2), (6, 36, 3.6)):
        p.tree(x, y, r, "leaf2" if x % 2 else "leaf", 3)
    # Nine terraces, the west side in the sun, the east one in the shade.
    cx, w0, up = 41, 25.0, 3.4
    for n in range(9):
        w, z0 = w0 - n * 2.1, 1 + round(n * up)
        z1 = 1 + round((n + 1) * up)
        y0, y1 = 24 + n * 0.2, 45 - n * 2.1
        mask = (np.abs(p.x + 0.5 - cx) < w) & (p.y >= y0) & (p.y < y1)
        lit = np.where(p.x + 0.5 < cx - w + 2.2, 0.92, np.where(p.x + 0.5 > cx + w - 2.2, 0.32, 0.8))

        def panel(i, z, z1=z1, w=w):
            if z >= z1 - 1:
                return "stone", 0.7 if i < cx + w - 3 else 0.4
            dark = 0.1 * (i > cx + 8)
            return ("stone", 0.3 - dark) if (i + 1) % 4 == 0 else ("sand", 0.44 - dark)

        p.solid(mask, z1, z0, "stone", "stone", light=lit, front=panel)
    # The great stair with its two ramps.
    for k in range(62):
        z = k * 0.5
        y = 46 - k * 0.5 * 0.62
        for i in range(-5, 6):
            ramp = abs(i) >= 4
            step = int(z) % 2 == 0
            p.dot(cx + i - 1, y, 1 + z, "marble" if ramp else "stone", (0.86 if i < 0 else 0.56) if ramp else 0.72 if step else 0.3)
    # The serpent of light on the left ramp, its head on the ground.
    for k in range(62):
        z = k * 0.5
        y = 46 - k * 0.5 * 0.62
        if (k // 3 + f) % 4:
            p.dot(cx - 6, y, 1 + z, "jade", 0.76 if k % 2 else 0.5)
    for s in (-1, 1):
        for i in range(3):
            for k in range(3):
                p.dot(cx - 1 + s * (5 + i * 0.6), 47 + i, 1 + k, "jade" if s < 0 else "stone", 0.7 - 0.12 * k)
        p.dot(cx - 1 + s * 5.6, 49, 3, "gold", 0.8)
        p.dot(cx - 1 + s * 5.6, 50, 1, "red", 0.7)
    # The temple at the top.
    p.box(33, 21, 31, 16, 6, 7, "stone", "stone", light=0.84, front=lambda i, z: ("ink", 0.2) if z < 36 and i in (36, 37, 39, 40, 41, 42, 44, 45) else ("red", 0.6) if z == 36 else None)
    for i in range(33, 49, 2):
        p.dot(i, 21, 39, "marble", 0.8)
        p.dot(i, 27, 39, "marble", 0.86)
    p.dot(38, 27, 32, "fire", 0.9 if f % 2 else 0.6)
    p.dot(43, 27, 32, "fire", 0.6 if f % 2 else 0.9)
    p.flag(46, 23, 38, 8, f, size=7)
    # The hall of a thousand columns, on the right.
    for i in range(4):
        for j in range(4):
            p.box(66 + i * 3, 34 + j * 4, 1, 1, 1, 4 if (i + j) % 3 else 2, "marble", "stone", light=0.8)
    # The jungle in front, a toucan of flowers, visitors.
    for x, y, r in ((9, 45, 4), (17, 50, 3.8), (26, 54, 3.4), (56, 54, 3.4), (65, 52, 3.8), (73, 46, 3.4)):
        p.tree(x, y, r, "leaf" if x % 2 else "leaf2", 3)
        p.dot(x - 1, y - 1, 6, "bloom", 0.7)
    for x, y, h, lean in ((13, 38, 9, -1), (69, 41, 9, 1)):
        date_palm(p, x, y, h, lean)
    crowd(p, ((36, 52, 1, "red"), (44, 53, 1, "gold"), (48, 50, 1, "sky"), (31, 49, 1, "marble"), (60, 47, 1, "purple")), f)
    settle(p, ("grass", "sand"))
    return p


def christ(f=0):
    """Arms open over the bay from the top of the Corcovado; the little red
    train climbs the forest, the clouds pass below."""
    p = Plot(82, 58, 84)
    d = ((p.x - 41) / 41.0) ** 2 + ((p.y - 34) / 24.0) ** 2 + 0.05 * np.sin(p.x * 0.4) + 0.03 * np.cos(p.y * 0.7)
    p.solid(d < 1, 1, 0, "leaf", "rock", light=0.5 + 0.09 * ((p.x * 3 + p.y * 5) % 7 < 2), shadow=False)
    beach = (d < 1) & (p.y > 46) & (p.x > 34)
    p.solid(beach, 1, 1, "sand", "sand", light=0.7, shadow=False)
    pool(p, (d < 1) & (p.y > 50 - (p.x - 34) * 0.04) & (p.x > 38), f, 1, 8)
    # Smaller hills, then the peak, bare on its steep side.
    def hump(x, y, r, h, seed):
        for z in np.arange(0, h, 0.5):
            v = z / h
            w = r * math.sqrt(max(0, 1 - v ** 1.8))
            for i in np.arange(-int(round(w)), int(round(w)) + 1):
                u = i / max(w, 0.8)
                yy = y + r * 0.34 * math.sqrt(max(0, 1 - u * u)) * (1 - v)
                n = math.sin(i * 0.8 + z * 0.35 + seed) + math.sin(i * 0.31 - z * 0.5 + seed * 2)
                bare = u > 0.1 and n > 0.1 and v > 0.2
                l = 0.68 - 0.34 * u + 0.1 * (n > 1) - 0.1 * (n < -1)
                p.dot(x + i, yy, 1 + z, "rock" if bare else "leaf2" if n < 0.2 else "leaf", l)
                p.cast(x + i, y, z * 0.5)

    hump(66, 32, 11, 17, 2)
    hump(14, 32, 12, 13, 5)
    hump(41, 30, 23, 40, 1)
    hump(24, 40, 9, 9, 3)
    # The rails round the peak and the train on them.
    for k in range(44):
        t = k / 43
        x = 22 + 34 * t - 5 * math.sin(t * math.pi)
        z = 6 + 25 * t
        yy = 38 - 5 * t
        p.dot(x, yy, z, "wood", 0.7 if k % 2 else 0.3)
        at = (k - 17 - f) % 44
        if at < 7:
            p.dot(x, yy, z + 1, "red", 0.6)
            p.dot(x, yy, z + 2, "window" if at % 2 else "red", 0.6)
            p.dot(x, yy, z + 3, "marble", 0.8)
    # The platform and the pedestal.
    p.box(33, 27, 39, 17, 6, 2, "stone", "stone", light=0.8, front=lambda i, z: ("ink", 0.4) if i % 2 and z == 39 else None)
    p.box(38, 28, 41, 6, 4, 4, "marble", "stone", light=0.8)
    # The statue: the robe, the arms wide, the head a little bent.
    x0, y0, z0 = 41, 32, 45
    for z in range(24):
        w = 3 if z < 18 else 2.4
        for i in np.arange(-int(w), int(w) + 1):
            fold = i % 2 == 0 and z < 15
            p.dot(x0 + i, y0, z0 + z, "marble", 0.86 - 0.12 * (i + 3) * 0.7 - 0.12 * fold)
            p.cast(x0 + i, y0, z0 + z)
    for i in range(3, 15):
        for s in (-1, 1):
            drop = 4 if i < 6 else 3 if i < 11 else 2
            for k in range(drop):
                p.dot(x0 + s * i, y0, z0 + 19 - k, "marble", (0.92 if k == 0 else 0.7 if k < drop - 1 else 0.4) - (0.08 if s > 0 else 0))
    for k in range(5):
        w = (1, 1.4, 1.4, 1.4, 1)[k]
        for i in np.arange(-round(w), round(w) + 1):
            p.dot(x0 + i, y0 + 1, z0 + 22 + k, "marble", 0.9 - 0.16 * (i + 1) - 0.1 * (k < 2))
    p.dot(x0, y0 + 1, z0 + 14, "clay", 0.8)
    # Clouds under him.
    for cx, cz, w, sp in ((18, 31, 9, 1), (62, 27, 10, -1), (54, 36, 6, 1)):
        cx = cx + sp * (0, 1, 2, 1)[f % 4]
        for i in range(-w, w + 1):
            h = 2.6 * math.sqrt(max(0, 1 - (i / w) ** 2)) + (abs(i) % 5 < 3)
            for k in range(int(h)):
                p.dot(cx + i, 41, cz + k, "snow", 0.94 if k >= int(h) - 1 else 0.7)
    # The town by the bay, sails, parasols.
    for i, (x, y, h) in enumerate(((10, 44, 6), (15, 46, 8), (20, 48, 6), (25, 47, 9), (30, 49, 7), (35, 48, 8), (60, 42, 7), (66, 43, 9), (71, 41, 6))):
        c = ("marble", "sand", "clay", "sky")[i % 4]
        p.box(x, y, 1, 4, 3, h, c, c, light=0.8, front=windows(x + 1, 2, 2, 2, 1, 0.3, "ink"))
    for x, y, c in ((46, 48, "red"), (52, 48, "gold"), (58, 48, "main"), (64, 47, "sky")):
        for i in range(-1, 2):
            p.dot(x + i, y, 4, c, 0.7)
        p.dot(x, y, 5, "marble", 0.8)
        p.dot(x, y, 3, "wood", 0.5)
    for x, y in ((50, 54), (63, 52)):
        for i in range(-2, 3):
            p.dot(x + i, y, 1, "wood", 0.5)
        for k in range(6):
            for i in range(max(1, 3 - k // 2)):
                p.dot(x + i, y, 2 + k, "main", 0.8 - 0.12 * i)
    p.flag(48, 31, 41, 9, f, size=6)
    return p


WONDERS = [
    ("wonder_eiffel", eiffel, 4),
    ("wonder_colosseum", colosseum, 4),
    ("wonder_basil", basil, 4),
    ("wonder_pyramids", pyramids, 4),
    ("wonder_carthage", carthage, 4),
    ("wonder_djenne", djenne, 4),
    ("wonder_taj", taj, 4),
    ("wonder_wall", wall_of_china, 4),
    ("wonder_fuji", fuji, 4),
    ("wonder_sydney", sydney, 4),
    ("wonder_liberty", liberty, 4),
    ("wonder_chichen", chichen, 4),
    ("wonder_christ", christ, 4),
]
