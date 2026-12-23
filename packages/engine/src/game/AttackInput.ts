import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isMercenary } from "@sovnation/engine-api/game/Influences";
import type { AttackLogicInput } from "../configuration/EngineConfig";
import { isGreatPower } from "../execution/nation/GreatPowers";
import { armyField } from "./ArmyField";
import type { Game, Player } from "./Game";
import { type SeaFire, seaFireAt } from "./SeaFire";

/**
 * What the attack rule (EngineConfig.attackLogic) looks at to take one tile:
 * for the attack that takes it, and for the forecast that tells the player
 * what it would cost (GroundForecast.ts). `defender` is null on free land.
 */
export function attackLogicInput(
  mg: Game,
  attacker: Player,
  defender: Player | null,
  attackTroops: number,
  tile: TileRef,
  borderSize: number,
  /** The ships that weigh in it (seaFire). */
  ships: SeaFire | null,
  /** Asked from outside a tick: leaves no trace (ArmyField.densityNow). */
  peek = false,
): AttackLogicInput {
  // SovNation living army: the defence is the defender's mass around the
  // tile (with a small militia where it has none), counted as if its whole
  // country were that dense.
  const field = armyField(mg);
  const defenderTroops =
    defender === null
      ? 0
      : field === null
        ? defender.troops()
        : (peek
            ? field.densityNow(defender, tile)
            : field.localDensity(defender, tile)) *
          Math.max(1, defender.numTilesOwned());
  // Same test as scanning nearbyUnits() for a post owned by the defender
  // (active, not under construction, within range), without building a
  // result array per conquered tile — this runs for every tile of every
  // attack on the map.
  const defenderHasDefensePost =
    defender !== null &&
    mg.hasUnitNearby(
      tile,
      mg.config().defensePostRange(),
      UnitType.DefensePost,
      defender.id(),
    );
  return {
    terrain: mg.terrainType(tile),
    attackTroops,
    attacker: {
      type: attacker.type(),
      numTiles: attacker.numTilesOwned(),
      elite: isGreatPower(mg, attacker),
      hired: isMercenary(attacker.id()),
    },
    defender:
      defender === null
        ? null
        : {
            type: defender.type(),
            numTiles: defender.numTilesOwned(),
            troops: defenderTroops,
            isTraitor: defender.isTraitor(),
            isDisconnectedTeammate:
              defender.isDisconnected() && attacker.isOnSameTeam(defender),
            hired: isMercenary(defender.id()),
          },
    defenderHasDefensePost,
    ground: mg.config().groundAt(mg.map(), tile, mg.ticks()),
    falloutRatio: mg.hasFallout(tile)
      ? mg.numTilesWithFallout() / mg.numLandTiles()
      : null,
    seaPercent: ships === null ? undefined : seaFireAt(mg, ships, tile),
    borderSize,
  };
}
