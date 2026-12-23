/** Ticks between two handfuls of the gold that comes in by itself, trade and
 *  bounties together: a country at work, not a till that never closes. */
const EVERY = 200;

let last = -Infinity;

/** Whether the gold that has just come in is worth a sound. */
export function coinsDue(tick: number): boolean {
  // Another game starts from the beginning.
  if (tick >= last && tick - last < EVERY) return false;
  last = tick;
  return true;
}
