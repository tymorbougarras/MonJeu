"""Rebuilds resources/atlases/msdf-atlas.{png,json} (the font of the names,
troop counts and numbers drawn on the map) from SovSans, SovNation's readable pixel
font, as a single-channel signed distance field copied into R, G and B.
At 4 atlas pixels per font pixel the squares stay square when scaled.
Letters SovSans lacks fall back to their base letter (Ş -> S)."""
import json, os, unicodedata
import numpy as np
from PIL import Image, ImageFont
from scipy.ndimage import distance_transform_edt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
FONT = os.path.join(ROOT, "src/client/fonts/sovnation/SovSans.woff2")
SIZE = 64  # 16 font rows x 4 atlas pixels
UNIT = SIZE // 16
PAD = 8
RANGE = 8
ttf = os.path.join("/tmp", "SovSans-atlas.ttf")
from fontTools.ttLib import TTFont
f = TTFont(FONT); f.flavor = None; f.save(ttf)
cmap = f.getBestCmap()
font = ImageFont.truetype(ttf, SIZE)
ascent, descent = font.getmetrics()
orig = json.load(open(os.path.join(ROOT, "resources/atlases/msdf-atlas.json")))
charset = [c for c in orig["info"]["charset"]]

def base_char(ch):
    if ord(ch) in cmap: return ch
    d = unicodedata.normalize("NFKD", ch)
    for c in d:
        if ord(c) in cmap: return c
    return None

glyphs = []
for ch in charset:
    src = base_char(ch)
    if src is None or ch == " " or ch == "\xa0":
        adv = font.getlength(" ")
        glyphs.append((ch, None, 0, 0, adv))
        continue
    bbox = font.getbbox(src, anchor="ls")  # relative to baseline-left
    w = max(1, bbox[2] - bbox[0]); h = max(1, bbox[3] - bbox[1])
    img = Image.new("L", (w + 2 * PAD, h + 2 * PAD), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(img).text((PAD - bbox[0], PAD - bbox[1]), src, font=font, fill=255, anchor="ls")
    a = np.array(img) > 127
    inside = distance_transform_edt(a)
    outside = distance_transform_edt(~a)
    sd = inside - outside  # >0 inside
    val = np.clip(0.5 + sd / RANGE, 0, 1)
    glyphs.append((ch, (val * 255).astype(np.uint8), bbox[0] - PAD, bbox[1] - PAD, font.getlength(src)))

# pack rows
W = 1024; x = y = rowh = 0; placed = []
for ch, arr, xo, yo, adv in glyphs:
    if arr is None:
        placed.append((ch, None, 0, 0, xo, yo, adv)); continue
    h, w = arr.shape
    if x + w > W: x = 0; y += rowh + 1; rowh = 0
    placed.append((ch, arr, x, y, xo, yo, adv)); x += w + 1; rowh = max(rowh, h)
H = 1
while H < y + rowh + 1: H *= 2
atlas = np.zeros((H, W), np.uint8)
chars = []
for i, (ch, arr, px, py, xo, yo, adv) in enumerate(placed):
    entry = {"id": ord(ch), "index": i + 1,  # 0 is the .notdef box "char": ch, "width": 0, "height": 0,
             "xoffset": 0, "yoffset": 0, "xadvance": round(adv), "chnl": 15,
             "x": 0, "y": 0, "page": 0}
    if arr is not None:
        h, w = arr.shape
        atlas[py:py + h, px:px + w] = arr
        entry.update({"width": w, "height": h, "x": px, "y": py,
                      "xoffset": xo, "yoffset": ascent + yo})
    chars.append(entry)
rgba = np.stack([atlas, atlas, atlas, np.full_like(atlas, 255)], -1)
Image.fromarray(rgba, "RGBA").save(os.path.join(ROOT, "resources/atlases/msdf-atlas.png"))
out = dict(orig)
out["pages"] = ["msdf-atlas.png"]
out["chars"] = chars
out["kernings"] = []
out["info"] = dict(orig["info"], face="SovSans", size=SIZE, padding=[PAD] * 4)
out["common"] = dict(orig["common"], lineHeight=SIZE, base=ascent, scaleW=W, scaleH=H)
out["distanceField"] = {"fieldType": "msdf", "distanceRange": RANGE}
json.dump(out, open(os.path.join(ROOT, "resources/atlases/msdf-atlas.json"), "w"), ensure_ascii=False, separators=(",", ":"))
print("atlas", W, H, len(chars), "ascent", ascent)
