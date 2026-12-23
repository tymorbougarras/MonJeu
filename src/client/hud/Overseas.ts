import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation: what a click on a piece of land asks for. Touching a country
 * somewhere used to be enough for a click on one of its islands to attack it
 * there, at the other end of the border, and no boat ever left for the island.
 */

/** Past this many tiles, a piece of land counts as one we can walk to. */
const PIECE_LOOKED_AT = 200_000;
/** The biggest island a click next to it, on the water, still means. */
const ISLET_TILES = 400;
/** How far from the island that click may fall, in screen pixels. */
const ISLET_REACH_PX = 14;
/** The same in tiles, whatever the zoom. */
const ISLET_REACH_TILES = 12;

/** The land of the piece `tile` is in: same owner, linked on foot. */
function walkPiece(
  map: GameMap,
  tile: TileRef,
  most: number,
  visit: (tile: TileRef) => boolean,
): "all" | "stopped" | "too_big" {
  const owner = map.ownerID(tile);
  const seen = new Set<TileRef>([tile]);
  const queue: TileRef[] = [tile];
  const beside: TileRef[] = [0, 0, 0, 0];
  const add = (t: TileRef) => {
    if (
      !seen.has(t) &&
      map.ownerID(t) === owner &&
      map.isLand(t) &&
      !map.isImpassable(t)
    ) {
      seen.add(t);
      queue.push(t);
    }
  };
  for (let i = 0; i < queue.length; i++) {
    if (i >= most) return "too_big";
    const t = queue[i];
    if (visit(t)) return "stopped";
    const n = map.neighbors4(t, beside);
    for (let k = 0; k < n; k++) add(beside[k]);
    for (const far of map.crossings(t)) add(far);
  }
  return "all";
}

/**
 * Whether the land at `tile` can be reached on foot from the land of `mine`
 * (a small id): the piece it is in, water all around, borders ours or stands
 * at the other end of a bridge. Always asked of land that isn't ours.
 */
export function reachedOnFoot(
  map: GameMap,
  mine: number,
  tile: TileRef,
): boolean {
  const beside: TileRef[] = [0, 0, 0, 0];
  return (
    walkPiece(map, tile, PIECE_LOOKED_AT, (t) => {
      const n = map.neighbors4(t, beside);
      for (let k = 0; k < n; k++) {
        if (map.ownerID(beside[k]) === mine) return true;
      }
      return map.crossings(t).some((far) => map.ownerID(far) === mine);
    }) !== "all"
  );
}

/** Whether the piece of land `tile` is in is a small island or a crumb. */
export function isIslet(map: GameMap, tile: TileRef): boolean {
  return walkPiece(map, tile, ISLET_TILES, () => false) === "all";
}

/**
 * The land a click at `tile` means: `tile` itself, or, on the water right
 * beside a small island that isn't `mine`, the nearest shore of the island.
 * At the usual zoom an island is a few pixels wide and the click falls next
 * to it. `scale`: screen pixels per tile.
 */
export function clickedLand(
  map: GameMap,
  mine: number,
  tile: TileRef,
  scale: number,
): TileRef {
  if (map.isLand(tile)) return tile;
  const reach = Math.min(
    ISLET_REACH_TILES,
    Math.max(1, Math.round(ISLET_REACH_PX / Math.max(0.05, scale))),
  );
  const cx = map.x(tile);
  const cy = map.y(tile);
  let best: TileRef | null = null;
  let bestD = Infinity;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const d = dx * dx + dy * dy;
      if (d > reach * reach || d >= bestD) continue;
      if (!map.isValidCoord(cx + dx, cy + dy)) continue;
      const t = map.ref(cx + dx, cy + dy);
      if (!map.isLand(t) || map.isImpassable(t)) continue;
      best = t;
      bestD = d;
    }
  }
  if (best === null || map.ownerID(best) === mine) return tile;
  return isIslet(map, best) ? best : tile;
}
