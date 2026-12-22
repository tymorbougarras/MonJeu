"""What is seen in the last scene of a game, under its music (cues_state.py):
the flag on its rope, the laurels, the fireworks and the confetti; or the dark
that closes in and the last light going out. One take for the whole scene, on
the very times it is painted to (src/client/sovnation/FinaleTimes.ts)."""

import os
import re

from dsp import *
from parts import *
from registry import cue

F = "state"

_SRC = open(os.path.join(os.path.dirname(__file__), "../../../src/client/sovnation/FinaleTimes.ts")).read()


def _scene(name):
    return re.search(rf"export const {name} = {{(.*?)\n}} as const;", _SRC, re.S)[1]


def _one(scene, key):
    return float(re.search(rf"^  {key}: ([\d.]+),", scene, re.M)[1])


def _beats(scene):
    return [float(v) for v in re.search(r"beats: \[(.*?)\]", scene)[1].split(",")]


WON, LOST = _scene("VICTORY"), _scene("DEFEAT")
V = {k: _one(WON, k) for k in ("title", "climax", "opens")} | {"beats": _beats(WON)}
ROCKETS = [tuple(map(float, r)) for r in re.findall(r"bursts: ([\d.]+), x: ([\d.]+), y: ([\d.]+)", WON)]
D = {k: _one(LOST, k) for k in ("out", "title", "opens")} | {"beats": _beats(LOST)}
# FinalePainter.ts: how long a rocket climbs, and the laurels grow.
CLIMB = 0.6
LAURELS, LEAVES = 1.5, 15


def hoist(rng, dur, turns, hz=640, creaks=1.0):
    """A rope over a wooden pulley: a knock for each turn of the wheel, and the
    fibres that rub between two."""
    out = np.zeros(n_of(dur))
    for k, at in enumerate(turns):
        knock = mix(
            0.12,
            (wood(hz * (1 if k % 2 else 0.88) * rng.uniform(0.98, 1.02), rng, 0.1, 0.35, 0.05), 0, 0.7),
            (thump(150, 0.07, rng), 0, 0.35),
        )
        i = n_of(at)
        m = min(len(knock), len(out) - i)
        out[i : i + m] += knock[:m] * rng.uniform(0.7, 1)
    rub = rms1(bp(pink(dur, rng), 500, 2300)) * wander(dur, 13, rng) ** 2
    span = turns[-1] - turns[0]
    rub *= env([(0, 0), (turns[0] + 0.08, 1), (turns[0] + 0.75 * span, 0.7), (turns[-1] + 0.05, 0), (dur, 0)], dur, 1.5)
    return norm(out) + 0.09 * creaks * rub


def soft_turns(a, b, n):
    """Instants of `n` even turns of something that starts and ends gently
    (soft() in FinalePainter.ts: 3t² − 2t³)."""
    x = np.linspace(0, 1, 2000)
    y = x * x * (3 - 2 * x)
    return [a + (b - a) * float(np.interp((k + 0.5) / n, y, x)) for k in range(n)]


def rocket(rng, size):
    """Up in six tenths of a second, then the crowns; near enough to feel."""
    d = CLIMB + 2.3
    up = sweep(white(CLIMB, rng), ramp([(0, 650), (CLIMB, 2000)], CLIMB, True), 5, "bp") * env([(0, 0), (0.1, 1), (CLIMB, 0.15)], CLIMB)
    pop = hp(lp(blast(rng, 1.5, 0.16 + 0.1 * size, 0.4, 82, 380, 0), 2500), 105)
    stars = crackle(1.9, rng, 80, 1300, 4800, ([0, 0.2, 0.9, 1.9], [0, 0.8, 1, 0]))
    return bal(d, (norm(up), 0, 0.16), (pop, CLIMB, 0.55 + 0.3 * size), (wide(stars, rng, 0.8), CLIMB + 0.12, 0.26))


def confetti(rng):
    """Two paper cannons, then the paper that comes down."""
    d = 4.4
    puff = lambda: mix(0.6, (thump(120, 0.22, rng, 0.6, 0.16), 0, 0.9), (norm(bp(white(0.4, rng), 500, 3200)) * perc(0.4, 0.004, 0.26), 0, 0.5))
    fall = lp(paper(d, rng, 1500, 5600, 85), 5200) * env([(0, 0), (0.25, 1), (1.4, 0.7), (d, 0)], d, 1.6)
    return bal(d, (puff(), 0, 0.8, -0.75), (puff(), 0.03, 0.8, 0.75), (wide(fall, rng, 0.9), 0.05, 0.34))


