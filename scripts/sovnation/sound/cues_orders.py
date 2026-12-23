"""Orders: what answers the player's hand on the map, straight away. Small,
dry, close: they are heard hundreds of times a game."""

from dsp import *
from orch import *
from parts import *
from registry import cue

F = "order"


def drum(rng, hz=120, snare=0.5, dur=0.4):
    """A field drum: skin, and a little of the wires under it."""
    skin = modal([hz, hz * 1.59, hz * 2.14, hz * 2.65], [0.26, 0.14, 0.1, 0.07], [1, 0.5, 0.35, 0.2], dur, rng)
    wires = bp(white(dur, rng), 1200, 4600) * perc(dur, 0.002, 0.13)
    return mix(dur, (norm(skin), 0, 0.8), (norm(wires), 0.001, 0.16 * snare), (click(0.012, 400, 2600, rng), 0, 0.25))


@cue("attack", -23, F, variants=3)
def attack(rng, i):
    """Two strokes of the drum: the army sets off."""
    p = [1, 1.03, 0.97][i]
    x = bal(0.75, (drum(rng, 150 * p, 0.8), 0, 0.5, -0.1), (drum(rng, 112 * p, 0.6), 0.115, 0.85), (step(rng, 9), 0.13, 0.4), (step(rng, 9), 0.36, 0.2))
    return reverb(x, "study", 0.16)


@cue("expand", -27, F, variants=3)
def expand(rng, i):
    """Into land nobody defends: only boots and grass."""
    x = bal(0.6, (drum(rng, 118, 0.1, 0.3), 0, 0.4), (step(rng, 6), 0.02, 0.5), (rustle(rng, 0.3, 1200, 4600, 14), 0.03, 0.06), (step(rng, 6), 0.24, 0.3))
    return reverb(x, "study", 0.12)


@cue("boat", -24, F)
def boat(rng, i):
    x = bal(1.5, (wood(230, rng, 0.25, 0.25, 0.12), 0, 0.45), (splash(rng, 1.0, 0.35), 0.06, 0.5), (creak(rng, 0.35, 210), 0.2, 0.12, -0.3), (ship_horn(rng, 220, 0.4), 0.42, 0.13, 0.2), (lapping(rng, 1.2, 1.6), 0.25, 0.3))
    return reverb(wide(x, rng, 0.35), "study", 0.14)


@cue("plane", -24, F)
def plane(rng, i):
    sp = ramp([(0, 30), (0.5, 58), (1.5, 64)], 1.5)
    p = propeller(rng, 1.5, speed=sp) * env([(0, 0), (0.4, 1), (1.5, 0)], 1.5, 1)
    x = bal(1.7, (clank(rng, 520, 0.25, 0.1, 0.2), 0, 0.2), (p, 0.05, 0.45), (st(far(jet(rng, 1.6, 0.4, 700, 0.5), 0.3)), 0.05, 0.3))
    return reverb(wide(x, rng, 0.35) if x.ndim == 1 else x, "study", 0.12)


@cue("ships", -25, F)
def ships(rng, i):
    """The bosun's bell: the fleet has its heading."""
    b = norm(brass(1046.5, rng, 0.8, 0.6, 0.35))
    x = bal(0.95, (b, 0, 0.4), (b, 0.13, 0.32), (lapping(rng, 0.8, 1.8), 0.05, 0.16), (wood(260, rng, 0.2, 0.2, 0.08), 0, 0.3))
    return reverb(wide(x, rng, 0.25), "study", 0.16)


@cue("rally", -23, F)
def rally(rng, i):
    """H: every man back to his border. A horn that calls home, the colours,
    boots that spread."""
    call = play(HORN, [(0.0, "A4", 0.2, 0.6), (0.2, "D4", 0.85, 0.7)], 1.7, expr=[(0, 0.7), (0.5, 0.8), (1.2, 0.05)])
    x = bal(1.9, (lp(st(call), 1700, 1), 0, 0.5), (drum(rng, 108, 0.6), 0.2, 0.5), (flag(rng, 0.6, 3), 0.42, 0.18, 0.3), *[(st(step(rng, 9)), 0.62 + 0.24 * k, 0.32 - 0.07 * k) for k in range(4)])
    return reverb(x, "study", 0.2)


@cue("halt", -23, F)
def halt(rng, i):
    """Troops where they were sent: two steps, then the rest."""
    x = bal(0.8, (step(rng, 14, 0.02), 0, 0.6), (step(rng, 18, 0.014), 0.2, 0.9), (drum(rng, 104, 0.2, 0.3), 0.2, 0.35), (rustle(rng, 0.3, 700, 2600, 12), 0.27, 0.06))
    return reverb(x, "study", 0.14)


