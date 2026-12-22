"""What grows where on the Earth: resources/atlases/nature-world.png.

A pixel stands for 4 by 4 tiles. Red: which land it is (LANDS, by its number;
Biomes.ts says what grows in each). Green: how much of it is wood. Blue: how
much stands alone outside of the woods.

The lands are drawn by hand from the real vegetation of the world, the last
one named winning; the satellite picture then says how thick each really is,
the altitude where trees give up, and the coasts where palms and mangroves
stand.
"""

import json
import pathlib
import sys

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).parents[2]
W, H = 1030, 515
CELL = 4

# name: woods, lone plants (0..1)
LANDS = {
    "ice": (0, 0),
    "high": (0, 0.22),
    "tundra": (0.0, 0.32),
    "taiga": (0.38, 0.2),
    "larches": (0.36, 0.22),
    "north": (0.3, 0.18),
    "broadleaf": (0.2, 0.16),
    "atlantic": (0.16, 0.24),
    "alps": (0.32, 0.2),
    "mediterranean": (0.2, 0.26),
    "corkoaks": (0.42, 0.26),
    "steppe": (0.03, 0.26),
    "prairie": (0.04, 0.28),
    "appalachia": (0.32, 0.18),
    "rainforest": (0.46, 0.2),  # the cold one, Oregon to Alaska
    "sequoias": (0.38, 0.2),
    "rockies": (0.26, 0.22),
    "sonora": (0.0, 0.34),
    "mojave": (0.0, 0.3),
    "sierra": (0.22, 0.28),  # Mexico
    "amazon": (0.44, 0.2),
    "congo": (0.42, 0.2),
    "indies": (0.4, 0.22),
    "monsoon": (0.26, 0.24),
    "plain": (0.05, 0.16),  # tilled since ever
    "savanna": (0.08, 0.36),
    "woodland": (0.24, 0.32),  # miombo
    "baobabs": (0.1, 0.3),
    "sahel": (0.02, 0.3),
    "erg": (0.0, 0.34),
    "desert": (0.0, 0.1),
    "oasis": (0.5, 0.3),
    "riverside": (0.24, 0.3),
    "mangrove": (0.5, 0.3),
    "swamp": (0.4, 0.34),
    "cerrado": (0.14, 0.32),
    "caatinga": (0.03, 0.36),
    "pampas": (0.02, 0.28),
    "araucarias": (0.36, 0.24),
    "patagonia": (0.0, 0.26),
    "valdivia": (0.4, 0.22),
    "puna": (0.0, 0.24),
    "outback": (0.02, 0.26),
    "eucalypts": (0.32, 0.24),
    "zealand": (0.36, 0.24),
    "japan": (0.34, 0.22),
    "bamboo": (0.38, 0.24),
    "china": (0.24, 0.2),
    "saxaul": (0.0, 0.22),
    "fynbos": (0.04, 0.4),
    "dragons": (0.12, 0.34),
    "cedars": (0.34, 0.26),
    "palmcoast": (0.34, 0.3),
    "iceland": (0.01, 0.26),
}
NAMES = list(LANDS)
N = {n: i for i, n in enumerate(NAMES)}

lon = (np.arange(W) + 0.5) * CELL / 4120 * 362.7 - 169.6
lat = 90.3 - (np.arange(H) + 0.5) * CELL / 2060 * 175.5
LON, LAT = np.meshgrid(lon, lat)


def noise(scale, seed):
    """-1..1, smooth."""
    rng = np.random.default_rng(seed)
    gh, gw = int(H / scale) + 3, int(W / scale) + 3
    g = rng.random((gh, gw)) * 2 - 1
    y, x = np.arange(H) / scale, np.arange(W) / scale
    i, j = y.astype(int), x.astype(int)
    v, u = (y - i)[:, None], (x - j)[None, :]
    v, u = v * v * (3 - 2 * v), u * u * (3 - 2 * u)
    a, b = g[np.ix_(i, j)], g[np.ix_(i, j + 1)]
    c, d = g[np.ix_(i + 1, j)], g[np.ix_(i + 1, j + 1)]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


