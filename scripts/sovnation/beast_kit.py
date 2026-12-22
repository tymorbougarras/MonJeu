"""Tools to draw SovNation's animals, pixel by pixel (see beast_atlas.py).

An animal is seen from the side and a little from above, like all that stands
on the map (place_kit.py), and the light is the same: from the up-left, eight
shades, a dark edge of its own colour. It is drawn once by hand, in pieces
(body, head held up, head on the ground), facing right; its poses are those
pieces put together on legs that move. Nothing is ever resampled, and the
light is worked out after the pieces are together, facing left as well as
right, so that it never turns round with the animal.

A piece is a drawing in letters, one a pixel, its last line on the ground:

    a coat    b second coat (patches, belly)    d dark (mane, hooves, tail)
    s marks (stripes, spots)    f muzzle    h horns    e eye    w white
    p beak, bare skin    g what it eats

What the letters look like is for its coats to say (beast_models.py).
"""

import numpy as np

SLOTS = ("nothing", "shadow", "a", "b", "d", "s", "f", "h", "e", "w", "p", "g", "water")
S = {name: i for i, name in enumerate(SLOTS)}
SHADES = 8

# What an animal can be seen doing, and in how many pictures.
POSES = (
    ("stand", 2),
    ("walk", 4),
    ("run", 4),
    ("graze", 2),
    ("drink", 2),
    ("lie", 2),
    ("push", 2),
    ("fall", 1),
    ("dead", 1),
)
FRAMES = sum(n for _, n in POSES)

# How far each leg is ahead at each step: near back, far back, near front, far
# front. True: it is off the ground.
WALK = (
    ((1, 0), (-1, 0), (0, 1), (0, 0)),
    ((0, 0), (0, 1), (1, 0), (-1, 0)),
    ((-1, 0), (1, 0), (0, 0), (0, 1)),
    ((0, 1), (0, 0), (-1, 0), (1, 0)),
)
RUN = (
    ((-2, 0), (-1, 0), (2, 0), (1, 0)),
    ((-1, 1), (-2, 1), (1, 0), (0, 0)),
    ((2, 0), (1, 0), (-2, 0), (-1, 0)),
    ((0, 0), (-1, 0), (1, 1), (2, 1)),
)
LEAPS = (1, 0, 1, 0)


def piece(text: str) -> dict[tuple[int, int], str]:
    """The pixels of a drawing: (x, height) and the letter there."""
    lines = [line.rstrip() for line in text.strip("\n").split("\n")]
    out = {}
    for row, line in enumerate(lines):
        for x, letter in enumerate(line):
            if letter not in ". ":
                out[x, len(lines) - 1 - row] = letter
    return out


def moved(part, dx=0, dz=0, least=None):
    out = {}
    for (x, z), letter in part.items():
        z += dz
        out[x + dx, z if least is None else max(least, z)] = letter
    return out


def without(part, letters):
    return {at: letter for at, letter in part.items() if letter not in letters}


