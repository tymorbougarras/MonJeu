"""The interface's icons: one drawing each, by three hands.

  atlas    fill  solid and round, like the system icons of a phone
  dossier  pen   a pen line with a wash of ink, on paper
  crise    bold  a thick, sharp outline, on a dark screen

Every icon is drawn here, with icon_kit.py (read its rules first): nothing
comes from a library any more. A sign that is only a line (a cross, an arrow)
is the same in the three styles, a little thinner under the pen. The units,
buildings and attacks keep one solid silhouette: icons_game.py.

Writes resources/images/ui/<da>/<name>.svg, white, for CSS masks and <img>.

A new icon: draw it here, add its name to UI_ICONS (client/sovnation/DaIcons.ts)
and to OF_ICONS (client/components/OfIcon.ts), then
     pip install shapely && python3 scripts/sovnation/icons_ui.py
"""

import math
import sys
from pathlib import Path

from icon_kit import (
    EMPTY,
    Geo,
    Ink,
    arc,
    both,
    circ,
    ell,
    fit,
    join,
    line,
    mirror,
    move,
    over,
    path,
    place,
    poly,
    report,
    rr,
    soft,
    star,
    turn,
    waves,
    write,
    zoom,
)
from icons_game import AIRLINER, helmet, line_ring, trefoil

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/images/ui"
WIDEST = 44.0
HANDS = {"atlas": "fill", "dossier": "pen", "crise": "bold"}

DRAW = {}
LEAN: dict[str, tuple[float, float]] = {}


def ui(name: str, lean: tuple[float, float] = (0, 0)):
    def add(draw):
        DRAW[name] = draw
        LEAN[name] = lean
        return draw

    return add


def polar(cx, cy, r, a) -> tuple[float, float]:
    return cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))


def spin(shape: Geo, n: int, cx=24, cy=24, start=0.0) -> Geo:
    """`n` copies around a centre."""
    return join(*(turn(shape, start + i * 360 / n, cx, cy) for i in range(n)))


def line_at(cx: float, cy: float, r0: float, r1: float, a: float, w: float) -> Geo:
    """A ray, from r0 to r1 of a centre, towards `a` degrees."""
    (x0, y0), (x1, y1) = polar(cx, cy, r0, a), polar(cx, cy, r1, a)
    return line(f"M{x0} {y0} L{x1} {y1}", w)


def tip(x: float, y: float, a: float, size: float, w: float) -> Geo:
    """An open arrow head at (x, y), pointing towards `a` degrees."""
    p = [polar(x, y, size, a + 180 + d) for d in (-42, 42)]
    return line(f"M{p[0][0]} {p[0][1]} L{x} {y} L{p[1][0]} {p[1][1]}", w)


# ---- signs: lines only ---------------------------------------------------------
@ui("close")
def _(k: Ink):
    k.mark("M9.5 9.5 L38.5 38.5 M38.5 9.5 L9.5 38.5")


@ui("check")
def _(k):
    k.mark("M6.5 25.6 L18.4 37.5 L41.5 11.6")


@ui("chevron-down")
def _(k):
    k.mark("M8.6 16.6 L24 32 L39.4 16.6")


@ui("chevron-up")
def _(k):
    k.mark("M8.6 32 L24 16.6 L39.4 32")


@ui("chevron-right")
def _(k):
    k.mark("M16.6 8.6 L32 24 L16.6 39.4")


@ui("arrow-left")
def _(k):
    k.mark("M42.5 24 H6.6 M21.4 8.6 L6 24 L21.4 39.4")


@ui("plus")
def _(k):
    k.mark("M24 6.5 V41.5 M6.5 24 H41.5")


@ui("minus")
def _(k):
    k.mark("M6.5 24 H41.5")


@ui("max")
def _(k):
    k.mark("M7 6.6 H41 M24 42.4 V17.6 M10.4 30 L24 16.4 L37.6 30")


@ui("swap")
def _(k):
    k.mark("M14.6 42 V7 M5 16.4 L14.6 6.8 L24.2 16.4 M33.4 6 V41 M23.8 31.6 L33.4 41.2 L43 31.6")


@ui("trade")
def _(k):
    k.mark("M6 14.6 H41 M31.6 5 L41.2 14.6 L31.6 24.2 M42 33.4 H7 M16.4 23.8 L6.8 33.4 L16.4 43")


@ui("embargo")
def _(k):
    # Its ships do not sail any more: the sign of the Influence's embargo.
    DRAW["trade-ship"](k)
    k.mark("M5.4 4 L42.6 45", w=k.w + 0.4, gap=2.6)


@ui("cycle")
def _(k):
    a = arc(24, 24, 17, 196, 330, k.w)
    x, y = polar(24, 24, 17, 332)
    one = join(a, tip(x + 0.6, y + 1.2, 66, 12, k.w))
    k.dot(one, turn(one, 180))


@ui("day-night")
def _(k):
    # The sun, and the night that follows it.
    w = k.w * 0.9
    k.dot(circ(17, 17, 7.8), *(line_at(17, 17, 12.6, 15.6, a, w) for a in (-36, -81, -126, -171, 144, 108)))
    night = circ(32, 32, 14.2) - circ(25, 25, 11.6)
    k.dot(soft(night, 1), gap=2.4)


@ui("seasons")
def _(k):
    # Half a sun, half a snowflake.
    w = k.w * 0.9
    k.dot(circ(20.4, 24, 9.8) - rr(20.4, 0, 30, 48))
    k.dot(*(line_at(20.4, 24, 14.4, 18, a, w) for a in (-108, -144, 180, 144, 108)))
    flake = join(line("M27.6 24 V4", w), line("M21.6 6.6 L27.6 12.6 L33.6 6.6", w))
    k.dot(*(turn(flake, a, 27.6, 24) for a in (30, 90, 150)))


@ui("replay")
def _(k):
    x, y = polar(24, 24.6, 17.4, 206)
    k.dot(arc(24, 24.6, 17.4, 208, 500, k.w), line(f"M{x - 1.2} {y - 11.6} V{y + 1} H{x + 11.6}", k.w))


@ui("fullscreen")
def _(k):
    k.dot(spin(line("M6.6 17.4 V10 C6.6 8 8 6.6 10 6.6 H17.4", k.w), 4))


@ui("fullscreen-exit")
def _(k):
    k.dot(spin(line("M17.6 6.4 V14 C17.6 16.2 16.2 17.6 14 17.6 H6.4", k.w), 4))


@ui("search")
def _(k):
    k.dot(line_ring(20.4, 20.4, 13.6, k.w), line("M30.6 30.6 L42 42", k.w + 1))


@ui("link")
def _(k):
    half = join(
        arc(15, 33, 9, 45, 225, k.w),
        line(f"M{15 + 6.36} {33 + 6.36} L{27.6} {33.2} M{15 - 6.36} {33 - 6.36} L{14.8} {20.4}", k.w),
    )
    k.dot(half, turn(half, 180), line("M19 29 L29 19", k.w))


@ui("infinity")
def _(k):
    k.mark("M24 24 C19.4 17.4 16.6 14 12.4 14 C7.4 14 4.4 18.6 4.4 24 C4.4 29.4 7.4 34 12.4 34 C16.6 34 19.4 30.6 24 24 C28.6 17.4 31.4 14 35.6 14 C40.6 14 43.6 18.6 43.6 24 C43.6 29.4 40.6 34 35.6 34 C31.4 34 28.6 30.6 24 24 Z")


@ui("trend-up")
def _(k):
    k.mark("M4.6 36.6 L18 23.2 L26.4 31.6 L43 12.4 M29.6 11.4 H43.4 V25.2")


@ui("trend-down")
def _(k):
    k.mark("M4.6 11.4 L18 24.8 L26.4 16.4 L43 35.6 M29.6 36.6 H43.4 V22.8")


@ui("wind")
def _(k):
    k.mark("M4.6 17.6 H27 C31.4 17.6 33.6 15 33.6 11.8 C33.6 8.8 31.4 6.6 28.6 6.6 C26.4 6.6 24.8 7.6 24 9.2 M4.6 26 H36.4 C40.8 26 43.4 23.4 43.4 20 C43.4 17 41.2 14.8 38.4 14.8 M4.6 34.4 H24.6 C28.4 34.4 30.6 36.4 30.6 39 C30.6 41.4 28.8 43 26.6 43 C24.8 43 23.4 42.2 22.8 40.8", w=k.w - 0.4)


@ui("focus")
def _(k):
    # Bring the map here.
    k.dot(line_ring(24, 24, 13, k.w), circ(24, 24, 3.6), spin(line("M24 4.6 V11", k.w), 4))


