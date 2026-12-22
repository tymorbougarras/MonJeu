"""War seen from above: no sharp cracks, weight. The big bombs follow the
drawn scenes second by second (render/gl/effects/recipes.ts): the hush, the
flash, the waves, the long fall. Rare and grand, never a jump scare."""

from dsp import *
from orch import *
from parts import *
from registry import cue

F = "war"


def hush(rng, dur, deep=0.6):
    """The air drawn in before a flash: it swells, then stops dead."""
    cut = dur * 0.88
    x = sweep(pink(dur, rng), ramp([(0, 260), (cut, 1900), (dur, 300)], dur, True), 0.8, "bp")
    low = sine(ramp([(0, 48), (cut, 82), (dur, 60)], dur), dur) * deep
    e = env([(0, 0), (cut, 1), (dur, 0)], dur, 0) ** 2.2
    return (norm(x) * 0.7 + low) * e


def wave(rng, dur, hz=420):
    """A ring of air going by."""
    x = sweep(hp(rms1(pink(dur, rng)), 70), ramp([(0, 120), (dur * 0.28, hz), (dur, 70)], dur, True), 0.7)
    return norm(x) * env([(0, 0), (dur * 0.26, 1), (dur, 0)], dur, 2.6)


def embers(rng, dur, per_s=26):
    return crackle(dur, rng, per_s, 380, 3000, ([0, dur * 0.2, dur], [0.5, 1, 0.04]), (0.004, 0.035))


def cloud(rng, dur, hz=150):
    """The long roar of a cloud that rises."""
    return rumble(rng, dur, hz, env([(0, 0), (dur * 0.09, 1), (dur * 0.35, 0.55), (dur, 0)], dur, 1.6), 3.5)


def lament(dur, notes, start, swell):
    x = play(CHOIR, [(start, n, dur - start - 0.8, 0.6) for n in notes], dur, expr=swell)
    s = play(SLOW_STRINGS, [(start, n, dur - start - 0.8, 0.5) for n in notes], dur, expr=swell)
    return x + 0.8 * s


def scene(dur, *layers, wet=0.2):
    """Gains here are of raw peaks: these sounds are built like pictures."""
    x = mix(dur, *[(l[0] / (np.max(np.abs(l[0])) + 1e-9), *l[1:]) for l in layers])
    y = reverb(x, "field", wet)
    k = n_of(dur + 1.2)
    return fades(drive(norm(y[:k]) * 1.25, 1.1), 0.002, 1.1)


W = dict(low=-2.0, air=3.0)


@cue("atom-hit", -13, F, kbps=128, **W)
def atom_hit(rng, i):
    d = 11.0
    return scene(d, (wide(hush(rng, 0.45), rng, 0.6), 0, 0.3), (wide(blast(rng, 3.4, 0.75, 0.3, 50, 210, 0.8), rng, 0.5), 0.45, 0.95),
                 (wide(cloud(rng, 9.2, 170), rng, 0.6), 0.7, 0.42), (wide(wave(rng, 2.6, 520), rng, 0.8), 1.1, 0.2), (wide(wave(rng, 3.0, 380), rng, 0.8), 2.5, 0.13),
                 (wide(embers(rng, 8.5), rng, 0.9), 1.6, 0.10), (lament(10, ("D3", "A3"), 1.8, [(0, 0), (2.0, 0.1), (4.5, 0.8), (9, 0)]), 0.5, 0.11))


@cue("hydrogen-hit", -11.5, F, kbps=128, **W)
def hydrogen_hit(rng, i):
    d = 19.5
    return scene(d, (wide(hush(rng, 0.7, 1.0), rng, 0.6), 0, 0.34), (wide(blast(rng, 5.5, 1.0, 0.18, 44, 180, 0.7, 2.6), rng, 0.5), 0.7, 1.0),
                 (wide(cloud(rng, 17.2, 145), rng, 0.6), 1.1, 0.5), *[(wide(wave(rng, 3.4, h), rng, 0.8), t, g) for t, h, g in ((1.5, 560, 0.3), (3.0, 440, 0.24), (4.7, 340, 0.17))],
                 (wide(embers(rng, 14, 20), rng, 0.9), 4.5, 0.085), (lament(17, ("D2", "D3", "A3", "F4"), 2.5, [(0, 0), (3, 0.1), (7.5, 0.95), (12, 0.6), (16, 0)]), 1.0, 0.17), wet=0.24)


