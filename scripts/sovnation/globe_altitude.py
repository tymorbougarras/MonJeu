"""
The height of the land on world4000, for the relief of the globe
(src/client/render/gl/passes/GlobePass.ts).

The map's own terrain byte is not a height: it follows how bright the ground
is on a satellite picture, so snowy Siberia comes out as high as Tibet. This
takes real heights instead, from the "Terrain Tiles" open data set on AWS
(https://registry.opendata.aws/terrain-tiles), made from public domain
sources: SRTM and GMTED2010 (USGS), ETOPO1 (NOAA).

    python3 scripts/sovnation/globe_altitude.py

writes resources/images/globe/altitude.webp: 2060x1030, one grey level for
every ALTITUDE_STEP metres, 0 at sea level and below. Needs numpy, Pillow.
"""

import io
import math
import os
import urllib.request

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "../..")
OUT = os.path.join(ROOT, "resources/images/globe/altitude.webp")
CACHE = os.environ.get("TILES", "/tmp/terrarium")
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
Z = 3
W, H = 2060, 1030
ALTITUDE_STEP = 24

# Where world4000 lies on the Earth, found by laying its coasts over the real
# ones: the longitude and latitude of its top left corner, and its span.
LON0, LON_SPAN = -168.5, 360.7
LAT0, LAT_SPAN = 89.8, 174.5


def tile(x: int, y: int) -> np.ndarray:
    path = os.path.join(CACHE, f"{Z}_{x}_{y}.png")
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        with urllib.request.urlopen(URL.format(z=Z, x=x, y=y)) as r:
            data = r.read()
        Image.open(io.BytesIO(data)).verify()
        with open(path, "wb") as f:
            f.write(data)
    p = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    return p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768


def main() -> None:
    n = 2**Z
    size = n * 256
    world = np.vstack([np.hstack([tile(x, y) for x in range(n)]) for y in range(n)])
    lon = LON0 + (np.arange(W) + 0.5) / W * LON_SPAN
    lat = LAT0 - (np.arange(H) + 0.5) / H * LAT_SPAN
    x = ((lon + 180) % 360) / 360 * size - 0.5
    # The tiles stop at 85 degrees: nothing but ice and sea beyond.
    r = np.radians(np.clip(lat, -85.0, 85.0))
    y = (1 - np.log(np.tan(r) + 1 / np.cos(r)) / math.pi) / 2 * size - 0.5
    y = np.clip(y, 0, size - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[None, :], (y - y0)[:, None]
    x1 = (x0 + 1) % size
    x0 %= size

    def at(row: np.ndarray, col: np.ndarray) -> np.ndarray:
        return world[row[:, None], col[None, :]]

    h = (at(y0, x0) * (1 - fx) + at(y0, x1) * fx) * (1 - fy)
    h += (at(y0 + 1, x0) * (1 - fx) + at(y0 + 1, x1) * fx) * fy
    h[lat > 85] = 0
    grey = np.clip(h / ALTITUDE_STEP, 0, 255).round().astype(np.uint8)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    Image.fromarray(grey).save(OUT, quality=88, method=6)
    print(OUT, os.path.getsize(OUT) // 1024, "KB, highest", int(h.max()), "m")


main()