@ui("export")
def _(k):
    k.mark("M24 5 V28 M13.6 18.6 L24 29 L34.4 18.6 M6.6 30 V38 C6.6 40.4 8 41.8 10.4 41.8 H37.6 C40 41.8 41.4 40.4 41.4 38 V30")


# ---- doors, players, people ---------------------------------------------------------
def door(k: Ink):
    k.body(rr(20.4, 4.4, 22, 39.2, 4))


@ui("enter")
def _(k):
    door(k)
    k.dot(line("M4.4 24 H29.6 M19.4 13.6 L29.8 24 L19.4 34.4", k.w), gap=2.6)


@ui("exit")
def _(k):
    k.body(rr(5.6, 4.4, 22, 39.2, 4))
    k.dot(line("M18.4 24 H43 M32.8 13.6 L43.2 24 L32.8 34.4", k.w), gap=2.6)


def bust(cx=24.0, top=4.0, h=40.0, w=36.0) -> tuple[Geo, Geo]:
    """A head and shoulders."""
    r = h * 0.235
    head = circ(cx, top + r, r)
    s, b = w / 2, top + h
    y = top + 2 * r + h * 0.075
    body = path(f"M{cx - s} {b} C{cx - s} {y + h * 0.06} {cx - s * 0.62} {y} {cx} {y} C{cx + s * 0.62} {y} {cx + s} {y + h * 0.06} {cx + s} {b} Z")
    return head, body


@ui("player")
def _(k):
    head, body = bust()
    k.body(body, r=2)
    k.body(head)


@ui("team")
def _(k):
    head, body = bust(33.4, 5.6, 32, 25)
    k.body(body, r=1.6)
    k.body(head)
    head, body = bust(17.6, 9.4, 34, 30)
    k.body(join(head.buffer(0.01)), gap=2.6)
    k.body(body, gap=2.6, r=1.6)


@ui("ai")
def _(k):
    # A country the computer plays.
    k.dot(rr(22, 5, 4, 7), circ(24, 5.4, 3.4))
    k.dot(both(rr(1.6, 21, 4, 11, 2)))
    k.body(rr(7.6, 11.4, 32.8, 30, 7))
    k.cut(circ(17.4, 24, 3.5), circ(30.6, 24, 3.5), rr(16, 31.4, 16, 3.4, 1.7))


@ui("incognito")
def _(k):
    k.body(path("M12.4 21 L15.4 8.6 C15.9 6.6 17.8 5.6 19.6 6.4 L24 8.2 L28.4 6.4 C30.2 5.6 32.1 6.6 32.6 8.6 L35.6 21 Z"))
    k.dot(rr(3.4, 20, 41.2, k.w, k.w / 2))
    glass = circ(13.4, 35, 7.6)
    k.body(glass).body(mirror(glass))
    k.dot(arc(24, 36.4, 4.4, 200, 340, k.w * 0.8))


@ui("swap-country")
def _(k):
    # Another flag for you.
    k.dot(rr(17.4, 14.4, k.w * 0.8, 19.6, 1.8))
    k.body(path("M19 15.4 C22.6 13.2 25.8 17.4 32.8 15.4 V25.4 C25.8 27.4 22.6 23.2 19 25.4 Z"), r=0.6)
    a = arc(24, 24, 18.6, 196, 330, k.w * 0.92)
    x, y = polar(24, 24, 18.6, 332)
    one = join(a, tip(x + 0.6, y + 1.2, 66, 11, k.w * 0.92))
    k.dot(one, turn(one, 180))


@ui("tribe")
def _(k):
    # A people without a country: its tent.
    k.dot(line("M24 9 L17.6 2.8 M24 9 L30.4 2.8", k.w * 0.8))
    k.body(poly((24, 7.4), (43.4, 43.6), (4.6, 43.6), r=0))
    if k.solid:
        k.cut(poly((24, 24), (31.6, 45), (16.4, 45), r=0))
    else:
        k.dot(line("M24 24.6 L17.4 42 M24 24.6 L30.6 42", k.w * 0.85) - rr(0, 43.4, 48, 9))


@ui("nation")
def _(k):
    # A government: its dome, its columns, its flag.
    k.dot(rr(22.4, 2, 3.2, 9, 1.2), path("M25 2.4 L33.4 5 L25 8 Z", r=0.4))
    k.body(path("M11.6 23.6 C11.6 15 17 10.4 24 10.4 C31 10.4 36.4 15 36.4 23.6 Z"))
    k.dot(rr(4.4, 22.4, 39.2, 4.6, 1.6))
    k.dot(*(rr(x, 28.4, 5, 9.6, 1) for x in (8.4, 17.2, 25.8, 34.6)))
    k.dot(rr(3, 39.4, 42, 5.4, 1.8))


@ui("clan")
def _(k):
    # The banner a team hangs up.
    k.dot(rr(4.6, 3.6, 38.8, 5, 2.4))
    k.body(poly((9.6, 6), (38.4, 6), (38.4, 45), (24, 35.6), (9.6, 45), r=1))
    k.dot(rr(4.6, 3.6, 38.8, 5, 2.4))
    k.cut(star(24, 21.4, 8.6, 3.9, r=0.5))


@ui("crown")
def _(k):
    k.body(path("M5.4 14.4 L14.6 22.6 L24 8.4 L33.4 22.6 L42.6 14.4 L38.6 41 H9.4 Z"))
    k.dot(circ(24, 6.6, 3.6), circ(4.8, 13, 3), circ(43.2, 13, 3))
    k.etch("M12.4 33.6 H35.6")


# ---- treaties, gifts ------------------------------------------------------------------
def handshake(k: Ink):
    """Two hands that shake, one thumb over the other."""
    hands = soft(path("M17.6 11.4 L24 9.4 L30.4 11.4 L39.6 28.4 L28 40.2 C25.6 42.6 22.4 42.6 20 40.2 L8.4 28.4 Z"), 0.8)
    k.body(hands, r=0)
    w = {"fill": 2.8, "pen": 2.8, "bold": 3.3}[k.hand]
    k.cut(line("M26.4 10.6 L17.6 19 C15.4 21.6 18.4 25.6 21.8 24 L27.4 20.6 L36.4 30", w).intersection(hands))
    if k.solid:
        k.cut(line("M31.6 36 L26.6 31", w), line("M26 41.4 L21 36.4", w))
    else:
        k.cut(line("M30 36.4 L24.6 31", w).intersection(hands))
    k.dot(both(poly((12, 5.6), (17, 8.4), (6.6, 27.8), (1.2, 25), r=1)))


@ui("alliance")
def _(k):
    handshake(k)


@ui("break-alliance")
def _(k):
    # The link is broken.
    half = join(
        arc(12.6, 35.4, 8.6, 45, 225, k.w + 0.4),
        line(f"M{12.6 + 6.08} {35.4 + 6.08} L24.4 35.8 M{12.6 - 6.08} {35.4 - 6.08} L12.2 23.6", k.w + 0.4),
    )
    marks = line("M15.4 5 V11.6 M5 15.4 H11.6", k.w * 0.92)
    k.dot(half, turn(half, 180), marks, turn(marks, 180))


@ui("traitor")
def _(k):
    # A dagger.
    s = {"fill": 6.4, "pen": 7, "bold": 7.6}[k.hand]
    k.body(path(f"M{24 - s} 18 H{24 + s} V33 C{24 + s} 37 {24 + s * 0.5} 42 24 46.6 C{24 - s * 0.5} 42 {24 - s} 37 {24 - s} 33 Z"), r=0.5)
    k.dot(path("M8 11.4 C8 9.6 9.6 9 11.2 9.6 C18 12 30 12 36.8 9.6 C38.4 9 40 9.6 40 11.4 V13.6 C40 15 39.2 15.8 38 16.2 C30 18.8 18 18.8 10 16.2 C8.8 15.8 8 15 8 13.6 Z", r=0.8), rr(21, 4, 6, 9, 1), circ(24, 4.8, 4))
    if k.solid:
        k.cut(line("M24 23.4 V37", 2.6))


@ui("peace")
def _(k):
    # The dove and its branch.
    dove = path("M38.6 12.4 L34.4 9.6 C31.8 5.6 26 5.8 23.4 10.4 L21.4 14.6 C16.6 13 11.4 8 9.6 1.4 C4 9 4.2 18 9.2 24.4 L-2.4 30 C1.6 36.4 7 38.4 12 37.6 C13.6 41 18 43 22.4 42 C31 40 34.6 30 34.4 18 Z")
    k.body(dove, r=0.8)
    if k.solid:
        k.cut(circ(29.4, 12.6, 2.1))
        k.etch("M11.8 25 C16 27.6 21 27 24.4 23.6")
    k.dot(line("M41.4 17.6 C42.6 22.6 42 27.6 39.6 32.6", 3), ell(45.6, 22.6, 5.2, 2.9, -56), ell(44.4, 32, 5.2, 2.9, -40))


