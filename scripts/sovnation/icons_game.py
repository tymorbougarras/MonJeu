"""The icons of what is on the map and in the orders: units, buildings,
resources, attacks, influences, and the build bar's categories.

One solid silhouette each, the same in the three styles of the interface and
on the map (render/gl/passes/StructureTokens.ts takes them from the atlas that
icon_atlas.mjs makes). Drawn with icon_kit.py: read its rules first.

Writes resources/images/sov/<name>.svg, and the same drawing over the old
OpenFront files that some screens still load by name.

Run: pip install shapely, then
     python3 scripts/sovnation/icons_game.py && node scripts/sovnation/icon_atlas.mjs
"""

from pathlib import Path

from icon_kit import (
    EMPTY,
    Geo,
    arc,
    both,
    circ,
    ell,
    join,
    line,
    mirror,
    move,
    over,
    path,
    poly,
    report,
    rr,
    shift_to_centre,
    soft,
    star,
    turn,
    waves,
    write,
    zoom,
)

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/images/sov"


# ---- pieces several icons share ------------------------------------------------
def missile(cx: float, top: float, h: float, w: float, fin: float = 0.62) -> Geo:
    """A missile that goes up: pointed nose, straight body, two swept fins."""
    b, s = top + h, w / 2
    f = w * fin
    body = path(
        f"M{cx} {top} C{cx + s * 0.85} {top + w * 0.55} {cx + s} {top + w * 1.0} {cx + s} {top + w * 1.5}"
        f" V{b} H{cx - s} V{top + w * 1.5}"
        f" C{cx - s} {top + w * 1.0} {cx - s * 0.85} {top + w * 0.55} {cx} {top} Z"
    )
    fins = both(
        poly(
            (cx + s - 1, b - w * 1.35),
            (cx + s + f, b - w * 0.45),
            (cx + s + f, b + w * 0.22),
            (cx + s - 1, b - w * 0.12),
            r=0.5,
        ),
        cx,
    )
    return join(body, fins)


def bomb(cx: float, tip: float, h: float, w: float) -> Geo:
    """A free-falling bomb, nose down at `tip`: round body, box of tail fins."""
    s, top = w / 2, tip - h
    body = path(
        f"M{cx} {tip} C{cx - s * 0.7} {tip - h * 0.03} {cx - s} {tip - h * 0.2} {cx - s} {tip - h * 0.38}"
        f" C{cx - s} {tip - h * 0.58} {cx - s * 0.5} {tip - h * 0.68} {cx - s * 0.4} {tip - h * 0.86}"
        f" H{cx + s * 0.4} C{cx + s * 0.5} {tip - h * 0.68} {cx + s} {tip - h * 0.58} {cx + s} {tip - h * 0.38}"
        f" C{cx + s} {tip - h * 0.2} {cx + s * 0.7} {tip - h * 0.03} {cx} {tip} Z"
    )
    fins = poly(
        (cx - s, top),
        (cx + s, top),
        (cx + s, top + h * 0.21),
        (cx + s * 0.34, top + h * 0.38),
        (cx - s * 0.34, top + h * 0.38),
        (cx - s, top + h * 0.21),
        r=w * 0.035,
    )
    slot = max(1.9, w * 0.1)
    fins -= both(rr(cx + s * 0.5 - slot / 2, top - 2, slot, h * 0.19 + 2, slot / 2), cx) if w > 12 else rr(cx - 1, top - 2, 2, h * 0.18 + 2, 1)
    return join(body, fins)


def helmet(cx: float, y: float, w: float) -> Geo:
    """A soldier's helmet, its brim at `y`."""
    s = w / 2
    h = w * 0.5
    return path(
        f"M{cx - s} {y} C{cx - s * 0.92} {y - h * 0.22} {cx - s * 0.8} {y - h * 0.2} {cx - s * 0.8} {y - h * 0.42}"
        f" C{cx - s * 0.8} {y - h * 1.42} {cx + s * 0.8} {y - h * 1.42} {cx + s * 0.8} {y - h * 0.42}"
        f" C{cx + s * 0.8} {y - h * 0.2} {cx + s * 0.92} {y - h * 0.22} {cx + s} {y} Z",
        r=w * 0.03,
    )


def line_ring(cx, cy, r, w):
    return circ(cx, cy, r + w / 2) - circ(cx, cy, r - w / 2)


def soldier() -> Geo:
    """Helmet, head and shoulders, facing us; the whole square."""
    head = join(
        helmet(24, 19.6, 33),
        path("M14.4 17 H33.6 V22 C33.6 29.6 29.6 33.4 24 33.4 C18.4 33.4 14.4 29.6 14.4 22 Z", r=0.8),
    )
    chest = path("M2.4 46.6 C2.4 37 8 33 16 31.4 H32 C40 33 45.6 37 45.6 46.6 Z", r=1)
    return over(chest, head, 2.6)


def trefoil(cx, cy, hub, r_in, r_out) -> Geo:
    """The three blades of radioactivity."""
    import math

    from shapely.geometry import Polygon

    out = circ(cx, cy, hub)
    for k in range(3):
        a0, a1 = (math.radians(-90 + k * 120 + d) for d in (-30, 30))
        far = 3 * r_out
        wedge = Polygon(
            [
                (cx, cy),
                (cx + far * math.cos(a0), cy + far * math.sin(a0)),
                (cx + far * math.cos(a1), cy + far * math.sin(a1)),
            ]
        )
        ring = circ(cx, cy, r_out).difference(circ(cx, cy, r_in))
        out = join(out, soft(wedge.intersection(ring), 0.5, 0))
    return out


