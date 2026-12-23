"""The world under the map. Loops, very low: heard when nothing else speaks,
closer when the player leans in. No loop has anything the ear can count."""

from dsp import *
from parts import *
from registry import cue

F = "amb"
L = dict(folder=F, loop=2.0, kbps=72, window=3.0, low=-2.0, air=1.0)


def lay(rng, dur, *parts):
    """Layers at the loudness asked for: (sound, gain). The deep end is left
    out: under the music it is only fog."""
    x = np.zeros((n_of(dur), 2))
    for p, g in parts:
        p = hp(st(p)[: len(x)], 120, 2)
        x[: len(p)] += p / (np.std(p) + 1e-9) * g
    return x


def turn(dur, make, cross=2.0):
    return loop(make(dur + cross), cross)


def scatter(rng, dur, per_s, make, lo=0.2, spread=0.85, clear=0.0):
    """One small sound, here and there, never on the seam's edge."""
    out = np.zeros((n_of(dur) + 2 * SR, 2))
    for _ in range(max(1, rng.poisson(per_s * dur))):
        s = st(make(), rng.uniform(-spread, spread)) * rng.uniform(lo, 1)
        j = int(rng.uniform(clear, dur) * SR)
        m = min(len(s), len(out) - j)
        out[j : j + m] += s[:m]
    return out[: n_of(dur)]


def wind(rng, dur, lo=160, hi=900, rate=0.25):
    hz = lo * (hi / lo) ** wander(dur, rate, rng)
    a = sweep(pink(dur, rng), hz, 1.1)
    hz2 = lo * (hi / lo) ** wander(dur, rate, rng)
    b = sweep(pink(dur, rng), hz2, 1.1)
    g = 0.35 + 0.65 * wander(dur, rate * 1.4, rng)
    return np.stack([a * g, b * (0.35 + 0.65 * wander(dur, rate * 1.4, rng))], 1)


def surf(rng, dur, rate=0.16):
    """Swell: each wave opens as it breaks."""
    out = np.zeros((n_of(dur), 2))
    for c in range(2):
        g = wander(dur, rate * 2, rng) ** 1.7
        x = sweep(pink(dur, rng), 240 + 2300 * g, 0.7)
        out[:, c] = x * (0.18 + 0.82 * g)
    return out + 0.3 * wide(lp(pink(dur, rng), 260) * (0.4 + 0.6 * wander(dur, 0.2, rng)), rng, 0.6)


def cricket(rng, hz=4100):
    d = 0.42
    t = T(d)
    return sine(hz, d) * np.maximum(0, np.sin(2 * np.pi * 27 * t)) ** 2 * np.hanning(len(t))


def murmur(rng, dur):
    """A crowd with no words."""
    x = np.zeros(n_of(dur))
    for _ in range(9):
        f0 = rng.uniform(95, 210)
        v = harmonics(f0 * (1 + 0.08 * (wander(dur, 2.2, rng) - 0.5)), [1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.2], dur)
        v = bp(v, 260, rng.uniform(700, 1500), 1) * (wander(dur, 3.6, rng) ** 2.2)
        x += v
    return x + 0.4 * np.std(x) * rms1(bp(pink(dur, rng), 300, 1500))


@cue("sky", -40, **L)
def sky(rng, i):
    """From very high: only air, and a chord so low it is almost a colour."""

    def make(d):
        t = T(d)
        dr = sum(sine(h * (1 + 0.0006 * k), d, k) * (0.4 + 0.6 * wander(d, 0.12, rng)) * a for k, (h, a) in enumerate(((146.83, 0.7), (220.0, 0.55), (261.63, 0.18), (293.66, 0.2))))
        return lay(rng, d, (wind(rng, d, 180, 620, 0.12), 0.6), (wide(dr, rng, 0.8), 0.3))

    return turn(17.0, make, 3.0)


