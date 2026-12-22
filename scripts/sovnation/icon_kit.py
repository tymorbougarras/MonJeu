"""The drawing kit of SovNation's icons: every icon of the game is made of the
shapes below, on one grid of 48 units, so that they all belong together.

Rules of the family (the Influence icons are the model):
  1. The drawing fills its square: 44 to 46 units on its longest side for the
     game's objects, 36 to 44 for the interface. `place()` centres it.
  2. Heavy shapes. The thinnest line of an icon is 4.4, the thinnest detail
     2.2: at 20 px, 2.4 units are one pixel.
  3. Details are cut out of the shape, never added on top of it.
  4. Two things that touch are kept apart by a gap of about 2.5 (`Ink.over`).
  5. One idea, two objects at most, guessed without its name at 16 px.

Shapes are real geometry (shapely): what is written is one plain path, without
masks, so its size and its centre can be measured exactly, by this script and
by tests/client/IconGeometry.test.ts.
"""

import math
import re
from pathlib import Path

from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

GRID = 48
Geo = BaseGeometry
EMPTY: Geo = Polygon()
SEG = 24  # points for a quarter turn


# ---- shapes ---------------------------------------------------------------
def join(*shapes: Geo) -> Geo:
    return unary_union([s for s in shapes if not s.is_empty])


