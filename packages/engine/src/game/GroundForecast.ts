import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type GroundForecast,
  type Hardship,
  TerrainType,
} from "@sovnation/engine-api/game/GameTypes";
import { GROUND_RULES } from "@sovnation/engine-lib/game/Climate";
import { CLOSED_NAMES } from "@sovnation/engine-lib/game/ClosedGround";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import {
  type AttackLogicInput,
  terrainAttackBase,
} from "../configuration/EngineConfig";
import { attackLogicInput } from "./AttackInput";
import type { Game, Player } from "./Game";
import { seaFire } from "./SeaFire";

const TICKS_PER_SECOND = 10;

/**
 * SovNation: what an attack of `player` with `troops` would cost on `tile`,
 * for the card of the corner. It asks the rule the attack is fought with, so
 * it never says anything else than what will happen; nothing here changes
 * the game. Null where nobody can fight.
 */
export function groundForecast(
  mg: Game,
  player: Player,
  tile: TileRef,
  troops: number,
): GroundForecast | null {
  if (!mg.isLand(tile) || mg.isImpassable(tile)) return null;
  const owner = mg.owner(tile);
  const defender = owner.isPlayer() ? (owner as Player) : null;
  const front = 100;
  const input = attackLogicInput(
    mg,
    player,
    defender,
    Math.max(1, troops),
    tile,
    front,
    seaFire(mg, player, defender, true),
    true,
  );
  const hardships = hardshipsOf(mg, input);
  if (defender === player) {
    return {
      open: false,
      shut: null,
      loss: 0,
      kill: 0,
      pace: 0,
      hardships,
    };
  }
  const { attackerTroopLoss, defenderTroopLoss, tickFraction } = mg
    .config()
    .attackLogic(input);
  const joined = player.canAttack(tile);
  const barred = joined
    ? mg.shutFront(player.borderTiles(), owner.smallID())
    : null;
  const shut = barred === null ? null : mg.closedGround(barred);
  return {
    open: joined && shut === null,
    shut: shut === null ? null : CLOSED_NAMES[shut],
    loss: attackerTroopLoss,
    kill: defenderTroopLoss,
    // Tiles in a tick, over those of its front: how far the line moves.
    pace: TICKS_PER_SECOND / (tickFraction * front),
    hardships,
  };
}

function hardshipsOf(mg: Game, input: AttackLogicInput): Hardship[] {
  const config = mg.config();
  const out: Hardship[] = [];
  const plain = terrainAttackBase(TerrainType.Plains);
  const here = terrainAttackBase(input.terrain);
  if (input.terrain !== TerrainType.Plains) {
    out.push({
      what: input.terrain === TerrainType.Mountain ? "mountain" : "highland",
      loss: here.mag / plain.mag,
      slow: here.tileCost / plain.tileCost,
    });
  }
  if (input.defender !== null && input.defenderHasDefensePost) {
    out.push({
      what: "post",
      loss: config.defensePostDefenseBonus(),
      slow: config.defensePostSpeedBonus(),
    });
  }
  const ground = input.ground ?? Ground.Firm;
  const what = GROUND_NAMES[ground];
  if (what !== undefined) {
    const { loss, slow } = GROUND_RULES[ground];
    out.push({ what, loss, slow });
  }
  if (input.falloutRatio !== null) {
    const times = config.falloutDefenseModifier(input.falloutRatio);
    out.push({ what: "fallout", loss: times, slow: times });
  }
  if (input.seaPercent !== undefined && input.seaPercent !== 100) {
    const times = input.seaPercent / 100;
    out.push({
      what: times < 1 ? "ships" : "held_ships",
      loss: times,
      slow: times,
    });
  }
  if (input.defender?.isTraitor === true) {
    out.push({
      what: "traitor",
      loss: config.traitorDefenseDebuff(),
      slow: config.traitorSpeedDebuff(),
    });
  }
  return out;
}

const GROUND_NAMES: Partial<Record<Ground, Hardship["what"]>> = {
  [Ground.Mud]: "mud",
  [Ground.Snow]: "snow",
  [Ground.Polar]: "polar",
};
