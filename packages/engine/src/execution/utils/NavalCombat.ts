import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import { CARRIER_TRADE_COVER } from "@sovnation/engine-lib/game/Balance";
import {
  BARGE_COVER_RANGE,
  isShipInService,
} from "@sovnation/engine-lib/game/SeaRules";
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
 * SovNation: whether the warship at `from` leaves that boat alone for now: one
 * of its owner's is close enough, to the one or to the other, to be fought
 * first. The guns of a coast don't care.
 */
export function isCovered(mg: Game, transport: Unit, from: TileRef): boolean {
  const owner = transport.owner();
  const isEscort = (w: Unit) => w.owner() === owner && isShipInService(w);
  return [transport.tile(), from].some((tile) =>
    mg.anyUnitNearby(tile, BARGE_COVER_RANGE, [UnitType.Warship], isEscort),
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

/**
 * Whether the ships of `owner` fire at `unit`: see `engages` for its kind. A
 * boat full of soldiers is an enemy's, or bound for the coast of their side.
 */
export function firesAt(mg: Game, owner: Player, unit: Unit): boolean {
  if (FIGHTING_SHIPS.has(unit.type())) return engages(mg, owner, unit);
  const other = unit.owner();
  if (other === owner || !owner.canAttackPlayer(other, true)) return false;
  if (unit.type() !== UnitType.TransportShip) return true;
  if (areFoesAtSea(mg, owner, other)) return true;
  const beach = unit.targetTile();
  const landsOn = beach === undefined ? null : mg.owner(beach);
  return landsOn?.isPlayer() === true && sameSide(landsOn as Player, owner);
}