@cue("space", -40, **L)
def space(rng, i):
    """Beyond the air: no wind left, a chord that breathes, glints of glass."""

    def make(d):
        chord = sum(sine(h * (1 + 0.0005 * k), d, k) * (0.25 + 0.75 * wander(d, 0.1, rng)) * a for k, (h, a) in enumerate(((146.83, 0.7), (220.0, 0.6), (293.66, 0.3), (329.63, 0.16), (440.0, 0.12))))
        glint = lambda: glass(rng.choice([1174.66, 1318.51, 1760.0]), rng, 2.4, 2.2, 0.15, 0.06)
        return lay(rng, d, (wide(chord, rng, 0.9), 0.7), (wide(lp(pink(d, rng), 320), rng, 0.8), 0.25), (reverb(scatter(rng, d - 3, 0.5, glint, 0.15), "hall", 0.6)[: n_of(d)], 0.05))

    return turn(18.0, make, 3.0)


@cue("sea", -36, **L)
def sea(rng, i):
    return turn(16.0, lambda d: lay(rng, d, (surf(rng, d), 1.0), (scatter(rng, d, 0.09, lambda: lp(gull(rng, rng.uniform(1200, 1600)), 2600), 0.1), 0.05)))


@cue("land", -40, **L)
def land(rng, i):
    return turn(16.0, lambda d: lay(rng, d, (wind(rng, d, 200, 1100, 0.2), 0.6), (wide(rustle(rng, d, 1400, 4800, 2.2), rng, 0.8), 0.18), (scatter(rng, d, 0.55, lambda: bird(rng, rng.uniform(2300, 3600)), 0.08), 0.1)))


@cue("desert", -40, **L)
def desert(rng, i):
    """Nothing but wind, and the sand it carries."""

    def make(d):
        g = 0.25 + 0.75 * wander(d, 0.3, rng) ** 1.6
        sand = bp(white(d, rng), 2400, 5200) * g * (0.7 + 0.6 * wander(d, 7, rng))
        return lay(rng, d, (wind(rng, d, 190, 760, 0.16), 0.9), (wide(sand, rng, 0.9), 0.13))

    return turn(17.0, make, 3.0)


@cue("cold", -40, **L)
def cold(rng, i):
    """Snow and bare rock: a wind with an edge, that whistles far off."""

    def make(d):
        hz = 520 * 1.7 ** wander(d, 0.22, rng)
        whistle = sweep(pink(d, rng), hz, 9, "bp") * wander(d, 0.28, rng) ** 2
        drift = bp(white(d, rng), 1900, 4300) * (0.2 + 0.8 * wander(d, 0.5, rng) ** 2)
        return lay(rng, d, (wind(rng, d, 210, 1300, 0.24), 0.9), (wide(whistle, rng, 0.8), 0.2), (wide(drift, rng, 0.9), 0.08))

    return turn(17.0, make, 3.0)


@cue("jungle", -39, **L)
def jungle(rng, i):
    """Insects like a held breath, drops from leaf to leaf, birds that answer
    each other."""

    def call():
        h = rng.uniform(900, 1500)
        k = rng.integers(2, 4)
        return mix(0.2 * k + 0.2, *[(sine(h * (1.22 if j % 2 else 1.0) * (1 + 0.06 * np.sin(np.linspace(0, np.pi, n_of(0.16)))), 0.16) * np.hanning(n_of(0.16)), 0.2 * j, 1) for j in range(k)])

    def make(d):
        t = T(d)
        hum = bp(white(d, rng), 2900, 4300) * (0.75 + 0.25 * np.sin(2 * np.pi * 11.3 * t)) * (0.4 + 0.6 * wander(d, 0.4, rng))
        return lay(rng, d, (wide(rustle(rng, d, 900, 3600, 1.8), rng, 0.8), 0.5), (wide(hum, rng, 0.9), 0.1), (wide(bubbles(d, rng, 2.4, 420, 1500), rng, 0.8), 0.12), (scatter(rng, d - 1, 0.3, lambda: far(call(), 0.25), 0.1), 0.1), (scatter(rng, d, 0.35, lambda: bird(rng, rng.uniform(1900, 3000)), 0.08), 0.07), (wind(rng, d, 180, 700, 0.15), 0.35))

    return turn(17.0, make, 2.5)


