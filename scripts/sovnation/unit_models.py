"""SovNation's units, modelled from above (see unit_atlas.py).

A model paints heights and materials on the fine samples of one cell. `u` runs
forward (bow or nose at +1), `v` to starboard, both -1..1 across the cell, and
heights use the same unit. Later paint covers earlier paint.

What tells the units apart from afar is the outline; the owner's two colours
always cover the hull, the wings or the roof, and the rest is steel, glass and
cream so that they still read as machines.
"""

import numpy as np

# Name, and how much a sample of it counts when an atlas pixel picks one.
MATERIALS = (
    ("ink", 1.6),
    ("side", 1.0),  # the owner's border colour
    ("main", 1.15),  # the owner's territory colour
    ("steel", 1.0),
    ("deck", 1.0),  # dark steel
    ("cream", 1.7),
    ("glass", 1.8),
    ("hot", 2.0),  # the owner's colour, but it flashes: warheads, a retreat
    ("lamp", 2.6),  # a light, blinking
    ("flame", 2.0),  # an engine's fire
    ("prop", 1.4),  # a turning propeller
    ("wood", 1.1),
    ("spark", 2.4),  # electricity, never steady
)
_NAMES = [name for name, _ in MATERIALS]
INK = _NAMES.index("ink")


class Model:
    def __init__(self, u: np.ndarray, v: np.ndarray, thin: float):
        self.u, self.v = u, v
        self.height = np.zeros_like(u)
        self.material = np.full(u.shape, -1, np.int8)
        # The least width that still shows: finer things are widened to it.
        self.thin = thin

    def put(self, where, height, material: str) -> None:
        self.height = np.where(where, height, self.height)
        self.material = np.where(where, _NAMES.index(material), self.material).astype(np.int8)

    # --- shapes: masks over the samples -------------------------------

    def box(self, x, y, length, width, turn=0.0):
        """Centred on x, y; never thinner than what shows."""
        c, s = np.cos(turn), np.sin(turn)
        du, dv = self.u - x, self.v - y
        a, b = du * c + dv * s, -du * s + dv * c
        return (np.abs(a) <= max(length, self.thin) / 2) & (np.abs(b) <= max(width, self.thin) / 2)

    def disc(self, x, y, radius):
        radius = max(radius, self.thin * 0.55)
        return np.hypot(self.u - x, self.v - y) <= radius

    def ring(self, x, y, radius, width):
        return np.abs(np.hypot(self.u - x, self.v - y) - radius) <= max(width, self.thin) / 2

    def poly(self, points):
        """Inside a polygon, either winding."""
        inside = np.zeros(self.u.shape, bool)
        n = len(points)
        for i in range(n):
            (x0, y0), (x1, y1) = points[i], points[(i + 1) % n]
            crosses = (y0 > self.v) != (y1 > self.v)
            if y0 != y1:
                inside ^= crosses & (self.u < (x1 - x0) * (self.v - y0) / (y1 - y0) + x0)
        return inside

    def wings(self, points):
        """A shape and its mirror across the keel."""
        return self.poly(points) | self.poly([(x, -y) for x, y in points])

    def hull(self, stern, bow, width, *, sharp=2.2, start=0.35, square=0.16):
        """A ship's outline: how far in from its edge, 1 on the keel, <0 out."""
        t = (self.u - stern) / (bow - stern)
        taper = np.clip((t - start) / (1 - start), 0, 1)
        half = width / 2 * (1 - taper**sharp)
        aft = np.clip(1 - t / square, 0, 1)
        half = half * (1 - 0.34 * aft**2)
        inside = (t >= 0) & (t <= 1)
        return np.where(inside, 1 - np.abs(self.v) / np.maximum(half, 1e-4), -1.0)

    def tube(self, x, y, length, radius, material, *, nose=1.0, tail=0.6, lift=0.0, flat=1.0):
        """A round body along u: fuselages, missiles, submarines."""
        t = (self.u - (x - length / 2)) / length
        ends = np.ones_like(t)
        front, back = nose * radius * 2 / length, tail * radius * 2 / length
        if front > 0:
            k = np.clip((t - (1 - front)) / front, 0, 1)
            ends = ends * np.sqrt(np.clip(1 - k * k, 0, 1))
        if back > 0:
            k = np.clip((back - t) / back, 0, 1)
            ends = ends * np.sqrt(np.clip(1 - k * k * 0.85, 0, 1))
        r = np.maximum(radius * ends, 1e-4)
        q = (self.v - y) / r
        inside = (t >= 0) & (t <= 1) & (np.abs(q) <= 1)
        round_ = np.sqrt(np.clip(1 - q * q, 0, 1)) * r * flat
        self.put(inside, lift + round_, material)
        return inside


