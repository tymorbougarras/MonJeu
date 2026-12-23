"""The state's moments, by its small orchestra: harp and celesta for what is
said, horns and strings for what is signed, timpani for what is final.

One key for the whole game (D minor, its bright side F major) and one motif,
D A C: it opens a game, F completes it in victory, it goes down in defeat."""

from dsp import *
from orch import *
from parts import *
from registry import cue

F = "state"


def score(dur, *parts, at="hall", wet=0.2):
    """Parts are (sound, gain). Everything goes in the same hall."""
    x = np.zeros((n_of(dur), 2))
    for p, g in parts:
        p = st(p)
        k = min(len(p), len(x))
        x[:k] += p[:k] * 10 ** (-(max(heard(p), loudness(p, 0.08) - 4) + 14) / 20) * g
    return reverb(x, at, wet)


def at(x, t):
    return np.concatenate([np.zeros((n_of(t), 2)), st(x)])


@cue("message", -25, F)
def message(rng, i):
    """A cable comes in: two notes, a sheet of paper."""
    c = play(CELESTA, [(0, "A5", 0.8, 0.55), (0.11, "D6", 1.0, 0.5)], 1.5)
    return score(1.5, (c, 0.8), (at(paper(0.16, rng, 1700, 6500, 90) * np.hanning(n_of(0.16)), 0.0), 0.16), at="study", wet=0.16)


@cue("emoji", -28, F, mono=True)
def emoji(rng, i):
    """A folded note that slides over the table, two taps of a finger on it."""
    slip = paper(0.16, rng, 1200, 4600, 60) * env([(0, 0), (0.05, 1), (0.16, 0)], 0.16, 1.5)
    return bal(0.55, (slip, 0, 0.34), (wood(523.25, rng, 0.16, 0.3, 0.07), 0.13, 0.5), (wood(698.46, rng, 0.2, 0.3, 0.09), 0.22, 0.55))


@cue("alliance-asked", -22, F)
def alliance_asked(rng, i):
    """A hand held out: the phrase stays open."""
    h = play(HARP, [(0, "D4", 1.6, 0.6), (0.14, "A4", 1.6, 0.6), (0.28, "C5", 1.8, 0.6), (0.42, "G5", 1.9, 0.5)], 2.6)
    o = play(CLARINET, [(0.42, "G4", 0.9, 0.5)], 2.6, expr=[(0, 0.4), (0.7, 0.9), (1.3, 0.2)])
    return score(2.4, (h, 0.9), (o, 0.3))


@cue("alliance-signed", -20.5, F)
def alliance_signed(rng, i):
    """The same phrase, answered: F major, horns, and the seal."""
    h = play(HARP, [(0.05 + 0.07 * k, n, 2.0, 0.6) for k, n in enumerate(("F3", "C4", "F4", "A4", "C5", "F5"))], 3.4)
    r = play(HORN, [(0.35, "F3", 1.6, 0.6), (0.35, "C4", 1.6, 0.58), (0.35, "A4", 1.6, 0.55)], 3.4, expr=[(0, 0.35), (0.9, 0.95), (1.9, 0.5)])
    s = play(STRINGS, [(0.35, "F3", 1.7, 0.5), (0.35, "A3", 1.7, 0.5), (0.35, "C4", 1.7, 0.5)], 3.4, expr=[(0, 0.3), (1.0, 0.9), (2.0, 0.3)])
    from cues_ui import stamp

    return score(3.2, (st(stamp(rng)), 0.6), (h, 0.7), (r, 0.6), (s, 0.4))


@cue("alliance-refused", -23, F)
def alliance_refused(rng, i):
    b = play(BASSOON, [(0, "C4", 0.22, 0.6), (0.24, "A3", 0.6, 0.55)], 1.6)
    p = play(PIZZ, [(0, "C3", 0.4, 0.7), (0.24, "A2", 0.6, 0.7)], 1.6)
    return score(1.5, (b, 0.5), (p, 0.8))


@cue("alliance-ending", -22, F)
def alliance_ending(rng, i):
    """Ends soon: a clock, and the open phrase again."""
    w = mix(1.5, *[(wood(880 if k % 2 == 0 else 700, rng, 0.1, 0.4, 0.04), 0.34 * k, 0.6) for k in range(4)])
    h = play(HARP, [(0.0, "D4", 1.0, 0.5), (0.68, "C5", 1.2, 0.5)], 2.2)
    return score(2.2, (w, 0.45), (h, 0.7), at="study", wet=0.2)