@cue("mirv-opens", -16, F, kbps=128)
def mirv_opens(rng, i):
    """The star opens in the sky: cold light, no blast."""
    d = 3.8
    g = np.zeros((n_of(3.0), 2))
    for k in range(26):
        h = [587.33, 880, 1174.66, 1396.91, 1760, 2349.3][rng.integers(6)]
        b = st(glass(h, rng, 0.9, 0.7, 0.3, 0.01), rng.uniform(-0.9, 0.9)) * rng.uniform(0.2, 0.8)
        j = int(abs(rng.normal(0.1, 0.5)) * SR)
        j = min(j, len(g) - 10)
        m = min(len(b), len(g) - j)
        g[j : j + m] += b[:m]
    s = play(TREMOLO, [(0, n, 2.6, 0.6) for n in ("D5", "Eb5", "A5")], 3.2, expr=[(0, 0.9), (2.6, 0)])
    return scene(d, (wide(hush(rng, 0.8, 0.8), rng, 0.7), 0, 0.5), (thump(82, 1.2, rng, 0.6, 1.0, 0.6), 0.8, 0.34), (wide(wave(rng, 1.8, 900), rng, 0.8), 0.72, 0.42),
                 (g, 0.8, 0.3), (s, 0.8, 0.22))


@cue("mirv-lance", -17, F, variants=4, **W)
def mirv_lance(rng, i):
    """One lance of light: it falls as a breath, it lands as a door."""
    d = 2.4
    fall = whoosh(rng, 0.34, [900, 1100, 800, 1000][i], 260, 0.75)
    return scene(d, (fall, 0, 0.3), (wide(blast(rng, 2.0, 0.42 + 0.05 * i, 0.25, [60, 55, 64, 52][i], 230, 0.7), rng, 0.5), 0.3, 1.0), (wide(embers(rng, 1.6), rng, 0.9), 0.6, 0.1), wet=0.16)


@cue("mirv-end", -11.5, F, kbps=128, **W)
def mirv_end(rng, i):
    """The raid's last blow, after a silence. The dearest sound of the game."""
    d = 10.5
    t = play(TIMPANI, [(1.5, "D2", 3, 1.0)], 6)
    b = play(TROMBONE, [(1.5, "D2", 3.4, 0.9), (1.5, "Ab2", 3.4, 0.7)], 6, expr=[(0, 1), (1.6, 1), (4.8, 0)])
    return scene(d, (wide(hush(rng, 1.5, 1.0), rng, 0.7), 0, 0.4), (wide(blast(rng, 5.0, 1.0, 0.25, 42, 190, 1.0, 2.4), rng, 0.5), 1.5, 1.0),
                 *[(wide(wave(rng, 2.6, h), rng, 0.85), at, g) for at, h, g in ((1.7, 700, 0.3), (2.3, 560, 0.27), (3.0, 460, 0.22), (3.9, 360, 0.17))],
                 (wide(cloud(rng, 8.4, 170), rng, 0.6), 1.8, 0.5), (wide(embers(rng, 7.5, 40), rng, 0.9), 2.4, 0.12), (t, 0, 0.3), (b, 0, 0.17),
                 (lament(9, ("D3", "F3", "A3"), 2.6, [(0, 0), (3, 0.1), (5, 0.9), (8.2, 0)]), 0.4, 0.15), wet=0.24)


@cue("strike-hit", -17, F, variants=3, **W)
def strike_hit(rng, i):
    d = 2.6
    return scene(d, (hush(rng, 0.2, 0.3), 0, 0.2), (wide(blast(rng, 2.2, 0.3 + 0.06 * i, 0.4, [66, 60, 72][i], 260, 1.2), rng, 0.5), 0.2, 1.0), (wide(embers(rng, 1.8, 34), rng, 0.9), 0.5, 0.12), wet=0.15)