def march(rng, boots):
    """Eight steps that loop: left and right are not the same foot."""
    x = np.zeros((n_of(4.0), 2))
    pace = 0.5
    for k in range(8):
        s = step(rng, boots, 0.03 + 0.0012 * boots) * (1 if k % 2 == 0 else 0.86)
        j = int(k * pace * SR)
        idx = (j + np.arange(len(s))) % len(x)
        np.add.at(x, idx, s)
        if boots > 10:
            g = st(norm(bp(white(0.09, rng), 2400, 5200)) * perc(0.09, 0.02, 0.08), rng.uniform(-0.6, 0.6)) * 0.035
            idx = (j + n_of(0.06) + np.arange(len(g))) % len(x)
            np.add.at(x, idx, g)
    w = signal.fftconvolve(np.concatenate([x, x]), room("study"), axes=0)[len(x) : 2 * len(x)]
    return x + 0.14 * w


@cue("march-few", -28, F, loop=0.0)
def march_few(rng, i):
    return march(rng, 4)


@cue("march-many", -23, F, loop=0.0)
def march_many(rng, i):
    return march(rng, 34)


@cue("retreat", -25, F)
def retreat(rng, i):
    x = bal(0.8, (drum(rng, 112, 0.4, 0.35), 0, 0.6), (drum(rng, 88, 0.2, 0.4), 0.16, 0.7), (step(rng, 8), 0.24, 0.3), (step(rng, 6), 0.42, 0.18))
    return reverb(x, "study", 0.16)


@cue("spawn", -21, F)
def spawn(rng, i):
    """The flag planted: this is home."""
    x = bal(1.7, (thump(92, 0.26, rng, 0.6, 0.2), 0, 0.9), (wood(240, rng, 0.25, 0.4, 0.12), 0, 0.5), (norm(crackle(0.2, rng, 120, 400, 2000)), 0.01, 0.14), (flag(rng, 0.95, 5), 0.12, 0.3))
    h = play(HARP, [(0.1, "D4", 1.4, 0.6), (0.19, "A4", 1.4, 0.55), (0.28, "D5", 1.4, 0.5)], 1.9)
    return reverb(bal(2.0, (st(x), 0, 0.8), (h, 0, 0.5)), "hall", 0.14)


@cue("target", -24, F)
def target(rng, i):
    """A country marked for our allies: a pin pushed into the map."""
    x = bal(0.8, (wood(820, rng, 0.12, 0.6, 0.04), 0, 0.4), (thump(140, 0.1, rng), 0.0, 0.5), (norm(glass(1174.66, rng, 0.7, 0.5, 0.25)), 0.03, 0.22), (norm(glass(1174.66, rng, 0.6, 0.45, 0.25)), 0.17, 0.16))
    return reverb(wide(x, rng, 0.2), "study", 0.14)


@cue("aim", -28, F, mono=True, window=0.05)
def aim(rng, i):
    """A bomb or a building in hand, about to be placed."""
    return mix(0.2, (wood(480, rng, 0.12, 0.3, 0.05), 0, 0.5), (whoosh(rng, 0.14, 500, 1500, 0.3), 0.01, 0.08))


# ------------------------------------- the Operations board, order by order
# The same seal and the same low drum for all of them, then a second of the
# arm that sets off: the ear knows what was signed without reading it.


def signed(rng):
    from cues_ui import stamp

    t = play(TIMPANI, [(0.18, "D2", 1.0, 0.6)], 1.6)
    return bal(1.6, (st(stamp(rng)), 0, 0.5), (t, 0, 0.5))


def sonar(rng, hz=783.99, dur=1.3):
    """One ping, and the sea that keeps it."""
    x = sine(hz, dur) * perc(dur, 0.006, dur * 0.8) + 0.2 * sine(hz * 2.01, dur) * perc(dur, 0.006, 0.3)
    return reverb(st(x), "hall", 0.4)


def hatch(rng, hz=150):
    """A tube opens under water: iron, then air."""
    return mix(0.9, (lp(clank(rng, hz, 0.6, 0.3, 0.8), 900), 0, 0.8), (norm(bubbles(0.7, rng, 80, 170, 640)) * env([(0, 0.4), (0.1, 1), (0.7, 0)], 0.7), 0.1, 0.35))