class Beast:
    """Its pieces, and the legs they go on.

    `legs`: where the near back, far back, near front and far front ones begin;
    `tall`: how long they are; `thick`: how wide; `tail`: its pixels, at rest
    and on the move, each with its letter. `poses` gives whole pictures for
    what the pieces can't do. `young`: columns and rows its little ones lack,
    and by how much their legs are shorter."""

    def __init__(self, body, up, down, *, legs, tall, thick=1, tail=(), low=None, hoof="d", leg="a",
                 poses=None, young=((3, 4, 5), 1, 1), sway=True, leaps=LEAPS, trim=()):
        self.body, self.up, self.down = piece(body), piece(up), piece(down)
        self.low = piece(low) if low else moved(self.up, 1, -2, 0)
        self.legs, self.tall, self.thick = legs, tall, thick
        self.tail, self.hoof, self.leg = tail, hoof, leg
        self.poses = {name: [piece(t) for t in texts] for name, texts in (poses or {}).items()}
        self.lack, self.sway, self.leaps = young, sway, leaps
        if trim:
            self.shorten(trim)

    def shorten(self, cols):
        """Takes columns out of its body: nothing may be longer than a cow."""
        n = len(cols)

        def x_of(x):
            return x - sum(1 for c in cols if c < x)

        def cut(part):
            return {(x_of(x), z): letter for (x, z), letter in part.items() if x not in cols}

        def nearer(part):
            return {(x - n, z): letter for (x, z), letter in part.items()}

        self.body = cut(self.body)
        self.up, self.down, self.low = nearer(self.up), nearer(self.down), nearer(self.low)
        self.legs = tuple(x_of(x) for x in self.legs)
        for name, shots in self.poses.items():
            wide = max(x for shot in shots for (x, _) in shot) > 14
            self.poses[name] = [cut(shot) if wide else shot for shot in shots]
        lack = tuple(sorted({x_of(c) for c in self.lack[0]}))
        self.lack = (lack[: max(1, len(self.lack[0]) - n + 1)], *self.lack[1:])

    # -------------------------------------------------------------- pictures

    def picture(self, pose: str, f: int):
        """Layers of it, the farthest first: [(pixels, how lit)], and how high
        it is off the ground."""
        if pose in self.poses:
            shots = self.poses[pose]
            return [(shots[f % len(shots)], "all")], 0
        t, legs = self.tall, self.legs
        still = ((0, 0),) * 4
        wag = f if pose == "stand" else 0
        if pose == "stand":
            return self.on(still, self.up, wag=wag), 0
        if pose == "walk":
            nod = 1 if self.sway and f % 2 else 0
            return self.on(WALK[f], moved(self.up, 0, -nod)), 0
        if pose == "run":
            up = self.leaps[f]
            return self.on(RUN[f], moved(self.up, 1, -1), up=up, wag=1), up
        if pose in ("graze", "drink"):
            head = moved(self.down, 0, f if pose == "graze" else 0)
            layers = self.on(still, head)
            if pose == "drink":
                layers.append((self.ripple(f), "flat"))
            return layers, 0
        if pose == "lie":
            head = moved(self.up, 0, -t) if f == 0 else moved(self.up, 1, -t - 2, 0)
            head = {at: "a" if letter == "e" and f else letter for at, letter in head.items()}
            fold = {(x + d, 0): self.leg for x in (legs[0], legs[2]) for d in range(1, 3)}
            return [(self.tail_of(0, -t, 0), "low"), (moved(self.body, 0, -t), "all"), (fold, "low"), (head, "all")], 0
        if pose == "push":
            step = ((-1, 0), (-2, 0), (1, 0), (0, 0)) if f == 0 else ((-2, 0), (-1, 0), (0, 0), (1, 0))
            return self.on(step, moved(self.low, f, 0), shift=f), 0
        if pose == "fall":
            front = {}
            for (x, z), letter in self.body.items():
                front[x, z - (1 if x > max(legs) - 3 else 0)] = letter
            return [(self.leg_at(1, 1, 0), "far"), (self.leg_at(3, 2, 1), "far"), (front, "all"),
                    (self.leg_at(0, 0, 0), "near"), (self.leg_at(2, 2, 1), "near"), (self.down, "all")], 0
        return self.fallen(), 0

    def fallen(self):
        """On its side, its head on the ground, its legs stretched before it."""
        floor = min(z for _, z in self.body)
        high = max(z for _, z in self.body)
        squat = 1 if high - floor > 2 else 0
        body = {(x, z - floor - squat): letter for (x, z), letter in self.body.items() if z >= floor + squat}
        bottom = min(z for _, z in self.up)
        head = {(x + 1, max(0, z - bottom - 1)): letter for (x, z), letter in self.up.items()}
        head = {(x, z): "a" if letter == "e" else letter for (x, z), letter in head.items() if z <= max(3, high - floor)}
        legs = {}
        for x in (self.legs[0] + 1, self.legs[2]):
            for k in range(min(3, self.tall) + 1):
                legs[x + k, -1 - (k > 1)] = self.leg if k < min(3, self.tall) else self.hoof
        return [(self.tail_of(0, -9, -1), "low"), (body, "all"), (head, "all"), (legs, "low")]

    def on(self, steps, head, *, up=0, wag=0, shift=0):
        """Body and head on legs that are where `steps` says."""
        nb, fb, nf, ff = steps
        t = up
        return [
            (moved(self.leg_at(1, *fb), 0, t), "far"),
            (moved(self.leg_at(3, *ff), 0, t), "far"),
            (moved(self.tail_of(wag), shift, t), "tail"),
            (moved(self.leg_at(0, *nb), 0, t), "near"),
            (moved(self.leg_at(2, *nf), 0, t), "near"),
            (moved(self.body, shift, t), "all"),
            (moved(head, shift, t), "all"),
        ]

    def leg_at(self, which, ahead, off):
        x0, n = self.legs[which], self.tall
        out = {}
        for k in range(off, n):
            # Straight down from the hip, the foot where the step puts it.
            lean = round(ahead * (n - 1 - k) / max(1, n - 1)) if n > 1 else ahead
            for w in range(self.thick):
                out[x0 + lean + w, k] = self.hoof if k == off else self.leg
        return out

    def tail_of(self, wag, dz=0, least=None):
        if not self.tail:
            return {}
        return moved({(x, z): letter for x, z, letter in self.tail[wag % len(self.tail)]}, 0, dz, least)

    def ripple(self, f):
        x = max(x for (x, z) in self.down if z == 0)
        return {(x + d, -1): "water" for d in ((-1, 0, 1) if f == 0 else (-2, 2))} | (
            {(x + 1, 0): "water"} if f == 0 else {(x + 2, 0): "water"}
        )

    # ------------------------------------------------------------- the young

    def little(self) -> "Beast":
        """Shorter and lower, on short legs, with as large a head."""
        cols, rows, short = self.lack
        n = len(cols)
        short = min(short, self.tall - 1)

        def x_of(x):
            return x - sum(1 for c in cols if c < x)

        low = min(z for _, z in self.body)
        gone = set(range(low, low + rows))
        body = {}
        for (x, z), letter in self.body.items():
            if x in cols or z in gone or letter == "h":
                continue
            body[x_of(x), z - rows - short] = letter

        def head(part, dz):
            return {(x - n, max(0, z + dz)): letter for (x, z), letter in part.items() if letter != "h"}

        kid = Beast.__new__(Beast)
        kid.body = body
        kid.up = head(self.up, -rows - short)
        kid.low = head(self.low, -min(rows + short, max(0, min(z for _, z in self.low))))
        # Only what is within its reach.
        kid.down = {(x, z): letter for (x, z), letter in head(self.down, 0).items() if z <= max(z for _, z in body)}
        kid.legs = tuple(x_of(x) for x in self.legs)
        if kid.legs[1] >= kid.legs[2]:
            kid.legs = (kid.legs[0], kid.legs[0] + 1, kid.legs[2], kid.legs[3])
        kid.tall, kid.thick, kid.hoof, kid.leg = self.tall - short, self.thick, self.hoof, self.leg
        kid.tail = tuple(tuple((x, max(1, z - rows - short), letter) for x, z, letter in t) for t in self.tail)
        kid.poses, kid.lack, kid.sway, kid.leaps = {}, self.lack, self.sway, self.leaps
        return kid


