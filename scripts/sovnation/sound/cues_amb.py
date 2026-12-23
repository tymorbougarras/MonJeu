"""The world under the map. Loops, very low: heard when nothing else speaks,
closer when the player leans in. No loop has anything the ear can count."""

from dsp import *
from field import place, take
from parts import *
from registry import cue
from voices import said, throat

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


def air(rng, d, warm=0.0):
    """The wind of the open country: a real one, softened by ours."""
    x = place("wind", d + 0.01, rng.uniform(0, 6))[: n_of(d)]
    y = wind(rng, d, 200, 900 - 300 * warm, 0.2)
    return hp(lp(x, 5200 - 2600 * warm), 170) / np.std(x) + 0.5 * y / np.std(y)


def owl(rng, hz=400):
    """Hoo… hoo, hoo-hoo: far away, between two trees."""
    d = 2.6
    call = lambda k, h: said(throat(rng, k, [(0, h * 0.94), (0.06, h), (k, h * 0.9)], [(h, 0.7, 1), (800, 0.3, 0.12)], 2.6, 0.05, 0, 0, 0.25, 11), k, 0.05, k * 0.5)
    return reverb(far(mix(d, (call(0.55, hz), 0, 1), (call(0.16, hz * 0.98), 1.15, 0.5), (call(0.2, hz), 1.42, 0.7), (call(0.8, hz), 1.7, 0.95)), 0.2), "field", 0.6)


def scops(rng):
    """The little owl of southern nights: one round note, always the same."""
    d = 0.3
    return reverb(far(sine(1240 * (1 - 0.05 * T(d) / d), d) * np.hanning(n_of(d)) ** 0.7, 0.2), "field", 0.5)


def hound(rng):
    """A dog, three farms away."""
    x = take("dog", pitch=rng.uniform(0.92, 1.04))
    return reverb(far(mix(1.5, (x, 0, 1), (x, 0.52, 0.8)), 0.5), "field", 0.9)


def strike(rng, hz=293.66):
    """A tower clock, over the roofs."""
    return reverb(far(brass(hz, rng, 3.0, 2.6, 0.25), 0.35), "field", 0.8)


def crickets(rng, d, pitch=1.0, at=0.0):
    x = place("summer-night", d * pitch + 0.1, at)
    if pitch != 1.0:
        i = np.arange(n_of(d)) * pitch
        x = np.stack([np.interp(i, np.arange(len(x)), x[:, c]) for c in range(2)], 1)
    return hp(x[: n_of(d)], 300)


@cue("sky", -40, **L)
def sky(rng, i):
    """From very high: only air, and a chord so low it is almost a colour."""

    def make(d):
        t = T(d)
        dr = sum(sine(h * (1 + 0.0006 * k), d, k) * (0.4 + 0.6 * wander(d, 0.12, rng)) * a for k, (h, a) in enumerate(((146.83, 0.7), (220.0, 0.55), (261.63, 0.18), (293.66, 0.2))))
        return lay(rng, d, (hp(air(rng, d, 0.5), 260), 0.6), (wide(dr, rng, 0.8), 0.32))

    return turn(17.0, make, 3.0)


@cue("space", -40, **L)
def space(rng, i):
    """Beyond the air: no wind left, a chord that breathes, glints of glass."""

    def make(d):
        chord = sum(sine(h * (1 + 0.0005 * k), d, k) * (0.25 + 0.75 * wander(d, 0.1, rng)) * a for k, (h, a) in enumerate(((146.83, 0.7), (220.0, 0.6), (293.66, 0.3), (329.63, 0.16), (440.0, 0.12))))
        glint = lambda: glass(rng.choice([1174.66, 1318.51, 1760.0]), rng, 2.4, 2.2, 0.15, 0.06)
        return lay(rng, d, (wide(chord, rng, 0.9), 0.7), (wide(lp(pink(d, rng), 320), rng, 0.8), 0.25), (reverb(scatter(rng, d - 3, 0.5, glint, 0.15), "hall", 0.6)[: n_of(d)], 0.05))

    return turn(18.0, make, 3.0)


@cue("sea", -32, **L)
def sea(rng, i):
    """Real waves; our swell only breathes under them."""
    return turn(24.0, lambda d: lay(rng, d, (place("waves", d, 12), 1.0), (surf(rng, d), 0.3)), 3.5)


@cue("land", -36, **L)
def land(rng, i):
    return turn(24.0, lambda d: lay(rng, d, (hp(place("birds", d, 16), 700), 0.55), (air(rng, d), 0.42), (wide(rustle(rng, d, 1400, 4800, 2.2), rng, 0.8), 0.12)), 3.0)


@cue("desert", -36, **L)
def desert(rng, i):
    """Nothing but wind, and the sand it carries."""

    def make(d):
        g = 0.25 + 0.75 * wander(d, 0.3, rng) ** 1.6
        sand = bp(white(d, rng), 2600, 6200) * g * (0.7 + 0.6 * wander(d, 7, rng))
        whistle = sweep(pink(d, rng), 430 * 1.6 ** wander(d, 0.2, rng), 7, "bp") * wander(d, 0.25, rng) ** 2
        return lay(rng, d, (air(rng, d), 0.8), (wide(whistle, rng, 0.8), 0.24), (wide(sand, rng, 0.9), 0.16))

    return turn(17.0, make, 3.0)