def _ship(m: Model, stern, bow, width, *, side, deck, rail=0.2, freeboard=0.07, **shape):
    """Hull sides in one material, the deck in another, rising to the bow."""
    k = m.hull(stern, bow, width, **shape)
    rise = np.clip((m.u - stern) / (bow - stern), 0, 1) ** 3 * 0.05
    m.put(k > 0, freeboard * np.clip(k / rail, 0, 1) + rise, side)
    m.put(k > rail, freeboard + rise, deck)
    return k


# -------------------------------------------------------------------- ships


def transport(m: Model) -> None:
    """Landing ship: an open well full of helmets, a ramp for a bow."""
    k = _ship(m, -0.86, 0.9, 0.5, side="main", deck="main", rail=0.24, sharp=3.4, start=0.5)
    well = (k > 0.34) & (m.u > -0.34) & (m.u < 0.52)
    m.put(well, 0.02, "deck")
    # The army on board, in ranks.
    for i, x in enumerate(np.arange(-0.24, 0.5, 0.15)):
        for y in (-0.1, 0.1) if i % 2 else (-0.13, 0.0, 0.13):
            m.put(m.disc(x, y, 0.045), 0.075, "cream")
    # The ramp, striped, and the bridge.
    m.put(m.box(0.62, 0, 0.05, 0.22), 0.12, "side")
    m.put(m.box(0.72, 0, 0.04, 0.14), 0.13, "side")
    m.put(m.box(-0.56, 0, 0.3, 0.3), 0.2, "steel")
    m.put(m.box(-0.43, 0, 0.05, 0.26), 0.21, "glass")
    m.put(m.box(-0.62, 0, 0.09, 0.1), 0.27, "side")


def trade_ship(m: Model) -> None:
    """Container ship: a chequer of boxes, a white bridge far aft."""
    _ship(m, -0.95, 0.96, 0.4, side="side", deck="deck", rail=0.16, sharp=3.6, start=0.6)
    colours = ("main", "cream", "wood", "main", "steel", "main", "cream", "wood")
    for i, x in enumerate(np.arange(-0.42, 0.66, 0.145)):
        for j, y in enumerate((-0.095, 0.0, 0.095)):
            if x > 0.55 and j != 1:
                continue
            tall = 0.1 + 0.035 * ((i * 5 + j * 3) % 3)
            m.put(m.box(x, y, 0.115, 0.078), tall, colours[(i * 3 + j * 5) % 8])
    m.put(m.box(-0.66, 0, 0.2, 0.32), 0.24, "cream")
    m.put(m.box(-0.57, 0, 0.04, 0.3), 0.25, "glass")
    m.put(m.box(-0.79, 0, 0.1, 0.12), 0.27, "main")
    m.put(m.box(0.8, 0, 0.05, 0.05), 0.2, "steel")


def _turret(m: Model, x, y, way, size, guns=2) -> None:
    for g in range(guns):
        off = (g - (guns - 1) / 2) * size * 0.75
        m.put(m.box(x + way * size * 1.55, y + off, size * 1.9, size * 0.24), 0.17, "ink")
    m.put(m.disc(x, y, size * 1.02), 0.13, "side")
    m.put(m.box(x + way * size * 0.1, y, size * 1.7, size * 1.35), 0.18, "main")


