"""War seen from above: no sharp cracks, weight. The big bombs follow the
drawn scenes second by second (render/gl/effects/recipes.ts): the hush, the
flash, the waves, the long fall. Rare and grand, never a jump scare."""

from dsp import *
from field import hearth, place as spot
from orch import *
from parts import *
from cues_orders import crowd_breath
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
    """The raid's last blow, after a silence. The dearest sound of the game.

    The light goes out at 1.5 s; the last spear takes 0.13 s of its own slowed
    time (a pace of 0.42) to come down, in silence."""
    d = 10.8
    blow = 1.5 + 0.13 / 0.42
    t = play(TIMPANI, [(blow, "D2", 3, 1.0)], 6)
    b = play(TROMBONE, [(blow, "D2", 3.4, 0.9), (blow, "Ab2", 3.4, 0.7)], 6, expr=[(0, 1), (blow + 0.1, 1), (5.1, 0)])
    return scene(d, (wide(hush(rng, 1.5, 1.0), rng, 0.7), 0, 0.4), (wide(blast(rng, 5.0, 1.0, 0.25, 42, 190, 1.0, 2.4), rng, 0.5), blow, 1.0),
                 *[(wide(wave(rng, 2.6, h), rng, 0.85), at, g) for at, h, g in ((1.7, 700, 0.3), (2.3, 560, 0.27), (3.0, 460, 0.22), (3.9, 360, 0.17))],
                 (wide(cloud(rng, 8.4, 170), rng, 0.6), 2.1, 0.5), (wide(embers(rng, 7.5, 40), rng, 0.9), 2.4, 0.12), (t, 0, 0.3), (b, 0, 0.17),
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


@cue("omen-emp", -29, F)
def omen_emp(rng, i):
    """A thin current that rises, no weight behind it."""
    d = 1.6
    f = ramp([(0, 330), (d, 740)], d, True)
    hum = harmonics(f, [1, 0.4, 0.3, 0.12], d) * (0.7 + 0.3 * np.sin(2 * np.pi * np.cumsum(ramp([(0, 9), (d, 26)], d)) / SR))
    air = sweep(pink(d, rng), ramp([(0, 400), (d, 1800)], d, True), 1.2, "bp")
    e = env([(0, 0), (d * 0.88, 1), (d, 0.5)], d, 0) ** 1.8
    return (norm(hum) * 0.4 + norm(air) * 0.5) * e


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
    return scene(3.4, (clank(rng, 170, 0.8, 0.5, 0.8), 0, 0.3), (wide(rocket(rng, 3.2, 0.5), rng, 0.45), 0.02, 1.0), wet=0.18)


@cue("hydrogen-launch", -16.5, F, **W)
def hydrogen_launch(rng, i):
    return scene(4.6, (clank(rng, 130, 1.0, 0.7, 1.0), 0, 0.36), (wide(rocket(rng, 4.3, 0.85), rng, 0.45), 0.03, 1.0), wet=0.22)


@cue("mirv-launch", -15.5, F, **W)
def mirv_launch(rng, i):
    b = play(TROMBONE, [(0.1, "D2", 3.2, 0.85), (0.1, "A2", 3.2, 0.8), (0.1, "Eb3", 3.2, 0.55)], 6, expr=[(0, 0.3), (1.3, 1), (3.5, 0)])
    t = play(TIMPANI, [(0.02 + 0.075 * k, "D2", 0.1, 0.35 + 0.035 * k) for k in range(11)] + [(0.85, "D2", 2, 1.0)], 6)
    return scene(6.0, (clank(rng, 105, 1.2, 0.9, 1.2), 0, 0.36), (wide(rocket(rng, 5.4, 1.0), rng, 0.5), 0.05, 1.0), (b, 0, 0.2), (t, 0, 0.26), wet=0.24)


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


# ------------------------------------------------------------ the EMP missile
# The smallest of all, and the most frequent: nothing here rumbles for long.


@cue("emp-launch", -26, F, variants=2, mono=True)
def emp_launch(rng, i):
    """A spring lets go, a thin breath climbs away."""
    d = 0.95
    p = 1 + 0.07 * i
    air = sweep(pink(d, rng), ramp([(0, 500), (0.35, 1900 * p), (d, 900)], d, True), 1.2, "bp") * env([(0, 0), (0.05, 1), (d, 0)], d, 2.6)
    return bal(d, (click(0.02, 500, 2400, rng), 0, 0.5), (thump(170 * p, 0.12, rng), 0.004, 0.45), (norm(air), 0.02, 0.7))


@cue("emp-hit", -21.5, F, variants=2)
def emp_hit(rng, i):
    """Still a missile: a short dull blow in the ground, the earth it throws
    up and that falls back. No fire. Then the spark, and the current that runs
    over everything and lets go."""
    d = 2.1
    p = 1 + 0.05 * i
    blow = lp(blast(rng, 0.9, 0.14, 0.35, 78 * p, 300, 0.4), 1500)
    dust = bp(pink(1.5, rng), 260, 1500) * env([(0, 0), (0.05, 1), (1.5, 0)], 1.5, 3)
    earth = crackle(1.4, rng, 46, 260, 1700, ([0, 0.18, 0.5, 1.4], [0.1, 1, 0.7, 0.02]), (0.01, 0.04))
    f = ramp([(0, 220), (0.12, 164), (1.4, 104)], 1.4, True)
    hum = harmonics(f, [1, 0.7, 0.55, 0.3, 0.24, 0.12, 0.1], 1.4) * (0.72 + 0.28 * np.sin(2 * np.pi * 27 * T(1.4))) * env([(0, 0), (0.02, 1), (0.5, 0.5), (1.4, 0)], 1.4, 2)
    arc = crackle(0.9, rng, 120, 900, 4200, ([0, 0.25, 0.9], [1, 0.45, 0.02]), (0.003, 0.014))
    x = bal(d, (blow, 0, 1.0), (wide(norm(dust), rng, 0.7), 0.02, 0.42), (wide(norm(earth), rng, 0.9), 0.1, 0.4), (lp(norm(hum), 1500), EMP_SPARK, 0.46), (norm(arc), EMP_SPARK, 0.3), (glass(1244.5 * p, rng, 0.8, 0.4, 0.2), EMP_SPARK, 0.12))
    return reverb(x, "field", 0.15)


@cue("emp-stopped", -21.5, F, variants=2)
def emp_stopped(rng, i):
    """Caught in the air: a small dry bang, and its charge spills out for
    nothing."""
    d = 1.3
    p = 1 + 0.06 * i
    arc = crackle(0.75, rng, 130, 900, 4200, ([0, 0.2, 0.75], [1, 0.4, 0.02]), (0.003, 0.014))
    f = ramp([(0, 330 * p), (0.6, 140)], 0.6, True)
    hum = harmonics(f, [1, 0.7, 0.5, 0.3, 0.2], 0.6) * (0.7 + 0.3 * np.sin(2 * np.pi * 31 * T(0.6))) * perc(0.6, 0.01, 0.55)
    x = bal(d, (blast(rng, 0.8, 0.08, 0.35, 104 * p, 420, 0.5), 0, 1.0), (norm(arc), 0.06, 0.34), (lp(norm(hum), 1500), 0.05, 0.4), (glass(1244.5 * p, rng, 0.7, 0.35, 0.2), 0.06, 0.1))
    return reverb(wide(x, rng, 0.5), "field", 0.16)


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
    y = bal(2.0, (norm(bubbles(0.8, rng, 80, 170, 700)), 0, 0.5), (splash(rng, 1.4, 0.6), 0.02, 0.7), (splash(rng, 1.4, 0.5), 0.25, 0.5), (steam(rng, 0.8, 900, 3400), 0.4, 0.14))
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
    """A fighter: hit at once, its pilot out, down at 1.4 s."""
    d, down = 3.2, 1.4
    f = ramp([(0, 118), (down, 62)], down, True)
    dying = propeller(rng, down, speed=f) * env([(0, 1), (down, 0.25)], down, 0.6)
    air = whoosh(rng, down, 900, 360, 0.4)
    y = bal(d, (blast(rng, 0.7, 0.1, 0.3, 96, 380, 0.7), 0, 0.7), (dying, 0.05, 0.35), (air, 0.05, 0.25), (pop(rng), 0.35, 0.2), (blast(rng, 1.7, 0.28, 0.2, 62 + 5 * i, 240, 1.0), down, 1.0))
    return reverb(wide(y, rng, 0.45), "field", 0.16)


def canopy(rng, size=1.0):
    """Silk that runs out, then takes the air: soft, no crack."""
    k = 0.42 * size
    run = bp(pink(0.2, rng), 1300, 4200) * env([(0, 0), (0.15, 1), (0.2, 0)], 0.2, 1.5)
    fill = sweep(pink(k, rng), ramp([(0, 900 / size), (k, 240)], k, True), 1.0) * env([(0, 0), (0.05, 1), (k, 0)], k, 2.4)
    return mix(k + 0.2, (norm(run), 0, 0.16), (norm(fill), 0.15, 0.9), (flag(rng, 0.24, 2), 0.24, 0.16))


@cue("paradrop", -22, F)
def paradrop(rng, i):
    """The plane goes over, seven canopies fill one after the other, boots."""
    fills = [(canopy(rng, rng.uniform(0.9, 1.2)), 0.16 + 0.16 * k + rng.uniform(0, 0.05), rng.uniform(0.3, 0.5), rng.uniform(-0.8, 0.8)) for k in range(7)]
    y = bal(3.0, (far(jet(rng, 2.0, 0.25, 520), 0.4), 0, 0.5), *fills, (lp(spot("wind", 2.6, 33), 1600) * np.hanning(n_of(2.6))[:, None], 0.3, 0.2), (step(rng, 10), 1.8, 0.36), (step(rng, 8), 2.04, 0.28))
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


# ------------------------------------------------- the great losses, at sea
# Second by second with the pictures (effects/carrierLoss.ts, movements.ts).


def at_(x, *layers):
    return [(x, t, g, p) for t, g, p in layers]


def moan(rng, dur, hz):
    """A hull that gives, slowly: iron under more weight than it was made for."""
    x = norm(creak(rng, dur, hz, 0.62)) + 0.6 * norm(metal(hz * 1.17, rng, dur, dur, 0.4)) * env([(0, 0), (dur * 0.3, 1), (dur, 0)], dur)
    return norm(lp(x, 950)) * env([(0, 0), (dur * 0.25, 1), (dur, 0)], dur, 1.6)


def column(rng, dur, size):
    """Water thrown up, then all of it falling back."""
    up = splash(rng, dur, size)
    fall = sweep(white(dur, rng), ramp([(0, 500), (dur * 0.45, 1500), (dur, 500)], dur, True), 0.6) * env([(0, 0), (dur * 0.42, 1), (dur, 0)], dur, 2)
    return norm(up) * 0.8 + norm(fall) * 0.45


@cue("carrier-lost", -13.5, F, kbps=128, **W)
def carrier_lost(rng, i):
    """The greatest loss there is at sea, in five acts: fire along the deck,
    the magazines, the hull that snaps, two halves burning, the sea closed.
    Then the boilers, far down."""
    life, blows, slams = 14.0, 0.115 * 14, 0.205 * 14
    d = 19.6
    deck = [(wide(blast(rng, 0.9, 0.1 + 0.05 * (k / 8), 0.35, 88 - 3 * k, 330, 0.8), rng, 0.4), np.sqrt(k / 9) * blows * 0.94, 0.3 + 0.035 * k, (-1) ** k * (0.55 - 0.05 * k)) for k in range(9)]
    planes = [(splash(rng, 0.9, 0.5), blows + 1.75 + 0.19 * k, 0.12, p) for k, p in enumerate((-0.7, 0.5, -0.2, 0.8, 0.1))]
    afloat = life * 0.9 - slams
    burn = [(wide(blast(rng, 1.3, 0.2 - 0.008 * k, 0.25, 70 + 2 * k, 270, 1.0), rng, 0.4), slams + 0.5 + (k + 0.35) / 9 * afloat * 0.8, 0.3 - 0.02 * k, (-1) ** k * 0.45) for k in range(9)]
    b = bubbles(10.5, rng, 60, 110, 560) * env([(0, 0), (6.5, 0.7), (9.6, 1), (10.5, 0)], 10.5)
    under = life * 0.9
    sea = sweep(pink(5.2, rng), ramp([(0, 250), (2.2, 1200), (5.2, 160)], 5.2, True), 0.8) * env([(0, 0), (2.2, 1), (5.2, 0)], 5.2, 2)
    last = life * 1.13
    boilers = lp(blast(rng, 3.2, 0.6, 0.0, 46, 170, 0.1), 700)
    song = play(CELLO, [(3.4, "D3", 2.6, 0.6), (6.0, "C3", 2.0, 0.55), (8.0, "A2", 4.6, 0.6)], d - 1, expr=[(0, 0.2), (4.4, 0.8), (9.0, 0.9), (12.6, 0.05)])
    choir = lament(d - 1, ("D3", "A3", "F3"), 4.2, [(0, 0), (4.4, 0.05), (8.5, 0.85), (13.0, 0)])
    bell = norm(brass(466.16, rng, 4.0, 3.4, 0.25))
    return scene(d, *deck, (hush(rng, 0.5, 0.5), blows - 0.42, 0.18),
                 (wide(blast(rng, 4.6, 0.95, 0.25, 46, 200, 1.0, 2.0), rng, 0.5), blows, 1.0), (wide(column(rng, 4.6, 1.0), rng, 0.7), blows + 0.05, 0.4),
                 (wide(wave(rng, 2.2, 560), rng, 0.8), blows + 0.05, 0.22), (wide(wave(rng, 2.6, 420), rng, 0.8), blows + 0.25, 0.16), *planes,
                 (thump(74, 1.0, rng, 0.6, 0.8, 0.8), slams, 0.55), (wide(splash(rng, 2.0, 1.0), rng, 0.6), slams + 0.05, 0.4), (lp(metal(88, rng, 3.4, 2.8, 0.5), 1300), slams, 0.3),
                 (wide(moan(rng, 3.6, 78), rng, 0.4), slams + 0.3, 0.3), (moan(rng, 3.0, 96), slams + 3.6, 0.2, -0.4), (moan(rng, 3.4, 70), slams + 6.0, 0.22, 0.4),
                 *burn, (wide(cloud(rng, 11.0, 160), rng, 0.6), blows + 0.3, 0.24), (wide(embers(rng, 9.0, 30), rng, 0.9), slams, 0.09),
                 (wide(norm(b), rng, 0.6), slams, 0.17), (wide(norm(sea), rng, 0.8), under - 2.0, 0.24), (bell, under + 0.5, 0.05),
                 (st(boilers), last, 0.42), (wide(lp(splash(rng, 2.6, 0.9), 1500), rng, 0.6), last + 0.12, 0.16), (song, 0, 0.13), (choir, 0, 0.12), wet=0.22)


@cue("warship-lost", -17, F, variants=2, **W)
def warship_lost(rng, i):
    """A warship: seven seconds, four more blows, and the whirl."""
    life = 7.0
    d = 8.6
    more = [(wide(blast(rng, 1.2, 0.18, 0.25, 74 - 4 * k, 280, 0.9), rng, 0.4), (0.1 + ((k + 0.3) / 4) * 0.42) * life, 0.34 - 0.05 * k, (-1) ** (k + i) * 0.4) for k in range(4)]
    b = bubbles(5.8, rng, 62, 120, 560) * env([(0, 0), (3.6, 1), (5.8, 0)], 5.8)
    return scene(d, (wide(blast(rng, 3.0, 0.5 + 0.04 * i, 0.3, 56 - 3 * i, 225, 0.9), rng, 0.5), 0, 1.0), (wide(column(rng, 2.4, 0.8), rng, 0.6), 0.08, 0.36), *more,
                 (lp(metal(118 - 8 * i, rng, 2.4, 2.0, 0.5), 1500), 0.55, 0.22), (wide(moan(rng, 3.2, 92 - 6 * i), rng, 0.4), 0.7, 0.32), (moan(rng, 2.6, 112), 3.4, 0.17, 0.3),
                 (wide(embers(rng, 4.0), rng, 0.9), 0.6, 0.08), (wide(norm(b), rng, 0.6), 1.4, 0.22), (wide(norm(sweep(pink(3.4, rng), ramp([(0, 260), (1.4, 1000), (3.4, 170)], 3.4, True), 0.8)) * env([(0, 0), (1.4, 1), (3.4, 0)], 3.4, 2), rng, 0.8), life * 0.6, 0.2), wet=0.18)


@cue("sub-lost", -18.5, F, **W)
def sub_lost(rng, i):
    """A submarine: most of it happens under water. One dull blow, the hull
    that folds, and all of its air at once."""
    life = 5.0
    dull = lp(blast(rng, 2.6, 0.5, 0.0, 54, 190, 0.2), 620)
    folds = [(lp(norm(metal(hz, rng, 0.9, 0.6, 0.5)), 1100), t, g, p) for hz, t, g, p in ((150, 0.75, 0.3, -0.3), (118, 1.15, 0.34, 0.25), (92, 1.75, 0.38, 0.0))]
    air = bubbles(3.6, rng, 130, 120, 760) * env([(0, 0), (0.7, 1), (3.6, 0)], 3.6, 1.6)
    return scene(6.4, (dull, 0, 0.95), (wide(column(rng, 2.0, 0.7), rng, 0.6), 0.1, 0.42), *folds, (wide(moan(rng, 2.2, 104), rng, 0.4), 0.8, 0.26), (wide(norm(air), rng, 0.7), 1.0, 0.5),
                 (wide(norm(sweep(pink(2.6, rng), ramp([(0, 240), (1.0, 900), (2.6, 160)], 2.6, True), 0.8)) * env([(0, 0), (1.0, 1), (2.6, 0)], 2.6, 2), rng, 0.8), life * 0.6, 0.2), wet=0.24)


# -------------------------------------------------------- crews and canopies


def pop(rng, size=1.0):
    """A canopy fills: cloth, and the air it takes."""
    c = lp(white(0.22, rng), 1100 / size) * perc(0.22, 0.014, 0.16 * size)
    snap = bp(white(0.05, rng), 700, 2400) * perc(0.05, 0.003, 0.04)
    return mix(0.24, (norm(c), 0, 0.9), (norm(snap), 0.004, 0.22))


def crew(rng, times):
    """Those who got out: a few canopies, one after the other."""
    return [(pop(rng), t, 0.3, p) for t, p in zip(times, (-0.35, 0.3, 0.0))]


@cue("bomber-falls", -18.5, F, variants=2)
def bomber_falls(rng, i):
    """A big plane: hit, three men out, and two seconds to the ground."""
    down = 2.0
    f = ramp([(0, 82), (down, 41)], down, True)
    a = propeller(rng, down, speed=f) * env([(0, 1), (down, 0.3)], down, 0.6)
    c = propeller(rng, down, speed=f * 0.83) * env([(0, 0.8), (1.2, 0.25), (down, 0)], down, 0.6)
    air = whoosh(rng, down, 800, 300, 0.45)
    y = bal(4.4, (blast(rng, 0.9, 0.16, 0.3, 84, 340, 0.8), 0, 0.75), (a, 0.05, 0.34), (c, 0.05, 0.2, 0.3), (air, 0.05, 0.24), *crew(rng, (0.35, 0.75, 1.15)),
            (blast(rng, 2.2, 0.42, 0.2, 54 + 4 * i, 215, 1.0), down, 1.0), (wide(embers(rng, 2.0, 30), rng, 0.9), down + 0.25, 0.12))
    return reverb(wide(y, rng, 0.45) if y.ndim == 1 else y, "field", 0.16)


@cue("landing", -19.5, F, variants=2)
def landing(rng, i):
    """An assault from the sea: the hull runs aground, the ramp falls, and
    three waves come out under fire."""
    d = 6.2
    s = lp(rms1(white(0.7, rng)), 1100) * env([(0, 0), (0.2, 1), (0.7, 0)], 0.7)
    waves = []
    for w, t in enumerate((0.5, 1.4, 2.3)):
        g = 0.62 - 0.12 * w
        pan = (-0.35, 0.35, 0.0)[w] * (1 if i == 0 else -1)
        waves += [(step(rng, 14, 0.09), t + 0.17 * k, g * (1 - 0.13 * k)) for k in range(5)]
        waves += [(splash(rng, 0.6, 0.25), t + 0.05, 0.22 - 0.05 * w, pan), (st(crowd_breath(rng, 0.55)), t + 0.02, 0.1)]
    shells = [(blast(rng, 0.9, 0.14, 0.25, 84 + 5 * k, 320, 1.0), 0.55 + 0.5 * k + rng.uniform(0, 0.2), 0.42 - 0.04 * k, rng.uniform(-0.7, 0.7)) for k in range(6)]
    fire = [(shot(rng, 0.05), 0.35 + 3.4 * (k / 22) + rng.uniform(0, 0.12), rng.uniform(0.1, 0.26), rng.uniform(-0.7, 0.7)) for k in range(22)]
    y = bal(d, (splash(rng, 1.2, 0.6), 0, 0.6), (norm(s), 0.05, 0.45), (clank(rng, 190 - 14 * i, 0.6, 0.3, 0.7), 0.42, 0.62), *waves, *shells, *fire, (lapping(rng, 5.0, 1.4), 0.2, 0.14))
    return reverb(y, "field", 0.14)


@cue("airdrop", -19, F, kbps=128)
def airdrop(rng, i):
    """An assault from the sky: the plane goes over for four seconds, a whole
    field of canopies opens behind it, then they are down, and they fire."""
    d = 8.6
    far_ = lambda x: far(x, 0.2)
    over = 4.6
    sp = ramp([(0, 50), (1.0, 57), (over, 44)], over, True)
    p = propeller(rng, over, speed=sp) * env([(0, 0), (0.7, 1), (over, 0)], over, 1.6)
    pan = np.interp(T(over), [0, over], [-0.55, 0.75])
    a = (pan + 1) * np.pi / 4
    plane = np.stack([p * np.cos(a), p * np.sin(a)], 1)
    x = np.zeros((n_of(3.4), 2))
    down = np.zeros((n_of(5.0), 2))
    for k in range(30):
        t = 0.2 + 2.2 * (k + rng.random()) / 30
        s = st(canopy(rng, rng.uniform(0.8, 1.2)), np.clip(-0.6 + 1.2 * k / 30 + rng.uniform(-0.25, 0.25), -0.9, 0.9)) * rng.uniform(0.35, 1)
        j = int(t * SR)
        x[j : j + len(s)] += s
        # Boots down three quarters of the way through its fall, 3 to 4 s.
        b = st(boot(rng, 0.8), rng.uniform(-0.8, 0.8)) * rng.uniform(0.5, 1)
        j = int((t + rng.uniform(2.9, 3.9) - 2.8) * SR)
        m = min(len(b), len(down) - j)
        down[j : j + m] += b[:m]
    fire = [(far(shot(rng, 0.06), 0.4), rng.uniform(5.0, 8.0), rng.uniform(0.08, 0.22), rng.uniform(-0.8, 0.8)) for _ in range(12)]
    smoke = bp(white(4.2, rng), 900, 3200) * env([(0, 0), (0.3, 1), (4.2, 0)], 4.2, 1.5)
    y = bal(d, (plane, 0, 0.62), (far_(st(jet(rng, 4.4, 0.35, 460))), 0, 0.3), (x, 0, 0.85), (st(rustle(rng, 4.0, 420, 2200, 6)), 0.6, 0.12), (down, 2.8, 0.5), (wide(smoke, rng, 0.8), 0.2, 0.05), *fire)
    return reverb(y, "field", 0.13)


# ------------------------------------------------------- two more fronts


@cue("front-breakthrough", -27, F, **L)
def front_breakthrough(rng, i):
    """The line gives way: hundreds of boots at a run, engines, few shots."""

    def make(d):
        run = np.zeros((n_of(d) + SR, 2))
        for k in range(int(d / 0.2)):
            s = step(rng, 9, 0.07)
            j = int((k * 0.2 + rng.uniform(0, 0.04)) * SR)
            run[j : j + len(s)] += s * rng.uniform(0.4, 1)
        tr = propeller(rng, d, speed=33 + 9 * wander(d, 0.5, rng)) * (0.4 + 0.6 * wander(d, 0.45, rng))
        return front(rng, d, (run, 1.0), (wide(tr, rng, 0.7), 0.4), (volley(rng, d, 3.4, 0.05, 1400), 0.5), (volley(rng, d, 0.5, 0.75, 620), 0.5),
                     (wide(whoosh(rng, d, 300, 900, 0.5) * 0 + bp(pink(d, rng), 260, 1500) * wander(d, 0.8, rng), rng, 0.8), 0.2))

    return bed(rng, 11.0, 1.5, make)


@cue("front-siege", -26.5, F, **L)
def front_siege(rng, i):
    """Guns against walls: few, heavy, slow, and stones that fall."""

    def make(d):
        x = np.zeros((n_of(d) + 4 * SR, 2))
        t = 0.3
        while t < d:
            pan = rng.uniform(-0.7, 0.7)
            gun = st(lp(shot(rng, 0.9), 520), pan)
            hit = st(norm(lp(blast(rng, 1.5, 0.24, 0.1, 72, 260, 0), 1500)), pan * 0.5) * 0.85
            stones = st(norm(lp(crackle(1.2, rng, 60, 240, 1900, ([0, 0.05, 1.2], [0, 1, 0]), (0.01, 0.05)), 2400)), pan * 0.5) * 0.3
            g = rng.uniform(0.55, 1)
            for s, at in ((gun, t), (hit, t + 0.62), (stones, t + 0.72)):
                j = int(at * SR)
                x[j : j + len(s)] += s * g
            t += rng.uniform(1.1, 2.1)
        bursts = np.zeros((n_of(d) + SR, 2))
        for _ in range(int(d / 1.9)):
            t0, pan = rng.random() * d, rng.uniform(-0.6, 0.6)
            for k in range(6):
                s = st(shot(rng, 0.04), pan) * rng.uniform(0.5, 0.9)
                j = int((t0 + 0.095 * k) * SR)
                bursts[j : j + len(s)] += s
        return front(rng, d, (reverb(x, "field", 0.25), 1.1), (reverb(bursts, "field", 0.35), 0.5), (volley(rng, d, 2.2, 0.05, 1300), 0.3), (wide(rumble(rng, d, 150, None, 1.5), rng, 0.6), 0.28))

    return bed(rng, 14.0, 1.5, make)


@cue("burning", -31, F, **L)
def burning(rng, i):
    """The ground after a bomb: it glows for half a minute."""

    def make(d):
        low = sweep(pink(d, rng), 260 + 420 * wander(d, 1.6, rng), 0.7)
        return front(rng, d, (hearth(d, 3), 0.6), (wide(norm(low), rng, 0.8), 0.7), (lp(spot("wind", d, 25), 900), 0.25))

    return bed(rng, 12.0, 1.5, make)


# ------------------------------------------------- small arms of the picture


@cue("bomb-stick", -19.5, F, variants=2, **W)
def bomb_stick(rng, i):
    """A bomber lets go of seven bombs: a third of a second to the ground,
    then one after the other along its way."""
    fall = [(whoosh(rng, 0.36, 1500, 420, 0.3), 0.09 * k, 0.07, -0.6 + 0.2 * k) for k in range(7)]
    side = 1 if i == 0 else -1
    hits = [(blast(rng, 1.1, 0.16 + 0.02 * (k % 3), 0.3, 70 + 3 * ((k * 5) % 7), 270, 0.9), 0.35 + 0.09 * k, 0.55 + 0.06 * k, side * (-0.6 + 0.2 * k)) for k in range(7)]
    return scene(2.6, *fall, *hits, (wide(embers(rng, 1.8, 30), rng, 0.9), 0.7, 0.08), wet=0.16)


@cue("shell-hit", -25, F, variants=3)
def shell_hit(rng, i):
    """A shell comes down by a ship: a knock, and three plumes of water."""
    plumes = [(splash(rng, 0.8, 0.35), 0.09 * k, 0.4 - 0.08 * k, p) for k, p in enumerate(((-0.4, 0.4, 0), (0.4, 0, -0.4), (0, -0.4, 0.4))[i])]
    y = bal(1.3, (blast(rng, 0.6, 0.08, 0.3, [92, 84, 100][i], 340, 0.7), 0, 0.9), *plumes)
    return reverb(y, "field", 0.15)


@cue("gun-burst", -27, F, variants=3)
def gun_burst(rng, i):
    """Two fighters: a short burst, far up, dull."""
    gap = [0.062, 0.056, 0.068][i]
    y = bal(0.8, *[(shot(rng, 0.03), gap * k + rng.uniform(0, 0.006), 0.7 - 0.04 * k) for k in range([6, 8, 5][i])])
    return reverb(wide(far(st(y).mean(1), 0.2), rng, 0.3), "field", 0.3)


@cue("catapult", -22.5, F, variants=2)
def catapult(rng, i):
    """Off the deck: the piston, 0.28 s of steam, and the jet let go."""
    t = 0.28
    run = sweep(white(t, rng), ramp([(0, 500), (t, 2600)], t, True), 1.2, "bp") * env([(0, 0.2), (t * 0.9, 1), (t, 0)], t, 0)
    y = bal(2.2, (clank(rng, 240 + 20 * i, 0.4, 0.15, 0.6), 0, 0.4), (norm(run), 0, 0.4), (clank(rng, 330, 0.4, 0.16, 0.5), t - 0.01, 0.5), (steam(rng, 1.1, 900, 3400), t, 0.14), (jet(rng, 1.9, 0.16, 980 - 90 * i), t - 0.1, 0.8))
    return reverb(y, "field", 0.12)
