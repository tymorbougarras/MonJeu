"""The music of the map room. Everything is in D minor or its bright side,
F major, and grows from one motif, D A C. Nothing here has a beat to nod to:
the player thinks for an hour over it. Two pieces are for wartime, and one
goes with the film of the game.

python3 music.py [names]"""

import os
import subprocess
import sys
from multiprocessing import Pool

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dsp import SR, bell_eq, hp, loudness, lp, n_of, reverb, st, tilt  # noqa: E402
from orch import *  # noqa: E402,F403

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "../../../resources/sounds/sov/music"))
WAV = "/tmp/snd/wav/music"

QUAL = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "m7": (0, 3, 7, 10), "M7": (0, 4, 7, 11), "sus": (0, 5, 7), "2": (0, 2, 7), "m9": (0, 3, 7, 14), "6": (0, 4, 7, 9)}
PC = {"C": 0, "C#": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "Ab": 8, "A": 9, "Bb": 10, "B": 11}


def chord(name):
    """'Bb', 'Gm7', 'F/A' to (pitch classes, bass)."""
    body, _, bass = name.partition("/")
    root = body[:2] if len(body) > 1 and body[1] in "b#" else body[:1]
    q = QUAL[body[len(root):]]
    r = PC[root]
    return [(r + k) % 12 for k in q], PC[bass] if bass else r


def lead(chords, lo=53, hi=74, voices=4):
    """Voicings where each hand moves as little as it can."""
    out, prev = [], None
    for c in chords:
        pcs, _ = chord(c)
        pool = [p for p in range(lo, hi + 1) if p % 12 in pcs]
        best = None
        for s in range(len(pool) - voices + 1):
            v = pool[s : s + voices]
            if len({p % 12 for p in v}) < min(len(pcs), voices):
                continue
            cost = abs(np.mean(v) - (lo + hi) / 2) if prev is None else sum(abs(a - b) for a, b in zip(v, prev)) + 0.15 * abs(np.mean(v) - (lo + hi) / 2)
            if best is None or cost < best[0]:
                best = (cost, v)
        prev = best[1] if best else pool[:voices]
        out.append(prev)
    return out


