import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { wouldNukeBreakAlliance } from "@sovnation/engine-lib/execution/NukeAlliance";
import type { GameView, PlayerView } from "../view";

/** SovNation: whom a bomb would hit besides its target: me, or an ally. */

/**
 * My own land and buildings within `radius` tiles of `target`. Wide blasts
 * are sampled (one tile in nine), so moving the cursor stays cheap.
 */
export function ownLandInBlast(
  game: GameView,
  target: TileRef,
  radius: number,
): { tiles: number; buildings: number } {
  const me = game.myPlayer();
  if (me === null) return { tiles: 0, buildings: 0 };
  const mine = me.smallID();
  const step = radius > 40 ? 3 : 1;
  const cx = game.x(target);
  const cy = game.y(target);
  const r2 = radius * radius;
  let tiles = 0;
  for (let dy = -radius; dy <= radius; dy += step) {
    for (let dx = -radius; dx <= radius; dx += step) {
      if (dx * dx + dy * dy > r2) continue;
      if (!game.isValidCoord(cx + dx, cy + dy)) continue;
      if (game.ownerID(game.ref(cx + dx, cy + dy)) === mine) tiles++;
    }
  }
  if (tiles === 0) return { tiles: 0, buildings: 0 };
  const buildings = me
    .units(...Structures.types)
    .filter((u) => game.euclideanDistSquared(u.tile(), target) <= r2).length;
  return { tiles: tiles * step * step, buildings };
}

/** Whether a bomb of `type` on `target` would break an alliance of mine. */
export function breaksAlliance(
  game: GameView,
  me: PlayerView,
  type: UnitType.AtomBomb | UnitType.HydrogenBomb,
  target: TileRef,
): boolean {
  const config = game.config();
  return wouldNukeBreakAlliance({
    game,
    targetTile: target,
    magnitude: config.nukeMagnitudes(type),
    allySmallIds: new Set(me.allies().map((ally) => ally.smallID())),
    threshold: config.nukeAllianceBreakThreshold(type),
  });
}
