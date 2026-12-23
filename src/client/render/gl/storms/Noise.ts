/**
 * Noise — a picture of cloudy stuff that repeats without a seam, so that a
 * storm that fills the screen reads it instead of working it out for every
 * pixel. Four sorts of it, one to a channel.
 */

import { dice } from "../places/Dice";

/** Side of the picture, texels. */
export const NOISE = 128;

/** Rolling, 0..1, `cells` waves to the side; one die gives one landscape. */
function rolling(x: number, y: number, cells: number, die: number): number {
  const u = (x / NOISE) * cells;
  const v = (y / NOISE) * cells;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const s = u - i;
  const t = v - j;
  const at = (a: number, b: number) =>
    dice((i + a) % cells, (j + b) % cells, die);
  const p = s * s * (3 - 2 * s);
  const q = t * t * (3 - 2 * t);
  const up = at(0, 0) * (1 - p) + at(1, 0) * p;
  const down = at(0, 1) * (1 - p) + at(1, 1) * p;
  return up * (1 - q) + down * q;
}

/** Round heads side by side, like a cloud seen from above: 1 in the middle of
 *  each, 0 between them. */
function heads(x: number, y: number, cells: number, die: number): number {
  const u = (x / NOISE) * cells;
  const v = (y / NOISE) * cells;
  const i = Math.floor(u);
  const j = Math.floor(v);
  let near = 9;
  for (let b = -1; b <= 1; b++) {
    for (let a = -1; a <= 1; a++) {
      const ci = (i + a + cells) % cells;
      const cj = (j + b + cells) % cells;
      const dx = i + a + dice(ci, cj, die) - u;
      const dy = j + b + dice(ci, cj, die + 1) - v;
      near = Math.min(near, dx * dx + dy * dy);
    }
  }
  return Math.max(0, 1 - Math.sqrt(near));
}

/** Red: soft clouds. Green: round heads. Blue: other soft clouds, finer.
 *  Alpha: a number of its own for every texel. */
export function noisePicture(): Uint8Array {
  const out = new Uint8Array(NOISE * NOISE * 4);
  for (let y = 0; y < NOISE; y++) {
    for (let x = 0; x < NOISE; x++) {
      const o = (y * NOISE + x) * 4;
      const soft =
        rolling(x, y, 4, 971) * 0.53 +
        rolling(x, y, 8, 972) * 0.27 +
        rolling(x, y, 16, 973) * 0.13 +
        rolling(x, y, 32, 974) * 0.07;
      const fine =
        rolling(x, y, 8, 975) * 0.5 +
        rolling(x, y, 16, 976) * 0.3 +
        rolling(x, y, 32, 977) * 0.2;
      const round =
        heads(x, y, 6, 981) * 0.62 +
        heads(x, y, 13, 983) * 0.26 +
        heads(x, y, 27, 985) * 0.12;
      out[o] = soft * 255;
      out[o + 1] = round * 255;
      out[o + 2] = fine * 255;
      out[o + 3] = dice(x, y, 987) * 255;
    }
  }
  return out;
}
