/**
 * Two names never lie on each other: the smaller one keeps quiet, with its
 * flag and its troops, until there is room for it again.
 */

import type { Plate } from "./index";

/** How far two names may touch before one goes, and how far apart they must
 *  be for it to come back; shares of a line. Between the two nothing changes,
 *  so that no name blinks. */
const TOUCH = 0.12;
const APART = 0.15;
/** How much larger a quiet name must be to send the other away. */
const TAKES_OVER = 1.15;

/** Whether two spans cross by more than `by`. */
const cross = (a0: number, a1: number, b0: number, b1: number, by: number) =>
  Math.min(a1, b1) - Math.max(a0, b0) > by;

/** Each plate is two boxes: the name with its flag, and the troops. */
function touch(a: Plate, b: Plate, by: number): boolean {
  if (!cross(a.y - a.line / 2, a.bottom, b.y - b.line / 2, b.bottom, by)) {
    return false;
  }
  const rows = (p: Plate) =>
    [
      [p.left, p.right, p.y - p.line / 2, p.y + p.line / 2],
      [p.x - p.halfTroops, p.x + p.halfTroops, p.y + p.line / 2, p.bottom],
    ] as const;
  return rows(a).some(([aLeft, aRight, aTop, aFoot]) =>
    rows(b).some(
      ([left, right, top, foot]) =>
        cross(aLeft, aRight, left, right, by) &&
        cross(aTop, aFoot, top, foot, by),
    ),
  );
}

/**
 * The countries whose name keeps quiet. `first`: how much a country comes
 * before the others whatever its size; `was`: those that are quiet now.
 */
export function quietNames(
  plates: readonly Plate[],
  first: (owner: number) => number,
  was: ReadonlySet<number>,
): Set<number> {
  const size = (p: Plate) => p.size / (was.has(p.owner) ? TAKES_OVER : 1);
  const told: Plate[] = [];
  const quiet = new Set<number>();
  for (const p of [...plates].sort(
    (a, b) =>
      first(b.owner) - first(a.owner) || size(b) - size(a) || a.owner - b.owner,
  )) {
    const by = p.line * (was.has(p.owner) ? -APART : TOUCH);
    if (told.some((other) => touch(p, other, by))) quiet.add(p.owner);
    else told.push(p);
  }
  return quiet;
}
