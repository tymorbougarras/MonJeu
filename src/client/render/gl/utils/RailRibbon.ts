/**
 * A railroad as RailroadPass draws it: a ribbon of straight pieces, long ones
 * along its legs and short ones in its bends, each an instance.
 */

import type { LaidRail } from "../../frame/RailroadCache";

/**
 * Per piece (28 bytes):
 *   float x0, y0, x1, y1 — its ends; a whole number is the middle of a tile
 *   float               — how far along the railroad it begins
 *   int8  x, y, x, y    — the way across, at either end, times ACROSS: half
 *                         way between its own and its neighbour's, so that
 *                         they meet without a gap and without overlapping
 *   uint8               — 1: only planned; then 1: over water, or beside it
 */
export const RIBBON_FLOATS = 7;
export const ACROSS = 64;

/** How far from the line a piece may run, tiles. */
const TOLERANCE = 0.04;
/** The longest piece. */
const LONGEST = 48;
/** The track covers the whole of its last tile. */
const PAST_END = 0.5;
/** A corner no sharper than this keeps its full width. */
const MITRE = 1.9;

/** The last point that a straight piece from `i` can reach. */
function reach({ line, bridge }: LaidRail, i: number, end: number): number {
  const { xs, ys } = line;
  const x0 = xs[i];
  const y0 = ys[i];
  let best = i + 1;
  for (let j = i + 2; j < end && j - i <= LONGEST; j++) {
    if (bridge[j] !== bridge[i]) break;
    const dx = xs[j] - x0;
    const dy = ys[j] - y0;
    const long = Math.hypot(dx, dy);
    if (long < 1e-3) break;
    let fits = true;
    for (let k = i + 1; k < j && fits; k++) {
      const off = ((xs[k] - x0) * dy - (ys[k] - y0) * dx) / long;
      fits = Math.abs(off) <= TOLERANCE;
    }
    if (!fits) break;
    best = j;
  }
  return best;
}

/** The pieces of what is laid of a railroad. */
export function ribbon(rail: LaidRail, planned = false): Float32Array {
  const out: number[] = [];
  const n = rail.tiles.length;
  const whole = rail.head >= rail.tail;
  piecesOf(rail, 0, whole ? n : rail.head, planned, out);
  if (!whole) piecesOf(rail, rail.tail, n, planned, out);
  return new Float32Array(Uint32Array.from(out).buffer);
}

const bits = new DataView(new ArrayBuffer(4));
const asBits = (v: number) => {
  bits.setFloat32(0, v, true);
  return bits.getUint32(0, true);
};
const asBytes = (a: number, b: number, c: number, d: number) =>
  ((a & 255) | ((b & 255) << 8) | ((c & 255) << 16) | ((d & 255) << 24)) >>> 0;

function piecesOf(
  rail: LaidRail,
  from: number,
  end: number,
  planned: boolean,
  out: number[],
): void {
  if (end <= from) return;
  const { xs, ys, at } = rail.line;
  // The corners of the ribbon: x, y, how far along, over water.
  const c: [number, number, number, number][] = [];
  for (let i = from; ; i = reach(rail, i, end)) {
    const last = c[c.length - 1];
    // Two railroads meet on the same tile; one never stands still.
    if (!last || Math.hypot(xs[i] - last[0], ys[i] - last[1]) > 1e-3) {
      c.push([xs[i], ys[i], at[i], rail.bridge[i]]);
    }
    if (i >= end - 1) break;
  }
  if (c.length === 1) {
    const [x, y, a, b] = c[0];
    c.push([x, y + 1e-2, a + 1e-2, b]);
  }
  const ways = c.slice(1).map(([x, y], i) => {
    const dx = x - c[i][0];
    const dy = y - c[i][1];
    const long = Math.hypot(dx, dy);
    return [dx / long, dy / long];
  });
  const first = ways[0];
  const final = ways[ways.length - 1];
  const tail = c[c.length - 1];
  c[0][0] -= first[0] * PAST_END;
  c[0][1] -= first[1] * PAST_END;
  c[0][2] -= PAST_END;
  tail[0] += final[0] * PAST_END;
  tail[1] += final[1] * PAST_END;

  const across = c.map((_, i) => {
    const [ax, ay] = ways[Math.max(0, i - 1)];
    const [bx, by] = ways[Math.min(ways.length - 1, i)];
    const long = Math.hypot(ax + bx, ay + by);
    if (long < 1e-3) return [-ay * ACROSS, ax * ACROSS];
    const nx = -(ay + by) / long;
    const ny = (ax + bx) / long;
    const wide = Math.min(MITRE, 1 / Math.max(0.1, nx * -by + ny * bx));
    return [nx * wide * ACROSS, ny * wide * ACROSS];
  });
  for (let i = 0; i + 1 < c.length; i++) {
    const [x0, y0, a0, wet] = c[i];
    const [x1, y1, , wet1] = c[i + 1];
    const [p, q] = across[i].map(Math.round);
    const [r, s] = across[i + 1].map(Math.round);
    out.push(
      asBits(x0),
      asBits(y0),
      asBits(x1),
      asBits(y1),
      asBits(a0),
      asBytes(p, q, r, s),
      asBytes(planned ? 1 : 0, wet | wet1, 0, 0),
    );
  }
}
