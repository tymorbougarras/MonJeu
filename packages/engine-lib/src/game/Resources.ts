import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";

/**
 * SovNation regional resources: sites that pay gold every tick whatever the
 * owner trades, buildable only in the real regions known for them, a few
 * per region. Taking the land they stand on is the way to get them, which
 * turns the oil of the Gulf or the diamonds of the Congo into war aims.
 *
 * Regions are outlines on the Earth map (World 4000), drawn over its land
 * and given in the 1030×515 thumbnail's pixels (a map tile is a quarter of
 * one). Only the land inside an outline counts. On any other map there are
 * no regions, so no sites.
 */
export type ResourceType =
  | UnitType.OilWell
  | UnitType.GasField
  | UnitType.GoldMine
  | UnitType.GrainFields
  | UnitType.Plantation
  | UnitType.Fishery
  | UnitType.RareEarthMine
  | UnitType.LumberCamp
  | UnitType.UraniumMine;

export const RESOURCE_TYPES: readonly ResourceType[] = [
  UnitType.OilWell,
  UnitType.GasField,
  UnitType.GoldMine,
  UnitType.GrainFields,
  UnitType.Plantation,
  UnitType.Fishery,
  UnitType.RareEarthMine,
  UnitType.LumberCamp,
  UnitType.UraniumMine,
];

export interface ResourceRegion {
  /** Key under resources.region in the language files. */
  name: string;
  /** The region's outline, a polygon in thumbnail pixels (1030×515). */
  area: readonly (readonly [number, number])[];
  /** Most sites of this resource the region can hold. */
  cap: number;
}

export interface ResourceInfo {
  /**
   * Gold per tick a finished site pays its owner (a human's base is 100).
   * A resource found in fewer regions pays more per site. SovNation's
   * balance made sites the main gold of the fronts phase (5x OpenFront-era
   * values: 175 to 400 a tick, 105k to 240k a minute).
   */
  goldPerTick: number;
  /**
   * Sites at sea (fisheries) stand on owned shore tiles, like a port:
   * nobody owns the water, so the coast is what you take.
   */
  coastal: boolean;
  regions: readonly ResourceRegion[];
}

export const THUMB_W = 1030;
export const THUMB_H = 515;

/**
 * Spread so that every continent has 3 to 6 opportunities and none sits in a
 * cluster: the money is worth fighting for everywhere.
 */
