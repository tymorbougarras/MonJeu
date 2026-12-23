import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { UnitLike } from "@sovnation/engine-api/game/ReadViews";

/**
 * SovNation: what ships are worth on land and on the trade routes, the same
 * for people and computers. One way of counting them, everywhere: a warship is
 * one, a carrier two, a submarine nothing, as long as it is fit to fight and
 * not on its way to mend.
 */

/** Distance of every measure a ship takes against the land, tiles. */
export const SEA_FIRE_RANGE = 40;
/** A fourth ship adds nothing: a rich fleet must spread out. */
export const SEA_FIRE_MAX_SHIPS = 3;
/**
 * Percent of what a tile costs, in soldiers and in time, by how many more
 * ships the attacker has off that coast than the defender: from three fewer to
 * three more.
 */
const SEA_FIRE_PERCENT = [150, 135, 120, 100, 80, 65, 50] as const;
/** Under this share of its hull a ship counts for nothing: it goes home. */
export const SHIP_SERVICE_HULL = 0.3;

/** What a ship of this kind counts for. */
export function shipWeight(type: UnitType): number {
  if (type === UnitType.Warship) return 1;
  return type === UnitType.AircraftCarrier ? 2 : 0;
}

/** Whether a warship or a carrier counts at all, wherever it is. */
export function isShipInService(ship: UnitLike): boolean {
  return (
    ship.isActive() &&
    !ship.isUnderConstruction() &&
    ship.warshipState().state === "patrolling" &&
    ship.health() >= ship.maxHealth() * SHIP_SERVICE_HULL
  );
}

/** What a tile costs to take, in percent, with that many ships off its coast. */
export function seaFirePercent(attackers: number, defenders: number): number {
  const more =
    Math.min(attackers, SEA_FIRE_MAX_SHIPS) -
    Math.min(defenders, SEA_FIRE_MAX_SHIPS);
  return SEA_FIRE_PERCENT[more + SEA_FIRE_MAX_SHIPS];
}
