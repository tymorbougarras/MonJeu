"""SovNation's trains seen from above: what train_atlas.py photographs.

Everything is in tiles, forward first: a vehicle points to the right, `v` goes
down to its right-hand side, the track is one tile of the map wide. Heights are
in tiles too, and only light and shadows know them.
"""

import numpy as np
from unit_models import Model

# What things are made of, and how much a sample of it counts when an atlas
# pixel chooses: small bright things win over the roof they stand on.
# train.frag.glsl gives them their colours, in this order.
MATERIALS = (
    ("ink", 0.8),
    ("side", 1.0),
    ("main", 1.0),
    ("steel", 1.0),
    ("deck", 1.0),
    ("cream", 1.4),
    ("glass", 1.5),
    ("lamp", 2.6),
    ("wood", 1.0),
    ("black", 1.0),
    ("brass", 1.7),
    ("red", 1.5),
    ("coal", 1.0),
    ("rust", 1.0),
    ("blue", 1.0),
    ("yellow", 1.1),
    ("teal", 1.0),
    ("white", 1.0),
)
NAMES = [name for name, _ in MATERIALS]
INK = NAMES.index("ink") + 1


class Car(Model):
    def put(self, where, height, material: str) -> None:
        self.height = np.where(where, height, self.height)
        self.material = np.where(where, NAMES.index(material), self.material).astype(np.int8)

    def paint(self, where, material: str) -> None:
        """Another colour on what is there already."""
        self.put(where & (self.material >= 0), self.height, material)

    def slab(self, x, y, length, width, corner, turn=0.0):
        """A box with its corners cut round."""
        c, s = np.cos(turn), np.sin(turn)
        du, dv = self.u - x, self.v - y
        a = np.abs(du * c + dv * s) - (length / 2 - corner)
        b = np.abs(-du * s + dv * c) - (width / 2 - corner)
        out = np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0)
        return out <= corner

    def vault(self, where, width, low, rise):
        """Heights of a roof that is round from side to side."""
        return low + rise * np.sqrt(np.clip(1 - (self.v / (width / 2)) ** 2, 0, 1)) * where

    def rubble(self, where, low, high, material, seed=1, grain=0.13):
        """A heap of lumps."""
        i = np.floor(self.u / grain).astype(int)
        j = np.floor(self.v / grain + (i % 2) * 0.5).astype(int)
        h = np.sin(i * 12.9898 + j * 78.233 + seed) * 43758.5453
        h -= np.floor(h)
        heap = np.clip(1 - np.abs(self.v) / 0.55, 0, 1)
        self.put(where, low + (high - low) * (0.45 * h + 0.55 * heap), material)


def _under(m: Car, long: float, wide=0.62) -> None:
    """The couplings, and the wheels that show beside the frame."""
    m.put(m.box(0, 0, long + 0.26, 0.12), 0.04, "ink")
    m.put(m.box(0, 0, long - 0.1, wide), 0.08, "ink")


def _pantograph(m: Car, x: float, z: float) -> None:
    """Folded arms with the bow across, on their insulators."""
    m.put(m.box(x, 0, 0.4, 0.44), z, "deck")
    for y in (-0.17, 0.17):
        m.put(m.box(x - 0.1, y, 0.36, 0.05, 0.42 * np.sign(y)), z + 0.12, "ink")
    m.put(m.box(x + 0.1, 0, 0.09, 0.66), z + 0.2, "red")


# ------------------------------------------------------------ what pulls


