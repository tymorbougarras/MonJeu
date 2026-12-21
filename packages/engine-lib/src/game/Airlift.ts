import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { UnitLike } from "@sovnation/engine-api/game/ReadViews";

// SovNation: what an airlift can do. The engine applies these rules and the
// client explains them (why a click sends nothing, how many troops fly).
// Troops are ten times what the player reads: 200_000 is "20K".

/** Farthest an airlift can drop troops from its airport or carrier. */
export const AIRLIFT_RANGE = 350;
/** Most troops one transport plane carries, per airport level. */
export const AIRLIFT_TROOPS_PER_LEVEL = 200_000;
/** Most troops one transport plane carries from a carrier. */
export const CARRIER_AIRLIFT_TROOPS = 250_000;

/** An airport or carrier that can launch planes. */
export function isAirBase(unit: UnitLike): boolean {
  return (
    unit.isActive() &&
    !unit.isUnderConstruction() &&
    (unit.type() === UnitType.Airport ||
      unit.type() === UnitType.AircraftCarrier)
  );
}

/** Most troops a transport plane from `base` carries. */
export function airliftCapacity(base: UnitLike): number {
  return base.type() === UnitType.AircraftCarrier
    ? CARRIER_AIRLIFT_TROOPS
    : AIRLIFT_TROOPS_PER_LEVEL * base.level();
}

/**
 * The air base of `units` nearest `tile` within AIRLIFT_RANGE, or null.
 * Ties go to the lower unit id, so every client picks the same one.
 */
export function nearestAirBaseOf<U extends UnitLike & { id(): number }>(
  map: Pick<GameMap, "euclideanDistSquared">,
  units: readonly U[],
  tile: TileRef,
): U | null {
  let best: U | null = null;
  let bestD = AIRLIFT_RANGE * AIRLIFT_RANGE + 1;
  for (const base of units) {
    if (!isAirBase(base)) continue;
    const d = map.euclideanDistSquared(base.tile(), tile);
    if (d < bestD || (d === bestD && best !== null && base.id() < best.id())) {
      best = base;
      bestD = d;
    }
  }
  return best;
}