def palm(k: Ink):
    """An open hand that gives."""
    k.dot(rr(2.6, 27.4, 7, 16.6, 1.8))
    k.body(path("M12.4 29 C16.4 25.6 20.4 25.6 24 28.6 H30.4 C33.6 28.6 34.4 33 31 34 L40.6 28.8 C44 27.2 46.8 30.8 44 33.4 L33.6 41.6 C31.8 43 30.4 43.4 28 43.4 H12.4 Z"), r=0.8)
    k.etch("M23.4 34.8 H30.4")


@ui("donate-gold")
def _(k):
    palm(k)
    k.body(circ(27, 14.4, 10.4))
    k.cut(rr(25.6, 9.4, 2.8 if k.solid else 3, 10, 1.4))


@ui("donate-troops")
def _(k):
    # The same hand gives a soldier.
    palm(k)
    k.body(join(helmet(27, 13.4, 25), path("M20 12 H34 V15.4 C34 20.8 31.2 23.8 27 23.8 C22.8 23.8 20 20.8 20 15.4 Z", r=0.6)))
    if not k.solid:
        k.etch("M16.4 13.4 H37.6", w=2.6)


# ---- money, trade -------------------------------------------------------------------
@ui("coins")
def _(k):
    k.body(circ(31, 16.8, 13.4))
    k.body(circ(18, 30, 15.2), gap=2.6)
    k.cut(rr(16.4, 22.4, 3.2 if k.solid else 3.6, 15.2, 1.6))


@ui("cart")
def _(k):
    k.mark("M3.6 6.6 H8.4 C9.8 6.6 10.6 7.4 10.9 8.8 L15.6 32.6 H38.6")
    k.body(poly((11.6, 12.4), (44, 12.4), (39.6, 28), (14.8, 28), r=1.6))
    k.dot(circ(18.4, 41, 3.8), circ(35, 41, 3.8))


def cargo() -> tuple[Geo, list[Geo]]:
    hull = poly((2, 30), (46, 30), (39.4, 42.6), (9, 42.6))
    boxes = [rr(7.6, 18.2, 9.6, 9.4, 1.4), rr(19.4, 18.2, 9.6, 9.4, 1.4), rr(13.6, 6.6, 9.6, 9.4, 1.4), rr(32, 11, 8.6, 16.6, 1.6)]
    return hull, boxes


@ui("trade-ship")
def _(k):
    hull, boxes = cargo()
    k.body(hull)
    for b in boxes:
        k.body(b, r=1) if k.solid else k.dot(b - b.buffer(-3.2))
    if k.solid:
        k.cut(rr(34.4, 14.4, 3.8, 3.4, 0.8))


# ---- time and speed --------------------------------------------------------------------
@ui("play", lean=(1.8, 0))
def _(k):
    k.body(poly((10.6, 5.4), (42, 24), (10.6, 42.6), r=3))


@ui("pause")
def _(k):
    k.body(rr(8, 6, 11.6, 36, 3)).body(rr(28.4, 6, 11.6, 36, 3))


@ui("step", lean=(0.6, 0))
def _(k):
    k.body(poly((7.4, 6.4), (32, 24), (7.4, 41.6), r=2.4))
    k.dot(rr(35.6, 6.4, 5.4, 35.2, 2.6))


@ui("fast-forward", lean=(0.8, 0))
def _(k):
    one = poly((4, 9.4), (24.4, 24), (4, 38.6), r=2)
    k.body(one).body(move(one, 20.6))


@ui("clock")
def _(k):
    k.body(circ(24, 24, 21))
    k.cut(line("M24 12.4 V24 L32 29.4", 4 if k.solid else k.w * 0.95))


@ui("hourglass")
def _(k):
    k.body(path("M11 8 H37 V11.4 C37 18 30.6 20.6 28.4 24 C30.6 27.4 37 30 37 36.6 V40 H11 V36.6 C11 30 17.4 27.4 19.6 24 C17.4 20.6 11 18 11 11.4 Z"), r=0.6)
    if k.solid:
        k.cut(path("M15.6 10.6 H32.4 C32.2 13 30.6 14.6 28.6 16.2 H19.4 C17.4 14.6 15.8 13 15.6 10.6 Z", r=0.6))
    else:
        k.dot(path("M17 38.4 C18 33.6 21.6 32.4 24 30 C26.4 32.4 30 33.6 31 38.4 Z", r=0.5))
    k.dot(rr(7.4, 4, 33.2, 5.4, 2.4), rr(7.4, 38.6, 33.2, 5.4, 2.4))


@ui("gauge")
def _(k):
    dial = circ(24, 27.6, 21) - rr(0, 38.4, 48, 20)
    k.body(dial, r=2)
    k.cut(line("M24 29.4 L33 18.6", 4.4 if k.solid else k.w), circ(24, 29.6, 4 if k.solid else 3.8))
    if k.solid:
        k.cut(circ(11.4, 28, 2), circ(15, 18.4, 2), circ(24, 14.2, 2))


# ---- the world ---------------------------------------------------------------------------
@ui("globe")
def _(k):
    k.body(circ(24, 24, 21))
    w = 2.7 if k.solid else k.w * 0.8
    k.cut(line_ring(24, 24, 1, 0.1).buffer(0) if False else ell(24, 24, 9.6, 21.4) - ell(24, 24, 9.6 - w, 21.4 - w * 0.4), line("M4.6 17 H43.4 M4.6 31 H43.4", w, cap="flat").intersection(circ(24, 24, 20.6)))


@ui("map")
def _(k):
    left = poly((4.4, 11), (15.6, 5.6), (15.6, 37.4), (4.4, 42.6), r=1.4)
    mid = poly((18.2, 5.8), (29.8, 11), (29.8, 42.4), (18.2, 37.2), r=1.4)
    right = poly((32.4, 10.8), (43.6, 5.4), (43.6, 37), (32.4, 42.4), r=1.4)
    if k.solid:
        k.body(left).body(mid).body(right)
    else:
        k.body(poly((4.4, 11), (16.6, 5.4), (31.4, 11.4), (43.6, 5.4), (43.6, 37), (31.4, 42.6), (16.6, 36.6), (4.4, 42.6)))
        k.mark("M16.8 7 V36 M31.2 12 V41", w=k.w * 0.85)


@ui("mountains")
def _(k):
    k.body(poly((23, 42), (34, 17.4), (46, 42), r=1.6))
    k.body(poly((2, 42), (19, 7.4), (36, 42), r=1.6), gap=2.4 if k.solid else 0)
    snow = path("M19 9.4 L26 23.8 L21.8 21.4 L19 25 L15.6 21.4 L12 23.8 Z", r=0.4)
    k.cut(path("M10.4 25.4 L15.6 21.6 L19 25.8 L22.4 21.6 L27.6 25.4 L26.2 28.4 L22.8 25.6 L19 30 L15.2 25.6 L11.8 28.4 Z", r=0.3)) if k.solid else k.cut(line("M12 24.4 L15.8 21.6 L19 25.4 L22.2 21.6 L26 24.4", k.w * 0.75))


@ui("flag")
def _(k):
    k.dot(rr(6.4, 4, 5.4, 40.4, 2.6))
    k.body(path("M9.4 7 C18 1.6 27 12.4 42.4 7 V28.4 C27 33.8 18 23 9.4 28.4 Z"))
    k.dot(rr(6.4, 4, 5.4, 40.4, 2.6))


@ui("pin")
def _(k):
    k.body(path("M24 45.4 C16 36.4 8 28 8 19 A16 16 0 0 1 40 19 C40 28 32 36.4 24 45.4 Z"), r=0.8)
    k.hole(circ(24, 19, 6)) if k.solid else k.dot(circ(24, 19, 5.4))


@ui("place")
def _(k):
    # Put it down here.
    k.dot(line("M24 4.6 V29 M13.4 19 L24 29.6 L34.6 19", k.w))
    ring = ell(24, 35, 20.4, 9)
    ring -= ell(24, 35, 20.4 - k.w, 9 - k.w * 0.8)
    k.ink = join(k.ink, ring - line("M24 4.6 V29 M13.4 19 L24 29.6 L34.6 19", k.w + 5))


