import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type {
  PlayerLike,
  ReadonlyTileSet,
} from "@sovnation/engine-api/game/ReadViews";
import { isCarrierInService } from "./Airlift";
import { CARRIER_AIR_ZONE } from "./Balance";

/**
 * SovNation: the continents and the seas of the Earth map (World 4000), and
 * the rule they are there for: nobody crosses an ocean to another continent,
 * by boat or by plane, without an aircraft carrier close to the landing.
 * Everything else is open: a country lands anywhere on a continent where it
 * has land, and anywhere around a sea where it has a shore, whatever the
 * continent (Tunisia to Sardinia, Turkey to Egypt, Florida to Venezuela).
 *
 * Any other map is one single world, where the rule never applies
 * (PlayerLike.continents answers ALL_SHORES there).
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

/** What two continents share: seas, and the rivers of the Urals. */
export const SEAS = [
  "mediterranean",
  "red_sea",
  "caribbean",
  "greenland_sea",
  "timor_sea",
  "kara_sea",
  "caspian",
  "ural",
] as const;
export type Sea = (typeof SEAS)[number];

/** Every bit `shoresOf` can answer. */
export const ALL_SHORES = (1 << (CONTINENTS.length + SEAS.length)) - 1;

type Outline = readonly (readonly [number, number])[];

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
const OUTLINES: readonly (readonly [Continent, Outline])[] = [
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

/**
 * Each sea with the lands around it, on both continents: whoever has land in
 * one may land anywhere in it. They stop short of the open ocean.
 */
const SEA_OUTLINES: readonly (readonly [Sea, Outline])[] = [
  // With the Black Sea, and the Atlantic from Brittany to the Canaries.
  [
    "mediterranean",
    [
      [428, 119],
      [622, 119],
      [622, 145],
      [597, 165],
      [590, 187],
      [428, 187],
    ],
  ],
  // With the Gulf of Aden, up to Oman.
  [
    "red_sea",
    [
      [550, 165],
      [597, 165],
      [625, 192],
      [660, 192],
      [660, 210],
      [640, 230],
      [634, 262],
      [600, 262],
      [570, 230],
      [550, 200],
    ],
  ],
  // With the Gulf of Mexico, and both shores of Central America.
  [
    "caribbean",
    [
      [318, 168],
      [328, 212],
      [328, 255],
      [300, 275],
      [225, 275],
      [180, 215],
      [180, 168],
    ],
  ],
  // Greenland, Iceland, Svalbard.
  [
    "greenland_sea",
    [
      [330, 20],
      [520, 8],
      [560, 36],
      [500, 42],
      [450, 82],
      [340, 95],
    ],
  ],
  // From the Philippines and Java to New Guinea and northern Australia.
  [
    "timor_sea",
    [
      [768, 250],
      [800, 222],
      [880, 218],
      [910, 262],
      [910, 335],
      [795, 335],
      [768, 295],
    ],
  ],
  [
    "kara_sea",
    [
      [600, 18],
      [760, 18],
      [760, 72],
      [600, 72],
    ],
  ],
  [
    "caspian",
    [
      [604, 116],
      [645, 116],
      [645, 165],
      [604, 165],
    ],
  ],
  // No sea, but the rivers of the land border of Europe and Asia.
  [
    "ural",
    [
      [610, 60],
      [700, 60],
      [700, 130],
      [610, 130],
    ],
  ],
];

let grid: Uint16Array | null = null;

/** What `shoresOf` answers for each thumbnail pixel. */
function shoreGrid(): Uint16Array {
  if (grid !== null) return grid;
  const cells = new Uint16Array(THUMB_W * THUMB_H).fill(
    1 << CONTINENTS.indexOf("asia"),
  );
  // Last outline first, so that the first one wins.
  for (const [name, area] of [...OUTLINES].reverse()) {
    const bit = 1 << CONTINENTS.indexOf(name);
    eachPixel(area, (i) => (cells[i] = bit));
  }
  for (const [name, area] of SEA_OUTLINES) {
    const bit = 1 << (CONTINENTS.length + SEAS.indexOf(name));
    eachPixel(area, (i) => (cells[i] |= bit));
  }
  grid = cells;
  return cells;
}

/** Calls back with the index of every thumbnail pixel in an outline. */
function eachPixel(area: Outline, visit: (index: number) => void): void {
  const ys = area.map((p) => p[1]);
  const y1 = Math.min(THUMB_H, Math.ceil(Math.max(...ys)));
  for (let y = Math.floor(Math.min(...ys)); y < y1; y++) {
    // Row by row, between the sides it crosses: asking every pixel froze the
    // screen for half a second.
    const py = y + 0.5;
    const sides: number[] = [];
    for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
      const [xi, yi] = area[i];
      const [xj, yj] = area[j];
      if (yi > py === yj > py) continue;
      sides.push(((xj - xi) * (py - yi)) / (yj - yi) + xi);
    }
    sides.sort((a, b) => a - b);
    for (let k = 0; k + 1 < sides.length; k += 2) {
      const x1 = Math.min(THUMB_W, Math.ceil(sides[k + 1] - 0.5));
      for (let x = Math.max(0, Math.ceil(sides[k] - 0.5)); x < x1; x++) {
        visit(y * THUMB_W + x);
      }
    }
  }
}

