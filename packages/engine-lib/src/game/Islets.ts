import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { ISLET_BOATS, ISLET_TILES, MAX_BOATS } from "./Balance";

/**
 * SovNation: whether `tile` is on a small island, at most ISLET_TILES of land
 * with water all around, whoever holds it. Bridges don't count.
 */
export function isIslet(map: GameMap, tile: TileRef): boolean {
  if (!map.isLand(tile)) return false;
  const seen = new Set<TileRef>([tile]);
  const beside: TileRef[] = [0, 0, 0, 0];
  // A Set iterates over what is added on the way.
  for (const t of seen) {
    const n = map.neighbors4(t, beside);
    for (let k = 0; k < n; k++) if (map.isLand(beside[k])) seen.add(beside[k]);
    if (seen.size > ISLET_TILES) return false;
  }
  return true;
}

interface Fleet {
  units(type: UnitType): readonly { targetTile(): TileRef | undefined }[];
  /** Where the boats that wait for their soldiers on the coast will land. */
  boatsWaiting(): readonly TileRef[];
}

/** Where each boat of `me` goes, those that wait for their soldiers too. */
function boatsOut(me: Fleet): (TileRef | undefined)[] {
  return [
    ...me.units(UnitType.TransportShip).map((b) => b.targetTile()),
    ...me.boatsWaiting(),
  ];
}

/** Most boats a country may have, at sea or about to leave, for `landing`. */
export function mostBoats(
  map: GameMap,
  landing: TileRef,
  most: number = MAX_BOATS,
): number {
  return most > 0 && isIslet(map, landing) ? most + ISLET_BOATS : most;
}

/**
 * How many more boats `me` may send to land at `landing`. An archipelago takes
 * one boat an island: ISLET_BOATS of the boats bound for small islands leave
 * the `most` others free.
 */
export function boatsLeft(
  map: GameMap,
  me: Fleet,
  landing: TileRef,
  most: number = MAX_BOATS,
): number {
  if (most > 0 && isIslet(map, landing)) {
    const out = me.units(UnitType.TransportShip).length;
    return most + ISLET_BOATS - out - me.boatsWaiting().length;
  }
  return boatsLeftForMainland(map, me, most);
}

/** The same for a landing anywhere but on a small island. */
export function boatsLeftForMainland(
  map: GameMap,
  me: Fleet,
  most: number = MAX_BOATS,
): number {
  const boats = boatsOut(me);
  if (boats.length === 0) return most;
  let toIslets = 0;
  for (const target of boats) {
    if (target !== undefined && isIslet(map, target)) toIslets++;
  }
  return most - (boats.length - Math.min(ISLET_BOATS, toIslets));
}