export const RESOURCES: Readonly<Record<ResourceType, ResourceInfo>> = {
  [UnitType.OilWell]: {
    goldPerTick: 275,
    coastal: false,
    regions: [
      {
        name: "persian_gulf",
        area: [
          [603, 160],
          [622, 160],
          [640, 170],
          [648, 182],
          [645, 192],
          [640, 200],
          [620, 204],
          [606, 196],
          [600, 178],
        ],
        cap: 4,
      },
      {
        name: "texas",
        area: [
          [185, 150],
          [205, 148],
          [215, 158],
          [218, 175],
          [205, 182],
          [190, 175],
          [182, 162],
        ],
        cap: 3,
      },
      {
        name: "venezuela",
        area: [
          [268, 232],
          [290, 226],
          [315, 232],
          [318, 245],
          [295, 250],
          [270, 248],
        ],
        cap: 3,
      },
      {
        name: "nigeria",
        area: [
          [498, 236],
          [515, 232],
          [525, 240],
          [522, 252],
          [505, 252],
          [496, 246],
        ],
        cap: 3,
      },
    ],
  },
  [UnitType.GasField]: {
    goldPerTick: 300,
    coastal: false,
    regions: [
      {
        name: "siberia",
        area: [
          [645, 60],
          [700, 50],
          [725, 60],
          [722, 95],
          [690, 100],
          [648, 98],
        ],
        cap: 4,
      },
      {
        name: "algeria",
        area: [
          [478, 165],
          [505, 160],
          // From El Oued over the south of Tunisia to Tataouine.
          [508.5, 163],
          [514.5, 166],
          [515, 170],
          [512, 195],
          [485, 198],
          [475, 182],
        ],
        cap: 3,
      },
      {
        name: "turkmenistan",
        area: [
          [624, 136],
          [645, 135],
          [662, 145],
          [663, 160],
          [645, 162],
          [626, 158],
        ],
        cap: 2,
      },
    ],
  },
  [UnitType.GoldMine]: {
    goldPerTick: 300,
    coastal: false,
    regions: [
      {
        name: "south_africa",
        area: [
          [545, 330],
          [575, 328],
          [582, 345],
          [570, 358],
          [548, 355],
        ],
        cap: 3,
      },
      {
        name: "western_australia",
        area: [
          [806, 330],
          [830, 322],
          [845, 330],
          [848, 360],
          [830, 368],
          [808, 365],
        ],
        cap: 3,
      },
      {
        name: "andes",
        area: [
          [262, 262],
          [275, 262],
          [290, 300],
          [295, 330],
          [290, 360],
          [278, 362],
          [275, 330],
          [270, 300],
          [258, 280],
        ],
        cap: 3,
      },
    ],
  },
  [UnitType.GrainFields]: {
    goldPerTick: 200,
    coastal: false,
    regions: [
      {
        name: "ukraine",
        area: [
          [552, 108],
          [585, 104],
          [605, 110],
          [608, 125],
          [590, 128],
          [575, 126],
          [560, 124],
          [550, 118],
        ],
        cap: 3,
      },
      {
        name: "france",
        area: [
          [469, 120],
          [478, 116],
          [486, 115],
          [492, 112],
          [499, 110],
          [503, 122],
          [498, 137],
          [486, 140],
          [478, 133],
        ],
        cap: 2,
      },
      {
        name: "us_midwest",
        area: [
          [190, 132],
          [225, 128],
          [242, 135],
          [240, 150],
          [215, 154],
          [190, 152],
        ],
        cap: 3,
      },
      {
        name: "argentina",
        area: [
          [285, 338],
          [315, 330],
          [328, 345],
          [320, 380],
          [290, 382],
          [283, 360],
        ],
        cap: 3,
      },
    ],
  },
  [UnitType.Plantation]: {
    goldPerTick: 225,
    coastal: false,
    regions: [
      {
        name: "brazil",
        area: [
          [300, 262],
          [330, 255],
          [352, 275],
          [350, 300],
          [335, 330],
          [312, 335],
          [300, 305],
        ],
        cap: 4,
      },
      {
        name: "southeast_asia",
        area: [
          [755, 240],
          [770, 235],
          [795, 250],
          [830, 252],
          [825, 285],
          [800, 295],
          [770, 290],
          [752, 258],
        ],
        cap: 4,
      },
      {
        name: "west_africa",
        area: [
          [452, 232],
          [475, 228],
          [498, 232],
          [498, 248],
          [470, 250],
          [450, 248],
        ],
        cap: 2,
      },
    ],
  },
  [UnitType.Fishery]: {
    goldPerTick: 175,
    coastal: true,
    regions: [
      {
        name: "norway",
        area: [
          [493, 78],
          [510, 70],
          [545, 58],
          [560, 60],
          [555, 72],
          [520, 82],
          [508, 98],
          [496, 98],
        ],
        cap: 3,
      },
      {
        name: "peru",
        area: [
          [250, 265],
          [262, 265],
          [275, 300],
          [282, 318],
          [272, 320],
          [260, 300],
          [248, 280],
        ],
        cap: 3,
      },
      {
        name: "japan",
        area: [
          [866, 142],
          [878, 128],
          [898, 126],
          [898, 140],
          [888, 145],
          [886, 162],
          [862, 172],
          [850, 175],
          [850, 162],
          [866, 155],
        ],
        cap: 3,
      },
      {
        name: "newfoundland",
        area: [
          [298, 100],
          [318, 98],
          [335, 110],
          [330, 128],
          [300, 128],
          [292, 115],
        ],
        cap: 2,
      },
    ],
  },
  [UnitType.RareEarthMine]: {
    goldPerTick: 400,
    coastal: false,
    regions: [
      {
        name: "china",
        area: [
          [760, 140],
          [800, 135],
          [830, 150],
          [825, 190],
          [800, 200],
          [770, 195],
          [755, 170],
        ],
        cap: 3,
      },
      {
        name: "mongolia",
        area: [
          [740, 112],
          [790, 105],
          [815, 118],
          [805, 138],
          [770, 142],
          [745, 132],
        ],
        cap: 2,
      },
    ],
  },
  [UnitType.LumberCamp]: {
    goldPerTick: 225,
    coastal: false,
    regions: [
      {
        name: "canada",
        area: [
          [125, 100],
          [175, 95],
          [205, 105],
          [250, 112],
          [290, 108],
          [305, 120],
          [270, 130],
          [220, 124],
          [170, 118],
          [130, 118],
        ],
        cap: 4,
      },
      {
        name: "scandinavia",
        area: [
          [508, 72],
          [545, 62],
          [575, 66],
          [580, 95],
          [550, 98],
          [530, 97],
          [512, 95],
        ],
        cap: 3,
      },
      {
        name: "congo_basin",
        area: [
          [512, 252],
          [545, 248],
          [565, 262],
          [560, 292],
          [530, 295],
          [512, 280],
        ],
        cap: 3,
      },
    ],
  },
  [UnitType.UraniumMine]: {
    goldPerTick: 325,
    coastal: false,
    regions: [
      {
        name: "kazakhstan",
        area: [
          [618, 112],
          [660, 105],
          [700, 108],
          [705, 128],
          [680, 138],
          [650, 134],
          [625, 132],
        ],
        cap: 3,
      },
      {
        name: "niger",
        area: [
          [495, 195],
          [520, 192],
          [528, 205],
          [520, 218],
          [498, 218],
        ],
        cap: 2,
      },
      {
        name: "south_australia",
        area: [
          [850, 340],
          [875, 335],
          [885, 350],
          [878, 368],
          [855, 368],
          [848, 355],
        ],
        cap: 2,
      },
    ],
  },
};

export function isResourceType(type: UnitType): type is ResourceType {
  return (RESOURCE_TYPES as readonly UnitType[]).includes(type);
}

