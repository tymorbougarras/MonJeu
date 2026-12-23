import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/** A row of tiles, or a border. */
export interface Tiles {
  forEach(callback: (tile: TileRef) => void): void;
}

/** How far (tiles) from where an attack stood the ground that stops it lies. */
const REACH = 30;

/** Scratch: one front is looked at a time. */
const NEAR: TileRef[] = [0, 0, 0, 0];

/**
 * SovNation: what a flood, a fire or a sandstorm bars from `front`, tiles of
 * one country, to the land of `target` (its small id) beside them: one of the
 * tiles that `isClosed` (closedGroundAt), ours or theirs. Null when some of
 * the front is open, and when there is nothing to take there. `about`: only
 * what lies near that tile. For the engine and the screens alike.
 */
export function shutFront(
  map: GameMap,
  isClosed: (tile: TileRef) => boolean,
  front: Tiles,
  target: number,
  about: TileRef | null = null,
): TileRef | null {
  let shut: TileRef | null = null;
  let open = false;
  front.forEach((tile) => {
    if (open || (about !== null && map.manhattanDist(about, tile) > REACH)) {
      return;
    }
    let barred: boolean | null = null;
    const look = (to: TileRef) => {
      if (
        open ||
        map.ownerID(to) !== target ||
        !map.isLand(to) ||
        map.isImpassable(to)
      ) {
        return;
      }
      barred ??= isClosed(tile);
      if (!barred && !isClosed(to)) open = true;
      else shut ??= barred ? tile : to;
    };
    const n = map.neighbors4(tile, NEAR);
    for (let i = 0; i < n; i++) look(NEAR[i]);
    for (const far of map.crossings(tile)) look(far);
  });
  return open ? null : shut;
}