@cue("cold", -36, **L)
def cold(rng, i):
    """Snow and bare rock: a wind with an edge, that whistles far off."""

    def make(d):
        whistle = sum(sweep(pink(d, rng), h * 1.5 ** wander(d, 0.22, rng), 16, "bp") * wander(d, 0.28, rng) ** 2 for h in (480, 760))
        drift = bp(white(d, rng), 2600, 6000) * (0.1 + 0.9 * wander(d, 0.5, rng) ** 3)
        return lay(rng, d, (air(rng, d), 0.8), (wide(whistle, rng, 0.8), 0.42), (wide(drift, rng, 0.9), 0.06))

    return turn(17.0, make, 3.0)


@cue("jungle", -35, **L)
def jungle(rng, i):
    """Insects like a held breath, drops from leaf to leaf, birds that answer
    each other."""

    def call():
        h = rng.uniform(900, 1500)
        k = rng.integers(2, 4)
        return mix(0.2 * k + 0.2, *[(sine(h * (1.22 if j % 2 else 1.0) * (1 + 0.06 * np.sin(np.linspace(0, np.pi, n_of(0.16)))), 0.16) * np.hanning(n_of(0.16)), 0.2 * j, 1) for j in range(k)])

    def make(d):
        ring = crickets(rng, d, 1.22, 5)
        return lay(rng, d, (ring, 0.42), (hp(place("birds", d, 40), 900), 0.4), (wide(rustle(rng, d, 900, 3600, 1.8), rng, 0.8), 0.24), (wide(bubbles(d, rng, 2.4, 420, 1500), rng, 0.8), 0.12), (scatter(rng, d - 1, 0.3, lambda: reverb(far(call(), 0.25), "field", 0.3), 0.1), 0.12), (scatter(rng, d - 2, 0.1, lambda: take("frog", 0, 1.2, 0.95), 0.2), 0.1))

    return turn(24.0, make, 3.0)


@cue("savanna", -36, **L)
def savanna(rng, i):
    """High dry grass, insects, a dove, and open air."""
    dove = lambda: far(mix(0.8, (sine(520, 0.16) * np.hanning(n_of(0.16)), 0, 0.7), (sine(590, 0.24) * np.hanning(n_of(0.24)), 0.2, 1), (sine(520, 0.2) * np.hanning(n_of(0.2)), 0.5, 0.6)), 0.2)
    return turn(24.0, lambda d: lay(rng, d, (air(rng, d, 0.4), 0.5), (crickets(rng, d, 0.9, 20), 0.26), (wide(rustle(rng, d, 1800, 5000, 3.4), rng, 0.9), 0.26), (hp(place("birds", d, 2), 900), 0.22), (scatter(rng, d - 1, 0.16, dove, 0.2), 0.08)), 3.0)


@cue("south", -36, **L)
def south(rng, i):
    """Warm stone and pines: cicadas, not too close."""

    def make(d):
        t = T(d)
        out = np.zeros((n_of(d), 2))
        for k in range(3):
            rate = rng.uniform(5.6, 7.4)
            pulse = np.maximum(0, np.sin(2 * np.pi * rate * t + k)) ** 1.5
            x = bp(white(d, rng), 3900 + 300 * k, 4500 + 330 * k, 3) * (0.25 + 0.75 * pulse) * wander(d, 0.22, rng) ** 1.4
            out += st(x, (-0.6, 0.1, 0.6)[k])
        return lay(rng, d, (air(rng, d, 0.5), 0.45), (out, 0.17), (wide(rustle(rng, d, 1300, 4200, 1.6), rng, 0.8), 0.14), (hp(place("birds", d, 30), 900), 0.3))

    return turn(24.0, make, 3.0)


@cue("rain", -35, **L)
def rain(rng, i):
    """On leaves and roofs, seen from above: soft, with nearer drops."""

    def make(d):
        drop = lambda: lp(click(0.03, 900, 3600, rng), 3200)
        return lay(rng, d, (place("rain", d, 4), 0.95), (scatter(rng, d, 18, drop, 0.05, 0.95), 0.13), (wide(bubbles(d, rng, 5, 380, 1100), rng, 0.8), 0.08))

    return turn(22.0, make, 3.0)


@cue("storm", -33, **L)
def storm(rng, i):
    """The same, driven by the wind in sheets."""

    def make(d):
        g = (0.45 + 0.55 * wander(d, 0.45, rng) ** 1.3)[:, None]
        howl = sweep(pink(d, rng), 420 * 2.0 ** wander(d, 0.5, rng), 5, "bp") * wander(d, 0.4, rng) ** 1.4
        return lay(rng, d, (place("rain", d, 14) * g, 0.8), (place("wind", d, 1), 0.6), (wide(howl, rng, 0.8), 0.32), (wide(rumble(rng, d, 160, None, 0.5), rng, 0.8), 0.14))

    return turn(22.0, make, 3.0)


@cue("flood", -34, **L)
def flood(rng, i):
    """A river out of its bed: wide brown water that slides by, turns behind
    the walls and gurgles into the cellars. No wave ever breaks."""

    def make(d):
        g = 0.75 + 0.25 * wander(d, 0.35, rng)
        slide = np.stack([bp(pink(d, rng), 300, 1500) * g * (0.8 + 0.2 * wander(d, 9, rng)) for _ in range(2)], 1)
        eddy = np.stack([sweep(pink(d, rng), 620 * 1.9 ** wander(d, 2.6, rng), 2.2, "bp") * wander(d, 2.4, rng) ** 1.6 for _ in range(2)], 1)
        return lay(rng, d, (slide, 0.55), (eddy, 0.3), (wide(bubbles(d, rng, 50, 280, 1250), rng, 0.9), 0.5), (wide(lapping(rng, d, 1.3, 1500), rng, 0.8), 0.45))

    return turn(16.0, make, 2.5)


