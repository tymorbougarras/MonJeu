import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";

/**
 * SovNation regional resources: sites that pay gold every tick whatever the
 * owner trades, buildable only in the real regions known for them, a few
 * per region. Taking the land they stand on is the way to get them, which
 * turns the oil of the Gulf or the diamonds of the Congo into war aims.
 *
 * Regions are boxes on the Earth map (World 4000), given in the 1030×515
 * thumbnail's pixels and scaled to the map. On any other map there are no
 * regions, so no sites.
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
  /** [x0, y0, x1, y1) in thumbnail pixels (1030×515). */
  box: readonly [number, number, number, number];
  /** Most sites of this resource the region can hold. */
  cap: number;
}

export interface ResourceInfo {
  /**
   * Gold per tick a finished site pays its owner (a human's base is 100).
   * A resource found in fewer regions pays more per site.
   */
  goldPerTick: number;
  /**
   * Sites at sea (fisheries) stand on owned shore tiles, like a port:
   * nobody owns the water, so the coast is what you take.
   */
  coastal: boolean;
  regions: readonly ResourceRegion[];
}

const THUMB_W = 1030;
const THUMB_H = 515;

/**
 * Spread so that every continent has 3 to 6 opportunities and none sits in a
 * cluster: the money is worth fighting for everywhere.
 */
export const RESOURCES: Readonly<Record<ResourceType, ResourceInfo>> = {
  [UnitType.OilWell]: {
    goldPerTick: 55,
    coastal: false,
    regions: [
      { name: "persian_gulf", box: [590, 165, 665, 215], cap: 4 },
      { name: "texas", box: [183, 165, 222, 197], cap: 3 },
      { name: "venezuela", box: [250, 222, 300, 250], cap: 3 },
      { name: "nigeria", box: [505, 203, 540, 228], cap: 3 },
    ],
  },
  [UnitType.GasField]: {
    goldPerTick: 60,
    coastal: false,
    regions: [
      { name: "siberia", box: [640, 78, 740, 122], cap: 4 },
      { name: "algeria", box: [455, 150, 520, 182], cap: 3 },
      { name: "turkmenistan", box: [620, 135, 656, 157], cap: 2 },
    ],
  },
  [UnitType.GoldMine]: {
    goldPerTick: 60,
    coastal: false,
    regions: [
      { name: "south_africa", box: [525, 328, 578, 372], cap: 3 },
      { name: "western_australia", box: [800, 312, 850, 380], cap: 3 },
      { name: "andes", box: [248, 250, 292, 330], cap: 3 },
    ],
  },
  [UnitType.GrainFields]: {
    goldPerTick: 40,
    coastal: false,
    regions: [
      { name: "ukraine", box: [555, 105, 600, 128], cap: 3 },
      { name: "france", box: [460, 113, 492, 140], cap: 2 },
      { name: "us_midwest", box: [190, 140, 235, 165], cap: 3 },
      { name: "argentina", box: [275, 332, 315, 372], cap: 3 },
    ],
  },
  [UnitType.Plantation]: {
    goldPerTick: 45,
    coastal: false,
    regions: [
      { name: "brazil", box: [290, 240, 380, 320], cap: 4 },
      { name: "southeast_asia", box: [755, 212, 848, 292], cap: 4 },
      { name: "west_africa", box: [470, 200, 505, 226], cap: 2 },
    ],
  },
  [UnitType.Fishery]: {
    goldPerTick: 35,
    coastal: true,
    regions: [
      { name: "norway", box: [478, 58, 522, 102], cap: 3 },
      { name: "peru", box: [243, 252, 272, 302], cap: 3 },
      { name: "japan", box: [835, 122, 897, 182], cap: 3 },
      { name: "newfoundland", box: [288, 122, 332, 157], cap: 2 },
    ],
  },
  [UnitType.RareEarthMine]: {
    goldPerTick: 80,
    coastal: false,
    regions: [
      { name: "china", box: [725, 140, 825, 202], cap: 3 },
      { name: "mongolia", box: [740, 110, 822, 138], cap: 2 },
    ],
  },
  [UnitType.LumberCamp]: {
    goldPerTick: 45,
    coastal: false,
    regions: [
      { name: "canada", box: [110, 95, 300, 135], cap: 4 },
      { name: "scandinavia", box: [500, 62, 560, 100], cap: 3 },
      { name: "congo_basin", box: [520, 235, 572, 292], cap: 3 },
    ],
  },
  [UnitType.UraniumMine]: {
    goldPerTick: 65,
    coastal: false,
    regions: [
      { name: "kazakhstan", box: [630, 105, 700, 135], cap: 3 },
      { name: "niger", box: [490, 180, 540, 203], cap: 2 },
      { name: "south_australia", box: [855, 330, 905, 378], cap: 2 },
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
  if (!hasRegions) return -1;
  const info = RESOURCES[type];
  if (!map.isLand(tile)) return -1;
  const tx = (map.x(tile) * THUMB_W) / map.width();
  const ty = (map.y(tile) * THUMB_H) / map.height();
  const regions = info.regions;
  for (let i = 0; i < regions.length; i++) {
    const [x0, y0, x1, y1] = regions[i].box;
    if (tx < x0 || tx >= x1 || ty < y0 || ty >= y1) continue;
    if (info.coastal && !map.isShore(tile)) continue;
    return i;
  }
  return -1;
}

/** A region's box in map tiles, [x0, y0, x1, y1). */
export function resourceRegionTiles(
  map: { width(): number; height(): number },
  region: ResourceRegion,
): [number, number, number, number] {
  const sx = map.width() / THUMB_W;
  const sy = map.height() / THUMB_H;
  const [x0, y0, x1, y1] = region.box;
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
 * Whether a structure has levels: all but the defense post and resource
 * sites (a site's region caps how many there are, levels would bypass it).
 */
export function hasLevels(type: UnitType): boolean {
  return type !== UnitType.DefensePost && !isResourceType(type);
}
