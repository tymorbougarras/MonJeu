import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { earthAt, styleMap, STYLES } from "../render/gl/places/Styles";
import type { BedName } from "./Sounds";

/** What the open country sounds like, by its part of the world. */
export type Landscape = Extract<
  BedName,
  | "amb/land"
  | "amb/south"
  | "amb/savanna"
  | "amb/jungle"
  | "amb/desert"
  | "amb/cold"
>;

/** By the regions the towns and the countryside are drawn in (Styles.ts).
 *  Whoever isn't here has mild fields and birds. */
const BY_REGION: Partial<Record<Landscape, readonly string[]>> = {
  "amb/south": [
    ...["iberian", "italian", "aegean", "ottoman", "maghreb", "levant"],
    ...["cape", "mexican", "platine"],
  ],
  "amb/savanna": [
    ...["sahel", "savanna", "indian", "steppe", "brazilian", "andean"],
  ],
  "amb/jungle": [
    ...["dravidian", "siamese", "malay", "guinean", "polynesian"],
    ...["caribbean", "amazonian"],
  ],
  "amb/desert": ["saharan", "nile", "gulf", "persian", "australian"],
  "amb/cold": ["arctic", "siberian", "himalayan"],
};

/** Degrees from the equator past which it is cold, whatever the region. */
const COLD_FROM = 63;

/** How loud the night's insects are there: none on the snow. */
export const CRICKETS: Readonly<Record<Landscape, number>> = {
  "amb/land": 1,
  "amb/south": 1,
  "amb/savanna": 1,
  "amb/jungle": 0.7,
  "amb/desert": 0.3,
  "amb/cold": 0,
};

type Ground = Pick<
  GameMap,
  "width" | "height" | "ref" | "isWater" | "terrainType"
>;

/** Tells the landscape of a tile of dry land. High up, there is only wind. */
export function landscapes(map: Ground): (x: number, y: number) => Landscape {
  const beds = STYLES.map(({ name }): Landscape => {
    const found = Object.entries(BY_REGION).find(([, regions]) =>
      regions.includes(name),
    );
    return (found?.[0] as Landscape | undefined) ?? "amb/land";
  });
  const styleAt = styleMap(map.width(), map.height());
  return (x, y) => {
    const [lat] = earthAt(x, y, map.width(), map.height());
    if (
      Math.abs(lat) > COLD_FROM ||
      map.terrainType(map.ref(x, y)) === TerrainType.Mountain
    ) {
      return "amb/cold";
    }
    return beds[styleAt(x, y)];
  };
}
