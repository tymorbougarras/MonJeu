import { UnitType } from "@sovnation/engine-api/game/GameTypes";

/**
 * SovNation: how fast warships, submarines and carriers sail. A ship alone on
 * its way somewhere gives all its engines have; ships that sail together keep
 * together; close to an enemy, or on patrol, each has its fighting pace.
 *
 * In half tiles per tick (a tick is a tenth of a second): whole numbers, so
 * that every client counts the same tiles.
 */
export interface SeaPace {
  fight: number;
  company: number;
  alone: number;
}

const SWIFT: SeaPace = { fight: 2, company: 4, alone: 6 };
const HEAVY: SeaPace = { fight: 1, company: 3, alone: 4 };

export type SailorType =
  | UnitType.Warship
  | UnitType.Submarine
  | UnitType.AircraftCarrier;

/** The ships a player sends somewhere. */
export const SAILORS: readonly SailorType[] = [
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.AircraftCarrier,
];

export function seaPace(type: UnitType): SeaPace {
  return type === UnitType.AircraftCarrier ? HEAVY : SWIFT;
}

/** A ship gains half a tile per tick every this many ticks. */
export const GATHER_WAY_TICKS = 2;
/** It loses half a tile per tick every this many tiles, up to its spot... */
export const BRAKING_TILES = 5;
/** ...which it reaches at its fighting pace, from this far. */
export const LAST_TILES = 6;

/** What its hull loses to turn and get under way, on a crossing (ticks). */
const GATHERS_WAY = 12;

/** The pace a ship of this type may keep up `left` tiles from its spot. */
export function paceNear(type: UnitType, top: number, left: number): number {
  const { fight } = seaPace(type);
  const more = Math.floor(Math.max(0, left - LAST_TILES) / BRAKING_TILES);
  return Math.max(fight, Math.min(top, fight + more));
}

/**
 * About how long these ships take to sail `tiles` together, or the only one
 * of them alone: what the orders on the map announce (ticks).
 */
export function sailingTicks(
  types: readonly UnitType[],
  tiles: number,
): number {
  if (types.length === 0) return 0;
  const alone = types.length === 1;
  const pace = Math.min(
    ...types.map((t) => (alone ? seaPace(t).alone : seaPace(t).company)),
  );
  const slow = Math.min(...types.map((t) => seaPace(t).fight));
  const braking = Math.min(tiles, LAST_TILES + (pace - slow) * BRAKING_TILES);
  return (
    GATHERS_WAY +
    Math.ceil(((tiles - braking) * 2) / pace + (braking * 4) / (pace + slow))
  );
}
