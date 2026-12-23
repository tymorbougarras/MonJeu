"""Tools to draw SovNation's plants, pixel by pixel (see nature_atlas.py).

A plant is seen like everything on the map: from above, a little from the
south, lit from up-left, its light and short shadow falling down-right. It
stands on its foot (FOOT) in a cell of CELL_W by CELL_H pixels; six pixels make
a tile. Colours are not in the picture: a pixel holds a material and one of
SHADES shades, and the palette (PALETTE) says what that is in each season.
"""

import numpy as np

CELL_W, CELL_H = 24, 32
FOOT = (11, 26)
SHADES = 6
# How far a plant that is no giant goes from its foot, both ends included.
REACH = (-7, 7, -14, 3)

# The looks of the year. A material with fewer looks keeps its last one.
LOOKS = ("summer", "spring", "autumn", "late", "bare", "dry")


def ramp(*stops, n=SHADES):
    """`n` colours, dark to light, along the given ones."""
    c = [np.array([int(s[i : i + 2], 16) for i in (0, 2, 4)], float) for s in stops]
    out = []
    for i in range(n):
        t = i / (n - 1) * (len(c) - 1)
        k = min(int(t), len(c) - 2)
        out.append(tuple(int(round(v)) for v in c[k] + (c[k + 1] - c[k]) * (t - k)))
    return out


GONE = None  # what falls in winter
TWIG = ramp("4a4038", "6b5e50", "8d7f6c", "a89a84")


def leafy(summer, spring=None, autumn=None, late=None, dry=None):
    """A broad leaf, and the same leaf where a twig shows once it is gone."""
    look = [summer, spring or summer, autumn or summer, late or autumn or summer]
    return look + [GONE, dry or summer], look + [TWIG, dry or summer]


P: dict[str, list] = {}


def _leaf(name, **kw):
    P[name], P[name + "~"] = leafy(**{k: ramp(*v) for k, v in kw.items()})


def _same(name, *stops, **looks):
    base = ramp(*stops)
    P[name] = [ramp(*looks[k]) if k in looks else base for k in LOOKS]


# The forest and earth ramps of the style board, pulled towards each kind.
_same("spruce", "1f4038", "2b5546", "3c6d53", "5d8c66")
_same("fir", "23463a", "33604a", "4a7b58", "74a077")
_same("pine", "2b4a36", "3f6844", "5a8450", "86a566")
_leaf("larch", summer=("34563a", "4d7a48", "6f9a58", "9dbb70"),
      spring=("3f6338", "63904a", "8db35c", "b9d07c"),
      autumn=("7a5220", "a8752a", "cf9c3c", "ecc866"))
_leaf("birch", summer=("3b6038", "578348", "7ca35a", "aac678"),
      spring=("4a7038", "709a4a", "9bbf62", "c6dc88"),
      autumn=("86661f", "b58f2c", "d9b845", "f3df7c"),
      late=("7c5524", "a6782e", "c79b42", "e2c46e"))
_leaf("oak", summer=("28492f", "3b683c", "54854a", "86a964"),
      spring=("37592f", "557f40", "7ba354", "a9c674"),
      autumn=("5d3b1f", "8a5a2a", "b17c38", "d3a658"),
      late=("4f3524", "6f4c30", "8f6840", "b18d5e"))
_leaf("beech", summer=("2c5238", "417445", "609350", "93b56c"),
      spring=("3c6636", "5c8c46", "86b058", "b4d07a"),
      autumn=("7a3a1e", "ab5828", "d17f38", "eeb060"),
      late=("61341f", "8a502b", "ac7340", "cc9c62"))
_leaf("maple", summer=("2e5636", "447a44", "659951", "98ba6e"),
      spring=("4a6a36", "6f9248", "98b65c", "c2d680"),
      autumn=("70231f", "a5382a", "cf5a35", "ec8d50"),
      late=("7a3a1e", "ab5828", "d17f38", "eeb060"))
_leaf("willow", summer=("41623c", "648850", "8da96a", "b9cb90"),
      spring=("50703c", "7a9c50", "a5bf6e", "cfdd98"),
      autumn=("7a6a28", "a59238", "c9b856", "e6dc8a"))
_leaf("cherry", summer=("2f5438", "457446", "649150", "93b26c"),
      spring=("a8607c", "d08ba2", "ecb6c4", "fbe0e6"),
      autumn=("7a3a24", "a8582e", "cb7d42", "e6ab6c"))
_same("cork", "27402f", "3b593a", "56744a", "82985f",
      dry=("33422c", "4c5a38", "6b7548", "95985f"))
