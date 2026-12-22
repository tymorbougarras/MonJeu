/**
 * The boom before a port under embargo: drums and small floats on a rope, from
 * one shore to the other round the mouth of the port, wherever there is
 * water. On a river, a few across it on each side of the port.
 */

/** What it needs to know of the map. */
export interface Coast {
  isLand(x: number, y: number): boolean;
}

/** One float, in tiles. */
export interface Float {
  x: number;
  y: number;
  /** A drum, or one of the small ones between two. */
  drum: boolean;
  /** 0 in the middle, 1 at the ends: it is laid from there outward. */
  late: number;
}

/** Seconds to lay a boom, from its middle to its ends, and to take it up. */
export const LAID_IN = 2.4;
export const TAKEN_UP_IN = 1.6;

const DIRECTIONS = 24;
/** The water is no farther than that from its port, tiles. */
const SHORE = 5;
/** Water looked at beyond the shore, and how much makes a harbour. */
const OPEN = 12;
const NARROW = 3.5;
/** How far up and down a river it is barred, tiles, and by how many drums. */
const ALONG = [4, 8] as const;
const ACROSS = 3;
/** It lies beyond the end of the longest pier (Estate.ts). */
const OUT = 7.5;
/** From one float to the next, tiles, and one drum in so many. */
const STEP = 1.1;
const DRUM_EVERY = 4;
/** How far it goes round on each side, radians. */
const ROUND = 1.25;

/** Land and water met from a port in one direction, tiles. */
function look(coast: Coast, x: number, y: number, a: number) {
  let shore = 0;
  let open = 0;
  for (let d = 1; d <= SHORE + OPEN; d++) {
    const wet = !coast.isLand(
      Math.floor(x + Math.cos(a) * d),
      Math.floor(y + Math.sin(a) * d),
    );
    if (wet) open++;
    else if (open > 0) break;
    else if (++shore > SHORE) break;
    if (open === OPEN) break;
  }
  return { shore, open };
}

/** The way out of a port. */
export interface Mouth {
  /** Where the open water is, radians. */
  middle: number;
  /** Tiles to the shore on that side, and open beyond it. */
  shore: number;
  open: number;
}

/** (x, y): the middle of the port's tile. Null on a river or without water. */
export function mouthOf(coast: Coast, x: number, y: number): Mouth | null {
  const rays = Array.from({ length: DIRECTIONS }, (_, i) => {
    const a = (i / DIRECTIONS) * 2 * Math.PI;
    return { a, ...look(coast, x, y, a) };
  });
  // The middle of the way out: of the widest open side.
  const ux = rays.reduce((sum, r) => sum + Math.cos(r.a) * r.open, 0);
  const uy = rays.reduce((sum, r) => sum + Math.sin(r.a) * r.open, 0);
  let middle = Math.atan2(uy, ux);
  let out = look(coast, x, y, middle);
  if (out.open < NARROW) {
    // Water on two sides: either will do.
    const most = rays.reduce((m, r) => (r.open > m.open ? r : m));
    [out, middle] = [most, most.a];
  }
  const ahead = rays.filter((r) => Math.cos(r.a - middle) > 0.7);
  const width = ahead.reduce((sum, r) => sum + r.open, 0) / ahead.length;
  if (width < NARROW) return null;
  return { middle, shore: out.shore, open: out.open };
}

/** (x, y): the middle of the port's tile. */
export function boomAt(coast: Coast, x: number, y: number): Float[] {
  const mouth = mouthOf(coast, x, y);
  if (mouth === null) return onRiver(coast, x, y);
  const { middle, shore, open } = mouth;
  const far = shore + Math.min(OUT, 0.5 + open * 0.6);
  const at = (turn: number) => {
    // Never a perfect arc: the current pushes it.
    const r =
      far *
      (1 + 0.05 * Math.sin(turn * 5 + x) + 0.03 * Math.sin(turn * 11 + y));
    const a = middle + turn;
    return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
  };
  const floats: Float[] = [{ ...at(0), drum: true, late: 0 }];
  for (const side of [1, -1]) {
    for (let i = 1; i * (STEP / far) <= ROUND; i++) {
      const p = at((side * i * STEP) / far);
      if (coast.isLand(Math.floor(p.x), Math.floor(p.y))) break;
      const late = (i * STEP) / far / ROUND;
      floats.push({ ...p, drum: i % DRUM_EVERY === 0, late });
    }
    if (floats.length > 1) floats[floats.length - 1].drum = true;
  }
  return floats;
}

/** A few drums on the water at each side of the port, up and down stream. */
function onRiver(coast: Coast, x: number, y: number): Float[] {
  const wet: { x: number; y: number; a: number; d: number }[] = [];
  const [near, far] = ALONG;
  for (let j = -far; j <= far; j++) {
    for (let i = -far; i <= far; i++) {
      const d = Math.hypot(i, j);
      const tx = Math.floor(x) + i;
      const ty = Math.floor(y) + j;
      if (d < near || d > far || coast.isLand(tx, ty)) continue;
      wet.push({ x: tx + 0.5, y: ty + 0.5, a: Math.atan2(j, i), d });
    }
  }
  if (wet.length === 0) return [];
  wet.sort((p, q) => p.d - q.d);
  const first = wet[0];
  const other = wet.find((p) => Math.cos(p.a - first.a) < -0.2);
  const floats: Float[] = [];
  for (const at of other === undefined ? [first] : [first, other]) {
    // The nearest of its bank to bank, not one behind the other.
    const row = wet
      .filter((p) => Math.hypot(p.x - at.x, p.y - at.y) < 2.3)
      .filter((p) => Math.abs(p.d - at.d) < 0.8)
      .slice(0, ACROSS);
    for (const p of row) {
      floats.push({
        x: p.x,
        y: p.y,
        drum: p === at,
        late: at === first ? 0 : 0.4,
      });
    }
  }
  return floats;
}