SHIELD = "M24 1.5 C29 5.5 36 7.6 43 8 V22 C43 34 35.5 42 24 46.5 C12.5 42 5 34 5 22 V8 C12 7.6 19 5.5 24 1.5 Z"

ICONS: dict[str, Geo] = {}
WIDEST = 46.0  # no drawing is larger: one unit of air on each side


def icon(name: str, lean: tuple[float, float] = (0, 0), kept: bool = False):
    """Registers a drawing under its name, centred in its square. A `kept`
    one is as it was drawn first: moved, never resized."""

    def add(draw):
        shape = draw()
        if not kept:
            x0, y0, x1, y1 = shape.bounds
            shape = zoom(shape, min(1, WIDEST / max(x1 - x0, y1 - y0)))
        shape = move(shape, *shift_to_centre(shape, lean))
        ICONS[name] = shape
        return draw

    return add


# ---- economy ----------------------------------------------------------------
@icon("city")
def _():
    left = rr(1.5, 21, 13, 25.5, 1.6)
    left -= join(rr(4.6, 26, 6.8, 3.6, 0.8), rr(4.6, 33.6, 6.8, 3.6, 0.8))
    mid = join(rr(17, 8.5, 14.4, 38, 1.6), rr(20, 1.5, 8.4, 9, 1.4))
    mid -= join(*(rr(x, y, 3.2, 4.6, 0.8) for x in (20, 25.2) for y in (13.4, 22.4)))
    mid -= rr(21.5, 34.4, 5.4, 13, 1.2)
    right = poly((33.9, 20), (46.5, 13.4), (46.5, 46.5), (33.9, 46.5), r=1.4)
    right -= join(rr(37, 25, 6.4, 3.6, 0.8), rr(37, 32.6, 6.4, 3.6, 0.8))
    return join(left, mid, right)


@icon("farm")
def _():
    barn = poly((1.5, 46), (1.5, 23.5), (7, 12.5), (17.2, 5.5), (27.4, 12.5), (32.9, 23.5), (32.9, 46), r=1.6)
    door = rr(9.4, 28, 15.6, 19, 1.4)
    barn -= door
    barn = join(barn, line("M11 29.6 L23.4 45 M23.4 29.6 L11 45", 2.8).intersection(door))
    barn -= circ(17.2, 18.4, 3.3)
    silo = join(rr(35.4, 17.6, 11.2, 28.4, 1.4), path("M35.4 19 C35.4 9.4 46.6 9.4 46.6 19 Z"))
    silo -= rr(35, 22.6, 12, 2.6)
    return join(barn, silo)


@icon("factory")
def _():
    """A station: the front of an engine under the vault of its hall."""
    vault = path("M1.5 46.5 V24.5 C1.5 9.5 11 1.5 24 1.5 C37 1.5 46.5 9.5 46.5 24.5 V46.5 Z")
    vault -= path("M6.6 47 V24.5 C6.6 12.6 13.6 6.6 24 6.6 C34.4 6.6 41.4 12.6 41.4 24.5 V47 Z")
    train = join(rr(13, 13.6, 22, 24.8, 5.4), rr(10.4, 32, 27.2, 6.4, 1.8))
    train -= rr(17, 18, 14, 7, 1.6)
    train -= circ(24, 30.4, 2.7)
    rails = both(poly((14.6, 40.8), (20, 40.8), (17.4, 46.5), (10.6, 46.5), r=0.8))
    return join(vault, train, rails)


@icon("port")
def _():
    ring = circ(24, 8.2, 6.7) - circ(24, 8.2, 2.7)
    shank = rr(21.3, 13, 5.4, 32, 2)
    stock = rr(12, 18, 24, 5.4, 2.7)
    arms = arc(24, 24.6, 18, 12, 168, 5.6)
    fluke = poly((0.6, 32.6), (6.6, 20.6), (14.6, 31), r=1)
    return join(ring, shank, stock, arms, both(fluke))


AIRLINER = join(
    path(
        "M24 1.2 C27.4 1.2 28.7 6 28.7 11 V17.4 L46.6 29.6 V34.8 L28.7 29.4 V37.4 L35.4 42.4 V46.8"
        " L24 43.6 L12.6 46.8 V42.4 L19.3 37.4 V29.4 L1.4 34.8 V29.6 L19.3 17.4 V11 C19.3 6 20.6 1.2 24 1.2 Z",
        r=0.9,
    ),
    both(rr(9.6, 19.4, 4.6, 8.6, 2.3)),
)


@icon("airport")
def _():
    return AIRLINER


# ---- defence ------------------------------------------------------------------
@icon("defense-post")
def _():
    # A watchtower: who holds the border sees them come.
    roof = poly((5, 11), (24, 1.5), (43, 11), r=1.2)
    cabin = join(rr(10.4, 13.4, 27.2, 13, 1.2), rr(6.6, 23.4, 34.8, 4.8, 1.6))
    cabin -= rr(15, 16.2, 18, 4.8, 1)
    legs = both(line("M14.6 28 L8.8 47", 5.2, cap="flat"))
    brace = both(line("M12 34 L36.6 43.6", 3.2))
    legs = join(legs, brace) - rr(0, 46.6, 48, 6) - rr(0, 0, 48, 28)
    return join(roof, cabin, legs)