# ------------------------------------------------------ what comes, unseen


def omen(rng, dur, hz, beat):
    """A bomb over its target: the air tightens, a slow pulse closes in."""
    x = sweep(pink(dur, rng), ramp([(0, 150), (dur, 900)], dur, True), 1.4, "bp")
    f = ramp([(0, hz * 1.9), (dur, hz)], dur, True)
    w = sine(f, dur) + 0.3 * sine(f * 2.01, dur)
    e = env([(0, 0), (dur * 0.85, 1), (dur, 0.75)], dur, 0) ** 1.6
    y = norm(x) * 0.5 * e + w * 0.06 * e
    at, gap = 0.0, beat
    while at < dur - 0.12:
        p = 0.7 * thump(88, 0.3, rng, 0.75, 0.24, 0.9) * (0.35 + 0.65 * at / dur)
        j = int(at * SR)
        m = min(len(p), len(y) - j)
        y[j : j + m] += p[:m] * 0.8
        at += gap
        gap = max(0.17, gap * 0.8)
    return reverb(wide(y, rng, 0.5), "hall", 0.14)[: n_of(dur + 0.25)]


@cue("omen-strike", -26, F)
def omen_strike(rng, i):
    return omen(rng, 1.2, 420, 0.4)


@cue("omen-atom", -22, F)
def omen_atom(rng, i):
    return omen(rng, 2.6, 330, 0.62)


@cue("omen-hydrogen", -20.5, F)
def omen_hydrogen(rng, i):
    return omen(rng, 4.2, 262, 0.85)


@cue("omen-mirv", -20, F)
def omen_mirv(rng, i):
    return omen(rng, 5.0, 220, 0.95)


# ---------------------------------------------------------------- launches


def rocket(rng, dur, size, rise=1.0):
    """Ignition, the push, and the climb out of earshot."""
    t = T(dur)
    lit = 0.12 + 0.35 * size
    x = hp(rms1(pink(dur, rng) + 0.3 * brown(dur, rng)), 80, 1)
    hz = ramp([(0, 220), (lit, 2100 - 600 * size), (dur * 0.45, 950), (dur, 190)], dur, True)
    roar = sweep(x, hz, 0.7) * (0.7 + 0.45 * wander(dur, 26, rng))
    e = env([(0, 0), (lit, 1), (dur * 0.35, 0.75), (dur, 0)], dur, 2.0)
    low = hp(lp(rms1(brown(dur, rng)), 95), 38) * 0.35 * size
    hiss = bp(white(dur, rng), 1800, 5200) * env([(0, 0), (0.05, 1), (0.8, 0.2), (dur, 0)], dur) * 0.05
    return (norm(roar) + low * 0.5) * e + hiss + thump(60, dur, rng, 0.7, 0.4) * 0.5 * size


@cue("atom-launch", -18, F, **W)
def atom_launch(rng, i):
    return scene(3.4, (clank(rng, 170, 0.8, 0.5, 0.8), 0, 0.3), (wide(rocket(rng, 3.2, 0.5), rng, 0.45), 0.12, 1.0), wet=0.18)


@cue("hydrogen-launch", -16.5, F, **W)
def hydrogen_launch(rng, i):
    return scene(4.6, (clank(rng, 130, 1.0, 0.7, 1.0), 0, 0.36), (wide(rocket(rng, 4.3, 0.85), rng, 0.45), 0.2, 1.0), wet=0.22)