@cue("alliance-over", -22, F)
def alliance_over(rng, i):
    h = play(HARP, [(0, "C5", 1.6, 0.5), (0.2, "A4", 1.6, 0.5), (0.4, "D4", 2.0, 0.55)], 2.8)
    s = play(CELLO, [(0.4, "D3", 1.2, 0.5)], 2.8, expr=[(0, 0.4), (0.8, 0.8), (1.6, 0.2)])
    return score(2.6, (h, 0.8), (s, 0.35))


@cue("betrayed", -17.5, F)
def betrayed(rng, i):
    """The one sound that is allowed to hurt: low strings against each other.
    Three blows, as the edge of the screen cracks in three (0, 0.75, 1.5)."""
    s = play(TREMOLO, [(0.05, "D3", 2.3, 0.85), (0.05, "Eb3", 2.3, 0.8), (0.05, "A2", 2.3, 0.8)], 4.2, expr=[(0, 0.95), (0.35, 0.5), (0.7, 0.4), (0.76, 0.9), (1.1, 0.5), (1.45, 0.4), (1.51, 1), (2.4, 0.2)])
    b = play(TROMBONE, [(0.0, "D3", 0.7, 0.8), (0.0, "Ab2", 0.7, 0.8), (1.5, "D3", 0.8, 0.6), (1.5, "Ab2", 0.8, 0.6)], 4.2, expr=[(0, 1), (0.7, 0.4), (1.5, 0.9), (2.3, 0.3)])
    t = play(TIMPANI, [(0, "D2", 1.4, 0.95), (0.75, "D2", 1.4, 0.85), (1.5, "D2", 1.8, 0.95)], 4.2)
    p = play(PIANO, [(0, "D1", 2.4, 0.8), (0, "D2", 2.4, 0.8), (0.75, "D1", 1.0, 0.6), (1.5, "D1", 2.4, 0.7)], 4.2)
    return score(4.0, (s, 0.7), (b, 0.55), (t, 0.7), (p, 0.6), wet=0.24)


@cue("gold", -26, F, variants=3, mono=True)
def gold(rng, i):
    """A few coins on the ledger: it pays all day long, so it hardly speaks."""
    return bal(0.5, (purse(rng, (3, 4, 2)[i], (0.12, 0.16, 0.08)[i], (1, 0.92, 1.08)[i]), 0, 0.6))


@cue("gift-in", -21.5, F)
def gift_in(rng, i):
    h = play(HARP, [(0.05 * k, n, 1.4, 0.6) for k, n in enumerate(("C5", "F5", "A5", "C6"))], 2.4)
    g = mix(1.1, (thump(140, 0.16, rng), 0.2, 0.5), (purse(rng, 6, 0.36), 0.22, 0.6))
    return score(2.2, (h, 0.8), (g, 0.4))


@cue("gift-out", -24, F)
def gift_out(rng, i):
    h = play(HARP, [(0, "A4", 1.0, 0.5), (0.1, "C5", 1.2, 0.5)], 1.8)
    g = mix(0.6, (coin(rng, 1760), 0, 0.6), (coin(rng, 2093), 0.09, 0.4))
    return score(1.7, (h, 0.6), (g, 0.5), at="study")


@cue("embargo", -22, F)
def embargo(rng, i):
    """The gate of a harbour shuts."""
    x = bal(1.2, (creak(rng, 0.32, 210, 0.85), 0, 0.22), (clank(rng, 190, 0.8, 0.45, 0.8), 0.3, 0.8), (clank(rng, 420, 0.3, 0.14, 0.2), 0.44, 0.4))
    return reverb(wide(x, rng, 0.3), "study", 0.2)


@cue("embargo-end", -23, F)
def embargo_end(rng, i):
    x = bal(1.2, (clank(rng, 420, 0.3, 0.14, 0.2), 0, 0.5), (creak(rng, 0.4, 190, 1.3), 0.1, 0.25), (norm(brass(698.46, rng, 0.8, 0.6, 0.35)), 0.42, 0.4))
    return reverb(wide(x, rng, 0.3), "study", 0.2)