class Piece:
    def __init__(self, name, bpm, meter, bars, seed):
        self.beat = 60 / bpm
        self.bar = self.beat * meter
        self.meter = meter
        self.bars = bars
        self.dur = self.bar * bars + 6
        self.rng = np.random.default_rng(seed)
        self.dry = np.zeros((n_of(self.dur + 5), 2))
        self.sent = np.zeros((n_of(self.dur + 5), 2))
        self.log = []

    def t(self, bar, beat=0.0):
        """No one plays on a grid: the pulse breathes over four bars."""
        b = bar + beat / self.meter
        return 0.3 + b * self.bar + 0.05 * np.sin(b * np.pi / 2)

    def add(self, program, notes, gain, pan=0.0, expr=None, wet=0.32, human=0.012, soft=None):
        """`gain`: dB, against the tune. Every player is first brought to the
        same loudness: a sampled clarinet shouts over a sampled harp."""
        if not notes:
            return
        ev = []
        for a, p, l, v in notes:
            ev.append((max(0, a + self.rng.normal(0, human)), midi(p), l, float(np.clip(v + self.rng.normal(0, 0.03), 0.05, 1))))
        y = play(program, ev, self.dur, expr=expr)
        y = st(y)
        if soft:
            y = lp(y, soft, 1)
        y = y * 10 ** ((gain - 24 - loudness(y, 3.0)) / 20)
        a = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * np.sqrt(2)
        k = min(len(y), len(self.dry))
        self.dry[:k] += y[:k] * a
        self.sent[:k] += y[:k] * a * wet

    # -- players ------------------------------------------------------------
    def pad(self, start, chords, program, gain, vel=0.45, lo=53, hi=74, voices=4, every=1, pan=0.0, swell=(0.45, 0.9), **k):
        notes, expr = [], []
        for i, v in enumerate(lead(chords, lo, hi, voices)):
            a = self.t(start + i * every)
            for p in v:
                notes.append((a, p, self.bar * every * 1.03, vel))
        n = len(chords) * every
        for i in range(0, n + 1, 2):
            expr.append((self.t(start + i), swell[0] if (i // 2) % 2 == 0 else swell[1]))
        expr = [(0, 0)] + expr + [(self.t(start + n) + 1.5, 0.05)] if start == 0 else [(0, 0.05), (max(0.01, self.t(start) - 0.4), 0.15)] + expr + [(self.t(start + n) + 1.5, 0.05)]
        self.add(program, notes, gain, pan, expr, **k)

    def bass(self, start, chords, program, gain, vel=0.5, every=1, octave=36, beats=None, **k):
        notes = []
        for i, c in enumerate(chords):
            _, b = chord(c)
            p = octave + b if b < 9 else octave + b - 12
            for at_ in beats or (0,):
                notes.append((self.t(start + i * every, at_), p, self.bar * every * (0.98 if beats is None else 0.4), vel * (1 if at_ == 0 else 0.75)))
        self.add(program, notes, gain, **k)

    def arp(self, start, chords, program, gain, pattern, step, vel=0.42, lo=48, hi=79, voices=5, ring=1.9, skip=0.0, **k):
        """`pattern`: which voice on each step (None: silence)."""
        notes = []
        for i, v in enumerate(lead(chords, lo, hi, voices)):
            for s, w in enumerate(pattern):
                if w is None or (s and self.rng.random() < skip):
                    continue
                acc = 1.0 if s == 0 else 0.8 + 0.1 * np.sin(s)
                notes.append((self.t(start + i, s * step), v[w % len(v)] + 12 * (w // len(v)), ring, vel * acc))
        self.add(program, notes, gain, **k)

    def tune(self, start, text, program, gain, vel=0.55, shift=0, legato=1.02, pan=0.0, **k):
        """'D4:1.5 A4:1.5 C5:1 | …'; r is a rest. Each phrase swells."""
        notes, expr = [], [(0, 0.4)]
        for i, bar in enumerate(text.split("|")):
            b = 0.0
            for tok in bar.split():
                n, _, l = tok.partition(":")
                l = float(l or 1)
                if n != "r":
                    self.log.append((start + i, b, midi(n) + shift, l))
                    notes.append((self.t(start + i, b), midi(n) + shift, l * self.beat * legato, vel * (1.05 if b == 0 else 0.95)))
                b += l
            if i % 4 == 0:
                expr.append((self.t(start + i), 0.6))
            if i % 4 == 2:
                expr.append((self.t(start + i), 0.95))
        self.add(program, notes, gain, pan, expr, **k)


def ends(p, tail=5.0):
    """Lets the last chord die, then stops."""
    n = n_of(p.bar * p.bars + tail)
    x = (p.dry + reverb(p.sent, "hall", 1.0)[: len(p.sent)] - p.sent)[:n]
    k = n_of(tail * 0.8)
    x[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.5
    return x


# ------------------------------------------------------------------ pieces

A1 = ["Dm", "Bb", "F", "C", "Gm", "Dm/A", "Bb", "Asus"]
A2 = ["Dm", "Bb", "F", "C", "Gm", "F/A", "Bb", "A"]
B1 = ["F", "C/E", "Dm", "Am", "Bb", "F/A", "Gm", "A"]
TA1 = "D4:1.5 A4:1.5 C5:1 | Bb4:3 A4:1 | A4:1.5 F4:1.5 G4:1 | G4:3 r:1 | G4:1.5 D5:1.5 Bb4:1 | A4:3 F4:1 | F4:1 G4:1 A4:1 Bb4:1 | A4:3.5 r:.5"
TA2 = "D4:1.5 A4:1.5 C5:1 | Bb4:3 A4:1 | A4:1.5 F4:1.5 G4:1 | G4:3 r:1 | G4:1.5 D5:1.5 E5:1 | F5:3 E5:1 | D5:2 C5:1 Bb4:1 | A4:3.5 r:.5"
TB = "C5:2 A4:1 C5:1 | G4:3 C5:1 | D5:2 C5:1 A4:1 | C5:3 r:1 | Bb4:1.5 D5:1.5 F5:1 | C5:3 A4:1 | Bb4:2 A4:1 G4:1 | A4:3.5 r:.5"


def menu():
    """La salle des cartes: a lamp, a harp, then the whole room."""
    p = Piece("menu", 66, 4, 36, 1)
    arp = [0, 1, 2, 3, 4, 3, 2, 1]
    ch = A1 + A2 + B1 + A2 + ["Dm", "Bb", "Dm", "Dm"]
    p.arp(0, ch[:35], HARP, -6, arp, 0.5, 0.44, pan=-0.25, skip=0.06)
    p.pad(0, ch[:8], SLOW_STRINGS, -11, 0.4, swell=(0.3, 0.7))
    p.pad(8, ch[8:], SLOW_STRINGS, -6, 0.5)
    p.bass(4, ch[4:], CELLO, -8, 0.45)
    p.bass(16, ch[16:], BASS, -11, 0.4, octave=24)
    p.tune(4, " | ".join(TA1.split("|")[4:]), CLARINET, -6, 0.42, pan=0.2)
    p.tune(8, TA2, CELLO, 0, 0.58, pan=0.15)
    p.tune(16, TB, HORN, 0, 0.5, pan=-0.1, soft=2600)
    p.tune(24, TA2, HORN, -7, 0.45, shift=-12, soft=2200)
    p.tune(24, TA2, FLUTE, -3, 0.45, pan=0.25)
    p.arp(16, ch[16:32], CELESTA, -14, [None, None, 4, None, None, None, 6, None], 0.5, 0.3, pan=0.35)
    p.add(TIMPANI, [(p.t(b), "D2" if b != 16 else "F2", 2.5, 0.28) for b in (8, 16, 24, 32)], -12)
    p.tune(32, "D4:1.5 A4:1.5 C5:1 | F5:4 | D5:4 | r:4", CELESTA, -8, 0.4)
    return ends(p)


def borders():
    """Frontières tranquilles: three in a bar, clarinet and harp."""
    p = Piece("borders", 84, 3, 64, 2)
    a = ["F", "F", "Dm7", "Dm7", "BbM7", "BbM7", "C", "C"]
    b = ["F/A", "F/A", "Bb", "Bb", "Gm7", "Gm7", "Csus", "C"]
    c = ["Dm", "Dm", "Am", "Am", "Bb", "F/A", "Gm7", "C"]
    ch = a + b + a + b + c + c + a + ["F/A", "Bb", "C", "C", "F", "F", "F", "F"]
    p.arp(0, ch[:62], HARP, -4, [0, 2, 3, 4, 3, 2], 0.5, 0.4, pan=-0.2, skip=0.08)
    p.pad(8, ch[8:62], SLOW_STRINGS, -8, 0.42, lo=55, hi=76)
    p.bass(16, ch[16:62], PIZZ, -7, 0.42)
    t1 = "r:3 | A4:2 C5:1 | F4:3 | r:1 G4:1 A4:1 | Bb4:2 A4:1 | F4:3 | G4:2 A4:1 | G4:3"
    t2 = "C5:2 A4:1 | F4:3 | D5:2 Bb4:1 | F4:3 | G4:1 A4:1 Bb4:1 | D5:2 Bb4:1 | C5:3 | r:3"
    t3 = "D4:1 A4:1 C5:1 | D5:3 | C5:2 E5:1 | A4:3 | Bb4:1 C5:1 D5:1 | C5:2 A4:1 | Bb4:1 A4:1 G4:1 | G4:3"
    p.tune(16, t1, CLARINET, -2, 0.48, pan=0.2)
    p.tune(24, t2, CLARINET, -2, 0.5, pan=0.2)
    p.tune(32, t3, OBOE, -3, 0.42, pan=-0.25)
    p.tune(40, t3, VIOLA, -1, 0.5, pan=0.1)
    p.tune(48, t1, FLUTE, -2, 0.46, pan=0.25)
    p.tune(56, "C5:2 A4:1 | D5:2 Bb4:1 | C5:3 | G4:3 | A4:3 | r:3 | r:3 | r:3", CLARINET, -4, 0.42, pan=0.2)
    p.arp(40, ch[40:56], CELESTA, -14, [None, None, 5, None, None, 6], 0.5, 0.28, pan=0.35)
    return ends(p)


def chancery():
    """La chancellerie, la nuit: a piano, a clock's pace, strings behind."""
    p = Piece("chancery", 58, 4, 32, 3)
    a = ["Dm9", "BbM7", "F", "C2", "Gm7", "Dm", "BbM7", "Asus"]
    b = ["Bb", "C", "Am7", "Dm", "Gm7", "C", "F", "A"]
    ch = a + a + b + a[:6] + ["Dm9", "Dm"]
    left = [0, 2, 3, 4, 2, 3]
    p.arp(0, ch[:31], PIANO, -7, [0, 1, 2, 3, None, 2, 1, None], 0.5, 0.34, lo=43, hi=69, ring=2.6, pan=-0.12, skip=0.05, soft=4200)
    p.bass(0, ch, PIANO, -9, 0.36, octave=36, soft=2600)
    t1 = "r:2 A4:1 C5:1 | D5:3 r:1 | r:1 C5:1 A4:1 F4:1 | G4:3 r:1 | r:2 Bb4:1 D5:1 | F5:2 E5:1 D5:1 | A4:3 r:1 | r:4"
    t2 = "D5:2 F5:1 D5:1 | E5:3 C5:1 | C5:1.5 E5:1.5 G5:1 | F5:3 r:1 | D5:1 Bb4:1 G4:1 Bb4:1 | C5:2 E5:2 | A4:3 C5:1 | C#5:3 r:1"
    p.tune(0, t1, PIANO, 0, 0.44, legato=1.6, soft=4600, pan=0.12)
    p.tune(8, t1, PIANO, 0, 0.46, legato=1.6, soft=4600, pan=0.12)
    p.tune(16, t2, PIANO, 0, 0.5, legato=1.6, soft=4800, pan=0.12)
    p.tune(24, " | ".join(t1.split("|")[:6]) + " | D5:4 | r:4", PIANO, -2, 0.4, legato=1.6, soft=4200, pan=0.12)
    p.pad(8, ch[8:31], SLOW_STRINGS, -9, 0.4)
    p.tune(16, "r:4 | r:4 | r:4 | A3:4 | Bb3:4 | G3:4 | A3:4 | E3:4", CELLO, -6, 0.45, pan=0.25)
    p.pad(24, ch[24:31], CHOIR, -15, 0.3, soft=1800)
    return ends(p)


def open_sea():
    """Le grand large: long chords, a horn far away, small lights."""
    p = Piece("open-sea", 60, 4, 32, 4)
    a = ["BbM7", "F/A", "Gm7", "Dm", "BbM7", "C", "Dm", "Am7"]
    b = ["F", "C/E", "Dm", "BbM7", "F/A", "Gm7", "C", "C"]
    ch = a + b + a + ["F", "C/E", "Dm", "BbM7", "Gm7", "C", "F", "F"]
    p.pad(0, ch, SLOW_STRINGS, -3, 0.46, lo=50, hi=72)
    p.pad(8, ch[8:31], CHOIR, -11, 0.32, lo=57, hi=76, soft=2000)
    p.bass(0, ch, CELLO, -7, 0.42)
    p.arp(0, ch[:31], HARP, -5, [0, None, 2, None, 4, None, 5, 3], 0.5, 0.36, pan=-0.3, ring=2.8, skip=0.12)
    p.arp(4, ch[4:31], VIBES, -14, [None, 5, None, None, None, 6, None, None], 0.5, 0.28, pan=0.35, ring=2.5)
    p.tune(8, "C5:3 A4:1 | G4:4 | F4:1 A4:1 D5:2 | C5:3 A4:1 | C5:2 F5:2 | D5:3 Bb4:1 | C5:4 | r:4", HORN, -1, 0.44, pan=0.1, soft=2000, wet=0.5)
    p.tune(16, "D4:1.5 A4:1.5 C5:1 | C5:4 | Bb4:2 D5:2 | A4:4 | D4:1.5 A4:1.5 D5:1 | E5:4 | F5:3 E5:1 | C5:4", FLUTE, -1, 0.44, pan=-0.15, wet=0.45)
    p.tune(24, "A4:3 C5:1 | G4:4 | F4:1 A4:1 D5:2 | F5:4 | D5:2 Bb4:2 | C5:4 | A4:4 | r:4", HORN, -2, 0.44, pan=0.1, soft=2000, wet=0.5)
    return ends(p)


def staff():
    """L'état-major: pizzicato that walks, drums under the carpet, horns that
    say the motif without shouting it."""
    p = Piece("staff", 92, 4, 48, 5)
    a = ["Dm", "Dm", "Bb", "Bb", "Gm", "Gm", "A", "A"]
    b = ["Dm", "F/C", "Bb", "Gm", "Dm/A", "Bb", "Gm", "A"]
    ch = a + a + b + a + b + ["Dm", "Dm", "Bb", "Bb", "Gm", "A", "Dm", "Dm"]
    walk = [0, None, 0, 2, None, 0, 3, None]
    p.arp(0, ch[:47], PIZZ, -2, walk, 0.5, 0.5, lo=38, hi=57, voices=4, ring=0.35, pan=-0.15, skip=0.04)
    p.arp(8, ch[8:46], CELLO, -7, [0, 0, None, 0, 0, None, 0, 1], 0.5, 0.42, lo=38, hi=57, voices=3, ring=0.2, pan=0.2)
    p.pad(8, ch[8:47], TREMOLO, -11, 0.4, lo=57, hi=74, voices=3, swell=(0.25, 0.75))
    p.pad(16, ch[16:47], SLOW_STRINGS, -8, 0.45)
    drum = [(p.t(b, k), m, 0.6, v) for b in range(4, 47) for k, m, v in ((0, "D2", 0.34), (2.5, "D2", 0.2), (3, "A1" if b % 4 == 3 else "D2", 0.24))]
    p.add(TIMPANI, drum, -9, soft=900)
    p.tune(16, "D4:3 A4:1 | C5:4 | Bb4:3 A4:1 | G4:4 | A4:3 F4:1 | D4:2 F4:2 | G4:2 Bb4:2 | A4:4", HORN, 0, 0.52, soft=2400)
    p.tune(24, "r:4 | D5:2 C5:2 | D5:4 | r:4 | r:4 | Bb4:2 G4:2 | C#5:4 | r:4", VIOLA, -3, 0.5, pan=0.25)
    p.tune(32, "D4:3 A4:1 | C5:4 | D5:3 C5:1 | Bb4:4 | A4:3 F4:1 | F4:2 D5:2 | Bb4:2 G4:2 | A4:4", HORN, 0, 0.56, soft=2600)
    p.tune(32, "D3:4 | C3:4 | Bb2:4 | G2:4 | A2:4 | Bb2:4 | G2:4 | A2:4", TROMBONE, -9, 0.45, soft=1400)
    p.tune(40, "D4:3 A4:1 | C5:4 | Bb4:4 | r:4 | G4:4 | A4:4 | D4:4 | r:4", CLARINET, -5, 0.42)
    return ends(p, 4)


def long_front():
    """Le front long: a slow march nobody wanted, and still a song in it."""
    p = Piece("long-front", 70, 4, 36, 6)
    a = ["Dm", "Gm/D", "Dm", "Asus", "Bb", "F", "Gm", "A"]
    b = ["F", "C", "Gm", "Dm", "Bb", "Gm", "A", "A"]
    ch = a + a + b + a + ["Dm", "Gm/D", "Dm", "Dm"]
    p.pad(0, ch, SLOW_STRINGS, -3, 0.46, lo=48, hi=69)
    p.bass(0, ch, CELLO, -6, 0.45)
    p.bass(8, ch[8:35], BASS, -10, 0.42, octave=24)
    beat = [(p.t(b, k), 41, 0.4, v) for b in range(2, 34) for k, v in ((0, 0.4), (2, 0.26), (3, 0.2), (3.5, 0.16))]
    p.add(TAIKO, [(a_, 45, l, v) for a_, _, l, v in beat], -11, soft=520)
    p.tune(8, "A4:3 F4:1 | G4:2 Bb4:2 | A4:4 | G4:2 A4:2 | D5:3 C5:1 | A4:4 | Bb4:2 G4:2 | A4:4", CELLO, 0, 0.55, pan=0.15)
    p.tune(16, "C5:3 A4:1 | G4:4 | Bb4:3 D5:1 | A4:4 | D5:2 F5:2 | D5:2 Bb4:2 | C#5:4 | A4:4", HORN, 0, 0.52, soft=2400, pan=-0.1)
    p.tune(24, "A4:3 F4:1 | G4:2 Bb4:2 | A4:4 | G4:2 A4:2 | D5:3 C5:1 | A4:4 | Bb4:2 G4:2 | A4:4", VIOLA, -1, 0.52, pan=0.2)
    p.tune(24, "F5:3 D5:1 | D5:4 | F5:4 | D5:4 | F5:3 E5:1 | C5:4 | D5:4 | C#5:4", OBOE, -8, 0.4, pan=-0.25)
    p.arp(16, ch[16:34], HARP, -7, [0, None, 2, None, 3, None, 4, None], 0.5, 0.34, pan=-0.3, ring=2.2)
    p.tune(32, "D4:1.5 A4:1.5 C5:1 | Bb4:4 | A4:4 | r:4", HORN, -5, 0.4, soft=1800, wet=0.5)
    return ends(p)


def film():
    """The film of a game: a whole war in thirty seconds. Twelve bars, cut by
    the picture, then the F that the motif was waiting for on the last map. It
    starts alone and gains a player every two bars."""
    p = Piece("film", 96, 4, 12, 7)
    lead_in = 0.3
    p.t = lambda bar, beat=0.0: lead_in + (bar + beat / 4) * p.bar  # the picture is cut on it: no breathing
    ch = ["Dm", "Dm", "Bb", "F", "Gm", "Dm/A", "Bb", "C", "Dm", "Bb", "Gm", "C"]
    n = len(ch)
    p.arp(0, ch, HARP, -5, [0, 1, 2, 3, 4, 3, 2, 1], 0.5, 0.44, pan=-0.25)
    p.arp(2, ch[2:], PIZZ, -5, [0, None, 0, 2, 0, None, 3, 2], 0.5, 0.5, lo=38, hi=57, voices=4, ring=0.32, pan=-0.12)
    p.arp(4, ch[4:], CELLO, -6, [0, 0, 1, 0, 0, 0, 1, 2], 0.5, 0.46, lo=38, hi=57, voices=3, ring=0.2, pan=0.2)
    p.pad(2, ch[2:], SLOW_STRINGS, -6, 0.48, swell=(0.5, 0.85))
    p.pad(6, ch[6:], TREMOLO, -10, 0.45, lo=60, hi=79, voices=3)
    p.pad(8, ch[8:], CHOIR, -13, 0.4, lo=57, hi=74, soft=2200)
    drum = [(p.t(b, k), m, 0.5, v) for b in range(4, n) for k, m, v in ((0, "D2", 0.36 + 0.02 * b), (1.5, "D2", 0.2), (2.5, "D2", 0.24), (3, "A1", 0.26 + 0.01 * b))]
    p.add(TIMPANI, drum, -9, soft=1000)
    p.tune(0, "D4:1.5 A4:1.5 C5:1 | A4:4 | D4:1.5 F4:1.5 Bb4:1 | A4:4", HORN, -2, 0.48, soft=2200)
    p.tune(4, "G4:1.5 D5:1.5 Bb4:1 | A4:3 F4:1 | D5:1.5 F5:1.5 D5:1 | E5:4", VIOLA, -1, 0.55, pan=0.2)
    p.tune(6, "D4:2 F4:2 | G4:4", HORN, -4, 0.5, soft=2200, pan=-0.1)
    p.tune(8, "D4:1.5 A4:1.5 C5:1 | D5:3 C5:1 | Bb4:1.5 D5:1.5 G5:1 | E5:4", HORN, 1, 0.6, soft=3000)
    p.tune(8, "D3:4 | Bb2:4 | G2:4 | C3:4", TROMBONE, -7, 0.5, soft=1600)
    e = p.t(n)
    p.add(STRINGS, [(e, x, 3.6, 0.7) for x in ("F2", "C3", "F3", "A3", "C4", "F4")], 0, expr=[(0, 0.9), (e, 1), (e + 1.2, 0.8), (e + 3.6, 0.15)])
    p.add(HORN, [(e, x, 3.2, 0.7) for x in ("A3", "C4", "F4", "F5")], 0, expr=[(0, 0.9), (e, 1), (e + 1.2, 0.75), (e + 3.2, 0.1)], soft=3000)
    p.add(HARP, [(e + 0.045 * k, x, 3, 0.6) for k, x in enumerate(("F3", "A3", "C4", "F4", "A4", "C5", "F5"))], -4)
    p.add(TIMPANI, [(e - 0.36 + 0.06 * k, "F2", 0.1, 0.3 + 0.05 * k) for k in range(6)] + [(e, "F2", 3, 0.8)], -3, soft=1200)
    p.bars = n + 1
    return ends(p, 3.0)[n_of(lead_in) :]


# name: (piece, loudness of its loudest 3 s)
PIECES = {"menu": (menu, -20.0), "borders": (borders, -21.5), "chancery": (chancery, -21.5), "open-sea": (open_sea, -21.5), "staff": (staff, -20.5), "long-front": (long_front, -20.5), "film": (film, -20.0)}


def one(name):
    fn, loud = PIECES[name]
    x = hp(fn(), 32, 2)
    x = tilt(x, -1.5, 1.5, 1000)
    x = bell_eq(x, 320, -1.5, 1.2)
    x = x * 10 ** ((loud - loudness(x, 3.0)) / 20)
    peak = np.max(np.abs(x))
    if peak > 0.8:
        k = 0.56
        a = np.abs(x)
        o = a > k
        x[o] = np.sign(x[o]) * (k + 0.24 * np.tanh((a[o] - k) / 0.24))
    os.makedirs(WAV, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    w = f"{WAV}/{name}.wav"
    sf.write(w, x, SR, subtype="PCM_16")
    m = f"{OUT}/{name}.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", w, "-b:a", "96k", "-map_metadata", "-1", m], check=True)
    q = [loudness(x[i : i + 10 * SR], 3.0) for i in range(0, len(x) - 10 * SR, 10 * SR)]
    return f"{name:12s} {len(x)/SR:6.1f}s peak {20*np.log10(peak):5.1f}  {os.path.getsize(m)//1024} KB  every 10 s: " + " ".join(f"{v:.0f}" for v in q)


if __name__ == "__main__":
    names = [n for n in PIECES if not sys.argv[1:] or any(a in n for a in sys.argv[1:])]
    with Pool(4) as pool:
        for r in pool.imap(one, names):
            print(r, flush=True)
