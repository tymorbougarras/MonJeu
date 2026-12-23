/**
 * Wildfire — how a forest fire runs through the ground the engine gave it: a
 * few places catch one after the other, where the wood is thick, and each
 * spreads faster through the trees than over the grass until all of it has
 * burnt. The same on every screen.
 */

import { Dice, smooth } from "../places/Dice";

export interface Fire {
  id: number;
  /** Its middle and how far it goes, tiles. */
  x: number;
  y: number;
  radius: number;
  /** Seconds of the game. */
  from: number;
  until: number;
}

/** A cell of the climate (2 x 2 tiles) and the second it catches fire. */
export interface Ember {
  cell: number;
  second: number;
}

/** Where it starts, and how many spots are looked at for each. */
const STARTS = 5;
const TRIES = 9;
/** Seconds before it is told as begun that the first smoke rises. */
const EARLY = 3;
/** The last start catches when the first has gone this far, in radii. */
const LAST_START = 0.5;
/** By this share of its time all of it has burnt. */
const ALL_BURNT = 0.82;

/** Its cells, in the order they catch. */
export function spread(
  fire: Fire,
  { width, height }: { width: number; height: number },
  hasLand: (cx: number, cy: number) => boolean,
  /** 0..1, how thick the wood is round a tile. */
  woodAt: (x: number, y: number) => number,
): Ember[] {
  const { id, x, y, radius, from, until } = fire;
  const d = new Dice(id, 941);
  const starts = Array.from({ length: STARTS }, (_, i) => {
    let best = { x, y, wood: -1 };
    for (let k = 0; k < TRIES; k++) {
      const a = d.next() * Math.PI * 2;
      const far = Math.sqrt(d.next()) * radius * 0.8;
      const sx = x + Math.cos(a) * far;
      const sy = y + Math.sin(a) * far;
      const wood = woodAt(sx, sy);
      if (wood > best.wood) best = { x: sx, y: sy, wood };
    }
    return { ...best, at: (i / (STARTS - 1)) * LAST_START };
  });
  // First in radii gone, then in seconds: all of it burns in the time given.
  const found: { cell: number; gone: number }[] = [];
  const reach = Math.ceil(radius / 2);
  const mx = Math.floor(x / 2);
  const my = Math.floor(y / 2);
  for (let cy = Math.max(0, my - reach); cy <= my + reach; cy++) {
    if (cy >= height) break;
    for (let cx = Math.max(0, mx - reach); cx <= mx + reach; cx++) {
      if (cx >= width) break;
      if (!hasLand(cx, cy)) continue;
      const tx = cx * 2 + 1;
      const ty = cy * 2 + 1;
      // Turned, so that no edge of it runs along the grid.
      const u = tx * 0.8 + ty * 0.6;
      const v = ty * 0.8 - tx * 0.6;
      const edge = radius * (0.86 + 0.2 * smooth(u / 9, v / 9, 942));
      if (Math.hypot(tx - x, ty - y) > edge) continue;
      const slow =
        (0.65 + 0.8 * smooth(u / 13, v / 13, 943)) *
        (1.35 - 0.7 * woodAt(tx, ty));
      let gone = Infinity;
      for (const s of starts) {
        const far = Math.hypot(tx - s.x, ty - s.y) / radius;
        gone = Math.min(gone, s.at + far * slow);
      }
      found.push({ cell: cy * width + cx, gone });
    }
  }
  found.sort((a, b) => a.gone - b.gone);
  const last = found.length > 0 ? found[found.length - 1].gone : 1;
  const pace = ((until - from) * ALL_BURNT + EARLY) / last;
  return found.map(({ cell, gone }) => ({
    cell,
    second: from - EARLY + gone * pace,
  }));
}
