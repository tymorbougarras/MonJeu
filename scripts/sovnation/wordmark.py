"""Build the SovNation wordmark: resources/images/SovWordmark.png.

The name in a classic serif (Caladea Bold, Apache 2.0), rasterised without
anti-aliasing, then dressed as pixel art in MUN'int colours: "Sov" in cream,
"Nation" in banded champagne gold, a white top light on every letter, an ink
outline and a dark bordeaux drop. One image pixel = one art pixel; the page
scales it by whole numbers with image-rendering: pixelated.

Run: python3 scripts/sovnation/wordmark.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT = "/usr/share/fonts/truetype/crosextra/Caladea-Bold.ttf"
SIZE = 30
OUT = ROOT / "resources/images/SovWordmark.png"

INK = (28, 20, 36, 255)
WHITE = (255, 255, 255, 255)
CREAM = (243, 236, 225, 255)
CREAM_DK = (214, 200, 184, 255)
GOLD_BANDS = [(247, 232, 186, 255), (241, 220, 166, 255), (215, 180, 106, 255), (176, 138, 66, 255)]
BORDEAUX = (96, 12, 38, 255)
BORDEAUX_LO = (58, 6, 24, 255)


def mask_of(text: str, font: ImageFont.FreeTypeFont) -> Image.Image:
    l, t, r, b = font.getbbox(text)
    img = Image.new("1", (r - l + 2, b - t + 2), 0)
    d = ImageDraw.Draw(img)
    d.fontmode = "1"
    d.text((1 - l, 1 - t), text, font=font, fill=1)
    return img


def main() -> None:
    font = ImageFont.truetype(FONT, SIZE)
    sov, nation = mask_of("Sov", font), mask_of("Nation", font)
    # Shared baseline: both masks start at the font's ascent line.
    gap = -3
    w = sov.width + gap + nation.width
    h = max(sov.height, nation.height)
    pad = 4
    W, H = w + pad * 2, h + pad * 2 + 3
    letters = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    lp = letters.load()

    top = pad
    ascent_rows = h

    def paint(mask: Image.Image, x0: int, colour_for_row):
        m = mask.load()
        for y in range(mask.height):
            for x in range(mask.width):
                if m[x, y]:
                    lp[x0 + x, top + y] = colour_for_row(y, ascent_rows)

    def cream(y, hh):
        return CREAM if y < hh * 0.62 else CREAM_DK

    def gold(y, hh):
        band = min(3, int(4 * y / hh))
        return GOLD_BANDS[band]

    paint(sov, pad, cream)
    paint(nation, pad + sov.width + gap, gold)

    # White top light: the topmost pixel of each letter column run.
    src = letters.copy().load()
    for x in range(W):
        for y in range(1, H):
            if src[x, y][3] and not src[x, y - 1][3]:
                lp[x, y] = WHITE

    # Ink outline (4-neighbourhood) and a two-step bordeaux drop.
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    op = out.load()
    filled = {(x, y) for x in range(W) for y in range(H) if src[x, y][3]}
    for x, y in filled:
        for dy, c in ((3, BORDEAUX_LO), (2, BORDEAUX)):
            if 0 <= y + dy < H:
                op[x, y + dy] = c
    for x, y in filled:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (0, 2), (1, 1), (-1, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in filled:
                op[nx, ny] = INK
    out.alpha_composite(letters)
    out = out.crop(out.getbbox())
    out.save(OUT, optimize=True)
    print("wrote", OUT, out.size)


if __name__ == "__main__":
    main()