@cue("savanna", -40, **L)
def savanna(rng, i):
    """High dry grass, and open air."""
    dove = lambda: far(mix(0.8, (sine(520, 0.16) * np.hanning(n_of(0.16)), 0, 0.7), (sine(590, 0.24) * np.hanning(n_of(0.24)), 0.2, 1), (sine(520, 0.2) * np.hanning(n_of(0.2)), 0.5, 0.6)), 0.2)
    return turn(17.0, lambda d: lay(rng, d, (wind(rng, d, 200, 980, 0.2), 0.7), (wide(rustle(rng, d, 1800, 5000, 3.4), rng, 0.9), 0.24), (scatter(rng, d - 1, 0.16, dove, 0.2), 0.08), (scatter(rng, d, 0.9, lambda: cricket(rng, rng.uniform(3000, 3500)), 0.1), 0.05)), 2.5)


@cue("south", -40, **L)
def south(rng, i):
    """Warm stone and pines: cicadas, not too close."""

    def make(d):
        t = T(d)
        out = np.zeros((n_of(d), 2))
        for k in range(3):
            rate = rng.uniform(5.6, 7.4)
            pulse = np.maximum(0, np.sin(2 * np.pi * rate * t + k)) ** 1.5
            x = bp(white(d, rng), 3300 + 260 * k, 4100 + 300 * k) * (0.25 + 0.75 * pulse) * wander(d, 0.22, rng) ** 1.4
            out += st(x, (-0.6, 0.1, 0.6)[k])
        return lay(rng, d, (wind(rng, d, 200, 1000, 0.2), 0.62), (out, 0.1), (wide(rustle(rng, d, 1300, 4200, 1.6), rng, 0.8), 0.16), (scatter(rng, d, 0.25, lambda: bird(rng, rng.uniform(2300, 3300)), 0.08), 0.06))

    return turn(17.0, make, 2.5)


@cue("rain", -39, **L)
def rain(rng, i):
    """On leaves and roofs, seen from above: soft, with nearer drops."""

    def make(d):
        drop = lambda: lp(click(0.03, 900, 3600, rng), 3200)
        fall = bp(white(d, rng), 600, 3600) * (0.75 + 0.25 * wander(d, 0.4, rng))
        return lay(rng, d, (wide(tilt(fall, 0, -8, 1500), rng, 0.95), 0.75), (scatter(rng, d, 26, drop, 0.05, 0.95), 0.2), (wide(bubbles(d, rng, 5, 380, 1100), rng, 0.8), 0.1), (wind(rng, d, 170, 600, 0.18), 0.4))

    return turn(17.0, make, 2.5)


@cue("storm", -37, **L)
def storm(rng, i):
    """The same, driven by the wind in sheets."""

    def make(d):
        g = 0.4 + 0.6 * wander(d, 0.45, rng) ** 1.3
        fall = np.stack([bp(white(d, rng), 600, 4200) * g, bp(white(d, rng), 600, 4200) * (0.4 + 0.6 * wander(d, 0.45, rng) ** 1.3)], 1)
        return lay(rng, d, (fall, 0.7), (wind(rng, d, 190, 1300, 0.4), 0.75), (wide(rumble(rng, d, 160, None, 0.5), rng, 0.8), 0.22))

    return turn(17.0, make, 2.5)


@cue("flood", -38, **L)
def flood(rng, i):
    """A river out of its bed: wide brown water that slides by, turns behind
    the walls and gurgles into the cellars. No wave ever breaks."""

    def make(d):
        g = 0.75 + 0.25 * wander(d, 0.35, rng)
        slide = np.stack([bp(pink(d, rng), 300, 1500) * g * (0.8 + 0.2 * wander(d, 9, rng)) for _ in range(2)], 1)
        eddy = np.stack([sweep(pink(d, rng), 620 * 1.9 ** wander(d, 2.6, rng), 2.2, "bp") * wander(d, 2.4, rng) ** 1.6 for _ in range(2)], 1)
        return lay(rng, d, (slide, 0.55), (eddy, 0.3), (wide(bubbles(d, rng, 50, 280, 1250), rng, 0.9), 0.5), (wide(lapping(rng, d, 1.3, 1500), rng, 0.8), 0.45))

    return turn(16.0, make, 2.5)