@cue("night", -34, **L)
def night(rng, i):
    """Fields asleep: crickets, an owl, a dog three farms away."""

    def make(d):
        return lay(rng, d, (crickets(rng, d, 1.0, 2), 0.6), (air(rng, d, 0.7), 0.3), (mix(d, (owl(rng), 4.0, 1, -0.4), (owl(rng, 372), 14.5, 0.55, 0.5)), 0.13), (mix(d, (hound(rng), 20.5, 1, 0.45)), 0.05))

    return turn(26.0, make, 3.0)


@cue("night-south", -34, **L)
def night_south(rng, i):
    """The coast after dark: warm air, crickets in the pines, the scops owl
    that counts the seconds."""

    def make(d):
        t = np.arange(1.2, d - 1, 3.05)
        return lay(rng, d, (crickets(rng, d, 1.08, 14), 0.62), (air(rng, d, 0.9), 0.3), (lp(place("waves", d, 26), 1400), 0.16), (mix(d, *[(scops(rng), a + rng.uniform(0, 0.12), rng.uniform(0.6, 1), -0.35) for a in t]), 0.1))

    return turn(26.0, make, 3.0)


@cue("night-savanna", -34, **L)
def night_savanna(rng, i):
    """The insects never stop, frogs at the pond; far away, someone hunts."""

    def whoop(h):
        k = 1.3
        return reverb(far(said(throat(rng, k, [(0, h), (0.7, h * 1.2), (1.1, h * 2.3), (k, h * 1.7)], [(h * 1.8, 0.7, 1), (1200, 0.3, 0.2)], 1.7, 0.08), k, 0.3, 0.2), 0.4), "field", 0.9)

    def make(d):
        return lay(rng, d, (crickets(rng, d, 0.84, 8), 0.62), (air(rng, d, 0.8), 0.26), (scatter(rng, d - 2, 0.22, lambda: far(take("frog", 0, 1.3, rng.uniform(0.8, 0.95)), 0.3), 0.2), 0.12), (mix(d, (whoop(330), 6.5, 1, 0.4), (whoop(360), 8.4, 0.7, 0.4), (reverb(far(take("tiger", 0.1, 2.4, 0.84, fout=0.5), 0.8), "field", 0.9), 17, 0.8, -0.5)), 0.08))

    return turn(26.0, make, 3.0)


@cue("night-jungle", -33, **L)
def night_jungle(rng, i):
    """Louder than the day: frogs from leaf to leaf, drops, a night bird."""

    def make(d):
        bell = lambda: sine(rng.choice([1870, 2090, 2350]), 0.09) * np.hanning(n_of(0.09))
        return lay(rng, d, (crickets(rng, d, 1.3, 22), 0.5), (scatter(rng, d - 2, 0.9, lambda: far(take("frog", 0, 1.3, rng.uniform(0.85, 1.25)), 0.2), 0.15), 0.3), (scatter(rng, d, 2.2, bell, 0.1), 0.07), (wide(bubbles(d, rng, 3.5, 420, 1500), rng, 0.8), 0.14), (wide(rustle(rng, d, 900, 3600, 1.4), rng, 0.8), 0.14), (mix(d, (owl(rng, 460), 9, 1, 0.5)), 0.07))

    return turn(26.0, make, 3.0)


@cue("night-desert", -35, **L)
def night_desert(rng, i):
    """Cold sand, one cricket, and so much room."""

    def make(d):
        return lay(rng, d, (air(rng, d, 0.8), 0.6), (mix(d, *[(cricket(rng, 4300), a, rng.uniform(0.6, 1), 0.3) for a in np.arange(0.8, d - 0.6, 0.62) if (a % 9.3) < 5.6]), 0.09), (mix(d, (reverb(far(take("fox", pitch=1.12), 0.5), "field", 1.0), 13, 1, -0.5)), 0.06))

    return turn(26.0, make, 3.0)


@cue("night-cold", -35, **L)
def night_cold(rng, i):
    """Under the snow nothing sings: the wind, a tree that cracks, a wolf."""

    def make(d):
        whistle = sweep(pink(d, rng), 520 * 1.4 ** wander(d, 0.2, rng), 16, "bp") * wander(d, 0.24, rng) ** 2
        crack = lambda: far(wood(420, rng, 0.2, 0.5, 0.05), 0.3)
        return lay(rng, d, (air(rng, d, 0.6), 0.6), (wide(whistle, rng, 0.8), 0.26), (scatter(rng, d, 0.14, lambda: reverb(crack(), "field", 0.5), 0.3), 0.05), (mix(d, (owl(rng, 340), 5, 1, 0.4)), 0.08))

    return turn(26.0, make, 3.0)


@cue("night-sea", -33, **L)
def night_sea(rng, i):
    """Slow swell, a buoy's bell when it leans, rope."""

    def make(d):
        buoy = lambda: lp(brass(587.33, rng, 2.6, 2.2, 0.35), 2600)
        return lay(rng, d, (lp(place("waves", d, 30), 2400), 1.0), (surf(rng, d, 0.1), 0.25), (mix(d, *[(reverb(buoy(), "field", 0.5), a, g, 0.45) for a, g in ((3.2, 1), (4.3, 0.6), (13.8, 0.9), (15.2, 0.5), (22.0, 0.7))]), 0.06), (scatter(rng, d, 0.1, lambda: creak(rng, 0.9, 150), 0.3), 0.05))

    return turn(26.0, make, 3.0)


