/**
 * The three stages of a building that grows: what it is called and how it looks
 * changes at these levels, the levels between only add to it. Read by the
 * drawings, the tokens, the right-click wheel and the corner card.
 */

/** 1: as it was founded; 2: a large one; 3: the greatest there is. */
export type Stage = 1 | 2 | 3;

/** The level at which each stage begins. */
export const STAGE_LEVELS = [1, 3, 6] as const;

export function stageOf(level: number): Stage {
  return level >= STAGE_LEVELS[2] ? 3 : level >= STAGE_LEVELS[1] ? 2 : 1;
}