def warship(m: Model) -> None:
    """Destroyer: a blade of a hull, guns fore and aft, a radar mast."""
    _ship(m, -0.95, 0.97, 0.42, side="side", deck="steel", rail=0.26, sharp=2.3, start=0.34)
    # The owner's colour across the foredeck, and the missile cells.
    k = m.hull(-0.95, 0.97, 0.42, sharp=2.3, start=0.34)
    m.put((k > 0.26) & (m.u > 0.66) & (m.u < 0.76), 0.1, "main")
    _turret(m, 0.48, 0, 1, 0.088)
    for x in (0.29, 0.35):
        for y in (-0.045, 0.045):
            m.put(m.box(x, y, 0.04, 0.055), 0.085, "deck")
    # Bridge, mast, funnel, one storey over the other.
    m.put(m.box(0.05, 0, 0.34, 0.27), 0.15, "deck")
    m.put(m.box(0.08, 0, 0.21, 0.21), 0.23, "main")
    m.put(m.box(0.195, 0, 0.035, 0.21), 0.235, "glass")
    m.put(m.box(0.03, 0, 0.035, 0.3), 0.33, "ink")
    m.put(m.disc(0.03, 0, 0.032), 0.36, "lamp")
    # Boats on their davits, one on each side.
    for y in (-0.135, 0.135):
        m.put(m.box(-0.22, y, 0.14, 0.045), 0.12, "cream")
    m.put(m.box(-0.23, 0, 0.17, 0.14), 0.2, "side")
    m.put(m.box(-0.23, 0, 0.1, 0.06), 0.21, "ink")
    # After gun and the helicopter pad.
    _turret(m, -0.45, 0, -1, 0.075)
    m.put(m.ring(-0.76, 0, 0.1, 0.03), 0.071, "cream")
    m.put(m.disc(-0.76, 0, 0.03), 0.071, "cream")


def _parked_jet(m: Model, x, y, turn, size=0.1) -> None:
    c, s = np.cos(turn), np.sin(turn)

    def at(points):
        return [(x + (a * c - b * s) * size, y + (a * s + b * c) * size) for a, b in points]

    m.put(m.poly(at([(1, 0), (-0.5, 0.85), (-0.75, 0.85), (-0.5, 0), (-0.75, -0.85), (-0.5, -0.85)])), 0.2, "main")
    m.put(m.box(x, y, size * 1.7, size * 0.3, turn), 0.215, "side")


def carrier(m: Model) -> None:
    """Aircraft carrier: a town of steel. Angled runway to port, the island to
    starboard, jets lined up along the edge."""
    outline = [
        (-0.95, -0.2), (-0.9, -0.25), (-0.5, -0.27), (-0.36, -0.36), (0.3, -0.36),
        (0.52, -0.23), (0.86, -0.19), (0.965, -0.1), (0.965, 0.1), (0.86, 0.19),
        (0.42, 0.21), (0.34, 0.27), (-0.62, 0.27), (-0.68, 0.22), (-0.95, 0.2),
    ]
    deck = m.poly(outline)
    m.put(deck, 0.17, "side")
    # The flight deck, inside a rim of the owner's colour.
    c, inner = 0.02, 0.92
    m.put(m.poly([(c + (x - c) * 0.965, y * inner) for x, y in outline]), 0.17, "deck")
    # The angled landing strip, edged in the owner's colour, dashes in cream.
    turn = -0.16
    m.put(m.box(-0.2, -0.09, 1.36, 0.23, turn) & deck, 0.171, "side")
    m.put(m.box(-0.2, -0.09, 1.34, 0.17, turn) & deck, 0.172, "deck")
    for i in range(6):
        d = -0.56 + i * 0.22
        m.put(m.box(-0.2 + d * np.cos(turn), -0.09 + d * np.sin(turn), 0.12, 0.022, turn) & deck, 0.173, "cream")
    # Two catapults at the bow.
    for y in (-0.085, 0.045):
        m.put(m.box(0.66, y, 0.5, 0.02), 0.173, "cream")
    # The owner's number panel, forward and aft.
    m.put(m.box(0.88, -0.02, 0.07, 0.24), 0.173, "main")
    m.put(m.box(-0.87, 0.02, 0.06, 0.3), 0.173, "main")
    # Lifts.
    for x in (0.3, -0.42):
        m.put(m.box(x, 0.21, 0.15, 0.1), 0.174, "steel")
    # The island.
    m.put(m.box(-0.06, 0.205, 0.34, 0.115), 0.3, "steel")
    m.put(m.box(0.0, 0.205, 0.19, 0.1), 0.4, "main")
    m.put(m.box(0.1, 0.205, 0.03, 0.1), 0.41, "glass")
    m.put(m.box(-0.13, 0.205, 0.09, 0.07), 0.37, "side")
    m.put(m.box(0.0, 0.205, 0.03, 0.17), 0.5, "ink")
    m.put(m.disc(0.0, 0.205, 0.027), 0.52, "lamp")
    # Jets, parked nose in along the starboard edge and aft.
    for x in (0.46, 0.58, 0.7):
        _parked_jet(m, x, 0.14, -2.2)
    for x in (-0.58, -0.7, -0.82):
        _parked_jet(m, x, 0.17, -1.9)
    _parked_jet(m, 0.2, 0.1, 0.0)