@cue("night-city", -33, **L)
def night_city(rng, i):
    """The hum behind the windows, a late train, a tower clock."""

    def make(d):
        return lay(rng, d, (lp(place("city", d, 2), 900), 0.62), (wide(rumble(rng, d, 150, None, 0.4), rng, 0.7), 0.2), (crickets(rng, d, 1.0, 10), 0.12), (mix(d, (strike(rng), 5.0, 1, -0.3), (strike(rng), 7.0, 0.95, -0.3)), 0.12), (mix(d, (hound(rng), 13.0, 1, 0.5)), 0.05), (mix(d, (reverb(far(place("train", 6.0) * np.hanning(n_of(6.0))[:, None], 0.7), "field", 0.6), 17, 1)), 0.09))

    return turn(26.0, make, 3.0)


@cue("city", -34, **L)
def city(rng, i):
    def horn():
        k = rng.uniform(0.12, 0.3)
        h = rng.choice([349.23, 392, 440])
        return lp(harmonics(h, [1, 0.6, 0.5, 0.3], k) + harmonics(h * 1.26, [0.8, 0.5, 0.3], k), 900) * np.hanning(n_of(k)) ** 0.5

    return turn(20.0, lambda d: lay(rng, d, (place("city", d), 0.62), (hp(place("coffee-shop", d), 300), 0.34), (scatter(rng, d, 0.14, horn, 0.2), 0.04), (scatter(rng, d, 0.05, lambda: strike(rng, 440), 0.5), 0.04)), 2.5)


@cue("factory", -33, **L)
def factory(rng, i):
    """The station: wheels over the points, an engine that breathes at the
    platform, its bell, people."""

    def make(d):
        rails = place("train", d) * (0.12 + 0.88 * wander(d, 0.16, rng)[:, None] ** 2)
        puff = lambda: steam(rng, rng.uniform(0.5, 0.9), 700, 3600)
        bell = lambda: lp(brass(659.26, rng, 1.6, 1.3, 0.4), 3800)
        return lay(rng, d, (far(rails, 0.25), 0.62), (scatter(rng, d, 0.4, puff, 0.3), 0.22), (scatter(rng, d - 1, 0.09, lambda: far(clank(rng, 180, 0.6, 0.35, 0.7), 0.25), 0.4), 0.2), (hp(place("coffee-shop", d, 5), 300), 0.16), (scatter(rng, d - 1.5, 0.08, bell, 0.5), 0.07))

    return turn(20.0, make, 2.5)


@cue("train", -34, **L)
def train(rng, i):
    """One that goes by, under the eye."""
    return turn(14.0, lambda d: lay(rng, d, (place("train", d), 1.0), (wide(rumble(rng, d, 170, None, 1.4), rng, 0.6), 0.16)), 2.0)


@cue("port", -33, **L)
def port(rng, i):
    bell = lambda: norm(brass(880, rng, 1.2, 1.0, 0.3))
    return turn(24.0, lambda d: lay(rng, d, (place("boat", d, 3), 0.85), (wide(lapping(rng, d, 1.1, 1500), rng, 0.8), 0.4), (scatter(rng, d, 0.16, lambda: creak(rng, 0.7, rng.uniform(170, 260)), 0.3), 0.1), (scatter(rng, d - 1, 0.07, bell, 0.3), 0.04)), 3.0)


@cue("fishery", -34, **L)
def fishery(rng, i):
    """Smaller boats: a winch, crates, nets that drip."""
    winch = lambda: far(servo(rng, 1.6, 120, 170), 0.2)
    crate = lambda: mix(0.4, (wood(230, rng, 0.25, 0.3, 0.08), 0, 1), (wood(310, rng, 0.2, 0.3, 0.05), 0.13, 0.5))
    return turn(22.0, lambda d: lay(rng, d, (place("boat", d, 14), 0.8), (wide(lapping(rng, d, 1.6, 1700), rng, 0.8), 0.35), (scatter(rng, d - 2, 0.12, winch, 0.4), 0.1), (scatter(rng, d, 0.2, crate, 0.3), 0.12), (scatter(rng, d - 1, 0.12, lambda: far(take("duck", 0, 1.2, 0.7), 0.3), 0.3), 0.06)), 3.0)


@cue("ship", -35, **L)
def ship(rng, i):
    """Leaning over a ship under way: the engine under the deck, the water her
    bow turns over."""

    def make(d):
        n = round(d * 1.75) / d
        beat = 0.6 + 0.4 * np.maximum(0, np.sin(2 * np.pi * n * T(d))) ** 2
        engine = lp(harmonics(58, [1, 0.8, 0.9, 0.6, 0.5, 0.4, 0.3, 0.2], d, 0.0008, rng), 520) * beat
        return lay(rng, d, (place("waves", d, 40), 0.5), (hp(place("stream", d, 3), 250), 0.45), (wide(engine, rng, 0.4), 0.42))

    return turn(18.0, make, 2.5)


@cue("deep", -36, **L)
def deep(rng, i):
    """A submarine under water: a hull that hums, one ping, then its echo."""

    def make(d):
        ping = lambda: sine(740, 1.6) * perc(1.6, 0.015, 1.3)
        hum = lp(harmonics(73.42, [1, 0.8, 0.5, 0.4, 0.3, 0.2], d, 0.0007, rng), 420) * (0.7 + 0.3 * wander(d, 0.4, rng))
        y = [(reverb(ping(), "hall", 0.9), a, g, p) for k in range(3) for a, g, p in ((1.0 + 6 * k, 1, -0.2), (1.62 + 6 * k, 0.3, 0.3))]
        return lay(rng, d, (wide(lp(place("stream", d, 12), 500), rng, 0.8), 0.5), (wide(hum, rng, 0.5), 0.5), (mix(d, *y), 0.12))

    return turn(18.0, make, 1.0)