@cue("victory-scene", -23.5, F, kbps=112)
def victory_scene(rng, i):
    d = V["opens"] + 2.2
    up = V["title"]
    rope = hoist(rng, up + 0.3, soft_turns(0.02, up, 11))
    # The cloth fills as it climbs, then snaps once it is up.
    cloth = np.zeros(n_of(up + 1.6))
    for at, g in ((0.25, 0.35), (0.7, 0.5), (1.15, 0.7), (up - 0.05, 1.0), (up + 0.55, 0.55), (up + 1.05, 0.35)):
        x = flag(rng, 0.45, 3) * g
        k = n_of(at)
        m = min(len(x), len(cloth) - k)
        cloth[k : k + m] += x[:m]
    ring = metal(1174.66, rng, 0.7, 0.4, 0.35)
    # Gold leaf, one after the other up both branches, on the music's F major.
    grow = V["beats"][2]
    notes = [698.46, 880.0, 1046.5, 1174.66, 1396.91]
    leaves = [
        (glass(notes[k % 5] * (2 if k >= 10 else 1), rng, 0.35, 0.22, 0.25), grow + LAURELS * k / LEAVES, 0.10 + 0.004 * k, 0.35 * (-1) ** k)
        for k in range(LEAVES)
    ]
    glint = [
        (glass(notes[k % 5] * (2 if k >= 5 else 1), rng, 0.5, 0.35, 0.3), V["climax"] + k / 14, 0.13, 0.4 * (-1) ** k)
        for k in range(0, LEAVES, 2)
    ]
    sky = [
        (rocket(rng, 1.0 if n < 2 or at == V["climax"] else 0.45), at - CLIMB, 0.62 if n < 2 else 0.5, float(np.clip((x * 2 - 1) * 0.85, -1, 1)))
        for n, (at, x, _) in enumerate(ROCKETS)
    ]
    placed = [(st(r[0]) * np.array([np.sqrt(1 - r[3]), np.sqrt(1 + r[3])]), r[1], r[2]) for r in sky]
    x = bal(d, (rope, 0, 0.42), (cloth, 0, 0.4), (ring, up, 0.16), *leaves, *glint, (confetti(rng), V["climax"], 0.62), *placed)
    return reverb(x, "hall", 0.14)


@cue("defeat-scene", -28, F, kbps=96)
def defeat_scene(rng, i):
    """Nothing falls on anyone: a cold wind, a rope let out, a light blown."""
    first, second = D["beats"]
    out, d = D["out"], D["opens"] + 1.9
    t = T(d)
    # The dark comes nearer by two breaths, each lower than the one before.
    breath = lambda dur, hz: norm(sweep(pink(dur, rng), ramp([(0, hz), (dur, hz * 0.4)], dur, True), 0.8)) * env([(0, 0), (0.16, 1), (dur, 0)], dur, 2)
    wind = sweep(pink(d, rng), 420 + 260 * wander(d, 0.55, rng), 1.6, "bp")
    wind = norm(wind) * env([(0, 0), (out + 0.6, 0.55), (D["title"] + 1.2, 1), (D["opens"], 0.7), (d, 0)], d, 1.5)
    rope = hoist(rng, D["title"] - second + 0.4, soft_turns(0.02, D["title"] - second, 6), 430, 1.4)
    cloth = flag(rng, 0.9, 3) * 0.6
    # The last light: a wick pinched, then an ember for as long as it glows.
    pinch = mix(0.7, (norm(bp(white(0.5, rng), 700, 3600)) * perc(0.5, 0.006, 0.3), 0, 0.6), (thump(96, 0.3, rng, 0.7, 0.2), 0, 0.8))
    ember = lp(crackle(1.6, rng, 26, 900, 3400, ([0, 0.1, 1.6], [0.6, 1, 0])), 3000)
    x = bal(
        d,
        (wide(breath(1.0, 620), rng, 0.8), first, 0.5),
        (wide(breath(1.1, 420), rng, 0.8), second, 0.6),
        (wide(wind, rng, 0.9), 0, 0.42),
        (rope, second, 0.36),
        (cloth, D["title"] - 0.35, 0.18),
        (pinch, out, 0.62),
        (ember, out + 0.12, 0.3),
    )
    return reverb(x, "hall", 0.2)