@cue("nation-falls", -18.5, F)
def nation_falls(rng, i):
    """A country falls to us. The motif, short, on horns and drum."""
    t = play(TIMPANI, [(0.0, "D2", 0.5, 0.6), (0.13, "D2", 0.5, 0.7), (0.26, "A2", 0.5, 0.8), (0.42, "D2", 1.6, 0.95)], 3.4)
    h = play(HORN, [(0.0, "D3", 0.4, 0.75), (0.0, "D4", 0.4, 0.75), (0.42, "A3", 1.3, 0.85), (0.42, "A4", 1.3, 0.85), (0.42, "D3", 1.3, 0.8)], 3.4, expr=[(0, 0.9), (0.5, 1), (1.7, 0.6)])
    s = play(STRINGS, [(0.42, "D3", 1.4, 0.7), (0.42, "F3", 1.4, 0.7), (0.42, "A3", 1.4, 0.7)], 3.4, expr=[(0, 0.6), (0.8, 0.9), (1.8, 0.3)])
    from cues_orders import drum

    d = mix(0.8, (drum(rng, 140, 0.9), 0, 0.4), (drum(rng, 140, 0.9), 0.13, 0.5), (drum(rng, 118, 0.8), 0.42, 0.9))
    return score(3.2, (t, 0.6), (h, 0.85), (s, 0.45), (d, 0.4))


@cue("person-falls", -17, F)
def person_falls(rng, i):
    """The same, for a friend's country: the whole motif."""
    t = play(TIMPANI, [(0.0, "D2", 0.5, 0.7), (0.42, "A2", 0.5, 0.8), (0.84, "D2", 0.3, 0.6), (0.95, "D2", 0.3, 0.7), (1.06, "D2", 2.0, 1.0)], 4.6)
    h = play(HORN, [(0.0, "D4", 0.4, 0.8), (0.42, "A4", 0.6, 0.85), (1.06, "C5", 1.6, 0.9), (1.06, "F4", 1.6, 0.85), (1.06, "A3", 1.6, 0.8)], 4.6, expr=[(0, 0.9), (1.1, 1), (2.7, 0.55)])
    b = play(TROMBONE, [(0.0, "D3", 0.4, 0.75), (0.42, "D3", 0.6, 0.75), (1.06, "F2", 1.6, 0.8), (1.06, "C3", 1.6, 0.8)], 4.6, expr=[(0, 0.8), (1.1, 1), (2.7, 0.5)])
    s = play(STRINGS, [(1.06, n, 1.8, 0.75) for n in ("F3", "A3", "C4", "F4")], 4.6, expr=[(0, 0.5), (1.5, 0.95), (3.0, 0.2)])
    return score(4.4, (t, 0.6), (h, 0.9), (b, 0.55), (s, 0.5))


@cue("game-start", -18.5, F)
def game_start(rng, i):
    """The game opens on the motif, and leaves it open."""
    t = play(TIMPANI, [(0, "D2", 1.0, 0.55), (0.9, "D2", 0.3, 0.45), (1.02, "D2", 0.3, 0.5), (1.14, "D2", 0.3, 0.55), (1.26, "D2", 2.2, 0.9)], 5.2)
    h = play(HORN, [(0.0, "D4", 0.62, 0.65), (0.63, "A4", 0.62, 0.72), (1.26, "C5", 2.0, 0.8)], 5.2, expr=[(0, 0.75), (1.3, 1), (3.4, 0.3)])
    s = play(STRINGS, [(0, "D3", 1.25, 0.6), (0, "A3", 1.25, 0.6), (1.26, "D3", 2.4, 0.75), (1.26, "A3", 2.4, 0.75), (1.26, "G4", 2.4, 0.65), (1.26, "C4", 2.4, 0.7)], 5.2, expr=[(0, 0.4), (1.3, 0.9), (2.2, 0.8), (3.9, 0.1)])
    hp_ = play(HARP, [(1.26 + 0.05 * k, n, 2.0, 0.5) for k, n in enumerate(("D3", "A3", "C4", "D4", "G4", "A4", "C5", "D5"))], 5.2)
    c = play(KIT, [(1.26, 49, 2.0, 0.35)], 5.2)
    return score(4.9, (t, 0.55), (h, 0.85), (s, 0.6), (hp_, 0.45), (c, 0.14))


