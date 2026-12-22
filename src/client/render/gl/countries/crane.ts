/**
 * The crane of BuildingSites.ts and the wall it works on, pixel by pixel, the
 * sun in the upper left like on everything that stands on the map.
 */

const COLORS: Record<string, readonly [number, number, number]> = {
  // The crane: in the sun, in the shade.
  Y: [236, 188, 92],
  y: [178, 126, 58],
  k: [70, 48, 62],
  c: [156, 148, 146],
  C: [108, 98, 106],
  g: [134, 178, 190],
  // The wall: slabs, what is behind them, scaffolding.
  W: [218, 204, 184],
  w: [172, 156, 142],
  o: [84, 66, 74],
  s: [190, 142, 84],
  b: [176, 98, 72],
  // Dug earth.
  D: [200, 166, 119],
  d: [151, 116, 79],
};
/** Red by day, a lamp by night (crane.frag.glsl knows it by its alpha). */
const LAMP = [216, 74, 58, 254] as const;
const SHADOW = [36, 20, 51, 60] as const;

export const CRANE = { w: 22, h: 29, frames: 3 };

const PICTURE = [
  "......R...............",
  "......Y...............",
  ".....kYk..............",
  "....k.Yy.kk...........",
  "...k..Yy...kk.........",
  ".YYYYYYYYYYYYYYYYYYY..",
  ".ykykykykykykykykyky..",
  ".CCc..YygC............",
  ".CCc..yYCC............",
  "......Yy..............",
  "......yY..............",
  "......Yy..............",
  "......yY..............",
  "......Yy..............",
  "......yY..............",
  "......Yy..............",
  "......yY...s..s.......",
  "......Yy..sWWWWWs.....",
  "......yY..swwwwws.....",
  "......Yy..sowowos.....",
  "......yY..sWWWWWWWWWs.",
  "......Yy..swwwwwwwwws.",
  "......yY..sowowowowos.",
  "......Yy..sWWWWWWWWWs.",
  "....CCCCC.swwwwwwwwws.",
  "...DCCCCCDowowowowowd.",
  "..DDdDDdDDdDDdDDdDDdDd",
  "...DdDDDdDDDdDDDdDDDd.",
  ".....dDdd..dDddDdd....",
];
/** The rope hangs here, longer from one picture to the next. */
const ROPE = 15;
const LENGTHS = [2, 5, 8];

function drawn(frame: number): string[] {
  const rows = PICTURE.map((row) => [...row]);
  const low = 7 + LENGTHS[frame];
  for (let y = 7; y < low; y++) rows[y][ROPE] = "k";
  for (let x = ROPE - 1; x <= ROPE + 1; x++) {
    rows[low][x] = "b";
  }
  return rows.map((row) => row.join(""));
}

/** All its pictures side by side, RGBA, colours times their alpha. */
export function cranePixels(): Uint8Array {
  const { w, h, frames } = CRANE;
  const out = new Uint8Array(w * frames * h * 4);
  const premultiplied = SHADOW.map((v, i) =>
    i < 3 ? (v * SHADOW[3]) / 255 : v,
  );
  for (let f = 0; f < frames; f++) {
    const rows = drawn(f);
    rows.forEach((row, y) => {
      for (let x = 0; x < w; x++) {
        const at = (y * w * frames + f * w + x) * 4;
        if (row[x] === "R") out.set(LAMP, at);
        else if (row[x] in COLORS) out.set([...COLORS[row[x]], 255], at);
        // What the wall and the mast throw on the ground, down and right.
        else if (y > 22 && rows[y - 1]?.[x - 1] in COLORS) {
          out.set(premultiplied, at);
        }
      }
    });
  }
  return out;
}
