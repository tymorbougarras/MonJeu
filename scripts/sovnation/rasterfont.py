"""SovSans: SovNation's readability-first pixel face.

Inter Bold (SIL OFL 1.1, The Inter Project Authors) rendered by FreeType's
monochrome hinter at one pixel size, then rebuilt as a font made only of
whole pixels. The result is sharp at the strike size and at whole multiples
of it (SovSans: 16, 32, 48px; SovSansL: 24, 48px).

Usage: python3 scripts/sovnation/rasterfont.py [path/to/Inter-Bold.otf]
"""
import os
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from PIL import ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "src", "client", "fonts", "sovnation")
SRC = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
U = 100  # font units per pixel
SRC_CMAP = TTFont(SRC).getBestCmap()

CHARS = (
    [chr(c) for c in range(0x21, 0x7F)]
    + [chr(c) for c in range(0xA1, 0x100)]
    + [c for c in "ŒœŸ‘’‚“”„–—…•€™←↑→↓×÷−✓◆●○▲▼" if ord(c) > 0xFF]
)


def build(family, px, tracking, out_name):
    font = ImageFont.truetype(SRC, px)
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
        adv[name] = (round(font.getlength(ch)) + tracking) * U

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
            "copyright": "Pixel rendering for SovNation. Outlines from Inter, Copyright 2016 The Inter Project Authors.",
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


build("SovSans", 16, 1, "SovSans")
build("SovSansL", 24, 1, "SovSansL")
