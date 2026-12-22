import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { GameLike, UnitLike } from "@sovnation/engine-api/game/ReadViews";
import { isCarrierInService } from "./Airlift";

// SovNation: the EMP missile, the smallest and cheapest thing one country can
// fire at another. Any building launches it, and so do carriers and
// submarines. It breaks nothing, takes no land and leaves no fallout: the
// building it hits stops working for a while.
//
// Like a strike (StrikeRules.ts) it leaves a building alone for a while once
// it is back in service, but only from other EMP missiles, and it never
// switches off more than a quarter of a country at once.

/** Gold of a missile, and what each one fired lately adds to the next. */
export const EMP_PRICE = 50_000;
export const EMP_PRICE_STEP = 25_000;
/** "Lately", for the price (ticks, 1 min). */
export const EMP_PRICE_TICKS = 600;

/** Farthest it flies from its launcher (tiles). */
export const EMP_RANGE = 100;
/** Tiles per tick: under 6 seconds to the end of its range. */
export const EMP_SPEED = 2;
/** Its flight is flat: this much of the distance, and no least height. */
export const EMP_ARC_SHARE = 1 / 6;
/** Ticks before the same launcher fires again (1 min). */
export const EMP_RELOAD_TICKS = 600;
/** A click this close to a building aims at it (tiles). */
export const EMP_AIM_RADIUS = 15;

/** How long what is hit stays out of service (ticks, 30 s). */
export const EMP_OFF_TICKS = 300;
/** Back in service, a building is safe from another one (ticks, 2 min). */
export const EMP_SHELTER_TICKS = 1200;
/** Most of a country's buildings they hold off at once (one at least). */
export const EMP_MAX_SHARE = 0.25;

/**
 * A city that is off cuts its soldiers from the army: this many times what it
 * adds to the troop cap, and no more than EMP_CITY_MAX_SHARE of the army.
 */
export const EMP_CITY_FACTOR = 1.5;
export const EMP_CITY_MAX_SHARE = 0.25;
/** Share of them that comes back with the city; the rest is lost. */
export const EMP_CITY_RETURN_SHARE = 0.8;

/**
 * Ticks between two missiles a launcher stops, per level: a small shot of its
 * own, never the one it keeps for bombs.
 */
export const EMP_SAM_TICKS = 30;
/** Ticks between two missiles a defence post stops (20 s). */
export const EMP_POST_TICKS = 200;

/** What a missile does to the target's opinion of whoever fired it. */
export const EMP_RELATION = -20;

/** Everything that launches it: any building (a bridge is none). */
export const EMP_LAUNCHERS: readonly UnitType[] = [
  ...Structures.types.filter((type) => type !== UnitType.MilitaryBridge),
  UnitType.AircraftCarrier,
  UnitType.Submarine,
];

/** Whether `unit` launches missiles, whatever it still has to reload. */
export function canLaunchEmp(unit: UnitLike): boolean {
  if (unit.type() === UnitType.AircraftCarrier) return isCarrierInService(unit);
  return unit.isActive() && !unit.isUnderConstruction();
}

/** The building of another country a click on `tile` aims at, or null. */
export function empTargetNear<U extends UnitLike & { id(): number }>(
  game: Pick<GameLike, "nearbyUnits">,
  attackerSmallID: number,
  tile: TileRef,
): U | null {
  let best: U | null = null;
  let bestD = Infinity;
  for (const { unit, distSquared } of game.nearbyUnits(
    tile,
    EMP_AIM_RADIUS,
    Structures.types,
    undefined,
    true,
  )) {
    if (!unit.isActive() || unit.owner().smallID() === attackerSmallID) {
      continue;
    }
    const u = unit as U;
    if (
      distSquared < bestD ||
      (distSquared === bestD && best !== null && u.id() < best.id())
    ) {
      best = u;
      bestD = distSquared;
    }
  }
  return best;
}
