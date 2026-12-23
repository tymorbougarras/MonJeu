import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { GameView, PlayerView, UnitView } from "../view";

/** How far from the line between its banks one is on a bridge (tiles). */
export const BRIDGE_HALF = 2.5;

/**
 * SovNation: the military bridge at a spot, given in tiles and their
 * fractions. It stands on the tile of the bank it was built from, but it is
 * seen all the way across: a click on its deck means it.
 */
export function bridgeAt(
  game: GameView,
  x: number,
  y: number,
  reach = BRIDGE_HALF,
): UnitView | null {
  for (const unit of game.units(UnitType.MilitaryBridge)) {
    const far = unit.targetTile();
    if (!unit.isActive() || far === undefined) continue;
    const ax = game.x(unit.tile()) + 0.5;
    const ay = game.y(unit.tile()) + 0.5;
    const dx = game.x(far) + 0.5 - ax;
    const dy = game.y(far) + 0.5 - ay;
    const long = dx * dx + dy * dy;
    const t =
      long === 0
        ? 0
        : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long));
    if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= reach) return unit;
  }
  return null;
}

/** The bridge over the water at `tile`: on land, the click is for the land. */
export function deckAt(
  game: GameView,
  tile: TileRef,
  reach = BRIDGE_HALF,
): UnitView | null {
  if (game.isLand(tile)) return null;
  return bridgeAt(game, game.x(tile) + 0.5, game.y(tile) + 0.5, reach);
}

/**
 * The bank a click on the deck of `bridge` is for: the other side of mine,
 * where it leads, else the side it is held from.
 */
export function bankMeant(
  game: GameView,
  me: PlayerView,
  bridge: UnitView,
): TileRef {
  const far = bridge.targetTile();
  if (bridge.owner() !== me || far === undefined) return bridge.tile();
  const across = game.owner(far);
  const friends =
    across.isPlayer() &&
    (across === me || (across as PlayerView).isFriendly(me));
  return friends ? bridge.tile() : far;
}
