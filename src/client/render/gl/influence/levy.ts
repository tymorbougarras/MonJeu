/**
 * levy — a general mobilization: which way the soldiers of a town walk to the
 * border, and when they do.
 */

import {
  LEVY_HOME_TICKS,
  LEVY_POUR_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";

/** What it needs to know of the map. */
export interface Ground {
  isLand(x: number, y: number): boolean;
  /** Small id of who holds it, 0: nobody. */
  ownerAt(x: number, y: number): number;
}

/** A way out of a town: a direction, and how many tiles it goes. */
export interface Way {
  x: number;
  y: number;
  far: number;
}

const TURNS = 20;
const FURTHEST = 60;
/** The shore is held too, but the border first: as if it were further. */
const SHORE = 2.4;
/** Water this wide at most is a river: they cross it, but rather not. */
const RIVER = 7;
const CROSSING = 1.3;
/** Two ways of a town go apart at least this much (cosine). */
const APART = 0.35;
/** A second way is worth it when it isn't this much longer. */
const LONGER = 2.2;
/** Closer than that nobody has to walk. */
const NEAREST = 2.5;

/** Seconds the towns send soldiers for, and that they take to come home. */
export const POURS_IN = LEVY_POUR_TICKS / 10;
export const HOME_IN = LEVY_HOME_TICKS / 10;

/** The ways out of a town of `owner` at (x, y), nearest border first. */
export function waysOut(
  ground: Ground,
  owner: number,
  x: number,
  y: number,
  most = 2,
): Way[] {
  const all: (Way & { cost: number })[] = [];
  for (let i = 0; i < TURNS; i++) {
    const a = ((i + 0.5) / TURNS) * Math.PI * 2;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const way = { x: dx, y: dy, far: 0 };
    let cost = 1;
    let wet = 0;
    let far = 1;
    for (; far < FURTHEST; far++) {
      const tx = Math.floor(x + dx * far);
      const ty = Math.floor(y + dy * far);
      if (!ground.isLand(tx, ty)) {
        if (++wet > RIVER) break;
        continue;
      }
      if (ground.ownerAt(tx, ty) !== owner) break;
      if (wet > 0) cost *= CROSSING;
      wet = 0;
      way.far = far;
    }
    if (far === FURTHEST) continue;
    all.push({ ...way, cost: way.far * cost * (wet > RIVER ? SHORE : 1) });
  }
  all.sort((a, b) => a.cost - b.cost);
  const ways: Way[] = [];
  for (const { cost, ...way } of all) {
    if (way.far < NEAREST || cost > all[0].cost * LONGER + 6) continue;
    if (ways.some((w) => w.x * way.x + w.y * way.y > APART)) continue;
    ways.push(way);
    if (ways.length === most) break;
  }
  return ways;
}
