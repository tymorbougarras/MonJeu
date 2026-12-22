/**
 * How much room the token of each building has: the distance to the nearest
 * one that matters more. The shader (token.glsl) shows a token only where the
 * map is large enough for that distance to hold it, so that tokens never pile
 * up, at any zoom, and the ones that stay are the ones that count.
 */

/** Farther than this nothing is in the way at any zoom, tiles. */
export const ROOMY = 96;
/** Side of the squares buildings are looked up by, tiles. */
const SQUARE = 16;

export interface Placed {
  x: number;
  y: number;
}

/**
 * `places`: what matters most first. Returns the room of each, in tiles, in
 * the same order.
 */
export function roomOf(places: readonly Placed[]): Float32Array {
  const rooms = new Float32Array(places.length).fill(ROOMY);
  const squares = new Map<number, Placed[]>();
  const rings = Math.ceil(ROOMY / SQUARE);
  const key = (cx: number, cy: number) => cy * 65536 + cx;
  places.forEach((p, i) => {
    const cx = Math.floor(p.x / SQUARE);
    const cy = Math.floor(p.y / SQUARE);
    let best = ROOMY;
    // Square by square outwards, until none can hold a nearer one.
    for (let r = 0; r <= rings && (r - 1) * SQUARE < best; r++) {
      for (let dy = -r; dy <= r; dy++) {
        const step = Math.abs(dy) === r ? 1 : Math.max(1, 2 * r);
        for (let dx = -r; dx <= r; dx += step) {
          for (const q of squares.get(key(cx + dx, cy + dy)) ?? []) {
            best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
          }
        }
      }
    }
    rooms[i] = best;
    const k = key(cx, cy);
    const mine = squares.get(k);
    if (mine === undefined) squares.set(k, [p]);
    else mine.push(p);
  });
  return rooms;
}