def rr(x: float, y: float, w: float, h: float, r: float = 0) -> Geo:
    """A rectangle with round corners."""
    r = min(r, w / 2, h / 2)
    if r <= 0:
        return Polygon([(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
    if min(w, h) - 2 * r < 1e-6:
        a, b = (x + r, y + r), (x + w - r, y + h - r)
        core = Point(a) if a == b else LineString([a, b])
        return core.buffer(r, quad_segs=SEG)
    return rr(x + r, y + r, w - 2 * r, h - 2 * r).buffer(r, quad_segs=SEG)


def circ(cx: float, cy: float, r: float) -> Geo:
    return Point(cx, cy).buffer(r, quad_segs=SEG)


def ell(cx: float, cy: float, rx: float, ry: float, turn: float = 0) -> Geo:
    return affinity.rotate(affinity.scale(circ(cx, cy, 1), rx, ry), turn)


def soft(shape: Geo, r: float = 1.2, inner: float | None = None) -> Geo:
    """Rounds the corners: `r` those that stick out, `inner` the others."""
    inner = r * 0.6 if inner is None else inner
    out = shape
    if r > 0:
        out = out.buffer(-r, quad_segs=SEG, join_style="mitre").buffer(r, quad_segs=SEG)
    if inner > 0:
        out = out.buffer(inner, quad_segs=SEG, join_style="mitre").buffer(
            -inner, quad_segs=SEG
        )
    return out


def poly(*pts: tuple[float, float], r: float = 1.2) -> Geo:
    shape = Polygon(pts).buffer(0)
    return soft(shape, r, 0) if r > 0 else shape


def _arc(p0, rx, ry, turn, large, sweep, p1):
    """SVG's elliptical arc, as points."""
    if rx == 0 or ry == 0 or p0 == p1:
        return [p1]
    phi = math.radians(turn)
    c, s = math.cos(phi), math.sin(phi)
    dx, dy = (p0[0] - p1[0]) / 2, (p0[1] - p1[1]) / 2
    x1, y1 = c * dx + s * dy, -s * dx + c * dy
    lam = (x1 / rx) ** 2 + (y1 / ry) ** 2
    if lam > 1:
        rx, ry = rx * math.sqrt(lam), ry * math.sqrt(lam)
    num = rx**2 * ry**2 - rx**2 * y1**2 - ry**2 * x1**2
    den = rx**2 * y1**2 + ry**2 * x1**2
    k = math.sqrt(max(0, num / den)) * (-1 if large == sweep else 1)
    cx1, cy1 = k * rx * y1 / ry, -k * ry * x1 / rx
    cx = c * cx1 - s * cy1 + (p0[0] + p1[0]) / 2
    cy = s * cx1 + c * cy1 + (p0[1] + p1[1]) / 2
    a0 = math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx)
    a1 = math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx)
    d = a1 - a0
    if sweep and d < 0:
        d += 2 * math.pi
    if not sweep and d > 0:
        d -= 2 * math.pi
    n = max(2, int(abs(d) / (math.pi / 2) * SEG))
    pts = []
    for i in range(1, n + 1):
        a = a0 + d * i / n
        x, y = rx * math.cos(a), ry * math.sin(a)
        pts.append((c * x - s * y + cx, s * x + c * y + cy))
    pts[-1] = p1
    return pts


def trace(d: str) -> list[list[tuple[float, float]]]:
    """The lines of an SVG path, curves turned into points."""
    toks = re.findall(r"[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)", d)
    subs: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    p = start = (0.0, 0.0)
    ctrl = None
    cmd = ""
    i = 0

    def num() -> float:
        nonlocal i
        i += 1
        return float(toks[i - 1])

    while i < len(toks):
        if toks[i].isalpha():
            cmd = toks[i]
            i += 1
        rel = cmd.islower()
        c = cmd.upper()
        ox, oy = p if rel else (0.0, 0.0)
        if c == "Z":
            cur.append(start)
            p = start
            continue
        if c == "M":
            p = start = (num() + ox, num() + oy)
            cur = [p]
            subs.append(cur)
            cmd = "l" if rel else "L"
        elif c == "L":
            p = (num() + ox, num() + oy)
            cur.append(p)
        elif c == "H":
            p = (num() + ox, p[1])
            cur.append(p)
        elif c == "V":
            p = (p[0], num() + oy)
            cur.append(p)
        elif c in "CS":
            if c == "C":
                a = (num() + ox, num() + oy)
            else:
                a = (2 * p[0] - ctrl[0], 2 * p[1] - ctrl[1]) if ctrl else p
            b = (num() + ox, num() + oy)
            e = (num() + ox, num() + oy)
            for k in range(1, SEG + 1):
                t = k / SEG
                u = 1 - t
                cur.append(
                    tuple(
                        u**3 * p[q] + 3 * u * u * t * a[q] + 3 * u * t * t * b[q] + t**3 * e[q]
                        for q in (0, 1)
                    )
                )
            p, ctrl = e, b
            continue
        elif c in "QT":
            if c == "Q":
                a = (num() + ox, num() + oy)
            else:
                a = (2 * p[0] - ctrl[0], 2 * p[1] - ctrl[1]) if ctrl else p
            e = (num() + ox, num() + oy)
            for k in range(1, SEG + 1):
                t = k / SEG
                u = 1 - t
                cur.append(
                    tuple(u * u * p[q] + 2 * u * t * a[q] + t * t * e[q] for q in (0, 1))
                )
            p, ctrl = e, a
            continue
        elif c == "A":
            rx, ry, turn, large, sweep = num(), num(), num(), num(), num()
            e = (num() + ox, num() + oy)
            cur.extend(_arc(p, rx, ry, turn, bool(large), bool(sweep), e))
            p = e
        ctrl = None
    return subs


def path(d: str, r: float = 0) -> Geo:
    """A filled path (inner loops are holes)."""
    out: Geo = EMPTY
    for pts in trace(d):
        out = out.symmetric_difference(Polygon(pts).buffer(0))
    return soft(out, r) if r > 0 else out


def line(d: str, w: float, cap: str = "round", corner: str = "round") -> Geo:
    """A drawn line, `w` thick."""
    return join(
        *(
            LineString(pts).buffer(
                w / 2, quad_segs=SEG, cap_style=cap, join_style=corner
            )
            for pts in trace(d)
        )
    )


def arc(cx, cy, r, a0, a1, w, cap="round") -> Geo:
    """An arc of circle, from a0 to a1 degrees (0 = right, 90 = down)."""
    n = max(4, int(abs(a1 - a0) / 90 * SEG))
    pts = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return LineString(pts).buffer(w / 2, quad_segs=SEG, cap_style=cap)


def star(cx, cy, r_out, r_in, n=5, turn=-90.0, r=0.0) -> Geo:
    pts = []
    for i in range(2 * n):
        a = math.radians(turn + i * 180 / n)
        k = r_out if i % 2 == 0 else r_in
        pts.append((cx + k * math.cos(a), cy + k * math.sin(a)))
    return poly(*pts, r=r)


def waves(x0, x1, y, amp, n, w) -> Geo:
    """`n` waves of the sea between x0 and x1."""
    step = (x1 - x0) / n
    d = f"M{x0} {y}"
    for i in range(n):
        s = x0 + i * step
        d += (
            f" C{s + step * 0.18} {y - amp * 1.35} {s + step * 0.32} {y - amp * 1.35} {s + step / 2} {y}"
            f" C{s + step * 0.68} {y + amp * 1.35} {s + step * 0.82} {y + amp * 1.35} {s + step} {y}"
        )
    return line(d, w)


# ---- moves ------------------------------------------------------------------
def turn(shape: Geo, deg: float, cx: float = 24, cy: float = 24) -> Geo:
    """Clockwise, as seen on the screen."""
    return affinity.rotate(shape, deg, origin=(cx, cy))


def move(shape: Geo, dx: float, dy: float = 0) -> Geo:
    return affinity.translate(shape, dx, dy)


def zoom(shape: Geo, k: float, cx: float = 24, cy: float = 24, ky: float | None = None) -> Geo:
    return affinity.scale(shape, k, k if ky is None else ky, origin=(cx, cy))


def mirror(shape: Geo, cx: float = 24) -> Geo:
    return affinity.scale(shape, -1, 1, origin=(cx, 0))


def both(shape: Geo, cx: float = 24) -> Geo:
    """The shape and its reflection."""
    return join(shape, mirror(shape, cx))


# ---- one drawing, three hands -------------------------------------------------
class Ink:
    """An icon being drawn, for one hand:

      fill  solid shapes, details cut out (the game's objects; Atlas)
      pen   a line and a wash of ink on paper (Dossier)
      bold  a thick outline (Salle de crise)

    The same calls draw all three: `body` is a solid thing, `cut` a detail of
    it, `mark` a line that stands alone, `etch` a line drawn on a body.
    """

    LINE = {"fill": 5.0, "pen": 3.7, "bold": 4.7}
    ETCH = {"fill": 2.8, "pen": 3.0, "bold": 3.6}
    SOFT = {"fill": 1.4, "pen": 1.2, "bold": 0.8}

    def __init__(self, hand: str = "fill"):
        self.hand = hand
        self.solid = hand == "fill"
        self.w = self.LINE[hand]
        self.ink: Geo = EMPTY
        self.wash: Geo = EMPTY

    def body(self, shape: Geo, gap: float = 0, r: float | None = None, wash: bool = True) -> "Ink":
        """A solid thing, in front of what is drawn already, `gap` around it."""
        r = self.SOFT[self.hand] if r is None else r
        shape = soft(shape, r) if r > 0 else shape
        behind = shape.buffer(gap, quad_segs=SEG) if gap > 0 else shape
        if self.solid:
            self.ink = join(self.ink.difference(behind), shape)
            return self
        inside = shape.buffer(-self.w, quad_segs=SEG)
        # Slivers left by the line are filled: they would only blur.
        inside = inside.buffer(-0.9, quad_segs=SEG).buffer(0.9, quad_segs=SEG)
        self.ink = join(self.ink.difference(behind), shape.difference(inside))
        self.wash = self.wash.difference(behind)
        if wash:
            self.wash = join(self.wash, shape)
        return self

    def cut(self, *shapes: Geo) -> "Ink":
        """Details of the body: holes in a solid one, ink inside a drawn one."""
        what = join(*shapes)
        self.ink = self.ink.difference(what) if self.solid else join(self.ink, what)
        return self

    def hole(self, *shapes: Geo) -> "Ink":
        """Nothing is left there, whatever the hand."""
        what = join(*shapes)
        self.ink = self.ink.difference(what)
        self.wash = self.wash.difference(what)
        return self

    def etch(self, d: str, w: float | None = None, cap: str = "round") -> "Ink":
        return self.cut(line(d, self.ETCH[self.hand] if w is None else w, cap))

    def mark(self, d: str, w: float | None = None, gap: float = 0, cap: str = "round") -> "Ink":
        return self.dot(line(d, self.w if w is None else w, cap), gap=gap)

    def dot(self, *shapes: Geo, gap: float = 0) -> "Ink":
        """Something solid whatever the hand: too small for an outline."""
        what = join(*shapes)
        if gap > 0:
            self.hole(what.buffer(gap, quad_segs=SEG))
        self.ink = join(self.ink, what)
        return self


def over(under: Geo, top: Geo, gap: float = 2.5) -> Geo:
    """`top` in front of `under`, a clear gap around it."""
    rest = under.difference(top.buffer(gap, quad_segs=SEG))
    # The crumbs the gap leaves are thinner than a pixel: gone.
    return join(rest.buffer(-0.9, quad_segs=SEG).buffer(0.9, quad_segs=SEG), top)


# ---- measures and files -------------------------------------------------------
def shift_to_centre(shape: Geo, lean: tuple[float, float] = (0, 0)) -> tuple[float, float]:
    x0, y0, x1, y1 = shape.bounds
    return GRID / 2 - (x0 + x1) / 2 + lean[0], GRID / 2 - (y0 + y1) / 2 + lean[1]


def fit(ink: Ink, widest: float) -> Ink:
    """Makes a drawing that is too large as large as the others."""
    x0, y0, x1, y1 = ink.ink.bounds
    k = min(1, widest / max(x1 - x0, y1 - y0))
    ink.ink, ink.wash = zoom(ink.ink, k), zoom(ink.wash, k)
    return ink


def place(ink: Ink, lean: tuple[float, float] = (0, 0)) -> Ink:
    """Centres the drawing in its square. `lean` is for the few whose weight
    is on one side (a triangle that points): they must be moved to LOOK
    centred, and are listed as such in the test."""
    dx, dy = shift_to_centre(ink.ink, lean)
    ink.ink = move(ink.ink, dx, dy)
    ink.wash = move(ink.wash, dx, dy)
    return ink


def rings(shape: Geo):
    polys = shape.geoms if isinstance(shape, MultiPolygon) else [shape]
    for p in polys:
        if p.is_empty or not isinstance(p, Polygon) or p.area < 0.15:
            continue
        yield p.exterior
        for h in p.interiors:
            if Polygon(h).area > 0.15:
                yield h


def d_of(shape: Geo) -> str:
    """The path, in tenths of a unit... whole numbers, so files stay small."""
    out = []
    for ring in rings(shape.simplify(0.02)):
        pts = [(round(x * 10), round(y * 10)) for x, y in ring.coords[:-1]]
        clean = [q for i, q in enumerate(pts) if q != pts[i - 1]]
        if len(clean) < 3:
            continue
        px, py = clean[0]
        bits = [f"M{px} {py}l"]
        for x, y in clean[1:]:
            dx, dy = x - px, y - py
            bits.append(f"{dx}{'' if dy < 0 else ' '}{dy} ")
            px, py = x, y
        text = "".join(bits).strip().replace(" -", "-")
        out.append(text + "z")
    return "".join(out)


def svg(ink: Ink | Geo) -> str:
    shape = ink.ink if isinstance(ink, Ink) else ink
    wash = ink.wash.difference(shape) if isinstance(ink, Ink) and ink.hand == "pen" else EMPTY
    body = f'<path fill="#fff" fill-rule="evenodd" d="{d_of(shape)}"/>'
    if not wash.is_empty:
        body += f'<path fill="#fff" fill-opacity=".3" fill-rule="evenodd" d="{d_of(wash)}"/>'
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480" width="48" height="48">'
        f"{body}</svg>\n"
    )


def report(name: str, shape: Geo) -> str:
    """One line of measures, to spot the icon that is too small or too thin."""
    x0, y0, x1, y1 = shape.bounds
    return (
        f"{name:18} {x1 - x0:5.1f} x {y1 - y0:5.1f}  "
        f"left {x0:4.1f} right {GRID - x1:4.1f} top {y0:4.1f} bottom {GRID - y1:4.1f}  "
        f"ink {shape.area / GRID**2 * 100:3.0f} %"
    )


def write(folder: Path, name: str, ink: Ink | Geo) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{name}.svg").write_text(svg(ink))
