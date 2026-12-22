import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type {
  PlayerLike,
  UnitLike,
} from "@sovnation/engine-api/game/ReadViews";
import { CARRIER_AIR_ZONE, CARRIER_SERVICE_HEALTH } from "./Balance";
import { inArea } from "./Resources";

/**
 * SovNation: the continents of the Earth map (World 4000), and the rule they
 * are there for: nobody lands on another continent, by boat or by plane,
 * without an aircraft carrier close to the landing. A country already on a
 * continent moves freely there, and seas within a continent are open to all.
 *
 * Any other map is one single world, where the rule never applies
 * (PlayerLike.continents answers ALL_CONTINENTS there).
 */
export const CONTINENTS = [
  "north_america",
  "south_america",
  "europe",
  "africa",
  "asia",
  "oceania",
] as const;
export type Continent = (typeof CONTINENTS)[number];
export const ALL_CONTINENTS = (1 << CONTINENTS.length) - 1;

/**
 * Water this narrow (tiles) is a canal, not a sea: Suez and Panama are
 * crossed like the land they were dug in. Gibraltar and the Bosphorus are
 * wider.
 */
export const CANAL_REACH = 3;

const THUMB_W = 1030;
const THUMB_H = 515;
/** No land that can be taken lies south of this (Antarctica). */
const SOUTH_EDGE = 447;

/**
 * Outlines in the 1030×515 thumbnail's pixels, seas included, so that every
 * island falls in one. They are tried in order; what none covers is Asia.
 * Europe ends at the Urals, the Caucasus and the Bosphorus; Africa at Suez;
 * North America at Panama; Asia at the Moluccas.
 */
const OUTLINES: readonly (readonly [
  Continent,
  readonly (readonly [number, number])[],
])[] = [
  [
    "north_america",
    [
      [0, 0],
      [448, 0],
      [448, 36],
      [424, 62],
      [400, 90],
      [350, 140],
      [330, 205],
      [300, 228],
      [284, 228],
      [262, 222],
      [253.9, 234],
      [253.9, 250],
      [120, 250],
      [120, 190],
      [0, 130],
    ],
  ],
  [
    "south_america",
    [
      [253.9, 250],
      [253.9, 234],
      [262, 222],
      [284, 228],
      [300, 228],
      [330, 205],
      [420, 270],
      [420, SOUTH_EDGE],
      [200, SOUTH_EDGE],
      [200, 250],
    ],
  ],
  [
    "europe",
    [
      [448, 36],
      [448, 0],
      [682, 0],
      [682, 38],
      [669, 45],
      [663, 66],
      [655, 84],
      [652, 100],
      [651, 109],
      [636, 113],
      [628.5, 113],
      [628.5, 126],
      [622, 130],
      [612, 133.5],
      [592, 133.5],
      [586, 135],
      [574, 139],
      [567.8, 143.8],
      [563, 144.6],
      [556.5, 145.6],
      [553, 151],
      [551.5, 157],
      [566, 163],
      [566, 165],
      [528, 162],
      [515.2, 158],
      [514.5, 154],
      [500, 154.2],
      [482, 156],
      [476, 159],
      [466, 158.6],
      [462, 158],
      [400, 158],
      [340, 175],
      [350, 140],
      [400, 90],
      [424, 62],
    ],
  ],
  [
    "africa",
    [
      [340, 175],
      [400, 158],
      [462, 158],
      [466, 158.6],
      [476, 159],
      [482, 156],
      [500, 154.2],
      [514.5, 154],
      [515.2, 158],
      [528, 162],
      [566, 165],
      [572, 170],
      [573.9, 172],
      [573.9, 176],
      [577.5, 183],
      [585, 193],
      [592, 206],
      [600, 218],
      [604.8, 227],
      [606, 229.5],
      [628, 226],
      [632, 224],
      [642, 230],
      [690, 300],
      [690, SOUTH_EDGE],
      [420, SOUTH_EDGE],
      [420, 270],
    ],
  ],
  // Oceania lies on both sides of the map's edge.
  [
    "oceania",
    [
      [0, 130],
      [120, 190],
      [120, 250],
      [200, 250],
      [200, SOUTH_EDGE],
      [0, SOUTH_EDGE],
    ],
  ],
  [
    "oceania",
    [
      [1030, 175],
      [960, 200],
      [880, 245],
      [850, 258],
      [849, 280],
      [843, 288],
      [841, 300],
      [690, 300],
      [690, SOUTH_EDGE],
      [1030, SOUTH_EDGE],
    ],
  ],
];