def steam(m: Car) -> None:
    """A black boiler with brass bands, a chimney, the owner's cab."""
    _under(m, 2.4, 0.7)
    for x in (-0.42, -0.02, 0.38):
        m.put(m.box(x, 0, 0.27, 0.86), 0.1, "red")
    m.put(m.box(0.02, 0, 2.2, 0.66), 0.16, "side")
    m.put(m.poly([(1.02, -0.4), (1.38, -0.06), (1.38, 0.06), (1.02, 0.4)]), 0.12, "red")
    m.tube(0.36, 0, 1.7, 0.29, "black", nose=0.35, tail=0, lift=0.16)
    for x in (-0.28, 0.2, 0.62):
        m.paint(m.box(x, 0, 0.08, 0.54), "brass")
    m.put(m.disc(0.42, 0, 0.13), 0.56, "brass")
    m.put(m.disc(0.92, 0, 0.17), 0.66, "ink")
    m.put(m.disc(0.92, 0, 0.09), 0.5, "coal")
    m.put(m.disc(1.2, 0, 0.07), 0.44, "lamp")
    cab = m.slab(-0.82, 0, 0.66, 0.94, 0.08)
    m.put(cab, m.vault(cab, 0.94, 0.5, 0.14), "main")
    m.paint(cab & (np.abs(m.v) > 0.38), "side")
    m.put(m.box(-0.82, 0, 0.26, 0.2), 0.7, "cream")


def tender(m: Car) -> None:
    """Coal and water for the engine."""
    _under(m, 1.4, 0.7)
    m.put(m.slab(0, 0, 1.4, 0.9, 0.08), 0.42, "main")
    m.paint(m.slab(0, 0, 1.4, 0.9, 0.08) & ~m.slab(0, 0, 1.28, 0.78, 0.06), "side")
    m.rubble(m.box(0.1, 0, 0.96, 0.62), 0.34, 0.6, "coal")
    m.put(m.disc(-0.53, 0, 0.1), 0.5, "steel")


def diesel(m: Car) -> None:
    """A long bonnet with its fans, a cab near the front, a painted nose."""
    _under(m, 2.8, 0.74)
    m.put(m.slab(0, 0, 2.8, 0.92, 0.14), 0.3, "side")
    m.put(m.slab(-0.34, 0, 1.96, 0.6, 0.06), 0.56, "main")
    for x in (-1.02, -0.6, -0.18):
        m.put(m.disc(x, 0, 0.21), 0.6, "steel")
        m.put(m.disc(x, 0, 0.15), 0.52, "ink")
        m.put(m.box(x, 0, 0.3, 0.04, 0.6), 0.55, "steel")
    m.put(m.box(0.32, 0, 0.12, 0.3), 0.64, "ink")
    m.put(m.slab(0.78, 0, 0.5, 0.9, 0.06), 0.7, "main")
    m.paint(m.box(1.0, 0, 0.09, 0.74), "glass")
    m.put(m.slab(1.17, 0, 0.36, 0.58, 0.12), 0.44, "main")
    for y, turn in ((-0.15, 0.7), (0.15, -0.7)):
        m.paint(m.box(1.18, y, 0.09, 0.36, turn), "cream")
    for y in (-0.41, 0.41):
        m.put(m.box(-0.32, y, 1.96, 0.05), 0.36, "cream")
    m.put(m.disc(1.33, 0, 0.06), 0.42, "lamp")


def electric(m: Car) -> None:
    """A box on wheels, its bows folded or up against the wire."""
    _under(m, 2.8, 0.74)
    body = m.slab(0, 0, 2.86, 0.92, 0.2)
    m.put(body, m.vault(body, 0.92, 0.42, 0.14), "main")
    m.paint(body & (np.abs(m.v) > 0.36), "side")
    for x in (-1.2, 1.2):
        m.paint(m.box(x, 0, 0.13, 0.66), "glass")
    m.put(m.slab(0, 0, 1.86, 0.46, 0.05), 0.6, "steel")
    m.put(m.box(0, 0, 0.5, 0.3), 0.68, "deck")
    m.put(m.box(0, 0.14, 1.3, 0.05), 0.72, "cream")
    for x in (-0.66, 0.6):
        _pantograph(m, x, 0.62)
    m.paint(m.box(1.36, 0, 0.1, 0.5), "cream")
    for y in (-0.27, 0.27):
        m.put(m.disc(1.36, y, 0.06), 0.4, "lamp")


