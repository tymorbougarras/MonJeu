"""The listening page: every new sound beside the one it replaces, and a
minute and a half of play mixed at the game's own levels.

python3 page.py <old sounds folder> <output folder>
python3 page.py moments <output folder>: the short page of the second launch
(moments.py), against what is live."""

import base64
import json
import os
import re
import shutil
import subprocess
import sys

import numpy as np
import soundfile as sf

from catalogue import AL, AM, FAMILIES, MU, SCENES, UI
from dsp import SR, n_of

HERE = os.path.dirname(os.path.abspath(__file__))
SPOT = "/*DATA*/ null"  # where page.html takes its data
NEW = os.path.normpath(os.path.join(HERE, "../../../resources/sounds/sov"))
WAV = os.environ.get("SOV_WAV", "/tmp/snd/wav")
# Each channel against the effects, at the game's default sliders.
LEVEL = {MU: -6.5, UI: -2.3, AM: 0.0}


def wav(key):
    if key in SCENES:
        return scene(SCENES[key])
    x, _ = sf.read(f"{WAV}/{key}.wav", always_2d=True)
    return np.repeat(x, 2, 1) if x.shape[1] == 1 else x


def scene(marks):
    """Several sounds of the game one after the other, as a hand sets them off."""
    parts = [(n_of(t), wav(k)) for t, k in marks]
    out = np.zeros((max(i + len(x) for i, x in parts), 2))
    for i, x in parts:
        out[i : i + len(x)] += x
    return out


def fade(x, a, b):
    """In over `a` seconds, out over the last `b`."""
    e = np.ones(len(x))
    if a:
        e[: n_of(a)] = np.linspace(0, 1, n_of(a)) ** 1.5
    if b:
        e[-n_of(b) :] *= np.linspace(1, 0, n_of(b)) ** 1.5
    return x * e[:, None]


def demo(path):
    """A game told in ninety-five seconds. Returns its chapters."""
    out = np.zeros((n_of(96.5), 2))

    def put(t, key, db=0.0, ch=None, length=None, a=0, b=0, skip=0.0):
        x = wav(key)[n_of(skip) :]
        if length:
            x = np.concatenate([x] * (1 + int(length * SR / len(x))))[: n_of(length)]
        if a or b:
            x = fade(x, a, b)
        x = x * 10 ** ((db + LEVEL.get(ch, 0)) / 20)
        i = n_of(t)
        k = min(len(x), len(out) - i)
        out[i : i + k] += x[:k]

    put(0.3, "state/game-start")
    put(4.6, "music/borders", ch=MU, length=33, a=2, b=4, skip=33)
    put(4.4, "order/spawn")
    put(7.2, "ui/atlas/select", ch=UI)
    put(7.9, "order/expand-1")
    put(9.0, "order/expand-2")
    put(10.8, "ui/atlas/tap", ch=UI)
    put(11.4, "build/city")
    put(13.6, "build/port")
    put(15.6, "build/farm")
    put(17.6, "build/gold")
    put(19.6, "state/gold-1")
    put(21.2, "state/alliance-asked")
    put(23.8, "ui/atlas/confirm", ch=UI)
    put(24.2, "state/alliance-signed")
    put(28.4, "order/march-few", length=3.2, a=0.2, b=1.6)
    put(29.6, "order/march-many", length=4.0, a=2.2, b=0.25)
    put(33.6, "order/halt")
    put(35.4, "order/attack-1")
    put(35.8, "war/front-skirmish", length=5, a=1.2, b=2)
    put(38.4, "war/front-battle", length=10, a=2.5, b=3)
    put(37.5, "music/staff", ch=MU, length=27, a=3, b=5, skip=40)
    put(44.2, "state/nation-falls")
    put(48.6, "alert/landing")
    put(52.6, "order/ships")
    put(54.2, "war/shell-1", b=0)
    put(55.3, "war/shell-3")
    put(56.0, "war/ship-sinks-1")
    put(60.4, "alert/nuclear-hydrogen")
    put(63.6, "war/omen-hydrogen")
    put(67.8, "war/hydrogen-hit")
    put(86.6, "state/victory")
    peak = np.max(np.abs(out))
    if peak > 0.85:
        out *= 0.85 / peak
    out = fade(out, 0, 1.5)
    sf.write("/tmp/snd/demo.wav", out, SR, subtype="PCM_16")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "/tmp/snd/demo.wav", "-b:a", "160k", "-map_metadata", "-1", path], check=True)
    return out, peak, [
        (0, "La partie commence"), (4.4, "Départ, premières terres"), (11.4, "On construit"), (21.2, "Une alliance"), (28.4, "Touche G"),
        (35.4, "Attaque"), (44.2, "Un pays tombe"), (48.6, "Débarquement"), (53, "Combat naval"), (60.4, "Bombe H"), (86.6, "Victoire"),
    ]


def peaks(x, n):
    x = np.max(np.abs(x), 1)
    k = np.array_split(x, n)
    p = np.array([np.sqrt(np.mean(c**2)) * 0.5 + np.max(c) * 0.5 for c in k])
    return [int(round(v)) for v in 99 * (p / p.max()) ** 0.7]


def mp3(path, up=0, encode=False):
    if up or encode:
        cmd = ["ffmpeg", "-loglevel", "error", "-i", path, "-af", f"volume={up}dB", "-b:a", "96k", "-f", "mp3", "-"]
        return subprocess.run(cmd, check=True, capture_output=True).stdout
    return open(path, "rb").read()


