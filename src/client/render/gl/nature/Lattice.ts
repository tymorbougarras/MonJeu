/**
 * Lattice — where a plant may stand. The map is cut in plots, one plant to
 * each at most: small ones for most plants, and wide ones, over them, for the
 * giants. Every plant stands off the middle of its plot, by an amount that
 * comes again only two chunks further, so that a shader finds the few plants
 * that may cover a pixel in a table (layoutTable) instead of looking around.
 *
 * Lengths are atlas pixels, PX to a tile.
 */

import { dice } from "../places/Dice";
import { PX } from "../places/PlaceAtlas";
import { PLANT_CELL, PLANT_FOOT, PLANT_REACH } from "./NatureAtlas";

/** Sides of a plot: small, wide. */
export const PLOT = [
  [9, 8],
  [27, 24],
] as const;
/** What is filled and sent together, tiles... */
export const CHUNK_W = 18;
export const CHUNK_H = 16;
/** ...and in plots, small and wide. */
export const PLOTS = [12, 4] as const;
/** After so many pixels the plants stand the same way again. */
export const TURN_W = 2 * CHUNK_W * PX;
export const TURN_H = 2 * CHUNK_H * PX;
/** Plants that may cover one pixel, at most. */
export const DEEP = 8;

/** The foot of the plant of a plot; `wide`: 0 the small ones, 1 the giants. */
export function footOf(
  i: number,
  j: number,
  wide: 0 | 1,
): [x: number, y: number] {
  const [w, h] = PLOT[wide];
  const [ti, tj] = [TURN_W / w, TURN_H / h];
  const a = ((i % ti) + ti) % ti;
  const b = ((j % tj) + tj) % tj;
  // Never two in the same place: a pixel or more from the plot's edges.
  const edge = wide === 1 ? 4 : 1;
  const x = edge + Math.floor(dice(a, b, 201 + wide) * (w - 2 * edge));
  const y = edge + Math.floor(dice(a, b, 203 + wide) * (h - 2 * edge));
  return [i * w + x, j * h + y];
}

/**
 * For each pixel of a turn, DEEP numbers: the plants that may cover it, the
 * nearest to the south first. Each says which pixel of the plant's picture it
 * would be: column, row * 32, + 1024 for a giant, + 2048 so that none is 0.
 */
export function layoutTable(): { data: Uint16Array; most: number } {
  const all: number[][] = Array.from({ length: TURN_W * TURN_H }, () => []);
  const feet: number[][] = Array.from({ length: TURN_W * TURN_H }, () => []);
  let most = 0;
  for (const wide of [0, 1] as const) {
    const [w, h] = PLOT[wide];
    const [x0, x1, y0, y1] =
      wide === 1
        ? [
            -PLANT_FOOT[0],
            PLANT_CELL[0] - 1 - PLANT_FOOT[0],
            -PLANT_FOOT[1],
            PLANT_CELL[1] - 1 - PLANT_FOOT[1],
          ]
        : PLANT_REACH;
    for (let j = 0; j < TURN_H / h; j++) {
      for (let i = 0; i < TURN_W / w; i++) {
        const [fx, fy] = footOf(i, j, wide);
        for (let dy = y0; dy <= y1; dy++) {
          for (let dx = x0; dx <= x1; dx++) {
            const x = (fx + dx + TURN_W) % TURN_W;
            const y = (fy + dy + TURN_H) % TURN_H;
            const at = y * TURN_W + x;
            // How far its foot is below this pixel: the nearest one covers.
            feet[at].push(-dy);
            all[at].push(
              dx +
                PLANT_FOOT[0] +
                32 * (dy + PLANT_FOOT[1]) +
                1024 * wide +
                2048,
            );
          }
        }
      }
    }
  }
  const data = new Uint16Array(TURN_W * TURN_H * DEEP);
  all.forEach((codes, at) => {
    most = Math.max(most, codes.length);
    const order = codes.map((_, n) => n);
    order.sort((a, b) => feet[at][b] - feet[at][a]);
    order.slice(0, DEEP).forEach((n, k) => (data[at * DEEP + k] = codes[n]));
  });
  return { data, most };
}