def _bullet(m: Car, x0: float, x1: float, nose: float):
    """How far from the middle the body goes, narrower toward the nose."""
    t = np.clip((m.u - nose) / (x1 - nose), 0, 1)
    return (m.u >= x0) & (m.u <= x1) & (np.abs(m.v) <= 0.45 * np.sqrt(np.clip(1 - t**2.4, 0, 1)))


def bullet(m: Car) -> None:
    """The head of a fast train: a long white nose, the owner's stripes."""
    _under(m, 2.7, 0.7)
    body = _bullet(m, -1.6, 1.68, 0.2)
    down = np.clip((m.u - 0.35) / 1.3, 0, 1)
    m.put(body, (m.vault(body, 0.92, 0.4, 0.16)) * (1 - 0.72 * down**1.6), "white")
    m.paint(body & ~_bullet(m, -1.6, 1.42, 0.0) & (m.u > 0.2), "main")
    m.paint(body & (np.abs(m.v) > 0.31) & (m.u < 1.0), "main")
    m.paint(body & (np.abs(m.v) > 0.4) & (m.u < 1.0), "side")
    m.paint(m.poly([(0.62, -0.26), (0.98, -0.16), (0.98, 0.16), (0.62, 0.26)]), "glass")
    m.put(m.box(-0.45, 0, 1.3, 0.34), 0.58, "steel")
    _pantograph(m, -0.95, 0.58)
    for y in (-0.16, 0.16):
        m.paint(m.disc(1.46, y, 0.06), "lamp")


# ----------------------------------------------------------- what follows


def saloon(m: Car) -> None:
    """A wooden coach with a raised skylight along its roof."""
    _under(m, 2.3)
    body = m.slab(0, 0, 2.3, 0.88, 0.05)
    m.put(body, m.vault(body, 0.88, 0.36, 0.1), "side")
    m.paint(m.slab(0, 0, 2.1, 0.66, 0.05), "main")
    m.put(m.slab(0, 0, 1.94, 0.32, 0.05), 0.58, "wood")
    for x in (-0.72, -0.24, 0.24, 0.72):
        m.put(m.box(x, 0, 0.12, 0.14), 0.64, "cream")


def coach(m: Car) -> None:
    """A pale ribbed roof between two painted sides."""
    _under(m, 2.5)
    body = m.slab(0, 0, 2.5, 0.9, 0.1)
    m.put(body, m.vault(body, 0.9, 0.4, 0.13), "steel")
    m.paint(body & (np.abs(m.v) > 0.27), "main")
    m.paint(body & (np.abs(m.v) > 0.38), "side")
    for x in (-0.76, 0.76):
        m.put(m.slab(x, 0, 0.42, 0.34, 0.04), 0.62, "cream")
        m.put(m.box(x, 0, 0.2, 0.16), 0.56, "deck")
    for x in (-0.3, 0, 0.3):
        m.put(m.box(x, 0, 0.05, 0.5), 0.57, "white")


def swift(m: Car) -> None:
    """A coach of the fast train."""
    _under(m, 2.6)
    body = m.slab(0, 0, 2.62, 0.9, 0.06)
    m.put(body, m.vault(body, 0.9, 0.4, 0.14), "white")
    m.paint(body & (np.abs(m.v) > 0.31), "main")
    m.paint(body & (np.abs(m.v) > 0.4), "side")
    m.paint(body & (np.abs(m.u) > 1.22), "deck")
    m.put(m.slab(-0.5, 0, 0.6, 0.26, 0.04), 0.6, "steel")
    m.put(m.slab(0.5, 0, 0.6, 0.26, 0.04), 0.6, "steel")


