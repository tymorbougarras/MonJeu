import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { earthX, earthY } from "./ClimateCells";

/**
 * SovNation: the great passages of the seas, where ships that hold one stop
 * their enemies and take a toll from the others. Only the map of the Earth
 * has them.
 */
export interface Passage {
  /** Its text is `passage.<id>`. */
  id: string;
  lon: number;
  lat: number;
}

/** The order is part of the rules: a merchant remembers those it has paid by
 *  their place in this list. */
export const PASSAGES: readonly Passage[] = [
  { id: "gibraltar", lon: -5.6, lat: 35.95 },
  { id: "suez", lon: 32.5, lat: 30.3 },
  { id: "bab_el_mandeb", lon: 43.3, lat: 12.6 },
  { id: "sicily", lon: 11.2, lat: 37.2 },
  { id: "bosphorus", lon: 29.05, lat: 41.1 },
  { id: "panama", lon: -79.7, lat: 9.1 },
  { id: "good_hope", lon: 18, lat: -35 },
  { id: "hormuz", lon: 56.4, lat: 26.5 },
  { id: "malacca", lon: 101.3, lat: 2.6 },
  { id: "danish_straits", lon: 12.7, lat: 55.9 },
  { id: "channel", lon: 1.4, lat: 51 },
];

/** Ships this close to it hold a passage, and merchants pay there (tiles). */
export const PASSAGE_RANGE = 25;
/** An order given this close to a passage is for that passage (tiles). */
export const PASSAGE_CLICK = 80;
/** Its ships run after nobody further than that from it (tiles). */
export const PASSAGE_CHASE = 40;
/** Share of what a merchant still carries that it leaves there. */
export const TOLL_SHARE = 0.25;
/** A ship's weight (SeaRules.shipWeight) checks one merchant in this long. */
export const TOLL_TICKS = 100;

/** The map of the Earth is this wide: the others have no passage. */
const EARTH_WIDTH = 4120;
/** Open water is looked for this far around a passage's point. */
const WATER_REACH = 14;

const known = new WeakMap<GameMap, readonly (TileRef | null)[]>();

type Sea = Pick<
  GameMap,
  "width" | "height" | "ref" | "isWater" | "isValidCoord" | "magnitude"
>;

/** The tile in the middle of each of PASSAGES; none on another map. */
export function passageTiles(map: Sea): readonly (TileRef | null)[] {
  let tiles = known.get(map as GameMap);
  if (tiles === undefined) {
    tiles =
      map.width() === EARTH_WIDTH ? PASSAGES.map((p) => openWater(map, p)) : [];
    known.set(map as GameMap, tiles);
  }
  return tiles;
}

/** The widest water by its point, the closest one when equal. */
function openWater(map: Sea, passage: Passage): TileRef | null {
  const x0 = Math.floor(earthX(passage.lon) * map.width());
  const y0 = Math.floor(earthY(passage.lat) * map.height());
  let best: TileRef | null = null;
  let bestCost = Infinity;
  for (let dy = -WATER_REACH; dy <= WATER_REACH; dy++) {
    for (let dx = -WATER_REACH; dx <= WATER_REACH; dx++) {
      if (!map.isValidCoord(x0 + dx, y0 + dy)) continue;
      const tile = map.ref(x0 + dx, y0 + dy);
      if (!map.isWater(tile)) continue;
      const cost =
        Math.abs(dx) + Math.abs(dy) - 8 * Math.min(4, map.magnitude(tile));
      if (cost < bestCost) {
        best = tile;
        bestCost = cost;
      }
    }
  }
  return best;
}

/** Which passage an order given at `tile` is for, or null. */
export function passageAt(
  map: Sea & Pick<GameMap, "euclideanDistSquared">,
  tile: TileRef,
): number | null {
  let best: number | null = null;
  let bestD = PASSAGE_CLICK * PASSAGE_CLICK + 1;
  passageTiles(map).forEach((at, i) => {
    if (at === null) return;
    const d = map.euclideanDistSquared(at, tile);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/** What a merchant carrying `carried` gold leaves at a passage. */
export function tollOf(carried: number): number {
  return Math.floor(carried * TOLL_SHARE);
}
