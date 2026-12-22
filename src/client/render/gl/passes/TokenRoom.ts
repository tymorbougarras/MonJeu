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
  let wide = 1;
  let tall = 1;
  for (const { x, y } of places) {
    wide = Math.max(wide, Math.floor(x / SQUARE) + 1);
    tall = Math.max(tall, Math.floor(y / SQUARE) + 1);
  }
  // Each square holds the last one put there, plus one, and each of them the
  // one before it: a country at war changes its buildings all the time.
  const last = new Int32Array(wide * tall);
  const before = new Int32Array(places.length);
  const rings = Math.ceil(ROOMY / SQUARE);
  places.forEach(({ x, y }, i) => {
    const cx = Math.floor(x / SQUARE);
    const cy = Math.floor(y / SQUARE);
    let best = ROOMY * ROOMY;
    // Square by square outwards, until none can hold a nearer one.
    for (let r = 0; r <= rings; r++) {
      const nearest = (r - 1) * SQUARE;
      if (r > 1 && nearest * nearest >= best) break;
      const y1 = Math.min(tall - 1, cy + r);
      for (let sy = Math.max(0, cy - r); sy <= y1; sy++) {
        const edge = sy === cy - r || sy === cy + r;
        const step = edge ? 1 : Math.max(1, 2 * r);
        for (let sx = cx - r; sx <= cx + r; sx += step) {
          if (sx < 0 || sx >= wide) continue;
          for (let n = last[sy * wide + sx]; n !== 0; n = before[n - 1]) {
            const dx = x - places[n - 1].x;
            const dy = y - places[n - 1].y;
            best = Math.min(best, dx * dx + dy * dy);
          }
        }
      }
    }
    rooms[i] = Math.sqrt(best);
    const square = cy * wide + cx;
    before[i] = last[square];
    last[square] = i + 1;
  });
  return rooms;
}