class Drawn:
    """A beast whose every picture is drawn by hand: `shots` gives those of
    each pose; one that is missing is made of another. `leaps` and `hops`: how
    high it is off the ground at each picture of its run, and of its walk."""

    INSTEAD = {"run": "walk", "drink": "graze", "push": "stand", "graze": "stand", "lie": "stand", "fall": "lie", "dead": "fall"}

    def __init__(self, shots, small=None, leaps=(0, 0, 0, 0), hops=(0, 0, 0, 0)):
        self.shots = {name: [piece(t) for t in texts] for name, texts in shots.items()}
        self.small, self.leaps, self.hops = small, leaps, hops

    def picture(self, pose, f):
        name = pose
        while name not in self.shots:
            name = self.INSTEAD[name]
        shots = self.shots[name]
        up = {"run": self.leaps, "walk": self.hops}.get(pose, (0,) * 4)[f]
        layers = [(moved(shots[f % len(shots)], 0, up), "all")]
        if pose == "drink":
            x = max(x for (x, z) in shots[f % len(shots)] if z <= 1)
            layers.append(({(x + d, -1): "water" for d in ((0, 1) if f == 0 else (-1, 2))}, "flat"))
        return layers, up

    def little(self):
        return self.small or self


# ---------------------------------------------------------------- the light