@cue("victory", -16.5, F, kbps=128)
def victory(rng, i):
    """The motif at last completed: D A C, F. Whole orchestra, no fanfare."""
    B = 0.62
    d = 9.4
    t = play(TIMPANI, [(0, "D2", 0.6, 0.7), (B, "A2", 0.6, 0.75), (2 * B, "C3", 0.6, 0.8)] + [(3 * B - 0.36 + 0.06 * k, "F2", 0.1, 0.45 + 0.06 * k) for k in range(6)] + [(3 * B, "F2", 2.0, 1.0), (6 * B, "C2", 0.8, 0.7), (7 * B, "F2", 3.0, 0.95)], d)
    h = play(HORN, [(0, "D4", B, 0.8), (B, "A4", B, 0.85), (2 * B, "C5", B, 0.9), (3 * B, "F5", 2.6 * B, 0.95), (3 * B, "A4", 2.6 * B, 0.85), (3 * B, "C4", 2.6 * B, 0.85),
                    (6 * B, "E5", B, 0.8), (6 * B, "G4", B, 0.8), (7 * B, "F5", 4.6 * B, 0.95), (7 * B, "A4", 4.6 * B, 0.85), (7 * B, "C5", 4.6 * B, 0.85)], d, expr=[(0, 0.8), (3 * B, 1), (5.5 * B, 0.7), (7 * B, 1), (11.5 * B, 0.35)])
    tr = play(TRUMPET, [(3 * B, "C5", 0.3, 0.6), (3 * B + 0.31, "F5", 2.0 * B, 0.7), (7 * B, "A5", 4.2 * B, 0.65)], d, expr=[(0, 0.7), (7 * B, 0.85), (11 * B, 0.2)])
    b = play(TROMBONE, [(0, "D3", B, 0.7), (B, "F3", B, 0.75), (2 * B, "E3", B, 0.8), (3 * B, "F2", 2.8 * B, 0.85), (3 * B, "C3", 2.8 * B, 0.85), (6 * B, "C3", B, 0.8), (6 * B, "G2", B, 0.8), (7 * B, "F2", 4.6 * B, 0.9), (7 * B, "C3", 4.6 * B, 0.85)], d, expr=[(0, 0.8), (3 * B, 1), (11.5 * B, 0.35)])
    s = play(STRINGS, [(0, "D3", B, 0.7), (0, "A3", B, 0.7), (B, "F3", B, 0.7), (B, "A3", B, 0.7), (2 * B, "C3", B, 0.75), (2 * B, "G3", B, 0.75), (2 * B, "E4", B, 0.75)]
             + [(3 * B, n, 2.9 * B, 0.8) for n in ("F2", "F3", "A3", "C4", "F4", "A4")] + [(6 * B, n, B, 0.75) for n in ("C3", "G3", "Bb3", "E4")] + [(7 * B, n, 5.4 * B, 0.85) for n in ("F2", "F3", "C4", "A4", "F5")], d, expr=[(0, 0.6), (3 * B, 1), (6 * B, 0.7), (7 * B, 1), (12.5 * B, 0.1)])
    ha = play(HARP, [(3 * B + 0.045 * k, n, 2, 0.6) for k, n in enumerate(("F3", "A3", "C4", "F4", "A4", "C5", "F5", "A5"))] + [(7 * B + 0.045 * k, n, 3, 0.6) for k, n in enumerate(("F3", "C4", "F4", "A4", "C5", "F5", "A5", "C6"))], d)
    c = play(KIT, [(3 * B, 49, 3, 0.55), (7 * B, 57, 3, 0.6)], d)
    ch = play(CHOIR, [(7 * B, n, 4.8 * B, 0.6) for n in ("F3", "C4", "A4")], d, expr=[(0, 0.4), (8 * B, 0.9), (12 * B, 0.1)])
    return score(d, (t, 0.5), (h, 0.85), (tr, 0.4), (b, 0.5), (s, 0.7), (ha, 0.35), (c, 0.2), (ch, 0.3), wet=0.22)


@cue("defeat", -18, F, kbps=128)
def defeat(rng, i):
    """The motif goes down, C A D, and the light goes out. No mockery."""
    d = 8.6
    s = play(STRINGS, [(0, "C4", 1.05, 0.65), (0, "F3", 1.05, 0.6), (0, "A3", 1.05, 0.6), (1.05, "A3", 1.05, 0.62), (1.05, "E3", 1.05, 0.6), (1.05, "C3", 1.05, 0.6)] + [(2.1, n, 4.2, 0.6) for n in ("D2", "D3", "A3", "F3")], d, expr=[(0, 0.7), (1, 0.85), (2.3, 0.9), (4, 0.6), (6.3, 0.05)])
    c = play(CELLO, [(0, "C4", 1.05, 0.75), (1.05, "A3", 1.05, 0.75), (2.1, "D3", 3.4, 0.75)], d, expr=[(0, 0.8), (2.3, 1), (5.4, 0.1)])
    b = play(TUBULAR, [(2.1, "D4", 4, 0.5)], d)
    p = play(PIANO, [(2.1, "D2", 4, 0.5), (2.1, "D1", 4, 0.5), (4.1, "A4", 3, 0.3), (4.75, "D5", 3, 0.26)], d)
    t = play(TIMPANI, [(2.1, "D2", 2.4, 0.5)], d)
    return score(8.2, (s, 0.7), (c, 0.7), (b, 0.28), (p, 0.45), (t, 0.35), wet=0.26)