let grid: Uint8Array | null = null;

/** The continent (index in CONTINENTS) of each thumbnail pixel. */
function continentGrid(): Uint8Array {
  if (grid !== null) return grid;
  const cells = new Uint8Array(THUMB_W * THUMB_H).fill(
    CONTINENTS.indexOf("asia"),
  );
  // Last outline first, so that the first one wins.
  for (const [name, area] of [...OUTLINES].reverse()) {
    const id = CONTINENTS.indexOf(name);
    const xs = area.map((p) => p[0]);
    const ys = area.map((p) => p[1]);
    const x1 = Math.min(THUMB_W, Math.ceil(Math.max(...xs)));
    const y1 = Math.min(THUMB_H, Math.ceil(Math.max(...ys)));
    for (let y = Math.floor(Math.min(...ys)); y < y1; y++) {
      for (let x = Math.floor(Math.min(...xs)); x < x1; x++) {
        if (inArea(area, x + 0.5, y + 0.5)) cells[y * THUMB_W + x] = id;
      }
    }
  }
  grid = cells;
  return cells;
}

/** The continent `tile` lies on: an index in CONTINENTS. */
export function continentOf(
  map: Pick<GameMap, "x" | "y" | "width" | "height">,
  tile: TileRef,
): number {
  const tx = Math.floor((map.x(tile) * THUMB_W) / map.width());
  const ty = Math.floor((map.y(tile) * THUMB_H) / map.height());
  return continentGrid()[ty * THUMB_W + tx];
}

/** The continents (one bit each, by index in CONTINENTS) under `tiles`. */
export function continentsUnder(
  map: Pick<GameMap, "x" | "y" | "width" | "height">,
  tiles: { forEach(callback: (tile: TileRef) => void): void },
): number {
  let bits = 0;
  tiles.forEach((tile) => {
    bits |= 1 << continentOf(map, tile);
  });
  return bits;
}

/**
 * Whether a carrier can work its air zone: below half its health its deck is
 * closed, until it is repaired.
 */
export function isCarrierInService(carrier: UnitLike): boolean {
  return (
    carrier.isActive() &&
    !carrier.isUnderConstruction() &&
    carrier.health() >= carrier.maxHealth() * CARRIER_SERVICE_HEALTH
  );
}

/** Whether a carrier of `player` covers `tile` with its air zone. */
export function isCarrierNear(
  map: Pick<GameMap, "euclideanDistSquared">,
  player: PlayerLike,
  tile: TileRef,
): boolean {
  return player
    .units(UnitType.AircraftCarrier)
    .some(
      (c) =>
        map.euclideanDistSquared(c.tile(), tile) <=
          CARRIER_AIR_ZONE * CARRIER_AIR_ZONE && isCarrierInService(c),
    );
}

/**
 * Whether `player` may land troops at `tile`, by boat or by plane: always on
 * a continent where it has land, or across a canal; anywhere else, only
 * under the air zone of one of its carriers.
 */
export function canLandOn(
  game: GameMap,
  player: PlayerLike,
  tile: TileRef,
): boolean {
  return landingRule(game, player)(tile);
}

/** The same rule for many tiles of one `player`. */
export function landingRule(
  game: GameMap,
  player: PlayerLike,
): (tile: TileRef) => boolean {
  const mine = player.continents();
  if (mine === ALL_CONTINENTS) return () => true;
  return (tile) =>
    (mine & (1 << continentOf(game, tile))) !== 0 ||
    isCarrierNear(game, player, tile) ||
    isAcrossCanal(game, player, tile);
}

function isAcrossCanal(
  map: GameMap,
  player: PlayerLike,
  tile: TileRef,
): boolean {
  const mine = player.smallID();
  const x0 = map.x(tile);
  const y0 = map.y(tile);
  for (let dy = -CANAL_REACH; dy <= CANAL_REACH; dy++) {
    for (let dx = -CANAL_REACH; dx <= CANAL_REACH; dx++) {
      if (dx * dx + dy * dy > CANAL_REACH * CANAL_REACH) continue;
      const x = x0 + dx;
      const y = y0 + dy;
      if (map.isValidCoord(x, y) && map.ownerID(map.ref(x, y)) === mine) {
        return true;
      }
    }
  }
  return false;
}
