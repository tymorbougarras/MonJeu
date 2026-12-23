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

// Kept from one call to the next: the border's tiles as they come, their order
// from north to south and west to east, the run each one is in, the runs'
// first and last tiles, and the union-find that joins them.
let edge = new Uint32Array(4096);
let order = new Int32Array(4096);
let byColumn = new Int32Array(4096);
let runOf = new Int32Array(4096);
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

let places = new Int32Array(0);

/** `places`, for `count` lines of tiles: where the next tile of each goes. */
function emptyPlaces(count: number): void {
  if (places.length <= count) places = new Int32Array(2 * (count + 1));
  else places.fill(0, 0, count + 1);
}

/**
 * Writes in `order` the places in `edge` of its first `n` tiles, from north
 * to south and west to east. They are dealt out by column, then by row: each
 * tile is moved twice, where a sort compares it a dozen times.
 */
function sortEdge(n: number, w: number, top: number, bottom: number): void {
  emptyPlaces(w);
  for (let k = 0; k < n; k++) places[(edge[k] % w) + 1]++;
  for (let x = 1; x < w; x++) places[x] += places[x - 1];
  for (let k = 0; k < n; k++) byColumn[places[edge[k] % w]++] = k;
  const rows = bottom - top + 1;
  emptyPlaces(rows);
  for (let k = 0; k < n; k++) places[((edge[k] / w) | 0) - top + 1]++;
  for (let y = 1; y < rows; y++) places[y] += places[y - 1];
  for (let i = 0; i < n; i++) {
    const k = byColumn[i];
    order[places[((edge[k] / w) | 0) - top]++] = k;
  }
}

/** @param clusters - the player's border tiles, each in one cluster. */
export function territoryAreas(
  map: GameMap,
  smallID: number,
  clusters: readonly (readonly TileRef[])[],
): TerritoryAreas {
  const w = map.width();
  const h = map.height();
  let count = 0;
  for (const cluster of clusters) count += cluster.length;
  if (edge.length < count + 2 * h) {
    const size = 2 * (count + 2 * h);
    edge = new Uint32Array(size);
    order = new Int32Array(size);
    byColumn = new Int32Array(size);
    runOf = new Int32Array(size);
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
  sortEdge(n, w, top, bottom);

  const fallout = map.numTilesWithFallout() > 0;
  let runs = 0;
  let rowStart = 0;
  let runFallout = false;
  for (let i = 0; i < n; i++) {
    const k = order[i];
    const t = edge[k];
    while (t >= rowStart + w) rowStart += w;
    // Tiles of other countries in the list would break the runs: none are.
    if (t === rowStart || map.ownerID(t - 1) !== smallID) {
      first[runs] = t;
      runFallout = false;
    }
    runOf[k] = runs;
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
  let k = 0;
  for (let i = 0; i < clusters.length; i++) {
    const ids = new Int32Array(clusters[i].length);
    clusterTileTIds[i] = ids;
    let largest = 0;
    for (let j = 0; j < ids.length; j++) {
      const r = root(runOf[k++]);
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
  return {
    clusterSizes,
    clusterTileTIds,
    territoryAreas: areas,
    territoryFallout: besideFallout,
    maxTerritoryArea,
  };
}
