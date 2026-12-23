import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation: how large each separate piece of a country is.
 *
 * A piece is what one can walk through from tile to tile (4 ways). Its size
 * used to be found by walking it all, every two seconds, for each country
 * with an island or a hole. But a country is a stack of rows, and each run of
 * its tiles along a row begins and ends on its border: the border alone tells
 * where the runs are, how long they are, and which ones touch.
 */
export interface TerritoryAreas {
  /** The largest piece each cluster of border tiles touches. */
  clusterSizes: Int32Array;
  /** The piece of each tile of each cluster, 0 for none. */
  clusterTileTIds: Int32Array[];
  /** By piece, from 1 on, in the order the clusters meet them. */
  territoryAreas: number[];
  /** By piece: whether it has fallout beside it. */
  territoryFallout: boolean[];
  maxTerritoryArea: number;
}

// Kept from one call to the next: the runs' first and last tiles, and the
// union-find that joins them.
let edge = new Uint32Array(4096);
let first = new Uint32Array(4096);
let last = new Uint32Array(4096);
let parent = new Int32Array(4096);
let area = new Int32Array(4096);
let piece = new Int32Array(4096);

function root(i: number): number {
  while (parent[i] !== i) {
    parent[i] = parent[parent[i]];
    i = parent[i];
  }
  return i;
}

/**
 * @param clusters - the player's border tiles, each in one cluster.
 * @param runOf - a slot per tile, all zero: it is given back that way.
 */
export function territoryAreas(
  map: GameMap,
  smallID: number,
  clusters: readonly (readonly TileRef[])[],
  runOf: Int32Array,
): TerritoryAreas {
  const w = map.width();
  const h = map.height();
  let count = 0;
  for (const cluster of clusters) count += cluster.length;
  if (edge.length < count + 2 * h) {
    const size = 2 * (count + 2 * h);
    edge = new Uint32Array(size);
    first = new Uint32Array(size);
    last = new Uint32Array(size);
    parent = new Int32Array(size);
    area = new Int32Array(size);
    piece = new Int32Array(size);
  }

  // The border from north to south, west to east. Where a row runs into the
  // edge of the map there is no border tile to end it: that edge counts.
  let n = 0;
  let north = Infinity;
  let south = -1;
  for (const cluster of clusters) {
    for (let j = 0; j < cluster.length; j++) {
      const t = cluster[j];
      edge[n++] = t;
      if (t < north) north = t;
      if (t > south) south = t;
    }
  }
  // Only its own rows: those of its border, and the whole rows of the map it
  // may hold beyond them.
  let top = n === 0 ? 0 : Math.floor(north / w);
  let bottom = n === 0 ? -1 : Math.floor(south / w);
  while (top > 0 && n > 0 && map.ownerID((top - 1) * w) === smallID) top--;
  while (n > 0 && bottom < h - 1 && map.ownerID((bottom + 1) * w) === smallID) {
    bottom++;
  }
  for (let row = top; row <= bottom; row++) {
    const west = row * w;
    const east = west + w - 1;
    if (map.ownerID(west) === smallID && !map.isBorder(west)) {
      edge[n++] = west;
    }
    if (map.ownerID(east) === smallID && !map.isBorder(east) && w > 1) {
      edge[n++] = east;
    }
  }
  edge.subarray(0, n).sort();

  const fallout = map.numTilesWithFallout() > 0;
  let runs = 0;
  let rowStart = 0;
  let runFallout = false;
  for (let k = 0; k < n; k++) {
    const t = edge[k];
    while (t >= rowStart + w) rowStart += w;
    // Tiles of other countries in the list would break the runs: none are.
    if (t === rowStart || map.ownerID(t - 1) !== smallID) {
      first[runs] = t;
      runFallout = false;
    }
    runOf[t] = runs + 1;
    if (fallout && !runFallout) {
      runFallout =
        (t > rowStart && map.hasFallout(t - 1)) ||
        (t < rowStart + w - 1 && map.hasFallout(t + 1)) ||
        (rowStart > 0 && map.hasFallout(t - w)) ||
        (rowStart < (h - 1) * w && map.hasFallout(t + w));
    }
    if (t === rowStart + w - 1 || map.ownerID(t + 1) !== smallID) {
      last[runs] = t;
      parent[runs] = runs;
      // Below zero: with fallout beside it. Undone once the pieces are whole.
      piece[runs] = runFallout ? -1 : 0;
      area[runs] = t - first[runs] + 1;
      runs++;
    }
  }

  // Runs that overlap from one row to the next are of one piece.
  for (let i = 0, j = 0; i < runs; i++) {
    const from = first[i] + w;
    const to = last[i] + w;
    while (j < runs && last[j] < from) j++;
    for (let k = j; k < runs && first[k] <= to; k++) {
      const a = root(i);
      const b = root(k);
      if (a !== b) parent[b] = a;
    }
  }
  for (let i = 0; i < runs; i++) {
    const r = root(i);
    if (r === i) continue;
    area[r] += area[i];
    if (piece[i] < 0) piece[r] = -1;
  }

  const clusterSizes = new Int32Array(clusters.length);
  const clusterTileTIds = new Array<Int32Array>(clusters.length);
  const areas = [0];
  const besideFallout = [false];
  let maxTerritoryArea = 0;
  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i];
    const ids = new Int32Array(cluster.length);
    clusterTileTIds[i] = ids;
    let largest = 0;
    for (let j = 0; j < cluster.length; j++) {
      const r = root(runOf[cluster[j]] - 1);
      if (piece[r] <= 0) {
        besideFallout.push(piece[r] < 0);
        piece[r] = areas.push(area[r]) - 1;
      }
      ids[j] = piece[r];
      if (area[r] > largest) largest = area[r];
    }
    clusterSizes[i] = largest;
    if (largest > maxTerritoryArea) maxTerritoryArea = largest;
  }
  for (let k = 0; k < n; k++) runOf[edge[k]] = 0;
  return {
    clusterSizes,
    clusterTileTIds,
    territoryAreas: areas,
    territoryFallout: besideFallout,
    maxTerritoryArea,
  };
}