@cue("night", -42, **L)
def night(rng, i):
    return turn(14.0, lambda d: lay(rng, d, (wind(rng, d, 150, 480, 0.15), 0.6), (scatter(rng, d, 3.2, lambda: cricket(rng, rng.uniform(3600, 4400)), 0.1), 0.12)))


@cue("city", -37, **L)
def city(rng, i):
    def horn():
        k = rng.uniform(0.12, 0.3)
        h = rng.choice([349.23, 392, 440])
        return lp(harmonics(h, [1, 0.6, 0.5, 0.3], k) + harmonics(h * 1.26, [0.8, 0.5, 0.3], k), 900) * np.hanning(n_of(k)) ** 0.5

    def car():
        return far(jet(rng, 3.0, 0.5, 420, 1.2), 0.3)

    return turn(16.0, lambda d: lay(rng, d, (wide(rumble(rng, d, 170, None, 0.6), rng, 0.7), 0.5), (wide(murmur(rng, d), rng, 0.8), 0.5), (scatter(rng, d, 0.35, car, 0.3), 0.4), (scatter(rng, d, 0.14, horn, 0.2), 0.05)))


@cue("factory", -36, **L)
def factory(rng, i):
    def make(d):
        # A machine that turns: 8 strokes a loop, so that the seam is a stroke.
        beat = 0.875
        x = np.zeros((n_of(d) + 2 * SR, 2))
        for k in range(int(d / beat) + 1):
            j = int(k * beat * SR)
            for s, at_, g, p in ((clank(rng, 150, 0.5, 0.25, 0.8), 0, 0.8, -0.2), (steam(rng, 0.34, 900, 3400), 0.3, 0.22, 0.35), (clank(rng, 260, 0.35, 0.14, 0.2), 0.46, 0.3, 0.2)):
                s = st(s, p) * g
                a = j + n_of(at_)
                m = min(len(s), len(x) - a)
                if m > 0:
                    x[a : a + m] += s[:m]
        return lay(rng, d, (far(x[: n_of(d)], 0.35), 0.8), (wide(rumble(rng, d, 150, None, 2), rng, 0.6), 0.35), (wide(lp(harmonics(110, [1, 0.6, 0.4, 0.3], d), 420), rng, 0.4), 0.22))

    return turn(14.0, make, 1.75)


@cue("port", -36, **L)
def port(rng, i):
    b = lambda: norm(brass(880, rng, 1.2, 1.0, 0.3))
    return turn(16.0, lambda d: lay(rng, d, (wide(lapping(rng, d, 1.1, 1500), rng, 0.8), 1.0), (surf(rng, d, 0.12), 0.45), (scatter(rng, d, 0.16, lambda: creak(rng, 0.7, rng.uniform(170, 260)), 0.3), 0.14), (scatter(rng, d, 0.12, lambda: lp(gull(rng, rng.uniform(1200, 1600)), 3000), 0.2), 0.06), (scatter(rng, d, 0.08, b, 0.3), 0.05)))


@cue("airport", -37, **L)
def airport(rng, i):
    return turn(18.0, lambda d: lay(rng, d, (wind(rng, d, 170, 700, 0.2), 0.48), (scatter(rng, d - 4, 0.17, lambda: far(jet(rng, 5.0, 0.45, 560), 0.3), 0.5), 0.7), (wide(lp(harmonics(174.6, [1, 0.5, 0.3], d), 600), rng, 0.4), 0.05)))


