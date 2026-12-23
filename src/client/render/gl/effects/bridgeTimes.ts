/**
 * When a military bridge does what, in seconds after it opens, shuts, opens
 * again or breaks: the same for what is seen (places/BridgeLife.ts) and for
 * what is heard.
 */

/** It opens: planks fall in place from its own bank, one after the other. */
export const PLANKS = 7;
export const PLANK_EVERY = 0.16;
/** The last one is down. */
export const PLANKS_DOWN = PLANK_EVERY * (PLANKS - 1);

/** It shuts: the lamps die at once, then a barrier falls at each end, its own
 *  first. Each takes BARRIER seconds. */
export const BARRIERS_FALL = [0.35, 0.62] as const;
export const BARRIER = 0.25;
/** It opens again: both rise. */
export const BARRIERS_RISE = 0.6;

/** It breaks: its back snaps, it sags, and what is left of the middle is in
 *  the water. */
export const SNAPS = 0.05;
export const SAGS = 0.4;
export const SINKS = 0.75;
/** How long the two stumps smoke before they are gone. */
export const WRECK = 14;

/** Pulled down by its owner: the planks go one by one, then the steel is
 *  drawn back. */
export const UNPLANK_EVERY = 0.1;
export const DRAWN_BACK = 1.6;

/** Whose war goes over it. Land that changes hands so near a bridge has to do
 *  with it, tiles. */
export const NEARBY = 45;
/** Ticks after land last changed hands near by that its war is still there. */
export const LIVELY = 60;
/** Ticks an attack that has just begun is taken to come over the bridge. */
export const FRESH = 100;
