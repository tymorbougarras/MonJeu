import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { isMercenary } from "@sovnation/engine-api/game/Influences";
import type { AttackLogicInput } from "../configuration/EngineConfig";
import { isGreatPower } from "../execution/nation/GreatPowers";
import type { Game, Player } from "./Game";

/**
 * What the attack rule (EngineConfig.attackLogic) looks at to take one tile of
 * free land: for the attack that takes it, and for the forecast that tells the
 * player what it would cost (GroundForecast.ts). Land that is held is fought
 * for by the law of the front (FrontBattle.ts).
 */
export function attackLogicInput(
  mg: Game,
  attacker: Player,
  attackTroops: number,
  tile: TileRef,
  borderSize: number,
): AttackLogicInput {
  return {
    terrain: mg.terrainType(tile),
    attackTroops,
    attacker: {
      type: attacker.type(),
      numTiles: attacker.numTilesOwned(),
      elite: isGreatPower(mg, attacker),
      hired: isMercenary(attacker.id()),
    },
    defender: null,
    defenderHasDefensePost: false,
    ground: mg.config().groundAt(mg.map(), tile, mg.ticks()),
    falloutRatio: mg.hasFallout(tile)
      ? mg.numTilesWithFallout() / mg.numLandTiles()
      : null,
    borderSize,
  };
}