@cue("op-salvo", -21, F)
def op_salvo(rng, i):
    """The submarines' salvo: a ping, and three tubes one after the other."""
    x = bal(2.7, (signed(rng), 0, 0.6), (sonar(rng), 0.24, 0.42), (hatch(rng, 150), 0.72, 0.6, -0.4), (hatch(rng, 138), 0.95, 0.6, 0.0), (hatch(rng, 128), 1.18, 0.62, 0.4))
    return reverb(x, "study", 0.12)


@cue("op-bombers", -21, F, low=-5.0)
def op_bombers(rng, i):
    """Three crews start their engines, left to right."""
    def crew(top):
        sp = ramp([(0, 14), (0.35, 26), (0.9, top), (1.9, top * 1.05)], 1.9)
        return propeller(rng, 1.9, speed=sp) * env([(0, 0), (0.1, 0.5), (0.9, 1), (1.9, 0)], 1.9, 1.2)

    x = bal(2.8, (signed(rng), 0, 0.6), (crew(52), 0.3, 0.45, -0.6), (crew(57), 0.52, 0.45, 0.05), (crew(61), 0.74, 0.45, 0.6), (clank(rng, 520, 0.25, 0.1, 0.2), 0.3, 0.14, -0.6))
    return reverb(x, "study", 0.12)


@cue("op-saturation", -20, F, low=-4.0)
def op_saturation(rng, i):
    """Several silos, one instant: three clocks that don't agree, then do."""
    meet = 1.55
    ticks = []
    for gap, hz, pan in ((0.31, 820, -0.75), (0.23, 690, 0.75), (0.17, 980, 0.0)):
        k = 0
        while (at := meet - gap * k) > 0.28:
            ticks.append((wood(hz, rng, 0.08, 0.5, 0.03), at, 0.13 + 0.2 * at / meet, pan))
            k += 1
    b = play(TROMBONE, [(meet, "D2", 1.3, 0.8), (meet, "A2", 1.3, 0.75), (meet, "Eb3", 1.3, 0.4)], 3.4, expr=[(0, 0.9), (meet, 1), (3.0, 0)])
    t = play(TIMPANI, [(meet, "D2", 1.6, 1.0)], 3.4)
    x = bal(3.4, (signed(rng), 0, 0.55), *ticks, (clank(rng, 130, 0.9, 0.6, 1.0), meet, 0.6), (b, 0, 0.55), (t, 0, 0.75))
    return reverb(x, "hall", 0.16)


@cue("op-landing", -21, F)
def op_landing(rng, i):
    """The fleet and its boats: a horn, the water, the drum of the attack."""
    x = bal(2.9, (signed(rng), 0, 0.6), (ship_horn(rng, 110.0, 1.0), 0.28, 0.45, -0.3), (ship_horn(rng, 146.83, 0.7), 0.6, 0.28, 0.4), (splash(rng, 1.3, 0.6), 0.5, 0.42),
            (st(drum(rng, 150, 0.8)), 1.15, 0.35), (st(drum(rng, 112, 0.6)), 1.27, 0.6), (step(rng, 12), 1.34, 0.4), (step(rng, 12), 1.62, 0.28))
    return reverb(x, "hall", 0.14)


def hooks(rng, n=6, gap=0.085):
    """Straps clipped to the line, one man after the other."""
    return [(norm(lp(metal(rng.uniform(1500, 1900), rng, 0.16, 0.08, 0.45), 4200)), gap * k, 0.3, -0.7 + 1.4 * k / (n - 1)) for k in range(n)]


@cue("op-assault", -21, F)
def op_assault(rng, i):
    """The airborne assault: straps on the line, the roll, the engines."""
    roll = [(drum(rng, 170, 1.0, 0.18), 0.62 + 0.052 * k, 0.12 + 0.022 * k) for k in range(12)]
    sp = ramp([(0, 40), (0.8, 60), (1.7, 64)], 1.7)
    p = propeller(rng, 1.7, speed=sp) * env([(0, 0), (0.7, 1), (1.7, 0)], 1.7, 1.2)
    x = bal(2.9, (signed(rng), 0, 0.6), *[(s, t + 0.28, g, pan) for s, t, g, pan in hooks(rng)], *roll, (drum(rng, 112, 0.7), 1.27, 0.6), (st(p), 0.9, 0.42), (st(rustle(rng, 0.7, 500, 2600, 8)), 1.3, 0.14))
    return reverb(x, "study", 0.14)