@ui("picker")
def _(k):
    # Point at it on the map.
    k.body(path("M17.4 27.6 V8 A3.9 3.9 0 0 1 25.2 8 V20 L36.6 22.4 C39.6 23 41 25 40.6 28 L39 38.4 C38.4 42 36 44.4 32.4 44.4 H24.6 C22 44.4 20 43.4 18.4 41.4 L8.6 29.8 C6.4 26.8 9.8 23.4 12.8 25 Z"), r=0.8)
    if k.solid:
        k.etch("M26.4 25.6 V31 M32.4 27 V32", w=2.6)


@ui("stone")
def _(k):
    # A memorial stone.
    k.body(path("M12 38.6 V17 C12 9.6 17.4 4 24 4 C30.6 4 36 9.6 36 17 V38.6 Z"))
    k.dot(rr(5, 38, 38, 6, 2))
    k.cut(star(24, 17.6, 6, 2.8, r=0.4), rr(17.4, 27.4, 13.2, 3, 1.5))


# ---- objects ---------------------------------------------------------------------------------
@ui("settings")
def _(k):
    teeth = spin(path("M19 3 H29 L31 12 H17 Z"), 8)
    k.body(join(circ(24, 24, 16.4), teeth).intersection(circ(24, 24, 21.4)), r=1.2)
    k.hole(circ(24, 24, 6.8)) if k.solid else k.dot(line_ring(24, 24, 5.4, k.w * 0.8))


@ui("build")
def _(k):
    # The hammer of the building site.
    head = path("M12.6 20.4 L25.6 7.4 C31.4 3.4 38 5.6 41.4 9 L35.4 11 L37.6 13.2 L41 16.6 L34.4 23.2 L31 19.8 L22.4 28.4 L19 25 Z", r=1)
    k.dot(EMPTY)
    grip = line("M8.4 39.6 L23.6 24.4", 8.6)
    k.body(grip)
    k.body(path("M15.6 14.4 L22.4 7.6 C27 3 34.4 3.4 39.4 6.6 L33.4 11.4 L43.4 21.4 L36.4 28.4 L29.4 21.4 L26 24.8 Z"), gap=2.4)


@ui("wrench")
def _(k):
    k.body(turn(path("M18.4 3.8 C12.4 6 8.8 11.4 8.8 17 C8.8 23 12.4 28 17.6 30.2 V41 C17.6 45 20 47.4 24 47.4 C28 47.4 30.4 45 30.4 41 V30.2 C35.6 28 39.2 23 39.2 17 C39.2 11.4 35.6 6 29.6 3.8 V15 L24 18.4 L18.4 15 Z"), 45, 24, 24), r=1.2)
    if k.solid:
        k.cut(turn(circ(24, 40.6, 2.6), 45, 24, 24))


@ui("brush")
def _(k):
    k.body(path("M41 3.6 C44.6 3 45.6 4.6 44.8 7.4 C42.4 15 36 23.4 28.4 29 L20.2 20.8 C25.4 13 33.4 5.8 41 3.6 Z"))
    k.body(path("M17.8 23.4 L25.8 31.4 C26.4 38.6 21 44.4 13 44.4 H4 C7.6 41.6 7 38 8 33 C9.2 27 13 24 17.8 23.4 Z"), gap=1.4 if k.solid else 0)


@ui("camera")
def _(k):
    k.body(join(rr(3.4, 12.4, 41.2, 29, 5), poly((15.6, 14), (18.6, 6.6), (29.4, 6.6), (32.4, 14), r=1.4)))
    k.cut(line_ring(24, 26.2, 7.6, 3.2)) if k.solid else k.dot(line_ring(24, 26.2, 6.2, k.w * 0.85))


@ui("flask")
def _(k):
    k.body(path("M18.4 6 H29.6 V18.6 L41.4 37 C43.4 40.6 41.6 44 37.6 44 H10.4 C6.4 44 4.6 40.6 6.6 37 L18.4 18.6 Z"))
    k.dot(rr(14.4, 3.6, 19.2, 5, 2.4))
    if k.solid:
        k.cut(path("M20.8 21 H27.2 L31.6 28 C28.6 29.8 26 26.4 22.6 27 C20.6 27.4 19 28.4 16.4 28 Z", r=0.5))
    else:
        k.cut(line("M13.4 31.4 C18 27.6 22 33.8 27 31.4 C29.6 30 32 29.6 34.6 31.4", k.w * 0.8))


@ui("book")
def _(k):
    page = path("M22.4 11.4 C18 7 11.4 6 3.6 6.6 V36.6 C11.4 36 18 37.4 22.4 42 Z")
    k.body(page, r=1).body(mirror(page), r=1)
    for y in (16.4, 24.4):
        k.etch(f"M9.4 {y} C12.4 {y} 14.6 {y + 0.6} 17 {y + 1.8}", w=2.6 if k.solid else 2.8)
        k.etch(f"M38.6 {y} C35.6 {y} 33.4 {y + 0.6} 31 {y + 1.8}", w=2.6 if k.solid else 2.8)


@ui("file")
def _(k):
    k.body(poly((8.4, 3.6), (28.4, 3.6), (39.6, 14.8), (39.6, 44.4), (8.4, 44.4), r=3))
    k.cut(line("M27 4 V16.2 H39", 2.6 if k.solid else k.w * 0.85))
    k.etch("M16 26 H32 M16 34 H32", w=3 if k.solid else k.w * 0.85)


@ui("film")
def _(k):
    # A strip of film: its holes, one picture.
    k.body(rr(3.4, 7, 41.2, 34, 4.4))
    if k.solid:
        k.cut(*(rr(x, y, 4.6, 4.2, 1) for x in (8.2, 17.2, 26.2, 35.2) for y in (10.8, 33)))
        k.cut(poly((19.4, 17.8), (31.2, 24), (19.4, 30.2), r=1))
    else:
        w = k.w * 0.8
        k.etch("M5 16.6 H43 M5 31.4 H43", w=w)
        k.etch("M17 10 V16 M31 10 V16 M17 32 V38 M31 32 V38", w=w)


@ui("newspaper")
def _(k):
    # The front page over the sheets behind it: a picture, a title, lines.
    k.body(path("M3.4 16.6 H12 V41.4 H9.4 C6 41.4 3.4 38.8 3.4 35.4 Z"))
    k.body(path("M11 10 C11 8 12.4 6.6 14.4 6.6 H41.2 C43.2 6.6 44.6 8 44.6 10 V35.8 C44.6 39 42.2 41.4 39 41.4 H8.6 C10.4 40.4 11 38.4 11 35.8 Z"), gap=2.4 if k.solid else 0)
    w = 2.8 if k.solid else k.w * 0.8
    k.cut(rr(17, 13, 9.6, 9.4, 1))
    k.etch("M32 14.6 H38.6 M32 21 H38.6 M18.4 28.4 H38.6 M18.4 34.8 H38.6", w=w)


def speaker(k: Ink) -> None:
    k.body(path("M7 17 H13.4 L24.6 7.4 C25.6 6.6 26.8 7.2 26.8 8.4 V39.6 C26.8 40.8 25.6 41.4 24.6 40.6 L13.4 31 H7 C5 31 3.6 29.6 3.6 27.6 V20.4 C3.6 18.4 5 17 7 17 Z"))


@ui("sound")
def _(k):
    speaker(k)
    k.dot(arc(23, 24, 11.4, -38, 38, k.w), arc(23, 24, 20.4, -42, 42, k.w))


@ui("sound-off")
def _(k):
    speaker(k)
    k.mark("M33 18.4 L43.6 29.6 M43.6 18.4 L33 29.6")


@ui("save")
def _(k):
    k.body(path("M5 9.4 C5 6.6 6.6 5 9.4 5 H34 L43 14 V38.6 C43 41.4 41.4 43 38.6 43 H9.4 C6.6 43 5 41.4 5 38.6 Z"))
    if k.solid:
        k.cut(rr(14.4, 8.4, 17, 8.6, 1.4), rr(13, 25.4, 22, 14.2, 1.8))
        k.dot(rr(24.6, 8, 4, 6.6, 0.8))
    else:
        k.mark("M15.6 7 V15.6 H30 V7 M13.6 41 V27.4 H34.4 V41", w=k.w * 0.85)


@ui("lock")
def _(k):
    k.dot(line("M14.4 24 V15 A9.6 9.6 0 0 1 33.6 15 V24", k.w + (0.6 if k.solid else 0)))
    k.body(rr(6.6, 20.4, 34.8, 23.6, 4.6))
    k.cut(circ(24, 30, 3), rr(22.4, 30, 3.2, 7.4, 1.6))