@cue("mirv-launch", -15.5, F, **W)
def mirv_launch(rng, i):
    b = play(TROMBONE, [(0.4, "D2", 3.2, 0.85), (0.4, "A2", 3.2, 0.8), (0.4, "Eb3", 3.2, 0.55)], 6, expr=[(0, 0.3), (1.6, 1), (3.8, 0)])
    t = play(TIMPANI, [(0.02 + 0.09 * k, "D2", 0.1, 0.35 + 0.035 * k) for k in range(12)] + [(1.12, "D2", 2, 1.0)], 6)
    return scene(6.0, (clank(rng, 105, 1.2, 0.9, 1.2), 0, 0.36), (wide(rocket(rng, 5.4, 1.0), rng, 0.5), 0.35, 1.0), (b, 0, 0.2), (t, 0, 0.26), wet=0.24)


@cue("sam-launch", -21, F, variants=2)
def sam_launch(rng, i):
    d = 1.35
    x = sweep(pink(d, rng), ramp([(0, 500), (0.09, 2600 - 300 * i), (d, 420)], d, True), 0.9, "bp") * env([(0, 0), (0.05, 1), (d, 0)], d, 2.6)
    y = bal(d, (thump(110, 0.2, rng), 0, 0.5), (norm(x), 0.01, 0.9), (clank(rng, 520, 0.25, 0.12, 0.2), 0, 0.25))
    return reverb(wide(y, rng, 0.4), "field", 0.1)


@cue("intercept", -18.5, F, variants=2)
def intercept(rng, i):
    """Shot down up there: a dry puff, bits of metal, relief."""
    g = np.zeros(n_of(0.9))
    for k in range(9):
        c = metal(rng.uniform(1100, 2300), rng, 0.25, 0.14, 0.4)
        j = int((0.05 + abs(rng.normal(0, 0.24))) * SR)
        j = min(j, len(g) - 5)
        m = min(len(c), len(g) - j)
        g[j : j + m] += c[:m] * rng.uniform(0.1, 0.6)
    y = bal(1.6, (blast(rng, 1.1, 0.12, 0.35, 92 + 10 * i, 380, 0.8), 0, 1.0), (norm(lp(g, 4200)), 0.05, 0.22))
    return reverb(wide(y, rng, 0.5), "field", 0.16)


@cue("sea-launch", -19.5, F, variants=2)
def sea_launch(rng, i):
    """A missile leaves the water."""
    d = 2.0
    r = rocket(rng, 1.7, 0.3)
    y = bal(d, (norm(bubbles(0.4, rng, 90, 160, 600)), 0, 0.4), (splash(rng, 1.4, 0.8), 0.12, 0.8), (r, 0.2, 0.75), (thump(64, 0.4, rng, 0.6, 0.35, 0.5), 0.1, 0.6))
    return reverb(wide(y, rng, 0.45), "field", 0.14)


# --------------------------------------------------------------- the sea


@cue("shell", -24, F, variants=4)
def shell(rng, i):
    """A ship's gun: a push on the water, far off."""
    y = bal(1.0, (blast(rng, 0.7, 0.05, 0.2, [84, 78, 90, 74][i], [330, 280, 380, 300][i], 0.2), 0, 1.0), (lapping(rng, 0.8, 2.0), 0.1, 0.06))
    return reverb(wide(y, rng, 0.35), "field", 0.16)


@cue("battery-shell", -22, F, variants=2)
def battery_shell(rng, i):
    y = bal(1.3, (blast(rng, 1.0, 0.16, 0.2, 62 + 6 * i, 250, 0.3), 0, 1.0), (clank(rng, 210, 0.5, 0.25, 0.3), 0.32, 0.12))
    return reverb(wide(y, rng, 0.35), "field", 0.18)


@cue("ship-sinks", -18.5, F, variants=2)
def ship_sinks(rng, i):
    """Blast, back broken at half a second, under by three."""
    d = 4.2
    moan = lp(norm(creak(rng, 2.0, 82 + 8 * i, 0.7)) + 0.5 * norm(metal(96, rng, 2.0, 1.6, 0.4)) * env([(0, 0), (0.5, 1), (2.0, 0)], 2.0), 900)
    b = bubbles(2.4, rng, 70, 110, 520) * env([(0, 0), (0.5, 1), (2.4, 0)], 2.4, 1.5)
    y = bal(d, (blast(rng, 1.8, 0.32, 0.25, 58, 220, 0.7), 0, 1.0), (norm(moan), 0.45, 0.34), (splash(rng, 1.8, 0.9), 0.6, 0.5), (norm(b), 1.3, 0.32))
    return reverb(wide(y, rng, 0.45), "field", 0.16)