@cue("farm", -39, **L)
def farm(rng, i):
    cow = lambda: lp(norm(modal([523 * r, 791 * r, 1180 * r], [0.3, 0.2, 0.12], [1, 0.8, 0.3], 0.5, rng)), 2300) if (r := rng.uniform(0.94, 1.06)) else 0
    return turn(16.0, lambda d: lay(rng, d, (wind(rng, d, 220, 1200, 0.22), 0.48), (wide(rustle(rng, d, 1600, 5600, 3.0), rng, 0.8), 0.4), (scatter(rng, d, 0.4, cow, 0.2), 0.12), (scatter(rng, d, 0.5, lambda: bird(rng, rng.uniform(2300, 3300)), 0.1), 0.1)))


@cue("silo", -38, **L)
def silo(rng, i):
    return turn(14.0, lambda d: lay(rng, d, (wide(lp(harmonics(73.42, [1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.2], d, 0.0007, rng), 560) * (0.8 + 0.2 * wander(d, 0.5, rng)), rng, 0.5), 0.6), (wide(rumble(rng, d, 160, None, 0.5), rng, 0.6), 0.4), (scatter(rng, d, 0.12, lambda: clank(rng, 170, 1.0, 0.7, 0.6), 0.3), 0.12)))


@cue("radar", -39, **L)
def radar(rng, i):
    ping = lambda: sine(698.46, 1.3) * perc(1.3, 0.02, 1.1)

    def make(d):
        x = np.zeros((n_of(d) + 2 * SR, 2))
        for k in range(int(d / 3.5) + 1):
            p = st(ping(), 0.3 if k % 2 else -0.3)
            j = int(k * 3.5 * SR) + n_of(0.6)
            m = min(len(p), len(x) - j)
            if m > 0:
                x[j : j + m] += p[:m]
        return lay(rng, d, (wind(rng, d, 180, 700, 0.2), 0.48), (wide(servo(rng, d, 82, 92), rng, 0.4), 0.3), (x[: n_of(d)], 0.13))

    return turn(14.0, make, 1.75)


@cue("pump", -38, **L)
def pump(rng, i):
    """An oil or gas field: the horse nods."""

    def make(d):
        x = np.zeros((n_of(d) + 2 * SR, 2))
        for k in range(int(d / 2.0) + 1):
            for s, a, g, p in ((creak(rng, 0.7, 190, 1.3), 0.0, 0.5, -0.2), (thump(92, 0.3, rng), 0.8, 0.6, 0), (creak(rng, 0.7, 240, 0.78), 1.0, 0.4, 0.2)):
                s = st(s, p) * g
                j = int((k * 2.0 + a) * SR)
                m = min(len(s), len(x) - j)
                if m > 0:
                    x[j : j + m] += s[:m]
        return lay(rng, d, (wind(rng, d, 180, 900, 0.2), 0.48), (x[: n_of(d)], 0.45), (wide(bp(pink(d, rng), 900, 2800), rng, 0.6), 0.1))

    return turn(14.0, make, 2.0)


@cue("mine", -38, **L)
def mine(rng, i):
    pick = lambda: far(norm(metal(rng.uniform(820, 1150), rng, 0.3, 0.16, 0.45)), 0.3)
    return turn(15.0, lambda d: lay(rng, d, (wide(rumble(rng, d, 180, None, 1.2), rng, 0.6), 0.4), (scatter(rng, d, 1.1, pick, 0.2), 0.22), (scatter(rng, d, 0.4, lambda: norm(crackle(0.4, rng, 90, 260, 1500)), 0.2), 0.2), (wind(rng, d, 150, 500, 0.2), 0.24)))


@cue("forest", -40, **L)
def forest(rng, i):
    axe = lambda: far(wood(340, rng, 0.25, 0.6, 0.1), 0.35)
    return turn(16.0, lambda d: lay(rng, d, (wide(rustle(rng, d, 900, 4200, 1.6), rng, 0.8), 0.9), (scatter(rng, d, 0.8, lambda: bird(rng, rng.uniform(2000, 3900)), 0.08), 0.12), (scatter(rng, d, 0.35, axe, 0.4), 0.13)))