@cue("great-power", -19, F)
def great_power(rng, i):
    """A rank or a goal reached."""
    h = play(HARP, [(0.06 * k, n, 1.8, 0.6) for k, n in enumerate(("D4", "A4", "C5", "F5", "A5"))], 3.2)
    r = play(HORN, [(0.24, "D4", 1.1, 0.65), (0.24, "A3", 1.1, 0.6), (0.24, "F4", 1.1, 0.6)], 3.2, expr=[(0, 0.5), (0.7, 1), (1.4, 0.4)])
    return score(3.0, (h, 0.8), (r, 0.6))


@cue("pause", -24, F)
def pause(rng, i):
    v = play(VIBES, [(0, "A4", 0.5, 0.5), (0.13, "D4", 0.9, 0.5)], 1.4)
    return score(1.3, (v, 0.8), at="study")


@cue("resume", -24, F)
def resume(rng, i):
    v = play(VIBES, [(0, "D4", 0.5, 0.5), (0.13, "A4", 0.9, 0.5)], 1.4)
    return score(1.3, (v, 0.8), at="study")


# ------------------------------------------------------------------- alerts
# One signal for each danger. The ear learns them by their rhythm first:
# two strokes, a horn, a siren, a slow heart.

G = "alert"


@cue("attacked", -18, G)
def attacked(rng, i):
    """By land: two strokes, three times, and a low horn. One for each chevron
    that marches in at the edge of the screen, a second apart."""
    from cues_orders import drum

    beats = ((0, 1.0), (1.0, 0.85), (2.0, 0.6))
    d = mix(3.0, *[(drum(rng, h, 1.0), t + o, g * k) for t, k in beats for h, o, g in ((150, 0, 0.6), (112, 0.12, 1.0))])
    h = play(HORN, [(0.12, "D3", 0.6, 0.8), (1.12, "D3", 1.5, 0.85), (1.12, "Eb3", 1.5, 0.55)], 3.4, expr=[(0, 1), (1.2, 1), (2.0, 0.6), (2.7, 0.2)])
    return score(3.2, (d, 0.9), (h, 0.75))


@cue("skirmish", -25, G)
def skirmish(rng, i):
    """A few of them over the border: the same two strokes, once, muffled."""
    from cues_orders import drum

    d = lp(mix(0.9, (drum(rng, 150, 0.4), 0, 0.5), (drum(rng, 112, 0.4), 0.12, 1.0)), 900)
    return score(1.0, (d, 1.0), wet=0.16)


@cue("landing", -18, G)
def landing(rng, i):
    """By sea: a horn in the fog, two notes, and the water: a wave with every
    crest that rolls in at the edge of the screen (0.46, then every 1.85)."""
    from cues_war import wave

    d = 4.6
    sea = [(lp(wave(rng, 1.7, 900), 2400), max(0, t - 0.44), g, p) for t, g, p in ((0.46, 0.5, -0.25), (2.31, 0.42, 0.3), (4.0, 0.12, 0.0))]
    x = bal(d, (wide(ship_horn(rng, 146.83, 0.5), rng, 0.35), 0, 0.75), (wide(ship_horn(rng, 110.0, 1.3), rng, 0.35), 0.52, 0.9), (splash(rng, 1.5, 0.6), 0.3, 0.3), (splash(rng, 1.4, 0.4), 2.2, 0.18), *sea)
    return reverb(x * env([(0, 1), (3.6, 1), (d, 0)], d, 1)[: len(x), None], "field", 0.16)


# When the bombs drawn at the edge burst, lane by lane, and how far to the side
# (strike in src/client/hud/danger/DangerArt.ts).
BURSTS = ((0.52, 0.5), (0.75, 0.0), (1.23, -0.25), (1.33, 0.5), (1.57, -0.5), (1.8, 0.1), (2.28, -0.25), (2.38, 0.5), (2.63, -0.5), (2.85, 0.1), (3.33, -0.25))


def bursts(rng):
    """Far under the alarm: thuds, not blows."""
    return [(lp(blast(rng, 0.8, 0.1, 0.1, 72, 260, 0.3), 700), t, 0.26 * (1 - 0.18 * t), p) for t, p in BURSTS]