def submarine(m: Model) -> None:
    """On the surface: a long back, the sail with its planes, missile hatches."""
    m.put(m.wings([(-0.93, 0.02), (-0.86, 0.17), (-0.78, 0.17), (-0.74, 0.02)]), 0.03, "side")
    m.tube(0.0, 0, 1.84, 0.125, "side", nose=1.6, tail=3.2, flat=0.9)
    # The owner's band round the hull, and a flat walkway.
    body = m.material >= 0
    m.put(body & (np.abs(m.u - 0.62) < 0.05), m.height + 0.002, "main")
    m.put(m.box(-0.1, 0, 1.2, 0.09), 0.115, "deck")
    for i in range(5):
        for y in (-0.034, 0.034):
            m.put(m.disc(-0.47 + i * 0.115, y, 0.03), 0.12, "steel")
    m.put(m.box(0.3, 0, 0.07, 0.36), 0.2, "side")
    m.tube(0.28, 0, 0.3, 0.06, "main", nose=1.0, tail=1.6, lift=0.2, flat=0.4)
    m.put(m.disc(0.31, 0, 0.026), 0.29, "lamp")
    m.put(m.box(-0.88, 0, 0.1, 0.03), 0.16, "main")


# ------------------------------------------------------------------- planes


def cargo_plane(m: Model) -> None:
    """Airliner: swept wings, four engines, a tail in the owner's colour."""
    m.put(m.wings([(0.26, 0.05), (-0.2, 0.88), (-0.33, 0.88), (-0.14, 0.05)]), 0.07, "steel")
    m.put(m.wings([(-0.12, 0.72), (-0.2, 0.88), (-0.33, 0.88), (-0.28, 0.72)]), 0.08, "main")
    for x, y in ((0.13, 0.32), (-0.03, 0.6)):
        for s in (-1, 1):
            m.put(m.box(x, y * s, 0.17, 0.075), 0.1, "side")
    m.put(m.wings([(-0.62, 0.03), (-0.82, 0.33), (-0.92, 0.33), (-0.82, 0.03)]), 0.09, "main")
    m.tube(0.0, 0, 1.76, 0.105, "cream", nose=1.8, tail=3.4, lift=0.06)
    m.put(m.box(0.72, 0, 0.05, 0.12), 0.17, "glass")
    m.put(m.box(-0.74, 0, 0.26, 0.035), 0.24, "main")
    m.put(m.box(0.1, 0, 0.9, 0.028), 0.172, "main")


