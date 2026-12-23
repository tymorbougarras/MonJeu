/**
 * What a train is made of: its engine and its cars.
 *
 * Trains have four ages: steam, diesel, electric and the fast train. A small
 * station sends out the oldest, a central one the newest, and all of them move
 * on by one as the game grows old: one sees at a glance what a country's
 * railways are worth. Two trains out of three carry goods, the others people;
 * the same train is made of the same cars whoever looks at it.
 *
 * The cars are the columns of the atlas (scripts/sovnation/train_models.py).
 */

import type { Stage } from "../places/Stages";

/** Name, and how long it is between its couplings, tiles. */
export const CARS = [
  ["steam", 2.72],
  ["tender", 1.6],
  ["diesel", 3.0],
  ["electric", 3.06],
  ["bullet", 3.4],
  ["saloon", 2.5],
  ["coach", 2.7],
  ["swift", 2.72],
  ["van", 2.3],
  ["hopper", 2.22],
  ["tanker", 2.28],
  ["boxes", 2.7],
  ["boxes2", 2.7],
  ["timber", 2.5],
] as const;
export type CarName = (typeof CARS)[number][0];

export const enum Age {
  Steam,
  Diesel,
  Electric,
  Fast,
}

/** Ticks after which the trains of every station are of the next age: about
 *  half a game. */
const LATER = 15_000;

/** Goods of each age: what stands beside what. */
const GOODS: Record<Exclude<Age, Age.Fast>, readonly CarName[]> = {
  [Age.Steam]: ["van", "hopper", "timber"],
  [Age.Diesel]: ["hopper", "tanker", "van", "timber", "boxes"],
  [Age.Electric]: ["boxes", "boxes2", "tanker", "boxes2", "boxes"],
};

export interface Car {
  /** Its column in the atlas. */
  readonly model: number;
  /** Tiles from the middle of the engine to its own. */
  readonly behind: number;
  readonly long: number;
  /** It is pulled backwards: the tail of a fast train. */
  readonly reversed: boolean;
}

export interface Composed {
  readonly age: Age;
  /** From the engine to the last car. */
  readonly cars: readonly Car[];
}

const columnOf = (name: CarName) => CARS.findIndex(([n]) => n === name);

/** `train`: a number of its own; `n`: how many vehicles it has. */
export function composed(
  stage: Stage,
  startTick: number,
  train: number,
  n: number,
): Composed {
  const people = train % 3 === 0;
  let age = stage - 1 + (startTick >= LATER ? 1 : 0);
  // The fast train carries people only.
  if (age === Age.Fast && !people) age = Age.Electric;
  const names: CarName[] = [];
  if (age === Age.Steam) names.push("steam", "tender");
  else if (age === Age.Diesel) names.push("diesel");
  else names.push(age === Age.Electric ? "electric" : "bullet");
  if (people) {
    const car =
      age === Age.Steam ? "saloon" : age === Age.Fast ? "swift" : "coach";
    while (names.length < n) names.push(car);
  } else {
    // Two of a kind, then two of another.
    const goods = GOODS[age as Exclude<Age, Age.Fast>];
    const first = Math.floor(train / 3);
    for (let k = 0; names.length < n; k++) {
      names.push(goods[(first + (k >> 1)) % goods.length]);
    }
  }
  const tail = age === Age.Fast && n > 2;
  if (tail) names[n - 1] = "bullet";
  let behind = 0;
  const cars = names.slice(0, n).map((name, i): Car => {
    const model = columnOf(name);
    const long = CARS[model][1];
    if (i > 0) behind += (CARS[columnOf(names[i - 1])][1] + long) / 2;
    return { model, behind, long, reversed: tail && i === n - 1 };
  });
  return { age, cars };
}