/**
 * Index of the region of `type` that holds `tile`, or -1. `hasRegions` is
 * false on maps other than the Earth.
 */
export function resourceRegionAt(
  map: GameMap,
  type: ResourceType,
  tile: TileRef,
  hasRegions: boolean,
): number {
  if (!hasRegions || !map.isLand(tile)) return -1;
  if (RESOURCES[type].coastal && !map.isShore(tile)) return -1;
  return resourceAreaAt(map, type, tile);
}

/**
 * Index of the region of `type` whose outline holds `tile`, or -1, wherever
 * in it a site may stand: a coastal resource's site goes on its shore.
 */
export function resourceAreaAt(
  map: GameMap,
  type: ResourceType,
  tile: TileRef,
): number {
  const tx = (map.x(tile) * THUMB_W) / map.width();
  const ty = (map.y(tile) * THUMB_H) / map.height();
  const { regions } = RESOURCES[type];
  const boxes = regionBoxes(type);
  for (let i = 0; i < regions.length; i++) {
    const b = boxes[i];
    if (tx < b[0] || ty < b[1] || tx > b[2] || ty > b[3]) continue;
    if (inArea(regions[i].area, tx, ty)) return i;
  }
  return -1;
}

/** The box around each region's outline: most tiles are outside of all. */
const boxesByType = new Map<
  ResourceType,
  readonly (readonly [number, number, number, number])[]
>();

function regionBoxes(type: ResourceType) {
  let boxes = boxesByType.get(type);
  if (boxes === undefined) {
    boxes = RESOURCES[type].regions.map(({ area }) => {
      const xs = area.map((p) => p[0]);
      const ys = area.map((p) => p[1]);
      return [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ] as const;
    });
    boxesByType.set(type, boxes);
  }
  return boxes;
}

/**
 * Whether the box [minX, maxX] x [minY, maxY] of map tiles meets the box of a
 * region of `type` not in `full`. When it doesn't, no tile in it is in one:
 * the quick way to leave out the countries that can't have a site.
 */
export function boxMeetsRegion(
  map: { width(): number; height(): number },
  type: ResourceType,
  box: { minX: number; minY: number; maxX: number; maxY: number },
  full: ReadonlySet<number>,
): boolean {
  const sx = THUMB_W / map.width();
  const sy = THUMB_H / map.height();
  return regionBoxes(type).some(
    (b, i) =>
      !full.has(i) &&
      // A thumb pixel of slack: resourceAreaAt rounds in its own way.
      box.maxX * sx >= b[0] - 1 &&
      box.maxY * sy >= b[1] - 1 &&
      box.minX * sx <= b[2] + 1 &&
      box.minY * sy <= b[3] + 1,
  );
}

/**
 * The regions of `type` whose cap is reached, counting every owner's sites
 * (`sites`: all the units of that type).
 */
export function fullResourceRegions(
  map: GameMap,
  type: ResourceType,
  sites: readonly { tile(): TileRef }[],
  hasRegions: boolean,
): Set<number> {
  const { regions } = RESOURCES[type];
  const counts = new Array<number>(regions.length).fill(0);
  const full = new Set<number>();
  for (const site of sites) {
    const r = resourceRegionAt(map, type, site.tile(), hasRegions);
    if (r >= 0 && ++counts[r] >= regions[r].cap) full.add(r);
  }
  return full;
}

/** Even-odd point-in-polygon test (exact: comparisons and one division). */
export function inArea(
  area: readonly (readonly [number, number])[],
  x: number,
  y: number,
): boolean {
  let inside = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [xi, yi] = area[i];
    const [xj, yj] = area[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** The box around a region's outline in map tiles, [x0, y0, x1, y1). */
export function resourceRegionTiles(
  map: { width(): number; height(): number },
  region: ResourceRegion,
): [number, number, number, number] {
  const sx = map.width() / THUMB_W;
  const sy = map.height() / THUMB_H;
  const xs = region.area.map((p) => p[0]);
  const ys = region.area.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...xs);
  const y1 = Math.max(...ys);
  return [
    Math.floor(x0 * sx),
    Math.floor(y0 * sy),
    Math.ceil(x1 * sx),
    Math.ceil(y1 * sy),
  ];
}

/** Gold per tick (before multipliers) a player's finished sites pay. */
export function resourceIncome(player: {
  units(type: UnitType): readonly {
    isActive(): boolean;
    isUnderConstruction(): boolean;
  }[];
}): number {
  let gold = 0;
  for (const type of RESOURCE_TYPES) {
    for (const site of player.units(type)) {
      // A site being built, or converting after a capture, pays nothing.
      if (site.isActive() && !site.isUnderConstruction()) {
        gold += RESOURCES[type].goldPerTick;
      }
    }
  }
  return gold;
}

/**
 * Whether a structure has levels: all but the defense post, the military
 * bridge and resource sites (a site's region caps how many there are, levels
 * would bypass it).
 */
export function hasLevels(type: UnitType): boolean {
  return (
    type !== UnitType.DefensePost &&
    type !== UnitType.MilitaryBridge &&
    !isResourceType(type)
  );
}