def fighter_jet(m: Model) -> None:
    """Delta dart with twin fins and two burning engines."""
    m.put(m.box(-0.84, -0.085, 0.16, 0.08) | m.box(-0.84, 0.085, 0.16, 0.08), 0.03, "flame")
    m.put(m.wings([(0.32, 0.06), (-0.42, 0.74), (-0.6, 0.74), (-0.52, 0.06)]), 0.07, "main")
    m.put(m.wings([(-0.34, 0.66), (-0.42, 0.74), (-0.6, 0.74), (-0.57, 0.6)]), 0.08, "side")
    m.put(m.wings([(-0.52, 0.08), (-0.74, 0.36), (-0.86, 0.36), (-0.74, 0.08)]), 0.08, "side")
    m.put(m.box(-0.4, 0, 0.72, 0.28), 0.1, "side")
    m.tube(0.12, 0, 1.56, 0.095, "steel", nose=5.0, tail=0.0, lift=0.06)
    m.put(m.box(0.36, 0, 0.26, 0.075), 0.18, "glass")
    m.put(m.box(-0.5, -0.13, 0.3, 0.035) | m.box(-0.5, 0.13, 0.3, 0.035), 0.25, "main")


def bomber(m: Model) -> None:
    """Flying wing: nothing else in the sky has this outline."""
    m.put(
        m.poly(
            [
                (0.62, 0), (-0.3, 0.94), (-0.46, 0.92), (-0.28, 0.6), (-0.52, 0.38),
                (-0.3, 0.2), (-0.56, 0), (-0.3, -0.2), (-0.52, -0.38), (-0.28, -0.6),
                (-0.46, -0.92), (-0.3, -0.94),
            ]
        ),
        0.07,
        "side",
    )
    # Its leading edges carry the owner's colour.
    m.put(m.wings([(0.62, 0), (-0.3, 0.94), (-0.38, 0.93), (0.47, 0.0)]), 0.08, "main")
    m.tube(0.04, 0, 1.06, 0.15, "side", nose=2.2, tail=2.4, lift=0.05, flat=0.9)
    m.put(m.box(0.32, 0, 0.09, 0.15), 0.21, "glass")
    for y in (-0.26, 0.26):
        m.put(m.box(-0.02, y, 0.3, 0.12), 0.13, "deck")
        m.put(m.box(-0.38, y * 0.85, 0.07, 0.09), 0.06, "flame")
    m.put(m.box(-0.22, 0, 0.34, 0.04), 0.2, "main")


def transport_plane(m: Model) -> None:
    """Airlift: a high straight wing, four propellers, a wide tail."""
    m.put(m.wings([(-0.68, 0.02), (-0.74, 0.44), (-0.92, 0.44), (-0.92, 0.02)]), 0.08, "main")
    m.tube(0.0, 0, 1.8, 0.15, "steel", nose=1.3, tail=2.6, lift=0.03)
    m.put(m.box(0.7, 0, 0.07, 0.18), 0.19, "glass")
    m.put(m.wings([(0.3, 0), (0.22, 0.92), (0.02, 0.92), (-0.02, 0)]), 0.21, "main")
    m.put(m.wings([(0.236, 0.74), (0.22, 0.92), (0.02, 0.92), (0.03, 0.74)]), 0.212, "side")
    for y in (-0.62, -0.32, 0.32, 0.62):
        m.put(m.box(0.27, y, 0.3, 0.085), 0.25, "side")
        m.put(m.box(0.45, y, 0.035, 0.25), 0.26, "prop")
    m.put(m.box(-0.78, 0, 0.24, 0.05), 0.3, "side")


# ------------------------------------------------------- bombs and missiles