_same("holm", "2a4636", "40614a", "5f7d5c", "8f a37c".replace(" ", ""))
_same("stone", "26502f", "3a7139", "589045", "8fb75c")
_same("cypress", "1c3a2c", "27503a", "37684a", "567f5c")
_same("cedar", "204438", "2f5e4a", "467c5e", "78a382")
_same("olive", "46583e", "64765a", "8a987a", "b7c0a4")
_same("maquis", "3a5236", "557048", "77905e", "a5b584",
      dry=("4e5534", "6d7246", "92925e", "b9b582"))
_same("palm", "2c5230", "42763a", "689a48", "a3c266")
_same("coco", "28563a", "3b7d48", "5fa556", "a5cf70")
_same("acacia", "3d5a30", "5a7a3c", "82994c", "b3bd6a",
      dry=("5a5a30", "7c763e", "a29a54", "c8be7c"))
_same("jungle", "17392b", "235138", "356d48", "588f5c")
_same("canopy", "214a32", "33673f", "4f874e", "82ad64")
_same("fresh", "2f5e36", "4a8644", "76aa55", "aecb75")
_same("fern", "2d5832", "487e40", "74a350", "aac872")
_same("mangrove", "24442e", "36623a", "538048", "88a660")
_same("bamboo", "4a6e2c", "6d963c", "98b852", "cbdb80")
_same("gum", "3a564a", "56766a", "7e9a86", "b2c4a8",
      dry=("4c5c4a", "6c7e66", "92a084", "bec6a4"))
_same("teak", "345c2c", "528038", "7ba44a", "b2ca70",
      dry=("6a5a2c", "927e3e", "b8a458", "d8ca82"))
_same("cactus", "2e5a3a", "447a4a", "68985a", "a0bf7c")
_same("agave", "4a6e64", "6c9384", "98b8a4", "cde0cc")
_same("grass", "4a6a34", "6b8c42", "93ac58", "c2cf82",
      autumn=("6a6434", "8d8244", "b0a25c", "d2c688"),
      late=("6a6040", "8c7f54", "ad9f70", "cdc194"),
      bare=("6a6040", "8c7f54", "ad9f70", "cdc194"),
      dry=("7a6636", "a48c4a", "c8b066", "e8d898"))
_same("straw", "7c6636", "a68a48", "ccb062", "ecd894",
      spring=("5a6e34", "7e9044", "a8b05c", "d2d08a"))
_same("reed", "4a663a", "6c8a4a", "9aac64", "cbd090",
      late=("6e6240", "948454", "bba872", "dccd9c"),
      bare=("6e6240", "948454", "bba872", "dccd9c"))
_same("moss", "4c5c34", "6c7c40", "94a052", "c0c87a",
      autumn=("6e3a28", "98563a", "b97a4c", "d4a56c"),
      late=("5c4030", "7c5a42", "9b7a5a", "bba07c"))
_same("heath", "4c4a42", "6e5f5c", "92798a", "b89cb0",
      autumn=("5c3a56", "84547a", "ac789c", "d0a4bc"),
      late=("5a4038", "785a4c", "967868", "b49a88"))
