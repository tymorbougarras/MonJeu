import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation: true when the straight line from `from` to `to` crosses only
 * water. Warships fire at what they can see across open water, never over
 * land (e.g. at a boat on a river behind a coast). Integer Bresenham, so it
 * is deterministic.
 */
export function hasWaterLineOfSight(
  map: GameMap,
  from: TileRef,
  to: TileRef,
): boolean {
  let x0 = map.x(from);
  let y0 = map.y(from);
  const x1 = map.x(to);
  const y1 = map.y(to);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (!map.isWater(map.ref(x0, y0))) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}
