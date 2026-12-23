import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  AIRPORT_SONAR_RANGE,
  PORT_SONAR_RANGE,
  WARSHIP_SONAR_RANGE,
} from "@sovnation/engine-lib/game/Balance";
import type { Game, Unit } from "../../game/Game";
import { areFoesAtSea } from "./NavalCombat";

/**
 * Sonar: warships, and ports and airports from closer. A carrier can't see
 * below the waves: that is the submarine's prey.
 */
const SONAR: Partial<Record<UnitType, number>> = {
  [UnitType.Warship]: WARSHIP_SONAR_RANGE,
  [UnitType.Port]: PORT_SONAR_RANGE,
  [UnitType.Airport]: AIRPORT_SONAR_RANGE,
};
const DETECTORS = [UnitType.Warship, UnitType.Port, UnitType.Airport];

/**
 * The port or airport of a country it is not at peace with, or the warship
 * that fights it, that hears it at `tile`; or null.
 */
export function whoHears(mg: Game, tile: TileRef, sub: Unit): Unit | null {
  const owner = sub.owner();
  let ear: Unit | null = null;
  mg.anyUnitNearby(tile, WARSHIP_SONAR_RANGE, DETECTORS, (u) => {
    const range = SONAR[u.type()]!;
    if (
      !u.isActive() ||
      u.isUnderConstruction() ||
      u.owner() === owner ||
      u.owner().isPeacefulWith(owner) ||
      (u.type() === UnitType.Warship && !areFoesAtSea(mg, u.owner(), owner)) ||
      mg.euclideanDistSquared(tile, u.tile()) > range * range
    ) {
      return false;
    }
    ear = u;
    return true;
  });
  return ear;
}
