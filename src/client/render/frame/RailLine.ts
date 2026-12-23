/**
 * The line a railroad really takes.
 *
 * The game lays a railroad from tile to tile: long straight legs, joined by
 * square corners that no train could take. Its line is the same way with its
 * corners eased into wide bends, as rails are laid: exactly along the legs,
 * drawing in to the inside at a corner, by a few tiles at most. Both the
 * track (RailroadPass) and the trains (units/Rails.ts) go by it.
 *
 * Every place of the line is the mean of the tiles around it along the way,
 * three times over; the fewer tiles, the nearer it stays to them. Near its
 * ends that dwindles to none: a railroad reaches its stations where the game
 * says. Where the line would cut across the sea, it keeps to the tiles too.
 */

export interface RailLine {
  /** Tiles; a whole number is the middle of a tile, as for units. */
  xs: Float32Array;
  ys: Float32Array;
  /** How far each point is along the line, tiles. */
  at: Float32Array;
}

/** Tiles of the way, before and after, that a place is the mean of. */
const EASE = 6;
const PASSES = 3;
/** Times it may be drawn back from the water. */
const TRIES = 4;

/** The mean of `v` over `reach[i]` places on both sides of each place. */
function mean(v: Float64Array, reach: Uint8Array, sums: Float64Array): void {
  const n = v.length;
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + v[i];
  for (let i = 0; i < n; i++) {
    const r = reach[i];
    if (r > 0) v[i] = (sums[i + r + 1] - sums[i - r]) / (2 * r + 1);
  }
}

/** The reach grows by one a tile at the most, or the line would kink. */
function level(reach: Uint8Array): void {
  const n = reach.length;
  for (let i = 1; i < n; i++) reach[i] = Math.min(reach[i], reach[i - 1] + 1);
  for (let i = n - 2; i >= 0; i--) {
    reach[i] = Math.min(reach[i], reach[i + 1] + 1);
  }
}

/**
 * The same line whichever way round the tiles are given, but for its
 * direction. `isWater`: whether a tile is; without it none is.
 */
export function railLine(
  tiles: ArrayLike<number>,
  mapW: number,
  isWater?: (tile: number) => boolean,
): RailLine {
  const n = tiles.length;
  // Always worked out from the same end.
  const back = n > 1 && tiles[0] > tiles[n - 1];
  const tile = (i: number) => tiles[back ? n - 1 - i : i];
  const reach = new Uint8Array(n);
  for (let i = 0; i < n; i++) reach[i] = Math.min(EASE, i, n - 1 - i);

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const sums = new Float64Array(n + 1);
  for (let left = TRIES; ; left--) {
    for (let i = 0; i < n; i++) {
      xs[i] = tile(i) % mapW;
      ys[i] = (tile(i) - xs[i]) / mapW;
    }
    for (let k = 0; k < PASSES; k++) {
      mean(xs, reach, sums);
      mean(ys, reach, sums);
    }
    if (isWater === undefined || left === 0) break;
    let wet = false;
    for (let i = 0; i < n; i++) {
      if (reach[i] === 0) continue;
      if (!isWater(Math.round(ys[i]) * mapW + Math.round(xs[i]))) continue;
      // A bridge of the game's is one of the line's.
      const near = (k: number) =>
        i + k >= 0 && i + k < n && isWater(tile(i + k));
      if (near(0) || near(-1) || near(1) || near(-2) || near(2)) continue;
      reach[i] >>= 1;
      wet = true;
    }
    if (!wet) break;
    level(reach);
  }

  const line: RailLine = {
    xs: Float32Array.from(xs),
    ys: Float32Array.from(ys),
    at: new Float32Array(n),
  };
  if (back) {
    line.xs.reverse();
    line.ys.reverse();
  }
  measure(line);
  return line;
}

/** The points of a line from `from` on, up to `to`, just where they are. */
export function part(line: RailLine, from: number, to: number): RailLine {
  const cut: RailLine = {
    xs: line.xs.slice(from, to),
    ys: line.ys.slice(from, to),
    at: new Float32Array(Math.max(0, to - from)),
  };
  measure(cut);
  return cut;
}

/** Works out how far along each point is. `breaks`: the points that nothing
 *  leads to, as far along as those before them. */
export function measure(
  { xs, ys, at }: RailLine,
  breaks: readonly number[] = [],
): void {
  at[0] = 0;
  let next = 0;
  for (let i = 1; i < xs.length; i++) {
    const broken = breaks[next] === i;
    if (broken) next++;
    if (broken) {
      at[i] = at[i - 1];
      continue;
    }
    // Every train's way comes by here: Math.hypot takes ten times as long.
    const dx = xs[i] - xs[i - 1];
    const dy = ys[i] - ys[i - 1];
    at[i] = at[i - 1] + Math.sqrt(dx * dx + dy * dy);
  }
}