@cue("plane", -35, **L)
def plane(rng, i):
    """Leaning over a plane: propellers, and the air they cut."""

    def make(d):
        f = 47 * (1 + 0.012 * (wander(d, 0.4, rng) - 0.5))
        return lay(rng, d, (wide(propeller(rng, d, 47, f), rng, 0.4), 0.55), (wide(propeller(rng, d, 48, f * 1.021), rng, 0.4), 0.3), (air(rng, d), 0.5))

    return turn(14.0, make, 2.5)


@cue("jet", -35, **L)
def jet_bed(rng, i):
    """A fighter on patrol, a bomber under way."""

    def make(d):
        g = 0.65 + 0.35 * wander(d, 0.35, rng)
        hiss = bp(pink(d, rng), 420, 2600) * g
        whine = sweep(white(d, rng), 1750 * (1 + 0.03 * wander(d, 0.3, rng)), 14, "bp")
        return lay(rng, d, (wide(hiss, rng, 0.8), 0.7), (wide(rumble(rng, d, 200, None, 2), rng, 0.6), 0.45), (wide(whine, rng, 0.5), 0.08))

    return turn(14.0, make, 2.5)


@cue("airport", -34, **L)
def airport(rng, i):
    chime = lambda: lp(mix(1.4, (glass(698.46, rng, 0.9, 0.7, 0.3), 0, 0.8), (glass(523.25, rng, 1.0, 0.8, 0.3), 0.3, 0.9)), 3000)
    return turn(22.0, lambda d: lay(rng, d, (air(rng, d), 0.36), (scatter(rng, d - 5, 0.15, lambda: far(jet(rng, 5.0, 0.45, 760, 0.5), 0.2), 0.5), 0.6), (lp(place("coffee-shop", d, 2), 1500), 0.14), (scatter(rng, d - 2, 0.05, chime, 0.6), 0.05)), 2.5)


@cue("farm", -36, **L)
def farm(rng, i):
    bell = lambda: lp(norm(modal([523 * r, 791 * r, 1180 * r], [0.3, 0.2, 0.12], [1, 0.8, 0.3], 0.5, rng)), 2300) if (r := rng.uniform(0.94, 1.06)) else 0
    hens = lambda: far(take("hen", pitch=rng.uniform(0.96, 1.05)), 0.2)
    return turn(24.0, lambda d: lay(rng, d, (hp(place("birds", d, 24), 700), 0.45), (air(rng, d), 0.3), (scatter(rng, d - 2, 0.2, hens, 0.3), 0.2), (scatter(rng, d, 0.4, bell, 0.2), 0.1), (mix(d, (far(take("cow_white"), 0.5), 6, 1, -0.5), (far(take("rooster"), 0.45), 17, 0.8, 0.5)), 0.13)), 3.0)


@cue("grain", -36, **L)
def grain(rng, i):
    """Wheat as far as the eye goes, a reaper at the other end."""

    def make(d):
        g = (0.35 + 0.65 * wander(d, 0.4, rng) ** 1.4)
        reaper = propeller(rng, d, 24) * (0.5 + 0.5 * wander(d, 0.2, rng))
        return lay(rng, d, (wide(rustle(rng, d, 1500, 6200, 4.2) * g, rng, 0.9), 0.55), (air(rng, d), 0.45), (hp(place("birds", d, 8), 900), 0.25), (far(wide(lp(reaper, 900), rng, 0.4), 0.3), 0.14))

    return turn(22.0, make, 2.5)


@cue("plantation", -36, **L)
def plantation(rng, i):
    """Large leaves, baskets, birds that don't mind."""
    basket = lambda: paper(0.35, rng, 700, 3600, 70) * np.hanning(n_of(0.35))
    knife = lambda: far(mix(0.3, (paper(0.12, rng, 1500, 6000, 90), 0, 1), (wood(520, rng, 0.12, 0.4, 0.03), 0.03, 0.5)), 0.2)
    return turn(22.0, lambda d: lay(rng, d, (hp(place("birds", d, 36), 800), 0.45), (wide(rustle(rng, d, 800, 3400, 1.5), rng, 0.8), 0.4), (crickets(rng, d, 1.05, 4), 0.14), (scatter(rng, d, 0.3, basket, 0.3), 0.12), (scatter(rng, d, 0.45, knife, 0.3), 0.1)), 2.5)


@cue("silo", -35, **L)
def silo(rng, i):
    return turn(14.0, lambda d: lay(rng, d, (wide(lp(harmonics(73.42, [1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.2], d, 0.0007, rng), 560) * (0.8 + 0.2 * wander(d, 0.5, rng)), rng, 0.5), 0.45), (air(rng, d, 0.6), 0.36), (scatter(rng, d - 1, 0.12, lambda: reverb(clank(rng, 170, 1.0, 0.7, 0.6), "hall", 0.4), 0.3), 0.14), (scatter(rng, d - 1, 0.1, lambda: steam(rng, 0.9, 900, 3600), 0.4), 0.09)))


@cue("radar", -36, **L)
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
        turning = servo(rng, d, 92, 98) * (0.6 + 0.4 * np.sin(2 * np.pi * T(d) / 3.5))
        return lay(rng, d, (air(rng, d), 0.5), (wide(turning, rng, 0.4), 0.16), (scatter(rng, d, 0.57, lambda: far(wood(260, rng, 0.1, 0.4, 0.03), 0.2), 0.5), 0.05), (x[: n_of(d)], 0.12))

    return turn(14.0, make, 1.75)


