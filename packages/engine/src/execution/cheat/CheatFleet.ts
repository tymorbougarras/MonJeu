import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Game, Player, Unit } from "../../game/Game";
import { AircraftCarrierExecution } from "../air/AircraftCarrierExecution";
import { BomberExecution } from "../air/BomberExecution";
import { SubmarineExecution } from "../SubmarineExecution";
import {
  formationSpacing,
  formationTile,
  nearestWater,
} from "../utils/NavalFormation";
import { WarshipExecution } from "../WarshipExecution";

export type CheatShip =
  | UnitType.Warship
  | UnitType.AircraftCarrier
  | UnitType.Submarine;

export function isShip(type: UnitType): type is CheatShip {
  return (
    type === UnitType.Warship ||
    type === UnitType.AircraftCarrier ||
    type === UnitType.Submarine
  );
}

/** Puts a ship of `player` on the water at `tile`, free, on station there. */
export function launchShip(
  mg: Game,
  player: Player,
  type: CheatShip,
  tile: TileRef,
): Unit {
  const ship = player.buildUnit(type, tile, { patrolTile: tile }, true);
  switch (type) {
    case UnitType.Warship:
      mg.addExecution(new WarshipExecution(ship));
      break;
    case UnitType.AircraftCarrier:
      mg.addExecution(new AircraftCarrierExecution(ship));
      break;
    case UnitType.Submarine:
      // Under water from the start, as one that leaves a port.
      ship.setTargetable(false);
      mg.addExecution(new SubmarineExecution(ship));
      break;
  }
  return ship;
}

/** `count` ships side by side around `tile`. */
export function launchFleet(
  mg: Game,
  player: Player,
  type: CheatShip,
  tile: TileRef,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    launchShip(
      mg,
      player,
      type,
      formationTile(mg, tile, i, formationSpacing(type)),
    );
  }
}

/** Parks `count` bombers of `player` at its base nearest `near`, free. */
export function giveBombers(
  mg: Game,
  player: Player,
  near: TileRef,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    mg.addExecution(new BomberExecution(player, near, true));
  }
}

/** Sixteen directions, in 1/100ths: no sine, so the same on every machine. */
const COMPASS: readonly (readonly [number, number])[] = [
  [100, 0],
  [92, 38],
  [71, 71],
  [38, 92],
  [0, 100],
  [-38, 92],
  [-71, 71],
  [-92, 38],
  [-100, 0],
  [-92, -38],
  [-71, -71],
  [-38, -92],
  [0, -100],
  [38, -92],
  [71, -71],
  [92, -38],
];

/** Inland water smaller than this is a lake: no fleet is launched on one. */
const SEA_MIN_TILES = 500;

/** A stretch of sea about `distance` from `tile`, nearest to `home`. */
export function seaSpot(
  mg: Game,
  tile: TileRef,
  distance: number,
  home: TileRef | null,
  sea: number | null = null,
): TileRef | null {
  let best: TileRef | null = null;
  let bestD = Infinity;
  for (const reach of [distance, distance * 0.6, distance * 0.3]) {
    for (const [dx, dy] of COMPASS) {
      const found = nearestWater(
        mg,
        mg.x(tile) + (dx * reach) / 100,
        mg.y(tile) + (dy * reach) / 100,
        sea,
        4,
      );
      if (found === null) continue;
      if (
        !mg.isOcean(found) &&
        (mg.getWaterComponentSize(found) ?? 0) < SEA_MIN_TILES
      ) {
        continue;
      }
      const d = home === null ? 0 : mg.euclideanDistSquared(found, home);
      if (d < bestD) {
        best = found;
        bestD = d;
      }
    }
    if (best !== null) return best;
  }
  return null;
}