def atom_bomb(m: Model) -> None:
    """A fat bomb, big square fins and one hot band."""
    m.put(m.box(-0.72, 0, 0.3, 0.12), 0.05, "flame")
    m.put(m.wings([(-0.2, 0.05), (-0.42, 0.36), (-0.66, 0.36), (-0.62, 0.05)]), 0.07, "side")
    m.tube(0.02, 0, 1.24, 0.24, "main", nose=1.3, tail=1.9, lift=0.02)
    m.put(m.box(-0.5, 0, 0.12, 0.5), 0.15, "side")
    m.put(m.box(0.12, 0, 0.09, 0.44), 0.265, "hot")
    m.tube(0.52, 0, 0.26, 0.13, "steel", nose=1.2, tail=0, lift=0.03)


def hydrogen_bomb(m: Model) -> None:
    """Twice the bomb: a cream casing, two hot bands, four fins."""
    m.put(m.box(-0.86, 0, 0.26, 0.2), 0.05, "flame")
    m.put(m.wings([(-0.32, 0.08), (-0.56, 0.46), (-0.84, 0.46), (-0.76, 0.08)]), 0.09, "main")
    m.tube(0.05, 0, 1.6, 0.29, "cream", nose=1.5, tail=1.5, lift=0.02)
    m.put(m.box(-0.62, 0, 0.13, 0.6), 0.2, "side")
    for x in (-0.12, 0.12):
        m.put(m.box(x, 0, 0.1, 0.55), 0.315, "hot")
    m.tube(0.68, 0, 0.34, 0.18, "side", nose=1.4, tail=0, lift=0.03)
    m.put(m.box(-0.42, 0, 0.16, 0.05), 0.4, "side")


def mirv(m: Model) -> None:
    """The dearest thing in the game: a great rocket between two boosters,
    three hot bands under a long nose."""
    for y in (-0.33, 0.33):
        m.put(m.box(-0.84, y, 0.2, 0.13), 0.05, "flame")
    m.put(m.box(-0.9, 0, 0.16, 0.24), 0.05, "flame")
    m.put(m.wings([(-0.42, 0.1), (-0.66, 0.56), (-0.8, 0.56), (-0.76, 0.1)]), 0.07, "main")
    for y in (-0.33, 0.33):
        m.tube(-0.28, y, 0.94, 0.115, "cream", nose=2.4, tail=0, lift=0.03)
        m.put(m.box(-0.62, y, 0.07, 0.22), 0.16, "side")
        m.put(m.box(-0.12, y, 0.05, 0.22), 0.16, "main")
        m.put(m.box(-0.36, y * 0.68, 0.06, 0.12), 0.1, "ink")
    m.tube(-0.32, 0, 1.0, 0.21, "side", nose=0, tail=0, lift=0.04)
    m.tube(0.52, 0, 0.88, 0.21, "main", nose=3.4, tail=0, lift=0.045)
    m.tube(0.86, 0, 0.2, 0.065, "hot", nose=2.4, tail=0, lift=0.2)
    for x in (0.12, 0.24, 0.36):
        m.put(m.box(x, 0, 0.055, 0.41), 0.265, "hot")
    m.put(m.box(-0.36, 0, 0.09, 0.42), 0.262, "cream")
    m.put(m.box(-0.7, 0, 0.08, 0.42), 0.262, "main")


def cruise_missile(m: Model) -> None:
    """A submarine's missile: thin, stub wings, skimming the waves."""
    m.put(m.box(-0.78, 0, 0.3, 0.1), 0.04, "flame")
    m.put(m.wings([(0.1, 0.05), (-0.1, 0.5), (-0.26, 0.5), (-0.2, 0.05)]), 0.08, "side")
    m.put(m.wings([(-0.46, 0.05), (-0.58, 0.28), (-0.7, 0.28), (-0.66, 0.05)]), 0.08, "side")
    m.tube(0.06, 0, 1.5, 0.115, "main", nose=2.6, tail=0.4, lift=0.03)
    m.put(m.box(0.42, 0, 0.09, 0.22), 0.155, "hot")
    m.put(m.box(-0.3, 0, 0.5, 0.03), 0.16, "cream")


