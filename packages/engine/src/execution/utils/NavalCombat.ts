import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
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

/**
 * Whether the fleets of `a` and `b` fight on sight: their countries are at
 * war, or play for rival teams. Tribes are at war with everyone.
 */
export function areFoesAtSea(mg: Game, a: Player, b: Player): boolean {
  if (a === b || !a.canAttackPlayer(b, true)) return false;
  return (
    mg.wars().atWar(a, b) ||
    (a.team() !== null && b.team() !== null) ||
    a.type() === PlayerType.Bot ||
    b.type() === PlayerType.Bot
  );
}

/**
 * Whether the ships of `owner` fight `foe`, a warship, a carrier or a
 * submarine: at war with its country, or while it is after one of theirs, a
 * merchant or a boat included. The ships of a country that does neither pass
 * each other by.
 */
export function engages(mg: Game, owner: Player, foe: Unit): boolean {
  if (areFoesAtSea(mg, owner, foe.owner())) return true;
  return (
    foe.targetUnit()?.owner() === owner &&
    foe.owner() !== owner &&
    owner.canAttackPlayer(foe.owner(), true)
  );
}

const FIGHTING_SHIPS: ReadonlySet<UnitType> = new Set([
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
]);

/** Whether the ships of `owner` fire at `unit`: see `engages` for its kind. */
export function firesAt(mg: Game, owner: Player, unit: Unit): boolean {
  return FIGHTING_SHIPS.has(unit.type())
    ? engages(mg, owner, unit)
    : unit.owner() !== owner && owner.canAttackPlayer(unit.owner(), true);
}
