"""SovNation's readable pixel faces.

An outline font rendered by FreeType's monochrome hinter at one pixel size,
then rebuilt as a font made only of whole pixels: sharp at the strike size
and at whole multiples of it.

- SovSerif (16px) and SovSerifL (24px): from DejaVu Serif, the classic face
  of the interface (SovSerif is emboldened by one pixel).
- SovSans (16px) and SovSansL (24px): from Inter Bold, for numbers and
  tables.
- SovDisplay (24px) and SovDisplayL (32px): from Anton, the tall condensed
  capitals of MUN'int's titles.

Usage: python3 scripts/sovnation/rasterfont.py [Family ...] (needs DejaVu
and Inter installed, as on Debian/Ubuntu, and Anton as a TTF at $SOV_ANTON:
`npm pack @fontsource/anton`, then convert its latin .woff with fontTools).
With family names, only those are rebuilt.
"""
import os
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from PIL import ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "src", "client", "fonts", "sovnation")
INTER_BOLD = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"
SERIF_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
ANTON = os.environ.get("SOV_ANTON", "/tmp/fontdl/Anton.ttf")
U = 100  # font units per pixel

CHARS = (
    [chr(c) for c in range(0x21, 0x7F)]
    + [chr(c) for c in range(0xA1, 0x100)]
    + [c for c in "ŒœŸ‘’‚“”„–—…•€™←↑→↓×÷−✓◆●○▲▼" if ord(c) > 0xFF]
)


def _to_img(mask):
    from PIL import Image

    w, h = mask.size
    img = Image.new("1", (w, h), 0)
    for y in range(h):
        for x in range(w):
            if mask.getpixel((x, y)):
                img.putpixel((x, y), 1)
    return img


def build(family, src, px, tracking, out_name, embolden=False, credit="Inter, Copyright 2016 The Inter Project Authors"):
    """`embolden` widens every stroke by one pixel to the right (and the
    advance by one), which gives a light face pixel-solid stems."""
    SRC_CMAP = TTFont(src).getBestCmap()
    font = ImageFont.truetype(src, px)
    ascent, descent = font.getmetrics()
    upm = px * U
    order = [".notdef", "space"]
    cmap = {32: "space", 0xA0: "space"}
    glyphs = {}
    adv = {".notdef": (px // 2) * U, "space": (round(px * 0.28) + tracking) * U}
    for ch in CHARS:
        try:
            mask, (ox, oy) = font.getmask2(ch, mode="1")
        except Exception:
            continue
        w, h = mask.size
        if w == 0 or h == 0:
            continue
        if embolden:
            from PIL import Image, ImageChops

            img = Image.new("1", (w + 1, h), 0)
            img.paste(_to_img(mask), (0, 0))
            img = ImageChops.logical_or(img, ImageChops.offset(img, 1, 0))
            mask = img
            w += 1
        # Code points Inter lacks fall through to the CSS fallback (SovText).
        if ord(ch) not in SRC_CMAP:
            continue
        name = "uni%04X" % ord(ch)
        pen = TTGlyphPen(None)
        for y in range(h):
            x = 0
            while x < w:
                if mask.getpixel((x, y)):
                    x0 = x
                    while x < w and mask.getpixel((x, y)):
                        x += 1
                    top = ascent - (oy + y)
                    X0, X1 = (ox + x0) * U, (ox + x) * U
                    Y1, Y0 = top * U, (top - 1) * U
                    pen.moveTo((X0, Y0))
                    pen.lineTo((X0, Y1))
                    pen.lineTo((X1, Y1))
                    pen.lineTo((X1, Y0))
                    pen.closePath()
                else:
                    x += 1
        glyphs[name] = pen.glyph()
        order.append(name)
        cmap[ord(ch)] = name
        adv[name] = (round(font.getlength(ch)) + tracking + (1 if embolden else 0)) * U

    empty = TTGlyphPen(None).glyph()
    glyphs[".notdef"] = empty
    glyphs["space"] = empty

    fb = FontBuilder(upm, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({g: (adv[g], 0) for g in order})
    fb.setupHorizontalHeader(ascent=ascent * U, descent=-descent * U)
    fb.setupNameTable(
        {
            "familyName": family,
            "styleName": "Regular",
            "copyright": "Pixel rendering for SovNation. Outlines from " + credit + ".",
            "licenseDescription": "SIL Open Font License 1.1",
            "licenseInfoURL": "https://openfontlicense.org",
        }
    )
    fb.setupOS2(
        sTypoAscender=ascent * U,
        sTypoDescender=-descent * U,
        sTypoLineGap=0,
        usWinAscent=ascent * U,
        usWinDescent=descent * U,
        sxHeight=round(px * 0.55) * U,
        sCapHeight=round(px * 0.73) * U,
        fsType=0,
    )
    fb.setupPost()
    fb.save(os.path.join(OUT, out_name + ".ttf"))
    fb.font.flavor = "woff2"
    fb.save(os.path.join(OUT, out_name + ".woff2"))
    os.remove(os.path.join(OUT, out_name + ".ttf"))
    print(out_name, "px", px, "ascent", ascent, "descent", descent, len(order), "glyphs")


DEJAVU = "DejaVu fonts, Copyright 2003 Bitstream, Inc. and the DejaVu authors (Bitstream Vera licence)"
ANTON_CREDIT = "Anton, Copyright 2020 The Anton Project Authors"
FACES = {
    "SovSans": lambda: build("SovSans", INTER_BOLD, 16, 1, "SovSans"),
    "SovSansL": lambda: build("SovSansL", INTER_BOLD, 24, 1, "SovSansL"),
    "SovSerif": lambda: build("SovSerif", SERIF, 16, 0, "SovSerif", embolden=True, credit=DEJAVU),
    "SovSerifL": lambda: build("SovSerifL", SERIF_BOLD, 24, 1, "SovSerifL", credit=DEJAVU),
    "SovDisplay": lambda: build("SovDisplay", ANTON, 24, 1, "SovDisplay", credit=ANTON_CREDIT),
    "SovDisplayL": lambda: build("SovDisplayL", ANTON, 32, 2, "SovDisplayL", credit=ANTON_CREDIT),
}
for name in sys.argv[1:] or FACES:
    FACES[name]()