def emp_missile(m: Model) -> None:
    """The one that switches a building off: a heavy head wound in live coils
    on a thin steel body, a tail like an arrow's."""
    m.put(m.box(-0.8, 0, 0.26, 0.1), 0.04, "flame")
    m.put(m.wings([(-0.34, 0.04), (-0.6, 0.38), (-0.76, 0.38), (-0.64, 0.04)]), 0.08, "side")
    m.put(m.wings([(0.02, 0.05), (-0.08, 0.26), (-0.18, 0.26), (-0.16, 0.05)]), 0.08, "side")
    m.tube(-0.12, 0, 1.12, 0.09, "steel", nose=0.2, tail=0.3, lift=0.04)
    m.put(m.box(-0.36, 0, 0.16, 0.18), 0.15, "main")
    # Its head: broad, blunt, in the owner's colour, three coils round it.
    m.tube(0.52, 0, 0.72, 0.17, "main", nose=1.5, tail=0.7, lift=0.05)
    for x, w in ((0.3, 0.3), (0.47, 0.36), (0.64, 0.3)):
        m.put(m.box(x, 0, 0.06, w), 0.24, "spark")
    m.put(m.disc(0.8, 0, 0.05), 0.22, "spark")


def sam_missile(m: Model) -> None:
    """Interceptor: a needle and its fins."""
    m.put(m.box(-0.74, 0, 0.36, 0.13), 0.04, "flame")
    m.put(m.wings([(-0.2, 0.05), (-0.46, 0.34), (-0.62, 0.34), (-0.56, 0.05)]), 0.08, "side")
    m.tube(0.08, 0, 1.36, 0.11, "cream", nose=3.2, tail=0, lift=0.03)
    m.put(m.box(0.2, 0, 0.1, 0.22), 0.15, "main")


def shell(m: Model) -> None:
    """A round in flight."""
    m.tube(0.0, 0, 0.62, 0.17, "lamp", nose=1.6, tail=0.4)


def mirv_warhead(m: Model) -> None:
    """A cone falling white hot."""
    m.put(m.poly([(-0.95, 0), (-0.3, 0.2), (-0.3, -0.2)]), 0.03, "flame")
    m.tube(0.14, 0, 0.92, 0.23, "hot", nose=3.4, tail=0, lift=0.03)
    m.put(m.box(-0.24, 0, 0.12, 0.44), 0.2, "ink")


# -------------------------------------------------------------- on the land


def army(m: Model) -> None:
    """A column on the march behind its banner."""
    for i, x in enumerate(np.arange(-0.72, 0.3, 0.22)):
        for y in (-0.42, -0.14, 0.14, 0.42):
            m.put(m.disc(x + (0.04 if i % 2 else 0), y, 0.095), 0.06, "main")
            m.put(m.disc(x + 0.02, y, 0.05), 0.1, "cream")
    m.put(m.box(0.52, 0, 0.05, 0.9), 0.12, "ink")
    m.put(m.poly([(0.55, -0.44), (0.86, -0.3), (0.78, 0), (0.86, 0.3), (0.55, 0.44)]), 0.14, "main")
    m.put(m.box(0.66, 0, 0.07, 0.62), 0.145, "cream")


# Cars run two tiles apart: as long as that, and barely wider than the track.


def _wagon(m: Model, body: str) -> None:
    m.put(m.box(0, 0, 0.78, 0.09), 0.04, "ink")  # the couplings
    m.put(m.box(0, 0, 0.66, 0.36), 0.1, body)


def train_engine(m: Model) -> None:
    """Locomotive: a long nose with its lamp, a chimney, a cab."""
    m.put(m.box(-0.1, 0, 0.94, 0.09), 0.04, "ink")
    m.put(m.poly([(0.36, -0.18), (0.56, 0), (0.36, 0.18)]), 0.08, "cream")
    m.put(m.box(-0.02, 0, 0.78, 0.38), 0.09, "side")
    m.tube(0.1, 0, 0.62, 0.15, "main", nose=0.5, tail=0, lift=0.08)
    m.put(m.box(-0.29, 0, 0.26, 0.4), 0.24, "side")
    m.put(m.box(-0.29, 0, 0.16, 0.24), 0.26, "main")
    m.put(m.disc(0.27, 0, 0.07), 0.3, "ink")
    m.put(m.box(0.06, 0, 0.05, 0.3), 0.24, "cream")
    m.put(m.disc(0.44, 0, 0.05), 0.2, "lamp")


