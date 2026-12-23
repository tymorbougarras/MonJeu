"""Makes the game's sounds: python3 build.py [name…] [--only folder]

Writes resources/sounds/sov/<folder>/<name>.mp3 and prints what it measured.
Nothing here can hear: the report is what replaces the ear."""

import argparse
import importlib
import os
import re
import subprocess
import sys
from multiprocessing import Pool

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from dsp import SR, fades, heard, hp, loudness, rng_of, st, tilt, trim  # noqa: E402
from registry import CUES  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "../../../resources/sounds/sov"))
WAV = os.environ.get("SOV_WAV", "/tmp/snd/wav")
LOOP_PAD = 0.2
# Never louder than this between samples, once turned into an mp3.
CEILING = 10 ** (-1.5 / 20)

for m in ("cues_ui", "cues_ui_more", "cues_build", "cues_orders", "cues_state", "cues_finale", "cues_war", "cues_world", "cues_globe", "cues_wonders", "cues_bridge", "cues_story", "cues_influence", "cues_ice", "cues_amb", "cues_life", "cues_more"):
    if os.path.exists(os.path.join(HERE, m + ".py")):
        importlib.import_module(m)


def limit(x, ceiling):
    """Soft ceiling: only the few samples above it are bent."""
    k = 0.7 * ceiling
    a = np.abs(x)
    over = a > k
    y = x.copy()
    y[over] = np.sign(x[over]) * (k + (ceiling - k) * np.tanh((a[over] - k) / (ceiling - k)))
    return y


def render(c):
    x = c["fn"](rng_of(c["folder"] + "/" + c["name"]), c["variant"])
    x = np.asarray(x, float)
    if c["loop"] is None:
        x = fades(trim(hp(x, 24, 2)), 0.0005, 0.04)
    x = tilt(x, c["low"], c["air"], 1100.0)
    if c["mono"] and x.ndim == 2:
        x = x.mean(1)
    # Levelled for a laptop's speakers and a headset at once.
    mean = 0.5 * (loudness(x, c["window"]) + loudness(hp(st(x), 170, 2), c["window"]))
    x = x * 10 ** ((c["loud"] - mean) / 20)
    crest = np.max(np.abs(x)) / CEILING
    return limit(x, CEILING), crest


def one(key):
    c = CUES[key]
    x, crest = render(c)
    if c["loop"] is not None:
        # An mp3 starts late by a little nobody agrees on. The loop goes round
        # for LOOP_PAD more on both sides, so any window of its length is
        # seamless (the game plays from LOOP_PAD / 2: src/client/sound/Loops.ts).
        k = int(LOOP_PAD * SR)
        x = np.concatenate([x[-k:], x, x[:k]])
    path = os.path.join(WAV, c["folder"], c["name"] + ".wav")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = np.clip(x * 32767, -32768, 32767)
    pcm += np.random.default_rng(1).uniform(-0.5, 0.5, pcm.shape)
    import soundfile as sf

    sf.write(path, pcm.astype(np.int16), SR, subtype="PCM_16")
    mp3 = os.path.join(OUT, c["folder"], c["name"] + ".mp3")
    os.makedirs(os.path.dirname(mp3), exist_ok=True)
    kbps = c["kbps"] or (64 if x.ndim == 1 else 112)
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", path, "-c:a", "libmp3lame", "-b:a", f"{kbps}k",
         "-map_metadata", "-1", mp3], check=True)
    m = st(x)
    s = np.abs(np.fft.rfft(m.mean(1))) ** 2
    f = np.fft.rfftfreq(len(m), 1 / SR)
    a = np.abs(m).max(1)
    low = s[f < 110].sum() / s.sum()
    high = s[f > 5000].sum() / s.sum()
    return dict(
        key=key, dur=round(len(x) / SR, 3), loud=round(loudness(x, c["window"]), 1), laptop=round(heard(x) - loudness(x, 0.08), 1), peak=round(20 * np.log10(a.max() + 1e-9), 1),
        crest=round(20 * np.log10(crest), 1), centroid=int((s * f).sum() / s.sum()), low=round(100 * low), high=round(100 * high, 1),
        attack=int(1000 * np.argmax(a > 0.7 * a.max()) / SR), kb=round(os.path.getsize(mp3) / 1024),
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*")
    ap.add_argument("--only")
    ap.add_argument("--jobs", type=int, default=4)
    a = ap.parse_args()
    # "build/on" is that sound (and its takes), "on" whatever has it in its name.
    wanted = lambda k, n: k == n or re.fullmatch(re.escape(n) + r"-\d+", k) if "/" in n else n in k
    keys = [k for k, c in CUES.items() if (not a.only or c["folder"].startswith(a.only)) and (not a.names or any(wanted(k, n) for n in a.names))]
    with Pool(a.jobs) as p:
        rows = p.map(one, keys, chunksize=1)
    for r in rows:
        print(f"{r['key']:34s} {r['dur']:6.2f}s loud {r['loud']:6.1f} laptop {r['laptop']:5.1f} peak {r['peak']:5.1f} over {r['crest']:5.1f} centre {r['centroid']:5d}Hz low {r['low']:3d}% high {r['high']:4.1f}% attack {r['attack']:5d}ms {r['kb']:5d}KB")
    print(len(rows), "sounds,", sum(r["kb"] for r in rows), "KB")