@icon("coastal-battery")
def _():
    # A heavy gun on the shore, the sea in front of it.
    shore = path("M1.4 46.4 V31 C1.4 29.8 2.2 29 3.4 29 H21.6 C25.4 29 23.4 35.4 26 39 C27.6 41.2 28 43.4 28 46.4 Z", r=1)
    dome = path("M2.4 26.4 C2.4 17.4 7.2 12.6 13.2 12.6 C19.2 12.6 24 17.4 24 26.4 Z", r=1)
    gun = join(line("M14 18.6 L41 6.4", 6, cap="flat"), line("M38 7.8 L45.2 4.5", 9.4, cap="flat"))
    dome -= rr(6.6, 20.6, 7, 2.8, 1.4)
    sea = join(waves(31.6, 45.4, 36.2, 1.8, 1, 4), waves(31.6, 45.4, 44, 1.8, 1, 4))
    return join(shore, soft(join(dome, gun), 0.6), sea)


@icon("sam-launcher")
def _():
    # A missile on its ramp, aimed at the sky.
    rocket = turn(missile(24, -4.4, 46, 9.6, 0.5), 48, 24, 19)
    foot = poly((20, 42), (24, 24), (30, 19), (36, 42), r=1)
    base = rr(9, 39.4, 36, 7.2, 2.4)
    return over(join(foot, base), rocket, 2.4)


# ---- forces --------------------------------------------------------------------
@icon("warship")
def _():
    hull = poly((1.2, 30.6), (30, 30.6), (46.8, 26.4), (41, 43), (6.6, 43), r=1.2)
    hull -= rr(9.4, 35.4, 26, 2.6, 1.3)
    house = poly((6.6, 28.2), (6.6, 21.6), (11, 21.6), (12.6, 13), (23.4, 13), (25, 21.6), (27.4, 28.2), r=0.9)
    house -= rr(14.6, 16.2, 7, 2.8, 0.8)
    mast = join(rr(17.4, 2, 3, 12, 1), poly((19.4, 2), (19.4, 10.4), (7.4, 6.2), r=0.5))
    gun = join(path("M29.4 28.2 C29.4 22.8 32 20.6 35 20.6 C38 20.6 40 22.2 40.4 25.6 Z", r=0.6), line("M36 22.4 L45.4 16", 3.8))
    return join(hull, house, mast, gun)


# A jet that takes off, seen from the side, 24 long.
JET = join(
    path("M0 0 C6 -3.4 14 -3.6 24 0 C16 3 6 3.4 0 2.6 Z", r=0.4),
    poly((0.4, 1), (-2.4, -8), (2, -8), (8, -1), r=0.5),
    poly((8, 0.6), (17, 0.6), (6.4, 8), (3.4, 8), r=0.5),
)


@icon("carrier")
def _():
    # The flat deck, its tower, a plane that leaves.
    ship = poly((1.2, 27), (37, 27), (46.8, 22.6), (46.8, 29), (38.6, 34.4), (36, 43.4), (10.4, 43.4), (6.6, 34.4), (1.2, 32), r=0.9)
    ship -= rr(10.6, 33.2, 23, 2.6, 1.3)
    tower = join(poly((6.4, 24.6), (7.8, 14), (17.2, 14), (18.6, 24.6), r=0.8), rr(12.4, 4, 3, 11, 1), poly((14.4, 4), (14.4, 11.6), (4, 7.8), r=0.5))
    tower -= rr(9.6, 17, 6, 2.6, 0.8)
    jet = move(turn(JET, -20, 0, 0), 23.6, 14.6)
    return join(ship, tower, jet)


@icon("submarine")
def _():
    hull = path("M5.4 32 C10 25.4 16 23.6 23 23.6 H35 C42.4 23.6 46.8 27.2 46.8 32 C46.8 36.8 42.4 40.4 35 40.4 H23 C16 40.4 10 38.6 5.4 32 Z", r=0.8)
    sail = path("M20.6 25 L22.4 14.8 C22.7 13.2 23.6 12.4 25.2 12.4 H30 C33 12.4 34.6 14.6 34.6 17.6 V25 Z", r=0.8)
    scope = line("M27 13 V6.4 H32.6", 3.2)
    tail = join(poly((1.2, 21.4), (6.4, 21.4), (13.6, 32), (6.4, 42.6), (1.2, 42.6), (4.4, 32), r=0.8))
    boat = join(hull, sail, scope, tail)
    return boat - rr(20, 30.6, 19, 2.8, 1.4)


@icon("boat")
def _():
    # Soldiers in a landing boat.
    hull = path("M1.6 28.4 H37.6 L41 19 H46.6 L42 40 H7.6 C4 40 1.6 34.6 1.6 28.4 Z", r=1.1)
    men = EMPTY
    for x in (10.4, 28):
        head = join(helmet(x, 12.6, 16.6), path(f"M{x - 5.2} 11 H{x + 5.2} V14.4 C{x + 5.2} 18.2 {x + 3.2} 20 {x} 20 C{x - 3.2} 20 {x - 5.2} 18.2 {x - 5.2} 14.4 Z", r=0.6))
        chest = path(f"M{x - 8} 30 V26.4 C{x - 8} 22.6 {x - 5} 20 {x} 20 C{x + 5} 20 {x + 8} 22.6 {x + 8} 26.4 V30 Z", r=0.8)
        men = join(men, over(chest, head, 2))
    return join(hull, men - hull.buffer(2.4), waves(2.8, 45.2, 44.6, 2, 3, 4))


@icon("troops")
def _():
    return soldier()