def train_carriage(m: Model) -> None:
    """A coach: a pale roof between two rows of windows."""
    _wagon(m, "side")
    m.put(m.box(0, 0, 0.58, 0.2), 0.16, "main")
    for x in (-0.17, 0, 0.17):  # its vents: a stripe would be all one sees from afar
        m.put(m.box(x, 0, 0.05, 0.05), 0.18, "cream")


def train_carriage_loaded(m: Model) -> None:
    """An open truck and its load."""
    _wagon(m, "deck")
    for x, load in ((-0.19, "main"), (0.0, "wood"), (0.19, "cream")):
        m.put(m.box(x, 0, 0.17, 0.26), 0.2, load)


# ----------------------------------------- what stands on a medal, from afar


def warship_sign(m: Model) -> None:
    m.put(m.hull(-0.95, 1.0, 0.56, sharp=1.8, start=0.4) > 0, 0, "cream")
    for x, r in ((0.42, 0.13), (-0.02, 0.17), (-0.5, 0.13)):
        m.put(m.disc(x, 0, r), 0, "ink")


def carrier_sign(m: Model) -> None:
    m.put(
        m.poly([(-1, -0.36), (-0.3, -0.52), (0.4, -0.52), (0.6, -0.34), (1, -0.24),
                (1, 0.24), (0.7, 0.42), (-1, 0.42)]),
        0,
        "cream",
    )
    m.put(m.box(-0.14, -0.12, 1.5, 0.12, -0.17), 0, "ink")
    m.put(m.box(0.02, 0.28, 0.42, 0.17), 0, "ink")


def submarine_sign(m: Model) -> None:
    m.put(m.box(-0.84, 0, 0.16, 0.7), 0, "cream")
    m.tube(0, 0, 1.9, 0.19, "cream", nose=1.4, tail=3.0)
    m.put(m.box(0.28, 0, 0.17, 0.66), 0, "cream")


def bomber_sign(m: Model) -> None:
    m.put(m.poly([(0.7, 0), (-0.36, 1.0), (-0.66, 0.9), (-0.26, 0.42), (-0.66, 0),
                  (-0.26, -0.42), (-0.66, -0.9), (-0.36, -1.0)]), 0, "cream")


def airlift_sign(m: Model) -> None:
    m.tube(0, 0, 1.9, 0.17, "cream", nose=1.2, tail=1.4)
    m.put(m.box(0.22, 0, 0.3, 1.9), 0, "cream")
    m.put(m.box(-0.76, 0, 0.24, 0.86), 0, "cream")


# In the order of UNIT_ORDER (UnitPass.ts): name, model, and the sign on its
# medal when it is to be seen from afar. Civilians, troop boats and fighters
# stay discreet.
MODELS = (
    ("transport", transport, None),
    ("trade", trade_ship, None),
    ("warship", warship, warship_sign),
    ("carrier", carrier, carrier_sign),
    ("submarine", submarine, submarine_sign),
    ("cargo", cargo_plane, None),
    ("fighter", fighter_jet, None),
    ("bomber", bomber, bomber_sign),
    ("airlift", transport_plane, airlift_sign),
    ("atom", atom_bomb, None),
    ("hydrogen", hydrogen_bomb, None),
    ("mirv", mirv, None),
    ("cruise", cruise_missile, None),
    ("emp", emp_missile, None),
    ("sam", sam_missile, None),
    ("shell", shell, None),
    ("warhead", mirv_warhead, None),
    ("army", army, None),
    ("engine", train_engine, None),
    ("carriage", train_carriage, None),
    ("loaded", train_carriage_loaded, None),
)