def main(old, out):
    """Music stays in files of its own. The rest goes by family, in one file
    each: a page of 230 files is a pain to publish."""
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    data = []
    for i, (name, intro, ch, rows) in enumerate(FAMILIES):
        bank = {}
        fam = dict(n=name, i=intro, c=ch, s=[])
        for keys, label, what, was in rows:
            files = keys.split()
            for k in files:
                if ch == MU:
                    shutil.copyfile(f"{NEW}/{k}.mp3", f"{out}/{os.path.basename(k)}.mp3")
                else:
                    up = 12 if ch == AM else 6 if "war/front-" in k or k == "war/burning" else 0
                    src = f"{NEW}/{k}.mp3"
                    if k in SCENES:
                        src = "/tmp/snd/scene.wav"
                        sf.write(src, wav(k), SR, subtype="PCM_16")
                    bank[k] = base64.b64encode(mp3(src, up, k in SCENES)).decode()
            x = wav(files[0])
            row = dict(f=files, l=label, d=what, t=round(len(x) / SR, 1), p=peaks(x, 28))
            if was:
                src = next(p for p in (f"{old}/effects/{was}.mp3", f"{old}/ambience/{was}.mp3") if os.path.exists(p))
                bank["old/" + was] = base64.b64encode(mp3(src, 12 if ch == AM else 0)).decode()
                row["o"] = "old/" + was
            fam["s"].append(row)
        if bank:
            fam["b"] = f"sons-{i}.json"
            json.dump(bank, open(f"{out}/{fam['b']}", "w"), separators=(",", ":"))
        data.append(fam)
    x, peak, chapters = demo(out + "/partie.mp3")
    d = dict(fam=data, demo=dict(t=round(len(x) / SR, 1), p=peaks(x, 180), c=chapters), level={k: round(10 ** (v / 20), 3) for k, v in LEVEL.items() if k != AM})
    html = open(os.path.join(HERE, "page.html")).read()
    assert SPOT in html
    open(out + "/index.html", "w").write(html.replace(SPOT, json.dumps(d, ensure_ascii=False, separators=(",", ":"))))
    for f in sorted(os.listdir(out)):
        print(f, os.path.getsize(f"{out}/{f}") // 1024, "KB")
    print("demo peak", round(20 * np.log10(peak), 1))


def louder(key):
    """Bed and small voices are made to lie under a game: alone, nobody would
    hear them."""
    return 12 if key.startswith("amb/") else 9 if key.startswith("life/") else 4 if key.startswith("ui/") else 6 if key == "war/burning" else 0


def moments(out, live="7ff8ec5d"):
    from moments import MOMENTS, STYLES

    def old(key):
        """The file as it is live, or None when it is the same or wasn't there."""
        path = f"resources/sounds/sov/{key}.mp3"
        r = subprocess.run(["git", "show", f"{live}:{path}"], cwd=os.path.join(HERE, "../../.."), capture_output=True)
        return r.stdout if r.returncode == 0 and r.stdout != open(f"{NEW}/{key}.mp3", "rb").read() else None

    os.makedirs(out, exist_ok=True)
    data = []
    for i, (name, intro, ch, rows) in enumerate(MOMENTS):
        bank = {}
        fam = dict(n=name, i=intro, c=ch, s=[], b=f"moment-{i}.json")
        for keys, label, what in rows:
            files = keys.split()
            for k in files:
                for f in [k.replace("ui/", f"ui/{s}/") for s, _ in STYLES] if k.startswith("ui/") else [k]:
                    bank[f] = base64.b64encode(mp3(f"{NEW}/{f}.mp3", louder(k))).decode()
            first = files[0].replace("ui/", "ui/atlas/")
            x, sr = sf.read(f"{NEW}/{first}.mp3", always_2d=True)
            row = dict(f=files, l=label, d=what, t=round(len(x) / sr, 1), p=peaks(x, 28))
            was = None if files[0].startswith("ui/") else old(files[0])
            if was:
                with open("/tmp/snd-old.mp3", "wb") as f:
                    f.write(was)
                bank["old/" + files[0]] = base64.b64encode(mp3("/tmp/snd-old.mp3", louder(files[0]))).decode()
                row["o"] = "old/" + files[0]
            fam["s"].append(row)
        if any(r[0].startswith("ui/") for r in rows):
            fam["st"] = [n for _, n in STYLES]
        json.dump(bank, open(f"{out}/{fam['b']}", "w"), separators=(",", ":"))
        data.append(fam)
    d = dict(fam=data, nb=json.load(open(f"{HERE}/counted.json")), level={UI: 1, AL: 1, "effects": 1, AM: 1})
    html = open(os.path.join(HERE, "moments.html")).read()
    assert SPOT in html
    words = re.sub(r"(?<=[\wé»]) (?=[:;!?] |»)", "\u00a0", json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    open(out + "/index.html", "w").write(html.replace(SPOT, words))
    for f in sorted(os.listdir(out)):
        print(f, os.path.getsize(f"{out}/{f}") // 1024, "KB")


if __name__ == "__main__":
    if sys.argv[1] == "moments":
        moments(*sys.argv[2:])
    else:
        main(*sys.argv[1:3])
