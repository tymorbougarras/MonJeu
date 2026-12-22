import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  coastalBatteryRange,
  surveyCoast,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { Game, Player } from "@sovnation/engine/game/Game";

/**
 * Gives `owner` the shore nobody holds within `range` of `around`: what a
 * coastal battery there defends.
 */
export function holdCoast(
  game: Game,
  owner: Player,
  around: TileRef,
  range = coastalBatteryRange(1),
): void {
  for (const tile of surveyCoast(game.map(), around, range).tiles) {
    if (!game.hasOwner(tile)) owner.conquer(tile);
  }
}
