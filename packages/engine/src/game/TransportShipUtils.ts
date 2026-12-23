import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import {
  boatsLeft,
  boatsLeftForMainland,
} from "@sovnation/engine-lib/game/Islets";
import { SpatialQuery } from "../pathfinding/spatial/SpatialQuery";
import { armyField } from "./ArmyField";
import { Game, Player } from "./Game";

/** SovNation: how many more boats `player` may send to land at `landing`. */
export function boatsLeftFor(
  game: Game,
  player: Player,
  landing: TileRef,
): number {
  return boatsLeft(game, player, landing, game.config().boatMaxNumber());
}

/** Whether all the boats for lands bigger than a small island are at sea. */
export function mainlandBoatsOut(game: Game, player: Player): boolean {
  return boatsLeftForMainland(game, player, game.config().boatMaxNumber()) < 1;
}

export function canBuildTransportShip(
  game: Game,
  player: Player,
  tile: TileRef,
): TileRef | false {
  const other = game.owner(tile);
  if (other === player) {
    return false;
  }
  if (other.isPlayer() && !player.canAttackPlayer(other)) {
    return false;
  }

  const dst = targetTransportTile(game, player, tile);
  if (dst === null || boatsLeftFor(game, player, dst) < 1) {
    return false;
  }
  // SovNation: crossing an ocean takes a carrier.
  if (!canLandOn(game, player, dst)) {
    return false;
  }

  const spatial = new SpatialQuery(game);
  return spatial.closestShoreByWater(player, dst) ?? false;
}

export function targetTransportTile(
  gm: Game,
  attacker: Player,
  tile: TileRef,
): TileRef | null {
  const spatial = new SpatialQuery(gm);
  // Only consider landing shores the attacker can actually reach by water, so a
  // shore facing a disconnected inland lake is never chosen as the target.
  return spatial.closestReachableShore(gm.owner(tile), attacker, tile);
}

export function bestShoreDeploymentSource(
  gm: Game,
  player: Player,
  dst: TileRef,
): TileRef | null {
  const spatial = new SpatialQuery(gm);
  return spatial.closestShoreByWater(player, dst);
}

/**
 * Our shore a boat with `troops` leaves for `landing` from: `nearest`, the
 * closest by water, unless hardly anybody stands on that land. A beach we
 * just took is nearer than home, but the army is still home and cannot walk
 * there. Exact when the boat sails; to plan, as the crow flies.
 */
export function launchShore(
  game: Game,
  player: Player,
  landing: TileRef,
  nearest: TileRef,
  troops: number,
  exact: boolean,
): TileRef {
  const land = armyField(game)?.landmasses(player);
  if (land === undefined || land.troops.size < 2) return nearest;
  const enough = Math.min(troops, Math.max(...land.troops.values())) / 2;
  const holds = (t: TileRef) => {
    const k = land.of(t);
    return k !== undefined && (land.troops.get(k) ?? 0) >= enough;
  };
  if (holds(nearest)) return nearest;
  if (exact) {
    return (
      new SpatialQuery(game).closestShoreByWater(player, landing, holds) ??
      nearest
    );
  }
  const sea = game.getWaterComponent(landing);
  let best = nearest;
  let least = Infinity;
  player.borderTiles().forEach((t) => {
    if (!game.isShore(t)) return;
    const d = game.manhattanDist(t, landing);
    if (d < least && holds(t) && game.getWaterComponent(t) === sea) {
      least = d;
      best = t;
    }
  });
  return best;
}
