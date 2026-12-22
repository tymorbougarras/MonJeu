"""The wonders of the world (packages/engine-lib/src/game/Wonders.ts). All of
them greet their new owner with the same rising phrase, F A C F, each in the
voice of its own place, over the same harp and strings."""

from cues_orders import drum
from cues_state import at, score
from dsp import *
from orch import *
from parts import *
from registry import cue

F = "wonder"
D = 3.4

ACCORDION, KALIMBA, SITAR, KOTO = 21, 108, 104, 107
SHAKUHACHI, OCARINA = 77, 79


def phrase(step=0.19, notes=("F4", "A4", "C5", "F5"), long=1.5, vel=0.62, start=0.0):
    """The greeting: three steps up, and the last one held."""
    k = len(notes) - 1
    return [(start + i * step, n, (step * 1.25 if i < k else long), vel + 0.05 * i) for i, n in enumerate(notes)]


def ground(notes=("F2", "C3", "F3", "A3", "C4"), top=0.57):
    """What they share: a low harp, then strings that open under the last note."""
    h = play(HARP, [(0.02 * k, n, 2.4, 0.5) for k, n in enumerate(notes[:3])] + [(top + 0.05 * k, n, 2.2, 0.45) for k, n in enumerate(notes)], D)
    s = play(STRINGS, [(top - 0.2, n, 1.9, 0.5) for n in notes[1:]], D, expr=[(0, 0.1), (top, 0.55), (1.3, 0.8), (2.6, 0.0)])
    return [(h, 0.42), (s, 0.36)]


def wonder(name, wet=0.22):
    """One wonder: the voice of its place over the shared ground."""

    def wrap(fn):
        cue(name, -21.5, F, kbps=96)(lambda rng, i: score(3.3, *fn(rng), wet=wet))
        return fn

    return wrap


def beats(rng, *hits):
    """A small drum: (when, how high, how hard)."""
    return mix(D, *[(drum(rng, hz, v), t, v) for t, hz, v in hits])


@wonder("eiffel")
def eiffel(rng):
    a = play(ACCORDION, phrase(0.2, long=1.3, vel=0.5) + [(0.6, "A4", 1.3, 0.42), (0.6, "C5", 1.3, 0.42)], D, expr=[(0, 0.6), (0.6, 0.9), (1.2, 0.7), (1.9, 0.05)])
    g = play(GLOCK, [(0.62, "C6", 1.2, 0.3), (0.82, "F6", 1.4, 0.28)], D)
    return ground(top=0.6) + [(a, 0.62), (g, 0.16)]


@wonder("colosseum")
def colosseum(rng):
    t = play(TRUMPET, [(0, "F4", 0.24, 0.6), (0.27, "C5", 0.24, 0.64), (0.54, "F5", 1.4, 0.68)], D, expr=[(0, 0.75), (0.7, 0.95), (1.9, 0.1)])
    b = play(TROMBONE, [(0, "F3", 0.24, 0.6), (0.27, "C4", 0.24, 0.6), (0.54, "A3", 1.4, 0.62), (0.54, "F3", 1.4, 0.6)], D, expr=[(0, 0.7), (0.7, 0.9), (1.9, 0.1)])
    return ground(top=0.54) + [(t, 0.42), (b, 0.5), (beats(rng, (0, 110, 0.6), (0.27, 110, 0.6), (0.54, 92, 1.0)), 0.4)]


@wonder("basil", wet=0.28)
def basil(rng):
    b = play(TUBULAR, [(0, "D5", 2.4, 0.5), (0.2, "A4", 2.4, 0.46), (0.4, "F4", 2.4, 0.46), (0.6, "D4", 2.6, 0.55), (0.95, "A4", 2.0, 0.3), (1.15, "D5", 2.0, 0.28)], D)
    c = play(CHOIR, [(0.55, n, 1.7, 0.55) for n in ("D3", "A3", "F4")], D, expr=[(0, 0.2), (1.1, 0.85), (2.4, 0.05)])
    return ground(("D2", "A2", "D3", "F3", "A3"), 0.6) + [(b, 0.55), (c, 0.4)]