@icon("army")
def _():
    # A soldier who charges, rifle in hands.
    head = join(helmet(30.4, 11, 15.4), ell(31, 12, 4.6, 5.2))
    body = path("M22.6 18.4 C26.4 16.6 31.6 17.4 32.6 20.4 L28.6 33.4 H18.4 Z", r=1.4)
    front = line("M24.4 31.6 L33.6 36 L31.8 45", 5.8)
    back = line("M21.4 31.6 L15.4 39.6 L4.4 41.4", 5.8)
    gun = join(line("M20 29 L46 19.4", 3.7), line("M11.4 32 L21 28.6", 6.6, cap="flat"), line("M31.4 25.4 L33.6 31.4", 3.6))
    return over(join(head, body, front, back), gun, 1.9)


@icon("airlift")
def _():
    # A plane, and the soldiers it carries.
    plane = move(zoom(turn(AIRLINER, 45), 0.8), -5.4, -6)
    head = join(helmet(34, 34, 22), path("M27.4 32.4 H40.6 V35.6 C40.6 40.2 37.8 42.8 34 42.8 C30.2 42.8 27.4 40.2 27.4 35.6 Z", r=0.8))
    chest = path("M20.6 48.4 C21 44.6 25 42.4 29 41.6 H39 C43 42.4 47 44.6 47.4 48.4 Z", r=0.8)
    man = over(chest, head, 1.9)
    return over(plane, join(man, head.buffer(2)), 2.4) - (head.buffer(2) - head)


@icon("bomber")
def _():
    # The flying wing, no other plane has its shape, and what it drops.
    wing = path("M24 1.2 L46.8 19.6 L42 25.4 L35.6 19.6 L30.4 25 L27.2 22 L24 25.6 L20.8 22 L17.6 25 L12.4 19.6 L6 25.4 L1.2 19.6 Z", r=0.7)
    wing -= path("M24 6.4 L29 10.6 L27.4 12.4 L24 9.8 L20.6 12.4 L19 10.6 Z", r=0.3)
    drops = join(bomb(24, 47, 18.4, 10.4), bomb(9.4, 44.6, 15.4, 8.8), bomb(38.6, 44.6, 15.4, 8.8))
    return over(wing, drops, 1.9)


# ---- coordinated attacks (the Operations board) ------------------------------------
@icon("salvo")
def _():
    # A ship fires all it has.
    hull = poly((1.2, 33), (32, 33), (46.8, 29.4), (41, 45), (6.4, 45), r=1.2)
    hull -= rr(9.4, 38, 26, 2.6, 1.3)
    one = turn(missile(24, 4, 23, 6.4, 0.42), 34, 24, 15)
    return join(hull, *(move(one, dx, dy) for dx, dy in ((-13.4, 0), (0.6, 0), (14.6, 0)))) - EMPTY


@icon("saturation")
def _():
    return join(bomb(8.6, 29, 27, 13.6), bomb(24, 46, 27, 13.6), bomb(39.4, 29, 27, 13.6))


@icon("landing")
def _():
    # Our flag on their beach.
    pole = rr(8.4, 1.6, 4.8, 32, 2)
    flag = path("M11 3.4 C19 -1 27 8 41 3.4 V21.4 C27 26 19 17 11 21.4 Z", r=0.9)
    beach = path("M1.4 46.6 V33.6 C6 30 15 28.6 20 32 C25.6 36 24 41.4 28 46.6 Z", r=0.9)
    sea = join(waves(30.4, 45.4, 36.6, 1.8, 1, 4), waves(32, 45.4, 44.4, 1.8, 1, 4))
    return join(pole, flag, beach, sea)


@icon("assault")
def _():
    # A paratrooper.
    top = path("M5.4 21 C5.4 8 13 1.6 24 1.6 C35 1.6 42.6 8 42.6 21 C39 17.8 34.4 17.8 31 21 C27.6 17.8 20.4 17.8 17 21 C13.6 17.8 9 17.8 5.4 21 Z", r=0.6)
    ropes = both(line("M7.6 21.4 L18.6 35.6", 2.3))
    man = join(helmet(24, 30.6, 12.4), ell(24, 31, 4, 4.4), path("M17.4 36.4 C19 34.6 29 34.6 30.6 36.4 L28.8 42 H19.2 Z", r=0.8), both(line("M21.4 41 L20 46", 4.2)))
    return join(top, ropes, man)


@icon("fleet-order")
def _():
    # The wheel of a ship: you give the course.
    import math

    rim = circ(24, 24, 16.6) - circ(24, 24, 11.4)
    hub = circ(24, 24, 5)
    spokes = [
        line(f"M24 24 L{24 + 21 * math.cos(a):.3f} {24 + 21 * math.sin(a):.3f}", 4)
        for a in (math.radians(k * 45) for k in range(8))
    ]
    return join(rim, hub, *spokes) - circ(24, 24, 1.9)


@icon("strait")
def _():
    # Two shores and the chain that bars the water between them.
    shore = path("M1.2 3 H9.6 C12.4 7.6 9.4 11 10.8 15 C11.6 17.4 13.6 19 13.6 24 C13.6 29 11.6 30.4 10.6 33.4 C9.4 37.4 12.4 40.6 9.8 45 H1.2 Z", r=1.2)
    links = join(
        move(rr(0, 0, 17, 14.4, 7.2) - rr(5, 4.6, 7, 5.2, 2.6), 15.5, 16.8),
        both(line("M7 24 H16.6", 5)),
    )
    shores = both(shore) - rr(5, 18.4, 38, 11.2, 3)
    return join(shores, links)