@ui("trash")
def _(k):
    k.dot(rr(5, 9.4, 38, 5, 2.4), line("M17.4 9.6 V7.6 C17.4 5.6 18.6 4.6 20.4 4.6 H27.6 C29.4 4.6 30.6 5.6 30.6 7.6 V9.6", k.w * 0.8))
    k.body(poly((9, 17), (39, 17), (36.6, 44), (11.4, 44), r=2.4)) if k.solid else k.body(poly((9.4, 12), (38.6, 12), (36.6, 44), (11.4, 44), r=2.4))
    k.dot(rr(5, 9.4, 38, 5, 2.4))
    k.etch("M19.2 24 L19.8 37 M28.8 24 L28.2 37", w=3 if k.solid else k.w * 0.8)


@ui("monitor")
def _(k):
    k.body(rr(3, 5.4, 42, 28.6, 4))
    k.dot(rr(20.4, 33, 7.2, 6), rr(12, 38.4, 24, 5, 2.4))
    if k.solid:
        k.cut(rr(8, 10.4, 32, 18.6, 1.6))
        k.dot(poly((8.6, 28.4), (18, 17), (25, 25), (30, 20), (39.4, 28.4), r=0.6))
    else:
        k.dot(poly((10, 29), (18.6, 18.6), (25, 25.4), (29.6, 21.4), (38, 29), r=0.6))


@ui("megaphone")
def _(k):
    k.dot(path("M12.6 30 H20.4 L23 43 C23.2 44.4 22.4 45.2 21 45.2 H17.4 C16 45.2 15.2 44.6 14.8 43.2 Z", r=0.6))
    k.body(path("M4 20.6 C4 18 5.6 16.6 8 16.6 H16.6 L35 5.6 V41.4 L16.6 30.6 H8 C5.6 30.6 4 29 4 26.6 Z"))
    k.mark("M41 17 C43.6 20.6 43.6 26.4 41 30")
    if not k.solid:
        k.mark("M17.6 17 V30", w=k.w * 0.8)


@ui("chat")
def _(k):
    k.body(join(rr(3.4, 5, 41.2, 31, 9), poly((10.4, 30), (24, 33), (10.4, 45.4), r=1)))
    k.cut(*(circ(x, 20.6, 2.9) for x in (14, 24, 34)))


@ui("emoji")
def _(k):
    k.body(circ(24, 24, 21))
    k.cut(circ(16.8, 19, 3), circ(31.2, 19, 3), arc(24, 24, 10.4, 25, 155, 3.6 if k.solid else k.w * 0.9))


def face(k, mouth: str, brows: str = "", eyes: float = 19):
    """What a country thinks of you, at 16 px: one disc, one mouth."""
    w = 3.8 if k.solid else k.w * 0.92
    k.body(circ(24, 24, 21))
    k.cut(circ(16.6, eyes, 3), circ(31.4, eyes, 3), line(mouth, w))
    if brows:
        k.cut(line(brows, w * 0.86))


@ui("face-friendly")
def _(k):
    face(k, "M14.6 27.6 C17.6 35.2 30.4 35.2 33.4 27.6")


@ui("face-wary")
def _(k):
    face(k, "M15.6 32.4 L32.4 29")


@ui("face-hostile")
def _(k):
    face(k, "M15.4 34.6 C18.6 28 29.4 28 32.6 34.6", "M12.6 13.6 L20.4 17 M35.4 13.6 L27.6 17", 22)


@ui("offline")
def _(k):
    # The waves of a connection, struck out.
    waves_ = join(arc(24, 38, 28.6, 222, 318, k.w), arc(24, 38, 17.4, 222, 318, k.w), circ(24, 36.4, 4.6))
    bar = line("M7 7 L41 41", k.w)
    k.dot(waves_)
    k.dot(bar, gap=3)


@ui("eye")
def _(k):
    k.body(path("M2.4 24 C8 14 15.4 9 24 9 C32.6 9 40 14 45.6 24 C40 34 32.6 39 24 39 C15.4 39 8 34 2.4 24 Z"))
    k.cut(line_ring(24, 24, 7.4, 3.2)) if k.solid else k.dot(circ(24, 24, 6))


@ui("dice")
def _(k):
    k.body(rr(4.4, 4.4, 39.2, 39.2, 8))
    k.cut(*(circ(x, y, 3.3) for x, y in ((14.6, 14.6), (33.4, 14.6), (24, 24), (14.6, 33.4), (33.4, 33.4))))


@ui("disconnected")
def _(k):
    # The plug is out.
    plug = path("M14 21.6 H34 V27 C34 33.6 30 37.4 26.6 38.6 V46 H21.4 V38.6 C18 37.4 14 33.6 14 27 Z")
    wall = path("M14.6 9.6 C14.6 5.4 17.4 2.6 21.4 2.6 H26.6 C30.6 2.6 33.4 5.4 33.4 9.6 Z")
    pins = join(rr(17.4, 14, 4.2, 9, 1.4), rr(26.4, 14, 4.2, 9, 1.4))
    k.body(turn(plug, 45))
    k.dot(turn(pins, 45))
    k.body(turn(move(wall, 0, -1.6), 45))


@ui("share")
def _(k):
    k.dot(line("M12 24 L36 10.4 M12 24 L36 37.6", k.w * 0.9))
    for x, y in ((11.4, 24), (36, 10.4), (36, 37.6)):
        k.body(circ(x, y, 7.4))


@ui("learn")
def _(k):
    k.body(path("M11 22 V33 C14.4 37.6 19 39.4 24 39.4 C29 39.4 33.6 37.6 37 33 V22 Z"))
    k.body(poly((24, 6.4), (46.4, 18.6), (24, 30.8), (1.6, 18.6), r=1.2), gap=2.4 if k.solid else 0)
    k.dot(line("M43 19.4 V33.4", k.w * 0.8), circ(43, 35.6, 3))


@ui("medal")
def _(k):
    ribbon = poly((9.6, 3.4), (20, 3.4), (30, 20), (20.4, 22), r=0.8)
    k.body(ribbon)
    k.body(mirror(ribbon), gap=2.2 if k.solid else 0)
    k.body(circ(24, 31.4, 13.2), gap=2.4 if k.solid else 0)
    k.cut(star(24, 31.8, 7.4, 3.4, r=0.4))


@ui("star")
def _(k):
    k.body(star(24, 25.6, 22.4, 10.2, r=1.6))


@ui("sparkle")
def _(k):
    def four(cx, cy, r):
        return path(f"M{cx} {cy - r} C{cx + r * 0.16} {cy - r * 0.36} {cx + r * 0.36} {cy - r * 0.16} {cx + r} {cy} C{cx + r * 0.36} {cy + r * 0.16} {cx + r * 0.16} {cy + r * 0.36} {cx} {cy + r} C{cx - r * 0.16} {cy + r * 0.36} {cx - r * 0.36} {cy + r * 0.16} {cx - r} {cy} C{cx - r * 0.36} {cy - r * 0.16} {cx - r * 0.16} {cy - r * 0.36} {cx} {cy - r} Z", r=0.5)

    k.body(four(19.6, 27, 18), r=0)
    k.dot(four(38, 10.6, 8.4))


@ui("diamond")
def _(k):
    # A gem: a new find under the ground.
    k.body(poly((12.4, 6.6), (35.6, 6.6), (45.4, 19), (24, 43.4), (2.6, 19), r=1.2))
    w = 2.5 if k.solid else k.w * 0.75
    k.cut(line("M5 19 H43 M17.6 19 L24 40 L30.4 19 M17.6 19 L24 8 L30.4 19", w).intersection(poly((12.4, 6.6), (35.6, 6.6), (45.4, 19), (24, 43.4), (2.6, 19), r=1.2)))


@ui("ranking")
def _(k):
    k.body(rr(2.6, 23.4, 13.6, 20.6, 1.8)).body(rr(31.8, 28.4, 13.6, 15.6, 1.8))
    k.body(rr(16.6, 13.6, 14.8, 30.4, 1.8), gap=2.2 if k.solid else 0)
    k.dot(star(24, 6.6, 5.8, 2.7, r=0.3))


@ui("columns")
def _(k):
    if k.solid:
        for x in (3.4, 18.2, 33):
            k.body(rr(x, 6, 11.6, 36, 2.4))
    else:
        k.body(rr(3.4, 6, 41.2, 36, 4))
        k.mark("M17.8 8 V40 M30.2 8 V40", w=k.w * 0.85)