@cue("ship-hit", -21, F, variants=2)
def ship_hit(rng, i):
    """One of ours is hit: the hull rings."""
    y = bal(1.2, (blast(rng, 0.7, 0.14, 0.3, 74, 280, 0.6), 0, 0.8), (lp(norm(metal(130 + 20 * i, rng, 1.1, 0.8, 0.5)), 1700), 0.01, 0.5))
    return reverb(wide(y, rng, 0.35), "field", 0.14)


@cue("surface", -23, F)
def surface(rng, i):
    y = bal(2.0, (norm(bubbles(0.8, rng, 80, 170, 700)), 0, 0.5), (splash(rng, 1.5, 0.6), 0.3, 0.7), (steam(rng, 0.8, 900, 3400), 0.55, 0.14))
    return reverb(wide(y, rng, 0.4), "field", 0.14)


@cue("dive", -24, F)
def dive(rng, i):
    b = bubbles(1.6, rng, 90, 150, 620) * env([(0, 0.6), (0.3, 1), (1.6, 0)], 1.6, 1.5)
    y = bal(2.2, (steam(rng, 0.6, 800, 2800), 0, 0.2), (norm(b), 0.1, 0.6), (rumble(rng, 1.7, 180, env([(0, 0), (0.5, 1), (1.7, 0)], 1.7)), 0.1, 0.4))
    return reverb(wide(y, rng, 0.4), "hall", 0.2)


@cue("beach", -21, F)
def beach(rng, i):
    """Troops ashore: hull on sand, ramp down, boots in water."""
    s = lp(rms1(white(0.7, rng)), 1100) * env([(0, 0), (0.2, 1), (0.7, 0)], 0.7)
    y = bal(2.4, (splash(rng, 1.2, 0.5), 0, 0.6), (norm(s), 0.1, 0.45), (clank(rng, 190, 0.6, 0.3, 0.6), 0.6, 0.6), *[(step(rng, 8), 0.95 + 0.22 * k, 0.5 - 0.09 * k) for k in range(4)], (lapping(rng, 2.0, 1.4), 0.2, 0.2))
    return reverb(y, "study", 0.16)


# ----------------------------------------------------------------- the air


@cue("jet-off", -23, F, variants=2)
def jet_off(rng, i):
    y = jet(rng, 1.9, 0.38, 950 - 120 * i)
    return reverb(far(y, 0.18), "field", 0.1)


@cue("bomber-off", -22, F)
def bomber_off(rng, i):
    d = 2.8
    p = propeller(rng, d, speed=ramp([(0, 38), (0.9, 58), (d, 50)], d)) * env([(0, 0), (0.7, 1), (d, 0)], d, 1.4)
    y = bal(d, (st(p), 0, 0.8), (far(jet(rng, d, 0.4, 480), 0.35), 0, 0.5))
    return reverb(y, "field", 0.12)


@cue("plane-falls", -19.5, F, variants=2)
def plane_falls(rng, i):
    """Hit at once, down at 1.1 s."""
    d = 2.9
    f = ramp([(0, 118), (1.1, 64)], 1.1, True)
    dying = propeller(rng, 1.1, speed=f) * env([(0, 1), (1.1, 0.25)], 1.1, 0.6)
    air = whoosh(rng, 1.1, 900, 380, 0.4)
    y = bal(d, (blast(rng, 0.7, 0.1, 0.3, 96, 380, 0.7), 0, 0.7), (dying, 0.05, 0.35), (air, 0.05, 0.25), (blast(rng, 1.7, 0.28, 0.2, 62 + 5 * i, 240, 1.0), 1.1, 1.0))
    return reverb(wide(y, rng, 0.45), "field", 0.16)