@icon("war-support")
def _():
    # A warship and a soldier, side by side in the same war.
    hull = poly((1.2, 22.4), (26, 22.4), (42, 18), (36.6, 33), (6.4, 33), r=1.1)
    house = poly((5.6, 20), (5.6, 14.6), (9.6, 14.6), (11, 6.8), (21, 6.8), (22.4, 14.6), (24.6, 20), r=0.9)
    house -= rr(12.8, 9.8, 6.2, 2.8, 0.8)
    gun = line("M29.4 15.4 L38.4 9.6", 4)
    ship = join(hull, house, gun)
    head = join(helmet(33, 33.4, 23), path("M26.2 31.8 H39.8 V35 C39.8 39.8 37 42.4 33 42.4 C29 42.4 26.2 39.8 26.2 35 Z", r=0.8))
    chest = path("M19.4 48 C19.8 44.2 24 42 28 41.2 H38 C42 42 46.4 44.2 46.8 48 Z", r=0.8)
    return over(ship, over(chest, head, 1.8), 2.4)


@icon("hunt")
def _():
    # A warship in the sights: whoever sails there is looked for.
    ring = circ(24, 24, 21.6) - circ(24, 24, 16.6)
    marks = join(rr(21.7, 0.6, 4.6, 10, 1.2), rr(21.7, 37.4, 4.6, 10, 1.2), rr(0.6, 21.7, 10, 4.6, 1.2), rr(37.4, 21.7, 10, 4.6, 1.2))
    hull = poly((12.6, 25.6), (35.4, 25.6), (31.6, 32.4), (16, 32.4), r=1)
    house = poly((18, 25.4), (18, 21.4), (21.4, 21.4), (22.2, 15.4), (26.4, 15.4), (27.2, 21.4), (30.4, 25.4), r=0.8)
    return over(join(ring, marks), join(hull, house), 1.6)


@icon("sink")
def _():
    # A warship that goes down by the bow, already half under the water.
    hull = poly((4, 20), (31, 20), (44, 15.6), (38.6, 31), (9, 31), r=1.1)
    house = poly((10, 20.6), (10, 14.6), (15, 14.6), (16.2, 6.4), (25.6, 6.4), (27, 14.6), (29.4, 20.6), r=0.9)
    ship = move(turn(join(hull, house), 30), 0, -1)
    sea = path("M0 33 C4 28.6 8 28.6 12 33 C16 37.4 20 37.4 24 33 C28 28.6 32 28.6 36 33 C40 37.4 44 37.4 48 33 V60 H0 Z")
    wave = path("M0 36.6 C4 32.2 8 32.2 12 36.6 C16 41 20 41 24 36.6 C28 32.2 32 32.2 36 36.6 C40 41 44 41 48 36.6 V42.4 C44 46.8 40 46.8 36 42.4 C32 38 28 38 24 42.4 C20 46.8 16 46.8 12 42.4 C8 38 4 38 0 42.4 Z")
    return join(ship - sea, wave)


# ---- nuclear --------------------------------------------------------------------
@icon("missile-silo")
def _():
    # A shaft in the ground, its two doors open, the missile ready.
    ground = rr(1.4, 30, 45.2, 16.6, 2.2) - rr(14.4, 20, 19.2, 22.2, 1.4)
    doors = both(line("M12.4 27.4 L2.8 17.4", 5.2, cap="flat"))
    rocket = missile(24, 1.4, 37, 12.8, 0.0)
    return join(ground, soft(doors, 0.7), rocket)


@icon("atom-bomb")
def _():
    big = bomb(24, 46.6, 45, 28.4) - trefoil(24, 30.4, 2, 3.9, 10.2)
    return zoom(turn(big, 38), 0.98)


@icon("hydrogen-bomb")
def _():
    # Longer than the atom bomb, and its letter on its side.
    body = path("M12 17 H36 V34 C36 43 31 48 24 48 C17 48 12 43 12 34 Z", r=1)
    neck = poly((12, 17.4), (36, 17.4), (30, 5), (18, 5), r=0.4)
    fins = poly((9.6, -1), (38.4, -1), (38.4, 6), (31, 12), (17, 12), (9.6, 6), r=0.9)
    fins -= both(rr(29.6, -4, 2.8, 8.6, 1.4))
    whole = turn(join(body, neck, fins), 38)
    letter = join(rr(17.4, 19, 4.2, 17, 0.5), rr(26.4, 19, 4.2, 17, 0.5), rr(20, 25.4, 8, 4.2))
    at = turn(circ(24, 31, 0.1), 38).centroid
    return zoom(whole - move(letter, at.x - 24, at.y - 27.5), 0.95)


@icon("mirv")
def _():
    # It opens up there, and three heads fall.
    def head(w: float, h: float) -> Geo:
        s = w / 2
        return path(f"M0 {h} C{s * 0.35} {h * 0.86} {s * 0.8} {h * 0.45} {s} 0 H{-s} C{-s * 0.8} {h * 0.45} {-s * 0.35} {h * 0.86} 0 {h} Z", r=0.5)

    cap = path("M12.6 12.4 V10 C12.6 4.4 17 1.4 24 1.4 C31 1.4 35.4 4.4 35.4 10 V12.4 Z", r=1.2)
    side = move(turn(head(11.6, 20), 31, 0, 0), 10.4, 22)
    trails = join(rr(22, 14.8, 4, 9.6), both(line("M16.8 15 L12.8 20.4", 4, cap="flat")))
    return join(cap, trails, move(head(12, 20), 24, 26.6), both(side))


# ---- resources --------------------------------------------------------------------
@icon("oil-well")
def _():
    # A pumpjack.
    beam = line("M7 15.4 L37 7.6", 5.4, cap="flat")
    head = path("M35 1.8 C42.6 3 46.6 9.6 45.4 18.4 L38.6 16.6 C38.8 12.4 37.8 10 36 8.4 Z", r=0.8)
    weight = rr(1.6, 11.4, 9.4, 12, 2)
    frame = join(both(line("M22.6 13 L13.6 42", 4.8), 22.6), line("M17.6 30.6 H27.6", 3.6))
    rod = line("M42 17 V42", 3)
    return join(beam, head, turn(weight, -14, 6, 17), frame, rod, circ(22.6, 11.6, 4.4), rr(5, 41.4, 41.6, 5, 1.6))