@cue("air-raid", -19, G)
def air_raid(rng, i):
    """By air: a hand-turned siren, far off, once, and under it the bombs that
    burst along the edge of the screen, each at its own moment."""
    d = 3.9
    f = ramp([(0, 130), (0.85, 392), (1.9, 415), (d, 150)], d, True)
    x = harmonics(f, [1, 0.55, 0.4, 0.22, 0.14, 0.08], d)
    x = lp(norm(x) * (0.86 + 0.14 * np.sin(2 * np.pi * 11 * T(d))), 1350, 1) * env([(0, 0), (0.6, 0.85), (2.0, 1), (d, 0)], d, 1.4)
    t = play(TIMPANI, [(0, "D2", 0.8, 0.7), (0.76, "D2", 1.2, 0.8)], d)
    y = bal(d, (st(x), 0, 0.85), (t, 0, 0.45), *bursts(rng))
    return reverb(y, "field", 0.2)


def dread(rng, beats, deep, dur, choir):
    """Nuclear: no siren. A slow heart, strings too close, a gong. The heart
    beats with the light at the edge of the screen: every other beat on its
    pulse, the last ones as it draws back."""
    pace = np.pi / 5.2
    fade = lambda k: 1 if k < beats - 3 else (0.85, 0.7, 0.55)[k - beats + 3]
    t = play(TIMPANI, [(k * pace + o, "D2", 0.5, v * fade(k)) for k in range(beats) for o, v in ((0, 0.95), (0.17, 0.55))], dur)
    s = play(TREMOLO, [(0, "D3", dur - 1.2, 0.8), (0, "Eb3", dur - 1.2, 0.75), (0, "A2", dur - 1.2, 0.7)], dur, expr=[(0, 0.25), (dur * 0.45, 1), (dur - 1.0, 0.15)])
    h = play(TROMBONE, [(0, "D2" if deep else "D3", dur - 1.6, 0.8), (0, "Ab2" if deep else "Ab3", dur - 1.6, 0.7)], dur, expr=[(0, 0.3), (dur * 0.4, 1), (dur - 1.3, 0.2)])
    gong = lp(metal(62, rng, dur, dur * 1.3, 0.75), 900) * env([(0, 0), (0.05, 1), (dur, 0.3)], dur, 1)
    parts = [(t, 0.85), (s, 0.6), (h, 0.6), (norm(gong), 0.4)]
    if choir:
        parts.append((play(CHOIR, [(0.2, "D3", dur - 1.6, 0.8), (0.2, "A3", dur - 1.6, 0.7), (0.2, "Eb4", dur - 1.6, 0.6)], dur, expr=[(0, 0.2), (dur * 0.5, 1), (dur - 1.2, 0.1)]), 0.5))
    return score(dur, *parts, wet=0.24)


@cue("nuclear-atom", -17, G)
def nuclear_atom(rng, i):
    return dread(rng, 5, False, 4.6, False)


@cue("nuclear-hydrogen", -16, G)
def nuclear_hydrogen(rng, i):
    return dread(rng, 7, True, 5.4, False)


@cue("nuclear-mirv", -15, G)
def nuclear_mirv(rng, i):
    return dread(rng, 9, True, 6.4, True)


@cue("carrier-near", -20, G)
def carrier_near(rng, i):
    x = bal(3.0, (ship_horn(rng, 73.42, 1.8, 0.09), 0, 0.95), (ship_horn(rng, 110.0, 1.6), 0.08, 0.35), (rumble(rng, 2.6, 160, env([(0, 0), (0.7, 1), (2.6, 0)], 2.6)), 0.1, 0.3))
    return reverb(wide(x, rng, 0.35), "field", 0.2)


@cue("blockade", -20, G)
def blockade(rng, i):
    """The port is shut: a chain drawn tight, link by link for as long as it
    slides along the edge of the screen, a bell that nobody answers."""
    ch = np.zeros(n_of(3.4))
    t = 0.0
    while t < 3.1:
        c = norm(lp(metal(rng.uniform(700, 1100), rng, 0.14, 0.09, 0.5), 3600)) * rng.uniform(0.4, 1) * (1 if t < 0.7 else 0.45 * (1 - t / 3.6))
        j = int(t * SR)
        m = min(len(c), len(ch) - j)
        ch[j : j + m] += c[:m]
        t += rng.uniform(0.06, 0.09) if t < 0.7 else rng.uniform(0.2, 0.34)
    b = norm(brass(587.33, rng, 1.4, 1.2, 0.4))
    x = bal(3.6, (ch, 0, 0.5), (b, 0.55, 0.5), (b, 0.95, 0.35), (lapping(rng, 3.0, 1.4), 0.2, 0.25))
    return reverb(wide(x, rng, 0.35), "hall", 0.16)


@cue("notice", -25, G)
def notice(rng, i):
    """Something to read, nothing to fear."""
    v = play(VIBES, [(0, "D5", 0.6, 0.45), (0.1, "G5", 0.9, 0.42)], 1.4)
    return score(1.3, (v, 0.8), at="study", wet=0.16)


