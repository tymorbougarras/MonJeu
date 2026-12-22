/**
 * When gold runs along the border of a country with a price on its head: once
 * all the way round as the price is set, both ways until the two meet, then a
 * short stretch now and then. In between the border is as usual.
 */

import type { Shown } from "./InfluenceBoard";

/** Seconds of the first round. */
export const FIRST_ROUND = 4.5;
/** Seconds of a short run, and from one to the next. */
const RUN = 2.2;
const EVERY = 9;
const EVERY_OTHERS = 14;
/** Radians a short run goes, at least and at most. */
const SHORT = [0.9, 1.9] as const;
/** What the first round leaves behind, for the player's business and for
 *  the others', and the seconds it takes to go. */
const LAID = 0.65;
const LAID_OTHERS = 0.4;
const CRUMBLES = 3;
/** Seconds over which it comes and goes. */
const COMES = 0.35;

/** One light that runs, seen from the heart of the country. */
export interface Glint {
  /** Where its head is, radians, clockwise on the screen from the east. */
  angle: number;
  /** 1 clockwise, -1 the other way. */
  way: 1 | -1;
  /** 0 to 1. */
  light: number;
}

/** 0..1, always the same for the same two numbers. */
function dice(a: number, b: number): number {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x100000000;
}

/**
 * The gold the first round leaves on the line: how far it has gone round from
 * the north, both ways (radians), and how much of it is still there, 0 to 1.
 */
export function goldLaid(
  { from, to }: Pick<Shown, "from" | "to">,
  now: number,
  ours: boolean,
): { round: number; left: number } {
  const age = now - from;
  const gone = (age - FIRST_ROUND) / CRUMBLES;
  if (age < 0 || gone >= 1 || now >= to) return { round: 0, left: 0 };
  return {
    round: age < FIRST_ROUND ? travelled(age) : 4,
    left: (ours ? LAID : LAID_OTHERS) * Math.min(1, 1 - gone),
  };
}

/** Radians each light has gone in the first round: slow to leave and to
 *  arrive. */
function travelled(age: number): number {
  const t = age / FIRST_ROUND;
  return Math.PI * t * t * (3 - 2 * t);
}

/** `ours`: it is the player's business, it shows more often. */
export function glintsOf(
  { visual, from, to }: Pick<Shown, "visual" | "from" | "to">,
  now: number,
  ours: boolean,
): Glint[] {
  const age = now - from;
  if (age < 0 || now >= to) return [];
  if (age < FIRST_ROUND) {
    const angle = travelled(age);
    const light = fade(age, FIRST_ROUND);
    return [
      { angle: -Math.PI / 2 + angle, way: 1, light },
      { angle: -Math.PI / 2 - angle, way: -1, light },
    ];
  }
  const every = ours ? EVERY : EVERY_OTHERS;
  const turn = Math.floor((age - FIRST_ROUND) / every);
  const since = age - FIRST_ROUND - turn * every;
  // Not at a steady beat.
  const start = every - RUN - 2.5 * dice(visual.id, turn * 4);
  if (since < start || since > start + RUN) return [];
  const t = (since - start) / RUN;
  const way = dice(visual.id, turn * 4 + 1) < 0.5 ? 1 : -1;
  const goes = SHORT[0] + (SHORT[1] - SHORT[0]) * dice(visual.id, turn * 4 + 2);
  const angle = dice(visual.id, turn * 4 + 3) * 2 * Math.PI + way * goes * t;
  return [{ angle, way, light: fade(since - start, RUN) }];
}

function fade(at: number, lasts: number): number {
  return Math.max(0, Math.min(1, at / COMES, (lasts - at) / COMES));
}