def van(m: Car) -> None:
    """A covered goods van."""
    _under(m, 2.1)
    body = m.slab(0, 0, 2.1, 0.9, 0.04)
    m.put(body, m.vault(body, 0.9, 0.36, 0.16), "rust")
    for x in (-0.84, -0.42, 0, 0.42, 0.84):
        m.put(m.box(x, 0, 0.05, 0.88) & body, m.height + 0.04, "rust")
    m.put(m.box(0, 0, 1.96, 0.14), 0.58, "wood")
    m.paint(m.box(0, 0, 0.36, 0.9) & body & (np.abs(m.v) > 0.3), "side")


def hopper(m: Car) -> None:
    """An open truck full of coal."""
    _under(m, 2.0)
    m.put(m.slab(0, 0, 2.02, 0.92, 0.05), 0.42, "side")
    m.paint(m.slab(0, 0, 2.02, 0.92, 0.05) & (np.abs(m.u) > 0.93), "main")
    m.rubble(m.box(0, 0, 1.8, 0.7), 0.24, 0.6, "coal", seed=4)
    m.put(m.box(0, 0, 0.08, 0.74), 0.5, "side")


def tanker(m: Car) -> None:
    """A tank on its frame, a hatch in the middle."""
    _under(m, 2.1, 0.7)
    m.put(m.box(0, 0, 2.06, 0.74), 0.12, "deck")
    m.tube(0, 0, 2.0, 0.4, "cream", nose=0.5, tail=0.5, lift=0.12)
    for x in (-0.55, 0.55):
        m.paint(m.box(x, 0, 0.14, 0.8), "main")
    m.put(m.box(0, 0, 0.5, 0.26), 0.56, "steel")
    m.put(m.disc(0, 0, 0.12), 0.64, "ink")


def _box(m: Car, x: float, long: float, material: str) -> None:
    where = m.slab(x, 0, long, 0.86, 0.02)
    # Corrugated: a ridge every other pixel.
    ridge = (np.floor((m.u - x) / 0.0833) % 2) * 0.035
    m.put(where, 0.6 + ridge, material)
    m.put(where & ~m.slab(x, 0, long - 0.12, 0.72, 0.01), 0.64, material)


def boxes(m: Car) -> None:
    """Containers on a flat truck."""
    _under(m, 2.5, 0.8)
    m.put(m.slab(0, 0, 2.5, 0.8, 0.03), 0.14, "deck")
    _box(m, -0.62, 1.16, "blue")
    _box(m, 0.62, 1.16, "yellow")


def boxes2(m: Car) -> None:
    _under(m, 2.5, 0.8)
    m.put(m.slab(0, 0, 2.5, 0.8, 0.03), 0.14, "deck")
    _box(m, -0.84, 0.74, "red")
    _box(m, 0.4, 1.6, "teal")


def timber(m: Car) -> None:
    """Trunks between posts."""
    _under(m, 2.3, 0.8)
    m.put(m.slab(0, 0, 2.3, 0.82, 0.03), 0.14, "deck")
    for y, z in ((-0.27, 0), (0.27, 0), (0, 0.02), (-0.14, 0.16), (0.14, 0.16)):
        m.tube(0.03 * np.sign(y + 0.01), y, 2.1, 0.14, "wood", nose=0.1, tail=0.1, lift=0.2 + z)
    for x in (-0.7, 0.7):
        m.put(m.box(x, 0, 0.07, 0.86), 0.56, "steel")


#: Name, model, how long it is between its couplings (tiles). The order of the
#: atlas columns; Trains.ts holds the same list (TrainAtlas.test.ts compares).
MODELS = (
    ("steam", steam, 2.72),
    ("tender", tender, 1.6),
    ("diesel", diesel, 3.0),
    ("electric", electric, 3.06),
    ("bullet", bullet, 3.4),
    ("saloon", saloon, 2.5),
    ("coach", coach, 2.7),
    ("swift", swift, 2.72),
    ("van", van, 2.3),
    ("hopper", hopper, 2.22),
    ("tanker", tanker, 2.28),
    ("boxes", boxes, 2.7),
    ("boxes2", boxes2, 2.7),
    ("timber", timber, 2.5),
)
