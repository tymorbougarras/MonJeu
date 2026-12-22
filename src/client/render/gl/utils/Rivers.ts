/**
 * A river that runs inside one country is no border: the same land goes on
 * across the water (border-compute.frag.glsl works it out for each tile).
 */

/** The widest such a river may be, tiles. */
export const RIVER_REACH = 6;

/** The ways it may be crossed. */
const WAYS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
] as const;

/**
 * Visits the banks whose border may come or go when the land at (x, y)
 * changes hands, those next to it aside. A bank may come up more than once.
 */
export function banksAcross(
  x: number,
  y: number,
  isLand: (x: number, y: number) => boolean,
  visit: (x: number, y: number) => void,
): void {
  for (const [dx, dy] of WAYS) {
    for (let i = 1; i <= RIVER_REACH; i++) {
      const wx = x + dx * i;
      const wy = y + dy * i;
      if (isLand(wx, wy)) break;
      if (isLand(wx - 1, wy)) visit(wx - 1, wy);
      if (isLand(wx + 1, wy)) visit(wx + 1, wy);
      if (isLand(wx, wy - 1)) visit(wx, wy - 1);
      if (isLand(wx, wy + 1)) visit(wx, wy + 1);
    }
  }
}