@cue("pump", -35, **L)
def pump(rng, i):
    """An oil field: the horse nods, its gears tick, oil runs in the pipe."""

    def make(d):
        x = np.zeros((n_of(d) + 2 * SR, 2))
        for k in range(int(d / 2.0) + 1):
            for s, a, g, p in ((creak(rng, 0.8, 190, 0.7), 0.0, 0.5, -0.2), (lp(clank(rng, 210, 0.5, 0.22, 0.2), 1500), 0.8, 0.3, -0.2), (creak(rng, 0.7, 240, 1.3), 1.0, 0.34, 0.2), (bubbles(0.9, rng, 14, 160, 480), 1.0, 0.5, 0)):
                s = st(s, p) * g
                j = int((k * 2.0 + a) * SR)
                m = min(len(s), len(x) - j)
                if m > 0:
                    x[j : j + m] += s[:m]
        motor = lp(harmonics(92, [1, 0.7, 0.6, 0.4, 0.3, 0.2], d, 0.001, rng), 620) * (0.8 + 0.2 * np.sin(np.pi * T(d)))
        return lay(rng, d, (air(rng, d), 0.45), (x[: n_of(d)], 0.4), (wide(motor, rng, 0.4), 0.16), (lp(place("stream", d, 6), 900), 0.2))

    return turn(14.0, make, 2.0)


@cue("gas", -36, **L)
def gas(rng, i):
    """The flame at the top of its mast, valves below."""

    def make(d):
        flame = np.stack([bp(pink(d, rng), 160, 1100) * (0.45 + 0.55 * wander(d, 6, rng)) for _ in range(2)], 1)
        valve = lambda: steam(rng, rng.uniform(0.6, 1.3), 1600, 5200)
        return lay(rng, d, (flame, 0.45), (place("fireplace", d), 0.5), (air(rng, d), 0.3), (scatter(rng, d - 1, 0.25, valve, 0.3), 0.14), (scatter(rng, d, 0.12, lambda: far(clank(rng, 320, 0.4, 0.2, 0.3), 0.25), 0.4), 0.1))

    return turn(18.0, make, 2.5)


@cue("mine", -35, **L)
def mine(rng, i):
    """Gold: picks under the earth, a cart, water that drips."""
    pick = lambda: reverb(far(norm(metal(rng.uniform(820, 1150), rng, 0.3, 0.16, 0.45)), 0.25), "hall", 0.35)
    cart = lambda: far(place("train", 2.4) * np.hanning(n_of(2.4))[:, None], 0.4)
    drip = lambda: reverb(sine(rng.uniform(900, 1500) * (1 + 0.4 * T(0.05) / 0.05), 0.05) * np.hanning(n_of(0.05)), "hall", 0.6)
    return turn(18.0, lambda d: lay(rng, d, (wide(lp(air(rng, d, 1), 500), rng, 0.6), 0.34), (scatter(rng, d - 1, 1.0, pick, 0.2), 0.28), (scatter(rng, d - 1, 0.6, drip, 0.2), 0.08), (scatter(rng, d, 0.4, lambda: norm(crackle(0.4, rng, 90, 260, 1500)), 0.2), 0.12), (scatter(rng, d - 3, 0.08, cart, 0.6), 0.2)), 2.5)


@cue("quarry", -35, **L)
def quarry(rng, i):
    """Rare earths: a belt that runs, gravel that falls off its end."""

    def make(d):
        belt = lp(harmonics(110, [1, 0.5, 0.6, 0.3, 0.3], d, 0.001, rng), 700) * (0.7 + 0.3 * np.sin(2 * np.pi * 3 * T(d)))
        gravel = crackle(d, rng, 60, 500, 3200) * (0.3 + 0.7 * wander(d, 0.6, rng) ** 2)
        return lay(rng, d, (air(rng, d), 0.42), (wide(gravel, rng, 0.8), 0.3), (wide(belt, rng, 0.4), 0.16), (scatter(rng, d - 1, 0.18, lambda: far(clank(rng, 240, 0.5, 0.3, 0.5), 0.2), 0.4), 0.14))

    return turn(18.0, make, 2.5)


@cue("uranium", -37, **L)
def uranium(rng, i):
    """Everything is covered up: a fan, a lamp that hums, a counter that
    ticks now and then."""

    def make(d):
        tick = lambda: lp(click(0.006, 1200, 5200, rng), 5200)
        fan = bp(pink(d, rng), 200, 1400) * (0.8 + 0.2 * np.sin(2 * np.pi * 5 * T(d)))
        return lay(rng, d, (wide(fan, rng, 0.7), 0.5), (air(rng, d), 0.35), (wide(lp(harmonics(98, [1, 0.6, 0.5, 0.2], d, 0.0008, rng), 500), rng, 0.4), 0.14), (scatter(rng, d, 3.2, tick, 0.2, 0.3), 0.1))

    return turn(18.0, make, 2.5)


