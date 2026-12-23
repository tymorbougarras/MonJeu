import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { UnitLike } from "@sovnation/engine-api/game/ReadViews";

// SovNation: the naval blockade. Enough hostile ships off a port, and more
// than defend it, and it trades no more by sea: the ships it would send or
// receive stay at the quay and whoever holds the sea takes a share of their
// gold. The answers: break the fleet, bring ships of one's own, or trade by
// plane.

/** Ships this close to a port (tiles) hold the sea around it. */
export const BLOCKADE_RANGE = 90;
/** Ships it takes to close a port; a carrier counts for CARRIER_WEIGHT. */
export const BLOCKADE_SHIPS = 2;
const CARRIER_WEIGHT = 2;
/** Share of the gold of a ship kept at the quay that the blockader takes. */
export const BLOCKADE_SHARE = 0.5;
/** The ships that close a port, or keep it open. */
export const BLOCKADE_TYPES = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
] as const;

export type SeaSide = "hostile" | "defender" | "neutral";

/**
 * Who holds `ships`, all of them within BLOCKADE_RANGE of a port and on its
 * sea, closed: the hostile owner with the most ships (in the order given
 * when equal), if they are enough and more than the defenders'.
 */
export function blockader<P>(
  ships: Iterable<Pick<UnitLike, "type"> & { owner(): P }>,
  sideOf: (owner: P) => SeaSide,
): P | null {
  const fleets = new Map<P, number>();
  let defence = 0;
  for (const ship of ships) {
    const owner = ship.owner();
    const side = sideOf(owner);
    if (side === "neutral") continue;
    const weight =
      ship.type() === UnitType.AircraftCarrier ? CARRIER_WEIGHT : 1;
    if (side === "defender") defence += weight;
    else fleets.set(owner, (fleets.get(owner) ?? 0) + weight);
  }
  let best: P | null = null;
  let most = Math.max(BLOCKADE_SHIPS - 1, defence);
  for (const [owner, weight] of fleets) {
    if (weight > most) {
      best = owner;
      most = weight;
    }
  }
  return best;
}