@wonder("pyramids")
def pyramids(rng):
    f = play(FLUTE, [(0, "D4", 0.24, 0.6), (0.22, "Eb4", 0.2, 0.6), (0.42, "F#4", 0.22, 0.64), (0.64, "A4", 1.4, 0.68)], D, expr=[(0, 0.7), (0.7, 1), (1.5, 0.75), (2.1, 0.05)])
    return ground(("D2", "A2", "D3", "A3", "D4"), 0.64) + [(f, 0.66), (beats(rng, (0, 120, 0.9), (0.42, 210, 0.4), (0.64, 120, 0.9), (1.06, 210, 0.35)), 0.42)]


@wonder("carthage")
def carthage(rng):
    run = [("D4", 0), ("E4", 0.13), ("F4", 0.26), ("A4", 0.39)]
    trem = [(0.52 + 0.085 * k, "D5", 0.12, 0.62 - 0.045 * k) for k in range(8)]
    g = play(GUITAR, [(t, n, 0.5, 0.66) for n, t in run] + trem + [(1.22, "A4", 1.6, 0.5), (1.24, "D4", 1.6, 0.5)], D)
    return ground(("D2", "A2", "D3", "F3", "A3"), 0.52) + [(g, 0.8), (beats(rng, (0, 130, 0.85), (0.26, 250, 0.45), (0.52, 130, 0.85), (0.78, 250, 0.4), (0.91, 250, 0.35), (1.22, 130, 0.6)), 0.4)]


@wonder("djenne")
def djenne(rng):
    k = play(KALIMBA, [(0.14 * i, n, 0.9, 0.62) for i, n in enumerate(("F4", "C5", "A4", "D5", "C5", "F5"))] + [(1.05, "C5", 1.2, 0.45), (1.19, "A4", 1.4, 0.42)], D)
    h = play(HARP, [(0.07 + 0.14 * i, n, 0.8, 0.5) for i, n in enumerate(("C4", "F4", "C4", "A4", "F4"))], D)
    return ground(top=0.7) + [(k, 0.7), (h, 0.4), (beats(rng, (0, 100, 0.8), (0.28, 230, 0.45), (0.42, 230, 0.4), (0.7, 100, 0.9), (1.05, 230, 0.35)), 0.42)]


@wonder("taj")
def taj(rng):
    s = play(SITAR, phrase(0.2, ("F4", "A4", "C5", "F5"), 1.7, 0.62) + [(0, "F3", 2.6, 0.4), (0.6, "C4", 2.2, 0.38)], D)
    return ground(top=0.6) + [(lp(s, 4200), 0.7), (beats(rng, (0.0, 170, 0.5), (0.4, 260, 0.4), (0.6, 150, 0.6)), 0.26)]


@wonder("wall", wet=0.26)
def wall(rng):
    k = play(KOTO, [(0.09 * i, n, 1.2, 0.55 + 0.03 * i) for i, n in enumerate(("F3", "G3", "A3", "C4", "D4", "F4"))] + [(0.62, "C5", 1.6, 0.66), (0.94, "D5", 1.2, 0.5), (1.12, "C5", 1.7, 0.5)], D)
    gong = lp(modal(98 * np.array([1, 1.48, 2.13, 2.83, 3.61, 4.4]), [2.2, 1.9, 1.5, 1.2, 0.8, 0.6], [1, 0.7, 0.55, 0.4, 0.25, 0.15], 3.0, rng, 0.02), 1800)
    return ground(top=0.62) + [(k, 0.72), (at(gong, 0.6), 0.3)]


@wonder("fuji", wet=0.28)
def fuji(rng):
    s = play(SHAKUHACHI, [(0, "D4", 0.3, 0.56), (0.28, "F4", 0.3, 0.58), (0.56, "A4", 1.6, 0.64)], D, expr=[(0, 0.5), (0.6, 0.9), (1.4, 0.75), (2.3, 0.05)])
    k = play(KOTO, [(0.56, "D4", 1.6, 0.5), (0.7, "A4", 1.5, 0.46), (0.84, "D5", 1.8, 0.46)], D)
    return ground(("D2", "A2", "D3", "A3", "D4"), 0.56) + [(s, 0.62), (k, 0.46)]


@wonder("sydney", wet=0.3)
def sydney(rng):
    c = play(CHOIR, [(0.5, n, 1.7, 0.62) for n in ("F4", "A4", "C5", "F5")], D, expr=[(0, 0.2), (0.9, 0.95), (1.6, 0.8), (2.5, 0.05)])
    v = play(CLARINET, phrase(0.17, long=1.2, vel=0.55), D, expr=[(0, 0.7), (0.6, 0.9), (1.7, 0.05)])
    return ground(top=0.51) + [(c, 0.55), (v, 0.5)]


