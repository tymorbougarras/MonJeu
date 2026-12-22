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
    """H: every man back to his border. A short roll, boots that spread."""
    ts = np.cumsum(np.linspace(0.075, 0.05, 9))
    layers = [(drum(rng, 150, 1.0, 0.25), t, 0.16 + 0.03 * k) for k, t in enumerate(ts)]
    x = bal(1.5, *layers, (drum(rng, 108, 0.5), ts[-1] + 0.09, 0.75), *[(st(step(rng, 10)), 0.74 + 0.2 * k, 0.34 - 0.07 * k) for k in range(4)])
    return reverb(x, "study", 0.18)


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


@cue("operation", -21, F)
def operation(rng, i):
    """A coordinated attack is signed and leaves: seal, drum, low horns."""
    from cues_ui import stamp

    h = play(HORN, [(0.18, "D3", 1.3, 0.62), (0.18, "A3", 1.3, 0.58)], 2.3, expr=[(0, 0.5), (0.35, 1), (1.4, 0.7)])
    t = play(TIMPANI, [(0.18, "D2", 1.2, 0.7)], 2.3)
    x = bal(2.3, (st(stamp(rng)), 0, 0.5), (h, 0, 0.75), (t, 0, 0.6), (st(drum(rng, 130, 0.8)), 0.18, 0.4))
    return reverb(x, "hall", 0.2)


@cue("target", -24, F)
def target(rng, i):
    """A country marked for our allies: a pin pushed into the map."""
    x = bal(0.8, (wood(820, rng, 0.12, 0.6, 0.04), 0, 0.4), (thump(140, 0.1, rng), 0.0, 0.5), (norm(glass(1174.66, rng, 0.7, 0.5, 0.25)), 0.03, 0.22), (norm(glass(1174.66, rng, 0.6, 0.45, 0.25)), 0.17, 0.16))
    return reverb(wide(x, rng, 0.2), "study", 0.14)


@cue("aim", -28, F, mono=True, window=0.05)
def aim(rng, i):
    """A bomb or a building in hand, about to be placed."""
    return mix(0.2, (wood(480, rng, 0.12, 0.3, 0.05), 0, 0.5), (whoosh(rng, 0.14, 500, 1500, 0.3), 0.01, 0.08))
