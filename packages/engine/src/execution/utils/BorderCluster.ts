import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation: the border tiles that hold together with `start`, by a side or
 * a corner. `stamps` tells the country's border: a tile of it holds `border`,
 * and takes `taken` once it is in the cluster. The cluster's box is written
 * in `boxes` at `at`: minX, minY, maxX, maxY.
 *
 * It runs over every border tile of a country each time its land changes, so
 * the neighbours are read in place. Their order is the one of neighbors8():
 * the clusters come out the same, tile for tile, on every client.
 *
 * @param stack - scratch, reused from call to call.
 */
export function borderCluster(
  map: GameMap,
  start: TileRef,
  stamps: Uint16Array,
  border: number,
  taken: number,
  stack: TileRef[],
  boxes: Int32Array,
  at: number,
): TileRef[] {
  const w = map.width();
  const lastRow = (map.height() - 1) * w;
  const cluster: TileRef[] = [start];
  stack.length = 0;
  stack.push(start);
  stamps[start] = taken;
  let minX = w;
  let maxX = 0;
  let first = start;
  let last = start;

  const take = (tile: TileRef) => {
    if (stamps[tile] !== border) return;
    stamps[tile] = taken;
    cluster.push(tile);
    stack.push(tile);
  };

  while (stack.length > 0) {
    const tile = stack.pop()!;
    const x = tile % w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (tile < first) first = tile;
    if (tile > last) last = tile;
    const north = tile >= w;
    const south = tile < lastRow;
    if (x !== 0) {
      if (north) take(tile - 1 - w);
      take(tile - 1);
      if (south) take(tile - 1 + w);
    }
    if (north) take(tile - w);
    if (south) take(tile + w);
    if (x !== w - 1) {
      if (north) take(tile + 1 - w);
      take(tile + 1);
      if (south) take(tile + 1 + w);
    }
  }

  boxes[at] = minX;
  boxes[at + 1] = Math.floor(first / w);
  boxes[at + 2] = maxX;
  boxes[at + 3] = Math.floor(last / w);
  return cluster;
}
