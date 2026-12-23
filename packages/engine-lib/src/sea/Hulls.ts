import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Hull } from "./Helm";

const hull = (
  length: number,
  width: number,
  radius: number,
  top: number,
  heavy: number,
  lane = 0,
): Hull => ({ length, width, radius, top, heavy, lane, isSmall: length < 10 });

/** What every kind of ship can do. */
export const HULLS: Partial<Record<UnitType, Hull>> = {
  [UnitType.TransportShip]: hull(7.4, 2, 5, 1.2, 6),
  [UnitType.TradeShip]: hull(6.4, 1.7, 7, 1.2, 12, 2.1),
  [UnitType.Warship]: hull(14.2, 3.7, 10, 3, 7),
  [UnitType.Submarine]: hull(11.7, 3.1, 7, 3, 6),
  [UnitType.AircraftCarrier]: hull(24.2, 8.9, 18, 2, 12),
};

/** Those of a fleet, the greatest first: they take their step in this order,
 *  for the small ones make way for the great. */
export const FLEET = [
  UnitType.AircraftCarrier,
  UnitType.Warship,
  UnitType.Submarine,
] as const;
