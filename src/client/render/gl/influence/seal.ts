/**
 * How far along the coast the tape before a port under embargo goes: far as
 * it is laid, then only round the port for as long as it lasts.
 */

import type { Shown } from "./InfluenceBoard";

/** Tiles from the port: at its longest, and what stays. */
export const FAR = 30;
const STAYS = 10;
/** Seconds it takes to get there, stays there, and crumbles. */
const RUNS = 2.6;
const HOLDS = 1.6;
const CRUMBLES = 2;
/** Seconds to roll up at the end. */
const ROLLS_UP = 1.2;

export interface Seal {
  /** What stays, how far it is now; tiles. */
  stays: number;
  reach: number;
  /** What is left of the part beyond what stays, 0 to 1. */
  left: number;
}

/** Null when none of it shows. `calm`: nothing runs. */
export function sealAt(
  { from, to }: Pick<Shown, "from" | "to">,
  now: number,
  calm = false,
): Seal | null {
  const age = now - from;
  if (age < 0 || now >= to + ROLLS_UP) return null;
  if (now >= to) {
    const reach = calm ? 0 : STAYS * (1 - (now - to) / ROLLS_UP);
    return reach <= 0 ? null : { stays: STAYS, reach, left: 1 };
  }
  if (calm) return { stays: STAYS, reach: STAYS, left: 1 };
  const t = Math.min(1, age / RUNS);
  const gone = (age - RUNS - HOLDS) / CRUMBLES;
  if (gone >= 1) return { stays: STAYS, reach: STAYS, left: 1 };
  // Fast at first, slower the further it gets.
  const reach = FAR * (1 - (1 - t) * (1 - t));
  return { stays: STAYS, reach, left: Math.min(1, 1 - gone) };
}
