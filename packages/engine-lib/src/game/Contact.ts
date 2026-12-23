import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { ColumnState } from "@sovnation/engine-api/game/GameUpdates";
import {
  CRUSH_FROM,
  CRUSH_MOST,
  EDGE,
  FRONT_CELLS_LEAST,
  FRONT_CELLS_MOST,
  FRONT_CELLS_PER_ROOT,
  FRONT_SPEED,
  GARRISON,
  GARRISON_MOST,
  GROUND_MOST,
  KILL,
  LOSS_CAP,
  TRIBE_GARRISON,
  TRIBE_GARRISON_MOST,
  POST_WEIGHT,
  SPILL_MOST,
  SPILL_STEP,
} from "./Balance";
import { GROUND_RULES } from "./Climate";
import { Ground } from "./Seasons";

/**
 * SovNation: the law of the front, in plain numbers. At each place, the
 * soldiers of the two countries are counted; the more numerous advances, the
 * fewer falls back, equals hold. The battle, what the player is told before
 * a click and the computer countries all ask here.
 *
 * Only + - x / and square roots: the same on every machine.
 */

/**
 * How many are `mine` for each one across, whose ground makes them worth
 * `weight` each. With nobody across, as many as there are.
 */
export function contactRatio(
  mine: number,
  weight: number,
  theirs: number,
): number {
  return mine / Math.max(1, weight * theirs);
}

/** Tiles side by side at one place. */
const PLACE_TILES = 8;

/** Tiles a second the line moves for the side that has `ratio`; 0: it holds. */
export function lineSpeed(ratio: number): number {
  if (!(ratio > EDGE)) return 0;
  const crushed = Math.sqrt(Math.max(1, ratio / CRUSH_FROM));
  return FRONT_SPEED * (1 - EDGE / ratio) * Math.min(CRUSH_MOST, crushed);
}

/** What a side that has `ratio` does there. */
export function verdictOf(ratio: number): ColumnState {
  if (ratio > EDGE) return ColumnState.Advances;
  return ratio * EDGE < 1 ? ColumnState.FallsBack : ColumnState.Holds;
}

/**
 * The dead of a second at a place where `sent` attack `there` soldiers and
 * `militia` inhabitants, on ground worth `weight` to those who hold it. Each
 * side loses what the other can do to it, never more than LOSS_CAP allows.
 */
export function contactLosses(
  sent: number,
  there: number,
  militia: number,
  weight: number,
): { attacker: number; defender: number } {
  return {
    attacker: KILL * Math.min(weight * (there + militia), LOSS_CAP * sent),
    defender: KILL * Math.min(sent, LOSS_CAP * there),
  };
}

/**
 * What each tile taken costs the attacker: those the front loses while the
 * line gets there, and the `garrison` it leaves. `held`: what holds a place,
 * in attackers (weight times soldiers and inhabitants), against `there` of
 * its own. Infinity where the line doesn't move.
 */
export function tileCost(
  there: number,
  held: number,
  slowness: number,
  garrison: number,
): number {
  const speed = lineSpeed(contactRatio(there, 1, held));
  if (!(speed > 0)) return Infinity;
  // A soldier in the window of three places is hit by a third of each.
  const dead = (KILL * Math.min(held, LOSS_CAP * there)) / 3;
  return garrison + (dead * slowness) / (speed * PLACE_TILES);
}

/** How wide a front a country of that many tiles opens, in cells. */
export function frontCells(tiles: number): number {
  const n = Math.round(Math.sqrt(tiles) * FRONT_CELLS_PER_ROOT);
  return Math.min(FRONT_CELLS_MOST, Math.max(FRONT_CELLS_LEAST, n));
}

/**
 * How wide it is two seconds later, when each defender of its `cells` faces
 * `ratio` attackers: as wide as it takes for them to be CRUSH_FROM.
 */
export function spillOver(tiles: number, cells: number, ratio: number): number {
  const least = frontCells(tiles);
  const wanted = Math.min(
    least * SPILL_MOST,
    Math.max(least, Math.round((cells * ratio) / CRUSH_FROM)),
  );
  return Math.max(
    cells - SPILL_STEP,
    Math.min(cells + SPILL_STEP, wanted),
    least,
  );
}

/** How many stay on each tile taken by a country with that army and land. */
export function garrisonOf(
  troops: number,
  tiles: number,
  fromTribe = false,
): number {
  const average = troops / Math.max(1, tiles);
  return fromTribe
    ? Math.min(TRIBE_GARRISON_MOST, TRIBE_GARRISON * average)
    : Math.min(GARRISON_MOST, GARRISON * average);
}

/** What the ground of a tile does to a battle, for those who hold it. */
export interface HeldGround {
  terrain: TerrainType;
  /** A defence post of theirs in range. */
  post: boolean;
  /** Snow, mud… */
  ground?: Ground;
  /** Times harder in the fallout of a bomb (1: none). */
  fallout: number;
  /** Times easier when a traitor holds it (1: it isn't one). */
  traitor: number;
  /** Times easier, or harder, for the ships off that coast (SeaRules'
   *  seaFirePercent; 1 or left out: none counts). */
  ships?: number;
}

const TERRAIN_WEIGHT: Partial<Record<TerrainType, number>> = {
  [TerrainType.Highland]: 1.25,
  [TerrainType.Mountain]: 1.5,
};
const TERRAIN_SLOWNESS: Partial<Record<TerrainType, number>> = {
  [TerrainType.Highland]: 1.5,
  [TerrainType.Mountain]: 2,
};

/** How many attackers each soldier who holds that ground is worth. */
export function groundWeight(g: HeldGround): number {
  return Math.min(
    GROUND_MOST,
    (TERRAIN_WEIGHT[g.terrain] ?? 1) *
      (g.post ? POST_WEIGHT : 1) *
      GROUND_RULES[g.ground ?? Ground.Firm].loss *
      g.fallout *
      g.traitor *
      (g.ships ?? 1),
  );
}

/** How many times slower than a plain that tile is taken. */
export function groundSlowness(
  terrain: TerrainType,
  ground: Ground,
  fallout: number,
): number {
  return (TERRAIN_SLOWNESS[terrain] ?? 1) * GROUND_RULES[ground].slow * fallout;
}