# ---- war -------------------------------------------------------------------------------------
@ui("sword")
def _(k):
    # Attack.
    s = {"fill": 5.4, "pen": 5.8, "bold": 6.6}[k.hand]
    blade = poly((24, -4), (24 + s, 4), (24 + s, 29), (24 - s, 29), (24 - s, 4), r=0.8)
    k.body(turn(blade, 45, 24, 23))
    k.dot(turn(join(rr(11.4, 28.6, 25.2, 5.6, 2.6), rr(21.2, 33, 5.6, 10), circ(24, 45.4, 4.2)), 45, 24, 23))
    if k.solid:
        k.cut(turn(line("M24 6 V24", 2.4), 45, 24, 23))


@ui("shield")
def _(k):
    k.body(path("M24 2.6 C29 6.4 35.4 8.4 42 8.8 V22 C42 33.4 34.8 41 24 45.4 C13.2 41 6 33.4 6 22 V8.8 C12.6 8.4 19 6.4 24 2.6 Z"))
    k.cut(line("M15 24 L21.6 30.6 L33 17.6", 4 if k.solid else k.w))


@ui("target")
def _(k):
    # The goal, and the arrow in it.
    k.dot(line_ring(21.6, 26.4, 18, k.w))
    k.dot(line_ring(21.6, 26.4, 8.6, k.w * 0.95))
    k.dot(line("M22 26 L36 12", k.w * 0.85), path("M33 15 V7.4 L39.4 1.6 L40.8 7.2 L46.4 8.6 L40.6 15 Z", r=0.8), gap=2.2)


@ui("strategy")
def _(k):
    # Attacked from two sides at once.
    k.dot(line_ring(34, 14, 10, k.w), circ(34, 14, 3.4))
    k.dot(line("M2.6 14 H13.4 M7.4 7 L14.4 14 L7.4 21", k.w))
    k.dot(line("M34 45.4 V34.6 M27 40.6 L34 33.6 L41 40.6", k.w))


@ui("skull")
def _(k):
    k.body(path("M24 3.6 C35.6 3.6 42.4 11 42.4 20.6 C42.4 26.6 39.6 30.6 35.4 33.2 V39.6 C35.4 42.4 33.8 44.2 31 44.2 H17 C14.2 44.2 12.6 42.4 12.6 39.6 V33.2 C8.4 30.6 5.6 26.6 5.6 20.6 C5.6 11 12.4 3.6 24 3.6 Z"))
    k.cut(circ(16.4, 21.4, 4.8 if k.solid else 4), circ(31.6, 21.4, 4.8 if k.solid else 4), poly((24, 26.4), (27, 32), (21, 32), r=0.5))
    if k.solid:
        k.cut(rr(18.8, 37.4, 2.6, 8, 0.6), rr(26.6, 37.4, 2.6, 8, 0.6))


@ui("explosion")
def _(k):
    burst = []
    for i in range(18):
        r = (22.6 if i % 4 == 0 else 20) if i % 2 == 0 else 12
        burst.append(polar(24, 24, r, -90 + i * 20))
    k.body(poly(*burst, r=0.6), r=0.4)


@ui("report")
def _(k):
    # The alarm goes off.
    k.body(path("M11.4 37 V26.6 C11.4 19 17 13.6 24 13.6 C31 13.6 36.6 19 36.6 26.6 V37 Z"))
    k.dot(rr(6, 37.4, 36, 6.4, 2.4))
    k.dot(rr(21.6, 2.6, 4.8, 7, 2.2), line("M8.8 8.6 L12 12.4 M39.2 8.6 L36 12.4", 4.4))
    k.cut(line("M17.8 28 C17.8 23.6 20.4 20.8 24 20.4", 2.8 if k.solid else k.w * 0.8))


@ui("upgrade")
def _(k):
    k.body(path("M24 3 L43 22 H32.6 V31.4 H15.4 V22 H5 Z"))
    k.dot(rr(15.4, 34, 17.2, 4.4, 1.8), rr(15.4, 41, 17.2, 4.4, 1.8))


@ui("barricade")
def _(k):
    k.dot(rr(9, 6, 5.2, 38, 2), rr(33.8, 6, 5.2, 38, 2))
    board = rr(2.4, 12, 43.2, 15.6, 2.6)
    k.body(board)
    stripes = join(*(line(f"M{x} 30 L{x + 12} 10", 4 if k.solid else k.w * 0.8, cap="flat") for x in (3.6, 14.8, 26, 37.2)))
    k.cut(stripes.intersection(board.buffer(-2.2) if k.solid else board))


# ---- weather and disasters ------------------------------------------------------------------------
def cloud(k: Ink, dy=0.0):
    k.body(move(join(circ(16, 19.4, 9.6), circ(28.4, 15, 12), circ(37, 21.4, 7.8), rr(7, 18, 37.6, 11.2, 5.6)), 0, dy))


@ui("sun")
def _(k):
    k.body(circ(24, 24, 10.6))
    k.dot(spin(line("M24 4.4 V7.6", k.w * 0.95), 8))


@ui("moon")
def _(k):
    k.body(path("M20.4 4 C9.6 6 3.6 14.6 3.6 24.6 C3.6 36.4 12.4 44.6 23.6 44.6 C33 44.6 41 39 44 29.4 C31 34.6 14.4 24.4 20.4 4 Z"))


@ui("storm")
def _(k):
    cloud(k, -1.4)
    k.dot(poly((26.6, 23), (15.6, 36), (22.4, 36), (19, 46.6), (32, 32.4), (25, 32.4), (30.6, 23), r=0.5), gap=2.2)


@ui("rain")
def _(k):
    cloud(k, -1.4)
    k.dot(line("M15 34.4 L11.6 42 M25.6 34.4 L22.2 42 M36.2 34.4 L32.8 42", k.w * 0.9))


@ui("snowflake")
def _(k):
    w = k.w * 0.86
    k.dot(spin(join(line("M24 24 V4", w), line("M17.4 6.6 L24 13 L30.6 6.6", w)), 6))


@ui("hurricane")
def _(k):
    # Two arms that turn around a small eye.
    pts = []
    n = 60
    for i in range(n + 1):
        t = i / n
        pts.append((9.4 + 12.4 * t, 0.6 + 7.4 * math.sin(math.pi * min(1, 0.16 + t * 0.86)) ** 0.8, 20 + 215 * t))
    rim = [polar(24, 24, r + w / 2, a) for r, w, a in pts]
    back = [polar(24, 24, r - w / 2, a) for r, w, a in reversed(pts)]
    arm = poly(*rim, *back, r=0.5)
    for one in (arm, turn(arm, 180)):
        k.dot(one)
    k.dot(circ(24, 24, 5))


def thermometer(k: Ink, level: float):
    k.body(join(rr(9.6, 2.6, 13.4, 34, 6.7), circ(16.3, 35.4, 10)))
    if k.solid:
        k.cut(rr(14.3, 7.4, 4, max(0, level - 7.4), 2))
    else:
        k.dot(rr(14.6, level, 3.4, 36 - level, 1.6), circ(16.3, 35.4, 4.4))


@ui("heat")
def _(k):
    thermometer(k, 12)
    if k.solid:
        k.ink = join(k.ink, EMPTY)
    k.dot(circ(36.4, 14.6, 5), spin(line("M36.4 4.4 V5", 3.4), 8, 36.4, 14.6))


@ui("cold")
def _(k):
    thermometer(k, 25)
    k.dot(spin(join(line("M36.4 15 V5", 3.4), line("M33 5.6 L36.4 8.8 L39.8 5.6", 2.6)), 6, 36.4, 15))


@ui("drought")
def _(k):
    # The sun over the cracked ground.
    k.body(circ(24, 19.4, 8.6) - rr(0, 20.4, 48, 20), r=0.8)
    k.dot(*(turn(line("M24 2.8 V5.6", k.w * 0.85), a, 24, 19.4) for a in (-72, -36, 0, 36, 72)))
    k.body(rr(3, 25, 42, 20, 2.4))
    k.cut(line("M14.6 25 L18 31.4 L13 37 L16 45 M18 31.4 L28.4 33.6 L33.6 25 M28.4 33.6 L31 45 M34.6 38.6 L45 36", 2.6 if k.solid else k.w * 0.7).intersection(rr(3, 25, 42, 20, 2.4)))


@ui("flood")
def _(k):
    # A house in the water.
    k.body(poly((24, 3.4), (43, 19), (37.6, 19), (37.6, 32), (10.4, 32), (10.4, 19), (5, 19), r=1.2))
    k.cut(rr(20, 17.4, 8, 7.4, 1))
    k.dot(waves(3.6, 44.4, 33.4, 2.4, 3, k.w), gap=2.2)
    k.dot(waves(3.6, 44.4, 42.4, 2.4, 3, k.w))