@icon("gas-field")
def _():
    # The gas that burns at the top of its pipe.
    flame = path("M25.6 1.2 C27.2 8.4 38.4 12.2 38.4 21.2 C38.4 28.2 32 32 24 32 C16 32 9.6 28.2 9.6 21.2 C9.6 16 12.8 12.6 15.4 9.4 C16.4 12.8 18 14.6 20.2 15.4 C20.6 9.6 21.8 5.2 25.6 1.2 Z", r=0.5)
    flame -= path("M24.6 16.6 C26.6 20 30.4 21.4 30.4 25.2 C30.4 28 27.6 29.3 24 29.3 C20.4 29.3 17.6 28 17.6 25.2 C17.6 22.8 19.4 21.6 20.6 20 C21.4 21 22.2 21.4 23.2 21.4 C23.2 19.8 23.6 18.2 24.6 16.6 Z", r=0.3)
    pipe = join(rr(20, 34.6, 8, 6), rr(1.4, 38.4, 45.2, 6.6, 0.8), rr(8.4, 36, 4.8, 11.4, 1.2), rr(34.8, 36, 4.8, 11.4, 1.2))
    return join(flame, pipe)


@icon("gold-mine")
def _():
    def bar(x: float, y: float) -> Geo:
        front = poly((x, y + 16.6), (x + 4.6, y), (x + 17.2, y), (x + 21.8, y + 16.6), r=1.2)
        return front - poly((x + 6.8, y + 3.6), (x + 15, y + 3.6), (x + 16.3, y + 8.4), (x + 5.5, y + 8.4), r=0.5)

    shine = star(39.4, 10, 9.4, 3.6, n=4, r=0.4)
    return join(bar(1.1, 29.9), bar(25.1, 29.9), bar(11.6, 10.6), shine)


@icon("grain-fields")
def _():
    # An ear of wheat.
    lens = path("M0 0 C3.9 -3.6 3.9 -11 0 -15.4 C-3.9 -11 -3.9 -3.6 0 0 Z", r=0.4)
    pair = both(move(turn(lens, 44, 0, 0), 26.4, 0))
    ear = join(move(zoom(lens, 1.1, 0, 0), 24, 17.4), *(move(pair, 0, y) for y in (22.8, 32.6, 42.4)))
    return join(ear, rr(22.1, 19.6, 3.8, 27, 1.6))


@icon("plantation")
def _():
    trunk = path("M22 46.6 C20.4 36 21 27.6 23.6 19 L28.6 20.4 C26.6 28 26.6 36 28.6 46.6 Z", r=0.8)
    palms = join(
        path("M26 19.4 C20 8.6 9.6 7.4 1.6 14.6 C10 13 13.6 15.4 15.4 18 C19 16.8 22.6 17.6 26 19.4 Z", r=0.4),
        path("M26 19.4 C32 8.6 40 7.4 46.6 14.6 C39.4 13 36.6 15.4 35 18 C31.6 16.8 29 17.6 26 19.4 Z", r=0.4),
        path("M26 19.6 C14 16.4 5.4 23.4 4.6 34 C8.6 28.4 11.6 27.4 14.6 28 C16.4 24 20.6 20.8 26 19.6 Z", r=0.4),
        path("M26 19.6 C38 16.4 45 23.4 45.4 34 C42 28.4 39 27.4 36.2 28 C34.6 24 31 20.8 26 19.6 Z", r=0.4),
        path("M26.4 19.4 C20 12.6 21.4 5 29.6 1.4 C27.8 5.4 28.4 7.8 30.4 9.6 C30.6 13.4 29 16.6 26.4 19.4 Z", r=0.4),
    )
    nuts = join(circ(21.6, 23, 3.1), circ(29.8, 23.6, 3.1))
    return join(over(trunk, palms, 0), nuts, palms)


@icon("fishery")
def _():
    body = path("M1.4 25 C7 14.4 20.6 9.8 34 21.4 L46.6 12.4 C43.8 21 43.8 29 46.6 37.6 L34 28.6 C20.6 40.2 7 35.6 1.4 25 Z", r=0.8)
    top = path("M11 16.6 C15 8 23.6 5.4 31.4 8.4 C29 11.4 28.6 14 29 18.6 Z", r=0.8)
    low = path("M15.6 33 C16.4 38 19 41.4 24.6 42.4 C24.2 39.4 25 36.6 27 33 Z", r=0.8)
    fish = join(body, top, low) - circ(11.4, 22.2, 2.7)
    return fish - arc(9.6, 25, 11, -42, 42, 2.8)


@icon("rare-earth-mine")
def _():
    # Three crystals out of the rock, the light on one side of each.
    mid = poly((14.8, 46.6), (14.8, 12), (22, 1.2), (33.2, 12.4), (33.2, 46.6), r=0.9)
    mid -= poly((19, 15.4), (22.2, 11), (22.2, 34), (19, 34), r=0.4)
    left = turn(poly((4, 54), (4, 27.6), (8, 19.4), (15.4, 27), (15.4, 54), r=0.9), -18, 11, 46)
    right = turn(poly((32.6, 54), (32.6, 29), (38, 21), (44, 30), (44, 54), r=0.9), 18, 37, 46)
    right -= turn(poly((36, 31), (39, 27), (39, 41), (36, 41), r=0.4), 18, 37, 46)
    sides = join(left, right).difference(mid.convex_hull.buffer(2.3)).buffer(-0.9).buffer(0.9)
    return zoom(join(mid, sides) - rr(-10, 46.6, 70, 20), 0.95)