_same("bloomw", "8a8468", "bdb79a", "e6e2cc", "ffffff")
_same("bloomy", "9a6a20", "cc9a2c", "f0c844", "fff0a0")
_same("bloomr", "7a2024", "b03430", "dc5844", "f49a7c")
_same("bloomv", "5c3a6e", "85589a", "b084c0", "dcb8e2")
_same("bark", "33261f", "4e3a2c", "6e543e", "947658")
_same("barkred", "4a2a20", "74432f", "a0644a", "c98f6c")
_same("barkpale", "6e665c", "9a9284", "c6beac", "efe9d8")
_same("barkgrey", "46403c", "68605a", "8c8478", "b4ab9c")
_same("wood", "6e4c2e", "9a7146", "c49a66", "e8cc9a")
_same("char", "17141a", "241f26", "372f36", "54484c")
# Black wood with ash on it: it has to show on black ground too.
_same("burnt", "1a171c", "38333a", "746a6c", "b0a29a")
_same("ember", "6b2137", "c1392b", "f6772c", "ffc14d", "ffe9a8")
_same("ash", "5a525a", "7c7078", "a39498", "d8c6bc")
_same("rock", "4c4a50", "6e6b70", "95918f", "c4beb4")
_same("lime", "6e6858", "948b78", "b8ae98", "d8ceb8")
_same("redrock", "5c2c20", "8a4630", "b96a46", "e09a6c")
_same("basalt", "2a282e", "3e3b42", "57535a", "7c767a")
_same("sand", "a07848", "c49c60", "e2c284", "fdecc0")
_same("earth", "4a3428", "6e4e3a", "967050", "c09a70")
_same("fruit", "8a3a18", "c65f22", "ee9034", "ffc870")
# What only the known places have (nature_sights.py).
_same("snow", "8a9ec2", "b2c3dc", "dce7f1", "ffffff")
_same("glacier", "6a98be", "90bad6", "bcdcea", "eaf8fb")
_same("granite", "4a4650", "726d76", "a09a9c", "d2cbc4")
_same("salt", "b4acb0", "d4cdca", "ebe7e0", "fffdf6")
_same("pinksalt", "b4858c", "d0a4a4", "e6c6c0", "f8e8de")
_same("strata", "5e271d", "8e402a", "bc683e", "e6a870")
_same("cream", "84634a", "b48e68", "dcbc8e", "f6e4be")
_same("ochre", "74451e", "a66a2c", "d09a44", "f0ce80")
_same("plum", "422430", "643842", "885254", "b07e72")
_same("rust", "5c2a1c", "8a4524", "b4682e", "d89a50")
_same("algae", "a4561a", "d0862a", "ecba3e", "f8e482")
_same("spring", "3f8a4c", "6fb45a", "a8d070", "daf09a")
_same("dune", "84361c", "b2582a", "de8844", "f8c082")
_same("redsand", "7a3820", "a4552e", "c87a48", "e6a878")
_same("uluru", "4e1c18", "842f20", "bc5530", "ec9458")
_same("meadow", "3c5a34", "567e48", "7ca25c", "aec880")
_same("tundra", "55583e", "777856", "9b9a74", "c4c09a")
# No snow lies on these.
_same("turq", "1d7684", "2c9ea6", "5cc6c2", "b0f0e0")
_same("deep", "183f68", "215a88", "3480ac", "7cbcd2")
_same("fall", "78a8c6", "a6cee0", "d6edf5", "ffffff")
_same("steam", "a8a6ac", "c8c6ca", "e6e4e4", "ffffff")
P["shadow"] = [[(22, 26, 44)] * SHADES] * len(LOOKS)

NAMES = ["nothing", *P.keys()]
MAT = {n: i for i, n in enumerate(NAMES)}
SHADOW = MAT["shadow"]

LIGHT = np.array([-0.52, -0.58, 0.63])