@ui("quake")
def _(k):
    # A house split by the shock.
    k.body(poly((24, 3.6), (44.4, 20.4), (38.6, 20.4), (38.6, 37), (9.4, 37), (9.4, 20.4), (3.6, 20.4), r=1.2))
    crack = "M26.4 1 L20.6 14 L28 21 L20.6 29 L25 39"
    k.hole(line(crack, 3)) if k.solid else k.cut(line("M27 9 L21.6 16 L28 22 L21.4 28.6 L24.4 35", k.w * 0.75))
    k.mark("M3.6 43.6 H12 L16 40.8 L21 46 L26 41 L30 43.6 H44.4", w=k.w * 0.8, gap=1.8 if k.solid else 0)


@ui("waves")
def _(k):
    # The great wave.
    k.body(path("M2.6 40.6 C6.4 35 8.4 29.4 10.4 23 C13.4 12.6 21.6 6 31.4 6 C39 6 44.4 10.4 45.6 16.6 C42.6 14.4 38.6 14.4 36 17 C40 18 41.8 21 41.2 24.4 C38.6 21.6 33.2 21.6 30.6 25.4 C28 29.4 30.4 34.6 36 36 C39.4 36.8 43 36.4 45.6 35.4 V40.6 Z"), r=0.8)
    if k.solid:
        k.dot(EMPTY)


@ui("fire")
def _(k):
    k.body(path("M26.4 2.4 C28.6 12 41 16.6 41 28.6 C41 38.4 33.6 45 24 45 C14.4 45 7 38.4 7 28.6 C7 21.8 10.6 17.4 13.8 13.4 C15 17.6 16.8 20 19.4 21 C20 13.4 21.6 7.4 26.4 2.4 Z"), r=0.8)
    inner = path("M25 24.6 C27.2 28.6 31.6 30.4 31.6 35 C31.6 38.8 28.2 41 24 41 C19.8 41 16.4 38.8 16.4 35 C16.4 32.2 18.6 30.6 19.8 28.6 C21 30 21.8 30.4 23 30.4 C23 28.4 23.6 26.4 25 24.6 Z", r=0.4)
    k.cut(inner) if k.solid else k.dot(zoom(inner, 0.74, 24, 37))


@ui("virus")
def _(k):
    k.dot(spin(join(line("M24 5 V12", k.w * 0.8), circ(24, 4.6, 3.3)), 8))
    k.body(circ(24, 24, 13.6))
    k.cut(circ(19.4, 20.4, 3.1), circ(29.4, 22.6, 2.4), circ(22.6, 29.6, 2.4))


@ui("beetle")
def _(k):
    # A locust, its big folded leg.
    k.dot(line("M10.4 15.6 C10 10 7.4 6.6 3.4 5", k.w * 0.62))
    k.dot(line("M12.6 31 L8.4 41.4 M20.4 32 L19.6 41.4", k.w * 0.75))
    k.body(path("M3.6 22.6 C3.6 17 8.6 13.8 14 16 L43.4 28.8 C46.8 30.6 45.8 35 42 34.8 L16 33.4 C8.6 33 3.6 28.6 3.6 22.6 Z"), r=0.8)
    if k.solid:
        k.cut(circ(10.2, 21.8, 2))
    leg = join(poly((19.6, 30.6), (29, 7.4), (33.6, 9), (28.4, 32.6), r=1.6), line("M31.4 9 L38 42 H43.4", k.w * 0.75))
    k.dot(leg, gap=2)


@ui("bug")
def _(k):
    # Something wrong in the game.
    k.dot(both(line("M14.6 22 L5.6 16.6 M13.6 29.4 H3.6 M14.6 36 L6 42", k.w * 0.8)))
    k.dot(both(line("M18.6 9.4 L14.4 3.6", k.w * 0.75)))
    k.body(rr(13, 16.4, 22, 28.4, 11))
    k.body(path("M14.8 15.6 C14.8 10.4 18.4 7 24 7 C29.6 7 33.2 10.4 33.2 15.6 Z"), gap=2.2 if k.solid else 0)
    k.cut(circ(20.4, 27, 2.3), circ(27.6, 27, 2.3), circ(20.4, 35, 2.3), circ(27.6, 35, 2.3))


@ui("leaf")
def _(k):
    k.body(path("M42.6 5.4 C44.6 24 38.6 38.4 23 38.4 C14.4 38.4 8.6 33 8.6 24.8 C8.6 11.4 23 5 42.6 5.4 Z"))
    k.cut(line("M4.4 43.6 C11 34 19.4 25.6 31 17", 3 if k.solid else k.w * 0.85)) if k.solid else k.mark("M5 43.4 C11 34 19.4 25.6 31 17", w=k.w * 0.9)
    if k.solid:
        k.dot(line("M4.8 43.4 C6.6 40.6 8.6 37.8 11 35", k.w))


@ui("bolt")
def _(k):
    k.body(poly((27.6, 2.4), (7.4, 27.4), (20.6, 27.4), (17, 45.6), (40.6, 18.4), (26.6, 18.4), (32.4, 2.4), r=1.2))


@ui("heart")
def _(k):
    # Heal.
    k.body(path("M24 43.4 C10 33.6 3.4 26 3.4 17.4 C3.4 10.6 8.4 5.8 14.4 5.8 C18.6 5.8 22 8 24 11.6 C26 8 29.4 5.8 33.6 5.8 C39.6 5.8 44.6 10.6 44.6 17.4 C44.6 26 38 33.6 24 43.4 Z"))
    w = 4.6 if k.solid else k.w
    k.cut(line("M24 16.4 V30.4 M17 23.4 H31", w))


# ---- the ground under the cursor (the corner card): seen at 14 px -------------------------
@ui("house")
def _(k):
    k.dot(rr(33, 7, 6, 13, 1))
    k.body(poly((24, 4), (45, 23.4), (39.4, 23.4), (39.4, 44), (8.6, 44), (8.6, 23.4), (3, 23.4), r=1.2))
    k.cut(rr(19.4, 28.4, 9.2, 16.6, 1) - rr(0, 44, 48, 9))


@ui("ruin")
def _(k):
    # What is left of a house: a wall, half a roof.
    k.body(path("M8.6 44 V23.4 H3 L20.6 7 L23.4 15 L28.4 16.4 L26 24.4 L31.6 28 L29.4 35 L35 38.4 L34 44 Z"), r=0.8)
    k.cut(rr(14, 26, 6.4, 7.6, 0.8))
    k.dot(poly((37.4, 44), (39.4, 37.6), (45, 38.6), (46, 44), r=0.8))


def fir(cx: float, top: float, h: float, w: float) -> Geo:
    """A fir tree in two storeys."""
    s, b = w / 2, top + h
    return join(
        poly((cx, top), (cx + s * 0.76, top + h * 0.46), (cx - s * 0.76, top + h * 0.46), r=0.6),
        poly((cx, top + h * 0.22), (cx + s, top + h * 0.84), (cx - s, top + h * 0.84), r=0.8),
        rr(cx - 2.6, top + h * 0.8, 5.2, h * 0.2, 0.8),
    )


@ui("tree")
def _(k):
    k.body(fir(34.6, 14, 30, 22), r=0.4)
    k.body(fir(17.4, 3.4, 40.6, 29), gap=2.2, r=0.4)


@ui("paw")
def _(k):
    k.dot(ell(7.8, 21.4, 4.6, 6, -18), ell(18, 10.8, 5, 6.8, -6), ell(30, 10.8, 5, 6.8, 6), ell(40.2, 21.4, 4.6, 6, 18))
    k.body(path("M24 21.4 C31 21.4 37.6 29.6 37.6 36.4 C37.6 41 34.4 43.4 30.6 43 C28 42.6 26.4 41.6 24 41.6 C21.6 41.6 20 42.6 17.4 43 C13.6 43.4 10.4 41 10.4 36.4 C10.4 29.6 17 21.4 24 21.4 Z"))


@ui("road")
def _(k):
    k.body(poly((16.6, 4), (31.4, 4), (45, 44), (3, 44), r=1.6))
    k.cut(poly((22.4, 8.6), (25.6, 8.6), (26, 15.4), (22, 15.4), r=0.4), poly((21.8, 20), (26.2, 20), (26.7, 28), (21.3, 28), r=0.5), poly((21, 33), (27, 33), (27.7, 44), (20.3, 44), r=0.5))


@ui("river")
def _(k):
    # It comes from far away and widens.
    k.body(path("M23.6 3.6 H29 C26.6 9 31 11.4 36.4 15 C44 20.2 42.6 26.6 35.4 30 C30 32.6 31.4 37 40.4 44.4 H7 C6.4 33.6 13 28.4 20.4 25.4 C26.4 22.8 26.4 21 22 17.8 C17 14.2 18.4 7.4 23.6 3.6 Z"), r=0.8)
    k.etch("M17.6 37.6 C20 35.4 22 37.8 25.4 36", w=2.7)


