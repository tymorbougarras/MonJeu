/**
 * warHeat — how fierce a war is, for the eye (FrontLines, battle.ts) and the
 * ear alike. No WebGL, nothing kept: what goes in is all it knows.
 *
 * It weighs the troops that really strike each other, against a great army of
 * the day: a quick blow back is a skirmish whoever deals it, and only two
 * crowds make a furnace. The player's own wars are weighed against their own
 * army when that is smaller, so that theirs burn sooner; those of the others
 * are shown a grade lower (gradeShown).
 */

/** How fierce, from the quietest to the loudest. */
export const enum Grade {
  /** Boots and dust: nobody stands in the way. */
  Advance = 0,
  /** A few shots here and there. */
  Skirmish = 1,
  /** Volleys, mortars, smoke. */
  Battle = 2,
  /** The ground burns. */
  Furnace = 3,
}

/** The heat each grade begins at. */
export const GRADE_FROM: Readonly<Record<Grade, number>> = {
  [Grade.Advance]: 0,
  [Grade.Skirmish]: 0.16,
  [Grade.Battle]: 0.42,
  [Grade.Furnace]: 0.78,
};

/** How fast what is seen and heard follows that heat, a tick: a blow has to
 *  last some seconds before the ground burns, and the fire dies down sooner
 *  than it caught. */
export const WARMS = 0.05;
export const COOLS = 0.12;

/** Whose war it is. */
export const enum Concern {
  /** The player is one of the two. */
  Mine = 0,
  /** Others fight while the player plays: a grade lower. */
  Others = 1,
  /** Nobody plays: a replay, or a player who is out. */
  Watched = 2,
}

/** `me`: the player's small id, 0 when nobody plays. */
export function concernOf(me: number, a: number, b: number): Concern {
  if (me === 0) return Concern.Watched;
  return a === me || b === me ? Concern.Mine : Concern.Others;
}

export interface War {
  /** Troops of the attack under way. */
  sent: number;
  /** Troops of the attack that goes the other way, 0 without one. */
  answer: number;
  /** Troops the attacked country has at home. */
  home: number;
  /** A great army of the day (greatArmy). */
  great: number;
  /** All the player's troops when the war is theirs, else 0. */
  mine: number;
}

/** What stands at home meets the enemy with this share of it. */
const STANDS = 0.3;
/** This share of a great army striking on both sides is all there is. */
const ALL_IN = 0.4;
/** What is left of it without a blow back; all of it is there once the
 *  weaker of the two blows is half the other. */
const UNANSWERED = 0.72;

/** 0..1: how fierce this war is. */
export function warHeat({ sent, answer, home, great, mine }: War): number {
  if (sent <= 0) return 0;
  // It takes two: a wave through an empty country is a walk.
  const clash = Math.min(sent, answer + home * STANDS);
  const scale = Math.max(1, mine > 0 ? Math.min(great, mine) : great);
  const heat = Math.min(1, clash / scale / ALL_IN) ** 0.7;
  const even = Math.min(
    1,
    (2 * Math.min(sent, answer)) / Math.max(sent, answer),
  );
  return heat * (UNANSWERED + (1 - UNANSWERED) * even);
}

/** A great army of the day: the average of the five largest. */
export function greatArmy(armies: Iterable<number>): number {
  const top = [0, 0, 0, 0, 0];
  let count = 0;
  for (const troops of armies) {
    if (troops <= 0) continue;
    count++;
    let i = top.length - 1;
    if (troops <= top[i]) continue;
    for (; i > 0 && top[i - 1] < troops; i--) top[i] = top[i - 1];
    top[i] = troops;
  }
  const n = Math.min(count, top.length);
  return n === 0 ? 0 : top.reduce((a, b) => a + b, 0) / n;
}

export function gradeOf(heat: number): Grade {
  if (heat >= GRADE_FROM[Grade.Furnace]) return Grade.Furnace;
  if (heat >= GRADE_FROM[Grade.Battle]) return Grade.Battle;
  if (heat >= GRADE_FROM[Grade.Skirmish]) return Grade.Skirmish;
  return Grade.Advance;
}

/** The grade a war of this heat is shown and heard at. */
export function gradeShown(heat: number, concern: Concern): Grade {
  const grade = gradeOf(heat);
  if (concern !== Concern.Others) return grade;
  return Math.max(Grade.Advance, grade - 1) as Grade;
}