@wonder("liberty")
def liberty(rng):
    h = play(HORN, [(0, "F3", 0.3, 0.6), (0, "C4", 0.3, 0.58), (0.36, "A3", 0.18, 0.6), (0.36, "F4", 0.18, 0.6), (0.56, "C4", 1.5, 0.66), (0.56, "A4", 1.5, 0.66), (0.56, "F4", 1.5, 0.6)], D, expr=[(0, 0.7), (0.7, 1), (2.0, 0.1)])
    return ground(top=0.56) + [(h, 0.72), (at(far(ship_horn(rng, 110, 1.1), 0.35), 0.95), 0.2)]


@wonder("chichen")
def chichen(rng):
    o = play(OCARINA, phrase(0.2, ("F4", "A4", "G4", "C5"), 1.2, 0.58), D, expr=[(0, 0.7), (0.7, 0.95), (1.9, 0.05)])
    m = play(MARIMBA, [(0, "F3", 0.5, 0.6), (0.2, "C4", 0.4, 0.5), (0.4, "F3", 0.5, 0.55), (0.6, "F3", 0.6, 0.66), (0.6, "C4", 0.6, 0.55), (0.9, "C4", 0.5, 0.42), (1.05, "F3", 0.8, 0.45)], D)
    return ground(top=0.6) + [(o, 0.6), (m, 0.5), (beats(rng, (0, 88, 0.8), (0.6, 88, 0.9)), 0.34)]


@wonder("christ")
def christ(rng):
    g = play(GUITAR, [(0, "F3", 0.5, 0.6), (0.0, "A3", 0.4, 0.5), (0.0, "C4", 0.4, 0.5), (0.28, "A3", 0.3, 0.5), (0.28, "E4", 0.3, 0.52), (0.42, "C4", 0.4, 0.55), (0.42, "G4", 0.4, 0.55), (0.7, "F3", 1.8, 0.62), (0.7, "A3", 1.8, 0.55), (0.72, "C4", 1.8, 0.55), (0.74, "G4", 1.8, 0.58), (0.76, "C5", 1.8, 0.58)], D)
    c = play(CHOIR, [(0.6, n, 1.6, 0.5) for n in ("C4", "F4", "A4")], D, expr=[(0, 0.15), (1.1, 0.7), (2.4, 0.03)])
    shake = np.zeros(n_of(D))
    for k in range(9):
        x = hp(paper(0.07, rng, 2600, 7200, 240), 2400) * perc(0.07, 0.01, 0.06) * (1 if k % 3 == 0 else 0.55)
        i = n_of(0.14 * k)
        shake[i : i + len(x)] += x
    return ground(top=0.7) + [(g, 0.8), (c, 0.36), (lp(shake, 6500), 0.12)]


@cue("taken", -23, F)
def taken(rng, i):
    """Its land is mine: a flag goes up, and the phrase waits for its end."""
    h = play(HARP, [(0.1, "F4", 1.2, 0.55), (0.28, "A4", 1.2, 0.55), (0.46, "C5", 1.6, 0.55)], 2.2)
    c = play(PIZZ, [(0.1, "F2", 0.6, 0.55), (0.46, "C3", 0.6, 0.5)], 2.2)
    return score(2.1, (st(piece(rng, 185)), 0.6), (at(flag(rng, 0.55, 3), 0.08), 0.22), (h, 0.62), (c, 0.3))


@cue("lost", -22, F)
def lost(rng, i):
    """It goes to someone else: the phrase comes down again."""
    c = play(CELLO, [(0, "C4", 0.26, 0.62), (0.24, "A3", 0.26, 0.6), (0.48, "F3", 0.3, 0.6), (0.74, "D3", 1.2, 0.62)], 2.6, expr=[(0, 0.8), (0.9, 0.9), (1.9, 0.05)])
    h = play(HARP, [(0.74, "D2", 1.6, 0.5), (0.78, "A2", 1.6, 0.42)], 2.6)
    return score(2.4, (c, 0.7), (h, 0.4), (at(drum(rng, 96, 0.8), 0.74), 0.3))
