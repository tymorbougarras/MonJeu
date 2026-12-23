/**
 * DrySpells — where the season's events keep the rain away: no shower over
 * rivers that a drought has emptied, nor over woods that go on burning. The
 * weather itself knows nothing of the game (Weather.ts): its showers thin out
 * as they come near, and thicken again once it is over. No WebGL.
 */

import type { Shower } from "./Weather";

/** Tiles, and seconds of the game. */
export interface DrySpell {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly from: number;
  readonly until: number;
}

/** Seconds: the sky has cleared when it begins, and clouds take a while. */
const CLEARS = 6;
export const RETURNS = 12;
/** Fainter than this, a shower is gone. */
const GONE = 0.04;

const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** 1 while it lasts, 0 well before and after. */
const lasting = ({ from, until }: DrySpell, second: number) =>
  Math.min(
    clamp((second - from) / CLEARS + 1),
    clamp((until - second) / RETURNS + 1),
  );

/** 1 where the shower would rain on it, 0 where it passes beside it. */
function over(spell: DrySpell, { x, y, wide, tall }: Shower): number {
  const far = Math.hypot(x - spell.x, y - spell.y) - spell.radius;
  const size = Math.max(wide, tall);
  return clamp((size - far) / (size / 2));
}

/** The showers that are left. Theirs is the strength alone. */
export function thinned(
  showers: Shower[],
  spells: readonly DrySpell[],
  second: number,
): Shower[] {
  if (spells.length === 0) return showers;
  return showers.filter((shower) => {
    let dry = 0;
    for (const spell of spells) {
      const lasts = lasting(spell, second);
      if (lasts > 0) dry = Math.max(dry, lasts * over(spell, shower));
    }
    shower.strength *= 1 - dry;
    return shower.strength > GONE;
  });
}
