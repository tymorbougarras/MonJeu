import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { territoryAreas } from "@sovnation/engine/execution/utils/TerritoryAreas";

/**
 * The size of each piece of a country, worked out from its border alone,
 * against a walk through every tile of it.
 */
const LAND = 0x80;
const ME = 1;

function land(w: number, h: number): GameMapImpl {
  return new GameMapImpl(w, h, new Uint8Array(w * h).fill(LAND), w * h);
}

/** `rows` drawn: M for ours, x for fallout, anything else for theirs. */
function drawn(rows: string[]): GameMapImpl {
  const map = land(rows[0].length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      const tile = map.ref(x, y);
      if (c === "M") map.setOwnerID(tile, ME);
      else if (c === "x") map.setFallout(tile, true);
      else map.setOwnerID(tile, 2);
    }),
  );
  return map;
}

/** The border tiles of ours, those that touch (8 ways) together. */
function bordersOf(map: GameMapImpl): TileRef[][] {
  const clusters: TileRef[][] = [];
  const seen = new Set<TileRef>();
  const isOurs = (t: TileRef) => map.ownerID(t) === ME && map.isBorder(t);
  map.forEachTile((start) => {
    if (!isOurs(start) || seen.has(start)) return;
    seen.add(start);
    const cluster = [start];
    const around: TileRef[] = [];
    for (let i = 0; i < cluster.length; i++) {
      const n = map.neighbors8(cluster[i], around);
      for (const t of around.slice(0, n)) {
        if (!isOurs(t) || seen.has(t)) continue;
        seen.add(t);
        cluster.push(t);
      }
    }
    clusters.push(cluster);
  });
  return clusters;
}

function walked(map: GameMapImpl, clusters: TileRef[][]) {
  const pieceOf = new Map<TileRef, number>();
  const areas = [0];
  const fallout = [false];
  const ids = clusters.map((cluster) =>
    Int32Array.from(cluster, (start) => {
      const known = pieceOf.get(start);
      if (known !== undefined) return known;
      const id = areas.length;
      const piece = [start];
      pieceOf.set(start, id);
      fallout.push(false);
      for (let i = 0; i < piece.length; i++) {
        for (const n of map.neighbors(piece[i])) {
          if (map.hasFallout(n)) fallout[id] = true;
          if (map.ownerID(n) !== ME || pieceOf.has(n)) continue;
          pieceOf.set(n, id);
          piece.push(n);
        }
      }
      areas.push(piece.length);
      return id;
    }),
  );
  const sizes = Int32Array.from(ids, (of) =>
    of.reduce((largest, id) => Math.max(largest, areas[id]), 0),
  );
  return {
    clusterSizes: sizes,
    clusterTileTIds: ids,
    territoryAreas: areas,
    territoryFallout: fallout,
    maxTerritoryArea: Math.max(0, ...sizes),
  };
}

function check(map: GameMapImpl) {
  const clusters = bordersOf(map);
  const found = territoryAreas(map, ME, clusters);
  expect(found).toEqual(walked(map, clusters));
  return found;
}

test("a ring, the island in its lake and a corner that only touches", () => {
  const found = check(
    drawn([
      ".........",
      ".MMMMM...",
      ".M...M...",
      ".M.M.M...",
      ".M...M...",
      ".MMMMM...",
      "......MM.",
      "......MMx",
    ]),
  );
  expect([...found.territoryAreas].sort((a, b) => a - b)).toEqual([
    0, 1, 4, 16,
  ]);
  expect(found.maxTerritoryArea).toBe(16);
  expect(found.territoryFallout[found.territoryAreas.indexOf(4)]).toBe(true);
  expect(found.territoryFallout[found.territoryAreas.indexOf(16)]).toBe(false);
});

test("the edge of the map ends a row as a border does", () => {
  const found = check(
    drawn(["MMMMMM", "MMMMMM", "MM..MM", "MMMMMM", "..M...", "MM.MMM"]),
  );
  expect(found.territoryAreas).toEqual([0, 23, 2, 3]);
});

test("a small country after a wide one, and a wide one after a tall one", () => {
  for (const [w, h] of [
    [300, 2],
    [3, 3],
    [2, 300],
    [300, 2],
    [40, 40],
  ]) {
    const map = land(w, h);
    map.forEachTile((tile) => {
      if (tile % 7 !== 3) map.setOwnerID(tile, ME);
    });
    check(map);
  }
});

test("random countries, of every shape and size", () => {
  const random = new PseudoRandom(7);
  for (let round = 0; round < 400; round++) {
    const w = random.nextInt(1, 24);
    const h = random.nextInt(1, 24);
    const map = land(w, h);
    const share = random.nextInt(10, 95);
    map.forEachTile((tile) => {
      if (random.nextInt(0, 100) < share) map.setOwnerID(tile, ME);
      else if (random.chance(3)) map.setFallout(tile, true);
      else if (random.chance(2)) map.setOwnerID(tile, 2);
    });
    check(map);
  }
});
