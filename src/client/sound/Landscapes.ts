import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import {
  Ground,
  groundAt,
  type Season,
  winterAt,
} from "@sovnation/engine-lib/game/Seasons";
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
    ...["tunisian", "cape", "mexican", "platine"],
  ],
  "amb/savanna": [
    ...["sahel", "savanna", "indian", "steppe", "brazilian", "andean"],
  ],
  "amb/jungle": [
    ...["dravidian", "siamese", "malay", "guinean", "polynesian"],
    ...["caribbean", "amazonian"],
  ],
  "amb/desert": ["saharan", "jerid", "nile", "gulf", "persian", "australian"],
  "amb/cold": ["arctic", "siberian", "himalayan"],
};

/** Degrees from the equator past which it is cold, whatever the region. */
const COLD_FROM = 63;

/** The same country once it is dark. */
export const NIGHTS: Readonly<
  Record<Landscape, BedName & `amb/night${string}`>
> = {
  "amb/land": "amb/night",
  "amb/south": "amb/night-south",
  "amb/savanna": "amb/night-savanna",
  "amb/jungle": "amb/night-jungle",
  "amb/desert": "amb/night-desert",
  "amb/cold": "amb/night-cold",
};

/** Degrees from the equator under which there are no seasons. */
const TROPIC = 24;
/** Past this many degrees from the equator (the Mediterranean stays mild) the
 *  birds leave for the winter, while it is this deep; the cicadas only sing in
 *  the warm half of the year. */
const WINTERS_FROM = 42;
const DEEP_WINTER = 0.75;
const CICADAS_UNTIL = 0.4;

/**
 * Tells the landscape of a tile of dry land. High up there is only wind, and
 * where there is snow on the ground, too. `season`: null where there is none.
 */
export function landscapes(
  map: GameMap,
): (x: number, y: number, season: Season | null) => Landscape {
  const beds = STYLES.map(({ name }): Landscape => {
    const found = Object.entries(BY_REGION).find(([, regions]) =>
      regions.includes(name),
    );
    return (found?.[0] as Landscape | undefined) ?? "amb/land";
  });
  const styleAt = styleMap(map.width(), map.height());
  return (x, y, season) => {
    const [lat] = earthAt(x, y, map.width(), map.height());
    const away = Math.abs(lat);
    if (
      away > COLD_FROM ||
      map.terrainType(map.ref(x, y)) === TerrainType.Mountain
    ) {
      return "amb/cold";
    }
    const bed = beds[styleAt(x, y)];
    if (season === null || away < TROPIC) return bed;
    const winter = winterAt(season.year, lat > 0);
    const ground = groundAt(map, map.ref(x, y), season);
    const snowy = ground === Ground.Snow || ground === Ground.Polar;
    if (snowy || (away > WINTERS_FROM && winter > DEEP_WINTER)) {
      return "amb/cold";
    }
    return bed === "amb/south" && winter > CICADAS_UNTIL ? "amb/land" : bed;
  };
}
