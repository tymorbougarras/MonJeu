/**
 * The arc that closes a port under embargo, seen from afar: laid from its
 * middle outward, there as long as the embargo, then rolled up. From closer
 * the boom itself shows (boom.ts).
 */

import type { Mouth } from "./boom";
import type { Shown } from "./InfluenceBoard";

/** Seconds it takes to be laid, and to roll up at the end. */
const LAID = 1.4;
const ROLLS_UP = 1.2;
/** Tiles it lies beyond the shore, less than the boom: it is only a sign. */
const OUT = 5.5;
/** How far it goes round on each side, radians. */
const ROUND = 1;

/** Tiles from the port to the arc. */
export function sealRadius({ shore, open }: Mouth): number {
  return shore + Math.min(OUT, 0.5 + open * 0.55);
}

/** Radians it goes round on each side now, 0 when none of it shows.
 *  `calm`: nothing moves. */
export function sealAt(
  { from, to }: Pick<Shown, "from" | "to">,
  now: number,
  calm = false,
): number {
  if (now < from) return 0;
  if (now >= to) {
    return calm ? 0 : ROUND * Math.max(0, 1 - (now - to) / ROLLS_UP);
  }
  return calm ? ROUND : ROUND * Math.min(1, (now - from) / LAID);
}
