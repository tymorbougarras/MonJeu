/**
 * The streets of the world: every bit of land already knows which block it
 * would be part of if a town ever reached it. Blocks are cut out of districts
 * by halving them at uneven places, so no two streets look alike; and since
 * the cut depends on nothing but the place, a town that grows keeps its
 * streets, and two towns that meet share them.
 */

import { dice } from "./Dice";

/** A district, quarter tiles. */
export const DISTRICT_W = 116;
export const DISTRICT_H = 92;
const MOST_W = 38;
const MOST_H = 30;
const LEAST_W = 19;
const LEAST_H = 17;

/** A block and half of the streets around it, quarter tiles. */
export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
}

const cache = new Map<string, readonly Block[]>();

function districtBlocks(dx: number, dy: number): readonly Block[] {
  const key = `${dx},${dy}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const out: Block[] = [];
  const cut = (x: number, y: number, w: number, h: number, n: number) => {
    const r = dice(dx * 7919 + n, dy * 104729 + n, 1);
    const wide = w > MOST_W;
    const deep = h > MOST_H;
    if (!wide && !deep) {
      const seed = Math.floor(dice(x, y, 2) * 0x7fffffff);
      out.push({ x, y, w, h, seed });
      return;
    }
    if (wide && (!deep || w / MOST_W > (h / MOST_H) * (0.6 + 0.8 * r))) {
      const at = Math.round(LEAST_W + (w - 2 * LEAST_W) * (0.25 + 0.5 * r));
      cut(x, y, at, h, n * 2 + 1);
      cut(x + at, y, w - at, h, n * 2 + 2);
    } else {
      const at = Math.round(LEAST_H + (h - 2 * LEAST_H) * (0.25 + 0.5 * r));
      cut(x, y, w, at, n * 2 + 1);
      cut(x, y + at, w, h - at, n * 2 + 2);
    }
  };
  cut(dx * DISTRICT_W, dy * DISTRICT_H, DISTRICT_W, DISTRICT_H, 0);
  if (cache.size > 600) cache.clear();
  cache.set(key, out);
  return out;
}

/** The blocks that touch an area (quarter tiles). */
export function blocksIn(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Block[] {
  const out: Block[] = [];
  for (
    let dy = Math.floor(y0 / DISTRICT_H);
    dy <= Math.floor((y1 - 1) / DISTRICT_H);
    dy++
  ) {
    for (
      let dx = Math.floor(x0 / DISTRICT_W);
      dx <= Math.floor((x1 - 1) / DISTRICT_W);
      dx++
    ) {
      for (const b of districtBlocks(dx, dy)) {
        if (b.x < x1 && b.y < y1 && b.x + b.w > x0 && b.y + b.h > y0) {
          out.push(b);
        }
      }
    }
  }
  return out;
}