@cue("forest", -36, **L)
def forest(rng, i):
    """The lumber camp: a saw, an axe, and once a tree that comes down."""
    axe = lambda: reverb(far(wood(340, rng, 0.25, 0.6, 0.1), 0.25), "field", 0.3)
    saw = lambda: far(mix(2.6, *[(take("saw", pitch=0.94 + 0.03 * (k % 2)), 1.2 * k, 1 - 0.15 * k) for k in range(2)]), 0.3)
    fall = lambda: mix(2.4, (creak(rng, 1.1, 160, 0.7), 0, 0.6), (rustle(rng, 1.4, 500, 3800, 9), 0.9, 0.7), (thump(80, 0.5, rng, 0.6, 0.4), 1.75, 0.9))
    return turn(24.0, lambda d: lay(rng, d, (hp(place("birds", d, 14), 800), 0.45), (wide(rustle(rng, d, 900, 4200, 1.6), rng, 0.8), 0.3), (air(rng, d, 0.3), 0.2), (scatter(rng, d - 1, 0.4, axe, 0.4), 0.14), (scatter(rng, d - 3, 0.1, saw, 0.5), 0.14), (mix(d, (far(fall(), 0.3), 15, 1, 0.4)), 0.14)), 3.0)


@cue("woods", -37, **L)
def woods(rng, i):
    """A forest nobody works in: leaves, birds one behind the other, a
    woodpecker."""

    def peck():
        return reverb(far(mix(0.8, *[(wood(520, rng, 0.06, 0.3, 0.03), 0.045 * k, 0.5 + 0.5 * np.sin(np.pi * k / 13)) for k in range(14)]), 0.25), "field", 0.5)

    cuckoo = lambda: reverb(far(take("cuckoo", 0, 0.75), 0.4), "field", 0.7)
    black = lambda: reverb(far(take("blackbird", rng.choice([0, 3.9]), 3.4), 0.3), "field", 0.5)
    return turn(28.0, lambda d: lay(rng, d, (hp(place("birds", d, 30), 700), 0.5), (wide(rustle(rng, d, 800, 4200, 1.3), rng, 0.8), 0.42), (air(rng, d, 0.4), 0.2), (mix(d, (peck(), 4, 1, -0.4), (peck(), 18.5, 0.7, -0.4), (cuckoo(), 10, 0.6, 0.5), (cuckoo(), 11.3, 0.6, 0.5), (black(), 21, 0.8, 0.2)), 0.12)), 3.0)


@cue("falls", -34, **L)
def falls(rng, i):
    """A great waterfall: Niagara, Iguazú, Victoria, Salto Ángel."""

    def make(d):
        roar = np.stack([bp(pink(d, rng), 180, 2600) * (0.85 + 0.15 * wander(d, 2, rng)) for _ in range(2)], 1)
        return lay(rng, d, (roar, 0.8), (place("stream", d, 8), 0.35), (wide(rumble(rng, d, 170, None, 1), rng, 0.8), 0.3))

    return turn(16.0, make, 2.5)


@cue("river", -36, **L)
def river(rng, i):
    """Rapids, a mountain river."""
    return turn(24.0, lambda d: lay(rng, d, (place("stream", d, 2), 1.0), (hp(place("birds", d, 6), 900), 0.12)), 3.0)


@cue("volcano", -35, **L)
def volcano(rng, i):
    """It sleeps badly: a low breath, gas between the stones."""

    def make(d):
        g = 0.3 + 0.7 * wander(d, 0.35, rng) ** 2
        return lay(rng, d, (wide(bp(brown(d, rng), 70, 260) * g, rng, 0.8), 0.7), (air(rng, d), 0.4), (scatter(rng, d - 2, 0.3, lambda: steam(rng, rng.uniform(0.8, 1.8), 700, 3200), 0.3), 0.16), (wide(bubbles(d, rng, 5, 90, 300), rng, 0.8), 0.2))

    return turn(18.0, make, 3.0)


@cue("spring", -36, **L)
def spring(rng, i):
    """Hot water that boils out of the ground: Prismatic, Pamukkale."""
    return turn(18.0, lambda d: lay(rng, d, (wide(bubbles(d, rng, 34, 200, 900), rng, 0.9), 0.5), (place("stream", d, 20), 0.4), (scatter(rng, d - 2, 0.25, lambda: steam(rng, 1.6, 900, 4200), 0.3), 0.18), (air(rng, d), 0.24)), 2.5)


@cue("reef", -36, **L)
def reef(rng, i):
    """Under a coral reef: thousands of tiny snaps, and the swell above."""

    def make(d):
        snaps = crackle(d, rng, 46, 1800, 6200, None, (0.002, 0.007)) * (0.5 + 0.5 * wander(d, 0.7, rng))
        return lay(rng, d, (lp(place("waves", d, 5), 900), 0.8), (wide(snaps, rng, 0.9), 0.2), (wide(bubbles(d, rng, 6, 300, 1100), rng, 0.8), 0.14))

    return turn(18.0, make, 2.5)


@cue("village", -36, **L)
def village(rng, i):
    """Houses among the fields: a door, hens, someone calls, a bench saw."""
    door = lambda: mix(0.8, (creak(rng, 0.45, 260, 1.2), 0, 0.5), (wood(180, rng, 0.25, 0.3, 0.09), 0.45, 1))
    nail = lambda: far(mix(1.0, *[(hammer(rng, 620, 0.7), 0.31 * k, 1 - 0.1 * k) for k in range(3)]), 0.25)
    return turn(24.0, lambda d: lay(rng, d, (hp(place("birds", d, 34), 800), 0.4), (air(rng, d), 0.24), (hp(lp(place("coffee-shop", d, 9), 1900), 350), 0.16), (scatter(rng, d - 1, 0.1, door, 0.4), 0.12), (scatter(rng, d - 1, 0.09, nail, 0.4), 0.1), (mix(d, (far(take("hen"), 0.25), 4, 1, -0.4), (far(take("hen", pitch=1.07), 0.25), 13, 0.8, 0.4), (hound(rng), 19, 0.7, 0.5)), 0.12)), 3.0)