@ui("field")
def _(k):
    # The furrows go to the horizon, under a low sun.
    k.dot(circ(24, 15, 8.6) - rr(0, 15.6, 48, 20))
    land = path("M3 44 V24.4 C10 18.6 38 18.6 45 24.4 V44 Z", r=1.4)
    k.body(land, gap=0 if not k.solid else 2.2)
    k.cut(line("M20.8 20 L10.6 46 M27.2 20 L37.4 46 M24 20 V46", 2.6 if k.solid else k.w * 0.7).intersection(land))


@ui("cloud")
def _(k):
    k.body(join(circ(13, 28.6, 9.6), circ(25.6, 20, 13), circ(36.4, 28, 9), rr(4, 25, 41, 14, 7)))


@ui("snow")
def _(k):
    cloud(k, -1.4)
    k.dot(circ(13.4, 35.4, 2.9), circ(24.4, 35.4, 2.9), circ(35.4, 35.4, 2.9), circ(18.9, 43.2, 2.9), circ(29.9, 43.2, 2.9))


@ui("mud")
def _(k):
    # A boot that sinks.
    k.body(path("M13 4 H26 V20.6 C31 22.6 38.4 23.4 39.4 30.4 V34 H13 Z"), r=1.6)
    k.dot(rr(11, 3.4, 17, 5, 2.2))
    k.dot(ell(24, 37.6, 21.4, 6.6), gap=1.8 if k.solid else 0)
    k.hole(ell(24, 37, 8, 1.5)) if k.solid else None


@ui("fire-wild")
def _(k):
    # The forest burns.
    k.body(fir(15, 3.6, 40.4, 26), r=0.4)
    flame = path("M34 12.4 C35.4 19.4 45.6 23.4 45.6 32.4 C45.6 39.6 40.6 44.4 33.6 44.4 C26.6 44.4 21.6 39.6 21.6 32.4 C21.6 27.4 24.2 24 26.6 21.2 C27.4 24 28.4 25.4 30 26.2 C30.2 20.8 31 16 34 12.4 Z")
    k.body(flame, gap=2.2, r=0.6)
    if k.solid:
        k.cut(path("M34 29.6 C35.6 32.4 38.4 33.6 38.4 36.8 C38.4 39.4 36.4 40.8 33.8 40.8 C31 40.8 29 39.4 29 36.8 C29 34.8 30.4 33.8 31.2 32.4 C31.8 33.2 32.4 33.6 33 33.6 C33 32 33.2 30.8 34 29.6 Z", r=0.3))


@ui("trench")
def _(k):
    # A helmet behind the sandbags.
    k.body(join(helmet(24, 20.4, 32), rr(9, 19.4, 30, 4, 1)), r=0.6)
    for x, y, w in ((2.6, 24, 21), (24.4, 24, 21), (2.6, 34.4, 10.2), (13.5, 34.4, 21), (35.2, 34.4, 10.2)):
        k.body(rr(x, y, w, 9.6, 3.6), gap=2 if y < 30 else 0, r=0)


@ui("train")
def _(k):
    # It comes at us.
    k.body(path("M8 14 C8 7 12.4 4 24 4 C35.6 4 40 7 40 14 V31 C40 34.6 37.8 36.6 34.4 36.6 H13.6 C10.2 36.6 8 34.6 8 31 Z"), r=0)
    k.cut(rr(13.4, 12, 21.2, 9.4, 2) if k.solid else line("M12 23 H36", k.w * 0.8), circ(15.8, 29, 2.6), circ(32.2, 29, 2.6))
    k.dot(both(line("M14.6 38.6 L10 44.6", k.w * 0.9)), rr(13, 40, 22, 3.2, 1))


@ui("plane")
def _(k):
    k.body(turn(AIRLINER, 45), r=0.6)


@ui("fighter")
def _(k):
    jet = path("M24 0.6 C26 4.6 27.4 9.4 27.8 15 L44.4 31.4 V37 L28.6 33 L29.4 38.6 L35.6 43.6 V47.4 L24 44.8 L12.4 47.4 V43.6 L18.6 38.6 L19.4 33 L3.6 37 V31.4 L20.2 15 C20.6 9.4 22 4.6 24 0.6 Z")
    k.body(turn(jet, 45), r=0.6)
    if k.solid:
        k.cut(turn(ell(24, 14.6, 1.7, 4.4), 45))


@ui("desert")
def _(k):
    # A cactus on its dune.
    k.dot(circ(39, 9.4, 5.4))
    k.dot(rr(18.6, 3.6, 8.4, 36, 4.2), line("M8.4 14.4 V20 C8.4 23.4 10.4 25.2 13.6 25.2 H20 M37 18.6 V22.4 C37 26 35 28.2 31.6 28.2 H25", 5.6))
    k.dot(path("M2.6 44 C8 37.4 15 35.4 24 35.4 C33 35.4 40 37.4 45.4 44 Z", r=0.8), gap=2 if k.solid else 0)


@ui("fallout")
def _(k):
    # What comes down after a bomb.
    k.body(move(join(circ(13.4, 17, 8.4), circ(25, 11.6, 10.6), circ(35.8, 17.6, 7.4), rr(5, 14.6, 38.2, 10.4, 5)), 0, -1), r=0)
    k.dot(trefoil(24, 37, 2.2, 3.9, 11.6))
    k.dot(circ(8.4, 31.4, 2.6), circ(39.6, 31.4, 2.6), circ(5.6, 41, 2.6), circ(42.4, 41, 2.6))


# ---- words -----------------------------------------------------------------------------------------
def i_mark(cx: float, cy: float, s: float) -> Geo:
    return join(circ(cx, cy - 9.4 * s, 3.1 * s), line(f"M{cx - 3.4 * s} {cy - 2.4 * s} H{cx} V{cy + 9.6 * s} M{cx - 4.4 * s} {cy + 9.6 * s} H{cx + 4.4 * s}", 4.4 * s))


@ui("info")
def _(k):
    k.body(circ(24, 24, 21))
    k.cut(i_mark(24, 24.2, 0.98 if k.solid else 0.9))


@ui("info-mark")
def _(k):
    k.dot(i_mark(24, 24, 1.62))


@ui("help")
def _(k):
    k.body(circ(24, 24, 21))
    w = 4.4 if k.solid else k.w * 0.92
    k.cut(line("M17.2 19 C17.2 14.8 20 12.4 24 12.4 C28 12.4 30.8 14.8 30.8 18.2 C30.8 23 24 23.2 24 28.2", w), circ(24, 35, w * 0.66))


@ui("warning")
def _(k):
    k.body(poly((24, 4), (46, 43), (2, 43), r=4))
    k.cut(rr(21.8, 17.4, 4.4, 13.4, 2.2), circ(24, 36, 2.7))


# The old screens (statistics, history of games) still ask for these files.
OLD_FILES = {
    "SoldierIconAquarius": ("sov/troops", "#40a8f8"),
    "CityIcon": ("sov/city", "#000"),
    "DestroyerIconWhite": ("sov/warship", "#fff"),
    "GoldCoinIcon": ("ui/atlas/coins", "#f0b429"),
    "MedalIconWhite": ("ui/atlas/medal", "#fff"),
    "TradeShipIconWhite": ("ui/atlas/trade-ship", "#fff"),
    "LeaderboardIconRegularWhite": ("ui/atlas/ranking", "#fff"),
    "LinkIconWhite": ("ui/atlas/link", "#fff"),
    "ReplayRegularIconWhite": ("ui/atlas/replay", "#fff"),
}


def main() -> None:
    only = sys.argv[2:] if len(sys.argv) > 2 else None
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    for da, hand in HANDS.items():
        folder = out / da
        if folder.exists() and only is None:
            for old in folder.glob("*.svg"):
                if old.stem not in DRAW:
                    old.unlink()
        for name, draw in DRAW.items():
            if only and name not in only:
                continue
            k = Ink(hand)
            draw(k)
            fit(k, WIDEST)
            place(k, LEAN[name])
            write(folder, name, k)
            if hand == "bold":
                print(report(name, k.ink))
    if out == OUT:
        images = ROOT / "resources/images"
        for old, (new, colour) in OLD_FILES.items():
            drawing = (images / f"{new}.svg").read_text()
            (images / f"{old}.svg").write_text(drawing.replace('fill="#fff"', f'fill="{colour}"'))


if __name__ == "__main__":
    main()