@icon("lumber-camp")
def _():
    # An axe in a stump.
    log = join(poly((6, 34), (42, 34), (44.6, 46.6), (3.4, 46.6), r=1), ell(24, 34, 18, 5.4))
    log -= ell(24, 33.8, 11.6, 2.3)
    axe = join(
        rr(-2.6, -3, 5.2, 37, 2),
        path("M4.6 1 H-3 C-8 1 -11.4 -1.6 -14.4 -5 C-18.4 2.4 -18.4 11.6 -14.4 19 C-11.4 15.6 -8 13 -3 13 H4.6 Z", r=0.8),
    )
    axe = move(turn(zoom(axe, 0.98, 0, 0), -122, 0, 0), 14.6, 20.4)
    return over(log, axe, 2.4)


@icon("uranium-mine")
def _():
    return join(circ(24, 24, 22.6) - circ(24, 24, 18.2), trefoil(24, 24, 3.4, 5.9, 15.8))


# ---- the build bar's categories -------------------------------------------------------
@icon("cat-economy")
def _():
    bars = join(rr(3, 32.4, 10.4, 14, 2), rr(17.4, 25.4, 10.4, 21, 2), rr(31.8, 18.4, 10.4, 28, 2))
    rise = join(line("M4.4 23.4 L16.4 14.4 L24.4 17.6 L38 7.4", 4.8), poly((31, 2), (46, 1.4), (42.4, 16), r=1))
    return join(bars - rise.buffer(2.4), rise)


@icon("cat-defense")
def _():
    whole = path(SHIELD, r=1.2)
    inside = whole.buffer(-5) - whole.buffer(-50)
    half = inside.intersection(rr(24, 0, 30, 48))
    return whole - soft(half, 0.6)


@icon("cat-forces")
def _():
    def sword() -> Geo:
        blade = path("M24 -7 L28.2 0 V29 H19.8 V0 Z", r=0.5)
        grip = join(rr(12.4, 29, 23.2, 5, 2.2), rr(21.4, 33, 5.2, 11, 1), circ(24, 46.4, 4))
        return join(blade, grip)

    one = turn(sword(), 45, 24, 20.4)
    return over(mirror(one), one, 2.2)


@icon("cat-nuclear")
def _():
    # The cloud everybody knows.
    cap = join(circ(24, 12.4, 11), circ(12.2, 16.8, 9.4), circ(35.8, 16.8, 9.4), rr(6, 15, 36, 11, 5.4))
    stem = path("M17.4 24 H30.6 C29 33 31 38 37 41 H11 C17 38 19 33 17.4 24 Z")
    foot = join(rr(4.4, 40, 39.2, 6.6, 3.3), circ(12, 40, 4.4), circ(36, 40, 4.4), circ(24, 40.4, 5))
    return join(cap, stem, foot)


@icon("cat-resources")
def _():
    head = path("M0.6 18.6 C6 6.4 14.6 0.6 24 0.6 C33.4 0.6 42 6.4 47.4 18.6 C40.6 12.6 32.6 10 24 10 C15.4 10 7.4 12.6 0.6 18.6 Z", r=0.7)
    handle = rr(21, 12.4, 6, 38, 2.4)
    return zoom(turn(join(head, handle), 45), 0.98)


# ---- kept as drawn: the Influence (the model of the family), the bridge, the EMP missile --
@icon("inf-mercenaries", kept=True)
def _():
    # A soldier without a flag, and what he is paid.
    man = join(
        path("M5 21 C5 9 12 3 21 3 C30 3 37 9 37 21 L40 24 H2 Z"),
        path("M7 27 H35 V33 C35 40 29 45 21 45 C13 45 7 40 7 33 Z") - rr(10.5, 29.5, 21, 5.4, 2.7),
    )
    coin = circ(37, 36, 10.4) - line_ring(37, 36, 7, 2.2) - rr(35.7, 32.6, 2.6, 6.8, 1.2)
    return join(man - circ(37, 36, 13), coin)


@icon("inf-embargo", kept=True)
def _():
    # A cargo ship behind a bar.
    ship = join(
        poly((2, 30), (46, 30), (39, 43), (9, 43), r=0),
        rr(8, 19, 9, 9, 1.4), rr(19, 19, 9, 9, 1.4), rr(19, 8, 9, 9, 1.4),
        rr(31, 12, 9, 16, 1.6) - rr(33.4, 15, 4.2, 3.4, 0.8),
    )
    return join(ship - line("M5 5 L43 43", 11), line("M5 5 L43 43", 5.6))


@icon("inf-guerrilla", kept=True)
def _():
    # A bottle with a burning rag.
    bottle = path("M20 19 H28 V24 C28 26 33 27 33 32 V43 A3 3 0 0 1 30 46 H18 A3 3 0 0 1 15 43 V32 C15 27 20 26 20 24 Z")
    bottle = join(bottle - rr(15, 33.5, 18, 2.6), rr(19, 14.6, 10, 3.4, 1.2))
    fire = path("M30 16 C25 12 27 7 32 1 C32 5 35 6 37 9 C38 7 38 6 38 4 C43 9 43 16 37 19 C35 20 32 18 30 16 Z")
    fire -= path("M34 16.4 C32 14.4 33 12 35 10 C35.4 12 38 13 37 16 C36.4 17.4 35 17.4 34 16.4 Z")
    return join(turn(bottle, 24, 24, 28), fire)