@cue("airlift", -23, F)
def airlift(rng, i):
    """Troops moved by plane: boots on a ramp, the door, the engines. No
    seal: nobody is attacked."""
    sp = ramp([(0, 34), (0.8, 56), (1.6, 60)], 1.6)
    p = propeller(rng, 1.6, speed=sp) * env([(0, 0), (0.6, 1), (1.6, 0)], 1.6, 1.2)
    tin = [(lp(norm(metal(rng.uniform(300, 380), rng, 0.2, 0.09, 0.4)), 1800), 0.13 * k + 0.01, 0.16, -0.4 + 0.2 * k) for k in range(5)]
    x = bal(2.5, *[(step(rng, 5), 0.13 * k, 0.36) for k in range(5)], *tin, (clank(rng, 230, 0.6, 0.25, 0.6), 0.74, 0.5), (st(p), 0.8, 0.5))
    return reverb(x, "study", 0.14)


@cue("defend", -22, F)
def defend(rng, i):
    """To the coast: a bell, boots that run, sandbags, a breech closed."""
    b = norm(brass(880, rng, 0.7, 0.5, 0.35))
    x = bal(1.9, (b, 0, 0.3), (b, 0.15, 0.26), *[(step(rng, 9, 0.05), 0.2 + 0.155 * k, 0.42 + 0.02 * k, -0.5 + 0.2 * k) for k in range(5)], (thump(120, 0.2, rng, 0.7, 0.13), 1.02, 0.6), (thump(108, 0.2, rng, 0.7, 0.13), 1.16, 0.6), (clank(rng, 420, 0.3, 0.12, 0.3), 1.34, 0.4), (lapping(rng, 1.6, 1.6), 0.1, 0.16))
    return reverb(x, "study", 0.16)


# --------------------------------------------------- key G: the crowd's blow


def crowd_breath(rng, dur):
    """Many chests at once: a breath, never a scream."""
    x = np.zeros(n_of(dur))
    for _ in range(16):
        f = rng.uniform(95, 190) * (1 + 0.1 * np.exp(-T(dur) * 5))
        v = harmonics(f, [1, 0.8, 0.6, 0.45, 0.35, 0.25, 0.18], dur)
        x += bp(v, 320, rng.uniform(700, 1150), 1) * rng.uniform(0.4, 1)
    x = norm(x) + 0.7 * norm(bp(pink(dur, rng), 300, 1300))
    return norm(x) * env([(0, 0), (0.09, 1), (dur, 0)], dur, 2.4)


# Seconds between two shoves of the drawn crowd (ArmyMarch.ts).
SHOVE = 1.4


@cue("clash", -19, F, variants=3, low=-4.5)
def clash(rng, i):
    """The crowd meets the front: the drum, the weight of all of them, and
    the shove that goes on while they push."""
    p = [1, 1.05, 0.94][i]
    x = np.zeros((n_of(4.4), 2))

    def put(s, t, g):
        s = st(s)
        j = int(t * SR)
        m = min(len(s), len(x) - j)
        x[j : j + m] += s[:m] * g

    # Shoulders: many dull knocks, packed at first, then looser.
    for _ in range(46):
        t = min(2.0, abs(rng.normal(0, 0.09)) if rng.random() < 0.55 else 0.12 + rng.exponential(0.5))
        k = norm(lp(white(0.12, rng), rng.uniform(340, 900))) * perc(0.12, 0.003, rng.uniform(0.05, 0.1))
        put(st(k, rng.uniform(-0.85, 0.85)), 0.02 + t, rng.uniform(0.12, 0.4) * np.exp(-t * 0.8))
    blow = mix(0.9, (thump(104 * p, 0.6, rng, 0.62, 0.42, 0.7), 0, 1.0), (norm(bp(rms1(pink(0.6, rng)), 130, 620)) * perc(0.6, 0.006, 0.4), 0, 0.7))
    shoves = []
    for at, g in ((SHOVE, 0.5), (2 * SHOVE, 0.28)):
        shoves += [(st(thump(96 * p, 0.45, rng, 0.65, 0.32, 0.5)), at, g), (step(rng, 18, 0.05), at, 0.5 * g), (st(crowd_breath(rng, 0.6)), at + 0.02, 0.3 * g), (step(rng, 9, 0.07), at + 0.5, 0.35 * g)]
    y = bal(4.4, (blow, 0, 1.0), (x, 0, 0.75), (st(drum(rng, 112 * p, 0.7)), 0, 0.5), (step(rng, 26, 0.03), 0.01, 0.6), (st(crowd_breath(rng, 0.7)), 0.03, 0.26),
            (step(rng, 14, 0.06), 0.5, 0.32), (step(rng, 12, 0.06), 0.9, 0.24), *shoves)
    return reverb(y, "field", 0.16)