# No straight line between two lands.
ragged = lambda s: noise(9, s) * 0.9 + noise(3.5, s + 1) * 0.6
X, Y = LON + ragged(1), LAT + ragged(5) * 0.8


def poly(*pts):
    """Inside these corners (longitude, latitude)."""
    inside = np.zeros((H, W), bool)
    n = len(pts)
    for k in range(n):
        (x0, y0), (x1, y1) = pts[k], pts[(k + 1) % n]
        if y0 == y1:
            continue
        cross = ((Y >= y0) != (Y >= y1)) & (X < (x1 - x0) * (Y - y0) / (y1 - y0) + x0)
        inside ^= cross
    return inside


def box(x0, x1, y0, y1):
    return (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1)


def spot(x, y, rx, ry=None):
    """A small place, exactly where it is."""
    return ((LON - x) / rx) ** 2 + ((LAT - y) / (ry or rx)) ** 2 <= 1


def along(width, *pts):
    """A river or a chain of hills."""
    near = np.full((H, W), 1e9)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((LON - x0) * dx + (LAT - y0) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1)
        near = np.minimum(near, np.hypot(LON - x0 - t * dx, LAT - y0 - t * dy))
    return near <= width


NOBODY = 255


def lands():
    """[(land, where)], the later over the earlier."""
    z = []
    add = lambda name, *where: z.append((name, np.logical_or.reduce(where)))
    # ---- by latitude first
    add("tundra", box(-180, 200, 62, 90))
    add("palmcoast", box(-180, -120, -28, 26), box(140, 200, -26, 24))
    add("saxaul", box(44, 100, 26, 50))
    add("steppe", poly((44, 39), (50, 37.6), (60, 37.4), (61, 32), (54, 29), (48, 32), (44, 36)))
    # ---- North America
    na = poly((-170, 75), (-50, 75), (-50, 45), (-75, 24), (-97, 24), (-118, 30), (-130, 45), (-170, 55))
    add("prairie", na & (Y < 52) & (X < -84))
    add("taiga", poly((-165, 67), (-140, 68), (-120, 67), (-100, 60), (-92, 57), (-80, 55), (-76, 58), (-60, 56), (-52, 47), (-66, 45), (-85, 46.5), (-96, 49.5), (-108, 53.5), (-122, 55), (-135, 58), (-152, 60), (-163, 61)))
    add("tundra", poly((-170, 75), (-60, 75), (-60, 57), (-77, 59), (-80, 56), (-94, 59), (-112, 65), (-135, 69), (-162, 67), (-162, 58), (-170, 58)))
    add("appalachia", poly((-93, 48), (-80, 47), (-64, 48), (-62, 44), (-75, 39), (-80, 32), (-88, 30.5), (-95, 31), (-95, 37), (-88, 40), (-92, 44)))
    add("plain", poly((-96, 44), (-84, 41.5), (-85, 39), (-96, 38.5)))
    add("swamp", poly((-94, 31), (-88, 31), (-88, 29), (-94, 29)), along(1.0, (-91, 30), (-91, 34)), poly((-85, 31.5), (-81, 31.5), (-79.6, 27), (-83.5, 28)))
    add("mangrove", spot(-81, 25.7, 1.5, 1.2))
    add("rockies", poly((-128, 58), (-114, 55), (-108, 47), (-104, 40), (-104, 33), (-110, 33), (-113, 40), (-119, 47), (-124, 52)))
    add("mojave", poly((-120, 43), (-111, 42), (-111, 36), (-114, 34), (-118, 35), (-119.5, 39)))
    add("sonora", poly((-117, 34), (-109, 33.5), (-104, 31.5), (-101, 28), (-103, 23), (-107, 25), (-112, 27), (-116, 31)), box(-116, -110, 23, 31))
    add("rainforest", poly((-150, 61), (-134, 60), (-127, 53), (-121.5, 48), (-121.5, 42), (-125, 40), (-127, 48), (-136, 56)))
    add("sequoias", along(1.0, (-122, 41), (-120.5, 39), (-118.8, 36.5)), along(0.8, (-124, 41.5), (-122.4, 37.6)))
    add("mediterranean", along(0.9, (-121, 36.5), (-118, 34)))
    # ---- Mexico, the isthmus, the islands
    add("sierra", poly((-108, 29), (-104, 25), (-98, 22), (-96, 17), (-100, 17), (-105, 21), (-109, 27)))
    add("monsoon", poly((-97, 22), (-96, 18), (-104, 18.6), (-98, 15.5), (-85, 9), (-77, 7), (-82, 14), (-87, 21)), box(-86, -60, 9.8, 23.5))
    add("amazon", poly((-92, 18.6), (-88, 18.6), (-83, 11), (-77, 8), (-83, 8.4), (-87, 14)))
    # ---- South America
    add("cerrado", poly((-81, 12), (-60, 12), (-34, -4), (-34, -24), (-48, -28), (-58, -30), (-66, -22), (-72, 6)))
    add("savanna", poly((-73.7, 2.8), (-73.2, 6.2), (-71.4, 8), (-72.4, 10), (-61, 9.4), (-62, 6.4), (-67, 5.7), (-69, 3.8), (-72, 2.4)))  # the llanos
    add("amazon", poly((-79, 9), (-76, 7), (-72, 3), (-66, 5), (-59, 8.6), (-50, 3), (-46, -1.5), (-47, -7), (-55, -12), (-62, -13), (-67, -16), (-73, -14), (-79, -4)), poly((-79, 8), (-76, 8), (-76, 1), (-81, 1)))
    add("amazon", along(1.5, (-39.4, -13), (-40, -19), (-44, -23), (-48, -26)))
    add("caatinga", poly((-44, -3.4), (-36, -5), (-37, -10), (-42, -15), (-45, -10)))
    add("swamp", spot(-57, -18, 1.8, 2.6))
    add("caatinga", poly((-64, -19), (-58, -20), (-58, -28), (-64, -30)))
    add("araucarias", poly((-54, -24), (-49, -24), (-49, -29), (-54, -29)))
    add("pampas", poly((-65, -31), (-53, -29), (-50, -32), (-56, -39), (-65, -40)))
    add("patagonia", poly((-72, -36), (-64, -36), (-61, -42), (-66, -55), (-72, -52), (-71, -40)))
    add("valdivia", poly((-75, -36.5), (-71.2, -36.5), (-71.6, -45), (-72.4, -52), (-66, -55.4), (-77, -53)))
    add("puna", poly((-79, -5), (-76.6, -5), (-71, -13), (-64.5, -17), (-65, -27), (-69, -29), (-70, -19), (-76, -13)))
    add("desert", along(1.6, (-80.5, -5), (-77, -12), (-71, -17.5), (-70.2, -27)))
    add("mediterranean", box(-73, -70.4, -36.5, -31))
    # ---- Africa
    af = poly((-18, 21), (-6, 36), (11, 37.5), (33, 31.5), (44, 11), (52, 12), (41, -15), (33, -35), (17, -35), (8, 4), (-10, 4))
    add("savanna", af & (Y < 15))
    add("sahel", box(-18, 39, 12.6, 17.4))
    add("woodland", poly((12, -5), (28, -7.5), (38, -8), (40, -16), (34, -20), (26, -18), (13, -16)), poly((-15, 12), (0, 10.4), (15, 9), (30, 6), (15, 6.4), (-8, 8)))
    add("congo", poly((-13, 9), (-7, 7.6), (0, 7), (-2, 4), (-9, 4)), poly((4, 7), (12, 6.6), (17, 4), (29, 3), (30, -4), (22, -6), (12, -5), (9, -1), (8, 4)))
    add("congo", spot(29.6, -1.5, 1.2, 2.6), spot(35.4, 0.2, 0.9), spot(37, -0.4, 0.8))
    add("desert", poly((11, -16), (16, -17), (18, -28), (14, -28)))
    add("saxaul", poly((18, -20), (25, -21), (25, -27), (18, -28)))
    add("riverside", spot(22.8, -19.3, 1.3, 1.0))
    add("steppe", poly((25, -26), (31, -26), (29, -32), (23, -32)))
    add("fynbos", poly((17.4, -31.5), (20, -32.5), (26.5, -33.4), (26, -35), (18, -35)))
    add("savanna", poly((30, -22), (33, -22), (33, -29), (30, -30)))
    add("sahel", poly((41, 11), (52, 12), (48, 4), (41, 0), (39, 4)))
    add("alps", poly((37, 14), (40, 13), (42, 9), (38, 6), (36, 9)))  # Ethiopia's highlands
    add("congo", along(1.3, (49.6, -13), (48.6, -18), (47, -24.5)))  # Madagascar, windward
    add("baobabs", along(1.7, (46.4, -16), (44.6, -20), (44.4, -24.5)))
    add("baobabs", spot(-14.5, 14.4, 1.7, 1.2), spot(29.5, -22.4, 1.7, 0.8), spot(38.4, -6.6, 1, 1))
    # The Sahara: seas of sand, plains of stones.
    add("desert", poly((-17.4, 27.6), (-12, 28.6), (-1, 33), (10, 33.4), (25, 32), (33, 31), (37, 17.4), (-16.6, 17.4)))
    add("erg", poly((0, 32), (5, 32), (4.6, 29), (-1, 29.6)), poly((5.6, 33.2), (9.6, 32.6), (9.4, 29.4), (6, 28.8)), poly((-6.6, 26.6), (1, 25), (-3, 20), (-9, 20)), poly((10, 26), (16, 26), (15, 23.4), (10.4, 24)), poly((25, 28.6), (29, 27), (28.6, 22), (24.6, 22)), poly((9, 20), (16, 19.4), (16, 16.8), (9, 17)), poly((19, 29), (23, 29), (23, 25.4), (19, 26)))
    # ---- the north of Africa, looked at closely
    add("steppe", poly((-6, 33.6), (0, 35), (8, 35.8), (10.4, 34.6), (7, 33.8), (-2, 32.4)))
    add("mediterranean", poly((-10, 32), (-5, 35.9), (10, 37.6), (11.4, 36.4), (10.6, 34.8), (8, 35.6), (-1, 34.8), (-6, 33.2), (-9.6, 30)))
    add("corkoaks", spot(8.6, 36.85, 1.3, 0.55), spot(5.6, 36.7, 1.6, 0.5), spot(-5.4, 35, 0.8, 0.7), spot(-6.3, 34.1, 0.7, 0.4))
    add("cedars", along(0.7, (-5.6, 32.6), (-4, 33.7)), spot(6.6, 35.5, 0.8, 0.5))
    add("mediterranean", spot(21.7, 32.6, 1.1, 0.5))
    add("oasis", spot(8.0, 33.85, 0.75, 0.42), spot(10, 33.85, 0.5, 0.4), spot(9, 33.5, 0.6, 0.3), spot(5.8, 34.6, 0.5), spot(5.4, 32, 0.5), spot(25.5, 29.2, 0.5), spot(-4.3, 31.3, 0.6), spot(28.6, 28.2, 0.5))
    add("riverside", along(0.55, (31.2, 30), (31, 27.5), (32.7, 25.7), (33, 24), (31, 21), (33, 18), (32.5, 15.6)), spot(31, 30.8, 1.2, 0.7), along(0.8, (-8, 12.6), (-4.4, 14.4), (-3, 16.6), (0, 16.4), (2.4, 13.4), (6, 8)), spot(30.4, 7.6, 1.6, 2.2), spot(14.4, 13, 1, 0.9))
    # ---- Arabia, the Levant, Iran, Central Asia
    add("desert", poly((34, 31), (40, 34), (48, 31), (60, 25), (59, 20), (43, 12), (37, 24)))
    add("erg", poly((45, 23), (55.6, 22.6), (54, 18.4), (46, 17.6)), poly((39, 29), (42.6, 29), (42.6, 27), (39, 27)), poly((69.6, 29), (74, 29.6), (72, 25.4), (69.4, 25)), poly((77, 41), (87, 41), (87, 37.6), (78, 37.6)))
    add("steppe", poly((26, 41), (44, 41), (48, 38), (44, 35.6), (36, 37)))
    add("saxaul", poly((44, 38), (54, 37), (62, 38), (70, 44), (62, 46), (52, 46), (54, 40), (62, 34), (66, 29), (56, 27), (50, 31)))
    add("steppe", poly((44, 41), (48, 41), (49, 36), (52, 32), (47, 34)))
    add("mediterranean", poly((26, 41), (30, 41), (31, 37.6), (36.6, 37.4), (36, 32), (34.4, 31.4), (34, 34.4), (26, 34)))
    add("cedars", spot(35.9, 34.1, 0.7, 0.6), along(0.7, (30, 37), (35.4, 37.8)), spot(33, 34.95, 0.5, 0.3))
    add("alps", along(0.9, (31, 41.2), (41, 41)), along(1.0, (40, 43.6), (47, 41.8)), along(0.7, (49, 37.2), (54, 36.8)))
    add("oasis", along(0.6, (44, 33.6), (47, 31), (48.2, 30.2)), spot(49.6, 25.4, 0.6), spot(57.4, 23.4, 0.7, 0.4))
    add("dragons", spot(53.9, 12.5, 0.9), spot(-16.4, 28.4, 2, 0.8), spot(-17, 32.8, 0.8), spot(54, 17.2, 1, 0.4))
    # ---- Europe
    eu = poly((-12, 60), (-10, 44), (4, 43), (28, 41), (40, 44), (60, 50), (62, 60), (30, 72), (4, 62))
    add("broadleaf", eu)
    add("north", poly((5, 60), (12, 60), (18, 56), (21, 54.4), (30, 54.6), (48, 55.6), (60, 56), (60, 61), (30, 62), (12, 63)))
    add("taiga", poly((10, 61), (28, 60.6), (45, 60), (60, 59), (62, 67), (42, 67), (26, 69.6), (16, 68)))
    add("tundra", poly((14, 69), (22, 70), (28, 69.7), (42, 67.3), (62, 67.6), (62, 78), (10, 78)), along(1.0, (7, 60.6), (10, 62.6), (14.4, 66.4), (18, 68.4)))
    add("steppe", poly((28, 47.6), (35, 49.5), (45, 51.6), (60, 53.4), (62, 47), (48, 45.4), (38, 46), (31, 46)))
    add("plain", poly((18, 47.4), (21.4, 48), (21, 45.6), (18.6, 45.6)))
    add("atlantic", poly((-11, 61), (0, 61), (2, 51), (-5, 49.7), (-11, 51)), poly((-5, 48.8), (-1.6, 48.8), (-1.4, 47), (-4, 47)))
    add("mediterranean", box(-10, 3.4, 35.9, 44) & (Y < 43.6 - 0.24 * X))  # Iberia
    add("atlantic", along(0.75, (-9, 42.6), (-7.6, 43.4), (-1.6, 43.2)))
    add("mediterranean", poly((-10, 40), (-6, 40.6), (0, 41.6), (3.4, 43.8), (7.6, 44), (10, 44.3), (13.8, 44), (15, 42.4), (19.8, 41.6), (24, 41), (27, 41), (28, 35), (12, 35), (-9, 36.4)), poly((13.4, 45.4), (15, 45.2), (19.6, 42), (17, 42)))
    add("corkoaks", poly((-9, 39.6), (-6, 40), (-5, 37.6), (-6, 36.2), (-9, 37.6)), spot(9.2, 40.8, 0.8, 1.6), spot(3, 42.2, 0.6, 0.4))
    add("alps", along(1.0, (6.4, 44.6), (7.6, 46), (11, 47), (15, 47.2)), along(0.6, (-1.4, 42.9), (2.4, 42.5)), along(0.9, (19, 49.2), (24.4, 48.2), (25.6, 45.8), (22.6, 45.3)), along(0.7, (15, 45), (19.6, 42.8), (21.6, 41), (22.2, 39)), along(0.5, (23, 42.8), (25.6, 42.7)))
    add("north", spot(8.2, 48.2, 0.7, 0.9), spot(13.5, 49, 1, 0.5))
    add("iceland", spot(-18.6, 65, 6, 2))
    # ---- Asia, the north
    add("north", poly((59, 60), (92, 58), (128, 57), (142, 54), (142, 44), (118, 40), (92, 50), (59, 53)))
    add("taiga", poly((60, 58), (90, 56), (108, 55), (118, 58), (106, 66), (84, 67), (62, 66)))
    add("larches", poly((106, 66), (118, 57), (112, 50), (125, 53), (136, 51), (140, 59), (158, 62), (168, 65), (150, 69), (120, 71), (105, 71)))
    add("larches", poly((90, 52), (112, 53), (110, 49), (98, 48.6)))
    add("rainforest", spot(158.6, 55.6, 3.4, 4))
    add("tundra", poly((62, 67.6), (84, 68), (104, 71.6), (150, 70), (168, 66), (178, 63), (195, 68), (195, 80), (62, 80)))
    add("steppe", poly((60, 54), (76, 55.4), (90, 54), (84, 47), (62, 47)), poly((88, 49.6), (100, 49), (118, 50), (124, 46), (118, 42), (100, 45.4), (90, 46.4)))
    add("saxaul", poly((86, 46), (100, 45), (112, 44), (108, 39), (96, 40), (88, 42)))
    add("alps", along(0.9, (70, 42), (80, 42.6), (86, 43.6)), along(1.2, (84, 50.6), (90, 50)))
    # ---- the roof of the world
    add("puna", poly((72, 38), (80, 36.6), (90, 37), (100, 38), (102, 33), (95, 29.4), (84, 29.4), (76, 33)))
    add("alps", along(0.8, (74, 34.4), (79, 31), (84, 28.6), (92, 27.8), (97, 28)))
    # ---- India and its neighbours
    add("monsoon", poly((67, 25), (74, 26), (80, 26), (88, 26), (93, 28), (98, 26), (106, 22), (109, 12), (100, 6), (98, 12), (92, 20), (80, 7), (72, 20)))
    add("plain", along(1.7, (74, 31), (78, 28), (83, 26), (88, 24.6)))
    add("caatinga", poly((69, 27), (75, 28), (77, 22), (75, 16), (70, 22)))
    add("savanna", poly((75, 21), (80, 21), (79, 14), (76, 14)))
    add("indies", along(1.0, (73.2, 19), (75.4, 13), (77, 8.6)), spot(80.4, 6.8, 0.9), along(1.2, (92, 27), (96, 26), (94, 21)))
    add("mangrove", spot(89, 21.9, 1.5, 0.7), spot(105.8, 9.4, 1.2, 0.8), spot(95, 16, 1, 0.5))
    # ---- China, Korea, Japan
    add("china", poly((102, 36), (112, 41), (124, 43), (122, 30), (120, 25), (106, 22), (98, 26)))
    add("plain", poly((114, 39.4), (118, 39), (121, 33), (117, 31.6), (113, 34.4)))
    add("north", poly((122, 51), (135, 48.6), (131, 43), (125, 41.4), (123, 45)))
    add("bamboo", poly((102, 33), (106, 32.4), (108, 29), (103.4, 27.6), (101.6, 30)), poly((114, 30.6), (120, 30.6), (120, 26), (113, 26)))
    add("indies", poly((100, 23), (108, 23.4), (111, 21), (109.6, 18), (106.4, 17), (104, 20.6), (100, 20)), poly((120, 25.4), (122, 25.4), (121, 21.8)))
    add("japan", poly((126, 38.6), (130, 38.6), (129.6, 30), (141, 34), (142.6, 41.4), (136, 38.6), (129.6, 34.4), (126, 34)))
    add("north", poly((139.6, 45.8), (146, 44), (143, 41.4), (139.6, 41.6)))
    # ---- the Indies
    add("indies", poly((97, 6.4), (103, 7), (109, 2), (119, 7.4), (122, 19), (127, 8), (132, 0), (142, -2), (156, -5), (151, -11), (140, -9.4), (125, -10.6), (105, -8), (94, 4)))
    add("indies", poly((102, 13), (108, 16.4), (109, 12), (105, 10.6)))
    add("savanna", poly((118, -8), (128, -8), (124, -11), (118, -10.4)))
    # ---- Australia
    add("outback", poly((112, -20), (130, -11), (143, -10), (154, -26), (150, -39), (130, -33), (113, -36)))
    add("woodland", poly((124, -17.6), (130, -15.4), (137, -16.4), (142, -17), (145, -20), (143, -10), (130, -10)))
    add("eucalypts", along(2.0, (145.6, -16), (149, -22), (152.4, -28), (150.6, -33.6), (147, -37.6), (142, -38)), spot(116.6, -33.6, 1.7, 1.8))
    add("zealand", along(0.9, (145.4, -15.4), (146, -18)))
    add("eucalypts", spot(147, -42, 2.4, 1.9))
    add("steppe", poly((138, -33), (146, -31), (148, -34), (142, -36.6)))
    add("zealand", box(165, 180, -48, -33))
    add("ice", box(-180, 200, -90, -60))
    return z


