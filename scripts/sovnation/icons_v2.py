"""SovNation icon set, v2: clean vector silhouettes on a 48-unit grid.

The v1 16×16 pixel masks were unreadable. These are drawn as shapes, so they
stay sharp at every size: filled white silhouettes, with details cut out
(black in the mask). The HUD paints them in currentColor (<of-icon>), the map
tints them (structure atlas, rendered by scripts/sovnation/icon_atlas.mjs).

Writes resources/images/sov/<name>.svg, and the same art over the OpenFront
icon files the HUD loads by name.

Run: python3 scripts/sovnation/icons_v2.py
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/images/sov"

W = 'fill="#fff"'
K = 'fill="#000"'


def sw(width: float, color: str = "#fff") -> str:
    return (
        f'fill="none" stroke="{color}" stroke-width="{width}" '
        'stroke-linecap="round" stroke-linejoin="round"'
    )


def rr(x, y, w, h, r=2, fill=W):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" {fill}/>'


def circ(cx, cy, r, fill=W):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" {fill}/>'


def poly(points, fill=W):
    pts = " ".join(f"{x},{y}" for x, y in points)
    return f'<polygon points="{pts}" {fill} stroke-linejoin="round"/>'


def path(d, fill=W):
    return f'<path d="{d}" {fill}/>'


SHIELD = "M24 3 L41 9 V22 C41 33 34 40.5 24 45 C14 40.5 7 33 7 22 V9 Z"
SHIELD_IN = "M24 10 L34.5 14 V22 C34.5 29.5 30.5 34 24 37.5 C17.5 34 13.5 29.5 13.5 22 V14 Z"
DROP = "M24 3 C24 3 39 19 39 30 A15 15 0 0 1 9 30 C9 19 24 3 24 3 Z"
FLAME = (
    "M24 3 C29 12 38 17 38 30 A14 14 0 0 1 10 30 C10 23 14 18 17 13 "
    "C18 19 20.5 21.5 23 22 C22 15 22 9 24 3 Z"
)
FLAME_IN = "M24 26 C27 30 30 31 30 36 A6 6 0 0 1 18 36 C18 32 21 30 24 26 Z"
PLANE = [
    (24, 2), (27.5, 8), (27.5, 17), (45, 27), (45, 31), (27.5, 26), (27.5, 37),
    (33, 42), (33, 45), (24, 42.5), (15, 45), (15, 42), (20.5, 37), (20.5, 26),
    (3, 31), (3, 27), (20.5, 17), (20.5, 8),
]


def trefoil(cx, cy, r_in, r_out, fill):
    """Three radiation blades around a hub."""
    import math

    out = [circ(cx, cy, r_in * 0.75, fill)]
    for k in range(3):
        a0 = math.radians(-90 + k * 120 - 30)
        a1 = math.radians(-90 + k * 120 + 30)
        p = lambda a, r: (cx + r * math.cos(a), cy + r * math.sin(a))
        x0, y0 = p(a0, r_in * 1.25)
        x1, y1 = p(a0, r_out)
        x2, y2 = p(a1, r_out)
        x3, y3 = p(a1, r_in * 1.25)
        out.append(
            path(
                f"M{x0:.2f} {y0:.2f} L{x1:.2f} {y1:.2f} "
                f"A{r_out} {r_out} 0 0 1 {x2:.2f} {y2:.2f} L{x3:.2f} {y3:.2f} "
                f"A{r_in * 1.25:.2f} {r_in * 1.25:.2f} 0 0 0 {x0:.2f} {y0:.2f} Z",
                fill,
            )
        )
    return "".join(out)


# A flying wing seen from above, nose up: no other plane has its shape.
WING = [
    (24, 2), (47, 19), (45, 24), (36.5, 19.5), (31, 24.5), (24, 19.5),
    (17, 24.5), (11.5, 19.5), (3, 24), (1, 19),
]


def falling(cx, tip, h, w, turn=0, fill=W):
    """A missile pointing down, its nose at `tip`."""
    return (
        f'<g transform="rotate({180 + turn} {cx} {tip})">'
        + missile(cx, tip, h, w, fill)
        + "</g>"
    )


def parachute(cx, top, w):
    """A canopy and what hangs under it."""
    x0, x1, y = cx - w / 2, cx + w / 2, top + w * 0.52
    return (
        path(
            f"M{x0} {y} C{x0} {top - w * 0.17:.1f} {x1} {top - w * 0.17:.1f} {x1} {y} "
            f"Q{cx + w * 0.25} {y - w * 0.12:.1f} {cx} {y} Q{cx - w * 0.25} {y - w * 0.12:.1f} {x0} {y} Z"
        )
        + f'<path d="M{x0 + 0.8} {y} L{cx} {y + w * 0.55:.1f} L{x1 - 0.8} {y}" {sw(1.7)}/>'
        + rr(cx - w * 0.15, y + w * 0.45, w * 0.3, w * 0.3, 1.2)
    )


def rocket(cx, top, h, w, fin):
    """A slim missile pointing up: pointed nose and two swept fins."""
    b = top + h
    side = w / 2
    fins = "".join(
        poly(
            [
                (cx + k * (side - 0.5), b - 14),
                (cx + k * (side + fin), b - 5),
                (cx + k * (side + fin), b + 1),
                (cx + k * (side - 0.5), b - 4),
            ]
        )
        for k in (-1, 1)
    )
    return (
        path(
            f"M{cx} {top} C{cx + w * 0.55:.1f} {top + w * 0.7:.1f} "
            f"{cx + side} {top + w * 1.3:.1f} {cx + side} {top + w * 1.5} "
            f"V{b - 3} H{cx - side} V{top + w * 1.5} "
            f"C{cx - side} {top + w * 1.3:.1f} {cx - w * 0.55:.1f} {top + w * 0.7:.1f} "
            f"{cx} {top} Z"
        )
        + fins
    )


def missile(cx, top, h, w, fill=W):
    """A missile pointing up: nose, body and two fins."""
    return (
        poly([(cx, top), (cx + w / 2, top + w), (cx - w / 2, top + w)], fill)
        + rr(cx - w / 2, top + w - 0.5, w, h - w, 1, fill)
        + poly(
            [
                (cx - w / 2, top + h - w * 1.2),
                (cx - w * 1.1, top + h + 1),
                (cx + w * 1.1, top + h + 1),
                (cx + w / 2, top + h - w * 1.2),
            ],
            fill,
        )
    )


ICONS: dict[str, str] = {
    # ---- economy ---------------------------------------------------------
    "city": (
        rr(4, 20, 13, 24, 2) + rr(17.5, 5, 13, 39, 2) + rr(31, 13, 13, 31, 2)
        + "".join(rr(21, y, 2.6, 3.4, 0.6, K) + rr(25.4, y, 2.6, 3.4, 0.6, K) for y in (10, 17, 24, 31))
        + "".join(rr(7.5, y, 6, 3, 0.6, K) for y in (25, 32))
        + "".join(rr(34.5, y, 6, 3, 0.6, K) for y in (18, 25, 32))
        + rr(21.5, 37, 5, 7, 1, K)
    ),
    "farm": (
        poly([(5, 22), (24, 7), (43, 22), (43, 44), (5, 44)])
        + poly([(9, 23), (24, 11.5), (39, 23), (39, 25), (24, 14.5), (9, 25)], K)
        + rr(17, 29, 14, 15, 1.5, K)
        + f'<path d="M18.5 30.5 L29.5 42.5 M29.5 30.5 L18.5 42.5" {sw(2.4)}/>'
        + rr(21.5, 18.5, 5, 5, 1, K)
    ),
    "factory": (
        poly([(3, 44), (3, 24), (13, 17), (13, 24), (23, 17), (23, 24), (31, 18), (31, 6), (40, 6), (40, 18), (45, 18), (45, 44)])
        + rr(8, 30, 7, 6, 1, K) + rr(19, 30, 7, 6, 1, K) + rr(30, 30, 7, 6, 1, K)
        + rr(33.5, 9, 4, 3, 0.8, K)
    ),
    "port": (
        circ(24, 9, 6) + circ(24, 9, 2.8, K)
        + rr(21.7, 13, 4.6, 28, 2)
        + rr(13, 18, 22, 4.4, 2.2)
        + f'<path d="M8 27 C8 38 15 43 24 43 C33 43 40 38 40 27" {sw(4.4)}/>'
        + poly([(3, 30), (8, 22), (13, 30)]) + poly([(35, 30), (40, 22), (45, 30)])
    ),
    "airport": (
        poly(PLANE)
        + rr(22.6, 9, 2.8, 4, 1.4, K)
    ),
    # ---- defence -----------------------------------------------------------
    "defense-post": (
        path(SHIELD)
        + f'<path d="{SHIELD_IN}" {sw(3, "#000")}/>'
        + poly([(24, 16), (26.2, 21), (31.5, 21.4), (27.4, 24.8), (28.8, 30), (24, 27.2), (19.2, 30), (20.6, 24.8), (16.5, 21.4), (21.8, 21)], K)
    ),
    "sam-launcher": (
        rr(4, 33, 34, 8, 2.5)
        + circ(11, 42.5, 4) + circ(31, 42.5, 4)
        + circ(11, 42.5, 1.6, K) + circ(31, 42.5, 1.6, K)
        + poly([(15, 33), (19, 24), (25, 24), (25, 33)])
        + poly([(19, 26), (38, 7), (44, 4), (41, 10), (22, 29)])
        + poly([(30, 5), (36, 3), (34, 9)]) + rr(38, 33, 6, 8, 2)
    ),
    "coastal-battery": (
        poly([(3, 45), (3, 30), (9, 30), (9, 34), (15, 34), (15, 30), (21, 30), (21, 34), (27, 34), (27, 30), (33, 30), (33, 34), (45, 34), (45, 45)])
        + poly([(18, 23), (40, 10), (43, 15), (22, 28)])
        + circ(20, 25, 6.5) + circ(20, 25, 2.4, K)
        + f'<path d="M5 41 H43" {sw(1.8, "#000")}/>'
    ),
    # ---- forces -------------------------------------------------------------
    # A steel span on its two piers, the water under it.
    "military-bridge": (
        f'<path d="M4 26 L14 8 H34 L44 26" {sw(4.4)}/>'
        + f'<path d="M14 9 L24 25 L34 9" {sw(3.8)}/>'
        + rr(1, 24, 46, 7, 1.6)
        + rr(8, 30, 7, 9, 1) + rr(33, 30, 7, 9, 1)
        + f'<path d="M3 44 Q8.25 39.5 13.5 44 T24 44 T34.5 44 T45 44" {sw(3.2)}/>'
    ),
    "warship": (
        poly([(1, 30), (47, 30), (41, 41), (7, 41)])
        + rr(16, 19, 15, 11, 1.5) + rr(21.5, 10, 4, 10, 1)
        + rr(33, 24.5, 7, 5.5, 1.5) + rr(38, 25.6, 9, 2.2, 1)
        + rr(7, 24.5, 7, 5.5, 1.5) + rr(1, 25.6, 9, 2.2, 1)
        + "".join(circ(x, 35, 1.3, K) for x in (14, 20, 26, 32))
    ),
    "carrier": (
        poly([(2, 30), (46, 30), (41, 40), (7, 40)])
        + rr(1, 25, 46, 5, 1.5) + rr(31, 13, 7, 12, 1.5) + rr(33.5, 8, 2, 6, 1)
        + "".join(rr(x, 26.6, 3.4, 1.4, 0.6, K) for x in (5, 11, 17, 23))
        + poly([(8, 21), (16, 19), (16, 23)])
    ),
    "submarine": (
        rr(3, 24, 40, 13, 6.5) + rr(18, 15, 10, 11, 2.5) + rr(24, 7, 2.6, 9, 1.3) + rr(24, 7, 6, 2.4, 1.2)
        + poly([(42, 26), (47, 21), (47, 40), (42, 35)])
        + "".join(circ(x, 30.5, 1.5, K) for x in (10, 16, 32))
    ),
    "boat": (
        poly([(4, 31), (44, 31), (37, 42), (11, 42)])
        + rr(22.5, 6, 3, 25, 1.4)
        + poly([(27, 8), (41, 28), (27, 28)]) + poly([(21, 12), (21, 28), (10, 28)])
    ),
    "airlift": (
        path("M6 20 C6 9 14 4 24 4 C34 4 42 9 42 20 C38 17 34 17 30 20 C27 17 21 17 18 20 C14 17 10 17 6 20 Z")
        + f'<path d="M7 21 L21 34 M41 21 L27 34 M18 20 L22 34 M30 20 L26 34" {sw(1.8)}/>'
        + rr(18, 33, 12, 12, 2) + rr(18, 37.5, 12, 1.8, 0.6, K)
    ),
    "bomber": (
        poly(WING)
        + path("M24 5.5 L27 9 V13 H21 V9 Z", K)
        + falling(24, 47, 15, 5.6)
        + falling(11.5, 41, 12, 4.4) + falling(36.5, 41, 12, 4.4)
    ),
    # ---- coordinated attacks (the Operations board) ------------------------
    # A submarine under three missiles on their way up.
    "salvo": (
        rr(3, 33, 38, 11, 5.5) + rr(16, 27, 10, 9, 2.4)
        + poly([(40, 35), (46, 30), (46, 47), (40, 42)])
        + "".join(circ(x, 38.5, 1.4, K) for x in (10, 17, 31))
        + missile(8, 9, 15, 5) + missile(21, 1, 20, 5.6) + missile(35, 9, 15, 5)
    ),
    # Bombs that fall together.
    "saturation": (
        falling(24, 34, 30, 8.4)
        + falling(8.5, 30, 22, 6.4) + falling(39.5, 30, 22, 6.4)
        + f'<path d="M4 41 C12 36.6 36 36.6 44 41" {sw(3.2)}/>'
        + f'<path d="M14 46 C19 44 29 44 34 46" {sw(2.6)}/>'
    ),
    # A flag planted on the beach, the sea at its foot.
    "landing": (
        rr(24, 3, 3.2, 26, 1.4) + poly([(27, 4), (43, 9.5), (27, 15)])
        + path("M8 33 C14 25 37 25 43 33 Z")
        + f'<path d="M4 38.5 Q9 34.5 14 38.5 T24 38.5 T34 38.5 T44 38.5" {sw(3)}/>'
        + f'<path d="M9 45 Q14 41 19 45 T29 45 T39 45" {sw(3)}/>'
    ),
    # Several drops at once.
    "assault": (
        parachute(24, 3, 24) + parachute(10, 20, 17) + parachute(38, 20, 17)
    ),
    # A fleet sent somewhere: two hulls under an arrow to the target.
    "fleet-order": (
        poly([(2, 38), (28, 38), (24, 46), (6, 46)]) + rr(10, 31, 9, 7, 1.5)
        + poly([(14, 27), (34, 27), (31, 33), (17, 33)]) + rr(20, 22, 7, 5, 1.2)
        + f'<path d="M24 18 L39 7" {sw(3.6)}/>'
        + poly([(45, 3), (43, 16), (32, 5)])
        + f'<circle cx="41" cy="34" r="5.5" {sw(2.6)}/>' + circ(41, 34, 1.8)
    ),
    "army": (
        circ(24, 11, 7)
        + path("M15 9 C15 3 33 3 33 9 L35 11 H13 Z")
        + poly([(11, 45), (14, 23), (34, 23), (37, 45)])
        + rr(22.8, 26, 2.4, 14, 1, K)
    ),
    # ---- nuclear -------------------------------------------------------------
    # A slim missile and the lightning it carries.
    "emp-missile": (
        rocket(13, 3, 42, 12, 6)
        + poly([
            (42.3, 4), (27, 26), (37.2, 26), (32.1, 44.8), (47.6, 19.3), (40.6, 19.3), (47.4, 4),
        ])
    ),
    "missile-silo": (
        missile(24, 2, 30, 8)
        + rr(5, 33, 38, 12, 3) + rr(18, 33, 12, 5, 1, K)
        + "".join(rr(x, 40, 5, 2, 0.8, K) for x in (9, 34))
    ),
    "atom-bomb": (
        '<g transform="rotate(40 24 24)">'
        + rr(14, 3, 20, 32, 10)
        + poly([(17, 31), (11, 45), (37, 45), (31, 31)])
        + poly([(21.5, 35), (20.5, 45), (27.5, 45), (26.5, 35)], K)
        + rr(14, 13, 20, 3, 0, K) + rr(14, 23, 20, 3, 0, K)
        + "</g>"
    ),
    "hydrogen-bomb": (
        circ(15, 15, 8.5) + circ(24, 10, 9.5) + circ(33, 15, 8.5) + rr(9, 13, 30, 10, 5)
        + rr(19.5, 20, 9, 18, 3)
        + rr(7, 37, 34, 8, 4)
        + rr(14, 23.5, 20, 2.4, 1.2, K)
    ),
    "mirv": (
        missile(24, 2, 26, 7)
        + f'<g transform="rotate(-28 13 34)">{missile(13, 18, 22, 6)}</g>'
        + f'<g transform="rotate(28 35 34)">{missile(35, 18, 22, 6)}</g>'
    ),
    # ---- people & misc --------------------------------------------------------
    "troops": (
        circ(24, 13, 7)
        + path("M15 11 C15 4 33 4 33 11 L35 13 H13 Z")
        + path("M10 45 C10 32 15 25 24 25 C33 25 38 32 38 45 Z")
    ),
    # ---- influence ------------------------------------------------------------
    # A soldier without a flag, and what he is paid.
    "inf-mercenaries": (
        path("M5 21 C5 9 12 3 21 3 C30 3 37 9 37 21 L40 24 H2 Z")
        + path("M7 27 H35 V33 C35 40 29 45 21 45 C13 45 7 40 7 33 Z")
        + rr(10.5, 29.5, 21, 5.4, 2.7, K)
        + circ(37, 36, 13, K) + circ(37, 36, 10.4)
        + circ(37, 36, 7, sw(2.2, "#000")) + rr(35.7, 32.6, 2.6, 6.8, 1.2, K)
    ),
    # A cargo ship behind a bar.
    "inf-embargo": (
        poly([(2, 30), (46, 30), (39, 43), (9, 43)])
        + rr(8, 19, 9, 9, 1.4) + rr(19, 19, 9, 9, 1.4) + rr(19, 8, 9, 9, 1.4)
        + rr(31, 12, 9, 16, 1.6) + rr(33.4, 15, 4.2, 3.4, 0.8, K)
        + f'<path d="M5 5 L43 43" {sw(11, "#000")}/>'
        + f'<path d="M5 5 L43 43" {sw(5.6)}/>'
    ),
    # A bottle with a burning rag.
    "inf-guerrilla": (
        '<g transform="rotate(24 24 28)">'
        + path("M20 19 H28 V24 C28 26 33 27 33 32 V43 A3 3 0 0 1 30 46 H18 A3 3 0 0 1 15 43 V32 C15 27 20 26 20 24 Z")
        + rr(15, 33.5, 18, 2.6, 0, K)
        + rr(19, 14.6, 10, 3.4, 1.2)
        + "</g>"
        + path("M30 16 C25 12 27 7 32 1 C32 5 35 6 37 9 C38 7 38 6 38 4 C43 9 43 16 37 19 C35 20 32 18 30 16 Z")
        + path("M34 16.4 C32 14.4 33 12 35 10 C35.4 12 38 13 37 16 C36.4 17.4 35 17.4 34 16.4 Z", K)
    ),
    # Everybody under arms: rank upon rank.
    "inf-mobilization": (
        "".join(
            circ(x, 13, 5) + path(f"M{x - 6.5} 11.6 C{x - 6.5} 5 {x + 6.5} 5 {x + 6.5} 11.6 L{x + 8} 13 H{x - 8} Z")
            + path(f"M{x - 8} 34 C{x - 8} 24 {x - 5} 20 {x} 20 C{x + 5} 20 {x + 8} 24 {x + 8} 34 Z")
            for x in (9, 39)
        )
        + circ(24, 18.5, 9.6, K)
        + path("M10.6 48 C10.6 32 16 25.4 24 25.4 C32 25.4 37.4 32 37.4 48 Z", K)
        + circ(24, 18, 6.4)
        + path("M15.6 16.4 C15.6 8 32.4 8 32.4 16.4 L34.4 18.4 H13.6 Z")
        + path("M13 46 C13 33 17.4 27.4 24 27.4 C30.6 27.4 35 33 35 46 Z")
    ),
    # A price on somebody: a coin in the sights.
    "inf-bounty": (
        f'<circle cx="24" cy="24" r="17.4" {sw(4.4)}/>'
        + rr(21.6, 0, 4.8, 12, 2) + rr(21.6, 36, 4.8, 12, 2)
        + rr(0, 21.6, 12, 4.8, 2) + rr(36, 21.6, 12, 4.8, 2)
        + circ(24, 24, 12.6, K) + circ(24, 24, 10)
        + rr(22.6, 17.6, 2.8, 12.8, 1.3, K)
    ),
    # A screen that is somebody else's now.
    "inf-cyberattack": (
        rr(1, 4, 46, 32, 4) + rr(19, 35, 10, 6, 0) + rr(12, 40, 24, 5, 2.4)
        + path("M24 8 C31.4 8 35.4 12.4 35.4 18 C35.4 21.6 33.8 24 31 25.6 V29 A2.4 2.4 0 0 1 28.6 31.4 H19.4 A2.4 2.4 0 0 1 17 29 V25.6 C14.2 24 12.6 21.6 12.6 18 C12.6 12.4 16.6 8 24 8 Z", K)
        + circ(19.4, 18.6, 3.2) + circ(28.6, 18.6, 3.2)
        + poly([(24, 21.6), (26, 25.4), (22, 25.4)])
        + rr(20.7, 27.6, 1.7, 4, 0.4) + rr(25.6, 27.6, 1.7, 4, 0.4)
    ),
    # ---- resources ------------------------------------------------------------
    "oil-well": path(DROP) + path("M17 27 C17 22 20 18 22 16", sw(3, "#000")),
    "gas-field": path(FLAME) + path(FLAME_IN, K),
    "gold-mine": (
        poly([(6, 44), (10, 34), (22, 34), (26, 44)]) + poly([(22, 44), (26, 34), (38, 34), (42, 44)])
        + poly([(14, 32), (18, 22), (30, 22), (34, 32)])
        + rr(17, 25, 5, 2, 1, K) + rr(9, 37, 5, 2, 1, K) + rr(25, 37, 5, 2, 1, K)
        + poly([(37, 6), (39, 12), (45, 14), (39, 16), (37, 22), (35, 16), (29, 14), (35, 12)])
    ),
    "grain-fields": (
        f'<path d="M24 45 V8" {sw(3)}/>'
        + "".join(
            f'<ellipse cx="{24 + s * 6}" cy="{y}" rx="3.6" ry="6.5" transform="rotate({s * 35} {24 + s * 6} {y})" {W}/>'
            for y in (12, 21, 30) for s in (-1, 1)
        )
        + '<ellipse cx="24" cy="7" rx="3.4" ry="6" fill="#fff"/>'
    ),
    "plantation": (
        path("M24 45 C22 35 22 27 24 19", sw(3.4))
        + path("M24 19 C18 10 9 11 4 17 C11 15 17 16 24 19 Z")
        + path("M24 19 C30 10 39 11 44 17 C37 15 31 16 24 19 Z")
        + path("M24 19 C20 11 22 5 27 2 C25 8 25 13 24 19 Z")
        + path("M24 19 C14 18 8 24 7 31 C12 25 17 22 24 19 Z")
        + path("M24 19 C34 18 40 24 41 31 C36 25 31 22 24 19 Z")
        + circ(21, 21, 2.2) + circ(26.5, 21.5, 2.2)
    ),
    "fishery": (
        '<ellipse cx="21" cy="24" rx="16" ry="10" fill="#fff"/>'
        + poly([(33, 24), (46, 13), (43, 24), (46, 35)])
        + circ(12, 21.5, 2.2, K)
        + path("M20 16 C24 20 24 28 20 32", sw(2, "#000"))
    ),
    "rare-earth-mine": (
        poly([(24, 3), (34, 14), (30, 34), (18, 34), (14, 14)])
        + poly([(11, 22), (17, 28), (15, 44), (7, 44), (5, 30)])
        + poly([(37, 20), (43, 28), (41, 44), (33, 44), (31, 28)])
        + path("M24 3 L24 34 M14 14 L34 14", sw(1.8, "#000"))
    ),
    "lumber-camp": (
        poly([(24, 2), (35, 16), (30, 16), (39, 27), (33, 27), (42, 38), (6, 38), (15, 27), (9, 27), (18, 16), (13, 16)])
        + rr(21, 37, 6, 8, 1.5)
    ),
    "uranium-mine": circ(24, 24, 21) + trefoil(24, 24, 3.4, 16, K),
    # ---- build categories ---------------------------------------------------------
    "cat-economy": (
        rr(5, 30, 9, 14, 2) + rr(17, 21, 9, 23, 2) + rr(29, 12, 9, 32, 2)
        + f'<path d="M5 22 L17 13 L25 17 L40 5" {sw(3.4)}/>' + poly([(33, 4), (43, 3), (41, 12)])
    ),
    "cat-defense": path(SHIELD) + f'<path d="{SHIELD_IN}" {sw(3, "#000")}/>',
    "cat-forces": (
        f'<path d="M8 8 L36 36 M40 8 L12 36" {sw(5)}/>'
        + f'<path d="M5 31 L17 43 M43 31 L31 43" {sw(5)}/>'
        + poly([(4, 4), (12, 5), (5, 12)]) + poly([(44, 4), (36, 5), (43, 12)])
    ),
    # The hand nobody sees: a cross, its strings, and who dances under it.
    "cat-influence": (
        f'<g transform="rotate(-9 24 7)">{rr(3, 4, 42, 6.4, 3.2)}{rr(20.4, 0, 7.2, 14, 3)}</g>'
        + f'<path d="M7.5 10 L12.4 27 M24 12 V20 M40.5 5 L35.6 27" {sw(2.2)}/>'
        + circ(24, 23, 5.6)
        + f'<path d="M12.4 28 L24 32 L35.6 28" {sw(4.4)}/>'
        + path("M19.4 30 H28.6 L29.6 38 H18.4 Z")
        + f'<path d="M20.6 38 L17.4 45.4 M27.4 38 L30.6 45.4" {sw(4.4)}/>'
    ),
    # The nuclear category is the bomb (the trefoil is uranium's).
    "cat-resources": (
        f'<path d="M12 44 L32 16" {sw(4.6)}/>'
        + path("M14 10 C24 2 38 4 44 14 C36 10 27 10 20 15 Z")
        + path("M25 6 C33 12 37 20 38 28 C34 21 30 16 24 13 Z")
    ),
}


ICONS["cat-nuclear"] = ICONS["atom-bomb"]


def svg(name: str) -> str:
    body = ICONS[name]
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">'
        f'<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">{body}</mask></defs>'
        '<rect width="48" height="48" fill="#fff" mask="url(#m)"/></svg>\n'
    )


# OpenFront's icon files that the HUD loads by name: overwritten with the
# SovNation art so every screen uses it.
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
    OUT.mkdir(parents=True, exist_ok=True)
    for name in ICONS:
        text = svg(name)
        (OUT / f"{name}.svg").write_text(text)
        for legacy in LEGACY_FILES.get(name, []):
            (ROOT / "resources/images" / legacy).write_text(text)
    print("wrote", len(ICONS), "icons")


if __name__ == "__main__":
    main()