def shot(beast, pose: str, f: int, left: bool, wide: int, high: int, deep: int):
    """One picture on a canvas of 2 * `wide` by `high` + `deep` pixels, its
    ground line `deep` from the bottom: materials and light."""
    layers, up = beast.picture(pose, f)
    mat = np.zeros((high + deep, 2 * wide), np.int16)
    lit = np.zeros(mat.shape, np.float32)
    middle = middle_of(beast)

    def cell(x, z):
        x = x - middle
        col = wide - 1 - x if left else wide + x
        return high - 1 - z, col

    for part, how in layers:
        solid = {cell(x, z): letter for (x, z), letter in part.items()}
        for (row, col), letter in solid.items():
            mat[row, col] = S[letter]
            above = (row - 1, col) in solid
            below = (row + 1, col) in solid
            west = (row, col - 1) in solid
            east = (row, col + 1) in solid
            if how == "far":
                light = 0.2
            elif how == "near":
                light = 0.42
            elif how == "low":
                light = 0.34
            elif how == "tail":
                light = 0.46
            elif how == "flat":
                light = 0.7
            else:
                light = 0.54
                if not above:
                    light = 0.74
                elif (row - 2, col) not in solid:
                    light = 0.62
                if not below and above:
                    light = 0.36
                if not west:
                    light += 0.08
                if not east:
                    light -= 0.1
            if letter == "e":
                light = 0.3
            lit[row, col] = light
    solid = (mat > 0) & (mat != S["water"])
    # The edge: the darkest shade of what it borders, lighter where the sun
    # comes from; between the legs only what is needed to tell them apart.
    line, pale = np.zeros_like(mat), np.zeros_like(lit)
    hard = np.where(solid, mat, 0)
    for dy, dx, light in ((-1, 0, 0.0), (0, -1, 0.0), (0, 1, 0.1), (1, 0, 0.14)):
        beside = np.roll(np.roll(hard, -dy, 0), -dx, 1)
        free = (mat == 0) & (line == 0) & (beside > 0)
        line[free], pale[free] = beside[free], light
    ground = high - 1
    edge = line > 0
    # Nothing under its feet but its shade.
    edge[ground + 1 :, :] = False
    mat[edge], lit[edge] = line[edge], pale[edge]
    # Its shade on the ground, to the right and down.
    cols = np.nonzero(solid[: ground + 1].any(0))[0]
    if len(cols) and pose != "dead":
        for row, off in ((ground, 1), (ground + 1, 2)):
            for col in range(cols[0] + off + (2 if up else 1), cols[-1] + off + (0 if up else 1)):
                if 0 <= col < mat.shape[1] and mat[row, col] == 0:
                    mat[row, col], lit[row, col] = S["shadow"], 0.5
    lit = np.round(np.clip(lit, 0, 1) * (SHADES - 1)) / (SHADES - 1)
    return mat, lit


def middle_of(beast) -> int:
    """The column its feet are around."""
    xs = [x for part, _ in beast.picture("stand", 0)[0] for (x, z) in part]
    return round((min(xs) + max(xs)) / 2)


def muzzle_of(beast) -> int:
    """How far ahead of its feet its mouth is when it drinks."""
    layers, _ = beast.picture("graze", 0)
    low = [x for part, _ in layers[-1:] for (x, z) in part if z <= 1]
    return max(low) - middle_of(beast)