def picture(path):
    im = Image.open(ROOT / "resources" / path).convert("RGBA").resize((W, H), Image.BOX)
    return np.asarray(im, float)


def main():
    land = np.full((H, W), NOBODY, np.uint8)
    for name, where in lands():
        land[where] = N[name]
    # What no rule names is as the land next to it.
    while (land == NOBODY).any():
        for step, axis in ((1, 1), (-1, 1), (1, 0), (-1, 0)):
            near = np.roll(land, step, axis)
            land = np.where(land == NOBODY, near, land)
    # The map itself says what is land; a cell with a little of it counts.
    bits = np.frombuffer((ROOT / "resources/maps/world4000/map.bin").read_bytes(), np.uint8)
    dry = (bits.reshape(2060, 4120) & 0x80) != 0
    share = dry.reshape(H, CELL, W, CELL).mean((1, 3))
    high = np.asarray(Image.open(ROOT / "resources/images/globe/altitude.webp").convert("L").resize((W, H), Image.BOX), float) * 24
    sat = picture("maps/world4000/w4kland.4x.webp")
    r, g, b = sat[..., 0], sat[..., 1], sat[..., 2]
    bright = (r + g + b) / 3

    # Palms and mangroves along warm seas, not along rivers.
    sea = ((bits.reshape(2060, 4120) & 0xA0) == 0x20).reshape(H, CELL, W, CELL).mean((1, 3)) == 1
    near = lambda m, all_of: (np.logical_and if all_of else np.logical_or).reduce([np.roll(m, (j, i), (0, 1)) for j in (-1, 0, 1) for i in (-1, 0, 1)])
    sea = near(near(near(sea, True), False), False)
    coast = (share < 0.98) & (share > 0)
    for _ in range(1):
        coast |= np.roll(coast, 1, 1) & (share > 0) | np.roll(coast, -1, 1) & (share > 0)
    coast &= sea
    warm = np.abs(LAT) < 21
    wet = np.isin(land, [N[n] for n in ("amazon", "congo", "indies", "monsoon", "cerrado", "savanna", "woodland", "zealand", "mangrove")])
    wander = noise(5, 90)
    land[coast & warm & wet & (wander > -0.1)] = N["palmcoast"]
    land[coast & (np.abs(LAT) < 24) & wet & (wander < -0.42)] = N["mangrove"]

    woods = np.array([LANDS[n][0] for n in NAMES])[land]
    lone = np.array([LANDS[n][1] for n in NAMES])[land]

    # South of the snow of January, the satellite knows where the woods are.
    seen = np.clip((112 - bright) / 60, 0, 1) * np.clip(0.4 + (g - r) / 22, 0, 1.3)
    clear = np.clip((44 - np.abs(LAT)) / 6, 0, 1) * (LAT < 44)
    keep = np.isin(land, [N[n] for n in ("oasis", "mangrove", "palmcoast", "riverside", "corkoaks", "cedars", "sequoias", "bamboo", "dragons", "swamp")])
    clear = np.where(keep, clear * 0.25, clear)
    woods = woods * (1 - clear + clear * (0.45 + 0.85 * seen))
    woods *= 1 + 0.55 * noise(14, 40) + 0.45 * noise(6, 41)

    # Where trees give up, and where nothing holds.
    top = np.interp(np.abs(LAT), [0, 20, 30, 45, 60, 70], [3900, 4000, 3900, 2250, 1100, 500])
    up = np.clip((high - top + 350) / 500, 0, 1)
    woods *= 1 - up
    dry_top = (up > 0.8) & ~np.isin(land, [N["puna"], N["ice"], N["iceland"], N["tundra"]])
    land[dry_top] = N["high"]
    lone[dry_top] = LANDS["high"][1]
    # The ice sheets: white all year.
    white = (bright > 205) & ((LAT > 72) | (LAT < -60) | ((LON > -56) & (LON < -22) & (LAT > 61)))
    greenland = (LON > -58) & (LON < -18) & (LAT > 60) & (high > 900)
    for m in (white, greenland):
        land[m], woods[m], lone[m] = N["ice"], 0, 0

    # A country keeps its colour: half of it at most is under trees.
    small = np.isin(land, [N["oasis"], N["mangrove"], N["palmcoast"], N["riverside"]])
    woods = np.minimum(woods, np.where(small, 0.8, 0.46))
    out = np.stack([land, np.clip(woods, 0, 1) * 255, np.clip(lone, 0, 1) * 255], -1)
    out[share == 0, 1:] = 0
    out = np.round(out).astype(np.uint8)
    Image.fromarray(out).save(ROOT / "resources/atlases/nature-world.png", optimize=True)
    (ROOT / "resources/atlases/nature-world.json").write_text(json.dumps({"cell": CELL, "lands": NAMES}, separators=(",", ":")) + "\n")
    if len(sys.argv) > 1:
        show(land, woods, share, sys.argv[1])
    on = share > 0.5
    print("land under woods:", round(float(woods[on].mean()), 3))
    for i, n in enumerate(NAMES):
        print(n, int(((land == i) & on).sum()), end="; ")


def show(land, woods, share, path):
    rng = np.random.default_rng(3)
    tint = rng.integers(60, 230, (len(NAMES), 3))
    left = tint[land].astype(np.uint8)
    right = np.stack([210 - 170 * np.clip(woods, 0, 1), 205 - 90 * np.clip(woods, 0, 1), 170 - 130 * np.clip(woods, 0, 1)], -1).astype(np.uint8)
    for im in (left, right):
        im[share == 0] = (30, 40, 60)
    Image.fromarray(np.vstack([left, right])).save(path)


if __name__ == "__main__":
    main()