@cue("paradrop", -22, F)
def paradrop(rng, i):
    pops = np.zeros((n_of(1.4), 2))
    for k in range(7):
        c = lp(white(0.16, rng), 900) * perc(0.16, 0.012, 0.14)
        c = st(norm(c) * rng.uniform(0.4, 1), rng.uniform(-0.8, 0.8))
        j = int((0.12 + 0.13 * k + rng.uniform(0, 0.05)) * SR)
        m = min(len(c), len(pops) - j)
        pops[j : j + m] += c[:m]
    y = bal(2.6, (far(jet(rng, 2.0, 0.25, 520), 0.4), 0, 0.5), (pops, 0.1, 0.7), (st(rustle(rng, 1.1, 500, 2600, 7)), 0.5, 0.18), (step(rng, 10), 1.5, 0.4), (step(rng, 8), 1.72, 0.3))
    return reverb(y, "field", 0.12)


# ---------------------------------------------- fronts: beds that go round


def bed(rng, dur, cross, make):
    """A loop whose shots ring over the seam."""
    x = make(dur + cross)
    return loop(x, cross)


def volley(rng, dur, per_s, big, hi):
    n = n_of(dur + 1.2)
    out = np.zeros((n, 2))
    for _ in range(rng.poisson(per_s * dur)):
        b = big * rng.uniform(0.6, 1.2)
        s = st(lp(shot(rng, min(1, b)), hi * rng.uniform(0.7, 1.2)), rng.uniform(-0.85, 0.85)) * rng.uniform(0.15, 1) ** 1.6
        j = int(rng.random() * dur * SR)
        m = min(len(s), n - j)
        out[j : j + m] += s[:m]
    return reverb(out, "field", 0.35)[: n_of(dur)]


def front(rng, dur, *parts):
    x = np.zeros((n_of(dur), 2))
    for p, g in parts:
        p = st(p)[: len(x)]
        x[: len(p)] += p / (np.std(p) + 1e-9) * g
    return x


L = dict(loop=1.5, kbps=80, window=3.0, low=-3.0)


@cue("front-advance", -34, F, **L)
def front_advance(rng, i):
    """Nobody defends: boots, grass, a cart somewhere."""

    def make(d):
        st_ = np.zeros((n_of(d) + SR, 2))
        for k in range(int(d / 0.31)):
            s = step(rng, 5, 0.06)
            j = int((k * 0.31 + rng.uniform(0, 0.03)) * SR)
            st_[j : j + len(s)] += s * rng.uniform(0.4, 1)
        return front(rng, d, (st_, 1.0), (wide(rustle(rng, d, 900, 3800, 5) + 0.3 * bp(pink(d, rng), 400, 1800) * 0.2, rng, 0.8), 0.35))

    return bed(rng, 9.3, 1.5, make)


@cue("front-skirmish", -31, F, **L)
def front_skirmish(rng, i):
    return bed(rng, 12.0, 1.5, lambda d: front(rng, d, (volley(rng, d, 3.2, 0.05, 1500), 1.0), (volley(rng, d, 0.25, 0.7, 700), 0.4), (wide(rumble(rng, d, 150, None, 1.5), rng, 0.6), 0.14)))


@cue("front-battle", -27.5, F, **L)
def front_battle(rng, i):
    return bed(rng, 13.0, 1.5, lambda d: front(rng, d, (volley(rng, d, 9.0, 0.06, 1500), 0.85), (volley(rng, d, 1.5, 0.8, 620), 1.0), (wide(rumble(rng, d, 140, None, 2.5), rng, 0.6), 0.4)))


@cue("front-furnace", -24.5, F, **L)
def front_furnace(rng, i):
    return bed(rng, 14.0, 1.5, lambda d: front(rng, d, (volley(rng, d, 12.0, 0.08, 1300), 0.6), (volley(rng, d, 4.2, 0.95, 560), 1.1), (wide(rumble(rng, d, 170, None, 4), rng, 0.6), 0.75), (wide(crackle(d, rng, 34, 400, 2800), rng, 0.9), 0.22)))