/**
 * The continent `tile` lies on and the seas around which it lies: one bit
 * each, by index in CONTINENTS, then in SEAS.
 */
export function shoresOf(
  map: Pick<GameMap, "x" | "y" | "width" | "height">,
  tile: TileRef,
): number {
  const tx = Math.floor((map.x(tile) * THUMB_W) / map.width());
  const ty = Math.floor((map.y(tile) * THUMB_H) / map.height());
  return shoreGrid()[ty * THUMB_W + tx];
}

/** The continent `tile` lies on: an index in CONTINENTS. */
export function continentOf(
  map: Pick<GameMap, "x" | "y" | "width" | "height">,
  tile: TileRef,
): number {
  const bits = shoresOf(map, tile);
  return CONTINENTS.findIndex((_, i) => (bits & (1 << i)) !== 0);
}

/** All that `shoresOf` answers for these `tiles`. */
export function shoresUnder(
  map: Pick<GameMap, "x" | "y" | "width" | "height">,
  tiles: { forEach(callback: (tile: TileRef) => void): void },
): number {
  let bits = 0;
  tiles.forEach((tile) => {
    bits |= shoresOf(map, tile);
  });
  return bits;
}

/**
 * What `shoresUnder` answers for tiles that come and go all the time, without
 * reading them all again: one tile that shows each bit is remembered.
 */
export class ShoresKept {
  private bits = 0;
  /** By bit: one of the tiles it was read from. */
  private readonly shown = new Uint32Array(CONTINENTS.length + SEAS.length);

  /** @param tiles each new one must be told to `gained` */
  constructor(
    private readonly map: Pick<GameMap, "x" | "y" | "width" | "height">,
    private readonly tiles: ReadonlyTileSet,
  ) {
    for (const tile of tiles) this.gained(tile);
  }

  gained(tile: TileRef): void {
    const fresh = shoresOf(this.map, tile) & ~this.bits;
    if (fresh === 0) return;
    this.bits |= fresh;
    for (let i = 0; i < this.shown.length; i++) {
      if ((fresh & (1 << i)) !== 0) this.shown[i] = tile;
    }
  }

  read(): number {
    let lost = 0;
    for (let i = 0; i < this.shown.length; i++) {
      const bit = 1 << i;
      if ((this.bits & bit) !== 0 && !this.tiles.has(this.shown[i])) {
        lost |= bit;
      }
    }
    if (lost === 0) return this.bits;
    // Another tile may show them just as well.
    this.bits &= ~lost;
    for (const tile of this.tiles) {
      this.gained(tile);
      if ((lost & ~this.bits) === 0) break;
    }
    return this.bits;
  }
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
 * a continent where it has land, or around a sea where it has a shore;
 * anywhere else, only under the air zone of one of its carriers.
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
  if (mine === ALL_SHORES) return () => true;
  return (tile) =>
    (mine & shoresOf(game, tile)) !== 0 || isCarrierNear(game, player, tile);
}