@cue("bad-news", -22, G)
def bad_news(rng, i):
    p = play(PIZZ, [(0, "A3", 0.4, 0.75), (0.16, "F3", 0.4, 0.75), (0.32, "D3", 0.8, 0.8)], 1.6)
    c = play(CLARINET, [(0.32, "D3", 0.5, 0.45)], 1.6)
    return score(1.5, (p, 0.8), (c, 0.3), at="study", wet=0.2)


# -------------------------------------------------------------------- peace
# Not an alliance: two armies that stop. A flute alone, where the war had
# drums; the bells answer when it is signed. Always on the bright side, F.


@cue("peace-asked", -21, F)
def peace_asked(rng, i):
    """They offer peace: the drum far off stops, a flute asks."""
    from cues_orders import drum

    d = mix(0.9, (far(drum(rng, 112, 0.6), 0.4), 0, 0.7), (far(drum(rng, 112, 0.6), 0.5), 0.3, 0.45))
    f = play(FLUTE, [(0.55, "C5", 0.42, 0.62), (0.97, "F5", 0.42, 0.66), (1.39, "G5", 1.3, 0.62)], 3.6, expr=[(0, 0.6), (1.5, 1), (2.8, 0.1)])
    h = play(HARP, [(0.55, "F3", 1.6, 0.5), (1.39, "C4", 1.6, 0.45), (1.47, "E4", 1.6, 0.42)], 3.6)
    return score(3.2, (d, 0.4), (f, 0.75), (h, 0.5))


@cue("peace-sent", -24, F)
def peace_sent(rng, i):
    """Our offer leaves: a sheet folded, and the first two notes."""
    f = play(FLUTE, [(0.22, "C5", 0.36, 0.55), (0.58, "F5", 0.9, 0.55)], 2.2, expr=[(0, 0.7), (0.7, 0.95), (1.5, 0.1)])
    p = mix(0.5, (paper(0.2, rng, 1500, 5600, 90) * np.hanning(n_of(0.2)), 0, 0.7), (paper(0.14, rng, 1300, 4800, 90) * np.hanning(n_of(0.14)), 0.2, 0.5))
    return score(1.9, (f, 0.75), (p, 0.22), at="study", wet=0.2)


@cue("peace-signed", -18.5, F, kbps=128)
def peace_signed(rng, i):
    """The guns stop. The flute's question gets its answer, and far away,
    in two towns, the bells begin."""
    d = 7.2
    from cues_ui import stamp

    f = play(FLUTE, [(0.1, "C5", 0.4, 0.62), (0.5, "F5", 0.4, 0.66), (0.9, "A5", 1.7, 0.7)], d, expr=[(0, 0.7), (1.0, 1), (2.8, 0.15)])
    h = play(HARP, [(0.9 + 0.07 * k, n, 2.4, 0.55) for k, n in enumerate(("F2", "C3", "F3", "A3", "C4", "F4", "A4"))], d)
    s = play(STRINGS, [(0.9, n, 3.6, 0.6) for n in ("F2", "C3", "A3", "F4")] + [(0.9, "Bb3", 1.1, 0.5), (2.0, "C4", 2.5, 0.55)], d, expr=[(0, 0.2), (1.9, 0.9), (3.2, 0.75), (5.0, 0.05)])
    r = play(HORN, [(0.9, "F3", 2.4, 0.55), (0.9, "C4", 2.4, 0.5)], d, expr=[(0, 0.3), (1.6, 0.85), (3.4, 0.1)])
    near = play(TUBULAR, [(1.5 + 0.62 * k, n, 2.0, 0.42 - 0.03 * k) for k, n in enumerate(("F4", "C4", "F4", "C4", "F4", "C4"))], d)
    off = play(TUBULAR, [(1.86 + 0.74 * k, n, 2.0, 0.34 - 0.03 * k) for k, n in enumerate(("A4", "G4", "A4", "G4", "A4"))], d)
    return score(6.8, (st(stamp(rng)), 0.42), (f, 0.62), (h, 0.5), (s, 0.6), (r, 0.42), (far(near, 0.35), 0.34), (far(off, 0.5), 0.24), wet=0.26)


@cue("peace-refused", -21, F)
def peace_refused(rng, i):
    """The flute asks, two strokes of the drum answer."""
    from cues_orders import drum

    f = play(FLUTE, [(0, "C5", 0.3, 0.58), (0.3, "F5", 0.26, 0.6)], 1.6)
    d = mix(1.2, (drum(rng, 138, 1.0), 0.6, 0.8), (drum(rng, 104, 0.8), 0.74, 1.0))
    p = play(BASSOON, [(0.74, "D3", 0.6, 0.55)], 1.8)
    return score(1.8, (f, 0.6), (d, 0.75), (p, 0.35))