@icon("inf-mobilization", kept=True)
def _():
    # Everybody under arms: rank upon rank.
    behind = join(
        *(
            join(
                circ(x, 13, 5),
                path(f"M{x - 6.5} 11.6 C{x - 6.5} 5 {x + 6.5} 5 {x + 6.5} 11.6 L{x + 8} 13 H{x - 8} Z"),
                path(f"M{x - 8} 34 C{x - 8} 24 {x - 5} 20 {x} 20 C{x + 5} 20 {x + 8} 24 {x + 8} 34 Z"),
            )
            for x in (9, 39)
        )
    )
    gap = join(circ(24, 18.5, 9.6), path("M10.6 48 C10.6 32 16 25.4 24 25.4 C32 25.4 37.4 32 37.4 48 Z"))
    front = join(
        circ(24, 18, 6.4),
        path("M15.6 16.4 C15.6 8 32.4 8 32.4 16.4 L34.4 18.4 H13.6 Z"),
        path("M13 46 C13 33 17.4 27.4 24 27.4 C30.6 27.4 35 33 35 46 Z"),
    )
    return join(behind - gap, front)


@icon("inf-bounty", kept=True)
def _():
    # A price on somebody: a coin in the sights.
    sights = join(line_ring(24, 24, 17.4, 4.4), rr(21.6, 0, 4.8, 12, 2), rr(21.6, 36, 4.8, 12, 2), rr(0, 21.6, 12, 4.8, 2), rr(36, 21.6, 12, 4.8, 2))
    return join(sights - circ(24, 24, 12.6), circ(24, 24, 10) - rr(22.6, 17.6, 2.8, 12.8, 1.3))


@icon("inf-cyberattack", kept=True)
def _():
    # A screen that is somebody else's now.
    screen = join(rr(1, 4, 46, 32, 4), rr(19, 35, 10, 6), rr(12, 40, 24, 5, 2.4))
    skull = path("M24 8 C31.4 8 35.4 12.4 35.4 18 C35.4 21.6 33.8 24 31 25.6 V29 A2.4 2.4 0 0 1 28.6 31.4 H19.4 A2.4 2.4 0 0 1 17 29 V25.6 C14.2 24 12.6 21.6 12.6 18 C12.6 12.4 16.6 8 24 8 Z")
    face = join(circ(19.4, 18.6, 3.2), circ(28.6, 18.6, 3.2), poly((24, 21.6), (26, 25.4), (22, 25.4), r=0), rr(20.7, 27.6, 1.7, 4, 0.4), rr(25.6, 27.6, 1.7, 4, 0.4))
    return join(screen - skull, face)


@icon("cat-influence", kept=True)
def _():
    # The hand nobody sees: a cross, its strings, and who dances under it.
    cross = turn(join(rr(3, 4, 42, 6.4, 3.2), rr(20.4, 0, 7.2, 14, 3)), -9, 24, 7)
    return join(
        cross,
        line("M7.5 10 L12.4 27 M24 12 V20 M40.5 5 L35.6 27", 2.2),
        circ(24, 23, 5.6),
        line("M12.4 28 L24 32 L35.6 28", 4.4),
        path("M19.4 30 H28.6 L29.6 38 H18.4 Z"),
        line("M20.6 38 L17.4 45.4 M27.4 38 L30.6 45.4", 4.4),
    )


@icon("military-bridge", kept=True)
def _():
    # A steel span on its two piers, the water under it.
    return join(
        line("M4 26 L14 8 H34 L44 26", 4.4),
        line("M14 9 L24 25 L34 9", 3.8),
        rr(1, 24, 46, 7, 1.6),
        rr(8, 30, 7, 9, 1), rr(33, 30, 7, 9, 1),
        line("M3 44 Q8.25 39.5 13.5 44 T24 44 T34.5 44 T45 44", 3.2),
    )


@icon("emp-missile", kept=True)
def _():
    # A slim missile and the lightning it carries.
    rocket = join(
        path("M13 3 C19.6 11.4 19 18.6 19 21 V42 H7 V21 C7 18.6 6.4 11.4 13 3 Z"),
        both(poly((18.5, 31), (25, 40), (25, 46), (18.5, 41), r=0), 13),
    )
    return join(rocket, poly((42.3, 4), (27, 26), (37.2, 26), (32.1, 44.8), (47.6, 19.3), (40.6, 19.3), (47.4, 4), r=0))


# OpenFront's files that some screens still load by name.
LEGACY_FILES = {
    "city": ["CityIconWhite.svg"],
    "port": ["PortIcon.svg"],
    "factory": ["FactoryIconWhite.svg"],
    "defense-post": ["ShieldIconWhite.svg"],
    "sam-launcher": ["SamLauncherIconWhite.svg"],
    "missile-silo": ["MissileSiloIconWhite.svg"],
    "warship": ["BattleshipIconWhite.svg"],
    "boat": ["BoatIconWhite.svg"],
    "atom-bomb": ["NukeIconWhite.svg"],
    "hydrogen-bomb": ["MushroomCloudIconWhite.svg"],
    "mirv": ["MIRVIcon.svg"],
    "troops": ["SoldierIcon.svg"],
}


def main() -> None:
    import sys

    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    for name, shape in ICONS.items():
        write(out, name, shape)
        if out == OUT:
            for legacy in LEGACY_FILES.get(name, []):
                (ROOT / "resources/images" / legacy).write_text((out / f"{name}.svg").read_text())
        print(report(name, shape))


if __name__ == "__main__":
    main()
