import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import { CARRIER_TRADE_COVER } from "@sovnation/engine-lib/game/Balance";
import { Game, Player, Unit } from "../../game/Game";

/** A transport within this many tiles of its owner's warship is escorted. */
export const CONVOY_ESCORT_RADIUS = 12;

/**
 * SovNation convoys: a transport sailing next to one of its owner's
 * warships is escorted; the escort must be sunk first (warships hold fire,
 * fighters stay off its anti-aircraft cover).
 */
export function isEscorted(mg: Game, transport: Unit): boolean {
  const owner = transport.owner();
  return mg.anyUnitNearby(
    transport.tile(),
    CONVOY_ESCORT_RADIUS,
    [UnitType.Warship],
    (w) => w.isActive() && w.owner() === owner,
  );
}

/**
 * Whether a carrier of `owner`, or of an ally, flies cover over `tile`:
 * its trade ships there can't be captured.
 */
export function underCarrierCover(
  mg: Game,
  owner: Player,
  tile: TileRef,
): boolean {
  return mg.anyUnitNearby(
    tile,
    CARRIER_TRADE_COVER,
    [UnitType.AircraftCarrier],
    (c) =>
      isCarrierInService(c) &&
      (c.owner() === owner || c.owner().isFriendly(owner)),
  );
}

/** Same side: the same player or a friend (ally or teammate). */
export function sameSide(a: Player, b: Player): boolean {
  return a === b || a.isFriendly(b);
}