@cue("peace-expired", -25, F)
def peace_expired(rng, i):
    """Nobody answered: the same two notes, fading, and the sheet put away."""
    f = play(FLUTE, [(0, "F5", 0.4, 0.5), (0.4, "C5", 1.0, 0.45)], 2.2, expr=[(0, 0.8), (0.5, 0.6), (1.5, 0.05)])
    return score(1.9, (f, 0.7), (at(paper(0.26, rng, 1200, 4400, 90) * np.hanning(n_of(0.26)), 1.0), 0.16), at="study", wet=0.24)


@cue("peace-over", -20, F)
def peace_over(rng, i):
    """Four minutes gone: a last bell, and the drums come back."""
    from cues_orders import drum

    b = play(TUBULAR, [(0, "F4", 2.2, 0.45)], 3.6)
    ts = np.cumsum(np.concatenate([[0.7], np.linspace(0.085, 0.055, 13)]))
    roll = mix(3.0, *[(drum(rng, 150, 1.0, 0.22), t, 0.1 + 0.03 * k) for k, t in enumerate(ts)], (drum(rng, 150, 0.9), ts[-1] + 0.1, 0.6), (drum(rng, 108, 0.6), ts[-1] + 0.23, 1.0))
    h = play(HORN, [(ts[-1] + 0.1, "D3", 0.9, 0.62), (ts[-1] + 0.1, "A3", 0.9, 0.55)], 3.6, expr=[(0, 0.6), (ts[-1] + 0.2, 1), (ts[-1] + 1.0, 0.2)])
    return score(3.4, (far(b, 0.25), 0.5), (roll, 0.7), (h, 0.5))


# When each canopy drawn at the edge opens, and how far to the side (standing()
# in src/client/hud/danger/DangerArt.ts).
CANOPIES = ((0.05, 0.3), (0.09, -0.5), (0.3, -0.7), (0.37, 0.35), (0.61, -0.4), (0.76, 0.1), (0.86, 0.5), (0.94, 0.7), (1.29, 0.6), (1.35, -0.2), (1.47, -0.7), (1.8, -0.1), (1.94, -0.45))


@cue("airborne", -18.5, G)
def airborne(rng, i):
    """From the sky, troops: engines that fill the air, a muted trumpet coming
    down, three notes, the way they do, and the canopies that open one after
    the other at the edge of the screen."""
    from cues_war import pop

    d = 4.6
    e = env([(0, 0), (1.3, 1), (2.6, 0.75), (d, 0)], d, 1.4)
    p = sum(propeller(rng, d, hz=h) for h in (47, 53, 61)) * e
    m = play(MUTED, [(0.35, "A4", 0.26, 0.75), (0.63, "F4", 0.26, 0.75), (0.91, "D4", 0.8, 0.8)], d, expr=[(0, 1), (1.0, 1), (1.7, 0.3)])
    w = play(TROMBONE, [(0.91, "D3", 0.8, 0.6)], d, expr=[(0, 1), (1.0, 1), (1.7, 0.2)])
    t = play(TIMPANI, [(0.35, "A2", 0.3, 0.6), (0.91, "D2", 1.2, 0.85)], d)
    c = bal(d, *[(pop(rng, rng.uniform(0.9, 1.4)), o, rng.uniform(0.5, 1), s) for o, s in CANOPIES])
    return score(4.4, (wide(norm(p), rng, 0.6), 0.62), (m, 0.6), (w, 0.35), (t, 0.6), (c, 0.3), at="field", wet=0.2)


@cue("salvo", -19, G)
def salvo(rng, i):
    """Missiles on their way from the sea: a sonar that quickens, then their
    bursts along the edge of the screen."""
    from cues_orders import sonar

    ts = (0, 0.62, 1.05, 1.34, 1.57)
    x = mix(3.6, *[(sonar(rng, 587.33 if k < 4 else 783.99, 1.1), t, 0.3 + 0.1 * k) for k, t in enumerate(ts)])
    t = play(TIMPANI, [(1.57, "D2", 1.2, 0.85)], 3.6)
    h = play(HORN, [(1.57, "D3", 0.9, 0.75), (1.57, "Eb3", 0.9, 0.5)], 3.6, expr=[(0, 1), (1.7, 1), (2.6, 0.2)])
    b = bal(3.6, *bursts(rng))
    return score(3.6, (x, 0.75), (t, 0.7), (h, 0.6), (b, 0.35), wet=0.2)
