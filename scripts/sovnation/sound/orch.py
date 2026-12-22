"""The state's orchestra: FluidR3 GM (Frank Wen, MIT licence), dry, then put
in our own rooms. Debian/Ubuntu: apt install fluidsynth fluid-soundfont-gm.
"""

import hashlib
import os
import subprocess
import tempfile

import mido
import numpy as np
import soundfile as sf

from dsp import SR, n_of

SF2 = os.environ.get("SOV_SF2", "/usr/share/sounds/sf2/FluidR3_GM.sf2")
CACHE = os.path.join(tempfile.gettempdir(), "sov-orch")

PIANO, CELESTA, GLOCK, VIBES, MARIMBA, TUBULAR = 0, 8, 9, 11, 12, 14
GUITAR, HARP, TIMPANI, PIZZ = 24, 46, 47, 45
VIOLIN, VIOLA, CELLO, BASS, TREMOLO = 40, 41, 42, 43, 44
STRINGS, SLOW_STRINGS, CHOIR = 48, 49, 52
TRUMPET, TROMBONE, TUBA, MUTED, HORN, BRASS = 56, 57, 58, 59, 60, 61
OBOE, CLARINET, BASSOON, FLUTE = 68, 71, 70, 73
TAIKO, WOODBLOCK = 116, 115
KIT = "kit"  # orchestral drum kit

NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi(name):
    """'D4', 'Bb3', 'F#5' to a MIDI number."""
    if not isinstance(name, str):
        return int(name)
    k = NOTE[name[0]]
    i = 1
    if name[1] in "b#":
        k += -1 if name[1] == "b" else 1
        i = 2
    return 12 * (int(name[i:]) + 1) + k


def play(program, notes, dur, expr=None, bend=None):
    """See _play. Whatever still rings at the end is let go, not cut."""
    y = _play(program, notes, dur, expr, bend).copy()
    k = n_of(min(0.45, dur * 0.25))
    y[-k:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, k)))[:, None]
    return y


def _play(program, notes, dur, expr=None, bend=None):
    """`notes`: (start s, pitch, length s, velocity 0..1). Stereo, dry.
    `expr`: (time, 0..1) points for the player's swell."""
    key = hashlib.sha1(repr((program, notes, dur, expr, bend, 3)).encode()).hexdigest()
    path = os.path.join(CACHE, key + ".npy")
    if os.path.exists(path):
        return np.load(path)
    os.makedirs(CACHE, exist_ok=True)
    ch = 9 if program == KIT else 0
    ev = [(0.0, 0, mido.Message("program_change", channel=ch, program=48 if ch == 9 else program))]
    for t0, p, d, v in notes:
        m = midi(p)
        vel = int(np.clip(round(v * 127), 1, 127))
        ev.append((t0, 2, mido.Message("note_on", channel=ch, note=m, velocity=vel)))
        ev.append((t0 + d, 1, mido.Message("note_off", channel=ch, note=m)))
    if expr:
        ts = np.arange(0, dur, 0.02)
        vs = np.interp(ts, [e[0] for e in expr], [e[1] for e in expr])
        last = -1
        for t0, v in zip(ts, vs):
            c = int(np.clip(round(v * 127), 0, 127))
            if c != last:
                ev.append((t0, 0, mido.Message("control_change", channel=ch, control=11, value=c)))
                last = c
    ev.sort(key=lambda e: (e[0], e[1]))
    mid = mido.MidiFile(ticks_per_beat=960)
    tr = mido.MidiTrack()
    mid.tracks.append(tr)
    tr.append(mido.MetaMessage("set_tempo", tempo=500000))
    now = 0
    for t0, _, msg in ev:
        tick = int(round(t0 * 1920))
        tr.append(msg.copy(time=max(0, tick - now)))
        now = max(now, tick)
    tr.append(mido.MetaMessage("end_of_track", time=max(0, int(dur * 1920) - now)))
    with tempfile.TemporaryDirectory() as d:
        mp, wp = os.path.join(d, "a.mid"), os.path.join(d, "a.wav")
        mid.save(mp)
        subprocess.run(
            ["fluidsynth", "-ni", "-q", "-R", "0", "-C", "0", "-g", "0.8", "-r", str(SR),
             "-O", "float", "-T", "wav", "-F", wp, SF2, mp],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        x, _ = sf.read(wp, dtype="float64", always_2d=True)
    n = n_of(dur)
    x = x[:n] if len(x) >= n else np.pad(x, ((0, n - len(x)), (0, 0)))
    tmp = path + f".{os.getpid()}.npy"
    np.save(tmp, x)
    os.replace(tmp, path)
    return x