class Plant:
    def __init__(self, seed: int):
        self.mat = np.zeros((CELL_H, CELL_W), np.uint8)
        self.lit = np.zeros((CELL_H, CELL_W), np.float32)
        self.shade = np.zeros((CELL_H, CELL_W), bool)
        self.rng = np.random.default_rng(seed * 7919 + 13)
        self.fx, self.fy = FOOT

    # x to the right of the foot, y above it: whole pixels.

    def dot(self, x, y, mat, lit=0.5):
        c, r = int(round(self.fx + x)), int(round(self.fy - y))
        if 0 <= c < CELL_W and 0 <= r < CELL_H:
            self.mat[r, c] = MAT[mat]
            self.lit[r, c] = lit

    def cast(self, x, y, rx, ry):
        """The shadow on the ground, an ellipse around (x, y)."""
        for r in range(CELL_H):
            for c in range(CELL_W):
                u, v = (c - self.fx - x) / rx, (self.fy - r - y) / ry
                if u * u + v * v <= 1:
                    self.shade[r, c] = True

    def puff(self, x, y, rx, ry, mat, *, rough=0.22, gain=1.0, base=0.0, twig=0.0, grain=0.1):
        """A rounded clump of leaves around (x, y)."""
        for r in range(CELL_H):
            for c in range(CELL_W):
                u, v = (c - self.fx - x) / rx, -(self.fy - r - y) / ry
                d = u * u + v * v
                if d > 1 - rough * self.rng.random():
                    continue
                z = np.sqrt(max(0, 1 - d))
                lit = 0.44 + 0.52 * (u * LIGHT[0] + v * LIGHT[1] + z * LIGHT[2])
                lit = base + lit * gain + (self.rng.random() - 0.5) * grain * 2
                name = mat + "~" if twig and self.rng.random() < twig else mat
                self.mat[r, c] = MAT[name]
                self.lit[r, c] = lit

    def crown(self, x, y, rx, ry, mat, *, clumps=6, size=0.46, twig=0.0, rough=0.2, second=None, gain=1.0):
        """A tree's head: clumps over a dark mass."""
        self.puff(x, y, rx, ry, mat, rough=rough, gain=0.62 * gain, twig=twig)
        spots = []
        for i in range(clumps):
            a = i / clumps * 6.283 + self.rng.random() * 0.8
            d = 0.52 + self.rng.random() * 0.12
            spots.append((x + np.cos(a) * rx * d, y + np.sin(a) * ry * d))
        spots.append((x - rx * 0.12, y + ry * 0.16))
        for sx, sy in sorted(spots, key=lambda s: -s[1]):
            m = second if second and self.rng.random() < 0.35 else mat
            # Those nearer to the sun are brighter.
            up = ((x - sx) / rx * 0.5 + (sy - y) / ry * 0.6) * 0.2
            self.puff(sx, sy, max(1.3, rx * size), max(1.2, ry * size), m,
                      rough=rough, base=up, twig=twig, gain=gain)

    def trunk(self, x, y0, y1, mat="bark", w=1, lean=0.0):
        n = max(1, int(round(y1 - y0)))
        for i in range(n + 1):
            cx = x + lean * i / n
            for k in range(w):
                self.dot(cx + k, y0 + i, mat, 0.72 - 0.4 * k / max(1, w - 1) if w > 1 else 0.45)

    def line(self, x0, y0, x1, y1, mat, lit0=0.5, lit1=None):
        lit1 = lit0 if lit1 is None else lit1
        n = int(max(abs(x1 - x0), abs(y1 - y0), 1) * 1.4) + 1
        for i in range(n + 1):
            t = i / n
            self.dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, mat, lit0 + (lit1 - lit0) * t)

    def conifer(self, h, w, mat, *, tiers=4, bark="bark", foot=2, droop=0.5, thin=0.0, twig=0.0):
        """A pointed tree, its branches in skirts."""
        self.trunk(0, 0, foot + 1, bark)
        body = h - foot
        for i in range(int(body)):
            t = i / max(1, body - 1)  # 0 at the top
            y = h - i
            step = (t * tiers) % 1.0
            half = 0.35 + w * (t**0.86) * (0.62 + 0.38 * step)
            if t > 0.97:
                half *= 0.7
            for x in range(-int(half + 1), int(half + 1) + 1):
                if abs(x) > half + (self.rng.random() - 0.5) * 0.7:
                    continue
                if thin and self.rng.random() < thin and abs(x) > 0.4 * half:
                    continue
                u = x / (half + 0.6)
                lit = 0.5 - u * 0.34 + (0.5 - step) * droop * 0.5 + (0.12 if t < 0.2 else 0)
                lit += (self.rng.random() - 0.5) * 0.14
                name = mat + "~" if twig and (self.rng.random() < twig or abs(x) < 0.5) else mat
                self.dot(x, y, name, lit)

    def frond(self, x, y, a, n, mat, droop=0.12, lit=0.6, wide=True):
        """A palm leaf from (x, y), leaving at angle `a`."""
        dx, dy = np.cos(a), np.sin(a) * 0.72
        px, py, vy = x, y, dy
        for i in range(n):
            px += dx
            py += vy
            vy -= droop
            shine = lit + (0.18 if a > 1.2 and a < 4.2 else -0.05) - 0.05 * i / n * 2
            self.dot(px, py, mat, shine)
            if wide and 0 < i < n - 1:
                self.dot(px, py - 1, mat, shine - 0.3)

    def rim(self, dark=0.24):
        """The far side of a head, one shade darker where it ends."""
        solid = self.mat > 0
        right = np.pad(solid, ((0, 0), (0, 1)))[:, 1:]
        down = np.pad(solid, ((0, 1), (0, 0)))[1:, :]
        edge = solid & (~right | ~down)
        self.lit[edge] -= dark

    def pixels(self, small=False):
        """Materials and shades, the shadow under all."""
        shade = np.clip(np.floor(self.lit * SHADES), 0, SHADES - 1).astype(np.uint8)
        mat = self.mat.copy()
        under = (mat == 0) & self.shade
        mat[under] = SHADOW
        if small:
            x0, x1, y0, y1 = REACH
            keep = np.zeros_like(mat, bool)
            keep[self.fy + y0 : self.fy + y1 + 1, self.fx + x0 : self.fx + x1 + 1] = True
            mat[~keep] = 0
        shade[mat == 0] = 0
        return mat, shade


def look(mat, shade, season="summer", ground=None, alpha=1.0):
    """The picture of these pixels, RGBA, as the shader would colour them."""
    k = LOOKS.index(season)
    out = np.zeros((*mat.shape, 4), np.uint8)
    for m in np.unique(mat):
        if m == 0:
            continue
        colours = P[NAMES[m]][k]
        if colours is None:
            continue
        on = mat == m
        out[on, :3] = np.array(colours, np.uint8)[shade[on]]
        out[on, 3] = 70 if m == SHADOW else int(255 * alpha)
    return out