@cue("works", -33, **L)
def works(rng, i):
    """A building site: hammers that never fall together, a saw, planks."""

    def make(d):
        ham = lambda: mix(1.5, *[(hammer(rng, rng.uniform(560, 760), 0.8), 0.36 * k, rng.uniform(0.6, 1)) for k in range(4)])
        plank = lambda: mix(0.5, (wood(210, rng, 0.3, 0.3, 0.1), 0, 1), (wood(260, rng, 0.2, 0.3, 0.07), 0.12, 0.5))
        saw = lambda: far(take("saw", pitch=1.02), 0.15)
        return lay(rng, d, (scatter(rng, d - 1.5, 0.4, ham, 0.4), 0.36), (scatter(rng, d - 1, 0.3, saw, 0.6), 0.5), (scatter(rng, d, 0.4, plank, 0.3), 0.26), (air(rng, d), 0.12), (hp(place("birds", d, 12), 900), 0.12), (scatter(rng, d - 1, 0.12, lambda: creak(rng, 0.8, 200), 0.4), 0.1))

    return turn(18.0, make, 2.0)


@cue("post", -36, **L)
def post(rng, i):
    """A defence post: a flag, a sentry who walks up and down."""

    def make(d):
        walk = mix(d, *[(st(boot(rng, 0.8), -0.4 + 0.8 * abs(((a / 5.6) % 2) - 1)), a, 1) for a in np.arange(0.4, d - 0.3, 0.7) if (a % 5.6) < 4.6])
        return lay(rng, d, (air(rng, d), 0.6), (scatter(rng, d - 1, 0.5, lambda: lp(flag(rng, 0.9, 4), 2600), 0.3), 0.2), (walk, 0.16), (scatter(rng, d, 0.16, lambda: far(metal(700, rng, 0.2, 0.08, 0.4), 0.2), 0.3), 0.05))

    return turn(18.0, make, 2.0)


@cue("battery", -35, **L)
def battery(rng, i):
    """Guns that watch the sea: waves below, chains, a flag."""
    chain = lambda: mix(0.7, *[(lp(metal(rng.uniform(700, 1000), rng, 0.15, 0.07, 0.5), 4200), 0.06 * k, rng.uniform(0.4, 1)) for k in range(7)])
    return turn(22.0, lambda d: lay(rng, d, (place("waves", d, 20), 0.75), (air(rng, d), 0.4), (scatter(rng, d - 1, 0.35, lambda: lp(flag(rng, 0.9, 4), 2600), 0.3), 0.12), (scatter(rng, d - 1, 0.14, chain, 0.4), 0.1)), 3.0)


@cue("bridge", -35, **L)
def bridge(rng, i):
    """A bridge of boats: water between the hulls, planks, ropes."""
    plank = lambda: far(wood(rng.uniform(170, 240), rng, 0.3, 0.2, 0.1), 0.15)
    return turn(20.0, lambda d: lay(rng, d, (place("boat", d, 6), 0.7), (place("stream", d, 16), 0.35), (scatter(rng, d, 0.5, plank, 0.3), 0.16), (scatter(rng, d - 1, 0.25, lambda: creak(rng, 0.9, rng.uniform(130, 210)), 0.3), 0.14)), 3.0)


@cue("snow", -38, **L)
def snow(rng, i):
    """Snow has no sound: the air loses its echo, and tiny things touch."""

    def make(d):
        flake = lambda: glass(rng.choice([2093, 2349, 2637, 3136]), rng, 0.25, 0.16, 0.1)
        hush = np.stack([bp(pink(d, rng), 300, 1500) * (0.6 + 0.4 * wander(d, 0.3, rng)) for _ in range(2)], 1)
        return lay(rng, d, (hush, 0.7), (scatter(rng, d, 5, lambda: lp(click(0.012, 2500, 7000, rng), 6500), 0.1), 0.08), (reverb(scatter(rng, d - 1, 0.5, flake, 0.1), "hall", 0.6)[: n_of(d)], 0.05))

    return turn(18.0, make, 2.5)


@cue("aurora", -37, **L)
def aurora(rng, i):
    """Curtains of light: glass that breathes, in the key of the game."""

    def make(d):
        y = sum(st(sine(h, d, k) * wander(d, 0.35, rng) ** 2 * a, p) for k, (h, a, p) in enumerate(((587.33, 0.6, -0.5), (698.46, 0.4, 0.5), (880.0, 0.5, -0.2), (1174.66, 0.22, 0.4), (1318.51, 0.12, -0.6))))
        return lay(rng, d, (reverb(y, "hall", 0.9)[: n_of(d)], 0.5), (air(rng, d, 0.7), 0.4))

    return turn(18.0, make, 3.0)


@cue("locusts", -35, **L)
def locusts(rng, i):
    """The swarm, while it stays: a dry cloud of wings."""

    def make(d):
        wings = sum(st(bp(white(d, rng), 700 + 500 * k, 1900 + 900 * k) * (0.5 + 0.5 * np.sin(2 * np.pi * rng.uniform(21, 34) * T(d))) * (0.3 + 0.7 * wander(d, 0.8, rng)), (-0.6, 0, 0.6)[k]) for k in range(3))
        return lay(rng, d, (wings, 0.6), (crickets(rng, d, 1.4, 12), 0.25), (wide(crackle(d, rng, 50, 1500, 5200, None, (0.002, 0.008)), rng, 0.9), 0.3))

    return turn(16.0, make, 2.5)